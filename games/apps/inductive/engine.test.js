import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS,
  PROMOTION_CORRECT,
  PROMOTION_WINDOW,
  evaluateSelection,
  generatePuzzle,
  newLevelState,
  puzzleFromSeed,
  recordLevelAnswer,
  summarizeLogic,
  validatePuzzle,
} from './src/engine.js';

const ALLOWED = {
  easy: ['row', 'column', 'rowPair', 'columnPair'],
  medium: ['corners', 'diagonal', 'plus', 'ring', 'count'],
  hard3: ['row', 'column', 'rowPair', 'columnPair', 'diagonal', 'corners', 'plus', 'ring'],
  hard4: ['row', 'column', 'rowPair', 'columnPair', 'diagonal', 'corners', 'plus', 'ring', 'spiral', 'snake'],
};

test('six levels: 3×3 then 4×4, easy → medium → hard', () => {
  assert.deepEqual(
    LEVELS.map(l => `${l.size}:${l.difficulty}`),
    ['3:easy', '3:medium', '3:hard', '4:easy', '4:medium', '4:hard']
  );
});

test('every level generates valid puzzles with 2 refs and 2 of 4 correct', () => {
  for (const level of LEVELS) {
    for (let i = 0; i < 100; i++) {
      const p = generatePuzzle({ levelIndex: level.index, seed: 4000 + i });
      assert.deepEqual(validatePuzzle(p), [], `${level.label} seed ${p.seed}`);
      assert.equal(p.gridSize, level.size);
      assert.equal(p.references.length, 2);
      assert.equal(p.candidates.length, 4);
      assert.equal(p.correctIndices.length, 2);
      p.references.forEach(g => assert.equal(g.length, level.size));

      const allowed = level.difficulty === 'hard' ? ALLOWED[`hard${level.size}`] : ALLOWED[level.difficulty];
      p.logicTypes.forEach(t => assert.ok(allowed.includes(t), `${t} in ${level.label}`));
      if (level.difficulty !== 'hard') assert.equal(p.rules.length, 1);
      if (level.difficulty === 'hard' && !p.rules.some(r => r.type === 'alt')) {
        assert.equal(p.rules.length, 2, 'hard: two regions at once');
      }
    }
  }
});

test('correct answers land in varied positions', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(generatePuzzle({ levelIndex: 1, seed: 90 + i }).correctIndices.join());
  assert.ok(seen.size >= 5);
});

test('puzzles are reproducible from their seed', () => {
  for (const level of LEVELS) {
    const a = generatePuzzle({ levelIndex: level.index, seed: 31337 });
    const b = puzzleFromSeed(level.index, a.seed);
    assert.equal(a.signature, b.signature);
    assert.deepEqual(a.candidates, b.candidates);
  }
});

test('no repeated puzzles within a session', () => {
  const seen = new Set();
  for (const level of LEVELS) {
    for (let i = 0; i < 40; i++) {
      const p = generatePuzzle({ levelIndex: level.index, seen });
      assert.ok(!seen.has(p.signature));
      seen.add(p.signature);
    }
  }
  assert.equal(seen.size, 240);
});

test('75% rule: 9 of the last 12, at least 12 answered, window resets', () => {
  assert.equal(PROMOTION_WINDOW, 12);
  assert.equal(PROMOTION_CORRECT, 9);
  let state = newLevelState(0);
  let promoted;
  for (let i = 0; i < 11; i++) ({ state, promoted } = recordLevelAnswer(state, true));
  assert.equal(promoted, false);
  ({ state, promoted } = recordLevelAnswer(state, true));
  assert.equal(promoted, true);
  assert.equal(state.levelIndex, 1);
  assert.deepEqual(state.window, []);

  state = newLevelState(2);
  for (const a of [false, false, false, false, true, true, true, true, true, true, true, true]) {
    ({ state, promoted } = recordLevelAnswer(state, a));
  }
  assert.equal(promoted, false); // 8/12 stays
  ({ state, promoted } = recordLevelAnswer(state, true)); // rolls to 9/12
  assert.equal(promoted, true);
  assert.equal(state.levelIndex, 3);

  state = newLevelState(5);
  for (let i = 0; i < 30; i++) ({ state, promoted } = recordLevelAnswer(state, true));
  assert.equal(state.levelIndex, 5); // 4×4 Hard continues
});

test('selection evaluation distinguishes exact, partial, and zero matches', () => {
  assert.equal(evaluateSelection([2, 0], [0, 2]).exact, true);
  assert.equal(evaluateSelection([0, 1], [0, 2]).matches, 1);
  assert.equal(evaluateSelection([1, 3], [0, 2]).matches, 0);
});

test('summary ranks logic types weakest first', () => {
  const rows = summarizeLogic([
    { logicTypes: ['row'], correct: true, ms: 1000 },
    { logicTypes: ['ring'], correct: false, ms: 2000 },
    { logicTypes: ['ring', 'snake'], correct: true, ms: 3000 },
  ]);
  assert.equal(rows[0].id, 'ring');
  assert.equal(rows[0].accuracy, 50);
});

test('only the 4 fixed symbols appear, each always in its own colour', () => {
  const colourOf = { rounded: 4, square: 1, triangle: 2, cross: 0 };
  for (const level of LEVELS) {
    for (let i = 0; i < 30; i++) {
      const p = generatePuzzle({ levelIndex: level.index, seed: 600 + i });
      for (const cell of [...p.references, ...p.candidates].flat(2)) {
        assert.ok(cell.shape in colourOf, `unexpected symbol ${cell.shape}`);
        assert.equal(cell.color, colourOf[cell.shape]);
        assert.equal(cell.fill, 'solid');
      }
    }
  }
});

test('4×4 hard includes layers, spiral and snake rules', () => {
  const kinds = new Set();
  for (let i = 0; i < 80; i++) generatePuzzle({ levelIndex: 5, seed: 70 + i }).logicTypes.forEach(t => kinds.add(t));
  assert.ok(kinds.has('spiral') && kinds.has('snake'));
});
