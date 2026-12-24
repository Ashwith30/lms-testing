import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  TrendingUp,
  Award,
  CheckCircle2,
  ShieldCheck,
  Flame,
  ChevronDown,
  AlertTriangle,
  Check,
  ClipboardList,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { testService } from '../../services/testService';
import { Button } from '../../components/ui/Button';

interface StudentProgressionItem {
  attemptId?: string;
  testId?: string;
  testTitle: string;
  subject?: string;
  percentage: number;
  accuracy?: number;
  score: number;
  timeTakenMinutes?: number | null;
  passed?: boolean;
  date: string;
}

interface StudentDifficultyItem {
  difficulty: string;
  accuracy: number;
  correctQuestions: number;
  totalQuestions: number;
}

interface StudentCategoryItem {
  category: string;
  accuracy: number;
  totalQuestions: number;
}

interface StudentAnalyticsPayload {
  kpis: {
    totalAttempts: number;
    avgScore: number;
    passRate: number;
    highestScore: number;
    testsPassed: number;
    integrityRating: number;
  };
  progression: StudentProgressionItem[];
  difficulties: StudentDifficultyItem[];
  categories: StudentCategoryItem[];
}

const DIFFICULTY_COLORS: Record<string, string> = {
  Easy: '#10b981',
  Medium: '#f59e0b',
  Hard: '#ef4444',
};

const SUBJECT_BAR_COLORS = [
  'bg-blue-600',
  'bg-cyan-500',
  'bg-sky-600',
  'bg-emerald-500',
  'bg-amber-500',
];

const EMPTY_PROGRESSION: StudentProgressionItem[] = [];
const EMPTY_CATEGORIES: StudentCategoryItem[] = [];
const EMPTY_DIFFICULTIES: StudentDifficultyItem[] = [];

