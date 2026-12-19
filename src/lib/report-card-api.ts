import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import { fileVault } from "@/lib/storage/file-vault";
import { hasRolePermission } from "@/lib/permissions";
import { isStudentActive } from "@/lib/attendance-reconciliation";
import { evaluateStudentExamResult } from "@/lib/grading-engine";
import { inspectPdfTemplateBytes, renderReportCardPdfBytes } from "@/lib/report-card-pdf";
import type { ExamActorContext } from "@/lib/exam-api";
import type {
  AppRole,
  ExamGradingConfig,
  ExaminationRecord,
  PermissionKey,
  ReportCardFieldMapping,
  ReportCardRecord,
  ReportCardTemplate,
  ReportCardTemplateMode,
  StoredAttachmentMeta,
  StudentRow,
} from "@/lib/storage/types";

export const reportCardQk = {
  templates: (branchId?: string | null) => ["rc", "templates", branchId ?? "all"] as const,
  records: (examId?: string | null, branchId?: string | null) =>
    ["rc", "records", examId ?? "all", branchId ?? "all"] as const,
  studentPublished: (userId?: string | null) => ["rc", "student", userId ?? "anon"] as const,
};

function resolveRcActor(
  actor: ExamActorContext | undefined,
  permission: PermissionKey | PermissionKey[],
  branchId?: string | null,
): { userId: string; actorName: string; roles: AppRole[]; primaryRole: AppRole } {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) throw new Error("Authentication required for report card operations.");
  const db = erpRepo.getDatabase();
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  if (roles.every((r) => r === "student" || r === "parent")) {
    throw new Error("Permission denied: authorized staff required.");
  }
  const ok = Array.isArray(permission)
    ? permission.some((p) => hasRolePermission(roles, p))
    : hasRolePermission(roles, permission);
  if (!ok) throw new Error("Permission denied: missing report card permission.");
  if (branchId && !erpRepo.canAccessBranch(userId, branchId)) {
    throw new Error("Forbidden: campus outside authorized branch scope.");
  }
  const user = db.users.find((u) => u.id === userId);
  const profile = db.tables.profiles.find((p) => p.id === userId);
  return {
    userId,
    actorName: String(
      profile?.full_name || user?.user_metadata?.full_name || user?.email || userId,
    ),
    roles,
    primaryRole: roles[0]!,
  };
}

