/*
 * Checks every level in levels.js. Run: node tools/verify.js
 *
 * The solver here is deliberately written from scratch, on plain text boards,
 * and shares nothing with engine.js. If the two ever disagreed about a target,
 * this would fail.
 */
'use strict';
const Engine = require('../engine.js');
const LEVELS = require('../levels.js');

const cell = (r, c) => r * 6 + c;
const problems = [];
const fail = (name, why) => problems.push(name + ': ' + why);

function shortest(board, goal) {
  // board: 36 chars, goal drawn as '.', so blocks may pass over it
  let frontier = [board];
  const seen = new Set(frontier);
  for (let moves = 1; frontier.length; moves++) {
    const next = [];
    const push = b => { if (!seen.has(b)) { seen.add(b); next.push(b); } };
    for (const b of frontier) {
      const grid = b.split('');
      const start = b.indexOf('o');
      const flood = new Set([start]);
      const stack = [start];
      while (stack.length) {
        const at = stack.pop();
        const r = (at / 6) | 0, c = at % 6;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const rr = r + dr, cc = c + dc;
          if (rr < 0 || cc < 0 || rr > 5 || cc > 5) continue;
          const n = cell(rr, cc);
          if (b[n] === '.' && !flood.has(n)) { flood.add(n); stack.push(n); }
        }
      }
      if (flood.has(goal)) return moves;
      for (const n of flood) if (n !== start) {
        const g = grid.slice(); g[start] = '.'; g[n] = 'o'; push(g.join(''));
      }
      for (const ch of new Set(b.replace(/[^A-Z]/g, ''))) {
        const at = [...b].flatMap((x, i) => (x === ch ? [i] : []));
        const step = at[1] - at[0];
        const len = at.length;
        const maxR = step === 1 ? 5 : 6 - len;
        const maxC = step === 1 ? 6 - len : 5;
        const fits = p => {
          for (let k = 0; k < len; k++) {
            const v = b[p + k * step];
            if (v !== '.' && v !== ch) return false;
          }
          return true;
        };
        const reached = new Set([at[0]]);
        const stack = [at[0]];
        while (stack.length) {
          const p = stack.pop();
          const r = (p / 6) | 0, c = p % 6;
          const nexts = [];
          if (r > 0) nexts.push(p - 6);
          if (r < maxR) nexts.push(p + 6);
          if (c > 0) nexts.push(p - 1);
          if (c < maxC) nexts.push(p + 1);
          for (const q of nexts) {
            if (!reached.has(q) && fits(q)) {
              reached.add(q);
              stack.push(q);
            }
          }
        }
        for (const p of reached) {
          if (p === at[0]) continue;
          const g = grid.slice();
          at.forEach(i => { g[i] = '.'; });
          for (let k = 0; k < len; k++) g[p + k * step] = ch;
          push(g.join(''));
        }
      }
    }
    frontier = next;
  }
  return null;
}

