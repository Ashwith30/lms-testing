import { describe, expect, it } from 'vitest';
import {
  BLOCK_SIZE,
  createInitialAdaptiveState,
  recordAdaptiveAttempt,
} from './adaptive';
import { generatePuzzle } from './generator';
import { PuzzleQueue } from './puzzleQueue';
import { buildSessionReport } from './report';
import { analyzeTargetDeduction, validateUniqueTargetAnswer } from './solver';
import { LEVEL_CONFIG, SYMBOL_ORDER } from './types';

describe('Constraint-based solver & puzzle generator', () => {
  it('validates unique answers and rejects ambiguous grids', () => {
    const ambiguous = [
      [0, 1, null, null],
      [2, 3, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ];
    const result = validateUniqueTargetAnswer(ambiguous, { row: 0, col: 2 });
    expect(result.isValidGrid).toBe(true);
    expect(result.hasUniqueTargetAnswer).toBe(false);
    expect(result.validTargetOptions.length).toBeGreaterThan(1);

    const uniqueDirect = [
      [0, 1, 2, null],
      [1, 2, 3, 0],
      [2, 3, 0, 1],
      [3, 0, 1, 2],
    ];
    const directRes = validateUniqueTargetAnswer(uniqueDirect, {
      row: 0,
      col: 3,
    });
    expect(directRes.hasUniqueTargetAnswer).toBe(true);
    expect(directRes.solution).toBe(3);
  });

  it('generates Easy, Medium, and Hard puzzles with unique solver-verified answers and no session duplicates', () => {
    const used = new Set<string>();
    const levels = ['easy', 'medium', 'hard'] as const;

    for (const level of levels) {
      const cfg = LEVEL_CONFIG[level];
      for (let i = 0; i < 10; i++) {
        const puzzle = generatePuzzle(level, used);
        expect(puzzle.gridSize).toBe(cfg.gridSize);
        expect(puzzle.missingCount).toBeGreaterThanOrEqual(cfg.minMissing);
        expect(puzzle.missingCount).toBeLessThanOrEqual(cfg.maxMissing);

        const validation = validateUniqueTargetAnswer(
          puzzle.grid,
          puzzle.target
        );
        expect(validation.hasUniqueTargetAnswer).toBe(true);
        expect(validation.solution).toBe(puzzle.solution);

        const analysis = analyzeTargetDeduction(
          puzzle.grid,
          puzzle.target,
          SYMBOL_ORDER.slice(0, cfg.gridSize)
        );
        expect(analysis.solvableByLogic).toBe(true);
        expect(analysis.solution).toBe(puzzle.solution);
        expect(puzzle.explanationSteps.length).toBeGreaterThan(0);
      }
    }

    expect(used.size).toBe(30);
  });

  it('ensures Medium and Hard puzzles are not trivial direct eliminations', () => {
    const used = new Set<string>();
    let mediumNonDirect = 0;
    let hardNonDirect = 0;

    for (let i = 0; i < 8; i++) {
      const med = generatePuzzle('medium', used);
      if (med.deductionTier !== 'direct') mediumNonDirect++;
      const hard = generatePuzzle('hard', used);
      if (hard.deductionTier === 'chained') hardNonDirect++;
    }

    expect(mediumNonDirect).toBe(8);
    expect(hardNonDirect).toBeGreaterThanOrEqual(6);
  });

  it('pre-generates upcoming puzzles in PuzzleQueue without duplicates', () => {
    const queue = new PuzzleQueue(3);
    queue.warmUp();
    expect(queue.peekCount('easy')).toBe(3);
    expect(queue.peekCount('medium')).toBe(3);
    expect(queue.peekCount('hard')).toBe(3);

    const p1 = queue.take('easy');
    const p2 = queue.take('easy');
    expect(p1.signature).not.toBe(p2.signature);
  });
});

describe('Adaptive difficulty engine', () => {
  it('promotes at 75% after four answers and caps at hard', () => {
    let state = createInitialAdaptiveState();
    for (const correct of [true, true, false]) state = recordAdaptiveAttempt(state, correct);
    expect(state.currentLevel).toBe('easy');
    state = recordAdaptiveAttempt(state, true);
    expect(state.currentLevel).toBe('medium');
    expect(state.completedBlocks[0].outcome).toBe('promoted');
    for (let i = 0; i < BLOCK_SIZE * 2; i++) state = recordAdaptiveAttempt(state, true);
    expect(state.currentLevel).toBe('hard');
    expect(state.windowAttempts).toBe(0);
  });

  it('retries an unsuccessful block and only counts attempts from the new block', () => {
    let state = createInitialAdaptiveState();
    for (let i = 0; i < BLOCK_SIZE; i++) state = recordAdaptiveAttempt(state, true);
    for (const correct of [true, true, false, false]) state = recordAdaptiveAttempt(state, correct);
    expect(state.currentLevel).toBe('medium');
    expect(state.completedBlocks[1].outcome).toBe('maintained');
    expect(state.windowCorrect).toBe(0);
    for (let i = 0; i < BLOCK_SIZE; i++) state = recordAdaptiveAttempt(state, false);
    expect(state.currentLevel).toBe('medium');
  });

  it('builds an accurate SessionReport', () => {
    const p1 = generatePuzzle('easy');
    const p2 = generatePuzzle('medium');
    const report = buildSessionReport({
      mode: 'assessment',
      startedAt: 1000,
      endedAt: 11000,
      adaptiveBlocks: [],
      attempts: [
        {
          questionNumber: 1,
          puzzle: p1,
          selectedSymbolIndex: p1.solution,
          isCorrect: true,
          responseTimeMs: 2000,
          difficultyAtAttempt: 'easy',
          timestampMs: 3000,
        },
        {
          questionNumber: 2,
          puzzle: p2,
          selectedSymbolIndex: (p2.solution + 1) % p2.gridSize,
          isCorrect: false,
          responseTimeMs: 4000,
          difficultyAtAttempt: 'medium',
          timestampMs: 7000,
        },
      ],
    });

    expect(report.totalAttempts).toBe(2);
    expect(report.correctCount).toBe(1);
    expect(report.incorrectCount).toBe(1);
    expect(report.overallAccuracy).toBe(50);
    expect(report.avgResponseTimeMs).toBe(3000);
    expect(report.highestDifficulty).toBe('medium');
  });
});
