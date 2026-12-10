import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

describe('High-Severity Frontend Code Review Fixes (H-01..H-13)', () => {
  it('H-01: syncService persists queue in localStorage, retries periodically, and queues failed violation syncs', () => {
    const syncCode = fs.readFileSync(path.join(rootDir, 'src/services/syncService.ts'), 'utf-8');
    assert.ok(syncCode.includes('QUEUE_STORAGE_KEY'), 'Must persist queue in localStorage');
    assert.ok(syncCode.includes('persistQueue()'), 'Must persist queue mutations');
    assert.ok(syncCode.includes('window.setInterval('), 'Must retry failed items periodically while online');
    assert.ok(syncCode.includes("Violation sync failed, queued for retry"), 'Must enqueue failed violation syncs');

    const attemptCode = fs.readFileSync(path.join(rootDir, 'src/pages/student/TestAttempt.tsx'), 'utf-8');
    assert.ok(attemptCode.includes('syncService.getLocalAnswers('), 'TestAttempt must restore locally cached offline answers');
  });

  it('H-02: Proctoring fixes triple-strike cascade, mobile camera display:none, TFJS in-flight lock, and mirrored text', () => {
    const lockCode = fs.readFileSync(path.join(rootDir, 'src/hooks/useMalpracticeLockdown.ts'), 'utf-8');
    assert.ok(lockCode.includes('lastFocusViolationTimeRef'), 'Must apply global focus-switch cooldown');
    assert.ok(!lockCode.includes("e.key === 'F11'"), 'Must not flag F11 as DevTools');
    assert.ok(lockCode.includes("writeText('').catch"), 'Must handle async clipboard rejection');

    const procCode = fs.readFileSync(path.join(rootDir, 'src/services/proctoringService.ts'), 'utf-8');
    assert.ok(!procCode.includes("p.class === 'remote'"), 'Must not flag remote/calculator objects as phones');
    assert.ok(procCode.includes('modelPromise = null'), 'Must clear rejected modelPromise to allow retries');

    const overlayCode = fs.readFileSync(path.join(rootDir, 'src/components/student/ProctoringOverlay.tsx'), 'utf-8');
    assert.ok(overlayCode.includes('canvas.width - rawX - width'), 'Must mirror box X coordinates instead of mirroring canvas text');

    const attemptCode = fs.readFileSync(path.join(rootDir, 'src/pages/student/TestAttempt.tsx'), 'utf-8');
    assert.ok(attemptCode.includes('isDetectingRef.current'), 'Must guard TFJS inference with in-flight lock');
    assert.ok(!attemptCode.includes("'hidden lg:block'"), 'Must not hide ProctoringOverlay video with display:none on mobile');
  });

  it('H-03: TestAttempt supports Clear Response, dynamic options, Review & Submit on last question, and Results routes by attemptId', () => {
    const attemptCode = fs.readFileSync(path.join(rootDir, 'src/pages/student/TestAttempt.tsx'), 'utf-8');
    assert.ok(attemptCode.includes('handleClearResponse'), 'Must provide Clear Response handler');
    assert.ok(attemptCode.includes('Review & Submit'), 'Last question button must open Review & Submit');

    const resultsCode = fs.readFileSync(path.join(rootDir, 'src/pages/student/Results.tsx'), 'utf-8');
    assert.ok(resultsCode.includes('/student/results/${result.id}'), 'Results links must route by attempt.id');

    const testResultCode = fs.readFileSync(path.join(rootDir, 'src/pages/student/TestResult.tsx'), 'utf-8');
    assert.ok(testResultCode.includes('results.find(r => r.id === id)'), 'TestResult must resolve attempt by attempt.id first');
    assert.ok(testResultCode.includes('passingPercentage ?? 60'), 'TestResult must respect test.passingPercentage');
  });

  it('H-08: ScheduleTest and ReconductModal use real Date arithmetic with endDate instead of modulo 24h wrap', () => {
    const schedCode = fs.readFileSync(path.join(rootDir, 'src/pages/trainer/ScheduleTest.tsx'), 'utf-8');
    assert.ok(schedCode.includes('const [endDate, setEndDate]'), 'ScheduleTest must track endDate');
    assert.ok(!schedCode.includes('% (24 * 60)'), 'ScheduleTest must not wrap duration modulo 24h');

    const reconCode = fs.readFileSync(path.join(rootDir, 'src/components/trainer/ReconductModal.tsx'), 'utf-8');
    assert.ok(reconCode.includes('const [endDate, setEndDate]'), 'ReconductModal must track endDate');
    assert.ok(!reconCode.includes('% (24 * 60)'), 'ReconductModal must not wrap duration modulo 24h');
  });

  it('H-10 & H-11: Student/Trainer Materials normalize type case & validate http/https URLs; testService fails closed on batch', () => {
    const stuMat = fs.readFileSync(path.join(rootDir, 'src/pages/student/Materials.tsx'), 'utf-8');
    assert.ok(stuMat.includes('normalizeType'), 'StudentMaterials must match material types case-insensitively');
    assert.ok(stuMat.includes('isSafeExternalUrl'), 'StudentMaterials must validate http/https URLs');

    const trMat = fs.readFileSync(path.join(rootDir, 'src/pages/trainer/Materials.tsx'), 'utf-8');
    assert.ok(trMat.includes('isSafeExternalUrl'), 'TrainerMaterials must validate http/https URLs');
    assert.ok(trMat.includes('useToast'), 'TrainerMaterials must surface error toasts');

    const testSvc = fs.readFileSync(path.join(rootDir, 'src/services/testService.ts'), 'utf-8');
    assert.ok(testSvc.includes('if (!studentBatch || studentBatch !== s.assignedBatch.trim().toLowerCase())'), 'testService must fail closed when student batch is missing');
  });

  it('H-12 & H-13: Role-aware 401 redirect preserved and excelParser accepts numeric 0 and trims Difficulty', () => {
    const apiCode = fs.readFileSync(path.join(rootDir, 'src/services/api.ts'), 'utf-8');
    assert.ok(apiCode.includes("sessionStorage.setItem('lms_redirect_login'"), 'api.ts must store portal login target before /login redirect');

    const excelCode = fs.readFileSync(path.join(rootDir, 'src/utils/excelParser.ts'), 'utf-8');
    assert.ok(excelCode.includes('isMissingCell'), 'excelParser must allow numeric 0 options');
    assert.ok(excelCode.includes("String(row['Difficulty'] ?? '').trim().toLowerCase()"), 'excelParser must normalize Difficulty case/whitespace');
  });
});
