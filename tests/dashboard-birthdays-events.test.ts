import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeBirthdayOccurrence,
  getCalendarWeekRange,
  getTodayInTimeZone,
} from "@/lib/date-timezone";
import { computeReconciledClassAttendance } from "@/lib/attendance-reconciliation";
import {
  archiveOrCloseEnquiry,
  getAdmissionsAnalytics,
  saveEnquiryRecord,
} from "@/lib/admissions-api";
import { listPublishedCurriculumForStudent, updatePlanTopic } from "@/lib/school-api";
import {
  createLessonPlanTopic,
  deleteAssessment,
  deleteCalendarEvent,
  getClassDetailedBreakdown,
  getSectionAttendanceSnapshot,
  listAssessmentResults,
  listBranchBirthdays,
  listCalendarEventsFiltered,
  listMagicalMoments,
  markClassAttendanceBatch,
  saveAssessment,
  saveAssessmentResultsBatch,
  saveCalendarEvent,
  saveMagicalMoment,
} from "@/lib/staff-teacher-api";
import { clearPersistenceStateForTests, erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_IX_B_ID,
  CLASS_KADUGODI_X_A_ID,
  DEMO_CLASS_ID,
  STUDENT_DEMO_ROW_ID,
  USER_ADMIN_ID,
  USER_PANEL_TEACHER_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
} from "@/lib/storage/seed";

beforeEach(() => {
  window.localStorage.clear();
  clearPersistenceStateForTests();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  clearPersistenceStateForTests();
});

