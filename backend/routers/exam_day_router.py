"""Exam day: run a sitting from an open link.

Staff pick a question bank (the batch), set time and question counts, paste the attendance
roster, and get a link to share. Students open the link, type their roll number and take the
normal proctored test. Only roll numbers on the roster can enter, and only while the link is open.
"""
import csv
import datetime
import io
import json
import re
import secrets
import string
from collections import Counter, defaultdict
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

import code_grading
import exam_engine
import models
from routers import code_router
from auth import create_access_token, get_user_institution_id, hash_password, require_roles
from database import get_db

router = APIRouter(prefix="/api", tags=["exam-day"])

STAFF = ("admin", "institution", "trainer")
SECTION_ORDER = ["Quantitative Aptitude", "Logical Reasoning", "Verbal Ability", "Coding"]
CODE_ALPHABET = string.ascii_uppercase.replace("O", "").replace("I", "") + "23456789"


# ---------------------------------------------------------------------------
# Payloads
# ---------------------------------------------------------------------------

class RosterEntry(BaseModel):
    rollNo: str
    name: Optional[str] = None


class SectionPick(BaseModel):
    category: str
    count: int = Field(ge=0)
    durationMinutes: Optional[int] = Field(default=None, ge=1, le=600)  # set on every section = timed sections in order
    marksPerQuestion: Optional[float] = Field(default=None, gt=0)


class CreateExamPayload(BaseModel):
    bankIds: List[str] = Field(min_length=1)
    title: str
    batchLabel: Optional[str] = None
    durationMinutes: int = Field(default=60, ge=5, le=600)
    sections: Optional[List[SectionPick]] = None  # None = every question in the bank(s)
    negativeMarks: float = 0
    roster: List[RosterEntry] = Field(default_factory=list)
    openNow: bool = False
    showResultToStudent: bool = False
    cameraEnabled: bool = False  # camera proctoring; off by default (lab cameras were unreliable)
    autoResumeSeconds: int = Field(default=60, ge=0, le=3600)  # 0 = paused students wait for a trainer
    autoCheckCode: bool = True  # run coding answers against hidden test cases after submit


class RosterPayload(BaseModel):
    roster: List[RosterEntry]


class OpenPayload(BaseModel):
    isOpen: bool


class CheckCodePayload(BaseModel):
    restart: bool = False  # clear earlier results and check every answer again
    applyMarks: bool = True  # give marks = marks x passed/total where a trainer has not marked by hand
    batchSize: int = Field(default=4, ge=1, le=10)


class EnterPayload(BaseModel):
    rollNo: str
    name: Optional[str] = Field(default=None, max_length=200)  # used when the exam has no roster
    year: Optional[str] = Field(default=None, max_length=50)
    branch: Optional[str] = Field(default=None, max_length=100)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _norm_roll(roll: str) -> str:
    return re.sub(r"\s+", "", str(roll or "")).upper()


def _new_code(db: Session) -> str:
    for _ in range(20):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(6))
        if not db.query(models.ExamLink).filter(models.ExamLink.code == code).first():
            return code
    raise HTTPException(status_code=500, detail="Could not create a link code, please try again.")


def _question_category(q: models.Question) -> str:
    return (q.category or "General").strip() or "General"


def _bank_questions(db: Session, bank_ids: List[str]) -> List[models.Question]:
    return (
        db.query(models.Question)
        .filter(models.Question.questionBankId.in_(bank_ids))
        .all()
    )


def _visible_banks_query(db: Session, user: models.User):
    q = db.query(models.QuestionBank)
    if user.role == "admin":
        return q
    inst = user.id if user.role == "institution" else get_user_institution_id(user, db)
    conds = [models.QuestionBank.isPublic == True, models.QuestionBank.ownerId == user.id]  # noqa: E712
    if inst:
        conds.append(models.QuestionBank.institutionId == inst)
    return q.filter(or_(*conds))


def _get_link(db: Session, code: str) -> models.ExamLink:
    link = db.query(models.ExamLink).filter(models.ExamLink.code == code.strip().upper()).first()
    if not link:
        raise HTTPException(status_code=404, detail="This exam link does not exist.")
    return link


def _require_link_owner(link: models.ExamLink, user: models.User, db: Session):
    if user.role == "admin" or link.createdBy == user.id:
        return
    if user.role == "institution":
        sched = db.query(models.Schedule).filter(models.Schedule.id == link.scheduleId).first()
        if sched and sched.institutionId == user.id:
            return
    raise HTTPException(status_code=403, detail="You can only manage exam links you created.")


