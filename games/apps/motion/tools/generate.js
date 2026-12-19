/*
 * Builds levels.js. Run: node tools/generate.js [levels per difficulty] [seed]
 *
 * For each random layout it maps out every position you could ever reach,
 * measures how far each one is from being solved, and keeps the hardest
 * starting position. So the target comes from the full map, not an estimate.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const E = require('../engine.js');
const { N, CELLS } = E;

const PER_TIER = Number(process.argv[2] || 100);
let seed = Number(process.argv[3] || 20261210);
const MAX_STATES = 10000; // keeps the in-browser hint instant on phones

const TIERS = {
  easy: { min: 3, max: 4, blocks: [8, 10], walls: [6, 8] },
  medium: { min: 5, max: 6, blocks: [8, 10], walls: [6, 8] },
  hard: { min: 7, max: 8, blocks: [8, 10], walls: [6, 8] },
  expert: { min: 9, max: 14, blocks: [8, 10], walls: [6, 8] },
};

function rnd() { // mulberry32: same seed, same bank
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

function randomLayout(tier) {
  const used = new Uint8Array(CELLS);
  const take = () => { let c; do c = int(0, CELLS - 1); while (used[c]); used[c] = 1; return c; };
  const goal = take();
  const ball = take();
  const walls = Array.from({ length: int(tier.walls[0], tier.walls[1]) }, take);
  const blocks = [];
  const pos = [];
  const want = int(tier.blocks[0], tier.blocks[1]);
  for (let tries = 0; blocks.length < want && tries < 250; tries++) {
    const axis = rnd() < 0.5 ? 'h' : 'v';
    const len = rnd() < 0.35 ? 3 : 2;
    const r = int(0, axis === 'h' ? N - 1 : N - len);
    const c = int(0, axis === 'h' ? N - len : N - 1);
    const b = { axis, len };
    const bp = r * N + c;
    const cells = Array.from({ length: len }, (_, k) => E.blockCell(b, bp, k));
    if (cells.some(x => used[x])) continue;
    cells.forEach(x => { used[x] = 1; });
    blocks.push(b);
    pos.push(bp);
  }
  if (blocks.length !== want) return null;
  if (!blocks.some(b => b.axis === 'h') || !blocks.some(b => b.axis === 'v')) return null;
  return { goal, walls, blocks, start: { pos, ball } };
}

/** Every reachable position with its exact distance to solved, or null if too many. */
function mapOut(level) {
  const count = level.blocks.length;
  const codec = E.makeCodec(level);
  const startKey = codec.encode(level.start);
  const index = new Map([[startKey, 0]]);
  const keys = [startKey];
  const links = [];
  const wins = [];
  const moved = new Set();
  const grid = new Int8Array(CELLS);
  for (let h = 0; h < keys.length; h++) {
    const s = codec.decode(keys[h]);
    E.occupancy(level, s, grid);
    const out = [];
    const add = key => {
      let at = index.get(key);
      if (at === undefined) { at = keys.length; index.set(key, at); keys.push(key); }
      out.push(at);
    };
    const reach = E.ballReach(level, s, grid);
    if (reach.from[level.goal] !== -1) wins.push(h);
    for (let i = 0; i < count; i++) {
      const here = s.pos[i];
      const bReach = E.blockReach(level, s, i, grid);
      if (bReach.order.length > 1) moved.add(i);
      for (let k = 1; k < bReach.order.length; k++) { s.pos[i] = bReach.order[k]; add(codec.encode(s)); }
      s.pos[i] = here;
    }
    for (let k = 1; k < reach.order.length; k++) add(codec.encode({ pos: s.pos, ball: reach.order[k] }));
    links.push(out);
    if (keys.length > MAX_STATES) return null;
  }
  if (!wins.length || moved.size < count) return null; // unsolvable, or has a block that can never move
  // Moves can always be reversed, so searching outwards from the wins is exact.
  const dist = new Int16Array(keys.length).fill(-1);
  for (const w of wins) dist[w] = 1;
  const queue = wins.slice();
  for (let h = 0; h < queue.length; h++) {
    for (const n of links[queue[h]]) if (dist[n] === -1) { dist[n] = dist[queue[h]] + 1; queue.push(n); }
  }
  return { keys, dist, codec };
}

function toText(level, state) {
  const out = new Array(CELLS).fill('.');
  for (const c of level.walls) out[c] = '#';
  level.blocks.forEach((b, i) => {
    for (let k = 0; k < b.len; k++) out[E.blockCell(b, state.pos[i], k)] = String.fromCharCode(65 + i);
  });
  out[level.goal] = 'x';
  out[state.ball] = 'o';
  return relabel(out.join(''));
}

