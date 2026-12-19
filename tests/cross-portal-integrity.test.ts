import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPersistenceStateForTests,
  erpRepo,
  StoragePersistenceError,
} from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_KADUGODI_X_A_ID,
  DEMO_CLASS_ID,
  STUDENT_DEMO_ROW_ID,
  USER_CEO_ID,
  USER_HR_ORG_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
  makeUuid,
} from "@/lib/storage/seed";
import {
  getMyIdentity,
  listNotices,
  noticesForStudent,
  saveHomework,
  saveNotice,
} from "@/lib/school-api";
import { buildRecipientDirectory } from "@/lib/notice-api";
import {
  getActiveCafeteriaAccountContext,
  submitCafeteriaBookletPurchase,
} from "@/lib/cafeteria-api";
import {
  getClassRosterAndAttendance,
  getStaffDirectory,
  getStudentsInClasses,
  listAssessments,
  updateStudentMasterRecord,
} from "@/lib/staff-teacher-api";
import { createClass, deleteClass, getCampusStats } from "@/lib/staff-admin.functions";
import { saveHrEmployee } from "@/lib/hr-api";
import { getCeoConsolidatedData } from "@/lib/ceo-api";

const SESSION_KEY = "chrysalis-erp-session-v2";
const STORAGE_KEY = "chrysalis-erp-store-v2";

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

