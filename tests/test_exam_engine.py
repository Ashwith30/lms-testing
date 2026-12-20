"""
Exam engine (phase 1) test suite:
sections and section timers, per-student random papers, option shuffling,
fill-in-the-blank and written answers, per-section marks and negative marking,
server-counted strikes (warn -> pause at 3 -> auto-submit at 5), trainer resume,
written-answer marking, and the deadline sweeper.
"""
import datetime
import json
import os
import sys
import tempfile
import threading
import time

import requests
import uvicorn

os.environ.setdefault("DISABLE_ATTEMPT_SWEEPER", "1")

_curr_dir = os.path.dirname(os.path.abspath(__file__))
backend_dir = os.path.abspath(os.path.join(_curr_dir, "..", "backend"))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

import models
import exam_engine
from auth import create_access_token, hash_password
from database import get_db
from main import app

PASSED = 0


def check(cond, label):
    global PASSED
    if not cond:
        raise AssertionError(f"FAILED: {label}")
    PASSED += 1
    print(f"  [ok] {label}")


def iso_ago(**kwargs):
    return (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(**kwargs)).isoformat()


def run_tests():
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tmp:
        db_path = tmp.name
    engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _fk(dbapi_connection, _record):
        cur = dbapi_connection.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    models.Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)

    def override_get_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    # ---------------- Seed ----------------
    db = Session()
    pwd = hash_password("Password123!")
    trainer_id = "u-ee-trainer"
    students = ["u-ee-s1", "u-ee-s2", "u-ee-s3", "u-ee-s4"]
    db.add(models.User(id=trainer_id, email="ee_trainer@lms.com", role="trainer", password_hash=pwd, status="active"))
    for sid in students:
        db.add(models.User(id=sid, email=f"{sid}@lms.com", role="student", password_hash=pwd, status="active"))
    db.commit()

    bank_id = "qb-ee"
    db.add(models.QuestionBank(id=bank_id, name="Exam engine bank", ownerId=trainer_id))
    db.commit()

    mcq_ids = []
    for i in range(10):
        qid = f"q-ee-mcq-{i}"
        mcq_ids.append(qid)
        db.add(models.Question(id=qid, questionBankId=bank_id, text=f"MCQ {i}", type="MCQ", marks=1.0, difficulty="Easy"))
        db.flush()
        for j, letter in enumerate("ABCD"):
            db.add(models.QuestionOption(
                id=f"opt-ee-{i}-{letter}", questionId=qid, optionText=f"Q{i} option {letter}",
                isCorrect=(letter == "A"), orderIndex=j,
            ))
    db.add(models.Question(id="q-ee-fb-1", questionBankId=bank_id, text="Capital of France is ____", type="FILL_BLANK",
                           marks=1.0, difficulty="Easy", answerKey_json=json.dumps(["Paris"])))
    db.add(models.Question(id="q-ee-fb-2", questionBankId=bank_id, text="2 + 2 = ____", type="FILL_BLANK",
                           marks=1.0, difficulty="Easy", answerKey_json=json.dumps(["4", "four"])))
    db.add(models.Question(id="q-ee-wr-1", questionBankId=bank_id, text="Explain normalisation.", type="SUBJECTIVE",
                           marks=2.0, difficulty="Medium"))
    db.commit()

    test_id = "t-ee-main"
    db.add(models.Test(
        id=test_id, title="Exam engine test", authorId=trainer_id, status="Published",
        settings_json=json.dumps({"duration": 60, "randomizeOptions": True}),
    ))
    db.commit()
    sched_id = "s-ee-main"
    db.add(models.Schedule(id=sched_id, testId=test_id, startTime="2020-01-01T00:00:00+00:00",
                           endTime="2099-01-01T00:00:00+00:00", attemptsAllowed=1))
    db.commit()
    db.close()

    # ---------------- Server ----------------
    port = 8913
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    threading.Thread(target=server.run, daemon=True).start()
    base = f"http://127.0.0.1:{port}/api"
    for _ in range(50):
        try:
            requests.get(f"{base}/health", timeout=0.5)
            break
        except Exception:
            time.sleep(0.1)

    def hdr(uid, role):
        return {"Authorization": f"Bearer {create_access_token(data={'sub': uid, 'role': role})}"}

    H_T = hdr(trainer_id, "trainer")
    H = {sid: hdr(sid, "student") for sid in students}

    def set_attempt(att_id, **fields):
        s = Session()
        att = s.query(models.Attempt).filter(models.Attempt.id == att_id).first()
        for k, v in fields.items():
            setattr(att, k, v)
        s.commit()
        s.close()

    # ---------------- 1. Sections ----------------
    print("\n1. Test builder sections")
    r = requests.put(f"{base}/tests/{test_id}/sections", headers=H_T, json={"sections": [
        {"title": "Aptitude", "durationMinutes": 1, "questionCount": 5, "marksPerQuestion": 2,
         "negativeMarks": 1, "shuffleQuestions": True, "questionIds": mcq_ids},
        {"title": "Written", "durationMinutes": 10, "shuffleQuestions": False,
         "questionIds": ["q-ee-fb-1", "q-ee-fb-2", "q-ee-wr-1"]},
    ]})
    check(r.status_code == 200, f"trainer saves two sections ({r.status_code} {r.text[:200]})")
    check([s["title"] for s in r.json()] == ["Aptitude", "Written"], "sections come back in order")
    r = requests.put(f"{base}/tests/{test_id}/sections", headers=H["u-ee-s1"], json={"sections": []})
    check(r.status_code == 403, "students cannot edit sections")
    r = requests.put(f"{base}/tests/{test_id}/sections", headers=H_T, json={"sections": [
        {"title": "Too many", "questionCount": 50, "questionIds": mcq_ids}]})
    check(r.status_code == 400, "drawing more questions than the pool is rejected")
    s = Session()
    t = s.get(models.Test, test_id)
    check(len(t.sections) == 2, "bad update left the saved sections alone")
    check(t.totalMarks == 14.0, f"total marks follow the sections (got {t.totalMarks})")
    check(t.settings["duration"] == 11, "test duration is the sum of the section timers")
    s.close()

    # ---------------- 2. Per-student papers ----------------
    print("\n2. Per-student random papers")
    r = requests.get(f"{base}/tests/{test_id}/attempt-questions?scheduleId={sched_id}", headers=H["u-ee-s1"])
    check(r.status_code == 200, "student can preview their paper before starting")
    preview_ids = [q["id"] for q in r.json()]
    check(len(preview_ids) == 8, f"preview has only this student's 8 questions, not the pool of 13 (got {len(preview_ids)})")

    r = requests.post(f"{base}/attempts", headers=H["u-ee-s1"], json={"testId": test_id, "scheduleId": sched_id})
    check(r.status_code == 200, f"student 1 starts ({r.status_code} {r.text[:200]})")
    att1 = r.json()["id"]
    paper1 = requests.get(f"{base}/attempts/{att1}/paper", headers=H["u-ee-s1"]).json()
    ids1 = [q["id"] for q in paper1["questions"]]
    check(ids1 == preview_ids, "the started paper matches the preview")
    check(len([q for q in paper1["questions"] if q["sectionIndex"] == 0]) == 5, "section 1 draws 5 of 10 questions")
    check(all(q["marks"] == 2.0 and q["negativeMarks"] == 1.0 for q in paper1["questions"] if q["sectionIndex"] == 0),
          "section marks and negative marks applied")
    check(paper1["sequentialSections"] and paper1["currentSectionIndex"] == 0, "timed sections run in order, starting at 1")
    check(all("isCorrect" not in json.dumps(q) and "answerKey" not in json.dumps(q) for q in paper1["questions"]),
          "no answer keys in the paper")
    fb = next(q for q in paper1["questions"] if q["id"] == "q-ee-fb-1")
    check(fb["options"] == {} and fb["type"] == "FILL_BLANK", "fill-in-the-blank has no options")

    r = requests.post(f"{base}/attempts", headers=H["u-ee-s2"], json={"testId": test_id, "scheduleId": sched_id})
    att2 = r.json()["id"]
    paper2 = requests.get(f"{base}/attempts/{att2}/paper", headers=H["u-ee-s2"]).json()
    sec1_a = [q["id"] for q in paper1["questions"] if q["sectionIndex"] == 0]
    sec1_b = [q["id"] for q in paper2["questions"] if q["sectionIndex"] == 0]
    check(sec1_a != sec1_b, "two students get different question sets or orders")
    orders = [list(q["options"].keys()) for q in paper1["questions"] + paper2["questions"] if q["type"] == "MCQ"]
    check(any(o != ["A", "B", "C", "D"] for o in orders), "option order is shuffled")

    r = requests.post(f"{base}/attempts", headers=H["u-ee-s1"], json={"testId": test_id, "scheduleId": sched_id})
    check(r.json()["id"] == att1, "reopening resumes the same attempt")
    again = requests.get(f"{base}/attempts/{att1}/paper", headers=H["u-ee-s1"]).json()
    check([q["id"] for q in again["questions"]] == ids1, "resumed paper is unchanged")

    # ---------------- 3. Section locking & answers ----------------
    print("\n3. Section timers and answers")
    def sync(att, sid, qid, **body):
        return requests.post(f"{base}/attempts/{att}/sync-answer", headers=H[sid], json={"questionId": qid, **body})

    r = sync(att1, "u-ee-s1", "q-ee-fb-1", textAnswer="paris")
    check(r.status_code == 409, "cannot answer section 2 while on section 1")
    r = sync(att1, "u-ee-s1", "q-ee-mcq-0" if "q-ee-mcq-0" not in ids1 else next(m for m in mcq_ids if m not in ids1), selectedOption="A")
    check(r.status_code in (400, 409), "cannot answer a question that is not in your paper")

    s1_mcqs = sec1_a
    for qid in s1_mcqs[:3]:
        check(sync(att1, "u-ee-s1", qid, selectedOption="A", status="answered").status_code == 200, f"answer {qid} correctly")
    check(sync(att1, "u-ee-s1", s1_mcqs[3], selectedOption="B", status="answered").status_code == 200, "answer one wrong")

    r = requests.post(f"{base}/attempts/{att1}/sections/next", headers=H["u-ee-s1"])
    check(r.status_code == 200 and r.json()["currentSectionIndex"] == 1, "move on to section 2")
    r = sync(att1, "u-ee-s1", s1_mcqs[4], selectedOption="A")
    check(r.status_code == 409, "section 1 is locked after moving on")
    check(sync(att1, "u-ee-s1", "q-ee-fb-1", textAnswer="  PARIS ").status_code == 200, "fill-in-the-blank saved")
    check(sync(att1, "u-ee-s1", "q-ee-fb-2", textAnswer="5").status_code == 200, "wrong fill-in-the-blank saved")
    check(sync(att1, "u-ee-s1", "q-ee-wr-1", textAnswer="Splitting tables to remove redundancy.").status_code == 200,
          "written answer saved")
    a = requests.get(f"{base}/attempts/{att1}", headers=H["u-ee-s1"]).json()
    check(a["answers"]["q-ee-wr-1"]["textAnswer"].startswith("Splitting"), "written answer comes back on resume")

    # ---------------- 4. Strikes ----------------
    print("\n4. Proctoring strikes")
    def violate(att, sid, vtype="TAB_SWITCH"):
        return requests.post(f"{base}/attempts/{att}/violations", headers=H[sid], json={"type": vtype, "reason": "test"}).json()

    r = violate(att1, "u-ee-s1")
    check(r["action"] == "warn" and r["strikes"] == 1, "strike 1 is a warning")
    r = violate(att1, "u-ee-s1", "WINDOW_BLUR")
    check(r["counted"] is False and r["strikes"] == 1, "events within 3 seconds count once")
    set_attempt(att1, lastStrikeAt=iso_ago(seconds=10))
    r = violate(att1, "u-ee-s1")
    check(r["action"] == "warn" and r["strikes"] == 2, "strike 2 is a warning")
    set_attempt(att1, lastStrikeAt=iso_ago(seconds=10))
    r = violate(att1, "u-ee-s1", "MULTIPLE_SCREENS")
    check(r["action"] == "paused" and r["status"] == "paused", "strike 3 pauses the test")
    check(sync(att1, "u-ee-s1", "q-ee-fb-2", textAnswer="4").status_code == 409, "answers are blocked while paused")
    r = violate(att1, "u-ee-s1")
    check(r["action"] == "paused" and r["strikes"] == 3, "events while paused are logged but not counted")
    flagged = requests.get(f"{base}/schedules/{sched_id}/flagged", headers=H_T).json()
    check(any(f["attemptId"] == att1 and f["status"] == "paused" for f in flagged), "trainer sees the paused attempt")
    r = requests.post(f"{base}/attempts/{att1}/resume", headers=H["u-ee-s1"], json={})
    check(r.status_code == 403, "a student cannot resume themselves")
    set_attempt(att1, pausedAt=iso_ago(seconds=120))
    before = requests.get(f"{base}/attempts/{att1}", headers=H["u-ee-s1"]).json()["expiresAt"]
    r = requests.post(f"{base}/attempts/{att1}/resume", headers=H_T, json={})
    check(r.status_code == 200 and r.json()["status"] == "in_progress", "trainer resumes the test")
    after = r.json()["expiresAt"]
    gained = (models.parse_utc_iso(after) - models.parse_utc_iso(before)).total_seconds()
    check(110 <= gained <= 130, f"time spent paused is given back ({gained:.0f}s)")
    set_attempt(att1, lastStrikeAt=iso_ago(seconds=10))
    r = violate(att1, "u-ee-s1")
    check(r["action"] == "warn" and r["strikes"] == 4, "strike 4 after resume is a warning")

    # ---------------- 5. Grading ----------------
    print("\n5. Grading")
    r = requests.post(f"{base}/attempts/{att1}/submit", headers=H["u-ee-s1"], json={})
    check(r.status_code == 200, f"student submits ({r.status_code} {r.text[:200]})")
    res = r.json()
    # 3 right x 2 = 6, 1 wrong x -1 = 5; fill blank 1 right = 1 -> 6 of 14; written pending
    check(res["score"] == 6.0, f"score uses section marks, negative marks and fill-in-the-blank (got {res['score']})")
    check(res["gradingStatus"] == "pending_manual", "written answer waits for the trainer")
    r = requests.post(f"{base}/attempts/{att1}/submit", headers=H["u-ee-s1"], json={})
    check(r.status_code == 400, "a student can only submit once")
    written = requests.get(f"{base}/attempts/{att1}/written-answers", headers=H_T).json()
    check(len(written) == 1 and written[0]["maxMarks"] == 2.0, "trainer sees the written answer")
    r = requests.post(f"{base}/attempts/{att1}/grade-written", headers=H_T, json={"questionId": "q-ee-wr-1", "marks": 3})
    check(r.status_code == 400, "marks above the maximum are rejected")
    r = requests.post(f"{base}/attempts/{att1}/grade-written", headers=H_T, json={"questionId": "q-ee-wr-1", "marks": 1.5})
    check(r.status_code == 200 and r.json()["score"] == 7.5 and r.json()["gradingStatus"] == "complete",
          "trainer marks the written answer and the score updates")
    review = requests.get(f"{base}/attempts/{att1}/review", headers=H["u-ee-s1"]).json()
    check(len(review) == 8, "review shows only this student's paper")
    fb_review = next(q for q in review if q["id"] == "q-ee-fb-2")
    check(fb_review["textAnswer"] == "5" and "4" in fb_review["acceptedAnswers"], "review shows fill-in-the-blank answers")

    # ---------------- 6. Auto-submit at strike 5 ----------------
    print("\n6. Auto-submit at strike 5")
    actions = []
    for _ in range(5):
        set_attempt(att2, lastStrikeAt=iso_ago(seconds=10))
        r = violate(att2, "u-ee-s2")
        actions.append(r["action"])
        if r["action"] == "paused":
            requests.post(f"{base}/attempts/{att2}/resume", headers=H_T, json={})
    check(actions == ["warn", "warn", "paused", "warn", "auto_submitted"], f"warn, warn, pause, warn, submit ({actions})")
    a2 = requests.get(f"{base}/attempts/{att2}", headers=H["u-ee-s2"]).json()
    check(a2["status"] == "auto_submitted" and a2["flagged"], "attempt is auto-submitted and flagged for review")
    check(a2["proctoringSummary"]["autoSubmittedDueToViolation"], "summary records the reason")

    # ---------------- 7. Section timer runs out ----------------
    print("\n7. Section timer and deadline sweeper")
    r = requests.post(f"{base}/attempts", headers=H["u-ee-s3"], json={"testId": test_id, "scheduleId": sched_id})
    att3 = r.json()["id"]
    set_attempt(att3, startedAt=iso_ago(minutes=2), sectionStartedAt=iso_ago(minutes=2))
    st = requests.get(f"{base}/attempts/{att3}/state", headers=H["u-ee-s3"]).json()
    check(st["currentSectionIndex"] == 1, "server moves to section 2 when section 1's time is up")

    r = requests.post(f"{base}/attempts", headers=H["u-ee-s4"], json={"testId": test_id, "scheduleId": sched_id})
    att4 = r.json()["id"]
    set_attempt(att4, startedAt=iso_ago(minutes=30), sectionStartedAt=iso_ago(minutes=30))
    s = Session()
    closed = exam_engine.sweep_expired_attempts(s)
    s.close()
    check(closed == 1, f"sweeper closes exactly the one expired attempt (closed {closed})")
    s = Session()
    check(s.get(models.Attempt, att4).status == "auto_submitted", "expired attempt is auto-submitted and graded")
    check(s.get(models.Attempt, att3).status == "in_progress", "attempt still in time is left alone")
    s.close()

    server.should_exit = True
    app.dependency_overrides.clear()
    print(f"\nALL EXAM ENGINE TESTS PASSED ({PASSED} checks)")


if __name__ == "__main__":
    run_tests()
