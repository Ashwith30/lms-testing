import { FULLSCREEN_SOURCE } from './shared/fullscreen.js';

const GAMES = [
  {
    id: 'motion',
    title: 'Motion Challenge',
    category: 'Spatial planning',
    description: 'Slide the blocks. Make a path. Roll the red ball home.',
    url: './games/motion/index.html',
  },
  {
    id: 'inductive',
    title: 'Inductive Challenge',
    category: 'Pattern finding',
    description: 'Find the hidden rule that connects the grids.',
    url: './games/inductive/index.html',
  },
  {
    id: 'deductive',
    title: 'Deductive Challenge',
    category: 'Symbol logic',
    description: 'Work out which symbol fits.',
    url: './games/deductive/index.html',
  },
  {
    id: 'switch',
    title: 'Switch Challenge',
    category: 'Sequence logic',
    description: 'Pick the code that reorders the shapes.',
    url: './games/switch/index.html',
  },
  {
    id: 'grid',
    title: 'Grid Challenge',
    category: 'Working memory',
    description: 'Remember the dots in order.',
    url: './games/grid-digit/index.html?embed=true&game=grid',
  },
  {
    id: 'digit',
    title: 'Digit Challenge',
    category: 'Mental maths',
    description: 'Make the equation hit its target.',
    url: './games/grid-digit/index.html?embed=true&game=digit',
  },
];
const BASE_TITLE = 'Phonetic';
const GRID_DIGIT_BRIDGE_SOURCE = 'edtech-grid-challenge';
const SESSION_STORAGE_KEY = 'cognitive-arcade-session';

const els = {
  skipLink: document.getElementById('skip-link'),
  announcer: document.getElementById('announcer'),
  loginView: document.getElementById('login-view'),
  loginMain: document.getElementById('login-main'),
  loginForm: document.getElementById('login-form'),
  loginUsername: document.getElementById('login-username'),
  loginPassword: document.getElementById('login-password'),
  togglePassword: document.getElementById('toggle-password'),
  homeView: document.getElementById('home-view'),
  logoutBtn: document.getElementById('logout-btn'),
  playerView: document.getElementById('player-view'),
  mainContent: document.getElementById('main-content'),
  playerMain: document.getElementById('player-main'),
  gameGrid: document.getElementById('game-grid'),
  backBtn: document.getElementById('back-btn'),
  playerTitle: document.getElementById('player-title'),
  gameFrame: document.getElementById('game-frame'),
};

function readSession() {
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.username === 'string' && parsed.username.trim()) {
      return parsed.username.trim();
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return null;
}

function writeSession(username) {
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ username }));
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
}

function clearSession() {
  try {
    window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
}

let activeGameId = null;
let currentUser = readSession();

function findGame(id) {
  return GAMES.find((game) => game.id === id) || null;
}

function announce(message) {
  if (!els.announcer) return;
  els.announcer.textContent = '';
  window.requestAnimationFrame(() => {
    els.announcer.textContent = message;
  });
}

function renderCards() {
  const fragment = document.createDocumentFragment();

  for (const game of GAMES) {
    const cabinet = document.createElement('article');
    cabinet.className = 'cabinet cabinet--' + game.id;

    const art = document.createElement('div');
    art.className = 'cabinet-art';
    const preview = document.createElement('img');
    preview.src = './shared/art/' + game.id + '.svg';
    preview.alt = '';
    preview.decoding = 'async';
    art.append(preview);

    const info = document.createElement('div');
    info.className = 'cabinet-info';
    const category = document.createElement('p');
    category.className = 'cabinet-type';
    category.textContent = game.category;
    const title = document.createElement('h3');
    title.textContent = game.title;
    const description = document.createElement('p');
    description.className = 'cabinet-description';
    description.textContent = game.description;
    info.append(category, title, description);

    const button = document.createElement('button');
    button.className = 'cabinet-play';
    button.type = 'button';
    button.dataset.play = game.id;
    button.setAttribute('aria-label', 'Play ' + game.title);

    const arrow = document.createElement('span');
    arrow.className = 'launch-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>');
    button.append(arrow);

    cabinet.append(art, info, button);
    fragment.append(cabinet);
  }

  els.gameGrid.replaceChildren(fragment);
}

function resetPasswordMask() {
  if (!els.loginPassword || !els.togglePassword) return;
  els.loginPassword.type = 'password';
  els.togglePassword.setAttribute('aria-pressed', 'false');
  els.togglePassword.setAttribute('aria-label', 'Show password');
  els.togglePassword.textContent = 'Show';
}

