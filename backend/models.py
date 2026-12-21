import datetime
import json
import uuid
from sqlalchemy import Column, String, Integer, Boolean, Float, ForeignKey, Text, DateTime, Index, UniqueConstraint
from sqlalchemy.orm import relationship, object_session
try:
    from .database import Base
except (ImportError, ValueError):
    from database import Base

def get_utc_now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()

def parse_utc_iso(ts):
    if not ts or not isinstance(ts, str):
        return None
    try:
        cleaned = ts.strip().replace("Z", "+00:00")
        dt = datetime.datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        else:
            dt = dt.astimezone(datetime.timezone.utc)
        return dt
    except Exception:
        return None

def generate_uuid(prefix=""):
    u = str(uuid.uuid4())
    return f"{prefix}{u}" if prefix else u

class User(Base):
    __tablename__ = "users"
    id = Column(String(64), primary_key=True, index=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(50), nullable=False, index=True) # 'admin', 'institution', 'trainer', 'student'
    status = Column(String(50), default='active', index=True) # 'active', 'suspended', 'archived'
    lastLoginAt = Column(String(64), nullable=True)
    createdAt = Column(String(64), default=get_utc_now)
    updatedAt = Column(String(64), default=get_utc_now, onupdate=get_utc_now)

    student_profile = relationship("StudentProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    trainer_profile = relationship("TrainerProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    institution_profile = relationship("InstitutionProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")

    @property
    def name(self):
        if self.role == 'student' and self.student_profile:
            return f"{self.student_profile.firstName} {self.student_profile.lastName}".strip() or "Student"
        elif self.role == 'trainer' and self.trainer_profile:
            return f"{self.trainer_profile.firstName} {self.trainer_profile.lastName}".strip() or "Trainer"
        elif self.role == 'institution' and self.institution_profile:
            return self.institution_profile.institutionName or "Institution"
        return "User"

    @property
    def studentId(self):
        return self.student_profile.studentNumber if self.student_profile else None
        
    @property
    def department(self):
        if self.student_profile and getattr(self.student_profile, "department", None):
            return self.student_profile.department.name
        return self.student_profile.departmentId if self.student_profile else None
        
    @property
    def batch(self):
        if self.student_profile and self.student_profile.primaryBatch:
            return self.student_profile.primaryBatch.name
        return self.student_profile.primaryBatchId if self.student_profile else None

    @property
    def phoneNumber(self):
        if self.role == 'student' and self.student_profile:
            return self.student_profile.phoneNumber
        elif self.role == 'trainer' and self.trainer_profile:
            return self.trainer_profile.phoneNumber
        return None


class InstitutionProfile(Base):
    __tablename__ = "institution_profiles"
    userId = Column(String(64), ForeignKey("users.id"), primary_key=True)
    institutionName = Column(String(255), nullable=False)
    contactPersonName = Column(String(255), nullable=True)
    supportEmail = Column(String(255), nullable=True)
    website = Column(String(255), nullable=True)
    address = Column(Text, nullable=True)

    user = relationship("User", back_populates="institution_profile")
    departments = relationship("Department", back_populates="institution")


class Department(Base):
    __tablename__ = "departments"
    id = Column(String(64), primary_key=True, index=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId"), nullable=True, index=True)
    name = Column(String(255), nullable=False)
    code = Column(String(64), nullable=True)

    institution = relationship("InstitutionProfile", back_populates="departments")
    batches = relationship("Batch", back_populates="department")

    __table_args__ = (
        UniqueConstraint("institutionId", "name", name="uq_department_institution_name"),
    )


class Batch(Base):
    __tablename__ = "batches"
    id = Column(String(64), primary_key=True, index=True)
    departmentId = Column(String(64), ForeignKey("departments.id"), index=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId", ondelete="CASCADE"), nullable=True, index=True)
    name = Column(String(255), nullable=False)
    startDate = Column(String(64), nullable=True)
    endDate = Column(String(64), nullable=True)

    department = relationship("Department", back_populates="batches")
    institution = relationship("InstitutionProfile", foreign_keys=[institutionId])
    students = relationship("StudentProfile", back_populates="primaryBatch")

    __table_args__ = (
        UniqueConstraint("departmentId", "name", name="uq_batch_department_name"),
    )


class StudentProfile(Base):
    __tablename__ = "student_profiles"
    userId = Column(String(64), ForeignKey("users.id"), primary_key=True)
    firstName = Column(String(100), nullable=False)
    lastName = Column(String(100), nullable=False)
    studentNumber = Column(String(100), index=True, nullable=True)
    phoneNumber = Column(String(50), nullable=True)
    dateOfBirth = Column(String(64), nullable=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId"), nullable=True, index=True)
    departmentId = Column(String(64), ForeignKey("departments.id"), nullable=True, index=True)
    primaryBatchId = Column(String(64), ForeignKey("batches.id"), nullable=True, index=True)
    enrollmentDate = Column(String(64), nullable=True)

    user = relationship("User", back_populates="student_profile")
    primaryBatch = relationship("Batch", back_populates="students")
    department = relationship("Department")
    institution = relationship("InstitutionProfile", foreign_keys=[institutionId])

    __table_args__ = (
        UniqueConstraint("institutionId", "studentNumber", name="uq_institution_student_number"),
    )


class TrainerProfile(Base):
    __tablename__ = "trainer_profiles"
    userId = Column(String(64), ForeignKey("users.id"), primary_key=True)
    firstName = Column(String(100), nullable=False)
    lastName = Column(String(100), nullable=False)
    employeeId = Column(String(100), unique=True, index=True, nullable=True)
    specialization = Column(String(255), nullable=True)
    phoneNumber = Column(String(50), nullable=True)
    hireDate = Column(String(64), nullable=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId"), nullable=True, index=True)
    departmentId = Column(String(64), ForeignKey("departments.id"), nullable=True, index=True)

    user = relationship("User", back_populates="trainer_profile")


class Course(Base):
    __tablename__ = "courses"
    id = Column(String(64), primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    durationWeeks = Column(Integer, nullable=True)

    topics = relationship("Topic", back_populates="course")


class Topic(Base):
    __tablename__ = "topics"
    id = Column(String(64), primary_key=True, index=True)
    courseId = Column(String(64), ForeignKey("courses.id"), index=True)
    name = Column(String(255), nullable=False)
    orderIndex = Column(Integer, default=0)

    course = relationship("Course", back_populates="topics")


class TrainerAssignment(Base):
    __tablename__ = "trainer_assignments"
    id = Column(String(64), primary_key=True, index=True)
    trainerId = Column(String(64), ForeignKey("users.id"), nullable=False, index=True)
    batchId = Column(String(64), ForeignKey("batches.id"), nullable=True, index=True)
    institutionId = Column(String(64), ForeignKey("users.id"), nullable=True, index=True)
    topicId = Column(String(64), ForeignKey("topics.id"), nullable=True, index=True)
    courseId = Column(String(64), ForeignKey("courses.id"), nullable=True, index=True)
    startDate = Column(String(64), nullable=True)
    endDate = Column(String(64), nullable=True)


class StudentEnrollment(Base):
    __tablename__ = "student_enrollments"
    id = Column(String(64), primary_key=True, index=True)
    studentId = Column(String(64), ForeignKey("users.id"), nullable=False, index=True)
    courseId = Column(String(64), ForeignKey("courses.id"), nullable=False, index=True)
    status = Column(String(50), default="Enrolled") # Enrolled, In Progress, Completed, Dropped
    enrollmentDate = Column(String(64), default=get_utc_now)
    completionDate = Column(String(64), nullable=True)

    __table_args__ = (
        UniqueConstraint("studentId", "courseId", name="uq_enrollment_student_course"),
    )


class QuestionBank(Base):
    __tablename__ = "question_banks"
    id = Column(String(64), primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    courseId = Column(String(64), ForeignKey("courses.id"), nullable=True, index=True)
    topicId = Column(String(64), ForeignKey("topics.id"), nullable=True, index=True)
    ownerId = Column(String(64), ForeignKey("users.id"), nullable=False, index=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId", ondelete="CASCADE"), nullable=True, index=True)
    isPublic = Column(Boolean, default=False)
    createdAt = Column(String(64), default=get_utc_now)
    updatedAt = Column(String(64), default=get_utc_now, onupdate=get_utc_now)
    
    owner = relationship("User", foreign_keys=[ownerId])
    institution = relationship("InstitutionProfile", foreign_keys=[institutionId])
    questions = relationship("Question", back_populates="bank", cascade="all, delete-orphan")

    @property
    def questionCount(self):
        return len(self.questions) if self.questions is not None else 0

    @property
    def uploadedBy(self):
        return self.ownerId


class Question(Base):
    __tablename__ = "questions"
    id = Column(String(64), primary_key=True, index=True)
    questionBankId = Column(String(64), ForeignKey("question_banks.id"), index=True)
    type = Column(String(50), default="MCQ") # MCQ, MULTI_SELECT, TRUE_FALSE, FILL_BLANK, SUBJECTIVE
    text = Column(Text, nullable=False)
    mediaUrl = Column(Text, nullable=True)
    difficulty = Column(String(50), nullable=False, index=True)
    marks = Column(Float, default=1.0)
    explanation = Column(Text, nullable=True)
    tags = Column(Text, nullable=True) # JSON array of tags
    # FILL_BLANK: JSON list of accepted answers. Reserved for SQL/CODING keys later.
    answerKey_json = Column(Text, nullable=True)
    
    bank = relationship("QuestionBank", back_populates="questions")
    question_options = relationship("QuestionOption", back_populates="question", cascade="all, delete-orphan", order_by="QuestionOption.orderIndex")

    @property
    def question(self):
        return self.text
        
    @property
    def category(self):
        if self.tags:
            try:
                tags_list = json.loads(self.tags)
                if isinstance(tags_list, list) and tags_list:
                    return tags_list[0]
                if isinstance(tags_list, str):
                    return tags_list
            except Exception:
                return self.tags
        return "General"
        
    @property
    def options(self):
        letters = ["A", "B", "C", "D", "E", "F", "G", "H"]
        res = {}
        if self.question_options:
            for i, opt in enumerate(self.question_options):
                if i < len(letters):
                    res[letters[i]] = opt.optionText
        return res
        
    @property
    def acceptedAnswers(self):
        if not self.answerKey_json:
            return None
        try:
            parsed = json.loads(self.answerKey_json)
            return parsed if isinstance(parsed, list) else [str(parsed)]
        except Exception:
            return [self.answerKey_json]

    @property
    def correctAnswer(self):
        letters = ["A", "B", "C", "D", "E", "F", "G", "H"]
        if self.question_options:
            for i, opt in enumerate(self.question_options):
                if opt.isCorrect and i < len(letters):
                    return letters[i]
        return None


class QuestionOption(Base):
    __tablename__ = "question_options"
    id = Column(String(64), primary_key=True, index=True)
    questionId = Column(String(64), ForeignKey("questions.id", ondelete="CASCADE"), index=True)
    optionText = Column(Text, nullable=False)
    isCorrect = Column(Boolean, default=False)
    orderIndex = Column(Integer, default=0)

    question = relationship("Question", back_populates="question_options")


class ProctoringProfile(Base):
    __tablename__ = "proctoring_profiles"
    id = Column(String(64), primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    fullscreenRequired = Column(Boolean, default=True)
    cameraRequired = Column(Boolean, default=False)
    microphoneRequired = Column(Boolean, default=False)
    tabSwitchLimit = Column(Integer, default=3)
    requireIDVerification = Column(Boolean, default=False)


class Test(Base):
    __tablename__ = "tests"
    id = Column(String(64), primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    courseId = Column(String(64), ForeignKey("courses.id"), nullable=True, index=True)
    topicId = Column(String(64), ForeignKey("topics.id"), nullable=True, index=True)
    description = Column(Text, nullable=True)
    passingPercentage = Column(Float, nullable=True)
    totalMarks = Column(Float, default=0.0)
    authorId = Column(String(64), ForeignKey("users.id"), index=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId", ondelete="CASCADE"), nullable=True, index=True)
    status = Column(String(50), nullable=False, default="Draft", index=True) # 'Draft', 'Published', 'Archived'
    proctoringProfileId = Column(String(64), ForeignKey("proctoring_profiles.id"), nullable=True)
    settings_json = Column(Text, nullable=True)
    createdAt = Column(String(64), default=get_utc_now)
    
    author = relationship("User", foreign_keys=[authorId])
    institution = relationship("InstitutionProfile", foreign_keys=[institutionId])
    test_questions = relationship("TestQuestion", backref="test", cascade="all, delete-orphan", order_by="TestQuestion.orderIndex")
    schedules = relationship("Schedule", back_populates="test", cascade="all, delete-orphan")
    sections = relationship("TestSection", cascade="all, delete-orphan", order_by="TestSection.orderIndex")
    
    @property
    def questionIds(self):
        return [tq.questionId for tq in self.test_questions]

    @property
    def createdBy(self):
        return self.authorId
        
    @property
    def settings(self):
        default_settings = {
            "duration": 60,
            "attemptsAllowed": 1,
            "negativeMarking": False,
            "randomizeQuestions": False,
            "randomizeOptions": False,
            "showResultImmediately": True,
            "allowBackNavigation": True,
            "fullscreenRequired": True,
            "autoSubmit": True,
            "enableCalculator": False,
            "enablePalette": True
        }
        if self.settings_json:
            try:
                parsed = json.loads(self.settings_json)
                if isinstance(parsed, dict):
                    default_settings.update(parsed)
            except Exception:
                pass
        return default_settings


class TestSection(Base):
    """An ordered part of a test. Sections with a duration are taken one after another, each with its own server-enforced timer."""
    __tablename__ = "test_sections"
    id = Column(String(64), primary_key=True, index=True)
    testId = Column(String(64), ForeignKey("tests.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    instructions = Column(Text, nullable=True)
    orderIndex = Column(Integer, default=0)
    durationMinutes = Column(Integer, nullable=True)  # None = untimed section (shares the overall test timer)
    questionCount = Column(Integer, nullable=True)  # Draw this many questions at random from the section pool; None = all
    marksPerQuestion = Column(Float, nullable=True)  # Overrides question marks when set
    negativeMarks = Column(Float, nullable=True)  # Marks deducted per wrong answer; None = use test-level setting
    shuffleQuestions = Column(Boolean, default=True)


class TestQuestion(Base):
    __tablename__ = "test_questions"
    testId = Column(String(64), ForeignKey("tests.id", ondelete="CASCADE"), primary_key=True)
    questionId = Column(String(64), ForeignKey("questions.id", ondelete="CASCADE"), primary_key=True)
    orderIndex = Column(Integer, default=0)
    marks = Column(Float, nullable=True) # Overrides question.marks when set (2NF-01)
    sectionId = Column(String(64), ForeignKey("test_sections.id", ondelete="SET NULL"), nullable=True, index=True)

    __table_args__ = (
        Index("ix_test_questions_questionId", "questionId"),
    )


class Schedule(Base):
    __tablename__ = "schedules"
    id = Column(String(64), primary_key=True, index=True)
    testId = Column(String(64), ForeignKey("tests.id", ondelete="CASCADE"), index=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId", ondelete="CASCADE"), nullable=True, index=True)
    startTime = Column(String(64), nullable=False)
    endTime = Column(String(64), nullable=False)
    durationMinutes = Column(Integer, nullable=True)
    attemptsAllowed = Column(Integer, default=1)
    
    test = relationship("Test", back_populates="schedules")
    institution = relationship("InstitutionProfile", foreign_keys=[institutionId])
    assignments = relationship("ScheduleAssignment", back_populates="schedule", cascade="all, delete-orphan")
    batch_targets = relationship("ScheduleBatchTarget", backref="schedule", cascade="all, delete-orphan")
    student_targets = relationship("ScheduleStudentTarget", backref="schedule", cascade="all, delete-orphan")
    attempts = relationship("Attempt", back_populates="schedule")

    @property
    def assignedBatch(self):
        # Check normalized batch targets first
        if self.batch_targets:
            db = object_session(self)
            first_target = self.batch_targets[0]
            if db:
                batch = db.query(Batch).filter(Batch.id == first_target.batchId).first()
                if batch:
                    return batch.name
            return first_target.batchId

        if self.assignments:
            for a in self.assignments:
                if (a.assigneeType or "").lower() == "batch":
                    db = object_session(self)
                    if db:
                        batch = db.query(Batch).filter(Batch.id == a.assigneeId).first()
                        if batch:
                            return batch.name
                    return a.assigneeId
        return None
        
    @property
    def assignedStudents(self):
        students = []
        if self.student_targets:
            students.extend([st.studentId for st in self.student_targets])
        if self.assignments:
            for a in self.assignments:
                if (a.assigneeType or "").lower() == "student":
                    if a.assigneeId not in students:
                        students.append(a.assigneeId)
        return students


class ScheduleAssignment(Base):
    __tablename__ = "schedule_assignments"
    id = Column(String(64), primary_key=True, index=True)
    scheduleId = Column(String(64), ForeignKey("schedules.id", ondelete="CASCADE"), index=True)
    assigneeType = Column(String(50), nullable=False) # 'Student', 'Batch', 'Institution'
    assigneeId = Column(String(64), nullable=False)

    schedule = relationship("Schedule", back_populates="assignments")


class ScheduleBatchTarget(Base):
    __tablename__ = "schedule_batch_targets"
    scheduleId = Column(String(64), ForeignKey("schedules.id", ondelete="CASCADE"), primary_key=True)
    batchId = Column(String(64), ForeignKey("batches.id", ondelete="CASCADE"), primary_key=True)


class ScheduleStudentTarget(Base):
    __tablename__ = "schedule_student_targets"
    scheduleId = Column(String(64), ForeignKey("schedules.id", ondelete="CASCADE"), primary_key=True)
    studentId = Column(String(64), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)

    student = relationship("User", foreign_keys=[studentId])


class Attempt(Base):
    __tablename__ = "attempts"
    id = Column(String(64), primary_key=True, index=True)
    studentId = Column(String(64), ForeignKey("users.id"), index=True)
    scheduleId = Column(String(64), ForeignKey("schedules.id", ondelete="SET NULL"), nullable=True, index=True)
    testId = Column(String(64), ForeignKey("tests.id", ondelete="CASCADE"), nullable=True, index=True)
    status = Column(String(50), nullable=False, default="in_progress", index=True) # 'in_progress', 'submitted', 'auto_submitted', 'terminated_violation'
    startedAt = Column(String(64), nullable=False, default=get_utc_now)
    submittedAt = Column(String(64), nullable=True)
    score = Column(Float, nullable=True)
    percentage = Column(Float, nullable=True)
    violations = Column(Integer, default=0)
    violationLogs_json = Column(Text, nullable=True)
    proctoringSummary_json = Column(Text, nullable=True)
    ipAddress = Column(String(100), nullable=True)
    deviceInfo = Column(Text, nullable=True)
    # --- Exam engine (phase 1) ---
    questionPlan_json = Column(Text, nullable=True)  # Per-student drawn & shuffled paper, frozen at start
    currentSectionIndex = Column(Integer, default=0)
    sectionStartedAt = Column(String(64), nullable=True)
    strikes = Column(Integer, default=0)  # Server-counted proctoring strikes
    lastStrikeAt = Column(String(64), nullable=True)
    pausedAt = Column(String(64), nullable=True)
    pausedSeconds = Column(Integer, default=0)  # Time credited back after a trainer resumes a paused attempt
    flagged = Column(Boolean, default=False, index=True)
    flagReason = Column(Text, nullable=True)
    reviewStatus = Column(String(50), nullable=True)  # pending, cleared, cancelled, zeroed
    reloadCount = Column(Integer, default=0)
    gradingStatus = Column(String(50), nullable=True)  # complete, pending_manual

    schedule = relationship("Schedule", back_populates="attempts")
    student = relationship("User", foreign_keys=[studentId])
    test = relationship("Test", foreign_keys=[testId])
    answers_records = relationship("Answer", back_populates="attempt", cascade="all, delete-orphan")
    proctoring_logs = relationship("ProctoringLog", back_populates="attempt", cascade="all, delete-orphan")

    @property
    def questionPlan(self):
        if self.questionPlan_json:
            try:
                return json.loads(self.questionPlan_json)
            except Exception:
                return None
        return None

    @property
    def expiresAt(self):
        duration = 60
        plan = self.questionPlan
        plan_sections = (plan or {}).get("sections") or []
        if plan_sections and all(sec.get("durationMinutes") for sec in plan_sections):
            duration = sum(int(sec["durationMinutes"]) for sec in plan_sections)
        elif self.schedule and self.schedule.durationMinutes:
            duration = self.schedule.durationMinutes
        elif self.schedule and self.schedule.test and self.schedule.test.settings:
            duration = self.schedule.test.settings.get("duration", 60)
        elif self.test and self.test.settings:
            duration = self.test.settings.get("duration", 60)
        try:
            start = parse_utc_iso(self.startedAt)
            if not start:
                return None
            exp = start + datetime.timedelta(minutes=duration, seconds=int(self.pausedSeconds or 0))
            if self.schedule and self.schedule.endTime:
                sched_end = parse_utc_iso(self.schedule.endTime)
                if sched_end and sched_end < exp:
                    exp = sched_end
            return exp.isoformat()
        except Exception:
            return None

    @property
    def answers(self):
        result = {}
        if self.answers_records:
            for ans in self.answers_records:
                selected_opt = None
                if ans.selectedOptionIds:
                    try:
                        parsed = json.loads(ans.selectedOptionIds)
                        if isinstance(parsed, list) and parsed:
                            selected_opt = parsed[0]
                        elif isinstance(parsed, str):
                            selected_opt = parsed
                    except Exception:
                        selected_opt = ans.selectedOptionIds
                has_text = bool((ans.subjectiveText or "").strip())
                item = {
                    "questionId": ans.questionId,
                    "selectedOption": selected_opt,
                    "textAnswer": ans.subjectiveText,
                    "status": "answered" if (selected_opt or has_text) else "not_visited"
                }
                if self.status in ("submitted", "auto_submitted"):
                    item["isCorrect"] = ans.isCorrect
                    item["marksAwarded"] = ans.marksAwarded
                result[ans.questionId] = item
        return result

    @property
    def violationLogs(self):
        if self.proctoring_logs:
            return [
                {
                    "type": log.violationType,
                    "timestamp": log.timestamp,
                    "screenshotUrl": log.screenshotUrl,
                    "severity": log.severity
                }
                for log in sorted(self.proctoring_logs, key=lambda x: x.timestamp or "")
            ]
        if self.violationLogs_json:
            try:
                return json.loads(self.violationLogs_json)
            except Exception:
                pass
        return []

    @property
    def proctoringSummary(self):
        if self.proctoringSummary_json:
            try:
                return json.loads(self.proctoringSummary_json)
            except Exception:
                pass
        return {
            "tabSwitches": 0,
            "windowBlurs": 0,
            "appSwitchGestures": 0,
            "fullscreenExits": 0,
            "faceMissingIncidents": 0,
            "multipleFacesIncidents": 0,
            "phoneDetectedIncidents": 0,
            "devtoolsIncidents": 0,
            "shortcutsBlocked": 0,
            "totalViolations": self.violations or 0,
            "trustScore": max(0, 100 - (self.violations or 0) * 15)
        }


class ProctoringLog(Base):
    __tablename__ = "proctoring_logs"
    id = Column(String(64), primary_key=True, index=True)
    attemptId = Column(String(64), ForeignKey("attempts.id", ondelete="CASCADE"), index=True)
    timestamp = Column(String(64), nullable=False)
    violationType = Column(String(100), nullable=False)
    screenshotUrl = Column(Text, nullable=True)
    severity = Column(String(50), nullable=True)

    attempt = relationship("Attempt", back_populates="proctoring_logs")

    __table_args__ = (
        Index("ix_proctoring_logs_attempt_type_ts", "attemptId", "violationType", "timestamp"),
    )


class Answer(Base):
    __tablename__ = "answers"
    id = Column(String(64), primary_key=True, index=True)
    attemptId = Column(String(64), ForeignKey("attempts.id", ondelete="CASCADE"), index=True)
    questionId = Column(String(64), ForeignKey("questions.id"), index=True)
    selectedOptionId = Column(String(64), ForeignKey("question_options.id", ondelete="SET NULL"), nullable=True, index=True)
    selectedOptionIds = Column(Text, nullable=True) # JSON array or string
    subjectiveText = Column(Text, nullable=True)
    timeTakenSeconds = Column(Integer, nullable=True)
    isCorrect = Column(Boolean, nullable=True)
    marksAwarded = Column(Float, nullable=True)  # Set by auto-grading, or by a trainer for written answers
    testResults_json = Column(Text, nullable=True)  # Coding answers: test cases passed on Judge0 (code_grading)

    attempt = relationship("Attempt", back_populates="answers_records")
    question = relationship("Question")

    __table_args__ = (
        UniqueConstraint("attemptId", "questionId", name="uq_answer_attempt_question"),
    )


class Material(Base):
    __tablename__ = "materials"
    id = Column(String(64), primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    type = Column(String(50), nullable=False) # 'PDF', 'Video', 'Link', 'Note'
    courseId = Column(String(64), ForeignKey("courses.id"), nullable=True, index=True)
    topicId = Column(String(64), ForeignKey("topics.id"), nullable=True, index=True)
    contentUrl = Column(Text, nullable=True)
    authorId = Column(String(64), ForeignKey("users.id"), nullable=False, index=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId", ondelete="CASCADE"), nullable=True, index=True)
    isReleased = Column(Boolean, default=True, index=True)
    releasedAt = Column(String(64), nullable=True)
    createdAt = Column(String(64), default=get_utc_now)
    updatedAt = Column(String(64), default=get_utc_now, onupdate=get_utc_now)

    author = relationship("User", foreign_keys=[authorId])
    institution = relationship("InstitutionProfile", foreign_keys=[institutionId])
    assignments = relationship("MaterialAssignment", back_populates="material", cascade="all, delete-orphan")
    batch_targets = relationship("MaterialBatchTarget", backref="material", cascade="all, delete-orphan")

    @property
    def uploadedBy(self):
        return self.authorId

    @property
    def url(self):
        return self.contentUrl

    @property
    def content(self):
        return self.description

    @property
    def assignedBatch(self):
        # Support normalized batch targets
        if self.batch_targets:
            return self.batch_targets[0].batchId
        if not self.assignments:
            return "all"
        for a in self.assignments:
            if (a.assigneeType or "").strip().lower() == "batch":
                return a.assigneeId
        return "all"

    @property
    def assignedBatches(self):
        batches = []
        if self.batch_targets:
            batches.extend([bt.batchId for bt in self.batch_targets])
        if self.assignments:
            for a in self.assignments:
                if (a.assigneeType or "").strip().lower() == "batch" and a.assigneeId not in batches:
                    batches.append(a.assigneeId)
        return batches or ["all"]


class MaterialAssignment(Base):
    __tablename__ = "material_assignments"
    id = Column(String(64), primary_key=True, index=True)
    materialId = Column(String(64), ForeignKey("materials.id", ondelete="CASCADE"), index=True)
    assigneeType = Column(String(50), nullable=False) # 'Student', 'Batch', 'Institution', 'Course'
    assigneeId = Column(String(64), nullable=False)
    releaseDate = Column(String(64), nullable=True)

    material = relationship("Material", back_populates="assignments")


class MaterialBatchTarget(Base):
    __tablename__ = "material_batch_targets"
    materialId = Column(String(64), ForeignKey("materials.id", ondelete="CASCADE"), primary_key=True)
    batchId = Column(String(64), ForeignKey("batches.id", ondelete="CASCADE"), primary_key=True)


class Notification(Base):
    __tablename__ = "notifications"
    id = Column(String(64), primary_key=True, index=True)
    title = Column(String(255), nullable=False)
    message = Column(Text, nullable=False)
    type = Column(String(50), default="info")  # 'info', 'alert', 'success', 'warning', 'announcement'
    targetBatch = Column(String(100), default="all")  # 'all' or batch name or batch id (e.g. 'Class of 2026', 'batch-2026')
    targetRole = Column(String(50), default="student", index=True)  # 'all', 'student', 'trainer', 'institution'
    link = Column(String(255), nullable=True)
    priority = Column(String(20), default="normal")  # 'normal', 'high', 'urgent'
    sendEmail = Column(Boolean, default=False)
    senderId = Column(String(64), ForeignKey("users.id"), nullable=True, index=True)
    institutionId = Column(String(64), ForeignKey("institution_profiles.userId", ondelete="CASCADE"), nullable=True, index=True)
    senderName = Column(String(255), nullable=True)
    createdAt = Column(String(64), default=get_utc_now, index=True)

    sender = relationship("User", foreign_keys=[senderId])
    institution = relationship("InstitutionProfile", foreign_keys=[institutionId])
    reads = relationship("NotificationRead", back_populates="notification", cascade="all, delete-orphan")
    batch_targets = relationship("NotificationBatchTarget", backref="notification", cascade="all, delete-orphan")

    @property
    def description(self):
        return self.message


class NotificationBatchTarget(Base):
    __tablename__ = "notification_batch_targets"
    notificationId = Column(String(64), ForeignKey("notifications.id", ondelete="CASCADE"), primary_key=True)
    batchId = Column(String(64), ForeignKey("batches.id", ondelete="CASCADE"), primary_key=True)


class NotificationRead(Base):
    __tablename__ = "notification_reads"
    id = Column(String(64), primary_key=True, index=True)
    notificationId = Column(String(64), ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False, index=True)
    userId = Column(String(64), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    readAt = Column(String(64), default=get_utc_now)

    notification = relationship("Notification", back_populates="reads")
    user = relationship("User")

    __table_args__ = (
        UniqueConstraint("notificationId", "userId", name="uq_notification_read_user"),
    )


class RateLimitEvent(Base):
    __tablename__ = "rate_limit_events"
    id = Column(String(64), primary_key=True, index=True)
    key = Column(String(255), nullable=False, index=True)
    scope = Column(String(50), nullable=False, index=True)
    timestamp = Column(Float, nullable=False, index=True)
    createdAt = Column(String(64), default=get_utc_now)

    __table_args__ = (
        Index("ix_rate_limit_events_scope_key_ts", "scope", "key", "timestamp"),
    )


class ExamLink(Base):
    """A shareable open link for one exam sitting: students on the roster enter with their roll number."""
    __tablename__ = "exam_links"
    code = Column(String(32), primary_key=True, index=True)
    scheduleId = Column(String(64), ForeignKey("schedules.id", ondelete="CASCADE"), nullable=False, index=True)
    testId = Column(String(64), ForeignKey("tests.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    batchLabel = Column(String(255), nullable=True)
    isOpen = Column(Boolean, default=False)
    createdBy = Column(String(64), ForeignKey("users.id"), nullable=True, index=True)
    createdAt = Column(String(64), default=get_utc_now)


class AppSetting(Base):
    """Server-side settings changed by admins at runtime (e.g. the Judge0 API key). Never sent to students."""
    __tablename__ = "app_settings"
    key = Column(String(100), primary_key=True)
    value = Column(Text, nullable=True)
    updatedBy = Column(String(64), nullable=True)
    updatedAt = Column(String(64), default=get_utc_now, onupdate=get_utc_now)
