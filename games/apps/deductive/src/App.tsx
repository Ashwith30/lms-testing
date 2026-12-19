import { enterGameFullscreen, exitGameFullscreen } from '../../../shared/fullscreen.js';
import { openQuestionHistory } from '../../../shared/question-history.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdaptiveState,
  createInitialAdaptiveState,
} from './engine/adaptive';
import { PuzzleQueue } from './engine/puzzleQueue';
import { buildSessionReport } from './engine/report';
import {
  AttemptRecord,
  DifficultyLevel,
  GameMode,
  Puzzle,
  SessionReport,
} from './engine/types';
import { BriefingScreen } from './components/BriefingScreen';
import { PuzzleStage } from './components/PuzzleStage';
import { ReportView } from './components/ReportView';

type ScreenView = 'briefing' | 'playing' | 'report';

const PRACTICE_DURATION_SECONDS = 60;
const LEVEL_DURATION_SECONDS = 120;

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, totalSeconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function App() {
  const [screen, setScreen] = useState<ScreenView>('briefing');
  const [mode, setMode] = useState<GameMode>('assessment');
  const [challengeLevel, setChallengeLevel] = useState<DifficultyLevel>('easy');
  const [practiceDifficulty] = useState<DifficultyLevel>('easy');

  const queueRef = useRef<PuzzleQueue | null>(null);
  if (queueRef.current === null) {
    queueRef.current = new PuzzleQueue(3, openQuestionHistory("deductive"));
    queueRef.current.warmUp();
  }

  const [currentPuzzle, setCurrentPuzzle] = useState<Puzzle | null>(null);
  const [adaptiveState, setAdaptiveState] = useState<AdaptiveState>(() =>
    createInitialAdaptiveState()
  );
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [remainingMs, setRemainingMs] = useState<number>(
    LEVEL_DURATION_SECONDS * 1000
  );
  const [report, setReport] = useState<SessionReport | null>(null);

  const sessionStartRef = useRef<number>(Date.now());
  const questionStartPerfRef = useRef<number>(performance.now());
  const sessionEndTimeRef = useRef<number>(0);

  // Refs to read latest session state cleanly when the timer expires.
  const attemptsRef = useRef<AttemptRecord[]>(attempts);
  attemptsRef.current = attempts;
  const adaptiveRef = useRef<AdaptiveState>(adaptiveState);
  adaptiveRef.current = adaptiveState;

  const finishSession = useCallback(
    (
      finalMode: GameMode,
      finalAttempts: AttemptRecord[],
      finalAdaptive: AdaptiveState
    ) => {
      const endedAt = Date.now();
      const summary = buildSessionReport({
        mode: finalMode,
        startedAt: sessionStartRef.current,
        endedAt,
        attempts: finalAttempts,
        adaptiveBlocks:
          finalMode === 'assessment' ? finalAdaptive.completedBlocks : [],
      });
      setReport(summary);
      setScreen('report');
    },
    []
  );

  // Continuous countdown (1 min practice or 6 min challenge) using monotonic timestamp delta.
  useEffect(() => {
    if (screen !== 'playing') return;

    const tick = () => {
      const msLeft = Math.max(0, sessionEndTimeRef.current - Date.now());
      setRemainingMs(msLeft);
      if (msLeft <= 0) {
        finishSession(mode, attemptsRef.current, adaptiveRef.current);
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 200);
    return () => window.clearInterval(intervalId);
  }, [screen, mode, finishSession]);

  const startAssessment = useCallback((targetLevel: DifficultyLevel = 'easy') => {
    void enterGameFullscreen();
    const queue = queueRef.current!;

    const initialAdaptive = createInitialAdaptiveState();
    const firstPuzzle = queue.take(targetLevel);

    sessionStartRef.current = Date.now();
    sessionEndTimeRef.current =
      sessionStartRef.current + LEVEL_DURATION_SECONDS * 1000;
    questionStartPerfRef.current = performance.now();

    setMode('assessment');
    setChallengeLevel(targetLevel);
    setAdaptiveState(initialAdaptive);
    setAttempts([]);
    setRemainingMs(LEVEL_DURATION_SECONDS * 1000);
    setCurrentPuzzle(firstPuzzle);
    setReport(null);
    setScreen('playing');
  }, []);

  const startPractice = useCallback(
    (levelOverride?: DifficultyLevel) => {
      void enterGameFullscreen();
      const targetLevel = levelOverride ?? practiceDifficulty;
      const queue = queueRef.current!;

      sessionStartRef.current = Date.now();
      sessionEndTimeRef.current =
        sessionStartRef.current + PRACTICE_DURATION_SECONDS * 1000;
      questionStartPerfRef.current = performance.now();

      setMode('practice');
      setAttempts([]);
      setRemainingMs(PRACTICE_DURATION_SECONDS * 1000);
      setCurrentPuzzle(queue.take(targetLevel));
      setReport(null);
      setScreen('playing');
    },
    [practiceDifficulty]
  );

  const handleSelectSymbol = useCallback(
    (symbolIndex: number) => {
      if (!currentPuzzle) return;

      const nowPerf = performance.now();
      const responseTimeMs = Math.max(
        50,
        Math.round(nowPerf - questionStartPerfRef.current)
      );
      const isCorrect = symbolIndex === currentPuzzle.solution;

      const record: AttemptRecord = {
        questionNumber: attemptsRef.current.length + 1,
        puzzle: currentPuzzle,
        selectedSymbolIndex: symbolIndex,
        isCorrect,
        responseTimeMs,
        difficultyAtAttempt: currentPuzzle.difficulty,
        timestampMs: Date.now(),
      };

      const updatedAttempts = [...attemptsRef.current, record];
      setAttempts(updatedAttempts);

      if (mode === 'assessment') {
        const nextPuzzle = queueRef.current!.take(challengeLevel);
        questionStartPerfRef.current = performance.now();
        setCurrentPuzzle(nextPuzzle);
      } else {
        const nextPuzzle = queueRef.current!.take(practiceDifficulty);
        questionStartPerfRef.current = performance.now();
        setCurrentPuzzle(nextPuzzle);
      }
    },
    [challengeLevel, currentPuzzle, mode, practiceDifficulty]
  );

  useEffect(() => {
    if (screen !== 'playing') exitGameFullscreen();
  }, [screen]);

  const totalDurationMs =
    (mode === 'assessment' ? LEVEL_DURATION_SECONDS : PRACTICE_DURATION_SECONDS) * 1000;
  const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const timerPct = Math.max(0, Math.min(100, (remainingMs / totalDurationMs) * 100));
  const warnThreshold = mode === 'assessment' ? 30 : 15;
  const critThreshold = mode === 'assessment' ? 15 : 8;
  const timerStateClass =
    remainingSeconds <= critThreshold
      ? 'is-critical'
      : remainingSeconds <= warnThreshold
        ? 'is-warning'
        : '';

  return (
    <div className="app-shell">
      <main id="main-content" className="main-content" tabIndex={-1}>
        {screen === 'briefing' && (
          <BriefingScreen
            onStartAssessment={() => startAssessment('easy')}
            onStartPractice={() => startPractice()}
          />
        )}

        {screen === 'playing' && currentPuzzle && (
          <>
            <div className={`deductive-timer-bar ${timerStateClass}`}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="13" r="8" />
                <path d="M12 9v4l2.5 1.5" />
                <path d="M9 2h6" />
              </svg>
              <div
                className="deductive-timer-track"
                role="progressbar"
                aria-label="Time remaining"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(timerPct)}
                aria-valuetext={formatCountdown(remainingSeconds)}
              >
                <div className="deductive-timer-fill" style={{ width: `${timerPct.toFixed(2)}%` }} />
              </div>
            </div>
            <PuzzleStage
              puzzle={currentPuzzle}
              onSelectSymbol={handleSelectSymbol}
            />
          </>
        )}

        {screen === 'report' && report && (
          <ReportView
            report={report}
            level={challengeLevel}
            onStartLevel={(lvl) => startAssessment(lvl)}
          />
        )}
      </main>
    </div>
  );
}

export default App;
