import { hasRolePermission } from "@/lib/permissions";
import { fileVault } from "@/lib/storage/file-vault";
import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import {
  normalizePersonName,
  normalizePhoneDigits,
  type AdmissionsActorContext,
} from "@/lib/admissions-api";
import type {
  AdmissionApplication,
  AdmissionAssessmentRecord,
  AdmissionCommunicationEvent,
  AdmissionCommunicationLog,
  AdmissionConfig,
  AdmissionDocType,
  AdmissionDocumentRecord,
  AdmissionDocumentRequirement,
  AdmissionFeeConfig,
  AdmissionFeeType,
  AdmissionFollowUpTask,
  AdmissionOfferRecord,
  AdmissionPipelineStage,
  AdmissionSeatCapacity,
  AppRole,
  EnquirySource,
  PermissionKey,
  StudentRow,
} from "@/lib/storage/types";

/* ---------------- Constants & Configurable 17-Stage Pipeline ---------------- */

export const ADMISSION_PIPELINE_STAGES: AdmissionPipelineStage[] = [
  "Enquiry",
  "Application Started",
  "Application Submitted",
  "Documents Pending",
  "Documents Under Verification",
  "Assessment Scheduled",
  "Assessment Completed",
  "Interview",
  "Admission Decision Pending",
  "Offered",
  "Accepted",
  "Fee Payment Pending",
  "Admission Confirmed",
  "Enrolled",
  "Waitlisted",
  "Rejected",
  "Withdrawn",
];

export const DEFAULT_STAGE_TRANSITIONS: Record<AdmissionPipelineStage, AdmissionPipelineStage[]> = {
  Enquiry: ["Application Started", "Application Submitted", "Withdrawn"],
  "Application Started": ["Application Submitted", "Documents Pending", "Withdrawn"],
  "Application Submitted": [
    "Documents Pending",
    "Documents Under Verification",
    "Assessment Scheduled",
    "Interview",
    "Admission Decision Pending",
    "Rejected",
    "Withdrawn",
  ],
  "Documents Pending": ["Documents Under Verification", "Application Submitted", "Withdrawn"],
  "Documents Under Verification": [
    "Documents Pending",
    "Assessment Scheduled",
    "Interview",
    "Admission Decision Pending",
    "Rejected",
    "Withdrawn",
  ],
  "Assessment Scheduled": [
    "Assessment Completed",
    "Interview",
    "Admission Decision Pending",
    "Withdrawn",
  ],
  "Assessment Completed": [
    "Interview",
    "Admission Decision Pending",
    "Waitlisted",
    "Rejected",
    "Withdrawn",
  ],
  Interview: ["Admission Decision Pending", "Offered", "Waitlisted", "Rejected", "Withdrawn"],
  "Admission Decision Pending": ["Offered", "Waitlisted", "Rejected", "Withdrawn"],
  Offered: ["Accepted", "Fee Payment Pending", "Waitlisted", "Rejected", "Withdrawn"],
  Accepted: ["Fee Payment Pending", "Admission Confirmed", "Withdrawn"],
  "Fee Payment Pending": ["Admission Confirmed", "Withdrawn"],
  "Admission Confirmed": ["Enrolled", "Withdrawn"],
  Enrolled: [],
  Waitlisted: ["Offered", "Admission Decision Pending", "Rejected", "Withdrawn"],
  Rejected: ["Admission Decision Pending"],
  Withdrawn: ["Application Started"],
};

const CONFIRMED_OR_ENROLLED = new Set<AdmissionPipelineStage>(["Admission Confirmed", "Enrolled"]);

export function preEnrolmentLedgerStudentKey(applicationId: string): string {
  return `adm-app:${applicationId}`;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function csvSafe(val: unknown): string {
  const s = String(val ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function triggerAdmissionsCsvDownload(filename: string, csv: string): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function triggerOfferDownload(filename: string, content: string): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([content], { type: "text/plain;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------- Actor & Branch Access Guards ---------------- */

function assertAdmActor(opts: {
  actor?: AdmissionsActorContext;
  permissions?: PermissionKey[];
  branchId?: string | null;
}): { userId: string; roles: AppRole[]; actorName: string } {
  const userId =
    opts.actor?.userId !== undefined ? opts.actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for admissions operations.");
  }
  const roles = opts.actor?.roles ?? erpRepo.getUserRoles(userId);
  if (opts.permissions && opts.permissions.length > 0) {
    const allowed = opts.permissions.some((p) => hasRolePermission(roles, p));
    if (!allowed) {
      throw new Error(`Permission denied: requires one of [${opts.permissions.join(", ")}].`);
    }
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(userId) !== null) {
        throw new Error("Forbidden: cross-branch organization-wide access denied.");
      }
    } else if (!erpRepo.canAccessBranch(userId, opts.branchId)) {
      throw new Error("Forbidden: cross-branch admissions access denied.");
    }
  }
  const profile = erpRepo.getProfile(userId);
  const user = erpRepo.getDatabase().users.find((u) => u.id === userId);
  const actorName =
    profile?.full_name ||
    (typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : null) ||
    user?.email ||
    "Staff";
  return { userId, roles, actorName };
}

function resolveBranchScope(userId: string, branchId?: string | null): string[] | null {
  const auth = erpRepo.getAuthorizedBranchIds(userId);
  if (branchId && branchId !== "all") {
    if (auth === null || auth.includes(branchId)) return [branchId];
    return [];
  }
  return auth;
}

function emitAdmissionsNotification(opts: {
  branchId: string;
  title: string;
  message: string;
  entityId: string;
  targetRoles?: AppRole[];
}): void {
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    db.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: opts.branchId,
      user_id: null,
      target_roles: opts.targetRoles ?? [
        "campus_admin",
        "admissions_admin",
        "admissions_staff",
        "system_admin",
      ],
      category: "admissions",
      title: opts.title,
      message: opts.message,
      link_to: "/staff-portal/admissions",
      entity_id: opts.entityId,
      read_by: [],
      created_at: now,
    });
  });
}

/* ---------------- Config & Document Requirements ---------------- */

export function getAdmissionConfig(branchId?: string | null): AdmissionConfig {
  const db = erpRepo.getDatabase();
  const configs = db.tables.admission_configs ?? [];
  if (branchId && branchId !== "all") {
    const branchCfg = configs.find((c) => c.branch_id === branchId);
    if (branchCfg) return branchCfg;
  }
  return (
    configs.find((c) => c.branch_id === null) ?? {
      id: "admcfg-org-default",
      branch_id: null,
      school_approved: false,
      require_assessment_default: false,
      require_interview_default: false,
      enforce_seat_capacity: true,
      allow_online_application_prep: true,
      default_offer_validity_days: 7,
      external_messaging_mode: "prepared_local",
      offer_letter_template:
        "PROVISIONAL ADMISSION OFFER (Draft Template — Pending School Legal Review)\n\nOffer No: {{offer_no}}\nDate: {{offer_date}}\nApplicant: {{student_name}}\nCampus: {{campus_name}}\nAcademic Year: {{academic_year}}\nGrade: {{grade}}\nAcceptance Deadline: {{acceptance_deadline}}",
      online_form_enabled_fields: [
        "student_name",
        "dob",
        "gender",
        "parent_name",
        "parent_phone",
        "parent_email",
        "previous_school",
        "address",
        "emergency_contact",
      ],
      policy_note: "Default unapproved config.",
      updated_at: new Date().toISOString(),
      updated_by: null,
    }
  );
}

export function saveAdmissionConfig(
  input: Partial<Omit<AdmissionConfig, "id" | "updated_at" | "updated_by">> & {
    branch_id: string | null;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionConfig {
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_configure_policies", "manage_permissions"],
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  const base = getAdmissionConfig(input.branch_id);
  const updated: AdmissionConfig = {
    ...base,
    ...input,
    id: input.branch_id === null ? "admcfg-org-default" : `admcfg-branch-${input.branch_id}`,
    branch_id: input.branch_id,
    default_offer_validity_days: Math.max(
      1,
      Number(input.default_offer_validity_days ?? base.default_offer_validity_days) || 7,
    ),
    updated_at: now,
    updated_by: actor.actorName,
  };
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.admission_configs ??= []);
    const idx = list.findIndex((c) => c.branch_id === updated.branch_id);
    if (idx >= 0) list[idx] = updated;
    else list.push(updated);
  });
  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "admission_config",
    entity_id: updated.id,
    action: "admission_config_updated",
    summary: `Updated admissions configuration (school_approved=${updated.school_approved}, enforce_capacity=${updated.enforce_seat_capacity}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return updated;
}

export function listDocumentRequirements(opts?: {
  branchId?: string | null;
  grade?: string | null;
}): AdmissionDocumentRequirement[] {
  const db = erpRepo.getDatabase();
  return (db.tables.admission_document_requirements ?? []).filter((r) => {
    if (!r.active) return false;
    if (opts?.branchId && opts.branchId !== "all" && r.branch_id && r.branch_id !== opts.branchId) {
      return false;
    }
    if (opts?.grade && r.grade && r.grade !== opts.grade) return false;
    return true;
  });
}

export function saveDocumentRequirement(
  input: {
    id?: string;
    branch_id?: string | null;
    academic_year?: string | null;
    grade?: string | null;
    document_type: AdmissionDocType;
    label: string;
    description?: string | null;
    required: boolean;
    active?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionDocumentRequirement {
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_configure_policies", "manage_permissions"],
    branchId: input.branch_id ?? null,
  });
  if (!input.label.trim()) throw new Error("Document requirement label is required.");
  const now = new Date().toISOString();
  let saved!: AdmissionDocumentRequirement;
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.admission_document_requirements ??= []);
    const idx = input.id ? list.findIndex((r) => r.id === input.id) : -1;
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        branch_id: input.branch_id ?? null,
        academic_year: input.academic_year ?? null,
        grade: input.grade?.trim() || null,
        document_type: input.document_type,
        label: input.label.trim(),
        description: input.description?.trim() || null,
        required: input.required,
        active: input.active ?? true,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      saved = {
        id: input.id || makeUuid(),
        branch_id: input.branch_id ?? null,
        academic_year: input.academic_year ?? null,
        grade: input.grade?.trim() || null,
        document_type: input.document_type,
        label: input.label.trim(),
        description: input.description?.trim() || null,
        required: input.required,
        active: input.active ?? true,
        created_at: now,
        updated_at: now,
      };
      list.push(saved);
    }
  });
  return saved;
}

/* ---------------- Pipeline Stage Transition Validation ---------------- */

export function isValidStageTransition(
  fromStage: AdmissionPipelineStage,
  toStage: AdmissionPipelineStage,
): boolean {
  if (fromStage === toStage) return true;
  const db = erpRepo.getDatabase();
  const customCfg = (db.tables.admission_stage_configs ?? []).find(
    (s) => s.active && (s.key === fromStage || s.label === fromStage),
  );
  if (customCfg?.allowed_transitions && customCfg.allowed_transitions.length > 0) {
    return customCfg.allowed_transitions.includes(toStage);
  }
  const allowed = DEFAULT_STAGE_TRANSITIONS[fromStage] ?? [];
  return allowed.includes(toStage);
}

/* ---------------- Prepared Parent / Applicant Communications ---------------- */

export function prepareAdmissionCommunication(
  input: {
    branch_id: string;
    application_id?: string | null;
    enquiry_id?: string | null;
    event_type: AdmissionCommunicationEvent;
    channel?: "in_app" | "email" | "sms" | "whatsapp";
    recipient_name: string;
    recipient_contact: string;
    subject: string;
    body: string;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionCommunicationLog {
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: [
      "admissions_manage_applications",
      "admissions_manage_enquiries",
      "admissions_manage_decisions",
      "admissions_manage_assessments",
      "admissions_convert_students",
      "manage_enquiries",
    ],
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  const channel = input.channel ?? "in_app";
  const log: AdmissionCommunicationLog = {
    id: makeUuid(),
    branch_id: input.branch_id,
    application_id: input.application_id ?? null,
    enquiry_id: input.enquiry_id ?? null,
    event_type: input.event_type,
    channel,
    recipient_name: input.recipient_name.trim(),
    recipient_contact: input.recipient_contact.trim(),
    subject: input.subject.trim(),
    body: input.body.trim(),
    delivery_status: channel === "in_app" ? "in_app_logged" : "prepared_local",
    external_gateway_connected: false,
    prepared_by_name: actor.actorName,
    created_at: now,
  };
  erpRepo.updateDatabase((db) => {
    (db.tables.admission_communications ??= []).unshift(log);
  });
  erpRepo.recordAuditLog({
    branch_id: input.branch_id,
    entity_type: "admission_communication",
    entity_id: log.id,
    action: "communication_prepared",
    summary: `Prepared ${log.channel} communication (${log.event_type}) for ${log.recipient_name} — external gateway pending.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return log;
}