function showLogin({ focusField = false, clearHash = false } = {}) {
  activeGameId = null;
  els.playerView.classList.remove('player-shell--immersive');
  els.gameFrame.removeAttribute('src');

  els.homeView.hidden = true;
  els.playerView.hidden = true;
  els.loginView.hidden = false;
  els.skipLink.setAttribute('href', '#login-main');
  document.title = `Sign in | ${BASE_TITLE}`;

  resetPasswordMask();

  if (clearHash && window.location.hash) {
    window.history.pushState(null, '', window.location.pathname + window.location.search);
  }

  if (focusField && els.loginUsername) {
    els.loginUsername.focus();
  }
}

function openGame(id, { updateHash = true, focusPlayer = true } = {}) {
  if (!currentUser) {
    showLogin({ focusField: false, clearHash: false });
    return;
  }

  const game = findGame(id);
  if (!game) {
    showHome({ updateHash, focusHome: false });
    return;
  }

  els.playerView.classList.remove('player-shell--immersive');
  activeGameId = game.id;
  els.loginView.hidden = true;
  els.homeView.hidden = true;
  els.playerView.hidden = false;
  els.skipLink.setAttribute('href', '#player-main');

  els.playerTitle.textContent = game.title;
  els.gameFrame.title = game.title;
  els.gameFrame.src = game.url;

  document.title = `${game.title} | ${BASE_TITLE}`;
  announce(`Loaded ${game.title}`);

  if (updateHash) {
    const targetHash = `#play/${game.id}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }

  if (focusPlayer) {
    els.backBtn.focus();
  }
}

function showHome({ updateHash = true, focusHome = true } = {}) {
  if (!currentUser) {
    showLogin({ focusField: false, clearHash: false });
    return;
  }

  const previousId = activeGameId;
  activeGameId = null;
  els.playerView.classList.remove('player-shell--immersive');

  els.loginView.hidden = true;
  els.playerView.hidden = true;
  els.homeView.hidden = false;
  els.skipLink.setAttribute('href', '#main-content');
  els.gameFrame.removeAttribute('src');

  document.title = BASE_TITLE;
  announce('Returned to Phonetic');

  if (updateHash && window.location.hash) {
    window.history.pushState(null, '', window.location.pathname + window.location.search);
  }

  if (focusHome) {
    const trigger = previousId
      ? els.gameGrid.querySelector(`button[data-play="${previousId}"]`)
      : null;
    if (trigger) {
      trigger.focus();
    } else {
      window.scrollTo(0, 0);
      els.mainContent.focus({ preventScroll: true });
    }
  }
}

function syncFromHash() {
  if (!currentUser) {
    showLogin({ focusField: false, clearHash: false });
    return;
  }

  const match = window.location.hash.match(/^#play\/([a-z0-9-]+)$/i);
  if (match) {
    const game = findGame(match[1]);
    if (game) {
      if (activeGameId !== game.id) {
        openGame(game.id, { updateHash: false, focusPlayer: false });
      }
      return;
    }
  }
  if (activeGameId !== null || !els.playerView.hidden || els.homeView.hidden || !els.loginView.hidden) {
    showHome({ updateHash: false, focusHome: false });
  }
}

function setupLoginValidation() {
  const form = els.loginForm;
  if (!form) return;

  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirtyState = new WeakMap();
  const flagged = new WeakSet();
  const announced = new WeakSet();
  let announceTimer;
  let announcedField;

  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const spokenText = (node) => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
      n.replaceWith(`${n.getAttribute('aria-label')}: `);
    });
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };

  const announceFieldError = (el) => {
    const error = document.getElementById(el.dataset.error);
    if (!error) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    clearTimeout(announceTimer);
    announcedField = el;
    announceTimer = setTimeout(() => {
      announce(label + spokenText(error));
    }, 500);
  };

  const applyUsernameValidity = () => {
    if (!els.loginUsername) return;
    const raw = els.loginUsername.value;
    if (raw.length > 0 && !raw.trim()) {
      els.loginUsername.setCustomValidity('Please enter your username.');
    } else {
      els.loginUsername.setCustomValidity('');
    }
  };

  const syncFieldState = (el, { shouldAnnounce = false, forceCheck = false } = {}) => {
    if (!el.matches?.('input, select, textarea')) return;
    const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
    const invalid = supportsUserInvalid
      ? el.matches(':user-invalid') || (forceCheck && !el.validity.valid)
      : (forceCheck || (state.hasInteracted && state.hasBlurred)) && !el.validity.valid;

    const fieldWrapper = el.closest('.form-field');
    if (fieldWrapper) {
      fieldWrapper.classList.toggle('form-field--invalid', invalid);
    }
    if (!supportsUserInvalid) {
      const showFallbackState = forceCheck || (state.hasInteracted && state.hasBlurred);
      el.classList.toggle('user-invalid-fallback', showFallbackState && !el.validity.valid);
      el.classList.toggle('user-valid-fallback', showFallbackState && el.validity.valid);
    }

    if (invalid) {
      if (shouldAnnounce && !announced.has(el)) {
        announceFieldError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
      }
    }
  };

  const resetAllValidation = () => {
    clearTimeout(announceTimer);
    announcedField = null;
    for (const el of form.elements) {
      if (!el.matches?.('input, select, textarea')) continue;
      dirtyState.delete(el);
      flagged.delete(el);
      announced.delete(el);
      el.setCustomValidity('');
      el.classList.remove('user-invalid-fallback', 'user-valid-fallback');
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      const fieldWrapper = el.closest('.form-field');
      if (fieldWrapper) fieldWrapper.classList.remove('form-field--invalid');
    }
  };

  for (const el of form.elements) {
    if (el.matches?.('input, select, textarea')) {
      syncFieldState(el);
    }
  }

  form.addEventListener(
    'blur',
    (event) => {
      const el = event.target;
      if (!el.matches?.('input, select, textarea')) return;
      if (el === els.loginUsername) applyUsernameValidity();
      const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      state.hasBlurred = true;
      dirtyState.set(el, state);
      syncFieldState(el, { shouldAnnounce: true });
    },
    true
  );

  form.addEventListener('input', (event) => {
    const el = event.target;
    if (!el.matches?.('input, select, textarea')) return;
    if (el === els.loginUsername) {
      els.loginUsername.setCustomValidity('');
    }
    const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
    state.hasInteracted = true;
    dirtyState.set(el, state);
    if (el.getAttribute('aria-invalid') === 'true' || state.hasBlurred) {
      syncFieldState(el);
    }
  });

  form.addEventListener(
    'invalid',
    (event) => {
      const el = event.target;
      dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
      announced.add(el);
      syncFieldState(el, { forceCheck: true });
    },
    true
  );

  form.addEventListener('reset', () => {
    window.setTimeout(resetAllValidation, 0);
  });

  return { applyUsernameValidity, resetAllValidation };
}

renderCards();
const loginValidation = setupLoginValidation();
syncFromHash();

if (els.togglePassword && els.loginPassword) {
  els.togglePassword.addEventListener('click', () => {
    const showing = els.loginPassword.type === 'text';
    els.loginPassword.type = showing ? 'password' : 'text';
    els.togglePassword.setAttribute('aria-pressed', showing ? 'false' : 'true');
    els.togglePassword.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
    els.togglePassword.textContent = showing ? 'Show' : 'Hide';
  });
}

if (els.loginForm) {
  els.loginForm.addEventListener('submit', (event) => {
    event.preventDefault();
    loginValidation?.applyUsernameValidity();
    if (!els.loginForm.checkValidity()) {
      els.loginForm.reportValidity();
      return;
    }

    const username = els.loginUsername.value.trim();
    currentUser = username;
    writeSession(username);

    els.loginPassword.value = '';
    loginValidation?.resetAllValidation();
    resetPasswordMask();
    announce(`Signed in as ${username}.`);

    const match = window.location.hash.match(/^#play\/([a-z0-9-]+)$/i);
    if (match && findGame(match[1])) {
      openGame(match[1], { updateHash: false, focusPlayer: true });
    } else {
      showHome({ updateHash: false, focusHome: true });
    }
  });
}

if (els.logoutBtn) {
  els.logoutBtn.addEventListener('click', () => {
    clearSession();
    currentUser = null;
    els.loginForm?.reset();
    loginValidation?.resetAllValidation();
    showLogin({ focusField: true, clearHash: true });
    announce('Signed out.');
  });
}

els.gameGrid.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-play]');
  if (!btn) return;
  openGame(btn.dataset.play);
});

els.backBtn.addEventListener('click', () => {
  showHome();
});

window.addEventListener('hashchange', syncFromHash);

window.addEventListener('message', (event) => {
  if (!activeGameId || event.origin !== window.location.origin || event.source !== els.gameFrame.contentWindow) return;
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.source === FULLSCREEN_SOURCE && data.type === 'request' && typeof data.active === 'boolean') {
    els.playerView.classList.toggle('player-shell--immersive', data.active);
    event.source.postMessage({ source: FULLSCREEN_SOURCE, type: 'response', active: data.active }, event.origin);
    return;
  }
  if (data.source === GRID_DIGIT_BRIDGE_SOURCE && data.type === 'EXIT_GAME') {
    showHome();
  }
});
