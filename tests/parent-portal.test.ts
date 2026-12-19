import { beforeEach, describe, expect, it } from "vitest";
import { erpRepo, migrateDatabase } from "@/lib/storage/repository";
import {
  CAMPUS_VARTHUR_ID,
  createSeedDatabase,
  CURRENT_SCHEMA_VERSION,
  DEMO_CLASS_ID,
  GUARDIAN_MEERA_ID,
  GUARDIAN_RAHUL_ID,
  STUDENT_2_ROW_ID,
  STUDENT_3_ROW_ID,
  STUDENT_DEMO_ROW_ID,
  STUDENT_KIARA_ROW_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_PARENT_1_ID,
  USER_PARENT_2_ID,
  USER_TEACHER_ID,
} from "@/lib/storage/seed";
import { SCHEMA_MIGRATION_REGISTRY } from "@/lib/platform/backend-adapter";
import { validateDatabaseIntegrity } from "@/lib/platform/integrity-validator";
import {
  cancelParentLeaveRequest,
  createParentMessageThread,
  DEFAULT_PARENT_CHILD_PERMISSIONS,
  getActiveParentGuardianContext,
  getParentChildAcademicsSnapshot,
  getParentChildAttendanceAndLeave,
  getParentChildFinanceSnapshot,
  getParentChildTransportSnapshot,
  listLeaveRequestsForStaffOrTeacher,
  listParentNotifications,
  listParentSchoolDocuments,
  listParentThreadsForGuardian,
  replyToParentThreadAsParent,
  replyToParentThreadAsStaff,
  reviewParentLeaveRequest,
  submitParentLeaveRequest,
  submitParentRouteChangeRequest,
  upsertParentChildLink,
  upsertParentGuardian,
} from "@/lib/parent-api";
import {
  saveExamination,
  saveExamSubject,
  saveMarksDraftBatch,
  transitionMarksSubmission,
} from "@/lib/exam-api";
import {
  generateReportCardsBatch,
  publishReportCards,
  reviewOrApproveReportCard,
} from "@/lib/report-card-api";
import { uploadSchoolDocument } from "@/lib/school-documents-api";
import { createBlankStarterPdfForTest } from "@/lib/report-card-pdf";
import { computeCeoParentCommunicationAnalytics } from "@/lib/ceo-api";

const RAHUL = { userId: USER_PARENT_1_ID, roles: ["parent" as const] };
const KAVITHA = { userId: USER_PARENT_2_ID, roles: ["parent" as const] };
const ADMIN = { userId: USER_ADMIN_ID, roles: ["campus_admin" as const] };
const TEACHER = { userId: USER_TEACHER_ID, roles: ["teacher" as const] };
const CEO = { userId: USER_CEO_ID, roles: ["ceo" as const] };

async function makeMockPdf(name: string): Promise<File> {
  const bytes = await createBlankStarterPdfForTest();
  return new File([new Uint8Array(bytes)], name, { type: "application/pdf" });
}

