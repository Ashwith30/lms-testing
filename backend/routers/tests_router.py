import json
import datetime
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import or_
from typing import List, Dict, Any, Optional, Union
import models
import schemas
from database import get_db
from auth import (
    get_current_user,
    require_roles,
    check_trainer_test_access,
    check_trainer_question_bank_access,
    get_authorized_test_ids_for_trainer,
    get_user_institution_id
)
import storage_service

router = APIRouter(prefix="/api", tags=["tests"])


def _is_schedule_assigned_to_student(sched: models.Schedule, student: models.User, db: Session) -> bool:
    """Return True if the schedule is assigned to the student (by batch, individual ID, or prior attempt)."""
    has_attempt = db.query(models.Attempt.id).filter(
        models.Attempt.studentId == student.id,
        models.Attempt.scheduleId == sched.id
    ).first()
    if has_attempt:
        return True

    assigned_batch = sched.assignedBatch
    assigned_students = sched.assignedStudents
    is_assigned = True
    if assigned_batch and str(assigned_batch).strip().lower() != "all":
        if not student.batch or student.batch.strip().lower() != str(assigned_batch).strip().lower():
            is_assigned = False
    if assigned_students and len(assigned_students) > 0 and "all" not in assigned_students:
        if student.id not in assigned_students:
            is_assigned = False
    return is_assigned


def _get_student_accessible_test_ids(student: models.User, db: Session) -> set:
    accessible = set()
    att_sched_ids = [
        r[0] for r in db.query(models.Attempt.scheduleId).filter(
            models.Attempt.studentId == student.id,
            models.Attempt.scheduleId.isnot(None)
        ).distinct().all()
    ]
    if att_sched_ids:
        for (tid,) in db.query(models.Schedule.testId).filter(models.Schedule.id.in_(att_sched_ids)).all():
            if tid:
                accessible.add(tid)

    published_scheds = db.query(models.Schedule).join(
        models.Test, models.Schedule.testId == models.Test.id
    ).filter(
        models.Test.status.ilike("published")
    ).all()
    for s in published_scheds:
        if _is_schedule_assigned_to_student(s, student, db):
            accessible.add(s.testId)
    return accessible


def _verify_trainer_question_ids_access(trainer: models.User, question_ids: list, db: Session) -> None:
    if not question_ids:
        return
    questions = db.query(models.Question).filter(models.Question.id.in_(question_ids)).all()
    bank_ids = {q.questionBankId for q in questions if q.questionBankId}
    if not bank_ids:
        return
    banks = db.query(models.QuestionBank).filter(models.QuestionBank.id.in_(bank_ids)).all()
    for bank in banks:
        if not check_trainer_question_bank_access(trainer, bank, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: One or more selected questions belong to an unauthorized private question bank."
            )