/** Replay an answer step by step on a text board, obeying the rules literally. */
function replay(text, level, answer) {
  const goal = text.indexOf('x');
  let b = text.replace('x', '.').split('');
  for (const m of answer) {
    if (m.piece === 'ball') {
      const s = { pos: positions(b, level), ball: b.indexOf('o') };
      if (Engine.ballReach(level, s).from[m.to] === -1) return false;
      b[b.indexOf('o')] = '.';
      b[m.to] = 'o';
    } else {
      const ch = String.fromCharCode(65 + m.piece);
      const block = level.blocks[m.piece];
      const now = b.flatMap((x, i) => (x === ch ? [i] : []));
      const step = block.axis === 'h' ? 1 : 6;
      const maxR = block.axis === 'h' ? 5 : 6 - block.len;
      const maxC = block.axis === 'h' ? 6 - block.len : 5;
      const fits = p => {
        for (let k = 0; k < block.len; k++) {
          const v = b[p + k * step];
          if (v !== '.' && v !== ch) return false;
        }
        return true;
      };
      const reached = new Set([now[0]]);
      const stack = [now[0]];
      while (stack.length) {
        const p = stack.pop();
        const r = (p / 6) | 0, c = p % 6;
        if (r > 0 && !reached.has(p - 6) && fits(p - 6)) { reached.add(p - 6); stack.push(p - 6); }
        if (r < maxR && !reached.has(p + 6) && fits(p + 6)) { reached.add(p + 6); stack.push(p + 6); }
        if (c > 0 && !reached.has(p - 1) && fits(p - 1)) { reached.add(p - 1); stack.push(p - 1); }
        if (c < maxC && !reached.has(p + 1) && fits(p + 1)) { reached.add(p + 1); stack.push(p + 1); }
      }
      if (!reached.has(m.to)) return false;
      now.forEach(i => { b[i] = '.'; });
      for (let k = 0; k < block.len; k++) b[m.to + k * step] = ch;
    }
  }
  return b[goal] === 'o';
}
function positions(b, level) {
  return level.blocks.map((_, i) => b.indexOf(String.fromCharCode(65 + i)));
}

function wellFormed(text) {
  if (!/^[.ox#A-Z]{36}$/.test(text)) return false;
  if (text.split('o').length !== 2 || text.split('x').length !== 2) return false;
  return [...new Set(text.replace(/[^A-Z]/g, ''))].every(ch => {
    const at = [...text].flatMap((x, i) => (x === ch ? [i] : []));
    if (at.length < 2 || at.length > 3) return false;
    const step = at[1] - at[0];
    if (step !== 1 && step !== 6) return false;
    if (at.some((c, k) => c !== at[0] + k * step)) return false;
    return step === 6 || ((at[0] / 6) | 0) === ((at[at.length - 1] / 6) | 0);
  });
}

function eightViews(text) {
  const turn = t => Array.from({ length: 36 }, (_, i) => t[cell(5 - (i % 6), (i / 6) | 0)]).join('');
  const flip = t => Array.from({ length: 36 }, (_, i) => t[cell((i / 6) | 0, 5 - (i % 6))]).join('');
  const rename = t => { const m = {}; let n = 65; return t.replace(/[A-Z]/g, x => m[x] || (m[x] = String.fromCharCode(n++))); };
  const out = [];
  for (let k = 0, t = text; k < 4; k++, t = turn(t)) out.push(rename(t), rename(flip(t)));
  return out;
}

const known = new Map();
let total = 0;
let slowest = 0;
for (const [tier, list] of Object.entries(LEVELS)) {
  const targets = {};
  list.forEach((entry, i) => {
    const name = `${tier} ${i + 1}`;
    const [t, text] = entry.split(':');
    const target = Number(t);
    total++;
    targets[target] = (targets[target] || 0) + 1;
    if (!wellFormed(text)) return fail(name, 'badly formed board');
    for (const v of eightViews(text)) if (known.has(v)) { fail(name, 'repeats ' + known.get(v)); break; }
    known.set(eightViews(text)[0], name);

    const level = Engine.parse(text);
    const t0 = process.hrtime.bigint();
    const answer = Engine.solve(level, level.start);
    slowest = Math.max(slowest, Number(process.hrtime.bigint() - t0) / 1e6);
    if (!answer || answer.length !== target) fail(name, `engine says ${answer && answer.length}, level says ${target}`);
    else if (!replay(text, level, answer)) fail(name, 'the solution does not replay');
    const other = shortest(text.replace('x', '.'), text.indexOf('x'));
    if (other !== target) fail(name, `independent solver says ${other}, level says ${target}`);
  });
  console.log(tier.padEnd(7), list.length, 'levels, targets', JSON.stringify(targets));
}
console.log(`${total} levels checked, slowest solve ${slowest.toFixed(0)} ms`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('All solvable, all targets exact, no repeats (turned or mirrored included).');
