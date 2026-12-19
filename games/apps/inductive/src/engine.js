/**
 * Inductive Reasoning Grid Engine
 *
 * Each puzzle shows 2 reference grids that follow a hidden rule and 4 candidate
 * grids, exactly 2 of which follow the same rule.
 *
 * Grids use 4 fixed symbols, each always in the same colour:
 *   yellow rounded square, red square, green triangle, blue cross.
 *
 * Rules are about regions of the grid:
 *   uniform  every cell in a region shows one symbol (a row, a column, two rows,
 *            two columns, a diagonal, the corners, the central cross, the outer
 *            ring, the centre block)
 *   count    exactly k cells share one symbol (7 of 9, or 12 of 16)
 *   alt      two symbols alternate along a path (outer ring, spiral, snake)
 * Every other cell is random noise.
 *
 * Puzzles come from a seed: level -> logic type(s) allowed in that level ->
 * region(s) -> symbols. Each one is validated against the whole rule catalogue:
 * the two references must show exactly the same patterns (no decoys), and the
 * patterns they share must accept exactly the 2 correct candidates.
 */

// ---------------------------------------------------------------------------
// Seeded random numbers
// ---------------------------------------------------------------------------

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  return (Math.floor(Math.random() * 0xfffffffe) + 1) >>> 0;
}

function nextSeed(seed) {
  return (Math.imul(seed ^ 0x9e3779b9, 2654435761) + 0x7f4a7c15) >>> 0 || 1;
}

