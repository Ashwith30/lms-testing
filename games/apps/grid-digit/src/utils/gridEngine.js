/**
 * Pure deterministic/testable engine for the company-screening Scattered-Bubble Grid Challenge.
 * Round flow per N targets:
 *   Repeat N times:
 *     1. SHOW_BUBBLE (2.2s–3.0s): Dense field of scattered circles -> one circle darkens briefly
 *     2. DISTRACT (1–2 rapid checks, 3.8s–5.0s each): Vertical or horizontal multi-shape symmetry check (Yes / No)
 *   Then:
 *     3. RECALL (10s–12s): Mark the N darkened bubbles in exact order (1, 2, ..., N)
 */

export const HIGHLIGHT_SECONDS = 2.8;
export const DISTRACT_SECONDS = 4.5;
export const RECALL_SECONDS = 10;

export function getLevelConfig(level) {
  const lvl = Math.max(1, Math.floor(level));

  if (lvl === 1) {
    return {
      level: 1,
      difficulty: 'Easy',
      targetCount: 2,
      bubbleCount: 32,
      symRows: 6,
      symHalfCols: 3,
      distractsPerStep: 1,
      shapeTypes: 2,
      symAxes: ['vertical'],
      clusterBias: true,
      highlightSeconds: 2.5,
      distractSeconds: 4.5,
      recallSeconds: 10,
    };
  }
  if (lvl === 2) {
    return {
      level: 2,
      difficulty: 'Easy',
      targetCount: 2,
      bubbleCount: 34,
      symRows: 6,
      symHalfCols: 3,
      distractsPerStep: 1,
      shapeTypes: 3,
      symAxes: ['vertical'],
      clusterBias: true,
      highlightSeconds: 2.3,
      distractSeconds: 4.0,
      recallSeconds: 10,
    };
  }
  if (lvl === 3) {
    return {
      level: 3,
      difficulty: 'Medium',
      targetCount: 2,
      bubbleCount: 36,
      symRows: 6,
      symHalfCols: 3,
      distractsPerStep: 1,
      shapeTypes: 3,
      symAxes: ['vertical'],
      clusterBias: true,
      highlightSeconds: 2.1,
      distractSeconds: 3.8,
      recallSeconds: 10,
    };
  }
  if (lvl === 4) {
    return {
      level: 4,
      difficulty: 'Medium',
      targetCount: 2,
      bubbleCount: 36,
      symRows: 6,
      symHalfCols: 4,
      distractsPerStep: 1,
      shapeTypes: 3,
      symAxes: ['vertical'],
      clusterBias: true,
      highlightSeconds: 2.0,
      distractSeconds: 3.6,
      recallSeconds: 10,
    };
  }
  if (lvl === 5) {
    return {
      level: 5,
      difficulty: 'Hard',
      targetCount: 2,
      bubbleCount: 38,
      symRows: 6,
      symHalfCols: 4,
      distractsPerStep: 1,
      shapeTypes: 3,
      symAxes: ['vertical'],
      clusterBias: true,
      highlightSeconds: 1.9,
      distractSeconds: 3.4,
      recallSeconds: 11,
    };
  }

  return {
    level: lvl,
    difficulty: 'Hard',
    targetCount: 2,
    bubbleCount: Math.min(38 + (lvl - 6), 40),
    symRows: 6,
    symHalfCols: 4,
    distractsPerStep: 1,
    shapeTypes: 3,
    symAxes: ['vertical'],
    clusterBias: true,
    highlightSeconds: 1.8,
    distractSeconds: 3.2,
    recallSeconds: 11,
  };
}

/**
 * Generates `count` randomly scattered, non-overlapping bubble coordinates
 * inside a portrait box (default aspect 4:5 => 0.8).
 * Coordinates x, y are percentages in [8..92] and [7..93].
 */
