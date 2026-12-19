export const FULLSCREEN_SOURCE = 'cognitive-arcade-fullscreen';

let requestNumber = 0;
let inPlay = false;
let waitingForHost = false;
let listening = false;

function setDisplay(mode) {
  const root = document.documentElement;
  if (mode) root.dataset.gameFullscreen = mode;
  else delete root.dataset.gameFullscreen;
}

function exitNative() {
  if (document.fullscreenElement === document.documentElement) {
    document.exitFullscreen().catch(() => {});
  }
}

function notifyHost(active) {
  if (window.parent !== window) {
    window.parent.postMessage(
      { source: FULLSCREEN_SOURCE, type: 'request', active },
      window.location.origin
    );
  }
}

function listen() {
  if (listening) return;
  listening = true;

  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === document.documentElement) {
      if (inPlay) setDisplay('native');
      else exitNative();
    } else if (document.documentElement.dataset.gameFullscreen === 'native') {
      setDisplay(null);
    }
  });

  window.addEventListener('message', ({ source, origin, data }) => {
    if (source !== window.parent || origin !== window.location.origin ||
        data?.source !== FULLSCREEN_SOURCE || data.type !== 'response') return;
    if (inPlay && waitingForHost && data.active === true) setDisplay('viewport');
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || document.documentElement.dataset.gameFullscreen !== 'viewport' ||
        document.querySelector('dialog[open]')) return;
    event.preventDefault();
    event.stopPropagation();
    exitGameFullscreen();
  }, { capture: true });
}

export async function enterGameFullscreen() {
  listen();
  inPlay = true;
  const request = ++requestNumber;
  const root = document.documentElement;
  if (document.fullscreenElement === root || waitingForHost) return;

  try {
    if (document.fullscreenEnabled && root.requestFullscreen) {
      await root.requestFullscreen();
      return;
    }
  } catch {
    // Embedded games can still use the entire browser viewport.
  }

  if (inPlay && request === requestNumber && window.parent !== window) {
    waitingForHost = true;
    notifyHost(true);
  }
}

export function exitGameFullscreen() {
  inPlay = false;
  requestNumber++;
  if (waitingForHost) notifyHost(false);
  waitingForHost = false;
  if (document.fullscreenElement === document.documentElement) exitNative();
  else setDisplay(null);
}
