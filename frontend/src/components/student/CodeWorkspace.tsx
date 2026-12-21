import React, { useEffect, useMemo, useState } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { python } from '@codemirror/lang-python';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { indentUnit } from '@codemirror/language';
import { Play, ListChecks } from 'lucide-react';
import { codeService, CodeRunResult, SampleCaseResult } from '../../services/examDayService';
import { sampleInputFrom } from './CodeRunner';

const LANGUAGES = [
  { value: 'c', label: 'C' },
  { value: 'python', label: 'Python 3' },
  { value: 'cpp', label: 'C++' },
  { value: 'java', label: 'Java' },
];

const STARTERS: Record<string, string> = {
  python: 'def main():\n    # read input with input()\n    pass\n\n\nmain()\n',
  c: '#include <stdio.h>\n\nint main() {\n    \n    return 0;\n}\n',
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n',
  java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        \n    }\n}\n',
};

const guessLanguage = (src: string): string => {
  if (/#\s*include/.test(src)) return /iostream|std::|cout|cin|bits\/stdc\+\+/.test(src) ? 'cpp' : 'c';
  if (/public\s+static\s+void\s+main|System\.out|import\s+java\./.test(src)) return 'java';
  if (src.trim()) return 'python';
  return '';
};

const errorText = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

interface Props {
  attemptId: string;
  questionId: string;
  questionText: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  samples?: { input: string; expected: string }[];
}

/** Code editor (line numbers, auto-indent, highlighting) + language picker + Run on Judge0. */
export const CodeWorkspace: React.FC<Props> = ({ attemptId, questionId, questionText, value, onChange, disabled, samples = [] }) => {
  const storeKey = `lms_code_lang_${attemptId}_${questionId}`;
  const [language, setLanguage] = useState<string>(() => {
    try { return localStorage.getItem(storeKey) || guessLanguage(value) || 'c'; } catch { return 'c'; }
  });
  const [runEnabled, setRunEnabled] = useState<boolean | null>(null);
  const firstSample = samples[0]?.input ?? '';
  const [stdin, setStdin] = useState(() => firstSample || sampleInputFrom(questionText));
  const [sampleResult, setSampleResult] = useState<{ passed: number; total: number; cases: SampleCaseResult[] } | null>(null);
  const [checkingSamples, setCheckingSamples] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CodeRunResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const check = (tries: number) => {
      codeService.getLanguages()
        .then((r) => { if (!cancelled) setRunEnabled(!!r.enabled); })
        .catch(() => { if (!cancelled && tries > 0) setTimeout(() => check(tries - 1), 3000); else if (!cancelled) setRunEnabled(false); });
    };
    check(3);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setStdin(firstSample || sampleInputFrom(questionText));
    setResult(null);
    setError('');
    try { setLanguage(localStorage.getItem(storeKey) || guessLanguage(value) || 'c'); } catch { /* ignore */ }
    setSampleResult(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionId]);

  const extensions = useMemo(() => {
    const lang = language === 'python' ? python() : language === 'java' ? java() : cpp();
    return [lang, indentUnit.of('    ')];
  }, [language]);

  const pickLanguage = (lang: string) => {
    setLanguage(lang);
    try { localStorage.setItem(storeKey, lang); } catch { /* ignore */ }
    if (!value.trim() && STARTERS[lang]) onChange(STARTERS[lang]);
  };

  const run = async () => {
    setRunning(true);
    setError('');
    setResult(null);
    try {
      setResult(await codeService.run(language, value, stdin));
    } catch (e) {
      setError(errorText(e, 'Could not run your code. Try again.'));
    } finally {
      setRunning(false);
    }
  };

  const runSamples = async () => {
    setCheckingSamples(true);
    setError('');
    setSampleResult(null);
    try {
      setSampleResult(await codeService.runSamples(attemptId, questionId, language, value));
    } catch (e) {
      setError(errorText(e, 'Could not check your code. Try again.'));
    } finally {
      setCheckingSamples(false);
    }
  };

  const output = result
    ? [result.compileOutput && `Compiler:\n${result.compileOutput}`, result.stdout && `Output:\n${result.stdout}`, result.stderr && `Errors:\n${result.stderr}`, result.message]
        .filter(Boolean).join('\n\n') || '(no output)'
    : '';
  const ok = result?.status === 'Accepted';

  return (
    <div className="space-y-2" data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
          value={language}
          disabled={disabled}
          onChange={(e) => pickLanguage(e.target.value)}
        >
          {LANGUAGES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
        <button
          type="button"
          onClick={run}
          disabled={disabled || running || !value.trim()}
          className="inline-flex items-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2"
          title={runEnabled === false ? 'Running code is switched off for this test' : 'Run with the input below'}
        >
          <Play className="h-4 w-4" />{running ? 'Running…' : 'Run code'}
        </button>
        {samples.length > 0 && (
          <button
            type="button"
            onClick={runSamples}
            disabled={disabled || checkingSamples || !value.trim() || runEnabled === false}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2"
            title="Run your code on the sample test and compare the output"
          >
            <ListChecks className="h-4 w-4" />{checkingSamples ? 'Checking…' : 'Check sample'}
          </button>
        )}
        <span className="text-xs text-slate-500">
          {runEnabled === false ? 'Running code is off for this test. Your code is still saved.' : 'Running does not submit. Your code saves as you type.'}
        </span>
      </div>

      <div className="rounded-xl border-2 border-slate-200 overflow-hidden focus-within:border-blue-600">
        <CodeMirror
          value={value}
          height="max(240px, calc(100vh - 420px))"
          extensions={extensions}
          editable={!disabled}
          onChange={(v) => onChange(v)}
          basicSetup={{
            lineNumbers: true,
            highlightActiveLine: true,
            highlightActiveLineGutter: true,
            foldGutter: false,
            autocompletion: false,
            bracketMatching: true,
            closeBrackets: true,
            indentOnInput: true,
            tabSize: 4,
          }}
          indentWithTab
          spellCheck={false}
          className="text-sm"
        />
      </div>

      {sampleResult && (
        <div className={`rounded-lg border p-2 text-xs ${sampleResult.passed === sampleResult.total ? 'border-green-300 bg-green-50 text-green-900' : 'border-red-300 bg-red-50 text-red-900'}`}>
          <strong>Sample test: {sampleResult.passed} of {sampleResult.total} passed.</strong>{' '}
          {sampleResult.passed === sampleResult.total ? 'Hidden test cases are checked after you submit.' : ''}
          {sampleResult.cases.filter((c) => !c.passed).map((c) => (
            <div key={c.case} className="mt-1 font-mono whitespace-pre-wrap">
              {c.error ? <>{c.status}:{'\n'}{c.error}</> : <>Expected: {c.expected}{'\n'}Your output: {c.output || '(nothing)'}</>}
            </div>
          ))}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-medium text-slate-600">Input (stdin)</label>
          <textarea
            className="w-full h-20 mt-1 rounded-lg border border-slate-300 p-2 font-mono text-xs"
            value={stdin}
            disabled={disabled}
            spellCheck={false}
            onChange={(e) => setStdin(e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs font-medium text-slate-600">
            Result {result && <span className={ok ? 'text-green-700' : 'text-red-600'}>· {result.status}{result.time ? ` · ${result.time}s` : ''}</span>}
          </label>
          <pre className={`w-full h-20 mt-1 overflow-auto rounded-lg border border-slate-300 bg-slate-900 p-2 font-mono text-xs whitespace-pre-wrap ${result && !ok ? 'text-red-200' : 'text-slate-100'}`}>
            {error ? <span className="text-red-300">{error}</span> : output}
          </pre>
        </div>
      </div>
    </div>
  );
};
