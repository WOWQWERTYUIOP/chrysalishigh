import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { saveEnquiryRecord } from "@/lib/admissions-api";
import { getCeoConsolidatedData } from "@/lib/ceo-api";
import { saveExtendedNotice, withdrawNotice } from "@/lib/notice-api";
import {
  DEMO_CLASS_ID,
  detectTimetableConflicts,
  listNotices,
  listPublishedCurriculumForStudent,
  listTeacherTimetableSchedule,
  markAllNoticesRead,
  noticesForStudent,
  publishTimetable,
  saveHomework,
  type Notice,
  type Student,
  type TimetableSlot,
} from "@/lib/school-api";
import {
  approveGalleryAlbum,
  getNotificationPreferences,
  listCalendarEvents,
  listClasswork,
  listDiaryEntries,
  listGalleryAlbums,
  listMagicalMoments,
  listNotificationsForUser,
  listPublishedGalleryForStudent,
  recordFeePayment,
  resolveNotificationRouteForRoles,
  saveCalendarEvent,
  saveClasswork,
  saveDiaryEntry,
  saveFeeStructure,
  saveGalleryAlbum,
  saveMagicalMoment,
  saveNotificationPreferences,
  updateStudentMasterRecord,
  verifyFeeTransaction,
} from "@/lib/staff-teacher-api";
import { clearPersistenceStateForTests, erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_IX_B_ID,
  CLASS_KADUGODI_X_A_ID,
  CURRENT_SCHEMA_VERSION,
  STUDENT_2_ROW_ID,
  STUDENT_DEMO_ROW_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_PANEL_TEACHER_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
  createSeedDatabase,
} from "@/lib/storage/seed";

const STORAGE_KEY = "chrysalis-erp-store-v2";

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoOffsetDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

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

