import artwork from '../../../../shared/art/switch.svg';
import React from 'react';

export default function InstructionsScreen({ bestScore, onPractice, onStart }) {
  return (
    <section className="arcade-start switch-start" aria-labelledby="switch-title">
      <div className="arcade-start-copy">
        <h1 id="switch-title">Switch Challenge</h1>
        <div className="arcade-how">
          <h2>How to play</h2>
          <ul>
            <li>Apply any fixed transformation filters from top to bottom to trace how the input shapes reorder.</li>
            <li>Select the code that produces the target output sequence by clicking on it.</li>
            <li>Begin with <strong>Practice</strong> to familiarize yourself with the controls before starting the assessment.</li>
            <li>Your <strong>final score</strong> and performance summary will be declared at the end of the session.</li>
          </ul>
        </div>
        <div className="arcade-session-actions">
          <button className="arcade-practice" type="button" onClick={onPractice}>Practice</button>
          <button className="arcade-challenge" type="button" onClick={onStart}>Start challenge</button>
        </div>
      </div>
      <div className="arcade-illustration" aria-hidden="true">
        <img src={artwork} alt="" width="480" height="300" fetchPriority="high" />
      </div>
    </section>
  );
}
