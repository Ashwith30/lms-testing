export type Role = 'trainer' | 'student' | 'admin' | 'institution';

export interface StudentProfile {
  userId: string;
  firstName: string;
  lastName: string;
  studentNumber?: string;
  phoneNumber?: string;
  dateOfBirth?: string;
  departmentId?: string;
  primaryBatchId?: string;
  enrollmentDate?: string;
}

export interface TrainerProfile {
  userId: string;
  firstName: string;
  lastName: string;
  employeeId?: string;
  specialization?: string;
  phoneNumber?: string;
  hireDate?: string;
}

export interface InstitutionProfile {
  userId: string;
  institutionName: string;
  contactPersonName?: string;
  supportEmail?: string;
  website?: string;
  address?: string;
}

export interface User {
  id: string;
  email: string;
  role: Role;
  status?: string;
  lastLoginAt?: string;
  createdAt?: string;
  updatedAt?: string;
  student_profile?: StudentProfile;
  trainer_profile?: TrainerProfile;
  institution_profile?: InstitutionProfile;
  
  // Backward compatibility properties added by backend
  name: string;
  studentId?: string;
  rollNo?: string;
  college?: string;
  department?: string;
  batch?: string;
  password?: string;
}

export interface Department {
  id: string;
  institutionId?: string;
  name: string;
  code?: string;
}

export interface Batch {
  id: string;
  departmentId: string;
  name: string;
  startDate?: string;
  endDate?: string;
}

export interface Course {
  id: string;
  name: string;
  description?: string;
  durationWeeks?: number;
}

export interface Topic {
  id: string;
  courseId: string;
  name: string;
  orderIndex: number;
}

export interface TrainerAssignment {
  id: string;
  trainerId: string;
  batchId?: string;
  institutionId?: string;
  topicId?: string;
  courseId?: string;
  startDate?: string;
  endDate?: string;
}

export interface StudentEnrollment {
  id: string;
  studentId: string;
  courseId: string;
  status: string;
  enrollmentDate: string;
  completionDate?: string;
}

export interface QuestionBank {
  id: string;
  name: string;
  description?: string;
  courseId?: string;
  topicId?: string;
  ownerId: string;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  questionCount?: number;
}

export interface QuestionOption {
  id: string;
  questionId: string;
  optionText: string;
  isCorrect: boolean;
  orderIndex: number;
}

export interface Question {
  id: string;
  questionBankId: string;
  sampleTests?: { input: string; expected: string }[]; // coding: visible sample test cases
  type?: string;
  text?: string;
  mediaUrl?: string;
  difficulty: string;
  marks: number;
  explanation?: string;
  tags?: string;
  options: any;
  
  // Backward compatibility
  question: string;
  correctAnswer?: string;
  category: string;
  isCorrect?: boolean | null;
  userSelectedOption?: string | null;

  // Exam engine (per-student paper)
  negativeMarks?: number;
  sectionIndex?: number;
  sectionId?: string | null;
  sectionTitle?: string | null;
  acceptedAnswers?: string[] | null;
  textAnswer?: string | null;
  marksAwarded?: number | null;
}

export interface PaperSection {
  index: number;
  id: string | null;
  title: string;
  instructions?: string | null;
  durationMinutes?: number | null;
  questionCount: number;
  state: 'open' | 'done' | 'current' | 'upcoming';
  endsAt?: string | null;
}

export interface AttemptPaperState {
  attemptId: string;
  status: string;
  startedAt?: string;
  expiresAt?: string;
  serverTime?: string;
  sequentialSections?: boolean;
  currentSectionIndex?: number;
  sections?: PaperSection[];
  strikes?: number;
  pauseAt?: number;
  submitAt?: number;
  flagged?: boolean;
  pausedAt?: string | null;
  autoResumeSeconds?: number;
  cameraEnabled?: boolean;
}

export interface AttemptPaper extends AttemptPaperState {
  questions: Question[];
}

export interface ViolationResult {
  action: 'warn' | 'paused' | 'auto_submitted' | 'logged' | 'closed';
  strikes: number;
  pauseAt?: number;
  submitAt?: number;
  status: string;
  counted?: boolean;
}

export interface TestSectionConfig {
  id?: string;
  title: string;
  instructions?: string | null;
  durationMinutes?: number | null;
  questionCount?: number | null;
  marksPerQuestion?: number | null;
  negativeMarks?: number | null;
  shuffleQuestions: boolean;
  questionIds: string[];
}

export interface ProctoringProfile {
  id: string;
  name: string;
  fullscreenRequired: boolean;
  cameraRequired: boolean;
  microphoneRequired: boolean;
  tabSwitchLimit: number;
  requireIDVerification: boolean;
}

export interface TestSettings {
  duration: number; // minutes
  attemptsAllowed: number;
  negativeMarking: boolean;
  randomizeQuestions: boolean;
  randomizeOptions: boolean;
  showResultImmediately: boolean;
  allowBackNavigation: boolean;
  fullscreenRequired: boolean;
  autoSubmit: boolean;
  enableCalculator: boolean;
  enablePalette: boolean;
  negativeMarkValue?: number | null; // marks deducted per wrong answer when negative marking is on (default: a quarter of the question's marks)
  strikePauseAt?: number; // proctoring strike that pauses the test for review (default 3)
  strikeSubmitAt?: number; // proctoring strike that auto-submits the test (default 5)
  cameraEnabled?: boolean; // camera proctoring; missing = on (older exams)
  autoResumeSeconds?: number; // a paused test resumes by itself after this many seconds (0 = wait for trainer)
  autoCheckCode?: boolean; // coding answers are run against hidden test cases after submit
}

