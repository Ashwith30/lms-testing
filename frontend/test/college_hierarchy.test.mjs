import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COLLEGES,
  EMPTY_COLLEGE_SCOPE,
  getCollegeById,
  normalizeBranches,
  normalizeSections,
  isScopeComplete,
  buildScopeKey,
  formatBranchesLabel,
  formatSectionsLabel,
  formatScopeLabel,
} from '../src/data/collegeHierarchy.ts';

const FRONTEND_SRC = path.resolve(import.meta.dirname, '../src');

test('COLLEGES includes HITAM (configured) and AVN (pending)', () => {
  const ids = COLLEGES.map((c) => c.id);
  assert.deepEqual(ids, ['hitam', 'avn']);

  const hitam = getCollegeById('hitam');
  assert.ok(hitam);
  assert.equal(hitam.code, 'HITAM');
  assert.equal(hitam.configured, true);
  assert.ok(hitam.years.length >= 4);
  assert.deepEqual(hitam.branches, [
    'CSE',
    'CSM (AI & ML)',
    'CSD (Data Science)',
    'EEE',
    'ECE',
    'MECH',
  ]);
  assert.ok(hitam.sections.includes('Section A'));

  const avn = getCollegeById('avn');
  assert.ok(avn);
  assert.equal(avn.code, 'AVN');
  assert.equal(avn.configured, false);
});

test('scope completeness and key helpers enforce College -> Year -> Branch(es) -> Section(s)', () => {
  assert.equal(isScopeComplete(EMPTY_COLLEGE_SCOPE), false);
  assert.equal(buildScopeKey(EMPTY_COLLEGE_SCOPE), null);

  // AVN is not configured yet -> never complete
  assert.equal(
    isScopeComplete({
      collegeId: 'avn',
      year: '1st Year',
      branches: ['CSE'],
      sections: ['Section A'],
    }),
    false
  );
  assert.equal(
    buildScopeKey({
      collegeId: 'avn',
      year: '1st Year',
      branches: ['CSE'],
      sections: ['Section A'],
    }),
    null
  );

  // Partial HITAM selections are incomplete
  assert.equal(
    isScopeComplete({ collegeId: 'hitam', year: '2nd Year', branches: [], sections: [] }),
    false
  );
  assert.equal(
    isScopeComplete({ collegeId: 'hitam', year: '2nd Year', branches: ['CSE'], sections: [] }),
    false
  );

  // Single-branch + single-section HITAM selection builds deterministic key + label
  const singleScope = {
    collegeId: 'hitam',
    year: '2nd Year',
    branches: ['CSE'],
    sections: ['Section A'],
  };
  assert.equal(isScopeComplete(singleScope), true);
  assert.equal(buildScopeKey(singleScope), 'hitam::2nd Year::CSE::Section A');
  assert.equal(formatBranchesLabel(singleScope.branches, 'hitam'), 'CSE');
  assert.equal(formatSectionsLabel(singleScope.sections, 'hitam'), 'Section A');
  assert.equal(formatScopeLabel(singleScope), 'HITAM • 2nd Year • CSE • Section A');
});

test('merged multi-branch and multi-section scopes normalize order, deduplicate, and format cleanly', () => {
  assert.deepEqual(
    normalizeBranches('hitam', ['ECE', 'CSE', 'CSM (AI & ML)', 'CSE']),
    ['CSE', 'CSM (AI & ML)', 'ECE']
  );
  assert.deepEqual(
    normalizeSections('hitam', ['Section C', 'Section A', 'Section C']),
    ['Section A', 'Section C']
  );

  const mergedForward = {
    collegeId: 'hitam',
    year: '3rd Year',
    branches: ['CSE', 'CSM (AI & ML)'],
    sections: ['Section A', 'Section B'],
  };
  const mergedReverse = {
    collegeId: 'hitam',
    year: '3rd Year',
    branches: ['CSM (AI & ML)', 'CSE'],
    sections: ['Section B', 'Section A'],
  };

  assert.equal(isScopeComplete(mergedForward), true);
  assert.equal(
    buildScopeKey(mergedForward),
    'hitam::3rd Year::CSE+CSM (AI & ML)::Section A+Section B'
  );
  assert.equal(buildScopeKey(mergedForward), buildScopeKey(mergedReverse));
  assert.equal(formatBranchesLabel(mergedReverse.branches, 'hitam'), 'CSE + CSM');
  assert.equal(formatSectionsLabel(mergedReverse.sections, 'hitam'), 'Sections A + B');
  assert.equal(
    formatScopeLabel(mergedReverse),
    'HITAM • 3rd Year • CSE + CSM • Sections A + B'
  );
});

test('Trainer and Admin both have Quizzes routes and multi-branch/multi-section selector wired', () => {
  const appSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'App.tsx'), 'utf8');
  assert.match(appSrc, /path="\/admin\/quizzes"\s+element={<LiveQuizzes \/>}/);
  assert.match(appSrc, /path="\/trainer\/quizzes"\s+element={<LiveQuizzes \/>}/);

  const trainerSidebar = fs.readFileSync(
    path.join(FRONTEND_SRC, 'components/layout/TrainerSidebar.tsx'),
    'utf8'
  );
  assert.match(trainerSidebar, /path:\s*'\/trainer\/quizzes'/);

  const mobileNav = fs.readFileSync(
    path.join(FRONTEND_SRC, 'components/layout/MobileBottomNav.tsx'),
    'utf8'
  );
  assert.match(mobileNav, /path:\s*'\/trainer\/quizzes'/);
  assert.match(mobileNav, /path:\s*'\/admin\/quizzes'/);

  const liveQuizzes = fs.readFileSync(
    path.join(FRONTEND_SRC, 'pages/student/LiveQuizzes.tsx'),
    'utf8'
  );
  assert.match(liveQuizzes, /CollegeScopeSelector/);
  assert.match(liveQuizzes, /moduleLabel="Quizzes"/);

  const selectorSrc = fs.readFileSync(
    path.join(FRONTEND_SRC, 'components/common/CollegeScopeSelector.tsx'),
    'utf8'
  );
  assert.match(selectorSrc, /Select Branch\(es\)/);
  assert.match(selectorSrc, /Select Section\(s\)/);
});