export function generateScatteredBubbles(count, boxAspect = 0.8) {
  const placed = [];
  const minDistances = [10.4, 9.4, 8.6, 7.9, 7.3];

  for (const minDist of minDistances) {
    let tries = 0;
    while (placed.length < count && tries < 2000) {
      tries += 1;
      const x = 8 + Math.random() * 84;
      const y = 7 + Math.random() * 86;

      let overlaps = false;
      for (const existing of placed) {
        const dx = (x - existing.x) * boxAspect;
        const dy = y - existing.y;
        if (Math.hypot(dx, dy) < minDist) {
          overlaps = true;
          break;
        }
      }

      if (!overlaps) {
        placed.push({
          id: placed.length,
          x: Number(x.toFixed(2)),
          y: Number(y.toFixed(2)),
        });
      }
    }
    if (placed.length >= count) break;
  }

  return placed;
}

/**
 * Picks `targetCount` distinct bubble IDs in random order.
 * When `clusterBias` is true, roughly half of the subsequent targets are chosen
 * from nearby neighbors of existing targets to increase visuospatial precision load.
 */
export function generateTargetSequence(bubbles, targetCount, options = {}) {
  const { clusterBias = false, boxAspect = 0.8 } = options;
  const count = Math.min(Math.max(1, targetCount), bubbles.length);

  if (!clusterBias || count <= 2) {
    const ids = bubbles.map((b) => b.id);
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = ids[i];
      ids[i] = ids[j];
      ids[j] = tmp;
    }
    return ids.slice(0, count);
  }

  const chosen = [];
  const remaining = [...bubbles];
  const pickAt = (idx) => {
    const [b] = remaining.splice(idx, 1);
    chosen.push(b);
  };

  // Pick first bubble uniformly at random
  pickAt(Math.floor(Math.random() * remaining.length));

  while (chosen.length < count && remaining.length > 0) {
    const shouldCluster = chosen.length % 2 === 1;
    if (shouldCluster) {
      const anchor = chosen[Math.floor(Math.random() * chosen.length)];
      const nearby = remaining
        .map((b, idx) => ({
          idx,
          dist: Math.hypot((b.x - anchor.x) * boxAspect, b.y - anchor.y),
        }))
        .filter((entry) => entry.dist <= 26)
        .sort((a, b) => a.dist - b.dist);

      if (nearby.length > 0) {
        const topSlice = nearby.slice(0, Math.min(4, nearby.length));
        const pick = topSlice[Math.floor(Math.random() * topSlice.length)];
        pickAt(pick.idx);
        continue;
      }
    }
    pickAt(Math.floor(Math.random() * remaining.length));
  }

  // Shuffle presentation order so clustered pairs aren't always consecutive
  const ids = chosen.map((b) => b.id);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = ids[i];
    ids[i] = ids[j];
    ids[j] = tmp;
  }
  return ids;
}

/**
 * Returns true if `matrix` mirrors cleanly across the specified axis ('vertical' | 'horizontal')
 * matching both occupancy and shape ID.
 */
export function isSymmetricalMatrix(matrix, axis = 'vertical') {
  const rows = matrix.length;
  if (rows === 0) return true;
  const cols = matrix[0].length;

  if (axis === 'horizontal') {
    for (let r = 0; r < Math.floor(rows / 2); r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (matrix[r][c] !== matrix[rows - 1 - r][c]) {
          return false;
        }
      }
    }
    return true;
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < Math.floor(cols / 2); c += 1) {
      if (matrix[r][c] !== matrix[r][cols - 1 - c]) {
        return false;
      }
    }
  }
  return true;
}

export function isVerticallySymmetrical(matrix) {
  return isSymmetricalMatrix(matrix, 'vertical');
}

function randomShape(shapeTypes) {
  return 1 + Math.floor(Math.random() * Math.max(1, shapeTypes));
}

function pickBiasedIndex(length) {
  // Prefer interior indices 70% of the time so deviations aren't trivially spotted on outer edges
  if (length >= 3 && Math.random() < 0.7) {
    return 1 + Math.floor(Math.random() * (length - 2));
  }
  return Math.floor(Math.random() * length);
}

/**
 * Generates a split symmetry deviation matrix (vertical Left/Right or horizontal Top/Bottom)
 * with subtle single-cell deviations (position toggle or shape mismatch).
 */