def _find_or_create_student(db: Session, entry: RosterEntry, institution_id: Optional[str]) -> models.User:
    roll = _norm_roll(entry.rollNo)
    profile = (
        db.query(models.StudentProfile)
        .filter(func.upper(models.StudentProfile.studentNumber) == roll)
        .first()
    )
    if profile:
        return profile.user

    name = (entry.name or "").strip() or roll
    parts = name.split(None, 1)
    email_local = re.sub(r"[^a-z0-9._-]", "", roll.lower()) or secrets.token_hex(4)
    email = f"{email_local}@exam.students"
    n = 1
    while db.query(models.User).filter(models.User.email == email).first():
        n += 1
        email = f"{email_local}.{n}@exam.students"

    user = models.User(
        id=models.generate_uuid("u-"),
        email=email,
        password_hash=hash_password(secrets.token_urlsafe(16)),
        role="student",
        status="active",
    )
    db.add(user)
    db.flush()
    db.add(models.StudentProfile(
        userId=user.id,
        firstName=parts[0][:100],
        lastName=(parts[1] if len(parts) > 1 else "")[:100],
        studentNumber=roll,
        institutionId=institution_id,
        enrollmentDate=models.get_utc_now(),
    ))
    db.flush()
    return user


def _add_roster(db: Session, link: models.ExamLink, entries: List[RosterEntry]) -> Dict[str, int]:
    sched = db.query(models.Schedule).filter(models.Schedule.id == link.scheduleId).first()
    existing = {
        t.studentId for t in db.query(models.ScheduleStudentTarget)
        .filter(models.ScheduleStudentTarget.scheduleId == sched.id).all()
    }
    added = skipped = 0
    seen = set()
    for entry in entries:
        roll = _norm_roll(entry.rollNo)
        if not roll or roll in seen:
            skipped += 1
            continue
        seen.add(roll)
        user = _find_or_create_student(db, entry, sched.institutionId)
        if user.id in existing:
            skipped += 1
            continue
        db.add(models.ScheduleStudentTarget(scheduleId=sched.id, studentId=user.id))
        existing.add(user.id)
        added += 1
    db.flush()
    return {"added": added, "alreadyOnRoster": skipped, "total": len(existing)}


ENTRY_INFO_PREFIX = "exam_entry:"


def _entry_key(schedule_id: str, student_id: str) -> str:
    return f"{ENTRY_INFO_PREFIX}{schedule_id}:{student_id}"


def _save_entry_info(db: Session, schedule_id: str, student_id: str, year: Optional[str], branch: Optional[str]) -> None:
    """Year and branch a student typed on the open link (kept per exam in app_settings, no schema change)."""
    year, branch = (year or "").strip()[:50], (branch or "").strip()[:100]
    if not year and not branch:
        return
    key = _entry_key(schedule_id, student_id)
    row = db.query(models.AppSetting).filter(models.AppSetting.key == key).first()
    if not row:
        row = models.AppSetting(key=key)
        db.add(row)
    row.value = json.dumps({"year": year, "branch": branch})


def _entry_infos(db: Session, schedule_id: str) -> Dict[str, dict]:
    prefix = f"{ENTRY_INFO_PREFIX}{schedule_id}:"
    out = {}
    for row in db.query(models.AppSetting).filter(models.AppSetting.key.like(prefix + "%")).all():
        try:
            out[row.key[len(prefix):]] = json.loads(row.value or "{}")
        except Exception:
            pass
    return out


def _open_entry(test: Optional[models.Test]) -> bool:
    settings = (test.settings if test else None) or {}
    return bool(settings.get("openEntry"))


def _link_summary(db: Session, link: models.ExamLink) -> dict:
    sched = db.query(models.Schedule).filter(models.Schedule.id == link.scheduleId).first()
    test = db.query(models.Test).filter(models.Test.id == link.testId).first()
    roster_count = (
        db.query(models.ScheduleStudentTarget)
        .filter(models.ScheduleStudentTarget.scheduleId == link.scheduleId).count()
    )
    settings = test.settings if test else {}
    return {
        "code": link.code,
        "title": link.title,
        "batchLabel": link.batchLabel,
        "isOpen": bool(link.isOpen),
        "testId": link.testId,
        "scheduleId": link.scheduleId,
        "durationMinutes": settings.get("duration"),
        "questionsPerStudent": len(exam_engine.plan_entries(exam_engine.build_question_plan(db, test, "preview"))) if test else 0,
        "totalMarks": test.totalMarks if test else 0,
        "rosterCount": roster_count,
        "openEntry": _open_entry(test),
        "cameraEnabled": exam_engine.camera_enabled(test),
        "autoResumeSeconds": exam_engine.auto_resume_seconds(test),
        "autoCheckCode": bool(settings.get("autoCheckCode")),
        "startTime": sched.startTime if sched else None,
        "endTime": sched.endTime if sched else None,
        "createdAt": link.createdAt,
    }


