import { beforeEach, describe, expect, it } from "vitest";
import { erpRepo } from "@/lib/storage/repository";
import {
  CURRENT_SCHEMA_VERSION,
  CAMPUS_VARTHUR_ID,
  DEMO_CLASS_ID,
  CLASS_IX_B_ID,
  STUDENT_DEMO_ROW_ID,
} from "@/lib/storage/seed";
import { SCHEMA_MIGRATION_REGISTRY } from "@/lib/platform/backend-adapter";
import { detectTimetableConflicts, publishTimetable } from "@/lib/school-api";
import {
  activateAcademicYear,
  cancelTimetableSubstitution,
  closeAcademicYear,
  computeCurriculumCoverageReport,
  executeAcademicYearRollover,
  getActiveAcademicYear,
  getStudent360Profile,
  listAcademicYears,
  listCounsellingAppointments,
  listSchoolPolicies,
  listStudentBehaviorRecords,
  listStudentDevelopmentRecords,
  listStudentLifecycleHistory,
  listTimetableRevisions,
  listTimetableSubstitutions,
  previewAcademicYearRollover,
  promoteOrTransferStudents,
  saveAcademicYear,
  saveCounsellingAppointment,
  saveSchoolPolicy,
  saveStudentBehaviorRecord,
  saveStudentDevelopmentRecord,
  saveTimetableSubstitution,
} from "@/lib/stage1-api";

const ADMIN_ACTOR = {
  userId: "20000000-0000-4000-8000-000000000004",
  actorName: "Campus Admin",
  roles: ["campus_admin" as const],
  branchId: CAMPUS_VARTHUR_ID,
};

const TEACHER_ACTOR = {
  userId: "20000000-0000-4000-8000-000000000003",
  actorName: "Panel Demo Teacher",
  roles: ["teacher" as const],
  branchId: CAMPUS_VARTHUR_ID,
};

