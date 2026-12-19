import React from 'react';
import { ShapeTray, TopFunnelSvg, BottomFunnelSvg } from './ShapeTray.jsx';

export default function GameScreen({
  question,
  inputLocked,
  selectedOption,
  onSelectOption,
}) {
  if (!question) return null;

  const { stageObj, initialShapes, targetShapes, beforeFilters, afterFilters, options } = question;
  const n = stageObj.shapeCount;
  const optCount = stageObj.optionCount;

  let subtitle;
  if (stageObj.filtersBefore === 0 && stageObj.filtersAfter === 0) {
    subtitle = `Select the ${n}-digit code that transforms the shapes into the output below.`;
  } else if (stageObj.filtersBefore === 1 && stageObj.filtersAfter === 0) {
    subtitle = `Apply the top filter first, then select the ${n}-digit operator code.`;
  } else if (stageObj.filtersBefore === 2 && stageObj.filtersAfter === 0) {
    subtitle = `Apply both top filters in order, then select the ${n}-digit operator code.`;
  } else {
    subtitle = `Apply the top filter, middle operator, and bottom filter in order.`;
  }

  const getOptStateClass = (opt) => {
    if (!selectedOption || selectedOption.letter !== opt.letter) return '';
    return ' selected';
  };

  return (
    <section aria-label="Switch Challenge Question">
      <div className="challenge-heading">
        <h1>Find the correct operator</h1>
        <p>{subtitle}</p>
      </div>

      <div className="challenge-stage-layout">
        <div className="funnel-column">
          <div className="funnel-card">
            <span className="tray-label">Input</span>
            <ShapeTray shapeIds={initialShapes} />
            <TopFunnelSvg count={n} />

            {/* Filters BEFORE SELECT OPERATOR */}
            {beforeFilters.map((code, idx) => (
              <React.Fragment key={`before-${idx}`}>
                <div className="filter-pill-box">{code.join('')}</div>
                <div className="pipe-connector" />
              </React.Fragment>
            ))}

            <span className="select-operator-pill">SELECT OPERATOR</span>

            <div className={`funnel-options-row${optCount === 4 ? ' cols-4' : ''}`}>
              {options.map((opt) => (
                <button
                  key={opt.letter}
                  type="button"
                  disabled={inputLocked}
                  className={`funnel-opt-box${getOptStateClass(opt)}`}
                  onClick={() => onSelectOption(opt)}
                >
                  <span className="opt-tag">{opt.letter}</span>
                  <span className="opt-code">{opt.codeText}</span>
                </button>
              ))}
            </div>

            {/* Filters AFTER SELECT OPERATOR (Between Mode at 30+) */}
            {afterFilters.map((code, idx) => (
              <React.Fragment key={`after-${idx}`}>
                <div className="pipe-connector" />
                <div className="filter-pill-box">{code.join('')}</div>
              </React.Fragment>
            ))}

            <BottomFunnelSvg count={n} />
            <ShapeTray shapeIds={targetShapes} />
            <span className="tray-label">Target output</span>
          </div>
        </div>
      </div>
    </section>
  );
}
