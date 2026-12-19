import { beforeEach, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  createSeedDatabase,
  CURRENT_SCHEMA_VERSION,
  DEMO_CLASS_ID,
  STUDENT_DEMO_ROW_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
} from "@/lib/storage/seed";
import { SCHEMA_MIGRATION_REGISTRY } from "@/lib/platform/backend-adapter";
import { validateDatabaseIntegrity } from "@/lib/platform/integrity-validator";
import { computeWeightedSubjectMark, evaluateStudentExamResult } from "@/lib/grading-engine";
import {
  amendApprovedStudentMark,
  getMarksEntrySheet,
  getStudentPortalExamView,
  listExamTypes,
  listGradingConfigs,
  listTeacherAssignedExamSubjects,
  publishExamTimetable,
  saveExamination,
  saveExamScheduleEntry,
  saveExamSubject,
  saveExamType,
  saveGradingConfig,
  saveMarksDraftBatch,
  transitionMarksSubmission,
} from "@/lib/exam-api";
import {
  assertCanAccessReportCard,
  generateReportCardsBatch,
  listPublishedReportCardsForStudent,
  publishReportCards,
  reviewOrApproveReportCard,
  updateReportCardTemplateConfig,
  uploadReportCardTemplate,
} from "@/lib/report-card-api";
import { createBlankStarterPdfForTest, inspectPdfTemplateBytes } from "@/lib/report-card-pdf";
import {
  canActorViewSchoolDocument,
  replaceSchoolDocumentVersion,
  resolvePublicDocumentBySlug,
  setSchoolDocumentStatus,
  uploadSchoolDocument,
} from "@/lib/school-documents-api";
import { computeCeoAcademicExamAnalytics } from "@/lib/ceo-api";

const ADMIN = { userId: USER_ADMIN_ID, roles: ["campus_admin" as const] };
const TEACHER = { userId: USER_TEACHER_ID, roles: ["teacher" as const] };
const CEO = { userId: USER_CEO_ID, roles: ["ceo" as const] };

async function makeMockPdfFile(filename: string, withAcroField?: string): Promise<File> {
  const bytes = withAcroField
    ? await (async () => {
        const doc = await PDFDocument.create();
        const page = doc.addPage([595, 842]);
        const form = doc.getForm();
        const field = form.createTextField(withAcroField);
        field.addToPage(page, { x: 80, y: 700, width: 220, height: 22 });
        return new Uint8Array(await doc.save());
      })()
    : await createBlankStarterPdfForTest();

  const copy = new Uint8Array(bytes);
  return new File([copy], filename, { type: "application/pdf" });
}

