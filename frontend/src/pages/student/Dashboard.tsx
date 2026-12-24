import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BarChart3,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Clock,
  TrendingUp,
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
} from 'recharts';
import { Button } from '../../components/ui/Button';
import { testService } from '../../services/testService';
import { useAuth } from '../../context/AuthContext';
import { Test, Schedule, Attempt } from '../../types';

interface DashboardData {
  upcoming_tests: {
    schedule: Schedule;
    test: Test;
    attempt?: Attempt;
    isAvailable: boolean;
  }[];
  past_exams: {
    attempt: Attempt;
    test: Test;
  }[];
  stats: {
    totalCompleted: number;
    averageScore: number;
    highestScore: number;
  };
}

interface AnalyticsProgressionItem {
  attemptId?: string;
  testTitle: string;
  subject?: string;
  percentage: number;
  accuracy?: number;
  timeTakenMinutes?: number | null;
  passed?: boolean;
  date: string;
}

interface AnalyticsCategoryItem {
  category: string;
  accuracy: number;
  totalQuestions: number;
}

interface StudentAnalyticsData {
  kpis: {
    totalAttempts: number;
    avgScore: number;
    passRate: number;
    highestScore: number;
    testsPassed: number;
    integrityRating: number;
  };
  progression: AnalyticsProgressionItem[];
  categories: AnalyticsCategoryItem[];
}

type ChartMetric = 'score' | 'accuracy';

const EMPTY_PROGRESSION: AnalyticsProgressionItem[] = [];
const EMPTY_CATEGORIES: AnalyticsCategoryItem[] = [];

