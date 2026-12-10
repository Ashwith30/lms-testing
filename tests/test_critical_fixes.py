"""
Regression verification suite for Critical Code Review Fixes (C-03 through C-10).
Runs completely in-process against an isolated temporary SQLite DB with PRAGMA foreign_keys=ON.
"""
import datetime
import json
import os
import sys
import tempfile

_curr_dir = os.path.dirname(os.path.abspath(__file__))
backend_dir = os.path.abspath(os.path.join(_curr_dir, "..", "backend"))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

os.environ.setdefault("JWT_SECRET_KEY", "critical-fixes-test-secret-key-32bytes!")

import asyncio
import bcrypt
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

import auth
import models
import rate_limiter
from database import get_db
from main import app


class _Response:
    def __init__(self, status_code: int, body: bytes):
        self.status_code = status_code
        self.text = body.decode("utf-8", errors="replace")

    def json(self):
        return json.loads(self.text)


class ASGIClient:
    """Zero-dependency in-process ASGI test client."""
    def __init__(self, asgi_app):
        self.app = asgi_app

    def request(self, method: str, path: str, json_body=None, headers=None) -> _Response:
        if "?" in path:
            raw_path, query_string = path.split("?", 1)
        else:
            raw_path, query_string = path, ""

        body_bytes = json.dumps(json_body).encode("utf-8") if json_body is not None else b""
        req_headers = []
        if json_body is not None:
            req_headers.append((b"content-type", b"application/json"))
        for k, v in (headers or {}).items():
            req_headers.append((k.lower().encode("latin-1"), v.encode("latin-1")))

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": raw_path,
            "raw_path": raw_path.encode("latin-1"),
            "query_string": query_string.encode("latin-1"),
            "headers": req_headers,
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }

        sent_body = False
        status_code = 500
        chunks = []

        async def receive():
            nonlocal sent_body
            if not sent_body:
                sent_body = True
                return {"type": "http.request", "body": body_bytes, "more_body": False}
            return {"type": "http.disconnect"}

        async def send(message):
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = message["status"]
            elif message["type"] == "http.response.body":
                chunks.append(message.get("body", b""))

        asyncio.run(self.app(scope, receive, send))
        return _Response(status_code, b"".join(chunks))

    def get(self, path, headers=None):
        return self.request("GET", path, headers=headers)

    def post(self, path, json=None, headers=None):
        return self.request("POST", path, json_body=json, headers=headers)

    def put(self, path, json=None, headers=None):
        return self.request("PUT", path, json_body=json, headers=headers)


