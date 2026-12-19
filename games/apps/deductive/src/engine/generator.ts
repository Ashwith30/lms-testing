import { analyzeTargetDeduction, validateUniqueTargetAnswer } from './solver';
import {
  CellCoord,
  DifficultyLevel,
  LEVEL_CONFIG,
  Puzzle,
  SYMBOL_ORDER,
  SymbolId,
} from './types';

function shuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Generates a uniformly randomized valid N x N Latin square.
 */
export function generateCompleteLatinSquare(n: number): number[][] {
  const grid: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(-1));
  const rowMask = new Array<number>(n).fill(0);
  const colMask = new Array<number>(n).fill(0);
  const baseSymbols = Array.from({ length: n }, (_, i) => i);

  function fill(pos: number): boolean {
    if (pos === n * n) return true;
    const r = Math.floor(pos / n);
    const c = pos % n;
    const candidates = shuffle(baseSymbols);

    for (const sym of candidates) {
      const bit = 1 << sym;
      if ((rowMask[r] & bit) !== 0 || (colMask[c] & bit) !== 0) continue;
      grid[r][c] = sym;
      rowMask[r] |= bit;
      colMask[c] |= bit;
      if (fill(pos + 1)) return true;
      grid[r][c] = -1;
      rowMask[r] &= ~bit;
      colMask[c] &= ~bit;
    }
    return false;
  }

  fill(0);
  return grid;
}

export function buildPuzzleSignature(
  grid: (number | null)[][],
  target: CellCoord,
  symbols: SymbolId[]
): string {
  const rows = grid
    .map((row) => row.map((cell) => (cell === null ? '.' : symbols[cell][0])).join(''))
    .join('/');
  return `${grid.length}|${target.row},${target.col}|${rows}`;
}

function countUnionSymbolsInLine(
  grid: (number | null)[][],
  target: CellCoord
): number {
  const n = grid.length;
  let mask = 0;
  for (let k = 0; k < n; k++) {
    if (k !== target.col && grid[target.row][k] !== null) {
      mask |= 1 << grid[target.row][k]!;
    }
    if (k !== target.row && grid[k][target.col] !== null) {
      mask |= 1 << grid[k][target.col]!;
    }
  }
  let count = 0;
  while (mask > 0) {
    mask &= mask - 1;
    count++;
  }
  return count;
}

let puzzleCounter = 0;

/**
 * Generates a constraint-validated deductive puzzle calibrated to the requested
 * difficulty level (combining grid size, missing cell count, and deduction tier).
 */
export function generatePuzzle(
  difficulty: DifficultyLevel,
  usedSignatures?: Set<string>
): Puzzle {
  const config = LEVEL_CONFIG[difficulty];
  const n = config.gridSize;
  const symbols: SymbolId[] = SYMBOL_ORDER.slice(0, n);

  const maxAttempts = 160;
  let bestFallback: Puzzle | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const complete = generateCompleteLatinSquare(n);
    const grid: (number | null)[][] = complete.map((r) => [...r]);
    const target: CellCoord = {
      row: randomInt(0, n - 1),
      col: randomInt(0, n - 1),
    };
    const expectedSolution = complete[target.row][target.col];

    // Remove the target cell first.
    grid[target.row][target.col] = null;
    let missingCount = 1;

    const desiredMissing = randomInt(config.minMissing, config.maxMissing);

    // For Medium/Hard, intentionally remove cells in the target's row and column first
    // so the target cell cannot be solved by trivial direct elimination.
    if (difficulty === 'medium' || difficulty === 'hard') {
      const targetLineCells: CellCoord[] = [];
      for (let k = 0; k < n; k++) {
        if (k !== target.col) targetLineCells.push({ row: target.row, col: k });
        if (k !== target.row) targetLineCells.push({ row: k, col: target.col });
      }
      const shuffledLine = shuffle(targetLineCells);
      const minLineRemovals = difficulty === 'hard' ? 3 : 2;
      for (const cell of shuffledLine) {
        if (missingCount >= desiredMissing) break;
        const prev = grid[cell.row][cell.col];
        grid[cell.row][cell.col] = null;
        if (validateUniqueTargetAnswer(grid, target).hasUniqueTargetAnswer) {
          missingCount++;
          const seenCount = countUnionSymbolsInLine(grid, target);
          if (missingCount >= minLineRemovals + 1 && n - seenCount >= 2) {
            // Once target has multiple candidates locally, carve elsewhere for richer chains.
            break;
          }
        } else {
          grid[cell.row][cell.col] = prev;
        }
      }
    }

    // Carve remaining cells randomly while preserving unique target answer.
    const allCells: CellCoord[] = [];
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (grid[r][c] !== null) {
          allCells.push({ row: r, col: c });
        }
      }
    }

    for (const cell of shuffle(allCells)) {
      if (missingCount >= desiredMissing) break;
      const prev = grid[cell.row][cell.col];
      grid[cell.row][cell.col] = null;

      // For medium/hard, avoid leaving only 1 candidate at target if we still want deeper logic,
      // though removing cells only decreases seen symbols, never increases them.
      if (validateUniqueTargetAnswer(grid, target).hasUniqueTargetAnswer) {
        missingCount++;
      } else {
        grid[cell.row][cell.col] = prev;
      }
    }

    if (missingCount < config.minMissing) continue;

    const validation = validateUniqueTargetAnswer(grid, target);
    if (!validation.hasUniqueTargetAnswer || validation.solution !== expectedSolution) {
      continue;
    }

    const analysis = analyzeTargetDeduction(grid, target, symbols);
    if (!analysis.solvableByLogic || analysis.solution !== expectedSolution) {
      continue;
    }

    const signature = buildPuzzleSignature(grid, target, symbols);
    if (usedSignatures && usedSignatures.has(signature)) {
      continue;
    }

    const puzzle: Puzzle = {
      id: `puz-${++puzzleCounter}-${Date.now().toString(36)}`,
      signature,
      difficulty,
      gridSize: n,
      symbols,
      grid,
      target,
      solution: expectedSolution,
      deductionTier: analysis.tier,
      deductionDepth: analysis.depth,
      missingCount,
      explanationSteps: analysis.steps,
      summaryExplanation: analysis.summary,
    };

    if (config.allowedTiers.includes(analysis.tier)) {
      // For Hard, strongly prefer chained depth >= 2, accept after half budget if needed.
      if (difficulty === 'hard' && analysis.depth < 2 && attempt < 90) {
        bestFallback = puzzle;
        continue;
      }
      if (usedSignatures) usedSignatures.add(signature);
      return puzzle;
    }

    // Save highest-tier fallback in case the random budget runs close to limit.
    if (
      !bestFallback ||
      tierRank(analysis.tier) > tierRank(bestFallback.deductionTier)
    ) {
      bestFallback = puzzle;
    }
  }

  if (bestFallback) {
    if (usedSignatures) usedSignatures.add(bestFallback.signature);
    return bestFallback;
  }

  throw new Error(`Unable to generate a valid unique ${difficulty} puzzle.`);
}

function tierRank(tier: 'direct' | 'hidden' | 'chained'): number {
  if (tier === 'chained') return 3;
  if (tier === 'hidden') return 2;
  return 1;
}
