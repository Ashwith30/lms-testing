import { useEffect } from 'react';
import { Puzzle, SYMBOL_META } from '../engine/types';
import { coordLabel } from '../engine/solver';
import { DeductionGrid } from './DeductionGrid';
import { GeometricSymbol } from './GeometricSymbol';

interface PuzzleStageProps {
  puzzle: Puzzle;
  onSelectSymbol: (symbolIndex: number) => void;
}

export function PuzzleStage({
  puzzle,
  onSelectSymbol,
}: PuzzleStageProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      const num = Number(event.key);
      if (Number.isInteger(num) && num >= 1 && num <= puzzle.gridSize) {
        event.preventDefault();
        onSelectSymbol(num - 1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [puzzle.gridSize, onSelectSymbol]);

  const targetCoord = coordLabel(puzzle.target.row, puzzle.target.col);

  return (
    <section className="stage-wrapper" aria-label="Puzzle workspace">
      <div className="stage-workspace">
        <div className="puzzle-card">
          <DeductionGrid
            puzzle={puzzle}
            revealedSymbolIndex={null}
            revealStatus={null}
          />

          <div className="answer-section">
            <p className="answer-prompt" id="answer-prompt">
              Select the symbol that belongs in {targetCoord}
            </p>

            <div
              className="answer-dock"
              style={{
                gridTemplateColumns: `repeat(${puzzle.gridSize}, minmax(0, 1fr))`,
              }}
              role="group"
              aria-labelledby="answer-prompt"
            >
              {puzzle.symbols.map((symId, idx) => {
                const meta = SYMBOL_META[symId];
                return (
                  <button
                    key={symId}
                    type="button"
                    className="symbol-option"
                    aria-label={`${meta.name}, shortcut key ${idx + 1}`}
                    onClick={() => onSelectSymbol(idx)}
                  >
                    <span className="keycap-badge tabular" aria-hidden="true">
                      {idx + 1}
                    </span>
                    <span style={{ width: '30px', height: '30px' }}>
                      <GeometricSymbol symbol={symId} decorative />
                    </span>
                    <span className="symbol-option-label">{meta.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
