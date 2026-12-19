import {
  AdaptiveBlockSummary,
  AttemptRecord,
  DifficultyLevel,
  GameMode,
  LEVEL_CONFIG,
  LevelStats,
  SessionReport,
} from './types';
import { maxDifficulty } from './adaptive';

const LEVELS: readonly DifficultyLevel[] = ['easy', 'medium', 'hard'];

export function buildSessionReport(params: {
  mode: GameMode;
  startedAt: number;
  endedAt: number;
  attempts: AttemptRecord[];
  adaptiveBlocks: AdaptiveBlockSummary[];
}): SessionReport {
  const { mode, startedAt, endedAt, attempts, adaptiveBlocks } = params;
  const totalAttempts = attempts.length;
  const correctCount = attempts.filter((a) => a.isCorrect).length;
  const incorrectCount = totalAttempts - correctCount;
  const overallAccuracy =
    totalAttempts > 0 ? (correctCount / totalAttempts) * 100 : 0;

  const totalTimeMs = attempts.reduce((sum, a) => sum + a.responseTimeMs, 0);
  const avgResponseTimeMs = totalAttempts > 0 ? totalTimeMs / totalAttempts : 0;

  let highestDifficulty: DifficultyLevel = 'easy';
  for (const a of attempts) {
    highestDifficulty = maxDifficulty(highestDifficulty, a.difficultyAtAttempt);
  }
  for (const b of adaptiveBlocks) {
    highestDifficulty = maxDifficulty(highestDifficulty, b.nextLevel);
  }

  const levelStats: LevelStats[] = LEVELS.map((level) => {
    const levelAttempts = attempts.filter(
      (a) => a.difficultyAtAttempt === level
    );
    const count = levelAttempts.length;
    const correct = levelAttempts.filter((a) => a.isCorrect).length;
    const incorrect = count - correct;
    const accuracy = count > 0 ? (correct / count) * 100 : 0;
    const levelTime = levelAttempts.reduce(
      (sum, a) => sum + a.responseTimeMs,
      0
    );
    const avgTime = count > 0 ? levelTime / count : 0;

    return {
      level,
      label: LEVEL_CONFIG[level].label,
      gridSize: LEVEL_CONFIG[level].gridSize,
      attempts: count,
      correct,
      incorrect,
      accuracy,
      avgResponseTimeMs: avgTime,
    };
  });

  return {
    mode,
    startedAt,
    endedAt,
    durationMs: Math.max(0, endedAt - startedAt),
    totalAttempts,
    correctCount,
    incorrectCount,
    overallAccuracy,
    avgResponseTimeMs,
    highestDifficulty,
    levelStats,
    adaptiveBlocks,
    attempts,
  };
}
