import {
  CellCoord,
  DeductionStep,
  DeductionTier,
  SymbolId,
  SYMBOL_META,
} from './types';

export interface SolverValidationResult {
  isValidGrid: boolean;
  validTargetOptions: number[];
  hasUniqueTargetAnswer: boolean;
  solution: number | null;
}

export interface DeductionAnalysis {
  solvableByLogic: boolean;
  solution: number | null;
  tier: DeductionTier;
  depth: number;
  steps: DeductionStep[];
  summary: string;
}

export function coordLabel(row: number, col: number): string {
  return `R${row + 1}C${col + 1}`;
}

function symbolName(symbols: SymbolId[], index: number): string {
  return SYMBOL_META[symbols[index]].name;
}

function formatList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function popcount(mask: number): number {
  let count = 0;
  let m = mask;
  while (m > 0) {
    m &= m - 1;
    count++;
  }
  return count;
}

function maskToIndices(mask: number, n: number): number[] {
  const result: number[] = [];
  for (let i = 0; i < n; i++) {
    if ((mask & (1 << i)) !== 0) result.push(i);
  }
  return result;
}

function buildInitialMasks(
  grid: (number | null)[][]
): { rowMask: number[]; colMask: number[]; valid: boolean } {
  const n = grid.length;
  const rowMask = new Array<number>(n).fill(0);
  const colMask = new Array<number>(n).fill(0);

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const val = grid[r][c];
      if (val === null) continue;
      if (val < 0 || val >= n) return { rowMask, colMask, valid: false };
      const bit = 1 << val;
      if ((rowMask[r] & bit) !== 0 || (colMask[c] & bit) !== 0) {
        return { rowMask, colMask, valid: false };
      }
      rowMask[r] |= bit;
      colMask[c] |= bit;
    }
  }
  return { rowMask, colMask, valid: true };
}

function hasValidCompletion(
  grid: (number | null)[][],
  rowMask: number[],
  colMask: number[],
  n: number
): boolean {
  const fullMask = (1 << n) - 1;
  let bestR = -1;
  let bestC = -1;
  let bestMask = 0;
  let bestCount = n + 1;

  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r][c] !== null) continue;
      const available = fullMask & ~(rowMask[r] | colMask[c]);
      const count = popcount(available);
      if (count === 0) return false;
      if (count < bestCount) {
        bestCount = count;
        bestR = r;
        bestC = c;
        bestMask = available;
        if (count === 1) break;
      }
    }
    if (bestCount === 1) break;
  }

  if (bestR === -1) return true;

  for (let sym = 0; sym < n; sym++) {
    const bit = 1 << sym;
    if ((bestMask & bit) === 0) continue;

    grid[bestR][bestC] = sym;
    rowMask[bestR] |= bit;
    colMask[bestC] |= bit;

    if (hasValidCompletion(grid, rowMask, colMask, n)) {
      grid[bestR][bestC] = null;
      rowMask[bestR] &= ~bit;
      colMask[bestC] &= ~bit;
      return true;
    }

    grid[bestR][bestC] = null;
    rowMask[bestR] &= ~bit;
    colMask[bestC] &= ~bit;
  }

  return false;
}

/**
 * Constraint-based CSP solver: checks every symbol candidate for the target cell
 * against all valid Latin square completions of the grid.
 */
export function validateUniqueTargetAnswer(
  grid: (number | null)[][],
  target: CellCoord
): SolverValidationResult {
  const n = grid.length;
  if (
    target.row < 0 ||
    target.row >= n ||
    target.col < 0 ||
    target.col >= n ||
    grid[target.row][target.col] !== null
  ) {
    return {
      isValidGrid: false,
      validTargetOptions: [],
      hasUniqueTargetAnswer: false,
      solution: null,
    };
  }

  const { rowMask, colMask, valid } = buildInitialMasks(grid);
  if (!valid) {
    return {
      isValidGrid: false,
      validTargetOptions: [],
      hasUniqueTargetAnswer: false,
      solution: null,
    };
  }

  const working = grid.map((row) => [...row]);
  const fullMask = (1 << n) - 1;
  const targetAvailable =
    fullMask & ~(rowMask[target.row] | colMask[target.col]);

  const validTargetOptions: number[] = [];

  for (let sym = 0; sym < n; sym++) {
    const bit = 1 << sym;
    if ((targetAvailable & bit) === 0) continue;

    working[target.row][target.col] = sym;
    rowMask[target.row] |= bit;
    colMask[target.col] |= bit;

    if (hasValidCompletion(working, rowMask, colMask, n)) {
      validTargetOptions.push(sym);
    }

    working[target.row][target.col] = null;
    rowMask[target.row] &= ~bit;
    colMask[target.col] &= ~bit;
  }

  return {
    isValidGrid: true,
    validTargetOptions,
    hasUniqueTargetAnswer: validTargetOptions.length === 1,
    solution: validTargetOptions.length === 1 ? validTargetOptions[0] : null,
  };
}

