import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '../ui/Button';
import { testService, WrittenAnswer } from '../../services/testService';
import { useToast } from '../../context/ToastContext';

interface WrittenAnswersModalProps {
  attemptId: string;
  studentName: string;
  testTitle: string;
  onClose: () => void;
  onGraded: (result: { score: number; percentage: number; gradingStatus: string }) => void;
}

/** Lets a trainer read each written answer and give it marks. The score updates on the server. */
export const WrittenAnswersModal: React.FC<WrittenAnswersModalProps> = ({ attemptId, studentName, testTitle, onClose, onGraded }) => {
  const { toast } = useToast();
  const [items, setItems] = useState<WrittenAnswer[]>([]);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    testService.getWrittenAnswers(attemptId)
      .then((data) => {
        setItems(data);
        const initial: Record<string, string> = {};
        data.forEach((d) => { initial[d.questionId] = d.marksAwarded != null ? String(d.marksAwarded) : ''; });
        setMarks(initial);
      })
      .catch(() => toast('Could not load written answers', 'error'))
      .finally(() => setLoading(false));
  }, [attemptId, toast]);

  const save = async (item: WrittenAnswer) => {
    const value = Number(marks[item.questionId]);
    if (marks[item.questionId] === '' || Number.isNaN(value) || value < 0 || value > item.maxMarks) {
      toast(`Enter marks between 0 and ${item.maxMarks}`, 'error');
      return;
    }
    setSavingId(item.questionId);
    try {
      const result = await testService.gradeWrittenAnswer(attemptId, item.questionId, value);
      setItems((prev) => prev.map((p) => (p.questionId === item.questionId ? { ...p, marksAwarded: value } : p)));
      onGraded(result);
      toast('Marks saved', 'success');
    } catch (e: any) {
      toast(e?.response?.data?.detail || 'Could not save marks', 'error');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between p-5 border-b">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Mark written answers</h2>
            <p className="text-sm text-slate-500">{studentName} · {testTitle}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto space-y-5">
          {loading && <p className="text-sm text-slate-500">Loading…</p>}
          {!loading && items.length === 0 && <p className="text-sm text-slate-500">This attempt has no written questions.</p>}
          {items.map((item, idx) => (
            <div key={item.questionId} className="border border-slate-200 rounded-lg p-4 space-y-3">
              <p className="text-sm font-semibold text-slate-900">Q{idx + 1}. {item.question}</p>
              <div className="bg-slate-50 border border-slate-100 rounded-md p-3 text-sm text-slate-800 whitespace-pre-wrap">
                {item.answer?.trim() ? item.answer : <span className="italic text-slate-400">No answer</span>}
              </div>
              {item.explanation && (
                <p className="text-xs text-slate-500"><span className="font-semibold">Guide:</span> {item.explanation}</p>
              )}
              {item.answer?.trim() && (
                <div className="flex items-center gap-3">
                  <label className="text-sm text-slate-700" htmlFor={`marks-${item.questionId}`}>Marks (out of {item.maxMarks})</label>
                  <input
                    id={`marks-${item.questionId}`}
                    type="number"
                    min={0}
                    max={item.maxMarks}
                    step="0.5"
                    className="w-24 rounded-md border border-slate-300 px-2 py-1 text-sm"
                    value={marks[item.questionId] ?? ''}
                    onChange={(e) => setMarks((prev) => ({ ...prev, [item.questionId]: e.target.value }))}
                  />
                  <Button size="sm" onClick={() => save(item)} isLoading={savingId === item.questionId}>Save</Button>
                  {item.marksAwarded != null && <span className="text-xs text-emerald-600">Saved: {item.marksAwarded}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
