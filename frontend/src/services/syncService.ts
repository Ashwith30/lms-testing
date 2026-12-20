import { api } from './api';
import { AnswerRecord, ViolationLog, ProctoringSummary } from '../types';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

interface PendingSyncItem {
  id: string;
  attemptId: string;
  questionId?: string;
  selectedOption?: string | null;
  textAnswer?: string | null;
  status?: string;
  violations?: number;
  violationLogs?: ViolationLog[];
  proctoringSummary?: ProctoringSummary;
  timestamp: string;
}

const QUEUE_STORAGE_KEY = 'lms_sync_pending_queue_v1';

/** 4xx answers (other than timeouts / rate limits) will fail the same way on every retry. */
const isPermanentRejection = (err: unknown): boolean => {
  const status = (err as { response?: { status?: number } })?.response?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
};

class AttemptSyncEngine {
  private queue: PendingSyncItem[] = [];
  private isFlushing = false;
  private statusListeners: ((status: SyncStatus, pendingCount: number) => void)[] = [];
  private currentStatus: SyncStatus = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced';

  constructor() {
    this.loadQueue();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.notifyStatus('syncing');
        this.flushQueue();
      });

      window.addEventListener('offline', () => {
        this.notifyStatus('offline');
      });

      // Periodically retry failed queue items even while navigator.onLine remains true (e.g. transient 5xx)
      window.setInterval(() => {
        if (this.queue.length > 0 && navigator.onLine && !this.isFlushing) {
          this.flushQueue();
        }
      }, 10000);
    }
  }

  private loadQueue() {
    try {
      const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.queue = parsed;
        }
      }
    } catch {
      this.queue = [];
    }
  }

  private persistQueue() {
    try {
      if (this.queue.length === 0) {
        localStorage.removeItem(QUEUE_STORAGE_KEY);
      } else {
        localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(this.queue));
      }
    } catch (e) {
      console.warn('Queue persistence warning:', e);
    }
  }

  private enqueue(item: PendingSyncItem) {
    this.queue.push(item);
    this.persistQueue();
  }

  public subscribeStatus(listener: (status: SyncStatus, pendingCount: number) => void) {
    this.statusListeners.push(listener);
    listener(this.currentStatus, this.queue.length);
    return () => {
      this.statusListeners = this.statusListeners.filter(l => l !== listener);
    };
  }

  private notifyStatus(status: SyncStatus) {
    this.currentStatus = status;
    this.statusListeners.forEach(l => l(status, this.queue.length));
  }

  /**
   * Save answer locally for 0ms optimistic resilience
   */
  public saveAnswerLocal(attemptId: string, answers: Record<string, AnswerRecord>) {
    try {
      localStorage.setItem(`lms_attempt_${attemptId}_answers`, JSON.stringify(answers));
    } catch (e) {
      console.warn('LocalStorage save error:', e);
    }
  }

  /**
   * Retrieve locally cached answers
   */
  public getLocalAnswers(attemptId: string): Record<string, AnswerRecord> | null {
    try {
      const data = localStorage.getItem(`lms_attempt_${attemptId}_answers`);
      return data ? JSON.parse(data) : null;
    } catch {
      return null;
    }
  }

  /**
   * Automatically offloads any buffered base64 snapshots to the snapshot storage endpoint,
   * converting them into lightweight relative URL references before syncing to the database.
   */
  private async ensureLogsOffloaded(attemptId: string, logs?: ViolationLog[]): Promise<ViolationLog[] | undefined> {
    if (!logs || logs.length === 0) return logs;
    let modified = false;
    const resolved: ViolationLog[] = [];

    for (const log of logs) {
      if (log.snapshotUrl && log.snapshotUrl.startsWith('data:')) {
        try {
          const res = await api.post(`/attempts/${attemptId}/snapshots`, { image: log.snapshotUrl });
          if (res.data?.snapshotUrl) {
            log.snapshotUrl = res.data.snapshotUrl;
            resolved.push(log);
            modified = true;
            continue;
          }
        } catch (e) {
          console.warn('Deferred snapshot upload failed, retaining offline proof:', e);
        }
      }
      resolved.push(log);
    }
    return modified ? resolved : logs;
  }

  /**
   * Directly sync answer to the database
   */
  public async syncAnswerDirect(
    attemptId: string,
    questionId: string,
    selectedOption: string | null,
    status: string,
    violations?: number,
    violationLogs?: ViolationLog[],
    proctoringSummary?: ProctoringSummary,
    textAnswer?: string | null
  ): Promise<boolean> {
    const item: PendingSyncItem = {
      id: `${Date.now()}-${Math.random()}`,
      attemptId,
      questionId,
      selectedOption,
      ...(textAnswer !== undefined ? { textAnswer } : {}),
      status,
      violations,
      violationLogs,
      proctoringSummary,
      timestamp: new Date().toISOString()
    };

    if (!navigator.onLine) {
      this.enqueue(item);
      this.notifyStatus('offline');
      return false;
    }

    this.notifyStatus('syncing');
    try {
      const cleanLogs = await this.ensureLogsOffloaded(attemptId, violationLogs);
      await api.post(`/attempts/${attemptId}/sync-answer`, {
        questionId,
        selectedOption,
        ...(textAnswer !== undefined ? { textAnswer } : {}),
        status,
        ...(violations !== undefined ? { violations } : {}),
        ...(cleanLogs !== undefined ? { violationLogs: cleanLogs } : {}),
        ...(proctoringSummary !== undefined ? { proctoringSummary } : {})
      });
      this.notifyStatus(this.queue.length === 0 ? 'synced' : 'syncing');
      if (this.queue.length > 0) {
        this.flushQueue();
      }
      return true;
    } catch (err) {
      if (isPermanentRejection(err)) {
        // The server refused this answer for good (section closed, test paused or submitted): retrying cannot help
        console.warn('Answer rejected by server:', err);
        this.notifyStatus(this.queue.length === 0 ? 'synced' : 'syncing');
        return false;
      }
      console.warn('Direct answer sync failed, queued for retry:', err);
      this.enqueue(item);
      this.notifyStatus('offline');
      return false;
    }
  }

  /**
   * Direct sync of proctoring violations to DB
   */
  public async syncViolationsDirect(
    attemptId: string,
    violations: number,
    violationLogs: ViolationLog[],
    proctoringSummary?: ProctoringSummary
  ): Promise<boolean> {
    const item: PendingSyncItem = {
      id: `${Date.now()}-${Math.random()}`,
      attemptId,
      violations,
      violationLogs,
      proctoringSummary,
      timestamp: new Date().toISOString()
    };

    if (!navigator.onLine) {
      this.enqueue(item);
      this.notifyStatus('offline');
      return false;
    }

    try {
      const cleanLogs = await this.ensureLogsOffloaded(attemptId, violationLogs);
      await api.post(`/attempts/${attemptId}/sync-answer`, {
        violations,
        violationLogs: cleanLogs,
        proctoringSummary
      });
      return true;
    } catch (err) {
      console.warn('Violation sync failed, queued for retry:', err);
      this.enqueue(item);
      this.notifyStatus('offline');
      return false;
    }
  }

  /**
   * Flush queued pending changes when network is restored
   */
  public async flushQueue() {
    if (this.isFlushing || this.queue.length === 0 || !navigator.onLine) return;
    this.isFlushing = true;
    this.notifyStatus('syncing');

    try {
      while (this.queue.length > 0) {
        const item = this.queue[0];
        const cleanLogs = await this.ensureLogsOffloaded(item.attemptId, item.violationLogs);
        try {
          await api.post(`/attempts/${item.attemptId}/sync-answer`, {
            questionId: item.questionId,
            selectedOption: item.selectedOption,
            ...(item.textAnswer !== undefined ? { textAnswer: item.textAnswer } : {}),
            status: item.status,
            ...(item.violations !== undefined ? { violations: item.violations } : {}),
            ...(cleanLogs !== undefined ? { violationLogs: cleanLogs } : {}),
            ...(item.proctoringSummary !== undefined ? { proctoringSummary: item.proctoringSummary } : {})
          });
        } catch (err) {
          // Drop items the server will never accept so they cannot block everything queued behind them
          if (!isPermanentRejection(err)) throw err;
          console.warn('Dropping queued answer rejected by server:', err);
        }
        this.queue.shift();
        this.persistQueue();
      }
      this.notifyStatus('synced');
    } catch (e) {
      console.warn('Queue flush encountered error:', e);
      this.notifyStatus('offline');
    } finally {
      this.isFlushing = false;
    }
  }

  /**
   * Clean up attempt cached data upon normal submit
   */
  public clearLocalAttempt(attemptId: string) {
    try {
      localStorage.removeItem(`lms_attempt_${attemptId}_answers`);
      this.queue = this.queue.filter(q => q.attemptId !== attemptId);
      this.persistQueue();
    } catch {}
  }
}

export const syncService = new AttemptSyncEngine();
