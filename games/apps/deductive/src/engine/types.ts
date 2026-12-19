export type SymbolId =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'plus';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type DeductionTier = 'direct' | 'hidden' | 'chained';

export type GameMode = 'assessment' | 'practice';

export interface SymbolMeta {
  id: SymbolId;
  name: string;
  color: string;
  subtleFill: string;
}

export const SYMBOL_ORDER: readonly SymbolId[] = [
  'circle',
  'square',
  'triangle',
  'plus',
] as const;

export const SYMBOL_META: Record<SymbolId, SymbolMeta> = {
  circle: {
    id: 'circle',
    name: 'Circle',
    color: '#18685a',
    subtleFill: '#d9f2e9',
  },
  square: {
    id: 'square',
    name: 'Square',
    color: '#2256bd',
    subtleFill: '#e7efff',
  },
  triangle: {
    id: 'triangle',
    name: 'Triangle',
    color: '#c2552b',
    subtleFill: '#fff0e4',
  },
  plus: {
    id: 'plus',
    name: 'Plus',
    color: '#6244ac',
    subtleFill: '#eef4ff',
  },
};

export interface LevelConfig {
  level: DifficultyLevel;
  label: string;
  gridSize: number;
  minMissing: number;
  maxMissing: number;
  allowedTiers: readonly DeductionTier[];
  description: string;
}

export const LEVEL_CONFIG: Record<DifficultyLevel, LevelConfig> = {
  easy: {
    level: 'easy',
    label: 'Easy',
    gridSize: 4,
    minMissing: 4,
    maxMissing: 6,
    allowedTiers: ['direct', 'hidden'],
    description: '4×4 grid with direct row-column elimination or single-row placement.',
  },
  medium: {
    level: 'medium',
    label: 'Medium',
    gridSize: 4,
    minMissing: 7,
    maxMissing: 9,
    allowedTiers: ['hidden', 'chained'],
    description: '4×4 grid requiring hidden-single isolation or intermediate cell deduction.',
  },
  hard: {
    level: 'hard',
    label: 'Hard',
    gridSize: 4,
    minMissing: 9,
    maxMissing: 11,
    allowedTiers: ['chained'],
    description: '4×4 grid requiring multi-step constraint chains, pairs, or contradiction checks.',
  },
};

export interface CellCoord {
  row: number;
  col: number;
}

export type DeductionRule =
  | 'direct-elimination'
  | 'hidden-single-row'
  | 'hidden-single-col'
  | 'naked-pair'
  | 'forcing-contradiction';

export interface DeductionStep {
  cell: CellCoord;
  symbolIndex: number | null;
  rule: DeductionRule;
  explanation: string;
  dependsOn: CellCoord[];
}

export interface Puzzle {
  id: string;
  signature: string;
  difficulty: DifficultyLevel;
  gridSize: number;
  symbols: SymbolId[];
  grid: (number | null)[][];
  target: CellCoord;
  solution: number;
  deductionTier: DeductionTier;
  deductionDepth: number;
  missingCount: number;
  explanationSteps: DeductionStep[];
  summaryExplanation: string;
}

export interface AttemptRecord {
  questionNumber: number;
  puzzle: Puzzle;
  selectedSymbolIndex: number;
  isCorrect: boolean;
  responseTimeMs: number;
  difficultyAtAttempt: DifficultyLevel;
  timestampMs: number;
}

export interface AdaptiveBlockSummary {
  blockIndex: number;
  level: DifficultyLevel;
  attempts: number;
  correct: number;
  accuracy: number;
  outcome: 'promoted' | 'maintained' | 'reduced';
  nextLevel: DifficultyLevel;
}

export interface LevelStats {
  level: DifficultyLevel;
  label: string;
  gridSize: number;
  attempts: number;
  correct: number;
  incorrect: number;
  accuracy: number;
  avgResponseTimeMs: number;
}

export interface SessionReport {
  mode: GameMode;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  totalAttempts: number;
  correctCount: number;
  incorrectCount: number;
  overallAccuracy: number;
  avgResponseTimeMs: number;
  highestDifficulty: DifficultyLevel;
  levelStats: LevelStats[];
  adaptiveBlocks: AdaptiveBlockSummary[];
  attempts: AttemptRecord[];
}