export interface Test {
  id: string;
  title: string;
  courseId?: string;
  topicId?: string;
  description?: string;
  passingPercentage?: number;
  totalMarks: number;
  authorId?: string;
  status: string;
  proctoringProfileId?: string;
  createdAt: string;
  
  // Backward compatibility properties
  questionIds: string[];
  settings: TestSettings;
  createdBy?: string;
}

export interface Schedule {
  id: string;
  testId: string;
  startTime: string;
  endTime: string;
  durationMinutes?: number;
  attemptsAllowed?: number;
  
  // Backward compatibility
  assignedBatch?: string;
  assignedStudents: string[];
}

export interface ScheduleAssignment {
  id: string;
  scheduleId: string;
  assigneeType: string;
  assigneeId: string;
}

export interface ScheduleAttendanceStudent {
  id: string;
  name: string;
  email: string;
  studentId?: string;
  batch?: string;
  department?: string;
  status: 'completed' | 'in_progress' | 'missed';
  score?: number | null;
  percentage?: number | null;
  startedAt?: string | null;
  submittedAt?: string | null;
  attemptId?: string | null;
}

export interface ScheduleAttendance {
  scheduleId: string;
  testId: string;
  testTitle: string;
  startTime: string;
  endTime: string;
  assignedBatch?: string;
  totalEligible: number;
  completedCount: number;
  inProgressCount: number;
  missedCount: number;
  students: ScheduleAttendanceStudent[];
}

export interface ExtendSchedulePayload {
  extensionMinutes?: number;
  newEndTime?: string;
  mode?: 'all' | 'missed_only' | 'selected_students';
  selectedStudentIds?: string[];
  createMakeupSession?: boolean;
  resetIncompleteAttempts?: boolean;
  attemptsAllowed?: number;
}

export interface ProctoringSummary {
  tabSwitches: number;
  windowBlurs: number;
  appSwitchGestures: number;
  fullscreenExits: number;
  faceMissingIncidents: number;
  multipleFacesIncidents: number;
  phoneDetectedIncidents: number;
  devtoolsIncidents: number;
  shortcutsBlocked: number;
  totalViolations: number;
  trustScore: number;
}

export interface AnswerRecord {
  questionId: string;
  selectedOption: 'A' | 'B' | 'C' | 'D' | null;
  textAnswer?: string | null;
  status: 'not_visited' | 'visited' | 'answered' | 'marked';
  isCorrect?: boolean | null;
  marksAwarded?: number | null;
}

export interface ViolationLog {
  id: string;
  timestamp: string;
  type: ViolationType;
  reason: string;
  snapshotUrl?: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
}

export interface Attempt {
  id: string;
  studentId: string;
  scheduleId?: string;
  status: string;
  startedAt: string;
  submittedAt?: string;
  score?: number;
  percentage?: number;
  ipAddress?: string;
  deviceInfo?: string;
  
  // Backward compatibility
  testId: string;
  answers: Record<string, AnswerRecord>;
  violations: number;
  violationLogs?: ViolationLog[];
  proctoringSummary?: ProctoringSummary;
  expiresAt?: string;
  strikes?: number;
  flagged?: boolean;
  flagReason?: string | null;
  reviewStatus?: string | null;
  gradingStatus?: string | null;
  currentSectionIndex?: number;
}

export interface ProctoringLog {
  id: string;
  attemptId: string;
  timestamp: string;
  violationType: string;
  screenshotUrl?: string;
  severity?: string;
}

export interface Answer {
  id: string;
  attemptId: string;
  questionId: string;
  selectedOptionIds?: string;
  subjectiveText?: string;
  timeTakenSeconds?: number;
  isCorrect?: boolean;
}

export interface Material {
  id: string;
  title: string;
  description?: string;
  type: string;
  courseId?: string;
  topicId?: string;
  contentUrl?: string;
  authorId?: string;
  createdAt: string;
  updatedAt?: string;
  
  // Backward compatibility
  url?: string;
  content?: string;
  uploadedBy: string;
  isReleased: boolean;
  releasedAt?: string;
  assignedBatch?: string;
}

export type ViolationType = 
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'APP_SWITCH_GESTURE'
  | 'FULLSCREEN_EXIT'
  | 'FACE_MISSING'
  | 'MULTIPLE_FACES'
  | 'PHONE_DETECTED'
  | 'DEVTOOLS_OPEN'
  | 'SHORTCUT_BLOCKED'
  | 'CONTEXT_MENU_BLOCKED'
  | 'PAGE_RELOAD'
  | 'MULTIPLE_SCREENS'
  | 'SIDE_PANEL_SUSPECTED';

export interface NotificationItem {
  id: string;
  title: string;
  message?: string;
  description: string;
  time: string;
  isRead: boolean;
  type: 'info' | 'success' | 'alert' | 'warning' | 'announcement';
  link?: string;
  targetBatch?: string;
  targetRole?: string;
  priority?: 'normal' | 'high' | 'urgent';
  sendEmail?: boolean;
  senderId?: string;
  senderName?: string;
  createdAt?: string;
}

export interface BatchNotificationPayload {
  title: string;
  message: string;
  type?: 'info' | 'success' | 'alert' | 'warning' | 'announcement';
  targetBatch?: string;
  targetRole?: string;
  link?: string;
  priority?: 'normal' | 'high' | 'urgent';
  sendEmail?: boolean;
}

