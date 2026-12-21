import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Clock, ChevronLeft, ChevronRight, Bookmark, Maximize, Minimize, PanelRightOpen, PanelRightClose, X, PauseCircle, MonitorX, Layers } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { testService } from '../../services/testService';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Test, Question, Attempt, ViolationLog, ViolationType, AttemptPaperState, ViolationResult } from '../../types';
import { Logo } from '../../components/ui/Logo';
import { CodeWorkspace } from '../../components/student/CodeWorkspace';
import { useMalpracticeLockdown } from '../../hooks/useMalpracticeLockdown';
import { useDeviceDetection } from '../../hooks/useDeviceDetection';
import { 
  loadCocoModel, 
  detectObjectsInFrame, 
  captureVideoSnapshotBlob,
  uploadSnapshotFile
} from '../../services/proctoringService';
import { syncService, SyncStatus } from '../../services/syncService';
import { ProctoringOverlay } from '../../components/student/ProctoringOverlay';
import { FullscreenWarningModal } from '../../components/student/FullscreenWarningModal';
import { SubmitAnalysisModal } from '../../components/student/SubmitAnalysisModal';
import { DetectedObject } from '@tensorflow-models/coco-ssd';
import pLogoWatermark from '../../assets/p-logo-transparent-bg.png';

const SNAPSHOTS_ENABLED = false;

