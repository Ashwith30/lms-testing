import { SHAPES } from '../data/shapes.jsx';

export const STORAGE_KEY = 'switch_challenge_6min_unlimited_v1';
export const TOTAL_TIME_SECONDS = 360; // 6 minutes
export const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

/** Two puzzle formats per challenge level, from Foundation to Advanced. */
export const STAGES = [
  {
    stage: 1,
    spec: '4 Shapes · 1 Filter · 3 Options',
    shapeCount: 4,
    filtersBefore: 0,
    filtersAfter: 0,
    optionCount: 3,
  },
  {
    stage: 2,
    spec: '4 Shapes · 1 Filter Before · 3 Options',
    shapeCount: 4,
    filtersBefore: 1,
    filtersAfter: 0,
    optionCount: 3,
  },
  {
    stage: 3,
    spec: '5 Shapes · 1 Filter Before · 4 Options',
    shapeCount: 5,
    filtersBefore: 1,
    filtersAfter: 0,
    optionCount: 4,
  },
  {
    stage: 4,
    spec: '5 Shapes · 2 Filters Before · 4 Options',
    shapeCount: 5,
    filtersBefore: 2,
    filtersAfter: 0,
    optionCount: 4,
  },
  {
    stage: 5,
    spec: '6 Shapes · 2 Filters Before · 4 Options',
    shapeCount: 6,
    filtersBefore: 2,
    filtersAfter: 0,
    optionCount: 4,
  },
  {
    stage: 6,
    spec: '6 Shapes · Between Filters (1 Before + 1 After) · 4 Options',
    shapeCount: 6,
    filtersBefore: 1,
    filtersAfter: 1,
    optionCount: 4,
  },
];

export function formatClock(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function applyOperatorCode(arr, code) {
  return code.map((posOneBased) => arr[posOneBased - 1]);
}

export function runFilterPipeline(initialShapes, beforeFilters, opCode, afterFilters) {
  let current = [...initialShapes];
  for (const f of beforeFilters) {
    current = applyOperatorCode(current, f);
  }
  current = applyOperatorCode(current, opCode);
  for (const f of afterFilters) {
    current = applyOperatorCode(current, f);
  }
  return current;
}

export function generateNonIdentityPermutation(n) {
  const base = Array.from({ length: n }, (_, i) => i + 1);
  let perm;
  let guard = 0;
  do {
    perm = shuffleArray(base);
    guard++;
  } while (guard < 30 && arraysEqual(perm, base));
  return perm;
}

export function generateCloseDistractors(correctCode, count) {
  const n = correctCode.length;
  const seen = new Set([correctCode.join('')]);
  const distractors = [];

  const pairSwaps = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const copy = [...correctCode];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      pairSwaps.push(copy);
    }
  }

  for (const candidate of shuffleArray(pairSwaps)) {
    const key = candidate.join('');
    if (!seen.has(key)) {
      seen.add(key);
      distractors.push(candidate);
      if (distractors.length >= count) return distractors;
    }
  }

  let guard = 0;
  while (distractors.length < count && guard < 100) {
    guard++;
    const cand = generateNonIdentityPermutation(n);
    const key = cand.join('');
    if (!seen.has(key)) {
      seen.add(key);
      distractors.push(cand);
    }
  }
  return distractors;
}

export function generateQuestionForStage(stageObj, seen = new Set()) {
  const n = stageObj.shapeCount;
  const optCount = stageObj.optionCount;

  for (;;) {
    const initialShapes = shuffleArray(SHAPES.map((s) => s.id)).slice(0, n);

    const beforeFilters = Array.from({ length: stageObj.filtersBefore }, () =>
      generateNonIdentityPermutation(n)
    );
    const afterFilters = Array.from({ length: stageObj.filtersAfter }, () =>
      generateNonIdentityPermutation(n)
    );
    const correctOpCode = generateNonIdentityPermutation(n);

    const targetShapes = runFilterPipeline(initialShapes, beforeFilters, correctOpCode, afterFilters);

    if (arraysEqual(initialShapes, targetShapes)) continue;

    const candidateDistractors = generateCloseDistractors(correctOpCode, optCount + 4);
    const validDistractors = [];
    for (const dCode of candidateDistractors) {
      const testOut = runFilterPipeline(initialShapes, beforeFilters, dCode, afterFilters);
      if (!arraysEqual(testOut, targetShapes)) {
        validDistractors.push(dCode);
        if (validDistractors.length === optCount - 1) break;
      }
    }

    if (validDistractors.length < optCount - 1) continue;

    const sig = `${stageObj.stage}|${initialShapes.join(',')}|${targetShapes.join(',')}|${beforeFilters.map((f) => f.join('')).join('-')}|${afterFilters.map((f) => f.join('')).join('-')}`;
    if (seen.has(sig)) continue;
    seen.add(sig);

    const rawOptions = shuffleArray([
      { code: correctOpCode, isCorrect: true },
      ...validDistractors.map((code) => ({ code, isCorrect: false })),
    ]);

    return {
      stageObj,
      initialShapes,
      targetShapes,
      beforeFilters,
      afterFilters,
      options: rawOptions.map((opt, idx) => ({
        letter: OPTION_LETTERS[idx],
        number: idx + 1,
        code: opt.code,
        codeText: opt.code.join(''),
        isCorrect: opt.isCorrect,
      })),
    };
  }

}