/* ---------------- Applications CRUD & Enquiry -> Application ---------------- */

export function listApplications(opts: {
  branchId?: string | null;
  academicYear?: string;
  grade?: string;
  stage?: string;
  source?: string;
  reviewer?: string;
  search?: string;
  includeArchived?: boolean;
  actor?: AdmissionsActorContext;
}): AdmissionApplication[] {
  const actor = assertAdmActor({
    actor: opts.actor,
    permissions: [
      "admissions_view",
      "admissions_manage_applications",
      "admissions_manage_decisions",
      "admissions_view_reports",
      "manage_enquiries",
    ],
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const q = opts.search?.trim().toLowerCase() ?? "";
  return (erpRepo.getDatabase().tables.admission_applications ?? [])
    .filter((a) => {
      if (scope !== null && !scope.includes(a.branch_id)) return false;
      if (!opts.includeArchived && a.archived) return false;
      if (
        opts.academicYear &&
        opts.academicYear !== "all" &&
        a.academic_year !== opts.academicYear
      ) {
        return false;
      }
      if (opts.grade && opts.grade !== "all" && a.applying_grade !== opts.grade) return false;
      if (opts.stage && opts.stage !== "all" && a.stage !== opts.stage) return false;
      if (opts.source && opts.source !== "all" && a.enquiry_source !== opts.source) return false;
      if (opts.reviewer && opts.reviewer !== "all" && a.assigned_reviewer_name !== opts.reviewer) {
        return false;
      }
      if (q) {
        const hay =
          `${a.application_no} ${a.student_name} ${a.parent_name} ${a.parent_phone} ${a.parent_email} ${a.applying_grade} ${a.stage} ${a.previous_school ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export function saveApplication(
  input: {
    id?: string;
    source_enquiry_id?: string | null;
    enquiry_source?: EnquirySource;
    submission_channel?: "manual" | "online_prep";
    branch_id: string;
    academic_year: string;
    applying_grade: string;
    student_name: string;
    dob?: string | null;
    gender?: string | null;
    parent_name: string;
    parent_relation?: string | null;
    parent_phone: string;
    parent_email?: string;
    secondary_guardian_name?: string | null;
    secondary_guardian_phone?: string | null;
    emergency_contact_name?: string | null;
    emergency_contact_phone?: string | null;
    address?: string | null;
    previous_school?: string | null;
    previous_grade?: string | null;
    academic_history?: string | null;
    stage?: AdmissionPipelineStage;
    assigned_reviewer_id?: string | null;
    assigned_reviewer_name?: string | null;
    internal_remarks?: string | null;
    allowDuplicate?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionApplication {
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_applications", "manage_enquiries"],
    branchId: input.branch_id,
  });
  if (!input.student_name.trim()) throw new Error("Applicant student name is required.");
  if (!input.parent_name.trim()) throw new Error("Parent/guardian name is required.");
  if (!input.parent_phone.trim()) throw new Error("Parent/guardian phone number is required.");
  if (!input.applying_grade.trim()) throw new Error("Applying grade is required.");

  const dbSnap = erpRepo.getDatabase();
  if (!input.id && !input.allowDuplicate) {
    const normName = normalizePersonName(input.student_name);
    const normPhone = normalizePhoneDigits(input.parent_phone);
    const dup = (dbSnap.tables.admission_applications ?? []).find(
      (a) =>
        !a.archived &&
        a.branch_id === input.branch_id &&
        a.academic_year === input.academic_year &&
        normalizePersonName(a.student_name) === normName &&
        normPhone.length >= 8 &&
        normalizePhoneDigits(a.parent_phone) === normPhone,
    );
    if (dup) {
      throw new Error(
        `Duplicate application detected (${dup.application_no} for ${dup.student_name}).`,
      );
    }
  }

  const now = new Date().toISOString();
  const isEdit = Boolean(input.id);
  let saved!: AdmissionApplication;

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.admission_applications ??= []);
    const idx = input.id ? list.findIndex((a) => a.id === input.id) : -1;
    if (idx >= 0) {
      const existing = list[idx]!;
      if (!erpRepo.canAccessBranch(actor.userId, existing.branch_id)) {
        throw new Error("Cross-branch application modification denied.");
      }
      saved = {
        ...existing,
        student_name: input.student_name.trim(),
        dob: input.dob ?? existing.dob,
        gender: input.gender ?? existing.gender,
        parent_name: input.parent_name.trim(),
        parent_relation: input.parent_relation ?? existing.parent_relation,
        parent_phone: input.parent_phone.trim(),
        parent_email: (input.parent_email ?? existing.parent_email).trim(),
        secondary_guardian_name: input.secondary_guardian_name ?? existing.secondary_guardian_name,
        secondary_guardian_phone:
          input.secondary_guardian_phone ?? existing.secondary_guardian_phone,
        emergency_contact_name: input.emergency_contact_name ?? existing.emergency_contact_name,
        emergency_contact_phone: input.emergency_contact_phone ?? existing.emergency_contact_phone,
        address: input.address ?? existing.address,
        previous_school: input.previous_school ?? existing.previous_school,
        previous_grade: input.previous_grade ?? existing.previous_grade,
        academic_history: input.academic_history ?? existing.academic_history,
        applying_grade: input.applying_grade.trim(),
        academic_year: input.academic_year.trim(),
        assigned_reviewer_id:
          input.assigned_reviewer_id !== undefined
            ? input.assigned_reviewer_id
            : existing.assigned_reviewer_id,
        assigned_reviewer_name:
          input.assigned_reviewer_name !== undefined
            ? input.assigned_reviewer_name
            : existing.assigned_reviewer_name,
        internal_remarks:
          input.internal_remarks !== undefined ? input.internal_remarks : existing.internal_remarks,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      const existingNos = new Set(list.map((a) => a.application_no));
      let seq = list.length + 101;
      let appNo = `APP-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
      while (existingNos.has(appNo)) {
        appNo = `APP-${new Date().getFullYear()}-${String(++seq).padStart(4, "0")}`;
      }
      const initialStage: AdmissionPipelineStage = input.stage ?? "Application Submitted";
      saved = {
        id: makeUuid(),
        application_no: appNo,
        source_enquiry_id: input.source_enquiry_id ?? null,
        enquiry_source:
          input.enquiry_source ??
          (input.submission_channel === "online_prep" ? "Website" : "Walk-in"),
        submission_channel: input.submission_channel ?? "manual",
        branch_id: input.branch_id,
        academic_year: input.academic_year || db.organisation.academic_year || "2026-27",
        applying_grade: input.applying_grade.trim(),
        student_name: input.student_name.trim(),
        dob: input.dob || null,
        gender: input.gender || null,
        parent_name: input.parent_name.trim(),
        parent_relation: input.parent_relation?.trim() || "Parent",
        parent_phone: input.parent_phone.trim(),
        parent_email: (input.parent_email ?? "").trim(),
        secondary_guardian_name: input.secondary_guardian_name?.trim() || null,
        secondary_guardian_phone: input.secondary_guardian_phone?.trim() || null,
        emergency_contact_name: input.emergency_contact_name?.trim() || null,
        emergency_contact_phone: input.emergency_contact_phone?.trim() || null,
        address: input.address?.trim() || null,
        previous_school: input.previous_school?.trim() || null,
        previous_grade: input.previous_grade?.trim() || null,
        academic_history: input.academic_history?.trim() || null,
        stage: initialStage,
        status_history: [
          {
            from_stage: null,
            to_stage: initialStage,
            changed_at: now,
            changed_by_user_id: actor.userId,
            changed_by_name: actor.actorName,
            note: `Application created (${input.submission_channel ?? "manual"}).`,
          },
        ],
        assigned_reviewer_id: input.assigned_reviewer_id ?? actor.userId,
        assigned_reviewer_name: input.assigned_reviewer_name ?? actor.actorName,
        internal_remarks: input.internal_remarks?.trim() || null,
        decision_date: null,
        rejection_reason: null,
        withdrawal_reason: null,
        approved_by_user_id: null,
        approved_by_name: null,
        converted_student_id: null,
        converted_at: null,
        converted_by_user_id: null,
        converted_by_name: null,
        linked_existing_student_id: null,
        fee_obligation_ids: [],
        submitted_at: initialStage === "Application Started" ? null : now,
        archived: false,
        created_at: now,
        updated_at: now,
      };
      list.unshift(saved);
    }
  });

  if (!isEdit) {
    emitAdmissionsNotification({
      branchId: saved.branch_id,
      title: `New Application: ${saved.student_name}`,
      message: `${saved.application_no} · Grade ${saved.applying_grade} (${saved.academic_year})`,
      entityId: saved.id,
    });
    if (saved.stage === "Application Submitted") {
      prepareAdmissionCommunication(
        {
          branch_id: saved.branch_id,
          application_id: saved.id,
          enquiry_id: saved.source_enquiry_id,
          event_type: "application_submitted",
          channel: saved.parent_email ? "email" : "in_app",
          recipient_name: saved.parent_name,
          recipient_contact: saved.parent_email || saved.parent_phone,
          subject: `Application Received — ${saved.application_no}`,
          body: `Prepared notice: Application ${saved.application_no} for ${saved.student_name} (Grade ${saved.applying_grade}) has been recorded.`,
        },
        actorCtx,
      );
    }
  }

  erpRepo.recordAuditLog({
    branch_id: saved.branch_id,
    entity_type: "admission_application",
    entity_id: saved.id,
    action: isEdit ? "application_updated" : "application_created",
    summary: `${isEdit ? "Updated" : "Created"} application ${saved.application_no} (${saved.student_name}, ${saved.applying_grade})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return saved;
}

export function convertEnquiryToApplication(
  enquiryId: string,
  actorCtx?: AdmissionsActorContext,
): AdmissionApplication {
  const db = erpRepo.getDatabase();
  const enq = db.tables.enquiries.find((e) => e.id === enquiryId);
  if (!enq) throw new Error("Enquiry not found.");

  const existing = (db.tables.admission_applications ?? []).find(
    (a) => a.source_enquiry_id === enquiryId && !a.archived,
  );
  if (existing) {
    throw new Error(
      `Enquiry ${enq.enquiry_no} is already linked to application ${existing.application_no}.`,
    );
  }

  const app = saveApplication(
    {
      source_enquiry_id: enq.id,
      enquiry_source: enq.source,
      submission_channel: "manual",
      branch_id: enq.branch_id,
      academic_year: enq.academic_year,
      applying_grade: enq.applying_grade,
      student_name: enq.student_name,
      parent_name: enq.parent_name,
      parent_phone: enq.parent_phone,
      parent_email: enq.parent_email,
      previous_school: enq.previous_school ?? null,
      stage: "Application Started",
      internal_remarks: enq.notes
        ? `From enquiry ${enq.enquiry_no}: ${enq.notes}`
        : `Converted from enquiry ${enq.enquiry_no}`,
      allowDuplicate: true,
    },
    actorCtx,
  );

  erpRepo.updateDatabase((draft) => {
    const targetEnq = draft.tables.enquiries.find((e) => e.id === enquiryId);
    if (targetEnq) {
      targetEnq.status = "Application Started";
      targetEnq.updated_at = new Date().toISOString();
    }
    (draft.tables.admission_interactions ??= []).unshift({
      id: makeUuid(),
      enquiry_id: enquiryId,
      branch_id: enq.branch_id,
      interaction_type: "stage_change",
      summary: `Converted enquiry ${enq.enquiry_no} to application ${app.application_no}.`,
      from_status: enq.status,
      to_status: "Application Started",
      actor_user_id: actorCtx?.userId ?? erpRepo.getCurrentUser()?.id ?? null,
      actor_name: app.assigned_reviewer_name || "Staff",
      created_at: new Date().toISOString(),
    });
  });

  return app;
}

export function transitionApplicationStage(
  input: {
    applicationId: string;
    toStage: AdmissionPipelineStage;
    note?: string;
    rejectionReason?: string;
    withdrawalReason?: string;
    overrideTransition?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionApplication {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.admission_applications ?? []).find(
    (a) => a.id === input.applicationId,
  );
  if (!existing) throw new Error("Application not found.");

  const decisionStages = new Set<AdmissionPipelineStage>([
    "Offered",
    "Accepted",
    "Admission Confirmed",
    "Waitlisted",
    "Rejected",
  ]);
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: decisionStages.has(input.toStage)
      ? ["admissions_manage_decisions", "admissions_manage_applications"]
      : ["admissions_manage_applications", "manage_enquiries"],
    branchId: existing.branch_id,
  });

  if (!input.overrideTransition && !isValidStageTransition(existing.stage, input.toStage)) {
    throw new Error(
      `Invalid stage transition: cannot move from "${existing.stage}" directly to "${input.toStage}".`,
    );
  }

  // Enforce seat capacity on Admission Confirmed when enabled
  if (input.toStage === "Admission Confirmed") {
    const cfg = getAdmissionConfig(existing.branch_id);
    if (cfg.enforce_seat_capacity) {
      const cap = computeSeatAvailability({
        branchId: existing.branch_id,
        academicYear: existing.academic_year,
      }).find((c) => c.grade === existing.applying_grade);
      if (cap && cap.schoolApproved && cap.availableSeats <= 0) {
        throw new Error(
          `Seat capacity reached for ${existing.applying_grade} (${cap.confirmedOrEnrolled}/${cap.approvedCapacity}). Move applicant to Waitlisted or increase approved capacity.`,
        );
      }
    }
  }

  const now = new Date().toISOString();
  let updated!: AdmissionApplication;
  erpRepo.updateDatabase((db) => {
    const app = db.tables.admission_applications.find((a) => a.id === input.applicationId);
    if (!app) throw new Error("Application not found.");
    const fromStage = app.stage;
    app.stage = input.toStage;
    app.status_history = [
      ...(app.status_history ?? []),
      {
        from_stage: fromStage,
        to_stage: input.toStage,
        changed_at: now,
        changed_by_user_id: actor.userId,
        changed_by_name: actor.actorName,
        note:
          input.note?.trim() ||
          input.rejectionReason?.trim() ||
          input.withdrawalReason?.trim() ||
          null,
      },
    ];
    if (input.toStage === "Application Submitted" && !app.submitted_at) app.submitted_at = now;
    if (input.toStage === "Rejected") {
      app.rejection_reason = input.rejectionReason?.trim() || input.note?.trim() || "Rejected";
      app.decision_date = todayIso();
      app.approved_by_user_id = actor.userId;
      app.approved_by_name = actor.actorName;
    }
    if (input.toStage === "Withdrawn") {
      app.withdrawal_reason = input.withdrawalReason?.trim() || input.note?.trim() || "Withdrawn";
    }
    if (input.toStage === "Offered" || input.toStage === "Admission Confirmed") {
      app.decision_date = todayIso();
      app.approved_by_user_id = actor.userId;
      app.approved_by_name = actor.actorName;
    }
    app.updated_at = now;
    updated = { ...app };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "admission_application",
    entity_id: updated.id,
    action: "application_stage_changed",
    summary: `${updated.application_no}: ${existing.stage} → ${input.toStage}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
    reason: input.rejectionReason || input.withdrawalReason || input.note || null,
  });

  return updated;
}

export function addApplicationTask(
  input: {
    application_id: string;
    title: string;
    owner_name?: string;
    due_date: string;
    notes?: string;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionFollowUpTask {
  const app = erpRepo
    .getDatabase()
    .tables.admission_applications.find((a) => a.id === input.application_id);
  if (!app) throw new Error("Application not found.");
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_applications", "manage_enquiries"],
    branchId: app.branch_id,
  });
  if (!input.title.trim()) throw new Error("Task title is required.");
  const task: AdmissionFollowUpTask = {
    id: makeUuid(),
    application_id: app.id,
    branch_id: app.branch_id,
    title: input.title.trim(),
    owner_name: input.owner_name?.trim() || actor.actorName,
    due_date: input.due_date || todayIso(),
    status: "open",
    completed_at: null,
    notes: input.notes?.trim() || null,
    created_at: new Date().toISOString(),
  };
  erpRepo.updateDatabase((db) => {
    (db.tables.admission_follow_up_tasks ??= []).unshift(task);
  });
  return task;
}

export function completeApplicationTask(
  taskId: string,
  actorCtx?: AdmissionsActorContext,
): AdmissionFollowUpTask {
  const snap = erpRepo.getDatabase().tables.admission_follow_up_tasks.find((t) => t.id === taskId);
  if (!snap) throw new Error("Task not found.");
  assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_applications", "manage_enquiries"],
    branchId: snap.branch_id,
  });
  let updated!: AdmissionFollowUpTask;
  erpRepo.updateDatabase((db) => {
    const t = db.tables.admission_follow_up_tasks.find((x) => x.id === taskId);
    if (!t) throw new Error("Task not found.");
    t.status = "completed";
    t.completed_at = new Date().toISOString();
    updated = { ...t };
  });
  return updated;
}

