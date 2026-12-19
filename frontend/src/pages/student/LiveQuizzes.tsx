import React, { useState, useEffect, useMemo, useRef, useId } from 'react';
import {
  Play,
  Lock,
  Unlock,
  Clock,
  Plus,
  Minus,
  X,
  Trash2,
  UploadCloud,
  FileText,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Eye,
  Loader2,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { useAuth } from '../../context/AuthContext';
import { CollegeScopeSelector } from '../../components/common/CollegeScopeSelector';
import {
  EMPTY_COLLEGE_SCOPE,
  buildScopeKey,
  formatBranchesLabel,
  formatScopeLabel,
  type CollegeScope,
} from '../../data/collegeHierarchy';
import {
  generateQuizFromPptFile,
  type GeneratedQuizQuestion,
  type SourceFileKind,
} from '../../utils/pptQuizGenerator';

export interface QuizSession {
  id: string;
  title: string;
  host: string;
  participants: number;
  status: 'LIVE' | 'STARTING SOON' | 'SCHEDULED';
  startsIn?: string;
  questionsCount: number;
  timePerQuestion: string;
  category: string;
  locked: boolean;
  isCustom?: boolean;
  sourcePptName?: string;
  sourceFileKind?: SourceFileKind;
  slideCount?: number;
  generatedQuestions?: GeneratedQuizQuestion[];
}

const DEFAULT_QUIZZES: QuizSession[] = [
  {
    id: 'lq-1',
    title: 'Rapid Fire: Data Structures & Algorithms',
    host: 'Admin Trainer',
    participants: 28,
    status: 'LIVE',
    questionsCount: 15,
    timePerQuestion: '30s',
    category: 'Computer Science',
    locked: false,
  },
  {
    id: 'lq-2',
    title: 'Full Stack JavaScript Battle',
    host: 'Code Studio',
    participants: 42,
    status: 'STARTING SOON',
    startsIn: '5 mins',
    questionsCount: 20,
    timePerQuestion: '45s',
    category: 'Web Dev',
    locked: false,
  },
  {
    id: 'lq-3',
    title: 'Quantitative Aptitude Sprint',
    host: 'Placement Cell',
    participants: 19,
    status: 'SCHEDULED',
    startsIn: 'Today, 4:00 PM',
    questionsCount: 25,
    timePerQuestion: '60s',
    category: 'Aptitude',
    locked: false,
  },
];

const SCOPED_QUIZZES_STORAGE_KEY = 'lms_quizzes_by_scope_v1';
const STUDENT_QUIZZES_STORAGE_KEY = 'mock_quizzes_v3';

function loadScopedQuizzesMap(): Record<string, QuizSession[]> {
  try {
    const raw = localStorage.getItem(SCOPED_QUIZZES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadStudentQuizzes(): QuizSession[] {
  try {
    const saved = localStorage.getItem(STUDENT_QUIZZES_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore malformed localStorage
  }
  return DEFAULT_QUIZZES;
}

export const LiveQuizzes = () => {
  const { user } = useAuth();
  const isAdminOrTrainer = user?.role === 'admin' || user?.role === 'trainer';

  const [scope, setScope] = useState<CollegeScope>({ ...EMPTY_COLLEGE_SCOPE });
  const scopeKey = useMemo(() => buildScopeKey(scope), [scope]);
  const scopeLabel = useMemo(() => formatScopeLabel(scope), [scope]);

  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [scopedQuizzesMap, setScopedQuizzesMap] = useState<Record<string, QuizSession[]>>(
    loadScopedQuizzesMap
  );
  const [studentSessions] = useState<QuizSession[]>(loadStudentQuizzes);

  // Create Quiz form state (Trainer & Admin)
  const [isCreating, setIsCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Computer Science');
  const [newQuestionsCount, setNewQuestionsCount] = useState('15');
  const [newTimePerQuestion, setNewTimePerQuestion] = useState('30s');
  const [newStatus, setNewStatus] = useState<'LIVE' | 'SCHEDULED'>('LIVE');
  const [newStartsIn, setNewStartsIn] = useState('Today, 4:00 PM');

  // PPT-to-Quiz Upload state (Trainer & Admin)
  const pptInputRef = useRef<HTMLInputElement>(null);
  const pptInputId = useId();
  const [isDraggingPpt, setIsDraggingPpt] = useState(false);
  const [isGeneratingPptQuiz, setIsGeneratingPptQuiz] = useState(false);
  const [pptDesiredQuestions, setPptDesiredQuestions] = useState<number>(10);
  const [pptTimePerQuestionSec, setPptTimePerQuestionSec] = useState<number>(30);
  const [pptError, setPptError] = useState<string | null>(null);
  const [pptSuccess, setPptSuccess] = useState<{
    session: QuizSession;
    slideCount: number;
    generationMs: number;
  } | null>(null);

  // Question Preview Dialog (native <dialog closedby="any"> with fallback)
  const previewDialogRef = useRef<HTMLDialogElement>(null);
  const previewTitleId = useId();
  const [previewSession, setPreviewSession] = useState<QuizSession | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SCOPED_QUIZZES_STORAGE_KEY, JSON.stringify(scopedQuizzesMap));
    } catch {
      // Ignore storage quota errors
    }
  }, [scopedQuizzesMap]);

  // Reset transient panels when switching scope
  useEffect(() => {
    setIsCreating(false);
    setPptError(null);
    setPptSuccess(null);
  }, [scopeKey]);

  // Sync native modal dialog open/close and Safari light-dismiss fallback
  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;

    if (previewSession) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [previewSession]);

  useEffect(() => {
    const dialog = previewDialogRef.current;
    if (!dialog) return;

    const handleClose = () => setPreviewSession(null);
    dialog.addEventListener('close', handleClose);

    // Fallback for browsers without native closedby="any" support (e.g., Safari)
    const supportsClosedBy =
      typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) {
        dialog.close();
      }
    };

    if (!supportsClosedBy) {
      dialog.addEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      if (!supportsClosedBy) {
        dialog.removeEventListener('click', handleBackdropClick);
      }
    };
  }, []);

  const currentSessions: QuizSession[] = useMemo(() => {
    if (!isAdminOrTrainer) {
      return studentSessions;
    }
    if (!scopeKey) {
      return [];
    }
    return scopedQuizzesMap[scopeKey] ?? DEFAULT_QUIZZES;
  }, [isAdminOrTrainer, scopeKey, scopedQuizzesMap, studentSessions]);

  const updateScopedSessions = (updater: (prev: QuizSession[]) => QuizSession[]) => {
    if (!scopeKey) return;
    setScopedQuizzesMap((prevMap) => {
      const existing = prevMap[scopeKey] ?? DEFAULT_QUIZZES.map((q) => ({ ...q }));
      return {
        ...prevMap,
        [scopeKey]: updater(existing),
      };
    });
  };

  const toggleLock = (id: string) => {
    updateScopedSessions((prev) =>
      prev.map((session) =>
        session.id === id ? { ...session, locked: !session.locked } : session
      )
    );
  };

  const setAllLocked = (locked: boolean) => {
    updateScopedSessions((prev) => prev.map((session) => ({ ...session, locked })));
  };

  const handleDeleteCustomQuiz = (id: string) => {
    updateScopedSessions((prev) => prev.filter((session) => session.id !== id));
    if (pptSuccess?.session.id === id) {
      setPptSuccess(null);
      if (pptInputRef.current) {
        pptInputRef.current.value = '';
      }
    }
    if (previewSession?.id === id) {
      setPreviewSession(null);
    }
  };

  const handleCreateQuiz = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle || !scopeKey) return;

    const count = Math.max(1, parseInt(newQuestionsCount, 10) || 15);
    const created: QuizSession = {
      id: `lq-${Date.now()}`,
      title: trimmedTitle,
      host: user?.name || (user?.role === 'admin' ? 'Admin' : 'Trainer'),
      participants: 0,
      status: newStatus,
      startsIn: newStatus === 'SCHEDULED' ? newStartsIn.trim() || 'Scheduled' : undefined,
      questionsCount: count,
      timePerQuestion: newTimePerQuestion.trim() || '30s',
      category: newCategory.trim() || 'General',
      locked: false,
      isCustom: true,
    };

    updateScopedSessions((prev) => [created, ...prev]);
    setNewTitle('');
    setNewQuestionsCount('15');
    setNewTimePerQuestion('30s');
    setNewStatus('LIVE');
    setIsCreating(false);
  };

  const handlePptFileProcess = async (file: File) => {
    if (!scopeKey) return;
    setPptError(null);
    setPptSuccess(null);
    setIsGeneratingPptQuiz(true);

    try {
      const generated = await generateQuizFromPptFile(file, {
        desiredQuestions: pptDesiredQuestions,
        defaultCategory: formatBranchesLabel(scope.branches, scope.collegeId) || 'Quiz',
      });

      const createdSession: QuizSession = {
        id: `lq-ppt-${Date.now()}`,
        title: generated.title,
        host: user?.name || (user?.role === 'admin' ? 'Admin' : 'Trainer'),
        participants: 0,
        status: 'LIVE',
        questionsCount: generated.questions.length,
        timePerQuestion: `${pptTimePerQuestionSec}s`,
        category: generated.category,
        locked: false,
        isCustom: true,
        sourcePptName: generated.sourceFileName,
        sourceFileKind: generated.sourceFileKind,
        slideCount: generated.slideCount,
        generatedQuestions: generated.questions,
      };

      updateScopedSessions((prev) => [createdSession, ...prev]);
      setActiveFilter('all');
      setPptSuccess({
        session: createdSession,
        slideCount: generated.slideCount,
        generationMs: generated.generationMs,
      });
    } catch (err) {
      setPptError(
        err instanceof Error ? err.message : 'Failed to generate quiz from PowerPoint file.'
      );
    } finally {
      setIsGeneratingPptQuiz(false);
      if (pptInputRef.current) {
        pptInputRef.current.value = '';
      }
    }
  };

  const handlePptInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handlePptFileProcess(file);
    }
  };

  const handlePptDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingPpt) setIsDraggingPpt(true);
  };

  const handlePptDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPpt(false);
  };

  const handlePptDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPpt(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handlePptFileProcess(file);
    }
  };

  const filteredSessions = useMemo(() => {
    let list = isAdminOrTrainer
      ? currentSessions
      : currentSessions.filter((s) => !s.locked);

    if (activeFilter === 'live') {
      list = list.filter((s) => s.status === 'LIVE');
    } else if (activeFilter === 'upcoming') {
      list = list.filter((s) => s.status !== 'LIVE');
    }
    return list;
  }, [currentSessions, activeFilter, isAdminOrTrainer]);

  const unlockedCount = useMemo(
    () => currentSessions.filter((s) => !s.locked).length,
    [currentSessions]
  );

  const showQuizContent = !isAdminOrTrainer || Boolean(scopeKey);

  return (
    <div className="space-y-6 animate-in pb-10">
      {/* ── Page Header ────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[#1a1d23]">
              Live Quizzes
            </h1>
            <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 font-semibold text-[11px]">
              Beta
            </span>
          </div>
          <p className="text-slate-500 text-sm mt-0.5">
            {isAdminOrTrainer
              ? 'Select a college, year, branch, and one or more sections (including merged sections) to manage live quizzes.'
              : 'Compete in real-time speed rounds with your batchmates and test your placement readiness.'}
          </p>
        </div>

        {/* Filter Pills (shown when quiz list is visible) */}
        {showQuizContent && (
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg border border-slate-200 self-start sm:self-center">
            {[
              { id: 'all', label: 'All' },
              { id: 'live', label: 'Live Now' },
              { id: 'upcoming', label: 'Upcoming' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-all whitespace-nowrap cursor-pointer ${
                  activeFilter === tab.id
                    ? 'bg-white text-blue-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Progressive College -> Year -> Branch -> Section(s) Selector (Trainer & Admin) ── */}
      {isAdminOrTrainer && (
        <CollegeScopeSelector
          moduleLabel="Quizzes"
          scope={scope}
          onChange={setScope}
        />
      )}

      {/* ── Sessions Grid (only shown after scope is selected for Trainer/Admin) ── */}
      {showQuizContent && (
        <div className="space-y-4">
          {/* ── Instant PPT-to-Quiz Upload Panel (Trainer & Admin) ── */}
          {isAdminOrTrainer && (
            <section className="bg-white rounded-xl border border-blue-200/80 shadow-xs p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-[#1a1d23]">
                        Instant Quiz from PPT, PDF &amp; Excel
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Upload a PowerPoint (.pptx, .ppt), PDF (.pdf), or Excel (.xlsx, .xls, .csv) file to automatically extract questions and publish a live quiz for{' '}
                      <span className="font-semibold text-slate-700">{scopeLabel}</span>.
                    </p>
                  </div>
                </div>

                {/* Quick Generation Options (Stepper Controls) */}
                <div className="flex flex-wrap items-center gap-3 self-start lg:self-auto">
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                    <span>Questions:</span>
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setPptDesiredQuestions((prev) => Math.max(1, prev - 1))
                        }
                        disabled={isGeneratingPptQuiz || pptDesiredQuestions <= 1}
                        aria-label="Decrease question count"
                        className="px-2 py-1.5 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="min-w-[2.25rem] text-center font-bold text-slate-800 select-none">
                        {pptDesiredQuestions}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPptDesiredQuestions((prev) => Math.min(30, prev + 1))
                        }
                        disabled={isGeneratingPptQuiz || pptDesiredQuestions >= 30}
                        aria-label="Increase question count"
                        className="px-2 py-1.5 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                    <span>Time / Q:</span>
                    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setPptTimePerQuestionSec((prev) => Math.max(10, prev - 5))
                        }
                        disabled={isGeneratingPptQuiz || pptTimePerQuestionSec <= 10}
                        aria-label="Decrease time per question"
                        className="px-2 py-1.5 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="min-w-[2.75rem] text-center font-bold text-slate-800 select-none">
                        {pptTimePerQuestionSec}s
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPptTimePerQuestionSec((prev) => Math.min(120, prev + 5))
                        }
                        disabled={isGeneratingPptQuiz || pptTimePerQuestionSec >= 120}
                        aria-label="Increase time per question"
                        className="px-2 py-1.5 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Drag-and-Drop PPT Upload Zone */}
              <div
                onDragOver={handlePptDragOver}
                onDragLeave={handlePptDragLeave}
                onDrop={handlePptDrop}
                className={`relative rounded-xl border-2 border-dashed transition-all p-5 text-center ${
                  isDraggingPpt
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-slate-200 bg-slate-50/60 hover:border-blue-400 hover:bg-blue-50/30'
                }`}
              >
                <input
                  ref={pptInputRef}
                  id={pptInputId}
                  type="file"
                  accept=".pptx,.ppt,.pdf,.xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  onChange={handlePptInputChange}
                  disabled={isGeneratingPptQuiz}
                  className="sr-only"
                />

                {isGeneratingPptQuiz ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-2">
                    <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                    <p className="text-xs font-semibold text-blue-700">
                      Reading file and generating live quiz questions...
                    </p>
                  </div>
                ) : (
                  <label
                    htmlFor={pptInputId}
                    className="flex flex-col sm:flex-row items-center justify-center gap-3 cursor-pointer"
                  >
                    <div className="h-10 w-10 rounded-full bg-white border border-slate-200 shadow-xs flex items-center justify-center text-blue-600 shrink-0">
                      <UploadCloud className="w-5 h-5" />
                    </div>
                    <div className="text-center sm:text-left">
                      <p className="text-xs font-bold text-[#1a1d23]">
                        Drop your PPT, PDF, or Excel file here, or{' '}
                        <span className="text-blue-600 underline underline-offset-2">
                          click to upload
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Supports .pptx, .ppt, .pdf, .xlsx, .xls, .csv up to 25 MB • Quiz is created and unlocked immediately
                      </p>
                    </div>
                  </label>
                )}
              </div>

              {/* Error Banner */}
              {pptError && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{pptError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPptError(null)}
                    className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    aria-label="Dismiss error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Success Banner */}
              {pptSuccess && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                  <div className="flex items-start gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                    <div className="min-w-0">
                      <span className="font-bold">Live Quiz Created!</span>{' '}
                      Generated{' '}
                      <span className="font-semibold">
                        {pptSuccess.session.questionsCount} questions
                      </span>{' '}
                      from{' '}
                      <span className="font-semibold">
                        {pptSuccess.session.sourcePptName}
                      </span>{' '}
                      ({pptSuccess.slideCount} slides) in{' '}
                      <span className="font-semibold">
                        {(pptSuccess.generationMs / 1000).toFixed(2)}s
                      </span>
                      .
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setPreviewSession(pptSuccess.session)}
                      className="text-xs py-1 px-2.5 border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100/60"
                    >
                      <Eye className="w-3.5 h-3.5 mr-1" />
                      Preview Questions
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => handleDeleteCustomQuiz(pptSuccess.session.id)}
                      className="text-xs py-1 px-2.5 border-rose-200 bg-white text-rose-700 hover:bg-rose-50 hover:border-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                      Remove File
                    </Button>
                  </div>
                </div>
              )}
            </section>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1a1d23]">
                {isAdminOrTrainer && scopeLabel
                  ? `Quizzes for ${scopeLabel}`
                  : 'Available Live Sessions'}
              </h2>
              <p className="text-xs text-slate-400">
                {isAdminOrTrainer
                  ? scope.sections.length > 1
                    ? `${unlockedCount} of ${currentSessions.length} quizzes unlocked for ${scope.sections.length} merged sections (${scope.sections.join(', ')})`
                    : `${unlockedCount} of ${currentSessions.length} quizzes unlocked for this section`
                  : 'Join an ongoing round or register for upcoming cohort battles'}
              </p>
            </div>

            {isAdminOrTrainer && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAllLocked(false)}
                  className="text-xs py-1.5 px-3 border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <Unlock className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                  Unlock All
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAllLocked(true)}
                  className="text-xs py-1.5 px-3 border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  <Lock className="w-3.5 h-3.5 mr-1.5 text-rose-600" />
                  Lock All
                </Button>
                <Button
                  type="button"
                  onClick={() => setIsCreating((prev) => !prev)}
                  className="text-xs py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {isCreating ? (
                    <>
                      <X className="w-3.5 h-3.5 mr-1.5" />
                      Close
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 mr-1.5 fill-current" />
                      Start Quiz
                    </>
                  )}
                </Button>
              </div>
            )}
          </div>

          {/* Inline Create Quiz Panel for Active Cohort */}
          {isAdminOrTrainer && isCreating && (
            <form
              onSubmit={handleCreateQuiz}
              className="bg-white rounded-xl border border-blue-200 p-5 shadow-xs space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#1a1d23]">
                  New Quiz for {scopeLabel}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  aria-label="Close form"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Quiz Title
                  </label>
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="e.g., Unit 2 DSA Rapid Fire"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Computer Science"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Status
                  </label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as 'LIVE' | 'SCHEDULED')}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white focus:border-blue-500"
                  >
                    <option value="LIVE">Live Now</option>
                    <option value="SCHEDULED">Scheduled</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Questions
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={newQuestionsCount}
                    onChange={(e) => setNewQuestionsCount(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Time / Question
                  </label>
                  <input
                    type="text"
                    value={newTimePerQuestion}
                    onChange={(e) => setNewTimePerQuestion(e.target.value)}
                    placeholder="30s"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white focus:border-blue-500"
                  />
                </div>
                {newStatus === 'SCHEDULED' && (
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Scheduled Time Label
                    </label>
                    <input
                      type="text"
                      value={newStartsIn}
                      onChange={(e) => setNewStartsIn(e.target.value)}
                      placeholder="Tomorrow, 11:00 AM"
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:bg-white focus:border-blue-500"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsCreating(false)}
                  className="text-xs py-1.5 px-3 border-slate-200 text-slate-600"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="text-xs py-1.5 px-4 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  Save Quiz
                </Button>
              </div>
            </form>
          )}

          {filteredSessions.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-xl border border-slate-200">
              <p className="text-slate-500 font-medium text-sm">
                No live sessions available matching your filter.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {filteredSessions.map((session) => {
                const isLive = session.status === 'LIVE';
                const hasGeneratedQuestions = Boolean(session.generatedQuestions?.length);

                return (
                  <div
                    key={session.id}
                    className={`bg-white rounded-xl border p-5 transition-all flex flex-col justify-between ${
                      session.locked
                        ? 'border-slate-200 bg-slate-50/50'
                        : 'border-[#e2e5ea] hover:border-blue-300 shadow-xs'
                    }`}
                  >
                    <div>
                      {/* Top Row: Category + Status + Lock */}
                      <div className="flex items-center justify-between mb-3 gap-2">
                        <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 truncate">
                          {session.category}
                        </span>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isLive ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-rose-600" />
                              LIVE NOW
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 bg-slate-50 px-2 py-0.5 rounded border border-slate-200">
                              <Clock className="w-3 h-3 text-slate-400" />
                              {session.startsIn}
                            </span>
                          )}

                          {isAdminOrTrainer && (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleLock(session.id)}
                                className={`p-1 rounded border transition-all cursor-pointer ${
                                  session.locked
                                    ? 'bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100'
                                    : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                                }`}
                                title={session.locked ? 'Click to unlock' : 'Click to lock'}
                              >
                                {session.locked ? (
                                  <Lock className="w-3.5 h-3.5 text-rose-600" />
                                ) : (
                                  <Unlock className="w-3.5 h-3.5 text-slate-500" />
                                )}
                              </button>
                              {session.isCustom && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomQuiz(session.id)}
                                  className="p-1 rounded border bg-slate-50 text-slate-400 border-slate-200 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-all cursor-pointer"
                                  title={session.sourcePptName ? 'Remove PPT & quiz' : 'Delete quiz'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Title & Host */}
                      <div className="mb-4">
                        <h3 className="font-bold text-[#1a1d23] text-sm leading-snug">
                          {session.title}
                        </h3>
                        <p className="text-xs text-slate-400 mt-1">
                          Hosted by{' '}
                          <span className="font-medium text-slate-600">{session.host}</span>
                        </p>
                        {session.sourcePptName && (
                          <div className="inline-flex items-center gap-1.5 mt-2 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 text-[11px] font-medium max-w-full">
                            <FileText className="w-3 h-3 shrink-0" />
                            <span className="truncate">
                              {session.sourceFileKind || 'PPT'}: {session.sourcePptName}
                              {session.slideCount && (session.sourceFileKind || 'PPT') === 'PPT'
                                ? ` (${session.slideCount} slides)`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Stats Grid */}
                      <div className="grid grid-cols-3 gap-2 py-2.5 px-3 bg-[#f8fafc] border border-slate-200/80 rounded-lg text-center mb-5">
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-semibold">
                            Questions
                          </span>
                          <span className="text-xs font-bold text-[#1a1d23] mt-0.5 block">
                            {session.questionsCount}
                          </span>
                        </div>
                        <div className="border-x border-slate-200">
                          <span className="block text-[10px] text-slate-400 uppercase font-semibold">
                            Time / Q
                          </span>
                          <span className="text-xs font-bold text-[#1a1d23] mt-0.5 block">
                            {session.timePerQuestion}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-slate-400 uppercase font-semibold">
                            Players
                          </span>
                          <span className="text-xs font-bold text-[#1a1d23] mt-0.5 block">
                            {session.participants}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="space-y-2">
                      {isAdminOrTrainer && hasGeneratedQuestions && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setPreviewSession(session)}
                          className="w-full text-xs font-semibold py-2 border-blue-200 text-blue-700 hover:bg-blue-50"
                        >
                          <Eye className="w-3.5 h-3.5 mr-1.5" />
                          View Generated Questions ({session.generatedQuestions?.length})
                        </Button>
                      )}

                      {session.locked ? (
                        <Button
                          className="w-full text-xs font-semibold py-2 bg-slate-100 text-slate-700 cursor-not-allowed border border-slate-300 shadow-none"
                          disabled
                        >
                          <Lock className="w-3.5 h-3.5 mr-1 text-slate-600" /> Locked
                        </Button>
                      ) : isLive ? (
                        <Button className="w-full text-xs font-semibold py-2 bg-blue-600 hover:bg-blue-700 text-white shadow-xs">
                          <Play className="w-3.5 h-3.5 mr-1 fill-current" /> Enter Live Quiz
                        </Button>
                      ) : (
                        <Button
                          className="w-full text-xs font-semibold py-2 bg-slate-100 text-slate-700 cursor-not-allowed border border-slate-300 shadow-none"
                          disabled
                        >
                          <Lock className="w-3.5 h-3.5 mr-1 text-slate-600" /> Locked
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── Native Modal Dialog for Generated Questions Preview ── */}
      <dialog
        ref={previewDialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby={previewTitleId}
        className="m-auto w-[min(92vw,760px)] max-h-[85vh] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-900/50 backdrop:backdrop-blur-[2px]"
      >
        {previewSession && (
          <div className="flex flex-col max-h-[85vh]">
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-100">
              <div>
                <h3 id={previewTitleId} className="text-base font-bold text-[#1a1d23]">
                  {previewSession.title}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {previewSession.sourcePptName
                    ? `Generated from ${previewSession.sourcePptName} (${previewSession.slideCount ?? 0} slides)`
                    : 'Generated quiz questions'}{' '}
                  • {previewSession.generatedQuestions?.length ?? 0} questions
                </p>
              </div>
              <button
                type="button"
                onClick={() => previewDialogRef.current?.close()}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Close questions preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-4 space-y-4">
              {(previewSession.generatedQuestions ?? []).map((q, idx) => (
                <div
                  key={q.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-[#1a1d23] leading-relaxed">
                      <span className="text-blue-600 mr-1.5">Q{idx + 1}.</span>
                      {q.question}
                    </p>
                    <span className="shrink-0 text-[10px] font-semibold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-500">
                      Slide {q.slideNumber}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = optIdx === q.correctIndex;
                      const letter = String.fromCharCode(65 + optIdx);
                      return (
                        <div
                          key={`${q.id}-${optIdx}`}
                          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                            isCorrect
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-bold shrink-0 ${
                              isCorrect
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {letter}
                          </span>
                          <span className="leading-snug">{opt}</span>
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-slate-500 border-t border-slate-200/70 pt-2">
                    {q.explanation}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end px-6 py-3 border-t border-slate-100 bg-slate-50/70">
              <Button
                type="button"
                onClick={() => previewDialogRef.current?.close()}
                className="text-xs py-1.5 px-4 bg-blue-600 hover:bg-blue-700 text-white"
              >
                Done
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
};