function formatDateLabel(rawDate?: string): string {
  if (!rawDate || rawDate === 'N/A') return '—';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return rawDate;
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export const StudentAnalytics = () => {
  const { user } = useAuth();
  const [data, setData] = useState<StudentAnalyticsPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [scoreWindow, setScoreWindow] = useState<'recent' | 'all'>('recent');
  const [periodDropdownOpen, setPeriodDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setPeriodDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  useEffect(() => {
    const fetchAnalytics = async () => {
      if (!user?.id) {
        setIsLoading(false);
        return;
      }
      try {
        const res = await testService.getStudentAnalytics(user.id);
        setData(res);
      } catch (e) {
        console.error('Failed to load student analytics', e);
        setData(null);
      } finally {
        setIsLoading(false);
      }
    };
    fetchAnalytics();
  }, [user]);

  const kpis = data?.kpis;
  const totalAttempts = kpis?.totalAttempts ?? 0;
  const hasAttempts = totalAttempts > 0;

  const avgScore = hasAttempts ? kpis?.avgScore ?? 0 : null;
  const highestScore = hasAttempts ? kpis?.highestScore ?? 0 : null;
  const passRate = hasAttempts ? kpis?.passRate ?? 0 : null;
  const integrityRating = hasAttempts ? kpis?.integrityRating ?? 0 : null;

  const progression = data?.progression ?? EMPTY_PROGRESSION;
  const categories = data?.categories ?? EMPTY_CATEGORIES;
  const difficulties = data?.difficulties ?? EMPTY_DIFFICULTIES;

  const chartProgression = useMemo(() => {
    const slice = scoreWindow === 'recent' ? progression.slice(-7) : progression;
    return slice.map((item, idx) => ({
      test:
        item.testTitle.length > 14
          ? `${item.testTitle.slice(0, 12)}…`
          : item.testTitle || `Test ${idx + 1}`,
      fullTitle: item.testTitle,
      score: Math.round(item.percentage ?? 0),
    }));
  }, [progression, scoreWindow]);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => b.accuracy - a.accuracy),
    [categories]
  );

  const strengths = useMemo(
    () => sortedCategories.filter((c) => c.accuracy >= 70).slice(0, 4),
    [sortedCategories]
  );

  const areasToImprove = useMemo(
    () =>
      [...categories]
        .filter((c) => c.accuracy < 70)
        .sort((a, b) => a.accuracy - b.accuracy)
        .slice(0, 4),
    [categories]
  );

  const activeDifficulties = useMemo(
    () =>
      difficulties
        .filter((d) => d.totalQuestions > 0)
        .map((d) => ({
          name: d.difficulty,
          value: Math.round(d.accuracy),
          totalQuestions: d.totalQuestions,
          color: DIFFICULTY_COLORS[d.difficulty] || '#0874b8',
        })),
    [difficulties]
  );

  const overallDifficultyAccuracy = useMemo(() => {
    const totals = difficulties.reduce(
      (acc, d) => ({
        correct: acc.correct + (d.correctQuestions || 0),
        total: acc.total + (d.totalQuestions || 0),
      }),
      { correct: 0, total: 0 }
    );
    if (totals.total === 0) return avgScore ?? 0;
    return Math.round((totals.correct / totals.total) * 100);
  }, [difficulties, avgScore]);

  const recentAssessments = useMemo(
    () => [...progression].reverse().slice(0, 10),
    [progression]
  );

  const integrityLabel =
    integrityRating === null
      ? 'No exams yet'
      : integrityRating >= 90
      ? 'Excellent'
      : integrityRating >= 70
      ? 'Good'
      : 'Needs attention';

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[55vh] gap-3">
        <div className="w-9 h-9 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-slate-500">Loading your exam analytics...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in pb-10">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#1a1d23]">Performance &amp; Growth</h1>
        <p className="text-[#9099a8] text-sm mt-0.5">
          Your live analytics update automatically after every exam you submit.
        </p>
      </div>

      {/* Top 5 KPI Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {/* 1. Average Score */}
        <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
              <TrendingUp className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold text-[#9099a8] uppercase tracking-wider">
              Average Score
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1a1d23]">
            {avgScore !== null ? `${avgScore}%` : '—'}
          </p>
          <p className="text-[11px] text-[#9099a8] mt-0.5">
            {hasAttempts ? 'Across completed exams' : 'No exams yet'}
          </p>
        </div>

        {/* 2. Best Score */}
        <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
              <Award className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold text-[#9099a8] uppercase tracking-wider">
              Best Score
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1a1d23]">
            {highestScore !== null ? `${highestScore}%` : '—'}
          </p>
          <p className="text-[11px] text-[#9099a8] mt-0.5">
            {hasAttempts ? 'Your highest' : 'No exams yet'}
          </p>
        </div>

        {/* 3. Pass Rate */}
        <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <div className="h-8 w-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center font-bold">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold text-[#9099a8] uppercase tracking-wider">
              Pass Rate
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1a1d23]">
            {passRate !== null ? `${passRate}%` : '—'}
          </p>
          <p className="text-[11px] text-[#9099a8] mt-0.5">
            {hasAttempts ? `${kpis?.testsPassed ?? 0} of ${totalAttempts} passed` : 'No exams yet'}
          </p>
        </div>

        {/* 4. Tests Completed */}
        <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs">
          <div className="flex items-center gap-2 mb-2">
            <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
              <Flame className="h-4 w-4 fill-amber-500 text-amber-500" />
            </div>
            <span className="text-[11px] font-semibold text-[#9099a8] uppercase tracking-wider">
              Tests Completed
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1a1d23]">{totalAttempts}</p>
          <p className="text-[11px] text-[#9099a8] mt-0.5">All time</p>
        </div>

        {/* 5. Integrity Rating */}
        <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs col-span-2 sm:col-span-1">
          <div className="flex items-center gap-2 mb-2">
            <div className="h-8 w-8 rounded-lg bg-teal-50 text-teal-600 flex items-center justify-center font-bold">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <span className="text-[11px] font-semibold text-[#9099a8] uppercase tracking-wider">
              Integrity Rating
            </span>
          </div>
          <p className="text-2xl font-bold text-[#1a1d23]">
            {integrityRating !== null ? `${integrityRating}%` : '—'}
          </p>
          <p
            className={`text-[11px] font-medium mt-0.5 ${
              integrityRating === null
                ? 'text-[#9099a8]'
                : integrityRating >= 90
                ? 'text-teal-600'
                : integrityRating >= 70
                ? 'text-amber-600'
                : 'text-rose-600'
            }`}
          >
            {integrityLabel}
          </p>
        </div>
      </div>

      {/* Empty State for New Students (0 exams submitted) */}
      {!hasAttempts ? (
        <div className="bg-white rounded-2xl border border-[#e2e5ea] p-10 sm:p-14 text-center shadow-xs">
          <div className="h-14 w-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-4">
            <ClipboardList className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold text-[#1a1d23]">No Exam Results Yet</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto mt-1.5 leading-relaxed">
            Once you complete and submit your first exam, your score progression, subject performance, difficulty mastery, and personalized focus areas will appear here automatically.
          </p>
          <div className="mt-6">
            <Link to="/student/tests">
              <Button className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-5 py-2.5">
                Go to My Tests
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* 4-Card Live Analytics Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Card 1: Score Progression */}
            <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-bold text-[#1a1d23] text-sm">Score Progression</h3>
                  <p className="text-[11px] text-[#9099a8]">
                    {scoreWindow === 'recent' ? 'Latest submitted exams' : 'All submitted exams'}
                  </p>
                </div>
                <div ref={dropdownRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setPeriodDropdownOpen((o) => !o)}
                    className="flex items-center gap-1 text-[11px] text-blue-600 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-md font-semibold cursor-pointer hover:bg-blue-100 transition-colors"
                  >
                    <span>{scoreWindow === 'recent' ? 'Recent' : 'All Tests'}</span>
                    <ChevronDown
                      className={`h-3 w-3 transition-transform ${
                        periodDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {periodDropdownOpen && (
                    <div className="absolute right-0 top-full mt-1 z-20 bg-white border border-[#e2e5ea] rounded-lg shadow-md overflow-hidden min-w-[110px]">
                      {(['recent', 'all'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => {
                            setScoreWindow(p);
                            setPeriodDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                            scoreWindow === p
                              ? 'bg-blue-50 text-blue-600'
                              : 'text-[#5a6170] hover:bg-[#f7f8fa]'
                          }`}
                        >
                          {p === 'recent' ? 'Recent (7)' : 'All Tests'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartProgression}
                    margin={{ top: 10, right: 10, left: -25, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="progressionGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0874b8" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#0874b8" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="test"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 10, fill: '#9099a8' }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 9, fill: '#9099a8' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderRadius: '8px',
                        border: '1px solid #e2e5ea',
                        fontSize: '11px',
                      }}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.fullTitle || _label
                      }
                      formatter={(val: any) => [`${val}%`, 'Score']}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      stroke="#0874b8"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#progressionGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Card 2: Subject Performance */}
            <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs flex flex-col justify-between">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-bold text-[#1a1d23] text-sm">Subject Performance</h3>
                  <p className="text-[11px] text-[#9099a8]">Accuracy across topics</p>
                </div>
                <Link
                  to="/student/results"
                  className="text-[11px] font-semibold text-blue-600 hover:text-blue-700"
                >
                  View all
                </Link>
              </div>

              {sortedCategories.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-center py-8 text-xs text-slate-400">
                  Topic breakdown will appear after graded questions are recorded.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {sortedCategories.slice(0, 5).map((sub, idx) => (
                    <div key={sub.category} className="space-y-1">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-[#1a1d23] text-[12px] truncate max-w-[155px]">
                          {sub.category}
                        </span>
                        <span className="text-slate-700 font-semibold">
                          {Math.round(sub.accuracy)}%
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-[#f0f2f5] rounded-full overflow-hidden">
                        <div
                          className={`h-full ${
                            SUBJECT_BAR_COLORS[idx % SUBJECT_BAR_COLORS.length]
                          } rounded-full`}
                          style={{ width: `${Math.min(100, Math.max(0, sub.accuracy))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Card 3: Difficulty Mastery */}
            <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs flex flex-col justify-between">
              <div className="mb-2">
                <h3 className="font-bold text-[#1a1d23] text-sm">Difficulty Mastery</h3>
                <p className="text-[11px] text-[#9099a8]">Performance by question tier</p>
              </div>

              {activeDifficulties.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-center py-8 text-xs text-slate-400">
                  Difficulty stats will appear after graded questions are recorded.
                </div>
              ) : (
                <>
                  <div className="relative h-32 w-full flex items-center justify-center">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={activeDifficulties}
                          cx="50%"
                          cy="50%"
                          innerRadius={38}
                          outerRadius={52}
                          paddingAngle={4}
                          dataKey="value"
                        >
                          {activeDifficulties.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-[10px] text-[#9099a8] uppercase font-semibold">
                        Overall
                      </span>
                      <span className="text-base font-bold text-[#1a1d23]">
                        {overallDifficultyAccuracy}%
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1 pt-2 border-t border-[#f0f2f5] text-center">
                    {activeDifficulties.map((d) => (
                      <div key={d.name} className="flex flex-col items-center">
                        <div className="flex items-center gap-1">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: d.color }}
                          />
                          <span className="text-[11px] text-[#9099a8]">{d.name}</span>
                        </div>
                        <span className="text-xs font-bold text-slate-800">{d.value}%</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Card 4: Strengths & Areas to Improve */}
            <div className="bg-white rounded-xl border border-[#e2e5ea] p-4 shadow-xs flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-[#1a1d23] text-sm mb-0.5">Strengths &amp; Focus</h3>
                <p className="text-[11px] text-[#9099a8] mb-3">Based on your exam results</p>

                {/* Strengths */}
                <div className="mb-3">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 uppercase tracking-wider mb-1.5">
                    <Check className="h-3 w-3 text-emerald-600 stroke-[3]" />
                    <span>Strengths</span>
                  </div>
                  {strengths.length === 0 ? (
                    <p className="text-[11px] text-slate-400 pl-1">
                      Score 70%+ in a topic to highlight it here.
                    </p>
                  ) : (
                    <div className="space-y-1 pl-1">
                      {strengths.map((item) => (
                        <div
                          key={item.category}
                          className="flex justify-between text-[11px] text-slate-700 gap-2"
                        >
                          <span className="truncate">{item.category}</span>
                          <span className="font-bold text-emerald-600 shrink-0">
                            {Math.round(item.accuracy)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Areas to Improve */}
                <div className="pt-2 border-t border-[#f0f2f5]">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-amber-700 uppercase tracking-wider mb-1.5">
                    <AlertTriangle className="h-3 w-3 text-amber-600" />
                    <span>Areas to Improve</span>
                  </div>
                  {areasToImprove.length === 0 ? (
                    <p className="text-[11px] text-slate-400 pl-1">
                      No weak topics detected yet — keep it up!
                    </p>
                  ) : (
                    <div className="space-y-1 pl-1">
                      {areasToImprove.map((item) => (
                        <div
                          key={item.category}
                          className="flex justify-between text-[11px] text-slate-700 gap-2"
                        >
                          <span className="truncate">{item.category}</span>
                          <span className="font-bold text-amber-600 shrink-0">
                            {Math.round(item.accuracy)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Card: Recent Assessments Table */}
          <div className="bg-white rounded-xl border border-[#e2e5ea] p-5 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-[#1a1d23] text-sm">Recent Assessments</h3>
                <p className="text-xs text-[#9099a8]">Your submitted exam evaluations</p>
              </div>
              <Link
                to="/student/results"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                View Full History
              </Link>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#eef0f3] text-[11px] font-semibold text-[#9099a8] uppercase tracking-wider">
                    <th className="py-2.5 px-3">Test Name</th>
                    <th className="py-2.5 px-3">Subject</th>
                    <th className="py-2.5 px-3">Score</th>
                    <th className="py-2.5 px-3">Accuracy</th>
                    <th className="py-2.5 px-3">Time Taken</th>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3 text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f0f2f5] text-xs">
                  {recentAssessments.map((item, idx) => {
                    const passed = item.passed ?? item.percentage >= 60;
                    const rowKey = item.attemptId || `${item.testTitle}-${idx}`;
                    return (
                      <tr key={rowKey} className="hover:bg-[#fcfdfe] transition-colors">
                        <td className="py-3 px-3 font-semibold text-[#1a1d23]">
                          {item.attemptId ? (
                            <Link
                              to={`/student/results/${item.attemptId}`}
                              className="hover:text-blue-600 transition-colors"
                            >
                              {item.testTitle}
                            </Link>
                          ) : (
                            item.testTitle
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-600">{item.subject || 'General'}</td>
                        <td className="py-3 px-3 font-bold text-blue-600">
                          {Math.round(item.percentage)}%
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          {Math.round(item.accuracy ?? item.percentage)}%
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          {item.timeTakenMinutes ? `${item.timeTakenMinutes} mins` : '—'}
                        </td>
                        <td className="py-3 px-3 text-slate-500">
                          {formatDateLabel(item.date)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          {passed ? (
                            <span className="inline-block text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200">
                              Passed
                            </span>
                          ) : (
                            <span className="inline-block text-[11px] font-semibold text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded border border-amber-200">
                              Needs Review
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
