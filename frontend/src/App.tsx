import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { DashboardLayout } from './components/layout/DashboardLayout';

import { TrainerDashboard } from './pages/trainer/Dashboard';
import { QuestionBanks } from './pages/trainer/QuestionBanks';
import { Tests as TrainerTests } from './pages/trainer/Tests';
import { CreateTest } from './pages/trainer/CreateTest';
import { ScheduleTest } from './pages/trainer/ScheduleTest';
import { Results as TrainerResults } from './pages/trainer/Results';
import { TrainerMaterials } from './pages/trainer/Materials';
import { TrainerStudents } from './pages/trainer/Students';

import { StudentDashboard } from './pages/student/Dashboard';
import { StudentTests } from './pages/student/Tests';
import { TestDetails } from './pages/student/TestDetails';
import { TestResult } from './pages/student/TestResult';
import { StudentResults } from './pages/student/Results';
import { StudentProfile } from './pages/student/Profile';
import { StudentMaterials } from './pages/student/Materials';
import { LiveQuizzes } from './pages/student/LiveQuizzes';
import { Games } from './pages/student/Games';

import { InstitutionDashboard } from './pages/institution/Dashboard';
import { InstitutionStudents } from './pages/institution/Students';
import { InstitutionTrainers } from './pages/institution/Trainers';
import { InstitutionUpcomingTests } from './pages/institution/UpcomingTests';

import { Landing } from './pages/auth/Landing';
import { TrainerLogin } from './pages/auth/TrainerLogin';
import { StudentLogin } from './pages/auth/StudentLogin';
import { StudentRegister } from './pages/auth/StudentRegister';
import { AdminLogin } from './pages/auth/AdminLogin';
import { InstitutionLogin } from './pages/auth/InstitutionLogin';

import { AdminDashboard } from './pages/admin/Dashboard';
import { AdminManagement } from './pages/admin/Management';
import { VideoLibrary } from './pages/student/Videos';

// Code-split heavy ML (TensorFlow/COCO-SSD), charting, and Excel bundles
const TestAttempt = lazy(() => import('./pages/student/TestAttempt').then((m) => ({ default: m.TestAttempt })));
const ExamDay = lazy(() => import('./pages/trainer/ExamDay').then((m) => ({ default: m.ExamDay })));
const OpenExam = lazy(() => import('./pages/student/OpenExam').then((m) => ({ default: m.OpenExam })));
const QuestionBankUpload = lazy(() => import('./pages/trainer/QuestionBankUpload').then((m) => ({ default: m.QuestionBankUpload })));
const TrainerAnalytics = lazy(() => import('./pages/trainer/Analytics').then((m) => ({ default: m.TrainerAnalytics })));
const StudentAnalytics = lazy(() => import('./pages/student/Analytics').then((m) => ({ default: m.StudentAnalytics })));
const InstitutionAnalytics = lazy(() => import('./pages/institution/Analytics').then((m) => ({ default: m.InstitutionAnalytics })));
const AdminAnalytics = lazy(() => import('./pages/admin/Analytics').then((m) => ({ default: m.AdminAnalytics })));

const RouteLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-slate-50">
    <div className="flex flex-col items-center gap-3">
      <div className="h-8 w-8 rounded-full border-4 border-slate-200 border-t-blue-600 animate-spin" />
      <span className="text-xs font-medium text-slate-500">Loading module...</span>
    </div>
  </div>
);

