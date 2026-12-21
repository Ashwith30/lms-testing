"""Check typed coding answers against a question's test cases on Judge0, after the exam.

Test cases live in the question's explanation, in the form the question-bank Excel uses:

    Test 1 input:
    6
    3 3 5 0 0 3
    Expected output:
    5

Students type code without choosing a language, so the language is guessed from the code.
"""
import json
import re
from typing import List, Optional, Tuple

import models

TEST_BLOCK = re.compile(
    r"Test\s*(\d+)\s*input\s*:\s*\n(.*?)\n\s*Expected\s*output\s*:\s*\n(.*?)(?=\n\s*\n\s*Test\s*\d+\s*input\s*:|\Z)",
    re.IGNORECASE | re.DOTALL,
)


def parse_test_cases(text: Optional[str]) -> List[Tuple[str, str]]:
    cases = []
    for m in TEST_BLOCK.finditer(text or ""):
        cases.append((m.group(2).strip("\n") + "\n", m.group(3).strip()))
    return cases


def detect_language(source: str) -> str:
    s = source or ""
    if re.search(r"#\s*include", s):
        if re.search(r"iostream|\bstd::|\bcout\b|\bcin\b|using\s+namespace|\bvector\s*<|bits/stdc\+\+", s):
            return "cpp"
        return "c"
    if re.search(r"\bpublic\s+static\s+void\s+main\b|System\.out|import\s+java\.|\bScanner\s*\(", s):
        return "java"
    if re.search(r"\bint\s+main\s*\(", s):
        return "cpp" if re.search(r"\bcout\b|\bcin\b|std::", s) else "c"
    return "python"


def prepare_source(language: str, source: str) -> str:
    """Judge0 compiles Java as Main.java, so the class holding main() must be called Main."""
    if language != "java" or re.search(r"\bclass\s+Main\b", source):
        return source
    m = re.search(r"\bclass\s+(\w+)[^{]*\{(?:(?!\bclass\s).)*?\bstatic\s+void\s+main\b", source, re.DOTALL)
    if not m:
        m = re.search(r"\bpublic\s+class\s+(\w+)", source)
    if not m:
        return source
    return re.sub(rf"\b{re.escape(m.group(1))}\b", "Main", source)


def outputs_match(actual: str, expected: str) -> bool:
    def lines(t: str) -> List[str]:
        out = [ln.rstrip() for ln in (t or "").replace("\r\n", "\n").strip().split("\n")]
        return out
    if lines(actual) == lines(expected):
        return True
    return (actual or "").split() == (expected or "").split()


def is_coding_question(q: models.Question) -> bool:
    return (q.type or "").upper() == "SUBJECTIVE" and bool(parse_test_cases(q.explanation))


def stored_results(ans: Optional[models.Answer]) -> Optional[dict]:
    if not ans or not ans.testResults_json:
        return None
    try:
        return json.loads(ans.testResults_json)
    except Exception:
        return None


def check_answer(run, q: models.Question, source: str) -> dict:
    """run(language, source, stdin) -> Judge0 result dict. Returns a summary to store on the answer."""
    cases = parse_test_cases(q.explanation)
    if not (source or "").strip():
        return {"passed": 0, "total": len(cases), "language": None, "status": "Not answered", "cases": []}
    language = detect_language(source)
    code = prepare_source(language, source)
    results = []
    for i, (stdin, expected) in enumerate(cases):
        r = run(language, code, stdin)
        ok = (r.get("status") == "Accepted") and outputs_match(r.get("stdout", ""), expected)
        results.append({"case": i + 1, "passed": ok, "status": r.get("status") or ""})
        # A compile error fails every case the same way, so don't spend runs on the rest
        if (r.get("status") or "").lower().startswith("compilation error"):
            for j in range(i + 1, len(cases)):
                results.append({"case": j + 1, "passed": False, "status": r.get("status")})
            break
    passed = sum(1 for c in results if c["passed"])
    status = "All passed" if passed == len(cases) else (results[-1]["status"] if passed == 0 and results else f"{passed} of {len(cases)} passed")
    return {"passed": passed, "total": len(cases), "language": language, "status": status, "cases": results}
