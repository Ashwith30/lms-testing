import React from 'react';

/**
 * Original geometric SVG tokens for the Memorize phase (solid colours).
 * Supports: 'circle' (default) | 'diamond' | 'hexagon' | 'star'
 */
export function MemoryToken({ variant = 'circle', className = '' }) {
  if (variant === 'diamond') {
    return (
      <svg
        viewBox="0 0 48 48"
        className={`memory-token ${className}`}
        aria-hidden="true"
      >
        <rect
          x="10.5"
          y="10.5"
          width="27"
          height="27"
          rx="7"
          transform="rotate(45 24 24)"
          fill="#0976bb"
        />
      </svg>
    );
  }

  if (variant === 'hexagon') {
    return (
      <svg
        viewBox="0 0 48 48"
        className={`memory-token ${className}`}
        aria-hidden="true"
      >
        <path
          d="M24 4 L40 13.5 C41.5 14.4 42.3 16 42.3 17.7 V30.3 C42.3 32 41.5 33.6 40 34.5 L24 44 L8 34.5 C6.5 33.6 5.7 32 5.7 30.3 V17.7 C5.7 16 6.5 14.4 8 13.5 Z"
          fill="#0976bb"
        />
      </svg>
    );
  }

  if (variant === 'star') {
    return (
      <svg
        viewBox="0 0 48 48"
        className={`memory-token ${className}`}
        aria-hidden="true"
      >
        <path
          d="M24 4 C26.2 15.5 32.5 21.8 44 24 C32.5 26.2 26.2 32.5 24 44 C21.8 32.5 15.5 26.2 4 24 C15.5 21.8 21.8 15.5 24 4 Z"
          fill="#0976bb"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 48 48"
      className={`memory-token ${className}`}
      aria-hidden="true"
    >
      <circle cx="24" cy="24" r="18" fill="#0976bb" />
    </svg>
  );
}

/**
 * Doubly symmetric solid-colour geometric tiles for the Symmetry check grid.
 * variant: 1 = diamond (#0976bb), 2 = circle (#0f766e), 3 = square (#4f46e5)
 */
export function SymmetryTile({ variant = 1 }) {
  if (variant === 2) {
    return (
      <svg viewBox="0 0 48 48" className="symmetry-tile-svg" aria-hidden="true">
        <circle cx="24" cy="24" r="16.5" fill="#0f766e" />
      </svg>
    );
  }

  if (variant === 3) {
    return (
      <svg viewBox="0 0 48 48" className="symmetry-tile-svg" aria-hidden="true">
        <rect x="8.5" y="8.5" width="31" height="31" rx="7" fill="#4f46e5" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 48 48" className="symmetry-tile-svg" aria-hidden="true">
      <rect
        x="11"
        y="11"
        width="26"
        height="26"
        rx="5"
        transform="rotate(45 24 24)"
        fill="#0976bb"
      />
    </svg>
  );
}

export function IconArrowLeft() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 12H5" />
      <path d="m12 19-7-7 7-7" />
    </svg>
  );
}

export function IconRefresh() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

export function IconShieldAlert() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </svg>
  );
}

export function IconCheckCircle() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function IconXCircle() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </svg>
  );
}

export function IconTimer() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 1.5" />
      <path d="M9 2h6" />
    </svg>
  );
}

export function IconCode() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="16 18 22 12 16 6" />
      <polyline points="8 6 2 12 8 18" />
    </svg>
  );
}

export function IconPlay() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6 4.75a1.25 1.25 0 0 1 1.9-.1l12.25 7.25a1.25 1.25 0 0 1 0 2.15L7.9 21.3A1.25 1.25 0 0 1 6 20.25V4.75Z" />
    </svg>
  );
}
