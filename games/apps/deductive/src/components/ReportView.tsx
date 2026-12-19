import { DifficultyLevel, SessionReport } from '../engine/types';

interface ReportViewProps {
  report: SessionReport;
  level: DifficultyLevel;
  onStartLevel: (nextLevel: DifficultyLevel) => void;
}

const LEVEL_ORDER: DifficultyLevel[] = ['easy', 'medium', 'hard'];
const LEVEL_LABELS: Record<DifficultyLevel, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

export function ReportView({
  report,
  level,
  onStartLevel,
}: ReportViewProps) {
  const isPractice = report.mode === 'practice';
  const accuracy = Math.round(report.overallAccuracy);
  const levelIdx = LEVEL_ORDER.indexOf(level);
  const levelName = LEVEL_LABELS[level];
  const nextLevel: DifficultyLevel | null =
    !isPractice && levelIdx >= 0 && levelIdx < LEVEL_ORDER.length - 1
      ? LEVEL_ORDER[levelIdx + 1]
      : null;
  const nextLevelName = nextLevel ? LEVEL_LABELS[nextLevel] : null;
  const unlockedNext = Boolean(nextLevel) && report.totalAttempts > 0 && accuracy >= 75;

  const pillText = isPractice
    ? '1-Minute Practice Complete'
    : unlockedNext
      ? `${levelName} Level Passed (≥75%)`
      : `${levelName} Level Complete`;
  const titleText = isPractice ? 'Practice Summary' : `${levelName} Level Summary`;
  const subText =
    nextLevelName && !unlockedNext
      ? `Score 75% or higher to unlock ${nextLevelName} level.`
      : `You answered ${report.totalAttempts} question${report.totalAttempts === 1 ? '' : 's'} in ${formatDuration(report.durationMs)}.`;
  const ctaText = isPractice
    ? 'Start challenge'
    : unlockedNext && nextLevelName
      ? `Continue to ${nextLevelName}`
      : nextLevelName
        ? `Retry ${levelName}`
        : 'Play Again';
  const targetLevel: DifficultyLevel = isPractice
    ? 'easy'
    : unlockedNext && nextLevel
      ? nextLevel
      : nextLevel
        ? level
        : 'easy';

  return (
    <section
      className="arcade-results-card"
      aria-labelledby="deductive-summary-title"
    >
      <div className="arcade-results-brand">
        <span className="arcade-results-brand-logo" aria-hidden="true" />
        <span className="arcade-results-brand-name">Phonetic</span>
      </div>
      <span className={`arcade-results-pill${nextLevel && !unlockedNext ? ' is-locked' : ''}`}>
        {pillText}
      </span>
      <h1 id="deductive-summary-title" className="arcade-results-title">
        {titleText}
      </h1>
      <p className="arcade-results-sub">{subText}</p>

      <div className="arcade-results-stats">
        <div className="arcade-stat-tile">
          <div className="arcade-stat-val">{report.totalAttempts}</div>
          <div className="arcade-stat-lbl">Total Questions Answered</div>
        </div>
        <div className="arcade-stat-tile">
          <div className="arcade-stat-val">{report.correctCount}</div>
          <div className="arcade-stat-lbl">Correct</div>
        </div>
        <div className="arcade-stat-tile">
          <div className="arcade-stat-val">{report.incorrectCount}</div>
          <div className="arcade-stat-lbl">Incorrect</div>
        </div>
        <div className="arcade-stat-tile">
          <div className="arcade-stat-val">{formatDuration(report.durationMs)}</div>
          <div className="arcade-stat-lbl">Time Taken</div>
        </div>
        <div className="arcade-stat-tile">
          <div className="arcade-stat-val">{accuracy}%</div>
          <div className="arcade-stat-lbl">Accuracy</div>
        </div>
      </div>

      <button
        type="button"
        className="arcade-results-cta"
        onClick={() => onStartLevel(targetLevel)}
      >
        {ctaText}
      </button>
    </section>
  );
}
