import { SYMBOL_META, SymbolId } from '../engine/types';

interface GeometricSymbolProps {
  symbol: SymbolId;
  size?: number | string;
  decorative?: boolean;
}

/**
 * Renders one of four solid-filled, high-contrast geometric SVG symbols
 * (circle, square, triangle, plus) with distinct silhouettes.
 */
export function GeometricSymbol({
  symbol,
  size = '100%',
  decorative = false,
}: GeometricSymbolProps) {
  const meta = SYMBOL_META[symbol];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden={decorative ? 'true' : undefined}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : meta.name}
    >
      {symbol === 'circle' && (
        <circle
          cx="24"
          cy="24"
          r="15.5"
          fill={meta.color}
        />
      )}

      {symbol === 'square' && (
        <rect
          x="9.5"
          y="9.5"
          width="29"
          height="29"
          rx="4"
          fill={meta.color}
        />
      )}

      {symbol === 'triangle' && (
        <polygon
          points="24,7.5 40.5,37.5 7.5,37.5"
          fill={meta.color}
          stroke={meta.color}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
      )}

      {symbol === 'plus' && (
        <g fill={meta.color}>
          <rect x="19" y="8" width="10" height="32" rx="3" />
          <rect x="8" y="19" width="32" height="10" rx="3" />
        </g>
      )}
    </svg>
  );
}