function buildReportCardFilename(input: {
  academicYear: string;
  gradeLabel: string;
  admissionNo: string;
  examName: string;
  version: number;
}): string {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/[^\w-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
  const suffix = input.version > 1 ? `_v${input.version}` : "";
  return `${clean(input.academicYear)}_Grade-${clean(input.gradeLabel)}_${clean(input.admissionNo)}_${clean(input.examName)}_ReportCard${suffix}.pdf`;
}

/* ---------------- Report Card PDF Template Management ---------------- */

export function listReportCardTemplates(branchId?: string | null): ReportCardTemplate[] {
  const list = erpRepo.getDatabase().tables.report_card_templates ?? [];
  return list
    .filter(
      (t) => !branchId || branchId === "all" || t.branch_id === null || t.branch_id === branchId,
    )
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export async function uploadReportCardTemplate(
  input: {
    file: File;
    name: string;
    description?: string | null;
    branch_id: string | null;
    academic_year: string;
    grades: string[];
    school_approved?: boolean;
    active?: boolean;
    mode_override?: ReportCardTemplateMode;
    field_mappings?: ReportCardFieldMapping[];
  },
  actor?: ExamActorContext,
): Promise<ReportCardTemplate> {
  const resolved = resolveRcActor(actor, "rc_manage_templates", input.branch_id);
  if (!input.name.trim()) throw new Error("Template name is required.");
  if (!input.file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("Report card template must be a valid PDF file (.pdf).");
  }

  const stored = await fileVault.saveFile(input.file, "report-card-templates");
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  const inspected = await inspectPdfTemplateBytes(bytes);

  const mode: ReportCardTemplateMode = input.mode_override ?? inspected.suggestedMode;
  const mappings: ReportCardFieldMapping[] =
    input.field_mappings ??
    (mode === "fillable_acroform"
      ? inspected.detectedAcroFields.slice(0, 12).map((f, idx) => ({
          id: `map-${idx + 1}`,
          erp_key: guessErpKeyFromAcroName(f.name),
          label: f.name,
          acro_field_name: f.name,
          page_index: 0,
          x_pct: 10,
          y_pct: 15 + idx * 5,
          width_pct: 40,
          font_size: 10,
          align: "left" as const,
        }))
      : []);

  const now = new Date().toISOString();
  const template: ReportCardTemplate = {
    id: makeUuid(),
    name: input.name.trim(),
    description: input.description ?? null,
    branch_id: input.branch_id,
    academic_year: input.academic_year.trim(),
    grades: input.grades,
    mode,
    school_approved: Boolean(input.school_approved),
    active: input.active ?? true,
    current_version: 1,
    attachment: stored,
    detected_acro_fields: inspected.detectedAcroFields,
    page_dimensions: inspected.pageDimensions,
    field_mappings: mappings,
    version_history: [
      {
        version: 1,
        attachment: stored,
        mode,
        detected_acro_fields: inspected.detectedAcroFields,
        page_dimensions: inspected.pageDimensions,
        field_mappings: mappings,
        uploaded_by_name: resolved.actorName,
        uploaded_at: now,
        change_note: "Initial school PDF template upload",
      },
    ],
    created_by_name: resolved.actorName,
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.report_card_templates ??= []).unshift(template);
  });

  erpRepo.recordAuditLog({
    branch_id: template.branch_id,
    module: "report_cards",
    entity_type: "report_card_template",
    entity_id: template.id,
    action: "report_card_template_uploaded",
    summary: `Uploaded PDF template "${template.name}" (${template.mode}, ${inspected.pageCount} page(s), ${inspected.detectedAcroFields.length} AcroForm fields).`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return template;
}

export async function replaceReportCardTemplateVersion(
  input: {
    templateId: string;
    file: File;
    changeNote?: string | null;
    school_approved?: boolean;
  },
  actor?: ExamActorContext,
): Promise<ReportCardTemplate> {
  const existing = erpRepo
    .getDatabase()
    .tables.report_card_templates.find((t) => t.id === input.templateId);
  if (!existing) throw new Error("Report card template not found.");
  const resolved = resolveRcActor(actor, "rc_manage_templates", existing.branch_id);

  const stored = await fileVault.saveFile(input.file, "report-card-templates");
  const bytes = new Uint8Array(await input.file.arrayBuffer());
  const inspected = await inspectPdfTemplateBytes(bytes);
  const now = new Date().toISOString();

  let updated!: ReportCardTemplate;
  erpRepo.updateDatabase((db) => {
    const t = db.tables.report_card_templates.find((x) => x.id === input.templateId)!;
    const nextVersion = t.current_version + 1;
    t.current_version = nextVersion;
    t.attachment = stored;
    t.detected_acro_fields = inspected.detectedAcroFields;
    t.page_dimensions = inspected.pageDimensions;
    t.mode = inspected.suggestedMode;
    if (input.school_approved !== undefined) t.school_approved = input.school_approved;
    t.version_history.unshift({
      version: nextVersion,
      attachment: stored,
      mode: t.mode,
      detected_acro_fields: inspected.detectedAcroFields,
      page_dimensions: inspected.pageDimensions,
      field_mappings: [...t.field_mappings],
      uploaded_by_name: resolved.actorName,
      uploaded_at: now,
      change_note: input.changeNote?.trim() || "Template PDF replaced",
    });
    t.updated_at = now;
    updated = { ...t };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    module: "report_cards",
    entity_type: "report_card_template",
    entity_id: updated.id,
    action: "report_card_template_replaced",
    summary: `Replaced template "${updated.name}" to v${updated.current_version}.`,
    reason: input.changeNote ?? null,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return updated;
}

export function updateReportCardTemplateConfig(
  input: {
    templateId: string;
    name?: string;
    description?: string | null;
    grades?: string[];
    mode?: ReportCardTemplateMode;
    active?: boolean;
    school_approved?: boolean;
    field_mappings?: ReportCardFieldMapping[];
  },
  actor?: ExamActorContext,
): ReportCardTemplate {
  const existing = erpRepo
    .getDatabase()
    .tables.report_card_templates.find((t) => t.id === input.templateId);
  if (!existing) throw new Error("Report card template not found.");
  const resolved = resolveRcActor(actor, "rc_manage_templates", existing.branch_id);

  const now = new Date().toISOString();
  let updated!: ReportCardTemplate;
  erpRepo.updateDatabase((db) => {
    const t = db.tables.report_card_templates.find((x) => x.id === input.templateId)!;
    if (input.name !== undefined) t.name = input.name.trim();
    if (input.description !== undefined) t.description = input.description;
    if (input.grades !== undefined) t.grades = input.grades;
    if (input.mode !== undefined) t.mode = input.mode;
    if (input.active !== undefined) t.active = input.active;
    if (input.school_approved !== undefined) t.school_approved = input.school_approved;
    if (input.field_mappings !== undefined) t.field_mappings = input.field_mappings;
    t.updated_at = now;
    updated = { ...t };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    module: "report_cards",
    entity_type: "report_card_template",
    entity_id: updated.id,
    action: "report_card_template_configured",
    summary: `Updated mapping/settings for template "${updated.name}" (${updated.field_mappings.length} mapped fields).`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return updated;
}

function guessErpKeyFromAcroName(fieldName: string): string {
  const n = fieldName.toLowerCase();
  if (n.includes("name") && n.includes("student")) return "student.full_name";
  if (n.includes("student_name") || n === "name") return "student.full_name";
  if (n.includes("admission") || n.includes("adm")) return "student.admission_no";
  if (n.includes("roll")) return "student.roll_no";
  if (n.includes("class") || n.includes("section") || n.includes("grade_sec"))
    return "student.class_section";
  if (n.includes("percent") || n === "pct") return "result.percentage";
  if (n.includes("overall_grade") || n === "grade") return "result.overall_grade";
  if (n.includes("total_obt") || n.includes("obtained")) return "result.total_obtained";
  if (n.includes("total_max") || n.includes("max_marks")) return "result.total_max";
  if (n.includes("attendance")) return "attendance.percentage";
  if (n.includes("teacher") && n.includes("remark")) return "remarks.teacher";
  if (n.includes("principal") && n.includes("remark")) return "remarks.principal";
  if (n.includes("exam")) return "exam.name";
  if (n.includes("year")) return "exam.academic_year";
  return "student.full_name";
}

/* ---------------- Report Card Readiness, Generation & Publishing ---------------- */

export interface StudentReadinessResult {
  student: StudentRow;
  ready: boolean;
  missingItems: string[];
}

export function checkExamReportCardReadiness(
  examId: string,
  studentIds?: string[],
): StudentReadinessResult[] {
  const db = erpRepo.getDatabase();
  const exam = db.tables.examinations.find((e) => e.id === examId);
  if (!exam) throw new Error("Examination not found.");

  const gradingConfig: ExamGradingConfig | null =
    db.tables.exam_grading_configs.find((g) => g.id === exam.grading_config_id) ??
    db.tables.exam_grading_configs[0] ??
    null;

  const targetStudents = db.tables.students.filter((st) => {
    if (!exam.class_ids.includes(st.class_id) || !isStudentActive(st)) return false;
    if (studentIds && studentIds.length > 0 && !studentIds.includes(st.id)) return false;
    return true;
  });

  return targetStudents.map((student) => {
    const classSubjects = db.tables.exam_subjects.filter(
      (s) => s.exam_id === exam.id && s.class_id === student.class_id,
    );
    const marksBySubj = new Map(
      db.tables.exam_student_marks
        .filter((m) => m.exam_id === exam.id && m.student_id === student.id)
        .map((m) => [m.exam_subject_id, m]),
    );
    const subsBySubj = new Map(
      db.tables.exam_marks_submissions
        .filter((sub) => sub.exam_id === exam.id && sub.class_id === student.class_id)
        .map((sub) => [sub.exam_subject_id, sub]),
    );
    const evalRes = evaluateStudentExamResult({
      db,
      studentId: student.id,
      exam,
      subjects: classSubjects,
      marksBySubjectId: marksBySubj,
      submissionsBySubjectId: subsBySubj,
      gradingConfig,
    });
    return {
      student,
      ready: evalRes.readyForReportCard,
      missingItems: evalRes.missingItems,
    };
  });
}

export async function generateReportCardsBatch(
  input: {
    examId: string;
    scope: "student" | "class" | "section";
    studentId?: string;
    classId?: string;
    grade?: string;
    templateId?: string | null;
    principalRemarks?: string;
    teacherRemarksOverride?: string;
  },
  actor?: ExamActorContext,
): Promise<{
  generated: ReportCardRecord[];
  blocked: Array<{ studentName: string; reasons: string[] }>;
}> {
  const db = erpRepo.getDatabase();
  const exam: ExaminationRecord | undefined = db.tables.examinations.find(
    (e) => e.id === input.examId,
  );
  if (!exam) throw new Error("Examination not found.");
  const resolved = resolveRcActor(actor, "rc_generate", exam.branch_id);

  let template: ReportCardTemplate | null = null;
  let templateBytes: Uint8Array | null = null;
  if (input.templateId) {
    template = db.tables.report_card_templates.find((t) => t.id === input.templateId) ?? null;
    if (!template) throw new Error("Selected report card PDF template not found.");
    const blob = await fileVault.getBlob(template.attachment);
    if (!blob) {
      throw new Error(
        "The selected PDF template binary was not found in local IndexedDB storage. Re-upload the template PDF first.",
      );
    }
    templateBytes = new Uint8Array(await blob.arrayBuffer());
  }

  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const campus = db.tables.campuses.find((b) => b.id === exam.branch_id) ?? null;
  const gradingConfig: ExamGradingConfig | null =
    db.tables.exam_grading_configs.find((g) => g.id === exam.grading_config_id) ??
    db.tables.exam_grading_configs[0] ??
    null;

  const targetStudents = db.tables.students.filter((st) => {
    if (!exam.class_ids.includes(st.class_id) || !isStudentActive(st)) return false;
    if (input.scope === "student") return st.id === input.studentId;
    if (input.scope === "section") return st.class_id === input.classId;
    if (input.scope === "class") {
      const cls = classMap.get(st.class_id);
      return input.grade ? cls?.grade === input.grade : true;
    }
    return false;
  });

  if (targetStudents.length === 0) {
    throw new Error("No active students matched the selected generation scope.");
  }

  const generated: ReportCardRecord[] = [];
  const blocked: Array<{ studentName: string; reasons: string[] }> = [];
  const now = new Date().toISOString();

  for (const student of targetStudents) {
    const cls = classMap.get(student.class_id) ?? null;
    const classSubjects = db.tables.exam_subjects.filter(
      (s) => s.exam_id === exam.id && s.class_id === student.class_id,
    );
    const marksBySubj = new Map(
      db.tables.exam_student_marks
        .filter((m) => m.exam_id === exam.id && m.student_id === student.id)
        .map((m) => [m.exam_subject_id, m]),
    );
    const subsBySubj = new Map(
      db.tables.exam_marks_submissions
        .filter((sub) => sub.exam_id === exam.id && sub.class_id === student.class_id)
        .map((sub) => [sub.exam_subject_id, sub]),
    );

    const evalRes = evaluateStudentExamResult({
      db,
      studentId: student.id,
      exam,
      subjects: classSubjects,
      marksBySubjectId: marksBySubj,
      submissionsBySubjectId: subsBySubj,
      gradingConfig,
    });

    if (!evalRes.readyForReportCard) {
      blocked.push({
        studentName: `${student.full_name} (${student.admission_no})`,
        reasons: evalRes.missingItems,
      });
      continue;
    }

    const existingVersions = (db.tables.report_card_records ?? []).filter(
      (r) => r.exam_id === exam.id && r.student_id === student.id,
    );
    const nextVersion = existingVersions.reduce((max, r) => Math.max(max, r.version), 0) + 1;

    const teacherRemarkLines = evalRes.snapshot.subjects
      .map((s) => (s.teacher_remarks ? `${s.subject}: ${s.teacher_remarks}` : ""))
      .filter(Boolean);
    const teacherRemarks =
      input.teacherRemarksOverride?.trim() || teacherRemarkLines.join(" | ") || "";
    const principalRemarks = input.principalRemarks?.trim() || "";

    const reportNo = `RC-${exam.academic_year.slice(0, 4)}-${student.admission_no}-${exam.exam_code.split("-").pop() ?? "EX"}-V${nextVersion}`;
    const filename = buildReportCardFilename({
      academicYear: exam.academic_year,
      gradeLabel: cls ? `${cls.grade}-${cls.section}` : "NA",
      admissionNo: student.admission_no,
      examName: exam.name,
      version: nextVersion,
    });

    const pdfBytes = await renderReportCardPdfBytes({
      student,
      cls,
      campus,
      exam,
      snapshot: evalRes.snapshot,
      reportNo,
      publishedDate: now.slice(0, 10),
      teacherRemarks,
      principalRemarks,
      template,
      templateBytes,
    });

    const pdfFile = new File([new Uint8Array(pdfBytes)], filename, { type: "application/pdf" });
    const attachment: StoredAttachmentMeta = await fileVault.saveFile(pdfFile, "report-cards");

    const record: ReportCardRecord = {
      id: makeUuid(),
      report_no: reportNo,
      exam_id: exam.id,
      exam_name: exam.name,
      grading_config_id: gradingConfig?.id ?? null,
      template_id: template?.id ?? null,
      template_name: template?.name ?? "System Draft Preview (No School Template Attached)",
      template_version: template?.current_version ?? 0,
      used_approved_template: Boolean(template?.school_approved),
      student_id: student.id,
      class_id: student.class_id,
      branch_id: exam.branch_id,
      academic_year: exam.academic_year,
      version: nextVersion,
      status: "generated",
      filename,
      attachment,
      result_snapshot: evalRes.snapshot,
      teacher_remarks: teacherRemarks,
      principal_remarks: principalRemarks,
      superseded_by_id: null,
      parent_portal_ready: true,
      confidentiality_scope: "student_and_authorized_staff_only",
      generated_by_user_id: resolved.userId,
      generated_by_name: resolved.actorName,
      generated_at: now,
      approved_by_user_id: null,
      approved_by_name: null,
      approved_at: null,
      published_by_user_id: null,
      published_by_name: null,
      published_at: null,
      updated_at: now,
    };

    erpRepo.updateDatabase((draft) => {
      const list = (draft.tables.report_card_records ??= []);
      for (const prev of list) {
        if (
          prev.exam_id === exam.id &&
          prev.student_id === student.id &&
          prev.status !== "superseded"
        ) {
          prev.status = "superseded";
          prev.superseded_by_id = record.id;
          prev.updated_at = now;
        }
      }
      list.unshift(record);
    });

    erpRepo.recordAuditLog({
      branch_id: exam.branch_id,
      module: "report_cards",
      entity_type: "report_card",
      entity_id: record.id,
      action: "report_card_generated",
      summary: `Generated ${record.report_no} (v${record.version}) for ${student.full_name} using ${record.template_name}.`,
      actor_user_id: resolved.userId,
      actor_role: resolved.primaryRole,
      actor_name: resolved.actorName,
    });

    generated.push(record);
  }

  return { generated, blocked };
}

export function listReportCardRecords(opts?: {
  examId?: string | null;
  branchId?: string | null;
  studentId?: string | null;
  includeSuperseded?: boolean;
}): ReportCardRecord[] {
  const list = erpRepo.getDatabase().tables.report_card_records ?? [];
  return list
    .filter((r) => {
      if (!opts?.includeSuperseded && r.status === "superseded") return false;
      if (opts?.examId && opts.examId !== "all" && r.exam_id !== opts.examId) return false;
      if (opts?.branchId && opts.branchId !== "all" && r.branch_id !== opts.branchId) return false;
      if (opts?.studentId && r.student_id !== opts.studentId) return false;
      return true;
    })
    .sort((a, b) => b.generated_at.localeCompare(a.generated_at));
}

export function reviewOrApproveReportCard(
  input: {
    reportCardId: string;
    action: "review" | "approve";
    principalRemarks?: string;
  },
  actor?: ExamActorContext,
): ReportCardRecord {
  const target = erpRepo
    .getDatabase()
    .tables.report_card_records.find((r) => r.id === input.reportCardId);
  if (!target) throw new Error("Report card record not found.");
  const resolved = resolveRcActor(actor, "rc_review", target.branch_id);

  if (target.status === "superseded") {
    throw new Error("Superseded report card versions cannot be approved.");
  }

  const now = new Date().toISOString();
  let updated!: ReportCardRecord;
  erpRepo.updateDatabase((db) => {
    const r = db.tables.report_card_records.find((x) => x.id === input.reportCardId)!;
    if (input.principalRemarks !== undefined) {
      r.principal_remarks = input.principalRemarks.trim();
    }
    if (input.action === "review") {
      r.status = "reviewed";
    } else {
      r.status = "approved";
      r.approved_by_user_id = resolved.userId;
      r.approved_by_name = resolved.actorName;
      r.approved_at = now;
    }
    r.updated_at = now;
    updated = { ...r };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    module: "report_cards",
    entity_type: "report_card",
    entity_id: updated.id,
    action: input.action === "approve" ? "report_card_approved" : "report_card_reviewed",
    summary: `Report card ${updated.report_no} marked ${updated.status}.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return updated;
}

export function publishReportCards(
  reportCardIds: string[],
  actor?: ExamActorContext,
): ReportCardRecord[] {
  if (reportCardIds.length === 0) return [];
  const db = erpRepo.getDatabase();
  const now = new Date().toISOString();
  const published: ReportCardRecord[] = [];

  for (const id of reportCardIds) {
    const target = db.tables.report_card_records.find((r) => r.id === id);
    if (!target) continue;
    const resolved = resolveRcActor(actor, "rc_publish", target.branch_id);

    if (target.status === "superseded") {
      throw new Error(`Report card ${target.report_no} is superseded and cannot be published.`);
    }
    if (target.result_snapshot.pass_fail_label === "INCOMPLETE") {
      throw new Error(
        `Cannot publish ${target.report_no}: marks or assessment results are incomplete.`,
      );
    }
    if (
      target.status !== "approved" &&
      target.status !== "reviewed" &&
      target.status !== "generated"
    ) {
      continue;
    }

    let updated!: ReportCardRecord;
    let studentUserId: string | null = null;
    let studentName = "";

    erpRepo.updateDatabase((draft) => {
      const r = draft.tables.report_card_records.find((x) => x.id === id)!;
      if (!r.approved_at) {
        r.approved_by_user_id = resolved.userId;
        r.approved_by_name = resolved.actorName;
        r.approved_at = now;
      }
      r.status = "published";
      r.published_by_user_id = resolved.userId;
      r.published_by_name = resolved.actorName;
      r.published_at = now;
      r.updated_at = now;
      updated = { ...r };

      const st = draft.tables.students.find((s) => s.id === r.student_id);
      studentUserId = st?.user_id ?? null;
      studentName = st?.full_name ?? r.student_id;

      // Sync lightweight summary row for existing Student Academics / CEO summary compatibility
      const existingSummaryIdx = draft.tables.report_cards.findIndex(
        (rc) =>
          rc.student_id === r.student_id &&
          rc.term === r.exam_name &&
          rc.academic_year === r.academic_year,
      );
      const summaryEntry = {
        id:
          existingSummaryIdx >= 0 ? draft.tables.report_cards[existingSummaryIdx]!.id : makeUuid(),
        student_id: r.student_id,
        term: r.exam_name,
        academic_year: r.academic_year,
        file_url: r.attachment.url,
        overall_grade: r.result_snapshot.overall_grade ?? "—",
        percentage: r.result_snapshot.percentage ?? 0,
        published_on: now.slice(0, 10),
        created_at: now,
      };
      if (existingSummaryIdx >= 0) draft.tables.report_cards[existingSummaryIdx] = summaryEntry;
      else draft.tables.report_cards.unshift(summaryEntry);

      draft.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: r.branch_id,
        user_id: studentUserId,
        target_roles: ["student", "parent"],
        category: "report_card",
        title: `Report Card Published: ${r.exam_name}`,
        message: `Your confidential report card (${r.report_no}) is now ready to preview and download in Academics.`,
        link_to: "/academics",
        entity_id: r.id,
        read_by: [],
        created_at: now,
      });
    });

    erpRepo.recordAuditLog({
      branch_id: updated.branch_id,
      module: "report_cards",
      entity_type: "report_card",
      entity_id: updated.id,
      action: "report_card_published",
      summary: `Published confidential report card ${updated.report_no} for ${studentName}.`,
      actor_user_id: resolved.userId,
      actor_role: resolved.primaryRole,
      actor_name: resolved.actorName,
    });

    published.push(updated);
  }

  return published;
}

export function listPublishedReportCardsForStudent(
  userId: string,
  studentId?: string,
): ReportCardRecord[] {
  const roles = erpRepo.getUserRoles(userId);
  let targetStudentId: string | null = null;
  let isParentAccess = false;

  if (studentId) {
    const own = erpRepo.resolveStudentRecordForUser(userId);
    if (own && own.id === studentId) {
      targetStudentId = own.id;
    } else if (roles.includes("parent") || roles.includes("system_admin")) {
      const linked = erpRepo.getLinkedStudentRecordsForParent(userId, "view_report_cards");
      const match = linked.find((s) => s.id === studentId);
      if (match) {
        targetStudentId = match.id;
        isParentAccess = true;
      } else if (roles.includes("system_admin")) {
        targetStudentId = studentId;
      } else {
        throw new Error("Forbidden: missing report card permission for this linked child.");
      }
    } else {
      throw new Error("Forbidden: cannot access another student's report cards.");
    }
  } else {
    const own = erpRepo.resolveStudentRecordForUser(userId);
    if (own) {
      targetStudentId = own.id;
    } else if (roles.includes("parent")) {
      const linked = erpRepo.getLinkedStudentRecordsForParent(userId, "view_report_cards");
      if (linked.length > 0) {
        const allowedSet = new Set(linked.map((s) => s.id));
        return (erpRepo.getDatabase().tables.report_card_records ?? [])
          .filter(
            (r) =>
              allowedSet.has(r.student_id) && r.status === "published" && r.parent_portal_ready,
          )
          .sort((a, b) =>
            (b.published_at ?? b.generated_at).localeCompare(a.published_at ?? a.generated_at),
          );
      }
    }
  }

  if (!targetStudentId) return [];
  return (erpRepo.getDatabase().tables.report_card_records ?? [])
    .filter(
      (r) =>
        r.student_id === targetStudentId &&
        r.status === "published" &&
        (!isParentAccess || r.parent_portal_ready),
    )
    .sort((a, b) =>
      (b.published_at ?? b.generated_at).localeCompare(a.published_at ?? a.generated_at),
    );
}

export function assertCanAccessReportCard(
  reportCardId: string,
  actor?: ExamActorContext,
): ReportCardRecord {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Unauthorized: Report cards are confidential and require sign-in.");
  }
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  const rc = erpRepo.getDatabase().tables.report_card_records.find((r) => r.id === reportCardId);
  if (!rc) throw new Error("Report card record not found.");

  if (roles.some((r) => r === "student" || r === "parent") && !roles.includes("system_admin")) {
    const ownStudent = erpRepo.resolveStudentRecordForUser(userId);
    const parentLinked = roles.includes("parent")
      ? erpRepo.getLinkedStudentRecordsForParent(userId, "view_report_cards")
      : [];
    const allowedBySelf = Boolean(ownStudent && ownStudent.id === rc.student_id);
    const allowedByParent =
      parentLinked.some((s) => s.id === rc.student_id) && rc.parent_portal_ready;
    if ((!allowedBySelf && !allowedByParent) || rc.status !== "published") {
      throw new Error(
        "Forbidden: students and parents may only access their own published report card.",
      );
    }
    return rc;
  }

  if (!erpRepo.canAccessBranch(userId, rc.branch_id)) {
    throw new Error("Forbidden: report card belongs to another campus branch.");
  }
  if (
    !hasRolePermission(roles, "rc_view_history") &&
    !hasRolePermission(roles, "rc_generate") &&
    !hasRolePermission(roles, "rc_review") &&
    !hasRolePermission(roles, "rc_publish") &&
    !hasRolePermission(roles, "view_academic_reports")
  ) {
    throw new Error("Forbidden: insufficient permissions to view confidential report card.");
  }
  return rc;
}

export async function downloadConfidentialReportCard(
  reportCardId: string,
  actor?: ExamActorContext,
): Promise<boolean> {
  const rc = assertCanAccessReportCard(reportCardId, actor);
  const ok = await fileVault.downloadFile({
    ...rc.attachment,
    name: rc.filename || rc.attachment.name,
  });
  return ok;
}
