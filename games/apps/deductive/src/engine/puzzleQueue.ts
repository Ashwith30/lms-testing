import { generatePuzzle } from './generator';
import { DifficultyLevel, Puzzle } from './types';

const LEVELS: readonly DifficultyLevel[] = ['easy', 'medium', 'hard'];

/**
 * Maintains pre-generated, solver-validated puzzles per difficulty level so
 * transitioning between questions has zero generation latency.
 */
export class PuzzleQueue {
  private queues: Record<DifficultyLevel, Puzzle[]> = {
    easy: [],
    medium: [],
    hard: [],
  };
  private readonly bufferSize: number;
  private refillScheduled = false;

  constructor(bufferSize = 3, private readonly usedSignatures = new Set<string>()) {
    this.bufferSize = bufferSize;
  }

  warmUp(levels: readonly DifficultyLevel[] = LEVELS): void {
    for (const level of levels) {
      while (this.queues[level].length < this.bufferSize) {
        this.queues[level].push(generatePuzzle(level, this.usedSignatures));
      }
    }
  }

  take(level: DifficultyLevel): Puzzle {
    const queue = this.queues[level];
    const next = queue.shift() ?? generatePuzzle(level, this.usedSignatures);
    this.scheduleRefill();
    return next;
  }

  peekCount(level: DifficultyLevel): number {
    return this.queues[level].length;
  }

  resetSession(): void {
    this.queues = { easy: [], medium: [], hard: [] };
    this.usedSignatures.clear();
    this.warmUp();
  }

  private scheduleRefill(): void {
    if (this.refillScheduled) return;
    this.refillScheduled = true;
    const run = () => {
      this.refillScheduled = false;
      this.warmUp();
    };
    if (typeof window !== 'undefined') {
      window.setTimeout(run, 0);
    } else {
      run();
    }
  }
}