@router.get("/tests", response_model=Union[schemas.PaginatedResponse[schemas.Test], List[schemas.Test]])
def get_tests(
    createdBy: Optional[str] = None,
    authorId: Optional[str] = None,
    page: Optional[int] = None,
    limit: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    query = db.query(models.Test)
    if current_user.role == "student":
        accessible_ids = _get_student_accessible_test_ids(current_user, db)
        if not accessible_ids:
            return {"data": [], "total": 0, "page": max(1, page), "limit": max(1, limit) if limit else 50} if page is not None else []
        query = query.filter(models.Test.id.in_(accessible_ids))
    elif current_user.role == "trainer":
        auth_test_ids = get_authorized_test_ids_for_trainer(current_user, db)
        if not auth_test_ids:
            return {"data": [], "total": 0, "page": max(1, page), "limit": max(1, limit) if limit else 50} if page is not None else []
        query = query.filter(models.Test.id.in_(auth_test_ids))

    target_author = createdBy or authorId
    if target_author:
        query = query.filter(models.Test.authorId == target_author)

    if current_user.role == "institution":
        query = query.filter(
            or_(
                models.Test.institutionId == current_user.id,
                models.Test.authorId == current_user.id
            )
        )
    elif current_user.role == "trainer" and not target_author:
        trainer_inst = get_user_institution_id(current_user, db)
        auth_test_ids = get_authorized_test_ids_for_trainer(current_user, db)
        query = query.filter(
            or_(
                models.Test.id.in_(auth_test_ids),
                models.Test.authorId == current_user.id,
                (models.Test.institutionId == trainer_inst) if trainer_inst else False
            )
        )

    if page is not None:
        p = max(1, page)
        l = max(1, limit) if limit else 50
        total = query.count()
        items = query.offset((p - 1) * l).limit(l).all()
        return {"data": items, "total": total, "page": p, "limit": l}
    return query.all()

@router.get("/tests/{test_id}", response_model=schemas.Test)
def get_test(
    test_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    test = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    if current_user.role == "institution":
        if test.institutionId and test.institutionId != current_user.id and test.authorId != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Assessment belongs to another institution.")
    elif current_user.role == "trainer":
        if not check_trainer_test_access(current_user, test, db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Assessment belongs to another institution or you are not authorized.")
    elif current_user.role == "student":
        student_inst = get_user_institution_id(current_user, db)
        if test.institutionId and student_inst and test.institutionId != student_inst:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied: Assessment belongs to another institution.")
        if test.id not in _get_student_accessible_test_ids(current_user, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to view this assessment."
            )

    return test

@router.post("/tests", response_model=schemas.Test)
def create_test(
    test: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    test_id = test.get("id") or models.generate_uuid("test-")
    if current_user.role == "trainer":
        author_id = current_user.id
    else:
        author_id = test.get("createdBy") or test.get("authorId") or current_user.id
    now = models.get_utc_now()

    questionIds = test.get("questionIds", []) or []
    if current_user.role == "trainer":
        _verify_trainer_question_ids_access(current_user, questionIds, db)
    
    inst_id = test.get("institutionId")
    if not inst_id:
        if current_user.role == "institution":
            inst_id = current_user.id
        elif current_user.role == "trainer":
            inst_id = get_user_institution_id(current_user, db)

    profile = db.query(models.ProctoringProfile).first()
    
    settings_data = test.get("settings")
    settings_json = json.dumps(settings_data) if settings_data is not None else None

    db_test = models.Test(
        id=test_id,
        title=test.get("title", "New Test"),
        description=test.get("description", ""),
        courseId=test.get("courseId"),
        topicId=test.get("topicId"),
        passingPercentage=test.get("passingPercentage"),
        totalMarks=float(test.get("totalMarks") or 0.0),
        authorId=author_id,
        institutionId=inst_id,
        status=test.get("status", "Draft"),
        proctoringProfileId=test.get("proctoringProfileId") or (profile.id if profile else None),
        settings_json=settings_json,
        createdAt=test.get("createdAt") or now
    )
    db.add(db_test)
    
    # Handle question mappings
    for i, qid in enumerate(questionIds):
        db.add(models.TestQuestion(testId=test_id, questionId=qid, orderIndex=i))
        
    db.commit()
    db.refresh(db_test)
    return db_test

@router.put("/tests/{test_id}", response_model=schemas.Test)
def update_test(
    test_id: str,
    test: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    db_test = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not db_test:
        raise HTTPException(status_code=404, detail="Test not found")
        
    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, db_test, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to update this assessment."
            )

    # Standard column fields
    columns_to_update = ["title", "description", "courseId", "topicId", "passingPercentage", "totalMarks", "status", "proctoringProfileId"]
    for col in columns_to_update:
        if col in test:
            setattr(db_test, col, test[col])
            
    if "settings" in test:
        db_test.settings_json = json.dumps(test["settings"]) if test["settings"] is not None else None
        
    if "questionIds" in test:
        new_qids = test["questionIds"] or []
        if current_user.role == "trainer":
            _verify_trainer_question_ids_access(current_user, new_qids, db)
        # Replace mapping, keeping each retained question in its section
        previous = {
            tq.questionId: tq for tq in db.query(models.TestQuestion).filter(models.TestQuestion.testId == test_id).all()
        }
        db.query(models.TestQuestion).filter(models.TestQuestion.testId == test_id).delete()
        for i, qid in enumerate(new_qids):
            old_tq = previous.get(qid)
            db.add(models.TestQuestion(
                testId=test_id,
                questionId=qid,
                orderIndex=i,
                sectionId=old_tq.sectionId if old_tq else None,
                marks=old_tq.marks if old_tq else None,
            ))

    db.commit()
    db.refresh(db_test)
    return db_test

@router.delete("/tests/{test_id}")
def delete_test(
    test_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    db_test = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not db_test:
        raise HTTPException(status_code=404, detail="Test not found")
        
    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, db_test, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to delete this assessment."
            )

    # Reject deletion if any student attempts exist for this test (preserves assessment history)
    existing_attempts = db.query(models.Attempt).join(
        models.Schedule, models.Attempt.scheduleId == models.Schedule.id
    ).filter(models.Schedule.testId == test_id).first()
    if existing_attempts:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete assessment with existing student attempts. Assessment history and student submissions must be preserved."
        )

    db.query(models.TestQuestion).filter(models.TestQuestion.testId == test_id).delete()
    db.delete(db_test)
    db.commit()
    return {"message": "Deleted"}

@router.post("/tests/{test_id}/clone", response_model=schemas.Test)
def clone_test(
    test_id: str,
    payload: Optional[dict] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    orig = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not orig:
        raise HTTPException(status_code=404, detail="Test not found")

    if current_user.role == "trainer" and not check_trainer_test_access(current_user, orig, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: You are not authorized to clone this assessment."
        )
        
    custom_title = (payload or {}).get("title") or f"{orig.title} (Copy)"
    new_id = models.generate_uuid("test-")
    now = models.get_utc_now()
    
    cloned_test = models.Test(
        id=new_id,
        title=custom_title,
        description=orig.description,
        courseId=orig.courseId,
        topicId=orig.topicId,
        passingPercentage=orig.passingPercentage,
        totalMarks=orig.totalMarks,
        authorId=current_user.id,
        status="Draft",
        proctoringProfileId=orig.proctoringProfileId,
        settings_json=orig.settings_json,
        createdAt=now
    )
    db.add(cloned_test)
    
    for tq in orig.test_questions:
        db.add(models.TestQuestion(testId=new_id, questionId=tq.questionId, orderIndex=tq.orderIndex))
        
    db.commit()
    db.refresh(cloned_test)
    return cloned_test

@router.post("/tests/{test_id}/reconduct")
def reconduct_test(
    test_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    orig = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not orig:
        raise HTTPException(status_code=404, detail="Test not found")

    if current_user.role == "trainer" and not check_trainer_test_access(current_user, orig, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: You are not authorized to reconduct this assessment."
        )

    target_test_id = test_id
    cloned_test_obj = None

    if payload.get("cloneTest"):
        title = payload.get("newTestTitle") or f"{orig.title} (Reconduct)"
        new_test_id = models.generate_uuid("test-")
        now = models.get_utc_now()
        cloned_test_obj = models.Test(
            id=new_test_id,
            title=title,
            description=orig.description,
            courseId=orig.courseId,
            topicId=orig.topicId,
            passingPercentage=orig.passingPercentage,
            totalMarks=orig.totalMarks,
            authorId=current_user.id,
            status="Published",
            proctoringProfileId=orig.proctoringProfileId,
            settings_json=orig.settings_json,
            createdAt=now
        )
        db.add(cloned_test_obj)
        for tq in orig.test_questions:
            db.add(models.TestQuestion(testId=new_test_id, questionId=tq.questionId, orderIndex=tq.orderIndex))
        target_test_id = new_test_id

    # Create schedule
    s_id = models.generate_uuid("sch-")
    start_val = payload.get("startTime") or models.get_utc_now()
    end_val = payload.get("endTime") or (
        datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=2)
    ).isoformat()
    sched_inst = (cloned_test_obj.institutionId if cloned_test_obj else orig.institutionId) or (current_user.id if current_user.role == "institution" else get_user_institution_id(current_user, db))
    sched = models.Schedule(
        id=s_id,
        testId=target_test_id,
        institutionId=sched_inst,
        startTime=start_val,
        endTime=end_val,
        durationMinutes=payload.get("durationMinutes") or 60,
        attemptsAllowed=int(payload.get("attemptsAllowed") or 1)
    )
    db.add(sched)

    assigned_batch = payload.get("assignedBatch")
    assigned_students = payload.get("assignedStudents", [])

    if assigned_batch and assigned_batch != "all":
        batch = db.query(models.Batch).filter(
            or_(models.Batch.name == assigned_batch, models.Batch.id == assigned_batch)
        ).first()
        b_id = batch.id if batch else assigned_batch
        db.add(models.ScheduleAssignment(
            id=models.generate_uuid("sa-"),
            scheduleId=s_id,
            assigneeType="batch",
            assigneeId=b_id
        ))
        if batch:
            db.add(models.ScheduleBatchTarget(
                scheduleId=s_id,
                batchId=batch.id
            ))

    if assigned_students:
        for st_id in assigned_students:
            db.add(models.ScheduleAssignment(
                id=models.generate_uuid("sa-"),
                scheduleId=s_id,
                assigneeType="student",
                assigneeId=st_id
            ))
            st_user = db.query(models.User).filter(models.User.id == st_id).first()
            if st_user:
                db.add(models.ScheduleStudentTarget(
                    scheduleId=s_id,
                    studentId=st_id
                ))

    db.commit()
    db.refresh(sched)
    if cloned_test_obj:
        db.refresh(cloned_test_obj)

    return {
        "schedule": schemas.Schedule.model_validate(sched),
        "clonedTest": schemas.Test.model_validate(cloned_test_obj) if cloned_test_obj else None,
        "message": "Test reconducted and scheduled successfully."
    }

# --- Schedules CRUD ---
@router.get("/tests/{test_id}/schedules", response_model=List[schemas.Schedule])
def get_test_schedules(
    test_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    test = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, test, db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif current_user.role == "student":
        if (test.status or "").lower() != "published":
            return []
        all_scheds = db.query(models.Schedule).filter(models.Schedule.testId == test_id).all()
        return [s for s in all_scheds if _is_schedule_assigned_to_student(s, current_user, db)]

    return db.query(models.Schedule).filter(models.Schedule.testId == test_id).all()

@router.get("/schedules", response_model=Union[schemas.PaginatedResponse[schemas.Schedule], List[schemas.Schedule]])
def get_schedules(
    page: Optional[int] = None,
    limit: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    if current_user.role == "student":
        pub_scheds = db.query(models.Schedule).join(
            models.Test, models.Schedule.testId == models.Test.id
        ).filter(models.Test.status.ilike("published")).all()
        authorized = [s for s in pub_scheds if _is_schedule_assigned_to_student(s, current_user, db)]
        if page is not None:
            p = max(1, page)
            l = max(1, limit) if limit else 50
            return {"data": authorized[(p - 1) * l : p * l], "total": len(authorized), "page": p, "limit": l}
        return authorized

    query = db.query(models.Schedule)
    if current_user.role == "institution":
        query = query.filter(
            or_(
                models.Schedule.institutionId == current_user.id,
                models.Schedule.test.has(models.Test.institutionId == current_user.id),
                models.Schedule.test.has(models.Test.authorId == current_user.id)
            )
        )
    elif current_user.role == "trainer":
        auth_test_ids = get_authorized_test_ids_for_trainer(current_user, db)
        if not auth_test_ids:
            return {"data": [], "total": 0, "page": max(1, page), "limit": max(1, limit) if limit else 50} if page is not None else []
        query = query.filter(models.Schedule.testId.in_(auth_test_ids))

    if page is not None:
        p = max(1, page)
        l = max(1, limit) if limit else 50
        total = query.count()
        items = query.offset((p - 1) * l).limit(l).all()
        return {"data": items, "total": total, "page": p, "limit": l}
    return query.all()

@router.get("/schedules/{schedule_id}", response_model=schemas.Schedule)
def get_schedule(
    schedule_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    sched = db.query(models.Schedule).filter(models.Schedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    if current_user.role == "institution":
        if sched.institutionId and sched.institutionId != current_user.id:
            raise HTTPException(status_code=403, detail="Access denied: Schedule belongs to another institution.")
    elif current_user.role == "trainer":
        if not check_trainer_test_access(current_user, sched.test, db, schedule=sched):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    elif current_user.role == "student":
        student_inst = get_user_institution_id(current_user, db)
        if sched.institutionId and student_inst and sched.institutionId != student_inst:
            raise HTTPException(status_code=403, detail="Access denied: Schedule belongs to another institution.")
        test = sched.test
        if not test or (test.status or "").lower() != "published" or not _is_schedule_assigned_to_student(sched, current_user, db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    return sched

@router.post("/schedules", response_model=schemas.Schedule)
def create_schedule(
    sched: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    test_id = sched.get("testId")
    test = db.query(models.Test).filter(models.Test.id == test_id).first()
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
        
    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, test, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to schedule this assessment."
            )

    start_time = sched.get("startTime")
    end_time = sched.get("endTime")
    if not start_time or not end_time or not isinstance(start_time, str) or not isinstance(end_time, str):
        raise HTTPException(status_code=400, detail="Valid startTime and endTime are required.")
    start_dt = models.parse_utc_iso(start_time)
    end_dt = models.parse_utc_iso(end_time)
    if start_dt and end_dt and end_dt <= start_dt:
        raise HTTPException(status_code=400, detail="endTime must be after startTime.")

    try:
        attempts_allowed = int(sched.get("attemptsAllowed") if sched.get("attemptsAllowed") is not None else 1)
        if attempts_allowed < 1:
            raise ValueError("attemptsAllowed must be >= 1")
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="attemptsAllowed must be a positive integer.")

    s_id = sched.get("id") or models.generate_uuid("sch-")
    sched_inst = sched.get("institutionId") or test.institutionId or (current_user.id if current_user.role == "institution" else get_user_institution_id(current_user, db))
    db_sched = models.Schedule(
        id=s_id,
        testId=test_id,
        institutionId=sched_inst,
        startTime=start_time,
        endTime=end_time,
        durationMinutes=sched.get("durationMinutes"),
        attemptsAllowed=attempts_allowed
    )
    db.add(db_sched)
    
    assigned_batch = sched.get("assignedBatch")
    assigned_students = sched.get("assignedStudents", [])
    
    if assigned_batch and assigned_batch != "all":
        batch = db.query(models.Batch).filter(
            or_(models.Batch.name == assigned_batch, models.Batch.id == assigned_batch)
        ).first()
        b_id = batch.id if batch else assigned_batch
        db.add(models.ScheduleAssignment(
            id=models.generate_uuid("sa-"),
            scheduleId=s_id,
            assigneeType="batch",
            assigneeId=b_id
        ))
        if batch:
            db.add(models.ScheduleBatchTarget(
                scheduleId=s_id,
                batchId=batch.id
            ))
            
    if assigned_students:
        for st_id in assigned_students:
            db.add(models.ScheduleAssignment(
                id=models.generate_uuid("sa-"),
                scheduleId=s_id,
                assigneeType="student",
                assigneeId=st_id
            ))
            st_user = db.query(models.User).filter(models.User.id == st_id).first()
            if st_user:
                db.add(models.ScheduleStudentTarget(
                    scheduleId=s_id,
                    studentId=st_id
                ))

    db.commit()
    db.refresh(db_sched)
    return db_sched

@router.put("/schedules/{schedule_id}", response_model=schemas.Schedule)
def update_schedule(
    schedule_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    db_sched = db.query(models.Schedule).filter(models.Schedule.id == schedule_id).first()
    if not db_sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
        
    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, db_sched.test, db, schedule=db_sched):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to update this schedule."
            )

    if "testId" in payload and payload["testId"] != db_sched.testId:
        target_test = db.query(models.Test).filter(models.Test.id == payload["testId"]).first()
        if not target_test:
            raise HTTPException(status_code=404, detail="Target test not found")
        if current_user.role == "trainer" and not check_trainer_test_access(current_user, target_test, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to reassign this schedule to the target assessment."
            )

    for k in ["testId", "startTime", "endTime", "durationMinutes", "attemptsAllowed"]:
        if k in payload:
            setattr(db_sched, k, payload[k])
            
    if "assignedBatch" in payload:
        db.query(models.ScheduleAssignment).filter(
            models.ScheduleAssignment.scheduleId == schedule_id,
            models.ScheduleAssignment.assigneeType.ilike("batch")
        ).delete(synchronize_session=False)
        db.query(models.ScheduleBatchTarget).filter(
            models.ScheduleBatchTarget.scheduleId == schedule_id
        ).delete(synchronize_session=False)
        assigned_batch = payload.get("assignedBatch")
        if assigned_batch and assigned_batch != "all":
            batch = db.query(models.Batch).filter(
                or_(models.Batch.name == assigned_batch, models.Batch.id == assigned_batch)
            ).first()
            b_id = batch.id if batch else assigned_batch
            db.add(models.ScheduleAssignment(
                id=models.generate_uuid("sa-"),
                scheduleId=schedule_id,
                assigneeType="batch",
                assigneeId=b_id
            ))
            if batch:
                db.add(models.ScheduleBatchTarget(
                    scheduleId=schedule_id,
                    batchId=batch.id
                ))

    if "assignedStudents" in payload:
        db.query(models.ScheduleAssignment).filter(
            models.ScheduleAssignment.scheduleId == schedule_id,
            models.ScheduleAssignment.assigneeType.ilike("student")
        ).delete(synchronize_session=False)
        db.query(models.ScheduleStudentTarget).filter(
            models.ScheduleStudentTarget.scheduleId == schedule_id
        ).delete(synchronize_session=False)
        assigned_students = payload.get("assignedStudents") or []
        for st_id in assigned_students:
            db.add(models.ScheduleAssignment(
                id=models.generate_uuid("sa-"),
                scheduleId=schedule_id,
                assigneeType="student",
                assigneeId=st_id
            ))
            st_user = db.query(models.User).filter(models.User.id == st_id).first()
            if st_user:
                db.add(models.ScheduleStudentTarget(
                    scheduleId=schedule_id,
                    studentId=st_id
                ))

    db.commit()
    db.refresh(db_sched)
    return db_sched

@router.delete("/schedules/{schedule_id}")
def delete_schedule(
    schedule_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    db_sched = db.query(models.Schedule).filter(models.Schedule.id == schedule_id).first()
    if not db_sched:
        raise HTTPException(status_code=404, detail="Schedule not found")
        
    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, db_sched.test, db, schedule=db_sched):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to delete schedules for this assessment."
            )

    # Reject schedule deletion if ANY student attempts exist (protects exam history and audit integrity)
    existing_attempts = db.query(models.Attempt).filter(models.Attempt.scheduleId == schedule_id).first()
    if existing_attempts:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, 
            detail="Cannot delete schedule with existing student attempts. Completed and submitted attempts are permanent assessment records."
        )

    db.delete(db_sched)
    db.commit()
    return {"message": "Deleted"}

@router.get("/schedules/{schedule_id}/attendance")
def get_schedule_attendance(
    schedule_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    sched = db.query(models.Schedule).filter(models.Schedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, sched.test, db, schedule=sched):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to view attendance for this schedule."
            )

    assigned_batch = sched.assignedBatch
    assigned_students = sched.assignedStudents

    query = db.query(models.User).filter(models.User.role == "student")
    
    if assigned_students and len(assigned_students) > 0 and "all" not in assigned_students:
        query = query.filter(models.User.id.in_(assigned_students))
    elif assigned_batch and assigned_batch.lower() != "all":
        batch_obj = db.query(models.Batch).filter(models.Batch.name == assigned_batch).first()
        if batch_obj:
            query = query.join(models.StudentProfile, models.StudentProfile.userId == models.User.id)\
                         .filter(models.StudentProfile.primaryBatchId == batch_obj.id)
        else:
            query = query.join(models.StudentProfile, models.StudentProfile.userId == models.User.id)\
                         .filter(models.StudentProfile.primaryBatchId == assigned_batch)

    students = query.all()

    attempts = db.query(models.Attempt).filter(models.Attempt.scheduleId == schedule_id).all()
    attempts_by_student = {att.studentId: att for att in attempts}

    student_list = []
    completed_count = 0
    in_progress_count = 0
    missed_count = 0

    for st in students:
        att = attempts_by_student.get(st.id)

        status_str = "missed"
        score = None
        percentage = None
        started_at = None
        submitted_at = None
        attempt_id = None

        if att:
            attempt_id = att.id
            started_at = att.startedAt
            submitted_at = att.submittedAt
            if att.status in ("submitted", "auto_submitted", "completed"):
                status_str = "completed"
                score = att.score
                percentage = att.percentage
                completed_count += 1
            elif att.status == "in_progress":
                status_str = "in_progress"
                in_progress_count += 1
            else:
                status_str = "missed"
                missed_count += 1
        else:
            missed_count += 1

        student_list.append({
            "id": st.id,
            "name": st.name,
            "email": st.email,
            "studentId": st.studentId,
            "batch": st.batch,
            "department": st.department,
            "status": status_str,
            "score": score,
            "percentage": percentage,
            "startedAt": started_at,
            "submittedAt": submitted_at,
            "attemptId": attempt_id
        })

    return {
        "scheduleId": sched.id,
        "testId": sched.testId,
        "testTitle": sched.test.title if sched.test else "Assessment",
        "startTime": sched.startTime,
        "endTime": sched.endTime,
        "assignedBatch": sched.assignedBatch,
        "totalEligible": len(students),
        "completedCount": completed_count,
        "inProgressCount": in_progress_count,
        "missedCount": missed_count,
        "students": student_list
    }

@router.post("/schedules/{schedule_id}/extend")
def extend_schedule(
    schedule_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_roles("admin", "institution", "trainer"))
):
    sched = db.query(models.Schedule).filter(models.Schedule.id == schedule_id).first()
    if not sched:
        raise HTTPException(status_code=404, detail="Schedule not found")

    if current_user.role == "trainer":
        if not check_trainer_test_access(current_user, sched.test, db, schedule=sched):
            raise HTTPException(status_code=403, detail="You do not have permission to manage this schedule")

    extension_minutes = payload.get("extensionMinutes")
    new_end_time = payload.get("newEndTime")
    mode = payload.get("mode", "all")  # 'all', 'missed_only', 'selected_students'
    selected_student_ids = payload.get("selectedStudentIds", [])
    create_makeup_session = payload.get("createMakeupSession", False)
    reset_incomplete_attempts = payload.get("resetIncompleteAttempts", False)
    attempts_allowed = payload.get("attemptsAllowed")

    now = datetime.datetime.now(datetime.timezone.utc)
    
    # Compute target end time safely (avoids naive vs aware datetime TypeError and invalid ints)
    if new_end_time:
        if not isinstance(new_end_time, str) or not models.parse_utc_iso(new_end_time):
            raise HTTPException(status_code=400, detail="Invalid newEndTime format.")
        target_end_iso = new_end_time
    elif extension_minutes is not None:
        try:
            ext_mins = int(extension_minutes)
            if ext_mins <= 0:
                raise ValueError("extensionMinutes must be positive")
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="extensionMinutes must be a positive integer.")
        curr_end = models.parse_utc_iso(sched.endTime)
        base_time = max(now, curr_end) if curr_end else now
        target_end_iso = (base_time + datetime.timedelta(minutes=ext_mins)).isoformat()
    else:
        target_end_iso = (now + datetime.timedelta(minutes=60)).isoformat()

    # Determine target student IDs if filtered
    target_student_ids = list(selected_student_ids) if selected_student_ids else []
    if mode == "missed_only" and not target_student_ids:
        att_sub = db.query(models.Attempt.studentId).filter(
            models.Attempt.scheduleId == schedule_id,
            models.Attempt.status.in_(["submitted", "auto_submitted", "completed"])
        ).all()
        submitted_ids = {row[0] for row in att_sub}

        query = db.query(models.User.id).filter(models.User.role == "student")
        if sched.assignedStudents and len(sched.assignedStudents) > 0 and "all" not in sched.assignedStudents:
            query = query.filter(models.User.id.in_(sched.assignedStudents))
        elif sched.assignedBatch and sched.assignedBatch.lower() != "all":
            batch_obj = db.query(models.Batch).filter(models.Batch.name == sched.assignedBatch).first()
            if batch_obj:
                query = query.join(models.StudentProfile, models.StudentProfile.userId == models.User.id)\
                             .filter(models.StudentProfile.primaryBatchId == batch_obj.id)
            else:
                query = query.join(models.StudentProfile, models.StudentProfile.userId == models.User.id)\
                             .filter(models.StudentProfile.primaryBatchId == sched.assignedBatch)
        all_eligible_ids = [row[0] for row in query.all()]
        target_student_ids = [s_id for s_id in all_eligible_ids if s_id not in submitted_ids]

    # Mode 1: Dedicated makeup session for target students
    if create_makeup_session:
        if not target_student_ids:
            raise HTTPException(
                status_code=400,
                detail="No eligible missed or selected students found for a makeup session."
            )
        new_sched_id = models.generate_uuid("sch-")
        new_sched = models.Schedule(
            id=new_sched_id,
            testId=sched.testId,
            startTime=models.get_utc_now(),
            endTime=target_end_iso,
            durationMinutes=sched.durationMinutes,
            attemptsAllowed=attempts_allowed or sched.attemptsAllowed or 1
        )
        db.add(new_sched)
        
        for st_id in target_student_ids:
            db.add(models.ScheduleAssignment(
                id=models.generate_uuid("sa-"),
                scheduleId=new_sched_id,
                assigneeType="student",
                assigneeId=st_id
            ))

        if reset_incomplete_attempts:
            for st_id in target_student_ids:
                incomplete_atts = db.query(models.Attempt).filter(
                    models.Attempt.studentId == st_id,
                    models.Attempt.scheduleId.in_([schedule_id, new_sched_id]),
                    models.Attempt.status.notin_(["submitted", "auto_submitted", "completed"])
                ).all()
                for ia in incomplete_atts:
                    db.query(models.ProctoringLog).filter(models.ProctoringLog.attemptId == ia.id).delete()
                    db.query(models.Answer).filter(models.Answer.attemptId == ia.id).delete()
                    storage_service.delete_attempt_snapshots(ia.id)
                    db.delete(ia)

        db.commit()
        db.refresh(new_sched)
        return {
            "schedule": schemas.Schedule.model_validate(new_sched),
            "isMakeupSession": True,
            "targetStudentsCount": len(target_student_ids),
            "message": f"Makeup session created successfully for {len(target_student_ids)} missed student(s) until {target_end_iso[:16].replace('T', ' ')}."
        }

    # Mode 2: Direct extension of existing schedule
    sched.endTime = target_end_iso
    if attempts_allowed:
        sched.attemptsAllowed = int(attempts_allowed)

    if reset_incomplete_attempts:
        target_for_reset = target_student_ids if target_student_ids else None
        reset_query = db.query(models.Attempt).filter(
            models.Attempt.scheduleId == schedule_id,
            models.Attempt.status.notin_(["submitted", "auto_submitted", "completed"])
        )
        if target_for_reset:
            reset_query = reset_query.filter(models.Attempt.studentId.in_(target_for_reset))
        for ia in reset_query.all():
            db.query(models.ProctoringLog).filter(models.ProctoringLog.attemptId == ia.id).delete()
            db.query(models.Answer).filter(models.Answer.attemptId == ia.id).delete()
            storage_service.delete_attempt_snapshots(ia.id)
            db.delete(ia)

    db.commit()
    db.refresh(sched)
    return {
        "schedule": schemas.Schedule.model_validate(sched),
        "isMakeupSession": False,
        "targetStudentsCount": len(target_student_ids) if target_student_ids else None,
        "message": f"Session window extended successfully until {target_end_iso[:16].replace('T', ' ')}."
    }
