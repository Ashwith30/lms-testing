import { enterGameFullscreen, exitGameFullscreen } from '../../../../shared/fullscreen.js';
import { openQuestionHistory } from '../../../../shared/question-history.js';
import artwork from '../../../../shared/art/grid.svg';
import { newLevelProgress, recordLevelAttempt } from '../../../../shared/progression.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DISTRACT_SECONDS,
  evaluateSequenceRound,
  generateMemoryRound,
  generateSymmetryPuzzle,
  getLevelConfig,
  getNextLevel,
  HIGHLIGHT_SECONDS,
  RECALL_SECONDS,
} from '../utils/gridEngine';
import { listenForParentCommands, postToParent } from '../utils/iframeBridge';
import {
  IconTimer,
  SymmetryTile,
} from './Shapes';
import './GridChallenge.css';

const PRACTICE_DURATION_MS = 60 * 1000; // 1-minute ungraded warm-up
const GAME_DURATION_MS = 120 * 1000; // 2 minutes per level (Easy -> Medium -> Hard)
const LEVEL_LABELS = ['Easy', 'Medium', 'Hard'];
const TEST_CONFIGS = [2, 4, 6];

export default function GridChallenge({
  isEmbedded = false,
  autoStart = false,
  companyName = 'Capgemini',
  onBack,
  onEvent,
}) {
  // INTRO | SHOW_BUBBLE | DISTRACT | RECALL | ROUND_FEEDBACK | PRACTICE_DONE | SUMMARY
  const [phase, setPhase] = useState('INTRO');
  const [sessionKind, setSessionKind] = useState('practice'); // 'practice' | 'main'
  const [level, setLevel] = useState(1);
  const [levelProgress, setLevelProgress] = useState(newLevelProgress);
  const [score, setScore] = useState(0);
  const [roundsPlayed, setRoundsPlayed] = useState(0);
  const [roundsCorrect, setRoundsCorrect] = useState(0);
  const [peakLevel, setPeakLevel] = useState(1);
  const [accuracySum, setAccuracySum] = useState(0);
  const [distractCorrectTotal, setDistractCorrectTotal] = useState(0);
  const [distractAttemptTotal, setDistractAttemptTotal] = useState(0);
  const [sessionMsLeft, setSessionMsLeft] = useState(PRACTICE_DURATION_MS);

  // Active round state
  const [bubbles, setBubbles] = useState([]);
  const [targetSequence, setTargetSequence] = useState([]);
  const [stepIndex, setStepIndex] = useState(0);
  const [distractIndex, setDistractIndex] = useState(0);
  const [bubbleLit, setBubbleLit] = useState(false);
  const [symmetryPuzzle, setSymmetryPuzzle] = useState(null);
  const [distractionResults, setDistractionResults] = useState([]);
  const [selectedSequence, setSelectedSequence] = useState([]);
  const [roundResult, setRoundResult] = useState(null);
  const [stepMsLeft, setStepMsLeft] = useState(HIGHLIGHT_SECONDS * 1000);
  const [stepTotalMs, setStepTotalMs] = useState(HIGHLIGHT_SECONDS * 1000);
  const [announcement, setAnnouncement] = useState('');

  const readySentRef = useRef(false);
  const [seenRounds] = useState(() => openQuestionHistory("grid-memory"));
  const [seenSymmetry] = useState(() => openQuestionHistory("grid-symmetry"));
  const sessionDeadlineRef = useRef(null);
  const distractHandledRef = useRef(false);
  const recallSubmittedRef = useRef(false);
  const selectedSequenceRef = useRef([]);

  const levelConfig = useMemo(
    () => getLevelConfig(sessionKind === 'practice' ? level : TEST_CONFIGS[level - 1]),
    [level, sessionKind]
  );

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
      game: 'grid-challenge',
      company: companyName,
    });
  }, [companyName, emitGameEvent]);

  const startRound = useCallback(
    (targetLevel, kind) => {
      const cfg = getLevelConfig(kind === 'practice' ? targetLevel : TEST_CONFIGS[targetLevel - 1]);
      const { bubbles: nextBubbles, sequence: nextSeq } = generateMemoryRound(cfg, seenRounds);

      recallSubmittedRef.current = false;
      distractHandledRef.current = false;
      selectedSequenceRef.current = [];

      setLevel(targetLevel);
      setPeakLevel((prev) => Math.max(prev, targetLevel));
      setBubbles(nextBubbles);
      setTargetSequence(nextSeq);
      setStepIndex(0);
      setDistractIndex(0);
      setBubbleLit(false);
      setSymmetryPuzzle(null);
      setDistractionResults([]);
      setSelectedSequence([]);
      setRoundResult(null);
      setStepTotalMs(cfg.highlightSeconds * 1000);
      setStepMsLeft(cfg.highlightSeconds * 1000);
      setPhase('SHOW_BUBBLE');
      setAnnouncement(
        `Level ${targetLevel}, ${cfg.difficulty}. Watch which circle darkens, 1 of ${cfg.targetCount}.`
      );

      emitGameEvent('PHASE_CHANGE', {
        game: 'grid-challenge',
        phase: 'SHOW_BUBBLE',
        level: targetLevel,
        difficulty: cfg.difficulty,
        step: 1,
        totalTargets: cfg.targetCount,
      });
    },
    [emitGameEvent, seenRounds]
  );

  const startSession = useCallback(
    (kind = 'practice', targetLevel = 1) => {
      void enterGameFullscreen();
      const lvl = kind === 'practice' ? 1 : Math.max(1, Math.min(3, targetLevel));
      const durationMs = kind === 'practice' ? PRACTICE_DURATION_MS : GAME_DURATION_MS;
      sessionDeadlineRef.current = Date.now() + durationMs;
      setSessionKind(kind);
      setScore(0);
      setRoundsPlayed(0);
      setRoundsCorrect(0);
      setPeakLevel(lvl);
      setAccuracySum(0);
      setDistractCorrectTotal(0);
      setDistractAttemptTotal(0);
      setSessionMsLeft(durationMs);
      setLevelProgress(newLevelProgress());
      startRound(lvl, kind);
    },
    [startRound]
  );

  const resetToIntro = useCallback(() => {
    sessionDeadlineRef.current = null;
    recallSubmittedRef.current = false;
    distractHandledRef.current = false;
    selectedSequenceRef.current = [];
    setSessionKind('practice');
    setPhase('INTRO');
    setLevel(1);
    setLevelProgress(newLevelProgress());
    setScore(0);
    setRoundsPlayed(0);
    setRoundsCorrect(0);
    setPeakLevel(1);
    setAccuracySum(0);
    setDistractCorrectTotal(0);
    setDistractAttemptTotal(0);
    setRoundResult(null);
    setSelectedSequence([]);
    setSessionMsLeft(PRACTICE_DURATION_MS);
  }, []);

  useEffect(() => {
    if (!isEmbedded) return undefined;
    return listenForParentCommands('*', (command) => {
      if (command.type === 'RESET_GAME') {
        resetToIntro();
      }
    });
  }, [isEmbedded, resetToIntro]);

  // Global drift-free session timer (1 min practice or 6 min main)
  const isPlaying = ['SHOW_BUBBLE', 'DISTRACT', 'RECALL', 'ROUND_FEEDBACK'].includes(phase);
  useEffect(() => {
    if (!(isPlaying)) exitGameFullscreen();
  }, [isPlaying]);

  useEffect(() => {
    if (!isPlaying) return undefined;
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
  }, [isPlaying, sessionKind]);

  // Emit GAME_COMPLETE when 6-minute main test ends
  useEffect(() => {
    if (phase !== 'SUMMARY') return;
    emitGameEvent('GAME_COMPLETE', {
      game: 'grid-challenge',
      company: companyName,
      score,
      peakLevel,
      roundsPlayed,
      avgAccuracy: roundsPlayed > 0 ? Math.round(accuracySum / roundsPlayed) : 0,
    });
  }, [accuracySum, companyName, emitGameEvent, peakLevel, phase, roundsPlayed, score]);

  // Step A: SHOW_BUBBLE (level-scaled exposure: 350ms neutral box -> target circle darkens -> DISTRACT)
  useEffect(() => {
    if (phase !== 'SHOW_BUBBLE') return undefined;

    const totalMs = Math.round((levelConfig.highlightSeconds ?? HIGHLIGHT_SECONDS) * 1000);
    const deadline = Date.now() + totalMs;
    setBubbleLit(false);
    setStepTotalMs(totalMs);
    setStepMsLeft(totalMs);

    const litTimer = window.setTimeout(() => {
      setBubbleLit(true);
    }, 350);

    const intervalId = window.setInterval(() => {
      const remaining = Math.max(0, deadline - Date.now());
      setStepMsLeft(remaining);

      if (remaining === 0) {
        window.clearInterval(intervalId);
        const sym = generateSymmetryPuzzle(levelConfig, seenSymmetry);
        distractHandledRef.current = false;
        setDistractIndex(0);
        setSymmetryPuzzle(sym);
        const dMs = Math.round((levelConfig.distractSeconds ?? DISTRACT_SECONDS) * 1000);
        setStepTotalMs(dMs);
        setStepMsLeft(dMs);
        setPhase('DISTRACT');
        setAnnouncement(
          sym.axis === 'horizontal'
            ? 'Top to bottom symmetry check. Press Yes or No.'
            : 'Left to right symmetry check. Press Yes or No.'
        );
        emitGameEvent('PHASE_CHANGE', {
          game: 'grid-challenge',
          phase: 'DISTRACT',
          level,
          step: stepIndex + 1,
          distract: 1,
        });
      }
    }, 50);

    return () => {
      window.clearTimeout(litTimer);
      window.clearInterval(intervalId);
    };
  }, [emitGameEvent, level, levelConfig, phase, seenSymmetry, stepIndex]);

  const advanceFromDistract = useCallback(
    (passed) => {
      if (distractHandledRef.current || phase !== 'DISTRACT') return;
      distractHandledRef.current = true;

      const nextDistractResults = [...distractionResults, passed];
      setDistractionResults(nextDistractResults);

      const totalDistracts = levelConfig.distractsPerStep ?? 1;
      if (distractIndex + 1 < totalDistracts) {
        const nextDistract = distractIndex + 1;
        const nextSym = generateSymmetryPuzzle(levelConfig, seenSymmetry);
        distractHandledRef.current = false;
        setDistractIndex(nextDistract);
        setSymmetryPuzzle(nextSym);
        const dMs = Math.round((levelConfig.distractSeconds ?? DISTRACT_SECONDS) * 1000);
        setStepTotalMs(dMs);
        setStepMsLeft(dMs);
        setAnnouncement(
          nextSym.axis === 'horizontal'
            ? `Check ${nextDistract + 1} of ${totalDistracts}. Top to bottom symmetry check.`
            : `Check ${nextDistract + 1} of ${totalDistracts}. Left to right symmetry check.`
        );
        return;
      }

      if (stepIndex + 1 < targetSequence.length) {
        const nextStep = stepIndex + 1;
        setStepIndex(nextStep);
        setDistractIndex(0);
        setBubbleLit(false);
        const hMs = Math.round((levelConfig.highlightSeconds ?? HIGHLIGHT_SECONDS) * 1000);
        setStepTotalMs(hMs);
        setStepMsLeft(hMs);
        setPhase('SHOW_BUBBLE');
        setAnnouncement(`Circle ${nextStep + 1} of ${targetSequence.length}.`);
        emitGameEvent('PHASE_CHANGE', {
          game: 'grid-challenge',
          phase: 'SHOW_BUBBLE',
          level,
          step: nextStep + 1,
          totalTargets: targetSequence.length,
        });
      } else {
        recallSubmittedRef.current = false;
        selectedSequenceRef.current = [];
        setSelectedSequence([]);
        const rMs = Math.round((levelConfig.recallSeconds ?? RECALL_SECONDS) * 1000);
        setStepTotalMs(rMs);
        setStepMsLeft(rMs);
        setPhase('RECALL');
        setAnnouncement(`Recall phase. Mark the ${targetSequence.length} circles in exact order.`);
        emitGameEvent('PHASE_CHANGE', {
          game: 'grid-challenge',
          phase: 'RECALL',
          level,
          totalTargets: targetSequence.length,
        });
      }
    },
    [distractIndex, distractionResults, emitGameEvent, level, levelConfig, phase, seenSymmetry, stepIndex, targetSequence.length]
  );

  // Step B: DISTRACT (level-scaled window per check; auto-advances on timeout)
  useEffect(() => {
    if (phase !== 'DISTRACT') return undefined;

    const totalMs = Math.round((levelConfig.distractSeconds ?? DISTRACT_SECONDS) * 1000);
    const deadline = Date.now() + totalMs;
    setStepTotalMs(totalMs);
    setStepMsLeft(totalMs);

    const intervalId = window.setInterval(() => {
      const remaining = Math.max(0, deadline - Date.now());
      setStepMsLeft(remaining);
      if (remaining === 0) {
        window.clearInterval(intervalId);
        advanceFromDistract(false);
      }
    }, 50);

    return () => window.clearInterval(intervalId);
  }, [advanceFromDistract, distractIndex, levelConfig.distractSeconds, phase]);

  // Keyboard Y / N shortcut during DISTRACT
  useEffect(() => {
    if (phase !== 'DISTRACT' || !symmetryPuzzle) return undefined;

    const onKeyDown = (e) => {
      if (e.key === 'y' || e.key === 'Y') {
        e.preventDefault();
        advanceFromDistract(true === symmetryPuzzle.isSymmetrical);
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        advanceFromDistract(false === symmetryPuzzle.isSymmetrical);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [advanceFromDistract, phase, symmetryPuzzle]);

  const finishRecall = useCallback(
    (finalSeq) => {
      const outcome = evaluateSequenceRound({
        targetSequence,
        selectedSequence: finalSeq,
        distractionResults,
      });

      let nextLvl = level;
      if (sessionKind === 'practice') {
        nextLvl = Math.min(getNextLevel(level, outcome.exactHits, outcome.positionHits, outcome.totalTargets), 3);
      }

      setRoundResult({ ...outcome, nextLevel: nextLvl });
      setScore((prev) => prev + outcome.scoreDelta);
      setRoundsPlayed((prev) => prev + 1);
      if (outcome.isPerfect) setRoundsCorrect((prev) => prev + 1);
      setAccuracySum((prev) => prev + outcome.recallAccuracy);
      setDistractCorrectTotal((prev) => prev + outcome.distractionCorrect);
      setDistractAttemptTotal((prev) => prev + outcome.distractionTotal);
      setAnnouncement('Round recorded. Starting next round.');

      emitGameEvent('LEVEL_COMPLETE', {
        game: 'grid-challenge',
        level,
        nextLevel: nextLvl,
        exactHits: outcome.exactHits,
        positionHits: outcome.positionHits,
        totalTargets: outcome.totalTargets,
        recallAccuracy: outcome.recallAccuracy,
        scoreDelta: outcome.scoreDelta,
      });

      window.setTimeout(() => {
        if (sessionDeadlineRef.current && Date.now() >= sessionDeadlineRef.current) return;
        startRound(nextLvl, sessionKind);
      }, 180);
    },
    [distractionResults, emitGameEvent, level, levelProgress, sessionKind, startRound, targetSequence]
  );

  // Step C: RECALL (level-scaled window; auto-evaluates on timeout)
  useEffect(() => {
    if (phase !== 'RECALL') return undefined;

    const totalMs = Math.round((levelConfig.recallSeconds ?? RECALL_SECONDS) * 1000);
    const deadline = Date.now() + totalMs;
    setStepTotalMs(totalMs);
    setStepMsLeft(totalMs);

    const intervalId = window.setInterval(() => {
      const remaining = Math.max(0, deadline - Date.now());
      setStepMsLeft(remaining);
      if (remaining === 0 && !recallSubmittedRef.current) {
        window.clearInterval(intervalId);
        recallSubmittedRef.current = true;
        finishRecall(selectedSequenceRef.current);
      }
    }, 50);

    return () => window.clearInterval(intervalId);
  }, [finishRecall, levelConfig.recallSeconds, phase]);

  // Brief 1.2s visual feedback after Recall before auto-starting next round
  useEffect(() => {
    if (phase !== 'ROUND_FEEDBACK' || !roundResult) return undefined;

    const nextTimer = window.setTimeout(() => {
      startRound(roundResult.nextLevel, sessionKind);
    }, 1200);

    return () => window.clearTimeout(nextTimer);
  }, [phase, roundResult, sessionKind, startRound]);

  const handleBubbleClick = (bubbleId) => {
    if (phase !== 'RECALL' || recallSubmittedRef.current) return;

    const current = selectedSequenceRef.current;
    // Allow unmarking only the most recently selected bubble
    if (current.length > 0 && current[current.length - 1] === bubbleId) {
      const popped = current.slice(0, -1);
      selectedSequenceRef.current = popped;
      setSelectedSequence(popped);
      return;
    }

    if (current.includes(bubbleId)) return;

    const next = [...current, bubbleId];
    selectedSequenceRef.current = next;
    setSelectedSequence(next);

    if (next.length >= targetSequence.length) {
      recallSubmittedRef.current = true;
      finishRecall(next);
    }
  };

  const activeDurationMs = sessionKind === 'practice' ? PRACTICE_DURATION_MS : GAME_DURATION_MS;
  const sessionPct = Math.max(0, Math.min(100, (sessionMsLeft / activeDurationMs) * 100));
  const timerStateClass = sessionPct <= 10 ? 'is-critical' : sessionPct <= 25 ? 'is-warning' : '';
  const stepPct = stepTotalMs > 0 ? Math.max(0, Math.min(100, (stepMsLeft / stepTotalMs) * 100)) : 0;
  const activeTargetId = targetSequence[stepIndex];

  return (
    <div className={`gc-shell ${isEmbedded ? 'is-embedded' : 'is-standalone'}`} data-phase={phase}>
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Main Content Stage */}
      <main className="gc-stage">
        {isPlaying && (
          <div className={`gc-timer-center ${timerStateClass}`}>
            <IconTimer />
            <div
              className="gc-session-track"
              role="progressbar"
              aria-label="Session time remaining"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(sessionPct)}
            >
              <div className="gc-session-fill" style={{ width: `${sessionPct}%` }} />
            </div>
          </div>
        )}

        {phase === 'INTRO' && (
          <section className="arcade-start gc-start" aria-labelledby="gc-intro-title">
            <div className="arcade-start-copy">
              <h2 className="arcade-start-title" id="gc-intro-title">Grid Challenge</h2>
              <div className="arcade-how">
                <h3>How to play</h3>
                <ul>
                  <li>Memorize each highlighted circle in sequence, judge rapid multi-shape symmetry checks between flashes, then click the circles in exact order.</li>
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
          const incorrectRounds = Math.max(0, roundsPlayed - roundsCorrect);
          const accuracy =
            roundsPlayed > 0 ? Math.round((roundsCorrect / roundsPlayed) * 100) : 0;
          const totalSec = Math.max(0, Math.round((activeDurationMs - sessionMsLeft) / 1000));
          const timeTaken = `${Math.floor(totalSec / 60)}m ${String(totalSec % 60).padStart(2, '0')}s`;
          const levelName = LEVEL_LABELS[level - 1] || 'Easy';
          const nextLevelName = !isPractice && level < 3 ? LEVEL_LABELS[level] : null;
          const unlockedNext = Boolean(nextLevelName) && roundsPlayed > 0 && accuracy >= 75;

          const pillText = isPractice
            ? '1-Minute Practice Complete'
            : unlockedNext
              ? `${levelName} Level Passed (≥75%)`
              : `${levelName} Level Complete`;
          const titleText = isPractice ? 'Practice Summary' : `${levelName} Level Summary`;
          const subText =
            nextLevelName && !unlockedNext
              ? `Score 75% or higher to unlock ${nextLevelName} level.`
              : `You answered ${roundsPlayed} question${roundsPlayed === 1 ? '' : 's'} in ${timeTaken}.`;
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
              aria-labelledby="grid-summary-title"
            >
              <div className="arcade-results-brand">
                <span className="arcade-results-brand-logo" aria-hidden="true" />
                <span className="arcade-results-brand-name">Phonetic</span>
              </div>
              <span className={`arcade-results-pill${nextLevelName && !unlockedNext ? ' is-locked' : ''}`}>
                {pillText}
              </span>
              <h2 id="grid-summary-title" className="arcade-results-title">
                {titleText}
              </h2>
              <p className="arcade-results-sub">{subText}</p>

              <div className="arcade-results-stats">
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{roundsPlayed}</div>
                  <div className="arcade-stat-lbl">Total Questions Answered</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{roundsCorrect}</div>
                  <div className="arcade-stat-lbl">Correct</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{incorrectRounds}</div>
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

        {(phase === 'SHOW_BUBBLE' || phase === 'RECALL' || phase === 'ROUND_FEEDBACK') && (
          <section className="gc-play-section" aria-label="Scattered bubble memory box">
            <h2 className="gc-phase-heading">
              {phase === 'SHOW_BUBBLE'
                ? 'Watch the darkened circle'
                : phase === 'RECALL'
                  ? `Mark ${targetSequence.length} circles in order`
                  : roundResult?.isPerfect
                    ? 'Exact Sequence Matched!'
                    : `${roundResult?.exactHits ?? 0} / ${targetSequence.length} in Exact Order`}
            </h2>

            <p className="gc-phase-sub">
              {phase === 'SHOW_BUBBLE' ? (
                <>
                  Circle <strong>{stepIndex + 1}</strong> of <strong>{targetSequence.length}</strong>
                </>
              ) : phase === 'RECALL' ? (
                <>
                  Tap the circles you saw darkened
                  <span className="gc-selection-pill">
                    {selectedSequence.length} / {targetSequence.length}
                  </span>
                </>
              ) : (
                <>
                  Next: <strong>Level {roundResult?.nextLevel}</strong>
                </>
              )}
            </p>

            <div className="gc-scatter-box" role="group" aria-label="Bubble field">
              {bubbles.map((bubble) => {
                const isLitTarget =
                  phase === 'SHOW_BUBBLE' && bubbleLit && bubble.id === activeTargetId;

                const selectedIdx = selectedSequence.indexOf(bubble.id);
                const isSelected = selectedIdx !== -1;

                const expectedIdx = targetSequence.indexOf(bubble.id);
                const isExactHit =
                  phase === 'ROUND_FEEDBACK' && roundResult?.exactHitIds.includes(bubble.id);
                const isWrongOrder =
                  phase === 'ROUND_FEEDBACK' && roundResult?.wrongOrderIds.includes(bubble.id);
                const isWrongPick =
                  phase === 'ROUND_FEEDBACK' && roundResult?.wrongIds.includes(bubble.id);
                const isMissed =
                  phase === 'ROUND_FEEDBACK' && roundResult?.missedIds.includes(bubble.id);

                let bubbleClass = 'gc-bubble';
                if (isLitTarget) bubbleClass += ' is-darkened';
                if (phase === 'RECALL') {
                  bubbleClass += ' is-clickable';
                  if (isSelected) bubbleClass += ' is-marked';
                }
                if (isExactHit) bubbleClass += ' is-hit';
                if (isWrongOrder) bubbleClass += ' is-wrong-order';
                if (isWrongPick) bubbleClass += ' is-wrong';
                if (isMissed) bubbleClass += ' is-missed';

                let labelText = '';
                if (phase === 'RECALL' && isSelected) {
                  labelText = String(selectedIdx + 1);
                } else if (phase === 'ROUND_FEEDBACK') {
                  if (isExactHit || isWrongOrder || isMissed) {
                    labelText = String(expectedIdx + 1);
                  } else if (isWrongPick) {
                    labelText = '×';
                  }
                }

                return (
                  <button
                    key={bubble.id}
                    type="button"
                    className={bubbleClass}
                    style={{ left: `${bubble.x}%`, top: `${bubble.y}%` }}
                    disabled={phase !== 'RECALL'}
                    onClick={() => handleBubbleClick(bubble.id)}
                    aria-label={
                      phase === 'RECALL'
                        ? `Bubble ${bubble.id + 1}${isSelected ? `, marked ${selectedIdx + 1}` : ''}`
                        : `Bubble ${bubble.id + 1}`
                    }
                  >
                    {labelText}
                  </button>
                );
              })}
            </div>

            {phase !== 'ROUND_FEEDBACK' && (
              <div className="gc-step-timer-wrap" aria-hidden="true">
                <div className="gc-step-timer-track">
                  <div className="gc-step-timer-fill" style={{ width: `${stepPct}%` }} />
                </div>
              </div>
            )}
          </section>
        )}

        {phase === 'DISTRACT' && symmetryPuzzle && (() => {
          const isHorizontal = symmetryPuzzle.axis === 'horizontal';
          const totalDistracts = levelConfig.distractsPerStep ?? 1;
          const tileSize = symmetryPuzzle.cols >= 8 ? 46 : 54;
          return (
            <section className="gc-play-section" aria-label="Symmetry deviation task">
              <h2 className="gc-phase-heading">
                {isHorizontal ? 'Top–Bottom Symmetry?' : 'Left–Right Symmetry?'}
              </h2>

              <div className={`gc-split-sym-card ${isHorizontal ? 'is-horizontal' : 'is-vertical'}`}>
                {isHorizontal ? (
                  <>
                    <div
                      className="gc-sym-half"
                      style={{
                        gridTemplateColumns: `repeat(${symmetryPuzzle.cols}, ${tileSize}px)`,
                      }}
                    >
                      {symmetryPuzzle.matrix.slice(0, symmetryPuzzle.halfRows).flatMap((row, rIdx) =>
                        row.map((cellVal, cIdx) => (
                          <div
                            key={`T-${rIdx}-${cIdx}`}
                            className="gc-sym-slot"
                            style={{ width: tileSize, height: tileSize }}
                          >
                            {cellVal ? <SymmetryTile variant={cellVal} /> : <span className="gc-sym-dot" aria-hidden="true" />}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="gc-split-divider is-horizontal" aria-hidden="true" />

                    <div
                      className="gc-sym-half"
                      style={{
                        gridTemplateColumns: `repeat(${symmetryPuzzle.cols}, ${tileSize}px)`,
                      }}
                    >
                      {symmetryPuzzle.matrix.slice(symmetryPuzzle.halfRows).flatMap((row, rIdx) =>
                        row.map((cellVal, cIdx) => (
                          <div
                            key={`B-${rIdx}-${cIdx}`}
                            className="gc-sym-slot"
                            style={{ width: tileSize, height: tileSize }}
                          >
                            {cellVal ? <SymmetryTile variant={cellVal} /> : <span className="gc-sym-dot" aria-hidden="true" />}
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div
                      className="gc-sym-half"
                      style={{
                        gridTemplateColumns: `repeat(${symmetryPuzzle.halfCols}, ${tileSize}px)`,
                      }}
                    >
                      {symmetryPuzzle.matrix.flatMap((row, rIdx) =>
                        row.slice(0, symmetryPuzzle.halfCols).map((cellVal, cIdx) => (
                          <div
                            key={`L-${rIdx}-${cIdx}`}
                            className="gc-sym-slot"
                            style={{ width: tileSize, height: tileSize }}
                          >
                            {cellVal ? <SymmetryTile variant={cellVal} /> : <span className="gc-sym-dot" aria-hidden="true" />}
                          </div>
                        ))
                      )}
                    </div>

                    <div className="gc-split-divider" aria-hidden="true" />

                    <div
                      className="gc-sym-half"
                      style={{
                        gridTemplateColumns: `repeat(${symmetryPuzzle.halfCols}, ${tileSize}px)`,
                      }}
                    >
                      {symmetryPuzzle.matrix.flatMap((row, rIdx) =>
                        row.slice(symmetryPuzzle.halfCols).map((cellVal, cIdx) => (
                          <div
                            key={`R-${rIdx}-${cIdx}`}
                            className="gc-sym-slot"
                            style={{ width: tileSize, height: tileSize }}
                          >
                            {cellVal ? <SymmetryTile variant={cellVal} /> : <span className="gc-sym-dot" aria-hidden="true" />}
                          </div>
                        ))
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="gc-yn-row">
                <button
                  type="button"
                  className="gc-yn-btn is-yes"
                  onClick={() => advanceFromDistract(true === symmetryPuzzle.isSymmetrical)}
                >
                  Yes
                  <span className="gc-kbd-hint" aria-hidden="true">
                    Y
                  </span>
                </button>
                <button
                  type="button"
                  className="gc-yn-btn is-no"
                  onClick={() => advanceFromDistract(false === symmetryPuzzle.isSymmetrical)}
                >
                  No
                  <span className="gc-kbd-hint" aria-hidden="true">
                    N
                  </span>
                </button>
              </div>

              <div className="gc-step-timer-wrap" aria-hidden="true">
                <div className="gc-step-timer-track">
                  <div className="gc-step-timer-fill is-distract" style={{ width: `${stepPct}%` }} />
                </div>
              </div>
            </section>
          );
        })()}


      </main>
    </div>
  );
}
