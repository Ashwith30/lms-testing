import React from 'react';

const LEVEL_NAMES = ['Easy', 'Medium', 'Hard'];

function formatTimeTaken(ms) {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export default function ResultsScreen({
  practice = false,
  level = 1,
  solved,
  mistakes,
  elapsedMs = 0,
  onStartLevel,
}) {
  const attempts = solved + mistakes;
  const accuracy = attempts > 0 ? Math.round((solved / attempts) * 100) : 0;
  const levelName = LEVEL_NAMES[level - 1] || 'Easy';
  const nextLevelName = !practice && level < 3 ? LEVEL_NAMES[level] : null;
  const unlockedNext = Boolean(nextLevelName) && attempts > 0 && accuracy >= 75;

  let pillText;
  let titleText;
  let subText;
  let ctaText;
  let targetLevel;

  if (practice) {
    pillText = '1-Minute Practice Complete';
    titleText = 'Practice Summary';
    subText = `You answered ${attempts} question${attempts === 1 ? '' : 's'} in ${formatTimeTaken(elapsedMs)}.`;
    ctaText = 'Start challenge';
    targetLevel = 1;
  } else if (unlockedNext) {
    pillText = `${levelName} Level Passed (≥75%)`;
    titleText = `${levelName} Level Summary`;
    subText = `You answered ${attempts} question${attempts === 1 ? '' : 's'} in ${formatTimeTaken(elapsedMs)}.`;
    ctaText = `Continue to ${nextLevelName}`;
    targetLevel = level + 1;
  } else if (nextLevelName) {
    pillText = `${levelName} Level Complete`;
    titleText = `${levelName} Level Summary`;
    subText = `Score 75% or higher to unlock ${nextLevelName} level.`;
    ctaText = `Retry ${levelName}`;
    targetLevel = level;
  } else {
    pillText = `${levelName} Level Complete`;
    titleText = `${levelName} Level Summary`;
    subText = `You answered ${attempts} question${attempts === 1 ? '' : 's'} in ${formatTimeTaken(elapsedMs)}.`;
    ctaText = 'Play Again';
    targetLevel = 1;
  }

  return (
    <section aria-label="Assessment Results">
      <div className="summary-card">
        <div className="arcade-results-brand">
          <span className="arcade-results-brand-logo" aria-hidden="true" />
          <span className="arcade-results-brand-name">Phonetic</span>
        </div>
        <span className={`summary-pill${nextLevelName && !unlockedNext ? ' is-locked' : ''}`}>
          {pillText}
        </span>
        <h2 className="summary-title">{titleText}</h2>
        <p className="summary-sub">{subText}</p>

        <div className="stats-row">
          <div className="stat-tile">
            <div className="stat-tile-val">{attempts}</div>
            <div className="stat-tile-lbl">Total Questions Answered</div>
          </div>
          <div className="stat-tile">
            <div className="stat-tile-val">{solved}</div>
            <div className="stat-tile-lbl">Correct</div>
          </div>
          <div className="stat-tile">
            <div className="stat-tile-val">{mistakes}</div>
            <div className="stat-tile-lbl">Incorrect</div>
          </div>
          <div className="stat-tile">
            <div className="stat-tile-val">{formatTimeTaken(elapsedMs)}</div>
            <div className="stat-tile-lbl">Time Taken</div>
          </div>
          <div className="stat-tile">
            <div className="stat-tile-val">{accuracy}%</div>
            <div className="stat-tile-lbl">Accuracy</div>
          </div>
        </div>

        <button className="btn-primary" type="button" onClick={() => onStartLevel(targetLevel)}>
          {ctaText}
        </button>
      </div>
    </section>
  );
}
