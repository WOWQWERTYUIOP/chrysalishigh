import { beforeEach, describe, expect, it } from "vitest";
import { erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  createSeedDatabase,
  CURRENT_SCHEMA_VERSION,
  DEMO_CLASS_ID,
  USER_ADMIN_ID,
  USER_SUPERADMIN_ID,
} from "@/lib/storage/seed";
import { SCHEMA_MIGRATION_REGISTRY } from "@/lib/platform/backend-adapter";
import { validateDatabaseIntegrity } from "@/lib/platform/integrity-validator";
import { saveEnquiryRecord } from "@/lib/admissions-api";
import {
  ADMISSIONS_REPORT_CATALOG,
  buildAdmissionsReportCsv,
  cancelAssessment,
  computeAdmissionsExecutiveSummary,
  computeSeatAvailability,
  convertApplicationToStudent,
  convertEnquiryToApplication,
  createAdmissionFeeObligation,
  expireOverdueOffers,
  getApplicationFeeSummary,
  getMissingDocumentAlerts,
  issueAdmissionOffer,
  prepareAdmissionCommunication,
  recordAssessmentOutcome,
  rescheduleAssessment,
  respondToAdmissionOffer,
  saveAdmissionFeeConfig,
  saveApplication,
  saveDocumentRequirement,
  saveSeatCapacity,
  scheduleAssessmentOrInterview,
  transitionApplicationStage,
  uploadApplicationDocument,
  verifyOrRejectDocument,
} from "@/lib/admissions-system-api";

const ADMIN = { userId: USER_ADMIN_ID, roles: ["campus_admin" as const] };
const SUPER = { userId: USER_SUPERADMIN_ID, roles: ["system_admin" as const] };