/* ---------------- IndexedDB File Vault Document Management ---------------- */

export async function uploadApplicationDocument(
  input: {
    applicationId: string;
    requirementId?: string | null;
    documentType: AdmissionDocType;
    label: string;
    file: File;
    replaceDocumentId?: string | null;
  },
  actorCtx?: AdmissionsActorContext,
): Promise<AdmissionDocumentRecord> {
  const app = erpRepo
    .getDatabase()
    .tables.admission_applications.find((a) => a.id === input.applicationId);
  if (!app) throw new Error("Application not found.");
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_verify_documents", "admissions_manage_applications"],
    branchId: app.branch_id,
  });

  const savedAttachment = await fileVault.saveFile(input.file, "admissions");
  const now = new Date().toISOString();
  let version = 1;
  let record!: AdmissionDocumentRecord;

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.admission_documents ??= []);
    if (input.replaceDocumentId) {
      const prev = list.find((d) => d.id === input.replaceDocumentId);
      if (prev) {
        prev.verification_status = "replaced";
        version = prev.version + 1;
      }
    }
    record = {
      id: makeUuid(),
      application_id: app.id,
      branch_id: app.branch_id,
      requirement_id: input.requirementId ?? null,
      document_type: input.documentType,
      label: input.label.trim() || input.file.name,
      attachment: savedAttachment,
      verification_status: "pending",
      rejection_reason: null,
      verified_by_user_id: null,
      verified_by_name: null,
      verified_at: null,
      version,
      previous_document_id: input.replaceDocumentId ?? null,
      transferred_to_student_id: null,
      transferred_at: null,
      uploaded_by_name: actor.actorName,
      uploaded_at: now,
    };
    list.unshift(record);
  });

  erpRepo.recordAuditLog({
    branch_id: app.branch_id,
    entity_type: "admission_document",
    entity_id: record.id,
    action: input.replaceDocumentId ? "admission_document_replaced" : "admission_document_uploaded",
    summary: `Uploaded ${record.label} (v${record.version}) for ${app.application_no}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return record;
}

export function verifyOrRejectDocument(
  input: {
    documentId: string;
    decision: "verified" | "rejected";
    rejectionReason?: string;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionDocumentRecord {
  const snap = erpRepo
    .getDatabase()
    .tables.admission_documents.find((d) => d.id === input.documentId);
  if (!snap) throw new Error("Document record not found.");
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_verify_documents"],
    branchId: snap.branch_id,
  });
  if (input.decision === "rejected" && !input.rejectionReason?.trim()) {
    throw new Error("A rejection reason is required when rejecting a document.");
  }
  const now = new Date().toISOString();
  let updated!: AdmissionDocumentRecord;
  erpRepo.updateDatabase((db) => {
    const doc = db.tables.admission_documents.find((d) => d.id === input.documentId);
    if (!doc) throw new Error("Document record not found.");
    doc.verification_status = input.decision;
    doc.rejection_reason = input.decision === "rejected" ? input.rejectionReason!.trim() : null;
    doc.verified_by_user_id = actor.userId;
    doc.verified_by_name = actor.actorName;
    doc.verified_at = now;
    updated = { ...doc };
  });
  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "admission_document",
    entity_id: updated.id,
    action: `admission_document_${input.decision}`,
    summary: `${input.decision.toUpperCase()} document "${updated.label}".`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
    reason: updated.rejection_reason,
  });
  return updated;
}

export function getMissingDocumentAlerts(opts?: {
  branchId?: string | null;
  applicationId?: string;
}): Array<{
  applicationId: string;
  applicationNo: string;
  studentName: string;
  grade: string;
  branchId: string;
  missingLabels: string[];
}> {
  const db = erpRepo.getDatabase();
  const apps = (db.tables.admission_applications ?? []).filter((a) => {
    if (a.archived || a.stage === "Rejected" || a.stage === "Withdrawn" || a.stage === "Enrolled") {
      return false;
    }
    if (opts?.applicationId && a.id !== opts.applicationId) return false;
    if (opts?.branchId && opts.branchId !== "all" && a.branch_id !== opts.branchId) return false;
    return true;
  });

  const alerts: Array<{
    applicationId: string;
    applicationNo: string;
    studentName: string;
    grade: string;
    branchId: string;
    missingLabels: string[];
  }> = [];

  for (const app of apps) {
    const reqs = (db.tables.admission_document_requirements ?? []).filter(
      (r) =>
        r.active &&
        r.required &&
        (!r.branch_id || r.branch_id === app.branch_id) &&
        (!r.grade || r.grade === app.applying_grade),
    );
    if (reqs.length === 0) continue;
    const docs = (db.tables.admission_documents ?? []).filter(
      (d) =>
        d.application_id === app.id &&
        d.verification_status !== "rejected" &&
        d.verification_status !== "replaced",
    );
    const missing = reqs.filter(
      (r) => !docs.some((d) => d.requirement_id === r.id || d.document_type === r.document_type),
    );
    if (missing.length > 0) {
      alerts.push({
        applicationId: app.id,
        applicationNo: app.application_no,
        studentName: app.student_name,
        grade: app.applying_grade,
        branchId: app.branch_id,
        missingLabels: missing.map((m) => m.label),
      });
    }
  }
  return alerts;
}

/* ---------------- Assessments & Interviews (Separate from Academic Exams) ---------------- */

export function scheduleAssessmentOrInterview(
  input: {
    application_id: string;
    kind: "assessment" | "interview";
    assessment_type: string;
    scheduled_date: string;
    scheduled_time: string;
    evaluator_employee_id?: string | null;
    evaluator_name: string;
    remarks?: string | null;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionAssessmentRecord {
  const app = erpRepo
    .getDatabase()
    .tables.admission_applications.find((a) => a.id === input.application_id);
  if (!app) throw new Error("Application not found.");
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_assessments"],
    branchId: app.branch_id,
  });
  if (!input.assessment_type.trim()) throw new Error("Assessment/interview type is required.");
  if (!input.scheduled_date) throw new Error("Scheduled date is required.");

  const now = new Date().toISOString();
  const rec: AdmissionAssessmentRecord = {
    id: makeUuid(),
    application_id: app.id,
    branch_id: app.branch_id,
    academic_year: app.academic_year,
    grade: app.applying_grade,
    kind: input.kind,
    assessment_type: input.assessment_type.trim(),
    scheduled_date: input.scheduled_date,
    scheduled_time: input.scheduled_time || "10:00",
    evaluator_employee_id: input.evaluator_employee_id ?? null,
    evaluator_name: input.evaluator_name.trim() || actor.actorName,
    status: "scheduled",
    outcome: "pending",
    remarks: input.remarks?.trim() || null,
    reschedule_history: [],
    created_at: now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    (db.tables.admission_assessments ??= []).unshift(rec);
  });
  erpRepo.recordAuditLog({
    branch_id: app.branch_id,
    entity_type: "admission_assessment",
    entity_id: rec.id,
    action: `admission_${rec.kind}_scheduled`,
    summary: `Scheduled ${rec.kind} (${rec.assessment_type}) for ${app.application_no} on ${rec.scheduled_date} ${rec.scheduled_time}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return rec;
}

export function rescheduleAssessment(
  input: {
    assessmentId: string;
    newDate: string;
    newTime: string;
    reason?: string;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionAssessmentRecord {
  const snap = erpRepo
    .getDatabase()
    .tables.admission_assessments.find((a) => a.id === input.assessmentId);
  if (!snap) throw new Error("Assessment/interview not found.");
  assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_assessments"],
    branchId: snap.branch_id,
  });
  const now = new Date().toISOString();
  let updated!: AdmissionAssessmentRecord;
  erpRepo.updateDatabase((db) => {
    const rec = db.tables.admission_assessments.find((a) => a.id === input.assessmentId);
    if (!rec) throw new Error("Assessment/interview not found.");
    rec.reschedule_history.push({
      from_date: rec.scheduled_date,
      from_time: rec.scheduled_time,
      to_date: input.newDate,
      to_time: input.newTime,
      reason: input.reason?.trim() || null,
      changed_at: now,
    });
    rec.scheduled_date = input.newDate;
    rec.scheduled_time = input.newTime;
    rec.status = "rescheduled";
    rec.updated_at = now;
    updated = { ...rec };
  });
  return updated;
}

export function cancelAssessment(
  assessmentId: string,
  reason: string,
  actorCtx?: AdmissionsActorContext,
): AdmissionAssessmentRecord {
  const snap = erpRepo
    .getDatabase()
    .tables.admission_assessments.find((a) => a.id === assessmentId);
  if (!snap) throw new Error("Assessment/interview not found.");
  assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_assessments"],
    branchId: snap.branch_id,
  });
  let updated!: AdmissionAssessmentRecord;
  erpRepo.updateDatabase((db) => {
    const rec = db.tables.admission_assessments.find((a) => a.id === assessmentId);
    if (!rec) throw new Error("Assessment/interview not found.");
    rec.status = "cancelled";
    rec.remarks = reason.trim() || rec.remarks;
    rec.updated_at = new Date().toISOString();
    updated = { ...rec };
  });
  return updated;
}