describe("Stage 1 — Functional Completeness & School Operations (Schema v14)", () => {
  beforeEach(() => {
    erpRepo.resetDemoDatabase();
  });

  it("upgrades schema cleanly to v14 with migration registry entry and seeded reference tables", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(14);
    const mig = SCHEMA_MIGRATION_REGISTRY.find((m) => m.fromVersion === 13 && m.toVersion === 14);
    expect(mig).toBeDefined();
    expect(mig?.name).toBe("stage1_academic_lifecycle_timetable_student_dev");

    const db = erpRepo.getDatabase();
    expect(db.schemaVersion).toBe(14);
    expect(db.tables.academic_years.length).toBeGreaterThanOrEqual(3);
    expect(db.tables.school_policies.length).toBeGreaterThanOrEqual(5);
    expect(getActiveAcademicYear()?.code).toBe("2026-27");
  });

  it("supports academic year creation, activation, closure, and guards closed reactivation", () => {
    const created = saveAcademicYear(
      {
        code: "2028-29",
        label: "Academic Year 2028–29",
        start_date: "2028-04-01",
        end_date: "2029-03-31",
        terms: [
          {
            id: "t1",
            name: "Term 1",
            start_date: "2028-04-01",
            end_date: "2028-09-30",
            is_active: false,
          },
        ],
      },
      ADMIN_ACTOR,
    );
    expect(created.status).toBe("draft");
    expect(() =>
      saveAcademicYear(
        {
          code: "2028-29",
          label: "Dup",
          start_date: "2028-04-01",
          end_date: "2029-03-31",
          terms: [],
        },
        ADMIN_ACTOR,
      ),
    ).toThrow(/already exists/i);

    const active = activateAcademicYear(created.id, ADMIN_ACTOR);
    expect(active.is_current).toBe(true);
    expect(erpRepo.getDatabase().organisation.academic_year).toBe("2028-29");

    const closed = closeAcademicYear(created.id, ADMIN_ACTOR);
    expect(closed.status).toBe("closed");
    expect(() => activateAcademicYear(closed.id, ADMIN_ACTOR)).toThrow(/cannot be reactivated/i);
  });

  it("enforces RBAC on academic year management, promotions, and counselling notes", () => {
    expect(() =>
      saveAcademicYear(
        {
          code: "2030-31",
          label: "Unauthorized",
          start_date: "2030-04-01",
          end_date: "2031-03-31",
          terms: [],
        },
        TEACHER_ACTOR,
      ),
    ).toThrow(/Permission denied/i);

    expect(() =>
      promoteOrTransferStudents(
        {
          academicYear: "2026-27",
          decisions: [{ studentId: STUDENT_DEMO_ROW_ID, action: "graduate" }],
        },
        TEACHER_ACTOR,
      ),
    ).toThrow(/Permission denied/i);

    saveCounsellingAppointment(
      {
        student_id: STUDENT_DEMO_ROW_ID,
        academic_year: "2026-27",
        scheduled_date: "2026-12-20",
        scheduled_time: "11:00",
        counsellor_name: "Dr. Meera",
        topic_category: "Study Habits",
        status: "scheduled",
        confidential_notes: "Sensitive family context — restricted",
      },
      ADMIN_ACTOR,
    );

    const adminView = listCounsellingAppointments({ studentId: STUDENT_DEMO_ROW_ID }, ADMIN_ACTOR);
    expect(adminView[0]?.confidential_notes).toContain("Sensitive family context");

    const teacherView = listCounsellingAppointments(
      { studentId: STUDENT_DEMO_ROW_ID },
      TEACHER_ACTOR,
    );
    expect(teacherView[0]?.confidential_notes).toBeNull();
  });

  it("promotes students while preserving historical enrollment snapshots and lifecycle logs", () => {
    const res = promoteOrTransferStudents(
      {
        academicYear: "2026-27",
        targetAcademicYear: "2027-28",
        decisions: [
          {
            studentId: STUDENT_DEMO_ROW_ID,
            action: "promote",
            toClassId: CLASS_IX_B_ID,
            reason: "Completed academic year",
          },
        ],
      },
      ADMIN_ACTOR,
    );
    expect(res.processed).toBe(1);
    const db = erpRepo.getDatabase();
    const updated = db.tables.students.find((s) => s.id === STUDENT_DEMO_ROW_ID);
    expect(updated?.class_id).toBe(CLASS_IX_B_ID);
    expect(updated?.academic_year).toBe("2027-28");

    const snapshot = db.tables.student_enrollments.find(
      (e) => String(e.student_id) === STUDENT_DEMO_ROW_ID && String(e.academic_year) === "2026-27",
    );
    expect(snapshot).toBeDefined();
    expect(String(snapshot?.class_id)).toBe(DEMO_CLASS_ID);

    const history = listStudentLifecycleHistory({ studentId: STUDENT_DEMO_ROW_ID });
    expect(history.some((h) => h.reason === "Completed academic year")).toBe(true);
  });

  it("executes idempotent safe academic-year rollover without duplicating timetables or fee heads", () => {
    const years = listAcademicYears();
    const fromAy = years.find((y) => y.code === "2026-27")!;
    const toAy = years.find((y) => y.code === "2027-28")!;

    const preview = previewAcademicYearRollover(fromAy.id, toAy.id);
    expect(preview.activeStudentsCount).toBeGreaterThan(0);

    const first = executeAcademicYearRollover(
      {
        fromYearId: fromAy.id,
        toYearId: toAy.id,
        cloneTimetables: true,
        cloneFeeStructures: true,
        activateTargetYear: false,
      },
      ADMIN_ACTOR,
    );
    expect(first.enrollmentsArchived).toBeGreaterThan(0);

    // Second run must be idempotent (0 new duplicates)
    const second = executeAcademicYearRollover(
      {
        fromYearId: fromAy.id,
        toYearId: toAy.id,
        cloneTimetables: true,
        cloneFeeStructures: true,
      },
      ADMIN_ACTOR,
    );
    expect(second.timetablesCloned).toBe(0);
    expect(second.feeStructuresCloned).toBe(0);
    expect(second.enrollmentsArchived).toBe(0);
  });

  it("detects cross-class room/lab clashes and records timetable revision snapshots on publish", async () => {
    const db = erpRepo.getDatabase();
    // Seed a published slot in DEMO_CLASS_ID occupying Physics Lab on Mon 08:10-08:50
    erpRepo.updateDatabase((draft) => {
      const existing = draft.tables.timetables.find((t) => t.class_id === DEMO_CLASS_ID);
      const slot = {
        id: "lab-slot-1",
        day: "Mon",
        period_no: 1,
        start_time: "08:10",
        end_time: "08:50",
        subject: "Physics",
        teacher: "Dr. A. Rao",
        room: "Physics Lab",
      };
      if (existing) {
        existing.published_slots = [slot];
        existing.draft_slots = [slot];
      }
    });

    const conflicts = detectTimetableConflicts({
      classId: CLASS_IX_B_ID,
      academicYear: "2026-27",
      slots: [
        {
          id: "lab-slot-2",
          day: "Mon",
          period_no: 1,
          start_time: "08:10",
          end_time: "08:50",
          subject: "Chemistry",
          teacher: "Ms. K. Nair",
          room: "physics lab", // case-insensitive match!
        },
      ],
    });
    expect(conflicts.some((c) => c.kind === "room_clash")).toBe(true);

    // Publish a non-conflicting timetable and confirm revision history snapshot
    await publishTimetable(
      {
        classId: CLASS_IX_B_ID,
        academicYear: "2026-27",
        slots: [
          {
            id: "clean-slot-1",
            day: "Mon",
            period_no: 1,
            start_time: "08:10",
            end_time: "08:50",
            subject: "Mathematics",
            teacher: "Ms. K. Nair",
            room: "Room 204",
          },
        ],
        editorName: "Campus Admin",
      },
      { userId: ADMIN_ACTOR.userId, roles: ["campus_admin"] },
    );

    const revs = listTimetableRevisions({ classId: CLASS_IX_B_ID, academicYear: "2026-27" });
    expect(revs.length).toBeGreaterThanOrEqual(1);
    expect(revs[0]?.version_no).toBe(1);
    expect(db.tables.classes.length).toBeGreaterThan(0);
  });

  it("manages teacher substitutions and prevents double-booking a substitute teacher", () => {
    const sub = saveTimetableSubstitution(
      {
        classId: DEMO_CLASS_ID,
        academicYear: "2026-27",
        date: "2026-12-22",
        day: "Tue",
        period_no: 2,
        start_time: "08:50",
        end_time: "09:35",
        original_subject: "Physics",
        original_teacher: "Dr. A. Rao",
        substitution_type: "substitute",
        substitute_teacher: "Mr. Vikram S.",
        room: "Room 101",
        reason: "Faculty workshop",
      },
      ADMIN_ACTOR,
    );
    expect(sub.status).toBe("active");

    expect(() =>
      saveTimetableSubstitution(
        {
          classId: CLASS_IX_B_ID,
          academicYear: "2026-27",
          date: "2026-12-22",
          day: "Tue",
          period_no: 2,
          start_time: "08:50",
          end_time: "09:35",
          original_subject: "English",
          original_teacher: "Ms. Priya",
          substitution_type: "substitute",
          substitute_teacher: "Mr. Vikram S.",
          room: "Room 102",
          reason: "Leave",
        },
        ADMIN_ACTOR,
      ),
    ).toThrow(/already substituting/i);

    cancelTimetableSubstitution(sub.id, ADMIN_ACTOR);
    expect(listTimetableSubstitutions({ classId: DEMO_CLASS_ID }).length).toBe(0);
  });

  it("handles student development, behaviour visibility, policies, curriculum coverage, and Student 360", () => {
    saveStudentDevelopmentRecord(
      {
        student_id: STUDENT_DEMO_ROW_ID,
        academic_year: "2026-27",
        category: "award",
        title: "Best Debater Trophy",
        event_date: "2026-11-10",
        level: "school",
        position_or_grade: "Winner",
        visible_to_parent: true,
      },
      TEACHER_ACTOR,
    );
    expect(
      listStudentDevelopmentRecords({ studentId: STUDENT_DEMO_ROW_ID }).some(
        (r) => r.title === "Best Debater Trophy",
      ),
    ).toBe(true);

    saveStudentBehaviorRecord(
      {
        student_id: STUDENT_DEMO_ROW_ID,
        academic_year: "2026-27",
        incident_date: "2026-11-11",
        incident_type: "warning",
        category: "Late Arrival",
        description: "Late twice in one week",
        severity: "low",
        status: "open",
        parent_notified: false,
        share_with_parent: false,
      },
      ADMIN_ACTOR,
    );
    const parentSafe = listStudentBehaviorRecords(
      { studentId: STUDENT_DEMO_ROW_ID, parentSafeOnly: true },
      ADMIN_ACTOR,
    );
    expect(parentSafe.some((b) => b.description === "Late twice in one week")).toBe(false);

    const updatedPolicy = saveSchoolPolicy(
      { id: "pol-attendance", min_attendance_pct: 80 },
      { ...ADMIN_ACTOR, roles: ["system_admin"] },
    );
    expect(updatedPolicy.min_attendance_pct).toBe(80);
    expect(listSchoolPolicies().find((p) => p.id === "pol-attendance")?.min_attendance_pct).toBe(
      80,
    );

    const coverage = computeCurriculumCoverageReport({ academicYear: "2026-27" });
    expect(Array.isArray(coverage)).toBe(true);

    const s360 = getStudent360Profile(STUDENT_DEMO_ROW_ID, ADMIN_ACTOR);
    expect(s360.student.id).toBe(STUDENT_DEMO_ROW_ID);
    expect(s360.developmentRecords.length).toBeGreaterThan(0);
    expect(s360.fees.totalBilled).toBeGreaterThanOrEqual(0);
  });
});
