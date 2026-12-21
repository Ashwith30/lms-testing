import { useEffect, useRef } from 'react';
import { ViolationType } from '../types';

interface UseMalpracticeLockdownProps {
  isActive: boolean;
  liteMode?: boolean; // For mobile/tablet: skip desktop-only protections
  onViolation: (type: ViolationType, reason: string) => void;
}

export const useMalpracticeLockdown = ({
  isActive,
  liteMode = false,
  onViolation
}: UseMalpracticeLockdownProps) => {
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;

  const lastViolationTimeRef = useRef<Record<string, number>>({});
  const lastFocusViolationTimeRef = useRef<number>(0);
  const blurTimerRef = useRef<number | null>(null);

  // Debounced violation trigger helper to avoid duplicate / triple-cascade triggers (e.g. blur + visibilitychange + fullscreen)
  const triggerDebouncedViolation = (type: ViolationType, reason: string, debounceMs = 2000) => {
    const now = Date.now();
    // Global cooldown across focus/switch events so 1 Alt+Tab never counts as multiple strikes
    if (type === 'TAB_SWITCH' || type === 'WINDOW_BLUR' || type === 'APP_SWITCH_GESTURE') {
      if (now - lastFocusViolationTimeRef.current < 3000) {
        return;
      }
      lastFocusViolationTimeRef.current = now;
    }
    const lastTime = lastViolationTimeRef.current[type] || 0;
    if (now - lastTime > debounceMs) {
      lastViolationTimeRef.current[type] = now;
      onViolationRef.current(type, reason);
    }
  };

  useEffect(() => {
    if (!isActive) return;

    // 1. Tab switch / Browser minimization
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        triggerDebouncedViolation('TAB_SWITCH', 'Switched away from test tab or minimized browser');
      }
    };

    // 2. Window Blur (Alt+Tab, 3-finger app switch, 4-finger desktop switch, clicking external screen)
    const handleWindowBlur = () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
      }
      // Small timeout to confirm blur isn't inside same window
      blurTimerRef.current = window.setTimeout(() => {
        blurTimerRef.current = null;
        if (!document.hasFocus()) {
          triggerDebouncedViolation('WINDOW_BLUR', 'Window lost focus (Alt+Tab, trackpad app switch, or external click)');
        }
      }, 150);
    };

    // 3. Trackpad & Touch Gestures (3-finger / 4-finger swipes & pinch-to-zoom)
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 3) {
        e.preventDefault();
        triggerDebouncedViolation('APP_SWITCH_GESTURE', 'Trackpad / Multi-finger gesture detected');
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
      }
    };

    const handleGesture = (e: Event) => {
      e.preventDefault();
    };

    // 4. Ctrl + Wheel Zoom Interception
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
      }
    };

    // 5. Right Click Context Menu (skip in lite mode)
    const handleContextMenu = (e: MouseEvent) => {
      if (liteMode) return;
      e.preventDefault();
      triggerDebouncedViolation('CONTEXT_MENU_BLOCKED', 'Right-click context menu is disabled during the exam', 2000);
    };

    // 6. Text Selection & Drag-and-Drop
    const handleSelectStart = (e: Event) => {
      // Allow selection inside normal text inputs if any, otherwise block
      const node = e.target as Node | null;
      const target = (node && node.nodeType === 1 ? node : node?.parentElement) as HTMLElement | null;
      const inEditor = !!target && (target.isContentEditable || !!target.closest?.('.cm-editor'));
      if (target && target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && !inEditor) {
        e.preventDefault();
      }
    };

    const handleDragStart = (e: DragEvent) => {
      e.preventDefault();
    };

    // 7. Clipboard Actions
    const isAnswerField = (target: EventTarget | null) => {
      const node = target as Node | null;
      const el = (node && node.nodeType === 1 ? node : (node as Node | null)?.parentElement) as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable || !!el.closest?.('.cm-editor'));
    };

    const handleCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      // Copying inside the student's own answer box is blocked quietly, not counted as a strike
      if (isAnswerField(e.target)) return;
      triggerDebouncedViolation('SHORTCUT_BLOCKED', 'Copying test content is prohibited', 2000);
    };

    const handleCut = (e: ClipboardEvent) => {
      e.preventDefault();
      if (isAnswerField(e.target)) return;
      triggerDebouncedViolation('SHORTCUT_BLOCKED', 'Cutting content is prohibited', 2000);
    };

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      triggerDebouncedViolation('SHORTCUT_BLOCKED', 'Pasting external content is prohibited', 2000);
    };

    // 8. Malpractice Keyboard Shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCtrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // F12 DevTools (do not flag F11, which is standard fullscreen toggle)
      if (e.key === 'F12') {
        e.preventDefault();
        e.stopPropagation();
        triggerDebouncedViolation('DEVTOOLS_OPEN', 'Developer tools shortcut attempt blocked', 2000);
        return;
      }

      // PrintScreen / Screenshot
      if (e.key === 'PrintScreen' || (e.shiftKey && isCtrl && key === 's')) {
        e.preventDefault();
        navigator.clipboard?.writeText('').catch(() => {});
        triggerDebouncedViolation('SHORTCUT_BLOCKED', 'Screen capture shortcut blocked', 2000);
        return;
      }

      if (isCtrl) {
        // Inspect DevTools: Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, Ctrl+U (check before plain Ctrl+C)
        if ((e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) || key === 'u') {
          e.preventDefault();
          e.stopPropagation();
          triggerDebouncedViolation('DEVTOOLS_OPEN', 'Inspect element shortcut blocked', 2000);
          return;
        }

        // Inside an answer box: select all / undo / redo are normal editing; copy & cut are blocked quietly
        if (isAnswerField(e.target)) {
          if (key === 'a' || key === 'z' || key === 'y') return;
          if (key === 'c' || key === 'x') {
            e.preventDefault();
            return;
          }
        }

        // Copy / Paste / Cut / Select all
        if (key === 'c' || key === 'v' || key === 'x' || key === 'a') {
          e.preventDefault();
          e.stopPropagation();
          triggerDebouncedViolation('SHORTCUT_BLOCKED', `Keyboard shortcut Ctrl+${key.toUpperCase()} blocked`, 2000);
          return;
        }

        // Tab & Window controls: Ctrl+T, Ctrl+N, Ctrl+W, Ctrl+Shift+T/N
        if (key === 't' || key === 'n' || key === 'w') {
          e.preventDefault();
          e.stopPropagation();
          triggerDebouncedViolation('SHORTCUT_BLOCKED', `Navigation shortcut Ctrl+${key.toUpperCase()} blocked`, 2000);
          return;
        }

        // Print / Save / Find: Ctrl+P, Ctrl+S, Ctrl+F
        if (key === 'p' || key === 's' || key === 'f') {
          e.preventDefault();
          e.stopPropagation();
          triggerDebouncedViolation('SHORTCUT_BLOCKED', `Browser shortcut Ctrl+${key.toUpperCase()} blocked`, 2000);
          return;
        }
      }
    };

    // DevTools inspection is blocked via F12, Ctrl+Shift+I, and context menu prevention above

    // Attach listeners
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('wheel', handleWheel, { passive: false });
    // In lite mode (mobile/tablet), skip desktop keyboard/clipboard/multi-touch gesture blocking
    if (!liteMode) {
      document.addEventListener('touchstart', handleTouchStart, { passive: false });
      document.addEventListener('touchmove', handleTouchMove, { passive: false });
      document.addEventListener('gesturestart', handleGesture);
      document.addEventListener('gesturechange', handleGesture);
      document.addEventListener('contextmenu', handleContextMenu);
      document.addEventListener('selectstart', handleSelectStart);
      document.addEventListener('dragstart', handleDragStart);
      document.addEventListener('copy', handleCopy);
      document.addEventListener('cut', handleCut);
      document.addEventListener('paste', handlePaste);
      window.addEventListener('keydown', handleKeyDown, true);
    }

    return () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('wheel', handleWheel);
      if (!liteMode) {
        document.removeEventListener('touchstart', handleTouchStart);
        document.removeEventListener('touchmove', handleTouchMove);
        document.removeEventListener('gesturestart', handleGesture);
        document.removeEventListener('gesturechange', handleGesture);
        document.removeEventListener('contextmenu', handleContextMenu);
        document.removeEventListener('selectstart', handleSelectStart);
        document.removeEventListener('dragstart', handleDragStart);
        document.removeEventListener('copy', handleCopy);
        document.removeEventListener('cut', handleCut);
        document.removeEventListener('paste', handlePaste);
        window.removeEventListener('keydown', handleKeyDown, true);
      }
    };
  }, [isActive, liteMode]);
};