describe("ERP Expansion Suite 1: Schema v5 -> v6 migration", () => {
  it("migrates stored v5 schema to v6, backfills gallery_albums & notification_preferences, and preserves custom v5 rows", () => {
    const seed = createSeedDatabase();
    const {
      gallery_albums: _ga,
      notification_preferences: _np,
      ...v5Tables
    } = seed.tables as Record<string, unknown>;

    const customClassId = "99999999-9999-4999-8999-999999999123";
    const v5Classes = [
      ...seed.tables.classes,
      {
        id: customClassId,
        campus_id: CAMPUS_VARTHUR_ID,
        grade: "XI",
        section: "A",
        subject: "Physics",
        academic_year: "2026-27",
        class_teacher_id: USER_TEACHER_ID,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    const v5Payload = {
      ...seed,
      schemaVersion: 5,
      tables: {
        ...v5Tables,
        classes: v5Classes,
      },
    };

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(v5Payload));
    clearPersistenceStateForTests();

    const migrated = erpRepo.getDatabase();
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(7);
    expect(Array.isArray(migrated.tables.gallery_albums)).toBe(true);
    expect(migrated.tables.gallery_albums.length).toBeGreaterThan(0);
    expect(Array.isArray(migrated.tables.notification_preferences)).toBe(true);
    expect(migrated.tables.classes.some((c) => c.id === customClassId)).toBe(true);
  });
});

describe("ERP Expansion Suite 2: Notifications, Preferences & Role Routing", () => {
  it("emits notifications across notice, timetable, event/PTM, homework, fee, and enquiry actions", async () => {
    // 1. Notice publish (student-targeted + staff-only)
    saveExtendedNotice({
      campus_id: CAMPUS_VARTHUR_ID,
      title: "Science Exhibition Circular",
      body: "Models due Friday.",
      details_html: "<p>Models due Friday.</p>",
      notice_type: "normal",
      status: "published",
      scope: "class",
      class_ids: [DEMO_CLASS_ID],
      student_ids: [],
      recipient_groups: [`grade:X`],
      recipient_labels: ["Class X-C"],
      unique_recipient_count: 3,
      attachments: [],
      author_name: "Demo Campus Admin",
      author_role: "campus_admin",
      author_id: USER_ADMIN_ID,
      actor: { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    });

    saveExtendedNotice({
      campus_id: CAMPUS_VARTHUR_ID,
      title: "Staff Moderation Meeting",
      body: "Internal faculty review at 3 PM.",
      details_html: "<p>Internal faculty review at 3 PM.</p>",
      notice_type: "normal",
      status: "published",
      scope: "students",
      class_ids: [],
      student_ids: [],
      recipient_groups: ["staff_group:Teachers"],
      recipient_labels: ["Teachers"],
      unique_recipient_count: 5,
      attachments: [],
      author_name: "Demo Campus Admin",
      author_role: "campus_admin",
      author_id: USER_ADMIN_ID,
      actor: { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    });

    // 2. Timetable publish
    const validSlots: TimetableSlot[] = [
      {
        id: "tt-slot-1",
        day: "Mon",
        period_no: 1,
        start_time: "08:30",
        end_time: "09:15",
        subject: "Mathematics",
        teacher: "Unique Coord Teacher",
        room: "R-101",
      },
    ];
    await publishTimetable(
      {
        classId: DEMO_CLASS_ID,
        slots: validSlots,
        editorName: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    // 3. Calendar / PTM event
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Term 1 PTM Interaction",
        start_date: isoOffsetDays(4),
        end_date: isoOffsetDays(4),
        start_time: "09:30",
        end_time: "12:30",
        event_type: "PTM",
        audience: "Class X-C Parents",
        class_ids: [DEMO_CLASS_ID],
        organizer: "Demo Campus Admin",
        status: "published",
        is_ptm: true,
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    // 4. Homework publish
    await saveHomework(
      {
        class_id: DEMO_CLASS_ID,
        subject: "Physics",
        topic: "Refraction Ray Diagrams",
        description: "Draw concave & convex lens cases.",
        due_date: isoOffsetDays(2),
        status: "published",
        assign_all: true,
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    // 5. Fee payment + verification
    const feeTx = recordFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        student_id: STUDENT_DEMO_ROW_ID,
        head_name: "Tuition Fee",
        amount_inr: 15000,
        paid_on: isoToday(),
        mode: "UPI",
        status: "paid",
        recorded_by: "Demo Campus Admin",
        verification_status: "pending_verification",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    verifyFeeTransaction(feeTx.id, "verified", "Demo Campus Admin", {
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
    });

    // 6. Admissions enquiry
    saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        student_name: "Meera Subramanian",
        applying_grade: "VIII",
        parent_name: "Karthik Subramanian",
        parent_phone: "9845099887",
        parent_email: "karthik.sub@example.com",
        source: "Website",
        enquiry_date: isoToday(),
        status: "Enquiry Received",
        assigned_to: "Demo Campus Admin",
        notes: "Interested in Science stream.",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const adminNotes = listNotificationsForUser({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(
      adminNotes.some(
        (n) => n.category === "notice" && n.title.includes("Staff Moderation Meeting"),
      ),
    ).toBe(true);
    expect(adminNotes.some((n) => n.category === "timetable" && n.link_to === "/timetable")).toBe(
      true,
    );
    expect(adminNotes.some((n) => n.category === "event" && n.title.includes("PTM Posted"))).toBe(
      true,
    );
    expect(adminNotes.some((n) => n.category === "homework" && n.link_to === "/homework")).toBe(
      true,
    );
    expect(
      adminNotes.some((n) => n.category === "enquiry" && n.link_to === "/staff-portal/enquiry"),
    ).toBe(true);

    const studentNotes = listNotificationsForUser({
      userId: USER_STUDENT_ID,
      roles: ["student"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(studentNotes.some((n) => n.title.includes("Science Exhibition Circular"))).toBe(true);
    expect(studentNotes.some((n) => n.title.includes("Staff Moderation Meeting"))).toBe(false);
    expect(
      studentNotes.some((n) => n.category === "fee" && n.title.includes("Fee Receipt Verified")),
    ).toBe(true);
    expect(studentNotes.some((n) => n.category === "enquiry")).toBe(false);
  });

  it("respects notification preferences (muting category & disabling in_app) and maps role routes", () => {
    const initialPrefs = getNotificationPreferences(USER_STUDENT_ID);
    expect(initialPrefs.in_app_enabled).toBe(true);
    expect(initialPrefs.muted_categories).toEqual([]);

    recordFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        student_id: STUDENT_DEMO_ROW_ID,
        head_name: "Transport Fee",
        amount_inr: 6500,
        paid_on: isoToday(),
        mode: "Bank Transfer",
        status: "paid",
        recorded_by: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    expect(
      listNotificationsForUser({
        userId: USER_STUDENT_ID,
        roles: ["student"],
        branchId: CAMPUS_VARTHUR_ID,
      }).some((n) => n.category === "fee"),
    ).toBe(true);

    saveNotificationPreferences(USER_STUDENT_ID, { muted_categories: ["fee"] });
    const afterMute = listNotificationsForUser({
      userId: USER_STUDENT_ID,
      roles: ["student"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(afterMute.some((n) => n.category === "fee")).toBe(false);

    saveNotificationPreferences(USER_STUDENT_ID, { in_app_enabled: false });
    expect(
      listNotificationsForUser({
        userId: USER_STUDENT_ID,
        roles: ["student"],
        branchId: CAMPUS_VARTHUR_ID,
      }),
    ).toEqual([]);

    // Role route resolution
    expect(resolveNotificationRouteForRoles("/noticeboard", ["student"])).toBe("/noticeboard");
    expect(resolveNotificationRouteForRoles("/noticeboard", ["teacher"])).toBe(
      "/teacher-portal/notices",
    );
    expect(resolveNotificationRouteForRoles("/noticeboard", ["campus_admin"])).toBe(
      "/staff-portal/notices",
    );
    expect(resolveNotificationRouteForRoles("/timetable", ["student"])).toBe("/timetable");
    expect(resolveNotificationRouteForRoles("/timetable", ["teacher"])).toBe(
      "/teacher-portal/timetable",
    );
    expect(resolveNotificationRouteForRoles("/timetable", ["campus_admin"])).toBe(
      "/staff-portal/timetable",
    );
    expect(resolveNotificationRouteForRoles("/fees", ["student"])).toBe("/fees");
    expect(resolveNotificationRouteForRoles("/fees", ["campus_admin"])).toBe(
      "/staff-portal/fee-collection",
    );
    expect(resolveNotificationRouteForRoles("/staff-portal/enquiry", ["student"])).toBeUndefined();
    expect(resolveNotificationRouteForRoles("/staff-portal/enquiry", ["teacher"])).toBe(
      "/teacher-portal/enquiry",
    );
    expect(resolveNotificationRouteForRoles("/staff-portal/enquiry", ["campus_admin"])).toBe(
      "/staff-portal/enquiry",
    );
  });
});

describe("ERP Expansion Suite 3: Timetable Conflict Detection & Teacher Schedule", () => {
  it("detects invalid_time, slot_overlap, and cross-class teacher_clash, blocks publish unless overridden, and builds teacher schedule", async () => {
    const teacherName = "Meera Nair (Math)";
    const baseOtherSlot: TimetableSlot = {
      id: "ixb-mon-p1",
      day: "Mon",
      period_no: 1,
      start_time: "09:00",
      end_time: "09:45",
      subject: "Mathematics",
      teacher: teacherName,
      room: "Lab 2",
    };

    await publishTimetable(
      {
        classId: CLASS_IX_B_ID,
        slots: [baseOtherSlot],
        editorName: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const invalidTimeSlot: TimetableSlot = {
      id: "bad-time",
      day: "Tue",
      period_no: 1,
      start_time: "11:00",
      end_time: "10:15",
      subject: "Physics",
      teacher: "Rohan Das",
      room: "102",
    };
    const overlapA: TimetableSlot = {
      id: "ov-a",
      day: "Wed",
      period_no: 1,
      start_time: "09:00",
      end_time: "09:50",
      subject: "Chemistry",
      teacher: "Rohan Das",
      room: "102",
    };
    const overlapB: TimetableSlot = {
      id: "ov-b",
      day: "Wed",
      period_no: 2,
      start_time: "09:30",
      end_time: "10:15",
      subject: "Biology",
      teacher: "Anita Roy",
      room: "102",
    };
    const teacherClashSlot: TimetableSlot = {
      id: "clash-mon-p1",
      day: "Mon",
      period_no: 1,
      start_time: "09:15",
      end_time: "10:00",
      subject: "Mathematics",
      teacher: teacherName,
      room: "101",
    };

    const conflicts = detectTimetableConflicts({
      classId: DEMO_CLASS_ID,
      slots: [invalidTimeSlot, overlapA, overlapB, teacherClashSlot],
    });

    expect(conflicts.some((c) => c.kind === "invalid_time")).toBe(true);
    expect(conflicts.some((c) => c.kind === "slot_overlap")).toBe(true);
    expect(
      conflicts.some((c) => c.kind === "teacher_clash" && c.conflictingClassLabel === "Class IX-B"),
    ).toBe(true);

    // Teacher clash blocks publish by default
    await expect(
      publishTimetable(
        {
          classId: DEMO_CLASS_ID,
          slots: [teacherClashSlot],
          editorName: "Demo Campus Admin",
        },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).rejects.toThrow(/already scheduled/i);

    // Invalid time & overlap still hard-block even with teacher conflict override
    await expect(
      publishTimetable(
        {
          classId: DEMO_CLASS_ID,
          slots: [invalidTimeSlot],
          editorName: "Demo Campus Admin",
          allowTeacherConflictOverride: true,
        },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).rejects.toThrow(/Start time/i);

    // Override succeeds for teacher clash when explicitly allowed
    await publishTimetable(
      {
        classId: DEMO_CLASS_ID,
        slots: [
          teacherClashSlot,
          {
            id: "xc-fri-p2",
            day: "Fri",
            period_no: 2,
            start_time: "10:00",
            end_time: "10:45",
            subject: "Mathematics",
            teacher: teacherName,
            room: "101",
          },
        ],
        editorName: "Demo Campus Admin",
        allowTeacherConflictOverride: true,
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const schedule = listTeacherTimetableSchedule({
      teacherName,
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(schedule.length).toBe(3);
    expect(schedule[0]!.slot.day).toBe("Mon");
    expect(schedule[schedule.length - 1]!.slot.day).toBe("Fri");
    expect(schedule.some((s) => s.classId === CLASS_IX_B_ID)).toBe(true);
    expect(schedule.some((s) => s.classId === DEMO_CLASS_ID)).toBe(true);
  });
});

describe("ERP Expansion Suite 4: Fee Audit History, Verification & CEO Analytics Exclusion", () => {
  it("appends edit_history on fee structure updates and excludes rejected payments from CEO collected revenue", async () => {
    const createdFee = saveFeeStructure(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        grade_band: "Grade IX – X",
        head_name: "Science Lab Fee",
        category: "Lab",
        frequency: "Annual",
        amount_inr: 4500,
        due_date: isoOffsetDays(30),
        active: true,
        school_approved: false,
        edited_by: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(createdFee.school_approved).toBe(false);
    expect(createdFee.edit_history ?? []).toHaveLength(0);

    const updatedFee = saveFeeStructure(
      {
        id: createdFee.id,
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        grade_band: "Grade IX – X",
        head_name: "Science Lab Fee",
        category: "Lab",
        frequency: "Annual",
        amount_inr: 5200,
        due_date: isoOffsetDays(30),
        active: true,
        edited_by: "Demo Campus Admin",
        edit_summary: "Revised lab consumables estimate",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(updatedFee.edit_history).toHaveLength(1);
    expect(updatedFee.edit_history?.[0]?.summary).toBe("Revised lab consumables estimate");

    const baseline = await getCeoConsolidatedData(
      { selectedBranchId: CAMPUS_VARTHUR_ID },
      { userId: USER_CEO_ID, roles: ["ceo"] },
    );
    const baseVarthurRevenue = baseline.branchScorecards[0]!.recordedFeeCollectedInr;

    const verifiedTx = recordFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        student_id: STUDENT_DEMO_ROW_ID,
        head_name: "Science Lab Fee",
        amount_inr: 5200,
        paid_on: isoToday(),
        mode: "UPI",
        status: "paid",
        recorded_by: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(verifiedTx.verification_status).toBe("pending_verification");

    const toRejectTx = recordFeePayment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        student_id: STUDENT_2_ROW_ID,
        head_name: "Science Lab Fee",
        amount_inr: 9999,
        paid_on: isoToday(),
        mode: "Cheque",
        status: "paid",
        recorded_by: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    verifyFeeTransaction(verifiedTx.id, "verified", "Demo Campus Admin", {
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
    });
    verifyFeeTransaction(toRejectTx.id, "rejected", "Demo Campus Admin", {
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
    });

    const updatedCeo = await getCeoConsolidatedData(
      { selectedBranchId: CAMPUS_VARTHUR_ID },
      { userId: USER_CEO_ID, roles: ["ceo"] },
    );
    expect(updatedCeo.branchScorecards[0]!.recordedFeeCollectedInr).toBe(baseVarthurRevenue + 5200);
  });
});

describe("ERP Expansion Suite 5: Strict Student Portal Filtering", () => {
  it("hides drafts, staff-only/unapproved media, expired/withdrawn notices, other-class items, and unpublished curriculum from students", async () => {
    const db = erpRepo.getDatabase();
    const demoStudent = db.tables.students.find(
      (s) => s.id === STUDENT_DEMO_ROW_ID,
    )! as unknown as Student;

    // 1. Classwork: published vs draft
    saveClasswork(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        class_id: DEMO_CLASS_ID,
        subject: "Physics",
        date: isoToday(),
        topic: "Ohm's Law Lab",
        activities: "Plotted V-I graph",
        homework_note: "Finish graph sheet",
        teacher_id: USER_ADMIN_ID,
        teacher_name: "Demo Campus Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    saveClasswork(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        class_id: DEMO_CLASS_ID,
        subject: "Physics",
        date: isoToday(),
        topic: "Draft Hidden Classwork",
        activities: "Draft notes",
        homework_note: "",
        teacher_id: USER_ADMIN_ID,
        teacher_name: "Demo Campus Admin",
        status: "draft",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const studentCw = listClasswork(DEMO_CLASS_ID, { userId: USER_STUDENT_ID, roles: ["student"] });
    expect(studentCw.some((c) => c.topic === "Ohm's Law Lab")).toBe(true);
    expect(studentCw.some((c) => c.topic === "Draft Hidden Classwork")).toBe(false);

    // 2. Diary: student-targeted vs draft vs other student
    saveDiaryEntry(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        class_id: DEMO_CLASS_ID,
        student_id: STUDENT_DEMO_ROW_ID,
        date: isoToday(),
        category: "Academic",
        subject: "Mathematics",
        note: "Visible Note for Om",
        teacher_id: USER_ADMIN_ID,
        teacher_name: "Demo Campus Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    saveDiaryEntry(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        class_id: DEMO_CLASS_ID,
        student_id: STUDENT_2_ROW_ID,
        date: isoToday(),
        category: "Academic",
        note: "Private Note for Aarav",
        teacher_id: USER_ADMIN_ID,
        teacher_name: "Demo Campus Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    saveDiaryEntry(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        class_id: DEMO_CLASS_ID,
        student_id: STUDENT_DEMO_ROW_ID,
        date: isoToday(),
        category: "General",
        note: "Draft Note Hidden",
        teacher_id: USER_ADMIN_ID,
        teacher_name: "Demo Campus Admin",
        status: "draft",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const studentDiary = listDiaryEntries(DEMO_CLASS_ID, {
      userId: USER_STUDENT_ID,
      roles: ["student"],
    });
    expect(studentDiary.some((d) => d.note === "Visible Note for Om")).toBe(true);
    expect(studentDiary.some((d) => d.note === "Private Note for Aarav")).toBe(false);
    expect(studentDiary.some((d) => d.note === "Draft Note Hidden")).toBe(false);

    // 3. Magical Moments & Gallery Albums
    saveMagicalMoment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        class_id: DEMO_CLASS_ID,
        title: "Published Class Moment",
        description: "Robotics demo",
        date: isoToday(),
        tags: ["STEM"],
        photo_url: "https://example.com/photo1.jpg",
        teacher_id: USER_ADMIN_ID,
        teacher_name: "Demo Campus Admin",
        status: "published",
        privacy_scope: "class",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    saveMagicalMoment(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        class_id: DEMO_CLASS_ID,
        title: "Staff Only Observation",
        description: "Internal observation",
        date: isoToday(),
        tags: ["Internal"],
        photo_url: "https://example.com/photo2.jpg",
        teacher_id: USER_ADMIN_ID,
        teacher_name: "Demo Campus Admin",
        status: "published",
        privacy_scope: "staff_only",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    const momentsForStudent = listMagicalMoments(DEMO_CLASS_ID, {
      userId: USER_STUDENT_ID,
      roles: ["student"],
    });
    expect(momentsForStudent.some((m) => m.title === "Published Class Moment")).toBe(true);
    expect(momentsForStudent.some((m) => m.title === "Staff Only Observation")).toBe(false);

    const pendingAlbum = saveGalleryAlbum(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Founder's Day Album",
        description: "Highlights",
        category: "Annual Day",
        event_date: isoToday(),
        class_ids: [DEMO_CLASS_ID],
        media: [],
        cover_media: null,
        privacy_scope: "class_only",
        status: "pending_approval",
        created_by: USER_ADMIN_ID,
        created_by_name: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    saveGalleryAlbum(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Staff Retreat Album",
        description: "Internal",
        category: "General",
        event_date: isoToday(),
        class_ids: [],
        media: [],
        cover_media: null,
        privacy_scope: "staff_only",
        status: "published",
        created_by: USER_ADMIN_ID,
        created_by_name: "Demo Campus Admin",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    expect(
      listPublishedGalleryForStudent(STUDENT_DEMO_ROW_ID, DEMO_CLASS_ID, CAMPUS_VARTHUR_ID).some(
        (a) => a.title === "Founder's Day Album" || a.title === "Staff Retreat Album",
      ),
    ).toBe(false);

    approveGalleryAlbum(pendingAlbum.id, "Demo Campus Admin", {
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
    });
    const visibleGallery = listGalleryAlbums({
      branchId: CAMPUS_VARTHUR_ID,
      actorCtx: { userId: USER_STUDENT_ID, roles: ["student"] },
    });
    expect(visibleGallery.some((a) => a.id === pendingAlbum.id)).toBe(true);
    expect(visibleGallery.some((a) => a.title === "Staff Retreat Album")).toBe(false);

    // 4. Notices: expired, draft, withdrawn excluded
    const activeNotice = saveExtendedNotice({
      campus_id: CAMPUS_VARTHUR_ID,
      title: "Valid Future Circular",
      body: "Visible notice",
      details_html: "<p>Visible notice</p>",
      notice_type: "normal",
      status: "published",
      scope: "school",
      class_ids: [],
      student_ids: [],
      recipient_groups: ["institution:Institute"],
      recipient_labels: ["Institute"],
      unique_recipient_count: 10,
      attachments: [],
      author_name: "Demo Campus Admin",
      author_role: "campus_admin",
      author_id: USER_ADMIN_ID,
      expires_at: isoOffsetDays(7),
      actor: { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    });
    const expiredNotice = saveExtendedNotice({
      campus_id: CAMPUS_VARTHUR_ID,
      title: "Expired Old Circular",
      body: "Should be hidden",
      details_html: "<p>Should be hidden</p>",
      notice_type: "normal",
      status: "published",
      scope: "school",
      class_ids: [],
      student_ids: [],
      recipient_groups: ["institution:Institute"],
      recipient_labels: ["Institute"],
      unique_recipient_count: 10,
      attachments: [],
      author_name: "Demo Campus Admin",
      author_role: "campus_admin",
      author_id: USER_ADMIN_ID,
      expires_at: isoOffsetDays(-2),
      actor: { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    });
    const toWithdraw = saveExtendedNotice({
      campus_id: CAMPUS_VARTHUR_ID,
      title: "Withdrawn Circular",
      body: "Withdrawn",
      details_html: "<p>Withdrawn</p>",
      notice_type: "normal",
      status: "published",
      scope: "school",
      class_ids: [],
      student_ids: [],
      recipient_groups: ["institution:Institute"],
      recipient_labels: ["Institute"],
      unique_recipient_count: 10,
      attachments: [],
      author_name: "Demo Campus Admin",
      author_role: "campus_admin",
      author_id: USER_ADMIN_ID,
      actor: { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    });
    const draftNotice = saveExtendedNotice({
      campus_id: CAMPUS_VARTHUR_ID,
      title: "Draft Circular",
      body: "Unpublished draft",
      details_html: "<p>Unpublished draft</p>",
      notice_type: "normal",
      status: "draft",
      scope: "school",
      class_ids: [],
      student_ids: [],
      recipient_groups: ["institution:Institute"],
      recipient_labels: ["Institute"],
      unique_recipient_count: 10,
      attachments: [],
      author_name: "Demo Campus Admin",
      author_role: "campus_admin",
      author_id: USER_ADMIN_ID,
      actor: { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    });
    withdrawNotice(toWithdraw.id, "Demo Campus Admin", {
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
    });

    const latestNotices = (await listNotices({ userId: USER_ADMIN_ID })).filter((n) =>
      [activeNotice.id, expiredNotice.id, toWithdraw.id, draftNotice.id].includes(n.id),
    );
    const filteredNotices = noticesForStudent(latestNotices as Notice[], demoStudent);
    expect(filteredNotices.map((n) => n.id)).toEqual([activeNotice.id]);

    // 5. Calendar draft & other-class filtering
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Draft Planning Event",
        start_date: isoOffsetDays(3),
        end_date: isoOffsetDays(3),
        event_type: "Event",
        audience: "All",
        organizer: "Demo Campus Admin",
        status: "draft",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    saveCalendarEvent(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Class IX-B Debate",
        start_date: isoOffsetDays(3),
        end_date: isoOffsetDays(3),
        event_type: "Competition",
        audience: "Class IX-B",
        class_ids: [CLASS_IX_B_ID],
        organizer: "Demo Campus Admin",
        status: "published",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    const studentEvents = listCalendarEvents({
      userId: USER_STUDENT_ID,
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(studentEvents.some((e) => e.title === "Draft Planning Event")).toBe(false);
    expect(studentEvents.some((e) => e.title === "Class IX-B Debate")).toBe(false);

    // 6. Curriculum filtering (unpublished lesson plan topics hidden from student)
    erpRepo.updateDatabase((draft) => {
      const planId = "curriculum-filter-plan";
      draft.tables.lesson_plans.push({
        id: planId,
        class_id: DEMO_CLASS_ID,
        staff_id: USER_TEACHER_ID,
        subject: "Biology",
        academic_year: "2026-27",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      draft.tables.lesson_plan_topics.push(
        {
          id: "topic-visible-1",
          plan_id: planId,
          chapter: "Heredity",
          topic: "Mendel's Laws",
          expected_date: isoOffsetDays(5),
          completed: false,
          completed_on: null,
          remarks: null,
          published_to_students: true,
          sort_order: 1,
          updated_at: new Date().toISOString(),
        },
        {
          id: "topic-hidden-1",
          plan_id: planId,
          chapter: "Internal",
          topic: "Teacher Answer Key Prep",
          expected_date: isoOffsetDays(6),
          completed: false,
          completed_on: null,
          remarks: null,
          published_to_students: false,
          sort_order: 2,
          updated_at: new Date().toISOString(),
        },
      );
    });
    const publishedCurriculum = await listPublishedCurriculumForStudent(DEMO_CLASS_ID);
    const bioPlan = publishedCurriculum.find((p) => p.subject === "Biology");
    expect(bioPlan).toBeTruthy();
    expect(bioPlan!.lesson_plan_topics.some((t) => t.id === "topic-visible-1")).toBe(true);
    expect(bioPlan!.lesson_plan_topics.some((t) => t.id === "topic-hidden-1")).toBe(false);

    // Verify notice read helper still works cleanly
    await markAllNoticesRead([activeNotice.id], STUDENT_DEMO_ROW_ID, {
      userId: USER_STUDENT_ID,
      roles: ["student"],
    });
  });
});

describe("ERP Expansion Suite 6: Student Master Management & RBAC", () => {
  it("transfers student class and syncs student_enrollments, withdraws with TC metadata + audit log, and enforces RBAC + branch bounds", () => {
    // Unauthorized roles denied
    expect(() =>
      updateStudentMasterRecord(
        STUDENT_DEMO_ROW_ID,
        { full_name: "Tampered" },
        { userId: USER_STUDENT_ID, roles: ["student"] },
      ),
    ).toThrow(/Permission denied/i);

    expect(() =>
      updateStudentMasterRecord(
        STUDENT_DEMO_ROW_ID,
        { full_name: "Tampered Teacher" },
        { userId: USER_PANEL_TEACHER_ID, roles: ["teacher"] },
      ),
    ).toThrow(/Permission denied/i);

    // Cross-branch transfer denied for branch-scoped campus admin
    expect(() =>
      updateStudentMasterRecord(
        STUDENT_DEMO_ROW_ID,
        { class_id: CLASS_KADUGODI_X_A_ID },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).toThrow(/unauthorized branch/i);

    // Authorized Varthur admin transfers student from DEMO_CLASS_ID to CLASS_IX_B_ID
    const transferred = updateStudentMasterRecord(
      STUDENT_DEMO_ROW_ID,
      { class_id: CLASS_IX_B_ID, roll_no: 28 },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(transferred.class_id).toBe(CLASS_IX_B_ID);
    expect(transferred.roll_no).toBe(28);

    const dbAfterTransfer = erpRepo.getDatabase();
    const enrollment = dbAfterTransfer.tables.student_enrollments.find(
      (e) => e.student_id === STUDENT_DEMO_ROW_ID,
    );
    expect(enrollment?.class_id).toBe(CLASS_IX_B_ID);

    // Withdraw student with TC metadata
    const withdrawn = updateStudentMasterRecord(
      STUDENT_DEMO_ROW_ID,
      {
        status: "withdrawn",
        withdrawal_date: isoToday(),
        transfer_certificate_no: "TC-CHV-2026-099",
        withdrawal_reason: "Parent relocation",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(withdrawn.status).toBe("withdrawn");
    expect(withdrawn.transfer_certificate_no).toBe("TC-CHV-2026-099");

    const dbAfterWithdraw = erpRepo.getDatabase();
    const auditEntry = dbAfterWithdraw.tables.audit_logs.find(
      (a) => a.entity_id === STUDENT_DEMO_ROW_ID && a.action === "student_status_withdrawn",
    );
    expect(auditEntry).toBeTruthy();

    // Superadmin has multi-branch authority
    const crossBranch = updateStudentMasterRecord(
      STUDENT_DEMO_ROW_ID,
      { class_id: CLASS_KADUGODI_X_A_ID, status: "active" },
      { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] },
    );
    expect(crossBranch.campus_id).toBe(CAMPUS_KADUGODI_ID);
    expect(crossBranch.class_id).toBe(CLASS_KADUGODI_X_A_ID);
  });
});