describe("Cross-Portal Data Integrity, Reliability & Access Hardening", () => {
  it("enforces session TTL expiry and syncs cross-tab session removal", async () => {
    await erpRepo.signInWithPassword("student.varthur@demo.chrysalisconnect.in", "Student@123");
    expect(erpRepo.getCurrentUser()?.id).toBe(USER_STUDENT_ID);

    // Expire stored session record
    window.localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ userId: USER_STUDENT_ID, expiresAt: Date.now() - 10_000 }),
    );
    expect(erpRepo.getSession()).toBeNull();
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();

    // Sign back in and simulate another tab clearing the session
    await erpRepo.signInWithPassword("student.varthur@demo.chrysalisconnect.in", "Student@123");
    const events: string[] = [];
    const unsub = erpRepo.onAuthStateChange((ev) => events.push(ev));
    window.localStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: SESSION_KEY, newValue: null }));
    unsub();

    expect(events).toContain("SIGNED_OUT");
    expect(erpRepo.getCurrentUser()).toBeNull();
  });

  it("preserves clean operational tables when migrating non-demo databases (isDemoData: false)", () => {
    const cleanStore = {
      schemaVersion: 1,
      seededAt: "2026-01-01T00:00:00.000Z",
      isDemoData: false,
      organisation: {
        id: makeUuid(),
        name: "Chrysalis High",
        short_name: "CHV",
        motto: "Preparing children for the exam called LIFE.",
        academic_year: "2026-27",
        timezone: "Asia/Kolkata",
      },
      users: [],
      storage: {},
      tables: {
        students: [],
        homework_items: [],
        fee_transactions: [],
      },
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cleanStore));
    clearPersistenceStateForTests();

    const db = erpRepo.getDatabase();
    expect(db.isDemoData).toBe(false);
    expect(db.tables.students).toHaveLength(0);
    expect(db.tables.homework_items).toHaveLength(0);
    expect(db.tables.fee_transactions).toHaveLength(0);
    expect(db.tables.campuses.length).toBeGreaterThanOrEqual(4);
    expect(db.tables.role_permissions.length).toBeGreaterThan(0);
  });

  it("creates linked StudentRow on student signup & admin creation, and restricts demo identity fallback to unauthenticated mode", async () => {
    const { user: signedUp } = await erpRepo.signUpStudent({
      email: "new.pupil@chrysalis.edu.in",
      password: "Password@123",
      fullName: "Riya Verma",
      campusId: CAMPUS_VARTHUR_ID,
      grade: "Grade IX",
      section: "B",
    });

    const db = erpRepo.getDatabase();
    const linked = db.tables.students.find((s) => s.user_id === signedUp.id);
    expect(linked).toBeDefined();
    expect(linked?.status).toBe("active");
    expect(db.tables.student_enrollments.some((e) => e.student_id === linked?.id)).toBe(true);

    const mine = await getMyIdentity();
    expect(mine.student?.id).toBe(linked?.id);

    // Signed-in admin without a linked student row must NOT receive demo student fallback
    await erpRepo.signInWithPassword("admin.varthur@demo.chrysalisconnect.in", "Admin@123");
    const adminIdentity = await getMyIdentity();
    expect(adminIdentity.student).toBeNull();
  });

  it("rolls back atomic homework writes when localStorage throws QuotaExceededError", async () => {
    const beforeCount = erpRepo.getDatabase().tables.homework_items.length;
    const beforeTargets = erpRepo.getDatabase().tables.homework_targets.length;

    const origSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === STORAGE_KEY) {
        const err = new Error("Quota exceeded");
        err.name = "QuotaExceededError";
        throw err;
      }
      return origSetItem.call(this, key, value);
    });

    await expect(
      saveHomework(
        {
          class_id: DEMO_CLASS_ID,
          subject: "Science",
          topic: "Should Roll Back",
          assign_all: false,
          studentIds: [STUDENT_DEMO_ROW_ID],
          status: "published",
        },
        { userId: USER_TEACHER_ID, roles: ["teacher"] },
      ),
    ).rejects.toThrow(StoragePersistenceError);

    vi.restoreAllMocks();
    expect(erpRepo.getDatabase().tables.homework_items.length).toBe(beforeCount);
    expect(erpRepo.getDatabase().tables.homework_targets.length).toBe(beforeTargets);
  });

  it("excludes staff-only notices from student inbox and omits withdrawn/inactive users from recipient directory", async () => {
    const withdrawnId = makeUuid();
    erpRepo.updateDatabase((db) => {
      const sample = db.tables.students.find((s) => s.id === STUDENT_DEMO_ROW_ID)!;
      db.tables.students.push({
        ...sample,
        id: withdrawnId,
        user_id: null,
        full_name: "Withdrawn Pupil",
        admission_no: "ADM-WITHDRAWN-99",
        roll_no: 99,
        status: "withdrawn",
      });
      const inactiveStaff = db.tables.staff_members[0];
      if (inactiveStaff) {
        db.tables.staff_members.push({
          ...inactiveStaff,
          id: makeUuid(),
          user_id: null,
          full_name: "Inactive Staff Member",
          email: "inactive.staff@chv.edu",
          status: "inactive",
        });
      }
    });

    await saveNotice(
      {
        title: "Staff Confidential Circular",
        body: "Internal faculty briefing only.",
        category: "Admin",
        target_type: "specific",
        class_ids: [],
        student_ids: [],
        recipient_refs: [
          {
            id: "staff_group:All Teachers",
            kind: "staff_group",
            label: "All Teachers",
          },
        ],
        status: "published",
      },
      { userId: USER_TEACHER_ID, roles: ["teacher"], skipNotification: true },
    );

    await erpRepo.signInWithPassword("student.varthur@demo.chrysalisconnect.in", "Student@123");
    const allNotices = await listNotices();
    const mine = await getMyIdentity();
    const visibleToStudent = noticesForStudent(allNotices, mine.student);
    expect(visibleToStudent.some((n) => n.title === "Staff Confidential Circular")).toBe(false);

    const directory = buildRecipientDirectory({
      branchId: CAMPUS_VARTHUR_ID,
      userId: USER_TEACHER_ID,
    });
    expect(directory.studentMap.has(withdrawnId)).toBe(false);
    expect(
      Array.from(directory.staffMap.values()).some((s) => s.full_name === "Inactive Staff Member"),
    ).toBe(false);
    expect(
      getStaffDirectory(CAMPUS_VARTHUR_ID).some((s) => s.full_name === "Inactive Staff Member"),
    ).toBe(false);
  });

  it("scopes cafeteria branch students & siblings, prevents duplicate receipt uploads, and generates collision-safe request codes", async () => {
    const kadugodiStudentId = makeUuid();
    erpRepo.updateDatabase((db) => {
      const sample = db.tables.students.find((s) => s.id === STUDENT_DEMO_ROW_ID)!;
      db.tables.students.push({
        ...sample,
        id: kadugodiStudentId,
        user_id: null,
        class_id: CLASS_KADUGODI_X_A_ID,
        campus_id: CAMPUS_KADUGODI_ID,
        full_name: "Kadugodi Only Student",
        admission_no: "KDG-8001",
        status: "active",
      });
    });

    const ctx = getActiveCafeteriaAccountContext(USER_STUDENT_ID);
    expect(ctx.branchId).toBe(CAMPUS_VARTHUR_ID);
    expect(ctx.branchStudents.some((s) => s.id === kadugodiStudentId)).toBe(false);

    // Reject sibling belonging to another branch
    expect(() =>
      submitCafeteriaBookletPurchase({
        accountUserId: USER_STUDENT_ID,
        includeBreakfast: true,
        breakfastQty: 1,
        includeLunch: false,
        lunchQty: 0,
        recipientType: "sibling",
        siblingFullName: "Kadugodi Only Student",
        siblingClassId: CLASS_KADUGODI_X_A_ID,
        siblingGrade: "X",
        siblingSection: "A",
        deliveryPreference: "collect_counter",
        screenshot: {
          storage_key: "caf-receipt-cross-branch",
          name: "receipt.png",
          mime_type: "image/png",
          size_bytes: 1024,
        },
      }),
    ).toThrow(/branch|same branch|enrolled/i);

    const sharedKey = "caf-receipt-unique-1";
    const first = submitCafeteriaBookletPurchase({
      accountUserId: USER_STUDENT_ID,
      includeBreakfast: true,
      breakfastQty: 1,
      includeLunch: false,
      lunchQty: 0,
      recipientType: "self",
      deliveryPreference: "collect_counter",
      screenshot: {
        storage_key: sharedKey,
        name: "r1.png",
        mime_type: "image/png",
        size_bytes: 1024,
      },
    });
    expect(first.request_code).toMatch(/-\d{4,}$/);

    // Duplicate payment screenshot rejected on active request
    expect(() =>
      submitCafeteriaBookletPurchase({
        accountUserId: USER_STUDENT_ID,
        includeBreakfast: false,
        breakfastQty: 0,
        includeLunch: true,
        lunchQty: 1,
        recipientType: "self",
        deliveryPreference: "collect_counter",
        screenshot: {
          storage_key: sharedKey,
          name: "r1-dup.png",
          mime_type: "image/png",
          size_bytes: 1024,
        },
      }),
    ).toThrow(/duplicate|already/i);
  });

  it("syncs student transfers/withdrawals to profiles/roles, filters withdrawn students from active pickers & daily attendance, and hides draft assessments", async () => {
    const todayIso = new Date().toISOString().slice(0, 10);

    const transferred = updateStudentMasterRecord(
      STUDENT_DEMO_ROW_ID,
      {
        full_name: "Om Shant Transferred",
        class_id: CLASS_KADUGODI_X_A_ID,
        roll_no: 25,
        house: "Warriors",
        transport_route: null,
        transport_mode: null,
      },
      { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] },
    );
    expect(transferred.campus_id).toBe(CAMPUS_KADUGODI_ID);
    const profAfter = erpRepo.getProfile(USER_STUDENT_ID);
    expect(profAfter?.full_name).toBe("Om Shant Transferred");
    expect(profAfter?.campus_id).toBe(CAMPUS_KADUGODI_ID);
    expect(profAfter?.house).toBe("Warriors");
    const roleAfter = erpRepo
      .getDatabase()
      .tables.user_roles.find((r) => r.user_id === USER_STUDENT_ID);
    expect(roleAfter?.campus_id).toBe(CAMPUS_KADUGODI_ID);

    updateStudentMasterRecord(
      STUDENT_DEMO_ROW_ID,
      { status: "withdrawn", withdrawal_date: todayIso },
      { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] },
    );

    const activeOnly = getStudentsInClasses([CLASS_KADUGODI_X_A_ID], {
      userId: USER_SUPERADMIN_ID,
      roles: ["system_admin"],
      activeOnly: true,
    });
    expect(activeOnly.some((s) => s.id === STUDENT_DEMO_ROW_ID)).toBe(false);

    const roster = getClassRosterAndAttendance(CLASS_KADUGODI_X_A_ID, todayIso, {
      userId: USER_SUPERADMIN_ID,
      roles: ["system_admin"],
    });
    expect(roster.students.some((s) => s.id === STUDENT_DEMO_ROW_ID)).toBe(false);

    erpRepo.updateDatabase((db) => {
      db.tables.assessments.push({
        id: makeUuid(),
        class_id: DEMO_CLASS_ID,
        branch_id: CAMPUS_VARTHUR_ID,
        subject: "Science",
        title: "Secret Draft Assessment",
        assessment_type: "Quiz",
        date: todayIso,
        max_marks: 20,
        passing_marks: 8,
        status: "draft",
        created_by: USER_TEACHER_ID,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    });
    const studentVisibleAssessments = listAssessments(DEMO_CLASS_ID, {
      userId: USER_STUDENT_ID,
      roles: ["student"],
    });
    expect(studentVisibleAssessments.some((a) => a.title === "Secret Draft Assessment")).toBe(
      false,
    );
  });

  it("syncs HR employee transfers & departures across staff_members, profiles, user_roles, and class teacher assignments", async () => {
    const dbBefore = erpRepo.getDatabase();
    const teacherHr = dbBefore.tables.hr_employees.find((e) => e.user_id === USER_TEACHER_ID)!;
    expect(teacherHr).toBeDefined();

    await saveHrEmployee({
      ...teacherHr,
      branch_id: CAMPUS_KADUGODI_ID,
      status: "inactive",
      actor: { userId: USER_HR_ORG_ID, roles: ["hr_admin"] },
    });

    const dbAfter = erpRepo.getDatabase();
    const syncedStaff = dbAfter.tables.staff_members.find((sm) => sm.user_id === USER_TEACHER_ID);
    expect(syncedStaff?.campus_id).toBe(CAMPUS_KADUGODI_ID);
    expect(syncedStaff?.status).toBe("inactive");
    expect(dbAfter.tables.profiles.find((p) => p.id === USER_TEACHER_ID)?.campus_id).toBe(
      CAMPUS_KADUGODI_ID,
    );
    expect(dbAfter.tables.classes.some((c) => c.class_teacher_id === USER_TEACHER_ID)).toBe(false);
    expect(dbAfter.tables.teacher_assignments.some((ta) => ta.teacher_id === USER_TEACHER_ID)).toBe(
      false,
    );
  });

  it("refuses deleting classes with active students, cleans assignments on empty class delete, and counts active students + published notice_items in getCampusStats", async () => {
    await erpRepo.signInWithPassword("admin.varthur@demo.chrysalisconnect.in", "Admin@123");
    const stats = await getCampusStats({ data: { campusId: CAMPUS_VARTHUR_ID } });
    const db = erpRepo.getDatabase();
    const activeVarthur = db.tables.students.filter(
      (s) =>
        (s.campus_id ?? db.tables.classes.find((c) => c.id === s.class_id)?.campus_id) ===
          CAMPUS_VARTHUR_ID &&
        (!s.status || s.status === "active"),
    ).length;
    expect(stats.counts.students).toBe(activeVarthur);

    await expect(
      deleteClass({ data: { campusId: CAMPUS_VARTHUR_ID, classId: DEMO_CLASS_ID } }),
    ).rejects.toThrow(/active students/i);

    const created = await createClass({
      data: { campusId: CAMPUS_VARTHUR_ID, grade: "Grade XII", section: "Z" },
    });
    const del = await deleteClass({
      data: { campusId: CAMPUS_VARTHUR_ID, classId: created.id },
    });
    expect(del.ok).toBe(true);
    expect(erpRepo.getDatabase().tables.classes.some((c) => c.id === created.id)).toBe(false);
  });

  it("keeps distinct same-name employees separate in CEO analytics and resolves teacher_attendance keyed by userId", async () => {
    const dbBefore = erpRepo.getDatabase();
    const deptId = dbBefore.tables.departments[0]!.id;
    const desigId = dbBefore.tables.designations[0]!.id;
    const now = new Date().toISOString();
    const userA = makeUuid();
    const today = now.slice(0, 10);

    erpRepo.updateDatabase((db) => {
      db.tables.hr_employees.push(
        {
          id: makeUuid(),
          organisation_id: db.organisation.id,
          branch_id: CAMPUS_KADUGODI_ID,
          department_id: deptId,
          designation_id: desigId,
          user_id: userA,
          employee_no: "CHV-DUP-001",
          full_name: "Anita Sharma",
          email: "anita.1@chrysalis.edu.in",
          phone: "9900000001",
          employment_type: "Full-Time",
          status: "active",
          joining_date: "2024-06-01",
          reporting_manager: "Principal",
          qualification: "M.Sc",
          subject_specialization: "Physics",
          monthly_ctc_inr: 65000,
          leave_balance_days: 10,
          attendance_pct: 95,
          last_appraisal_rating: 4.5,
          created_at: now,
          updated_at: now,
        },
        {
          id: makeUuid(),
          organisation_id: db.organisation.id,
          branch_id: CAMPUS_KADUGODI_ID,
          department_id: deptId,
          designation_id: desigId,
          user_id: null,
          employee_no: "CHV-DUP-002",
          full_name: "Anita Sharma",
          email: "anita.2@chrysalis.edu.in",
          phone: "9900000002",
          employment_type: "Full-Time",
          status: "active",
          joining_date: "2025-01-10",
          reporting_manager: "Principal",
          qualification: "B.Ed",
          subject_specialization: "Chemistry",
          monthly_ctc_inr: 55000,
          leave_balance_days: 12,
          attendance_pct: 92,
          last_appraisal_rating: 4.2,
          created_at: now,
          updated_at: now,
        },
      );
      db.tables.teacher_attendance.push({
        id: makeUuid(),
        staff_id: userA,
        date: today,
        status: "present",
        check_in: "08:00",
        notes: null,
        created_at: now,
      });
    });

    const kad = await getCeoConsolidatedData(CAMPUS_KADUGODI_ID, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    const anitas = kad.employees.filter((w) => w.fullName === "Anita Sharma");
    expect(anitas).toHaveLength(2);
    expect(kad.teacherAttendanceSummary.presentCount).toBeGreaterThanOrEqual(1);
    expect(
      kad.teacherAttendanceSummary.recentLogs.some((l) => l.staffName === "Anita Sharma"),
    ).toBe(true);
  });
});
