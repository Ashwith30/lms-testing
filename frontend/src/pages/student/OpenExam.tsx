import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Logo } from '../../components/ui/Logo';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { examDayService, OpenExamInfo } from '../../services/examDayService';

const errorText = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail || fallback;

// Exam-day tests are for lab computers only: phones and tablets are turned away.
const isPhoneOrTablet = () => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|Opera Mini|IEMobile/i.test(ua)) return true;
  // iPadOS reports itself as a Mac; it has touch points, a real Mac does not
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
};

/** Public entry page for an exam-day link: the student types their roll number and starts. */
export const OpenExam: React.FC = () => {
  const { code: codeParam } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const { login } = useAuth();
  const [code, setCode] = useState((codeParam || '').toUpperCase());
  const [info, setInfo] = useState<OpenExamInfo | null>(null);
  const [rollNo, setRollNo] = useState('');
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [branch, setBranch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const loadInfo = async (c: string, keepError = false) => {
    if (!keepError) setError('');
    setLoading(true);
    try {
      setInfo(await examDayService.getOpenExam(c));
    } catch (e) {
      setInfo(null);
      setError(errorText(e, 'Could not find this exam. Check the link or code.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (codeParam) loadInfo(codeParam.toUpperCase());
  }, [codeParam]);

  const enter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!info || !rollNo.trim()) return;
    setError('');
    setLoading(true);
    try {
      const res = await examDayService.enterOpenExam(info.code, rollNo.trim(), {
        name: name.trim() || undefined,
        year: year || undefined,
        branch: branch.trim() || undefined,
      });
      localStorage.setItem('lms_token', res.token);
      localStorage.setItem('lms_current_user', res.user.id);
      let fullUser = res.user;
      try {
        fullUser = (await api.get(`/users/${res.user.id}`)).data;
      } catch {
        // fall back to the minimal user from the entry response
      }
      login(fullUser);
      navigate(`/student/tests/${res.testId}?scheduleId=${res.scheduleId}`, { replace: true });
    } catch (err) {
      setError(errorText(err, 'Could not enter the exam. Please tell your invigilator.'));
      if (info) loadInfo(info.code, true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardContent className="p-8 space-y-6">
          <div className="flex justify-center"><Logo /></div>

          {isPhoneOrTablet() && (
            <div className="text-center space-y-2">
              <h1 className="text-xl font-bold text-slate-900">Use a computer</h1>
              <p className="text-sm text-slate-600">This test can only be taken on a lab computer. Please open the link on the computer given to you by your invigilator.</p>
            </div>
          )}

          {!isPhoneOrTablet() && !info && (
            <form
              className="space-y-4"
              onSubmit={(e) => { e.preventDefault(); if (code.trim()) loadInfo(code.trim().toUpperCase()); }}
            >
              <h1 className="text-xl font-bold text-slate-900 text-center">Enter exam code</h1>
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. BSJGZF" autoFocus />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading || !code.trim()}>Continue</Button>
            </form>
          )}

          {!isPhoneOrTablet() && info && (
            <form className="space-y-4" onSubmit={enter}>
              <div className="text-center space-y-1">
                <h1 className="text-xl font-bold text-slate-900">{info.title}</h1>
                {info.batchLabel && <p className="text-slate-500">{info.batchLabel}</p>}
                <p className="text-sm text-slate-600">
                  {info.questionsPerStudent} questions · {info.totalMarks} marks · {info.durationMinutes} minutes
                </p>
              </div>

              {!info.isOpen && (
                <p className="text-sm rounded-lg bg-amber-50 text-amber-800 p-3">
                  The test has not been opened yet. Wait for your invigilator, then press Start.
                </p>
              )}

              <div>
                <label className="text-sm font-medium text-slate-700">Your roll number</label>
                <Input
                  value={rollNo}
                  onChange={(e) => setRollNo(e.target.value.toUpperCase())}
                  placeholder="Roll number"
                  autoFocus
                  autoComplete="off"
                />
              </div>

              {info.openEntry && (
                <div>
                  <label className="text-sm font-medium text-slate-700">Your full name</label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoComplete="off" />
                </div>
              )}
              {info.openEntry && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-sm font-medium text-slate-700">Year</label>
                    <select
                      className="w-full mt-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                    >
                      <option value="">Select year</option>
                      {['1st year', '2nd year', '3rd year', '4th year'].map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-sm font-medium text-slate-700">Branch</label>
                    <Input value={branch} onChange={(e) => setBranch(e.target.value.toUpperCase())} placeholder="e.g. CSE, ECE" autoComplete="off" />
                  </div>
                </div>
              )}

              <ul className="text-xs text-slate-500 list-disc pl-5 space-y-1">
                <li>Allow the camera when asked. The test runs in fullscreen.</li>
                <li>Do not switch tabs, leave fullscreen or copy/paste. Repeated warnings pause the test, and more submit it automatically.</li>
                <li>Answers are saved as you go. You can submit only once.</li>
              </ul>

              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button type="submit" className="w-full" disabled={loading || !rollNo.trim() || (!!info.openEntry && (!name.trim() || !year || !branch.trim()))}>
                {loading ? 'Please wait…' : 'Start'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
