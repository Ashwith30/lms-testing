import React from 'react';

const COLOR_VARS = [
  'var(--sym-0)',
  'var(--sym-1)',
  'var(--sym-2)',
  'var(--sym-3)',
  'var(--sym-4)',
];

function CellSymbol({ cell }) {
  if (!cell) {
    return <span className="grid-empty-dot" aria-hidden="true" />;
  }

  const strokeColor = COLOR_VARS[cell.color % COLOR_VARS.length];
  const isSolid = cell.fill === 'solid';
  const fillColor = isSolid ? strokeColor : 'none';
  const rot = cell.rotation || 0;
  const pips = cell.pips || 0;

  return (
    <svg
      className="symbol-svg"
      viewBox="0 0 40 40"
      aria-hidden="true"
    >
      <g
        transform={`rotate(${rot} 20 20)`}
        fill={fillColor}
        stroke={strokeColor}
        strokeWidth="2.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {cell.shape === 'circle' && <circle cx="20" cy="20" r="13" />}
        {cell.shape === 'square' && <rect x="7" y="7" width="26" height="26" rx="3" />}
        {cell.shape === 'rounded' && <rect x="7" y="7" width="26" height="26" rx="8" />}
        {cell.shape === 'triangle' && <path d="M20 6L34 32H6Z" />}
        {cell.shape === 'diamond' && <path d="M20 5L35 20L20 35L5 20Z" />}
        {cell.shape === 'cross' && (
          <path d="M16 6h8v10h10v8H24v10h-8V24H6v-8h10V6z" />
        )}
        {cell.shape === 'chevron' && (
          <path d="M20 6L33 24L26 24L26 34L14 34L14 24L7 24Z" />
        )}
      </g>

      {pips > 0 && (
        <g fill={strokeColor}>
          {pips === 1 && <circle cx="20" cy="20" r="2.7" />}
          {pips === 2 && (
            <>
              <circle cx="15.5" cy="20" r="2.4" />
              <circle cx="24.5" cy="20" r="2.4" />
            </>
          )}
          {pips === 3 && (
            <>
              <circle cx="20" cy="14.5" r="2.1" />
              <circle cx="15" cy="23.5" r="2.1" />
              <circle cx="25" cy="23.5" r="2.1" />
            </>
          )}
        </g>
      )}
    </svg>
  );
}

export default function SymbolGrid({
  grid,
  highlights = [],
  compact = false,
  label,
}) {
  const size = grid.length;
  const highlightSet = new Set(highlights.map(([r, c]) => `${r},${c}`));

  return (
    <div
      className={`symbol-grid size-${size} ${compact ? 'compact' : ''}`}
      role="img"
      aria-label={label || `${size} by ${size} symbol grid`}
    >
      {grid.map((row, r) =>
        row.map((cell, c) => {
          const isHighlighted = highlightSet.has(`${r},${c}`);
          return (
            <div
              key={`${r}-${c}`}
              className={`grid-cell ${isHighlighted ? 'highlighted' : ''}`}
            >
              <CellSymbol cell={cell} />
            </div>
          );
        })
      )}
    </div>
  );
}
