import React, { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { codeService, CodeRunResult } from '../../services/examDayService';

const errorText = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

/** Pull the "Sample input:" block out of a coding question, if it has one. */
export const sampleInputFrom = (questionText: string): string => {
  const m = /Sample input:\s*\n([\s\S]*?)(?:\n\s*\n\s*Sample output:|$)/i.exec(questionText || '');
  return m ? m[1].trim() : '';
};

interface Props {
  attemptId: string;
  questionId: string;
  questionText: string;
  source: string;
  disabled?: boolean;
}

/** Language picker + Run button + output panel for a coding question. Runs on Judge0 via the server. */
export const CodeRunner: React.FC<Props> = ({ attemptId, questionId, questionText, source, disabled }) => {
  const storeKey = `lms_code_lang_${attemptId}_${questionId}`;
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [languages, setLanguages] = useState<{ value: string; label: string }[]>([]);
  const [language, setLanguage] = useState(() => {
    try { return localStorage.getItem(storeKey) || ''; } catch { return ''; }
  });
  const [stdin, setStdin] = useState(() => sampleInputFrom(questionText));
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CodeRunResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    codeService.getLanguages()
      .then((r) => { setEnabled(r.enabled); setLanguages(r.languages); })
      .catch(() => setEnabled(false));
  }, []);

  useEffect(() => {
    setStdin(sampleInputFrom(questionText));
    setResult(null);
    setError('');
    try { setLanguage(localStorage.getItem(storeKey) || ''); } catch { /* ignore */ }
  }, [questionId, questionText, storeKey]);

  if (!enabled) return null;

  const run = async () => {
    if (!language) { setError('Choose a language first.'); return; }
    setRunning(true);
    setError('');
    setResult(null);
    try {
      setResult(await codeService.run(language, source, stdin));
    } catch (e) {
      setError(errorText(e, 'Could not run your code. Try again.'));
    } finally {
      setRunning(false);
    }
  };

  const output = result
    ? [result.compileOutput && `Compiler:\n${result.compileOutput}`, result.stdout && `Output:\n${result.stdout}`, result.stderr && `Errors:\n${result.stderr}`, result.message && result.message]
        .filter(Boolean).join('\n\n') || '(no output)'
    : '';
  const ok = result?.status === 'Accepted';

  return (
    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          value={language}
          disabled={disabled}
          onChange={(e) => {
            setLanguage(e.target.value);
            try { localStorage.setItem(storeKey, e.target.value); } catch { /* ignore */ }
          }}
        >
          <option value="">Choose language…</option>
          {languages.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
        <button
          type="button"
          onClick={run}
          disabled={disabled || running || !source.trim()}
          className="inline-flex items-center gap-2 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2"
        >
          <Play className="h-4 w-4" />{running ? 'Running…' : 'Run code'}
        </button>
        <span className="text-xs text-slate-500">Running does not submit. Your code is saved as you type.</span>
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        <div>
          <label className="text-xs font-medium text-slate-600">Input (stdin)</label>
          <textarea
            className="w-full h-28 mt-1 rounded-lg border border-slate-300 p-2 font-mono text-xs"
            value={stdin}
            disabled={disabled}
            onChange={(e) => setStdin(e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs font-medium text-slate-600">
            Result {result && <span className={ok ? 'text-green-700' : 'text-red-600'}>· {result.status}{result.time ? ` · ${result.time}s` : ''}</span>}
          </label>
          <pre className="w-full h-28 mt-1 overflow-auto rounded-lg border border-slate-300 bg-white p-2 font-mono text-xs whitespace-pre-wrap">
            {error ? <span className="text-red-600">{error}</span> : output}
          </pre>
        </div>
      </div>
    </div>
  );
};
