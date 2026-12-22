import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { Copy, Download, ExternalLink, Link2, Lock, RefreshCw, Unlock, Users } from 'lucide-react';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  examDayService,
  parseRosterText,
  ExamBank,
  ExamLinkDetail,
  ExamLinkSummary,
  RosterEntry,
  StudentEvents,
} from '../../services/examDayService';
import { testService } from '../../services/testService';
import { codeService } from '../../services/examDayService';

const errorText = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

const examUrl = (code: string) => `${window.location.origin}/exam/${code}`;

/** Read roster rows from an Excel/CSV file: a "Roll" column and an optional "Name" column. */
const readRosterFile = async (file: File): Promise<RosterEntry[]> => {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false });
  if (!rows.length) return [];
  const header = (rows[0] || []).map((h) => String(h ?? '').toLowerCase());
  let rollCol = header.findIndex((h) => h.includes('roll') || h.includes('hall') || h.includes('reg') || h.includes('htno') || h.includes('id'));
  let nameCol = header.findIndex((h) => h.includes('name'));
  let start = 1;
  if (rollCol === -1) {
    rollCol = 0;
    nameCol = rows[0].length > 1 ? 1 : -1;
    start = 0;
  }
  const out: RosterEntry[] = [];
  for (const r of rows.slice(start)) {
    const roll = String(r[rollCol] ?? '').trim();
    if (!roll) continue;
    out.push({ rollNo: roll, name: nameCol >= 0 ? String(r[nameCol] ?? '').trim() || undefined : undefined });
  }
  return out;
};

const WARN_LABEL: Record<string, string> = {
  TAB_SWITCH: 'tab', WINDOW_BLUR: 'window', FULLSCREEN_EXIT: 'fullscreen', DEVTOOLS_OPEN: 'devtools', APP_SWITCH_GESTURE: 'app switch',
};
const EVENT_LABEL: Record<string, string> = {
  TAB_SWITCH: 'Switched tab', WINDOW_BLUR: 'Left the window', FULLSCREEN_EXIT: 'Left fullscreen', DEVTOOLS_OPEN: 'Opened developer tools',
  APP_SWITCH_GESTURE: 'App switch gesture', CONTEXT_MENU_BLOCKED: 'Right-click blocked', SHORTCUT_BLOCKED: 'Shortcut blocked',
  PAGE_RELOAD: 'Reloaded the page', MULTIPLE_SCREENS: 'Second screen connected', SIDE_PANEL_SUSPECTED: 'Side panel suspected',
  FACE_MISSING: 'Face not seen (camera)', MULTIPLE_FACES: 'More than one person (camera)', PHONE_DETECTED: 'Phone seen (camera)',
};

const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  not_started: { text: 'Not started', cls: 'bg-slate-100 text-slate-600' },
  in_progress: { text: 'Writing', cls: 'bg-blue-100 text-blue-700' },
  paused: { text: 'Paused', cls: 'bg-amber-100 text-amber-800' },
  submitted: { text: 'Submitted', cls: 'bg-green-100 text-green-700' },
};

// ---------------------------------------------------------------------------
// Live view of one exam link
// ---------------------------------------------------------------------------

