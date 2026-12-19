export const LEVEL_COUNT = 3;
export const LEVEL_BLOCK_SIZE = 4;
export const LEVEL_PASS_COUNT = 3;

export function reviewLevelBlock(level, correct, attempts) {
  if (attempts < LEVEL_BLOCK_SIZE || correct < LEVEL_PASS_COUNT) return level;
  return Math.min(level + 1, LEVEL_COUNT);
}

export function recordLevelAttempt(progress, passed) {
  const attempts = progress.attempts + 1;
  const correct = progress.correct + Number(passed);
  if (attempts < LEVEL_BLOCK_SIZE) return { ...progress, attempts, correct };
  return { level: reviewLevelBlock(progress.level, correct, attempts), attempts: 0, correct: 0 };
}

export function newLevelProgress() {
  return { level: 1, attempts: 0, correct: 0 };
}