def run_tests():
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tmp:
        db_path = tmp.name

    test_engine = create_engine(f"sqlite:///{db_path}", connect_args={"check_same_thread": False})

    @event.listens_for(test_engine, "connect")
    def set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    models.Base.metadata.create_all(bind=test_engine)
    TestSession = sessionmaker(bind=test_engine)

    def override_get_db():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    client = ASGIClient(app)

    now_dt = datetime.datetime.now(datetime.timezone.utc)
    now_iso = now_dt.isoformat()
    past_start = (now_dt - datetime.timedelta(hours=3)).isoformat()
    past_end = (now_dt - datetime.timedelta(hours=1)).isoformat()
    future_end = (now_dt + datetime.timedelta(hours=2)).isoformat()

    db = TestSession()
    try:
        pwd = auth.hash_password("ValidPass123!")

        dept = models.Department(id="dept-1", name="CSE")
        batch_a = models.Batch(id="batch-a", departmentId="dept-1", name="Batch A")
        batch_b = models.Batch(id="batch-b", departmentId="dept-1", name="Batch B")
        db.add_all([dept, batch_a, batch_b])
        db.flush()

        users = [
            models.User(id="u-admin", email="admin@test.com", role="admin", password_hash=pwd, status="active"),
            models.User(id="u-inst-1", email="inst1@test.com", role="institution", password_hash=pwd, status="active"),
            models.User(id="u-inst-2", email="inst2@test.com", role="institution", password_hash=pwd, status="active"),
            models.User(id="u-tr-a", email="tra@test.com", role="trainer", password_hash=pwd, status="active"),
            models.User(id="u-tr-b", email="trb@test.com", role="trainer", password_hash=pwd, status="active"),
            models.User(id="u-stu-a", email="stua@test.com", role="student", password_hash=pwd, status="active"),
            models.User(id="u-stu-b", email="stub@test.com", role="student", password_hash=pwd, status="active"),
        ]
        db.add_all(users)
        db.flush()

        db.add_all([
            models.StudentProfile(userId="u-stu-a", firstName="Stu", lastName="A", primaryBatchId="batch-a", departmentId="dept-1"),
            models.StudentProfile(userId="u-stu-b", firstName="Stu", lastName="B", primaryBatchId="batch-b", departmentId="dept-1"),
        ])

        # Private question banks
        qb_a = models.QuestionBank(id="qb-a", name="Trainer A Bank", ownerId="u-tr-a", isPublic=False, createdAt=now_iso)
        qb_b = models.QuestionBank(id="qb-b", name="Trainer B Private Bank", ownerId="u-tr-b", isPublic=False, createdAt=now_iso)
        db.add_all([qb_a, qb_b])
        db.flush()

        q_a1 = models.Question(id="q-a1", questionBankId="qb-a", text="2+2?", type="MCQ", marks=2.0, difficulty="Easy")
        q_b1 = models.Question(id="q-b1", questionBankId="qb-b", text="Secret Q", type="MCQ", marks=10.0, difficulty="Hard")
        db.add_all([q_a1, q_b1])
        db.flush()

        db.add_all([
            models.QuestionOption(id="oa1", questionId="q-a1", optionText="4", isCorrect=True, orderIndex=0),
            models.QuestionOption(id="oa2", questionId="q-a1", optionText="5", isCorrect=False, orderIndex=1),
            models.QuestionOption(id="ob1", questionId="q-b1", optionText="42", isCorrect=True, orderIndex=0),
        ])

        # Tests: Published for Batch A, Draft owned by Trainer B
        t_pub = models.Test(id="t-pub", title="Batch A Exam", authorId="u-tr-a", status="Published", totalMarks=2.0, createdAt=now_iso)
        t_draft = models.Test(id="t-draft", title="Trainer B Draft", authorId="u-tr-b", status="Draft", totalMarks=10.0, createdAt=now_iso)
        db.add_all([t_pub, t_draft])
        db.flush()

        db.add_all([
            models.TestQuestion(testId="t-pub", questionId="q-a1", orderIndex=0),
            models.TestQuestion(testId="t-draft", questionId="q-b1", orderIndex=0),
        ])

        # Active schedule for Batch A + expired schedule for Batch A
        sch_active = models.Schedule(id="sch-active", testId="t-pub", startTime=past_start, endTime=future_end, durationMinutes=60, attemptsAllowed=2)
        sch_expired = models.Schedule(id="sch-expired", testId="t-pub", startTime=past_start, endTime=past_end, durationMinutes=60, attemptsAllowed=2)
        db.add_all([sch_active, sch_expired])
        db.flush()
        db.add_all([
            models.ScheduleAssignment(id="sa-1", scheduleId="sch-active", assigneeType="batch", assigneeId="batch-a"),
            models.ScheduleAssignment(id="sa-2", scheduleId="sch-expired", assigneeType="batch", assigneeId="batch-a"),
        ])

        # Unreleased draft material owned by Trainer B
        mat_b_draft = models.Material(
            id="mat-b-draft",
            title="Trainer B Draft Notes",
            type="PDF",
            contentUrl="https://example.com/notes.pdf",
            authorId="u-tr-b",
            isReleased=False,
            createdAt=now_iso,
        )
        mat_a_own = models.Material(
            id="mat-a-own",
            title="Trainer A Notes",
            type="PDF",
            contentUrl="https://example.com/a.pdf",
            authorId="u-tr-a",
            isReleased=True,
            createdAt=now_iso,
        )
        db.add_all([mat_b_draft, mat_a_own])
        db.commit()
    finally:
        db.close()

    def headers(uid, role):
        return {"Authorization": f"Bearer {auth.create_access_token({'sub': uid, 'role': role})}"}

    h_admin = headers("u-admin", "admin")
    h_inst1 = headers("u-inst-1", "institution")
    h_tr_a = headers("u-tr-a", "trainer")
    h_stu_a = headers("u-stu-a", "student")
    h_stu_b = headers("u-stu-b", "student")

    # --- C-10: Valid 60-char DUMMY_BCRYPT_HASH ---
    assert len(rate_limiter.DUMMY_BCRYPT_HASH) == 60, "DUMMY_BCRYPT_HASH must be 60 chars"
    assert bcrypt.checkpw(b"anything", rate_limiter.DUMMY_BCRYPT_HASH.encode()) is False
    print("[PASS] C-10: DUMMY_BCRYPT_HASH is a valid 60-char bcrypt hash")

    # --- C-07: Institution cannot suspend/modify Admin or peer Institution ---
    r = client.put("/api/users/u-admin", json={"status": "suspended"}, headers=h_inst1)
    assert r.status_code == 403, f"Expected 403 blocking institution->admin update, got {r.status_code}"
    r = client.put("/api/users/u-inst-2", json={"status": "suspended"}, headers=h_inst1)
    assert r.status_code == 403, f"Expected 403 blocking institution->institution update, got {r.status_code}"
    r = client.get("/api/users/u-admin", headers=h_inst1)
    assert r.status_code == 403, f"Expected 403 blocking institution->admin read, got {r.status_code}"
    print("[PASS] C-07: Institution blocked from reading/modifying admin or peer institution accounts")

    # --- C-08: Cross-tenant & Role IDORs ---
    # Student cannot see Draft test or unassigned schedules
    r = client.get("/api/tests", headers=h_stu_a)
    assert r.status_code == 200
    assert [t["id"] for t in r.json()] == ["t-pub"], f"Student saw unexpected tests: {r.json()}"
    assert client.get("/api/tests/t-draft", headers=h_stu_a).status_code == 403
    assert client.get("/api/tests/t-pub", headers=h_stu_b).status_code == 403
    assert client.get("/api/schedules/sch-active", headers=h_stu_b).status_code == 403

    # Trainer A cannot see/clone/reconduct Trainer B's private bank, questions, test, or unreleased material
    assert [b["id"] for b in client.get("/api/question-banks", headers=h_tr_a).json()] == ["qb-a"]
    assert [q["id"] for q in client.get("/api/questions", headers=h_tr_a).json()] == ["q-a1"]
    assert client.get("/api/questions?bankId=qb-b", headers=h_tr_a).status_code == 403
    assert client.post("/api/tests/t-draft/clone", headers=h_tr_a).status_code == 403
    assert client.post("/api/tests/t-draft/reconduct", json={"startTime": past_start, "endTime": future_end}, headers=h_tr_a).status_code == 403
    assert client.post("/api/tests", json={"title": "Stolen", "questionIds": ["q-b1"]}, headers=h_tr_a).status_code == 403
    assert client.get("/api/tests/t-draft/questions", headers=h_tr_a).status_code == 403
    assert client.get("/api/materials/mat-b-draft", headers=h_tr_a).status_code == 403
    assert [m["id"] for m in client.get("/api/materials", headers=h_tr_a).json()] == ["mat-a-own"]
    assert client.get("/api/users/u-admin", headers=h_tr_a).status_code == 403
    tr_analytics = client.get("/api/analytics/trainer", headers=h_tr_a).json()
    assert all(q["questionId"] != "q-b1" for q in tr_analytics["questionAnalysis"])
    print("[PASS] C-08: Cross-role / cross-trainer IDORs blocked across tests, schedules, questions, materials, users, analytics")

    # --- C-09: Mass assignment & javascript: URL blocked on materials ---
    r = client.put("/api/materials/mat-a-own", json={"authorId": "u-admin"}, headers=h_tr_a)
    assert r.status_code == 400, f"Expected 400 blocking authorId mass assignment, got {r.status_code}"
    r = client.put("/api/materials/mat-a-own", json={"url": "javascript:alert(1)"}, headers=h_tr_a)
    assert r.status_code == 400, f"Expected 400 blocking javascript: URL, got {r.status_code}"
    print("[PASS] C-09: Mass assignment and javascript: URI blocked on materials")

    # --- C-03 & C-05: Arbitrary Question Injection & Proctoring Log Erasure ---
    att_resp = client.post("/api/attempts", json={"testId": "t-pub", "scheduleId": "sch-active"}, headers=h_stu_a)
    assert att_resp.status_code == 200, att_resp.text
    att_id = att_resp.json()["id"]

    # Try injecting foreign question q-b1 via sync-answer
    r_inject = client.post(f"/api/attempts/{att_id}/sync-answer", json={"questionId": "q-b1", "selectedOption": "A"}, headers=h_stu_a)
    assert r_inject.status_code == 400, f"Expected 400 for foreign questionId injection, got {r_inject.status_code}"

    # Sync valid answer + 2 violations
    v1 = {"id": "v1", "timestamp": now_iso, "type": "TAB_SWITCH", "reason": "Left tab", "severity": "high"}
    v2 = {"id": "v2", "timestamp": now_iso, "type": "PHONE_DETECTED", "reason": "Phone", "severity": "critical"}
    r_sync = client.post(
        f"/api/attempts/{att_id}/sync-answer",
        json={"questionId": "q-a1", "selectedOption": "A", "violations": 2, "violationLogs": [v1, v2]},
        headers=h_stu_a,
    )
    assert r_sync.status_code == 200, r_sync.text

    # Attempt to wipe violationLogs & forge 100% trustScore AND inject q-b1 during submit
    r_sub = client.post(
        f"/api/attempts/{att_id}/submit",
        json={
            "isAutoSubmit": False,
            "currentAnswers": {"q-a1": {"selectedOption": "A"}, "q-b1": {"selectedOption": "A"}},
            "violations": 0,
            "violationLogs": [],
            "proctoringSummary": {"trustScore": 100, "totalViolations": 0, "riskLevel": "LOW"},
        },
        headers=h_stu_a,
    )
    assert r_sub.status_code == 200, r_sub.text
    sub_data = r_sub.json()
    assert sub_data["score"] == 2.0, f"Score should only count q-a1 (2.0), got {sub_data['score']}"
    assert sub_data["violations"] >= 2, f"Violations were wiped! Got {sub_data['violations']}"
    assert len(sub_data["violationLogs"]) == 2, f"Violation logs were wiped! Got {sub_data['violationLogs']}"
    assert sub_data["proctoringSummary"]["trustScore"] < 100, f"Trust score was forged to 100: {sub_data['proctoringSummary']}"
    print("[PASS] C-03 & C-05: Foreign question injection ignored in grading; proctoring logs preserved & trustScore server-computed")

    # --- C-04: Server-Side Exam Expiry Enforcement ---
    db = TestSession()
    try:
        exp_att = models.Attempt(
            id="att-expired-1",
            studentId="u-stu-a",
            scheduleId="sch-expired",
            status="in_progress",
            startedAt=past_start,
            violations=0,
        )
        db.add(exp_att)
        db.commit()
    finally:
        db.close()

    # Syncing answer to expired attempt must fail
    r_exp_sync = client.post("/api/attempts/att-expired-1/sync-answer", json={"questionId": "q-a1", "selectedOption": "A"}, headers=h_stu_a)
    assert r_exp_sync.status_code == 400, f"Expected 400 for expired sync-answer, got {r_exp_sync.status_code}"

    # Resuming expired attempt via POST /attempts must fail
    r_exp_resume = client.post("/api/attempts", json={"testId": "t-pub", "scheduleId": "sch-expired"}, headers=h_stu_a)
    assert r_exp_resume.status_code == 400, f"Expected 400 for expired attempt resume, got {r_exp_resume.status_code}"

    # Fetching questions for expired attempt must fail
    r_exp_q = client.get("/api/tests/t-pub/attempt-questions?scheduleId=sch-expired", headers=h_stu_a)
    assert r_exp_q.status_code == 403, f"Expected 403 for expired attempt questions, got {r_exp_q.status_code}"

    # Submitting late answers after deadline ignores late answers & marks auto_submitted
    r_exp_sub = client.post(
        "/api/attempts/att-expired-1/submit",
        json={"isAutoSubmit": False, "currentAnswers": {"q-a1": {"selectedOption": "A"}}},
        headers=h_stu_a,
    )
    assert r_exp_sub.status_code == 200, r_exp_sub.text
    exp_data = r_exp_sub.json()
    assert exp_data["status"] == "auto_submitted", f"Expected auto_submitted, got {exp_data['status']}"
    assert exp_data["score"] == 0.0, f"Late answers should not be credited after expiry, got score={exp_data['score']}"
    print("[PASS] C-04: Expired attempts reject sync/resume/questions and ignore late submitted answers")

    # Cleanup
    app.dependency_overrides.clear()
    try:
        os.unlink(db_path)
    except OSError:
        pass
    print("\nALL CRITICAL FIX REGRESSION CHECKS PASSED!")


if __name__ == "__main__":
    run_tests()