describe("Admissions Management System (Schema v10)", () => {
  beforeEach(() => {
    erpRepo.resetDemoDatabase();
  });

  it("bumps schema to >= v10, registers 9->10 migration, and passes integrity validation", () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(10);
    const mig9to10 = SCHEMA_MIGRATION_REGISTRY.find(
      (m) => m.fromVersion === 9 && m.toVersion === 10,
    );
    expect(mig9to10).toBeTruthy();

    const db = erpRepo.getDatabase();
    expect(db.schemaVersion).toBeGreaterThanOrEqual(10);
    expect(db.tables.admission_applications).toEqual([]);
    expect(db.tables.admission_seat_capacities).toEqual([]);
    expect(db.tables.admission_fee_configs).toEqual([]);

    const report = validateDatabaseIntegrity(db);
    expect(report.healthy).toBe(true);
    expect(report.counts.admissionApplications).toBe(0);
  });

  it("losslessly migrates a v9 payload cleanly without inventing fake applicants, fees, or capacities", () => {
    const v9 = createSeedDatabase();
    v9.schemaVersion = 9;
    v9.isDemoData = false;
    const raw = v9 as unknown as { tables: Record<string, unknown> };
    delete raw.tables.admission_configs;
    delete raw.tables.admission_applications;
    delete raw.tables.admission_documents;
    delete raw.tables.admission_assessments;
    delete raw.tables.admission_seat_capacities;
    delete raw.tables.admission_offers;
    delete raw.tables.admission_fee_configs;
    delete raw.tables.admission_communications;
    delete raw.tables.admission_follow_up_tasks;

    const studentCount = v9.tables.students.length;
    window.localStorage.setItem("chrysalis-erp-store-v2", JSON.stringify(v9));
    const migrated = erpRepo.getDatabase();

    expect(migrated.schemaVersion).toBeGreaterThanOrEqual(10);
    expect(migrated.tables.students.length).toBe(studentCount);
    expect(migrated.tables.admission_applications).toEqual([]);
    expect(migrated.tables.admission_seat_capacities).toEqual([]);
    expect(migrated.tables.admission_fee_configs).toEqual([]);
    expect(migrated.tables.admission_configs[0]?.school_approved).toBe(false);
  });

  it("converts enquiry to application without re-entry, enforces valid transitions, and prevents duplicates", () => {
    const enq = saveEnquiryRecord(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        student_name: "Ananya Test",
        applying_grade: "5",
        parent_name: "Rohan Test",
        parent_phone: "9880011223",
        parent_email: "rohan.test@example.com",
        source: "Website",
        enquiry_date: "2026-12-18",
        status: "Enquiry Received",
      },
      ADMIN,
    );

    const app = convertEnquiryToApplication(enq.id, ADMIN);
    expect(app.source_enquiry_id).toBe(enq.id);
    expect(app.student_name).toBe("Ananya Test");
    expect(app.stage).toBe("Application Started");

    // Reject duplicate enquiry conversion
    expect(() => convertEnquiryToApplication(enq.id, ADMIN)).toThrow(/already linked/i);

    // Reject invalid direct jump
    expect(() =>
      transitionApplicationStage({ applicationId: app.id, toStage: "Enrolled" }, ADMIN),
    ).toThrow(/Invalid stage transition/i);

    // Valid step transition
    const sub = transitionApplicationStage(
      { applicationId: app.id, toStage: "Application Submitted", note: "Form verified" },
      ADMIN,
    );
    expect(sub.stage).toBe("Application Submitted");
    expect(sub.status_history.length).toBeGreaterThanOrEqual(2);

    // Reject duplicate manual application
    expect(() =>
      saveApplication(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          academic_year: "2026-27",
          applying_grade: "5",
          student_name: "Ananya Test",
          parent_name: "Rohan Test",
          parent_phone: "9880011223",
        },
        ADMIN,
      ),
    ).toThrow(/Duplicate application/i);
  });

  it("manages document uploads, verification, rejection, replacement, and missing-doc alerts", async () => {
    saveDocumentRequirement(
      { document_type: "birth_certificate", label: "Birth Certificate", required: true },
      SUPER,
    );
    const app = saveApplication(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        applying_grade: "5",
        student_name: "Doc Applicant",
        parent_name: "Parent Doc",
        parent_phone: "9900112233",
      },
      ADMIN,
    );

    expect(
      getMissingDocumentAlerts({ branchId: CAMPUS_VARTHUR_ID }).some(
        (a) => a.applicationId === app.id,
      ),
    ).toBe(true);

    const file1 = new File(["birth-cert-v1"], "birth_v1.txt", { type: "text/plain" });
    const doc1 = await uploadApplicationDocument(
      {
        applicationId: app.id,
        documentType: "birth_certificate",
        label: "Birth Certificate",
        file: file1,
      },
      ADMIN,
    );
    expect(doc1.version).toBe(1);

    // Reject requires a reason
    expect(() =>
      verifyOrRejectDocument({ documentId: doc1.id, decision: "rejected" }, ADMIN),
    ).toThrow(/reason/i);
    const rej = verifyOrRejectDocument(
      { documentId: doc1.id, decision: "rejected", rejectionReason: "Blurry scan" },
      ADMIN,
    );
    expect(rej.verification_status).toBe("rejected");

    // Replace upload increments version
    const file2 = new File(["birth-cert-v2"], "birth_v2.txt", { type: "text/plain" });
    const doc2 = await uploadApplicationDocument(
      {
        applicationId: app.id,
        documentType: "birth_certificate",
        label: "Birth Certificate",
        file: file2,
        replaceDocumentId: doc1.id,
      },
      ADMIN,
    );
    expect(doc2.version).toBe(2);
    const ver = verifyOrRejectDocument({ documentId: doc2.id, decision: "verified" }, ADMIN);
    expect(ver.verification_status).toBe("verified");
    expect(
      getMissingDocumentAlerts({ branchId: CAMPUS_VARTHUR_ID }).some(
        (a) => a.applicationId === app.id,
      ),
    ).toBe(false);
  });

  it("schedules assessments/interviews separately from academic exams with reschedule/cancel/outcome", () => {
    const examsBefore = erpRepo.getDatabase().tables.assessments.length;
    const app = saveApplication(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        applying_grade: "5",
        student_name: "Eval Applicant",
        parent_name: "Eval Parent",
        parent_phone: "9911223344",
      },
      ADMIN,
    );
    const a1 = scheduleAssessmentOrInterview(
      {
        application_id: app.id,
        kind: "assessment",
        assessment_type: "Grade Readiness Check",
        scheduled_date: "2026-12-20",
        scheduled_time: "09:30",
        evaluator_name: "Senior Teacher",
      },
      ADMIN,
    );
    const resched = rescheduleAssessment(
      { assessmentId: a1.id, newDate: "2026-12-21", newTime: "10:30", reason: "Parent request" },
      ADMIN,
    );
    expect(resched.reschedule_history).toHaveLength(1);
    const done = recordAssessmentOutcome({ assessmentId: a1.id, outcome: "recommended" }, ADMIN);
    expect(done.status).toBe("completed");
    expect(done.outcome).toBe("recommended");

    const intv = scheduleAssessmentOrInterview(
      {
        application_id: app.id,
        kind: "interview",
        assessment_type: "Family Interaction",
        scheduled_date: "2026-12-22",
        scheduled_time: "14:00",
        evaluator_name: "Principal",
      },
      ADMIN,
    );
    const cancelled = cancelAssessment(intv.id, "No longer needed", ADMIN);
    expect(cancelled.status).toBe("cancelled");

    // Academic exam records remain untouched
    expect(erpRepo.getDatabase().tables.assessments.length).toBe(examsBefore);
  });

  it("enforces seat capacity without pending apps consuming seats, manages offers, expiry, and waitlist", () => {
    const app1 = saveApplication(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        applying_grade: "9",
        student_name: "Seat One",
        parent_name: "Parent One",
        parent_phone: "9811111111",
      },
      ADMIN,
    );
    const existingEnrolled =
      computeSeatAvailability({ branchId: CAMPUS_VARTHUR_ID, academicYear: "2026-27" }).find(
        (r) => r.grade === "9",
      )?.existingEnrolled ?? 0;
    // Set approved capacity = existingEnrolled (0 available seats)
    saveSeatCapacity(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        grade: "9",
        approved_capacity: existingEnrolled,
        school_approved: true,
      },
      ADMIN,
    );

    const row = computeSeatAvailability({
      branchId: CAMPUS_VARTHUR_ID,
      academicYear: "2026-27",
    }).find((r) => r.grade === "9")!;
    expect(row.pendingApplications).toBe(1);
    expect(row.availableSeats).toBe(0);

    // Block over-admission
    expect(() =>
      transitionApplicationStage(
        { applicationId: app1.id, toStage: "Admission Confirmed", overrideTransition: true },
        ADMIN,
      ),
    ).toThrow(/capacity reached/i);

    // Increase capacity by 1 & issue offer
    saveSeatCapacity(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        grade: "9",
        approved_capacity: existingEnrolled + 1,
        school_approved: true,
      },
      ADMIN,
    );
    const off = issueAdmissionOffer(
      { applicationId: app1.id, acceptanceDeadline: "2026-12-01" },
      ADMIN,
    );
    expect(expireOverdueOffers("2026-12-18")).toBe(1);
    expect(erpRepo.getDatabase().tables.admission_offers.find((o) => o.id === off.id)?.status).toBe(
      "expired",
    );

    const off2 = issueAdmissionOffer(
      { applicationId: app1.id, acceptanceDeadline: "2027-01-15" },
      ADMIN,
    );
    const acc = respondToAdmissionOffer({ offerId: off2.id, response: "accepted" }, ADMIN);
    expect(acc.status).toBe("accepted");
  });

  it("integrates with central Finance ledger and converts applicant to Student Management cleanly", async () => {
    const app = saveApplication(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        applying_grade: "5",
        student_name: "Enrol Final",
        dob: "2016-05-10",
        parent_name: "Enrol Parent",
        parent_phone: "9777777777",
        parent_email: "enrol@example.com",
      },
      ADMIN,
    );

    // Unapproved fee rule cannot create obligations
    const unapproved = saveAdmissionFeeConfig(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        fee_type: "application",
        label: "Draft Fee",
        amount_inr: 500,
        school_approved: false,
      },
      ADMIN,
    );
    expect(() =>
      createAdmissionFeeObligation({ applicationId: app.id, feeConfigId: unapproved.id }, ADMIN),
    ).toThrow(/unapproved/i);

    const approved = saveAdmissionFeeConfig(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        fee_type: "admission",
        label: "Test Admission Fee",
        amount_inr: 2500,
        school_approved: true,
      },
      ADMIN,
    );
    const obId = createAdmissionFeeObligation(
      { applicationId: app.id, feeConfigId: approved.id },
      ADMIN,
    );
    expect(getApplicationFeeSummary(app.id).totalBilled).toBe(2500);

    // Upload and verify a document so conversion transfers it
    const file = new File(["verified-tc"], "tc.txt", { type: "text/plain" });
    const doc = await uploadApplicationDocument(
      { applicationId: app.id, documentType: "transfer_certificate", label: "TC", file },
      ADMIN,
    );
    verifyOrRejectDocument({ documentId: doc.id, decision: "verified" }, ADMIN);

    // Enrol applicant -> Student Management record
    const res = convertApplicationToStudent(
      { applicationId: app.id, classId: DEMO_CLASS_ID, admissionNo: "ADM-TEST-9001" },
      ADMIN,
    );
    expect(res.student.admission_no).toBe("ADM-TEST-9001");
    expect(res.student.transport_route).toBeNull(); // never auto-allocate transport!
    expect(res.documentsTransferred).toBe(1);
    expect(res.financeObligationsLinked).toBeGreaterThanOrEqual(1);

    // Central Finance obligation now belongs directly to the real student ID
    const ob = erpRepo.getDatabase().tables.student_fee_obligations.find((o) => o.id === obId);
    expect(ob?.student_id).toBe(res.student.id);

    // Duplicate conversion prevented
    expect(() =>
      convertApplicationToStudent({ applicationId: app.id, classId: DEMO_CLASS_ID }, ADMIN),
    ).toThrow(/already enrolled/i);
  });

  it("enforces branch access, prepared local comms, CEO analytics, and all 12 CSV reports", () => {
    expect(() =>
      saveApplication(
        {
          branch_id: CAMPUS_KADUGODI_ID,
          academic_year: "2026-27",
          applying_grade: "5",
          student_name: "Cross Branch",
          parent_name: "Parent",
          parent_phone: "9666666666",
        },
        ADMIN,
      ),
    ).toThrow(/cross-branch/i);

    const app = saveApplication(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        applying_grade: "5",
        student_name: "Comm Test",
        parent_name: "Comm Parent",
        parent_phone: "9555555555",
      },
      ADMIN,
    );
    const comm = prepareAdmissionCommunication(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        application_id: app.id,
        event_type: "offer_reminder",
        channel: "whatsapp",
        recipient_name: "Comm Parent",
        recipient_contact: "9555555555",
        subject: "Reminder",
        body: "Draft reminder",
      },
      ADMIN,
    );
    expect(comm.delivery_status).toBe("prepared_local");
    expect(comm.external_gateway_connected).toBe(false);

    const exec = computeAdmissionsExecutiveSummary({ branchScopeIds: [CAMPUS_VARTHUR_ID] });
    expect(exec.applicationsReceived).toBe(1);

    expect(ADMISSIONS_REPORT_CATALOG).toHaveLength(12);
    for (const r of ADMISSIONS_REPORT_CATALOG) {
      const out = buildAdmissionsReportCsv(r.key, { branchId: "all", actor: SUPER });
      expect(out.filename.endsWith(".csv")).toBe(true);
      expect(out.csv.length).toBeGreaterThan(5);
    }
  });
});