class Rng {
  constructor(seed) {
    this.next = mulberry32(seed);
  }
  int(n) {
    return Math.floor(this.next() * n);
  }
  pick(arr) {
    return arr[this.int(arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
  shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const range = n => Array.from({ length: n }, (_, i) => i);

// ---------------------------------------------------------------------------
// Levels and the 75% rule (internal; the player never sees level names)
// ---------------------------------------------------------------------------

export const LEVELS = [
  { index: 0, size: 3, difficulty: 'easy', label: '3×3 Easy' },
  { index: 1, size: 3, difficulty: 'medium', label: '3×3 Medium' },
  { index: 2, size: 3, difficulty: 'hard', label: '3×3 Hard' },
  { index: 3, size: 4, difficulty: 'easy', label: '4×4 Easy' },
  { index: 4, size: 4, difficulty: 'medium', label: '4×4 Medium' },
  { index: 5, size: 4, difficulty: 'hard', label: '4×4 Hard' },
];

export const PROMOTION_WINDOW = 12;
export const PROMOTION_THRESHOLD = 0.75;
export const PROMOTION_CORRECT = Math.ceil(PROMOTION_WINDOW * PROMOTION_THRESHOLD); // 9

export function newLevelState(levelIndex = 0) {
  return { levelIndex, window: [], answered: 0 };
}

/**
 * Rolling window of the last 12 answers in the current level. After at least
 * 12 answers with 9+ of the last 12 correct, move up and reset the window.
 * The last level (4×4 Hard) never ends.
 */
export function recordLevelAnswer(state, correct) {
  const window = [...state.window, Boolean(correct)].slice(-PROMOTION_WINDOW);
  const answered = state.answered + 1;
  const hits = window.filter(Boolean).length;
  if (
    state.levelIndex < LEVELS.length - 1 &&
    answered >= PROMOTION_WINDOW &&
    hits >= PROMOTION_CORRECT
  ) {
    return { state: newLevelState(state.levelIndex + 1), promoted: true };
  }
  return { state: { levelIndex: state.levelIndex, window, answered }, promoted: false };
}

// ---------------------------------------------------------------------------
// Symbols and regions
// ---------------------------------------------------------------------------

/** The 4 symbols. A symbol's colour never changes. */
export const TOKENS = [
  { shape: 'rounded', color: 4, name: 'yellow square' },
  { shape: 'square', color: 1, name: 'red square' },
  { shape: 'triangle', color: 2, name: 'green triangle' },
  { shape: 'cross', color: 0, name: 'blue cross' },
];
const T = TOKENS.length;

export const LOGIC_TYPES = {
  row: 'Row',
  column: 'Column',
  rowPair: 'Row pair',
  columnPair: 'Column pair',
  diagonal: 'Diagonal',
  corners: 'Corners',
  plus: 'Central cross',
  ring: 'Outer ring',
  count: 'Symbol count',
  spiral: 'Spiral / layers',
  snake: 'Snake',
};

function ringOrder(n) {
  const out = [];
  for (let c = 0; c < n; c++) out.push(c);
  for (let r = 1; r < n; r++) out.push(r * n + n - 1);
  for (let c = n - 2; c >= 0; c--) out.push((n - 1) * n + c);
  for (let r = n - 2; r >= 1; r--) out.push(r * n);
  return out;
}

const CATALOG = new Map();

/** Every region and path the engine knows for an n×n grid. */
export function catalog(n) {
  if (CATALOG.has(n)) return CATALOG.get(n);
  const rows = range(n).map(r => range(n).map(c => r * n + c));
  const cols = range(n).map(c => range(n).map(r => r * n + c));
  const regions = [];
  const region = (family, id, label, cells, plural = false) =>
    regions.push({ family, id, label, plural, cells: [...new Set(cells)].sort((a, b) => a - b) });

  rows.forEach((cells, r) => region('row', `row-${r}`, `row ${r + 1}`, cells));
  cols.forEach((cells, c) => region('column', `col-${c}`, `column ${c + 1}`, cells));
  const pairLabel = (kind, a, b) => {
    if (n === 3 && b === a + 1) {
      if (kind === 'row') return a === 0 ? 'the top 6 cells' : 'the bottom 6 cells';
      return a === 0 ? 'the left 6 cells' : 'the right 6 cells';
    }
    return `${kind}s ${a + 1} and ${b + 1}`;
  };
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      region('rowPair', `rows-${a}${b}`, pairLabel('row', a, b), [...rows[a], ...rows[b]], true);
      region('columnPair', `cols-${a}${b}`, pairLabel('column', a, b), [...cols[a], ...cols[b]], true);
    }
  }
  const main = range(n).map(i => i * n + i);
  const anti = range(n).map(i => i * n + (n - 1 - i));
  region('diagonal', 'diag-main', 'the ↘ diagonal', main);
  region('diagonal', 'diag-anti', 'the ↙ diagonal', anti);
  region('diagonal', 'diag-x', 'both diagonals (X)', [...main, ...anti], true);
  region('corners', 'corners', 'the four corners', [0, n - 1, n * (n - 1), n * n - 1], true);
  const mid = n === 3 ? [1] : [1, 2];
  region('plus', 'plus', 'the central cross', [...mid.flatMap(r => rows[r]), ...mid.flatMap(c => cols[c])]);
  const ring = ringOrder(n);
  region('ring', 'ring', 'the outer ring', ring);
  if (n === 4) region('spiral', 'core', 'the centre block', [5, 6, 9, 10]);

  const snakeCol = [];
  const snakeRow = [];
  for (let a = 0; a < n; a++) {
    for (let k = 0; k < n; k++) {
      snakeCol.push((a % 2 === 0 ? k : n - 1 - k) * n + a);
      snakeRow.push(a * n + (a % 2 === 0 ? k : n - 1 - k));
    }
  }
  const sequences = [
    { family: 'ring', id: 'alt-ring', label: 'the outer ring', cells: ring },
    { family: 'snake', id: 'alt-snake-col', label: 'the snake (down column 1, up column 2…)', cells: snakeCol },
    { family: 'snake', id: 'alt-snake-row', label: 'the snake (along row 1, back along row 2…)', cells: snakeRow },
  ];
  if (n === 4) {
    sequences.push({
      family: 'spiral',
      id: 'alt-spiral',
      label: 'the spiral from the top-left inward',
      cells: [...ring, 5, 6, 10, 9],
    });
  }

  const majority = range(n * n).filter(k => k > (n * n) / 2 && k < n * n);
  const hypotheses = [
    ...regions.map(r => ({ type: 'uniform', region: r })),
    ...sequences.map(s => ({ type: 'alt', seq: s })),
    ...majority.map(k => ({ type: 'count', k })),
  ];
  const out = { n, regions, sequences, hypotheses, countK: n === 3 ? 7 : 12 };
  CATALOG.set(n, out);
  return out;
}

// ---------------------------------------------------------------------------
// Rule checks (a grid is an array of n*n symbol indices)
// ---------------------------------------------------------------------------

function holds(h, g) {
  if (h.type === 'uniform') {
    const [first, ...rest] = h.region.cells;
    return rest.every(i => g[i] === g[first]);
  }
  if (h.type === 'alt') {
    const c = h.seq.cells;
    if (g[c[0]] === g[c[1]]) return false;
    return c.every((i, k) => g[i] === g[c[k % 2]]);
  }
  // count: the most common symbol fills exactly k cells
  const counts = new Array(T).fill(0);
  g.forEach(t => counts[t]++);
  return Math.max(...counts) === h.k;
}

// ---------------------------------------------------------------------------
// Rule choice per level
// ---------------------------------------------------------------------------

const EASY_FAMILIES = ['row', 'column', 'rowPair', 'columnPair'];
const MEDIUM_FAMILIES = ['corners', 'diagonal', 'plus', 'ring', 'count'];
const HARD_FAMILIES = ['row', 'column', 'rowPair', 'columnPair', 'diagonal', 'corners', 'plus', 'ring'];
const HARD_4_KINDS = ['layers', 'spiral', 'snake', 'regions'];

function uniformRule(region, family = region.family) {
  return { type: 'uniform', region, family };
}

function regionsOf(cat, family, filter = () => true) {
  return cat.regions.filter(r => r.family === family && filter(r));
}

function chooseRules(rng, level, forced) {
  const n = level.size;
  const cat = catalog(n);

  if (level.difficulty === 'easy') {
    const family = forced || rng.pick(EASY_FAMILIES);
    // Row/column pairs in 3×3 use neighbouring lines (top 6, right 6, …).
    const pool = regionsOf(cat, family, r => !family.endsWith('Pair') || n === 4 || /(01|12)$/.test(r.id));
    return [uniformRule(rng.pick(pool))];
  }

  if (level.difficulty === 'medium') {
    const family = forced || rng.pick(MEDIUM_FAMILIES);
    if (family === 'count') return [{ type: 'count', k: cat.countK, family: 'count' }];
    return [uniformRule(rng.pick(regionsOf(cat, family)))];
  }

  // Hard: two rules at once, or a layered / alternating path on 4×4.
  if (n === 4) {
    const kind = forced || rng.pick(HARD_4_KINDS);
    if (kind === 'layers') {
      return [
        uniformRule(cat.regions.find(r => r.id === 'ring'), 'spiral'),
        uniformRule(cat.regions.find(r => r.id === 'core'), 'spiral'),
      ];
    }
    if (kind === 'spiral' || kind === 'snake') {
      const seq = rng.pick(cat.sequences.filter(s => s.family === kind));
      return [{ type: 'alt', seq, family: kind }];
    }
  }
  // Two regions from different families that don't overlap.
  const families = rng.shuffle(HARD_FAMILIES);
  const first = rng.pick(regionsOf(cat, families[0]));
  for (const fam of families.slice(1)) {
    const options = regionsOf(cat, fam, r => r.cells.every(c => !first.cells.includes(c)));
    if (options.length) return [uniformRule(first), uniformRule(rng.pick(options))];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Grid generation
// ---------------------------------------------------------------------------

function otherToken(rng, t) {
  return rng.pick(range(T).filter(x => x !== t));
}

function applyRule(rng, rule, g) {
  if (rule.type === 'uniform') {
    const t = rng.int(T);
    rule.region.cells.forEach(i => (g[i] = t));
  } else if (rule.type === 'alt') {
    const a = rng.int(T);
    const b = otherToken(rng, a);
    rule.seq.cells.forEach((i, k) => (g[i] = k % 2 ? b : a));
  } else {
    const t = rng.int(T);
    rng.shuffle(range(g.length)).forEach((i, k) => (g[i] = k < rule.k ? t : otherToken(rng, t)));
  }
}

function validGrid(rng, rules, n) {
  const g = range(n * n).map(() => rng.int(T));
  rules.forEach(r => applyRule(rng, r, g));
  return rules.every(r => holds(r, g)) ? g : null;
}

/** Clearly wrong: random cells that break the rule. */
function randomWrong(rng, rules, n) {
  for (let i = 0; i < 50; i++) {
    const g = range(n * n).map(() => rng.int(T));
    if (rules.some(r => !holds(r, g))) return g;
  }
  return null;
}

/** Near miss: a valid grid with one cell changed so exactly one rule breaks. */
function nearMiss(rng, rules, target, n) {
  for (let i = 0; i < 50; i++) {
    const g = validGrid(rng, rules, n);
    if (!g) continue;
    const cells =
      target.type === 'uniform' ? target.region.cells : target.type === 'alt' ? target.seq.cells : range(n * n);
    const c = rng.pick(cells);
    g[c] = otherToken(rng, g[c]);
    if (holds(target, g)) continue;
    if (rules.every(r => r === target || holds(r, g))) return g;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Returns a list of problems; an empty list means the puzzle is valid. */
export function validateRaw(raw, n, rules) {
  const errors = [];
  const { refs, cands, valid } = raw;
  const all = [...refs, ...cands];
  if (new Set(all.map(g => g.join(''))).size !== all.length) errors.push('two grids are identical');
  rules.forEach(r => refs.forEach((g, i) => !holds(r, g) && errors.push(`reference ${i} breaks the rule`)));

  const hyps = catalog(n).hypotheses;
  const patternsOf = g => hyps.map(h => holds(h, g));
  const [pa, pb] = refs.map(patternsOf);
  // No decoys: a pattern in only one reference would point to the wrong rule.
  // (Count rules are exempt: when 7 of 9 cells match, some lines are bound to be
  // uniform by accident, and that is part of what the rule looks like.)
  const strict = !rules.some(r => r.type === 'count');
  const decoys = hyps.filter((_, i) => pa[i] !== pb[i]).length;
  if (strict && decoys) errors.push(`${decoys} pattern(s) appear in only one reference`);

  const shared = hyps.map((_, i) => i).filter(i => pa[i] && pb[i]);
  cands.forEach((g, ci) => {
    const pats = patternsOf(g);
    const ok = shared.every(i => pats[i]);
    if (ok !== valid[ci]) errors.push(`candidate ${ci} is ${ok ? 'also accepted' : 'rejected'}`);
    // Correct grids show the rule and nothing extra that could look like another rule.
    if (strict && valid[ci] && pats.some((p, i) => p && !pa[i])) errors.push(`correct candidate ${ci} shows an extra pattern`);
  });
  return errors;
}

// ---------------------------------------------------------------------------
// Puzzle assembly
// ---------------------------------------------------------------------------

function describeRule(rule) {
  if (rule.type === 'uniform') {
    return `${rule.region.label} ${rule.region.plural ? 'are all' : 'is all'} one symbol`;
  }
  if (rule.type === 'alt') return `two symbols alternate along ${rule.seq.label}`;
  return `exactly ${rule.k} cells share one symbol`;
}

function toView(g, n) {
  return range(n).map(r =>
    range(n).map(c => {
      const t = TOKENS[g[r * n + c]];
      return { shape: t.shape, color: t.color, fill: 'solid', rotation: 0, pips: 0 };
    })
  );
}

function ruleCells(rule, n) {
  if (rule.type === 'uniform') return rule.region.cells;
  if (rule.type === 'alt') return rule.seq.cells;
  return range(n * n);
}

function ruleId(r) {
  if (r.type === 'uniform') return r.region.id;
  if (r.type === 'alt') return r.seq.id;
  return `count-${r.k}`;
}

function buildAttempt(rng, level, seed, forced) {
  const n = level.size;
  const rules = chooseRules(rng, level, forced);
  if (!rules) return null;

  const refs = [validGrid(rng, rules, n), validGrid(rng, rules, n)];
  const good = [validGrid(rng, rules, n), validGrid(rng, rules, n)];
  let bad;
  if (level.difficulty === 'easy') {
    bad = [randomWrong(rng, rules, n), randomWrong(rng, rules, n)];
  } else {
    // Medium/Hard: near misses, each breaking one rule in a single cell.
    const targets = rules.length > 1 ? rng.shuffle(rules) : [rules[0], rules[0]];
    bad = targets.slice(0, 2).map(t => nearMiss(rng, rules, t, n));
  }
  if ([...refs, ...good, ...bad].some(g => !g)) return null;

  const order = rng.shuffle([0, 1, 2, 3]);
  const pool = [...good, ...bad];
  const raw = { refs, cands: order.map(i => pool[i]), valid: order.map(i => i < 2) };
  if (validateRaw(raw, n, rules).length) return null;

  const explanation = rules
    .map(describeRule)
    .map(s => s[0].toUpperCase() + s.slice(1))
    .join(' · ');
  const logicTypes = [...new Set(rules.map(r => r.family))];
  const ids = rules.map(ruleId);
  const signature = fnv1a([level.index, ids.join('+'), refs.map(g => g.join('')).join('/')].join('#'));
  const cells = [...new Set(rules.flatMap(r => ruleCells(r, n)))].map(i => [Math.floor(i / n), i % n]);

  return {
    id: `${signature}-${seed}`,
    seed,
    level: level.index,
    levelLabel: level.label,
    difficulty: level.difficulty,
    gridSize: n,
    ruleId: ids.join('+'),
    category: logicTypes[0],
    logicTypes,
    attributes: ['symbol'],
    rules: rules.map((r, i) => ({ type: r.type, family: r.family, id: ids[i] })),
    title: logicTypes.map(t => LOGIC_TYPES[t]).join(' + '),
    explanation,
    references: refs.map(g => toView(g, n)),
    candidates: raw.cands.map(g => toView(g, n)),
    correctIndices: raw.valid.map((v, i) => (v ? i : -1)).filter(i => i >= 0),
    highlights: {
      references: [cells, cells],
      candidates: raw.valid.map(v => (v ? cells : [])),
    },
    signature,
    _raw: { ...raw, rules },
  };
}

/** Deterministic: the same level and seed always give the same puzzle. */
export function puzzleFromSeed(levelIndex, seed) {
  const level = LEVELS[Math.max(0, Math.min(LEVELS.length - 1, levelIndex))];
  const rng = new Rng(seed);
  // Pick the logic type first so every type gets a fair share of puzzles.
  const forced =
    level.difficulty === 'easy'
      ? rng.pick(EASY_FAMILIES)
      : level.difficulty === 'medium'
        ? rng.pick(MEDIUM_FAMILIES)
        : level.size === 4
          ? rng.pick(HARD_4_KINDS)
          : null;
  for (let attempt = 0; attempt < 800; attempt++) {
    const p = buildAttempt(rng, level, seed, attempt < 750 ? forced : null);
    if (p) return p;
  }
  return null;
}

/**
 * A new puzzle for a level. `seen` holds signatures already shown this
 * session; repeats are skipped by moving to a fresh seed.
 */
export function generatePuzzle({ levelIndex = 0, seed, seen, avoid } = {}) {
  let s = (seed ?? randomSeed()) >>> 0 || 1;
  for (let i = 0; i < 60; i++) {
    const p = puzzleFromSeed(levelIndex, s);
    // `avoid`: the kind of rule just shown, so the same kind never comes twice in a row.
    const repeat = avoid && i < 20 && p && ruleKind(p) === avoid;
    if (p && !repeat && !(seen && seen.has(p.signature))) return p;
    s = nextSeed(s);
  }
  throw new Error(`Could not generate a puzzle for level ${levelIndex}`);
}

/** The kind of rule a puzzle uses, e.g. "corners" or "row+rowPair". */
export function ruleKind(p) {
  return p.logicTypes.join('+');
}

/** Re-runs validation on a finished puzzle (used by the tests). */
export function validatePuzzle(p) {
  return validateRaw(p._raw, LEVELS[p.level].size, p._raw.rules);
}

/** Evaluates the player's 2 selected candidate indices against the 2 correct ones. */
export function evaluateSelection(selectedIndices, correctIndices) {
  const chosen = [...new Set(selectedIndices)].sort((a, b) => a - b);
  const target = [...correctIndices].sort((a, b) => a - b);
  const matches = chosen.filter(idx => target.includes(idx)).length;
  const exact = chosen.length === 2 && matches === 2;
  return { exact, matches, chosen, target };
}

/** Accuracy per logic type, weakest first. */
export function summarizeLogic(records) {
  const by = {};
  for (const r of records) {
    for (const t of r.logicTypes) {
      const e = (by[t] ||= { id: t, label: LOGIC_TYPES[t] || t, total: 0, correct: 0, ms: 0 });
      e.total++;
      e.correct += r.correct ? 1 : 0;
      e.ms += r.ms;
    }
  }
  return Object.values(by)
    .map(e => ({
      ...e,
      accuracy: Math.round((100 * e.correct) / e.total),
      avgSec: (e.ms / e.total / 1000).toFixed(1),
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total);
}
