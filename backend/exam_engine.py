"""
Exam engine: per-student question papers, section timers, grading and proctoring strikes.

Everything here runs on the server so a modified browser cannot skip timers,
pick its own questions, or avoid being paused / auto-submitted.
"""
import datetime
import json
import random
import re
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

import models

ACTIVE_STATUSES = ("in_progress", "paused")
FINAL_STATUSES = ("submitted", "auto_submitted", "completed", "terminated_violation")

TEXT_ANSWER_TYPES = ("FILL_BLANK", "SUBJECTIVE")
SHUFFLABLE_OPTION_TYPES = ("MCQ", "MULTI_SELECT")
LETTERS = ["A", "B", "C", "D", "E", "F", "G", "H"]

DEFAULT_STRIKE_PAUSE_AT = 3
DEFAULT_STRIKE_SUBMIT_AT = 5
# Events closer together than this count as one strike (Alt+Tab fires blur + visibility + fullscreen at once)
STRIKE_DEBOUNCE_SECONDS = 3
# Guesses that misfire on normal setups (browser zoom, docked dev tools, wide scrollbars): logged for
# the invigilator but never counted as strikes. Every clear cheating signal still counts.
# Camera checks are log-only (2026-12-21): lab cameras are unreliable, so they never strike, pause or submit.
LOG_ONLY_VIOLATIONS = {
    "SIDE_PANEL_SUSPECTED", "FACE_MISSING", "MULTIPLE_FACES", "PHONE_DETECTED", "CAMERA_DENIED", "CAMERA_OFF",
    # Blocked actions are already stopped by the page, and lab PCs reload / have extra screens:
    # log them for the invigilator but only real attempts to leave the test count as strikes.
    "CONTEXT_MENU_BLOCKED", "SHORTCUT_BLOCKED", "PAGE_RELOAD", "MULTIPLE_SCREENS",
}
MAX_TEXT_ANSWER_LENGTH = 20000
MAX_VIOLATION_LOGS_STORED = 200
# A paused attempt nobody resumes is auto-submitted this long after its schedule closes
PAUSED_ABANDON_GRACE_MINUTES = 30


def utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def get_attempt_test(db: Session, att: models.Attempt) -> Optional[models.Test]:
    if att.schedule and att.schedule.test:
        return att.schedule.test
    if att.testId:
        return db.query(models.Test).filter(models.Test.id == att.testId).first()
    return None


def strike_policy(test: Optional[models.Test]) -> Dict[str, int]:
    settings = test.settings if test else {}
    pause_at = int(settings.get("strikePauseAt") or DEFAULT_STRIKE_PAUSE_AT)
    submit_at = int(settings.get("strikeSubmitAt") or DEFAULT_STRIKE_SUBMIT_AT)
    if submit_at < pause_at:
        submit_at = pause_at
    return {"pauseAt": pause_at, "submitAt": submit_at}


# ---------------------------------------------------------------------------
# Question paper (plan)
# ---------------------------------------------------------------------------

def _negative_for(test: models.Test, section: Optional[models.TestSection], marks: float) -> float:
    if section is not None and section.negativeMarks is not None:
        return max(0.0, float(section.negativeMarks))
    settings = test.settings or {}
    if not settings.get("negativeMarking"):
        return 0.0
    explicit = settings.get("negativeMarkValue")
    if explicit is not None:
        try:
            return max(0.0, float(explicit))
        except (TypeError, ValueError):
            pass
    # Historical behaviour: a quarter of the question's marks
    return round(0.25 * marks, 4)