const ExamLinkView: React.FC<{ code: string; onBack: () => void }> = ({ code, onBack }) => {
  const { toast } = useToast();
  const [detail, setDetail] = useState<ExamLinkDetail | null>(null);
  const [extraRoster, setExtraRoster] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState<{ done: number; left: number | null } | null>(null);
  const [applyMarks, setApplyMarks] = useState(true);
  const [filter, setFilter] = useState<'all' | 'not_started' | 'in_progress' | 'paused' | 'submitted' | 'flagged'>('all');
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [events, setEvents] = useState<StudentEvents | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await examDayService.getLink(code));
    } catch (e) {
      toast(errorText(e, 'Could not load this exam.'), 'error');
    }
  }, [code, toast]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  if (!detail) return <p className="text-slate-500">Loading…</p>;

  const url = examUrl(detail.code);
  const message = `${detail.title}${detail.batchLabel ? ` (${detail.batchLabel})` : ''}\nOpen this link on the lab computer, enter your roll number and start the test:\n${url}`;

  const toggleOpen = async () => {
    setBusy(true);
    try {
      await examDayService.setOpen(detail.code, !detail.isOpen);
      await load();
      toast(detail.isOpen ? 'Test closed. New students cannot enter.' : 'Test is open. Students can enter now.', 'success');
    } catch (e) {
      toast(errorText(e, 'Could not change the test status.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const addRoster = async () => {
    const entries = parseRosterText(extraRoster);
    if (!entries.length) return;
    setBusy(true);
    try {
      const r = await examDayService.addRoster(detail.code, entries);
      toast(`Added ${r.added} student(s). ${r.alreadyOnRoster ? `${r.alreadyOnRoster} were already on the list.` : ''}`, 'success');
      setExtraRoster('');
      await load();
    } catch (e) {
      toast(errorText(e, 'Could not add students.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleOpenEntry = async () => {
    setBusy(true);
    try {
      await examDayService.setOpenEntry(detail.code, !detail.openEntry);
      await load();
      toast(detail.openEntry ? 'Only roll numbers on the list can enter now.' : 'Any roll number can enter now.', 'success');
    } catch (e) {
      toast(errorText(e, 'Could not change who can enter.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleRow = async (attemptId: string) => {
    if (openRow === attemptId) { setOpenRow(null); return; }
    setOpenRow(attemptId);
    setEvents(null);
    try {
      setEvents(await examDayService.getStudentEvents(detail.code, attemptId));
    } catch {
      setEvents({ attemptId, startedAt: null, submittedAt: null, status: '', flagReason: null, events: [] });
    }
  };

  const resume = async (attemptId: string) => {
    try {
      await testService.resumeAttempt(attemptId, false);
      toast('Student can continue now.', 'success');
      await load();
    } catch (e) {
      toast(errorText(e, 'Could not resume this attempt.'), 'error');
    }
  };

  const changeSetting = async (settings: { cameraEnabled?: boolean; autoResumeSeconds?: number; autoCheckCode?: boolean }, msg: string) => {
    setBusy(true);
    try {
      await examDayService.updateSettings(detail.code, settings);
      await load();
      toast(msg, 'success');
    } catch (e) {
      toast(errorText(e, 'Could not change the setting.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const resumeAll = async () => {
    try {
      const r = await examDayService.resumeAll(detail.code);
      toast(`${r.resumed} student${r.resumed === 1 ? '' : 's'} can continue now.`, 'success');
      await load();
    } catch (e) {
      toast(errorText(e, 'Could not resume students.'), 'error');
    }
  };

  const reopenSection = async (attemptId: string, rollNo: string, sectionIndex: number, title: string) => {
    if (!window.confirm(`Put ${rollNo} back into "${title}" with its full time? Their saved answers are kept. Ask them to reload the page.`)) return;
    try {
      await examDayService.reopenSection(detail.code, attemptId, sectionIndex);
      toast(`${rollNo} is back in ${title}. Ask them to reload the page.`, 'success');
      await load();
    } catch (e) {
      toast(errorText(e, 'Could not reopen the section.'), 'error');
    }
  };

  const extraTime = async (attemptId: string, rollNo: string) => {
    const raw = window.prompt(`Extra minutes for ${rollNo}?`, '10');
    const minutes = raw ? parseInt(raw, 10) : NaN;
    if (!minutes || minutes < 1 || minutes > 120) return;
    try {
      await examDayService.giveExtraTime(detail.code, attemptId, minutes);
      toast(`${rollNo} has ${minutes} more minutes.`, 'success');
    } catch (e) {
      toast(errorText(e, 'Could not give extra time.'), 'error');
    }
  };

  const checkCode = async (restart: boolean) => {
    setChecking({ done: 0, left: null });
    let done = 0;
    let first = true;
    try {
      for (let guard = 0; guard < 500; guard++) {
        const r = await examDayService.checkCode(detail.code, { restart: restart && first, applyMarks });
        first = false;
        done += r.checked;
        setChecking({ done, left: r.remaining });
        if (r.error) { toast(`Stopped: ${r.error} Press the button again to carry on.`, 'error'); break; }
        if (r.remaining === 0 || r.checked === 0) {
          toast(done ? `Checked ${done} coding answer(s) against the test cases.` : 'No new coding answers to check.', 'success');
          break;
        }
      }
    } catch (e) {
      toast(errorText(e, 'Could not check the coding answers.'), 'error');
    } finally {
      setChecking(null);
      await load();
    }
  };

  const rows = detail.students.filter((s) =>
    filter === 'all' ? true : filter === 'flagged' ? s.flagged : s.status === filter,
  );
  const c = detail.counts;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <button className="text-sm text-blue-600 hover:underline" onClick={onBack}>← All exams</button>
          <h1 className="text-2xl font-bold text-slate-900 mt-1">{detail.title}</h1>
          <p className="text-slate-500">
            {detail.batchLabel ? `${detail.batchLabel} · ` : ''}{detail.questionsPerStudent} questions per student · {detail.totalMarks} marks · {detail.durationMinutes} minutes
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant={detail.isOpen ? 'danger' : 'primary'} onClick={toggleOpen} disabled={busy}>
            {detail.isOpen ? <><Lock className="mr-2 h-4 w-4" />Close test</> : <><Unlock className="mr-2 h-4 w-4" />Open test now</>}
          </Button>
          <Button variant="outline" onClick={() => examDayService.downloadResults(detail.code, `${detail.title}-results.csv`)}>
            <Download className="mr-2 h-4 w-4" />Results (CSV)
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center gap-2">
            <span className={`text-xs font-semibold px-2 py-1 rounded ${detail.isOpen ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-700'}`}>
              {detail.isOpen ? 'OPEN: students can enter' : 'CLOSED: students see "wait for invigilator"'}
            </span>
          </div>
          <p className="text-sm font-medium text-slate-700">Link for students</p>
          <div className="flex flex-wrap gap-2 items-center">
            <code className="flex-1 min-w-[260px] bg-slate-100 rounded px-3 py-2 text-sm break-all">{url}</code>
            <Button variant="outline" onClick={() => { navigator.clipboard.writeText(url); toast('Link copied', 'success'); }}>
              <Copy className="mr-2 h-4 w-4" />Copy link
            </Button>
            <Button variant="outline" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener')}>
              <ExternalLink className="mr-2 h-4 w-4" />Share on WhatsApp
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className={`text-xs font-semibold px-2 py-1 rounded ${detail.openEntry ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-700'}`}>
              {detail.openEntry ? 'Any roll number can enter' : 'Only roll numbers on the list can enter'}
            </span>
            <button className="text-blue-600 hover:underline" onClick={toggleOpenEntry} disabled={busy}>
              {detail.openEntry ? 'Allow only the list' : 'Let anyone enter (skip roster)'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={detail.cameraEnabled !== false} disabled={busy}
                onChange={(e) => changeSetting({ cameraEnabled: e.target.checked }, e.target.checked ? 'Camera is on for students who reload or start now.' : 'Camera is off for students who reload or start now.')} />
              Use camera
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={(detail.autoResumeSeconds ?? 0) > 0} disabled={busy}
                onChange={(e) => changeSetting({ autoResumeSeconds: e.target.checked ? 60 : 0 }, e.target.checked ? 'Paused students continue by themselves after 60 seconds.' : 'Paused students now wait for you.')} />
              Paused students continue after 60 s
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={!!detail.autoCheckCode} disabled={busy}
                onChange={(e) => changeSetting({ autoCheckCode: e.target.checked }, e.target.checked ? 'Coding answers are checked automatically after submit.' : 'Automatic coding check is off.')} />
              Check coding answers automatically
            </label>
          </div>
          <p className="text-xs text-slate-500">Exam code: <b>{detail.code}</b>. Students can also open {window.location.origin}/exam and type this code.</p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          ['all', 'On roster', c.rostered],
          ['not_started', 'Not started', c.notStarted],
          ['in_progress', 'Writing', c.inProgress],
          ['paused', 'Paused', c.paused],
          ['submitted', 'Submitted', c.submitted],
          ['flagged', 'Flagged', c.flagged],
        ].map(([key, label, n]) => (
          <button
            key={key as string}
            onClick={() => setFilter(key as typeof filter)}
            className={`rounded-lg border p-3 text-left ${filter === key ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white'}`}
          >
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-2xl font-bold text-slate-900">{n as number}</p>
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="p-5 space-y-3">
          <p className="font-medium text-slate-800">Coding test cases</p>
          <p className="text-sm text-slate-500">
            Coding answers are checked automatically a few seconds after each student submits (when that setting is on). You can also run the check here. Each student sees how many
            test cases passed in their result, and the count goes into the table and the CSV. The language is worked out from the code.
          </p>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={applyMarks} onChange={(e) => setApplyMarks(e.target.checked)} />
            Also give marks by test cases passed (e.g. 2 of 3 passed = 2/3 of the marks). Marks you gave by hand are kept.
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => checkCode(false)} disabled={!!checking}>
              {checking ? `Checking… ${checking.done} done${checking.left !== null ? `, ${checking.left} left` : ''}` : 'Check coding answers'}
            </Button>
            <Button variant="outline" onClick={() => checkCode(true)} disabled={!!checking}>Check all again</Button>
          </div>
          <p className="text-xs text-slate-400">Each test case is one Judge0 run, so 60 students with 2 coding questions is up to 360 runs. Check your RapidAPI plan's limit.</p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <p className="font-medium text-slate-800">Students ({rows.length})</p>
            <div className="flex items-center gap-3">
              {c.paused > 0 && <Button size="sm" onClick={resumeAll}>Let all {c.paused} paused continue</Button>}
              <button className="text-sm text-slate-500 flex items-center gap-1" onClick={load}><RefreshCw className="h-3 w-3" />Updates every 30 s</button>
            </div>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-500 text-left">
              <tr>
                <th className="px-3 py-2">Roll No</th>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Year / Branch</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Section now</th>
                <th className="px-3 py-2">Answered</th>
                <th className="px-3 py-2">Warnings</th>
                <th className="px-3 py-2">Score</th>
                <th className="px-3 py-2">Coding tests</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <React.Fragment key={s.studentId}>
                <tr className={`border-t ${s.attemptId ? 'cursor-pointer hover:bg-slate-50' : ''} ${openRow === s.attemptId ? 'bg-blue-50/50' : ''}`}
                  onClick={() => s.attemptId && toggleRow(s.attemptId)}>
                  <td className="px-3 py-2 font-mono">{s.rollNo}</td>
                  <td className="px-3 py-2">{s.name}</td>
                  <td className="px-3 py-2 text-xs text-slate-600">{[s.year, s.branch].filter(Boolean).join(' · ') || '–'}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className={`text-xs px-2 py-1 rounded ${STATUS_LABEL[s.status]?.cls}`}>{STATUS_LABEL[s.status]?.text}</span>
                    {s.flagged && <span className="ml-1 text-xs px-2 py-1 rounded bg-red-100 text-red-700" title={s.flagReason || ''}>Flagged</span>}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {s.currentSection ? <>{s.currentSection}{s.sectionSecondsLeft != null && <span className="text-slate-500"> · {Math.floor(s.sectionSecondsLeft / 60)}m {s.sectionSecondsLeft % 60}s left</span>}</> : '–'}
                  </td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">
                    {s.attemptId ? <>
                      <b>{s.answeredCount ?? 0}</b> / {s.questionCount ?? 0}
                      <div className="mt-1 h-1.5 w-20 rounded bg-slate-200"><div className="h-1.5 rounded bg-blue-500" style={{ width: `${s.questionCount ? Math.round(100 * (s.answeredCount ?? 0) / s.questionCount) : 0}%` }} /></div>
                    </> : '–'}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    <b className={s.strikes >= 3 ? 'text-red-600' : ''}>{s.strikes}</b>
                    {s.warnings && Object.keys(s.warnings).length > 0 && (
                      <span className="text-slate-500"> ({Object.entries(s.warnings).map(([k, v]) => `${WARN_LABEL[k] || k} ${v}`).join(', ')})</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{s.score === null ? '–' : <b>{s.score} / {detail.totalMarks}</b>}</td>
                  <td className="px-3 py-2 text-xs">{s.codeTestsTotal ? `${s.codeTestsPassed} / ${s.codeTestsTotal} passed` : '–'}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    {s.status === 'paused' && s.attemptId && (
                      <Button size="sm" onClick={() => resume(s.attemptId!)}>Let continue</Button>
                    )}
                    {(s.status === 'in_progress' || s.status === 'paused') && s.attemptId && (
                      <button className="ml-2 text-xs text-blue-600 hover:underline" onClick={() => extraTime(s.attemptId!, s.rollNo)}>+ time</button>
                    )}
                  </td>
                </tr>
                {openRow === s.attemptId && (
                  <tr className="bg-slate-50/70">
                    <td colSpan={10} className="px-4 py-3">
                      <div className="grid md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <p className="font-semibold text-slate-700 mb-2">Sections</p>
                          <table className="w-full">
                            <thead className="text-slate-500"><tr><th className="text-left py-1">Section</th><th className="text-left">Answered</th><th className="text-left">Marks</th><th></th></tr></thead>
                            <tbody>
                              {(s.sections || []).map((sx, si) => (
                                <tr key={sx.title} className="border-t border-slate-200">
                                  <td className="py-1">{sx.title}</td>
                                  <td>{sx.answered} / {sx.total}</td>
                                  <td>{sx.marks === null ? '–' : `${sx.marks} / ${sx.maxMarks}`}</td>
                                  <td className="text-right">
                                    {s.currentSectionIndex != null && si < s.currentSectionIndex && (
                                      <button className="text-blue-600 hover:underline" onClick={(e) => { e.stopPropagation(); reopenSection(s.attemptId!, s.rollNo, si, sx.title); }}>Reopen</button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <p className="mt-3 text-slate-500">
                            Started {s.startedAt ? new Date(s.startedAt).toLocaleTimeString() : '–'}
                            {s.submittedAt && <> · submitted {new Date(s.submittedAt).toLocaleTimeString()}</>}
                            {' '}· page reloads {s.reloads ?? 0}
                            {s.ipAddress && <> · IP {s.ipAddress}</>}
                            {' '}· other events noted {s.notedEvents ?? 0}
                          </p>
                          {s.flagReason && <p className="mt-1 text-red-700">{s.flagReason}</p>}
                        </div>
                        <div>
                          <p className="font-semibold text-slate-700 mb-2">Proctoring timeline (newest first)</p>
                          {!events ? <p className="text-slate-500">Loading…</p> : events.events.length === 0 ? <p className="text-slate-500">No events.</p> : (
                            <ul className="max-h-56 overflow-y-auto space-y-1">
                              {events.events.map((ev, n) => (
                                <li key={n} className="flex gap-2">
                                  <span className="font-mono text-slate-500 shrink-0">{ev.time ? new Date(ev.time).toLocaleTimeString() : ''}</span>
                                  <span className={ev.counted ? 'text-red-700 font-semibold' : 'text-slate-600'}>{EVENT_LABEL[ev.type] || ev.type}{ev.counted ? ' (warning)' : ''}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
                </React.Fragment>
              ))}
              {!rows.length && (
                <tr><td colSpan={9} className="px-4 py-6 text-center text-slate-500">No students here.</td></tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 space-y-3">
          <p className="font-medium text-slate-800">Add more students (late arrivals)</p>
          <textarea
            className="w-full h-24 rounded-lg border border-slate-300 p-3 text-sm font-mono"
            placeholder={'22AVN045, Priya Sharma\n22AVN046, Rahul'}
            value={extraRoster}
            onChange={(e) => setExtraRoster(e.target.value)}
          />
          <Button onClick={addRoster} disabled={busy || !extraRoster.trim()}>Add to roster</Button>
        </CardContent>
      </Card>
    </div>
  );
};

const CodeRunnerSettings: React.FC<{ isAdmin: boolean }> = ({ isAdmin }) => {
  const { toast } = useToast();
  const [status, setStatus] = useState<{ enabled: boolean; fromEnvironment: boolean } | null>(null);
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { codeService.getRunner().then(setStatus).catch(() => undefined); }, []);
  if (!status) return null;
  const save = async () => {
    setSaving(true);
    try {
      await codeService.setRunnerKey(key.trim());
      setKey('');
      setStatus({ ...status, enabled: true });
      toast('Code runner is on. Students can now run their code.', 'success');
    } catch (e) {
      toast(errorText(e, 'That key did not work.'), 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <CardContent className="p-5 space-y-3">
        <div className="flex items-center justify-between">
          <p className="font-medium text-slate-800">Run code for coding questions (Judge0)</p>
          <span className={`text-xs px-2 py-1 rounded ${status.enabled ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>
            {status.enabled ? 'On' : 'Off'}
          </span>
        </div>
        <p className="text-sm text-slate-500">
          When on, students see a Run button under each coding question. The key stays on the server and is never shown to students.
        </p>
        {isAdmin && !status.fromEnvironment && (
          <div className="flex flex-wrap gap-2">
            <Input
              type="password"
              className="flex-1 min-w-[260px]"
              placeholder={status.enabled ? 'Paste a new RapidAPI Judge0 key to replace it' : 'Paste your RapidAPI Judge0 key'}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              autoComplete="off"
            />
            <Button onClick={save} disabled={saving || key.trim().length < 10}>{saving ? 'Checking…' : 'Save & test key'}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

// ---------------------------------------------------------------------------
// Create flow: pick batch → setup + roster → link
// ---------------------------------------------------------------------------

export const ExamDay: React.FC = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const base = user?.role === 'institution' ? '/institution' : user?.role === 'admin' ? '/admin' : '/trainer';

  const [banks, setBanks] = useState<ExamBank[]>([]);
  const [links, setLinks] = useState<ExamLinkSummary[]>([]);
  const [step, setStep] = useState<1 | 2>(1);
  const [bank, setBank] = useState<ExamBank | null>(null);
  const [title, setTitle] = useState('');
  const [batchLabel, setBatchLabel] = useState('');
  const [duration, setDuration] = useState(60);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [minutes, setMinutes] = useState<Record<string, number>>({});
  const [marks, setMarks] = useState<Record<string, number>>({});
  const [negative, setNegative] = useState(0);
  const [rosterText, setRosterText] = useState('');
  const [openNow, setOpenNow] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [useCamera, setUseCamera] = useState(false);
  const [autoResume, setAutoResume] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (code) return;
    examDayService.getBanks().then(setBanks).catch((e) => toast(errorText(e, 'Could not load question banks.'), 'error'));
    examDayService.listLinks().then(setLinks).catch(() => undefined);
  }, [code, toast]);

  const roster = useMemo(() => parseRosterText(rosterText), [rosterText]);
  const perStudent = Object.values(counts).reduce((a, b) => a + (b || 0), 0);
  const activeCats = Object.keys(counts).filter((c) => (counts[c] || 0) > 0);
  const totalMinutes = activeCats.reduce((a, c) => a + (minutes[c] || 0), 0);
  const totalMarks = activeCats.reduce((a, c) => a + (counts[c] || 0) * (marks[c] || 1), 0);
  const sectionsTimed = activeCats.length > 0 && activeCats.every((c) => (minutes[c] || 0) > 0);

  const chooseBank = (b: ExamBank) => {
    setBank(b);
    const label = /batch\s*\d+/i.exec(b.name)?.[0] || b.name;
    setBatchLabel(label.replace(/^batch/i, 'Batch'));
    setTitle(`AVN Placement Test - ${label.replace(/^batch/i, 'Batch')}`);
    // Default: half of each section (one full paper's worth), at least 1
    const def: Record<string, number> = {};
    const mins: Record<string, number> = {};
    const mk: Record<string, number> = {};
    const defaultMinutes = (cat: string) =>
      /quant/i.test(cat) ? 20 : /logic|reason/i.test(cat) ? 15 : /verbal|english/i.test(cat) ? 10 : /cod|program/i.test(cat) ? 45 : 15;
    b.categories.forEach((c) => {
      const isCoding = /cod|program/i.test(c.category);
      def[c.category] = isCoding ? Math.min(2, c.count) : Math.max(1, Math.round(c.count / 2));
      mins[c.category] = defaultMinutes(c.category);
      mk[c.category] = isCoding ? 10 : 1;
    });
    setCounts(def);
    setMinutes(mins);
    setMarks(mk);
    setStep(2);
  };

  const onRosterFile = async (file?: File) => {
    if (!file) return;
    try {
      const entries = await readRosterFile(file);
      if (!entries.length) {
        toast('No roll numbers found in that file.', 'error');
        return;
      }
      setRosterText(entries.map((e) => (e.name ? `${e.rollNo}, ${e.name}` : e.rollNo)).join('\n'));
      toast(`Loaded ${entries.length} students from ${file.name}`, 'success');
    } catch {
      toast('Could not read that file. Use .xlsx or .csv with a Roll No column.', 'error');
    }
  };

  const create = async () => {
    if (!bank) return;
    if (perStudent < 1) {
      toast('Choose at least one question per student.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await examDayService.createLink({
        bankIds: [bank.id],
        title: title.trim() || 'Exam',
        batchLabel: batchLabel.trim() || undefined,
        durationMinutes: sectionsTimed ? totalMinutes : duration,
        sections: Object.entries(counts).map(([category, count]) => ({
          category,
          count: count || 0,
          durationMinutes: sectionsTimed ? minutes[category] || undefined : undefined,
          marksPerQuestion: marks[category] || 1,
        })),
        negativeMarks: negative,
        roster,
        openNow,
        showResultToStudent: showResult,
        cameraEnabled: useCamera,
        autoResumeSeconds: autoResume ? 60 : 0,
        autoCheckCode: true,
      });
      toast(res.roster.total ? `Exam created with ${res.roster.total} students.` : 'Exam created. Any roll number can enter.', 'success');
      navigate(`${base}/exam-day/${res.code}`);
    } catch (e) {
      toast(errorText(e, 'Could not create the exam.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (code) {
    return (
      <div className="max-w-6xl mx-auto">
        <ExamLinkView code={code} onBack={() => navigate(`${base}/exam-day`)} />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Exam Day</h1>
        <p className="text-slate-500">Pick the batch, add the students who are present, and share the link.</p>
      </div>

      <div className="flex gap-2 text-sm">
        <span className={`px-3 py-1 rounded-full ${step === 1 ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'}`}>1. Batch</span>
        <span className={`px-3 py-1 rounded-full ${step === 2 ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700'}`}>2. Students & settings</span>
        <span className="px-3 py-1 rounded-full bg-slate-200 text-slate-700">3. Link</span>
      </div>

      {step === 1 && (
        <>
          <div className="grid md:grid-cols-2 gap-4">
            {banks.map((b) => (
              <Card key={b.id} className="hover:border-blue-400 cursor-pointer" onClick={() => chooseBank(b)}>
                <CardContent className="p-5 space-y-2">
                  <p className="font-semibold text-slate-900">{b.name}</p>
                  {b.description && <p className="text-sm text-slate-500">{b.description}</p>}
                  <p className="text-sm text-slate-600">
                    {b.questionCount} questions: {b.categories.map((c) => `${c.category} ${c.count}`).join(' · ')}
                  </p>
                  <Button size="sm" className="mt-2">Select & continue</Button>
                </CardContent>
              </Card>
            ))}
            {!banks.length && (
              <p className="text-slate-500">No question banks available yet. Add one under Question Banks first.</p>
            )}
          </div>

          <CodeRunnerSettings isAdmin={user?.role === 'admin'} />

          {links.length > 0 && (
            <Card>
              <CardContent className="p-5">
                <p className="font-medium text-slate-800 mb-3">Exams already created</p>
                <div className="divide-y">
                  {links.map((l) => (
                    <button key={l.code} className="w-full flex items-center justify-between py-3 text-left hover:bg-slate-50 px-2 rounded" onClick={() => navigate(`${base}/exam-day/${l.code}`)}>
                      <span>
                        <span className="font-medium text-slate-900">{l.title}</span>
                        <span className="text-sm text-slate-500 ml-2">code {l.code} · {l.rosterCount} students</span>
                      </span>
                      <span className={`text-xs px-2 py-1 rounded ${l.isOpen ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-600'}`}>{l.isOpen ? 'Open' : 'Closed'}</span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {step === 2 && bank && (
        <Card>
          <CardContent className="p-6 space-y-6">
            <button className="text-sm text-blue-600 hover:underline" onClick={() => setStep(1)}>← Change batch</button>
            <p className="text-sm text-slate-600">Question bank: <b>{bank.name}</b></p>

            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-slate-700">Test name</label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div>
                <label className="text-sm font-medium text-slate-700">Batch label</label>
                <Input value={batchLabel} onChange={(e) => setBatchLabel(e.target.value)} />
              </div>
              <div>
                <label className="text-sm font-medium text-slate-700">Total time (minutes)</label>
                {sectionsTimed ? (
                  <p className="h-10 flex items-center text-slate-900 font-semibold">{totalMinutes} min (sum of section timers)</p>
                ) : (
                  <Input type="number" min={5} value={duration} onChange={(e) => setDuration(Number(e.target.value) || 0)} />
                )}
              </div>
              <div>
                <label className="text-sm font-medium text-slate-700">Negative marks per wrong answer</label>
                <Input type="number" min={0} step={0.25} value={negative} onChange={(e) => setNegative(Number(e.target.value) || 0)} />
              </div>
            </div>

            <div>
              <p className="text-sm font-medium text-slate-700 mb-2">Questions each student gets (picked at random, so neighbours get different papers)</p>
              <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
                {bank.categories.map((c) => (
                  <div key={c.category} className="rounded-lg border p-3 space-y-2">
                    <p className="text-sm font-medium text-slate-800">{c.category}</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 w-16">Questions</span>
                      <Input
                        type="number"
                        min={0}
                        max={c.count}
                        value={counts[c.category] ?? 0}
                        onChange={(e) => setCounts((p) => ({ ...p, [c.category]: Math.min(c.count, Math.max(0, Number(e.target.value) || 0)) }))}
                      />
                      <span className="text-xs text-slate-500 whitespace-nowrap">of {c.count}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 w-16">Minutes</span>
                      <Input
                        type="number"
                        min={0}
                        value={minutes[c.category] ?? 0}
                        onChange={(e) => setMinutes((p) => ({ ...p, [c.category]: Math.max(0, Number(e.target.value) || 0) }))}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 w-16">Marks each</span>
                      <Input
                        type="number"
                        min={0.25}
                        step={0.25}
                        value={marks[c.category] ?? 1}
                        onChange={(e) => setMarks((p) => ({ ...p, [c.category]: Math.max(0, Number(e.target.value) || 0) }))}
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-sm text-slate-600 mt-2">
                Total per student: <b>{perStudent}</b> questions, <b>{totalMarks}</b> marks
                {sectionsTimed ? <>, <b>{totalMinutes}</b> minutes. Sections run one after another; each closes when its time is up.</> : '. Give every section minutes to time them separately.'}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-slate-700 flex items-center gap-2"><Users className="h-4 w-4" />Students present (roster)</p>
                <label className="text-sm text-blue-600 cursor-pointer hover:underline">
                  Upload Excel/CSV
                  <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => onRosterFile(e.target.files?.[0])} />
                </label>
              </div>
              <textarea
                className="w-full h-48 mt-2 rounded-lg border border-slate-300 p-3 text-sm font-mono"
                placeholder={'One student per line: roll number, name\n22AVN001, Ravi Kumar\n22AVN002, Sita Devi'}
                value={rosterText}
                onChange={(e) => setRosterText(e.target.value)}
              />
              <p className="text-sm text-slate-600">{roster.length
                ? `${roster.length} students. Only these roll numbers can open the test. You can add late arrivals afterwards.`
                : 'Optional. Leave it empty and any student can enter with their name, roll number, year and branch.'}</p>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={openNow} onChange={(e) => setOpenNow(e.target.checked)} />
                Open the test immediately (otherwise press "Open test now" when students are seated)
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={showResult} onChange={(e) => setShowResult(e.target.checked)} />
                Show students their score after they submit
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={useCamera} onChange={(e) => setUseCamera(e.target.checked)} />
                Use the camera (only notes when a student steps away; never counts as a warning)
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={autoResume} onChange={(e) => setAutoResume(e.target.checked)} />
                A student paused at 3 warnings continues by themselves after 60 seconds
              </label>
            </div>

            <div className="flex justify-end">
              <Button onClick={create} disabled={saving}>
                <Link2 className="mr-2 h-4 w-4" />{saving ? 'Creating…' : 'Create exam & get link'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
