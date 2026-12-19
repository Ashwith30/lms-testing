/**
 * Pure deterministic/testable engine for the Capgemini-style Digit Challenge.
 * Rules:
 * - Single digits 0..9 only
 * - No repetition of digits
 * - Strict left-to-right evaluation order: (((d0 op0 d1) op1 d2) ...)
 * - Unlimited puzzle generation progressing Easy -> Medium -> Hard
 */

export function getDigitLevelConfig(level) {
  const lvl = Math.max(1, Math.floor(level));
  if (lvl === 1) {
    return {
      level: 1,
      difficulty: 'Easy',
      blankCount: 2,
      operators: ['+', '×'],
      maxTarget: 30,
      preferMulDiv: false,
    };
  }
  if (lvl === 2) {
    return {
      level: 2,
      difficulty: 'Easy',
      blankCount: 2,
      operators: ['+', '-', '×'],
      maxTarget: 45,
      preferMulDiv: false,
    };
  }
  if (lvl === 3) {
    return {
      level: 3,
      difficulty: 'Easy',
      blankCount: 2,
      operators: ['-', '×', '÷'],
      maxTarget: 60,
      preferMulDiv: true,
    };
  }
  if (lvl === 4) {
    return {
      level: 4,
      difficulty: 'Medium',
      blankCount: 3,
      operators: ['+', '-'],
      maxTarget: 40,
      preferMulDiv: false,
    };
  }
  if (lvl === 5) {
    return {
      level: 5,
      difficulty: 'Medium',
      blankCount: 3,
      operators: ['+', '-', '×'],
      maxTarget: 80,
      preferMulDiv: false,
    };
  }
  if (lvl === 6) {
    return {
      level: 6,
      difficulty: 'Medium',
      blankCount: 3,
      operators: ['+', '-', '×', '÷'],
      maxTarget: 100,
      preferMulDiv: false,
    };
  }
  if (lvl === 7) {
    return {
      level: 7,
      difficulty: 'Medium',
      blankCount: 3,
      operators: ['+', '-', '×', '÷'],
      maxTarget: 140,
      preferMulDiv: true,
    };
  }
  if (lvl === 8) {
    return {
      level: 8,
      difficulty: 'Hard',
      blankCount: 4,
      operators: ['+', '-', '×'],
      maxTarget: 180,
      preferMulDiv: false,
    };
  }
  if (lvl <= 11) {
    return {
      level: lvl,
      difficulty: 'Hard',
      blankCount: 4,
      operators: ['+', '-', '×', '÷'],
      maxTarget: 220,
      preferMulDiv: true,
    };
  }
  return {
    level: lvl,
    difficulty: 'Hard',
    blankCount: 5,
    operators: ['+', '-', '×', '÷'],
    maxTarget: 280,
    preferMulDiv: true,
  };
}

function applyOp(acc, op, next) {
  switch (op) {
    case '+':
      return acc + next;
    case '-':
      return acc - next;
    case '×':
      return acc * next;
    case '÷':
      if (next === 0) return null;
      return acc / next;
    default:
      return null;
  }
}

/**
 * Evaluates digits and operators strictly left-to-right.
 * Returns null if any blank is empty or division by zero occurs.
 */
