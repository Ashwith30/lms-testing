/**
 * Subtle synthesized Web Audio feedback for tactile cognitive interactions.
 * Fails silently when AudioContext is unavailable or muted.
 */

let ctx = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!ctx) ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function tone(freqStart, freqEnd, durationMs, gainPeak = 0.045, type = 'sine', delayMs = 0) {
  const audio = getCtx();
  if (!audio) return;
  const now = audio.currentTime + delayMs / 1000;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationMs / 1000);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000);

  osc.connect(gain);
  gain.connect(audio.destination);
  osc.start(now);
  osc.stop(now + durationMs / 1000 + 0.02);
}

export function playSelect(slotCount, muted) {
  if (muted) return;
  const pitch = slotCount === 2 ? 620 : 500;
  tone(pitch, pitch * 1.12, 48, 0.04, 'triangle');
}

export function playDeselect(muted) {
  if (muted) return;
  tone(420, 340, 42, 0.03, 'triangle');
}

export function playSuccess(streak, muted) {
  if (muted) return;
  const base = Math.min(680, 480 + streak * 18);
  tone(base, base, 90, 0.045, 'sine', 0);
  tone(base * 1.25, base * 1.25, 130, 0.05, 'sine', 65);
}

export function playPartial(muted) {
  if (muted) return;
  tone(330, 290, 95, 0.035, 'triangle');
}

export function playMiss(muted) {
  if (muted) return;
  tone(210, 150, 130, 0.04, 'triangle');
}