/** Letters in reading order, so the same board always has the same text. */
function relabel(text) {
  const names = {};
  let next = 65;
  return text.replace(/[A-Z]/g, ch => names[ch] || (names[ch] = String.fromCharCode(next++)));
}

/** Same board turned or mirrored counts as a repeat. */
function canonical(text) {
  const forms = [];
  for (let v = 0; v < 8; v++) {
    let out = '';
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      let a = r, b = c;
      if (v & 1) a = N - 1 - a;
      if (v & 2) b = N - 1 - b;
      if (v & 4) [a, b] = [b, a];
      out += text[a * N + b];
    }
    forms.push(relabel(out));
  }
  return forms.sort()[0];
}

function pickStart(level, map, tier) {
  let top = 0;
  for (const d of map.dist) if (d > top) top = d;
  if (top < tier.min) return null;
  const maxW = Math.min(top, tier.max);
  const targets = [];
  for (let w = tier.min; w <= maxW; w++) targets.push(w);
  for (let i = targets.length - 1; i > 0; i--) {
    const j = int(0, i);
    [targets[i], targets[j]] = [targets[j], targets[i]];
  }
  for (const want of targets) {
    const candidates = [];
    for (let i = 0; i < map.keys.length; i++) {
      if (map.dist[i] !== want) continue;
      const state = map.codec.decode(map.keys[i]);
      const apart = Math.abs((state.ball % N) - (level.goal % N)) +
        Math.abs(Math.floor(state.ball / N) - Math.floor(level.goal / N));
      if (apart < 4) continue;
      const covered = level.blocks.some((b, j) => {
        for (let k = 0; k < b.len; k++) if (E.blockCell(b, state.pos[j], k) === level.goal) return true;
        return false;
      });
      if (!covered) candidates.push(state);
    }
    if (!candidates.length) continue;
    const tries = Math.min(12, candidates.length);
    for (let t = 0; t < tries; t++) {
      const state = candidates[int(0, candidates.length - 1)];
      const answer = E.solve(level, state);
      if (answer.length !== want) throw new Error('solver and map disagree');
      const blocksUsed = new Set(answer.filter(m => m.piece !== 'ball').map(m => m.piece)).size;
      if (blocksUsed < Math.min(4, Math.ceil(want / 2))) continue; // avoid shuffling one block about
      return { text: toText(level, state), target: want };
    }
  }
  return null;
}

const seen = new Set();
const tierNames = Object.keys(TIERS);
const found = Object.fromEntries(tierNames.map(name => [name, []]));
const t0 = Date.now();
let tried = 0;
while (tierNames.some(name => found[name].length < PER_TIER)) {
  tried++;
  const level = randomLayout(TIERS.easy);
  if (!level) continue;
  const map = mapOut(level);
  if (!map) continue;
  const pending = tierNames
    .filter(name => found[name].length < PER_TIER)
    .sort((a, b) => found[a].length - found[b].length || TIERS[b].min - TIERS[a].min);
  for (const name of pending) {
    const pick = pickStart(level, map, TIERS[name]);
    if (!pick) continue;
    const id = canonical(pick.text);
    if (seen.has(id)) continue;
    seen.add(id);
    found[name].push(pick);
    if (found[name].length === PER_TIER) {
      const spread = {};
      found[name].forEach(l => { spread[l.target] = (spread[l.target] || 0) + 1; });
      console.log(name, found[name].length, 'levels at', tried, 'layouts in', ((Date.now() - t0) / 1000).toFixed(1) + 's', 'targets', spread);
    }
    break;
  }
}

const bank = {};
for (const name of tierNames) {
  found[name].sort((a, b) => a.target - b.target);
  bank[name] = found[name].map(l => l.target + ':' + l.text);
}

const body = Object.entries(bank)
  .map(([name, list]) => `  ${name}: [\n${list.map(l => `    '${l}',`).join('\n')}\n  ],`).join('\n');
fs.writeFileSync(path.join(__dirname, '..', 'levels.js'),
  `/* Made by tools/generate.js, checked by tools/verify.js. Format: target:board */\n` +
  `(typeof self !== 'undefined' ? self : globalThis).LEVELS = {\n${body}\n};\n` +
  `if (typeof module === 'object' && module.exports) module.exports = LEVELS;\n`);