export function recordAssessmentOutcome(
  input: {
    assessmentId: string;
    outcome: "recommended" | "hold" | "not_recommended";
    remarks?: string;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionAssessmentRecord {
  const snap = erpRepo
    .getDatabase()
    .tables.admission_assessments.find((a) => a.id === input.assessmentId);
  if (!snap) throw new Error("Assessment/interview not found.");
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_assessments"],
    branchId: snap.branch_id,
  });
  let updated!: AdmissionAssessmentRecord;
  erpRepo.updateDatabase((db) => {
    const rec = db.tables.admission_assessments.find((a) => a.id === input.assessmentId);
    if (!rec) throw new Error("Assessment/interview not found.");
    rec.status = "completed";
    rec.outcome = input.outcome;
    rec.remarks = input.remarks?.trim() || rec.remarks;
    rec.updated_at = new Date().toISOString();
    updated = { ...rec };
  });
  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "admission_assessment",
    entity_id: updated.id,
    action: `admission_${updated.kind}_completed`,
    summary: `Recorded ${updated.kind} outcome: ${input.outcome}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return updated;
}

/* ---------------- Seat Capacity Management ---------------- */

export function saveSeatCapacity(
  input: {
    branch_id: string;
    academic_year: string;
    grade: string;
    approved_capacity: number;
    school_approved: boolean;
    notes?: string | null;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionSeatCapacity {
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_capacity"],
    branchId: input.branch_id,
  });
  if (!input.grade.trim()) throw new Error("Grade is required.");
  if (!Number.isFinite(input.approved_capacity) || input.approved_capacity < 0) {
    throw new Error("Approved capacity must be a non-negative number.");
  }
  const now = new Date().toISOString();
  let saved!: AdmissionSeatCapacity;
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.admission_seat_capacities ??= []);
    const idx = list.findIndex(
      (c) =>
        c.branch_id === input.branch_id &&
        c.academic_year === input.academic_year &&
        c.grade.toLowerCase() === input.grade.trim().toLowerCase(),
    );
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        approved_capacity: Math.floor(input.approved_capacity),
        school_approved: input.school_approved,
        notes: input.notes?.trim() || null,
        updated_at: now,
        updated_by: actor.actorName,
      };
      list[idx] = saved;
    } else {
      saved = {
        id: makeUuid(),
        branch_id: input.branch_id,
        academic_year: input.academic_year,
        grade: input.grade.trim(),
        approved_capacity: Math.floor(input.approved_capacity),
        school_approved: input.school_approved,
        notes: input.notes?.trim() || null,
        updated_at: now,
        updated_by: actor.actorName,
      };
      list.push(saved);
    }
  });
  erpRepo.recordAuditLog({
    branch_id: saved.branch_id,
    entity_type: "admission_capacity",
    entity_id: saved.id,
    action: "seat_capacity_saved",
    summary: `Set ${saved.grade} (${saved.academic_year}) capacity to ${saved.approved_capacity} (approved=${saved.school_approved}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return saved;
}

export interface SeatAvailabilityRow {
  branchId: string;
  branchName: string;
  academicYear: string;
  grade: string;
  approvedCapacity: number;
  schoolApproved: boolean;
  existingEnrolled: number;
  confirmedAdmissions: number; // not yet converted to student
  confirmedOrEnrolled: number;
  pendingApplications: number; // never consume confirmed seats
  waitlistedCount: number;
  availableSeats: number;
}

export function computeSeatAvailability(opts?: {
  branchId?: string | null;
  academicYear?: string;
}): SeatAvailabilityRow[] {
  const db = erpRepo.getDatabase();
  const branchName = new Map(db.tables.campuses.map((c) => [c.id, c.name]));
  const yearFilter = opts?.academicYear && opts.academicYear !== "all" ? opts.academicYear : null;
  const branchFilter = opts?.branchId && opts.branchId !== "all" ? opts.branchId : null;

  const caps = (db.tables.admission_seat_capacities ?? []).filter((c) => {
    if (branchFilter && c.branch_id !== branchFilter) return false;
    if (yearFilter && c.academic_year !== yearFilter) return false;
    return true;
  });

  // Also include grades that have applications even if no capacity record yet
  const keys = new Map<
    string,
    { branchId: string; academicYear: string; grade: string; cap?: AdmissionSeatCapacity }
  >();
  for (const c of caps) {
    keys.set(`${c.branch_id}::${c.academic_year}::${c.grade}`, {
      branchId: c.branch_id,
      academicYear: c.academic_year,
      grade: c.grade,
      cap: c,
    });
  }
  for (const a of db.tables.admission_applications ?? []) {
    if (a.archived) continue;
    if (branchFilter && a.branch_id !== branchFilter) continue;
    if (yearFilter && a.academic_year !== yearFilter) continue;
    const k = `${a.branch_id}::${a.academic_year}::${a.applying_grade}`;
    if (!keys.has(k)) {
      keys.set(k, {
        branchId: a.branch_id,
        academicYear: a.academic_year,
        grade: a.applying_grade,
      });
    }
  }

  return Array.from(keys.values()).map(({ branchId, academicYear, grade, cap }) => {
    const classIds = new Set(
      db.tables.classes
        .filter((cls) => cls.campus_id === branchId && String(cls.grade) === grade)
        .map((cls) => cls.id),
    );
    const existingEnrolled = db.tables.students.filter(
      (s) =>
        s.status !== "withdrawn" &&
        s.status !== "alumni" &&
        classIds.has(s.class_id) &&
        (!yearFilter || !s.academic_year || s.academic_year === academicYear),
    ).length;

    const apps = (db.tables.admission_applications ?? []).filter(
      (a) =>
        !a.archived &&
        a.branch_id === branchId &&
        a.academic_year === academicYear &&
        a.applying_grade === grade,
    );
    const confirmedNotConverted = apps.filter(
      (a) => a.stage === "Admission Confirmed" && !a.converted_student_id,
    ).length;
    const waitlistedCount = apps.filter((a) => a.stage === "Waitlisted").length;
    const pendingApplications = apps.filter(
      (a) =>
        !CONFIRMED_OR_ENROLLED.has(a.stage) &&
        a.stage !== "Waitlisted" &&
        a.stage !== "Rejected" &&
        a.stage !== "Withdrawn",
    ).length;

    const approvedCapacity = cap?.approved_capacity ?? 0;
    const confirmedOrEnrolled = existingEnrolled + confirmedNotConverted;
    const availableSeats =
      approvedCapacity > 0 ? Math.max(0, approvedCapacity - confirmedOrEnrolled) : 0;

    return {
      branchId,
      branchName: branchName.get(branchId) ?? branchId,
      academicYear,
      grade,
      approvedCapacity,
      schoolApproved: cap?.school_approved ?? false,
      existingEnrolled,
      confirmedAdmissions: confirmedNotConverted,
      confirmedOrEnrolled,
      pendingApplications,
      waitlistedCount,
      availableSeats,
    };
  });
}

/* ---------------- Offers & Waitlist Management ---------------- */

export function renderOfferLetterTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? "");
}

