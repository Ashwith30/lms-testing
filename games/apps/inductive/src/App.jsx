import { enterGameFullscreen, exitGameFullscreen } from '../../../shared/fullscreen.js';
import { openQuestionHistory } from '../../../shared/question-history.js';
import artwork from '../../../shared/art/inductive.svg';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  IconCheck,
  IconClose,
} from './components/Icons.jsx';
import SymbolGrid from './components/SymbolGrid.jsx';
import {
  evaluateSelection,
  generatePuzzle,
  newLevelState,
  recordLevelAnswer,
  ruleKind,
  summarizeLogic,
} from './engine.js';
import {
  playDeselect,
  playSelect,
} from './sound.js';
import {
  loadProgress,
  recordAnswer,
  saveProgress,
} from './storage.js';

const PRACTICE_DURATION_MS = 60000; // 1 minute
// One continuous session. Difficulty rises silently (75% of the last 12 correct),
// so there are no level screens in between.
const ASSESSMENT_DURATION_MS = 360000; // 6 minutes

export default function App() {
  const [progress, setProgress] = useState(() => loadProgress());
  const [phase, setPhase] = useState('intro');

  const [seenPuzzles] = useState(() => openQuestionHistory("axiom"));
  const [samplePuzzle, setSamplePuzzle] = useState(null);
  const [sampleSelected, setSampleSelected] = useState([]);
  const [sampleResult, setSampleResult] = useState(null);
  const [sampleHintOpen, setSampleHintOpen] = useState(false);
  const [practiceRemainingMs, setPracticeRemainingMs] = useState(PRACTICE_DURATION_MS);
  const [practiceStats, setPracticeStats] = useState({ attempted: 0, solved: 0 });
  const practiceEndRef = useRef(0);

  // Active 6-minute assessment state
  const [puzzle, setPuzzle] = useState(null);
  const [selected, setSelected] = useState([]);
  const [feedback, setFeedback] = useState(null);
  const [remainingMs, setRemainingMs] = useState(ASSESSMENT_DURATION_MS);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestSessionStreak, setBestSessionStreak] = useState(0);
  const [records, setRecords] = useState([]);

  const sessionRef = useRef(null);
  const autoAdvanceRef = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.theme = progress.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', progress.theme === 'dark' ? '#0C0E14' : '#F7F6F2');
    }
    saveProgress(progress);
  }, [progress]);

  useEffect(() => {
    if (phase !== 'play' && phase !== 'practice') exitGameFullscreen();
  }, [phase]);

  const updatePref = useCallback(patch => {
    setProgress(prev => ({ ...prev, ...patch }));
  }, []);

  const clearTimers = useCallback(() => {
    if (autoAdvanceRef.current) {
      clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
  }, []);

  const endSession = useCallback(() => {
    clearTimers();
    if (!sessionRef.current?.active) return;
    sessionRef.current.active = false;
    setPhase('result');
  }, [clearTimers]);

  // Takes the puzzle prepared in the background, or makes one now.
  const takePuzzle = useCallback((s, levelIndex) => {
    const avoid = s.puzzle ? ruleKind(s.puzzle) : undefined;
    let next = s.pending.get(levelIndex);
    s.pending.delete(levelIndex);
    if (!next || s.seen.has(next.signature) || ruleKind(next) === avoid) {
      next = generatePuzzle({ levelIndex, seen: s.seen, avoid });
    }
    s.seen.add(next.signature);
    return next;
  }, []);

  // Prepares the next question (same level and the one above) while this one is on screen.
  const schedulePregen = useCallback(s => {
    setTimeout(() => {
      if (!s.active) return;
      const lvl = s.levelState.levelIndex;
      for (const L of s.mode === 'practice' ? [lvl] : [lvl, lvl + 1]) {
        if (L <= 5 && !s.pending.has(L)) {
          s.pending.set(L, generatePuzzle({ levelIndex: L, seen: s.seen, avoid: s.puzzle ? ruleKind(s.puzzle) : undefined }));
        }
      }
    }, 30);
  }, []);

  const loadNextPuzzle = useCallback(() => {
    clearTimers();
    const s = sessionRef.current;
    if (!s?.active) return;
    if (s.remainingMs <= 0) {
      endSession();
      return;
    }
    const next = takePuzzle(s, s.levelState.levelIndex);
    s.puzzle = next;
    s.shownAt = performance.now();
    s.roundLocked = false;
    setPuzzle(next);
    setSelected([]);
    setFeedback(null);
    schedulePregen(s);
  }, [clearTimers, endSession, schedulePregen, takePuzzle]);

  const startAssessment = useCallback(() => {
    void enterGameFullscreen();
    clearTimers();
    const seen = seenPuzzles;
    const now = performance.now();

    const session = {
      active: true,
      mode: 'play',
      roundLocked: false,
      seen,
      levelState: newLevelState(0),
      pending: new Map(),
      puzzle: null,
      shownAt: now,
      lastTickAt: now,
      remainingMs: ASSESSMENT_DURATION_MS,
      records: [],
      score: 0,
      streak: 0,
      bestStreak: 0,
    };
    sessionRef.current = session;
    const firstPuzzle = takePuzzle(session, 0);
    session.puzzle = firstPuzzle;
    schedulePregen(session);

    setPuzzle(firstPuzzle);
    setSelected([]);
    setFeedback(null);
    setScore(0);
    setStreak(0);
    setBestSessionStreak(0);
    setRecords([]);
    setRemainingMs(ASSESSMENT_DURATION_MS);
    setPhase('play');
  }, [clearTimers, schedulePregen, seenPuzzles, takePuzzle]);

  const submitAnswer = useCallback(
    (indicesToCheck = selected) => {
      const s = sessionRef.current;
      if (!s?.active || !s.puzzle || s.roundLocked || feedback !== null) return;
      if (indicesToCheck.length !== 2) return;
      s.roundLocked = true;

      const now = performance.now();
      const ms = Math.max(100, now - s.shownAt);
      const evaluation = evaluateSelection(indicesToCheck, s.puzzle.correctIndices);

      const nextStreak = evaluation.exact ? s.streak + 1 : 0;
      const nextBestStreak = Math.max(s.bestStreak, nextStreak);
      let pointsEarned = 0;

      if (evaluation.exact) {
        const multiplier = Math.min(3, 1 + Math.floor(s.streak / 2) * 0.5);
        const speedBonus = ms < 5000 ? 40 : ms < 9000 ? 20 : 0;
        const basePoints = 80 + s.puzzle.level * 40 + speedBonus;
        pointsEarned = Math.round(basePoints * multiplier);
      } else if (evaluation.matches === 1) {
        pointsEarned = 20;
      }

      s.score += pointsEarned;
      s.streak = nextStreak;
      s.bestStreak = nextBestStreak;

      const record = {
        puzzle: s.puzzle,
        chosen: evaluation.chosen,
        matches: evaluation.matches,
        exact: evaluation.exact,
        ms,
        pointsEarned,
        levelAtAttempt: s.puzzle.level,
      };
      s.records.push(record);

      // Data kept per answer: level, logic type, attributes, seed, correct, time.
      const answerData = {
        level: s.puzzle.level,
        logicTypes: s.puzzle.logicTypes,
        attributes: s.puzzle.attributes,
        seed: s.puzzle.seed,
        correct: evaluation.exact,
        ms: Math.round(ms),
        at: Date.now(),
      };

      // Silent level change: 9 of the last 12 correct moves the player up.
      s.levelState = recordLevelAnswer(s.levelState, evaluation.exact).state;

      setProgress(prev => {
        const updated = recordAnswer(prev, answerData);
        return {
          ...updated,
          bestScore: Math.max(updated.bestScore, s.score),
          bestStreak: Math.max(updated.bestStreak, nextBestStreak),
        };
      });

      setScore(s.score);
      setStreak(nextStreak);
      setBestSessionStreak(nextBestStreak);
      setRecords([...s.records]);

      autoAdvanceRef.current = setTimeout(loadNextPuzzle, 200);
    },
    [feedback, loadNextPuzzle, progress.muted, selected]
  );

  const toggleCandidate = useCallback(
    index => {
      const s = sessionRef.current;
      if (feedback !== null || s?.roundLocked) return;
      if (selected.includes(index)) {
        playDeselect(progress.muted);
        setSelected(selected.filter(i => i !== index));
        return;
      }
      const next = selected.length >= 2 ? [selected[1], index] : [...selected, index];
      playSelect(next.length, progress.muted);
      setSelected(next);
      if (next.length === 2) {
        submitAnswer(next);
      }
    },
    [feedback, progress.muted, selected, submitAnswer]
  );

  useEffect(() => {
    if (phase !== 'play') return;
    const s = sessionRef.current;
    if (!s) return;
    s.lastTickAt = performance.now();

    const interval = setInterval(() => {
      const cur = sessionRef.current;
      if (!cur?.active) return;
      const now = performance.now();
      const dt = now - cur.lastTickAt;
      cur.lastTickAt = now;

      if (feedback === null) {
        cur.remainingMs = Math.max(0, cur.remainingMs - dt);
        setRemainingMs(cur.remainingMs);
        if (cur.remainingMs <= 0) {
          endSession();
        }
      }
    }, 100);

    return () => clearInterval(interval);
  }, [endSession, feedback, phase]);

  useEffect(() => {
    if (phase !== 'play') return;
    const onKeyDown = e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        toggleCandidate(Number(e.key) - 1);
      } else if (e.key === 'Escape' || e.key === 'Backspace') {
        if (feedback === null && selected.length > 0) {
          e.preventDefault();
          playDeselect(progress.muted);
          setSelected([]);
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (feedback !== null) {
          e.preventDefault();
          loadNextPuzzle();
        } else if (selected.length === 2 && tag !== 'BUTTON') {
          e.preventDefault();
          submitAnswer(selected);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    feedback,
    loadNextPuzzle,
    phase,
    progress.muted,
    selected,
    submitAnswer,
    toggleCandidate,
  ]);

  useEffect(() => {
    if (phase !== 'practice') return undefined;
    const tick = () => {
      const msLeft = Math.max(0, practiceEndRef.current - Date.now());
      setPracticeRemainingMs(msLeft);
      if (msLeft <= 0) {
        setPhase('practice-done');
      }
    };
    tick();
    const interval = setInterval(tick, 200);
    return () => clearInterval(interval);
  }, [phase]);

  const toggleSampleCandidate = idx => {
    if (sampleSelected.length >= 2) return;
    if (sampleSelected.includes(idx)) {
      playDeselect(progress.muted);
      setSampleSelected(sampleSelected.filter(i => i !== idx));
      return;
    }
    const next = [...sampleSelected, idx];
    playSelect(next.length, progress.muted);
    setSampleSelected(next);
    if (next.length === 2 && samplePuzzle) {
      const res = evaluateSelection(next, samplePuzzle.correctIndices);
      setPracticeStats(prev => ({
        attempted: prev.attempted + 1,
        solved: prev.solved + (res.exact ? 1 : 0),
      }));
    }
  };

  useEffect(() => {
    if (phase !== 'practice' || sampleSelected.length !== 2) return;
    const timer = setTimeout(() => {
      setSamplePuzzle(nextPractice());
      setSampleSelected([]);
      setSampleResult(null);
      setSampleHintOpen(false);
    }, 220);
    return () => clearTimeout(timer);
  }, [phase, sampleSelected.length]);

  const startPracticeSession = () => {
    void enterGameFullscreen();
    practiceEndRef.current = Date.now() + PRACTICE_DURATION_MS;
    setPracticeRemainingMs(PRACTICE_DURATION_MS);
    setPracticeStats({ attempted: 0, solved: 0 });
    refreshSample();
    setPhase('practice');
  };

  function nextPractice() {
    const p = generatePuzzle({ levelIndex: 0, seen: seenPuzzles });
    seenPuzzles.add(p.signature);
    return p;
  }

  const refreshSample = () => {
    setSamplePuzzle(nextPractice());
    setSampleSelected([]);
    setSampleResult(null);
    setSampleHintOpen(false);
  };

  const stats = useMemo(() => {
    const exactCount = records.filter(r => r.exact).length;
    const partialCount = records.filter(r => !r.exact && r.matches === 1).length;
    const totalMs = records.reduce((acc, r) => acc + r.ms, 0);
    const fastestMs = records.length ? Math.min(...records.map(r => r.ms)) : 0;
    const byLogic = summarizeLogic(
      records.map(r => ({ logicTypes: r.puzzle.logicTypes, correct: r.exact, ms: r.ms }))
    );

    return {
      attempted: records.length,
      exactCount,
      partialCount,
      accuracy: records.length ? Math.round((100 * exactCount) / records.length) : 0,
      avgSec: records.length ? (totalMs / records.length / 1000).toFixed(2) : '0.00',
      fastestSec: records.length ? (fastestMs / 1000).toFixed(2) : '0.00',
      byLogic,
    };
  }, [records]);

  const formatTimer = ms => {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="app-shell">
      <main className="main-container">
        {phase === 'intro' && (
          <section className="arcade-start axiom-start" aria-labelledby="axiom-start-title">
            <div className="arcade-start-copy">
              <h1 id="axiom-start-title">Inductive Challenge</h1>
              <div className="arcade-how">
                <h2>How to play</h2>
                <ul>
                  <li>Examine the two reference grids to identify the underlying rule they share.</li>
                  <li>Select the two answer grids (out of four) that follow the same rule by clicking on them.</li>
                  <li>Begin with <strong>Practice</strong> to familiarize yourself with the controls before starting the assessment.</li>
                  <li>Your <strong>final score</strong> and performance summary will be declared at the end of the session.</li>
                </ul>
              </div>
              <div className="arcade-session-actions">
                <button className="arcade-practice" type="button" onClick={startPracticeSession}>Practice</button>
                <button className="arcade-challenge" type="button" onClick={() => startAssessment()}>Start challenge</button>
              </div>
            </div>
            <div className="arcade-illustration" aria-hidden="true">
              <img src={artwork} alt="" width="480" height="300" fetchPriority="high" />
            </div>
          </section>
        )}

        {phase === 'practice' && samplePuzzle && (() => {
          const pct = Math.max(0, Math.min(100, (practiceRemainingMs / PRACTICE_DURATION_MS) * 100));
          const secs = Math.max(0, Math.ceil(practiceRemainingMs / 1000));
          const stateCls = secs <= 8 ? 'is-critical' : secs <= 15 ? 'is-warning' : '';
          return (
          <section className="axiom-practice">
            <div className={`arcade-timer-bar ${stateCls}`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="13" r="8" />
                <path d="M12 9v4l2.5 1.5" />
                <path d="M9 2h6" />
              </svg>
              <div
                className="arcade-timer-track"
                role="progressbar"
                aria-label="Practice time remaining"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
                aria-valuetext={formatTimer(practiceRemainingMs)}
              >
                <div className="arcade-timer-fill" style={{ width: `${pct.toFixed(2)}%` }} />
              </div>
            </div>
            <aside className="warmup-panel" aria-label="Interactive warm-up puzzle">
              <div className="warmup-head">
                <div>
                  <h2>Try a pattern</h2>
                  <p>Choose two matching grids that follow the same rule.</p>
                </div>
              </div>

              <div className="warmup-block">
                <span className="block-label">Reference grids (both follow the rule)</span>
                <div className="warmup-refs">
                  {samplePuzzle.references.map((g, i) => (
                    <div key={i} className="mini-card">
                      <SymbolGrid
                        grid={g}
                        compact
                        highlights={
                          sampleResult || sampleHintOpen
                            ? samplePuzzle.highlights.references[i]
                            : []
                        }
                        label={`Warm-up reference grid ${i + 1}`}
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="warmup-block">
                <span className="block-label">
                  Pick 2 matching grids ({sampleSelected.length}/2 selected)
                </span>
                <div className="warmup-choices">
                  {samplePuzzle.candidates.map((g, i) => {
                    const isPicked = sampleSelected.includes(i);
                    const stateClass = isPicked ? 'selected' : '';

                    return (
                      <button
                        type="button"
                        key={i}
                        className={`warmup-choice ${stateClass}`}
                        aria-pressed={isPicked}
                        disabled={sampleSelected.length >= 2}
                        onClick={() => toggleSampleCandidate(i)}
                      >
                        <SymbolGrid
                          grid={g}
                          compact
                          highlights={[]}
                          label={`Warm-up candidate ${i + 1}`}
                        />
                        <span className="choice-tag">
                          {isPicked ? 'Selected' : `Grid ${i + 1}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>
          </section>
          );
        })()}

        {phase === 'practice-done' && (() => {
          const incorrect = Math.max(0, practiceStats.attempted - practiceStats.solved);
          const acc =
            practiceStats.attempted > 0
              ? Math.round((practiceStats.solved / practiceStats.attempted) * 100)
              : 0;
          const totalSec = Math.max(0, Math.round((PRACTICE_DURATION_MS - practiceRemainingMs) / 1000));
          const timeTaken = `${Math.floor(totalSec / 60)}m ${String(totalSec % 60).padStart(2, '0')}s`;
          return (
            <section className="arcade-results-card" aria-labelledby="inductive-practice-title">
              <div className="arcade-results-brand">
                <span className="arcade-results-brand-logo" aria-hidden="true" />
                <span className="arcade-results-brand-name">Phonetic</span>
              </div>
              <span className="arcade-results-pill">1-Minute Practice Complete</span>
              <h1 id="inductive-practice-title" className="arcade-results-title">
                Practice Summary
              </h1>
              <p className="arcade-results-sub">
                You answered {practiceStats.attempted} question{practiceStats.attempted === 1 ? '' : 's'} in 1 minute.
              </p>

              <div className="arcade-results-stats">
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{practiceStats.attempted}</div>
                  <div className="arcade-stat-lbl">Total Questions Answered</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{practiceStats.solved}</div>
                  <div className="arcade-stat-lbl">Correct</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{incorrect}</div>
                  <div className="arcade-stat-lbl">Incorrect</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{timeTaken}</div>
                  <div className="arcade-stat-lbl">Time Taken</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{acc}%</div>
                  <div className="arcade-stat-lbl">Accuracy</div>
                </div>
              </div>

              <button type="button" className="arcade-results-cta" onClick={() => startAssessment()}>
                Start challenge
              </button>
            </section>
          );
        })()}

        {phase === 'play' && puzzle && (
          <section className="arena" aria-label="Inductive reasoning puzzle arena">
            {(() => {
              const pct = Math.max(0, Math.min(100, (remainingMs / ASSESSMENT_DURATION_MS) * 100));
              const secs = Math.max(0, Math.ceil(remainingMs / 1000));
              const stateCls = secs <= 30 ? 'is-critical' : secs <= 60 ? 'is-warning' : '';
              return (
                <div className={`arcade-timer-bar ${stateCls}`}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="13" r="8" />
                    <path d="M12 9v4l2.5 1.5" />
                    <path d="M9 2h6" />
                  </svg>
                  <div
                    className="arcade-timer-track"
                    role="progressbar"
                    aria-label="Time remaining"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(pct)}
                    aria-valuetext={formatTimer(remainingMs)}
                  >
                    <div className="arcade-timer-fill" style={{ width: `${pct.toFixed(2)}%` }} />
                  </div>
                </div>
              );
            })()}

            <div className="reference-zone">
              <div className="zone-header">
                <h2>Reference Grids</h2>
              </div>
              <div className="reference-pair">
                {puzzle.references.map((grid, idx) => (
                  <div className="ref-card" key={idx}>
                    <div className="card-caption">
                      <span>Reference {idx === 0 ? 'A' : 'B'}</span>
                    </div>
                    <SymbolGrid
                      grid={grid}
                      label={`Reference grid ${idx === 0 ? 'A' : 'B'}`}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="candidate-zone">
              <div className="zone-header">
                <h2>Select 2 Matching Grids</h2>
                <span className="selection-readout mono">
                  {selected.length}/2 selected
                </span>
              </div>
              <div className="candidate-row">
                {puzzle.candidates.map((grid, idx) => {
                  const pickOrder = selected.indexOf(idx);
                  const isPicked = pickOrder !== -1;
                  const isCorrect = puzzle.correctIndices.includes(idx);

                  let cardState = isPicked ? 'selected' : '';
                  let statusLabel = isPicked ? `Pick ${pickOrder + 1}` : 'Select';

                  if (feedback) {
                    if (isCorrect && isPicked) {
                      cardState = 'outcome-correct';
                      statusLabel = 'Matched';
                    } else if (isCorrect && !isPicked) {
                      cardState = 'outcome-missed';
                      statusLabel = 'Also valid';
                    } else if (!isCorrect && isPicked) {
                      cardState = 'outcome-wrong';
                      statusLabel = 'Breaks rule';
                    } else {
                      cardState = 'outcome-dim';
                      statusLabel = 'Distractor';
                    }
                  }

                  return (
                    <button
                      type="button"
                      key={idx}
                      className={`candidate-card ${cardState}`}
                      aria-pressed={isPicked}
                      disabled={Boolean(feedback)}
                      onClick={() => toggleCandidate(idx)}
                    >
                      <div className="candidate-card-top">
                        <span className="key-badge mono">{idx + 1}</span>
                        <span className="status-badge">
                          {feedback && isCorrect && <IconCheck />}
                          {feedback && !isCorrect && isPicked && <IconClose />}
                          {statusLabel}
                        </span>
                      </div>
                      <SymbolGrid
                        grid={grid}
                        label={`Candidate grid ${idx + 1}`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {phase === 'result' && (() => {
          const totalSec = Math.max(0, Math.round((ASSESSMENT_DURATION_MS - remainingMs) / 1000));
          const timeTaken = `${Math.floor(totalSec / 60)}m ${String(totalSec % 60).padStart(2, '0')}s`;

          return (
            <section className="arcade-results-card" aria-labelledby="inductive-result-title">
              <div className="arcade-results-brand">
                <span className="arcade-results-brand-logo" aria-hidden="true" />
                <span className="arcade-results-brand-name">Phonetic</span>
              </div>
              <span className="arcade-results-pill">Challenge Complete</span>
              <h1 id="inductive-result-title" className="arcade-results-title">
                Challenge Summary
              </h1>
              <p className="arcade-results-sub">
                You answered {stats.attempted} question{stats.attempted === 1 ? '' : 's'} in {timeTaken}.
              </p>

              <div className="arcade-results-stats">
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{stats.attempted}</div>
                  <div className="arcade-stat-lbl">Total Questions Answered</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{stats.exactCount}</div>
                  <div className="arcade-stat-lbl">Correct</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{Math.max(0, stats.attempted - stats.exactCount)}</div>
                  <div className="arcade-stat-lbl">Incorrect</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{timeTaken}</div>
                  <div className="arcade-stat-lbl">Time Taken</div>
                </div>
                <div className="arcade-stat-tile">
                  <div className="arcade-stat-val">{stats.accuracy}%</div>
                  <div className="arcade-stat-lbl">Accuracy</div>
                </div>
              </div>

              {stats.byLogic.length > 1 && (
                <div className="logic-summary">
                  <h2>Pattern types, weakest first</h2>
                  <ul>
                    {stats.byLogic.map(l => (
                      <li key={l.id}>
                        <span>{l.label}</span>
                        <span className="logic-bar"><i style={{ width: `${l.accuracy}%` }} /></span>
                        <span className="mono">{l.correct}/{l.total}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                className="arcade-results-cta"
                onClick={() => startAssessment()}
              >
                Play Again
              </button>
            </section>
          );
        })()}
      </main>
    </div>
  );
}
