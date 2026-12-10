"""
Regression verification suite for High-Severity Code Review Fixes (H-03 through H-09).
Runs in-process against an isolated SQLite DB with PRAGMA foreign_keys=ON.
"""
import asyncio
import datetime
import json
import os
import sys
import tempfile

_curr_dir = os.path.dirname(os.path.abspath(__file__))
backend_dir = os.path.abspath(os.path.join(_curr_dir, "..", "backend"))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

os.environ.setdefault("JWT_SECRET_KEY", "high-fixes-test-secret-key-32bytes!!")

import jwt
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

import auth
import models
from database import get_db
from main import app


class _Response:
    def __init__(self, status_code: int, body: bytes):
        self.status_code = status_code
        self.text = body.decode("utf-8", errors="replace")

    def json(self):
        return json.loads(self.text)


class ASGIClient:
    def __init__(self, asgi_app):
        self.app = asgi_app

    def request(self, method: str, path: str, json_body=None, headers=None) -> _Response:
        raw_path, query_string = path.split("?", 1) if "?" in path else (path, "")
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

        sent = False
        status_code = 500
        chunks = []

        async def receive():
            nonlocal sent
            if not sent:
                sent = True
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
    past_start = (now_dt - datetime.timedelta(hours=1)).isoformat()
    future_end = (now_dt + datetime.timedelta(hours=2)).isoformat()
    naive_end = (now_dt + datetime.timedelta(hours=1)).replace(tzinfo=None).isoformat()

    db = TestSession()
    try:
        pwd = auth.hash_password("ValidPass123!")
        db.add(models.Department(id="d-h", name="CSE"))
        db.flush()
        db.add(models.Batch(id="b-h", departmentId="d-h", name="Batch-H"))
        db.flush()
        db.add_all([
            models.User(id="tr-h", email="tr_h@test.com", role="trainer", password_hash=pwd, status="active"),
            models.User(id="st-h", email="st_h@test.com", role="student", password_hash=pwd, status="active"),
        ])
        db.flush()
        db.add(models.StudentProfile(userId="st-h", firstName="Stu", lastName="H", primaryBatchId="b-h", departmentId="d-h"))
        db.add(models.QuestionBank(id="qb-h", name="Bank H", ownerId="tr-h", isPublic=False, createdAt=now_iso))
        db.flush()
        db.add_all([
            models.Question(id="q-h1", questionBankId="qb-h", text="Q1", type="MCQ", marks=4.0, difficulty="Easy"),
            models.Question(id="q-h2", questionBankId="qb-h", text="Q2", type="MCQ", marks=4.0, difficulty="Easy"),
        ])
        db.flush()
        db.add_all([
            models.QuestionOption(id="oh1", questionId="q-h1", optionText="Yes", isCorrect=True, orderIndex=0),
            models.QuestionOption(id="oh2", questionId="q-h1", optionText="No", isCorrect=False, orderIndex=1),
            models.QuestionOption(id="oh3", questionId="q-h2", optionText="Right", isCorrect=True, orderIndex=0),
            models.QuestionOption(id="oh4", questionId="q-h2", optionText="Wrong", isCorrect=False, orderIndex=1),
        ])
        db.add(models.Test(
            id="t-neg",
            title="Negative Marking Exam",
            authorId="tr-h",
            status="Published",
            totalMarks=8.0,
            settings_json=json.dumps({"duration": 60, "negativeMarking": True, "showResultImmediately": True}),
            createdAt=now_iso,
        ))
        db.flush()
        db.add_all([
            models.TestQuestion(testId="t-neg", questionId="q-h1", orderIndex=0),
            models.TestQuestion(testId="t-neg", questionId="q-h2", orderIndex=1),
        ])
        db.add(models.Schedule(
            id="sch-h",
            testId="t-neg",
            startTime=past_start,
            endTime=naive_end,  # Intentionally naive to verify H-05 fix
            durationMinutes=60,
            attemptsAllowed=2,
        ))
        db.flush()
        db.add(models.ScheduleAssignment(id="sa-h", scheduleId="sch-h", assigneeType="batch", assigneeId="b-h"))
        db.commit()
    finally:
        db.close()

    h_tr = {"Authorization": f"Bearer {auth.create_access_token({'sub': 'tr-h', 'role': 'trainer'})}"}
    h_st = {"Authorization": f"Bearer {auth.create_access_token({'sub': 'st-h', 'role': 'student'})}"}

    # --- H-04: POST /questions returns serialized Question with options & correctAnswer ---
    r_q = client.post(
        "/api/questions",
        json={"questionBankId": "qb-h", "question": "What is 1+1?", "options": {"A": "2", "B": "3"}, "correctAnswer": "A", "marks": 1},
        headers=h_tr,
    )
    assert r_q.status_code == 200, r_q.text
    q_json = r_q.json()
    assert q_json.get("options") == {"A": "2", "B": "3"}, f"Missing serialized options: {q_json}"
    assert q_json.get("correctAnswer") == "A", f"Missing serialized correctAnswer: {q_json}"
    print("[PASS] H-04a: POST /questions serializes @property fields (options, correctAnswer)")

    # --- H-04 & H-08: Reconduct clone creates Published test & serializes schedule/clonedTest ---
    r_rec = client.post(
        "/api/tests/t-neg/reconduct",
        json={"cloneTest": True, "newTestTitle": "Reconduct Clone", "startTime": past_start, "endTime": future_end, "assignedBatch": "Batch-H"},
        headers=h_tr,
    )
    assert r_rec.status_code == 200, r_rec.text
    rec_json = r_rec.json()
    assert rec_json["clonedTest"]["status"] == "Published", f"Reconduct clone must be Published: {rec_json}"
    assert rec_json["schedule"]["assignedBatch"] == "Batch-H", f"Serialized assignedBatch missing: {rec_json}"
    print("[PASS] H-04b & H-08a: Reconduct clone is Published and properly serialized")

    # --- H-05 & H-08: Extend schedule handles naive endTime, rejects invalid extensionMinutes, & rejects empty makeup ---
    r_ext_bad = client.post("/api/schedules/sch-h/extend", json={"extensionMinutes": "abc"}, headers=h_tr)
    assert r_ext_bad.status_code == 400, f"Expected 400 for non-numeric extensionMinutes, got {r_ext_bad.status_code}"
    r_ext_ok = client.post("/api/schedules/sch-h/extend", json={"extensionMinutes": 30}, headers=h_tr)
    assert r_ext_ok.status_code == 200, r_ext_ok.text
    assert r_ext_ok.json()["schedule"]["assignedBatch"] == "Batch-H"
    print("[PASS] H-04c, H-05, H-08b: extend_schedule handles naive endTime, validates ints, and serializes schedule")

    # --- H-08: POST /schedules validation, attendance query, login type validation, notification 404 ---
    r_sched_bad = client.post("/api/schedules", json={"testId": "t-neg", "startTime": future_end, "endTime": past_start}, headers=h_tr)
    assert r_sched_bad.status_code == 400, f"Expected 400 when endTime <= startTime, got {r_sched_bad.status_code}"
    r_att_list = client.get("/api/schedules/sch-h/attendance", headers=h_tr)
    assert r_att_list.status_code == 200 and r_att_list.json()["totalEligible"] == 1
    r_login_bad = client.post("/api/auth/login", json={"identifier": 12345, "password": ["bad"]})
    assert r_login_bad.status_code == 400
    r_notif_404 = client.post("/api/notifications/nonexistent-id/read", headers=h_st)
    assert r_notif_404.status_code == 404
    print("[PASS] H-08c: Schedule validation, attendance query, login input types, and notification 404 verified")

    # --- H-06: JWT without exp claim rejected ---
    no_exp_token = jwt.encode({"sub": "st-h", "role": "student"}, auth.SECRET_KEY, algorithm=auth.ALGORITHM)
    r_no_exp = client.get("/api/tests", headers={"Authorization": f"Bearer {no_exp_token}"})
    assert r_no_exp.status_code == 401, f"Expected 401 for JWT missing exp, got {r_no_exp.status_code}"
    print("[PASS] H-06: JWT missing exp claim is rejected with 401")

    # --- H-03 & H-04: Clear answer via sync-answer + PUT /attempts serialization + negative marking ---
    att_id = client.post("/api/attempts", json={"testId": "t-neg", "scheduleId": "sch-h"}, headers=h_st).json()["id"]
    # Select A on q-h1 and B (wrong) on q-h2, then clear q-h2, then select B (wrong) on q-h2
    assert client.post(f"/api/attempts/{att_id}/sync-answer", json={"questionId": "q-h1", "selectedOption": "A", "status": "answered"}, headers=h_st).status_code == 200
    assert client.post(f"/api/attempts/{att_id}/sync-answer", json={"questionId": "q-h2", "selectedOption": "B", "status": "answered"}, headers=h_st).status_code == 200
    assert client.post(f"/api/attempts/{att_id}/sync-answer", json={"questionId": "q-h2", "selectedOption": None, "status": "visited"}, headers=h_st).status_code == 200

    # Verify PUT /attempts/{id} returns serialized Attempt with testId & answers (q-h2 cleared)
    r_put = client.put(f"/api/attempts/{att_id}", json={"deviceInfo": "TestBrowser"}, headers=h_st)
    assert r_put.status_code == 200, r_put.text
    put_att = r_put.json()["attempt"]
    assert put_att["testId"] == "t-neg", f"PUT /attempts missing serialized testId: {put_att}"
    assert put_att["answers"]["q-h2"]["selectedOption"] is None, f"Clearing answer failed: {put_att['answers']}"

    # Re-select wrong option B on q-h2 and submit to verify negative marking (+4.0 - 1.0 = 3.0)
    assert client.post(f"/api/attempts/{att_id}/sync-answer", json={"questionId": "q-h2", "selectedOption": "B", "status": "answered"}, headers=h_st).status_code == 200
    r_sub = client.post(f"/api/attempts/{att_id}/submit", json={"isAutoSubmit": False}, headers=h_st)
    assert r_sub.status_code == 200, r_sub.text
    assert r_sub.json()["score"] == 3.0, f"Expected score 3.0 with -25% negative marking (4 - 1), got {r_sub.json()['score']}"
    print("[PASS] H-03 & H-04d: Answer clearing, PUT /attempts serialization, and negative marking verified")

    # Now student has completed sch-h -> empty missed_only makeup session must return 400 (not extend for all)
    r_empty_makeup = client.post(
        "/api/schedules/sch-h/extend",
        json={"extensionMinutes": 30, "mode": "missed_only", "createMakeupSession": True},
        headers=h_tr,
    )
    assert r_empty_makeup.status_code == 400, f"Expected 400 for empty makeup session, got {r_empty_makeup.status_code}"
    print("[PASS] H-08d: Empty missed_only makeup session returns 400 instead of extending for everyone")

    app.dependency_overrides.clear()
    try:
        os.unlink(db_path)
    except OSError:
        pass
    print("\nALL HIGH-SEVERITY BACKEND REGRESSION CHECKS PASSED!")


if __name__ == "__main__":
    run_tests()