export function issueAdmissionOffer(
  input: {
    applicationId: string;
    offerDate?: string;
    acceptanceDeadline?: string;
    decisionNote?: string;
    fromWaitlist?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionOfferRecord {
  const dbSnap = erpRepo.getDatabase();
  const app = (dbSnap.tables.admission_applications ?? []).find(
    (a) => a.id === input.applicationId,
  );
  if (!app) throw new Error("Application not found.");
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_decisions"],
    branchId: app.branch_id,
  });

  const cfg = getAdmissionConfig(app.branch_id);
  const offerDate = input.offerDate || todayIso();
  const deadline =
    input.acceptanceDeadline ||
    new Date(Date.now() + cfg.default_offer_validity_days * 86_400_000).toISOString().slice(0, 10);
  const campusName =
    dbSnap.tables.campuses.find((c) => c.id === app.branch_id)?.name ?? app.branch_id;
  const now = new Date().toISOString();
  let offer!: AdmissionOfferRecord;

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.admission_offers ??= []);
    const existingNos = new Set(list.map((o) => o.offer_no));
    let seq = list.length + 101;
    let offerNo = `OFR-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
    while (existingNos.has(offerNo)) {
      offerNo = `OFR-${new Date().getFullYear()}-${String(++seq).padStart(4, "0")}`;
    }
    const rendered = renderOfferLetterTemplate(cfg.offer_letter_template, {
      offer_no: offerNo,
      offer_date: offerDate,
      student_name: app.student_name,
      campus_name: campusName,
      academic_year: app.academic_year,
      grade: app.applying_grade,
      acceptance_deadline: deadline,
    });
    offer = {
      id: makeUuid(),
      offer_no: offerNo,
      application_id: app.id,
      branch_id: app.branch_id,
      academic_year: app.academic_year,
      grade: app.applying_grade,
      offer_date: offerDate,
      acceptance_deadline: deadline,
      status: input.fromWaitlist ? "waitlist_promoted" : "issued",
      template_snapshot: rendered,
      decision_note: input.decisionNote?.trim() || null,
      issued_by_name: actor.actorName,
      responded_at: null,
      created_at: now,
      updated_at: now,
    };
    list.unshift(offer);

    const targetApp = db.tables.admission_applications.find((a) => a.id === app.id);
    if (targetApp) {
      const prev = targetApp.stage;
      targetApp.stage = "Offered";
      targetApp.decision_date = offerDate;
      targetApp.approved_by_user_id = actor.userId;
      targetApp.approved_by_name = actor.actorName;
      targetApp.status_history.push({
        from_stage: prev,
        to_stage: "Offered",
        changed_at: now,
        changed_by_user_id: actor.userId,
        changed_by_name: actor.actorName,
        note: `Offer ${offerNo} issued (deadline ${deadline}).`,
      });
      targetApp.updated_at = now;
    }
  });

  prepareAdmissionCommunication(
    {
      branch_id: app.branch_id,
      application_id: app.id,
      event_type: "admission_decision",
      channel: app.parent_email ? "email" : "in_app",
      recipient_name: app.parent_name,
      recipient_contact: app.parent_email || app.parent_phone,
      subject: `Admission Offer ${offer.offer_no} — ${app.student_name}`,
      body: offer.template_snapshot,
    },
    actorCtx,
  );

  erpRepo.recordAuditLog({
    branch_id: app.branch_id,
    entity_type: "admission_offer",
    entity_id: offer.id,
    action: "offer_issued",
    summary: `Issued offer ${offer.offer_no} for ${app.application_no} (${app.student_name}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return offer;
}

