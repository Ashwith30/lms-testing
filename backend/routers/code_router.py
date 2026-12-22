"""Run student code through Judge0 (RapidAPI) so coding answers can be compiled and tested during an exam.

The API key is stored server-side: either the JUDGE0_API_KEY environment variable, or set by an
admin from the Exam Day page (kept in app_settings). It is never returned to the browser.
"""
import base64
import hashlib
import os
from collections import OrderedDict
import threading
import time
from typing import Dict, Optional

import requests
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

import models
from auth import get_current_user, require_roles
from database import get_db

router = APIRouter(prefix="/api", tags=["code"])

SETTING_KEY = "judge0_api_key"
JUDGE0_HOST = os.getenv("JUDGE0_HOST", "judge0-ce.p.rapidapi.com")
JUDGE0_URL = os.getenv("JUDGE0_URL", f"https://{JUDGE0_HOST}")
# Judge0 CE language ids
LANGUAGES: Dict[str, Dict] = {
    "c": {"id": 50, "label": "C (GCC)"},
    "cpp": {"id": 54, "label": "C++ (GCC)"},
    "java": {"id": 62, "label": "Java (OpenJDK)"},
    "python": {"id": 71, "label": "Python 3"},
}
MIN_SECONDS_BETWEEN_RUNS = 3
_last_run: Dict[str, float] = {}
_lock = threading.Lock()
# Same code + language + input gives the same result: reuse it instead of paying for another Judge0 run
# (students click Run repeatedly, and scoring re-runs the visible sample). Only settled results are kept.
_CACHE_MAX = 5000
_CACHEABLE = {"accepted", "wrong answer", "compilation error"}
_result_cache: "OrderedDict[str, dict]" = OrderedDict()


def _get_key(db: Session) -> Optional[str]:
    env = os.getenv("JUDGE0_API_KEY")
    if env:
        return env.strip()
    row = db.query(models.AppSetting).filter(models.AppSetting.key == SETTING_KEY).first()
    return row.value.strip() if row and row.value else None


def _b64(s: str) -> str:
    return base64.b64encode((s or "").encode("utf-8")).decode("ascii")


def _unb64(s: Optional[str]) -> str:
    if not s:
        return ""
    try:
        return base64.b64decode(s).decode("utf-8", errors="replace")
    except Exception:
        return s


def run_on_judge0(key: str, language: str, source: str, stdin: str) -> dict:
    cache_key = hashlib.sha256(f"{language}\0{source}\0{stdin}".encode("utf-8", "replace")).hexdigest()
    with _lock:
        hit = _result_cache.get(cache_key)
        if hit is not None:
            _result_cache.move_to_end(cache_key)
            return dict(hit)
    result = _run_on_judge0(key, language, source, stdin)
    status = (result.get("status") or "").lower()
    if status in _CACHEABLE or status.startswith("runtime error"):
        with _lock:
            _result_cache[cache_key] = dict(result)
            while len(_result_cache) > _CACHE_MAX:
                _result_cache.popitem(last=False)
    return result


def _run_on_judge0(key: str, language: str, source: str, stdin: str) -> dict:
    lang = LANGUAGES[language]
    try:
        resp = requests.post(
            f"{JUDGE0_URL}/submissions",
            params={"base64_encoded": "true", "wait": "true", "fields": "stdout,stderr,compile_output,message,status,time,memory"},
            json={"language_id": lang["id"], "source_code": _b64(source), "stdin": _b64(stdin), "cpu_time_limit": 5, "wall_time_limit": 10},
            headers={"X-RapidAPI-Key": key, "X-RapidAPI-Host": JUDGE0_HOST, "Content-Type": "application/json"},
            timeout=30,
        )
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Could not reach the code runner. Try again in a moment.")
    if resp.status_code in (401, 403):
        raise HTTPException(status_code=503, detail="The code runner key is not valid. Tell your invigilator.")
    if resp.status_code == 429:
        raise HTTPException(status_code=429, detail="The code runner is busy. Wait a few seconds and try again.")
    if resp.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"The code runner returned an error ({resp.status_code}).")
    data = resp.json()
    return {
        "status": (data.get("status") or {}).get("description", ""),
        "stdout": _unb64(data.get("stdout")),
        "stderr": _unb64(data.get("stderr")),
        "compileOutput": _unb64(data.get("compile_output")),
        "message": _unb64(data.get("message")),
        "time": data.get("time"),
        "memory": data.get("memory"),
    }


