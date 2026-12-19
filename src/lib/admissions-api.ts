import { hasRolePermission } from "@/lib/permissions";
import { getSchoolTimezone, getTodayInTimeZone } from "@/lib/date-timezone";
import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import type {
  AdmissionEnquiry,
  AdmissionInteraction,
  AdmissionStageConfig,
  AppRole,
  AuditLogEntry,
  EnquiryFollowUp,
  EnquirySource,
  EnquiryStatus,
  StudentRow,
} from "@/lib/storage/types";

export const admQk = {
  stages: () => ["admissions", "stages"] as const,
  enquiries: (branchId?: string | null) => ["admissions", "enquiries", branchId ?? "all"] as const,
  followups: (branchId?: string | null) => ["admissions", "followups", branchId ?? "all"] as const,
  interactions: (enquiryId?: string) => ["admissions", "interactions", enquiryId ?? "all"] as const,
  analytics: (branchId?: string | null, academicYear?: string) =>
    ["admissions", "analytics", branchId ?? "all", academicYear ?? "all"] as const,
  audit: (branchId?: string | null) => ["admissions", "audit", branchId ?? "all"] as const,
};

export interface AdmissionsActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

export type DateFilterOperator = "all" | "gte" | "gt" | "lte" | "eq" | "between";

export interface EnquiryFilterParams {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  academicYear?: string;
  applyingGrade?: string;
  source?: string;
  counsellor?: string;
  status?: string;
  includeArchived?: boolean;
  dateOp?: DateFilterOperator;
  dateVal?: string;
  dateEnd?: string;
  search?: string;
}

const LEGACY_STAGE_TO_LABEL: Record<string, string> = {
  New: "Enquiry Received",
  "Scheduled Visit": "Visit Scheduled",
  "Interaction Done": "Application Started",
  Offered: "Selected",
  Enrolled: "Admission Confirmed",
  Closed: "Not Interested",
};

const TERMINAL_STATUSES = new Set([
  "Closed",
  "Not Interested",
  "Rejected",
  "Withdrawn",
  "Enrolled",
  "Admission Confirmed",
]);

const CONVERTED_STATUSES = new Set(["Enrolled", "Admission Confirmed"]);

