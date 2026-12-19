/**
 * Secure cross-document postMessage bridge for embedding Grid Challenge inside
 * an EdTech LMS / assessment portal <iframe>.
 */

export const BRIDGE_SOURCE = 'edtech-grid-challenge';

function extractOriginObject(candidate) {
  try {
    return globalThis.Origin.from(candidate);
  } catch (err) {
    if (typeof MessageEvent !== 'undefined' && candidate instanceof MessageEvent) {
      return globalThis.Origin.from(candidate.origin);
    }
    throw err;
  }
}

/**
 * Validates that a MessageEvent came from the expected origin.
 * Uses the modern Origin API when available and falls back to URL parsing
 * while explicitly rejecting opaque "null" origins.
 */
export function isAllowedOrigin(candidate, expectedOrigin) {
  if (!expectedOrigin) return false;
  if (expectedOrigin === '*') return true;

  try {
    if ('Origin' in globalThis && typeof globalThis.Origin?.from === 'function') {
      const candidateOrigin = extractOriginObject(candidate);
      const trustedOrigin = globalThis.Origin.from(expectedOrigin);
      return candidateOrigin.isSameOrigin(trustedOrigin);
    }

    const originStr =
      typeof candidate === 'string'
        ? candidate
        : candidate instanceof MessageEvent
          ? candidate.origin
          : '';

    if (!originStr || originStr === 'null') return false;

    const candidateUrl = new URL(originStr);
    const trustedUrl = new URL(expectedOrigin);
    return candidateUrl.origin !== 'null' && candidateUrl.origin === trustedUrl.origin;
  } catch {
    return false;
  }
}

/**
 * Emits a structured game lifecycle event to the parent window when embedded.
 */
export function postToParent(type, payload = {}, targetOrigin = '*') {
  if (typeof window === 'undefined' || window.parent === window) {
    return false;
  }

  window.parent.postMessage(
    {
      source: BRIDGE_SOURCE,
      type,
      payload,
      timestamp: Date.now(),
    },
    targetOrigin
  );
  return true;
}

/**
 * Registers a listener for commands sent from the parent LMS window.
 * Returns a cleanup function.
 */
export function listenForParentCommands(allowedOrigin, onCommand) {
  if (typeof window === 'undefined') return () => {};

  const handler = (event) => {
    if (!isAllowedOrigin(event, allowedOrigin)) return;

    const data = event.data;
    if (!data || typeof data !== 'object' || typeof data.type !== 'string') {
      return;
    }

    onCommand(data);
  };

  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}