class RunRequest(BaseModel):
    language: str
    source: str = Field(max_length=50000)
    stdin: str = Field(default="", max_length=20000)


class KeyPayload(BaseModel):
    apiKey: str = Field(min_length=10, max_length=200)


@router.get("/code/languages")
def list_languages(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return {
        "enabled": bool(_get_key(db)),
        "languages": [{"value": k, "label": v["label"]} for k, v in LANGUAGES.items()],
    }


@router.post("/code/run")
def run_code(
    req: RunRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    if req.language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Choose a language.")
    if not req.source.strip():
        raise HTTPException(status_code=400, detail="Write some code first.")
    key = _get_key(db)
    if not key:
        raise HTTPException(status_code=503, detail="Running code is not switched on for this test.")
    with _lock:
        now = time.monotonic()
        last = _last_run.get(current_user.id, 0)
        if now - last < MIN_SECONDS_BETWEEN_RUNS:
            raise HTTPException(status_code=429, detail="Please wait a few seconds between runs.")
        _last_run[current_user.id] = now
    return run_on_judge0(key, req.language, req.source, req.stdin)


@router.get("/code/runner")
def runner_status(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer")),
):
    return {"enabled": bool(_get_key(db)), "fromEnvironment": bool(os.getenv("JUDGE0_API_KEY"))}


@router.put("/code/runner")
def set_runner_key(
    payload: KeyPayload,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin")),
):
    key = payload.apiKey.strip()
    # Check the key with a tiny program before saving it
    result = run_on_judge0(key, "python", "print('ok')", "")
    if result["stdout"].strip() != "ok":
        raise HTTPException(status_code=400, detail=f"Judge0 did not run the test program: {result['status'] or result['message']}")
    row = db.query(models.AppSetting).filter(models.AppSetting.key == SETTING_KEY).first()
    if not row:
        row = models.AppSetting(key=SETTING_KEY)
        db.add(row)
    row.value = key
    row.updatedBy = current_user.id
    db.commit()
    return {"enabled": True}


@router.delete("/code/runner")
def clear_runner_key(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin")),
):
    db.query(models.AppSetting).filter(models.AppSetting.key == SETTING_KEY).delete()
    db.commit()
    return {"enabled": bool(_get_key(db))}


class SamplesRequest(BaseModel):
    attemptId: str
    questionId: str
    language: str
    source: str = Field(max_length=50000)


@router.post("/code/run-samples")
def run_samples(
    req: SamplesRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Run the student's code on the question's visible sample test cases and say which pass."""
    import code_grading
    import exam_engine
    if req.language not in LANGUAGES:
        raise HTTPException(status_code=400, detail="Choose a language.")
    if not req.source.strip():
        raise HTTPException(status_code=400, detail="Write some code first.")
    att = db.query(models.Attempt).filter(models.Attempt.id == req.attemptId).first()
    if not att or att.studentId != current_user.id:
        raise HTTPException(status_code=404, detail="Attempt not found.")
    if req.questionId not in exam_engine.plan_question_ids(att.questionPlan):
        raise HTTPException(status_code=400, detail="This question is not in your test.")
    q = db.query(models.Question).filter(models.Question.id == req.questionId).first()
    samples = code_grading.parse_test_cases(q.explanation if q else None)[: exam_engine.SAMPLE_TEST_CASES]
    if not samples:
        raise HTTPException(status_code=400, detail="This question has no sample test cases.")
    key = _get_key(db)
    if not key:
        raise HTTPException(status_code=503, detail="Running code is not switched on for this test.")
    with _lock:
        now = time.monotonic()
        last = _last_run.get(current_user.id, 0)
        if now - last < MIN_SECONDS_BETWEEN_RUNS:
            raise HTTPException(status_code=429, detail="Please wait a few seconds between runs.")
        _last_run[current_user.id] = now
    source = code_grading.prepare_source(req.language, req.source)
    cases = []
    for i, (stdin, expected) in enumerate(samples):
        r = run_on_judge0(key, req.language, source, stdin)
        ok = r.get("status") == "Accepted" and code_grading.outputs_match(r.get("stdout", ""), expected)
        cases.append({
            "case": i + 1,
            "passed": ok,
            "input": stdin,
            "expected": expected,
            "output": r.get("stdout", ""),
            "status": r.get("status", ""),
            "error": (r.get("compileOutput") or r.get("stderr") or r.get("message") or "")[:4000],
        })
        if (r.get("status") or "").lower().startswith("compilation error"):
            break
    return {"passed": sum(1 for c in cases if c["passed"]), "total": len(samples), "cases": cases}
