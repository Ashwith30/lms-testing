import { enterGameFullscreen, exitGameFullscreen } from '../../../shared/fullscreen.js';
import { openQuestionHistory } from '../../../shared/question-history.js';
import { LEVEL_BLOCK_SIZE, newLevelProgress, recordLevelAttempt } from '../../../shared/progression.js';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import Header from './components/Header.jsx';
import InstructionsScreen from './components/InstructionsScreen.jsx';
import GameScreen from './components/GameScreen.jsx';
import ResultsScreen from './components/ResultsScreen.jsx';
import {
  STORAGE_KEY,
  TOTAL_TIME_SECONDS,
  OPTION_LETTERS,
  STAGES,
  generateQuestionForStage,
} from './utils/puzzleEngine.js';

function loadBestScore() {
  try {
    return Number(localStorage.getItem(STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function saveBestScore(val) {
  try {
    localStorage.setItem(STORAGE_KEY, String(val));
  } catch {
    // Ignore storage limitations
  }
}

const INITIAL_LEVEL_COUNTS = { 1: 0, 2: 0, 3: 0 };
const PRACTICE_TIME_SECONDS = 60;
const LEVEL_TIME_SECONDS = 120;

function createQuestion(level, qIndex, practice, seen) {
  const stageIdx = practice ? 0 : (level - 1) * 2 + (qIndex % 2);
  const stage = STAGES[Math.min(stageIdx, STAGES.length - 1)];
  return generateQuestionForStage(stage, seen);
}

export default function App() {
  const [screen, setScreen] = useState('instructions');
  const [practice, setPractice] = useState(false);
  const [challengeLevel, setChallengeLevel] = useState(1);
  const [progress, setProgress] = useState(newLevelProgress);
  const [bestScore, setBestScore] = useState(loadBestScore);
  const [timeLeft, setTimeLeft] = useState(LEVEL_TIME_SECONDS);
  const [timeLeftMs, setTimeLeftMs] = useState(LEVEL_TIME_SECONDS * 1000);
  const [elapsedMs, setElapsedMs] = useState(0);
  const sessionStartRef = useRef(0);
  const sessionEndRef = useRef(0);
  const [solved, setSolved] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [questionNumber, setQuestionNumber] = useState(1);
  const [levelSolvedCounts, setLevelSolvedCounts] = useState(INITIAL_LEVEL_COUNTS);
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [inputLocked, setInputLocked] = useState(false);
  const [selectedOption, setSelectedOption] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const feedbackTimeoutRef = useRef(null);
  const [seenQuestions] = useState(() => openQuestionHistory("switch"));

  const clearFeedbackTimeout = useCallback(() => {
    if (feedbackTimeoutRef.current) {
      clearTimeout(feedbackTimeoutRef.current);
      feedbackTimeoutRef.current = null;
    }
  }, []);

  const startSession = useCallback((isPractice, targetLevel = 1) => {
    void enterGameFullscreen();
    clearFeedbackTimeout();
    const lvl = isPractice ? 1 : Math.max(1, Math.min(3, targetLevel));
    const initialProgress = { ...newLevelProgress(), level: lvl };
    const durationSec = isPractice ? PRACTICE_TIME_SECONDS : LEVEL_TIME_SECONDS;
    const now = Date.now();
    sessionStartRef.current = now;
    sessionEndRef.current = now + durationSec * 1000;
    setElapsedMs(0);
    setPractice(isPractice);
    setChallengeLevel(lvl);
    setProgress(initialProgress);
    setTimeLeft(durationSec);
    setTimeLeftMs(durationSec * 1000);
    setSolved(0);
    setMistakes(0);
    setQuestionNumber(1);
    setLevelSolvedCounts(INITIAL_LEVEL_COUNTS);
    setCurrentQuestion(createQuestion(lvl, 0, isPractice, seenQuestions));
    setInputLocked(false);
    setSelectedOption(null);
    setFeedback(null);
    setScreen('game');
  }, [clearFeedbackTimeout, seenQuestions]);

  const finishChallenge = useCallback(
    (finalSolved, isPractice = false) => {
      clearFeedbackTimeout();
      setInputLocked(true);
      const maxMs = (isPractice ? PRACTICE_TIME_SECONDS : LEVEL_TIME_SECONDS) * 1000;
      setElapsedMs(Math.min(maxMs, Math.max(0, Date.now() - sessionStartRef.current)));
      if (!isPractice) {
        setBestScore((prevBest) => {
          const updated = Math.max(prevBest, finalSolved);
          if (updated !== prevBest) saveBestScore(updated);
          return updated;
        });
      }
      setScreen('results');
    },
    [clearFeedbackTimeout]
  );

  useEffect(() => {
    if (screen !== 'game') return undefined;

    const tick = () => {
      const remaining = Math.max(0, sessionEndRef.current - Date.now());
      setTimeLeftMs(remaining);
      setTimeLeft(Math.max(0, Math.ceil(remaining / 1000)));
    };

    tick();
    const intervalId = setInterval(tick, 200);
    return () => clearInterval(intervalId);
  }, [screen]);

  useEffect(() => {
    if (screen === 'game' && timeLeftMs === 0) {
      finishChallenge(solved, practice);
    }
  }, [screen, practice, timeLeftMs, solved, finishChallenge]);

  useEffect(() => () => clearFeedbackTimeout(), [clearFeedbackTimeout]);

  useEffect(() => {
    if (screen !== 'game') exitGameFullscreen();
  }, [screen]);

  const loadNextQuestion = useCallback((nextNum) => {
    setQuestionNumber(nextNum);
    setCurrentQuestion(createQuestion(challengeLevel, nextNum - 1, practice, seenQuestions));
    setSelectedOption(null);
    setFeedback(null);
    setInputLocked(false);
  }, [challengeLevel, practice, seenQuestions]);

  const handleSelectOption = useCallback((option) => {
    if (inputLocked || screen !== 'game' || timeLeft <= 0 || !currentQuestion) return;

    setInputLocked(true);
    const { isCorrect, letter } = option;
    if (isCorrect) {
      setSolved(count => count + 1);
      setLevelSolvedCounts(counts => ({ ...counts, [challengeLevel]: counts[challengeLevel] + 1 }));
    } else {
      setMistakes(count => count + 1);
    }
    setSelectedOption({ letter, status: 'neutral' });
    setFeedback(null);

    const nextNum = questionNumber + 1;
    feedbackTimeoutRef.current = setTimeout(() => loadNextQuestion(nextNum), 200);
  }, [challengeLevel, currentQuestion, inputLocked, loadNextQuestion, questionNumber, screen, timeLeft]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (screen !== 'game' || inputLocked || !currentQuestion) return;
      const keyUpper = e.key.toUpperCase();
      let matched = null;
      if (OPTION_LETTERS.includes(keyUpper)) {
        matched = currentQuestion.options.find((o) => o.letter === keyUpper);
      } else if (/^[1-4]$/.test(e.key)) {
        matched = currentQuestion.options.find((o) => String(o.number) === e.key);
      }
      if (matched) handleSelectOption(matched);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, inputLocked, currentQuestion, handleSelectOption]);

  return (
    <div className="app-shell">
      <Header
        screen={screen}
        solved={solved}
        practice={practice}
        progress={progress}
        blockSize={LEVEL_BLOCK_SIZE}
        timeLeft={timeLeft}
        onBackToInstructions={() => {
          clearFeedbackTimeout();
          setScreen('instructions');
        }}
        onRestart={() => startSession(practice)}
      />

      <main className="main-wrap">
        {screen === 'instructions' && (
          <InstructionsScreen bestScore={bestScore} onPractice={() => startSession(true, 1)} onStart={() => startSession(false, 1)} />
        )}

        {screen === 'game' && (() => {
          const totalMs = (practice ? PRACTICE_TIME_SECONDS : LEVEL_TIME_SECONDS) * 1000;
          const pct = Math.max(0, Math.min(100, (timeLeftMs / totalMs) * 100));
          const warnSec = practice ? 15 : 30;
          const critSec = practice ? 8 : 15;
          const stateCls = timeLeft <= critSec ? 'is-critical' : timeLeft <= warnSec ? 'is-warning' : '';
          return (
            <>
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
                >
                  <div className="arcade-timer-fill" style={{ width: `${pct.toFixed(2)}%` }} />
                </div>
              </div>
              <GameScreen
                question={currentQuestion}
                questionNumber={questionNumber}
                inputLocked={inputLocked}
                feedback={feedback}
                selectedOption={selectedOption}
                onSelectOption={handleSelectOption}
                onNextPractice={practice && feedback ? () => loadNextQuestion(progress) : null}
              />
            </>
          );
        })()}

        {screen === 'results' && (
          <ResultsScreen
            practice={practice}
            level={challengeLevel}
            solved={solved}
            mistakes={mistakes}
            elapsedMs={elapsedMs}
            onStartLevel={(lvl) => startSession(false, lvl)}
          />
        )}
      </main>
    </div>
  );
}