def _code_test_totals(db: Session, attempt_ids: List[str]) -> Dict[str, tuple]:
    """attemptId -> (test cases passed, test cases run) over all checked coding answers."""
    out: Dict[str, list] = {}
    if not attempt_ids:
        return {}
    for ans in (
        db.query(models.Answer)
        .filter(models.Answer.attemptId.in_(attempt_ids), models.Answer.testResults_json.isnot(None)).all()
    ):
        r = code_grading.stored_results(ans)
        if not r or r.get("pending"):
            continue
        t = out.setdefault(ans.attemptId, [0, 0])
        t[0] += int(r.get("passed") or 0)
        t[1] += int(r.get("total") or 0)
    return {k: (v[0], v[1]) for k, v in out.items()}


COUNTED_TYPES = ("TAB_SWITCH", "WINDOW_BLUR", "FULLSCREEN_EXIT", "DEVTOOLS_OPEN", "APP_SWITCH_GESTURE")


def _attempt_progress(db: Session, atts: List[models.Attempt]) -> Dict[str, dict]:
    """Per attempt: current section, time left, answered per section, marks per section, warning breakdown.

    One extra query (answers, four light columns) for the whole roster; everything else comes from
    the attempt rows already loaded.
    """
    if not atts:
        return {}
    answered: Dict[str, Dict[str, tuple]] = {}
    for att_id, qid, opts, text, marks in db.query(
        models.Answer.attemptId, models.Answer.questionId, models.Answer.selectedOptionIds,
        models.Answer.subjectiveText, models.Answer.marksAwarded,
    ).filter(models.Answer.attemptId.in_([a.id for a in atts])).all():
        has = bool(opts and opts not in ("null", "[]")) or bool((text or "").strip())
        answered.setdefault(att_id, {})[qid] = (has, marks)
    now = exam_engine.utc_now()
    out: Dict[str, dict] = {}
    for att in atts:
        plan = att.questionPlan or {}
        secs = plan.get("sections") or []
        mine = answered.get(att.id, {})
        sections = []
        for sec in secs:
            qids = [e["questionId"] for e in sec.get("questions") or []]
            got = [mine.get(q, (False, None)) for q in qids]
            marks = [m for _, m in got if m is not None]
            sections.append({
                "title": sec.get("title") or "Section",
                "answered": sum(1 for h, _ in got if h),
                "total": len(qids),
                "marks": round(sum(marks), 2) if marks else None,
                "maxMarks": round(sum(float(e.get("marks") or 1) for e in sec.get("questions") or []), 2),
            })
        cur = int(att.currentSectionIndex or 0)
        section_title, section_left = None, None
        if att.status in exam_engine.ACTIVE_STATUSES and secs:
            if exam_engine.is_sequential(plan) and cur < len(secs):
                section_title = secs[cur].get("title")
                deadline = exam_engine._section_deadline(att, secs[cur])
                if deadline:
                    section_left = max(0, int((deadline - now).total_seconds()))
        types = Counter()
        try:
            for log in json.loads(att.violationLogs_json or "[]"):
                types[str(log.get("type") or "OTHER")] += 1
        except Exception:
            pass
        out[att.id] = {
            "currentSection": section_title,
            "currentSectionIndex": cur if att.status in exam_engine.ACTIVE_STATUSES and secs else None,
            "sectionSecondsLeft": section_left,
            "answeredCount": sum(sx["answered"] for sx in sections),
            "questionCount": sum(sx["total"] for sx in sections),
            "sections": sections,
            "warnings": {k: v for k, v in types.items() if k in COUNTED_TYPES},
            "notedEvents": sum(v for k, v in types.items() if k not in COUNTED_TYPES),
            "reloads": max(int(att.reloadCount or 0), types.get("PAGE_RELOAD", 0)),
            "ipAddress": att.ipAddress,
        }
    return out