export const TestAttempt = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const queryScheduleId = searchParams.get('scheduleId') || undefined;
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();

  const { isMobile, isTablet, isTouchDevice } = useDeviceDetection();

  const [test, setTest] = useState<Test | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  
  const [currentIdx, setCurrentIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFullscreenModal, setShowFullscreenModal] = useState(false);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  // Strikes are counted by the server; these mirror its answers
  const [violations, setViolations] = useState(0);
  const [violationLogs, setViolationLogs] = useState<ViolationLog[]>([]);
  const [maxViolations, setMaxViolations] = useState(5);
  const [pauseAt, setPauseAt] = useState(3);
  const [isPaused, setIsPaused] = useState(false);
  const [paperState, setPaperState] = useState<AttemptPaperState | null>(null);
  const [sectionTimeLeft, setSectionTimeLeft] = useState<number | null>(null);
  const [showNextSectionConfirm, setShowNextSectionConfirm] = useState(false);
  const [multipleScreens, setMultipleScreens] = useState(false);
  const serverOffsetMsRef = useRef(0);
  const textSaveTimersRef = useRef<Record<string, number>>({});
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');

  // AI Camera Proctoring State
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [isAiReady, setIsAiReady] = useState(false);
  const [personCount, setPersonCount] = useState(1);
  const [phoneDetected, setPhoneDetected] = useState(false);
  const [predictions, setPredictions] = useState<DetectedObject[]>([]);
  const [lastAnalysisTime, setLastAnalysisTime] = useState<number>(Date.now());
  const [showRightPanel, setShowRightPanel] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const aiIntervalRef = useRef<any>(null);

  // Consecutive counters to avoid transient false alarms
  const missingFaceStreakRef = useRef(0);
  const multipleFaceStreakRef = useRef(0);
  const phoneStreakRef = useRef(0);
  const isDetectingRef = useRef(false);
  const lastGlobalViolationTimeRef = useRef(0);

  // Fullscreen tracking refs
  const hasEnteredFullscreenRef = useRef(false);
  const isSubmittingRef = useRef(false);
  isSubmittingRef.current = isSubmitting;

  // Ref tracking current violation logs & counts for async callbacks
  const violationsRef = useRef(violations);
  violationsRef.current = violations;
  const violationLogsRef = useRef(violationLogs);
  violationLogsRef.current = violationLogs;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  const testRef = useRef(test);
  testRef.current = test;
  const questionsRef = useRef(questions);
  questionsRef.current = questions;
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const handleAutoSubmitRef = useRef<() => Promise<void>>(async () => {});
  const finishAfterServerSubmitRef = useRef<(attemptId: string) => Promise<void>>(async () => {});

  // Dedicated media stream track cleanup helper
  const stopAllMediaTracks = useCallback(() => {
    if (aiIntervalRef.current) {
      clearInterval(aiIntervalRef.current);
      aiIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {
          console.warn('Track stop warning:', e);
        }
      });
      streamRef.current = null;
    }
    setStream(null);
    setCameraActive(false);
  }, []);

  // Safe Fullscreen helpers (returns true on success, false if blocked by browser gesture rules)
  const enterFullscreenSafe = async (): Promise<boolean> => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if ((el as any).webkitRequestFullscreen) {
        await (el as any).webkitRequestFullscreen();
      } else if ((el as any).mozRequestFullScreen) {
        await (el as any).mozRequestFullScreen();
      } else if ((el as any).msRequestFullscreen) {
        await (el as any).msRequestFullscreen();
      }
      setIsFullscreen(true);
      hasEnteredFullscreenRef.current = true;
      setShowFullscreenModal(false);
      return true;
    } catch (err) {
      console.warn('Fullscreen request could not be fulfilled without user gesture:', err);
      return false;
    }
  };

  const exitFullscreenSafe = async () => {
    try {
      if (document.fullscreenElement || (document as any).webkitFullscreenElement) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if ((document as any).webkitExitFullscreen) {
          await (document as any).webkitExitFullscreen();
        }
      }
      setIsFullscreen(false);
    } catch (err) {
      console.warn('Exit fullscreen warning:', err);
    }
  };

  const toggleFullscreen = async () => {
    const isFs = !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
    if (isFs) {
      if (test?.settings?.fullscreenRequired) {
        toast('Fullscreen mode is mandatory for this proctored assessment.', 'error');
        return;
      }
      await exitFullscreenSafe();
    } else {
      await enterFullscreenSafe();
    }
  };

  // Subscribe to sync service status
  useEffect(() => {
    const unsubscribe = syncService.subscribeStatus((status) => {
      setSyncStatus(status);
    });
    return unsubscribe;
  }, []);

  const cameraReportTimesRef = useRef<Record<string, number>>({});
  const pendingViolationsRef = useRef<{ type: ViolationType; reason: string; severity: string; snapshotUrl?: string }[]>([]);

  // Apply the server's decision about a strike (warn, pause, auto-submit)
  const applyViolationResult = useCallback((result: ViolationResult, reason: string) => {
    setViolations(result.strikes);
    if (result.submitAt) setMaxViolations(result.submitAt);
    if (result.pauseAt) setPauseAt(result.pauseAt);
    if (result.action === 'warn') {
      toast(`Warning: ${reason} (strike ${result.strikes} of ${result.submitAt ?? maxViolations})`, 'error');
    } else if (result.action === 'paused') {
      setIsPaused(true);
    } else if (result.action === 'auto_submitted' && attemptRef.current) {
      toast('Strike limit reached. Your test has been submitted.', 'error');
      finishAfterServerSubmitRef.current(attemptRef.current.id);
    }
  }, [toast, maxViolations]);

  // 1. Report a proctoring event; the server counts strikes and decides what happens
  const registerViolation = useCallback(async (type: ViolationType, reason: string, severity: 'low' | 'medium' | 'high' | 'critical' = 'high') => {
    if (isSubmittingRef.current || !attemptRef.current || isPausedRef.current) return;

    // Prevent triple-strike cascades (e.g. Alt+Tab triggering FULLSCREEN_EXIT + WINDOW_BLUR + TAB_SWITCH simultaneously)
    const nowMs = Date.now();
    if (
      (type === 'FULLSCREEN_EXIT' || type === 'WINDOW_BLUR' || type === 'TAB_SWITCH') &&
      nowMs - lastGlobalViolationTimeRef.current < 3000
    ) {
      return;
    }
    lastGlobalViolationTimeRef.current = nowMs;
    // Camera events are log-only: report each kind at most once every 2 minutes, without a snapshot, to keep server load low
    const isCameraEvent = type === 'FACE_MISSING' || type === 'MULTIPLE_FACES' || type === 'PHONE_DETECTED';
    if (isCameraEvent) {
      const last = cameraReportTimesRef.current[type] ?? 0;
      if (nowMs - last < 120000) return;
      cameraReportTimesRef.current[type] = nowMs;
    }
    const attemptId = attemptRef.current.id;

    let snapshotUrl: string | undefined;
    // Snapshot uploads are off: they added a lot of server load during large exams
    if (SNAPSHOTS_ENABLED && !isCameraEvent && videoRef.current && navigator.onLine) {
      try {
        const blob = await captureVideoSnapshotBlob(videoRef.current);
        if (blob) snapshotUrl = await uploadSnapshotFile(attemptId, blob);
      } catch (err) {
        console.warn('Snapshot upload failed:', err);
      }
    }

    const newLog: ViolationLog = {
      id: `viol-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      timestamp: new Date().toISOString(),
      type,
      reason,
      snapshotUrl,
      severity
    };
    setViolationLogs((logs) => [...logs, newLog]);

    try {
      const result = await testService.reportViolation(attemptId, { type, reason, severity, snapshotUrl });
      applyViolationResult(result, reason);
    } catch {
      // Offline: keep it and send it when the connection is back
      pendingViolationsRef.current.push({ type, reason, severity, snapshotUrl });
      toast(`Warning: ${reason}`, 'error');
    }
  }, [toast, applyViolationResult]);

  // Retry violations that could not be sent while offline
  useEffect(() => {
    const timer = window.setInterval(async () => {
      const attemptId = attemptRef.current?.id;
      if (!attemptId || !navigator.onLine || pendingViolationsRef.current.length === 0) return;
      const pending = [...pendingViolationsRef.current];
      pendingViolationsRef.current = [];
      for (const item of pending) {
        try {
          const result = await testService.reportViolation(attemptId, item);
          applyViolationResult(result, item.reason);
          if (result.action === 'auto_submitted') break;
        } catch {
          pendingViolationsRef.current.push(item);
        }
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, [applyViolationResult]);

  const reloadReportedRef = useRef(false);
  const registerViolationRef = useRef(registerViolation);
  registerViolationRef.current = registerViolation;

  // 2. Malpractice Lockdown Hook
  useMalpracticeLockdown({
    isActive: !isSubmitting && attempt !== null && !isPaused,
    liteMode: isTouchDevice,
    onViolation: (type, reason) => {
      registerViolation(type, reason, 'high');
    }
  });

  // 3. Initialize test & attempt
  useEffect(() => {
    const init = async () => {
      if (!id || !user?.id) return;
      try {
        const testData = await testService.getTestDetails(id);
        if (!testData) throw new Error('Test not found');

        const schedule = await testService.getTestSchedule(id, queryScheduleId);
        if (schedule) {
          const nowMs = Date.now();
          const startMs = Date.parse(schedule.startTime);
          const endMs = Date.parse(schedule.endTime);
          if (!Number.isNaN(startMs) && nowMs < startMs) {
            throw new Error('This test has not started yet.');
          }
          if (!Number.isNaN(endMs) && nowMs > endMs) {
            throw new Error('This test session has already expired.');
          }
        } else {
          throw new Error('This test is not currently scheduled.');
        }

        const effectiveScheduleId = schedule?.id || queryScheduleId;
        const attemptData = await testService.startAttempt(user.id, id, effectiveScheduleId);

        if (attemptData.status === 'submitted' || attemptData.status === 'auto_submitted') {
          navigate(`/student/results/${attemptData.id}`);
          return;
        }

        // This student's own paper and timers, decided by the server
        const paper = await testService.getAttemptPaper(attemptData.id);
        const testQuestions = paper.questions;
        if (paper.serverTime) {
          serverOffsetMsRef.current = Date.parse(paper.serverTime) - Date.now();
        }
        const { questions: _ignored, ...state } = paper;
        void _ignored;
        setPaperState(state);
        setViolations(paper.strikes ?? 0);
        if (paper.submitAt) setMaxViolations(paper.submitAt);
        if (paper.pauseAt) setPauseAt(paper.pauseAt);
        setIsPaused(paper.status === 'paused');
        const startIdx = testQuestions.findIndex((q) => (q.sectionIndex ?? 0) === (paper.currentSectionIndex ?? 0));
        if (startIdx > 0) setCurrentIdx(startIdx);

        // A page reload during the exam counts as a strike
        const openKey = `lms_exam_open_${attemptData.id}`;
        const navEntry = performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined;
        if (sessionStorage.getItem(openKey) && navEntry?.type === 'reload' && !reloadReportedRef.current) {
          reloadReportedRef.current = true;
          attemptRef.current = attemptData;
          setTimeout(() => registerViolationRef.current('PAGE_RELOAD', 'The test page was reloaded'), 1500);
        }
        sessionStorage.setItem(openKey, '1');

        // Restore & merge locally cached offline answers and flush any pending queue
        const cachedLocalAnswers = syncService.getLocalAnswers(attemptData.id);
        const mergedAnswers: Record<string, any> = { ...(attemptData.answers || {}) };
        if (cachedLocalAnswers) {
          for (const [qId, localAns] of Object.entries(cachedLocalAnswers)) {
            const serverAns = mergedAnswers[qId];
            const localTextIsNewer = !!localAns?.textAnswer && localAns.textAnswer !== serverAns?.textAnswer;
            if (!serverAns || (!serverAns.selectedOption && localAns?.selectedOption) || localAns?.status === 'marked' || localTextIsNewer) {
              mergedAnswers[qId] = { ...serverAns, ...localAns };
            }
            if (localTextIsNewer) {
              // Typed just before the reload and not saved yet
              syncService.syncAnswerDirect(attemptData.id, qId, null, localAns.status, undefined, undefined, undefined, localAns.textAnswer);
            }
          }
        }
        // Mark first question as visited if not already answered/marked
        if (testQuestions.length > 0) {
          const firstQId = testQuestions[0].id;
          const firstStatus = mergedAnswers[firstQId]?.status;
          if (!firstStatus || firstStatus === 'not_visited') {
            mergedAnswers[firstQId] = { questionId: firstQId, selectedOption: null, ...mergedAnswers[firstQId], status: 'visited' as const };
          }
        }
        const hydratedAttempt = { ...attemptData, answers: mergedAnswers };
        syncService.saveAnswerLocal(attemptData.id, mergedAnswers);
        syncService.flushQueue();

        setTest(testData);
        setQuestions(testQuestions);
        setAttempt(hydratedAttempt);
        setViolationLogs(attemptData.violationLogs || []);

      } catch (e: any) {
        toast(e.message, 'error');
        navigate('/student/dashboard');
      }
    };
    init();
  }, [id, queryScheduleId, user, navigate, toast]);

  // 4. Initialize Camera & AI Vision Model Loop (once the test is loaded, and only if the exam uses the camera)
  const cameraWanted = test ? test.settings?.cameraEnabled !== false : null;
  useEffect(() => {
    if (cameraWanted !== true) return;
    let isMounted = true;

    const startCameraAndAI = async () => {
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false
        });

        // Ensure we cleanly terminate track if unmounted or submitting in the interim
        if (!isMounted || isSubmittingRef.current) {
          mediaStream.getTracks().forEach((t) => {
            try { t.stop(); } catch {}
          });
          return;
        }

        streamRef.current = mediaStream;
        setStream(mediaStream);
        setCameraActive(true);

        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          videoRef.current.play().catch(e => console.warn('Video play note:', e));
        }

        const model = await loadCocoModel();
        if (!isMounted || isSubmittingRef.current) return;
        setIsAiReady(true);

        // Run object detection loop every 800ms with in-flight lock to prevent TFJS pileup
        aiIntervalRef.current = setInterval(async () => {
          if (!videoRef.current || isSubmittingRef.current || isDetectingRef.current) return;

          // Make sure stream is playing and attached
          if (videoRef.current.srcObject !== streamRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            videoRef.current.play().catch(() => {});
          }

          if (videoRef.current.readyState < 2 || videoRef.current.videoWidth === 0) return;

          isDetectingRef.current = true;
          try {
            const res = await detectObjectsInFrame(videoRef.current, model);
            if (!isMounted || !res.isReady || isSubmittingRef.current) return;

            setPredictions(res.predictions);
            setLastAnalysisTime(Date.now());
            setPersonCount(res.personCount);
            setPhoneDetected(res.phoneDetected);

            // Evaluation with confirmation streak + repeat cooldown (fires every 3/2 consecutive misses after reset):
            // A. Missing Face: requires 10 consecutive cycles (~8s) so looking down at rough work is not a strike
            if (res.personCount === 0) {
              missingFaceStreakRef.current += 1;
              if (missingFaceStreakRef.current >= 10) {
                missingFaceStreakRef.current = 0;
                registerViolationRef.current('FACE_MISSING', 'Face not detected in camera feed (candidate stepped away or looked away)');
              }
            } else {
              missingFaceStreakRef.current = 0;
            }

            // B. Multiple faces: removed (2026-12-21). In crowded labs it fired constantly on neighbours.

            // C. Mobile Phone: requires 2 consecutive cycles (~1.6s)
            if (res.phoneDetected) {
              phoneStreakRef.current += 1;
              if (phoneStreakRef.current >= 2) {
                phoneStreakRef.current = 0;
                registerViolationRef.current('PHONE_DETECTED', 'Mobile phone detected in camera view');
              }
            } else {
              phoneStreakRef.current = 0;
            }
          } finally {
            isDetectingRef.current = false;
          }
        }, 800);

      } catch (err) {
        console.warn('Camera initialization error:', err);
      }
    };

    startCameraAndAI();

    return () => {
      isMounted = false;
      stopAllMediaTracks();
    };
  }, [stopAllMediaTracks, cameraWanted]);

  // Ensure video element receives stream whenever attempt loads and DOM mounts
  useEffect(() => {
    if (videoRef.current && stream && videoRef.current.srcObject !== stream) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(() => {});
    }
  }, [attempt, stream]);

  // 5. Timers (overall and current section), both from server deadlines
  const refreshPaperState = useCallback(async () => {
    const activeAttempt = attemptRef.current;
    if (!activeAttempt || isSubmittingRef.current) return;
    try {
      const state = await testService.getAttemptState(activeAttempt.id);
      if (state.status === 'submitted' || state.status === 'auto_submitted') {
        finishAfterServerSubmitRef.current(activeAttempt.id);
        return;
      }
      if (state.serverTime) serverOffsetMsRef.current = Date.parse(state.serverTime) - Date.now();
      setPaperState((prev) => {
        if (prev && state.currentSectionIndex !== prev.currentSectionIndex) {
          // The server moved on to the next section: jump to its first question
          const idx = questionsRef.current.findIndex((q) => (q.sectionIndex ?? 0) === (state.currentSectionIndex ?? 0));
          if (idx >= 0) setCurrentIdx(idx);
        }
        return state;
      });
      setViolations(state.strikes ?? 0);
      setIsPaused(state.status === 'paused');
    } catch (err) {
      console.warn('State refresh failed:', err);
    }
  }, []);

  // Paused with auto-resume: count down, then ask the server (which resumes it on that poll)
  const [resumeCountdown, setResumeCountdown] = useState<number | null>(null);
  const localPauseStartRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isPaused) {
      localPauseStartRef.current = null;
      setResumeCountdown(null);
      return;
    }
    if (localPauseStartRef.current === null) localPauseStartRef.current = Date.now();
    const wait = paperState?.autoResumeSeconds ?? 0;
    if (!wait) return;
    const tick = () => {
      const start = paperState?.pausedAt ? Date.parse(paperState.pausedAt) - serverOffsetMsRef.current : localPauseStartRef.current!;
      const left = Math.max(0, Math.ceil(wait - (Date.now() - start) / 1000));
      setResumeCountdown(left);
      if (left === 0) refreshPaperState();
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [isPaused, paperState?.autoResumeSeconds, paperState?.pausedAt, refreshPaperState]);

  // Poll the server: quickly while paused (to notice the trainer resuming), slowly otherwise
  useEffect(() => {
    if (!attempt) return;
    const timer = window.setInterval(refreshPaperState, isPaused ? 8000 : 60000);
    return () => window.clearInterval(timer);
  }, [attempt?.id, isPaused, refreshPaperState]);

  useEffect(() => {
    if (!attempt || !paperState?.expiresAt) return;
    const expiresAtMs = Date.parse(paperState.expiresAt);
    const currentSection = paperState.sequentialSections
      ? paperState.sections?.[paperState.currentSectionIndex ?? 0]
      : undefined;
    const sectionEndsMs = currentSection?.endsAt ? Date.parse(currentSection.endsAt) : null;
    const serverNow = () => Date.now() + serverOffsetMsRef.current;
    let sectionRefreshRequested = false;

    const tick = () => {
      const remaining = Math.max(0, Math.floor((expiresAtMs - serverNow()) / 1000));
      setTimeLeft(remaining);
      if (sectionEndsMs !== null) {
        const sectionRemaining = Math.max(0, Math.floor((sectionEndsMs - serverNow()) / 1000));
        setSectionTimeLeft(sectionRemaining);
        if (sectionRemaining <= 0 && !sectionRefreshRequested) {
          sectionRefreshRequested = true;
          toast('Time is up for this section. Moving to the next section.', 'info');
          refreshPaperState();
        }
      } else {
        setSectionTimeLeft(null);
      }
      if (remaining <= 0 && !isSubmittingRef.current && !isPausedRef.current) {
        toast('Time is up! Submitting your assessment...', 'info');
        handleAutoSubmitRef.current();
      }
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [attempt?.id, paperState, toast, refreshPaperState]);

  // 5b. Second screen check (Chrome / Edge report this through window.screen.isExtended)
  useEffect(() => {
    if (!attempt || isTouchDevice) return;
    const scr = window.screen as Screen & {
      isExtended?: boolean;
      addEventListener?: (type: string, cb: () => void) => void;
      removeEventListener?: (type: string, cb: () => void) => void;
    };
    if (typeof scr.isExtended !== 'boolean') return;
    let lastReported = 0;
    const check = () => {
      const extended = !!scr.isExtended;
      setMultipleScreens(extended);
      if (extended && !isPausedRef.current && Date.now() - lastReported > 60000) {
        lastReported = Date.now();
        registerViolationRef.current('MULTIPLE_SCREENS', 'A second screen is connected');
      }
    };
    check();
    const timer = window.setInterval(check, 5000);
    scr.addEventListener?.('change', check);
    return () => {
      window.clearInterval(timer);
      scr.removeEventListener?.('change', check);
    };
  }, [attempt?.id, isTouchDevice]);

  // 5c. Side panel check: a browser side panel (Gemini, Copilot, etc.) narrows the page while the window stays the same width
  useEffect(() => {
    if (!attempt || isTouchDevice) return;
    const baseline = {
      gap: window.outerWidth - window.innerWidth,
      dpr: window.devicePixelRatio,
    };
    let lastReported = 0;
    const check = () => {
      if (window.devicePixelRatio !== baseline.dpr) {
        // Zoom changed: start measuring again from here
        baseline.gap = window.outerWidth - window.innerWidth;
        baseline.dpr = window.devicePixelRatio;
        return;
      }
      const gap = window.outerWidth - window.innerWidth;
      if (gap - baseline.gap > 200 && document.hasFocus() && !isPausedRef.current && Date.now() - lastReported > 60000) {
        lastReported = Date.now();
        registerViolationRef.current('SIDE_PANEL_SUSPECTED', 'The page got narrower: a browser side panel (such as an AI assistant) may be open');
      }
    };
    const timer = window.setInterval(check, 3000);
    window.addEventListener('resize', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', check);
    };
  }, [attempt?.id, isTouchDevice]);

  // 6. Fullscreen lockdown & re-entry manager
  useEffect(() => {
    const checkIsFullscreen = () => {
      return !!(
        document.fullscreenElement || 
        (document as any).webkitFullscreenElement || 
        (document as any).mozFullScreenElement || 
        (document as any).msFullscreenElement
      );
    };

    const initialFs = checkIsFullscreen();
    setIsFullscreen(initialFs);

    if (test?.settings?.fullscreenRequired && !isTouchDevice) {
      if (initialFs) {
        hasEnteredFullscreenRef.current = true;
        setShowFullscreenModal(false);
      } else {
        // Try auto requesting fullscreen; if blocked without user gesture, show modal cleanly
        enterFullscreenSafe().then((ok) => {
          if (!ok) {
            setShowFullscreenModal(true);
          }
        });
      }
    }

    const handleFullscreenChange = () => {
      const current = checkIsFullscreen();
      setIsFullscreen(current);
      
      if (!test?.settings?.fullscreenRequired || isTouchDevice) return;

      if (current) {
        hasEnteredFullscreenRef.current = true;
        setShowFullscreenModal(false);
      } else if (!isSubmittingRef.current) {
        setShowFullscreenModal(true);
        // Only trigger violation if student was legitimately in fullscreen previously
        if (hasEnteredFullscreenRef.current) {
          registerViolationRef.current('FULLSCREEN_EXIT', 'Fullscreen mode was exited', 'critical');
        }
      }
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, [test?.settings?.fullscreenRequired, isTouchDevice]);

  const handleReEnterFullscreen = async () => {
    await enterFullscreenSafe();
  };

  // 7. Answer Selection, Clearing & Direct Online Sync
  const handleAnswerSelect = (option: string) => {
    if (!attempt || !questions[currentIdx]) return;
    
    const qId = questions[currentIdx].id;
    const newAnswers = {
      ...attempt.answers,
      [qId]: { ...attempt.answers[qId], questionId: qId, selectedOption: option as any, status: 'answered' as const }
    };
    
    setAttempt({ ...attempt, answers: newAnswers });
    syncService.saveAnswerLocal(attempt.id, newAnswers);
    
    syncService.syncAnswerDirect(attempt.id, qId, option, 'answered');
  };

  // Fill in the blank / written answers: save locally at once, send to the server after a short pause in typing
  const handleTextAnswerChange = (qId: string, text: string) => {
    if (!attempt || isPaused) return;
    const hasText = text.trim().length > 0;
    const prevStatus = attempt.answers[qId]?.status;
    const nextStatus = prevStatus === 'marked' ? 'marked' : hasText ? 'answered' : 'visited';
    const newAnswers = {
      ...attempt.answers,
      [qId]: { ...(attempt.answers[qId] ?? { questionId: qId, selectedOption: null }), questionId: qId, textAnswer: text, status: nextStatus as any }
    };
    setAttempt({ ...attempt, answers: newAnswers });
    syncService.saveAnswerLocal(attempt.id, newAnswers);

    const timers = textSaveTimersRef.current;
    if (timers[qId]) window.clearTimeout(timers[qId]);
    const attemptId = attempt.id;
    timers[qId] = window.setTimeout(() => {
      delete timers[qId];
      syncService.syncAnswerDirect(attemptId, qId, null, nextStatus, undefined, undefined, undefined, text);
    }, 6000);
  };

  const handleClearResponse = () => {
    if (!attempt || !questions[currentIdx]) return;
    const qId = questions[currentIdx].id;
    const isMarked = attempt.answers[qId]?.status === 'marked';
    const nextStatus = isMarked ? 'marked' : 'visited';
    const newAnswers = {
      ...attempt.answers,
      [qId]: { ...attempt.answers[qId], questionId: qId, selectedOption: null, textAnswer: null, status: nextStatus as any }
    };
    setAttempt({ ...attempt, answers: newAnswers });
    syncService.saveAnswerLocal(attempt.id, newAnswers);

    const qType = questions[currentIdx]?.type;
    const isText = qType === 'FILL_BLANK' || qType === 'SUBJECTIVE';
    syncService.syncAnswerDirect(attempt.id, qId, null, nextStatus, undefined, undefined, undefined, isText ? '' : undefined);
  };

  const handleMarkReview = () => {
    if (!attempt || !questions[currentIdx]) return;
    const qId = questions[currentIdx].id;
    const isCurrentlyMarked = attempt.answers[qId]?.status === 'marked';
    const hasAnswer = !!attempt.answers[qId]?.selectedOption || !!attempt.answers[qId]?.textAnswer?.trim();
    const newStatus = isCurrentlyMarked ? (hasAnswer ? 'answered' : 'visited') : 'marked';
    
    const newAnswers = {
      ...attempt.answers,
      [qId]: { ...attempt.answers[qId], status: newStatus as any }
    };
    
    setAttempt({ ...attempt, answers: newAnswers });
    syncService.saveAnswerLocal(attempt.id, newAnswers);

    syncService.syncAnswerDirect(attempt.id, qId, attempt.answers[qId]?.selectedOption || null, newStatus);
  };

  const isQuestionLocked = (index: number) => {
    if (!paperState?.sequentialSections) return false;
    return (questions[index]?.sectionIndex ?? 0) !== (paperState.currentSectionIndex ?? 0);
  };

  const navigateQuestion = (index: number) => {
    if (index >= 0 && index < questions.length) {
      if (isQuestionLocked(index)) {
        toast('That question is in another section. Sections are taken in order.', 'info');
        return;
      }
      if (index < currentIdx && test && !test.settings?.allowBackNavigation) {
        toast('Back navigation is disabled for this assessment.', 'info');
        return;
      }
      setCurrentIdx(index);
      
      // Mark as visited if not answered/marked
      if (attempt) {
        const qId = questions[index].id;
        const currentStatus = attempt.answers[qId]?.status;
        if (!currentStatus || currentStatus === 'not_visited') {
          const newAnswers = {
            ...attempt.answers,
            [qId]: {
              ...(attempt.answers[qId] ?? { questionId: qId, selectedOption: null }),
              status: 'visited' as const,
            },
          };
          setAttempt({ ...attempt, answers: newAnswers });
          syncService.saveAnswerLocal(attempt.id, newAnswers);
          
          syncService.syncAnswerDirect(attempt.id, qId, null, 'visited');
        }
      }
    }
  };

  // 8. Submit flows
  const flushPendingTextAnswers = () => {
    // Text typed in the last moment is sent along with the submit, so cancel the delayed saves
    Object.values(textSaveTimersRef.current).forEach((t) => window.clearTimeout(t));
    textSaveTimersRef.current = {};
  };

  const leaveExam = async (attemptId: string) => {
    stopAllMediaTracks();
    syncService.clearLocalAttempt(attemptId);
    sessionStorage.removeItem(`lms_exam_open_${attemptId}`);
    await exitFullscreenSafe();
    navigate(`/student/results/${attemptId}`);
  };

  // The server already closed the attempt (strike limit or deadline): just leave
  finishAfterServerSubmitRef.current = async (attemptId: string) => {
    if (isSubmittingRef.current) return;
    setIsSubmitting(true);
    isSubmittingRef.current = true;
    flushPendingTextAnswers();
    await leaveExam(attemptId);
  };

  const submitNow = async (isAuto: boolean) => {
    const activeAttempt = attemptRef.current;
    if (!activeAttempt || isSubmittingRef.current) return;
    setIsSubmitting(true);
    isSubmittingRef.current = true;
    flushPendingTextAnswers();
    try {
      await testService.submitAttempt(activeAttempt.id, isAuto, activeAttempt.answers);
      await leaveExam(activeAttempt.id);
    } catch (e: any) {
      const detail = e?.response?.data?.detail || '';
      if (typeof detail === 'string' && detail.toLowerCase().includes('already been submitted')) {
        await leaveExam(activeAttempt.id);
        return;
      }
      console.error('Submit failed:', e);
      toast(detail || e?.message || 'Failed to submit assessment. Please try again.', 'error');
      setIsSubmitting(false);
      isSubmittingRef.current = false;
    }
  };

  const handleAutoSubmit = async () => submitNow(true);
  handleAutoSubmitRef.current = handleAutoSubmit;

  const handleSubmitClick = () => {
    if (!attempt || isSubmitting || isPaused) return;
    setShowSubmitModal(true);
  };

  const handleConfirmFinalSubmit = async () => submitNow(false);

  const currentSectionIdx = paperState?.currentSectionIndex ?? 0;
  const sectionCount = paperState?.sections?.length ?? 0;
  const hasNextSection = !!paperState?.sequentialSections && currentSectionIdx < sectionCount - 1;

  const handleGoToNextSection = async () => {
    if (!attempt) return;
    setShowNextSectionConfirm(false);
    flushPendingTextAnswers();
    // Send any text still waiting to be saved before the section locks
    const sectionQs = questions.filter((q) => (q.sectionIndex ?? 0) === currentSectionIdx && (q.type === 'FILL_BLANK' || q.type === 'SUBJECTIVE'));
    await Promise.all(sectionQs.map((q) => {
      const ans = attempt.answers[q.id];
      return ans?.textAnswer !== undefined
        ? syncService.syncAnswerDirect(attempt.id, q.id, null, ans.status, undefined, undefined, undefined, ans.textAnswer ?? '')
        : Promise.resolve(true);
    }));
    try {
      const state = await testService.goToNextSection(attempt.id);
      setPaperState(state);
      const idx = questions.findIndex((q) => (q.sectionIndex ?? 0) === (state.currentSectionIndex ?? 0));
      if (idx >= 0) setCurrentIdx(idx);
    } catch (e: any) {
      toast(e?.response?.data?.detail || 'Could not move to the next section.', 'error');
      refreshPaperState();
    }
  };

  const handleJumpToQuestionFromModal = (index: number) => {
    setShowSubmitModal(false);
    navigateQuestion(index);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (!test || !attempt || questions.length === 0 || timeLeft === null || !paperState) {
    return <div className="h-screen flex items-center justify-center bg-slate-900 text-white font-medium">Initializing secure assessment environment...</div>;
  }

  const currentQ = questions[currentIdx];
  const currentAnswer = attempt.answers[currentQ.id];
  const currentType = (currentQ.type || 'MCQ').toUpperCase();
  const isTextQuestion = currentType === 'FILL_BLANK' || currentType === 'SUBJECTIVE';
  const isCodingQ = currentType === 'SUBJECTIVE' && /cod|program/i.test(`${currentQ?.category ?? ''} ${currentQ?.sectionTitle ?? ''}`);
  const hasCurrentAnswer = !!currentAnswer?.selectedOption || !!currentAnswer?.textAnswer?.trim();
  const sections = paperState.sections || [];
  const currentSection = sections[currentSectionIdx];
  const isLastInSection = paperState.sequentialSections
    ? (questions[currentIdx + 1]?.sectionIndex ?? -1) !== (currentQ.sectionIndex ?? 0)
    : false;
  const positionLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

  return (
    <div className="fixed inset-0 bg-slate-50 z-50 flex flex-col select-none relative overflow-hidden" ref={containerRef}>
      {/* Light Translucent Diagonal Watermark Overlay */}
      <svg 
        className="fixed inset-0 w-full h-full pointer-events-none select-none z-[15] opacity-[0.04] mix-blend-multiply" 
        aria-hidden="true"
      >
        <defs>
          <pattern 
            id="exam-diagonal-watermark" 
            width="220" 
            height="220" 
            patternUnits="userSpaceOnUse" 
            patternTransform="rotate(-30)"
          >
            <image 
              href={pLogoWatermark} 
              x="85" 
              y="60" 
              width="50" 
              height="84" 
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#exam-diagonal-watermark)" />
      </svg>

      {/* Top Bar */}
      <header className="h-14 sm:h-16 bg-slate-900 text-white flex items-center justify-between px-3 sm:px-6 shrink-0 shadow-md z-20">
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <h1 className="font-bold tracking-tight text-sm sm:text-lg hidden sm:block truncate max-w-[200px] lg:max-w-none">{test.title}</h1>
          <Logo size="sm" variant="light" className="sm:hidden" />
          <span className="text-[10px] sm:text-xs px-1.5 sm:px-2.5 py-0.5 rounded bg-blue-600/30 text-blue-400 border border-blue-500/30 font-mono shrink-0">
            {isTouchDevice ? 'Lite' : 'Proctored'}
          </span>
          
          {/* Fullscreen Button — hidden on mobile touch devices */}
          {!isTouchDevice && (
            test.settings.fullscreenRequired ? (
              <button
                type="button"
                onClick={handleReEnterFullscreen}
                className={`hidden sm:flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border transition-colors ${
                  isFullscreen 
                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40 cursor-default' 
                    : 'bg-amber-950/70 text-amber-300 border-amber-500/50 hover:bg-amber-900/80 animate-pulse cursor-pointer'
                }`}
                title={isFullscreen ? 'Fullscreen Enforced & Active' : 'Click to enter fullscreen'}
              >
                <Maximize className="h-3 w-3" />
                <span className="hidden sm:inline">{isFullscreen ? 'Fullscreen Enforced' : 'Enter Fullscreen'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={toggleFullscreen}
                className="hidden sm:flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
                title={isFullscreen ? 'Exit Fullscreen' : 'Toggle Fullscreen Mode'}
              >
                {isFullscreen ? <Minimize className="h-3 w-3" /> : <Maximize className="h-3 w-3" />}
                <span className="hidden sm:inline">{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
              </button>
            )
          )}
        </div>
        
        <div className="flex items-center gap-2 sm:gap-6">
          {/* Mobile right panel toggle */}
          <button
            type="button"
            onClick={() => setShowRightPanel(!showRightPanel)}
            className="lg:hidden flex items-center gap-1 text-xs px-2 py-1 rounded-full border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 transition-colors"
          >
            {showRightPanel ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{showRightPanel ? 'Hide Panel' : 'Palette'}</span>
          </button>

          <div className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-full font-mono text-sm sm:text-lg font-bold
            ${timeLeft < 300 ? 'bg-red-500 text-white animate-pulse' : 'bg-slate-800 text-white'}`}>
            <Clock className="h-4 w-4 sm:h-5 sm:w-5" />
            {formatTime(timeLeft)}
          </div>

          {sectionTimeLeft !== null && (
            <div
              className={`hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full font-mono text-sm font-bold ${
                sectionTimeLeft < 120 ? 'bg-amber-500 text-white animate-pulse' : 'bg-slate-800 text-slate-200'
              }`}
              title="Time left in this section"
            >
              <Layers className="h-4 w-4" />
              {formatTime(sectionTimeLeft)}
            </div>
          )}
          
          <Button 
            variant="primary" 
            className="bg-blue-600 hover:bg-blue-700 font-bold px-3 sm:px-6 shadow-md shadow-blue-600/30 text-xs sm:text-sm" 
            onClick={handleSubmitClick} 
            isLoading={isSubmitting}
          >
            <span className="hidden sm:inline">Submit Test</span>
            <span className="sm:hidden">Submit</span>
          </Button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Question Area */}
        <div className="flex-1 flex flex-col bg-white border-r border-slate-200 overflow-y-auto">
          <div className={`mx-auto w-full ${isCodingQ ? 'max-w-none p-3 sm:p-4' : 'max-w-4xl p-4 sm:p-6 lg:p-8'}`}>
            {sections.length > 1 && (
              <div className="flex flex-wrap gap-2 mb-4">
                {sections.map((sec) => {
                  const isCurrent = paperState.sequentialSections ? sec.index === currentSectionIdx : sec.index === (currentQ.sectionIndex ?? 0);
                  return (
                    <span
                      key={sec.index}
                      className={`text-xs px-3 py-1 rounded-full border font-medium ${
                        isCurrent
                          ? 'bg-blue-600 text-white border-blue-600'
                          : sec.state === 'done'
                            ? 'bg-slate-100 text-slate-400 border-slate-200 line-through'
                            : 'bg-white text-slate-600 border-slate-300'
                      }`}
                    >
                      {sec.index + 1}. {sec.title}
                      {sec.durationMinutes ? ` · ${sec.durationMinutes} min` : ''}
                    </span>
                  );
                })}
              </div>
            )}
            {currentSection?.instructions && paperState.sequentialSections && (
              <p className="mb-4 text-sm text-slate-600 bg-blue-50 border border-blue-100 rounded-lg p-3 whitespace-pre-wrap">
                {currentSection.instructions}
              </p>
            )}

            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end mb-4 sm:mb-6 pb-3 sm:pb-4 border-b gap-2">
              <div>
                <span className="text-sm font-semibold text-blue-600 uppercase tracking-wider">Question {currentIdx + 1} of {questions.length}</span>
                <span className="ml-3 text-xs bg-slate-100 text-slate-600 px-2 py-1 rounded">{currentQ.category}</span>
              </div>
              <span className="text-sm font-medium text-slate-500">
                Marks: {currentQ.marks}
                {currentQ.negativeMarks ? <span className="ml-2 text-rose-600">(−{currentQ.negativeMarks} if wrong)</span> : null}
              </span>
            </div>

            {isCodingQ && attempt && (
              <div className="grid lg:grid-cols-2 gap-4 items-start">
                <div className="lg:sticky lg:top-0 lg:max-h-[calc(100vh-260px)] lg:overflow-y-auto pr-1">
                  <h2 className="text-base font-medium text-slate-900 whitespace-pre-wrap leading-relaxed">
                    {currentQ.question}
                  </h2>
                  {(currentQ as any).mediaUrl && (
                    <img
                      src={(currentQ as any).mediaUrl}
                      alt="Question illustration"
                      className="mt-4 max-h-72 rounded-xl border border-slate-200 object-contain bg-slate-50"
                    />
                  )}
                  {(currentQ.sampleTests ?? []).map((t, i) => (
                    <div key={i} className="mt-4 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <div className="font-semibold text-slate-600 mb-1">Sample input</div>
                        <pre className="rounded-lg bg-slate-100 border border-slate-200 p-2 font-mono whitespace-pre-wrap">{t.input || '(none)'}</pre>
                      </div>
                      <div>
                        <div className="font-semibold text-slate-600 mb-1">Expected output</div>
                        <pre className="rounded-lg bg-slate-100 border border-slate-200 p-2 font-mono whitespace-pre-wrap">{t.expected}</pre>
                      </div>
                    </div>
                  ))}
                  {(currentQ.sampleTests ?? []).length > 0 && (
                    <p className="mt-2 text-xs text-slate-500">Your code is also checked on hidden test cases after you submit. Read input from standard input and print only the answer.</p>
                  )}
                </div>
                <CodeWorkspace
                  attemptId={attempt.id}
                  questionId={currentQ.id}
                  questionText={currentQ.question}
                  value={currentAnswer?.textAnswer ?? ''}
                  onChange={(v) => handleTextAnswerChange(currentQ.id, v)}
                  disabled={isPaused}
                  samples={currentQ.sampleTests ?? []}
                />
              </div>
            )}

            {!(isCodingQ && attempt) && (
            <h2 className="text-base sm:text-xl font-medium text-slate-900 mb-4 sm:mb-6 whitespace-pre-wrap leading-relaxed">
              {currentQ.question}
            </h2>
            )}

            {!(isCodingQ && attempt) && (currentQ as any).mediaUrl && (
              <div className="mb-6">
                <img
                  src={(currentQ as any).mediaUrl}
                  alt="Question illustration"
                  className="max-h-72 rounded-xl border border-slate-200 object-contain bg-slate-50"
                />
              </div>
            )}

            {currentType === 'FILL_BLANK' && (
              <div>
                <label htmlFor={`fb-${currentQ.id}`} className="block text-sm font-medium text-slate-600 mb-2">Your answer</label>
                <input
                  id={`fb-${currentQ.id}`}
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={500}
                  disabled={isPaused}
                  value={currentAnswer?.textAnswer ?? ''}
                  onChange={(e) => handleTextAnswerChange(currentQ.id, e.target.value)}
                  className="w-full rounded-xl border-2 border-slate-200 focus:border-blue-600 focus:outline-none px-4 py-3 text-base"
                  placeholder="Type the missing word or value"
                />
              </div>
            )}

            {currentType === 'SUBJECTIVE' && !(isCodingQ && attempt) && (
              <div>
                <label htmlFor={`wr-${currentQ.id}`} className="block text-sm font-medium text-slate-600 mb-2">{isCodingQ ? 'Your code' : 'Your answer'}</label>
                <textarea
                  id={`wr-${currentQ.id}`}
                  rows={isCodingQ ? 16 : 10}
                  spellCheck={!isCodingQ}
                  maxLength={isCodingQ ? 50000 : 20000}
                  disabled={isPaused}
                  value={currentAnswer?.textAnswer ?? ''}
                  onChange={(e) => handleTextAnswerChange(currentQ.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (!isCodingQ || e.key !== 'Tab' || e.shiftKey) return;
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const value = el.value.slice(0, start) + '    ' + el.value.slice(end);
                    handleTextAnswerChange(currentQ.id, value);
                    requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 4; });
                  }}
                  className={`w-full rounded-xl border-2 border-slate-200 focus:border-blue-600 focus:outline-none px-4 py-3 ${isCodingQ ? 'font-mono text-sm leading-6' : 'text-base leading-relaxed'}`}
                  placeholder={isCodingQ ? 'Write your program here. Tab indents. It saves as you type.' : 'Write your answer here. It saves as you type.'}
                />
                <p className="mt-1 text-xs text-slate-400 text-right">
                  {(currentAnswer?.textAnswer ?? '').trim() ? (currentAnswer?.textAnswer ?? '').trim().split(/\s+/).length : 0} words
                </p>
              </div>
            )}

            {!isTextQuestion && (
            <div className="space-y-3 sm:space-y-4">
              {(Object.keys(currentQ.options || {}).length > 0
                ? Object.keys(currentQ.options).filter((k) => currentQ.options[k as keyof typeof currentQ.options] !== undefined && currentQ.options[k as keyof typeof currentQ.options] !== '')
                : ['A', 'B', 'C', 'D']
              ).map((opt, position) => (
                <label 
                  key={opt} 
                  className={`flex items-center p-3 sm:p-4 rounded-xl border-2 cursor-pointer transition-all ${
                    currentAnswer?.selectedOption === opt 
                      ? 'border-blue-600 bg-blue-50 shadow-sm' 
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name={`q-${currentQ.id}`}
                    className="h-5 w-5 text-blue-600 border-slate-300 focus:ring-blue-500 cursor-pointer"
                    checked={currentAnswer?.selectedOption === opt}
                    disabled={isPaused}
                    onChange={() => handleAnswerSelect(opt)}
                  />
                  <div className="ml-4 flex-1">
                    <span className="font-semibold text-slate-900 mr-2">{positionLetters[position] ?? opt}.</span>
                    <span className="text-slate-700">{currentQ.options[opt as keyof typeof currentQ.options]}</span>
                  </div>
                </label>
              ))}
            </div>
            )}
          </div>

          <div className="mt-auto p-3 sm:p-6 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2 sm:gap-0 shrink-0 sticky bottom-0">
            <Button 
              variant="outline" 
              onClick={() => navigateQuestion(currentIdx - 1)}
              disabled={currentIdx === 0 || (!test.settings.allowBackNavigation) || isQuestionLocked(currentIdx - 1)}
              className="text-xs sm:text-sm"
            >
              <ChevronLeft className="mr-1 sm:mr-2 h-4 w-4" /> Previous
            </Button>

            <div className="flex gap-2 sm:gap-3">
              {hasCurrentAnswer && (
                <Button variant="outline" onClick={handleClearResponse} className="flex-1 sm:flex-none text-xs sm:text-sm">
                  Clear
                </Button>
              )}
              <Button variant="secondary" onClick={handleMarkReview} className="flex-1 sm:flex-none text-xs sm:text-sm">
                <Bookmark className={`mr-1 sm:mr-2 h-4 w-4 ${currentAnswer?.status === 'marked' ? 'fill-current text-amber-600' : ''}`} /> 
                {currentAnswer?.status === 'marked' ? 'Unmark' : 'Review'}
              </Button>
              <Button
                onClick={() =>
                  currentIdx === questions.length - 1
                    ? handleSubmitClick()
                    : isLastInSection && hasNextSection
                      ? setShowNextSectionConfirm(true)
                      : navigateQuestion(currentIdx + 1)
                }
                className="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 font-bold text-xs sm:text-sm"
              >
                {currentIdx === questions.length - 1
                  ? 'Review & Submit'
                  : isLastInSection && hasNextSection
                    ? 'Next section'
                    : 'Next'} <ChevronRight className="ml-1 sm:ml-2 h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* Right Side: Palette + Live AI Proctoring Feed (never use display:none on mobile so webcam decoding never pauses) */}
        <div
          className={`${
            showRightPanel
              ? 'fixed inset-0 z-30 bg-black/40 lg:static lg:bg-transparent'
              : 'fixed -right-[400px] top-0 bottom-0 w-80 opacity-0 pointer-events-none lg:static lg:opacity-100 lg:pointer-events-auto lg:w-80'
          }`}
          onClick={(e) => { if (e.target === e.currentTarget) setShowRightPanel(false); }}
        >
          <div className={`${showRightPanel ? 'absolute right-0 top-0 bottom-0 w-[300px] sm:w-80 max-w-[85vw]' : 'w-80'} bg-slate-50 shrink-0 flex flex-col overflow-y-auto border-l border-slate-200 h-full`}>
            {showRightPanel && (
              <div className="lg:hidden flex items-center justify-between p-3.5 border-b border-slate-200 bg-white sticky top-0 z-10">
                <span className="font-semibold text-sm text-slate-800">Proctoring & Palette</span>
                <button 
                  onClick={() => setShowRightPanel(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            <div className="p-4 sm:p-5 space-y-6">
            {/* Live Camera & AI Detection Widget (only when the exam uses the camera) */}
            {test.settings?.cameraEnabled === false ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <div className="flex justify-between"><span>Warnings</span><strong>{violations} of {maxViolations}</strong></div>
                <div className="flex justify-between"><span>Answers saved</span><strong>{syncStatus === 'offline' ? 'Offline: saved on this computer' : syncStatus === 'syncing' ? 'Saving…' : 'Yes'}</strong></div>
              </div>
            ) : (
            <ProctoringOverlay
              videoRef={videoRef}
              stream={stream}
              cameraActive={cameraActive}
              personCount={personCount}
              phoneDetected={phoneDetected}
              predictions={predictions}
              syncStatus={syncStatus}
              violations={violations}
              maxViolations={maxViolations}
              isAiReady={isAiReady}
              lastAnalysisTime={lastAnalysisTime}
            />
            )}

            {/* Question Palette */}
            {test.settings.enablePalette && (
              <div>
                <h3 className="font-semibold text-slate-900 mb-3 text-sm">Question Palette</h3>
                
                <div className="grid grid-cols-5 gap-2 mb-6">
                  {questions.map((q, idx) => {
                    const status = attempt.answers[q.id]?.status || 'not_visited';
                    const locked = isQuestionLocked(idx);
                    let bgColor = 'bg-white border-slate-300 text-slate-600'; // not visited
                    
                    if (status === 'answered') bgColor = 'bg-green-500 border-green-600 text-white';
                    else if (status === 'marked') bgColor = 'bg-amber-500 border-amber-600 text-white';
                    else if (status === 'visited') bgColor = 'bg-red-500 border-red-600 text-white';
                    if (locked) bgColor += ' opacity-30 cursor-not-allowed';
                    
                    return (
                      <button
                        key={q.id}
                        onClick={() => navigateQuestion(idx)}
                        title={q.sectionTitle ? `${q.sectionTitle}${locked ? ' (locked)' : ''}` : undefined}
                        className={`h-9 w-9 rounded-lg border flex items-center justify-center text-xs font-bold transition-transform hover:scale-105 ${bgColor} ${currentIdx === idx ? 'ring-2 ring-blue-600 ring-offset-2' : ''}`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 border-t border-slate-200 pt-4">
                  <div className="flex items-center gap-2">
                    <div className="w-3.5 h-3.5 rounded bg-green-500 border border-green-600"></div>
                    Answered
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3.5 h-3.5 rounded bg-red-500 border border-red-600"></div>
                    Not Answered
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3.5 h-3.5 rounded bg-white border border-slate-300"></div>
                    Not Visited
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="w-3.5 h-3.5 rounded bg-amber-500 border border-amber-600"></div>
                    Marked
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* Question Analysis & Confirmation Modal */}
      <SubmitAnalysisModal
        isOpen={showSubmitModal}
        isSubmitting={isSubmitting}
        testTitle={test.title}
        timeLeftFormatted={timeLeft !== null ? formatTime(timeLeft) : undefined}
        questions={questions}
        answers={attempt.answers}
        onConfirmSubmit={handleConfirmFinalSubmit}
        onCancel={() => setShowSubmitModal(false)}
        onJumpToQuestion={handleJumpToQuestionFromModal}
      />

      {/* Second screen banner */}
      {multipleScreens && !isPaused && (
        <div className="fixed top-16 inset-x-0 z-[60] flex justify-center px-4 pointer-events-none">
          <div className="flex items-center gap-2 bg-rose-600 text-white text-sm font-medium px-4 py-2 rounded-full shadow-lg">
            <MonitorX className="h-4 w-4" />
            A second screen is connected. Disconnect it to avoid more strikes.
          </div>
        </div>
      )}

      {/* Move to next section */}
      {showNextSectionConfirm && (
        <div className="fixed inset-0 z-[70] bg-slate-950/70 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h2 className="text-lg font-bold text-slate-900 mb-2">Go to the next section?</h2>
            <p className="text-sm text-slate-600 mb-6">
              You can't come back to <strong>{currentSection?.title}</strong> after you move on. Unanswered questions in it stay unanswered.
            </p>
            <div className="flex justify-end gap-3">
              <Button variant="outline" onClick={() => setShowNextSectionConfirm(false)}>Stay here</Button>
              <Button className="bg-blue-600 hover:bg-blue-700" onClick={handleGoToNextSection}>Go to next section</Button>
            </div>
          </div>
        </div>
      )}

      {/* Paused for trainer review (strike limit reached) */}
      {isPaused && (
        <div className="fixed inset-0 z-[100000] bg-slate-950/95 flex items-center justify-center p-4 select-none" role="alertdialog" aria-modal="true">
          <div className="bg-slate-900 border-2 border-amber-500/80 rounded-2xl max-w-lg w-full p-8 text-center text-white shadow-2xl">
            <div className="h-16 w-16 bg-amber-500/20 text-amber-400 rounded-full flex items-center justify-center mx-auto mb-5">
              <PauseCircle className="h-9 w-9" />
            </div>
            <h2 className="text-2xl font-black mb-2">Your test is paused</h2>
            <p className="text-slate-300 text-sm mb-6 leading-relaxed">
              You reached {pauseAt} warnings for leaving the test, so it is paused.
              {(paperState?.autoResumeSeconds ?? 0) > 0
                ? <> Stay on this page: it continues by itself in about {resumeCountdown ?? paperState?.autoResumeSeconds} seconds, and the waiting time is given back.</>
                : <> Stay on this page. It continues when your invigilator resumes it, and the waiting time is given back.</>}
            </p>
            <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-4 text-sm">
              Strikes: <strong>{violations}</strong>. At {maxViolations} strikes the test is submitted automatically.
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Fullscreen Blocker Overlay */}
      <FullscreenWarningModal
        isOpen={showFullscreenModal && !isPaused}
        violations={violations}
        maxViolations={maxViolations}
        onReEnterFullscreen={handleReEnterFullscreen}
      />
    </div>
  );
};