export function respondToAdmissionOffer(
  input: {
    offerId: string;
    response: "accepted" | "declined" | "withdrawn";
    note?: string;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionOfferRecord {
  const snap = erpRepo.getDatabase().tables.admission_offers.find((o) => o.id === input.offerId);
  if (!snap) throw new Error("Offer not found.");
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_decisions"],
    branchId: snap.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: AdmissionOfferRecord;
  erpRepo.updateDatabase((db) => {
    const off = db.tables.admission_offers.find((o) => o.id === input.offerId);
    if (!off) throw new Error("Offer not found.");
    off.status = input.response;
    off.decision_note = input.note?.trim() || off.decision_note;
    off.responded_at = now;
    off.updated_at = now;
    updated = { ...off };

    const app = db.tables.admission_applications.find((a) => a.id === off.application_id);
    if (app) {
      const nextStage: AdmissionPipelineStage =
        input.response === "accepted"
          ? "Accepted"
          : input.response === "withdrawn"
            ? "Withdrawn"
            : "Rejected";
      const prev = app.stage;
      app.stage = nextStage;
      app.status_history.push({
        from_stage: prev,
        to_stage: nextStage,
        changed_at: now,
        changed_by_user_id: actor.userId,
        changed_by_name: actor.actorName,
        note: `Offer ${off.offer_no} ${input.response}${input.note ? `: ${input.note.trim()}` : "."}`,
      });
      app.updated_at = now;
    }
  });
  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "admission_offer",
    entity_id: updated.id,
    action: `offer_${input.response}`,
    summary: `Offer ${updated.offer_no} marked ${input.response}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return updated;
}

export function expireOverdueOffers(referenceDate = todayIso()): number {
  let count = 0;
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    for (const off of db.tables.admission_offers ?? []) {
      if (
        (off.status === "issued" || off.status === "waitlist_promoted") &&
        off.acceptance_deadline < referenceDate
      ) {
        off.status = "expired";
        off.updated_at = now;
        count++;
      }
    }
  });
  return count;
}

/* ---------------- Finance Integration (Central Finance Ledger Only) ---------------- */

export function saveAdmissionFeeConfig(
  input: {
    id?: string;
    branch_id: string;
    academic_year: string;
    grade?: string | null;
    fee_type: AdmissionFeeType;
    label: string;
    amount_inr: number;
    school_approved: boolean;
    approval_note?: string | null;
    active?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionFeeConfig {
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_manage_fees", "manage_fees"],
    branchId: input.branch_id,
  });
  if (!input.label.trim()) throw new Error("Fee label is required.");
  if (!Number.isFinite(input.amount_inr) || input.amount_inr < 0) {
    throw new Error("Fee amount must be non-negative.");
  }
  const now = new Date().toISOString();
  let saved!: AdmissionFeeConfig;
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.admission_fee_configs ??= []);
    const idx = input.id ? list.findIndex((f) => f.id === input.id) : -1;
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        grade: input.grade?.trim() || null,
        fee_type: input.fee_type,
        label: input.label.trim(),
        amount_inr: Math.round(input.amount_inr * 100) / 100,
        school_approved: input.school_approved,
        approval_note: input.approval_note?.trim() || null,
        active: input.active ?? true,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      saved = {
        id: makeUuid(),
        branch_id: input.branch_id,
        academic_year: input.academic_year,
        grade: input.grade?.trim() || null,
        fee_type: input.fee_type,
        label: input.label.trim(),
        amount_inr: Math.round(input.amount_inr * 100) / 100,
        school_approved: input.school_approved,
        approval_note: input.approval_note?.trim() || null,
        active: input.active ?? true,
        created_at: now,
        updated_at: now,
      };
      list.push(saved);
    }
  });
  erpRepo.recordAuditLog({
    branch_id: saved.branch_id,
    entity_type: "admission_fee_config",
    entity_id: saved.id,
    action: "admission_fee_config_saved",
    summary: `Configured admission fee "${saved.label}" (${saved.fee_type}, INR ${saved.amount_inr}, approved=${saved.school_approved}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return saved;
}

export function createAdmissionFeeObligation(
  input: {
    applicationId: string;
    feeConfigId: string;
    dueDate?: string;
  },
  actorCtx?: AdmissionsActorContext,
): string {
  const dbSnap = erpRepo.getDatabase();
  const app = (dbSnap.tables.admission_applications ?? []).find(
    (a) => a.id === input.applicationId,
  );
  if (!app) throw new Error("Application not found.");
  const feeCfg = (dbSnap.tables.admission_fee_configs ?? []).find(
    (f) => f.id === input.feeConfigId,
  );
  if (!feeCfg) throw new Error("Admission fee configuration not found.");
  if (!feeCfg.school_approved) {
    throw new Error("Cannot generate obligation from an unapproved admission fee rule.");
  }
  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["manage_fees", "admissions_manage_fees"],
    branchId: app.branch_id,
  });

  const ledgerStudentId = app.converted_student_id || preEnrolmentLedgerStudentKey(app.id);
  const obligationId = makeUuid();
  const now = new Date().toISOString();
  const dueDate = input.dueDate || todayIso();

  const feeCategoryId = feeCfg.fee_type === "admission" ? "fcat-admission" : "fcat-registration";
  const categoryName = feeCfg.fee_type === "admission" ? "Admission" : "Registration";
  const installmentId = makeUuid();

  erpRepo.updateDatabase((db) => {
    const ledgerEntries = (db.tables.fee_ledger_entries ??= []);
    const txCode = `FL-${String(ledgerEntries.length + 1).padStart(5, "0")}`;
    (db.tables.student_fee_obligations ??= []).push({
      id: obligationId,
      branch_id: app.branch_id,
      academic_year: app.academic_year,
      student_id: ledgerStudentId,
      fee_plan_id: null,
      source_type: "manual",
      fee_category_id: feeCategoryId,
      category_name: categoryName,
      title: `${feeCfg.label} (${app.application_no})`,
      total_amount_inr: feeCfg.amount_inr,
      compulsory: true,
      installments_permitted: false,
      partial_payment_permitted: false,
      refundable: false,
      installments: [
        {
          id: installmentId,
          label: `${categoryName} Fee`,
          due_date: dueDate,
          amount_inr: feeCfg.amount_inr,
          paid_inr: 0,
          concession_inr: 0,
          adjusted_inr: 0,
          status: feeCfg.amount_inr === 0 ? "paid" : "unpaid",
        },
      ],
      status: "active",
      assigned_by: actor.actorName,
      assigned_at: now,
      updated_at: now,
    });
    ledgerEntries.unshift({
      id: makeUuid(),
      tx_code: txCode,
      branch_id: app.branch_id,
      academic_year: app.academic_year,
      student_id: ledgerStudentId,
      obligation_id: obligationId,
      installment_id: installmentId,
      transaction_id: null,
      receipt_id: null,
      receipt_no: null,
      fee_category_id: feeCategoryId,
      category_name: categoryName,
      entry_type: "fee_assignment",
      direction: "debit",
      amount_inr: feeCfg.amount_inr,
      method: null,
      reference_no: app.application_no,
      verification_status: "not_applicable",
      reconciliation_status: "matched",
      reconciliation_note: null,
      related_entry_id: null,
      reason: `Admission ${feeCfg.fee_type} charge: ${feeCfg.label} (${app.application_no})`,
      notes: `Linked to admission application ${app.application_no}`,
      recorded_by: actor.actorName,
      recorded_by_user_id: actor.userId,
      verified_by: null,
      verified_at: null,
      occurred_at: todayIso(),
      created_at: now,
    });
    const targetApp = db.tables.admission_applications.find((a) => a.id === app.id);
    if (targetApp) {
      targetApp.fee_obligation_ids = [...(targetApp.fee_obligation_ids ?? []), obligationId];
      targetApp.updated_at = now;
    }
  });

  erpRepo.recordAuditLog({
    branch_id: app.branch_id,
    entity_type: "fee_ledger",
    entity_id: obligationId,
    action: "admission_fee_obligation_created",
    summary: `Posted ${feeCfg.label} (INR ${feeCfg.amount_inr}) to central Finance ledger for ${app.application_no}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return obligationId;
}

export function getApplicationFeeSummary(applicationId: string): {
  totalBilled: number;
  totalPaid: number;
  totalOutstanding: number;
  obligations: Array<{
    id: string;
    title: string;
    netAmount: number;
    paidAmount: number;
    outstandingAmount: number;
    status: string;
    dueDate: string;
  }>;
} {
  const db = erpRepo.getDatabase();
  const app = (db.tables.admission_applications ?? []).find((a) => a.id === applicationId);
  if (!app) return { totalBilled: 0, totalPaid: 0, totalOutstanding: 0, obligations: [] };
  const ids = new Set(app.fee_obligation_ids ?? []);
  const preKey = preEnrolmentLedgerStudentKey(app.id);
  const obs = (db.tables.student_fee_obligations ?? []).filter(
    (o) => ids.has(o.id) || o.student_id === preKey,
  );
  const mapped = obs.map((o) => {
    const concession = (o.installments ?? []).reduce((s, i) => s + (i.concession_inr || 0), 0);
    const adjusted = (o.installments ?? []).reduce((s, i) => s + (i.adjusted_inr || 0), 0);
    const paidAmount = (o.installments ?? []).reduce((s, i) => s + (i.paid_inr || 0), 0);
    const netAmount = Math.max(0, (o.total_amount_inr || 0) - concession + adjusted);
    const outstandingAmount = o.status === "cancelled" ? 0 : Math.max(0, netAmount - paidAmount);
    const dueDate = o.installments?.[0]?.due_date ?? o.assigned_at.slice(0, 10);
    return {
      id: o.id,
      title: o.title,
      netAmount,
      paidAmount,
      outstandingAmount,
      status: outstandingAmount === 0 && o.status === "active" ? "paid" : o.status,
      dueDate,
    };
  });
  return {
    totalBilled: mapped.reduce((s, o) => s + o.netAmount, 0),
    totalPaid: mapped.reduce((s, o) => s + o.paidAmount, 0),
    totalOutstanding: mapped.reduce((s, o) => s + o.outstandingAmount, 0),
    obligations: mapped,
  };
}

/* ---------------- Student Enrolment Conversion (Central Source of Truth) ---------------- */

export function detectMatchingExistingStudents(applicationId: string): StudentRow[] {
  const db = erpRepo.getDatabase();
  const app = (db.tables.admission_applications ?? []).find((a) => a.id === applicationId);
  if (!app) return [];
  const normName = normalizePersonName(app.student_name);
  const normPhone = normalizePhoneDigits(app.parent_phone);
  return (db.tables.students ?? []).filter((s) => {
    const sBranch = s.campus_id ?? db.tables.classes.find((c) => c.id === s.class_id)?.campus_id;
    if (sBranch !== app.branch_id) return false;
    return (
      normalizePersonName(s.full_name) === normName &&
      ((normPhone.length >= 8 && normalizePhoneDigits(s.father_phone) === normPhone) ||
        (app.dob && s.dob && s.dob === app.dob))
    );
  });
}

export function convertApplicationToStudent(
  input: {
    applicationId: string;
    classId: string;
    admissionNo?: string;
    house?: string;
    allowDuplicateOverride?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): {
  student: StudentRow;
  application: AdmissionApplication;
  documentsTransferred: number;
  financeObligationsLinked: number;
} {
  const dbSnap = erpRepo.getDatabase();
  const app = (dbSnap.tables.admission_applications ?? []).find(
    (a) => a.id === input.applicationId,
  );
  if (!app) throw new Error("Application not found.");

  const actor = assertAdmActor({
    actor: actorCtx,
    permissions: ["admissions_convert_students", "manage_students_master"],
    branchId: app.branch_id,
  });

  if (app.converted_student_id) {
    const ex = dbSnap.tables.students.find((s) => s.id === app.converted_student_id);
    if (ex) {
      throw new Error(
        `Application ${app.application_no} is already enrolled as ${ex.full_name} (${ex.admission_no}).`,
      );
    }
  }

  const cls = dbSnap.tables.classes.find((c) => c.id === input.classId);
  if (!cls) throw new Error("Target class & section not found.");
  if (cls.campus_id !== app.branch_id) {
    throw new Error("Target class belongs to a different campus than the application.");
  }

  // Capacity guard (only when configured & approved > 0)
  const cfg = getAdmissionConfig(app.branch_id);
  if (cfg.enforce_seat_capacity && !CONFIRMED_OR_ENROLLED.has(app.stage)) {
    const cap = computeSeatAvailability({
      branchId: app.branch_id,
      academicYear: app.academic_year,
    }).find((c) => c.grade === app.applying_grade);
    if (cap && cap.schoolApproved && cap.availableSeats <= 0) {
      throw new Error(
        `Cannot enrol: seat capacity reached for ${app.applying_grade} (${cap.confirmedOrEnrolled}/${cap.approvedCapacity}).`,
      );
    }
  }

  // Duplicate student prevention
  const requestedAdmNo = input.admissionNo?.trim() || "";
  if (!input.allowDuplicateOverride) {
    if (
      requestedAdmNo &&
      dbSnap.tables.students.some(
        (s) => s.admission_no.toLowerCase() === requestedAdmNo.toLowerCase(),
      )
    ) {
      throw new Error(`Admission number ${requestedAdmNo} is already assigned to another student.`);
    }
    const matches = detectMatchingExistingStudents(app.id);
    if (matches.length > 0) {
      const m = matches[0]!;
      throw new Error(
        `Potential duplicate student detected (${m.full_name} · ${m.admission_no}). Resolve match or explicitly authorize override.`,
      );
    }
  }

  const branchCode = dbSnap.tables.campuses.find((b) => b.id === app.branch_id)?.code || "CHV";
  const maxRoll = dbSnap.tables.students
    .filter((s) => s.class_id === cls.id)
    .reduce((max, s) => Math.max(max, Number(s.roll_no) || 0), 0);
  const admNo =
    requestedAdmNo ||
    `${branchCode}-S${String(dbSnap.tables.students.length + 101).padStart(5, "0")}`;

  const now = new Date().toISOString();
  const studentId = makeUuid();

  const newStudent: StudentRow = {
    id: studentId,
    class_id: cls.id,
    campus_id: app.branch_id,
    user_id: null,
    full_name: app.student_name,
    roll_no: maxRoll + 1,
    admission_no: admNo,
    dob: app.dob,
    gender: app.gender,
    blood_group: null,
    house: input.house || "Challengers",
    academic_year: app.academic_year || cls.academic_year || "2026-27",
    academic_group: "General",
    status: "active",
    guardian_relation: app.parent_relation,
    converted_from_enquiry_id: app.source_enquiry_id,
    activities: [],
    // Strictly do NOT auto-allocate transport route on enrolment
    transport_route: null,
    transport_mode: null,
    father_name: app.parent_name,
    father_phone: app.parent_phone,
    father_email: app.parent_email || null,
    father_occupation: null,
    mother_name: app.secondary_guardian_name,
    mother_phone: app.secondary_guardian_phone,
    mother_email: null,
    mother_occupation: null,
    address: app.address,
    photo_url: null,
    is_portal_demo: false,
    created_at: now,
    updated_at: now,
  };

  let documentsTransferred = 0;
  let financeObligationsLinked = 0;
  let updatedApp!: AdmissionApplication;

  erpRepo.updateDatabase((db) => {
    db.tables.students.push(newStudent);
    db.tables.student_enrollments.push({
      id: makeUuid(),
      class_id: cls.id,
      student_id: studentId,
      created_at: now,
    });

    // Transfer verified documents metadata to the enrolled student
    for (const doc of db.tables.admission_documents ?? []) {
      if (doc.application_id === app.id && doc.verification_status === "verified") {
        doc.transferred_to_student_id = studentId;
        doc.transferred_at = now;
        documentsTransferred++;
      }
    }

    // Re-link any pre-enrolment central Finance obligations to real student ID (no duplicate ledger!)
    const preKey = preEnrolmentLedgerStudentKey(app.id);
    const appObIds = new Set(app.fee_obligation_ids ?? []);
    for (const ob of db.tables.student_fee_obligations ?? []) {
      if (ob.student_id === preKey || appObIds.has(ob.id)) {
        ob.student_id = studentId;
        ob.updated_at = now;
        appObIds.add(ob.id);
        financeObligationsLinked++;
      }
    }
    for (const le of db.tables.fee_ledger_entries ?? []) {
      if (
        le.student_id === preKey ||
        (le.obligation_id !== null && appObIds.has(le.obligation_id)) ||
        le.reference_no === app.application_no
      ) {
        le.student_id = studentId;
      }
    }

    const targetApp = db.tables.admission_applications.find((a) => a.id === app.id)!;
    const prevStage = targetApp.stage;
    targetApp.stage = "Enrolled";
    targetApp.converted_student_id = studentId;
    targetApp.converted_at = now;
    targetApp.converted_by_user_id = actor.userId;
    targetApp.converted_by_name = actor.actorName;
    targetApp.status_history.push({
      from_stage: prevStage,
      to_stage: "Enrolled",
      changed_at: now,
      changed_by_user_id: actor.userId,
      changed_by_name: actor.actorName,
      note: `Enrolled as Student ${admNo} in Class ${cls.grade}-${cls.section}. Transferred ${documentsTransferred} verified doc(s); linked ${financeObligationsLinked} Finance obligation(s).`,
    });
    targetApp.updated_at = now;
    updatedApp = { ...targetApp };

    // Sync source enquiry if linked
    if (app.source_enquiry_id) {
      const enq = db.tables.enquiries.find((e) => e.id === app.source_enquiry_id);
      if (enq) {
        enq.status = "Admission Confirmed";
        enq.converted_student_id = studentId;
        enq.converted_at = now;
        enq.updated_at = now;
      }
    }

    const branch = db.tables.campuses.find((c) => c.id === app.branch_id);
    if (branch) {
      branch.enrolled_students = (branch.enrolled_students || 0) + 1;
    }
  });

  prepareAdmissionCommunication(
    {
      branch_id: app.branch_id,
      application_id: app.id,
      enquiry_id: app.source_enquiry_id,
      event_type: "enrolment_confirmation",
      channel: app.parent_email ? "email" : "in_app",
      recipient_name: app.parent_name,
      recipient_contact: app.parent_email || app.parent_phone,
      subject: `Enrolment Confirmed — ${admNo}`,
      body: `Prepared notice: ${app.student_name} is enrolled in Class ${cls.grade}-${cls.section} with student ID ${admNo}.`,
    },
    actorCtx,
  );

  erpRepo.recordAuditLog({
    branch_id: app.branch_id,
    entity_type: "admission_application",
    entity_id: app.id,
    action: "application_enrolled_to_student",
    summary: `Enrolled ${app.application_no} (${app.student_name}) → Student ${admNo} (${cls.grade}-${cls.section}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
    metadata: { studentId, admNo, documentsTransferred, financeObligationsLinked },
  });

  return {
    student: newStudent,
    application: updatedApp,
    documentsTransferred,
    financeObligationsLinked,
  };
}

/* ---------------- CEO Executive Analytics ---------------- */

export interface AdmissionsExecutiveSummary {
  totalEnquiries: number;
  applicationsReceived: number;
  applicationsCompleted: number;
  applicationsUnderReview: number;
  assessmentsPending: number;
  offersIssued: number;
  offersAccepted: number;
  confirmedAdmissions: number;
  enrolledCount: number;
  enrolmentConversionRatePct: number;
  waitlistedApplications: number;
  availableSeats: number;
  byCampus: Array<{
    branchId: string;
    branchName: string;
    enquiries: number;
    applications: number;
    offers: number;
    confirmed: number;
    enrolled: number;
    waitlisted: number;
    availableSeats: number;
  }>;
  byGrade: Array<{ grade: string; applications: number; confirmed: number; waitlisted: number }>;
  bySource: Array<{ source: string; enquiries: number; applications: number; enrolled: number }>;
}

export function computeAdmissionsExecutiveSummary(opts?: {
  branchScopeIds?: string[] | null;
  academicYear?: string;
}): AdmissionsExecutiveSummary {
  const db = erpRepo.getDatabase();
  const scope = opts?.branchScopeIds ?? null;
  const year = opts?.academicYear && opts.academicYear !== "all" ? opts.academicYear : null;

  const enquiries = (db.tables.enquiries ?? []).filter(
    (e) =>
      !e.archived &&
      (scope === null || scope.includes(e.branch_id)) &&
      (!year || e.academic_year === year),
  );
  const apps = (db.tables.admission_applications ?? []).filter(
    (a) =>
      !a.archived &&
      (scope === null || scope.includes(a.branch_id)) &&
      (!year || a.academic_year === year),
  );
  const appIds = new Set(apps.map((a) => a.id));
  const assessments = (db.tables.admission_assessments ?? []).filter((x) =>
    appIds.has(x.application_id),
  );
  const offers = (db.tables.admission_offers ?? []).filter((o) => appIds.has(o.application_id));
  const seatRows = computeSeatAvailability({ academicYear: year ?? undefined }).filter(
    (s) => scope === null || scope.includes(s.branchId),
  );

  const applicationsCompleted = apps.filter((a) => a.stage !== "Application Started").length;
  const applicationsUnderReview = apps.filter((a) =>
    [
      "Application Submitted",
      "Documents Pending",
      "Documents Under Verification",
      "Assessment Scheduled",
      "Assessment Completed",
      "Interview",
      "Admission Decision Pending",
    ].includes(a.stage),
  ).length;
  const assessmentsPending = assessments.filter(
    (x) => x.status === "scheduled" || x.status === "rescheduled",
  ).length;
  const offersIssued = offers.filter((o) => o.status !== "draft").length;
  const offersAccepted = offers.filter((o) => o.status === "accepted").length;
  const confirmedAdmissions = apps.filter((a) => CONFIRMED_OR_ENROLLED.has(a.stage)).length;
  const enrolledCount = apps.filter((a) => a.stage === "Enrolled").length;
  const waitlistedApplications = apps.filter((a) => a.stage === "Waitlisted").length;
  const availableSeats = seatRows.reduce((s, r) => s + r.availableSeats, 0);
  const baseDenom = Math.max(enquiries.length, apps.length);
  const enrolmentConversionRatePct =
    baseDenom > 0 ? Math.round((enrolledCount / baseDenom) * 100) : 0;

  const campuses = db.tables.campuses.filter((c) => scope === null || scope.includes(c.id));
  const byCampus = campuses.map((c) => {
    const cEnq = enquiries.filter((e) => e.branch_id === c.id);
    const cApps = apps.filter((a) => a.branch_id === c.id);
    const cAppIds = new Set(cApps.map((a) => a.id));
    return {
      branchId: c.id,
      branchName: c.name,
      enquiries: cEnq.length,
      applications: cApps.length,
      offers: offers.filter((o) => cAppIds.has(o.application_id) && o.status !== "draft").length,
      confirmed: cApps.filter((a) => CONFIRMED_OR_ENROLLED.has(a.stage)).length,
      enrolled: cApps.filter((a) => a.stage === "Enrolled").length,
      waitlisted: cApps.filter((a) => a.stage === "Waitlisted").length,
      availableSeats: seatRows
        .filter((s) => s.branchId === c.id)
        .reduce((acc, s) => acc + s.availableSeats, 0),
    };
  });

  const gradeMap = new Map<
    string,
    { applications: number; confirmed: number; waitlisted: number }
  >();
  for (const a of apps) {
    const g = gradeMap.get(a.applying_grade) ?? { applications: 0, confirmed: 0, waitlisted: 0 };
    g.applications++;
    if (CONFIRMED_OR_ENROLLED.has(a.stage)) g.confirmed++;
    if (a.stage === "Waitlisted") g.waitlisted++;
    gradeMap.set(a.applying_grade, g);
  }

  const sourceMap = new Map<
    string,
    { enquiries: number; applications: number; enrolled: number }
  >();
  for (const e of enquiries) {
    const s = sourceMap.get(e.source) ?? { enquiries: 0, applications: 0, enrolled: 0 };
    s.enquiries++;
    sourceMap.set(e.source, s);
  }
  for (const a of apps) {
    const s = sourceMap.get(a.enquiry_source) ?? { enquiries: 0, applications: 0, enrolled: 0 };
    s.applications++;
    if (a.stage === "Enrolled") s.enrolled++;
    sourceMap.set(a.enquiry_source, s);
  }

  return {
    totalEnquiries: enquiries.length,
    applicationsReceived: apps.length,
    applicationsCompleted,
    applicationsUnderReview,
    assessmentsPending,
    offersIssued,
    offersAccepted,
    confirmedAdmissions,
    enrolledCount,
    enrolmentConversionRatePct,
    waitlistedApplications,
    availableSeats,
    byCampus,
    byGrade: Array.from(gradeMap.entries()).map(([grade, v]) => ({ grade, ...v })),
    bySource: Array.from(sourceMap.entries()).map(([source, v]) => ({ source, ...v })),
  };
}

/* ---------------- 12 CSV Reports ---------------- */

export type AdmissionsReportKey =
  | "enquiry_register"
  | "application_register"
  | "application_status"
  | "missing_documents"
  | "assessment_schedule"
  | "assessment_outcomes"
  | "offer_register"
  | "waitlist_report"
  | "campus_wise"
  | "grade_wise"
  | "enrolment_conversion"
  | "admission_fees";

export const ADMISSIONS_REPORT_CATALOG: Array<{
  key: AdmissionsReportKey;
  title: string;
  description: string;
}> = [
  {
    key: "enquiry_register",
    title: "Enquiry Register",
    description: "All recorded enquiries, sources, owners, and statuses.",
  },
  {
    key: "application_register",
    title: "Application Register",
    description: "Complete manual and online-prep application log.",
  },
  {
    key: "application_status",
    title: "Application Status Report",
    description: "Applications grouped by pipeline stage and reviewer.",
  },
  {
    key: "missing_documents",
    title: "Missing Document Report",
    description: "Applicants missing school-configured required documents.",
  },
  {
    key: "assessment_schedule",
    title: "Assessment Schedule",
    description: "Scheduled and rescheduled assessments & interviews.",
  },
  {
    key: "assessment_outcomes",
    title: "Assessment Outcome Report",
    description: "Completed evaluation outcomes and remarks.",
  },
  {
    key: "offer_register",
    title: "Offer Register",
    description: "Issued offers, deadlines, acceptances, declines, and expiries.",
  },
  {
    key: "waitlist_report",
    title: "Waitlist Report",
    description: "Waitlisted applicants awaiting seat availability.",
  },
  {
    key: "campus_wise",
    title: "Campus-Wise Admission Report",
    description: "Branch comparison of enquiries, offers, and seats.",
  },
  {
    key: "grade_wise",
    title: "Grade-Wise Admission Report",
    description: "Grade demand, confirmed seats, and waitlist counts.",
  },
  {
    key: "enrolment_conversion",
    title: "Enrolment Conversion Report",
    description: "Applicants converted to Student Management records.",
  },
  {
    key: "admission_fees",
    title: "Admission Fee Report",
    description: "Admission obligations & payments from central Finance ledger.",
  },
];

export function buildAdmissionsReportCsv(
  key: AdmissionsReportKey,
  opts?: { branchId?: string | null; academicYear?: string; actor?: AdmissionsActorContext },
): { filename: string; csv: string } {
  const actor = assertAdmActor({
    actor: opts?.actor,
    permissions: ["admissions_view_reports", "manage_enquiries"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  const db = erpRepo.getDatabase();
  const branchName = new Map(db.tables.campuses.map((c) => [c.id, c.name]));
  const apps = (db.tables.admission_applications ?? []).filter(
    (a) =>
      (scope === null || scope.includes(a.branch_id)) &&
      (!opts?.academicYear || opts.academicYear === "all" || a.academic_year === opts.academicYear),
  );
  const appMap = new Map(apps.map((a) => [a.id, a]));
  const toCsv = (headers: string[], rows: unknown[][]) =>
    [headers.map(csvSafe).join(","), ...rows.map((r) => r.map(csvSafe).join(","))].join("\n");

  const exec = computeAdmissionsExecutiveSummary({
    branchScopeIds: scope,
    academicYear: opts?.academicYear,
  });

  switch (key) {
    case "enquiry_register": {
      const enqs = (db.tables.enquiries ?? []).filter(
        (e) => scope === null || scope.includes(e.branch_id),
      );
      return {
        filename: `admissions-enquiries-${todayIso()}.csv`,
        csv: toCsv(
          [
            "Enquiry No",
            "Student",
            "Grade",
            "Campus",
            "Parent",
            "Phone",
            "Source",
            "Date",
            "Owner",
            "Status",
          ],
          enqs.map((e) => [
            e.enquiry_no,
            e.student_name,
            e.applying_grade,
            branchName.get(e.branch_id) ?? e.branch_id,
            e.parent_name,
            e.parent_phone,
            e.source,
            e.enquiry_date,
            e.assigned_to,
            e.status,
          ]),
        ),
      };
    }
    case "application_register":
      return {
        filename: `admissions-applications-${todayIso()}.csv`,
        csv: toCsv(
          [
            "App No",
            "Student",
            "DOB",
            "Grade",
            "Campus",
            "Year",
            "Channel",
            "Parent",
            "Phone",
            "Stage",
            "Reviewer",
          ],
          apps.map((a) => [
            a.application_no,
            a.student_name,
            a.dob ?? "",
            a.applying_grade,
            branchName.get(a.branch_id) ?? a.branch_id,
            a.academic_year,
            a.submission_channel,
            a.parent_name,
            a.parent_phone,
            a.stage,
            a.assigned_reviewer_name ?? "",
          ]),
        ),
      };
    case "application_status":
      return {
        filename: `admissions-status-${todayIso()}.csv`,
        csv: toCsv(
          ["App No", "Student", "Grade", "Stage", "Reviewer", "Decision Date", "Remarks"],
          apps.map((a) => [
            a.application_no,
            a.student_name,
            a.applying_grade,
            a.stage,
            a.assigned_reviewer_name ?? "",
            a.decision_date ?? "",
            a.internal_remarks ?? "",
          ]),
        ),
      };
    case "missing_documents": {
      const alerts = getMissingDocumentAlerts({ branchId: opts?.branchId });
      return {
        filename: `admissions-missing-docs-${todayIso()}.csv`,
        csv: toCsv(
          ["App No", "Student", "Grade", "Campus", "Missing Required Documents"],
          alerts.map((al) => [
            al.applicationNo,
            al.studentName,
            al.grade,
            branchName.get(al.branchId) ?? al.branchId,
            al.missingLabels.join("; "),
          ]),
        ),
      };
    }
    case "assessment_schedule": {
      const rows = (db.tables.admission_assessments ?? []).filter((x) =>
        appMap.has(x.application_id),
      );
      return {
        filename: `admissions-assessment-schedule-${todayIso()}.csv`,
        csv: toCsv(
          ["App No", "Kind", "Type", "Date", "Time", "Evaluator", "Status"],
          rows.map((x) => [
            appMap.get(x.application_id)?.application_no ?? x.application_id,
            x.kind,
            x.assessment_type,
            x.scheduled_date,
            x.scheduled_time,
            x.evaluator_name,
            x.status,
          ]),
        ),
      };
    }
    case "assessment_outcomes": {
      const rows = (db.tables.admission_assessments ?? []).filter(
        (x) => appMap.has(x.application_id) && x.status === "completed",
      );
      return {
        filename: `admissions-assessment-outcomes-${todayIso()}.csv`,
        csv: toCsv(
          ["App No", "Student", "Kind", "Type", "Evaluator", "Outcome", "Remarks"],
          rows.map((x) => [
            appMap.get(x.application_id)?.application_no ?? x.application_id,
            appMap.get(x.application_id)?.student_name ?? "",
            x.kind,
            x.assessment_type,
            x.evaluator_name,
            x.outcome ?? "",
            x.remarks ?? "",
          ]),
        ),
      };
    }
    case "offer_register": {
      const rows = (db.tables.admission_offers ?? []).filter((o) => appMap.has(o.application_id));
      return {
        filename: `admissions-offers-${todayIso()}.csv`,
        csv: toCsv(
          [
            "Offer No",
            "App No",
            "Student",
            "Grade",
            "Offer Date",
            "Deadline",
            "Status",
            "Issued By",
          ],
          rows.map((o) => [
            o.offer_no,
            appMap.get(o.application_id)?.application_no ?? o.application_id,
            appMap.get(o.application_id)?.student_name ?? "",
            o.grade,
            o.offer_date,
            o.acceptance_deadline,
            o.status,
            o.issued_by_name,
          ]),
        ),
      };
    }
    case "waitlist_report": {
      const rows = apps.filter((a) => a.stage === "Waitlisted");
      return {
        filename: `admissions-waitlist-${todayIso()}.csv`,
        csv: toCsv(
          ["App No", "Student", "Grade", "Campus", "Parent", "Phone", "Updated At"],
          rows.map((a) => [
            a.application_no,
            a.student_name,
            a.applying_grade,
            branchName.get(a.branch_id) ?? a.branch_id,
            a.parent_name,
            a.parent_phone,
            a.updated_at,
          ]),
        ),
      };
    }
    case "campus_wise":
      return {
        filename: `admissions-campus-wise-${todayIso()}.csv`,
        csv: toCsv(
          [
            "Campus",
            "Enquiries",
            "Applications",
            "Offers",
            "Confirmed",
            "Enrolled",
            "Waitlisted",
            "Available Seats",
          ],
          exec.byCampus.map((c) => [
            c.branchName,
            c.enquiries,
            c.applications,
            c.offers,
            c.confirmed,
            c.enrolled,
            c.waitlisted,
            c.availableSeats,
          ]),
        ),
      };
    case "grade_wise":
      return {
        filename: `admissions-grade-wise-${todayIso()}.csv`,
        csv: toCsv(
          ["Grade", "Applications", "Confirmed", "Waitlisted"],
          exec.byGrade.map((g) => [g.grade, g.applications, g.confirmed, g.waitlisted]),
        ),
      };
    case "enrolment_conversion": {
      const enrolled = apps.filter((a) => a.converted_student_id);
      return {
        filename: `admissions-enrolment-conversion-${todayIso()}.csv`,
        csv: toCsv(
          ["App No", "Student", "Grade", "Student ID", "Converted At", "Converted By"],
          enrolled.map((a) => [
            a.application_no,
            a.student_name,
            a.applying_grade,
            a.converted_student_id,
            a.converted_at ?? "",
            a.converted_by_name ?? "",
          ]),
        ),
      };
    }
    case "admission_fees": {
      const rows = apps.map((a) => ({ app: a, fee: getApplicationFeeSummary(a.id) }));
      return {
        filename: `admissions-fees-${todayIso()}.csv`,
        csv: toCsv(
          ["App No", "Student", "Grade", "Billed (INR)", "Paid (INR)", "Outstanding (INR)"],
          rows.map((r) => [
            r.app.application_no,
            r.app.student_name,
            r.app.applying_grade,
            r.fee.totalBilled,
            r.fee.totalPaid,
            r.fee.totalOutstanding,
          ]),
        ),
      };
    }
  }
}

/* ---------------- Dashboard Bundle ---------------- */

export function getAdmissionsDashboardBundle(opts: {
  branchId?: string | null;
  academicYear?: string;
  actor?: AdmissionsActorContext;
}) {
  const actor = assertAdmActor({
    actor: opts.actor,
    permissions: [
      "admissions_view",
      "admissions_manage_applications",
      "admissions_manage_enquiries",
      "manage_enquiries",
    ],
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const db = erpRepo.getDatabase();
  const apps = listApplications({
    branchId: opts.branchId,
    academicYear: opts.academicYear,
    actor: opts.actor,
  });
  const appIds = new Set(apps.map((a) => a.id));
  return {
    config: getAdmissionConfig(opts.branchId),
    execSummary: computeAdmissionsExecutiveSummary({
      branchScopeIds: scope,
      academicYear: opts.academicYear,
    }),
    enquiries: (db.tables.enquiries ?? []).filter(
      (e) =>
        !e.archived &&
        (scope === null || scope.includes(e.branch_id)) &&
        (!opts.academicYear ||
          opts.academicYear === "all" ||
          e.academic_year === opts.academicYear),
    ),
    applications: apps,
    documentRequirements: listDocumentRequirements({ branchId: opts.branchId }),
    documents: (db.tables.admission_documents ?? []).filter((d) => appIds.has(d.application_id)),
    missingDocAlerts: getMissingDocumentAlerts({ branchId: opts.branchId }),
    assessments: (db.tables.admission_assessments ?? []).filter((x) =>
      appIds.has(x.application_id),
    ),
    seatAvailability: computeSeatAvailability({
      branchId: opts.branchId,
      academicYear: opts.academicYear,
    }),
    offers: (db.tables.admission_offers ?? []).filter((o) => appIds.has(o.application_id)),
    feeConfigs: (db.tables.admission_fee_configs ?? []).filter(
      (f) => scope === null || scope.includes(f.branch_id),
    ),
    communications: (db.tables.admission_communications ?? []).filter(
      (c) => scope === null || scope.includes(c.branch_id),
    ),
    tasks: (db.tables.admission_follow_up_tasks ?? []).filter((t) => appIds.has(t.application_id)),
    classes: (db.tables.classes ?? []).filter((c) => scope === null || scope.includes(c.campus_id)),
    campuses: (db.tables.campuses ?? []).filter((c) => scope === null || scope.includes(c.id)),
  };
}
