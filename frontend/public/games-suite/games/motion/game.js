import { enterGameFullscreen, exitGameFullscreen } from '../../shared/fullscreen.js';
import { LEVEL_BLOCK_SIZE, newLevelProgress, recordLevelAttempt } from '../../shared/progression.js';

/* Interface for Motion Challenge. Rules and solver live in engine.js. */
(() => {
  'use strict';

  const { N, EMPTY, NEIGHBOURS } = Engine;
  const $ = id => document.getElementById(id);
  const board = $('board');
  const TIERS = ['easy', 'medium', 'hard', 'expert'];
  const TIER_NAMES = { easy: 'Easy', medium: 'Medium', hard: 'Hard', expert: 'Expert' };
  const PRACTICE_SECONDS = 60;
  const TEST_SECONDS = 120;
  const LEVEL_LABELS = ['Easy', 'Medium', 'Hard'];
  const TEST_TIERS = [['easy'], ['medium'], ['hard', 'expert']];
  let nextChallengeLevel = 1;
  // Test points: a fixed amount per puzzle, plus a speed bonus of up to the same
  // again that runs down evenly to nothing over the bonus time.
  const SCORING = {
    easy: { points: 10, bonusSeconds: 30 },
    medium: { points: 20, bonusSeconds: 60 },
    hard: { points: 30, bonusSeconds: 90 },
    expert: { points: 40, bonusSeconds: 120 },
  };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  const rowOf = c => Math.floor(c / N);
  const colOf = c => c % N;
  const copy = s => ({ pos: s.pos.slice(), ball: s.ball });
  const same = (a, b) => a.ball === b.ball && a.pos.every((p, i) => p === b.pos[i]);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  /* ---------- Saved progress (the game still works if storage is blocked) ---------- */

  const SAVE_KEY = 'motion-challenge-v3';
  const save = { tier: 'easy', dealt: {}, solved: {}, variants: [], variantsSolved: 0 };
  try {
    const old = JSON.parse(localStorage.getItem(SAVE_KEY)) || {};
    if (TIERS.includes(old.tier)) save.tier = old.tier;
    if (Array.isArray(old.variants)) save.variants = old.variants.filter(key => typeof key === 'string' && key.length === 36);
    if (Number.isSafeInteger(old.variantsSolved) && old.variantsSolved > 0) save.variantsSolved = old.variantsSolved;
    for (const t of TIERS) {
      const valid = i => Number.isInteger(i) && i >= 0 && i < LEVELS[t].length;
      const dealt = old.dealt && old.dealt[t];
      save.dealt[t] = Array.isArray(dealt) ? dealt.filter(valid) : [];
      save.solved[t] = {};
      const solved = (old.solved && old.solved[t]) || {};
      for (const i of Object.keys(solved)) if (valid(Number(i))) save.solved[t][i] = solved[i] === 2 ? 2 : 1;
    }
  } catch {
    // Nothing saved, or storage is unavailable
  }
  for (const t of TIERS) { save.dealt[t] = save.dealt[t] || []; save.solved[t] = save.solved[t] || {}; }
  const store = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* play on */ } };

  function deal(tier) {
    const used = new Set(save.dealt[tier]);
    const remaining = LEVELS[tier].flatMap((_, index) => used.has(index) ? [] : [index]);
    return remaining.length ? remaining[Math.floor(Math.random() * remaining.length)] : null;
  }

  function markDealt(tier, i) {
    if (!save.dealt[tier].includes(i)) save.dealt[tier].push(i);
    store();
  }

  /* ---------- State of the current puzzle ---------- */

  let tier = save.tier;
  let number = 0;
  let solvedVariant = false;
  let level = null;
  let target = 0;
  let state = null;    // where everything is now
  let history = [];    // earlier states, one per move, so moves === history.length
  let phase = 'idle';  // idle | playing | busy | showing | solved
  let usedHint = false;
  let keyPiece = null; // piece being walked with the arrow keys; its steps make one move
  let drag = null;
  let mover = null;    // the current 2D glide (ball or standing block), if any
  let run = 0;         // goes up when a puzzle is loaded or reset, cancelling old animations
  let test = null;

  let blockEls = [];
  let ballEl = null;
  let ringEl = null;

  /* ---------- Drawing ---------- */

  function el(className, html) {
    const node = document.createElement('div');
    node.className = className;
    if (html) node.innerHTML = html;
    return node;
  }
  function place(node, x, y) {
    node.style.setProperty('--x', x);
    node.style.setProperty('--y', y);
  }
  function placeCell(node, c) { place(node, colOf(c), rowOf(c)); }
  function placeBlock(i, at) {
    placeCell(blockEls[i], at);
  }

  function buildBoard() {
    board.replaceChildren();
    board.classList.remove('cheer');
    const hole = el('hole');
    placeCell(hole, level.goal);
    board.append(hole);
    for (const c of level.walls) {
      const wall = el('piece wall', '<b></b><b></b><b></b><b></b>');
      placeCell(wall, c);
      board.append(wall);
    }
    blockEls = level.blocks.map((b, i) => {
      const node = el('piece block ' + b.axis, '<i></i>');
      node.style.setProperty('--w', b.axis === 'h' ? b.len : 1);
      node.style.setProperty('--h', b.axis === 'v' ? b.len : 1);
      node.dataset.piece = i;
      return node;
    });
    ballEl = el('piece ball', '<i></i>');
    ballEl.dataset.piece = 'ball';
    ringEl = el('ring');
    placeCell(ringEl, level.goal);
    // Tab order follows the board: ball first, then blocks in reading order
    board.append(ballEl, ...blockEls, ringEl);
    for (const node of [ballEl, ...blockEls]) {
      node.tabIndex = 0;
      node.setAttribute('role', 'button');
    }
  }

  function draw() {
    level.blocks.forEach((b, i) => {
      placeBlock(i, state.pos[i]);
      const r = rowOf(state.pos[i]) + 1;
      const c = colOf(state.pos[i]) + 1;
      blockEls[i].setAttribute('aria-label', b.axis === 'h'
        ? `Yellow block, row ${r}, columns ${c} to ${c + b.len - 1}. Moves in any direction.`
        : `Blue block, column ${c}, rows ${r} to ${r + b.len - 1}. Moves in any direction.`);
    });
    placeCell(ballEl, state.ball);
    ballEl.setAttribute('aria-label', `Red ball, row ${rowOf(state.ball) + 1}, column ${colOf(state.ball) + 1}. ` +
      `The hole is at row ${rowOf(level.goal) + 1}, column ${colOf(level.goal) + 1}.`);
    ringEl.classList.toggle('on', Engine.occupancy(level, state)[level.goal] >= 0);
    $('moves').textContent = history.length;
    refreshButtons();
  }

  function refreshButtons() {
    const playing = phase === 'playing';
    const showing = phase === 'showing';
    $('undo').disabled = !playing || !history.length;
    $('restart').disabled = !playing || !history.length;
    $('hint').disabled = !playing;
    $('solution').disabled = !playing && !showing;
    $('solution').textContent = showing ? 'Stop' : 'Show solution';
    $('playing').hidden = phase === 'solved';
    $('prove').hidden = !(phase === 'solved' && history.length > target);
    $('prove').textContent = `Show me how to do it in ${target}`;
    $('solved').hidden = true;
    board.classList.toggle('locked', !playing);
  }

  function say(text) { $('message').textContent = text; }

  function clearHint() {
    board.querySelectorAll('.ghost').forEach(n => n.remove());
    board.querySelectorAll('.hinted').forEach(n => n.classList.remove('hinted'));
  }

  /* ---------- Loading a puzzle ---------- */

  function load(newTier, newNumber, variant = null, keepLink = false) {
    tier = newTier;
    number = newNumber;
    solvedVariant = false;
    const [storedTarget, text] = variant ? [variant.target, variant.text] : LEVELS[tier][number].split(':');
    target = Number(storedTarget);
    level = Engine.parse(text);
    $('target').textContent = target;
    buildBoard();
    reset();
    if (variant) {
      save.variants.push(variant.signature);
      store();
    } else {
      markDealt(tier, number);
    }
    if (test) {
      test.puzzleStart = Date.now();
      showWorth();
      return;
    }
    save.tier = tier;
    store();
    if (!keepLink && window.location.hash) historyReplaceWithoutPuzzle();
    for (const b of $('tiers').children) b.setAttribute('aria-pressed', String(b.dataset.tier === tier));
    showProgress();
  }

  function historyReplaceWithoutPuzzle() {
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* Embedded route can be restricted. */ }
  }

  let worker = null;
  let generationId = 0;
  let retryTier = null;

  function loadFresh(nextTier) {
    const nextNumber = deal(nextTier);
    retryTier = null;
    if (nextNumber !== null) {
      load(nextTier, nextNumber);
      return;
    }

    emptyBoard();
    const request = run;
    refreshButtons();
    say('Finding a fresh board…');
    $('worth').textContent = '';
    const newWorker = worker === null;
    const id = ++generationId;
    const onError = () => {
      worker?.terminate();
      worker = null;
      if (run !== request) return;
      retryTier = nextTier;
      say('Could not load a fresh board. Try again.');
    };
    try {
      worker ??= new Worker(new URL('./variants-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        if (data.id === id && run === request) load(nextTier, null, data.variant);
      };
      worker.onerror = onError;
      worker.postMessage({ id, tier: nextTier, dealt: save.variants, library: newWorker ? LEVELS : null });
    } catch {
      onError();
    }
  }

  function reset() {
    run++;
    drag = null;
    stopMover();
    keyPiece = null;
    state = copy(level.start);
    history = [];
    usedHint = false;
    phase = 'playing';
    clearHint();
    board.classList.remove('cheer');
    ballEl.classList.remove('sunk', 'held', 'rolling');
    blockEls.forEach(b => b.classList.remove('held', 'rolling'));
    say('Move the blocks to clear a path, then drag the ball into the hole.');
    draw();
  }

  function showProgress() {
    const marks = Object.values(save.solved[tier]);
    const best = marks.filter(m => m === 2).length;
    if (number === null) {
      $('progress').textContent = TIER_NAMES[tier] + ' generated board' +
        (save.variantsSolved ? ' · ' + plural(save.variantsSolved, 'generated board') + ' solved' : '');
      return;
    }
    $('progress').textContent = `${TIER_NAMES[tier]} puzzle ${number + 1} of ${LEVELS[tier].length}.` +
      (marks.length ? ` You've solved ${marks.length}, ${best} on target.` : '');
  }

  const nextPuzzle = () => {
    if (test) loadTestPuzzle();
    else loadFresh(tier);
  };

  /* ---------- Making moves ---------- */

  /** Record a move. Arrow-key steps of one piece join up into a single move. */
  function commit(next, piece, byKey) {
    if (byKey && keyPiece === piece && history.length) {
      if (same(next, history[history.length - 1])) { history.pop(); keyPiece = null; }
    } else if (!same(next, state)) {
      history.push(state);
      keyPiece = byKey ? piece : null;
    }
    const changed = !same(next, state);
    state = next;
    if (changed) clearHint();
    draw();
  }

  function finish() {
    const moves = history.length;
    phase = 'solved';
    ballEl.classList.add('sunk');
    const onTarget = moves === target;
    if (test) {
      const seconds = (Date.now() - test.puzzleStart) / 1000;
      const points = pointsFor(tier, seconds);
      test.results.push({ tier, moves, target, seconds, points });
      test.progress = recordLevelAttempt(test.progress, true);
      updateTestCount();
      refreshButtons();
      const mine = run;
      setTimeout(() => { if (test && run === mine) nextPuzzle(); }, 650);
      return;
    }
    if (practiceSession) {
      practiceSession.solved++;
      if (onTarget) practiceSession.onTarget++;
      practiceSession.totalMoves += moves;
      practiceSession.totalTarget += target;
    }
    const mark = onTarget && !usedHint ? 2 : 1;
    if (number !== null) save.solved[tier][number] = Math.max(save.solved[tier][number] || 0, mark);
    else if (!solvedVariant) save.variantsSolved++;
    solvedVariant = true;
    store();
    showProgress();
    refreshButtons();
    const mine = run;
    setTimeout(() => { if (practiceSession && run === mine) nextPuzzle(); }, 650);
  }

  const wait = ms => new Promise(done => setTimeout(done, ms));

  function pathBetween(reach, to) {
    const path = [];
    for (let c = to; reach.from[c] !== c; c = reach.from[c]) path.push(c);
    return path.reverse();
  }

  function stopMover() {
    if (mover) mover.stop();
    mover = null;
  }

  /** Glides a 2D piece along a list of neighbouring cells. Calls back on each cell. */
  function makeMover(node, startCell, onCell) {
    let x = colOf(startCell);
    let y = rowOf(startCell);
    let last = 0;
    let frame = 0;
    const self = { cell: startCell, queue: [], stopped: false };
    const tick = now => {
      frame = 0;
      if (self.stopped) return;
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
      last = now;
      let budget = Math.max(16, self.queue.length * 12) * dt;
      while (self.queue.length && budget > 0) {
        const c = self.queue[0];
        const dx = colOf(c) - x;
        const dy = rowOf(c) - y;
        const gap = Math.abs(dx) + Math.abs(dy);
        if (gap > budget) {
          x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
          y += Math.sign(dy) * Math.min(Math.abs(dy), budget);
          budget = 0;
        } else {
          x = colOf(c);
          y = rowOf(c);
          budget -= gap;
          self.queue.shift();
          self.cell = c;
          place(node, x, y);
          onCell(c);
          if (self.stopped) return;
        }
      }
      place(node, x, y);
      if (self.queue.length) frame = requestAnimationFrame(tick);
      else last = 0;
    };
    self.go = () => { if (!frame && self.queue.length) frame = requestAnimationFrame(tick); };
    self.stop = () => { self.stopped = true; cancelAnimationFrame(frame); };
    return self;
  }

  /* ---------- Dragging ---------- */

  board.addEventListener('pointerdown', e => {
    const node = e.target.closest('[data-piece]');
    if (!node || phase !== 'playing' || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    node.focus({ preventScroll: true });
    keyPiece = null;
    const box = board.getBoundingClientRect();
    const cell = box.width / N;
    const piece = node.dataset.piece === 'ball' ? 'ball' : Number(node.dataset.piece);
    drag = { id: e.pointerId, node, piece, box, cell, x: e.clientX, y: e.clientY };
    if (piece === 'ball') {
      drag.reach = Engine.ballReach(level, state);
      drag.offX = 0.5;
      drag.offY = 0.5;
      mover = makeMover(ballEl, state.ball, c => {
        if (c === level.goal) { mover.queue = []; if (drag) drop(); else settleMover('ball'); }
        else if (!drag && !mover.queue.length) settleMover('ball');
      });
    } else {
      drag.reach = Engine.blockReach(level, state, piece);
      const startCell = state.pos[piece];
      drag.offX = (e.clientX - box.left) / cell - colOf(startCell);
      drag.offY = (e.clientY - box.top) / cell - rowOf(startCell);
      mover = makeMover(blockEls[piece], startCell, () => {
        if (!drag && !mover.queue.length) settleMover(piece);
      });
    }
    node.classList.add('held');
    try { node.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
  });

  board.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    steerFree(e);
  });

  /** Send a 2D piece (ball or block) after the pointer, through valid cells only. */
  function steerFree(e) {
    const px = (e.clientX - drag.box.left) / drag.cell - drag.offX;
    const py = (e.clientY - drag.box.top) / drag.cell - drag.offY;
    const { reach } = drag;
    const open = c => reach.from[c] !== -1;
    const b = drag.piece === 'ball' ? null : level.blocks[drag.piece];
    const maxRow = !b || b.axis === 'h' ? N - 1 : N - b.len;
    const maxCol = !b || b.axis === 'v' ? N - 1 : N - b.len;
    const col = Math.round(px);
    const row = Math.round(py);
    const over = col >= 0 && col <= maxCol && row >= 0 && row <= maxRow ? row * N + col : -1;

    const canReachPointer = over !== -1 && open(over);
    drag.node.classList.toggle('blocked', !canReachPointer);
    if (canReachPointer) {
      // Keep the cell already being entered, then take the shortest way from there
      const entering = mover.queue.length ? mover.queue[0] : mover.cell;
      mover.queue = (mover.queue.length ? [entering] : []).concat(shortest(entering, over, open));
    } else {
      // Pointer is over an obstacle or off the board: follow along the edge
      const gap = c => Math.hypot(colOf(c) - px, rowOf(c) - py);
      let end = mover.queue.length ? mover.queue[mover.queue.length - 1] : mover.cell;
      for (;;) {
        const better = NEIGHBOURS[end].filter(c => open(c) && gap(c) < gap(end) - 0.15)
          .sort((a, b) => gap(a) - gap(b))[0];
        if (better === undefined) break;
        mover.queue.push(better);
        end = better;
      }
    }
    mover.go();
  }

  function shortest(from, to, open) {
    const back = new Map([[from, from]]);
    const queue = [from];
    for (const c of queue) {
      if (c === to) break;
      for (const n of NEIGHBOURS[c]) if (open(n) && !back.has(n)) { back.set(n, c); queue.push(n); }
    }
    const path = [];
    for (let c = to; c !== from; c = back.get(c)) path.push(c);
    return path.reverse();
  }

  /** Let go of whatever is held and settle it on the grid. */
  function drop(cancelled) {
    if (!drag) return;
    const { node, piece } = drag;
    drag = null;
    node.classList.remove('held', 'blocked');
    if (cancelled) { stopMover(); draw(); return; }
    if (!mover.queue.length) { settleMover(piece); return; }
    // Let go mid-move: the piece carries on along its path, then settles
    phase = 'busy';
    node.classList.add('rolling');
  }

  function settleMover(piece) {
    const next = copy(state);
    if (piece === 'ball') next.ball = mover.cell;
    else next.pos[piece] = mover.cell;
    stopMover();
    (piece === 'ball' ? ballEl : blockEls[piece]).classList.remove('rolling');
    phase = 'playing';
    commit(next, piece, false);
    if (piece === 'ball' && state.ball === level.goal) finish();
  }

  board.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) drop(); });
  board.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) drop(true); });
  board.addEventListener('lostpointercapture', e => { if (drag && e.pointerId === drag.id) drop(true); });

  /* ---------- Keyboard ---------- */

  // Focus outlines on pieces show only while the keyboard is in use
  addEventListener('keydown', () => document.body.classList.add('keys'), true);
  addEventListener('pointerdown', () => document.body.classList.remove('keys'), true);

  const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  board.addEventListener('keydown', e => {
    const step = ARROWS[e.key];
    const node = e.target.closest('[data-piece]');
    if (!step || !node) return;
    e.preventDefault();
    if (phase !== 'playing' || drag) return;
    const [dr, dc] = step;
    const next = copy(state);
    if (node === ballEl) {
      const r = rowOf(state.ball) + dr;
      const c = colOf(state.ball) + dc;
      if (r < 0 || r >= N || c < 0 || c >= N) return;
      if (Engine.occupancy(level, state)[r * N + c] !== EMPTY) return;
      next.ball = r * N + c;
      commit(next, 'ball', true);
      if (state.ball === level.goal) finish();
    } else {
      const i = Number(node.dataset.piece);
      const b = level.blocks[i];
      const step = b.axis === 'h' ? 1 : N;
      const maxRow = b.axis === 'h' ? N - 1 : N - b.len;
      const maxCol = b.axis === 'h' ? N - b.len : N - 1;
      const r = rowOf(state.pos[i]) + dr;
      const c = colOf(state.pos[i]) + dc;
      if (r < 0 || r > maxRow || c < 0 || c > maxCol) return;
      const grid = Engine.occupancy(level, state);
      const p = r * N + c;
      for (let k = 0; k < b.len; k++) {
        const cell = p + k * step;
        if (cell === level.goal) return;
        const v = grid[cell];
        if (v !== EMPTY && v !== i) return;
      }
      next.pos[i] = p;
      commit(next, i, true);
    }
  });
  board.addEventListener('focusin', e => {
    const id = e.target.dataset.piece;
    if (keyPiece !== null && id !== String(keyPiece)) keyPiece = null;
  });

  /* ---------- Buttons ---------- */

  $('undo').addEventListener('click', () => {
    if (phase !== 'playing' || !history.length || drag) return;
    state = history.pop();
    keyPiece = null;
    clearHint();
    draw();
  });

  $('restart').addEventListener('click', () => { if (phase === 'playing') { const hinted = usedHint; reset(); usedHint = hinted; } });
  $('again').addEventListener('click', reset);
  $('next').addEventListener('click', nextPuzzle);

  $('hint').addEventListener('click', () => {
    if (phase !== 'playing' || drag) return;
    const plan = Engine.solve(level, state);
    if (!plan || !plan.length) return;
    usedHint = true;
    keyPiece = null;
    clearHint();
    const { piece, to } = plan[0];
    const isBall = piece === 'ball';
    const ghost = el('ghost' + (isBall ? ' round' : ''));
    if (isBall) placeCell(ghost, to);
    else {
      const b = level.blocks[piece];
      ghost.style.setProperty('--w', b.axis === 'h' ? b.len : 1);
      ghost.style.setProperty('--h', b.axis === 'v' ? b.len : 1);
      placeCell(ghost, Engine.blockCell(b, to));
    }
    board.append(ghost);
    (isBall ? ballEl : blockEls[piece]).classList.add('hinted');
    const what = isBall ? 'Roll the ball'
      : `Move the ${level.blocks[piece].axis === 'h' ? 'yellow' : 'blue'} block`;
    say(isBall && to === level.goal
      ? 'The way is clear. Roll the ball into the hole.'
      : `${what} to the dashed outline. From here it takes ${plan.length} moves.`);
  });

  $('solution').addEventListener('click', showSolution);
  $('prove').addEventListener('click', showSolution);

  async function showSolution() {
    if (phase === 'showing') { reset(); return; }
    if ((phase !== 'playing' && phase !== 'solved') || drag) return;
    reset();
    phase = 'showing';
    const mine = run;
    const plan = Engine.solve(level, state);
    refreshButtons();
    say(`Here is one way to do it in ${target}.`);
    await wait(500);
    for (const { piece, to } of plan) {
      if (run !== mine) return;
      const next = copy(state);
      if (piece === 'ball') {
        const path = pathBetween(Engine.ballReach(level, state), to);
        next.ball = to;
        await stepAlong(ballEl, path);
        if (run !== mine) return;
      } else {
        const path = pathBetween(Engine.blockReach(level, state, piece), to);
        next.pos[piece] = to;
        await stepAlong(blockEls[piece], path);
        if (run !== mine) return;
      }
      commit(next, piece, false);
      if (to === level.goal && piece === 'ball') break;
      await wait(650);
    }
    if (run !== mine) return;
    phase = 'solved';
    ballEl.classList.add('sunk');
    say(`That's the solution in ${target} moves. Now try it yourself.`);
    refreshButtons();
    $('again').focus({ preventScroll: true });
  }

  /** Step a 2D piece along a path on its own, square by square. */
  async function stepAlong(node, path) {
    const mine = run;
    if (calm.matches) return;
    for (const c of path) {
      placeCell(node, c);
      await wait(130);
      if (run !== mine) return;
    }
  }

  $('tiers').addEventListener('click', e => {
    const pick = e.target.dataset.tier;
    if (!pick || pick === tier) return;
    loadFresh(pick);
  });

  $('help-open').addEventListener('click', () => $('help').showModal());
  $('help').addEventListener('click', e => { if (e.target === $('help')) $('help').close(); });

  /* ---------- Six-minute test ---------- */

  const setView = view => { document.body.dataset.view = view; };

  function setMode(testMode) {
    $('mode-practice').setAttribute('aria-pressed', String(!testMode));
    $('mode-test').setAttribute('aria-pressed', String(testMode));
  }

  function emptyBoard() {
    run++;
    drag = null;
    stopMover();
    phase = 'idle';
    board.replaceChildren();
  }

  let practiceSession = null;

  function renderTimerBar(remainingMs, totalMs, warnSec, critSec) {
    const left = Math.max(0, Math.ceil(remainingMs / 1000));
    const pct = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
    const formatted = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const fill = $('timer-fill');
    if (fill) fill.style.width = `${pct.toFixed(2)}%`;
    const track = $('timer-track');
    if (track) {
      track.setAttribute('aria-valuenow', String(Math.round(pct)));
      track.setAttribute('aria-valuetext', formatted);
    }
    const wrap = $('timer-bar-wrap');
    if (wrap) {
      wrap.classList.toggle('is-warning', left <= warnSec && left > critSec);
      wrap.classList.toggle('is-critical', left <= critSec);
    }
    return { left, formatted };
  }

  function stopPracticeTimer() {
    if (!practiceSession) return;
    clearInterval(practiceSession.timer);
    practiceSession = null;
  }

  function tickPracticeClock() {
    if (!practiceSession) return;
    const remainingMs = Math.max(0, practiceSession.ends - Date.now());
    const { left } = renderTimerBar(remainingMs, PRACTICE_SECONDS * 1000, 15, 8);
    if (left === 0) endPractice();
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.round(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }

  function setResultStats(items) {
    items.forEach(([val, lbl], idx) => {
      const n = idx + 1;
      $('stat-val-' + n).textContent = String(val);
      $('stat-lbl-' + n).textContent = lbl;
    });
  }

  function endPractice() {
    if (!practiceSession) return;
    const { solved, startedAt } = practiceSession;
    const elapsedMs = Math.min(PRACTICE_SECONDS * 1000, Math.max(0, Date.now() - startedAt));
    stopPracticeTimer();
    exitGameFullscreen();
    emptyBoard();
    const accuracy = solved > 0 ? 100 : 0;
    $('result-pill').classList.remove('is-locked');
    $('result-pill').textContent = '1-Minute Practice Complete';
    $('result-title').textContent = 'Practice Summary';
    $('result-note').textContent = `You answered ${plural(solved, 'question')} in 1 minute.`;
    setResultStats([
      [solved, 'Total Questions Answered'],
      [solved, 'Correct'],
      [0, 'Incorrect'],
      [formatDuration(elapsedMs), 'Time Taken'],
      [`${accuracy}%`, 'Accuracy'],
    ]);
    $('result-scroll').hidden = true;
    $('result-table').hidden = true;
    nextChallengeLevel = 1;
    $('test-again').textContent = 'Start challenge';
    setView('over');
  }

  function openPractice(link = null) {
    test = null;
    stopPracticeTimer();
    const now = Date.now();
    practiceSession = {
      startedAt: now,
      ends: now + PRACTICE_SECONDS * 1000,
      solved: 0,
      onTarget: 0,
      totalMoves: 0,
      totalTarget: 0,
      timer: null,
    };
    practiceSession.timer = setInterval(tickPracticeClock, 200);
    setMode(false);
    setView('practice');
    tickPracticeClock();
    if (link) load(...link, null, true);
    else loadFresh(save.tier);
  }

  function openSetup() {
    stopPracticeTimer();
    exitGameFullscreen();
    emptyBoard();
    setMode(true);
    setView('ready');
  }

  $('mode-practice').addEventListener('click', () => {
    if (test || document.body.dataset.view === 'practice') return;
    void enterGameFullscreen();
    openPractice();
  });
  $('mode-test').addEventListener('click', () => { if (!test) openSetup(); });
  $('practice-start').addEventListener('click', () => {
    void enterGameFullscreen();
    openPractice();
  });
  $('exit-fullscreen').addEventListener('click', exitGameFullscreen);

  function startTest(targetLevel = 1) {
    const lvl = typeof targetLevel === 'number' ? Math.max(1, Math.min(3, targetLevel)) : 1;
    stopPracticeTimer();
    void enterGameFullscreen();
    const now = Date.now();
    test = { level: lvl, results: [], progress: newLevelProgress(), puzzleStart: 0, startedAt: now, ends: now + TEST_SECONDS * 1000 };
    test.timer = setInterval(tickClock, 200);
    setView('test');
    updateTestCount();
    loadTestPuzzle();
    tickClock();
  }
  $('test-start').addEventListener('click', () => startTest(1));
  $('test-again').addEventListener('click', () => startTest(nextChallengeLevel));
  $('test-end').addEventListener('click', () => endTest(false));

  function loadTestPuzzle() {
    const tiers = TEST_TIERS[test.level - 1];
    const t = tiers[test.results.length % tiers.length];
    $('test-level').textContent = `${LEVEL_LABELS[test.level - 1]} Level`;
    loadFresh(t);
  }

  function pointsFor(t, seconds) {
    const { points, bonusSeconds } = SCORING[t];
    return points + Math.round(points * Math.max(0, 1 - seconds / bonusSeconds));
  }
  const totalPoints = results => results.reduce((sum, r) => sum + r.points, 0);

  function showWorth() {
    const now = pointsFor(tier, (Date.now() - test.puzzleStart) / 1000);
    $('worth').textContent = `Solve it now for ${now} points.`;
  }

  function updateTestCount() {
    $('test-count').textContent = `${test.results.length} solved`;
    $('points').textContent = totalPoints(test.results);
  }

  function tickClock() {
    if (!test) return;
    const remainingMs = Math.max(0, test.ends - Date.now());
    const { left, formatted } = renderTimerBar(remainingMs, TEST_SECONDS * 1000, 30, 15);
    $('clock').textContent = formatted;
    $('clock').parentElement.classList.toggle('low', left <= 15);
    if (phase === 'playing' || phase === 'busy') showWorth();
    if (left === 0) endTest(true);
  }

  function endTest(timeUp) {
    if (!test) return;
    exitGameFullscreen();
    clearInterval(test.timer);
    const { level: finishedLevel, results, startedAt } = test;
    const elapsedMs = Math.min(TEST_SECONDS * 1000, Math.max(0, Date.now() - startedAt));
    test = null;
    emptyBoard();
    const levelName = LEVEL_LABELS[finishedLevel - 1];
    const nextLevelName = LEVEL_LABELS[finishedLevel] || null;
    const accuracy = results.length > 0 ? 100 : 0;
    const unlockedNext = Boolean(nextLevelName) && results.length > 0 && accuracy >= 75;
    const pill = $('result-pill');
    pill.classList.toggle('is-locked', Boolean(nextLevelName) && !unlockedNext);
    pill.textContent = unlockedNext
      ? `${levelName} Level Passed (≥75%)`
      : `${levelName} Level Complete`;
    $('result-title').textContent = `${levelName} Level Summary`;
    $('result-note').textContent =
      nextLevelName && !unlockedNext
        ? `Score 75% or higher to unlock ${nextLevelName} level.`
        : `You answered ${plural(results.length, 'question')} in ${formatDuration(elapsedMs)}.`;
    setResultStats([
      [results.length, 'Total Questions Answered'],
      [results.length, 'Correct'],
      [0, 'Incorrect'],
      [formatDuration(elapsedMs), 'Time Taken'],
      [`${accuracy}%`, 'Accuracy'],
    ]);
    $('result-scroll').hidden = !results.length;
    $('result-table').hidden = !results.length;
    const rows = results.map((r, i) => {
      const tr = document.createElement('tr');
      for (const text of [`${i + 1}. ${TIER_NAMES[r.tier]}`, r.moves, r.target, `${Math.round(r.seconds)}s`, r.points]) {
        const td = document.createElement('td');
        td.textContent = text;
        tr.append(td);
      }
      return tr;
    });
    $('result-table').tBodies[0].replaceChildren(...rows);
    if (unlockedNext) {
      nextChallengeLevel = finishedLevel + 1;
      $('test-again').textContent = `Continue to ${nextLevelName}`;
    } else if (nextLevelName) {
      nextChallengeLevel = finishedLevel;
      $('test-again').textContent = `Retry ${levelName}`;
    } else {
      nextChallengeLevel = 1;
      $('test-again').textContent = 'Play Again';
    }
    setView('over');
  }

  /* ---------- Start ---------- */

  /** Links such as #hard-34 open that exact puzzle, handy for a whole class. */
  function fromLink() {
    const m = /^#(easy|medium|hard|expert)-(\d+)$/.exec(location.hash);
    if (!m) return null;
    const i = Number(m[2]) - 1;
    return i >= 0 && i < LEVELS[m[1]].length ? [m[1], i] : null;
  }
  addEventListener('hashchange', () => {
    const link = fromLink();
    if (link && !test) openPractice(link);
  });

  const link = fromLink();
  if (link) openPractice(link);
  else openSetup();
})();
