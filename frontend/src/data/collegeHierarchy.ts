export interface CollegeConfig {
  id: string;
  code: string;
  name: string;
  location: string;
  configured: boolean;
  years: string[];
  branches: string[];
  sections: string[];
}

export interface CollegeScope {
  collegeId: string | null;
  year: string | null;
  branches: string[];
  sections: string[];
}

export const EMPTY_COLLEGE_SCOPE: CollegeScope = {
  collegeId: null,
  year: null,
  branches: [],
  sections: [],
};

export const COLLEGES: CollegeConfig[] = [
  {
    id: 'hitam',
    code: 'HITAM',
    name: 'Hyderabad Institute of Technology and Management',
    location: 'Medchal, Hyderabad',
    configured: true,
    years: ['1st Year', '2nd Year', '3rd Year', '4th Year'],
    branches: [
      'CSE',
      'CSM (AI & ML)',
      'CSD (Data Science)',
      'EEE',
      'ECE',
      'MECH',
    ],
    sections: ['Section A', 'Section B', 'Section C', 'Section D'],
  },
  {
    id: 'avn',
    code: 'AVN',
    name: 'AVN Institute of Engineering & Technology',
    location: 'Ibrahimpatnam, Hyderabad',
    configured: false,
    years: [],
    branches: [],
    sections: [],
  },
];

export function getCollegeById(collegeId: string | null | undefined): CollegeConfig | undefined {
  if (!collegeId) return undefined;
  return COLLEGES.find((c) => c.id === collegeId);
}

function normalizeAgainstCanonical(
  items: string[],
  canonicalList?: string[]
): string[] {
  const unique = Array.from(new Set(items.filter(Boolean)));
  if (!canonicalList || canonicalList.length === 0) {
    return unique.sort((a, b) => a.localeCompare(b));
  }
  const order = new Map(canonicalList.map((item, idx) => [item, idx]));
  return unique.sort((a, b) => {
    const idxA = order.get(a);
    const idxB = order.get(b);
    if (idxA !== undefined && idxB !== undefined) return idxA - idxB;
    if (idxA !== undefined) return -1;
    if (idxB !== undefined) return 1;
    return a.localeCompare(b);
  });
}

export function normalizeBranches(
  collegeId: string | null | undefined,
  branches: string[]
): string[] {
  const college = getCollegeById(collegeId);
  return normalizeAgainstCanonical(branches, college?.branches);
}

export function normalizeSections(
  collegeId: string | null | undefined,
  sections: string[]
): string[] {
  const college = getCollegeById(collegeId);
  return normalizeAgainstCanonical(sections, college?.sections);
}

export function isScopeComplete(scope: CollegeScope): boolean {
  const college = getCollegeById(scope.collegeId);
  if (!college || !college.configured) return false;
  return Boolean(scope.year && scope.branches.length > 0 && scope.sections.length > 0);
}

export function buildScopeKey(scope: CollegeScope): string | null {
  if (!isScopeComplete(scope)) return null;
  const normalizedBranches = normalizeBranches(scope.collegeId, scope.branches);
  const normalizedSections = normalizeSections(scope.collegeId, scope.sections);
  return `${scope.collegeId}::${scope.year}::${normalizedBranches.join('+')}::${normalizedSections.join('+')}`;
}

export function formatBranchesLabel(
  branches: string[],
  collegeId?: string | null
): string {
  const normalized = normalizeBranches(collegeId, branches);
  if (normalized.length === 0) return '';
  if (normalized.length === 1) return normalized[0];
  return normalized
    .map((branch) => branch.replace(/\s*\([^)]*\)\s*$/, '').trim())
    .join(' + ');
}

export function formatSectionsLabel(
  sections: string[],
  collegeId?: string | null
): string {
  const normalized = normalizeSections(collegeId, sections);
  if (normalized.length === 0) return '';
  if (normalized.length === 1) return normalized[0];
  const allStartWithSection = normalized.every((s) => s.startsWith('Section '));
  if (allStartWithSection) {
    const shortNames = normalized.map((s) => s.replace(/^Section\s+/, ''));
    return `Sections ${shortNames.join(' + ')}`;
  }
  return normalized.join(' + ');
}

export function formatScopeLabel(scope: CollegeScope): string {
  const college = getCollegeById(scope.collegeId);
  const branchesLabel = formatBranchesLabel(scope.branches, scope.collegeId);
  const sectionsLabel = formatSectionsLabel(scope.sections, scope.collegeId);
  const parts = [
    college?.code,
    scope.year,
    branchesLabel || null,
    sectionsLabel || null,
  ].filter(Boolean);
  return parts.join(' • ');
}
