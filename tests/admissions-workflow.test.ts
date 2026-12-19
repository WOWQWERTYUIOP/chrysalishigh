import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addEnquiryFollowUpRecord,
  archiveOrCloseEnquiry,
  completeFollowUpRecord,
  convertEnquiryToStudent,
  findDuplicateEnquiries,
  getAdmissionsAnalytics,
  listAdmissionStages,
  listAdmissionsAuditLogs,
  listEnquiriesFiltered,
  listFollowUpsCategorized,
  saveAdmissionStages,
  saveEnquiryRecord,
} from "@/lib/admissions-api";
import { buildCsvString, sanitizeCsvCell } from "@/lib/staff-teacher-api";
import { clearPersistenceStateForTests, erpRepo } from "@/lib/storage/repository";
import { CAMPUS_VARTHUR_ID, DEMO_CLASS_ID, USER_ADMIN_ID } from "@/lib/storage/seed";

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

describe("Admissions & Enquiry Management Lifecycle", () => {
  it("detects duplicate enquiries by normalized student name + phone and honors explicit override", () => {
    const first = saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        enquiry_date: "2026-06-10",
        student_name: "Ananya Verma",
        parent_name: "Rajesh Verma",
        parent_phone: "+91 98450 11223",
        applying_grade: "Grade 5",
        source: "Walk-in",
        status: "Enquiry Received",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const dupes = findDuplicateEnquiries({
      branch_id: CAMPUS_VARTHUR_ID,
      student_name: "ananya  verma",
      parent_phone: "9845011223",
    });
    expect(dupes).toHaveLength(1);
    expect(dupes[0]!.enquiry.id).toBe(first.id);

    expect(() =>
      saveEnquiryRecord(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          academic_year: "2026-27",
          enquiry_date: "2026-06-11",
          student_name: "Ananya Verma",
          parent_name: "Rajesh Verma",
          parent_phone: "9845011223",
          applying_grade: "Grade 5",
          source: "Phone",
          status: "Enquiry Received",
        },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).toThrow(/duplicate enquiry detected/i);

    const overridden = saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        enquiry_date: "2026-06-11",
        student_name: "Ananya Verma",
        parent_name: "Rajesh Verma",
        parent_phone: "9845011223",
        applying_grade: "Grade 5",
        source: "Phone",
        status: "Enquiry Received",
        allowDuplicate: true,
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(overridden.id).not.toBe(first.id);
  });

  it("categorizes follow-ups into overdue/today/upcoming/completed and archives/reopens enquiries", () => {
    const enq = saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        enquiry_date: "2026-06-01",
        student_name: "Kabir Menon",
        parent_name: "Neha Menon",
        parent_phone: "9900112233",
        applying_grade: "Grade 8",
        source: "Website",
        status: "Enquiry Received",
        assigned_to: "Counsellor A",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const overdueFu = addEnquiryFollowUpRecord(
      {
        enquiry_id: enq.id,
        branch_id: CAMPUS_VARTHUR_ID,
        followup_date: "2020-01-01",
        next_followup_date: "2020-01-05",
        mode: "Call",
        summary: "Left voicemail, parent asked to call back.",
        status_after: "Follow-up Scheduled",
        recorded_by: "Counsellor A",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const futureFu = addEnquiryFollowUpRecord(
      {
        enquiry_id: enq.id,
        branch_id: CAMPUS_VARTHUR_ID,
        followup_date: "2026-06-10",
        next_followup_date: "2099-12-31",
        mode: "Campus Visit",
        summary: "Campus tour booked.",
        status_after: "Visit Scheduled",
        recorded_by: "Counsellor A",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const cat1 = listFollowUpsCategorized({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
      enquiryId: enq.id,
    });
    expect(cat1.overdue.some((f) => f.id === overdueFu.id)).toBe(true);
    expect(cat1.upcoming.some((f) => f.id === futureFu.id)).toBe(true);

    completeFollowUpRecord(
      { followupId: overdueFu.id, outcome: "Parent confirmed campus tour" },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    const cat2 = listFollowUpsCategorized({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
      enquiryId: enq.id,
    });
    expect(cat2.overdue.some((f) => f.id === overdueFu.id)).toBe(false);
    expect(cat2.completed.some((f) => f.id === overdueFu.id)).toBe(true);

    archiveOrCloseEnquiry(
      { enquiryId: enq.id, mode: "archive", reason: "Relocated city" },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    const activeOnly = listEnquiriesFiltered({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
      includeArchived: false,
    });
    expect(activeOnly.some((e) => e.id === enq.id)).toBe(false);

    archiveOrCloseEnquiry(
      { enquiryId: enq.id, mode: "reopen" },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    const reopenedList = listEnquiriesFiltered({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
      includeArchived: false,
    });
    expect(reopenedList.some((e) => e.id === enq.id)).toBe(true);
  });

  it("converts an enquiry into a StudentRow + enrollment once and updates analytics and audit logs", () => {
    const enq = saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        enquiry_date: "2026-06-12",
        student_name: "Riya Deshmukh",
        parent_name: "Suresh Deshmukh",
        parent_phone: "9811223344",
        parent_email: "suresh@example.com",
        applying_grade: "Grade 10",
        source: "Referral",
        status: "Selected",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    const result = convertEnquiryToStudent(
      {
        enquiryId: enq.id,
        classId: DEMO_CLASS_ID,
        dob: "2011-08-19",
        gender: "Female",
        house: "Orion",
      },
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );

    expect(result.student.converted_from_enquiry_id).toBe(enq.id);
    expect(result.student.class_id).toBe(DEMO_CLASS_ID);
    expect(result.enquiry.status).toBe("Admission Confirmed");
    expect(result.enquiry.converted_student_id).toBe(result.student.id);

    const db = erpRepo.getDatabase();
    expect(
      db.tables.student_enrollments.some(
        (se) => se.student_id === result.student.id && se.class_id === DEMO_CLASS_ID,
      ),
    ).toBe(true);

    // Duplicate conversion must throw
    expect(() =>
      convertEnquiryToStudent(
        { enquiryId: enq.id, classId: DEMO_CLASS_ID },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).toThrow(/already been converted/i);

    const analytics = getAdmissionsAnalytics({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(analytics.kpis.confirmedCount).toBeGreaterThanOrEqual(1);
    expect(analytics.kpis.conversionRatePct).toBeGreaterThan(0);

    const logs = listAdmissionsAuditLogs({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      branchId: CAMPUS_VARTHUR_ID,
    });
    expect(
      logs.some((l) => l.action === "enquiry_converted_to_student" && l.entity_id === enq.id),
    ).toBe(true);
  });

  it("supports configurable admission stages and sanitizes CSV formula injection payloads", () => {
    const initialStages = listAdmissionStages();
    expect(initialStages.length).toBeGreaterThanOrEqual(5);

    const updated = saveAdmissionStages(
      [
        ...initialStages,
        {
          id: "stage-scholarship",
          key: "Scholarship Review",
          label: "Scholarship Review",
          order: 99,
          is_terminal: false,
          is_converted: false,
          color_tone: "violet",
          active: true,
        },
      ],
      { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
    );
    expect(updated.some((s) => s.key === "Scholarship Review")).toBe(true);

    expect(sanitizeCsvCell("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("+1+1")).toBe("'+1+1");
    expect(sanitizeCsvCell("-100")).toBe("'-100");
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    const csv = buildCsvString(["Name", "Formula"], [["Alice", '=HYPERLINK("http://evil")']]);
    expect(csv).toContain("\"'=HYPERLINK");
  });
});
