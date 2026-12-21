"""
Coding test cases after the exam: parse test cases from the question, guess the language,
run each submitted answer (Judge0 is replaced by a local runner here), store passed counts,
give marks by test cases without overwriting hand marks, and show the count to the student.
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time

import requests
import uvicorn

os.environ.setdefault("DISABLE_ATTEMPT_SWEEPER", "1")
os.environ.pop("JUDGE0_API_KEY", None)

_curr_dir = os.path.dirname(os.path.abspath(__file__))
backend_dir = os.path.abspath(os.path.join(_curr_dir, "..", "backend"))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

import code_grading
import models
from auth import create_access_token, hash_password
from database import get_db
from main import app
from routers import code_router

PASSED = 0


def check(cond, label):
    global PASSED
    if not cond:
        raise AssertionError(f"FAILED: {label}")
    PASSED += 1
    print(f"  [ok] {label}")


EXPLANATION = (
    "Marking test cases:\nTest 1 input:\n2\n3 4\nExpected output:\n7\n\n"
    "Test 2 input:\n3\n1 2 3\nExpected output:\n6\n\n"
    "Test 3 input:\n1\n-5\nExpected output:\n-5"
)

PY_GOOD = "n=int(input())\nprint(sum(map(int,input().split())))\n"
PY_HALF = "n=int(input())\nxs=list(map(int,input().split()))\nprint(sum(x for x in xs if x>0))\n"  # fails the negative case
C_GOOD = "#include <stdio.h>\nint main(){int n,s=0,x;scanf(\"%d\",&n);while(n--){scanf(\"%d\",&x);s+=x;}printf(\"%d\\n\",s);return 0;}\n"
CPP_BROKEN = "#include <iostream>\nusing namespace std;\nint main(){ cout << oops }\n"
JAVA_GOOD = (
    "import java.util.*;\npublic class Solution {\n  public static void main(String[] a){\n"
    "    Scanner sc=new Scanner(System.in); int n=sc.nextInt(); long s=0;\n"
    "    for(int i=0;i<n;i++) s+=sc.nextInt();\n    System.out.println(s);\n  }\n}\n"
)

CALLS = []


def local_judge(key, language, source, stdin):
    """Stand-in for Judge0: compiles/runs locally and answers in the same shape."""
    CALLS.append(language)
    with tempfile.TemporaryDirectory() as d:
        if language == "python":
            path = os.path.join(d, "main.py")
            open(path, "w").write(source)
            cmd = [sys.executable, path]
        elif language in ("c", "cpp"):
            src = os.path.join(d, "main.c" if language == "c" else "main.cpp")
            open(src, "w").write(source)
            comp = subprocess.run(["gcc" if language == "c" else "g++", src, "-o", os.path.join(d, "a.out")],
                                  capture_output=True, text=True)
            if comp.returncode:
                return {"status": "Compilation Error", "stdout": "", "stderr": "", "compileOutput": comp.stderr, "message": ""}
            cmd = [os.path.join(d, "a.out")]
        elif language == "java":
            open(os.path.join(d, "Main.java"), "w").write(source)
            comp = subprocess.run(["javac", "Main.java"], cwd=d, capture_output=True, text=True)
            if comp.returncode:
                return {"status": "Compilation Error", "stdout": "", "stderr": "", "compileOutput": comp.stderr, "message": ""}
            cmd = ["java", "-cp", d, "Main"]
        else:
            raise AssertionError(language)
        p = subprocess.run(cmd, input=stdin, capture_output=True, text=True, timeout=20)
        return {"status": "Accepted" if p.returncode == 0 else "Runtime Error (NZEC)",
                "stdout": p.stdout, "stderr": p.stderr, "compileOutput": "", "message": ""}


def unit_tests():
    print("\n1. Parsing and language guessing")
    cases = code_grading.parse_test_cases(EXPLANATION)
    check(len(cases) == 3, "three test cases parsed from the explanation")
    check(cases[0] == ("2\n3 4\n", "7") and cases[2] == ("1\n-5\n", "-5"), "inputs and outputs kept exactly")
    check(code_grading.parse_test_cases("Source: Paper 1A") == [], "no test cases when the explanation has none")
    check(code_grading.detect_language(PY_GOOD) == "python", "python detected")
    check(code_grading.detect_language(C_GOOD) == "c", "C detected")
    check(code_grading.detect_language(CPP_BROKEN) == "cpp", "C++ detected")
    check(code_grading.detect_language(JAVA_GOOD) == "java", "Java detected")
    check("public class Main" in code_grading.prepare_source("java", JAVA_GOOD), "Java class renamed to Main for Judge0")
    check(code_grading.outputs_match("7\n", "7") and code_grading.outputs_match("1 2  \n3\n\n", "1 2\n3"),
          "trailing spaces and newlines are ignored")
    check(not code_grading.outputs_match("8", "7"), "wrong output fails")


def api_tests():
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
    code_router.run_on_judge0 = local_judge

    db = Session()
    db.add(models.User(id="u-cg-admin", email="cg_admin@lms.com", role="admin", password_hash=hash_password("x"), status="active"))
    db.add(models.QuestionBank(id="b-cg", name="CG bank", ownerId="u-cg-admin", isPublic=True))
    for i in range(3):
        db.add(models.Question(id=f"q-cg-mcq-{i}", questionBankId="b-cg", type="MCQ", text=f"MCQ {i}", difficulty="Easy",
                               marks=1, tags=json.dumps(["Quantitative Aptitude"])))
        for j, (txt, ok) in enumerate([("1", True), ("2", False)]):
            db.add(models.QuestionOption(id=f"o-cg-{i}-{j}", questionId=f"q-cg-mcq-{i}", optionText=txt, isCorrect=ok, orderIndex=j))
    db.add(models.Question(id="q-cg-code", questionBankId="b-cg", type="SUBJECTIVE", text="Sum of N numbers",
                           difficulty="Medium", marks=10, tags=json.dumps(["Coding"]), explanation=EXPLANATION))
    db.add(models.AppSetting(key="judge0_api_key", value="test-key"))
    db.commit()
    db.close()

    port = 8766
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error"))
    threading.Thread(target=server.run, daemon=True).start()
    base = f"http://127.0.0.1:{port}/api"
    for _ in range(100):
        try:
            requests.get(f"http://127.0.0.1:{port}/health", timeout=0.5)
            break
        except Exception:
            time.sleep(0.1)

    H_A = {"Authorization": f"Bearer {create_access_token(data={'sub': 'u-cg-admin', 'role': 'admin'})}"}

    print("\n2. Exam with a coding question")
    answers = {"R1": PY_GOOD, "R2": PY_HALF, "R3": C_GOOD, "R4": CPP_BROKEN, "R5": JAVA_GOOD, "R6": "   "}
    roster = [{"rollNo": r, "name": f"Student {r}"} for r in list(answers) + ["R7"]]
    r = requests.post(f"{base}/exam-day/links", headers=H_A, json={
        "bankIds": ["b-cg"], "title": "CG test", "durationMinutes": 30,
        "sections": [{"category": "Quantitative Aptitude", "count": 1}, {"category": "Coding", "count": 1, "marksPerQuestion": 10}],
        "negativeMarks": 0, "roster": roster, "openNow": True, "showResultToStudent": True,
    })
    check(r.status_code == 200, f"admin creates the exam ({r.status_code} {r.text[:200]})")
    code = r.json()["code"]

    attempts = {}
    for roll, src in answers.items():
        e = requests.post(f"{base}/open-exam/{code}/enter", json={"rollNo": roll}).json()
        h = {"Authorization": f"Bearer {e['token']}"}
        a = requests.post(f"{base}/attempts", headers=h, json={"testId": e["testId"], "scheduleId": e["scheduleId"]}).json()
        attempts[roll] = (a["id"], h)
        s = Session()
        s.add(models.Answer(id=f"ans-{roll}", attemptId=a["id"], questionId="q-cg-code", subjectiveText=src))
        att = s.get(models.Attempt, a["id"])
        att.status = "submitted"
        s.commit()
        s.close()
    # R7 is still writing
    e = requests.post(f"{base}/open-exam/{code}/enter", json={"rollNo": "R7"}).json()
    h7 = {"Authorization": f"Bearer {e['token']}"}
    a7 = requests.post(f"{base}/attempts", headers=h7, json={"testId": e["testId"], "scheduleId": e["scheduleId"]}).json()
    s = Session()
    s.add(models.Answer(id="ans-R7", attemptId=a7["id"], questionId="q-cg-code", subjectiveText=PY_GOOD))
    s.commit()
    s.close()

    # A trainer already marked R3 by hand
    s = Session()
    s.get(models.Answer, "ans-R3").marksAwarded = 4.0
    s.commit()
    s.close()

    print("\n3. Checking answers")
    H_S = attempts["R1"][1]
    r = requests.post(f"{base}/exam-day/links/{code}/check-code", headers=H_S, json={})
    check(r.status_code == 403, "students cannot run the check")

    total_checked, rounds = 0, 0
    while True:
        r = requests.post(f"{base}/exam-day/links/{code}/check-code", headers=H_A, json={"batchSize": 2})
        check(r.status_code == 200 and r.json()["error"] is None, f"check round {rounds + 1} ({r.text[:200]})")
        total_checked += r.json()["checked"]
        rounds += 1
        if r.json()["remaining"] == 0:
            break
    check(total_checked == 6 and rounds == 3, f"6 submitted answers checked in batches of 2 (got {total_checked} in {rounds})")

    s = Session()
    res = {roll: code_grading.stored_results(s.get(models.Answer, f"ans-{roll}")) for roll in answers}
    marks = {roll: s.get(models.Answer, f"ans-{roll}").marksAwarded for roll in answers}
    check(s.get(models.Answer, "ans-R7").testResults_json is None, "an attempt still in progress is not checked")
    s.close()
    check(res["R1"]["passed"] == 3 and res["R1"]["language"] == "python", "correct Python passes 3/3")
    check(res["R2"]["passed"] == 2, "partly wrong Python passes 2/3")
    check(res["R3"]["passed"] == 3 and res["R3"]["language"] == "c", "C passes 3/3")
    check(res["R4"]["passed"] == 0 and res["R4"]["status"].startswith("Compilation"), "C++ that does not compile passes 0/3")
    check(res["R5"]["passed"] == 3 and res["R5"]["language"] == "java", "Java with class Solution passes 3/3")
    check(res["R6"]["passed"] == 0 and res["R6"]["status"] == "Not answered", "blank answer is 0/3 without a run")
    check(marks["R1"] == 10 and marks["R2"] == 6.67 and marks["R4"] == 0, "marks given by test cases passed")
    check(marks["R3"] == 4.0, "hand-given marks are kept")

    calls_before = len(CALLS)
    r = requests.post(f"{base}/exam-day/links/{code}/check-code", headers=H_A, json={})
    check(r.json()["checked"] == 0 and r.json()["remaining"] == 0 and len(CALLS) == calls_before,
          "checking again skips answers already checked (no Judge0 runs)")

    print("\n4. Results")
    d = requests.get(f"{base}/exam-day/links/{code}", headers=H_A).json()
    row = {x["rollNo"]: x for x in d["students"]}
    check(row["R1"]["codeTestsPassed"] == 3 and row["R1"]["codeTestsTotal"] == 3, "monitor shows 3/3 for R1")
    check(row["R7"]["codeTestsTotal"] is None, "monitor shows nothing for a student still writing")
    check(row["R1"]["score"] is not None and row["R1"]["score"] >= 10, f"score includes the coding marks (got {row['R1']['score']})")
    csv_text = requests.get(f"{base}/exam-day/links/{code}/results.csv", headers=H_A).text
    check("Coding tests passed" in csv_text and ",2/3," in csv_text, "CSV has the coding tests column")

    att1, h1 = attempts["R2"]
    review = requests.get(f"{base}/attempts/{att1}/review", headers=h1)
    items = review.json() if review.status_code == 200 else []
    coding = next((q for q in items if q["id"] == "q-cg-code"), None)
    check(coding is not None and coding["testCases"]["passed"] == 2 and coding["testCases"]["total"] == 3,
          f"student sees 2 / 3 test cases passed ({review.status_code})")

    print("\n5. Check all again")
    s = Session()
    s.get(models.Answer, "ans-R2").subjectiveText = PY_GOOD  # pretend a fix to the key/test made it pass
    s.commit()
    s.close()
    remaining, first = None, True
    while remaining != 0:
        r = requests.post(f"{base}/exam-day/links/{code}/check-code", headers=H_A, json={"restart": first, "batchSize": 3}).json()
        first = False
        remaining = r["remaining"]
    s = Session()
    check(code_grading.stored_results(s.get(models.Answer, "ans-R2"))["passed"] == 3, "re-check updates the count")
    check(s.get(models.Answer, "ans-R2").marksAwarded == 10, "re-check updates marks it gave itself")
    check(s.get(models.Answer, "ans-R3").marksAwarded == 4.0, "re-check still keeps hand-given marks")
    s.close()

    s = Session()
    s.query(models.AppSetting).delete()
    s.commit()
    s.close()
    r = requests.post(f"{base}/exam-day/links/{code}/check-code", headers=H_A, json={})
    check(r.status_code == 400 and "Judge0" in r.json()["detail"], "clear message when no Judge0 key is saved")

    server.should_exit = True
    os.unlink(db_path)


if __name__ == "__main__":
    unit_tests()
    api_tests()
    print(f"\nAll {PASSED} checks passed.")