export const StudentDashboard = () => {
  const { user } = useAuth();
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [analyticsData, setAnalyticsData] = useState<StudentAnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [chartMetric, setChartMetric] = useState<ChartMetric>('score');

  useEffect(() => {
    const fetchAll = async () => {
      if (!user?.id) {
        setIsLoading(false);
        return;
      }
      try {
        const [dashRes, analyticsRes] = await Promise.allSettled([
          testService.getStudentDashboardData(user.id),
          testService.getStudentAnalytics(user.id),
        ]);
        if (dashRes.status === 'fulfilled') {
          setDashboardData(dashRes.value);
        }
        if (analyticsRes.status === 'fulfilled') {
          setAnalyticsData(analyticsRes.value);
        }
      } catch (error) {
        console.error('Failed to load student dashboard', error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchAll();
  }, [user]);

  const completedCount =
    analyticsData?.kpis?.totalAttempts ?? dashboardData?.stats?.totalCompleted ?? 0;
  const hasAttempts = completedCount > 0;
  const avgScore = hasAttempts
    ? analyticsData?.kpis?.avgScore ?? dashboardData?.stats?.averageScore ?? 0
    : null;
  const highestScore = hasAttempts
    ? analyticsData?.kpis?.highestScore ?? dashboardData?.stats?.highestScore ?? 0
    : null;
  const passRate = hasAttempts ? analyticsData?.kpis?.passRate ?? 0 : null;

  const upcomingTests = useMemo(() => {
    const raw = dashboardData?.upcoming_tests ?? [];
    const seen = new Set<string>();
    return raw.filter((item) => {
      const id = item.test?.id;
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [dashboardData?.upcoming_tests]);
  const progression = analyticsData?.progression ?? EMPTY_PROGRESSION;
  const rawCategories = analyticsData?.categories ?? EMPTY_CATEGORIES;
  const categories = useMemo(
    () => [...rawCategories].sort((a, b) => b.accuracy - a.accuracy),
    [rawCategories]
  );

  const trajectoryChartData = useMemo(
    () =>
      progression.map((item, idx) => ({
        label:
          item.testTitle.length > 14
            ? `${item.testTitle.slice(0, 12)}…`
            : item.testTitle || `Test ${idx + 1}`,
        fullTitle: item.testTitle,
        value: Math.round(
          chartMetric === 'score'
            ? item.percentage ?? 0
            : item.accuracy ?? item.percentage ?? 0
        ),
      })),
    [progression, chartMetric]
  );

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[55vh] gap-3">
        <div className="w-9 h-9 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium text-slate-500">Loading your dashboard...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in pb-12 font-sans text-slate-800">
      {/* Top Banner / Welcome Row */}
      <div className="bg-gradient-to-r from-blue-700 via-blue-600 to-sky-700 p-5 sm:p-6 rounded-2xl border border-blue-600/30 shadow-md text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Hey, {user?.name ? user.name.split(' ')[0] : 'Student'}
          </h1>
          <p className="text-blue-100/90 text-sm mt-1 font-medium">
            {hasAttempts
              ? 'Here is your live exam summary and performance breakdown.'
              : 'Welcome! Take your assigned exam to start tracking your live performance.'}
          </p>
        </div>

        <Link to="/student/tests" className="self-start sm:self-auto">
          <Button className="bg-white text-blue-700 hover:bg-blue-50 text-xs font-semibold px-4 py-2.5 shadow-xs">
            Go to My Tests
            <ArrowRight className="h-4 w-4 ml-1.5" />
          </Button>
        </Link>
      </div>

      {/* Real 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Average Score
            </span>
            <div className="h-8 w-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-900">
            {avgScore !== null ? `${avgScore}%` : '—'}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {hasAttempts ? 'Across completed exams' : 'No exams completed yet'}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Best Score
            </span>
            <div className="h-8 w-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Award className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-900">
            {highestScore !== null ? `${highestScore}%` : '—'}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {hasAttempts ? 'Personal best' : 'No exams completed yet'}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Exams Completed
            </span>
            <div className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center">
              <ClipboardList className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-900">{completedCount}</p>
          <p className="text-xs text-slate-400 mt-1">Submitted evaluations</p>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Pass Rate
            </span>
            <div className="h-8 w-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="text-3xl font-extrabold text-slate-900">
            {passRate !== null ? `${passRate}%` : '—'}
          </p>
          <p className="text-xs text-slate-400 mt-1">
            {hasAttempts
              ? `${analyticsData?.kpis?.testsPassed ?? 0} of ${completedCount} passed`
              : 'No exams completed yet'}
          </p>
        </div>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Score Trajectory + Recent Results */}
        <div className="lg:col-span-8 space-y-6">
          <div className="bg-white border border-slate-200/80 rounded-2xl p-5 sm:p-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
              <div>
                <p className="text-[11px] font-semibold text-blue-600 uppercase tracking-wider">
                  Live Performance
                </p>
                <h2 className="text-xl font-bold text-slate-900 mt-0.5">Score Trajectory</h2>
              </div>

              {hasAttempts && (
                <div className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200/80 self-start sm:self-auto">
                  {(['score', 'accuracy'] as const).map((tab) => {
                    const isActive = chartMetric === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setChartMetric(tab)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab === 'score' ? 'Score %' : 'Accuracy %'}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {!hasAttempts ? (
              <div className="py-12 text-center bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
                <BarChart3 className="h-9 w-9 text-slate-300 mx-auto mb-3" />
                <h3 className="text-sm font-bold text-slate-800">No Exam Data Yet</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                  Your score progression chart will populate automatically right after you submit your first exam.
                </p>
                <Link to="/student/tests" className="inline-block mt-4">
                  <Button className="bg-blue-600 hover:bg-blue-700 text-white text-xs px-4 py-2">
                    View Available Tests
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={trajectoryChartData}
                    margin={{ top: 15, right: 15, left: -20, bottom: 5 }}
                  >
                    <CartesianGrid stroke="#f1f5f9" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tick={{ fontSize: 10, fill: '#94a3b8', fontWeight: 500 }}
                      dy={8}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 10, fill: '#94a3b8' }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderRadius: '10px',
                        border: '1px solid #e2e8f0',
                        color: '#0f172a',
                        fontSize: '12px',
                        boxShadow: '0 8px 24px rgba(15,23,42,0.08)',
                      }}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.fullTitle || _label
                      }
                      formatter={(val: any) => [
                        `${val}%`,
                        chartMetric === 'score' ? 'Exam Score' : 'Question Accuracy',
                      ]}
                    />
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="#0874b8"
                      strokeWidth={2.5}
                      dot={{ stroke: '#0874b8', strokeWidth: 2, r: 4, fill: '#ffffff' }}
                      activeDot={{ stroke: '#0874b8', strokeWidth: 2.5, r: 6, fill: '#20a8e0' }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Recent Submitted Exams */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Recent Exam Results</h3>
                <p className="text-xs text-slate-500">Your latest submitted tests</p>
              </div>
              <Link
                to="/student/results"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                View all results →
              </Link>
            </div>

            {progression.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                No submitted exams yet. Completed assessments will appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {[...progression]
                  .reverse()
                  .slice(0, 5)
                  .map((item, idx) => (
                    <div
                      key={item.attemptId || `${item.testTitle}-${idx}`}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {item.testTitle}
                        </p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {item.subject || 'General'} • {item.date}
                          {item.timeTakenMinutes ? ` • ${item.timeTakenMinutes} mins` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-sm font-bold text-blue-600">
                          {Math.round(item.percentage)}%
                        </span>
                        {item.attemptId && (
                          <Link
                            to={`/student/results/${item.attemptId}`}
                            className="text-xs font-semibold text-slate-600 hover:text-blue-600"
                          >
                            Review →
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Upcoming Scheduled Exams & Topic Mastery */}
        <div className="lg:col-span-4 space-y-6">
          {/* Upcoming Tests */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900 text-sm">Upcoming Exams</h3>
              <Link
                to="/student/tests"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                View all
              </Link>
            </div>

            {upcomingTests.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400">
                <Calendar className="h-7 w-7 text-slate-300 mx-auto mb-2" />
                No scheduled exams right now.
              </div>
            ) : (
              <div className="space-y-3">
                {upcomingTests.slice(0, 4).map((item) => (
                  <div
                    key={item.schedule.id}
                    className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/50 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-900 leading-snug">
                        {item.test.title}
                      </h4>
                      {item.isAvailable && (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold shrink-0">
                          Live
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-slate-500">
                      {item.test.settings?.duration ? (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {item.test.settings.duration} mins
                        </span>
                      ) : null}
                      <span>{item.test.totalMarks} marks</span>
                    </div>
                    <Link to="/student/tests" className="block pt-1">
                      <Button className="w-full text-xs py-1.5 bg-blue-600 hover:bg-blue-700 text-white">
                        {item.isAvailable ? 'Start Exam' : 'View Details'}
                      </Button>
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Topic Breakdown */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-900 text-sm">Topic Accuracy</h3>
              <Link
                to="/student/analytics"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700"
              >
                Full analytics
              </Link>
            </div>

            {categories.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">
                Topic-wise accuracy will appear once you complete an exam.
              </p>
            ) : (
              <div className="space-y-3">
                {categories.slice(0, 5).map((cat) => (
                  <div key={cat.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 truncate max-w-[170px]">
                        {cat.category}
                      </span>
                      <span className="font-bold text-slate-700">
                        {Math.round(cat.accuracy)}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full"
                        style={{ width: `${Math.min(100, Math.max(0, cat.accuracy))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