const RoleAwareLoginRedirect = () => {
  let target = '/student/login';
  try {
    const saved = sessionStorage.getItem('lms_redirect_login');
    if (saved && ['/student/login', '/trainer/login', '/institution/login', '/admin/login'].includes(saved)) {
      target = saved;
      sessionStorage.removeItem('lms_redirect_login');
    }
  } catch {
    // Ignore sessionStorage access errors
  }
  return <Navigate to={target} replace />;
};

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <Suspense fallback={<RouteLoader />}>
            <Routes>
              {/* Public Auth Routes */}
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<RoleAwareLoginRedirect />} />
              <Route path="/trainer/login" element={<TrainerLogin />} />
              <Route path="/student/login" element={<StudentLogin />} />
              <Route path="/student/register" element={<StudentRegister />} />
              <Route path="/admin/login" element={<AdminLogin />} />
              <Route path="/institution/login" element={<InstitutionLogin />} />
              <Route path="/exam" element={<OpenExam />} />
              <Route path="/exam/:code" element={<OpenExam />} />

              {/* Admin Routes - Strictly Protected */}
              <Route element={<ProtectedRoute allowedRole="admin" />}>
                <Route element={<DashboardLayout />}>
                  <Route path="/admin/dashboard" element={<AdminDashboard />} />
                  <Route path="/admin/management" element={<AdminManagement />} />
                  <Route path="/admin/question-bank" element={<QuestionBanks />} />
                  <Route path="/admin/question-bank/upload" element={<QuestionBankUpload />} />
                  <Route path="/admin/tests" element={<TrainerTests />} />
                  <Route path="/admin/tests/create" element={<CreateTest />} />
                  <Route path="/admin/tests/:id/edit" element={<CreateTest />} />
                  <Route path="/admin/tests/schedule" element={<ScheduleTest />} />
                  <Route path="/admin/tests/schedule/:scheduleId/edit" element={<ScheduleTest />} />
                  <Route path="/admin/analytics" element={<AdminAnalytics />} />
                  <Route path="/admin/students" element={<TrainerStudents />} />
                  <Route path="/admin/results" element={<TrainerResults />} />
                  <Route path="/admin/exam-day" element={<ExamDay />} />
                  <Route path="/admin/exam-day/:code" element={<ExamDay />} />
                  <Route path="/admin/materials" element={<TrainerMaterials />} />
                  <Route path="/admin/quizzes" element={<LiveQuizzes />} />
                  <Route path="/admin/games" element={<Games />} />
                  <Route path="/admin/videos" element={<VideoLibrary />} />
                </Route>
              </Route>

              {/* Institution Routes - Strictly Protected */}
              <Route element={<ProtectedRoute allowedRole="institution" />}>
                <Route element={<DashboardLayout />}>
                  <Route path="/institution/dashboard" element={<InstitutionDashboard />} />
                  <Route path="/institution/question-bank" element={<QuestionBanks />} />
                  <Route path="/institution/question-bank/upload" element={<QuestionBankUpload />} />
                  <Route path="/institution/tests" element={<TrainerTests />} />
                  <Route path="/institution/tests/create" element={<CreateTest />} />
                  <Route path="/institution/tests/:id/edit" element={<CreateTest />} />
                  <Route path="/institution/tests/schedule" element={<ScheduleTest />} />
                  <Route path="/institution/tests/schedule/:scheduleId/edit" element={<ScheduleTest />} />
                  <Route path="/institution/upcoming-tests" element={<InstitutionUpcomingTests />} />
                  <Route path="/institution/students" element={<InstitutionStudents />} />
                  <Route path="/institution/analytics" element={<InstitutionAnalytics />} />
                  <Route path="/institution/results" element={<TrainerResults />} />
                  <Route path="/institution/exam-day" element={<ExamDay />} />
                  <Route path="/institution/exam-day/:code" element={<ExamDay />} />
                  <Route path="/institution/trainers" element={<InstitutionTrainers />} />
                  <Route path="/institution/materials" element={<TrainerMaterials />} />
                  <Route path="/institution/videos" element={<VideoLibrary />} />
                </Route>
              </Route>

              {/* Trainer Routes - Strictly Protected */}
              <Route element={<ProtectedRoute allowedRole="trainer" />}>
                <Route element={<DashboardLayout />}>
                  <Route path="/trainer/dashboard" element={<TrainerDashboard />} />
                  <Route path="/trainer/question-bank" element={<QuestionBanks />} />
                  <Route path="/trainer/question-bank/upload" element={<QuestionBankUpload />} />
                  <Route path="/trainer/tests" element={<TrainerTests />} />
                  <Route path="/trainer/tests/create" element={<CreateTest />} />
                  <Route path="/trainer/tests/:id/edit" element={<CreateTest />} />
                  <Route path="/trainer/tests/schedule" element={<ScheduleTest />} />
                  <Route path="/trainer/tests/schedule/:scheduleId/edit" element={<ScheduleTest />} />
                  <Route path="/trainer/analytics" element={<TrainerAnalytics />} />
                  <Route path="/trainer/materials" element={<TrainerMaterials />} />
                  <Route path="/trainer/quizzes" element={<LiveQuizzes />} />
                  <Route path="/trainer/videos" element={<VideoLibrary />} />
                  <Route path="/trainer/students" element={<TrainerStudents />} />
                  <Route path="/trainer/results" element={<TrainerResults />} />
                  <Route path="/trainer/exam-day" element={<ExamDay />} />
                  <Route path="/trainer/exam-day/:code" element={<ExamDay />} />
                </Route>
              </Route>

              {/* Student Routes - Strictly Protected */}
              <Route element={<ProtectedRoute allowedRole="student" />}>
                <Route element={<DashboardLayout />}>
                  <Route path="/student/dashboard" element={<StudentDashboard />} />
                  <Route path="/student/tests" element={<StudentTests />} />
                  <Route path="/student/live-quizzes" element={<LiveQuizzes />} />
                  <Route path="/student/games" element={<Games />} />
                  <Route path="/student/videos" element={<VideoLibrary />} />
                  <Route path="/student/tests/:id" element={<TestDetails />} />
                  <Route path="/student/analytics" element={<StudentAnalytics />} />
                  <Route path="/student/materials" element={<StudentMaterials />} />
                  <Route path="/student/results" element={<StudentResults />} />
                  <Route path="/student/profile" element={<StudentProfile />} />
                </Route>

                {/* Fullscreen Test Interface (Outside Layout) */}
                <Route path="/student/tests/:id/attempt" element={<TestAttempt />} />
                <Route path="/student/results/:id" element={<TestResult />} />
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