describe("Parent Portal & School Communication Management System (Schema v12)", () => {
  beforeEach(() => {
    erpRepo.resetDemoDatabase();
  });

  it("migrates v11 database losslessly to v12 on both demo and non-demo datasets", () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(12);
    expect(
      SCHEMA_MIGRATION_REGISTRY.find((m) => m.fromVersion === 11 && m.toVersion === 12),
    ).toMatchObject({
      fromVersion: 11,
      toVersion: 12,
    });

    const nonDemo = createSeedDatabase();
    nonDemo.isDemoData = false;
    nonDemo.schemaVersion = 11;
    const raw = nonDemo as unknown as { tables: Record<string, unknown> };
    delete raw.tables.parent_guardians;
    delete raw.tables.parent_child_links;
    delete raw.tables.parent_leave_requests;
    delete raw.tables.parent_message_threads;
    delete raw.tables.parent_message_entries;

    const migrated = migrateDatabase(nonDemo);
    expect(migrated.schemaVersion).toBeGreaterThanOrEqual(12);
    expect(migrated.tables.parent_guardians).toEqual([]);
    expect(migrated.tables.parent_child_links).toEqual([]);
    expect(migrated.tables.parent_leave_requests).toEqual([]);
    expect(migrated.tables.parent_message_threads).toEqual([]);
    expect(migrated.tables.parent_message_entries).toEqual([]);
    expect(migrated.tables.role_permissions.some((r) => r.role === "parent")).toBe(true);

    const demoReport = validateDatabaseIntegrity(erpRepo.getDatabase());
    expect(demoReport.healthy).toBe(true);
  });

  it("resolves multi-child guardian context and blocks unauthorized or restricted child access", () => {
    const rahulCtx = getActiveParentGuardianContext(RAHUL);
    expect(rahulCtx.guardian?.id).toBe(GUARDIAN_RAHUL_ID);
    expect(rahulCtx.children.map((c) => c.student.id).sort()).toEqual(
      [STUDENT_2_ROW_ID, STUDENT_KIARA_ROW_ID].sort(),
    );

    // Rahul cannot inspect Om Shant Kumar Tallalli (unlinked child)
    expect(() => getParentChildAttendanceAndLeave(STUDENT_DEMO_ROW_ID, RAHUL)).toThrow(
      /Forbidden/i,
    );
    expect(() => getParentChildFinanceSnapshot(STUDENT_DEMO_ROW_ID, RAHUL)).toThrow(/Forbidden/i);

    // Staff cannot call parent-only guardian context as teacher
    expect(() => getActiveParentGuardianContext(TEACHER)).toThrow(/Forbidden/i);

    // Provision a portal user for Meera Menon whose view_fees = false
    const meeraUpdated = upsertParentGuardian(
      {
        id: GUARDIAN_MEERA_ID,
        full_name: "Meera Menon",
        email: "meera.menon@example.com",
        phone: "+91 98450 12310",
        preferred_campus_id: CAMPUS_VARTHUR_ID,
        createPortalAccount: true,
        portalPassword: "Parent@123",
      },
      ADMIN,
    );
    expect(meeraUpdated.user_id).toBeTruthy();

    const meeraActor = { userId: meeraUpdated.user_id!, roles: ["parent" as const] };
    expect(() => getParentChildFinanceSnapshot(STUDENT_2_ROW_ID, meeraActor)).toThrow(
      /view_fees.*disabled/i,
    );

    // Suspending the link immediately revokes access across modules
    upsertParentChildLink(
      {
        id: "pcl-meera-aarav",
        parent_id: GUARDIAN_MEERA_ID,
        student_id: STUDENT_2_ROW_ID,
        relationship: "Mother",
        is_primary_guardian: false,
        is_fee_payer: false,
        can_pickup: true,
        status: "suspended",
        permissions: { ...DEFAULT_PARENT_CHILD_PERMISSIONS, view_fees: false },
      },
      ADMIN,
    );
    const meeraCtxAfterSuspend = getActiveParentGuardianContext(meeraActor);
    expect(meeraCtxAfterSuspend.children.map((c) => c.student.id)).toEqual([STUDENT_KIARA_ROW_ID]);
    expect(() => getParentChildAttendanceAndLeave(STUDENT_2_ROW_ID, meeraActor)).toThrow(
      /Forbidden/i,
    );
  });

  it("supports parent leave submission, cancellation, and teacher/staff approval syncing excused attendance to both tables", async () => {
    const leaveDate = "2026-08-18";
    const req1 = await submitParentLeaveRequest(
      {
        studentId: STUDENT_DEMO_ROW_ID,
        leaveType: "Medical Leave",
        fromDate: leaveDate,
        toDate: leaveDate,
        reason: "Dental checkup and recovery.",
      },
      KAVITHA,
    );
    expect(req1.status).toBe("pending");
    expect(req1.days_count).toBe(1);

    // Pending leave visible to teacher of Demo class
    const teacherQueue = listLeaveRequestsForStaffOrTeacher({ status: "pending" }, TEACHER);
    expect(teacherQueue.some((i) => i.request.id === req1.id)).toBe(true);

    // Class teacher approves -> writes excused status into attendance_records & attendance_days
    const approved = reviewParentLeaveRequest(
      { requestId: req1.id, decision: "approved", reviewNote: "Get well soon." },
      TEACHER,
    );
    expect(approved.status).toBe("approved");
    expect(approved.synced_to_attendance).toBe(true);

    const dbAfter = erpRepo.getDatabase();
    const rec = dbAfter.tables.attendance_records.find(
      (r) => r.student_id === STUDENT_DEMO_ROW_ID && r.date === leaveDate,
    );
    const day = dbAfter.tables.attendance_days.find(
      (d) => d.student_id === STUDENT_DEMO_ROW_ID && d.date === leaveDate,
    );
    expect(rec?.status).toBe("excused");
    expect(day?.status).toBe("excused");

    // Parent notification & reconciled summary reflect excused day
    const notifs = listParentNotifications(USER_PARENT_2_ID, "leave", KAVITHA);
    expect(notifs.notifications.some((n) => n.entity_id === req1.id)).toBe(true);
    const attSnap = getParentChildAttendanceAndLeave(STUDENT_DEMO_ROW_ID, KAVITHA);
    expect(
      attSnap.summary?.entries.some((e) => e.date === leaveDate && e.status === "excused"),
    ).toBe(true);

    // Cancellation flow for a second request
    const req2 = await submitParentLeaveRequest(
      {
        studentId: STUDENT_DEMO_ROW_ID,
        leaveType: "Family Event",
        fromDate: "2026-08-25",
        toDate: "2026-08-25",
        reason: "Outstation ceremony.",
      },
      KAVITHA,
    );
    const cancelled = cancelParentLeaveRequest(req2.id, KAVITHA);
    expect(cancelled.status).toBe("cancelled");
  });

  it("enforces confidential report card and exam permissions per child link", async () => {
    const db = erpRepo.getDatabase();
    const examTypeId = db.tables.exam_types[0]!.id;
    const gradingConfigId = db.tables.exam_grading_configs[0]!.id;

    const exam = saveExamination(
      {
        name: "Parent Portal Verification Term Exam",
        exam_type_id: examTypeId,
        academic_year: "2026-27",
        branch_id: CAMPUS_VARTHUR_ID,
        grades: ["Demo class"],
        class_ids: [DEMO_CLASS_ID],
        start_date: "2026-09-10",
        end_date: "2026-09-12",
        grading_config_id: gradingConfigId,
      },
      ADMIN,
    );
    const subj = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: DEMO_CLASS_ID,
        subject: "Mathematics",
        max_marks: 100,
        passing_marks: 35,
      },
      ADMIN,
    );
    // Find all active students in DEMO_CLASS_ID
    const activeStudentsInClass = erpRepo
      .getDatabase()
      .tables.students.filter((s) => s.class_id === DEMO_CLASS_ID);
    saveMarksDraftBatch(
      {
        exam_id: exam.id,
        exam_subject_id: subj.id,
        entries: activeStudentsInClass.map((st) => ({
          student_id: st.id,
          marks_obtained: st.id === STUDENT_DEMO_ROW_ID ? 92 : 85,
          status: "present" as const,
        })),
      },
      ADMIN,
    );
    const subRow = erpRepo
      .getDatabase()
      .tables.exam_marks_submissions.find((s) => s.exam_subject_id === subj.id)!;
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: subj.id, action: "submit" },
      ADMIN,
    );
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: subj.id, action: "approve" },
      ADMIN,
    );
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: subj.id, action: "publish" },
      ADMIN,
    );

    const batch = await generateReportCardsBatch(
      { examId: exam.id, scope: "student", studentId: STUDENT_DEMO_ROW_ID },
      ADMIN,
    );
    const targetRc = batch.generated.find((r) => r.student_id === STUDENT_DEMO_ROW_ID)!;
    expect(targetRc).toBeDefined();

    // Draft/generated report cards must NOT appear to parents before publish
    expect(getParentChildAcademicsSnapshot(STUDENT_DEMO_ROW_ID, KAVITHA).reportCards).toHaveLength(
      0,
    );

    reviewOrApproveReportCard({ reportCardId: targetRc.id, action: "approve" }, ADMIN);
    publishReportCards([targetRc.id], ADMIN);

    const afterPublish = getParentChildAcademicsSnapshot(STUDENT_DEMO_ROW_ID, KAVITHA);
    expect(afterPublish.reportCards.some((r) => r.id === targetRc.id)).toBe(true);
    // Sibling guardian Rahul cannot see Om's report cards
    expect(() => getParentChildAcademicsSnapshot(STUDENT_DEMO_ROW_ID, RAHUL)).toThrow(/Forbidden/i);

    // Disabling view_report_cards hides report cards even when published
    upsertParentChildLink(
      {
        id: "pcl-kavitha-om",
        parent_id: erpRepo
          .getDatabase()
          .tables.parent_guardians.find((g) => g.user_id === USER_PARENT_2_ID)!.id,
        student_id: STUDENT_DEMO_ROW_ID,
        relationship: "Mother",
        is_primary_guardian: true,
        is_fee_payer: true,
        can_pickup: true,
        status: "active",
        permissions: { ...DEFAULT_PARENT_CHILD_PERMISSIONS, view_report_cards: false },
      },
      ADMIN,
    );
    expect(getParentChildAcademicsSnapshot(STUDENT_DEMO_ROW_ID, KAVITHA).reportCards).toHaveLength(
      0,
    );
  });

  it("scopes school documents across linked children and handles transport route change requests", async () => {
    const grade1Doc = await uploadSchoolDocument(
      {
        title: "Grade I Orientation Circular",
        category: "Circulars",
        academicYear: "2026-27",
        branchIds: [CAMPUS_VARTHUR_ID],
        grades: ["I"],
        visibility: "school_community",
        publishImmediately: true,
        file: await makeMockPdf("grade1.pdf"),
      },
      ADMIN,
    );

    // Rahul sees Grade I document across All Linked Children & when filtering Kiara (Grade I-B),
    // but NOT when filtering solely for Aarav (Grade X-C)
    const rahulAllDocs = listParentSchoolDocuments({}, RAHUL);
    expect(rahulAllDocs.some((d) => d.id === grade1Doc.id)).toBe(true);

    const kiaraDocs = listParentSchoolDocuments({ studentId: STUDENT_KIARA_ROW_ID }, RAHUL);
    expect(kiaraDocs.some((d) => d.id === grade1Doc.id)).toBe(true);

    const aaravDocs = listParentSchoolDocuments({ studentId: STUDENT_2_ROW_ID }, RAHUL);
    expect(aaravDocs.some((d) => d.id === grade1Doc.id)).toBe(false);

    // Transport details & route change request for Om
    const trSnap = getParentChildTransportSnapshot(STUDENT_DEMO_ROW_ID, KAVITHA);
    expect(trSnap.availableBranchRoutes.length).toBeGreaterThan(0);
    const chosenRoute = trSnap.availableBranchRoutes[0]!;
    const req = submitParentRouteChangeRequest(
      {
        studentId: STUDENT_DEMO_ROW_ID,
        requestedRouteId: chosenRoute.id,
        requestedPickupStopId: chosenRoute.stops[0]?.id ?? null,
        requestedDropStopId: chosenRoute.stops[0]?.id ?? null,
        requestedMode: "Both",
        effectiveDate: "2026-09-01",
        reason: "Relocated closer to Whitefield Main Road pickup point.",
      },
      KAVITHA,
    );
    expect(req.status).toBe("pending");
    expect(
      getParentChildTransportSnapshot(STUDENT_DEMO_ROW_ID, KAVITHA).routeChangeRequests.some(
        (r) => r.id === req.id,
      ),
    ).toBe(true);
  });

  it("manages two-way Parent Communication Centre threads, SLA timestamps, and non-PII CEO analytics", async () => {
    const created = await createParentMessageThread(
      {
        studentId: STUDENT_2_ROW_ID,
        category: "Academics & Exams",
        subject: "Clarification on Math Practice Sheet",
        body: "Please let us know which textbook chapters cover Problem Set 4.",
        priority: "normal",
      },
      RAHUL,
    );
    expect(created.thread.status).toBe("open");
    expect(created.thread.unread_by_school).toBe(true);
    expect(created.thread.first_school_response_at).toBeNull();

    const replied = await replyToParentThreadAsStaff(
      {
        threadId: created.thread.id,
        body: "Chapters 4 and 5 cover this practice sheet.",
        nextStatus: "resolved",
      },
      ADMIN,
    );
    expect(replied.thread.status).toBe("resolved");
    expect(replied.thread.unread_by_parent).toBe(true);
    expect(replied.thread.first_school_response_at).toBeTruthy();

    // Parent reply re-opens resolved thread cleanly
    const reopened = await replyToParentThreadAsParent(
      {
        threadId: created.thread.id,
        body: "Thank you! Could you confirm submission date as well?",
      },
      RAHUL,
    );
    expect(reopened.thread.status).toBe("open");
    expect(
      listParentThreadsForGuardian({ studentId: STUDENT_2_ROW_ID }, RAHUL).length,
    ).toBeGreaterThan(0);

    // Link a newly created guardian to a third student via Staff API
    const newGuardian = upsertParentGuardian(
      {
        full_name: "Ananya Nair",
        email: "ananya.nair@example.com",
        phone: "+91 98800 55443",
        preferred_campus_id: CAMPUS_VARTHUR_ID,
        createPortalAccount: true,
        portalPassword: "Parent@123",
      },
      ADMIN,
    );
    upsertParentChildLink(
      {
        parent_id: newGuardian.id,
        student_id: STUDENT_3_ROW_ID,
        relationship: "Mother",
        is_primary_guardian: true,
        is_fee_payer: true,
        can_pickup: true,
        status: "active",
        permissions: DEFAULT_PARENT_CHILD_PERMISSIONS,
      },
      ADMIN,
    );

    const ceoAnalytics = computeCeoParentCommunicationAnalytics({}, CEO);
    expect(ceoAnalytics.totalActiveGuardians).toBeGreaterThanOrEqual(5);
    expect(ceoAnalytics.linkedUniqueStudents).toBeGreaterThanOrEqual(4);
    expect(ceoAnalytics.messageThreadsTotal).toBeGreaterThanOrEqual(1);

    // Strict Non-PII Verification on serialized CEO analytics JSON
    const serialized = JSON.stringify(ceoAnalytics);
    expect(serialized).not.toContain("Rahul Menon");
    expect(serialized).not.toContain("Meera Menon");
    expect(serialized).not.toContain("Kavitha Tallalli");
    expect(serialized).not.toContain("Ananya Nair");
    expect(serialized).not.toContain("rahul.menon@");
    expect(serialized).not.toContain("ananya.nair@");
    expect(serialized).not.toContain("+91 98450");
    expect(serialized).not.toContain("Problem Set 4");
  });
});
