"""
Exam engine endpoints: test sections, the student's own paper, section timers,
server-counted proctoring strikes, trainer resume / flag handling and written-answer marking.
"""
import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

import exam_engine
import models
from auth import check_trainer_test_access, get_current_user, require_roles
from database import get_db

router = APIRouter(prefix="/api", tags=["exam"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class SectionIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: Optional[str] = None
    title: str = Field(min_length=1, max_length=255)
    instructions: Optional[str] = None
    durationMinutes: Optional[int] = Field(default=None, ge=1, le=600)
    questionCount: Optional[int] = Field(default=None, ge=1)
    marksPerQuestion: Optional[float] = Field(default=None, ge=0)
    negativeMarks: Optional[float] = Field(default=None, ge=0)
    shuffleQuestions: bool = True
    questionIds: List[str] = []


class SectionsPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sections: List[SectionIn]


class ViolationIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: str = Field(min_length=1, max_length=100)
    reason: Optional[str] = Field(default=None, max_length=500)
    severity: Optional[str] = Field(default=None, max_length=20)
    snapshotUrl: Optional[str] = Field(default=None, max_length=2000)


class ResumeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    clearFlag: bool = False


class GradeWrittenIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    questionId: str
    marks: float = Field(ge=0)


# ---------------------------------------------------------------------------
# Access helpers
# ---------------------------------------------------------------------------

def _load_test(db: Session, test_id: str) -> models.Test:
    test = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    return test


def _require_test_manage(user: models.User, test: models.Test, db: Session) -> None:
    if user.role == "admin":
        return
    if user.role == "trainer" and check_trainer_test_access(user, test, db):
        return
    if user.role == "institution" and (test.institutionId == user.id or test.authorId == user.id):
        return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You cannot manage this assessment.")


def _load_attempt(db: Session, attempt_id: str) -> models.Attempt:
    att = db.query(models.Attempt).filter(models.Attempt.id == attempt_id).first()
    if not att:
        raise HTTPException(status_code=404, detail="Attempt not found")
    return att


def _require_own_attempt(user: models.User, att: models.Attempt) -> None:
    if user.role != "student" or att.studentId != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")


def _require_attempt_staff(user: models.User, att: models.Attempt, db: Session) -> None:
    test = exam_engine.get_attempt_test(db, att)
    if user.role == "admin":
        return
    if user.role == "trainer":
        if test is not None and check_trainer_test_access(user, test, db, schedule=att.schedule):
            return
    elif user.role == "institution":
        profile = db.query(models.StudentProfile).filter(models.StudentProfile.userId == att.studentId).first()
        own_student = bool(profile and profile.institutionId == user.id)
        own_test = bool(
            (att.schedule and att.schedule.institutionId == user.id)
            or (test and (test.institutionId == user.id or test.authorId == user.id))
        )
        if own_student or own_test:
            return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: You cannot manage this attempt.")


def _section_out(sec: models.TestSection, question_ids: List[str]) -> Dict[str, Any]:
    return {
        "id": sec.id,
        "title": sec.title,
        "instructions": sec.instructions,
        "orderIndex": sec.orderIndex,
        "durationMinutes": sec.durationMinutes,
        "questionCount": sec.questionCount,
        "marksPerQuestion": sec.marksPerQuestion,
        "negativeMarks": sec.negativeMarks,
        "shuffleQuestions": bool(sec.shuffleQuestions),
        "questionIds": question_ids,
    }


# ---------------------------------------------------------------------------
# Test sections (builder)
# ---------------------------------------------------------------------------

@router.get("/tests/{test_id}/sections")
def get_test_sections(
    test_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer")),
):
    test = _load_test(db, test_id)
    _require_test_manage(current_user, test, db)
    by_section: Dict[str, List[str]] = {}
    for tq in sorted(test.test_questions or [], key=lambda t: t.orderIndex or 0):
        if tq.sectionId:
            by_section.setdefault(tq.sectionId, []).append(tq.questionId)
    return [_section_out(sec, by_section.get(sec.id, [])) for sec in test.sections or []]


@router.put("/tests/{test_id}/sections")
def replace_test_sections(
    test_id: str,
    payload: SectionsPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer")),
):
    """Replace a test's sections. Questions listed in a section are added to the test if missing.
    Students who already started keep the paper they were given."""
    test = _load_test(db, test_id)
    _require_test_manage(current_user, test, db)

    all_qids = [qid for sec in payload.sections for qid in sec.questionIds]
    if len(all_qids) != len(set(all_qids)):
        raise HTTPException(status_code=400, detail="A question can only be in one section.")
    if all_qids:
        found = {q.id for q in db.query(models.Question.id).filter(models.Question.id.in_(all_qids)).all()}
        missing = [qid for qid in all_qids if qid not in found]
        if missing:
            raise HTTPException(status_code=400, detail=f"Unknown question ids: {', '.join(missing[:5])}")
        if current_user.role == "trainer":
            from routers.tests_router import _verify_trainer_question_ids_access
            _verify_trainer_question_ids_access(current_user, all_qids, db)

    for sec in payload.sections:
        if sec.questionCount and sec.questionCount > len(sec.questionIds):
            raise HTTPException(
                status_code=400,
                detail=f"Section '{sec.title}' draws {sec.questionCount} questions but only has {len(sec.questionIds)} in its pool.",
            )

    existing_tqs = {tq.questionId: tq for tq in test.test_questions or []}
    for tq in existing_tqs.values():
        tq.sectionId = None
    db.flush()
    for old in list(test.sections or []):
        db.delete(old)
    db.flush()

    next_order = max([tq.orderIndex or 0 for tq in existing_tqs.values()] or [-1]) + 1
    for idx, sec in enumerate(payload.sections):
        db_sec = models.TestSection(
            id=models.generate_uuid("sec-"),
            testId=test.id,
            title=sec.title.strip(),
            instructions=sec.instructions,
            orderIndex=idx,
            durationMinutes=sec.durationMinutes,
            questionCount=sec.questionCount,
            marksPerQuestion=sec.marksPerQuestion,
            negativeMarks=sec.negativeMarks,
            shuffleQuestions=sec.shuffleQuestions,
        )
        db.add(db_sec)
        db.flush()
        for qid in sec.questionIds:
            tq = existing_tqs.get(qid)
            if tq is None:
                tq = models.TestQuestion(testId=test.id, questionId=qid, orderIndex=next_order)
                next_order += 1
                db.add(tq)
                existing_tqs[qid] = tq
            tq.sectionId = db_sec.id

    # Keep the test's total marks and duration in line with what students will actually get
    db.flush()
    db.refresh(test)
    preview = exam_engine.build_question_plan(db, test, "preview")
    test.totalMarks = round(sum(e["marks"] for e in exam_engine.plan_entries(preview)), 2)
    if payload.sections and all(sec.durationMinutes for sec in payload.sections):
        settings = dict(test.settings or {})
        settings["duration"] = sum(int(sec.durationMinutes) for sec in payload.sections)
        test.settings_json = json.dumps(settings)
    db.commit()
    return get_test_sections(test_id, db, current_user)


# ---------------------------------------------------------------------------
# Student: paper, sections, strikes
# ---------------------------------------------------------------------------

def _paper_state(db: Session, att: models.Attempt) -> Dict[str, Any]:
    test = exam_engine.get_attempt_test(db, att)
    plan = exam_engine.ensure_plan(db, att, test)
    exam_engine.advance_expired_sections(att, plan)
    db.commit()
    policy = exam_engine.strike_policy(test)
    return {
        "attemptId": att.id,
        "status": att.status,
        "startedAt": att.startedAt,
        "expiresAt": att.expiresAt,
        "serverTime": models.get_utc_now(),
        "sequentialSections": exam_engine.is_sequential(plan),
        "currentSectionIndex": int(att.currentSectionIndex or 0),
        "sections": exam_engine.section_states(att, plan),
        "strikes": int(att.strikes or 0),
        "pauseAt": policy["pauseAt"],
        "submitAt": policy["submitAt"],
        "flagged": bool(att.flagged),
        "pausedAt": att.pausedAt,
        "autoResumeSeconds": exam_engine.auto_resume_seconds(test),
        "cameraEnabled": exam_engine.camera_enabled(test),
    }


@router.get("/attempts/{attempt_id}/paper")
def get_attempt_paper(
    attempt_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """The student's own drawn paper plus timer and section state, all decided by the server."""
    att = _load_attempt(db, attempt_id)
    _require_own_attempt(current_user, att)
    if att.status not in exam_engine.ACTIVE_STATUSES:
        raise HTTPException(status_code=400, detail="This attempt is already submitted.")
    state = _paper_state(db, att)
    state["questions"] = exam_engine.render_paper_questions(db, att.questionPlan)
    return state


@router.get("/attempts/{attempt_id}/state")
def get_attempt_state(
    attempt_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Light poll used by the exam page (pause / resume, section changes, strikes)."""
    att = _load_attempt(db, attempt_id)
    _require_own_attempt(current_user, att)
    if att.status not in exam_engine.ACTIVE_STATUSES:
        return {"attemptId": att.id, "status": att.status}
    if exam_engine.maybe_auto_resume(db, att):
        db.commit()
    return _paper_state(db, att)


@router.post("/attempts/{attempt_id}/sections/next")
def go_to_next_section(
    attempt_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    att = _load_attempt(db, attempt_id)
    _require_own_attempt(current_user, att)
    if att.status != "in_progress":
        raise HTTPException(status_code=409, detail="The test is not in progress.")
    plan = exam_engine.ensure_plan(db, att, exam_engine.get_attempt_test(db, att))
    if exam_engine.advance_expired_sections(att, plan):
        # The section's time had already run out, so the student is now in the next section.
        # Moving on again here would skip a whole section.
        db.commit()
        return _paper_state(db, att)
    if not plan or not exam_engine.is_sequential(plan):
        raise HTTPException(status_code=400, detail="This test does not use timed sections.")
    started = models.parse_utc_iso(att.sectionStartedAt) if att.sectionStartedAt else None
    if started and int(att.currentSectionIndex or 0) > 0 and (exam_engine.utc_now() - started).total_seconds() < 20:
        # A second click or a retried request right after moving on: don't skip the section just entered
        return _paper_state(db, att)
    if not exam_engine.advance_to_next_section(att, plan):
        db.commit()
        raise HTTPException(status_code=400, detail="You are already on the last section.")
    db.commit()
    return _paper_state(db, att)


@router.post("/attempts/{attempt_id}/violations")
def report_violation(
    attempt_id: str,
    payload: ViolationIn,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Proctoring event from the exam page. The server counts strikes and decides warn / pause / auto-submit."""
    att = _load_attempt(db, attempt_id)
    _require_own_attempt(current_user, att)
    if att.status not in exam_engine.ACTIVE_STATUSES:
        return {"action": "closed", "status": att.status, "strikes": int(att.strikes or 0)}
    return exam_engine.record_violation(
        db, att, payload.type, payload.reason, payload.severity, payload.snapshotUrl
    )


# ---------------------------------------------------------------------------
# Staff: paused / flagged attempts and written answers
# ---------------------------------------------------------------------------

@router.post("/attempts/{attempt_id}/resume")
def resume_paused_attempt(
    attempt_id: str,
    payload: ResumeIn = ResumeIn(),
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer")),
):
    att = _load_attempt(db, attempt_id)
    _require_attempt_staff(current_user, att, db)
    if att.status != "paused":
        raise HTTPException(status_code=400, detail="Only a paused attempt can be resumed.")
    exam_engine.resume_attempt(att, clear_flag=payload.clearFlag)
    db.commit()
    return {"attemptId": att.id, "status": att.status, "expiresAt": att.expiresAt, "flagged": bool(att.flagged)}


@router.get("/schedules/{schedule_id}/flagged")
def list_flagged_attempts(
    schedule_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer")),
):
    sched = db.query(models.Schedule).filter(models.Schedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
    if sched.test is None:
        raise HTTPException(status_code=404, detail="Test not found")
    _require_test_manage(current_user, sched.test, db)
    rows = db.query(models.Attempt).filter(
        models.Attempt.scheduleId == schedule_id,
        (models.Attempt.flagged == True) | (models.Attempt.status == "paused"),  # noqa: E712
    ).all()
    out = []
    for att in rows:
        user = att.student
        profile = user.student_profile if user else None
        name = f"{profile.firstName} {profile.lastName}".strip() if profile else (user.email if user else att.studentId)
        out.append({
            "attemptId": att.id,
            "studentId": att.studentId,
            "studentName": name,
            "rollNumber": profile.studentNumber if profile else None,
            "status": att.status,
            "strikes": int(att.strikes or 0),
            "flagReason": att.flagReason,
            "reviewStatus": att.reviewStatus,
            "pausedAt": att.pausedAt,
            "violationLogs": att.violationLogs,
        })
    return out


@router.post("/attempts/{attempt_id}/grade-written")
def grade_written_answer(
    attempt_id: str,
    payload: GradeWrittenIn,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer")),
):
    att = _load_attempt(db, attempt_id)
    _require_attempt_staff(current_user, att, db)
    if att.status in exam_engine.ACTIVE_STATUSES:
        raise HTTPException(status_code=400, detail="Mark written answers after the attempt is submitted.")
    plan = att.questionPlan
    entry = next((e for e in exam_engine.plan_entries(plan) if e["questionId"] == payload.questionId), None)
    if entry is None:
        raise HTTPException(status_code=400, detail="That question is not in this student's paper.")
    q = db.query(models.Question).filter(models.Question.id == payload.questionId).first()
    if not q or (q.type or "").upper() != "SUBJECTIVE":
        raise HTTPException(status_code=400, detail="Only written answers are marked by hand.")
    max_marks = float(entry.get("marks") or q.marks or 1.0)
    if payload.marks > max_marks:
        raise HTTPException(status_code=400, detail=f"Marks cannot exceed {max_marks}.")
    ans = db.query(models.Answer).filter(
        models.Answer.attemptId == att.id, models.Answer.questionId == q.id
    ).first()
    if not ans or not (ans.subjectiveText or "").strip():
        raise HTTPException(status_code=400, detail="The student did not answer this question.")
    ans.marksAwarded = float(payload.marks)
    exam_engine.grade_attempt(db, att)
    db.commit()
    return {"attemptId": att.id, "score": att.score, "percentage": att.percentage, "gradingStatus": att.gradingStatus}


@router.get("/attempts/{attempt_id}/written-answers")
def list_written_answers(
    attempt_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer")),
):
    att = _load_attempt(db, attempt_id)
    _require_attempt_staff(current_user, att, db)
    out = []
    for entry in exam_engine.plan_entries(att.questionPlan):
        q = db.query(models.Question).filter(models.Question.id == entry["questionId"]).first()
        if not q or (q.type or "").upper() != "SUBJECTIVE":
            continue
        ans = db.query(models.Answer).filter(
            models.Answer.attemptId == att.id, models.Answer.questionId == q.id
        ).first()
        out.append({
            "questionId": q.id,
            "question": q.text,
            "maxMarks": float(entry.get("marks") or q.marks or 1.0),
            "answer": ans.subjectiveText if ans else None,
            "marksAwarded": ans.marksAwarded if ans else None,
            "explanation": q.explanation,
        })
    return out
