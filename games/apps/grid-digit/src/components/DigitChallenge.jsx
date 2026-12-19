import { enterGameFullscreen, exitGameFullscreen } from '../../../../shared/fullscreen.js';
import { openQuestionHistory } from '../../../../shared/question-history.js';
import artwork from '../../../../shared/art/digit.svg';
import { newLevelProgress, recordLevelAttempt } from '../../../../shared/progression.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  generateDigitPuzzle,
  getDigitLevelConfig,
  validateDigitAnswer,
} from '../utils/digitEngine';
import { listenForParentCommands, postToParent } from '../utils/iframeBridge';
import {
  IconTimer,
} from './Shapes';
import './DigitChallenge.css';

const PRACTICE_DURATION_MS = 60 * 1000; // 1-minute ungraded warm-up
const GAME_DURATION_SECONDS = 120; // 2 minutes per level (Easy -> Medium -> Hard)
const GAME_DURATION_MS = GAME_DURATION_SECONDS * 1000;
const LEVEL_LABELS = ['Easy', 'Medium', 'Hard'];
const TEST_CONFIGS = [1, 5, 9];
const KEYPAD_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

function formatOperator(op) {
  return op === '-' ? '−' : op;
}

export default function DigitChallenge({
  isEmbedded = false,
  autoStart = false,
  companyName = 'Capgemini',
  onBack,
  onEvent,
}) {
  // INTRO | PLAYING | PRACTICE_DONE | SUMMARY
  const [phase, setPhase] = useState('INTRO');
  const [sessionKind, setSessionKind] = useState('practice'); // 'practice' | 'main'
  const [level, setLevel] = useState(1);
  const [levelProgress, setLevelProgress] = useState(newLevelProgress);
  const [score, setScore] = useState(0);
  const [sessionMsLeft, setSessionMsLeft] = useState(PRACTICE_DURATION_MS);
  const [questionsSolved, setQuestionsSolved] = useState(0);
  const [questionsAttempted, setQuestionsAttempted] = useState(0);
  const [peakLevel, setPeakLevel] = useState(1);

  const [puzzle, setPuzzle] = useState(null);
  const [slots, setSlots] = useState([]);
  const [activeSlot, setActiveSlot] = useState(0);
  const [announcement, setAnnouncement] = useState('');

  const readySentRef = useRef(false);
  const sessionDeadlineRef = useRef(null);
  const [seenQuestions] = useState(() => openQuestionHistory("digit"));

  const emitGameEvent = useCallback(
    (type, payload = {}) => {
      onEvent?.({ type, payload });
      if (isEmbedded) {
        postToParent(type, payload);
      }
    },
    [isEmbedded, onEvent]
  );

  useEffect(() => {
    if (readySentRef.current) return;
    readySentRef.current = true;
    emitGameEvent('GAME_READY', {
      game: 'digit-challenge',
      company: companyName,
    });
  }, [companyName, emitGameEvent]);

  const startLevel = useCallback(
    (targetLevel, kind) => {
      const config = kind === 'practice' ? targetLevel : TEST_CONFIGS[targetLevel - 1];
      const nextPuzzle = generateDigitPuzzle(config, seenQuestions);
      if (!nextPuzzle) {
        setAnnouncement('No fresh equations are currently available.');
        setPhase(kind === 'practice' ? 'PRACTICE_DONE' : 'SUMMARY');
        return;
      }
      setLevel(targetLevel);
      setPeakLevel((prev) => Math.max(prev, targetLevel));
      setPuzzle(nextPuzzle);
      setSlots(Array(nextPuzzle.blankCount).fill(null));
      setActiveSlot(0);
      setPhase('PLAYING');
      setAnnouncement(
        `Level ${targetLevel}, ${nextPuzzle.difficulty}. Fill ${nextPuzzle.blankCount} blanks to equal ${nextPuzzle.target}.`
      );

      emitGameEvent('PHASE_CHANGE', {
        game: 'digit-challenge',
        phase: 'PLAYING',
        level: targetLevel,
        difficulty: nextPuzzle.difficulty,
        blankCount: nextPuzzle.blankCount,
      });
    },
    [emitGameEvent, seenQuestions]
  );

  const startSession = useCallback(
    (kind = 'practice', targetLevel = 1) => {
      void enterGameFullscreen();
      const lvl = kind === 'practice' ? 1 : Math.max(1, Math.min(3, targetLevel));
      const durationMs = kind === 'practice' ? PRACTICE_DURATION_MS : GAME_DURATION_MS;
      sessionDeadlineRef.current = Date.now() + durationMs;
      setSessionKind(kind);
      setScore(0);
      setSessionMsLeft(durationMs);
      setQuestionsSolved(0);
      setQuestionsAttempted(0);
      setPeakLevel(lvl);
      setLevelProgress(newLevelProgress());
      startLevel(lvl, kind);
    },
    [startLevel]
  );

  const resetToIntro = useCallback(() => {
    sessionDeadlineRef.current = null;
    setSessionKind('practice');
    setPhase('INTRO');
    setLevel(1);
    setLevelProgress(newLevelProgress());
    setScore(0);
    setSessionMsLeft(PRACTICE_DURATION_MS);
    setQuestionsSolved(0);
    setQuestionsAttempted(0);
    setPeakLevel(1);
    setPuzzle(null);
    setSlots([]);
  }, []);

  useEffect(() => {
    if (!(phase === 'PLAYING')) exitGameFullscreen();
  }, [phase]);

  // Global drift-free session countdown (1 min practice or 6 min main)
  useEffect(() => {
    if (phase !== 'PLAYING') return undefined;
    const activeDurationMs = sessionKind === 'practice' ? PRACTICE_DURATION_MS : GAME_DURATION_MS;
    if (!sessionDeadlineRef.current) {
      sessionDeadlineRef.current = Date.now() + activeDurationMs;
    }

    const tick = () => {
      const remaining = Math.max(0, sessionDeadlineRef.current - Date.now());
      setSessionMsLeft(remaining);
      if (remaining === 0) {
        setPhase(sessionKind === 'practice' ? 'PRACTICE_DONE' : 'SUMMARY');
      }
    };

    tick();
    const timerId = window.setInterval(tick, 250);
    return () => window.clearInterval(timerId);
  }, [phase, sessionKind]);

  // Emit GAME_COMPLETE when 6-minute timer ends
  useEffect(() => {
    if (phase !== 'SUMMARY') return;
    emitGameEvent('GAME_COMPLETE', {
      game: 'digit-challenge',
      company: companyName,
      score,
      peakLevel,
      questionsSolved,
      questionsAttempted,
      accuracy:
        questionsAttempted > 0 ? Math.round((questionsSolved / questionsAttempted) * 100) : 0,
    });
  }, [
    companyName,
    emitGameEvent,
    peakLevel,
    phase,
    questionsAttempted,
    questionsSolved,
    score,
  ]);

  useEffect(() => {
    if (!isEmbedded) return undefined;

    return listenForParentCommands('*', (command) => {
      if (command.type === 'RESET_GAME') {
        resetToIntro();
      }
    });
  }, [isEmbedded, resetToIntro]);

  const usedDigits = useMemo(() => new Set(slots.filter((d) => d !== null)), [slots]);

  const handleDigitInput = useCallback(
    (digit) => {
      if (phase !== 'PLAYING' || !puzzle) return;
      if (usedDigits.has(digit)) return;

      const targetIdx =
        slots[activeSlot] === null
          ? activeSlot
          : slots.findIndex((val) => val === null);

      if (targetIdx === -1) return;

      const nextSlots = [...slots];
      nextSlots[targetIdx] = digit;

      // Auto-evaluate as soon as all blanks are filled
      if (nextSlots.every((val) => val !== null)) {
        const result = validateDigitAnswer({
          digits: nextSlots,
          operators: puzzle.operators,
          target: puzzle.target,
        });

        setQuestionsAttempted((prev) => prev + 1);

        let nextLvl = level;
        const pointsEarned = result.isValid ? 15 : 0;
        if (sessionKind === 'practice' && result.isValid) {
          nextLvl = Math.min(level + 1, 3);
        }

        if (result.isValid) {
          setScore((prev) => prev + pointsEarned);
          setQuestionsSolved((prev) => prev + 1);
        }

        emitGameEvent('LEVEL_COMPLETE', {
          game: 'digit-challenge',
          level,
          nextLevel: nextLvl,
          isCorrect: result.isValid,
          pointsEarned,
        });

        startLevel(nextLvl, sessionKind);
        return;
      }

      setSlots(nextSlots);

      // Advance focus marker to the next empty slot
      const nextEmpty = nextSlots.findIndex((val, idx) => idx > targetIdx && val === null);
      if (nextEmpty !== -1) {
        setActiveSlot(nextEmpty);
      } else {
        const firstEmpty = nextSlots.findIndex((val) => val === null);
        setActiveSlot(firstEmpty !== -1 ? firstEmpty : targetIdx);
      }
    },
    [activeSlot, emitGameEvent, level, levelProgress, phase, puzzle, sessionKind, slots, startLevel, usedDigits]
  );

  const handleSlotClick = (idx) => {
    if (phase !== 'PLAYING') return;

    if (slots[idx] !== null) {
      const nextSlots = [...slots];
      nextSlots[idx] = null;
      setSlots(nextSlots);
    }
    setActiveSlot(idx);
  };

  const handleBackspace = useCallback(() => {
    if (phase !== 'PLAYING') return;

    const nextSlots = [...slots];
    if (nextSlots[activeSlot] !== null) {
      nextSlots[activeSlot] = null;
      setSlots(nextSlots);
      return;
    }

    // Clear the rightmost filled slot
    for (let i = nextSlots.length - 1; i >= 0; i -= 1) {
      if (nextSlots[i] !== null) {
        nextSlots[i] = null;
        setSlots(nextSlots);
        setActiveSlot(i);
        return;
      }
    }
  }, [activeSlot, phase, slots]);

  // Keyboard support: 0-9 and Backspace
  useEffect(() => {
    const onKeyDown = (e) => {
      if (phase !== 'PLAYING') return;
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigitInput(Number(e.key));
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleDigitInput, phase]);

  const currentDifficulty = puzzle?.difficulty || getDigitLevelConfig(level).difficulty;
  const activeDurationMs = sessionKind === 'practice' ? PRACTICE_DURATION_MS : GAME_DURATION_MS;
  const sessionPct = Math.max(0, Math.min(100, (sessionMsLeft / activeDurationMs) * 100));
  const timerStateClass = sessionPct <= 10 ? 'is-critical' : sessionPct <= 25 ? 'is-warning' : '';

  return (
    <div className={`dc-shell ${isEmbedded ? 'is-embedded' : ''}`}>
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Main Stage */}
      <main className="dc-stage">
        {phase === 'INTRO' && (
          <section className="arcade-start dc-start" aria-labelledby="dc-intro-title">
            <div className="arcade-start-copy">
              <h2 className="arcade-start-title" id="dc-intro-title">Digit Challenge</h2>
              <div className="arcade-how">
                <h3>How to play</h3>
                <ul>
                  <li>Fill each blank with a unique digit from 0–9 so the equation evaluates strictly left to right (e.g., 2 + 3 × 4 = 20) to match the target.</li>
                  <li>Entering the final digit submits your answer automatically.</li>
                  <li>Begin with <strong>Practice</strong> to familiarize yourself with the controls before starting the assessment.</li>
                  <li>Your <strong>final score</strong> and performance summary will be declared at the end of the session.</li>
                </ul>
              </div>
              <div className="arcade-session-actions">
                <button type="button" className="arcade-practice" onClick={() => startSession("practice")}>Practice</button>
                <button type="button" className="arcade-challenge" onClick={() => startSession("main")}>Start challenge</button>
              </div>
            </div>
            <div className="arcade-illustration" aria-hidden="true">
              <img src={artwork} alt="" width="480" height="300" fetchPriority="high" />
            </div>
          </section>
        )}

        {(phase === 'PRACTICE_DONE' || phase === 'SUMMARY') && (() => {
          const isPractice = phase === 'PRACTICE_DONE';
          const accuracy =
            questionsAttempted > 0
              ? Math.round((questionsSolved / questionsAttempted) * 100)
              : 0;
          const incorrectCount = Math.max(0, questionsAttempted - questionsSolved);
          const totalSec = Math.max(0, Math.round((activeDurationMs - sessionMsLeft) / 1000));
          const timeTaken = `${Math.floor(totalSec / 60)}m ${String(totalSec % 60).padStart(2, '0')}s`;
          const levelName = LEVEL_LABELS[level - 1] || 'Easy';
          const nextLevelName = !isPractice && level < 3 ? LEVEL_LABELS[level] : null;
          const unlockedNext = Boolean(nextLevelName) && questionsAttempted > 0 && accuracy >= 75;

          const pillText = isPractice
            ? '1-Minute Practice Complete'
            : unlockedNext
              ? `${levelName} Level Passed (≥75%)`
              : `${levelName} Level Complete`;
          const titleText = isPractice ? 'Practice Summary' : `${levelName} Level Summary`;
          const subText =
            nextLevelName && !unlockedNext
              ? `Score 75% or higher to unlock ${nextLevelName} level.`
              : `You answered ${questionsAttempted} question${questionsAttempted === 1 ? '' : 's'} in ${timeTaken}.`;
          const ctaText = isPractice
            ? 'Start challenge'
            : unlockedNext
              ? `Continue to ${nextLevelName}`
              : nextLevelName
                ? `Retry ${levelName}`
                : 'Play Again';
          const nextTargetLevel = isPractice ? 1 : unlockedNext ? level + 1 : nextLevelName ? level : 1;

          return (
            <section
              className="arcade-results-card"
              aria-labelledby="digit-summary-title"
            >
              <div className="arcade-results-brand">
                <span className="arcade-results-brand-logo" aria-hidden="true" />
                <span className="arcade-results-brand-name">Phonetic</span>
              </div>
              <span className={`arcade-results-pill${nextLevelName && !unlockedNext ? ' is-locked' : ''}`}>
                {pillText}
              </span>
              <h2 id="digit-summary-title" className="arcade-results-title">
                {titleText}
              </h2>
              <p className="arcade-results-sub">{subText}</p>

              <div className="arcade-results-stats">
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{questionsAttempted}</div>
                  <div className="arcade-stat-lbl">Total Questions Answered</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{questionsSolved}</div>
                  <div className="arcade-stat-lbl">Correct</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{incorrectCount}</div>
                  <div className="arcade-stat-lbl">Incorrect</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{timeTaken}</div>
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
                onClick={() => startSession('main', nextTargetLevel)}
              >
                {ctaText}
              </button>
            </section>
          );
        })()}

        {phase === 'PLAYING' && puzzle && (
          <section className="dc-play-wrap" aria-label="Digit equation challenge">
            <div className={`dc-timer-center ${timerStateClass}`}>
              <IconTimer />
              <div
                className="dc-session-track"
                role="progressbar"
                aria-label="Session time remaining"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(sessionPct)}
              >
                <div className="dc-session-fill" style={{ width: `${sessionPct}%` }} />
              </div>
            </div>
            <h2 className="dc-prompt-heading">Fill in the missing digits</h2>

            <div className="dc-equation-card" role="group" aria-label="Equation blanks">
              {slots.map((digit, idx) => (
                <span className="dc-equation-term" key={idx}>
                  <button
                    type="button"
                    className={`dc-slot ${
                      digit !== null
                        ? 'is-filled'
                        : activeSlot === idx
                          ? 'is-active'
                          : ''
                    }`}
                    onClick={() => handleSlotClick(idx)}
                    aria-label={`Blank ${idx + 1}${digit !== null ? `, filled with ${digit}` : ', empty'}`}
                  >
                    {digit ?? ''}
                  </button>
                  {idx < puzzle.operators.length && (
                    <span className="dc-operator" aria-hidden="true">
                      {formatOperator(puzzle.operators[idx])}
                    </span>
                  )}
                </span>
              ))}
              <span className="dc-equals" aria-hidden="true">
                =
              </span>
              <span className="dc-target-box" aria-label={`Target ${puzzle.target}`}>
                {puzzle.target}
              </span>
            </div>

            <div className="dc-keypad-card">
              <div className="dc-keypad-grid" role="group" aria-label="Number keypad 1 to 9">
                {KEYPAD_DIGITS.map((num) => {
                  const isUsed = usedDigits.has(num);
                  return (
                    <button
                      key={num}
                      type="button"
                      className={`dc-key-btn ${isUsed ? 'is-used' : ''}`}
                      disabled={isUsed}
                      onClick={() => handleDigitInput(num)}
                      aria-label={`Digit ${num}${isUsed ? ', already used' : ''}`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

      </main>
    </div>
  );
}
