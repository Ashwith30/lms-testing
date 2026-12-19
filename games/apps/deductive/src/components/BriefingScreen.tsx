const artwork = new URL('../../../../shared/art/deductive.svg', import.meta.url).href;

interface BriefingScreenProps {
  onStartAssessment: () => void;
  onStartPractice: () => void;
}

export function BriefingScreen({
  onStartAssessment,
  onStartPractice,
}: BriefingScreenProps) {
  return (
    <section className="arcade-start deductive-start" aria-labelledby="briefing-title">
      <div className="arcade-start-copy">
        <h1 id="briefing-title">Deductive Challenge</h1>
        <div className="arcade-how">
          <h2>How to play</h2>
          <ul>
            <li>Each row and column contains every active symbol once—determine which symbol fits the <strong>?</strong> cell.</li>
            <li>Select your answer by clicking a symbol tile.</li>
            <li>Begin with <strong>Practice</strong> to familiarize yourself with the controls before starting the assessment.</li>
            <li>Your <strong>final score</strong> and performance summary will be declared at the end of the session.</li>
          </ul>
        </div>
        <div className="arcade-session-actions">
          <button type="button" className="arcade-practice" onClick={onStartPractice}>Practice</button>
          <button type="button" className="arcade-challenge" onClick={onStartAssessment}>Start challenge</button>
        </div>
      </div>
      <div className="arcade-illustration" aria-hidden="true">
        <img src={artwork} alt="" width="480" height="300" fetchPriority="high" />
      </div>
    </section>
  );
}

