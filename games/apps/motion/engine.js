/*
 * Rules and solver for Motion Challenge. No DOM in here, so the browser game
 * and the Node tools in /tools run exactly the same code.
 *
 * Board: 6x6, cells numbered 0..35 (row * 6 + col).
 * One move = picking a piece up and putting it somewhere else:
 *   - a block (yellow or blue) moves in all four directions (up, down, left, right, corners included) through empty cells without rotating
 *   - the ball rolls through any connected run of empty cells, corners included
 * The puzzle is solved when the ball reaches the goal. Blocks cannot cover the goal.
 *
 * Levels are 36-character strings, read row by row:
 *   .  empty     o  ball     x  goal     #  fixed tile     A-Z  blocks
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const N = 6;
  const CELLS = N * N;
  const EMPTY = -1;
  const WALL = -2;
  const BALL = -3;

  const NEIGHBOURS = Array.from({ length: CELLS }, (_, c) => {
    const out = [];
    if (c >= N) out.push(c - N);
    if (c < CELLS - N) out.push(c + N);
    if (c % N > 0) out.push(c - 1);
    if (c % N < N - 1) out.push(c + 1);
    return out;
  });

  /** Text -> { goal, walls, blocks: [{axis, len}], start: {pos, ball} } */
  function parse(text) {
    const walls = [];
    const cellsOf = new Map();
    let ball = -1;
    let goal = -1;
    for (let c = 0; c < CELLS; c++) {
      const ch = text[c];
      if (ch === 'o') ball = c;
      else if (ch === 'x') goal = c;
      else if (ch === '#') walls.push(c);
      else if (ch !== '.') {
        if (!cellsOf.has(ch)) cellsOf.set(ch, []);
        cellsOf.get(ch).push(c);
      }
    }
    const blocks = [];
    const pos = [];
    for (const ch of [...cellsOf.keys()].sort()) {
      const cells = cellsOf.get(ch);
      const horizontal = cells[1] - cells[0] === 1;
      blocks.push({ axis: horizontal ? 'h' : 'v', len: cells.length });
      pos.push(cells[0]);
    }
    return { goal, walls, blocks, start: { pos, ball } };
  }

  function blockCell(block, at, k = 0) {
    return at + k * (block.axis === 'h' ? 1 : N);
  }

  /** What is on each cell: block index, WALL, BALL or EMPTY. */
  function occupancy(level, state, grid) {
    grid = grid || new Int8Array(CELLS);
    grid.fill(EMPTY);
    for (const c of level.walls) grid[c] = WALL;
    for (let i = 0; i < level.blocks.length; i++) {
      const b = level.blocks[i];
      for (let k = 0; k < b.len; k++) grid[blockCell(b, state.pos[i], k)] = i;
    }
    grid[state.ball] = BALL;
    return grid;
  }

  /** Top-left cell positions block i can reach in 4 directions, with previous cell. */
  function blockReach(level, state, i, grid) {
    grid = grid || occupancy(level, state);
    const b = level.blocks[i];
    const step = b.axis === 'h' ? 1 : N;
    const maxRow = b.axis === 'h' ? N - 1 : N - b.len;
    const maxCol = b.axis === 'h' ? N - b.len : N - 1;
    const fits = p => {
      for (let k = 0; k < b.len; k++) {
        const cell = p + k * step;
        if (cell === level.goal) return false;
        const v = grid[cell];
        if (v !== EMPTY && v !== i) return false;
      }
      return true;
    };
    const start = state.pos[i];
    const from = new Int8Array(CELLS).fill(-1);
    const order = [start];
    from[start] = start;
    for (let h = 0; h < order.length; h++) {
      const p = order[h];
      const r = Math.floor(p / N);
      const c = p % N;
      const tryMove = q => {
        if (from[q] === -1 && fits(q)) {
          from[q] = p;
          order.push(q);
        }
      };
      if (r > 0) tryMove(p - N);
      if (r < maxRow) tryMove(p + N);
      if (c > 0) tryMove(p - 1);
      if (c < maxCol) tryMove(p + 1);
    }
    return { from, order };
  }

  /** Cells the ball can roll to, with the previous cell on the way there. */
  function ballReach(level, state, grid) {
    grid = grid || occupancy(level, state);
    const from = new Int8Array(CELLS).fill(-1);
    const order = [state.ball];
    from[state.ball] = state.ball;
    for (let h = 0; h < order.length; h++) {
      for (const n of NEIGHBOURS[order[h]]) {
        if (from[n] === -1 && grid[n] === EMPTY) {
          from[n] = order[h];
          order.push(n);
        }
      }
    }
    return { from, order };
  }

  /** Mixed-radix state encoder/decoder, using BigInt automatically if needed. */
  function makeCodec(level) {
    const radices = level.blocks.map(b => (b.axis === 'h' ? CELLS - b.len + 1 : (N - b.len + 1) * N));
    let product = CELLS;
    for (const r of radices) product *= r;
    if (product <= Number.MAX_SAFE_INTEGER) {
      return {
        encode(state) {
          let key = state.ball;
          for (let i = 0; i < radices.length; i++) key = key * radices[i] + state.pos[i];
          return key;
        },
        decode(key) {
          const pos = new Array(radices.length);
          for (let i = radices.length - 1; i >= 0; i--) {
            pos[i] = key % radices[i];
            key = Math.floor(key / radices[i]);
          }
          return { pos, ball: key };
        },
      };
    }
    const bigRadices = radices.map(r => BigInt(r));
    return {
      encode(state) {
        let key = BigInt(state.ball);
        for (let i = 0; i < bigRadices.length; i++) key = key * bigRadices[i] + BigInt(state.pos[i]);
        return key;
      },
      decode(key) {
        const pos = new Array(bigRadices.length);
        for (let i = bigRadices.length - 1; i >= 0; i--) {
          const r = bigRadices[i];
          pos[i] = Number(key % r);
          key /= r;
        }
        return { pos, ball: Number(key) };
      },
    };
  }

  function encode(level, state) {
    return makeCodec(level).encode(state);
  }

  function decode(level, key) {
    return makeCodec(level).decode(key);
  }

  /**
   * Breadth-first search, so the answer is always a shortest one.
   * Returns a list of moves [{ piece: blockIndex | 'ball', to }], or null.
   */
  function solve(level, state, maxStates = Infinity) {
    if (state.ball === level.goal) return [];
    const count = level.blocks.length;
    const codec = makeCodec(level);
    const keys = [codec.encode(state)];
    const parent = [-1];
    const move = [null];
    const seen = new Set(keys);
    const grid = new Int8Array(CELLS);

    const add = (next, from, piece, to) => {
      const key = codec.encode(next);
      if (seen.has(key)) return;
      seen.add(key);
      keys.push(key);
      parent.push(from);
      move.push({ piece, to });
    };

    for (let h = 0; h < keys.length; h++) {
      if (keys.length > maxStates) return null;
      const s = codec.decode(keys[h]);
      occupancy(level, s, grid);
      const reach = ballReach(level, s, grid);
      if (reach.from[level.goal] !== -1) {
        const path = [{ piece: 'ball', to: level.goal }];
        for (let at = h; parent[at] !== -1; at = parent[at]) path.push(move[at]);
        return path.reverse();
      }
      for (let i = 0; i < count; i++) {
        // Moving the same piece twice in a row is never shorter than moving it once.
        if (move[h] && move[h].piece === i) continue;
        const here = s.pos[i];
        const bReach = blockReach(level, s, i, grid);
        for (let k = 1; k < bReach.order.length; k++) {
          s.pos[i] = bReach.order[k];
          add(s, h, i, bReach.order[k]);
        }
        s.pos[i] = here;
      }
      // Rolling the ball twice in a row is never shorter than rolling it once.
      if (!move[h] || move[h].piece !== 'ball') {
        for (let k = 1; k < reach.order.length; k++) {
          add({ pos: s.pos, ball: reach.order[k] }, h, 'ball', reach.order[k]);
        }
      }
    }
    return null;
  }

  return { N, CELLS, EMPTY, WALL, BALL, NEIGHBOURS, parse, blockCell, occupancy, blockReach, ballReach, makeCodec, encode, decode, solve };
});
