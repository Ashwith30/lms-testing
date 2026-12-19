export const LEVEL_COUNT: 3;
export const LEVEL_BLOCK_SIZE: 4;
export const LEVEL_PASS_COUNT: 3;

export interface LevelProgress {
  level: number;
  attempts: number;
  correct: number;
}

export function reviewLevelBlock(level: number, correct: number, attempts: number): number;
export function recordLevelAttempt(progress: LevelProgress, passed: boolean): LevelProgress;
export function newLevelProgress(): LevelProgress;