/**
 * Propagates naked and hidden singles without recording verbose steps,
 * used both for fast contradiction checks and verifying forcing chains.
 */
function propagateToFixpointOrContradiction(
  grid: (number | null)[][],
  n: number
): { contradiction: boolean; solved: boolean; grid: (number | null)[][]; cand: number[][] } {
  const fullMask = (1 << n) - 1;
  const work = grid.map((r) => [...r]);
  const { rowMask, colMask, valid } = buildInitialMasks(work);
  if (!valid) {
    return { contradiction: true, solved: false, grid: work, cand: [] };
  }

  const cand: number[][] = Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) =>
      work[r][c] === null ? fullMask & ~(rowMask[r] | colMask[c]) : 0
    )
  );

  const assign = (r: number, c: number, sym: number): boolean => {
    const bit = 1 << sym;
    if ((rowMask[r] & bit) !== 0 || (colMask[c] & bit) !== 0) return false;
    work[r][c] = sym;
    rowMask[r] |= bit;
    colMask[c] |= bit;
    cand[r][c] = 0;
    for (let k = 0; k < n; k++) {
      if (work[r][k] === null) {
        cand[r][k] &= ~bit;
        if (cand[r][k] === 0) return false;
      }
      if (work[k][c] === null) {
        cand[k][c] &= ~bit;
        if (cand[k][c] === 0) return false;
      }
    }
    return true;
  };

  let changed = true;
  while (changed) {
    changed = false;

    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (work[r][c] !== null) continue;
        if (cand[r][c] === 0) {
          return { contradiction: true, solved: false, grid: work, cand };
        }
        if (popcount(cand[r][c]) === 1) {
          const sym = Math.clz32(cand[r][c]) ^ 31;
          if (!assign(r, c, sym)) {
            return { contradiction: true, solved: false, grid: work, cand };
          }
          changed = true;
        }
      }
    }

    for (let r = 0; r < n; r++) {
      for (let sym = 0; sym < n; sym++) {
        const bit = 1 << sym;
        if ((rowMask[r] & bit) !== 0) continue;
        let count = 0;
        let foundC = -1;
        for (let c = 0; c < n; c++) {
          if (work[r][c] === null && (cand[r][c] & bit) !== 0) {
            count++;
            foundC = c;
          }
        }
        if (count === 0) {
          return { contradiction: true, solved: false, grid: work, cand };
        }
        if (count === 1) {
          if (!assign(r, foundC, sym)) {
            return { contradiction: true, solved: false, grid: work, cand };
          }
          changed = true;
        }
      }
    }

    for (let c = 0; c < n; c++) {
      for (let sym = 0; sym < n; sym++) {
        const bit = 1 << sym;
        if ((colMask[c] & bit) !== 0) continue;
        let count = 0;
        let foundR = -1;
        for (let r = 0; r < n; r++) {
          if (work[r][c] === null && (cand[r][c] & bit) !== 0) {
            count++;
            foundR = r;
          }
        }
        if (count === 0) {
          return { contradiction: true, solved: false, grid: work, cand };
        }
        if (count === 1) {
          if (!assign(foundR, c, sym)) {
            return { contradiction: true, solved: false, grid: work, cand };
          }
          changed = true;
        }
      }
    }
  }

  let allFilled = true;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (work[r][c] === null) allFilled = false;
    }
  }
  return { contradiction: false, solved: allFilled, grid: work, cand };
}