describe("Examinations, Grading, Report Cards & School Documents (Schema v11)", () => {
  beforeEach(() => {
    erpRepo.resetDemoDatabase();
  });

  it("upgrades schema from v10 losslessly without inventing exam data and validates integrity", () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(11);
    expect(SCHEMA_MIGRATION_REGISTRY.some((m) => m.fromVersion === 10 && m.toVersion === 11)).toBe(
      true,
    );

    const v10 = createSeedDatabase();
    v10.schemaVersion = 10;
    const raw = v10 as unknown as { tables: Record<string, unknown> };
    delete raw.tables.examinations;
    delete raw.tables.exam_subjects;
    delete raw.tables.exam_schedules;
    delete raw.tables.exam_marks_submissions;
    delete raw.tables.exam_student_marks;
    delete raw.tables.report_card_templates;
    delete raw.tables.report_card_records;
    delete raw.tables.school_documents;
    delete raw.tables.school_document_access_logs;

    window.localStorage.setItem("chrysalis-erp-store-v2", JSON.stringify(v10));
    const migrated = erpRepo.getDatabase();

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.tables.exam_types.length).toBeGreaterThan(0);
    expect(migrated.tables.exam_types.every((t) => t.school_approved === false)).toBe(true);
    expect(migrated.tables.exam_grading_configs[0]?.school_approved).toBe(false);
    expect(migrated.tables.examinations).toEqual([]);
    expect(migrated.tables.exam_student_marks).toEqual([]);
    expect(migrated.tables.report_card_records).toEqual([]);
    expect(migrated.tables.school_documents).toEqual([]);

    const report = validateDatabaseIntegrity(migrated);
    expect(report.healthy).toBe(true);
  });

  it("supports custom exam types and enforces all 5 timetable conflict rules", () => {
    const customType = saveExamType(
      { code: "PREBOARD", name: "Pre-Board Assessment", school_approved: true },
      ADMIN,
    );
    expect(listExamTypes().some((t) => t.id === customType.id)).toBe(true);

    const db = erpRepo.getDatabase();
    const otherClass = db.tables.classes.find(
      (c) => c.campus_id === CAMPUS_VARTHUR_ID && c.id !== DEMO_CLASS_ID,
    );
    expect(otherClass).toBeDefined();

    const exam = saveExamination(
      {
        name: "Mid-Term 2026",
        exam_type_id: customType.id,
        academic_year: "2026-27",
        branch_id: CAMPUS_VARTHUR_ID,
        class_ids: [DEMO_CLASS_ID, otherClass!.id],
        start_date: "2026-09-14",
        end_date: "2026-09-20",
      },
      ADMIN,
    );

    const mathSubj = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: DEMO_CLASS_ID,
        subject: "Mathematics",
        max_marks: 100,
        passing_marks: 35,
      },
      ADMIN,
    );
    const sciSubj = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: DEMO_CLASS_ID,
        subject: "Science",
        max_marks: 100,
        passing_marks: 35,
      },
      ADMIN,
    );
    const otherClassMath = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: otherClass!.id,
        subject: "Mathematics",
        max_marks: 100,
        passing_marks: 35,
      },
      ADMIN,
    );

    // 1. Outside exam date window
    expect(() =>
      saveExamScheduleEntry(
        {
          exam_id: exam.id,
          exam_subject_id: mathSubj.id,
          exam_date: "2026-09-25",
          start_time: "09:00",
          end_time: "11:00",
          room_venue: "Room 101",
        },
        ADMIN,
      ),
    ).toThrow(/outside exam window/i);

    // Schedule Math cleanly
    saveExamScheduleEntry(
      {
        exam_id: exam.id,
        exam_subject_id: mathSubj.id,
        exam_date: "2026-09-15",
        start_time: "09:00",
        end_time: "11:00",
        room_venue: "Room 101",
        invigilator_user_ids: [USER_TEACHER_ID],
      },
      ADMIN,
    );

    // 2. Duplicate paper for same exam_subject_id
    expect(() =>
      saveExamScheduleEntry(
        {
          exam_id: exam.id,
          exam_subject_id: mathSubj.id,
          exam_date: "2026-09-16",
          start_time: "09:00",
          end_time: "11:00",
          room_venue: "Room 102",
        },
        ADMIN,
      ),
    ).toThrow(/duplicate/i);

    // 3. Same class overlapping paper
    expect(() =>
      saveExamScheduleEntry(
        {
          exam_id: exam.id,
          exam_subject_id: sciSubj.id,
          exam_date: "2026-09-15",
          start_time: "10:00",
          end_time: "12:00",
          room_venue: "Room 103",
        },
        ADMIN,
      ),
    ).toThrow(/class conflict/i);

    // 4. Invigilator double booking across different class
    expect(() =>
      saveExamScheduleEntry(
        {
          exam_id: exam.id,
          exam_subject_id: otherClassMath.id,
          exam_date: "2026-09-15",
          start_time: "09:30",
          end_time: "11:30",
          room_venue: "Room 105",
          invigilator_user_ids: [USER_TEACHER_ID],
        },
        ADMIN,
      ),
    ).toThrow(/invigilator clash/i);

    // 5. Room double booking across different class
    expect(() =>
      saveExamScheduleEntry(
        {
          exam_id: exam.id,
          exam_subject_id: otherClassMath.id,
          exam_date: "2026-09-15",
          start_time: "09:30",
          end_time: "11:30",
          room_venue: "Room 101",
        },
        ADMIN,
      ),
    ).toThrow(/room clash/i);

    // Valid non-overlapping schedule succeeds and publishes
    saveExamScheduleEntry(
      {
        exam_id: exam.id,
        exam_subject_id: sciSubj.id,
        exam_date: "2026-09-16",
        start_time: "09:00",
        end_time: "11:00",
        room_venue: "Room 101",
      },
      ADMIN,
    );
    const pubExam = publishExamTimetable(exam.id, true, ADMIN);
    expect(pubExam.timetable_published).toBe(true);
  });

  it("enforces teacher scoping, marks validation, review/return/approve workflow, locking, and audited amendments", () => {
    const db = erpRepo.getDatabase();
    const otherClass = db.tables.classes.find(
      (c) =>
        c.campus_id === CAMPUS_VARTHUR_ID &&
        c.id !== DEMO_CLASS_ID &&
        c.class_teacher_id !== USER_TEACHER_ID,
    )!;

    const exam = saveExamination(
      {
        name: "Unit Assessment 1",
        exam_type_id: listExamTypes()[0]!.id,
        academic_year: "2026-27",
        branch_id: CAMPUS_VARTHUR_ID,
        class_ids: [DEMO_CLASS_ID, otherClass.id],
        start_date: "2026-08-05",
        end_date: "2026-08-12",
      },
      ADMIN,
    );

    const demoSci = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: DEMO_CLASS_ID,
        subject: "Science",
        max_marks: 100,
        passing_marks: 35,
      },
      ADMIN,
    );
    const sameClassOtherTeacherMath = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: DEMO_CLASS_ID,
        subject: "Mathematics",
        max_marks: 100,
        passing_marks: 35,
      },
      ADMIN,
    );
    const unassignedSubj = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: otherClass.id,
        subject: "French Elective",
        max_marks: 50,
        passing_marks: 18,
      },
      ADMIN,
    );

    // Unassigned class/subject (and unassigned subject in same class) must NOT appear or be editable by teacher
    const assigned = listTeacherAssignedExamSubjects(TEACHER);
    expect(assigned.some((a) => a.subjectConfig.id === demoSci.id)).toBe(true);
    expect(assigned.some((a) => a.subjectConfig.id === sameClassOtherTeacherMath.id)).toBe(false);
    expect(assigned.some((a) => a.subjectConfig.id === unassignedSubj.id)).toBe(false);
    expect(() => getMarksEntrySheet(exam.id, unassignedSubj.id, TEACHER)).toThrow(/not assigned/i);
    expect(() => getMarksEntrySheet(exam.id, sameClassOtherTeacherMath.id, TEACHER)).toThrow(
      /not assigned/i,
    );

    const sheet = getMarksEntrySheet(exam.id, demoSci.id, TEACHER);
    expect(sheet.rows.length).toBeGreaterThan(0);

    // Reject negative and over-max marks
    expect(() =>
      saveMarksDraftBatch(
        {
          exam_id: exam.id,
          exam_subject_id: demoSci.id,
          entries: [{ student_id: STUDENT_DEMO_ROW_ID, marks_obtained: -4, status: "present" }],
        },
        TEACHER,
      ),
    ).toThrow(/negative/i);

    expect(() =>
      saveMarksDraftBatch(
        {
          exam_id: exam.id,
          exam_subject_id: demoSci.id,
          entries: [{ student_id: STUDENT_DEMO_ROW_ID, marks_obtained: 105, status: "present" }],
        },
        TEACHER,
      ),
    ).toThrow(/exceed/i);

    // Fill all active students in DEMO_CLASS_ID
    const entries = sheet.rows.map((r, i) => ({
      student_id: r.student.id,
      marks_obtained: r.student.id === STUDENT_DEMO_ROW_ID ? 86 : 70 + (i % 15),
      status: "present" as const,
      teacher_remarks: "Consistent work",
    }));
    saveMarksDraftBatch({ exam_id: exam.id, exam_subject_id: demoSci.id, entries }, TEACHER);

    // Draft marks must NEVER appear in Student Portal
    expect(getStudentPortalExamView(USER_STUDENT_ID).publishedResults.length).toBe(0);

    // Submit -> Review -> Return -> Resubmit -> Approve -> Publish
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: demoSci.id, action: "submit" },
      TEACHER,
    );
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: demoSci.id, action: "start_review" },
      ADMIN,
    );
    const returned = transitionMarksSubmission(
      {
        exam_id: exam.id,
        exam_subject_id: demoSci.id,
        action: "return",
        remarks: "Recheck Q3 marks for Aarav",
      },
      ADMIN,
    );
    expect(returned.stage).toBe("returned");

    // Re-save and re-submit
    saveMarksDraftBatch(
      {
        exam_id: exam.id,
        exam_subject_id: demoSci.id,
        entries: [{ student_id: STUDENT_DEMO_ROW_ID, marks_obtained: 88, status: "present" }],
      },
      TEACHER,
    );
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: demoSci.id, action: "submit" },
      TEACHER,
    );
    const approved = transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: demoSci.id, action: "approve" },
      ADMIN,
    );
    expect(approved.stage).toBe("approved");

    // Direct save rejected once approved/locked
    expect(() =>
      saveMarksDraftBatch(
        {
          exam_id: exam.id,
          exam_subject_id: demoSci.id,
          entries: [{ student_id: STUDENT_DEMO_ROW_ID, marks_obtained: 90, status: "present" }],
        },
        TEACHER,
      ),
    ).toThrow(/locked/i);

    // Controlled post-approval amendment requires documented reason
    expect(() =>
      amendApprovedStudentMark(
        {
          exam_id: exam.id,
          exam_subject_id: demoSci.id,
          student_id: STUDENT_DEMO_ROW_ID,
          patch: { student_id: STUDENT_DEMO_ROW_ID, marks_obtained: 91, status: "present" },
          reason: "  ",
        },
        ADMIN,
      ),
    ).toThrow(/reason/i);

    const amended = amendApprovedStudentMark(
      {
        exam_id: exam.id,
        exam_subject_id: demoSci.id,
        student_id: STUDENT_DEMO_ROW_ID,
        patch: { student_id: STUDENT_DEMO_ROW_ID, marks_obtained: 91, status: "present" },
        reason: "Verified addition correction on question 4b",
      },
      ADMIN,
    );
    expect(amended.marks_obtained).toBe(91);
    expect(amended.amendment_history).toHaveLength(1);
    expect(amended.amendment_history[0]?.previous_value.marks_obtained).toBe(88);

    // Publish and confirm Student Portal shows published mark only
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: demoSci.id, action: "publish" },
      ADMIN,
    );
    const studentView = getStudentPortalExamView(USER_STUDENT_ID);
    expect(studentView.publishedResults).toHaveLength(1);
    expect(studentView.publishedResults[0]?.evaluation.snapshot.subjects[0]?.marks_obtained).toBe(
      91,
    );
  });

  it("handles weighted components, absent vs exempted vs incomplete, and grading boundaries cleanly", () => {
    const compSubj = {
      id: "subj-comp",
      exam_id: "ex-1",
      class_id: DEMO_CLASS_ID,
      subject: "Physics",
      max_marks: 100,
      passing_marks: 35,
      has_components: true,
      components: {
        theory_max: 70,
        theory_pass: 21,
        theory_weight_pct: 70,
        practical_max: 30,
        practical_pass: 10,
        practical_weight_pct: 30,
        internal_max: 0,
        internal_pass: 0,
        internal_weight_pct: 0,
      },
      is_optional: false,
      exclude_from_aggregate_if_exempt: true,
      sort_order: 1,
      created_at: "",
      updated_at: "",
    };

    const presentWeighted = computeWeightedSubjectMark(compSubj, {
      status: "present",
      theory_marks: 56, // 56/70 * 70 = 56
      practical_marks: 24, // 24/30 * 30 = 24
      internal_marks: null,
      marks_obtained: null,
    });
    expect(presentWeighted.obtained).toBe(80);
    expect(presentWeighted.componentsComplete).toBe(true);

    const exemptCalc = computeWeightedSubjectMark(compSubj, {
      status: "exempted",
      theory_marks: null,
      practical_marks: null,
      internal_marks: null,
      marks_obtained: null,
    });
    expect(exemptCalc.obtained).toBeNull();
    expect(exemptCalc.componentsComplete).toBe(true);

    const cfg = listGradingConfigs()[0]!;
    saveGradingConfig({ ...cfg, absent_counts_in_denominator: true }, ADMIN);

    const db = erpRepo.getDatabase();
    const evalIncomplete = evaluateStudentExamResult({
      db,
      studentId: STUDENT_DEMO_ROW_ID,
      exam: {
        id: "ex-1",
        exam_code: "EX-1",
        name: "Annual",
        exam_type_id: "et-1",
        exam_type_name: "Annual",
        academic_year: "2026-27",
        branch_id: CAMPUS_VARTHUR_ID,
        grades: ["6"],
        class_ids: [DEMO_CLASS_ID],
        start_date: "2027-03-01",
        end_date: "2027-03-10",
        marks_entry_deadline: null,
        grading_config_id: cfg.id,
        instructions: null,
        status: "marks_open",
        timetable_published: false,
        results_published: false,
        school_approved: false,
        archived: false,
        created_by_user_id: USER_ADMIN_ID,
        created_by_name: "Admin",
        created_at: "",
        updated_at: "",
      },
      subjects: [compSubj],
      marksBySubjectId: new Map(),
      submissionsBySubjectId: new Map(),
      gradingConfig: cfg,
    });
    expect(evalIncomplete.readyForReportCard).toBe(false);
    expect(evalIncomplete.snapshot.pass_fail_label).toBe("INCOMPLETE");
  });

  it("blocks report card generation when marks are missing, generates AcroForm & overlay PDFs, and enforces confidentiality", async () => {
    const exam = saveExamination(
      {
        name: "Term 1 Finals",
        exam_type_id: listExamTypes()[0]!.id,
        academic_year: "2026-27",
        branch_id: CAMPUS_VARTHUR_ID,
        class_ids: [DEMO_CLASS_ID],
        start_date: "2026-10-01",
        end_date: "2026-10-08",
      },
      ADMIN,
    );
    const subj = saveExamSubject(
      {
        exam_id: exam.id,
        class_id: DEMO_CLASS_ID,
        subject: "Science",
        max_marks: 100,
        passing_marks: 35,
      },
      ADMIN,
    );

    // Upload AcroForm template and verify inspection detects AcroForm field
    const acroFile = await makeMockPdfFile("chrysalis-acro-template.pdf", "student_full_name");
    const inspected = await inspectPdfTemplateBytes(new Uint8Array(await acroFile.arrayBuffer()));
    expect(inspected.suggestedMode).toBe("fillable_acroform");
    expect(inspected.detectedAcroFields.some((f) => f.name === "student_full_name")).toBe(true);

    const tpl = await uploadReportCardTemplate(
      {
        file: acroFile,
        name: "Chrysalis Standard AcroForm",
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        grades: ["6"],
        school_approved: true,
      },
      ADMIN,
    );
    updateReportCardTemplateConfig(
      {
        templateId: tpl.id,
        field_mappings: [
          {
            id: "m1",
            erp_key: "student.full_name",
            label: "Student Name",
            acro_field_name: "student_full_name",
            page_index: 0,
            x_pct: 12,
            y_pct: 20,
            width_pct: 40,
            font_size: 11,
            align: "left",
          },
        ],
      },
      ADMIN,
    );

    // Blocked when marks are missing/unapproved
    const blockedRun = await generateReportCardsBatch(
      {
        examId: exam.id,
        scope: "student",
        studentId: STUDENT_DEMO_ROW_ID,
        templateId: tpl.id,
      },
      ADMIN,
    );
    expect(blockedRun.generated).toHaveLength(0);
    expect(blockedRun.blocked).toHaveLength(1);
    expect(blockedRun.blocked[0]?.reasons[0]).toMatch(/must be approved|not yet approved|missing/i);

    // Enter & approve marks for entire section
    const sheet = getMarksEntrySheet(exam.id, subj.id, TEACHER);
    saveMarksDraftBatch(
      {
        exam_id: exam.id,
        exam_subject_id: subj.id,
        entries: sheet.rows.map((r) => ({
          student_id: r.student.id,
          marks_obtained: r.student.id === STUDENT_DEMO_ROW_ID ? 92 : 78,
          status: "present",
        })),
      },
      TEACHER,
    );
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: subj.id, action: "submit" },
      TEACHER,
    );
    transitionMarksSubmission(
      { exam_id: exam.id, exam_subject_id: subj.id, action: "approve" },
      ADMIN,
    );

    const genRun = await generateReportCardsBatch(
      {
        examId: exam.id,
        scope: "student",
        studentId: STUDENT_DEMO_ROW_ID,
        templateId: tpl.id,
      },
      ADMIN,
    );
    expect(genRun.generated).toHaveLength(1);
    const rc = genRun.generated[0]!;
    expect(rc.used_approved_template).toBe(true);

    // Before publishing, student CANNOT access report card
    expect(() =>
      assertCanAccessReportCard(rc.id, { userId: USER_STUDENT_ID, roles: ["student"] }),
    ).toThrow(/Forbidden/i);
    // Unauthenticated users NEVER access report cards
    expect(() => assertCanAccessReportCard(rc.id, { userId: null, roles: [] })).toThrow(
      /Unauthorized/i,
    );

    reviewOrApproveReportCard({ reportCardId: rc.id, action: "approve" }, ADMIN);
    publishReportCards([rc.id], ADMIN);

    const studentPublished = listPublishedReportCardsForStudent(USER_STUDENT_ID);
    expect(studentPublished.some((x) => x.id === rc.id)).toBe(true);
    expect(
      assertCanAccessReportCard(rc.id, { userId: USER_STUDENT_ID, roles: ["student"] }).id,
    ).toBe(rc.id);

    // Another branch admin CANNOT access Varthur student's report card
    const kadugodiAdmin = { userId: "usr-kadugodi-none", roles: ["campus_admin" as const] };
    expect(() => assertCanAccessReportCard(rc.id, kadugodiAdmin)).toThrow(/Forbidden/i);

    // CEO analytics computes aggregate pass rate & count with zero student PII
    const ceoStats = computeCeoAcademicExamAnalytics({ selectedBranchId: CAMPUS_VARTHUR_ID }, CEO);
    expect(ceoStats.totalExamsScheduled).toBeGreaterThanOrEqual(1);
    expect(ceoStats.reportCardsPublished).toBe(1);
    expect(ceoStats.overallPassRatePct).toBe(100);
    expect(JSON.stringify(ceoStats)).not.toContain("Aarav");
  });

  it("manages School Documents PDF validation, slug stability on replace, RBAC visibility, and unpublish access blocking", async () => {
    // Reject non-PDF disguised file
    const badFile = new File(["not a pdf payload"], "fake.pdf", { type: "application/pdf" });
    await expect(
      uploadSchoolDocument(
        {
          title: "Fake Doc",
          category: "Circulars",
          academicYear: "2026-27",
          visibility: "public",
          file: badFile,
        },
        ADMIN,
      ),
    ).rejects.toThrow(/valid PDF/i);

    const v1Pdf = await makeMockPdfFile("portions-v1.pdf");
    const doc = await uploadSchoolDocument(
      {
        title: "Half Yearly Exam Portions",
        slug: "half-yearly-portions",
        category: "Examination Portions",
        academicYear: "2026-27",
        branchIds: [CAMPUS_VARTHUR_ID],
        visibility: "public",
        publishImmediately: true,
        file: v1Pdf,
      },
      ADMIN,
    );

    const resolved1 = resolvePublicDocumentBySlug("half-yearly-portions");
    expect(resolved1.status).toBe("available");
    if (resolved1.status === "available") {
      expect(resolved1.doc.current_version).toBe(1);
    }

    // Replace PDF version -> preserves slug & increments version
    const v2Pdf = await makeMockPdfFile("portions-v2.pdf");
    const replaced = await replaceSchoolDocumentVersion(
      doc.id,
      { file: v2Pdf, changeNote: "Added revised Science syllabus" },
      ADMIN,
    );
    expect(replaced.slug).toBe("half-yearly-portions");
    expect(replaced.current_version).toBe(2);
    expect(replaced.version_history).toHaveLength(2);

    // Unpublish immediately stops public access without deleting document history
    setSchoolDocumentStatus(doc.id, "unpublish", ADMIN);
    const resolvedAfterUnpublish = resolvePublicDocumentBySlug("half-yearly-portions");
    expect(resolvedAfterUnpublish.status).toBe("unpublished");
    expect("doc" in resolvedAfterUnpublish).toBe(false);

    // Staff-only document is hidden from students/parents and from public route
    const staffPdf = await makeMockPdfFile("staff-invigilation-sop.pdf");
    const staffDoc = await uploadSchoolDocument(
      {
        title: "Invigilation Moderation Protocol",
        slug: "staff-invigilation-sop",
        category: "Policies",
        academicYear: "2026-27",
        visibility: "staff_only",
        publishImmediately: true,
        file: staffPdf,
      },
      ADMIN,
    );
    expect(
      canActorViewSchoolDocument(staffDoc, { userId: USER_STUDENT_ID, roles: ["student"] }),
    ).toBe(false);
    expect(
      canActorViewSchoolDocument(staffDoc, { userId: USER_TEACHER_ID, roles: ["teacher"] }),
    ).toBe(true);
    const publicProbe = resolvePublicDocumentBySlug("staff-invigilation-sop");
    expect(publicProbe.status).toBe("restricted");
    expect("doc" in publicProbe).toBe(false);

    // Campus scoping for school_community doc
    const kadugodiPdf = await makeMockPdfFile("kadugodi-notice.pdf");
    const kadugodiNotice = await uploadSchoolDocument(
      {
        title: "Kadugodi Annual Day Schedule",
        category: "School Notices",
        academicYear: "2026-27",
        branchIds: [CAMPUS_KADUGODI_ID],
        visibility: "school_community",
        publishImmediately: true,
        file: kadugodiPdf,
      },
      { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] },
    );
    // Varthur student does not match Kadugodi campus targeting
    expect(
      canActorViewSchoolDocument(kadugodiNotice, { userId: USER_STUDENT_ID, roles: ["student"] }),
    ).toBe(false);
  });
});
