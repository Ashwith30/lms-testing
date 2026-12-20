import {
  Test, Schedule, Attempt, Question, ScheduleAttendance, ExtendSchedulePayload,
  AttemptPaper, AttemptPaperState, ViolationResult, ViolationType, TestSectionConfig
} from '../types';
import { api } from './api';

export interface FlaggedAttempt {
  attemptId: string;
  studentId: string;
  studentName: string;
  rollNumber?: string | null;
  status: string;
  strikes: number;
  flagReason?: string | null;
  reviewStatus?: string | null;
  pausedAt?: string | null;
  violationLogs?: { type: string; timestamp: string; reason?: string }[];
}

export interface WrittenAnswer {
  questionId: string;
  question: string;
  maxMarks: number;
  answer?: string | null;
  marksAwarded?: number | null;
  explanation?: string | null;
}

export const testService = {
  getTrainerTests: async (trainerId?: string): Promise<Test[]> => {
    const url = trainerId ? `/tests?createdBy=${trainerId}` : '/tests';
    const res = await api.get(url);
    return res.data;
  },

  createTest: async (test: Omit<Test, 'id' | 'createdAt'>): Promise<Test> => {
    const res = await api.post('/tests', test);
    return res.data;
  },

  updateTest: async (testId: string, updates: Partial<Test>): Promise<Test> => {
    const res = await api.put(`/tests/${testId}`, updates);
    return res.data;
  },

  deleteTest: async (testId: string): Promise<void> => {
    await api.delete(`/tests/${testId}`);
  },

  scheduleTest: async (schedule: Omit<Schedule, 'id'>): Promise<Schedule> => {
    const res = await api.post('/schedules', schedule);
    return res.data;
  },

  updateSchedule: async (scheduleId: string, updates: Partial<Schedule>): Promise<Schedule> => {
    const res = await api.put(`/schedules/${scheduleId}`, updates);
    return res.data;
  },

  getScheduleById: async (scheduleId: string): Promise<Schedule | undefined> => {
    try {
      const res = await api.get(`/schedules/${scheduleId}`);
      return res.data;
    } catch {
      return undefined;
    }
  },

  deleteSchedule: async (scheduleId: string): Promise<void> => {
    await api.delete(`/schedules/${scheduleId}`);
  },

  getBatches: async (): Promise<string[]> => {
    try {
      const res = await api.get('/batches');
      return res.data.map((b: any) => typeof b === 'string' ? b : (b.name || b.id));
    } catch {
      return [];
    }
  },

  cloneTest: async (testId: string, customTitle?: string): Promise<Test> => {
    const res = await api.post(`/tests/${testId}/clone`, { title: customTitle });
    return res.data;
  },

  reconductTest: async (payload: {
    testId: string;
    startTime: string;
    endTime: string;
    assignedStudents?: string[];
    assignedBatch?: string;
    cloneTest?: boolean;
    newTestTitle?: string;
  }): Promise<{ schedule: Schedule; clonedTest?: Test; message: string }> => {
    const res = await api.post(`/tests/${payload.testId}/reconduct`, payload);
    return res.data;
  },

  getScheduleAttendance: async (scheduleId: string): Promise<ScheduleAttendance> => {
    const res = await api.get(`/schedules/${scheduleId}/attendance`);
    return res.data;
  },

  extendSchedule: async (
    scheduleId: string, 
    payload: ExtendSchedulePayload
  ): Promise<{ schedule: Schedule; isMakeupSession?: boolean; targetStudentsCount?: number; message: string }> => {
    const res = await api.post(`/schedules/${scheduleId}/extend`, payload);
    return res.data;
  },

  getSchedulesForTest: async (testId: string): Promise<Schedule[]> => {
    try {
      const res = await api.get(`/tests/${testId}/schedules`);
      return res.data;
    } catch {
      const allScheds = await api.get('/schedules');
      return (allScheds.data || []).filter((s: Schedule) => s.testId === testId);
    }
  },

  getStudentUpcomingTests: async (studentId: string) => {
    const [schedulesRes, testsRes, attemptsRes, userRes] = await Promise.all([
      api.get('/schedules'),
      api.get('/tests'),
      api.get(`/attempts?studentId=${studentId}`),
      api.get(`/users/${studentId}`).catch(() => ({ data: null }))
    ]);
    
    const schedules: Schedule[] = schedulesRes.data || [];
    const tests: Test[] = testsRes.data || [];
    const attempts: Attempt[] = attemptsRes.data || [];
    const studentUser = userRes.data;

    const nowMs = Date.now();
    
    return schedules.map(s => {
      const test = tests.find(t => t.id === s.testId);
      if (!test) return null;

      // Fail-closed batch check: if a schedule targets a specific batch, require a matching student batch
      if (s.assignedBatch && s.assignedBatch.trim().toLowerCase() !== 'all') {
        const studentBatch = studentUser?.batch?.trim().toLowerCase();
        if (!studentBatch || studentBatch !== s.assignedBatch.trim().toLowerCase()) {
          return null;
        }
      }
      if (s.assignedStudents && s.assignedStudents.length > 0 && !s.assignedStudents.includes('all')) {
        if (!s.assignedStudents.includes(studentId)) {
          return null; // Not in assigned student list
        }
      }

      // Find attempt specific to this schedule, preferring in_progress then latest
      const schedAttempts = attempts.filter(a => a.scheduleId === s.id || (!a.scheduleId && a.testId === s.testId));
      const inProgAttempt = schedAttempts.find(a => a.status === 'in_progress');
      const submittedCount = schedAttempts.filter(a => a.status === 'submitted' || a.status === 'auto_submitted').length;
      const attemptsAllowed = s.attemptsAllowed || 1;
      const attempt = inProgAttempt || schedAttempts[schedAttempts.length - 1];

      const isCompleted = !inProgAttempt && submittedCount >= attemptsAllowed;
      const startMs = Date.parse(s.startTime);
      const endMs = Date.parse(s.endTime);
      const isAvailable = !Number.isNaN(startMs) && !Number.isNaN(endMs) && nowMs >= startMs && nowMs <= endMs && !isCompleted;

      return {
        schedule: s,
        test: test as Test,
        attempt,
        isAvailable
      };
    }).filter((item): item is NonNullable<typeof item> => item !== null);
  },

  getTestDetails: async (testId: string): Promise<Test | undefined> => {
    try {
      const res = await api.get(`/tests/${testId}`);
      return res.data;
    } catch {
      const testsRes = await api.get('/tests');
      return testsRes.data.find((t: Test) => t.id === testId);
    }
  },

  getTestSchedule: async (testId: string, scheduleId?: string): Promise<Schedule | undefined> => {
    const schedulesRes = await api.get('/schedules');
    const allSchedules: Schedule[] = schedulesRes.data || [];
    if (scheduleId) {
      return allSchedules.find(s => s.id === scheduleId);
    }
    // Return the active or latest upcoming schedule
    const testSchedules = allSchedules.filter(s => s.testId === testId);
    if (testSchedules.length === 0) return undefined;
    const nowMs = Date.now();
    const active = testSchedules.find(s => {
      const st = Date.parse(s.startTime);
      const en = Date.parse(s.endTime);
      return !Number.isNaN(st) && !Number.isNaN(en) && nowMs >= st && nowMs <= en;
    });
    if (active) return active;
    const upcoming = testSchedules
      .filter(s => Date.parse(s.startTime) > nowMs)
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
    if (upcoming.length > 0) return upcoming[0];
    return testSchedules[testSchedules.length - 1];
  },
  
  getExamQuestions: async (testId: string, scheduleId?: string): Promise<Question[]> => {
    const query = scheduleId ? `?scheduleId=${encodeURIComponent(scheduleId)}` : '';
    const res = await api.get(`/tests/${testId}/attempt-questions${query}`);
    return res.data;
  },

  // --- Exam engine ---
  getAttemptPaper: async (attemptId: string): Promise<AttemptPaper> => {
    const res = await api.get(`/attempts/${attemptId}/paper`);
    return res.data;
  },

  getAttemptState: async (attemptId: string): Promise<AttemptPaperState> => {
    const res = await api.get(`/attempts/${attemptId}/state`);
    return res.data;
  },

  goToNextSection: async (attemptId: string): Promise<AttemptPaperState> => {
    const res = await api.post(`/attempts/${attemptId}/sections/next`);
    return res.data;
  },

  reportViolation: async (
    attemptId: string,
    payload: { type: ViolationType; reason?: string; severity?: string; snapshotUrl?: string }
  ): Promise<ViolationResult> => {
    const res = await api.post(`/attempts/${attemptId}/violations`, payload);
    return res.data;
  },

  getTestSections: async (testId: string): Promise<TestSectionConfig[]> => {
    const res = await api.get(`/tests/${testId}/sections`);
    return res.data;
  },

  saveTestSections: async (testId: string, sections: TestSectionConfig[]): Promise<TestSectionConfig[]> => {
    const res = await api.put(`/tests/${testId}/sections`, { sections });
    return res.data;
  },

  getFlaggedAttempts: async (scheduleId: string): Promise<FlaggedAttempt[]> => {
    const res = await api.get(`/schedules/${scheduleId}/flagged`);
    return res.data;
  },

  resumeAttempt: async (attemptId: string, clearFlag = false) => {
    const res = await api.post(`/attempts/${attemptId}/resume`, { clearFlag });
    return res.data;
  },

  getWrittenAnswers: async (attemptId: string): Promise<WrittenAnswer[]> => {
    const res = await api.get(`/attempts/${attemptId}/written-answers`);
    return res.data;
  },

  gradeWrittenAnswer: async (attemptId: string, questionId: string, marks: number) => {
    const res = await api.post(`/attempts/${attemptId}/grade-written`, { questionId, marks });
    return res.data as { score: number; percentage: number; gradingStatus: string };
  },

  getQuestionsForTest: async (testId: string): Promise<Question[]> => {
    const res = await api.get(`/tests/${testId}/attempt-questions`);
    return res.data;
  },

  getAttemptReview: async (attemptId: string): Promise<Question[]> => {
    const res = await api.get(`/attempts/${attemptId}/review`);
    return res.data;
  },


  startAttempt: async (studentId: string, testId: string, scheduleId?: string): Promise<Attempt> => {
    const test = await testService.getTestDetails(testId);
    if (!test) throw new Error('Test not found');

    const attemptsRes = await api.get(`/attempts?studentId=${studentId}`);
    const userAttempts: Attempt[] = attemptsRes.data || [];
    
    // Resume existing in-progress attempt if present; otherwise let backend enforce attemptsAllowed for valid retakes
    const inProgressAttempt = scheduleId
      ? userAttempts.find((a: Attempt) => a.testId === testId && a.scheduleId === scheduleId && a.status === 'in_progress')
      : userAttempts.find((a: Attempt) => a.testId === testId && a.status === 'in_progress');
    
    if (inProgressAttempt) {
      return inProgressAttempt;
    }

    const initialAnswers: Record<string, any> = {};
    (test.questionIds || []).forEach(id => {
      initialAnswers[id] = { questionId: id, selectedOption: null, status: 'not_visited' };
    });

    const newAttempt: { testId: string; scheduleId?: string; answers?: Record<string, any> } = {
      testId,
      ...(scheduleId ? { scheduleId } : {}),
      answers: initialAnswers,
    };

    const res = await api.post('/attempts', newAttempt);
    return res.data;
  },

  updateAttempt: async (attemptId: string, updates: Partial<Attempt>) => {
    await api.put(`/attempts/${attemptId}`, updates);
  },

  submitAttempt: async (
    attemptId: string, 
    isAutoSubmit: boolean = false, 
    currentAnswers?: Record<string, any>, 
    violations?: number,
    violationLogs?: import('../types').ViolationLog[],
    proctoringSummary?: import('../types').ProctoringSummary
  ): Promise<Attempt> => {
    // Submit to server for secure server-side scoring & completion
    // Ensure any remaining base64 logs are offloaded before final submission
    let cleanLogs = violationLogs;
    if (violationLogs && violationLogs.some(l => l.snapshotUrl?.startsWith('data:'))) {
      cleanLogs = await Promise.all(violationLogs.map(async (l) => {
        if (l.snapshotUrl?.startsWith('data:')) {
          try {
            const res = await api.post(`/attempts/${attemptId}/snapshots`, { image: l.snapshotUrl });
            if (res.data?.snapshotUrl) {
              l.snapshotUrl = res.data.snapshotUrl;
              return l;
            }
          } catch (e) {
            console.warn('Final submit snapshot offload failed, retaining proof:', e);
          }
        }
        return l;
      }));
    }

    const payload: {
      isAutoSubmit: boolean;
      currentAnswers?: Record<string, any>;
      violations?: number;
      violationLogs?: import('../types').ViolationLog[];
      proctoringSummary?: import('../types').ProctoringSummary;
    } = {
      isAutoSubmit,
      ...(currentAnswers ? { currentAnswers } : {}),
      ...(violations !== undefined ? { violations } : {}),
    };

    if (cleanLogs) payload.violationLogs = cleanLogs;
    if (proctoringSummary) payload.proctoringSummary = proctoringSummary;

    const res = await api.post(`/attempts/${attemptId}/submit`, payload);
    return res.data;
  },

  getStudentDashboardData: async (studentId: string) => {
    const res = await api.get(`/student/dashboard/${studentId}`);
    return res.data as {
      upcoming_tests: {
        schedule: import('../types').Schedule;
        test: import('../types').Test;
        attempt?: import('../types').Attempt;
        isAvailable: boolean;
      }[];
      past_exams: {
        attempt: import('../types').Attempt;
        test: import('../types').Test;
      }[];
      stats: {
        totalCompleted: number;
        averageScore: number;
        highestScore: number;
      };
    };
  },

  getStudentAnalytics: async (studentId: string) => {
    const res = await api.get(`/student/analytics/${studentId}`);
    return res.data;
  }
};
