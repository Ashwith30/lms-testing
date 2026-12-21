import sys,os
sys.argv=['x']
os.environ["DISABLE_ATTEMPT_SWEEPER"]="1"
os.environ["JUDGE0_URL"]="http://127.0.0.1:9999"
__file__=os.path.join(os.path.dirname(os.path.abspath(sys.argv[0])), 'test_code_grading.py'); exec(open(__file__).read().split('if __name__ == "__main__":')[0])
import requests,threading,time,tempfile,json,datetime
import exam_engine, code_autocheck
EXPL=("Marking test cases:\nTest 1 input:\n2\n3 4\nExpected output:\n7\n\nTest 2 input:\n3\n1 2 3\nExpected output:\n6\n\nTest 3 input:\n1\n-5\nExpected output:\n-5")
def run():
    with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tmp: db_path=tmp.name
    engine=create_engine(f"sqlite:///{db_path}",connect_args={"check_same_thread":False})
    models.Base.metadata.create_all(bind=engine); Session=sessionmaker(bind=engine)
    def gdb():
        d=Session()
        try: yield d
        finally: d.close()
    app.dependency_overrides[get_db]=gdb
    d=Session()
    d.add(models.User(id="u-a",email="a@x.com",role="admin",password_hash=hash_password("x"),status="active"))
    d.add(models.QuestionBank(id="b",name="b",ownerId="u-a",isPublic=True))
    for i in range(3):
        d.add(models.Question(id=f"q{i}",questionBankId="b",type="MCQ",text="t",difficulty="Easy",marks=1,tags=json.dumps(["Quantitative Aptitude"])))
        d.add(models.QuestionOption(id=f"o{i}",questionId=f"q{i}",optionText="1",isCorrect=True,orderIndex=0))
    d.add(models.Question(id="qc",questionBankId="b",type="SUBJECTIVE",text="Sum the numbers",difficulty="Easy",marks=10,tags=json.dumps(["Coding"]),explanation=EXPL))
    d.add(models.AppSetting(key="judge0_api_key",value="testkey1234567"))
    d.commit(); d.close()
    srv=uvicorn.Server(uvicorn.Config(app,host="127.0.0.1",port=8768,log_level="error")); threading.Thread(target=srv.run,daemon=True).start()
    B="http://127.0.0.1:8768/api"; time.sleep(2)
    H={"Authorization":f"Bearer {create_access_token(data={'sub':'u-a','role':'admin'})}"}
    r=requests.post(f"{B}/exam-day/links",headers=H,json={"bankIds":["b"],"title":"T","durationMinutes":30,"sections":[{"category":"Quantitative Aptitude","count":2},{"category":"Coding","count":1}],"roster":[],"openNow":True})
    check(r.status_code==200, f"exam created {r.text[:200]}")
    L=r.json(); c=L["code"]
    check(L["cameraEnabled"] is False and L["autoResumeSeconds"]==60 and L["autoCheckCode"] is True, "new exams: camera off, auto-resume 60s, auto code check on")
    def student(roll):
        e=requests.post(f"{B}/open-exam/{c}/enter",json={"rollNo":roll,"name":"S "+roll,"year":"3rd year","branch":"CSE"}).json()
        h={"Authorization":f"Bearer {e['token']}"}
        a=requests.post(f"{B}/attempts",headers=h,json={"testId":e["testId"],"scheduleId":e["scheduleId"]}).json()
        return h,a["id"]
    h1,a1=student("R1")
    st=requests.get(f"{B}/attempts/{a1}/state",headers=h1).json()
    check(st["cameraEnabled"] is False and st["autoResumeSeconds"]==60, "student state carries camera off and auto-resume")
    paper=requests.get(f"{B}/attempts/{a1}/paper",headers=h1).json()
    cq=[q for q in paper["questions"] if q["id"]=="qc"]
    check(cq and cq[0]["sampleTests"]==[{"input":"2\n3 4\n","expected":"7"}], f"coding question shows 1 sample test {cq[0].get('sampleTests') if cq else None}")
    check(all(q["sampleTests"]==[] for q in paper["questions"] if q["id"]!="qc"), "MCQs have no samples")
    check("Test 2" not in json.dumps(paper), "hidden test cases are not sent to the student")
    def v(t): return requests.post(f"{B}/attempts/{a1}/violations",headers=h1,json={"type":t,"reason":"x"}).json()
    for t in ("CONTEXT_MENU_BLOCKED","SHORTCUT_BLOCKED","PAGE_RELOAD","MULTIPLE_SCREENS","FACE_MISSING","MULTIPLE_FACES","PHONE_DETECTED"):
        r=v(t); check(r["action"]=="logged" and r["strikes"]==0, f"{t} is logged, not a strike")
    def ago(sec): return (datetime.datetime.now(datetime.timezone.utc)-datetime.timedelta(seconds=sec)).isoformat()
    def setatt(**kw):
        d=Session(); a=d.query(models.Attempt).get(a1)
        for k,vv in kw.items(): setattr(a,k,vv)
        d.commit(); d.close()
    for i in range(3):
        setatt(lastStrikeAt=ago(10)); r=v("TAB_SWITCH")
    check(r["action"]=="paused" and r["strikes"]==3, "3 real strikes pause the test")
    st=requests.get(f"{B}/attempts/{a1}/state",headers=h1).json()
    check(st["status"]=="paused" and st["pausedAt"], "still paused right away")
    setatt(pausedAt=ago(61))
    before=requests.get(f"{B}/attempts/{a1}",headers=h1).json()["expiresAt"]
    st=requests.get(f"{B}/attempts/{a1}/state",headers=h1).json()
    check(st["status"]=="in_progress", "after 60s the student's next poll resumes the test")
    gained=(models.parse_utc_iso(st["expiresAt"])-models.parse_utc_iso(before)).total_seconds()
    check(55<=gained<=70, f"paused time is given back ({gained:.0f}s)")
    # extra time
    r=requests.post(f"{B}/exam-day/links/{c}/extra-time",headers=H,json={"attemptId":a1,"minutes":10})
    gained=(models.parse_utc_iso(r.json()["expiresAt"])-models.parse_utc_iso(st["expiresAt"])).total_seconds()
    check(r.status_code==200 and gained==600, f"extra time adds 10 minutes ({gained})")
    # resume-all
    h2,a2=student("R2")
    d=Session(); a=d.query(models.Attempt).get(a2); a.status="paused"; a.pausedAt=ago(5); d.commit(); d.close()
    r=requests.post(f"{B}/exam-day/links/{c}/resume-all",headers=H)
    check(r.json()["resumed"]==1, "resume all paused")
    # settings toggle
    r=requests.post(f"{B}/exam-day/links/{c}/settings",headers=H,json={"cameraEnabled":True,"autoResumeSeconds":0})
    check(r.json()["cameraEnabled"] is True and r.json()["autoResumeSeconds"]==0, "settings can be changed")
    # run samples
    good="n=int(input())\nprint(sum(map(int,input().split())))\n"
    r=requests.post(f"{B}/code/run-samples",headers=h1,json={"attemptId":a1,"questionId":"qc","language":"python","source":good})
    check(r.status_code==200 and r.json()["passed"]==1 and r.json()["total"]==1, f"run samples passes {r.text[:200]}")
    time.sleep(3.1)
    r=requests.post(f"{B}/code/run-samples",headers=h1,json={"attemptId":a1,"questionId":"qc","language":"python","source":"print(1/0)"})
    check(r.json()["passed"]==0 and "ZeroDivision" in r.json()["cases"][0]["error"], "failing sample shows the error")
    r=requests.post(f"{B}/code/run-samples",headers=h2,json={"attemptId":a1,"questionId":"qc","language":"python","source":good})
    check(r.status_code==404, "cannot run samples on someone else's attempt")
    # older exam without auto check, with many unchecked coding answers: must not starve the checker
    d=Session()
    d.add(models.Test(id="t-old",title="old",authorId="u-a",status="Published",settings_json=json.dumps({"duration":30})))
    now=datetime.datetime.now(datetime.timezone.utc).isoformat()
    for k in range(40):
        d.add(models.Attempt(id=f"att-old{k}",testId="t-old",studentId="u-a",status="submitted",startedAt=now,submittedAt=now))
        d.add(models.Answer(id=f"ans-old{k}",attemptId=f"att-old{k}",questionId="qc",subjectiveText="print(1)"))
    d.commit(); d.close()
    # auto code check after submit
    requests.post(f"{B}/attempts/{a1}/sync-answer",headers=h1,json={"questionId":"qc","selectedOption":None,"status":"answered","textAnswer":good})
    r=requests.post(f"{B}/attempts/{a1}/submit",headers=h1,json={})
    check(r.status_code==200, f"submit {r.text[:150]}")
    d=Session(); n=code_autocheck.run_batch(d); d.close()
    check(n==1, f"background check scored 1 answer ({n})")
    d=Session(); ans=d.query(models.Answer).filter_by(attemptId=a1,questionId="qc").first()
    res=json.loads(ans.testResults_json)
    check(res["passed"]==3 and ans.marksAwarded==10, f"all 3 hidden tests pass, full marks ({res.get('passed')}, {ans.marksAwarded})")
    d.close()
    d=Session(); check(code_autocheck.run_batch(d)==0, "nothing checked twice"); d.close()
    d=Session(); check(d.query(models.Answer).filter(models.Answer.attemptId.like("att-old%"), models.Answer.testResults_json.isnot(None)).count()==0, "exams without auto check are left alone"); d.close()
    det=requests.get(f"{B}/exam-day/links/{c}",headers=H).json()
    row=[s for s in det["students"] if s["attemptId"]==a1][0]
    check(row["codeTestsPassed"]==3 and row["codeTestsTotal"]==3, "monitor shows 3/3")
    print("ALL",PASSED)
run()
