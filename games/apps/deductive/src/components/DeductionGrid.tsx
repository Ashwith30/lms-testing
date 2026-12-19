import { Puzzle, SYMBOL_META } from '../engine/types';
import { GeometricSymbol } from './GeometricSymbol';

interface DeductionGridProps {
  puzzle: Puzzle;
  revealedSymbolIndex?: number | null;
  revealStatus?: 'correct' | 'incorrect' | null;
  compact?: boolean;
}

export function DeductionGrid({
  puzzle,
  revealedSymbolIndex = null,
  revealStatus = null,
  compact = false,
}: DeductionGridProps) {
  const n = puzzle.gridSize;
  const colsTemplate = `repeat(${n}, minmax(0, 1fr))`;

  return (
    <div
      className="grid-frame"
      style={compact ? { maxWidth: '320px' } : undefined}
      role="grid"
      aria-label={`${n} by ${n} deductive symbol grid. Target cell is Row ${puzzle.target.row + 1}, Column ${puzzle.target.col + 1}.`}
    >
      <div
        className="grid-col-headers"
        style={{ gridTemplateColumns: colsTemplate }}
        aria-hidden="true"
      >
        {Array.from({ length: n }, (_, c) => (
          <div key={c} className="grid-coord">
            C{c + 1}
          </div>
        ))}
      </div>

      <div className="grid-body-row">
        <div
          className="grid-row-label"
          style={{
            display: 'grid',
            gridTemplateRows: `repeat(${n}, minmax(0, 1fr))`,
            gap: '6px',
            paddingTop: '8px',
            paddingBottom: '8px',
          }}
          aria-hidden="true"
        >
          {Array.from({ length: n }, (_, r) => (
            <div key={r} className="grid-coord">
              R{r + 1}
            </div>
          ))}
        </div>

        <div
          className="grid-board"
          style={{ gridTemplateColumns: colsTemplate }}
        >
          {puzzle.grid.map((row, r) =>
            row.map((cell, c) => {
              const isTarget =
                r === puzzle.target.row && c === puzzle.target.col;

              if (isTarget) {
                const statusClass =
                  revealStatus === 'correct'
                    ? 'target-correct'
                    : revealStatus === 'incorrect'
                      ? 'target-incorrect'
                      : 'target';

                return (
                  <div
                    key={`${r}-${c}`}
                    role="gridcell"
                    aria-label={`Row ${r + 1} Column ${c + 1}, target cell${
                      revealedSymbolIndex !== null
                        ? `, answer ${SYMBOL_META[puzzle.symbols[revealedSymbolIndex]].name}`
                        : ', missing symbol'
                    }`}
                    className={`grid-cell ${statusClass}`}
                  >
                    {revealedSymbolIndex !== null ? (
                      <GeometricSymbol
                        symbol={puzzle.symbols[revealedSymbolIndex]}
                        decorative
                      />
                    ) : (
                      <span className="target-question" aria-hidden="true">
                        ?
                      </span>
                    )}
                  </div>
                );
              }

              if (cell === null) {
                return (
                  <div
                    key={`${r}-${c}`}
                    role="gridcell"
                    aria-label={`Row ${r + 1} Column ${c + 1}, empty`}
                    className="grid-cell empty"
                  />
                );
              }

              const symId = puzzle.symbols[cell];
              return (
                <div
                  key={`${r}-${c}`}
                  role="gridcell"
                  aria-label={`Row ${r + 1} Column ${c + 1}, ${SYMBOL_META[symId].name}`}
                  className="grid-cell"
                >
                  <GeometricSymbol symbol={symId} decorative />
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