def _roster_status(db: Session, link: models.ExamLink) -> List[dict]:
    targets = (
        db.query(models.ScheduleStudentTarget)
        .filter(models.ScheduleStudentTarget.scheduleId == link.scheduleId).all()
    )
    ids = [t.studentId for t in targets]
    users = {u.id: u for u in db.query(models.User).filter(models.User.id.in_(ids)).all()} if ids else {}
    attempts: Dict[str, models.Attempt] = {}
    for att in (
        db.query(models.Attempt)
        .filter(models.Attempt.scheduleId == link.scheduleId)
        .order_by(models.Attempt.startedAt.asc()).all()
    ):
        attempts[att.studentId] = att  # keep latest
    code_tests = _code_test_totals(db, [a.id for a in attempts.values()])
    infos = _entry_infos(db, link.scheduleId)
    progress = _attempt_progress(db, list(attempts.values()))
    rows = []
    for sid in ids:
        u = users.get(sid)
        att = attempts.get(sid)
        state = "not_started"
        if att:
            state = att.status if att.status in ("in_progress", "paused") else "submitted"
        prog = progress.get(att.id, {}) if att else {}
        rows.append({
            **prog,
            "studentId": sid,
            "rollNo": u.studentId if u else sid,
            "name": u.name if u else "",
            "year": infos.get(sid, {}).get("year") or "",
            "branch": infos.get(sid, {}).get("branch") or "",
            "status": state,
            "attemptId": att.id if att else None,
            "startedAt": att.startedAt if att else None,
            "submittedAt": att.submittedAt if att else None,
            "score": att.score if att and state == "submitted" else None,
            "percentage": att.percentage if att and state == "submitted" else None,
            "strikes": int(att.strikes or 0) if att else 0,
            "flagged": bool(att.flagged) if att else False,
            "flagReason": att.flagReason if att else None,
            "gradingStatus": att.gradingStatus if att else None,
            "codeTestsPassed": code_tests[att.id][0] if att and att.id in code_tests else None,
            "codeTestsTotal": code_tests[att.id][1] if att and att.id in code_tests else None,
        })
    rows.sort(key=lambda r: r["rollNo"] or "")
    return rows


# ---------------------------------------------------------------------------
# Staff endpoints
# ---------------------------------------------------------------------------