export function generateSymmetryPuzzle(configOrRows = 5, halfColsOrSeen = 3, seenArg) {
  let rows = 5;
  let halfCols = 3;
  let shapeTypes = 1;
  let symAxes = ['vertical'];
  let seen = new Set();

  if (typeof configOrRows === 'object' && configOrRows !== null) {
    rows = configOrRows.symRows ?? 5;
    halfCols = configOrRows.symHalfCols ?? 3;
    shapeTypes = configOrRows.shapeTypes ?? 1;
    symAxes = configOrRows.symAxes ?? ['vertical'];
    seen = halfColsOrSeen instanceof Set ? halfColsOrSeen : new Set();
  } else {
    rows = configOrRows;
    halfCols = typeof halfColsOrSeen === 'number' ? halfColsOrSeen : 3;
    seen = seenArg instanceof Set ? seenArg : new Set();
  }

  const axis = symAxes[Math.floor(Math.random() * symAxes.length)] || 'vertical';
  // Ensure even row count for horizontal splits
  const effectiveRows = axis === 'horizontal' && rows % 2 !== 0 ? rows + 1 : rows;

  for (let attempt = 0; attempt < 128; attempt += 1) {
    const puzzle = buildSymmetryPuzzle(effectiveRows, halfCols, shapeTypes, axis);
    const key = `${axis}:${symmetrySignature(puzzle.matrix)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    return puzzle;
  }

  // Fallback: always return a valid puzzle even if history is saturated
  const fallback = buildSymmetryPuzzle(effectiveRows, halfCols, shapeTypes, axis);
  seen.add(`${axis}:${symmetrySignature(fallback.matrix)}`);
  return fallback;
}

function buildSymmetryPuzzle(rows, halfCols, shapeTypes, axis) {
  const cols = halfCols * 2;
  const halfRows = Math.floor(rows / 2);
  const wantSymmetrical = Math.random() < 0.5;
  let matrix = [];

  for (let attempt = 0; attempt < 25; attempt += 1) {
    matrix = Array.from({ length: rows }, () => Array(cols).fill(0));
    let filledCount = 0;

    if (axis === 'horizontal') {
      for (let r = 0; r < halfRows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const val = Math.random() < 0.58 ? randomShape(shapeTypes) : 0;
          matrix[r][c] = val;
          matrix[rows - 1 - r][c] = val;
          if (val) filledCount += 2;
        }
      }
    } else {
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < halfCols; c += 1) {
          const val = Math.random() < 0.58 ? randomShape(shapeTypes) : 0;
          matrix[r][c] = val;
          matrix[r][cols - 1 - c] = val;
          if (val) filledCount += 2;
        }
      }
    }

    const totalCells = rows * cols;
    // Guarantee dense, visually rich patterns (46%–68% filled) so deviations aren't trivial
    if (filledCount < Math.floor(totalCells * 0.46)) continue;
    if (filledCount > Math.floor(totalCells * 0.68)) continue;

    if (wantSymmetrical) {
      if (isSymmetricalMatrix(matrix, axis)) break;
    } else {
      // Single subtle deviation: strongly prefer 1-cell shape swap (same tile count!) when multi-shape
      const targetRow = pickBiasedIndex(rows);
      const targetCol = pickBiasedIndex(cols);
      const currentVal = matrix[targetRow][targetCol];

      if (currentVal > 0 && shapeTypes > 1 && Math.random() < 0.72) {
        // Swap to a different shape ID (very subtle cognitive screening check!)
        const altShapes = [];
        for (let s = 1; s <= shapeTypes; s += 1) {
          if (s !== currentVal) altShapes.push(s);
        }
        matrix[targetRow][targetCol] = altShapes[Math.floor(Math.random() * altShapes.length)];
      } else if (currentVal > 0) {
        matrix[targetRow][targetCol] = 0;
      } else {
        matrix[targetRow][targetCol] = randomShape(shapeTypes);
      }

      if (!isSymmetricalMatrix(matrix, axis)) break;
    }
  }

  // Final safety invariant
  if (wantSymmetrical && !isSymmetricalMatrix(matrix, axis)) {
    // Re-mirror first half onto second half
    if (axis === 'horizontal') {
      for (let r = 0; r < halfRows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          matrix[rows - 1 - r][c] = matrix[r][c];
        }
      }
    } else {
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < halfCols; c += 1) {
          matrix[r][cols - 1 - c] = matrix[r][c];
        }
      }
    }
  } else if (!wantSymmetrical && isSymmetricalMatrix(matrix, axis)) {
    const r = Math.floor(rows / 2);
    const c = Math.floor(cols / 2);
    matrix[r][c] = matrix[r][c] > 0 ? 0 : 1;
  }

  return {
    matrix,
    rows,
    cols,
    halfCols,
    halfRows,
    axis,
    isSymmetrical: isSymmetricalMatrix(matrix, axis),
  };
}

function symmetrySignature(matrix) {
  return matrix.map((row) => row.join('')).join('/');
}

export function generateMemoryRound(config, seen = new Set()) {
  for (;;) {
    const bubbles = generateScatteredBubbles(config.bubbleCount, 0.8);
    if (bubbles.length < config.targetCount) continue;
    const sequence = generateTargetSequence(bubbles, config.targetCount, {
      clusterBias: Boolean(config.clusterBias),
      boxAspect: 0.8,
    });
    const positions = bubbles.map((bubble) => bubble.x + ',' + bubble.y);
    const signature = positions.sort().join(';');
    if (seen.has(signature)) continue;
    seen.add(signature);
    return { bubbles, sequence };
  }
}

/**
 * Evaluates a completed ordered-recall round and its interleaved deviation tasks.
 */
export function evaluateSequenceRound({
  targetSequence,
  selectedSequence,
  distractionResults = [],
}) {
  const targetSet = new Set(targetSequence);
  const selectedSet = new Set(selectedSequence);

  const exactHitIds = [];
  const wrongOrderIds = [];
  const wrongIds = [];
  const missedIds = [];

  selectedSequence.forEach((id, idx) => {
    if (targetSequence[idx] === id) {
      exactHitIds.push(id);
    } else if (targetSet.has(id)) {
      wrongOrderIds.push(id);
    } else {
      wrongIds.push(id);
    }
  });

  targetSequence.forEach((id) => {
    if (!selectedSet.has(id)) {
      missedIds.push(id);
    }
  });

  const exactHits = exactHitIds.length;
  const wrongOrderHits = wrongOrderIds.length;
  const positionHits = exactHits + wrongOrderHits;
  const totalTargets = targetSequence.length;

  const distractionCorrect = distractionResults.filter(Boolean).length;
  const distractionTotal = distractionResults.length;
  const distractionAccuracy =
    distractionTotal > 0 ? Math.round((distractionCorrect / distractionTotal) * 100) : 100;

  const recallAccuracy =
    totalTargets > 0
      ? Math.round(((exactHits + wrongOrderHits * 0.5) / totalTargets) * 100)
      : 0;

  const isPerfectRecall = exactHits === totalTargets;
  const roundPassed =
    isPerfectRecall && (distractionTotal === 0 || distractionCorrect / distractionTotal >= 0.75);

  const scoreDelta =
    exactHits * 10 +
    wrongOrderHits * 5 +
    (roundPassed ? 15 : isPerfectRecall ? 8 : 0) +
    distractionCorrect * 4;

  return {
    exactHits,
    wrongOrderHits,
    positionHits,
    totalTargets,
    isPerfect: isPerfectRecall,
    roundPassed,
    distractionCorrect,
    distractionTotal,
    distractionAccuracy,
    recallAccuracy,
    scoreDelta,
    exactHitIds,
    wrongOrderIds,
    wrongIds,
    missedIds,
  };
}

/**
 * Adaptive level progression (used in practice):
 * - Exact-order perfect recall steps up (+1)
 * - >= 50% target bubbles recalled holds current level
 * - Otherwise steps down (-1, min 1)
 */
export function getNextLevel(currentLevel, exactHits, positionHits, targetCount) {
  if (exactHits === targetCount) {
    return currentLevel + 1;
  }
  if (positionHits >= Math.ceil(targetCount * 0.5)) {
    return currentLevel;
  }
  return Math.max(1, currentLevel - 1);
}