def build_question_plan(db: Session, test: models.Test, seed: str) -> Dict[str, Any]:
    """Draw and shuffle this student's paper. Deterministic for a given seed (the attempt id)."""
    rng = random.Random(seed)
    settings = test.settings or {}
    test_questions = sorted(test.test_questions or [], key=lambda tq: tq.orderIndex or 0)
    question_ids = [tq.questionId for tq in test_questions]
    questions = {
        q.id: q for q in db.query(models.Question).filter(models.Question.id.in_(question_ids)).all()
    } if question_ids else {}

    sections = list(test.sections or [])
    groups = []  # (section or None, title, pool)
    if sections:
        known_ids = {s.id for s in sections}
        for sec in sections:
            pool = [tq for tq in test_questions if tq.sectionId == sec.id]
            groups.append((sec, sec.title, pool))
        leftovers = [tq for tq in test_questions if tq.sectionId not in known_ids]
        if leftovers:
            groups.append((None, "General", leftovers))
    else:
        groups.append((None, test.title or "Questions", test_questions))

    plan_sections = []
    for sec, title, pool in groups:
        pool = [tq for tq in pool if tq.questionId in questions]
        if sec is not None:
            shuffle = bool(sec.shuffleQuestions)
            count = sec.questionCount
        else:
            shuffle = bool(settings.get("randomizeQuestions"))
            count = settings.get("questionsPerStudent") if not sections else None

        chosen = list(pool)
        if count and 0 < int(count) < len(chosen):
            chosen = rng.sample(chosen, int(count))
            if not shuffle:
                chosen.sort(key=lambda tq: tq.orderIndex or 0)
        elif shuffle:
            rng.shuffle(chosen)

        entries = []
        for tq in chosen:
            q = questions[tq.questionId]
            marks = None
            if sec is not None and sec.marksPerQuestion is not None:
                marks = float(sec.marksPerQuestion)
            elif tq.marks is not None:
                marks = float(tq.marks)
            else:
                marks = float(q.marks or 1.0)
            option_order = None
            n_opts = min(len(q.question_options or []), len(LETTERS))
            if n_opts:
                option_order = LETTERS[:n_opts]
                if settings.get("randomizeOptions") and (q.type or "MCQ").upper() in SHUFFLABLE_OPTION_TYPES:
                    option_order = list(option_order)
                    rng.shuffle(option_order)
            entries.append({
                "questionId": q.id,
                "marks": marks,
                "negative": _negative_for(test, sec, marks),
                "optionOrder": option_order,
            })

        plan_sections.append({
            "id": sec.id if sec is not None else None,
            "title": title,
            "instructions": sec.instructions if sec is not None else None,
            "durationMinutes": int(sec.durationMinutes) if (sec is not None and sec.durationMinutes) else None,
            "questions": entries,
        })

    # Drop empty sections so a student never lands on a blank page
    plan_sections = [s for s in plan_sections if s["questions"]]
    return {"version": 1, "seed": seed, "sections": plan_sections}


def paper_seed(db: Session, student_id: str, schedule_id: Optional[str], fallback: str) -> str:
    """Seed for a student's paper. Stable before and after the attempt starts, new for each re-attempt."""
    if not schedule_id:
        return fallback
    done = db.query(models.Attempt).filter(
        models.Attempt.studentId == student_id,
        models.Attempt.scheduleId == schedule_id,
        models.Attempt.status.in_(FINAL_STATUSES),
    ).count()
    return f"{student_id}|{schedule_id}|{done}"


def ensure_plan(db: Session, att: models.Attempt, test: Optional[models.Test]) -> Optional[Dict[str, Any]]:
    """Return the attempt's paper, building it the first time (also covers attempts made before this feature)."""
    plan = att.questionPlan
    if plan is not None or test is None:
        return plan
    plan = build_question_plan(db, test, paper_seed(db, att.studentId, att.scheduleId, att.id))
    att.questionPlan_json = json.dumps(plan)
    if att.currentSectionIndex is None:
        att.currentSectionIndex = 0
    if not att.sectionStartedAt:
        att.sectionStartedAt = att.startedAt
    return plan


