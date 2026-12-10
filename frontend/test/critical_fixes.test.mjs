import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

describe('Critical Code Review Fixes (C-01, C-02, C-06, C-11, C-12)', () => {
  it('C-01: ProctoringAuditModal strips duplicate /api prefix when baseURL already ends with /api', () => {
    const code = fs.readFileSync(path.join(rootDir, 'src/components/common/ProctoringAuditModal.tsx'), 'utf-8');
    assert.ok(code.includes("baseUrl.endsWith('/api') && src.startsWith('/api/')"), 'Must deduplicate /api prefix');
    assert.ok(code.includes('src.slice(4)'), 'Must strip leading /api segment');
    assert.ok(code.includes("api.get(normalizedSrc, { responseType: 'blob' })"), 'Must request normalizedSrc');
  });

  it('C-02: TestAttempt uses refs inside registerViolation and handleAutoSubmit to avoid stale closures', () => {
    const code = fs.readFileSync(path.join(rootDir, 'src/pages/student/TestAttempt.tsx'), 'utf-8');
    assert.ok(code.includes('handleAutoSubmitRef.current('), 'registerViolation and timer must invoke handleAutoSubmitRef.current');
    assert.ok(code.includes('const activeAttempt = attemptRef.current'), 'handleAutoSubmit must read attemptRef.current');
    assert.ok(code.includes('maxViolationsRef.current'), 'registerViolation must read maxViolationsRef.current');
  });

  it('C-06: Institution Analytics PDF export escapes HTML and clears window.opener', () => {
    const code = fs.readFileSync(path.join(rootDir, 'src/pages/institution/Analytics.tsx'), 'utf-8');
    assert.ok(code.includes('printWindow.opener = null'), 'Must clear printWindow.opener');
    assert.ok(code.includes('const escapeHtml ='), 'Must define escapeHtml helper');
    assert.ok(code.includes('${escapeHtml(d.name)}'), 'Must escape department names');
    assert.ok(code.includes('${escapeHtml(p.name)}'), 'Must escape student names');
    assert.ok(code.includes('${escapeHtml(s.skill)}'), 'Must escape skill names');
    assert.ok(code.includes('${escapeHtml(cycleLabel)}'), 'Must escape cycleLabel');
  });

  it('C-11: authService.login enforces expectedRole before persisting JWT & login pages gate demo credentials', () => {
    const authCode = fs.readFileSync(path.join(rootDir, 'src/services/authService.ts'), 'utf-8');
    assert.ok(authCode.includes('expectedRole && data.user.role !== expectedRole'), 'authService.login must reject mismatched roles before saving JWT');

    for (const file of ['AdminLogin.tsx', 'InstitutionLogin.tsx', 'TrainerLogin.tsx']) {
      const code = fs.readFileSync(path.join(rootDir, 'src/pages/auth', file), 'utf-8');
      assert.ok(code.includes('import.meta.env.DEV'), `${file} must gate demo login behind DEV / env flag`);
      assert.ok(code.includes('authService.logout()'), `${file} must clear auth state on role mismatch`);
      assert.ok(!code.includes("useState('admin123')") && !code.includes("useState('institution123')") && !code.includes("useState('trainer123')"), `${file} must not prefill privileged passwords`);
    }

    const studentLogin = fs.readFileSync(path.join(rootDir, 'src/pages/auth/StudentLogin.tsx'), 'utf-8');
    assert.ok(studentLogin.includes("authService.login(studentId, password, 'student')"), 'StudentLogin must pass expectedRole');
    assert.ok(studentLogin.includes('authService.logout()'), 'StudentLogin must clear auth state on mismatch');
  });

  it('C-12: TrainerDashboard links point to real routes defined in App.tsx', () => {
    const code = fs.readFileSync(path.join(rootDir, 'src/pages/trainer/Dashboard.tsx'), 'utf-8');
    assert.ok(code.includes("link: '/trainer/tests/schedule'"), 'Must link to /trainer/tests/schedule');
    assert.ok(code.includes("navigate('/trainer/question-bank')"), 'Must navigate to /trainer/question-bank');
    assert.ok(code.includes("navigate('/trainer/question-bank/upload')"), 'Must navigate to /trainer/question-bank/upload');
    assert.ok(!code.includes("'/trainer/schedule'"), 'Old broken /trainer/schedule route must be removed');
    assert.ok(!code.includes("'/trainer/question-banks'"), 'Old broken /trainer/question-banks route must be removed');
    assert.ok(!code.includes("'/trainer/upload-questions'"), 'Old broken /trainer/upload-questions route must be removed');
  });
});
