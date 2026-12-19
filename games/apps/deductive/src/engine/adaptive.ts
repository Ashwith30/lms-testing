import { LEVEL_BLOCK_SIZE, reviewLevelBlock } from '../../../../shared/progression.js';
import { AdaptiveBlockSummary, DifficultyLevel } from './types';

export const BLOCK_SIZE = LEVEL_BLOCK_SIZE;
export const ASSESSMENT_DURATION_SECONDS = 360;

export interface AdaptiveState {
  currentLevel: DifficultyLevel;
  highestLevel: DifficultyLevel;
  windowAttempts: number;
  windowCorrect: number;
  completedBlocks: AdaptiveBlockSummary[];
}

const LEVEL_RANK: Record<DifficultyLevel, number> = {
  easy: 0,
  medium: 1,
  hard: 2,
};

export function createInitialAdaptiveState(): AdaptiveState {
  return {
    currentLevel: 'easy',
    highestLevel: 'easy',
    windowAttempts: 0,
    windowCorrect: 0,
    completedBlocks: [],
  };
}

const LEVELS: readonly DifficultyLevel[] = ['easy', 'medium', 'hard'];

export function maxDifficulty(
  a: DifficultyLevel,
  b: DifficultyLevel
): DifficultyLevel {
  return LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b;
}

/** Evaluates each four-question block at its current difficulty. */
export function recordAdaptiveAttempt(
  state: AdaptiveState,
  isCorrect: boolean
): AdaptiveState {
  const windowAttempts = state.windowAttempts + 1;
  const windowCorrect = state.windowCorrect + (isCorrect ? 1 : 0);

  if (windowAttempts < BLOCK_SIZE) {
    return {
      ...state,
      windowAttempts,
      windowCorrect,
    };
  }

  const accuracy = windowCorrect / windowAttempts;
  const levelNumber = LEVEL_RANK[state.currentLevel] + 1;
  const nextLevel = LEVELS[reviewLevelBlock(levelNumber, windowCorrect, windowAttempts) - 1];
  const outcome = nextLevel === state.currentLevel ? 'maintained' : 'promoted';

  const blockSummary: AdaptiveBlockSummary = {
    blockIndex: state.completedBlocks.length + 1,
    level: state.currentLevel,
    attempts: windowAttempts,
    correct: windowCorrect,
    accuracy,
    outcome,
    nextLevel,
  };

  return {
    currentLevel: nextLevel,
    highestLevel: maxDifficulty(state.highestLevel, nextLevel),
    windowAttempts: 0,
    windowCorrect: 0,
    completedBlocks: [...state.completedBlocks, blockSummary],
  };
}