function assertAdmissionsActor(opts: {
  actor?: AdmissionsActorContext;
  permission?: "manage_enquiries" | "manage_students_master" | "manage_permissions";
  branchId?: string | null;
}): { userId: string; roles: AppRole[]; actorName: string } {
  const userId =
    opts.actor?.userId !== undefined ? opts.actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for admissions operations.");
  }
  const roles = opts.actor?.roles ?? erpRepo.getUserRoles(userId);
  if (opts.permission && !hasRolePermission(roles, opts.permission)) {
    throw new Error(`Permission denied: missing ${opts.permission} authorization.`);
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(userId) !== null) {
        throw new Error("Cross-branch organization-wide access denied.");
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

function resolveScope(userId: string, branchId?: string | null): string[] | null {
  const auth = erpRepo.getAuthorizedBranchIds(userId);
  if (branchId && branchId !== "all") {
    if (auth === null || auth.includes(branchId)) return [branchId];
    return [];
  }
  return auth;
}

export function normalizePhoneDigits(phone: string | null | undefined): string {
  return String(phone ?? "")
    .replace(/\D+/g, "")
    .slice(-10);
}

export function normalizePersonName(name: string | null | undefined): string {
  return String(name ?? "")
    .toLowerCase()
    .replace(/\(sample\)/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isTerminalEnquiryStatus(status: string, stages?: AdmissionStageConfig[]): boolean {
  if (TERMINAL_STATUSES.has(status)) return true;
  const stage = stages?.find((s) => s.key === status || s.label === status);
  return Boolean(stage?.is_terminal);
}

export function isConvertedEnquiryStatus(status: string, stages?: AdmissionStageConfig[]): boolean {
  if (CONVERTED_STATUSES.has(status)) return true;
  const stage = stages?.find((s) => s.key === status || s.label === status);
  return Boolean(stage?.is_converted);
}

export function getCanonicalStageLabel(status: string): string {
  return LEGACY_STAGE_TO_LABEL[status] ?? status;
}

/* ---------------- Configurable Pipeline Stages ---------------- */

export function listAdmissionStages(): AdmissionStageConfig[] {
  const db = erpRepo.getDatabase();
  const list = [...(db.tables.admission_stage_configs ?? [])];
  return list.sort((a, b) => a.order - b.order);
}

export function saveAdmissionStages(
  stages: AdmissionStageConfig[],
  actorCtx?: AdmissionsActorContext,
): AdmissionStageConfig[] {
  const actor = assertAdmissionsActor({ actor: actorCtx });
  if (
    !actor.roles.includes("system_admin") &&
    !actor.roles.includes("campus_admin") &&
    !hasRolePermission(actor.roles, "manage_permissions")
  ) {
    throw new Error("Forbidden: admin privileges required to configure admission stages.");
  }

  const normalized = stages
    .map((s, idx) => ({
      ...s,
      id: s.id || makeUuid(),
      key: s.key.trim() || s.label.trim(),
      label: s.label.trim() || s.key.trim(),
      order: Number.isFinite(s.order) ? s.order : idx + 1,
    }))
    .sort((a, b) => a.order - b.order);

  erpRepo.updateDatabase((db) => {
    db.tables.admission_stage_configs = normalized;
  });

  erpRepo.recordAuditLog({
    branch_id: null,
    entity_type: "admission_stage",
    entity_id: "pipeline-config",
    action: "stages_updated",
    summary: `Updated configurable admissions pipeline (${normalized.filter((s) => s.active).length} active stages).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return normalized;
}

/* ---------------- Duplicate Enquiry Detection ---------------- */

export function findDuplicateEnquiries(input: {
  id?: string;
  branch_id: string;
  student_name: string;
  parent_name: string;
  parent_phone: string;
  parent_email?: string;
}): { enquiry: AdmissionEnquiry; reason: string }[] {
  const db = erpRepo.getDatabase();
  const normPhone = normalizePhoneDigits(input.parent_phone);
  const normEmail = (input.parent_email ?? "").trim().toLowerCase();
  const normStudent = normalizePersonName(input.student_name);
  const normParent = normalizePersonName(input.parent_name);

  const matches: { enquiry: AdmissionEnquiry; reason: string }[] = [];

  for (const enq of db.tables.enquiries ?? []) {
    if (input.id && enq.id === input.id) continue;
    if (enq.branch_id !== input.branch_id) continue;
    if (enq.archived) continue;

    const reasons: string[] = [];
    const enqPhone = normalizePhoneDigits(enq.parent_phone);
    if (normPhone.length >= 8 && enqPhone === normPhone) {
      reasons.push("matching parent phone");
    }
    const enqEmail = (enq.parent_email ?? "").trim().toLowerCase();
    if (normEmail && enqEmail && enqEmail === normEmail) {
      reasons.push("matching parent email");
    }
    if (
      normStudent &&
      normParent &&
      normalizePersonName(enq.student_name) === normStudent &&
      normalizePersonName(enq.parent_name) === normParent
    ) {
      reasons.push("matching student & parent name");
    }
    if (reasons.length > 0) {
      matches.push({ enquiry: enq, reason: reasons.join(", ") });
    }
  }

  return matches;
}

/* ---------------- Enquiry Register & Filtering ---------------- */

export function listEnquiriesFiltered(params: EnquiryFilterParams): AdmissionEnquiry[] {
  const actor = assertAdmissionsActor({
    actor: { userId: params.userId, roles: params.roles },
    permission: "manage_enquiries",
  });
  const db = erpRepo.getDatabase();
  const scope = resolveScope(actor.userId, params.branchId);
  const q = params.search?.trim().toLowerCase() ?? "";

  return (db.tables.enquiries ?? [])
    .filter((e) => {
      if (scope !== null && !scope.includes(e.branch_id)) return false;
      if (!params.includeArchived && e.archived) return false;
      if (
        params.academicYear &&
        params.academicYear !== "all" &&
        e.academic_year !== params.academicYear
      ) {
        return false;
      }
      if (
        params.applyingGrade &&
        params.applyingGrade !== "all" &&
        e.applying_grade !== params.applyingGrade
      ) {
        return false;
      }
      if (params.source && params.source !== "all" && e.source !== params.source) {
        return false;
      }
      if (params.counsellor && params.counsellor !== "all" && e.assigned_to !== params.counsellor) {
        return false;
      }
      if (params.status && params.status !== "all") {
        if (e.status !== params.status && getCanonicalStageLabel(e.status) !== params.status) {
          return false;
        }
      }
      if (params.dateOp && params.dateOp !== "all" && params.dateVal) {
        const d = e.enquiry_date;
        if (params.dateOp === "gte" && d < params.dateVal) return false;
        if (params.dateOp === "gt" && d <= params.dateVal) return false;
        if (params.dateOp === "lte" && d > params.dateVal) return false;
        if (params.dateOp === "eq" && d !== params.dateVal) return false;
        if (params.dateOp === "between") {
          if (d < params.dateVal) return false;
          if (params.dateEnd && d > params.dateEnd) return false;
        }
      }
      if (q) {
        const hay =
          `${e.enquiry_no} ${e.student_name} ${e.parent_name} ${e.parent_phone} ${e.parent_email} ${e.applying_grade} ${e.assigned_to} ${e.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        b.enquiry_date.localeCompare(a.enquiry_date) || b.updated_at.localeCompare(a.updated_at),
    );
}

export function saveEnquiryRecord(
  input: {
    id?: string;
    branch_id: string;
    academic_year: string;
    student_name: string;
    applying_grade: string;
    parent_name: string;
    parent_phone: string;
    parent_email?: string;
    source: EnquirySource;
    enquiry_date: string;
    status: EnquiryStatus;
    assigned_to?: string;
    assigned_counsellor_id?: string | null;
    next_followup_date?: string | null;
    previous_school?: string | null;
    notes?: string;
    allowDuplicate?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionEnquiry {
  const actor = assertAdmissionsActor({
    actor: actorCtx,
    permission: "manage_enquiries",
    branchId: input.branch_id,
  });

  if (!input.student_name.trim()) throw new Error("Student name is required.");
  if (!input.parent_name.trim()) throw new Error("Parent name is required.");
  if (!input.parent_phone.trim()) throw new Error("Parent phone number is required.");

  if (!input.id && !input.allowDuplicate) {
    const dups = findDuplicateEnquiries({
      branch_id: input.branch_id,
      student_name: input.student_name,
      parent_name: input.parent_name,
      parent_phone: input.parent_phone,
      parent_email: input.parent_email,
    });
    if (dups.length > 0) {
      const first = dups[0]!;
      throw new Error(
        `Possible duplicate enquiry detected (${first.enquiry.enquiry_no} · ${first.enquiry.student_name} — ${first.reason}). Confirm override to create anyway.`,
      );
    }
  }

  const now = new Date().toISOString();
  const isEdit = Boolean(input.id);
  let previousStatus: string | null = null;
  let previousAssignee: string | null = null;

  const row: AdmissionEnquiry = {
    id: input.id ?? makeUuid(),
    branch_id: input.branch_id,
    academic_year: input.academic_year || "2026-27",
    enquiry_no: `ENQ-${new Date().getFullYear()}-${String(Math.floor(100 + Math.random() * 900))}`,
    student_name: input.student_name.trim(),
    applying_grade: input.applying_grade.trim(),
    parent_name: input.parent_name.trim(),
    parent_phone: input.parent_phone.trim(),
    parent_email: (input.parent_email ?? "").trim(),
    source: input.source,
    enquiry_date: input.enquiry_date,
    status: input.status,
    assigned_to: (input.assigned_to ?? "").trim() || actor.actorName,
    assigned_counsellor_id: input.assigned_counsellor_id ?? null,
    next_followup_date: input.next_followup_date || null,
    previous_school: input.previous_school?.trim() || null,
    archived: false,
    notes: (input.notes ?? "").trim(),
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    const idx = db.tables.enquiries.findIndex((e) => e.id === row.id);
    if (idx >= 0) {
      const existing = db.tables.enquiries[idx]!;
      if (!erpRepo.canAccessBranch(actor.userId, existing.branch_id)) {
        throw new Error("Cross-branch enquiry modification denied.");
      }
      previousStatus = existing.status;
      previousAssignee = existing.assigned_to;
      row.enquiry_no = existing.enquiry_no;
      row.created_at = existing.created_at;
      row.archived = existing.archived ?? false;
      row.closed_reason = existing.closed_reason ?? null;
      row.converted_student_id = existing.converted_student_id ?? null;
      row.converted_at = existing.converted_at ?? null;
      db.tables.enquiries[idx] = row;
    } else {
      // Ensure unique enquiry_no
      const existingNos = new Set(db.tables.enquiries.map((e) => e.enquiry_no));
      let seq = db.tables.enquiries.length + 101;
      while (existingNos.has(row.enquiry_no)) {
        row.enquiry_no = `ENQ-${new Date().getFullYear()}-${String(seq++).padStart(3, "0")}`;
      }
      db.tables.enquiries.unshift(row);
    }

    const interactions = (db.tables.admission_interactions ??= []);
    if (!isEdit) {
      interactions.unshift({
        id: makeUuid(),
        enquiry_id: row.id,
        branch_id: row.branch_id,
        interaction_type: "note",
        summary: `Enquiry registered via ${row.source} for ${row.applying_grade}.`,
        to_status: row.status,
        actor_user_id: actor.userId,
        actor_name: actor.actorName,
        created_at: now,
      });
      db.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: row.branch_id,
        user_id: null,
        target_roles: ["campus_admin", "system_admin", "ceo"],
        category: "enquiry",
        title: `New Enquiry: ${row.student_name}`,
        message: `${row.enquiry_no} · ${row.applying_grade} · Source: ${row.source}`,
        link_to: "/staff-portal/enquiry",
        entity_id: row.id,
        read_by: [],
        created_at: now,
      });
    } else {
      if (previousStatus && previousStatus !== row.status) {
        interactions.unshift({
          id: makeUuid(),
          enquiry_id: row.id,
          branch_id: row.branch_id,
          interaction_type: "stage_change",
          summary: `Stage changed from ${previousStatus} to ${row.status}.`,
          from_status: previousStatus,
          to_status: row.status,
          actor_user_id: actor.userId,
          actor_name: actor.actorName,
          created_at: now,
        });
      }
      if (previousAssignee && previousAssignee !== row.assigned_to) {
        interactions.unshift({
          id: makeUuid(),
          enquiry_id: row.id,
          branch_id: row.branch_id,
          interaction_type: "assignment",
          summary: `Counsellor reassigned from ${previousAssignee} to ${row.assigned_to}.`,
          actor_user_id: actor.userId,
          actor_name: actor.actorName,
          created_at: now,
        });
      }
    }
  });

  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    entity_type: "enquiry",
    entity_id: row.id,
    action: isEdit ? "enquiry_updated" : "enquiry_created",
    summary: isEdit
      ? `Updated enquiry ${row.enquiry_no} (${row.student_name}) · Stage: ${row.status}`
      : `Created enquiry ${row.enquiry_no} for ${row.student_name} (${row.applying_grade})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
    metadata: { enquiry_no: row.enquiry_no, status: row.status },
  });

  return row;
}

export function archiveOrCloseEnquiry(
  opts: {
    enquiryId: string;
    mode: "archive" | "close" | "reopen";
    reason?: string;
    closeStatus?: EnquiryStatus;
  },
  actorCtx?: AdmissionsActorContext,
): AdmissionEnquiry {
  const dbSnap = erpRepo.getDatabase();
  const target = dbSnap.tables.enquiries.find((e) => e.id === opts.enquiryId);
  if (!target) throw new Error("Enquiry not found.");

  const actor = assertAdmissionsActor({
    actor: actorCtx,
    permission: "manage_enquiries",
    branchId: target.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: AdmissionEnquiry;

  erpRepo.updateDatabase((db) => {
    const enq = db.tables.enquiries.find((e) => e.id === opts.enquiryId);
    if (!enq) throw new Error("Enquiry not found.");
    const prev = enq.status;
    if (opts.mode === "archive") {
      enq.archived = true;
      enq.closed_reason = opts.reason?.trim() || enq.closed_reason || "Archived by staff";
    } else if (opts.mode === "close") {
      enq.status = opts.closeStatus || "Not Interested";
      enq.closed_reason = opts.reason?.trim() || "Closed";
    } else {
      enq.archived = false;
      if (isTerminalEnquiryStatus(enq.status) && !isConvertedEnquiryStatus(enq.status)) {
        enq.status = "Follow-up Scheduled";
      }
      enq.closed_reason = null;
    }
    enq.updated_at = now;
    updated = { ...enq };

    const interactions = (db.tables.admission_interactions ??= []);
    interactions.unshift({
      id: makeUuid(),
      enquiry_id: enq.id,
      branch_id: enq.branch_id,
      interaction_type: "archive",
      summary:
        opts.mode === "archive"
          ? `Enquiry archived${opts.reason ? `: ${opts.reason.trim()}` : "."}`
          : opts.mode === "close"
            ? `Enquiry closed (${enq.status})${opts.reason ? `: ${opts.reason.trim()}` : "."}`
            : "Enquiry reopened to active pipeline.",
      from_status: prev,
      to_status: enq.status,
      actor_user_id: actor.userId,
      actor_name: actor.actorName,
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "enquiry",
    entity_id: updated.id,
    action: `enquiry_${opts.mode}`,
    summary: `${opts.mode.toUpperCase()} enquiry ${updated.enquiry_no} (${updated.student_name})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return updated;
}

/* ---------------- Follow-up Queue & Interactions ---------------- */

export interface FollowUpWithEnquiry extends EnquiryFollowUp {
  enquiry: AdmissionEnquiry | null;
  effectiveDueDate: string | null;
  isOverdue: boolean;
  isDueToday: boolean;
  isUpcoming: boolean;
  isCompleted: boolean;
}

export function listFollowUpsCategorized(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  enquiryId?: string;
  counsellor?: string;
}): {
  today: FollowUpWithEnquiry[];
  upcoming: FollowUpWithEnquiry[];
  overdue: FollowUpWithEnquiry[];
  completed: FollowUpWithEnquiry[];
  history: FollowUpWithEnquiry[];
  byCounsellor: { counsellor: string; pending: number; overdue: number; completed: number }[];
  todayIso: string;
} {
  const actor = assertAdmissionsActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_enquiries",
  });
  const db = erpRepo.getDatabase();
  const scope = resolveScope(actor.userId, opts.branchId);
  const todayIso = getTodayInTimeZone(getSchoolTimezone(db)).iso;
  const enquiryMap = new Map((db.tables.enquiries ?? []).map((e) => [e.id, e]));

  const rows: FollowUpWithEnquiry[] = (db.tables.enquiry_followups ?? [])
    .filter((f) => {
      if (scope !== null && !scope.includes(f.branch_id)) return false;
      if (opts.enquiryId && f.enquiry_id !== opts.enquiryId) return false;
      const enq = enquiryMap.get(f.enquiry_id) ?? null;
      if (enq?.archived) return false;
      if (opts.counsellor && opts.counsellor !== "all") {
        const owner = f.assigned_to || enq?.assigned_to || f.recorded_by;
        if (owner !== opts.counsellor) return false;
      }
      return true;
    })
    .map((f) => {
      const enq = enquiryMap.get(f.enquiry_id) ?? null;
      const effectiveDueDate = f.next_followup_date || null;
      const isCompleted =
        f.status === "completed" || (enq ? isTerminalEnquiryStatus(enq.status) : false);
      const isOverdue = Boolean(!isCompleted && effectiveDueDate && effectiveDueDate < todayIso);
      const isDueToday = Boolean(!isCompleted && effectiveDueDate && effectiveDueDate === todayIso);
      const isUpcoming = Boolean(!isCompleted && effectiveDueDate && effectiveDueDate > todayIso);

      return {
        ...f,
        enquiry: enq,
        effectiveDueDate,
        isOverdue,
        isDueToday,
        isUpcoming,
        isCompleted,
      };
    })
    .sort((a, b) => {
      const da = a.effectiveDueDate || a.followup_date;
      const dbDate = b.effectiveDueDate || b.followup_date;
      return da.localeCompare(dbDate);
    });

  const counsellorStats = new Map<
    string,
    { pending: number; overdue: number; completed: number }
  >();
  for (const r of rows) {
    const name = r.assigned_to || r.enquiry?.assigned_to || r.recorded_by || "Unassigned";
    const cur = counsellorStats.get(name) ?? { pending: 0, overdue: 0, completed: 0 };
    if (r.isCompleted) cur.completed++;
    else {
      cur.pending++;
      if (r.isOverdue) cur.overdue++;
    }
    counsellorStats.set(name, cur);
  }

  return {
    today: rows.filter((r) => r.isDueToday),
    upcoming: rows.filter((r) => r.isUpcoming),
    overdue: rows.filter((r) => r.isOverdue),
    completed: rows
      .filter((r) => r.isCompleted)
      .sort((a, b) => b.followup_date.localeCompare(a.followup_date)),
    history: [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    byCounsellor: Array.from(counsellorStats.entries())
      .map(([counsellor, stats]) => ({ counsellor, ...stats }))
      .sort((a, b) => b.overdue - a.overdue || b.pending - a.pending),
    todayIso,
  };
}

export function addEnquiryFollowUpRecord(
  input: {
    enquiry_id: string;
    branch_id: string;
    followup_date: string;
    followup_time?: string | null;
    next_followup_date: string | null;
    mode: "Call" | "Campus Visit" | "Email" | "Message";
    summary: string;
    outcome?: string | null;
    status_after: EnquiryStatus;
    status?: "pending" | "completed";
    assigned_to?: string | null;
    recorded_by: string;
  },
  actorCtx?: AdmissionsActorContext,
): EnquiryFollowUp {
  const dbSnapshot = erpRepo.getDatabase();
  const enqSnapshot = dbSnapshot.tables.enquiries.find((e) => e.id === input.enquiry_id);
  const targetBranchId = enqSnapshot?.branch_id ?? input.branch_id;
  const actor = assertAdmissionsActor({
    actor: actorCtx,
    permission: "manage_enquiries",
    branchId: targetBranchId,
  });
  if (enqSnapshot && input.branch_id && enqSnapshot.branch_id !== input.branch_id) {
    throw new Error("Follow-up branch mismatch with enquiry.");
  }
  const now = new Date().toISOString();
  const fu: EnquiryFollowUp = {
    id: makeUuid(),
    enquiry_id: input.enquiry_id,
    branch_id: targetBranchId,
    followup_date: input.followup_date,
    followup_time: input.followup_time ?? null,
    next_followup_date: input.next_followup_date,
    mode: input.mode,
    summary: input.summary.trim(),
    outcome: input.outcome?.trim() || null,
    status_after: input.status_after,
    status: input.status ?? (input.next_followup_date ? "pending" : "completed"),
    completed_at: input.status === "completed" ? now : null,
    assigned_to: input.assigned_to ?? enqSnapshot?.assigned_to ?? actor.actorName,
    recorded_by: input.recorded_by || actor.actorName,
    created_at: now,
  };

  erpRepo.updateDatabase((db) => {
    db.tables.enquiry_followups.unshift(fu);
    const enq = db.tables.enquiries.find((e) => e.id === input.enquiry_id);
    if (enq) {
      const prevStatus = enq.status;
      enq.status = input.status_after;
      if (input.next_followup_date !== undefined) {
        enq.next_followup_date = input.next_followup_date;
      }
      enq.updated_at = now;

      const interactions = (db.tables.admission_interactions ??= []);
      interactions.unshift({
        id: makeUuid(),
        enquiry_id: enq.id,
        branch_id: targetBranchId,
        interaction_type:
          input.mode === "Campus Visit" ? "visit" : input.mode === "Email" ? "email" : "call",
        summary: fu.summary + (fu.outcome ? ` · Outcome: ${fu.outcome}` : ""),
        from_status: prevStatus,
        to_status: input.status_after,
        actor_user_id: actor.userId,
        actor_name: actor.actorName,
        created_at: now,
      });
    }
    if (fu.next_followup_date) {
      db.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: targetBranchId,
        user_id: null,
        target_roles: ["campus_admin", "system_admin"],
        category: "enquiry",
        title: `Follow-up Scheduled: ${enq?.student_name ?? "Prospect"}`,
        message: `${fu.next_followup_date} (${fu.mode}) · Assigned: ${fu.assigned_to ?? actor.actorName}`,
        link_to: "/staff-portal/enquiry",
        entity_id: fu.enquiry_id,
        read_by: [],
        created_at: now,
      });
    }
  });

  erpRepo.recordAuditLog({
    branch_id: targetBranchId,
    entity_type: "followup",
    entity_id: fu.id,
    action: "followup_logged",
    summary: `Logged ${fu.mode} follow-up for ${enqSnapshot?.enquiry_no ?? input.enquiry_id} → ${fu.status_after}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return fu;
}

export function completeFollowUpRecord(
  opts: {
    followupId: string;
    outcome?: string;
    statusAfter?: EnquiryStatus;
  },
  actorCtx?: AdmissionsActorContext,
): EnquiryFollowUp {
  const dbSnap = erpRepo.getDatabase();
  const existing = dbSnap.tables.enquiry_followups.find((f) => f.id === opts.followupId);
  if (!existing) throw new Error("Follow-up not found.");

  const actor = assertAdmissionsActor({
    actor: actorCtx,
    permission: "manage_enquiries",
    branchId: existing.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: EnquiryFollowUp;

  erpRepo.updateDatabase((db) => {
    const fu = db.tables.enquiry_followups.find((f) => f.id === opts.followupId);
    if (!fu) throw new Error("Follow-up not found.");
    fu.status = "completed";
    fu.completed_at = now;
    if (opts.outcome?.trim()) fu.outcome = opts.outcome.trim();
    if (opts.statusAfter) fu.status_after = opts.statusAfter;
    updated = { ...fu };

    const enq = db.tables.enquiries.find((e) => e.id === fu.enquiry_id);
    if (enq && opts.statusAfter) {
      enq.status = opts.statusAfter;
      enq.updated_at = now;
    }

    const interactions = (db.tables.admission_interactions ??= []);
    interactions.unshift({
      id: makeUuid(),
      enquiry_id: fu.enquiry_id,
      branch_id: fu.branch_id,
      interaction_type: "call",
      summary: `Follow-up completed${fu.outcome ? `: ${fu.outcome}` : "."}`,
      actor_user_id: actor.userId,
      actor_name: actor.actorName,
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "followup",
    entity_id: updated.id,
    action: "followup_completed",
    summary: `Completed follow-up ${updated.id} (${updated.outcome || updated.summary})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return updated;
}

export function listEnquiryInteractions(opts: {
  enquiryId: string;
  userId?: string | null;
  roles?: AppRole[];
}): AdmissionInteraction[] {
  const db = erpRepo.getDatabase();
  const enq = db.tables.enquiries.find((e) => e.id === opts.enquiryId);
  assertAdmissionsActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_enquiries",
    branchId: enq?.branch_id,
  });
  return (db.tables.admission_interactions ?? [])
    .filter((i) => i.enquiry_id === opts.enquiryId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/* ---------------- Admission Conversion -> Student Record ---------------- */

export function convertEnquiryToStudent(
  input: {
    enquiryId: string;
    classId: string;
    admissionNo?: string;
    rollNo?: number;
    dob?: string | null;
    gender?: string | null;
    house?: string | null;
    allowDuplicateStudent?: boolean;
  },
  actorCtx?: AdmissionsActorContext,
): { student: StudentRow; enquiry: AdmissionEnquiry } {
  const dbSnap = erpRepo.getDatabase();
  const enqSnap = dbSnap.tables.enquiries.find((e) => e.id === input.enquiryId);
  if (!enqSnap) throw new Error("Enquiry not found.");

  const actor = assertAdmissionsActor({
    actor: actorCtx,
    permission: "manage_enquiries",
    branchId: enqSnap.branch_id,
  });

  const canCreateStudent =
    hasRolePermission(actor.roles, "manage_students_master") ||
    actor.roles.includes("campus_admin") ||
    actor.roles.includes("system_admin");
  if (!canCreateStudent) {
    throw new Error(
      "Forbidden: student admission conversion requires student master or campus admin permission.",
    );
  }

  if (enqSnap.converted_student_id) {
    const existingStudent = dbSnap.tables.students.find(
      (s) => s.id === enqSnap.converted_student_id,
    );
    if (existingStudent) {
      throw new Error(
        `Enquiry ${enqSnap.enquiry_no} has already been converted to student ${existingStudent.full_name} (${existingStudent.admission_no}).`,
      );
    }
  }

  const cls = dbSnap.tables.classes.find((c) => c.id === input.classId);
  if (!cls) throw new Error("Target class & section not found.");
  if (cls.campus_id !== enqSnap.branch_id) {
    throw new Error("Selected class belongs to a different campus than the enquiry.");
  }

  const cleanStudentName = enqSnap.student_name.replace(/\s*\(Sample\)\s*/gi, "").trim();
  const normStudent = normalizePersonName(cleanStudentName);
  const normPhone = normalizePhoneDigits(enqSnap.parent_phone);
  const requestedAdmNo = input.admissionNo?.trim() || "";

  if (!input.allowDuplicateStudent) {
    const dupStudent = dbSnap.tables.students.find((s) => {
      const sBranch =
        s.campus_id ?? dbSnap.tables.classes.find((c) => c.id === s.class_id)?.campus_id;
      if (sBranch !== enqSnap.branch_id) return false;
      if (requestedAdmNo && s.admission_no.toLowerCase() === requestedAdmNo.toLowerCase())
        return true;
      if (
        normalizePersonName(s.full_name) === normStudent &&
        ((normPhone && normalizePhoneDigits(s.father_phone) === normPhone) ||
          (input.dob && s.dob && s.dob === input.dob))
      ) {
        return true;
      }
      return false;
    });
    if (dupStudent) {
      throw new Error(
        `Duplicate student detected (${dupStudent.full_name} · ${dupStudent.admission_no}). Review existing student record before converting.`,
      );
    }
  }

  const branchCode = dbSnap.tables.campuses.find((b) => b.id === enqSnap.branch_id)?.code || "CHV";
  const existingClassStudents = dbSnap.tables.students.filter((s) => s.class_id === cls.id);
  const maxRoll = existingClassStudents.reduce(
    (max, s) => Math.max(max, Number(s.roll_no) || 0),
    0,
  );
  const rollNo = input.rollNo && input.rollNo > 0 ? input.rollNo : maxRoll + 1;
  const admNo =
    requestedAdmNo ||
    `${branchCode}-S${String(dbSnap.tables.students.length + 101).padStart(5, "0")}`;

  const now = new Date().toISOString();
  const studentId = makeUuid();

  const newStudent: StudentRow = {
    id: studentId,
    class_id: cls.id,
    campus_id: enqSnap.branch_id,
    user_id: null,
    full_name: cleanStudentName,
    roll_no: rollNo,
    admission_no: admNo,
    dob: input.dob || null,
    gender: input.gender || null,
    blood_group: null,
    house: input.house || "Challengers",
    academic_year: enqSnap.academic_year || cls.academic_year || "2026-27",
    academic_group: "General",
    status: "active",
    converted_from_enquiry_id: enqSnap.id,
    activities: [],
    transport_route: null,
    transport_mode: null,
    father_name: enqSnap.parent_name,
    father_phone: enqSnap.parent_phone,
    father_email: enqSnap.parent_email || null,
    father_occupation: null,
    mother_name: null,
    mother_phone: null,
    mother_email: null,
    mother_occupation: null,
    address: null,
    photo_url: null,
    is_portal_demo: false,
    created_at: now,
    updated_at: now,
  };

  let updatedEnquiry!: AdmissionEnquiry;

  erpRepo.updateDatabase((db) => {
    db.tables.students.push(newStudent);
    db.tables.student_enrollments.push({
      id: makeUuid(),
      class_id: cls.id,
      student_id: studentId,
      created_at: now,
    });

    const enq = db.tables.enquiries.find((e) => e.id === input.enquiryId);
    if (!enq) throw new Error("Enquiry not found.");
    const prevStatus = enq.status;
    enq.status = "Admission Confirmed";
    enq.converted_student_id = studentId;
    enq.converted_at = now;
    enq.updated_at = now;
    updatedEnquiry = { ...enq };

    // Mark open follow-ups for this enquiry as completed
    for (const fu of db.tables.enquiry_followups ?? []) {
      if (fu.enquiry_id === enq.id && fu.status !== "completed") {
        fu.status = "completed";
        fu.completed_at = now;
        fu.outcome = fu.outcome || `Converted to student ${admNo}`;
      }
    }

    const interactions = (db.tables.admission_interactions ??= []);
    interactions.unshift({
      id: makeUuid(),
      enquiry_id: enq.id,
      branch_id: enq.branch_id,
      interaction_type: "conversion",
      summary: `Converted to Student ${newStudent.full_name} (${admNo}) in Class ${cls.grade}-${cls.section}.`,
      from_status: prevStatus,
      to_status: "Admission Confirmed",
      actor_user_id: actor.userId,
      actor_name: actor.actorName,
      created_at: now,
    });

    const branch = db.tables.campuses.find((c) => c.id === enq.branch_id);
    if (branch) {
      branch.enrolled_students = (branch.enrolled_students || 0) + 1;
    }
  });

  erpRepo.recordAuditLog({
    branch_id: enqSnap.branch_id,
    entity_type: "enquiry",
    entity_id: enqSnap.id,
    action: "enquiry_converted_to_student",
    summary: `Converted ${enqSnap.enquiry_no} (${newStudent.full_name}) → Student ${admNo} in Class ${cls.grade}-${cls.section}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
    metadata: { student_id: studentId, admission_no: admNo, class_id: cls.id },
  });

  return { student: newStudent, enquiry: updatedEnquiry };
}

/* ---------------- Analytics & Audit Trail ---------------- */

export function getAdmissionsAnalytics(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  academicYear?: string;
}) {
  const actor = assertAdmissionsActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_enquiries",
  });
  const db = erpRepo.getDatabase();
  const scope = resolveScope(actor.userId, opts.branchId);
  const todayIso = getTodayInTimeZone(getSchoolTimezone(db)).iso;
  const stages = listAdmissionStages();

  const enquiries = (db.tables.enquiries ?? []).filter((e) => {
    if (scope !== null && !scope.includes(e.branch_id)) return false;
    if (e.archived) return false;
    if (opts.academicYear && opts.academicYear !== "all" && e.academic_year !== opts.academicYear) {
      return false;
    }
    return true;
  });

  const followUps = listFollowUpsCategorized({
    userId: opts.userId,
    roles: opts.roles,
    branchId: opts.branchId,
  });

  const total = enquiries.length;
  const newCount = enquiries.filter(
    (e) => e.status === "New" || e.status === "Enquiry Received",
  ).length;
  const confirmedCount = enquiries.filter((e) => isConvertedEnquiryStatus(e.status, stages)).length;
  const closedLostCount = enquiries.filter(
    (e) => isTerminalEnquiryStatus(e.status, stages) && !isConvertedEnquiryStatus(e.status, stages),
  ).length;
  const inProgressCount = Math.max(0, total - confirmedCount - closedLostCount);
  const conversionRatePct = total > 0 ? Math.round((confirmedCount / total) * 100) : 0;

  // Due today & overdue from follow-ups + enquiry.next_followup_date fallback
  const dueTodayIds = new Set(followUps.today.map((f) => f.enquiry_id));
  const overdueIds = new Set(followUps.overdue.map((f) => f.enquiry_id));
  for (const e of enquiries) {
    if (isTerminalEnquiryStatus(e.status, stages)) continue;
    if (e.next_followup_date === todayIso) dueTodayIds.add(e.id);
    else if (e.next_followup_date && e.next_followup_date < todayIso) overdueIds.add(e.id);
  }

  const bySourceMap = new Map<string, number>();
  const byGradeMap = new Map<string, number>();
  const byBranchMap = new Map<string, number>();
  const byStageMap = new Map<string, number>();

  for (const e of enquiries) {
    bySourceMap.set(e.source, (bySourceMap.get(e.source) ?? 0) + 1);
    byGradeMap.set(e.applying_grade, (byGradeMap.get(e.applying_grade) ?? 0) + 1);
    byBranchMap.set(e.branch_id, (byBranchMap.get(e.branch_id) ?? 0) + 1);
    const stageLabel = getCanonicalStageLabel(e.status);
    byStageMap.set(stageLabel, (byStageMap.get(stageLabel) ?? 0) + 1);
  }

  const branchNameMap = new Map(db.tables.campuses.map((b) => [b.id, b.name]));

  return {
    todayIso,
    kpis: {
      total,
      newCount,
      dueTodayCount: dueTodayIds.size,
      overdueCount: overdueIds.size,
      inProgressCount,
      confirmedCount,
      closedLostCount,
      conversionRatePct,
    },
    bySource: Array.from(bySourceMap.entries()).map(([source, count]) => ({ source, count })),
    byGrade: Array.from(byGradeMap.entries()).map(([grade, count]) => ({ grade, count })),
    byBranch: Array.from(byBranchMap.entries()).map(([branchId, count]) => ({
      branchId,
      branchName: branchNameMap.get(branchId) ?? branchId,
      count,
    })),
    byStage: Array.from(byStageMap.entries()).map(([stage, count]) => ({ stage, count })),
  };
}

export function listAdmissionsAuditLogs(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  limit?: number;
}): AuditLogEntry[] {
  const actor = assertAdmissionsActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_enquiries",
  });
  const db = erpRepo.getDatabase();
  const scope = resolveScope(actor.userId, opts.branchId);
  return (db.tables.audit_logs ?? [])
    .filter((log) => {
      if (log.branch_id && scope !== null && !scope.includes(log.branch_id)) return false;
      return (
        log.entity_type === "enquiry" ||
        log.entity_type === "followup" ||
        log.entity_type === "admission_stage" ||
        log.entity_type === "student"
      );
    })
    .slice(0, opts.limit ?? 100);
}