export function evaluateLeftToRight(digits, operators) {
  if (!Array.isArray(digits) || digits.length === 0) return null;
  if (!Array.isArray(operators) || operators.length !== digits.length - 1) return null;

  const first = digits[0];
  if (typeof first !== 'number' || !Number.isFinite(first)) return null;

  let acc = first;
  for (let i = 0; i < operators.length; i += 1) {
    const next = digits[i + 1];
    if (typeof next !== 'number' || !Number.isFinite(next)) return null;
    acc = applyOp(acc, operators[i], next);
    if (acc === null || !Number.isFinite(acc)) return null;
  }
  return acc;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Generates a solvable puzzle for the given level where every step produces
 * a clean positive integer left-to-right using distinct digits in 1..9.
 */
export function generateDigitPuzzle(level = 1, history = new Set()) {
  const seen = typeof history === 'string' ? new Set([history]) : history;
  const config = getDigitLevelConfig(level);
  const digitCounts = Array.from({ length: 10 - config.blankCount }, (_, i) => config.blankCount + i);
  for (const [index, blankCount] of digitCounts.entries()) {
    const cfg = index === 0 ? config : {
      ...config, blankCount, maxTarget: Math.max(config.maxTarget, 90),
      operators: ['+', '-', '×', '÷'],
    };
    const next = generateFromConfig(cfg, seen);
    if (next) return next;
    if (blankCount === 2) {
      const remaining = availableTwoDigitPuzzle(cfg, seen);
      if (remaining) return remaining;
    }
  }
  return null;
}

function generateFromConfig(cfg, seen) {
  const { blankCount, operators: allowedOps, maxTarget, preferMulDiv, difficulty } = cfg;

  for (let attempt = 0; attempt < 140; attempt += 1) {
    const allDigits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const d0 = pickRandom(allDigits);
    const used = new Set([d0]);
    const solution = [d0];
    const ops = [];
    let acc = d0;
    let valid = true;

    for (let step = 0; step < blankCount - 1; step += 1) {
      const remainingDigits = allDigits.filter((d) => !used.has(d));
      const candidates = [];

      for (const op of allowedOps) {
        for (const d of remainingDigits) {
          // Avoid trivial x1 or /1 on level >= 2
          if (cfg.level >= 2 && (op === '×' || op === '÷') && d === 1) continue;

          if (op === '÷') {
            if (d === 0 || acc % d !== 0) continue;
          }

          const nextVal = applyOp(acc, op, d);
          if (
            nextVal !== null &&
            Number.isInteger(nextVal) &&
            nextVal >= 0 &&
            nextVal <= maxTarget
          ) {
            candidates.push({ op, d, nextVal });
          }
        }
      }

      if (candidates.length === 0) {
        valid = false;
        break;
      }

      const chosen = pickRandom(candidates);
      ops.push(chosen.op);
      solution.push(chosen.d);
      used.add(chosen.d);
      acc = chosen.nextVal;
    }

    if (!valid) continue;

    if (preferMulDiv && attempt < 90 && !ops.some((o) => o === '×' || o === '÷')) {
      continue;
    }

    const signature = `${ops.join('')}=${acc}`;
    if (seen.has(signature)) continue;
    seen.add(signature);

    return {
      level: cfg.level,
      difficulty,
      blankCount,
      operators: ops,
      target: acc,
      sampleSolution: solution,
      signature,
    };
  }

  return null;
}

function availableTwoDigitPuzzle(cfg, seen) {
  for (const op of cfg.operators) {
    for (let a = 0; a <= 9; a++) {
      for (let b = 0; b <= 9; b++) {
        if (a === b || (op === '÷' && b === 0) || (cfg.level >= 2 && b === 1 && (op === '×' || op === '÷'))) continue;
        const target = applyOp(a, op, b);
        if (!Number.isInteger(target) || target < 0 || target > cfg.maxTarget) continue;
        const signature = op + '=' + target;
        if (seen.has(signature)) continue;
        seen.add(signature);
        return {
          level: cfg.level, difficulty: cfg.difficulty, blankCount: 2,
          operators: [op], target, sampleSolution: [a, b], signature,
        };
      }
    }
  }
  return null;
}

/**
 * Validates a student's filled blanks against all rules:
 * - Complete (no null/empty)
 * - Integers 1..9 only
 * - No duplicate digits
 * - Left-to-right result equals target
 */
export function validateDigitAnswer({ digits, operators, target }) {
  if (!Array.isArray(digits) || digits.some((d) => d === null || d === undefined || d === '')) {
    return { isValid: false, computedResult: null, reason: 'incomplete' };
  }

  for (const d of digits) {
    if (typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 9) {
      return { isValid: false, computedResult: null, reason: 'invalid_digit' };
    }
  }

  if (new Set(digits).size !== digits.length) {
    return { isValid: false, computedResult: null, reason: 'duplicate' };
  }

  const computedResult = evaluateLeftToRight(digits, operators);
  if (computedResult === null) {
    return { isValid: false, computedResult: null, reason: 'wrong_value' };
  }

  const isCorrect = Math.abs(computedResult - target) < 1e-9;
  return {
    isValid: isCorrect,
    computedResult: Number.isInteger(computedResult)
      ? computedResult
      : Number(computedResult.toFixed(2)),
    reason: isCorrect ? 'correct' : 'wrong_value',
  };
}