describe("Timezone, Birthdays, Reconciled Attendance & Events", () => {
  it("computes today in Asia/Kolkata accurately across UTC midnight boundaries", () => {
    // 2026-06-14 20:00:00Z is 2026-06-15 01:30:00 IST
    const utcLate = new Date("2026-06-14T20:00:00.000Z");
    const ist = getTodayInTimeZone("Asia/Kolkata", utcLate);
    expect(ist.iso).toBe("2026-06-15");
    expect(ist.year).toBe(2026);
    expect(ist.month).toBe(6);
    expect(ist.day).toBe(15);

    const week = getCalendarWeekRange("2026-06-17"); // Wednesday
    expect(week.startIso).toBe("2026-06-15"); // Monday
    expect(week.endIso).toBe("2026-06-21"); // Sunday
  });

  it("handles Feb 29 birthdays in non-leap and leap years correctly", () => {
    const nonLeapToday = getTodayInTimeZone("Asia/Kolkata", new Date("2026-02-28T06:00:00.000Z"));
    const occNonLeap = computeBirthdayOccurrence("2012-02-29", nonLeapToday, 30);
    expect(occNonLeap).not.toBeNull();
    expect(occNonLeap!.nextBirthdayIso).toBe("2026-02-28");
    expect(occNonLeap!.isToday).toBe(true);
    expect(occNonLeap!.leapDayAdjusted).toBe(true);
    expect(occNonLeap!.ageTurning).toBe(14);

    const leapToday = getTodayInTimeZone("Asia/Kolkata", new Date("2028-02-29T06:00:00.000Z"));
    const occLeap = computeBirthdayOccurrence("2012-02-29", leapToday, 30);
    expect(occLeap).not.toBeNull();
    expect(occLeap!.nextBirthdayIso).toBe("2028-02-29");
    expect(occLeap!.isToday).toBe(true);
    expect(occLeap!.leapDayAdjusted).toBe(false);
    expect(occLeap!.ageTurning).toBe(16);
  });

  it("segments student and deduplicated staff birthdays and hides staff DOBs from students", () => {
    const fixedNow = new Date("2026-06-10T06:00:00.000Z");
    erpRepo.updateDatabase((db) => {
      // Set one active student birthday to today (June 10) and one next week (June 16)
      const st0 = db.tables.students.find((s) => s.class_id === DEMO_CLASS_ID);
      if (st0) st0.dob = "2012-06-10";
      const st1 = db.tables.students.filter((s) => s.class_id === DEMO_CLASS_ID)[1];
      if (st1) st1.dob = "2012-06-16";

      // Ensure a staff user present in both hr_employees and staff_members has June 10 birthday (must deduplicate!)
      const hr = db.tables.hr_employees.find((e) => e.user_id === USER_TEACHER_ID);
      if (hr) hr.dob = "1990-06-10";
      const sm = db.tables.staff_members.find((m) => m.user_id === USER_TEACHER_ID);
      if (sm) sm.dob = "1990-06-10";
    });

    const staffView = listBranchBirthdays({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
      now: fixedNow,
    });
    expect(staffView.meta.canViewStaffBirthdays).toBe(true);
    expect(staffView.students.today.length).toBeGreaterThanOrEqual(1);
    expect(staffView.students.upcoming.some((s) => s.nextBirthdayIso === "2026-06-16")).toBe(true);

    // Deduplicated staff entry for USER_TEACHER_ID
    const teacherMatches = staffView.staff.today.filter((s) => s.userId === USER_TEACHER_ID);
    expect(teacherMatches).toHaveLength(1);
    expect(teacherMatches[0]!.ageTurning).toBe(36);

    // Student privacy check: no staff birthdays, no ageTurning
    const studentView = listBranchBirthdays({
      userId: USER_STUDENT_ID,
      roles: ["student"],
      branchId: CAMPUS_VARTHUR_ID,
      now: fixedNow,
    });
    expect(studentView.meta.canViewStaffBirthdays).toBe(false);
    expect(studentView.staff.today).toHaveLength(0);
    expect(studentView.staff.upcoming).toHaveLength(0);
    expect(studentView.students.today.every((s) => s.ageTurning === null)).toBe(true);
  });

  it("reconciles attendance_records and attendance_days without double counting and skips unrecorded dates", () => {
    const targetDate = "2026-07-15";

    // Before marking -> no attendance recorded
    const emptySnap = getSectionAttendanceSnapshot({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
      date: targetDate,
    });
    expect(emptySnap.recordedClassesCount).toBe(0);
    expect(emptySnap.classes.every((r) => !r.hasRecordedData && r.attendancePct === null)).toBe(
      true,
    );

    const db = erpRepo.getDatabase();
    const classStudents = db.tables.students
      .filter((s) => s.class_id === DEMO_CLASS_ID)
      .slice(0, 3);
    expect(classStudents.length).toBe(3);

    markClassAttendanceBatch({
      userId: USER_TEACHER_ID,
      roles: ["teacher"],
      classId: DEMO_CLASS_ID,
      date: targetDate,
      entries: [
        { studentId: classStudents[0]!.id, status: "present" },
        { studentId: classStudents[1]!.id, status: "late" },
        { studentId: classStudents[2]!.id, status: "absent" },
      ],
    });

    // Note: markClassAttendanceBatch writes BOTH attendance_records and attendance_days;
    // reconciled helper must deduplicate to exactly 3 marked (2 present/late, 1 absent), NOT 6!
    const updatedDb = erpRepo.getDatabase();
    const demoClass = updatedDb.tables.classes.find((c) => c.id === DEMO_CLASS_ID)!;
    const reconciledSummary = computeReconciledClassAttendance({
      classes: [demoClass],
      students: updatedDb.tables.students,
      attendanceRecords: updatedDb.tables.attendance_records,
      attendanceDays: updatedDb.tables.attendance_days,
      date: targetDate,
    });
    const reconciled = reconciledSummary.classes[0]!;
    expect(reconciled.markedCount).toBe(3);
    expect(reconciled.present).toBe(1);
    expect(reconciled.late).toBe(1);
    expect(reconciled.absent).toBe(1);
    expect(reconciled.hasRecordedData).toBe(true);
    expect(reconciled.attendancePct).toBe(67); // Math.round((2 / 3) * 100)
  });

  it("filters calendar events by time window, category, and hides drafts from students", () => {
    const fixedNow = new Date("2026-06-10T06:00:00.000Z");

    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Staff Draft Planning Review",
        start_date: "2026-06-10",
        end_date: "2026-06-10",
        event_type: "Event",
        audience: "Teachers",
        organizer: "Campus Admin",
        status: "draft",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Mid-Term Science Olympiad",
        start_date: "2026-06-11",
        end_date: "2026-06-11",
        event_type: "Competition",
        audience: "All Campus Classes",
        organizer: "Campus Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const adminToday = listCalendarEventsFiltered({
      userId: USER_ADMIN_ID,
      branchId: CAMPUS_VARTHUR_ID,
      window: "today",
      includeDrafts: true,
      now: fixedNow,
    });
    expect(adminToday.some((e) => e.title === "Staff Draft Planning Review")).toBe(true);

    const studentWeek = listCalendarEventsFiltered({
      userId: USER_STUDENT_ID,
      branchId: CAMPUS_VARTHUR_ID,
      window: "week",
      includeDrafts: false,
      now: fixedNow,
    });
    expect(studentWeek.some((e) => e.title === "Staff Draft Planning Review")).toBe(false);
    expect(studentWeek.some((e) => e.title === "Mid-Term Science Olympiad")).toBe(true);

    const superEvents = listCalendarEventsFiltered({
      userId: USER_SUPERADMIN_ID,
      branchId: CAMPUS_VARTHUR_ID,
      eventType: "Competition",
      includeDrafts: true,
      now: fixedNow,
    });
    expect(superEvents.every((e) => e.event_type === "Competition")).toBe(true);
  });
});

