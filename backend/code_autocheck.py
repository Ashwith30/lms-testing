"""Background check of submitted coding answers against each question's hidden test cases.

Runs a small batch every few seconds on each server. An answer is claimed with an atomic
UPDATE (testResults_json NULL -> pending) before it is run, so several servers never check
the same answer twice. Only exams whose settings have autoCheckCode on are checked, and only
when a Judge0 key is saved.
"""
import datetime
from sqlalchemy import and_, or_
import time
import json
import logging
from typing import Dict, List, Optional

from sqlalchemy import or_
from sqlalchemy.orm import Session

import code_grading
import exam_engine
import models
from routers import code_router

logger = logging.getLogger("lms.code_autocheck")

CLAIM = json.dumps({"pending": True, "autoMarks": True, "auto": True})
LOOKBACK_DAYS = 3
# After a Judge0 error (quota, rate limit, bad key) this server stops auto-checking for a while,
# so a failing key can't turn into a steady stream of calls.
ERROR_BACKOFF_SECONDS = 300
_paused_until = 0.0
# Simulation / load-test students: never spend Judge0 runs scoring them
TEST_ROLL_PREFIXES = ("LOADTEST", "AVN1LT", "AVN2LT", "LT22")


def _coding_question_ids(db: Session) -> List[str]:
    rows = (
        db.query(models.Question)
        .filter(models.Question.type.in_(["SUBJECTIVE", "subjective", "Subjective"]),
                or_(models.Question.explanation.ilike("%expected output%"),
                    models.Question.explanation.ilike("%expected:%")))
        .all()
    )
    return [q.id for q in rows if code_grading.is_coding_question(q)]


def _max_marks(att: models.Attempt, q: models.Question) -> float:
    for entry in exam_engine.plan_entries(att.questionPlan):
        if entry["questionId"] == q.id:
            return float(entry.get("marks") or q.marks or 1.0)
    return float(q.marks or 1.0)


def run_batch(db: Session, limit: int = 4) -> int:
    """Check up to `limit` answers. Returns how many were checked."""
    global _paused_until
    if time.monotonic() < _paused_until:
        return 0
    key = code_router._get_key(db)
    if not key:
        return 0
    qids = _coding_question_ids(db)
    if not qids:
        return 0
    since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=LOOKBACK_DAYS)).isoformat()
    # Only exams with autoCheckCode on. Filter in SQL: otherwise unchecked answers from other exams
    # fill the batch every time and the ones we want are never reached.
    test_ids = [
        t.id for t in db.query(models.Test).filter(models.Test.settings_json.like('%"autoCheckCode": true%')).all()
        if t.settings.get("autoCheckCode")
    ]
    if not test_ids:
        return 0
    candidates = (
        db.query(models.Answer, models.Attempt)
        .join(models.Attempt, models.Attempt.id == models.Answer.attemptId)
        .filter(models.Attempt.testId.in_(test_ids),
                models.Answer.questionId.in_(qids),
                models.Answer.testResults_json.is_(None),
                models.Attempt.status.notin_(exam_engine.ACTIVE_STATUSES),
                models.Attempt.submittedAt.isnot(None),
                models.Attempt.submittedAt >= since)
        .outerjoin(models.StudentProfile, models.StudentProfile.userId == models.Attempt.studentId)
        .filter(or_(models.StudentProfile.studentNumber.is_(None),
                    and_(*[~models.StudentProfile.studentNumber.like(f"{p}%") for p in TEST_ROLL_PREFIXES])))
        .limit(limit * 5)
        .all()
    )
    tests: Dict[str, Optional[models.Test]] = {}
    checked = 0
    touched: Dict[str, models.Attempt] = {}
    run = lambda language, source, stdin: code_router.run_on_judge0(key, language, source, stdin)
    for ans, att in candidates:
        if checked >= limit:
            break
        if att.id not in tests:
            tests[att.id] = exam_engine.get_attempt_test(db, att)
        test = tests[att.id]
        if not test or not test.settings.get("autoCheckCode"):
            continue
        # Claim it: only one server gets rowcount 1
        claim = json.dumps({"pending": True, "autoMarks": True, "auto": True,
                            "claimedAt": datetime.datetime.now(datetime.timezone.utc).isoformat()})
        claimed = (
            db.query(models.Answer)
            .filter(models.Answer.id == ans.id, models.Answer.testResults_json.is_(None))
            .update({models.Answer.testResults_json: claim}, synchronize_session=False)
        )
        db.commit()
        if not claimed:
            continue
        q = db.query(models.Question).filter(models.Question.id == ans.questionId).first()
        try:
            result = code_grading.check_answer(run, q, ans.subjectiveText or "")
        except Exception as exc:  # runner busy / quota: give the answer back so the next round retries it
            logger.warning("Auto code check stopped: %s", getattr(exc, "detail", exc))
            db.rollback()
            db.query(models.Answer).filter(
                models.Answer.id == ans.id, models.Answer.testResults_json == claim
            ).update({models.Answer.testResults_json: None}, synchronize_session=False)
            db.commit()
            _paused_until = time.monotonic() + ERROR_BACKOFF_SECONDS
            break
        db.refresh(ans)
        if result["total"] and ans.marksAwarded is None:
            ans.marksAwarded = round(_max_marks(att, q) * result["passed"] / result["total"], 2)
            result["autoMarks"] = True
        ans.testResults_json = json.dumps(result)
        touched[att.id] = att
        checked += 1
        db.commit()
    for att in touched.values():
        exam_engine.grade_attempt(db, att)
    if touched:
        db.commit()
    return checked
