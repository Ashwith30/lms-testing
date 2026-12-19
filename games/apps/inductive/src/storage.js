/**
 * Browser-local persistence for player preferences, personal bests,
 * and discovered rule mastery across sessions.
 */

const STORAGE_KEY = 'axiom_grid_progress_v1';

const DEFAULT_STATE = {
  theme: 'light',
  muted: false,
  quickSubmit: false,
  bestScore: 0,
  bestStreak: 0,
  totalSolved: 0,
  totalAttempted: 0,
  logic: {}, // { [logicType]: { seen, correct, totalMs } }
  answers: [], // [{ level, logicTypes, attributes, seed, correct, ms, at }]
};

export function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      logic: parsed?.logic && typeof parsed.logic === 'object' ? parsed.logic : {},
      answers: Array.isArray(parsed?.answers) ? parsed.answers : [],
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveProgress(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

/** Stores one answer (level, logic types, attributes, seed, correct, time) and per-type totals. */
export function recordAnswer(prev, record) {
  const logic = { ...prev.logic };
  for (const type of record.logicTypes) {
    const e = logic[type] || { seen: 0, correct: 0, totalMs: 0 };
    logic[type] = {
      seen: e.seen + 1,
      correct: e.correct + (record.correct ? 1 : 0),
      totalMs: e.totalMs + record.ms,
    };
  }
  return {
    ...prev,
    totalAttempted: prev.totalAttempted + 1,
    totalSolved: prev.totalSolved + (record.correct ? 1 : 0),
    logic,
    answers: [...prev.answers, record].slice(-500),
  };
}