describe("MarQ Feature Gap Integration Suite", () => {
  it("provides detailed class breakdown with teacher assignments, sorted roster, reconciled attendance, and RBAC enforcement", () => {
    const targetDate = "2026-08-04";
    const db = erpRepo.getDatabase();
    const classStudents = db.tables.students
      .filter((s) => s.class_id === DEMO_CLASS_ID)
      .slice(0, 2);

    markClassAttendanceBatch({
      userId: USER_PANEL_TEACHER_ID,
      roles: ["teacher"],
      classId: DEMO_CLASS_ID,
      date: targetDate,
      entries: [
        { studentId: classStudents[0]!.id, status: "present" },
        { studentId: classStudents[1]!.id, status: "absent" },
      ],
    });

    const detail = getClassDetailedBreakdown(
      DEMO_CLASS_ID,
      { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] },
      targetDate,
    );
    expect(detail.classRow.id).toBe(DEMO_CLASS_ID);
    expect(detail.branchName).toBeTruthy();
    expect(detail.students.length).toBeGreaterThanOrEqual(2);
    expect(detail.students[0]!.rollNo).toBeLessThanOrEqual(detail.students[1]!.rollNo);
    expect(detail.subjectAssignments.length).toBeGreaterThan(0);
    expect(detail.attendance.markedCount).toBe(2);
    expect(detail.attendance.present).toBe(1);
    expect(detail.attendance.absent).toBe(1);

    // RBAC checks
    expect(() =>
      getClassDetailedBreakdown(DEMO_CLASS_ID, { userId: USER_STUDENT_ID, roles: ["student"] }),
    ).toThrow(/Permission denied/i);

    expect(() =>
      getClassDetailedBreakdown(CLASS_IX_B_ID, {
        userId: USER_PANEL_TEACHER_ID,
        roles: ["teacher"],
      }),
    ).toThrow(/not assigned/i);

    expect(() =>
      getClassDetailedBreakdown(CLASS_KADUGODI_X_A_ID, {
        userId: USER_ADMIN_ID,
        roles: ["campus_admin"],
      }),
    ).toThrow(/cross-branch/i);

    const adminOtherClass = getClassDetailedBreakdown(CLASS_IX_B_ID, {
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
    });
    expect(adminOtherClass.classRow.id).toBe(CLASS_IX_B_ID);
  });

  it("edits and deletes assessments with orphan assessment_results cleanup and RBAC enforcement", () => {
    const created = saveAssessment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        class_id: CLASS_IX_B_ID,
        subject: "Mathematics",
        title: "Algebra Quiz 1",
        assessment_type: "Quiz",
        date: "2026-08-10",
        max_marks: 25,
        passing_marks: 10,
        teacher_id: USER_TEACHER_ID,
        teacher_name: "Varthur Teacher",
        status: "open",
      },
      { userId: USER_TEACHER_ID, roles: ["teacher"] },
    );

    saveAssessmentResultsBatch(
      created.id,
      [
        {
          student_id: STUDENT_DEMO_ROW_ID,
          marks_obtained: 22,
          submission_status: "graded",
          remarks: "Strong effort",
          updated_by: "Varthur Teacher",
        },
      ],
      { userId: USER_TEACHER_ID, roles: ["teacher"] },
    );
    expect(
      listAssessmentResults(created.id, { userId: USER_TEACHER_ID, roles: ["teacher"] }),
    ).toHaveLength(1);

    const edited = saveAssessment(
      {
        ...created,
        id: created.id,
        title: "Algebra Quiz 1 (Revised)",
        status: "completed",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(edited.id).toBe(created.id);
    expect(edited.title).toBe("Algebra Quiz 1 (Revised)");

    // Unassigned teacher cannot delete
    expect(() =>
      deleteAssessment(created.id, { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] }),
    ).toThrow(/not assigned/i);

    deleteAssessment(created.id, { userId: USER_TEACHER_ID, roles: ["teacher"] });
    const dbAfter = erpRepo.getDatabase();
    expect(dbAfter.tables.assessments.some((a) => a.id === created.id)).toBe(false);
    expect(dbAfter.tables.assessment_results.some((r) => r.assessment_id === created.id)).toBe(
      false,
    );
  });

  it("edits and deletes calendar events cleanly", () => {
    const ev = saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Term 1 PTM Draft",
        start_date: "2026-09-05",
        end_date: "2026-09-05",
        event_type: "PTM",
        audience: "Parents",
        organizer: "Campus Admin",
        status: "published",
        is_ptm: true,
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const updated = saveCalendarEvent(
      {
        ...ev,
        id: ev.id,
        title: "Term 1 PTM Final Schedule",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(updated.id).toBe(ev.id);
    expect(updated.title).toBe("Term 1 PTM Final Schedule");

    deleteCalendarEvent(ev.id, { userId: USER_ADMIN_ID, roles: ["campus_admin"] });
    const remaining = erpRepo.getDatabase().tables.calendar_events;
    expect(remaining.some((x) => x.id === ev.id)).toBe(false);
  });

  it("propagates curriculum dates and remarks to student Academics and keeps unpublished topics hidden", async () => {
    createLessonPlanTopic(
      {
        classId: DEMO_CLASS_ID,
        subject: "Science",
        academicYear: "2026-27",
        unitName: "Unit 3",
        chapter: "Light & Optics",
        topic: "Refraction through Prism",
        learningObjectives: "Trace ray deviation angles.",
        expectedDate: "2026-08-22",
        remarks: "Bring geometry box",
        publishedToStudents: true,
      },
      { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] },
    );

    const visibleTopic = erpRepo
      .getDatabase()
      .tables.lesson_plan_topics.find((t) => t.topic === "Refraction through Prism")!;
    expect(visibleTopic).toBeTruthy();

    await updatePlanTopic(
      visibleTopic.id,
      {
        completed: true,
        completed_on: "2026-08-21",
        remarks: "Completed ahead of schedule",
      },
      { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] },
    );

    createLessonPlanTopic(
      {
        classId: DEMO_CLASS_ID,
        subject: "Science",
        academicYear: "2026-27",
        chapter: "Teacher Key",
        topic: "Internal Question Bank",
        expectedDate: null,
        publishedToStudents: false,
      },
      { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] },
    );
    const hiddenTopic = erpRepo
      .getDatabase()
      .tables.lesson_plan_topics.find((t) => t.topic === "Internal Question Bank")!;
    expect(hiddenTopic).toBeTruthy();

    const studentPlans = await listPublishedCurriculumForStudent(DEMO_CLASS_ID);
    const sciencePlan = studentPlans.find((p) => p.subject === "Science");
    expect(sciencePlan).toBeTruthy();

    const foundVisible = sciencePlan!.lesson_plan_topics.find((t) => t.id === visibleTopic.id);
    expect(foundVisible).toBeTruthy();
    expect(foundVisible!.expected_date).toBe("2026-08-22");
    expect(foundVisible!.completed_on).toBe("2026-08-21");
    expect(foundVisible!.remarks).toBe("Completed ahead of schedule");
    expect(sciencePlan!.lesson_plan_topics.some((t) => t.id === hiddenTopic.id)).toBe(false);
  });

  it("exposes published text-only Magical Moments to students while hiding staff_only entries", () => {
    saveMagicalMoment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        class_id: DEMO_CLASS_ID,
        student_id: STUDENT_DEMO_ROW_ID,
        date: "2026-08-12",
        title: "Peer Mentorship Breakthrough",
        category: "Leadership",
        description: "Helped classmates master quadratic factoring during lab.",
        media: [],
        privacy_scope: "teachers_and_parents",
        status: "published",
        teacher_id: USER_PANEL_TEACHER_ID,
        teacher_name: "Class Teacher",
      },
      { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] },
    );

    saveMagicalMoment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        class_id: DEMO_CLASS_ID,
        student_id: STUDENT_DEMO_ROW_ID,
        date: "2026-08-12",
        title: "Internal Staff Note",
        category: "Kindness",
        description: "Counselor check-in note.",
        media: [],
        privacy_scope: "staff_only",
        status: "published",
        teacher_id: USER_PANEL_TEACHER_ID,
        teacher_name: "Class Teacher",
      },
      { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] },
    );

    const studentMoments = listMagicalMoments(DEMO_CLASS_ID, {
      userId: USER_STUDENT_ID,
      roles: ["student"],
    });
    const textHighlight = studentMoments.find((m) => m.title === "Peer Mentorship Breakthrough");
    expect(textHighlight).toBeTruthy();
    expect(textHighlight!.media).toHaveLength(0);
    expect(studentMoments.some((m) => m.title === "Internal Staff Note")).toBe(false);
  });

  it("closes admissions enquiries and returns accurate byBranch analytics", () => {
    const varthurEnq = saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        student_name: "Ishaan Kulkarni",
        applying_grade: "Class VI",
        parent_name: "Prakash Kulkarni",
        parent_phone: "9845022334",
        parent_email: "prakash@example.com",
        source: "Website",
        enquiry_date: "2026-08-01",
        status: "Enquiry Received",
        assigned_to: "Counsellor A",
        notes: "Requested campus tour.",
      },
      { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] },
    );

    saveEnquiryRecord(
      {
        branch_id: CAMPUS_KADUGODI_ID,
        academic_year: "2026-27",
        student_name: "Niharika Rao",
        applying_grade: "Class VII",
        parent_name: "Suresh Rao",
        parent_phone: "9845033445",
        parent_email: "suresh@example.com",
        source: "Walk-in",
        enquiry_date: "2026-08-02",
        status: "Enquiry Received",
        assigned_to: "Counsellor B",
        notes: "Sibling enquiry.",
      },
      { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] },
    );

    const closed = archiveOrCloseEnquiry(
      { enquiryId: varthurEnq.id, mode: "close" },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(closed.status).toBe("Not Interested");
    expect(closed.closed_reason).toBe("Closed");

    const analytics = getAdmissionsAnalytics({
      userId: USER_SUPERADMIN_ID,
      roles: ["system_admin"],
      branchId: "all",
    });
    expect(analytics.byBranch.some((b) => b.branchId === CAMPUS_VARTHUR_ID && b.count >= 1)).toBe(
      true,
    );
    expect(analytics.byBranch.some((b) => b.branchId === CAMPUS_KADUGODI_ID && b.count >= 1)).toBe(
      true,
    );
  });
});