/**
 * Prunes recorded propagation steps to the causal chain that actually reaches
 * the target cell so explanations remain focused and easy to read.
 */
function pruneCausalSteps(
  allSteps: DeductionStep[],
  target: CellCoord
): DeductionStep[] {
  if (allSteps.length <= 1) return allSteps;
  const targetStep = allSteps[allSteps.length - 1];
  if (
    targetStep.cell.row !== target.row ||
    targetStep.cell.col !== target.col
  ) {
    return allSteps;
  }

  const neededKeys = new Set<string>();
  const queue: CellCoord[] = [target];
  const stepByCell = new Map<string, DeductionStep>();
  for (const step of allSteps) {
    if (step.symbolIndex !== null) {
      stepByCell.set(`${step.cell.row},${step.cell.col}`, step);
    }
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const key = `${cur.row},${cur.col}`;
    if (neededKeys.has(key)) continue;
    neededKeys.add(key);
    const step = stepByCell.get(key);
    if (step) {
      for (const dep of step.dependsOn) {
        queue.push(dep);
      }
    }
  }

  const pruned = allSteps.filter(
    (s) =>
      s.rule === 'naked-pair' ||
      s.rule === 'forcing-contradiction' ||
      neededKeys.has(`${s.cell.row},${s.cell.col}`)
  );

  // If pruning only kept the target step even though intermediate steps were needed
  // via hidden single blockers, keep steps sharing row/col with the target or its blockers.
  if (pruned.length === 1 && allSteps.length > 1) {
    return allSteps.slice(-Math.min(4, allSteps.length));
  }

  return pruned;
}

/**
 * Generates a human-intelligible deductive reasoning trace for the target cell
 * and classifies the puzzle's logical complexity tier.
 */