@router.get("/exam-day/banks")
def list_banks_for_exam(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Banks the user can run an exam from, with question counts per category."""
    banks = _visible_banks_query(db, current_user).order_by(models.QuestionBank.name).all()
    out = []
    for b in banks:
        qs = _bank_questions(db, [b.id])
        cats = Counter(_question_category(q) for q in qs)
        ordered = sorted(cats.items(), key=lambda kv: (SECTION_ORDER.index(kv[0]) if kv[0] in SECTION_ORDER else 99, kv[0]))
        out.append({
            "id": b.id,
            "name": b.name,
            "description": b.description,
            "questionCount": len(qs),
            "categories": [{"category": c, "count": n} for c, n in ordered],
        })
    return out


@router.post("/exam-day/links")
def create_exam_link(
    payload: CreateExamPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    visible = {b.id for b in _visible_banks_query(db, current_user).filter(models.QuestionBank.id.in_(payload.bankIds)).all()}
    missing = [b for b in payload.bankIds if b not in visible]
    if missing:
        raise HTTPException(status_code=404, detail="Question bank not found or not available to you.")

    questions = [q for q in _bank_questions(db, payload.bankIds) if (q.type or "MCQ").upper() in ("MCQ", "FILL_BLANK", "SUBJECTIVE", "MULTI_SELECT", "TRUE_FALSE")]
    if not questions:
        raise HTTPException(status_code=400, detail="The selected bank has no questions.")

    by_cat: Dict[str, List[models.Question]] = defaultdict(list)
    for q in questions:
        by_cat[_question_category(q)].append(q)

    if payload.sections:
        picks = [(p.category, p.count) for p in payload.sections if p.count > 0]
        extras = {p.category: p for p in payload.sections}
    else:
        picks = [(c, len(v)) for c, v in by_cat.items()]
        extras = {}
    picks.sort(key=lambda p: (SECTION_ORDER.index(p[0]) if p[0] in SECTION_ORDER else 99, p[0]))
    if not picks:
        raise HTTPException(status_code=400, detail="Choose at least one question.")
    for cat, count in picks:
        pool = by_cat.get(cat, [])
        if count > len(pool):
            raise HTTPException(status_code=400, detail=f"'{cat}' has only {len(pool)} questions; you asked for {count}.")

    inst_id = current_user.id if current_user.role == "institution" else get_user_institution_id(current_user, db)
    settings = {
        "duration": payload.durationMinutes,
        "attemptsAllowed": 1,
        "negativeMarking": payload.negativeMarks > 0,
        "negativeMarkValue": payload.negativeMarks,
        "randomizeQuestions": True,
        "randomizeOptions": True,
        "showResultImmediately": payload.showResultToStudent,
        "openEntry": not payload.roster,  # no roster: any roll number can enter
        "allowBackNavigation": True,
        "fullscreenRequired": True,
        "autoSubmit": True,
        "enableCalculator": False,
        "enablePalette": True,
        "strikePauseAt": 3,
        "strikeSubmitAt": 5,
        "cameraEnabled": payload.cameraEnabled,
        "autoResumeSeconds": payload.autoResumeSeconds,
        "autoCheckCode": payload.autoCheckCode,
    }
    test = models.Test(
        id=models.generate_uuid("t-"),
        title=payload.title.strip() or "Exam",
        description=f"Exam day sitting{(' for ' + payload.batchLabel) if payload.batchLabel else ''}.",
        authorId=current_user.id,
        institutionId=inst_id,
        status="Published",
        settings_json=json.dumps(settings),
    )
    db.add(test)
    db.flush()

    all_timed = bool(extras) and all(extras[c].durationMinutes for c, _ in picks)
    if all_timed:
        settings["duration"] = sum(int(extras[c].durationMinutes) for c, _ in picks)
    order = 0
    for idx, (cat, count) in enumerate(picks):
        sec = models.TestSection(
            id=models.generate_uuid("sec-"),
            testId=test.id,
            title=cat,
            orderIndex=idx,
            durationMinutes=(extras[cat].durationMinutes if all_timed else None),
            questionCount=count if count < len(by_cat[cat]) else None,
            marksPerQuestion=extras[cat].marksPerQuestion if cat in extras else None,
            negativeMarks=payload.negativeMarks if payload.negativeMarks > 0 else None,
            shuffleQuestions=True,
        )
        db.add(sec)
        db.flush()
        for q in by_cat[cat]:
            db.add(models.TestQuestion(testId=test.id, questionId=q.id, orderIndex=order, sectionId=sec.id))
            order += 1
    db.flush()
    db.refresh(test)
    preview = exam_engine.build_question_plan(db, test, "preview")
    test.totalMarks = round(sum(e["marks"] for e in exam_engine.plan_entries(preview)), 2)
    settings["questionsPerStudent"] = len(exam_engine.plan_entries(preview))
    test.settings_json = json.dumps(settings)

    now = datetime.datetime.now(datetime.timezone.utc)
    sched = models.Schedule(
        id=models.generate_uuid("s-"),
        testId=test.id,
        institutionId=inst_id,
        startTime=(now - datetime.timedelta(minutes=5)).isoformat(),
        endTime=(now + datetime.timedelta(days=7)).isoformat(),
        durationMinutes=int(settings["duration"]),
        attemptsAllowed=1,
    )
    db.add(sched)
    db.flush()

    link = models.ExamLink(
        code=_new_code(db),
        scheduleId=sched.id,
        testId=test.id,
        title=test.title,
        batchLabel=payload.batchLabel,
        isOpen=payload.openNow,
        createdBy=current_user.id,
    )
    db.add(link)
    db.flush()
    roster_result = _add_roster(db, link, payload.roster)
    db.commit()
    return {**_link_summary(db, link), "roster": roster_result}


@router.get("/exam-day/links")
def list_exam_links(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    q = db.query(models.ExamLink)
    if current_user.role != "admin":
        q = q.filter(models.ExamLink.createdBy == current_user.id)
    return [_link_summary(db, link) for link in q.order_by(models.ExamLink.createdAt.desc()).all()]


@router.get("/exam-day/links/{code}")
def get_exam_link(
    code: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    rows = _roster_status(db, link)
    counts = Counter(r["status"] for r in rows)
    return {
        **_link_summary(db, link),
        "counts": {
            "rostered": len(rows),
            "notStarted": counts.get("not_started", 0),
            "inProgress": counts.get("in_progress", 0),
            "paused": counts.get("paused", 0),
            "submitted": counts.get("submitted", 0),
            "flagged": sum(1 for r in rows if r["flagged"]),
        },
        "students": rows,
    }


@router.post("/exam-day/links/{code}/roster")
def add_to_roster(
    code: str,
    payload: RosterPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    result = _add_roster(db, link, payload.roster)
    db.commit()
    return result


@router.post("/exam-day/links/{code}/open")
def set_link_open(
    code: str,
    payload: OpenPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    link.isOpen = payload.isOpen
    if payload.isOpen:
        sched = db.query(models.Schedule).filter(models.Schedule.id == link.scheduleId).first()
        now = datetime.datetime.now(datetime.timezone.utc)
        end = models.parse_utc_iso(sched.endTime)
        if end and end < now + datetime.timedelta(hours=6):
            sched.endTime = (now + datetime.timedelta(days=1)).isoformat()
    db.commit()
    return _link_summary(db, link)


class OpenEntryPayload(BaseModel):
    openEntry: bool


@router.post("/exam-day/links/{code}/open-entry")
def set_open_entry(
    code: str,
    payload: OpenEntryPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Let any roll number enter (no roster), or go back to roster-only."""
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    test = db.query(models.Test).filter(models.Test.id == link.testId).first()
    settings = test.settings
    settings["openEntry"] = payload.openEntry
    test.settings_json = json.dumps(settings)
    db.commit()
    return _link_summary(db, link)


@router.get("/exam-day/links/{code}/students/{attempt_id}/events")
def student_events(
    code: str,
    attempt_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Every proctoring event of one student, newest first (opened from the monitor table)."""
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    att = db.query(models.Attempt).filter(
        models.Attempt.id == attempt_id, models.Attempt.scheduleId == link.scheduleId
    ).first()
    if not att:
        raise HTTPException(status_code=404, detail="Attempt not found in this exam.")
    try:
        logs = json.loads(att.violationLogs_json or "[]")
    except Exception:
        logs = []
    events = [{
        "time": l.get("timestamp"),
        "type": l.get("type"),
        "reason": l.get("reason"),
        "counted": bool(l.get("counted")) if "counted" in l else l.get("type") in COUNTED_TYPES,
    } for l in logs if isinstance(l, dict)]
    events.reverse()
    return {
        "attemptId": att.id,
        "startedAt": att.startedAt,
        "submittedAt": att.submittedAt,
        "status": att.status,
        "flagReason": att.flagReason,
        "events": events[:200],
    }


class ExamSettingsPayload(BaseModel):
    cameraEnabled: Optional[bool] = None
    autoResumeSeconds: Optional[int] = Field(default=None, ge=0, le=3600)
    autoCheckCode: Optional[bool] = None


@router.post("/exam-day/links/{code}/settings")
def update_exam_settings(
    code: str,
    payload: ExamSettingsPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Change camera / auto-resume / auto code check on an existing exam (applies on the student's next reload)."""
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    test = db.query(models.Test).filter(models.Test.id == link.testId).first()
    settings = test.settings
    for field in ("cameraEnabled", "autoResumeSeconds", "autoCheckCode"):
        value = getattr(payload, field)
        if value is not None:
            settings[field] = value
    test.settings_json = json.dumps(settings)
    db.commit()
    return _link_summary(db, link)


class ReopenSectionPayload(BaseModel):
    attemptId: str
    sectionIndex: int = Field(ge=0)


@router.post("/exam-day/links/{code}/reopen-section")
def reopen_section(
    code: str,
    payload: ReopenSectionPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Put a student back into an earlier section with its full time (e.g. a section was skipped by mistake).
    Saved answers are kept, and the exam end time is pushed back if the remaining sections would not fit."""
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    att = db.query(models.Attempt).filter(
        models.Attempt.id == payload.attemptId, models.Attempt.scheduleId == link.scheduleId
    ).first()
    if not att:
        raise HTTPException(status_code=404, detail="That student's attempt was not found in this exam.")
    if att.status not in exam_engine.ACTIVE_STATUSES:
        raise HTTPException(status_code=400, detail="This student has already submitted.")
    plan = att.questionPlan or {}
    secs = plan.get("sections") or []
    if not exam_engine.is_sequential(plan) or payload.sectionIndex >= len(secs):
        raise HTTPException(status_code=400, detail="That section does not exist in this test.")
    if payload.sectionIndex >= int(att.currentSectionIndex or 0):
        raise HTTPException(status_code=400, detail="The student has not finished that section yet.")
    now = exam_engine.utc_now()
    needed = sum(int(s.get("durationMinutes") or 0) for s in secs[payload.sectionIndex:])
    ends = models.parse_utc_iso(att.expiresAt) if att.expiresAt else None
    if ends is not None and needed:
        short = (now + datetime.timedelta(minutes=needed) - ends).total_seconds()
        if short > 0:
            exam_engine.give_extra_time(att, int(short // 60) + 1)
    att.currentSectionIndex = payload.sectionIndex
    att.sectionStartedAt = now.isoformat()
    db.commit()
    return {"attemptId": att.id, "currentSectionIndex": att.currentSectionIndex, "expiresAt": att.expiresAt}


class ExtraTimePayload(BaseModel):
    attemptId: str
    minutes: int = Field(ge=1, le=120)


@router.post("/exam-day/links/{code}/extra-time")
def give_extra_time(
    code: str,
    payload: ExtraTimePayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Give one student extra minutes (for time lost to a problem on their computer)."""
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    att = db.query(models.Attempt).filter(
        models.Attempt.id == payload.attemptId, models.Attempt.scheduleId == link.scheduleId
    ).first()
    if not att:
        raise HTTPException(status_code=404, detail="That student's attempt was not found in this exam.")
    if att.status not in exam_engine.ACTIVE_STATUSES:
        raise HTTPException(status_code=400, detail="This student has already submitted.")
    exam_engine.give_extra_time(att, payload.minutes)
    db.commit()
    return {"attemptId": att.id, "expiresAt": att.expiresAt}


@router.post("/exam-day/links/{code}/resume-all")
def resume_all_paused(
    code: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Resume every paused student in this exam at once."""
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    paused = db.query(models.Attempt).filter(
        models.Attempt.scheduleId == link.scheduleId, models.Attempt.status == "paused"
    ).all()
    for att in paused:
        exam_engine.resume_attempt(att)
    db.commit()
    return {"resumed": len(paused)}


@router.get("/exam-day/links/{code}/results.csv")
def export_results(
    code: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    rows = _roster_status(db, link)
    total = db.query(models.Test).filter(models.Test.id == link.testId).first().totalMarks
    buf = io.StringIO()
    w = csv.writer(buf)
    sec_titles: List[str] = []
    for r in rows:
        for sx in r.get("sections") or []:
            if sx["title"] not in sec_titles:
                sec_titles.append(sx["title"])
    w.writerow(["Roll No", "Name", "Year", "Branch", "Status", "Score", "Out of", "Percentage"]
               + [f"{t} marks" for t in sec_titles]
               + ["Answered", "Coding tests passed", "Strikes", "Warnings (tab/window/fullscreen)", "Flagged", "Flag reason", "Started", "Submitted"])
    labels = {"not_started": "Absent / not started", "in_progress": "In progress", "paused": "Paused", "submitted": "Submitted"}
    for r in rows:
        w.writerow([
            r["rollNo"], r["name"], r["year"], r["branch"], labels.get(r["status"], r["status"]),
            "" if r["score"] is None else r["score"], total,
            "" if r["percentage"] is None else round(r["percentage"], 2),
        ] + [
            next(("" if sx["marks"] is None else sx["marks"] for sx in r.get("sections") or [] if sx["title"] == t), "")
            for t in sec_titles
        ] + [
            f'{r.get("answeredCount", 0)}/{r.get("questionCount", 0)}' if r["attemptId"] else "",
            "" if r["codeTestsTotal"] is None else f'{r["codeTestsPassed"]}/{r["codeTestsTotal"]}',
            r["strikes"], ", ".join(f"{k} {v}" for k, v in (r.get("warnings") or {}).items()),
            "Yes" if r["flagged"] else "", r["flagReason"] or "",
            r["startedAt"] or "", r["submittedAt"] or "",
        ])
    filename = re.sub(r"[^A-Za-z0-9._-]+", "_", f"{link.title}_{link.code}_results.csv")
    return StreamingResponse(
        iter(["\ufeff" + buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/exam-day/links/{code}/check-code")
def check_coding_answers(
    code: str,
    payload: CheckCodePayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles(*STAFF)),
):
    """Run submitted coding answers against each question's test cases on Judge0.

    Works through a few answers per call so no request runs long; the page calls again until
    `remaining` is 0. Answers already checked are skipped unless `restart` is set.
    """
    link = _get_link(db, code)
    _require_link_owner(link, current_user, db)
    key = code_router._get_key(db)
    if not key:
        raise HTTPException(status_code=400, detail="Save the Judge0 key on the Exam Day page first.")

    attempts = (
        db.query(models.Attempt)
        .filter(models.Attempt.scheduleId == link.scheduleId,
                models.Attempt.status.notin_(exam_engine.ACTIVE_STATUSES)).all()
    )
    pending = []  # (attempt, question, answer, max marks)
    q_cache: Dict[str, Optional[models.Question]] = {}
    for att in attempts:
        for entry in exam_engine.plan_entries(att.questionPlan):
            qid = entry["questionId"]
            if qid not in q_cache:
                q_cache[qid] = db.query(models.Question).filter(models.Question.id == qid).first()
            q = q_cache[qid]
            if not q or not code_grading.is_coding_question(q):
                continue
            ans = db.query(models.Answer).filter(
                models.Answer.attemptId == att.id, models.Answer.questionId == qid
            ).first()
            if not ans:
                continue  # not answered: nothing to run
            prev = code_grading.stored_results(ans)
            if payload.restart and prev and not prev.get("pending"):
                # Keep whether the marks were given automatically, so a re-check can update them
                ans.testResults_json = json.dumps({"pending": True, "autoMarks": bool(prev.get("autoMarks"))})
                prev = code_grading.stored_results(ans)
            if prev and prev.get("claimedAt") and not payload.restart:
                # The automatic check is scoring this one right now: don't pay for it twice
                try:
                    claimed_at = datetime.datetime.fromisoformat(prev["claimedAt"])
                    if (datetime.datetime.now(datetime.timezone.utc) - claimed_at).total_seconds() < 300:
                        continue
                except (TypeError, ValueError):
                    pass
            if prev is None or prev.get("pending"):
                pending.append((att, q, ans, float(entry.get("marks") or q.marks or 1.0)))
    if payload.restart:
        db.commit()

    run = lambda language, source, stdin: code_router.run_on_judge0(key, language, source, stdin)
    checked, error = 0, None
    touched = {}
    for att, q, ans, max_marks in pending[: payload.batchSize]:
        try:
            result = code_grading.check_answer(run, q, ans.subjectiveText or "")
        except HTTPException as e:
            error = e.detail
            break
        prev = code_grading.stored_results(ans)
        auto_marked_before = bool(prev and prev.get("autoMarks"))
        if payload.applyMarks and result["total"] and (ans.marksAwarded is None or auto_marked_before):
            ans.marksAwarded = round(max_marks * result["passed"] / result["total"], 2)
            result["autoMarks"] = True
        ans.testResults_json = json.dumps(result)
        touched[att.id] = att
        checked += 1
    for att in touched.values():
        exam_engine.grade_attempt(db, att)
    db.commit()
    return {
        "checked": checked,
        "remaining": len(pending) - checked,
        "submittedAttempts": len(attempts),
        "error": error,
    }


# ---------------------------------------------------------------------------
# Public (students)
# ---------------------------------------------------------------------------

@router.get("/open-exam/{code}")
def open_exam_info(code: str, db: Session = Depends(get_db)):
    link = _get_link(db, code)
    s = _link_summary(db, link)
    return {k: s[k] for k in ("code", "title", "batchLabel", "isOpen", "durationMinutes", "questionsPerStudent", "totalMarks", "openEntry")}


@router.post("/open-exam/{code}/enter")
def enter_open_exam(code: str, payload: EnterPayload, db: Session = Depends(get_db)):
    link = _get_link(db, code)
    roll = _norm_roll(payload.rollNo)
    if not roll:
        raise HTTPException(status_code=400, detail="Enter your roll number.")

    profile = (
        db.query(models.StudentProfile)
        .join(models.ScheduleStudentTarget, models.ScheduleStudentTarget.studentId == models.StudentProfile.userId)
        .filter(
            models.ScheduleStudentTarget.scheduleId == link.scheduleId,
            func.upper(models.StudentProfile.studentNumber) == roll,
        )
        .first()
    )
    if not profile:
        test = db.query(models.Test).filter(models.Test.id == link.testId).first()
        if _open_entry(test):
            if not link.isOpen:
                raise HTTPException(status_code=403, detail="The test has not started yet. Please wait for your invigilator to open it, then try again.")
            if len(roll) > 50:
                raise HTTPException(status_code=400, detail="That roll number is too long.")
            _add_roster(db, link, [RosterEntry(rollNo=roll, name=(payload.name or "").strip() or None)])
            db.commit()
            profile = (
                db.query(models.StudentProfile)
                .join(models.ScheduleStudentTarget, models.ScheduleStudentTarget.studentId == models.StudentProfile.userId)
                .filter(
                    models.ScheduleStudentTarget.scheduleId == link.scheduleId,
                    func.upper(models.StudentProfile.studentNumber) == roll,
                )
                .first()
            )
    if not profile:
        raise HTTPException(
            status_code=403,
            detail="This roll number is not on the attendance list for this test. Please tell your invigilator.",
        )
    user = profile.user
    if payload.year or payload.branch:
        _save_entry_info(db, link.scheduleId, user.id, payload.year, payload.branch)
    if (user.status or "active").lower() != "active":
        raise HTTPException(status_code=403, detail="Your account is not active. Please tell your invigilator.")

    attempt = (
        db.query(models.Attempt)
        .filter(models.Attempt.scheduleId == link.scheduleId, models.Attempt.studentId == user.id)
        .order_by(models.Attempt.startedAt.desc())
        .first()
    )
    if attempt and attempt.status not in exam_engine.ACTIVE_STATUSES:
        raise HTTPException(status_code=409, detail="You have already submitted this test.")
    if not link.isOpen and not attempt:
        raise HTTPException(status_code=403, detail="The test has not started yet. Please wait for your invigilator to open it, then try again.")

    user.lastLoginAt = models.get_utc_now()
    db.commit()
    token = create_access_token({"sub": user.id, "role": user.role})
    return {
        "token": token,
        "user": {
            "id": user.id,
            "email": user.email,
            "role": user.role,
            "name": user.name,
            "studentId": user.studentId,
        },
        "testId": link.testId,
        "scheduleId": link.scheduleId,
        "resuming": bool(attempt),
    }