def plan_entries(plan: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    if not plan:
        return []
    out = []
    for idx, sec in enumerate(plan.get("sections") or []):
        for entry in sec.get("questions") or []:
            out.append({**entry, "sectionIndex": idx})
    return out


def plan_question_ids(plan: Optional[Dict[str, Any]]) -> set:
    return {e["questionId"] for e in plan_entries(plan)}


def is_sequential(plan: Optional[Dict[str, Any]]) -> bool:
    """Sections run one after another (locked) when any of them has its own timer."""
    return any(sec.get("durationMinutes") for sec in (plan or {}).get("sections") or [])


def _section_deadline(att: models.Attempt, section: Dict[str, Any]) -> Optional[datetime.datetime]:
    if not section.get("durationMinutes"):
        return None
    started = models.parse_utc_iso(att.sectionStartedAt or att.startedAt)
    if not started:
        return None
    return started + datetime.timedelta(minutes=int(section["durationMinutes"]))


def advance_expired_sections(att: models.Attempt, plan: Optional[Dict[str, Any]], now: Optional[datetime.datetime] = None) -> bool:
    """Move past any timed section whose time has run out. Returns True if the attempt changed."""
    if not plan or not is_sequential(plan) or att.status != "in_progress":
        return False
    now = now or utc_now()
    sections = plan.get("sections") or []
    changed = False
    idx = int(att.currentSectionIndex or 0)
    while idx < len(sections) - 1:
        deadline = _section_deadline(att, sections[idx])
        if deadline is None or now <= deadline:
            break
        idx += 1
        att.currentSectionIndex = idx
        att.sectionStartedAt = deadline.isoformat()
        changed = True
    return changed


def advance_to_next_section(att: models.Attempt, plan: Dict[str, Any]) -> bool:
    sections = plan.get("sections") or []
    idx = int(att.currentSectionIndex or 0)
    if idx >= len(sections) - 1:
        return False
    att.currentSectionIndex = idx + 1
    att.sectionStartedAt = utc_now().isoformat()
    return True


def answerable_question_ids(att: models.Attempt, plan: Optional[Dict[str, Any]]) -> set:
    if not plan:
        return set()
    if not is_sequential(plan):
        return plan_question_ids(plan)
    sections = plan.get("sections") or []
    idx = int(att.currentSectionIndex or 0)
    if idx >= len(sections):
        return set()
    current = sections[idx]
    deadline = _section_deadline(att, current)
    if deadline is not None and utc_now() > deadline + datetime.timedelta(seconds=30):
        return set()
    return {e["questionId"] for e in current.get("questions") or []}


def section_states(att: models.Attempt, plan: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = []
    sections = (plan or {}).get("sections") or []
    sequential = is_sequential(plan)
    current = int(att.currentSectionIndex or 0)
    for idx, sec in enumerate(sections):
        if not sequential:
            state = "open"
        elif idx < current:
            state = "done"
        elif idx == current:
            state = "current"
        else:
            state = "upcoming"
        ends_at = None
        if sequential and idx == current:
            deadline = _section_deadline(att, sec)
            ends_at = deadline.isoformat() if deadline else None
        out.append({
            "index": idx,
            "id": sec.get("id"),
            "title": sec.get("title"),
            "instructions": sec.get("instructions"),
            "durationMinutes": sec.get("durationMinutes"),
            "questionCount": len(sec.get("questions") or []),
            "state": state,
            "endsAt": ends_at,
        })
    return out


SAMPLE_TEST_CASES = 1  # coding: how many test cases students see; the rest stay hidden for scoring


def _sample_tests(q: models.Question) -> List[Dict[str, str]]:
    import code_grading
    if not code_grading.is_coding_question(q):
        return []
    cases = code_grading.parse_test_cases(q.explanation)[:SAMPLE_TEST_CASES]
    return [{"input": i, "expected": o} for i, o in cases]


def render_paper_questions(db: Session, plan: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Sanitised questions in this student's order. Never includes answer keys."""
    entries = plan_entries(plan)
    if not entries:
        return []
    ids = [e["questionId"] for e in entries]
    questions = {q.id: q for q in db.query(models.Question).filter(models.Question.id.in_(ids)).all()}
    sections = (plan or {}).get("sections") or []
    out = []
    for e in entries:
        q = questions.get(e["questionId"])
        if not q:
            continue
        original = {}
        for i, opt in enumerate(q.question_options or []):
            if i < len(LETTERS):
                original[LETTERS[i]] = opt.optionText
        q_type = (q.type or "MCQ").upper()
        options: Dict[str, str] = {}
        if q_type not in TEXT_ANSWER_TYPES:
            order = e.get("optionOrder") or list(original.keys())
            # Keys stay the original letters so grading is unaffected; insertion order is the shuffled order
            for letter in order:
                if letter in original:
                    options[letter] = original[letter]
        sec = sections[e["sectionIndex"]] if e["sectionIndex"] < len(sections) else {}
        out.append({
            "id": q.id,
            "type": q_type,
            "text": q.text,
            "question": q.text,
            "mediaUrl": q.mediaUrl,
            "difficulty": q.difficulty or "Medium",
            "marks": float(e.get("marks") or q.marks or 1.0),
            "negativeMarks": float(e.get("negative") or 0.0),
            "category": q.category,
            "options": options,
            "sectionIndex": e["sectionIndex"],
            "sectionId": sec.get("id"),
            "sectionTitle": sec.get("title"),
            "sampleTests": _sample_tests(q),
        })
    return out


# ---------------------------------------------------------------------------
# Grading
# ---------------------------------------------------------------------------

def _normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", (value or "").strip().lower())


def accepted_answers(q: models.Question) -> List[str]:
    if q.answerKey_json:
        try:
            parsed = json.loads(q.answerKey_json)
            if isinstance(parsed, list):
                return [str(a) for a in parsed if str(a).strip()]
            if isinstance(parsed, str) and parsed.strip():
                return [parsed]
        except Exception:
            return [q.answerKey_json]
    # Fall back to options marked correct (lets FILL_BLANK reuse the existing option table / Excel import)
    return [opt.optionText for opt in (q.question_options or []) if opt.isCorrect and opt.optionText]


def check_fill_blank(q: models.Question, text: Optional[str]) -> bool:
    if text is None or not str(text).strip():
        return False
    given = _normalize_text(str(text))
    for accepted in accepted_answers(q):
        target = _normalize_text(accepted)
        if given == target:
            return True
        try:
            if abs(float(given) - float(target)) < 1e-9:
                return True
        except ValueError:
            pass
    return False


def _has_selection(ans: Optional[models.Answer]) -> bool:
    if not ans or not ans.selectedOptionIds:
        return False
    raw = ans.selectedOptionIds.strip()
    return raw.lower() not in ("", "null", "none", "[]", "{}")


def grade_attempt(db: Session, att: models.Attempt) -> None:
    """Server-side scoring for every question type. Written answers count only once a trainer marks them."""
    from routers.attempts_router import evaluate_answer_correctness  # local import avoids a cycle

    test = get_attempt_test(db, att)
    plan = ensure_plan(db, att, test)
    answers = {a.questionId: a for a in db.query(models.Answer).filter(models.Answer.attemptId == att.id).all()}

    entries = plan_entries(plan)
    if not entries and test is None:
        # Practice attempt with no test: grade whatever was answered
        entries = [{"questionId": qid, "marks": None, "negative": 0.0} for qid in answers]

    qids = [e["questionId"] for e in entries]
    questions = {q.id: q for q in db.query(models.Question).filter(models.Question.id.in_(qids)).all()} if qids else {}

    score = 0.0
    total = 0.0
    pending_manual = False
    for e in entries:
        q = questions.get(e["questionId"])
        if not q:
            continue
        marks = float(e["marks"]) if e.get("marks") is not None else float(q.marks or 1.0)
        negative = float(e.get("negative") or 0.0)
        total += marks
        ans = answers.get(q.id)
        q_type = (q.type or "MCQ").upper()

        if q_type == "SUBJECTIVE":
            if ans and (ans.subjectiveText or "").strip():
                if ans.marksAwarded is None:
                    pending_manual = True
                    ans.isCorrect = None
                else:
                    ans.marksAwarded = max(0.0, min(marks, float(ans.marksAwarded)))
                    score += ans.marksAwarded
                    ans.isCorrect = ans.marksAwarded >= marks
            elif ans:
                ans.isCorrect = False
                ans.marksAwarded = 0.0
            continue

        if q_type == "FILL_BLANK":
            attempted = bool(ans and (ans.subjectiveText or "").strip())
            correct = attempted and check_fill_blank(q, ans.subjectiveText)
        else:
            attempted = _has_selection(ans)
            correct = False
            if attempted:
                try:
                    correct = bool(evaluate_answer_correctness(q, ans.selectedOptionIds))
                except Exception:
                    correct = False

        if correct:
            awarded = marks
        elif attempted:
            awarded = -negative
        else:
            awarded = 0.0
        score += awarded
        if ans:
            ans.isCorrect = bool(correct)
            ans.marksAwarded = awarded

    if att.reviewStatus == "zeroed":
        score = 0.0
    score = max(0.0, score)
    att.score = round(score, 2)
    att.percentage = round((score / total) * 100, 1) if total > 0 else 0.0
    att.gradingStatus = "pending_manual" if pending_manual else "complete"


def finalize_attempt(db: Session, att: models.Attempt, new_status: str = "auto_submitted") -> bool:
    """Close an active attempt exactly once (safe across workers) and grade it."""
    now_ts = models.get_utc_now()
    rows = db.query(models.Attempt).filter(
        models.Attempt.id == att.id,
        models.Attempt.status.in_(ACTIVE_STATUSES),
    ).update(
        {models.Attempt.status: new_status, models.Attempt.submittedAt: now_ts},
        synchronize_session=False,
    )
    if rows == 0:
        return False
    db.commit()
    db.refresh(att)
    grade_attempt(db, att)
    db.commit()
    return True


# ---------------------------------------------------------------------------
# Proctoring strikes
# ---------------------------------------------------------------------------

def _append_log(att: models.Attempt, log: Dict[str, Any]) -> None:
    try:
        existing = json.loads(att.violationLogs_json) if att.violationLogs_json else []
        if not isinstance(existing, list):
            existing = []
    except Exception:
        existing = []
    if len(existing) < MAX_VIOLATION_LOGS_STORED:
        existing.append(log)
    att.violationLogs_json = json.dumps(existing)


def record_violation(
    db: Session,
    att: models.Attempt,
    v_type: str,
    reason: Optional[str],
    severity: Optional[str] = None,
    snapshot_url: Optional[str] = None,
) -> Dict[str, Any]:
    """Log a proctoring event and apply the soft strike policy. Returns what the client must do next."""
    test = get_attempt_test(db, att)
    policy = strike_policy(test)
    now = utc_now()
    now_iso = now.isoformat()

    v_type = (v_type or "UNKNOWN").strip().upper()[:100]
    reason = (reason or "").strip()[:500]
    severity = (severity or "high").strip().lower()[:20]

    counted = att.status == "in_progress" and v_type not in LOG_ONLY_VIOLATIONS
    last = models.parse_utc_iso(att.lastStrikeAt) if att.lastStrikeAt else None
    if counted and last and (now - last).total_seconds() < STRIKE_DEBOUNCE_SECONDS:
        counted = False

    log = {
        "id": models.generate_uuid("viol-"),
        "timestamp": now_iso,
        "type": v_type,
        "reason": reason,
        "severity": severity,
        "snapshotUrl": snapshot_url,
        "counted": counted,
    }
    _append_log(att, log)
    db.add(models.ProctoringLog(
        id=models.generate_uuid("plog-"),
        attemptId=att.id,
        timestamp=now_iso,
        violationType=v_type,
        screenshotUrl=snapshot_url,
        severity=severity,
    ))

    action = "logged"
    if counted:
        att.strikes = int(att.strikes or 0) + 1
        att.lastStrikeAt = now_iso
        att.violations = max(int(att.violations or 0), att.strikes)
        if att.strikes >= policy["submitAt"]:
            action = "auto_submitted"
        elif att.strikes == policy["pauseAt"]:
            action = "paused"
        else:
            action = "warn"
    elif att.status == "paused":
        action = "paused"

    if action == "paused":
        if att.status == "in_progress":
            att.status = "paused"
            att.pausedAt = now_iso
        att.flagged = True
        att.reviewStatus = att.reviewStatus or "pending"
        att.flagReason = f"Paused after {att.strikes} strikes (last: {v_type})"

    _refresh_summary(att, auto_submitted=(action == "auto_submitted"))
    db.commit()

    if action == "auto_submitted":
        att.flagged = True
        att.reviewStatus = att.reviewStatus or "pending"
        att.flagReason = f"Auto-submitted after {att.strikes} strikes (last: {v_type})"
        db.commit()
        finalize_attempt(db, att, "auto_submitted")

    return {
        "action": action,
        "strikes": int(att.strikes or 0),
        "pauseAt": policy["pauseAt"],
        "submitAt": policy["submitAt"],
        "status": att.status,
        "counted": counted,
    }


def _refresh_summary(att: models.Attempt, auto_submitted: bool = False) -> None:
    try:
        logs = json.loads(att.violationLogs_json) if att.violationLogs_json else []
    except Exception:
        logs = []
    counts: Dict[str, int] = {}
    for log in logs:
        if isinstance(log, dict):
            t = str(log.get("type") or "UNKNOWN")
            counts[t] = counts.get(t, 0) + 1
    previous = {}
    if att.proctoringSummary_json:
        try:
            previous = json.loads(att.proctoringSummary_json) or {}
        except Exception:
            previous = {}
    strikes = int(att.strikes or 0)
    summary = {
        "tabSwitches": counts.get("TAB_SWITCH", 0),
        "windowBlurs": counts.get("WINDOW_BLUR", 0),
        "appSwitchGestures": counts.get("APP_SWITCH_GESTURE", 0),
        "fullscreenExits": counts.get("FULLSCREEN_EXIT", 0),
        "faceMissingIncidents": counts.get("FACE_MISSING", 0),
        "multipleFacesIncidents": counts.get("MULTIPLE_FACES", 0),
        "phoneDetectedIncidents": counts.get("PHONE_DETECTED", 0),
        "devtoolsIncidents": counts.get("DEVTOOLS_OPEN", 0),
        "shortcutsBlocked": counts.get("SHORTCUT_BLOCKED", 0),
        "pageReloads": counts.get("PAGE_RELOAD", 0),
        "multipleScreens": counts.get("MULTIPLE_SCREENS", 0),
        "sidePanelSuspected": counts.get("SIDE_PANEL_SUSPECTED", 0),
        "strikes": strikes,
        "totalViolations": max(int(att.violations or 0), strikes),
        "trustScore": max(0, 100 - strikes * 15),
        "autoSubmittedDueToViolation": bool(auto_submitted or previous.get("autoSubmittedDueToViolation")),
    }
    att.proctoringSummary_json = json.dumps(summary)


def camera_enabled(test: Optional[models.Test]) -> bool:
    """Camera proctoring on/off per exam. Exams made before this setting keep the camera on."""
    settings = test.settings if test else {}
    value = settings.get("cameraEnabled")
    return True if value is None else bool(value)


def auto_resume_seconds(test: Optional[models.Test]) -> int:
    """Seconds after which a paused attempt resumes by itself (0 = wait for a trainer)."""
    settings = test.settings if test else {}
    try:
        return max(0, int(settings.get("autoResumeSeconds") or 0))
    except (TypeError, ValueError):
        return 0


def maybe_auto_resume(db: Session, att: models.Attempt) -> bool:
    """Resume a paused attempt once its exam's auto-resume wait has passed. Returns True if resumed."""
    if att.status != "paused" or not att.pausedAt:
        return False
    wait = auto_resume_seconds(get_attempt_test(db, att))
    paused_at = models.parse_utc_iso(att.pausedAt)
    if not wait or not paused_at or (utc_now() - paused_at).total_seconds() < wait:
        return False
    resume_attempt(att)
    att.flagReason = (att.flagReason or "") + " (resumed automatically)"
    return True


def give_extra_time(att: models.Attempt, minutes: int) -> None:
    """Add minutes to a running attempt: the overall deadline and the current section both move."""
    seconds = int(minutes) * 60
    att.pausedSeconds = int(att.pausedSeconds or 0) + seconds
    if att.sectionStartedAt:
        started = models.parse_utc_iso(att.sectionStartedAt)
        if started:
            att.sectionStartedAt = (started + datetime.timedelta(seconds=seconds)).isoformat()


def resume_attempt(att: models.Attempt, clear_flag: bool = False) -> None:
    """Trainer resumes a paused attempt; the time spent paused is given back."""
    now = utc_now()
    paused_at = models.parse_utc_iso(att.pausedAt) if att.pausedAt else None
    if paused_at:
        delta = max(0, int((now - paused_at).total_seconds()))
        att.pausedSeconds = int(att.pausedSeconds or 0) + delta
        if att.sectionStartedAt:
            started = models.parse_utc_iso(att.sectionStartedAt)
            if started:
                att.sectionStartedAt = (started + datetime.timedelta(seconds=delta)).isoformat()
    att.pausedAt = None
    att.status = "in_progress"
    if clear_flag:
        att.flagged = False
        att.reviewStatus = "cleared"


# ---------------------------------------------------------------------------
# Deadline sweeper
# ---------------------------------------------------------------------------

def attempt_deadline(att: models.Attempt) -> Optional[datetime.datetime]:
    exp = models.parse_utc_iso(att.expiresAt)
    end = models.parse_utc_iso(att.schedule.endTime) if (att.schedule and att.schedule.endTime) else None
    if exp and end:
        return min(exp, end)
    return exp or end


def sweep_expired_attempts(db: Session, grace_seconds: int = 60) -> int:
    """Auto-submit attempts left open after their deadline (closed tab, lost connection, crashed browser)."""
    now = utc_now()
    closed = 0
    for att in db.query(models.Attempt).filter(models.Attempt.status.in_(ACTIVE_STATUSES)).all():
        if att.status == "paused" and maybe_auto_resume(db, att):
            db.commit()
            continue
        if att.status == "paused":
            end = models.parse_utc_iso(att.schedule.endTime) if (att.schedule and att.schedule.endTime) else None
            if not end or now <= end + datetime.timedelta(minutes=PAUSED_ABANDON_GRACE_MINUTES):
                continue
        else:
            deadline = attempt_deadline(att)
            if not deadline or now <= deadline + datetime.timedelta(seconds=grace_seconds):
                continue
        try:
            if finalize_attempt(db, att, "auto_submitted"):
                closed += 1
        except Exception:
            db.rollback()
    return closed
