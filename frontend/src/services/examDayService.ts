import { api } from './api';

export interface ExamBank {
  id: string;
  name: string;
  description?: string;
  questionCount: number;
  categories: { category: string; count: number }[];
}

export interface RosterEntry {
  rollNo: string;
  name?: string;
}

export interface ExamLinkSummary {
  code: string;
  title: string;
  batchLabel?: string;
  isOpen: boolean;
  testId: string;
  scheduleId: string;
  durationMinutes: number;
  questionsPerStudent: number;
  totalMarks: number;
  rosterCount: number;
  openEntry?: boolean;
  cameraEnabled?: boolean;
  autoResumeSeconds?: number;
  autoCheckCode?: boolean;
  createdAt: string;
}

export type RosterStatus = 'not_started' | 'in_progress' | 'paused' | 'submitted';

export interface ExamStudentRow {
  studentId: string;
  rollNo: string;
  name: string;
  year?: string;
  branch?: string;
  status: RosterStatus;
  attemptId: string | null;
  startedAt: string | null;
  submittedAt: string | null;
  score: number | null;
  percentage: number | null;
  strikes: number;
  flagged: boolean;
  flagReason: string | null;
  gradingStatus: string | null;
  codeTestsPassed: number | null;
  codeTestsTotal: number | null;
  currentSection?: string | null;
  currentSectionIndex?: number | null;
  sectionSecondsLeft?: number | null;
  answeredCount?: number;
  questionCount?: number;
  sections?: { title: string; answered: number; total: number; marks: number | null; maxMarks: number }[];
  warnings?: Record<string, number>;
  notedEvents?: number;
  reloads?: number;
  ipAddress?: string | null;
}

export interface StudentEvents {
  attemptId: string;
  startedAt: string | null;
  submittedAt: string | null;
  status: string;
  flagReason: string | null;
  events: { time: string; type: string; reason?: string; counted: boolean }[];
}

export interface ExamLinkDetail extends ExamLinkSummary {
  counts: { rostered: number; notStarted: number; inProgress: number; paused: number; submitted: number; flagged: number };
  students: ExamStudentRow[];
}

export interface CreateExamPayload {
  bankIds: string[];
  title: string;
  batchLabel?: string;
  durationMinutes: number;
  sections: { category: string; count: number }[];
  negativeMarks: number;
  roster: RosterEntry[];
  openNow: boolean;
  showResultToStudent: boolean;
  cameraEnabled?: boolean;
  autoResumeSeconds?: number;
  autoCheckCode?: boolean;
}

export interface OpenExamInfo {
  code: string;
  title: string;
  batchLabel?: string;
  isOpen: boolean;
  durationMinutes: number;
  questionsPerStudent: number;
  totalMarks: number;
  openEntry?: boolean;
}

/** Parse pasted roster text: one student per line, "roll number, name" (comma, tab or 2+ spaces). */
export const parseRosterText = (text: string): RosterEntry[] => {
  const out: RosterEntry[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split(/\t|,|;|\s{2,}/).map((p) => p.trim()).filter(Boolean);
    if (!parts.length) continue;
    const [rollNo, ...rest] = parts;
    if (/^(roll|s\.?\s*no|sl)/i.test(rollNo)) continue; // header row
    out.push({ rollNo, name: rest.join(' ') || undefined });
  }
  return out;
};

export const examDayService = {
  getBanks: async (): Promise<ExamBank[]> => (await api.get('/exam-day/banks')).data,
  listLinks: async (): Promise<ExamLinkSummary[]> => (await api.get('/exam-day/links')).data,
  createLink: async (payload: CreateExamPayload): Promise<ExamLinkSummary & { roster: { added: number; alreadyOnRoster: number; total: number } }> =>
    (await api.post('/exam-day/links', payload)).data,
  getLink: async (code: string): Promise<ExamLinkDetail> => (await api.get(`/exam-day/links/${code}`)).data,
  addRoster: async (code: string, roster: RosterEntry[]) => (await api.post(`/exam-day/links/${code}/roster`, { roster })).data,
  checkCode: async (code: string, opts: { restart?: boolean; applyMarks?: boolean }): Promise<{ checked: number; remaining: number; submittedAttempts: number; error: string | null }> =>
    (await api.post(`/exam-day/links/${code}/check-code`, opts, { timeout: 120000 })).data,
  setOpenEntry: async (code: string, openEntry: boolean): Promise<ExamLinkSummary> => (await api.post(`/exam-day/links/${code}/open-entry`, { openEntry })).data,
  updateSettings: async (code: string, settings: { cameraEnabled?: boolean; autoResumeSeconds?: number; autoCheckCode?: boolean }): Promise<ExamLinkSummary> =>
    (await api.post(`/exam-day/links/${code}/settings`, settings)).data,
  giveExtraTime: async (code: string, attemptId: string, minutes: number): Promise<{ attemptId: string; expiresAt: string }> =>
    (await api.post(`/exam-day/links/${code}/extra-time`, { attemptId, minutes })).data,
  reopenSection: async (code: string, attemptId: string, sectionIndex: number): Promise<{ attemptId: string; currentSectionIndex: number; expiresAt: string }> =>
    (await api.post(`/exam-day/links/${code}/reopen-section`, { attemptId, sectionIndex })).data,
  getStudentEvents: async (code: string, attemptId: string): Promise<StudentEvents> =>
    (await api.get(`/exam-day/links/${code}/students/${attemptId}/events`)).data,
  resumeAll: async (code: string): Promise<{ resumed: number }> => (await api.post(`/exam-day/links/${code}/resume-all`)).data,
  setOpen: async (code: string, isOpen: boolean): Promise<ExamLinkSummary> => (await api.post(`/exam-day/links/${code}/open`, { isOpen })).data,
  downloadResults: async (code: string, filename: string) => {
    const res = await api.get(`/exam-day/links/${code}/results.csv`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
  // Public
  getOpenExam: async (code: string): Promise<OpenExamInfo> => (await api.get(`/open-exam/${code}`)).data,
  enterOpenExam: async (code: string, rollNo: string, extra?: { name?: string; year?: string; branch?: string }) =>
    (await api.post(`/open-exam/${code}/enter`, { rollNo, ...(extra || {}) })).data,
};

export interface CodeRunResult {
  status: string;
  stdout: string;
  stderr: string;
  compileOutput: string;
  message: string;
  time?: string | null;
  memory?: number | null;
}

export interface SampleCaseResult {
  case: number;
  passed: boolean;
  input: string;
  expected: string;
  output: string;
  status: string;
  error: string;
}

export const codeService = {
  runSamples: async (attemptId: string, questionId: string, language: string, source: string): Promise<{ passed: number; total: number; cases: SampleCaseResult[] }> =>
    (await api.post('/code/run-samples', { attemptId, questionId, language, source })).data,
  getLanguages: async (): Promise<{ enabled: boolean; languages: { value: string; label: string }[] }> =>
    (await api.get('/code/languages')).data,
  run: async (language: string, source: string, stdin: string): Promise<CodeRunResult> =>
    (await api.post('/code/run', { language, source, stdin })).data,
  getRunner: async (): Promise<{ enabled: boolean; fromEnvironment: boolean }> => (await api.get('/code/runner')).data,
  setRunnerKey: async (apiKey: string): Promise<{ enabled: boolean }> => (await api.put('/code/runner', { apiKey })).data,
};