export function analyzeTargetDeduction(
  grid: (number | null)[][],
  target: CellCoord,
  symbols: SymbolId[]
): DeductionAnalysis {
  const n = grid.length;
  const fullMask = (1 << n) - 1;
  const work = grid.map((r) => [...r]);
  const { rowMask, colMask, valid } = buildInitialMasks(work);

  if (!valid || work[target.row][target.col] !== null) {
    return {
      solvableByLogic: false,
      solution: null,
      tier: 'direct',
      depth: 0,
      steps: [],
      summary: 'Invalid puzzle state.',
    };
  }

  const cand: number[][] = Array.from({ length: n }, (_, r) =>
    Array.from({ length: n }, (_, c) =>
      work[r][c] === null ? fullMask & ~(rowMask[r] | colMask[c]) : 0
    )
  );

  // Track which cells were deduced during solving so later steps can cite causal links.
  const deducedCells = new Set<string>();
  const steps: DeductionStep[] = [];

  const placeSymbol = (r: number, c: number, sym: number) => {
    const bit = 1 << sym;
    work[r][c] = sym;
    rowMask[r] |= bit;
    colMask[c] |= bit;
    cand[r][c] = 0;
    deducedCells.add(`${r},${c}`);
    for (let k = 0; k < n; k++) {
      if (work[r][k] === null) cand[r][k] &= ~bit;
      if (work[k][c] === null) cand[k][c] &= ~bit;
    }
  };

  const getDeducedDepsInLine = (row: number, col: number): CellCoord[] => {
    const deps: CellCoord[] = [];
    for (let k = 0; k < n; k++) {
      if (k !== col && deducedCells.has(`${row},${k}`)) {
        deps.push({ row, col: k });
      }
      if (k !== row && deducedCells.has(`${k},${col}`)) {
        deps.push({ row: k, col });
      }
    }
    return deps;
  };

  const describeDirectElimination = (
    r: number,
    c: number,
    sym: number
  ): string => {
    const rowSyms: string[] = [];
    const colSyms: string[] = [];
    for (let k = 0; k < n; k++) {
      if (k !== c && work[r][k] !== null) {
        rowSyms.push(symbolName(symbols, work[r][k]!));
      }
      if (k !== r && work[k][c] !== null) {
        colSyms.push(symbolName(symbols, work[k][c]!));
      }
    }
    const label = coordLabel(r, c);
    const ans = symbolName(symbols, sym);
    const parts: string[] = [];
    if (rowSyms.length > 0) {
      parts.push(`Row ${r + 1} already contains ${formatList(rowSyms)}`);
    }
    if (colSyms.length > 0) {
      parts.push(`Column ${c + 1} already contains ${formatList(colSyms)}`);
    }
    return `${label} must be ${ans}: ${parts.join(', and ')}, leaving only ${ans}.`;
  };

  // Check immediate direct elimination at the target cell first.
  const targetCand = cand[target.row][target.col];
  if (popcount(targetCand) === 1) {
    const sym = Math.clz32(targetCand) ^ 31;
    const explanation = describeDirectElimination(target.row, target.col, sym);
    const step: DeductionStep = {
      cell: target,
      symbolIndex: sym,
      rule: 'direct-elimination',
      explanation,
      dependsOn: [],
    };
    return {
      solvableByLogic: true,
      solution: sym,
      tier: 'direct',
      depth: 1,
      steps: [step],
      summary: explanation,
    };
  }

  let usedHidden = false;
  let intermediateSteps = 0;
  let usedAdvanced = false;

  while (work[target.row][target.col] === null) {
    // Priority 1: Check if target cell itself just became a Naked Single.
    if (popcount(cand[target.row][target.col]) === 1) {
      const sym = Math.clz32(cand[target.row][target.col]) ^ 31;
      const deps = getDeducedDepsInLine(target.row, target.col);
      steps.push({
        cell: target,
        symbolIndex: sym,
        rule: 'direct-elimination',
        explanation: describeDirectElimination(target.row, target.col, sym),
        dependsOn: deps,
      });
      placeSymbol(target.row, target.col, sym);
      break;
    }

    // Priority 2: Hidden single at target row or target col for the target cell.
    let solvedTargetViaHidden = false;
    for (const sym of maskToIndices(cand[target.row][target.col], n)) {
      const bit = 1 << sym;
      let rowCount = 0;
      const blockedCols: string[] = [];
      for (let c = 0; c < n; c++) {
        if (work[target.row][c] === null) {
          if ((cand[target.row][c] & bit) !== 0) {
            rowCount++;
          } else {
            blockedCols.push(`${coordLabel(target.row, c)} (blocked by Column ${c + 1})`);
          }
        }
      }
      if (rowCount === 1) {
        usedHidden = true;
        const ans = symbolName(symbols, sym);
        const targetLabel = coordLabel(target.row, target.col);
        const blockerNote =
          blockedCols.length > 0
            ? `Every other open cell in Row ${target.row + 1} cannot hold ${ans}: ${formatList(blockedCols)}.`
            : `No other cell in Row ${target.row + 1} is open.`;
        steps.push({
          cell: target,
          symbolIndex: sym,
          rule: 'hidden-single-row',
          explanation: `${targetLabel} is the only valid cell for ${ans} in Row ${target.row + 1}. ${blockerNote}`,
          dependsOn: getDeducedDepsInLine(target.row, target.col),
        });
        placeSymbol(target.row, target.col, sym);
        solvedTargetViaHidden = true;
        break;
      }

      let colCount = 0;
      const blockedRows: string[] = [];
      for (let r = 0; r < n; r++) {
        if (work[r][target.col] === null) {
          if ((cand[r][target.col] & bit) !== 0) {
            colCount++;
          } else {
            blockedRows.push(`${coordLabel(r, target.col)} (blocked by Row ${r + 1})`);
          }
        }
      }
      if (colCount === 1) {
        usedHidden = true;
        const ans = symbolName(symbols, sym);
        const targetLabel = coordLabel(target.row, target.col);
        const blockerNote =
          blockedRows.length > 0
            ? `Every other open cell in Column ${target.col + 1} cannot hold ${ans}: ${formatList(blockedRows)}.`
            : `No other cell in Column ${target.col + 1} is open.`;
        steps.push({
          cell: target,
          symbolIndex: sym,
          rule: 'hidden-single-col',
          explanation: `${targetLabel} is the only valid cell for ${ans} in Column ${target.col + 1}. ${blockerNote}`,
          dependsOn: getDeducedDepsInLine(target.row, target.col),
        });
        placeSymbol(target.row, target.col, sym);
        solvedTargetViaHidden = true;
        break;
      }
    }
    if (solvedTargetViaHidden) break;

    // Priority 3: Deduce an intermediate cell (preferring cells in target's row/col).
    let progressed = false;

    // 3a: Naked single anywhere, prioritizing target's row/col
    let bestNaked: { r: number; c: number; sym: number } | null = null;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (work[r][c] === null && popcount(cand[r][c]) === 1) {
          const sym = Math.clz32(cand[r][c]) ^ 31;
          if (r === target.row || c === target.col) {
            bestNaked = { r, c, sym };
            break;
          }
          if (!bestNaked) bestNaked = { r, c, sym };
        }
      }
      if (bestNaked && (bestNaked.r === target.row || bestNaked.c === target.col)) {
        break;
      }
    }

    if (bestNaked) {
      const { r, c, sym } = bestNaked;
      steps.push({
        cell: { row: r, col: c },
        symbolIndex: sym,
        rule: 'direct-elimination',
        explanation: describeDirectElimination(r, c, sym),
        dependsOn: getDeducedDepsInLine(r, c),
      });
      placeSymbol(r, c, sym);
      intermediateSteps++;
      progressed = true;
      continue;
    }

    // 3b: Hidden single anywhere in a row or column
    for (let r = 0; r < n && !progressed; r++) {
      for (let sym = 0; sym < n; sym++) {
        const bit = 1 << sym;
        if ((rowMask[r] & bit) !== 0) continue;
        let count = 0;
        let foundC = -1;
        for (let c = 0; c < n; c++) {
          if (work[r][c] === null && (cand[r][c] & bit) !== 0) {
            count++;
            foundC = c;
          }
        }
        if (count === 1) {
          usedHidden = true;
          const ans = symbolName(symbols, sym);
          steps.push({
            cell: { row: r, col: foundC },
            symbolIndex: sym,
            rule: 'hidden-single-row',
            explanation: `In Row ${r + 1}, ${coordLabel(r, foundC)} is the only remaining position for ${ans}.`,
            dependsOn: getDeducedDepsInLine(r, foundC),
          });
          placeSymbol(r, foundC, sym);
          intermediateSteps++;
          progressed = true;
          break;
        }
      }
    }
    if (progressed) continue;

    for (let c = 0; c < n && !progressed; c++) {
      for (let sym = 0; sym < n; sym++) {
        const bit = 1 << sym;
        if ((colMask[c] & bit) !== 0) continue;
        let count = 0;
        let foundR = -1;
        for (let r = 0; r < n; r++) {
          if (work[r][c] === null && (cand[r][c] & bit) !== 0) {
            count++;
            foundR = r;
          }
        }
        if (count === 1) {
          usedHidden = true;
          const ans = symbolName(symbols, sym);
          steps.push({
            cell: { row: foundR, col: c },
            symbolIndex: sym,
            rule: 'hidden-single-col',
            explanation: `In Column ${c + 1}, ${coordLabel(foundR, c)} is the only remaining position for ${ans}.`,
            dependsOn: getDeducedDepsInLine(foundR, c),
          });
          placeSymbol(foundR, c, sym);
          intermediateSteps++;
          progressed = true;
          break;
        }
      }
    }
    if (progressed) continue;

    // 3c: Naked pair elimination in rows or columns
    for (let r = 0; r < n && !progressed; r++) {
      for (let c1 = 0; c1 < n && !progressed; c1++) {
        if (work[r][c1] !== null || popcount(cand[r][c1]) !== 2) continue;
        for (let c2 = c1 + 1; c2 < n; c2++) {
          if (work[r][c2] === null && cand[r][c2] === cand[r][c1]) {
            const pairMask = cand[r][c1];
            let eliminated = false;
            for (let k = 0; k < n; k++) {
              if (k !== c1 && k !== c2 && work[r][k] === null) {
                if ((cand[r][k] & pairMask) !== 0) {
                  cand[r][k] &= ~pairMask;
                  eliminated = true;
                }
              }
            }
            if (eliminated) {
              usedAdvanced = true;
              const pairNames = maskToIndices(pairMask, n).map((idx) =>
                symbolName(symbols, idx)
              );
              steps.push({
                cell: { row: r, col: c1 },
                symbolIndex: null,
                rule: 'naked-pair',
                explanation: `In Row ${r + 1}, ${coordLabel(r, c1)} and ${coordLabel(r, c2)} form a locked pair (${pairNames.join(' and ')}), eliminating those two symbols from the rest of Row ${r + 1}.`,
                dependsOn: [],
              });
              progressed = true;
              break;
            }
          }
        }
      }
    }
    if (progressed) continue;

    for (let c = 0; c < n && !progressed; c++) {
      for (let r1 = 0; r1 < n && !progressed; r1++) {
        if (work[r1][c] !== null || popcount(cand[r1][c]) !== 2) continue;
        for (let r2 = r1 + 1; r2 < n; r2++) {
          if (work[r2][c] === null && cand[r2][c] === cand[r1][c]) {
            const pairMask = cand[r1][c];
            let eliminated = false;
            for (let k = 0; k < n; k++) {
              if (k !== r1 && k !== r2 && work[k][c] === null) {
                if ((cand[k][c] & pairMask) !== 0) {
                  cand[k][c] &= ~pairMask;
                  eliminated = true;
                }
              }
            }
            if (eliminated) {
              usedAdvanced = true;
              const pairNames = maskToIndices(pairMask, n).map((idx) =>
                symbolName(symbols, idx)
              );
              steps.push({
                cell: { row: r1, col: c },
                symbolIndex: null,
                rule: 'naked-pair',
                explanation: `In Column ${c + 1}, ${coordLabel(r1, c)} and ${coordLabel(r2, c)} form a locked pair (${pairNames.join(' and ')}), eliminating those two symbols from the rest of Column ${c + 1}.`,
                dependsOn: [],
              });
              progressed = true;
              break;
            }
          }
        }
      }
    }
    if (progressed) continue;

    // 3d: Trial elimination (forcing contradiction) on remaining target candidates
    const targetCandidates = maskToIndices(cand[target.row][target.col], n);
    const eliminatedByContradiction: string[] = [];
    const surviving: number[] = [];

    for (const candidate of targetCandidates) {
      const probe = work.map((r) => [...r]);
      probe[target.row][target.col] = candidate;
      const result = propagateToFixpointOrContradiction(probe, n);
      if (result.contradiction) {
        eliminatedByContradiction.push(symbolName(symbols, candidate));
      } else {
        surviving.push(candidate);
      }
    }

    if (surviving.length === 1 && eliminatedByContradiction.length > 0) {
      usedAdvanced = true;
      const ansIdx = surviving[0];
      const ans = symbolName(symbols, ansIdx);
      steps.push({
        cell: target,
        symbolIndex: ansIdx,
        rule: 'forcing-contradiction',
        explanation: `Testing the remaining candidates at ${coordLabel(target.row, target.col)} shows that placing ${formatList(eliminatedByContradiction)} forces an impossible conflict in a neighboring row or column, so ${targetLabel(target)} must be ${ans}.`,
        dependsOn: [],
      });
      placeSymbol(target.row, target.col, ansIdx);
      progressed = true;
      break;
    }

    if (!progressed) break;
  }

  const solvedSym = work[target.row][target.col];
  if (solvedSym === null) {
    return {
      solvableByLogic: false,
      solution: null,
      tier: 'chained',
      depth: steps.length,
      steps,
      summary: 'Requires deeper branching beyond logical chain limits.',
    };
  }

  const prunedSteps = pruneCausalSteps(steps, target);
  let tier: DeductionTier = 'direct';
  if (usedAdvanced || intermediateSteps >= 2 || prunedSteps.length >= 3) {
    tier = 'chained';
  } else if (usedHidden || intermediateSteps === 1) {
    tier = 'hidden';
  }

  const summary =
    prunedSteps.length === 1
      ? prunedSteps[0].explanation
      : prunedSteps.map((s, idx) => `${idx + 1}. ${s.explanation}`).join(' ');

  return {
    solvableByLogic: true,
    solution: solvedSym,
    tier,
    depth: prunedSteps.length,
    steps: prunedSteps,
    summary,
  };
}

function targetLabel(target: CellCoord): string {
  return coordLabel(target.row, target.col);
}
