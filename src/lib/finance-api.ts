import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import { hasRolePermission } from "@/lib/permissions";
import { isStudentActive } from "@/lib/attendance-reconciliation";
import { getSchoolTimezone, getTodayInTimeZone } from "@/lib/date-timezone";
import type {
  AppRole,
  CafeteriaBookletPurchaseRequest,
  FeeConcessionRecord,
  FeeLedgerEntry,
  FeePaymentMode,
  FeePlan,
  FeePlanInstallmentTemplate,
  FeeReceiptRecord,
  FeeRefundAdjustmentRecord,
  FeeStructureItem,
  FeeTransaction,
  FinanceCategoryConfig,
  FinanceConfig,
  FinanceConcessionCategoryConfig,
  FeeFollowupLog,
  FinancePaymentMethodConfig,
  FinanceReconciliationStatus,
  FinanceReminderTemplateConfig,
  PermissionKey,
  StoredAttachmentMeta,
  StudentFeeObligation,
  StudentFeeObligationInstallment,
  StudentRow,
  TransportFeeRule,
} from "@/lib/storage/types";

export const financeQk = {
  all: ["finance"] as const,
  config: () => ["finance", "config"] as const,
  plans: (branchId?: string | null, ay?: string) =>
    ["finance", "plans", branchId ?? "all", ay ?? "all"] as const,
  accounts: (branchId?: string | null, ay?: string) =>
    ["finance", "accounts", branchId ?? "all", ay ?? "all"] as const,
  account: (studentId: string, ay?: string) =>
    ["finance", "account", studentId, ay ?? "all"] as const,
  transactions: (branchId?: string | null, ay?: string) =>
    ["finance", "transactions", branchId ?? "all", ay ?? "all"] as const,
  receipts: (branchId?: string | null) => ["finance", "receipts", branchId ?? "all"] as const,
  concessions: (branchId?: string | null) => ["finance", "concessions", branchId ?? "all"] as const,
  refunds: (branchId?: string | null) => ["finance", "refunds", branchId ?? "all"] as const,
  followups: (branchId?: string | null) => ["finance", "followups", branchId ?? "all"] as const,
  transportRules: (branchId?: string | null) =>
    ["finance", "transport-rules", branchId ?? "all"] as const,
  dashboard: (branchId?: string | null, ay?: string) =>
    ["finance", "dashboard", branchId ?? "all", ay ?? "all"] as const,
  report: (reportId: FinanceReportId, branchId?: string | null, ay?: string) =>
    ["finance", "report", reportId, branchId ?? "all", ay ?? "all"] as const,
};

export interface FinanceActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

export function subscribeFinanceUpdates(callback: () => void): () => void {
  return erpRepo.subscribeDatabase(callback);
}

/* ---------------- Precision, Sanitization & Validation Helpers ---------------- */

export function roundInr(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatCurrencyInr(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `₹${roundInr(value).toLocaleString("en-IN")}`;
}

function assertPositiveAmount(amount: number, label = "Amount"): number {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    throw new Error(`${label} must be a valid positive number greater than 0.`);
  }
  return roundInr(amount);
}

function getTodayIso(): string {
  const db = erpRepo.getDatabase();
  return getTodayInTimeZone(getSchoolTimezone(db)).iso;
}

function getActorName(userId: string): string {
  const prof = erpRepo.getProfile(userId);
  if (prof?.full_name) return prof.full_name;
  const user = erpRepo.getDatabase().users.find((u) => u.id === userId);
  return (user?.user_metadata?.full_name as string | undefined) || user?.email || "Staff User";
}

function resolveBranchScope(userId: string, requestedBranchId?: string | null): string[] | null {
  const authorized = erpRepo.getAuthorizedBranchIds(userId);
  if (requestedBranchId && requestedBranchId !== "all") {
    if (authorized !== null && !authorized.includes(requestedBranchId)) {
      throw new Error("Forbidden: requested branch is outside your authorized scope.");
    }
    return [requestedBranchId];
  }
  return authorized;
}

function assertFinanceStaffActor(opts: {
  actor?: FinanceActorContext;
  permission?: PermissionKey | PermissionKey[];
  branchId?: string | null;
}): { userId: string; roles: AppRole[]; actorName: string } {
  const userId =
    opts.actor?.userId !== undefined ? opts.actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for Finance operations.");
  }
  const roles = opts.actor?.roles ?? erpRepo.getUserRoles(userId);
  if (roles.length === 0 || roles.every((r) => r === "student" || r === "parent")) {
    throw new Error("Permission denied: finance or administration staff access required.");
  }
  if (opts.permission) {
    const perms = Array.isArray(opts.permission) ? opts.permission : [opts.permission];
    if (!perms.some((p) => hasRolePermission(roles, p))) {
      throw new Error(`Permission denied: missing ${perms.join(" or ")} authorization.`);
    }
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(userId) !== null) {
        throw new Error("Forbidden: organization-wide finance access required.");
      }
    } else if (!erpRepo.canAccessBranch(userId, opts.branchId)) {
      throw new Error("Forbidden: cross-branch finance access denied.");
    }
  }
  return { userId, roles, actorName: getActorName(userId) };
}

function resolveAuthenticatedStudentRow(userId: string): StudentRow | null {
  const db = erpRepo.getDatabase();
  const profile = erpRepo.getProfile(userId);
  return (
    db.tables.students.find(
      (s) => s.user_id === userId || (profile?.student_id && s.admission_no === profile.student_id),
    ) ?? null
  );
}

function assertStudentOrStaffAccess(
  studentId: string,
  actor?: FinanceActorContext,
): { student: StudentRow; branchId: string; isStudentSelf: boolean } {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required to view student financial details.");
  }
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  const db = erpRepo.getDatabase();
  const student = db.tables.students.find((s) => s.id === studentId);
  if (!student) {
    throw new Error("Student record not found.");
  }
  const cls = db.tables.classes.find((c) => c.id === student.class_id);
  const branchId = student.campus_id ?? cls?.campus_id ?? "";

  const isStaff = roles.some((r) => r !== "student" && r !== "parent");
  if (isStaff && hasRolePermission(roles, "manage_fees")) {
    if (branchId && !erpRepo.canAccessBranch(userId, branchId)) {
      throw new Error("Forbidden: cross-branch student financial access denied.");
    }
    return { student, branchId, isStudentSelf: false };
  }

  if (roles.includes("parent")) {
    const linked = erpRepo.getLinkedStudentRecordsForParent(userId, "view_fees");
    if (linked.some((s) => s.id === studentId)) {
      return { student, branchId, isStudentSelf: false };
    }
  }

  const ownRow = resolveAuthenticatedStudentRow(userId);
  if (!ownRow || ownRow.id !== studentId) {
    throw new Error("Forbidden: you can only view your own student fee account.");
  }
  return { student, branchId, isStudentSelf: true };
}

function nextLedgerCode(db: ReturnType<typeof erpRepo.getDatabase>): string {
  const year = new Date().getFullYear();
  const maxSeq = (db.tables.fee_ledger_entries ?? []).reduce((max, e) => {
    const m = /-(\d+)$/.exec(e.tx_code ?? "");
    const n = m ? Number(m[1]) : 0;
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `LED-${year}-${String(maxSeq + 1).padStart(4, "0")}`;
}

function nextReceiptNumber(
  db: ReturnType<typeof erpRepo.getDatabase>,
  prefixOverride?: string,
): string {
  const cfg = db.tables.finance_configs?.[0];
  const prefix = (prefixOverride || cfg?.receipt_prefix || "RCP-CHV").trim();
  const sep = cfg?.receipt_separator ?? "-";
  let seq = cfg?.next_receipt_seq ?? 2605;
  const existingSet = new Set([
    ...(db.tables.fee_transactions ?? []).map((t) => t.receipt_no),
    ...(db.tables.fee_receipts ?? []).map((r) => r.receipt_no),
  ]);
  let candidate = `${prefix}${sep}${seq}`;
  while (existingSet.has(candidate)) {
    seq += 1;
    candidate = `${prefix}${sep}${seq}`;
  }
  if (cfg) {
    cfg.next_receipt_seq = seq + 1;
  }
  return candidate;
}

function diffDaysIso(dueIso: string, refIso: string): number {
  const [dy, dm, dd] = dueIso.slice(0, 10).split("-").map(Number);
  const [ry, rm, rd] = refIso.slice(0, 10).split("-").map(Number);
  if (!dy || !dm || !dd || !ry || !rm || !rd) return 0;
  const dueUtc = Date.UTC(dy, dm - 1, dd);
  const refUtc = Date.UTC(ry, rm - 1, rd);
  return Math.floor((refUtc - dueUtc) / 86_400_000);
}

/* ---------------- Finance Configuration Management ---------------- */

export function getFinanceConfig(): FinanceConfig {
  const db = erpRepo.getDatabase();
  return (
    db.tables.finance_configs?.[0] ?? {
      id: "fin-cfg-default",
      organisation_id: db.organisation.id,
      receipt_prefix: "RCP-CHV",
      receipt_separator: "-",
      next_receipt_seq: 2605,
      academic_years: ["2025-26", "2026-27", "2027-28"],
      student_categories: ["All Students", "Day Scholar", "Bus Subscriber"],
      categories: [],
      payment_methods: [],
      concession_categories: [],
      installment_presets: [],
      reminder_templates: [],
      approval_required_for_concessions: true,
      approval_required_for_refunds: true,
      allow_partial_payments_default: true,
      policy_disclaimer: "Configurable ERP fee rules — sample defaults require school approval.",
      updated_at: new Date().toISOString(),
      updated_by: "System",
    }
  );
}

export function saveFinanceConfig(
  patch: Partial<
    Pick<
      FinanceConfig,
      | "receipt_prefix"
      | "receipt_separator"
      | "next_receipt_seq"
      | "academic_years"
      | "student_categories"
      | "approval_required_for_concessions"
      | "approval_required_for_refunds"
      | "allow_partial_payments_default"
      | "policy_disclaimer"
    >
  >,
  actorCtx?: FinanceActorContext,
): FinanceConfig {
  const actor = assertFinanceStaffActor({ actor: actorCtx, permission: "manage_fees" });
  const now = new Date().toISOString();
  let updated!: FinanceConfig;
  erpRepo.updateDatabase((db) => {
    const current = db.tables.finance_configs[0] ?? getFinanceConfig();
    updated = {
      ...current,
      ...patch,
      receipt_prefix: (patch.receipt_prefix ?? current.receipt_prefix).trim() || "RCP-CHV",
      receipt_separator: patch.receipt_separator ?? current.receipt_separator ?? "-",
      next_receipt_seq:
        patch.next_receipt_seq && Number.isFinite(patch.next_receipt_seq)
          ? Math.max(1, Math.floor(patch.next_receipt_seq))
          : current.next_receipt_seq,
      updated_at: now,
      updated_by: actor.actorName,
    };
    db.tables.finance_configs = [updated];
  });
  erpRepo.recordAuditLog({
    branch_id: null,
    entity_type: "finance_config",
    entity_id: updated.id,
    action: "finance_config_updated",
    summary: `Updated institutional finance settings (Receipt prefix: ${updated.receipt_prefix})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return updated;
}

export function saveFinanceCategory(
  input: Omit<FinanceCategoryConfig, "id"> & { id?: string },
  actorCtx?: FinanceActorContext,
): FinanceCategoryConfig {
  const actor = assertFinanceStaffActor({ actor: actorCtx, permission: "manage_fees" });
  if (!input.name.trim() || !input.code.trim()) {
    throw new Error("Fee category name and code are required.");
  }
  const now = new Date().toISOString();
  const row: FinanceCategoryConfig = {
    id: input.id ?? `fcat-${makeUuid().slice(0, 8)}`,
    name: input.name.trim(),
    code: input.code.trim().toUpperCase(),
    description: input.description.trim(),
    refundable: Boolean(input.refundable),
    recurring: Boolean(input.recurring),
    active: input.archived ? false : Boolean(input.active),
    archived: Boolean(input.archived),
  };
  erpRepo.updateDatabase((db) => {
    const cfg = db.tables.finance_configs[0] ?? getFinanceConfig();
    const list = [...(cfg.categories ?? [])];
    const idx = list.findIndex((c) => c.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
    cfg.categories = list;
    cfg.updated_at = now;
    cfg.updated_by = actor.actorName;
    db.tables.finance_configs = [cfg];
  });
  erpRepo.recordAuditLog({
    branch_id: null,
    entity_type: "finance_config",
    entity_id: row.id,
    action: input.id ? "fee_category_updated" : "fee_category_created",
    summary: `${input.id ? "Updated" : "Created"} fee category "${row.name}" (${row.code})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

export function savePaymentMethodConfig(
  input: FinancePaymentMethodConfig,
  actorCtx?: FinanceActorContext,
): FinancePaymentMethodConfig {
  const actor = assertFinanceStaffActor({ actor: actorCtx, permission: "manage_fees" });
  const now = new Date().toISOString();
  const row: FinancePaymentMethodConfig = {
    ...input,
    label: input.label.trim() || input.code,
  };
  erpRepo.updateDatabase((db) => {
    const cfg = db.tables.finance_configs[0] ?? getFinanceConfig();
    const list = [...(cfg.payment_methods ?? [])];
    const idx = list.findIndex((m) => m.id === row.id || m.code === row.code);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
    cfg.payment_methods = list;
    cfg.updated_at = now;
    cfg.updated_by = actor.actorName;
    db.tables.finance_configs = [cfg];
  });
  return row;
}

export function saveConcessionCategoryConfig(
  input: Omit<FinanceConcessionCategoryConfig, "id"> & { id?: string },
  actorCtx?: FinanceActorContext,
): FinanceConcessionCategoryConfig {
  const actor = assertFinanceStaffActor({ actor: actorCtx, permission: "manage_fees" });
  if (!input.label.trim() || !input.code.trim()) {
    throw new Error("Concession category label and code are required.");
  }
  const now = new Date().toISOString();
  const row: FinanceConcessionCategoryConfig = {
    id: input.id ?? `cc-${makeUuid().slice(0, 8)}`,
    code: input.code.trim().toUpperCase(),
    label: input.label.trim(),
    value_type: input.value_type,
    default_value:
      input.default_value !== undefined &&
      input.default_value !== null &&
      Number.isFinite(input.default_value)
        ? roundInr(input.default_value)
        : null,
    requires_approval: Boolean(input.requires_approval),
    active: Boolean(input.active),
  };
  erpRepo.updateDatabase((db) => {
    const cfg = db.tables.finance_configs[0] ?? getFinanceConfig();
    const list = [...(cfg.concession_categories ?? [])];
    const idx = list.findIndex((c) => c.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
    cfg.concession_categories = list;
    cfg.updated_at = now;
    cfg.updated_by = actor.actorName;
    db.tables.finance_configs = [cfg];
  });
  return row;
}

export function saveReminderTemplateConfig(
  input: Omit<FinanceReminderTemplateConfig, "id"> & { id?: string },
  actorCtx?: FinanceActorContext,
): FinanceReminderTemplateConfig {
  const actor = assertFinanceStaffActor({ actor: actorCtx, permission: "manage_fees" });
  if (!input.name.trim() || !input.body_template.trim()) {
    throw new Error("Template name and message body are required.");
  }
  const now = new Date().toISOString();
  const row: FinanceReminderTemplateConfig = {
    id: input.id ?? `rt-${makeUuid().slice(0, 8)}`,
    name: input.name.trim(),
    channel: input.channel,
    subject: input.subject.trim(),
    body_template: input.body_template.trim(),
    active: Boolean(input.active),
  };
  erpRepo.updateDatabase((db) => {
    const cfg = db.tables.finance_configs[0] ?? getFinanceConfig();
    const list = [...(cfg.reminder_templates ?? [])];
    const idx = list.findIndex((t) => t.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
    cfg.reminder_templates = list;
    cfg.updated_at = now;
    cfg.updated_by = actor.actorName;
    db.tables.finance_configs = [cfg];
  });
  return row;
}

/* ---------------- Fee Plans, Structures & Installment Schedules ---------------- */

export function listFeePlans(opts: {
  userId?: string | null;
  branchId?: string | null;
  academicYear?: string | null;
  roles?: AppRole[];
  includeArchived?: boolean;
}): FeePlan[] {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_fees",
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const db = erpRepo.getDatabase();
  return (db.tables.fee_plans ?? [])
    .filter((p) => {
      if (scope !== null && !scope.includes(p.branch_id)) return false;
      if (
        opts.academicYear &&
        opts.academicYear !== "all" &&
        p.academic_year !== opts.academicYear
      ) {
        return false;
      }
      if (!opts.includeArchived && p.archived) return false;
      return true;
    })
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export function saveFeePlan(
  input: Omit<FeePlan, "id" | "created_at" | "updated_at" | "edit_history" | "created_by"> & {
    id?: string;
    edit_summary?: string;
  },
  actorCtx?: FinanceActorContext,
): FeePlan {
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId: input.branch_id,
  });
  if (!input.name.trim()) throw new Error("Fee plan name is required.");
  const amount = assertPositiveAmount(input.amount_inr, "Fee plan amount");

  const installments: FeePlanInstallmentTemplate[] =
    input.schedule_type === "installments" && input.installments.length > 0
      ? input.installments.map((inst, idx) => ({
          id: inst.id || `inst-${makeUuid().slice(0, 8)}`,
          label: inst.label.trim() || `Installment ${idx + 1}`,
          due_date: inst.due_date,
          amount_inr: assertPositiveAmount(inst.amount_inr, `Installment ${idx + 1} amount`),
          sequence: idx + 1,
        }))
      : [
          {
            id: input.installments[0]?.id || `inst-${makeUuid().slice(0, 8)}`,
            label: input.installments[0]?.label?.trim() || `${input.frequency} Full Schedule`,
            due_date: input.installments[0]?.due_date || input.effective_to || getTodayIso(),
            amount_inr: amount,
            sequence: 1,
          },
        ];

  const instTotal = roundInr(installments.reduce((sum, i) => sum + i.amount_inr, 0));
  if (Math.abs(instTotal - amount) > 0.01) {
    throw new Error(
      `Installment total (${formatCurrencyInr(instTotal)}) must equal plan amount (${formatCurrencyInr(amount)}).`,
    );
  }

  const dbSnap = erpRepo.getDatabase();
  const existing = input.id
    ? (dbSnap.tables.fee_plans ?? []).find((p) => p.id === input.id)
    : undefined;
  const now = new Date().toISOString();
  const editHistory = [...(existing?.edit_history ?? [])];
  if (existing) {
    editHistory.unshift({
      edited_at: now,
      edited_by: actor.actorName,
      summary:
        input.edit_summary?.trim() ||
        `Updated "${input.name.trim()}" (${input.academic_year}) · ${formatCurrencyInr(amount)} (${installments.length} installment(s))`,
    });
  }

  const row: FeePlan = {
    ...input,
    id: input.id ?? makeUuid(),
    name: input.name.trim(),
    category_name: input.category_name.trim() || "Tuition",
    grade_band: input.grade_band.trim() || "All Grades",
    student_category: input.student_category.trim() || "All Students",
    applicable_group: input.applicable_group.trim() || input.student_category || "All Students",
    amount_inr: amount,
    installments,
    compulsory: Boolean(input.compulsory),
    installments_permitted: Boolean(input.installments_permitted),
    partial_payment_permitted: Boolean(input.partial_payment_permitted),
    refundable: Boolean(input.refundable),
    recurring: Boolean(input.recurring),
    active: input.archived ? false : Boolean(input.active),
    archived: Boolean(input.archived),
    edit_history: editHistory,
    created_by: existing?.created_by ?? actor.actorName,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };

  // Sync companion legacy FeeStructureItem for seamless backwards compatibility
  const mappedCategory: FeeStructureItem["category"] =
    row.category_name === "Transport" ||
    row.category_name === "Activity" ||
    row.category_name === "Exam" ||
    row.category_name === "Books & Uniform" ||
    row.category_name === "Tuition"
      ? row.category_name
      : "Other";
  const mappedFreq: FeeStructureItem["frequency"] =
    row.frequency === "Monthly" || row.frequency === "Annual" ? row.frequency : "Term";

  const syncedStructure: FeeStructureItem = {
    id: row.id.startsWith("fp-") ? row.id.replace(/^fp-/, "fs-") : `fs-${row.id}`,
    branch_id: row.branch_id,
    academic_year: row.academic_year,
    grade_band: row.grade_band,
    head_name: row.name,
    category: mappedCategory,
    frequency: mappedFreq,
    installment_rule:
      row.installments.length > 1
        ? `${row.installments.length} Configurable Installments`
        : row.installments[0]?.label || row.frequency,
    applicable_group: row.applicable_group,
    amount_inr: row.amount_inr,
    due_date: row.installments[0]?.due_date ?? getTodayIso(),
    effective_from: row.effective_from,
    effective_to: row.effective_to,
    active: row.active && !row.archived,
    school_approved: row.school_approved,
    approval_note: row.approval_note,
    edit_history: row.edit_history,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    const plans = (db.tables.fee_plans ??= []);
    const pIdx = plans.findIndex((p) => p.id === row.id);
    if (pIdx >= 0) plans[pIdx] = row;
    else plans.unshift(row);

    const structs = (db.tables.fee_structures ??= []);
    const sIdx = structs.findIndex((s) => s.id === syncedStructure.id);
    if (sIdx >= 0) structs[sIdx] = syncedStructure;
    else structs.unshift(syncedStructure);
  });

  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    entity_type: "fee_plan",
    entity_id: row.id,
    action: existing ? "fee_plan_updated" : "fee_plan_created",
    summary: `${existing ? "Updated" : "Created"} fee plan "${row.name}" (${formatCurrencyInr(row.amount_inr)})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return row;
}

export function assignFeePlanToStudents(
  input: {
    planId: string;
    studentIds?: string[];
    classIds?: string[];
  },
  actorCtx?: FinanceActorContext,
): { assignedCount: number; skippedCount: number; obligations: StudentFeeObligation[] } {
  const dbSnap = erpRepo.getDatabase();
  const plan = (dbSnap.tables.fee_plans ?? []).find((p) => p.id === input.planId);
  if (!plan) throw new Error("Fee plan not found.");
  if (!plan.active || plan.archived) {
    throw new Error("Inactive or archived fee plans cannot be assigned.");
  }
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId: plan.branch_id,
  });

  const classMap = new Map(dbSnap.tables.classes.map((c) => [c.id, c]));
  const explicitIds = new Set(input.studentIds ?? plan.applicable_student_ids ?? []);
  const targetClassIds = new Set(input.classIds ?? plan.class_ids ?? []);

  const targetStudents = dbSnap.tables.students.filter((st) => {
    if (!isStudentActive(st)) return false;
    const stBranch = st.campus_id ?? classMap.get(st.class_id)?.campus_id ?? null;
    if (stBranch !== plan.branch_id) return false;
    if (explicitIds.size > 0) return explicitIds.has(st.id);
    if (targetClassIds.size > 0) return targetClassIds.has(st.class_id);
    return true;
  });

  if (targetStudents.length === 0) {
    throw new Error("No eligible active students matched the selected fee plan scope.");
  }

  const now = new Date().toISOString();
  const todayIso = getTodayIso();
  const created: StudentFeeObligation[] = [];
  let skippedCount = 0;

  erpRepo.updateDatabase((db) => {
    const obligations = (db.tables.student_fee_obligations ??= []);
    const ledger = (db.tables.fee_ledger_entries ??= []);

    for (const st of targetStudents) {
      const alreadyAssigned = obligations.some(
        (o) =>
          o.status === "active" &&
          o.student_id === st.id &&
          o.fee_plan_id === plan.id &&
          o.academic_year === plan.academic_year,
      );
      if (alreadyAssigned) {
        skippedCount += 1;
        continue;
      }

      const obligationId = makeUuid();
      const instRows: StudentFeeObligationInstallment[] = plan.installments.map((t) => ({
        id: `${obligationId}-${t.id}`,
        label: t.label,
        due_date: t.due_date,
        amount_inr: t.amount_inr,
        paid_inr: 0,
        concession_inr: 0,
        adjusted_inr: 0,
        status: "unpaid",
      }));

      const ob: StudentFeeObligation = {
        id: obligationId,
        branch_id: plan.branch_id,
        academic_year: plan.academic_year,
        student_id: st.id,
        fee_plan_id: plan.id,
        source_type: plan.category_name === "Transport" ? "transport" : "fee_plan",
        fee_category_id: plan.fee_category_id,
        category_name: plan.category_name,
        title: plan.name,
        total_amount_inr: plan.amount_inr,
        compulsory: plan.compulsory,
        installments_permitted: plan.installments_permitted,
        partial_payment_permitted: plan.partial_payment_permitted,
        refundable: plan.refundable,
        installments: instRows,
        status: "active",
        assigned_by: actor.actorName,
        assigned_at: now,
        updated_at: now,
      };
      obligations.push(ob);
      created.push(ob);

      ledger.unshift({
        id: makeUuid(),
        tx_code: nextLedgerCode(db),
        branch_id: plan.branch_id,
        academic_year: plan.academic_year,
        student_id: st.id,
        obligation_id: ob.id,
        installment_id: instRows[0]?.id ?? null,
        transaction_id: null,
        receipt_id: null,
        receipt_no: null,
        fee_category_id: plan.fee_category_id,
        category_name: plan.category_name,
        entry_type: "fee_assignment",
        direction: "debit",
        amount_inr: plan.amount_inr,
        method: null,
        reference_no: null,
        verification_status: "not_applicable",
        reconciliation_status: "matched",
        reconciliation_note: null,
        related_entry_id: null,
        reason: `Assigned fee plan: ${plan.name}`,
        notes: `${instRows.length} installment(s)`,
        recorded_by: actor.actorName,
        recorded_by_user_id: actor.userId,
        verified_by: null,
        verified_at: null,
        occurred_at: todayIso,
        created_at: now,
      });
    }
  });

  if (created.length > 0) {
    erpRepo.recordAuditLog({
      branch_id: plan.branch_id,
      entity_type: "student_fee_account",
      entity_id: plan.id,
      action: "fee_plan_assigned",
      summary: `Assigned "${plan.name}" to ${created.length} student(s) (${skippedCount} already assigned)`,
      actor_user_id: actor.userId,
      actor_name: actor.actorName,
    });
  }

  return { assignedCount: created.length, skippedCount, obligations: created };
}

/* ---------------- Transport Fee Rules & Student Transport Sync ---------------- */

export function listTransportFeeRules(opts: {
  userId?: string | null;
  branchId?: string | null;
  academicYear?: string | null;
  roles?: AppRole[];
}): TransportFeeRule[] {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_fees",
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const db = erpRepo.getDatabase();
  return (db.tables.transport_fee_rules ?? [])
    .filter((r) => {
      if (scope !== null && !scope.includes(r.branch_id)) return false;
      if (
        opts.academicYear &&
        opts.academicYear !== "all" &&
        r.academic_year !== opts.academicYear
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.route_name.localeCompare(b.route_name));
}

export function saveTransportFeeRule(
  input: Omit<TransportFeeRule, "id" | "updated_at" | "updated_by"> & { id?: string },
  actorCtx?: FinanceActorContext,
): TransportFeeRule {
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId: input.branch_id,
  });
  if (!input.route_name.trim()) throw new Error("Transport route name/code is required.");
  const amount = assertPositiveAmount(input.amount_inr, "Transport fee amount");
  const now = new Date().toISOString();
  const row: TransportFeeRule = {
    ...input,
    id: input.id ?? `tfr-${makeUuid().slice(0, 8)}`,
    route_name: input.route_name.trim(),
    amount_inr: amount,
    installments_count: Math.max(1, Math.floor(input.installments_count || 1)),
    updated_by: actor.actorName,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_fee_rules ??= []);
    const idx = list.findIndex((r) => r.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.unshift(row);
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    entity_type: "transport_fee_rule",
    entity_id: row.id,
    action: input.id ? "transport_fee_rule_updated" : "transport_fee_rule_created",
    summary: `${input.id ? "Updated" : "Created"} transport fee rule for route ${row.route_name} (${formatCurrencyInr(row.amount_inr)})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

function matchTransportRule(
  rules: TransportFeeRule[],
  branchId: string,
  academicYear: string,
  route: string | null | undefined,
  mode: StudentRow["transport_mode"],
): TransportFeeRule | null {
  if (!route || !route.trim()) return null;
  const routeNorm = route.trim().toLowerCase();
  const routePrefix = routeNorm.split("·")[0]?.trim() ?? routeNorm;
  return (
    rules.find((r) => {
      if (!r.active || r.branch_id !== branchId || r.academic_year !== academicYear) return false;
      const ruleNorm = r.route_name.trim().toLowerCase();
      const ruleMatch =
        ruleNorm === routeNorm ||
        ruleNorm === routePrefix ||
        routeNorm.startsWith(`${ruleNorm} `) ||
        routeNorm.startsWith(`${ruleNorm}·`);
      if (!ruleMatch) return false;
      if (r.transport_mode === "All Modes") return true;
      return !mode || r.transport_mode === mode;
    }) ?? null
  );
}

export function syncStudentTransportObligation(
  input: { studentId: string; academicYear?: string },
  actorCtx?: FinanceActorContext,
): {
  action: "assigned" | "cancelled" | "unchanged" | "no_rule";
  obligation: StudentFeeObligation | null;
} {
  const dbSnap = erpRepo.getDatabase();
  const student = dbSnap.tables.students.find((s) => s.id === input.studentId);
  if (!student) throw new Error("Student not found.");
  const cls = dbSnap.tables.classes.find((c) => c.id === student.class_id);
  const branchId = student.campus_id ?? cls?.campus_id ?? "";
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: ["manage_fees", "manage_students_master"],
    branchId,
  });
  const ay =
    input.academicYear || student.academic_year || dbSnap.organisation.academic_year || "2026-27";
  const now = new Date().toISOString();
  const todayIso = getTodayIso();

  if (!student.transport_route || !student.transport_route.trim()) {
    let cancelledOb: StudentFeeObligation | null = null;
    erpRepo.updateDatabase((db) => {
      const obs = (db.tables.student_fee_obligations ??= []);
      const ledger = (db.tables.fee_ledger_entries ??= []);
      for (const ob of obs) {
        if (
          ob.student_id === student.id &&
          ob.academic_year === ay &&
          ob.source_type === "transport" &&
          ob.status === "active"
        ) {
          const paid = ob.installments.reduce((s, i) => s + i.paid_inr, 0);
          if (paid === 0) {
            ob.status = "cancelled";
            ob.updated_at = now;
            cancelledOb = ob;
            ledger.unshift({
              id: makeUuid(),
              tx_code: nextLedgerCode(db),
              branch_id: ob.branch_id,
              academic_year: ay,
              student_id: student.id,
              obligation_id: ob.id,
              installment_id: null,
              transaction_id: null,
              receipt_id: null,
              receipt_no: null,
              fee_category_id: "fcat-transport",
              category_name: "Transport",
              entry_type: "adjustment",
              direction: "credit",
              amount_inr: ob.total_amount_inr,
              method: null,
              reference_no: null,
              verification_status: "not_applicable",
              reconciliation_status: "matched",
              reconciliation_note: null,
              related_entry_id: null,
              reason:
                "Transport route removed from student profile (unpaid transport fee cancelled)",
              notes: null,
              recorded_by: actor.actorName,
              recorded_by_user_id: actor.userId,
              verified_by: null,
              verified_at: null,
              occurred_at: todayIso,
              created_at: now,
            });
          }
        }
      }
    });
    return { action: cancelledOb ? "cancelled" : "unchanged", obligation: cancelledOb };
  }

  const rule = matchTransportRule(
    dbSnap.tables.transport_fee_rules ?? [],
    branchId,
    ay,
    student.transport_route,
    student.transport_mode ?? null,
  );
  if (!rule) return { action: "no_rule", obligation: null };

  const existingActive = (dbSnap.tables.student_fee_obligations ?? []).find(
    (o) =>
      o.student_id === student.id &&
      o.academic_year === ay &&
      o.source_type === "transport" &&
      o.status === "active" &&
      o.title.includes(rule.route_name),
  );
  if (existingActive) {
    return { action: "unchanged", obligation: existingActive };
  }

  const count = Math.max(1, rule.installments_count || 1);
  const perInst = Math.floor((rule.amount_inr * 100) / count) / 100;
  const remainder = roundInr(rule.amount_inr - perInst * count);
  const obId = makeUuid();
  const installments: StudentFeeObligationInstallment[] = Array.from(
    { length: count },
    (_, idx) => ({
      id: `${obId}-tr-${idx + 1}`,
      label: count === 1 ? `Transport (${rule.route_name})` : `Transport Inst. ${idx + 1}/${count}`,
      due_date: rule.due_date,
      amount_inr: idx === count - 1 ? roundInr(perInst + remainder) : perInst,
      paid_inr: 0,
      concession_inr: 0,
      adjusted_inr: 0,
      status: "unpaid",
    }),
  );

  const ob: StudentFeeObligation = {
    id: obId,
    branch_id: branchId,
    academic_year: ay,
    student_id: student.id,
    fee_plan_id: null,
    source_type: "transport",
    fee_category_id: "fcat-transport",
    category_name: "Transport",
    title: `Transport Fee · Route ${rule.route_name}`,
    total_amount_inr: rule.amount_inr,
    compulsory: false,
    installments_permitted: count > 1,
    partial_payment_permitted: true,
    refundable: true,
    installments,
    status: "active",
    assigned_by: actor.actorName,
    assigned_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.student_fee_obligations ??= []).push(ob);
    (db.tables.fee_ledger_entries ??= []).unshift({
      id: makeUuid(),
      tx_code: nextLedgerCode(db),
      branch_id: branchId,
      academic_year: ay,
      student_id: student.id,
      obligation_id: ob.id,
      installment_id: installments[0]?.id ?? null,
      transaction_id: null,
      receipt_id: null,
      receipt_no: null,
      fee_category_id: "fcat-transport",
      category_name: "Transport",
      entry_type: "fee_assignment",
      direction: "debit",
      amount_inr: rule.amount_inr,
      method: null,
      reference_no: null,
      verification_status: "not_applicable",
      reconciliation_status: "matched",
      reconciliation_note: null,
      related_entry_id: null,
      reason: `Transport fee assigned for route ${rule.route_name} (${student.transport_mode ?? "Both"})`,
      notes: rule.school_approved ? "School-approved rule" : "Sample configurable rule",
      recorded_by: actor.actorName,
      recorded_by_user_id: actor.userId,
      verified_by: null,
      verified_at: null,
      occurred_at: todayIso,
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: branchId,
    entity_type: "student_fee_account",
    entity_id: ob.id,
    action: "transport_fee_assigned",
    summary: `Assigned Transport Fee (${formatCurrencyInr(rule.amount_inr)}) for ${student.full_name} · Route ${rule.route_name}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return { action: "assigned", obligation: ob };
}

/* ---------------- Student Financial Account & Ledger Computation ---------------- */

export interface StudentLedgerSummary {
  student: StudentRow;
  branchId: string;
  branchName: string;
  classId: string;
  classLabel: string;
  academicYear: string;
  obligations: StudentFeeObligation[];
  transactions: FeeTransaction[];
  receipts: FeeReceiptRecord[];
  concessions: FeeConcessionRecord[];
  refundsAdjustments: FeeRefundAdjustmentRecord[];
  followups: FeeFollowupLog[];
  ledgerEntries: Array<FeeLedgerEntry & { runningBalanceInr: number }>;
  totalAssignedInr: number;
  approvedConcessionsInr: number;
  pendingConcessionsInr: number;
  adjustmentsNetInr: number;
  netPayableInr: number;
  verifiedPaidInr: number;
  pendingVerificationInr: number;
  rejectedPaymentsInr: number;
  reversedPaymentsInr: number;
  refundedInr: number;
  netCollectedInr: number;
  balanceInr: number;
  overpaidCreditInr: number;
  upcomingDueInr: number;
  overdueAmountInr: number;
  overdueInstallmentsCount: number;
  maxDaysOverdue: number;
  nextDueDate: string | null;
  lastPaymentDate: string | null;
  lastFollowup: FeeFollowupLog | null;
  accountStatus: "settled" | "partial" | "unpaid" | "overdue" | "pending_verification" | "no_dues";
}

function buildStudentFinancialAccountInternal(
  db: ReturnType<typeof erpRepo.getDatabase>,
  student: StudentRow,
  academicYearFilter?: string | null,
): StudentLedgerSummary {
  const todayIso = getTodayIso();
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const branchMap = new Map(db.tables.campuses.map((b) => [b.id, b]));
  const cls = classMap.get(student.class_id);
  const branchId = student.campus_id ?? cls?.campus_id ?? "";
  const branchName = branchMap.get(branchId)?.name ?? branchId;
  const classLabel = cls ? `${cls.grade}-${cls.section}` : "—";
  const ay =
    academicYearFilter && academicYearFilter !== "all"
      ? academicYearFilter
      : student.academic_year || db.organisation.academic_year || "2026-27";

  const obligations = (db.tables.student_fee_obligations ?? []).filter(
    (o) =>
      o.student_id === student.id &&
      o.status === "active" &&
      (!academicYearFilter ||
        academicYearFilter === "all" ||
        o.academic_year === academicYearFilter),
  );

  const transactions = (db.tables.fee_transactions ?? [])
    .filter(
      (t) =>
        t.student_id === student.id &&
        (!academicYearFilter ||
          academicYearFilter === "all" ||
          t.academic_year === academicYearFilter),
    )
    .sort((a, b) =>
      (b.paid_on ?? b.created_at ?? "").localeCompare(a.paid_on ?? a.created_at ?? ""),
    );

  const receipts = (db.tables.fee_receipts ?? [])
    .filter(
      (r) =>
        r.student_id === student.id &&
        (!academicYearFilter ||
          academicYearFilter === "all" ||
          r.academic_year === academicYearFilter),
    )
    .sort((a, b) => b.issued_at.localeCompare(a.issued_at));

  const concessions = (db.tables.fee_concessions ?? [])
    .filter(
      (c) =>
        c.student_id === student.id &&
        (!academicYearFilter ||
          academicYearFilter === "all" ||
          c.academic_year === academicYearFilter),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const refundsAdjustments = (db.tables.fee_refunds_adjustments ?? [])
    .filter(
      (r) =>
        r.student_id === student.id &&
        (!academicYearFilter ||
          academicYearFilter === "all" ||
          r.academic_year === academicYearFilter),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const followups = (db.tables.fee_followups ?? [])
    .filter(
      (f) =>
        f.student_id === student.id &&
        (!academicYearFilter ||
          academicYearFilter === "all" ||
          f.academic_year === academicYearFilter),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  // Unlinked billed charges: only include legacy transactions that have no obligation_id AND no obligations exist for that head
  const obligationAssignedInr = roundInr(obligations.reduce((s, o) => s + o.total_amount_inr, 0));
  const unlinkedBilledInr = roundInr(
    transactions
      .filter(
        (t) => !t.obligation_id && t.status !== "reversed" && t.verification_status !== "rejected",
      )
      .reduce((s, t) => {
        const coveredByOb = obligations.some(
          (o) => o.title.toLowerCase() === t.head_name.toLowerCase(),
        );
        return coveredByOb ? s : s + (t.amount_billed ?? t.amount_inr);
      }, 0),
  );

  const totalAssignedInr = roundInr(obligationAssignedInr + unlinkedBilledInr);

  const approvedConcessionsInr = roundInr(
    concessions
      .filter((c) => c.status === "approved")
      .reduce((s, c) => s + c.computed_amount_inr, 0),
  );
  const pendingConcessionsInr = roundInr(
    concessions
      .filter((c) => c.status === "pending")
      .reduce((s, c) => s + c.computed_amount_inr, 0),
  );

  let adjustmentsNetInr = 0;
  let refundedInr = 0;
  for (const ra of refundsAdjustments) {
    if (ra.status !== "approved") continue;
    if (ra.record_type === "refund") {
      refundedInr = roundInr(refundedInr + ra.amount_inr);
    } else if (ra.record_type === "fee_adjustment") {
      adjustmentsNetInr = roundInr(
        adjustmentsNetInr +
          (ra.adjustment_direction === "increase" ? ra.amount_inr : -ra.amount_inr),
      );
    }
  }

  let verifiedPaidInr = 0;
  let pendingVerificationInr = 0;
  let rejectedPaymentsInr = 0;
  let reversedPaymentsInr = 0;
  let lastPaymentDate: string | null = null;

  for (const tx of transactions) {
    const isReversed = tx.status === "reversed" || tx.verification_status === "reversed";
    if (isReversed) {
      reversedPaymentsInr = roundInr(reversedPaymentsInr + tx.amount_inr);
      continue;
    }
    if (tx.verification_status === "rejected") {
      rejectedPaymentsInr = roundInr(rejectedPaymentsInr + tx.amount_inr);
      continue;
    }
    const isPending =
      tx.verification_status === "pending_verification" ||
      (tx.verification_status === undefined && tx.status === "pending");
    if (isPending) {
      pendingVerificationInr = roundInr(pendingVerificationInr + tx.amount_inr);
      continue;
    }
    if (tx.status === "paid" || tx.status === "partial" || tx.verification_status === "verified") {
      verifiedPaidInr = roundInr(verifiedPaidInr + tx.amount_inr);
      if (tx.paid_on && (!lastPaymentDate || tx.paid_on > lastPaymentDate)) {
        lastPaymentDate = tx.paid_on;
      }
    }
  }

  const netPayableInr = Math.max(
    0,
    roundInr(totalAssignedInr - approvedConcessionsInr + adjustmentsNetInr),
  );
  const netCollectedInr = Math.max(0, roundInr(verifiedPaidInr - refundedInr));
  const balanceInr = Math.max(0, roundInr(netPayableInr - netCollectedInr));
  const overpaidCreditInr = Math.max(0, roundInr(netCollectedInr - netPayableInr));

  let upcomingDueInr = 0;
  let overdueAmountInr = 0;
  let overdueInstallmentsCount = 0;
  let maxDaysOverdue = 0;
  let nextDueDate: string | null = null;

  for (const ob of obligations) {
    for (const inst of ob.installments) {
      const rem = Math.max(
        0,
        roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
      );
      if (rem <= 0) continue;
      if (!nextDueDate || inst.due_date < nextDueDate) {
        nextDueDate = inst.due_date;
      }
      const overdueDays = diffDaysIso(inst.due_date, todayIso);
      if (overdueDays > 0) {
        overdueAmountInr = roundInr(overdueAmountInr + rem);
        overdueInstallmentsCount += 1;
        if (overdueDays > maxDaysOverdue) maxDaysOverdue = overdueDays;
      } else {
        upcomingDueInr = roundInr(upcomingDueInr + rem);
      }
    }
  }

  // Fallback for legacy unlinked billed dues if no obligation rows captured it
  if (obligations.length === 0 && balanceInr > 0) {
    upcomingDueInr = balanceInr;
  }

  // Build chronological immutable ledger entries with running balance
  const storedLedger = (db.tables.fee_ledger_entries ?? []).filter(
    (e) =>
      e.student_id === student.id &&
      (!academicYearFilter ||
        academicYearFilter === "all" ||
        e.academic_year === academicYearFilter),
  );
  const ledgerTxIds = new Set(storedLedger.map((e) => e.transaction_id).filter(Boolean));
  const synthesized: FeeLedgerEntry[] = [];
  for (const tx of transactions) {
    if (ledgerTxIds.has(tx.id)) continue;
    synthesized.push({
      id: `syn-${tx.id}`,
      tx_code: tx.receipt_no,
      branch_id: tx.branch_id,
      academic_year: tx.academic_year,
      student_id: tx.student_id,
      obligation_id: tx.obligation_id ?? null,
      installment_id: tx.installment_id ?? null,
      transaction_id: tx.id,
      receipt_id: tx.receipt_id ?? null,
      receipt_no: tx.receipt_no,
      fee_category_id: tx.category_id ?? null,
      category_name: tx.category_name ?? "Tuition",
      entry_type: tx.status === "partial" ? "partial_payment" : "payment_received",
      direction: "credit",
      amount_inr: tx.amount_inr,
      method: tx.mode,
      reference_no: tx.reference_no ?? null,
      verification_status:
        tx.verification_status ?? (tx.status === "pending" ? "pending_verification" : "verified"),
      reconciliation_status: tx.reconciliation_status ?? "unreconciled",
      reconciliation_note: tx.reconciliation_note ?? null,
      related_entry_id: null,
      reason: tx.head_name,
      notes: tx.notes ?? null,
      recorded_by: tx.recorded_by,
      recorded_by_user_id: tx.recorded_by_user_id ?? null,
      verified_by: tx.verified_by ?? null,
      verified_at: tx.verified_at ?? null,
      occurred_at: tx.paid_on ?? tx.created_at?.slice(0, 10) ?? todayIso,
      created_at: tx.created_at ?? tx.verified_at ?? new Date().toISOString(),
    });
  }

  const chronoLedger = [...storedLedger, ...synthesized].sort(
    (a, b) =>
      a.occurred_at.localeCompare(b.occurred_at) || a.created_at.localeCompare(b.created_at),
  );
  let running = 0;
  const ledgerWithBalance = chronoLedger.map((entry) => {
    const countsInBalance =
      entry.entry_type === "fee_assignment" ||
      entry.entry_type === "concession" ||
      entry.entry_type === "refund" ||
      entry.entry_type === "adjustment" ||
      entry.entry_type === "reversal" ||
      ((entry.entry_type === "payment_received" || entry.entry_type === "partial_payment") &&
        entry.verification_status === "verified");
    if (countsInBalance) {
      running = roundInr(
        running + (entry.direction === "debit" ? entry.amount_inr : -entry.amount_inr),
      );
    }
    return { ...entry, runningBalanceInr: running };
  });

  let accountStatus: StudentLedgerSummary["accountStatus"] = "no_dues";
  if (totalAssignedInr === 0 && verifiedPaidInr === 0 && pendingVerificationInr === 0) {
    accountStatus = "no_dues";
  } else if (balanceInr === 0 && pendingVerificationInr === 0) {
    accountStatus = "settled";
  } else if (balanceInr > 0 && pendingVerificationInr >= balanceInr) {
    accountStatus = "pending_verification";
  } else if (overdueAmountInr > 0) {
    accountStatus = "overdue";
  } else if (verifiedPaidInr > 0) {
    accountStatus = "partial";
  } else {
    accountStatus = "unpaid";
  }

  return {
    student,
    branchId,
    branchName,
    classId: student.class_id,
    classLabel,
    academicYear: ay,
    obligations,
    transactions,
    receipts,
    concessions,
    refundsAdjustments,
    followups,
    ledgerEntries: ledgerWithBalance.reverse(),
    totalAssignedInr,
    approvedConcessionsInr,
    pendingConcessionsInr,
    adjustmentsNetInr,
    netPayableInr,
    verifiedPaidInr,
    pendingVerificationInr,
    rejectedPaymentsInr,
    reversedPaymentsInr,
    refundedInr,
    netCollectedInr,
    balanceInr,
    overpaidCreditInr,
    upcomingDueInr,
    overdueAmountInr,
    overdueInstallmentsCount,
    maxDaysOverdue,
    nextDueDate,
    lastPaymentDate,
    lastFollowup: followups[0] ?? null,
    accountStatus,
  };
}

export function getStudentFinancialAccount(
  studentId: string,
  opts?: { academicYear?: string | null; actor?: FinanceActorContext },
): StudentLedgerSummary {
  const { student } = assertStudentOrStaffAccess(studentId, opts?.actor);
  const db = erpRepo.getDatabase();
  return buildStudentFinancialAccountInternal(db, student, opts?.academicYear);
}

export function listStudentFinancialAccounts(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  academicYear?: string | null;
  classId?: string | null;
  search?: string;
  statusFilter?: "all" | StudentLedgerSummary["accountStatus"] | "with_balance";
}): StudentLedgerSummary[] {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_fees",
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const db = erpRepo.getDatabase();
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const query = (opts.search ?? "").trim().toLowerCase();

  const accounts: StudentLedgerSummary[] = [];
  for (const st of db.tables.students) {
    if (!isStudentActive(st)) continue;
    const branchId = st.campus_id ?? classMap.get(st.class_id)?.campus_id ?? "";
    if (scope !== null && !scope.includes(branchId)) continue;
    if (opts.classId && opts.classId !== "all" && st.class_id !== opts.classId) continue;

    const acc = buildStudentFinancialAccountInternal(db, st, opts.academicYear);
    if (query) {
      const hit =
        st.full_name.toLowerCase().includes(query) ||
        st.admission_no.toLowerCase().includes(query) ||
        acc.classLabel.toLowerCase().includes(query);
      if (!hit) continue;
    }
    if (opts.statusFilter && opts.statusFilter !== "all") {
      if (opts.statusFilter === "with_balance" && acc.balanceInr <= 0) continue;
      if (opts.statusFilter !== "with_balance" && acc.accountStatus !== opts.statusFilter) continue;
    }
    accounts.push(acc);
  }
  return accounts.sort(
    (a, b) =>
      b.overdueAmountInr - a.overdueAmountInr ||
      b.balanceInr - a.balanceInr ||
      a.student.full_name.localeCompare(b.student.full_name),
  );
}

/* ---------------- Payment Collection, Verification & Manual Reconciliation ---------------- */

export function findDuplicatePaymentReferences(
  branchId?: string | null,
): Map<string, FeeTransaction[]> {
  const db = erpRepo.getDatabase();
  const map = new Map<string, FeeTransaction[]>();
  for (const tx of db.tables.fee_transactions ?? []) {
    if (branchId && branchId !== "all" && tx.branch_id !== branchId) continue;
    if (tx.status === "reversed" || tx.verification_status === "rejected") continue;
    const ref = (tx.reference_no ?? "").trim().toUpperCase();
    if (!ref) continue;
    const list = map.get(ref) ?? [];
    list.push(tx);
    map.set(ref, list);
  }
  for (const [key, list] of map.entries()) {
    if (list.length < 2) map.delete(key);
  }
  return map;
}

export function collectFeePayment(
  input: {
    branch_id: string;
    academic_year: string;
    student_id: string;
    obligation_id?: string | null;
    installment_id?: string | null;
    head_name: string;
    category_id?: string | null;
    category_name?: string | null;
    amount_billed?: number;
    amount_inr: number;
    mode: FeePaymentMode;
    reference_no?: string | null;
    paid_on?: string | null;
    verification_status?: "pending_verification" | "verified";
    allow_advance_overpayment?: boolean;
    notes?: string | null;
  },
  actorCtx?: FinanceActorContext,
): { transaction: FeeTransaction; receipt: FeeReceiptRecord; ledgerEntry: FeeLedgerEntry } {
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId: input.branch_id,
  });
  const amount = assertPositiveAmount(input.amount_inr, "Payment amount");
  const headName = input.head_name.trim();
  if (!headName) throw new Error("Fee head or payment description is required.");

  const dbSnap = erpRepo.getDatabase();
  const student = dbSnap.tables.students.find((s) => s.id === input.student_id);
  if (!student) throw new Error("Student record not found.");
  const cls = dbSnap.tables.classes.find((c) => c.id === student.class_id);
  const studentBranch = student.campus_id ?? cls?.campus_id ?? null;
  if (studentBranch && studentBranch !== input.branch_id) {
    throw new Error("Forbidden: student belongs to a different branch.");
  }

  const cfg = dbSnap.tables.finance_configs?.[0] ?? getFinanceConfig();
  const modeCfg = cfg.payment_methods.find((m) => m.code === input.mode);
  if (modeCfg && !modeCfg.active) {
    throw new Error(
      `Payment method "${input.mode}" is currently disabled in Finance Configuration.`,
    );
  }
  const cleanRef = input.reference_no?.trim() || null;
  if (modeCfg?.requires_reference && !cleanRef && input.verification_status === "verified") {
    throw new Error(`A transaction reference number is required to verify ${input.mode} payments.`);
  }

  // Duplicate submission guard
  if (cleanRef) {
    const dupRef = (dbSnap.tables.fee_transactions ?? []).find(
      (t) =>
        t.student_id === input.student_id &&
        t.status !== "reversed" &&
        t.verification_status !== "rejected" &&
        (t.reference_no ?? "").trim().toUpperCase() === cleanRef.toUpperCase(),
    );
    if (dupRef) {
      throw new Error(
        `Duplicate payment prevented: reference "${cleanRef}" is already recorded on receipt ${dupRef.receipt_no}.`,
      );
    }
  }

  // Obligation & installment validation
  const accountBefore = buildStudentFinancialAccountInternal(dbSnap, student, input.academic_year);
  let targetOb: StudentFeeObligation | undefined;
  let targetInst: StudentFeeObligationInstallment | undefined;
  if (input.obligation_id) {
    targetOb = (dbSnap.tables.student_fee_obligations ?? []).find(
      (o) => o.id === input.obligation_id && o.student_id === student.id && o.status === "active",
    );
    if (!targetOb) throw new Error("Selected fee obligation not found.");
    if (input.installment_id) {
      targetInst = targetOb.installments.find((i) => i.id === input.installment_id);
      if (!targetInst) throw new Error("Selected installment not found.");
      const remaining = Math.max(
        0,
        roundInr(
          targetInst.amount_inr -
            targetInst.paid_inr -
            targetInst.concession_inr +
            targetInst.adjusted_inr,
        ),
      );
      if (remaining === 0 && !input.allow_advance_overpayment) {
        throw new Error(`Installment "${targetInst.label}" is already fully paid.`);
      }
      if (!targetOb.partial_payment_permitted && amount < remaining) {
        throw new Error(
          `Partial payments are disabled for "${targetOb.title}". Remaining due is ${formatCurrencyInr(remaining)}.`,
        );
      }
      if (amount > remaining && !input.allow_advance_overpayment) {
        throw new Error(
          `Payment (${formatCurrencyInr(amount)}) exceeds remaining installment balance (${formatCurrencyInr(remaining)}).`,
        );
      }
    } else {
      const obRem = Math.max(
        0,
        roundInr(
          targetOb.installments.reduce(
            (s, i) => s + i.amount_inr - i.paid_inr - i.concession_inr + i.adjusted_inr,
            0,
          ),
        ),
      );
      if (!targetOb.partial_payment_permitted && amount < obRem) {
        throw new Error(
          `Partial payments are disabled for "${targetOb.title}". Remaining due is ${formatCurrencyInr(obRem)}.`,
        );
      }
      if (amount > obRem && !input.allow_advance_overpayment) {
        throw new Error(
          `Payment (${formatCurrencyInr(amount)}) exceeds remaining fee balance (${formatCurrencyInr(obRem)}).`,
        );
      }
    }
  }

  const now = new Date().toISOString();
  const todayIso = getTodayIso();
  const verificationStatus: "pending_verification" | "verified" =
    input.verification_status ??
    (modeCfg
      ? modeCfg.requires_verification
        ? "pending_verification"
        : "verified"
      : "pending_verification");
  const isVerified = verificationStatus === "verified";
  const txBilled = input.amount_billed
    ? assertPositiveAmount(input.amount_billed, "Billed amount")
    : amount;
  const txStatus: FeeTransaction["status"] = !isVerified
    ? "pending"
    : amount < txBilled
      ? "partial"
      : "paid";

  let transaction!: FeeTransaction;
  let receipt!: FeeReceiptRecord;
  let ledgerEntry!: FeeLedgerEntry;

  erpRepo.updateDatabase((db) => {
    const receiptNo = nextReceiptNumber(db);
    const txId = makeUuid();
    const receiptId = makeUuid();
    const ledgerId = makeUuid();
    const paidDate = isVerified ? input.paid_on || todayIso : input.paid_on || null;
    const branchName =
      db.tables.campuses.find((b) => b.id === input.branch_id)?.name ?? input.branch_id;
    const classLabel = cls ? `${cls.grade}-${cls.section}` : "—";

    transaction = {
      id: txId,
      branch_id: input.branch_id,
      academic_year: input.academic_year,
      student_id: input.student_id,
      receipt_no: receiptNo,
      head_name: headName,
      amount_billed: txBilled,
      amount_inr: amount,
      mode: input.mode,
      reference_no: cleanRef,
      status: txStatus,
      verification_status: verificationStatus,
      verified_by: isVerified ? actor.actorName : null,
      verified_at: isVerified ? now : null,
      paid_on: paidDate,
      recorded_by: actor.actorName,
      recorded_by_user_id: actor.userId,
      obligation_id: targetOb?.id ?? null,
      installment_id: targetInst?.id ?? null,
      category_id: input.category_id ?? targetOb?.fee_category_id ?? null,
      category_name: input.category_name ?? targetOb?.category_name ?? "Tuition",
      receipt_id: receiptId,
      reconciliation_status:
        isVerified && (input.mode === "Cash" || input.mode === "Card") ? "matched" : "unreconciled",
      reconciled_by:
        isVerified && (input.mode === "Cash" || input.mode === "Card") ? actor.actorName : null,
      reconciled_at: isVerified && (input.mode === "Cash" || input.mode === "Card") ? now : null,
      notes: input.notes?.trim() || null,
      created_at: now,
    };

    if (isVerified && targetOb) {
      const obMut = (db.tables.student_fee_obligations ?? []).find((o) => o.id === targetOb!.id);
      if (obMut) {
        let remainingToAllocate = amount;
        const orderedInst = targetInst
          ? [obMut.installments.find((i) => i.id === targetInst!.id)].filter(Boolean)
          : obMut.installments;
        for (const inst of orderedInst) {
          if (!inst || remainingToAllocate <= 0) break;
          const instDue = Math.max(
            0,
            roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
          );
          const alloc = Math.min(remainingToAllocate, instDue > 0 ? instDue : remainingToAllocate);
          inst.paid_inr = roundInr(inst.paid_inr + alloc);
          const nextRem = Math.max(
            0,
            roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
          );
          inst.status = nextRem === 0 ? "paid" : inst.paid_inr > 0 ? "partial" : "unpaid";
          remainingToAllocate = roundInr(remainingToAllocate - alloc);
        }
        obMut.updated_at = now;
      }
    }

    const balanceBefore = accountBefore.balanceInr;
    const balanceAfter = isVerified ? Math.max(0, roundInr(balanceBefore - amount)) : balanceBefore;

    receipt = {
      id: receiptId,
      receipt_no: receiptNo,
      transaction_id: txId,
      ledger_entry_id: ledgerId,
      branch_id: input.branch_id,
      branch_name: branchName,
      academic_year: input.academic_year,
      student_id: student.id,
      student_name: student.full_name,
      admission_no: student.admission_no,
      class_label: classLabel,
      payment_mode: input.mode,
      reference_no: cleanRef,
      payment_date: paidDate ?? todayIso,
      amount_inr: amount,
      verification_status: verificationStatus,
      balance_before_inr: balanceBefore,
      balance_after_inr: balanceAfter,
      line_items: [
        {
          title: headName,
          category_name: input.category_name ?? targetOb?.category_name ?? "Fee Payment",
          amount_inr: amount,
          installment_label: targetInst?.label ?? null,
        },
      ],
      status: "issued",
      void_reason: null,
      voided_by: null,
      voided_at: null,
      issued_by: actor.actorName,
      issued_at: now,
      print_count: 0,
      last_printed_at: null,
    };

    ledgerEntry = {
      id: ledgerId,
      tx_code: nextLedgerCode(db),
      branch_id: input.branch_id,
      academic_year: input.academic_year,
      student_id: student.id,
      obligation_id: targetOb?.id ?? null,
      installment_id: targetInst?.id ?? null,
      transaction_id: txId,
      receipt_id: receiptId,
      receipt_no: receiptNo,
      fee_category_id: transaction.category_id ?? null,
      category_name: transaction.category_name ?? "Tuition",
      entry_type: txStatus === "partial" ? "partial_payment" : "payment_received",
      direction: "credit",
      amount_inr: amount,
      method: input.mode,
      reference_no: cleanRef,
      verification_status: verificationStatus,
      reconciliation_status: transaction.reconciliation_status ?? "unreconciled",
      reconciliation_note: null,
      related_entry_id: null,
      reason: `${headName} (${input.mode})`,
      notes: input.notes?.trim() || null,
      recorded_by: actor.actorName,
      recorded_by_user_id: actor.userId,
      verified_by: isVerified ? actor.actorName : null,
      verified_at: isVerified ? now : null,
      occurred_at: paidDate ?? todayIso,
      created_at: now,
    };

    (db.tables.fee_transactions ??= []).unshift(transaction);
    (db.tables.fee_receipts ??= []).unshift(receipt);
    (db.tables.fee_ledger_entries ??= []).unshift(ledgerEntry);
    db.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: transaction.branch_id,
      user_id: student.user_id ?? null,
      target_roles: student.user_id ? ["student", "parent"] : ["campus_admin", "system_admin"],
      category: "fee",
      title: `Fee Receipt Logged: ${transaction.receipt_no}`,
      message: `${transaction.head_name} · ${formatCurrencyInr(transaction.amount_inr)} (${isVerified ? "Verified" : "Pending verification"})`,
      link_to: "/fees",
      entity_id: transaction.id,
      read_by: [],
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: transaction.branch_id,
    entity_type: "fee_transaction",
    entity_id: transaction.id,
    action: "fee_payment_recorded",
    summary: `Recorded ${formatCurrencyInr(transaction.amount_inr)} (${transaction.head_name}) for ${student.full_name} · ${transaction.receipt_no}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return { transaction, receipt, ledgerEntry };
}

export function verifyOrRejectFeePayment(
  input: {
    transactionId: string;
    decision: "verified" | "rejected";
    note?: string;
    actorNameOverride?: string;
  },
  actorCtx?: FinanceActorContext,
): FeeTransaction {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.fee_transactions ?? []).find((t) => t.id === input.transactionId);
  if (!existing) throw new Error("Fee transaction not found.");
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: ["reconcile_fees", "manage_fees"],
    branchId: existing.branch_id,
  });
  if (existing.status === "reversed" || existing.verification_status === "reversed") {
    throw new Error("Reversed transactions cannot be verified or rejected.");
  }
  if (existing.verification_status === input.decision) {
    throw new Error(`Payment is already marked as ${input.decision}.`);
  }

  const actorLabel = input.actorNameOverride?.trim() || actor.actorName;
  const now = new Date().toISOString();
  const todayIso = getTodayIso();
  const student = dbSnap.tables.students.find((s) => s.id === existing.student_id);
  let updated!: FeeTransaction;

  erpRepo.updateDatabase((db) => {
    const idx = db.tables.fee_transactions.findIndex((t) => t.id === existing.id);
    if (idx < 0) throw new Error("Fee transaction not found.");
    const cur = db.tables.fee_transactions[idx]!;
    const paidDate =
      input.decision === "verified" ? (cur.paid_on ?? todayIso) : (cur.paid_on ?? null);
    const nextStatus: FeeTransaction["status"] =
      input.decision === "verified"
        ? cur.amount_inr < (cur.amount_billed ?? cur.amount_inr)
          ? "partial"
          : "paid"
        : "pending";

    updated = {
      ...cur,
      status: nextStatus,
      paid_on: paidDate,
      verification_status: input.decision,
      verified_by: actorLabel,
      verified_at: now,
    };
    db.tables.fee_transactions[idx] = updated;

    // Update linked receipt status & remaining balance
    const rcp = (db.tables.fee_receipts ?? []).find((r) => r.transaction_id === existing.id);
    if (rcp) {
      rcp.verification_status = input.decision;
      if (input.decision === "rejected") {
        rcp.status = "voided";
        rcp.void_reason = input.note?.trim() || "Payment verification rejected by Accounts";
        rcp.voided_by = actorLabel;
        rcp.voided_at = now;
      }
    }

    // Update linked ledger entries
    const ledgerList = (db.tables.fee_ledger_entries ??= []);
    const origEntry = ledgerList.find((e) => e.transaction_id === existing.id);
    if (origEntry) {
      origEntry.verification_status = input.decision;
      origEntry.verified_by = actorLabel;
      origEntry.verified_at = now;
      if (input.decision === "verified" && paidDate) {
        origEntry.occurred_at = paidDate;
      }
    }

    if (input.decision === "verified" && existing.obligation_id) {
      const ob = (db.tables.student_fee_obligations ?? []).find(
        (o) => o.id === existing.obligation_id,
      );
      if (ob) {
        let rem = existing.amount_inr;
        const targets = existing.installment_id
          ? [ob.installments.find((i) => i.id === existing.installment_id)].filter(Boolean)
          : ob.installments;
        for (const inst of targets) {
          if (!inst || rem <= 0) break;
          const due = Math.max(
            0,
            roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
          );
          const alloc = Math.min(rem, due > 0 ? due : rem);
          inst.paid_inr = roundInr(inst.paid_inr + alloc);
          const nextRem = Math.max(
            0,
            roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
          );
          inst.status = nextRem === 0 ? "paid" : inst.paid_inr > 0 ? "partial" : "unpaid";
          rem = roundInr(rem - alloc);
        }
        ob.updated_at = now;
      }
    }

    if (input.decision === "rejected") {
      ledgerList.unshift({
        id: makeUuid(),
        tx_code: nextLedgerCode(db),
        branch_id: existing.branch_id,
        academic_year: existing.academic_year,
        student_id: existing.student_id,
        obligation_id: existing.obligation_id ?? null,
        installment_id: existing.installment_id ?? null,
        transaction_id: existing.id,
        receipt_id: existing.receipt_id ?? null,
        receipt_no: existing.receipt_no,
        fee_category_id: existing.category_id ?? null,
        category_name: existing.category_name ?? "Tuition",
        entry_type: "payment_rejection",
        direction: "debit",
        amount_inr: existing.amount_inr,
        method: existing.mode,
        reference_no: existing.reference_no ?? null,
        verification_status: "rejected",
        reconciliation_status: "discrepancy",
        reconciliation_note: input.note?.trim() || "Payment verification rejected",
        related_entry_id: origEntry?.id ?? null,
        reason: input.note?.trim() || `Rejected payment ${existing.receipt_no}`,
        notes: null,
        recorded_by: actorLabel,
        recorded_by_user_id: actor.userId,
        verified_by: actorLabel,
        verified_at: now,
        occurred_at: todayIso,
        created_at: now,
      });
    }

    db.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: updated.branch_id,
      user_id: student?.user_id ?? null,
      target_roles: student?.user_id ? ["student", "parent"] : ["campus_admin", "system_admin"],
      category: "fee",
      title: `Fee Receipt ${input.decision === "verified" ? "Verified" : "Rejected"}: ${updated.receipt_no}`,
      message: `${updated.head_name} · ${formatCurrencyInr(updated.amount_inr)} marked as ${input.decision}.`,
      link_to: "/fees",
      entity_id: updated.id,
      read_by: [],
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "fee_transaction",
    entity_id: updated.id,
    action: input.decision === "verified" ? "fee_verified" : "fee_rejected",
    summary: `${input.decision === "verified" ? "Verified" : "Rejected"} ${updated.receipt_no} (${formatCurrencyInr(updated.amount_inr)})`,
    actor_user_id: actor.userId,
    actor_name: actorLabel,
  });

  return updated;
}

export function reconcileFeeTransaction(
  input: {
    transactionId: string;
    reconciliationStatus: FinanceReconciliationStatus;
    reconciliationNote?: string;
  },
  actorCtx?: FinanceActorContext,
): FeeTransaction {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.fee_transactions ?? []).find((t) => t.id === input.transactionId);
  if (!existing) throw new Error("Fee transaction not found.");
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: ["reconcile_fees", "manage_fees"],
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  let updated!: FeeTransaction;

  erpRepo.updateDatabase((db) => {
    const idx = db.tables.fee_transactions.findIndex((t) => t.id === existing.id);
    if (idx < 0) throw new Error("Fee transaction not found.");
    updated = {
      ...db.tables.fee_transactions[idx]!,
      reconciliation_status: input.reconciliationStatus,
      reconciliation_note: input.reconciliationNote?.trim() || null,
      reconciled_by: actor.actorName,
      reconciled_at: now,
    };
    db.tables.fee_transactions[idx] = updated;

    const ledgerEntry = (db.tables.fee_ledger_entries ?? []).find(
      (e) => e.transaction_id === existing.id,
    );
    if (ledgerEntry) {
      ledgerEntry.reconciliation_status = input.reconciliationStatus;
      ledgerEntry.reconciliation_note = input.reconciliationNote?.trim() || null;
    }
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "fee_transaction",
    entity_id: updated.id,
    action: "fee_reconciliation_updated",
    summary: `Reconciled ${updated.receipt_no} as "${input.reconciliationStatus}"`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return updated;
}

/* ---------------- Receipts & Financial Documents ---------------- */

export function listFeeReceipts(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  search?: string;
}): FeeReceiptRecord[] {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_fees",
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const q = (opts.search ?? "").trim().toLowerCase();
  const db = erpRepo.getDatabase();
  return (db.tables.fee_receipts ?? [])
    .filter((r) => {
      if (scope !== null && !scope.includes(r.branch_id)) return false;
      if (!q) return true;
      return (
        r.receipt_no.toLowerCase().includes(q) ||
        r.student_name.toLowerCase().includes(q) ||
        r.admission_no.toLowerCase().includes(q) ||
        (r.reference_no ?? "").toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.issued_at.localeCompare(a.issued_at));
}

export function getReceiptForTransaction(
  transactionId: string,
  actorCtx?: FinanceActorContext,
): FeeReceiptRecord {
  const db = erpRepo.getDatabase();
  const receipt = (db.tables.fee_receipts ?? []).find((r) => r.transaction_id === transactionId);
  if (!receipt) throw new Error("Receipt not found for this transaction.");
  assertStudentOrStaffAccess(receipt.student_id, actorCtx);
  return receipt;
}

export function recordReceiptPrint(
  receiptId: string,
  actorCtx?: FinanceActorContext,
): FeeReceiptRecord {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.fee_receipts ?? []).find((r) => r.id === receiptId);
  if (!existing) throw new Error("Receipt record not found.");
  assertStudentOrStaffAccess(existing.student_id, actorCtx);
  const now = new Date().toISOString();
  let updated!: FeeReceiptRecord;
  erpRepo.updateDatabase((db) => {
    const r = (db.tables.fee_receipts ?? []).find((item) => item.id === receiptId);
    if (!r) throw new Error("Receipt record not found.");
    r.print_count = (r.print_count ?? 0) + 1;
    r.last_printed_at = now;
    updated = { ...r };
  });
  return updated;
}

/* ---------------- Concessions, Scholarships & Waivers ---------------- */

export function listFeeConcessions(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  status?: FeeConcessionRecord["status"] | "all";
}): FeeConcessionRecord[] {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: ["manage_fees", "approve_fee_concessions"],
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const db = erpRepo.getDatabase();
  return (db.tables.fee_concessions ?? [])
    .filter((c) => {
      if (scope !== null && !scope.includes(c.branch_id)) return false;
      if (opts.status && opts.status !== "all" && c.status !== opts.status) return false;
      return true;
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function requestFeeConcession(
  input: {
    student_id: string;
    academic_year: string;
    category_id: string;
    category_label: string;
    value_type: "fixed" | "percentage";
    raw_value: number;
    obligation_id?: string | null;
    fee_category_id?: string | null;
    fee_category_name?: string;
    reason: string;
    effective_date: string;
    supporting_doc?: StoredAttachmentMeta | null;
    approve_immediately?: boolean;
  },
  actorCtx?: FinanceActorContext,
): FeeConcessionRecord {
  const dbSnap = erpRepo.getDatabase();
  const student = dbSnap.tables.students.find((s) => s.id === input.student_id);
  if (!student) throw new Error("Student not found.");
  const cls = dbSnap.tables.classes.find((c) => c.id === student.class_id);
  const branchId = student.campus_id ?? cls?.campus_id ?? "";
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId,
  });

  if (!input.reason.trim()) throw new Error("Concession reason is required.");
  const rawVal = assertPositiveAmount(input.raw_value, "Concession value");
  if (input.value_type === "percentage" && rawVal > 100) {
    throw new Error("Percentage concession cannot exceed 100%.");
  }

  const ob = input.obligation_id
    ? (dbSnap.tables.student_fee_obligations ?? []).find(
        (o) => o.id === input.obligation_id && o.student_id === student.id && o.status === "active",
      )
    : undefined;
  const account = buildStudentFinancialAccountInternal(dbSnap, student, input.academic_year);
  const baseForPct = ob ? ob.total_amount_inr : account.totalAssignedInr;
  if (baseForPct <= 0) {
    throw new Error(
      "Assign a fee plan or obligation to this student before applying a concession.",
    );
  }

  let computed = input.value_type === "percentage" ? roundInr((baseForPct * rawVal) / 100) : rawVal;
  const maxAllowed = ob
    ? Math.max(
        0,
        roundInr(
          ob.installments.reduce((s, i) => s + i.amount_inr - i.concession_inr + i.adjusted_inr, 0),
        ),
      )
    : Math.max(0, roundInr(account.totalAssignedInr - account.approvedConcessionsInr));
  computed = Math.min(computed, maxAllowed);
  if (computed <= 0) {
    throw new Error(
      "No remaining fee balance available on this obligation for further concession.",
    );
  }

  const cfg = dbSnap.tables.finance_configs?.[0] ?? getFinanceConfig();
  const canAutoApprove =
    Boolean(input.approve_immediately) &&
    (!cfg.approval_required_for_concessions ||
      hasRolePermission(actor.roles, "approve_fee_concessions"));

  const now = new Date().toISOString();
  const record: FeeConcessionRecord = {
    id: makeUuid(),
    branch_id: branchId,
    academic_year: input.academic_year,
    student_id: student.id,
    category_id: input.category_id,
    category_label: input.category_label.trim(),
    value_type: input.value_type,
    raw_value: rawVal,
    computed_amount_inr: computed,
    fee_category_id: input.fee_category_id ?? ob?.fee_category_id ?? null,
    fee_category_name: input.fee_category_name ?? ob?.category_name ?? "All Categories",
    obligation_id: ob?.id ?? null,
    reason: input.reason.trim(),
    effective_date: input.effective_date || getTodayIso(),
    supporting_doc: input.supporting_doc ?? null,
    status: "pending",
    requested_by: actor.actorName,
    requested_by_user_id: actor.userId,
    reviewed_by: null,
    reviewed_at: null,
    review_note: null,
    ledger_entry_id: null,
    audit_history: [
      {
        at: now,
        actor: actor.actorName,
        action: "Concession Requested",
        note: `${input.category_label} (${input.value_type === "percentage" ? `${rawVal}%` : formatCurrencyInr(rawVal)} -> ${formatCurrencyInr(computed)}): ${input.reason.trim()}`,
      },
    ],
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.fee_concessions ??= []).unshift(record);
  });

  if (canAutoApprove) {
    return reviewFeeConcession(
      { concessionId: record.id, decision: "approved", note: "Approved on submission" },
      actorCtx,
    );
  }

  erpRepo.recordAuditLog({
    branch_id: branchId,
    entity_type: "fee_concession",
    entity_id: record.id,
    action: "fee_concession_requested",
    summary: `Requested ${record.category_label} (${formatCurrencyInr(record.computed_amount_inr)}) for ${student.full_name}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return record;
}

export function reviewFeeConcession(
  input: {
    concessionId: string;
    decision: "approved" | "rejected" | "revoked";
    note?: string;
  },
  actorCtx?: FinanceActorContext,
): FeeConcessionRecord {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.fee_concessions ?? []).find((c) => c.id === input.concessionId);
  if (!existing) throw new Error("Concession record not found.");
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "approve_fee_concessions",
    branchId: existing.branch_id,
  });

  if (input.decision === "approved" && existing.status !== "pending") {
    throw new Error("Only pending concessions can be approved.");
  }
  if (input.decision === "rejected" && existing.status !== "pending") {
    throw new Error("Only pending concessions can be rejected.");
  }
  if (input.decision === "revoked" && existing.status !== "approved") {
    throw new Error("Only approved concessions can be revoked.");
  }

  const now = new Date().toISOString();
  const todayIso = getTodayIso();
  const student = dbSnap.tables.students.find((s) => s.id === existing.student_id);
  let updated!: FeeConcessionRecord;

  erpRepo.updateDatabase((db) => {
    const rec = (db.tables.fee_concessions ?? []).find((c) => c.id === existing.id);
    if (!rec) throw new Error("Concession record not found.");
    const ledger = (db.tables.fee_ledger_entries ??= []);

    if (input.decision === "approved") {
      const ledgerId = makeUuid();
      rec.status = "approved";
      rec.reviewed_by = actor.actorName;
      rec.reviewed_at = now;
      rec.review_note = input.note?.trim() || null;
      rec.ledger_entry_id = ledgerId;
      rec.updated_at = now;
      rec.audit_history.unshift({
        at: now,
        actor: actor.actorName,
        action: "Approved",
        note: input.note?.trim() || `Approved ${formatCurrencyInr(rec.computed_amount_inr)} waiver`,
      });

      // Allocate concession to target obligation installments if linked
      if (rec.obligation_id) {
        const ob = (db.tables.student_fee_obligations ?? []).find(
          (o) => o.id === rec.obligation_id,
        );
        if (ob) {
          let rem = rec.computed_amount_inr;
          for (const inst of ob.installments) {
            if (rem <= 0) break;
            const avail = Math.max(
              0,
              roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
            );
            const alloc = Math.min(rem, avail);
            inst.concession_inr = roundInr(inst.concession_inr + alloc);
            const after = Math.max(
              0,
              roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
            );
            inst.status =
              after === 0
                ? inst.paid_inr > 0
                  ? "paid"
                  : "waived"
                : inst.paid_inr > 0
                  ? "partial"
                  : "unpaid";
            rem = roundInr(rem - alloc);
          }
          ob.updated_at = now;
        }
      }

      ledger.unshift({
        id: ledgerId,
        tx_code: nextLedgerCode(db),
        branch_id: rec.branch_id,
        academic_year: rec.academic_year,
        student_id: rec.student_id,
        obligation_id: rec.obligation_id,
        installment_id: null,
        transaction_id: null,
        receipt_id: null,
        receipt_no: null,
        fee_category_id: rec.fee_category_id,
        category_name: rec.fee_category_name,
        entry_type: "concession",
        direction: "credit",
        amount_inr: rec.computed_amount_inr,
        method: null,
        reference_no: null,
        verification_status: "verified",
        reconciliation_status: "matched",
        reconciliation_note: null,
        related_entry_id: null,
        reason: `Concession (${rec.category_label}): ${rec.reason}`,
        notes: input.note?.trim() || null,
        recorded_by: rec.requested_by,
        recorded_by_user_id: rec.requested_by_user_id,
        verified_by: actor.actorName,
        verified_at: now,
        occurred_at: rec.effective_date || todayIso,
        created_at: now,
      });
    } else if (input.decision === "rejected") {
      rec.status = "rejected";
      rec.reviewed_by = actor.actorName;
      rec.reviewed_at = now;
      rec.review_note = input.note?.trim() || "Rejected by approver";
      rec.updated_at = now;
      rec.audit_history.unshift({
        at: now,
        actor: actor.actorName,
        action: "Rejected",
        note: rec.review_note,
      });
    } else if (input.decision === "revoked") {
      rec.status = "revoked";
      rec.reviewed_by = actor.actorName;
      rec.reviewed_at = now;
      rec.review_note = input.note?.trim() || "Concession revoked";
      rec.updated_at = now;
      rec.audit_history.unshift({
        at: now,
        actor: actor.actorName,
        action: "Revoked",
        note: rec.review_note,
      });

      if (rec.obligation_id) {
        const ob = (db.tables.student_fee_obligations ?? []).find(
          (o) => o.id === rec.obligation_id,
        );
        if (ob) {
          let toRestore = rec.computed_amount_inr;
          for (const inst of [...ob.installments].reverse()) {
            if (toRestore <= 0) break;
            const take = Math.min(toRestore, inst.concession_inr);
            inst.concession_inr = roundInr(inst.concession_inr - take);
            const after = Math.max(
              0,
              roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
            );
            inst.status = after === 0 ? "paid" : inst.paid_inr > 0 ? "partial" : "unpaid";
            toRestore = roundInr(toRestore - take);
          }
          ob.updated_at = now;
        }
      }

      ledger.unshift({
        id: makeUuid(),
        tx_code: nextLedgerCode(db),
        branch_id: rec.branch_id,
        academic_year: rec.academic_year,
        student_id: rec.student_id,
        obligation_id: rec.obligation_id,
        installment_id: null,
        transaction_id: null,
        receipt_id: null,
        receipt_no: null,
        fee_category_id: rec.fee_category_id,
        category_name: rec.fee_category_name,
        entry_type: "reversal",
        direction: "debit",
        amount_inr: rec.computed_amount_inr,
        method: null,
        reference_no: null,
        verification_status: "verified",
        reconciliation_status: "matched",
        reconciliation_note: null,
        related_entry_id: rec.ledger_entry_id,
        reason: `Revoked concession (${rec.category_label}): ${rec.review_note}`,
        notes: null,
        recorded_by: actor.actorName,
        recorded_by_user_id: actor.userId,
        verified_by: actor.actorName,
        verified_at: now,
        occurred_at: todayIso,
        created_at: now,
      });
    }

    if (student?.user_id && (input.decision === "approved" || input.decision === "revoked")) {
      db.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: rec.branch_id,
        user_id: student.user_id,
        target_roles: ["student", "parent"],
        category: "fee",
        title: `Fee Concession ${input.decision === "approved" ? "Approved" : "Revoked"}`,
        message: `${rec.category_label} (${formatCurrencyInr(rec.computed_amount_inr)}) was ${input.decision}.`,
        link_to: "/fees",
        entity_id: rec.id,
        read_by: [],
        created_at: now,
      });
    }
    updated = { ...rec };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "fee_concession",
    entity_id: updated.id,
    action: `fee_concession_${input.decision}`,
    summary: `${input.decision} concession (${formatCurrencyInr(updated.computed_amount_inr)}) for ${student?.full_name ?? updated.student_id}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return updated;
}

/* ---------------- Refunds, Reversals & Adjustments ---------------- */

export function listRefundsAdjustments(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
}): FeeRefundAdjustmentRecord[] {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: ["manage_fees", "approve_fee_refunds"],
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const db = erpRepo.getDatabase();
  return (db.tables.fee_refunds_adjustments ?? [])
    .filter((r) => scope === null || scope.includes(r.branch_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function requestRefundOrAdjustment(
  input: {
    student_id: string;
    academic_year: string;
    record_type: FeeRefundAdjustmentRecord["record_type"];
    related_transaction_id?: string | null;
    obligation_id?: string | null;
    fee_category_name: string;
    amount_inr: number;
    adjustment_direction?: "increase" | "decrease";
    payment_mode?: FeePaymentMode | null;
    reference_no?: string | null;
    reason: string;
    approve_immediately?: boolean;
  },
  actorCtx?: FinanceActorContext,
): FeeRefundAdjustmentRecord {
  const dbSnap = erpRepo.getDatabase();
  const student = dbSnap.tables.students.find((s) => s.id === input.student_id);
  if (!student) throw new Error("Student record not found.");
  const cls = dbSnap.tables.classes.find((c) => c.id === student.class_id);
  const branchId = student.campus_id ?? cls?.campus_id ?? "";
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId,
  });

  if (!input.reason.trim())
    throw new Error("Reason is required for refund, reversal, or adjustment.");
  let amount = assertPositiveAmount(input.amount_inr, "Adjustment / refund amount");

  let relatedTx: FeeTransaction | undefined;
  if (input.related_transaction_id) {
    relatedTx = (dbSnap.tables.fee_transactions ?? []).find(
      (t) => t.id === input.related_transaction_id && t.student_id === student.id,
    );
    if (!relatedTx) throw new Error("Related payment transaction not found for this student.");
    if (relatedTx.status === "reversed" || relatedTx.verification_status === "reversed") {
      throw new Error(`Receipt ${relatedTx.receipt_no} has already been reversed.`);
    }
    if (input.record_type === "reversal" || input.record_type === "duplicate_correction") {
      amount = relatedTx.amount_inr;
    } else if (input.record_type === "refund" && amount > relatedTx.amount_inr) {
      throw new Error(
        `Refund (${formatCurrencyInr(amount)}) cannot exceed original payment (${formatCurrencyInr(relatedTx.amount_inr)}).`,
      );
    }
  } else if (input.record_type === "refund") {
    const account = buildStudentFinancialAccountInternal(dbSnap, student, input.academic_year);
    if (amount > account.netCollectedInr) {
      throw new Error(
        `Refund (${formatCurrencyInr(amount)}) exceeds student's net verified payments (${formatCurrencyInr(account.netCollectedInr)}).`,
      );
    }
  }

  const now = new Date().toISOString();
  const cfg = dbSnap.tables.finance_configs?.[0] ?? getFinanceConfig();
  const canAutoApprove =
    Boolean(input.approve_immediately) &&
    (!cfg.approval_required_for_refunds || hasRolePermission(actor.roles, "approve_fee_refunds"));

  const record: FeeRefundAdjustmentRecord = {
    id: makeUuid(),
    branch_id: branchId,
    academic_year: input.academic_year,
    student_id: student.id,
    record_type: input.record_type,
    related_transaction_id: relatedTx?.id ?? null,
    related_receipt_no: relatedTx?.receipt_no ?? null,
    obligation_id: input.obligation_id ?? relatedTx?.obligation_id ?? null,
    fee_category_name: input.fee_category_name.trim() || relatedTx?.category_name || "Tuition",
    amount_inr: amount,
    adjustment_direction:
      input.record_type === "fee_adjustment"
        ? (input.adjustment_direction ?? "decrease")
        : undefined,
    payment_mode: input.payment_mode ?? relatedTx?.mode ?? null,
    reference_no: input.reference_no?.trim() || null,
    reason: input.reason.trim(),
    status: "pending",
    requested_by: actor.actorName,
    requested_by_user_id: actor.userId,
    approved_by: null,
    approved_at: null,
    review_note: null,
    ledger_entry_id: null,
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.fee_refunds_adjustments ??= []).unshift(record);
  });

  if (canAutoApprove) {
    return reviewRefundOrAdjustment(
      { recordId: record.id, decision: "approved", note: "Approved on submission" },
      actorCtx,
    );
  }

  erpRepo.recordAuditLog({
    branch_id: branchId,
    entity_type: "fee_refund",
    entity_id: record.id,
    action: "fee_refund_adjustment_requested",
    summary: `Requested ${record.record_type} of ${formatCurrencyInr(record.amount_inr)} for ${student.full_name}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return record;
}

export function reviewRefundOrAdjustment(
  input: {
    recordId: string;
    decision: "approved" | "rejected";
    note?: string;
  },
  actorCtx?: FinanceActorContext,
): FeeRefundAdjustmentRecord {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.fee_refunds_adjustments ?? []).find(
    (r) => r.id === input.recordId,
  );
  if (!existing) throw new Error("Refund / adjustment request not found.");
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "approve_fee_refunds",
    branchId: existing.branch_id,
  });
  if (existing.status !== "pending") {
    throw new Error("Only pending refund/adjustment requests can be reviewed.");
  }

  const now = new Date().toISOString();
  const todayIso = getTodayIso();
  const student = dbSnap.tables.students.find((s) => s.id === existing.student_id);
  let updated!: FeeRefundAdjustmentRecord;

  erpRepo.updateDatabase((db) => {
    const rec = (db.tables.fee_refunds_adjustments ?? []).find((r) => r.id === existing.id);
    if (!rec) throw new Error("Refund / adjustment request not found.");
    const ledger = (db.tables.fee_ledger_entries ??= []);

    rec.status = input.decision;
    rec.approved_by = actor.actorName;
    rec.approved_at = now;
    rec.review_note = input.note?.trim() || null;
    rec.updated_at = now;

    if (input.decision === "approved") {
      const ledgerId = makeUuid();
      rec.ledger_entry_id = ledgerId;

      if (
        (rec.record_type === "reversal" || rec.record_type === "duplicate_correction") &&
        rec.related_transaction_id
      ) {
        const tx = db.tables.fee_transactions.find((t) => t.id === rec.related_transaction_id);
        if (tx) {
          const wasVerified =
            tx.verification_status === "verified" ||
            (tx.verification_status === undefined &&
              (tx.status === "paid" || tx.status === "partial"));
          tx.status = "reversed";
          tx.verification_status = "reversed";
          tx.reversed_by = actor.actorName;
          tx.reversed_at = now;
          tx.reversal_reason = rec.reason;

          const rcp = (db.tables.fee_receipts ?? []).find((r) => r.transaction_id === tx.id);
          if (rcp) {
            rcp.status = "voided";
            rcp.verification_status = "reversed";
            rcp.void_reason = rec.reason;
            rcp.voided_by = actor.actorName;
            rcp.voided_at = now;
          }

          if (wasVerified && tx.obligation_id) {
            const ob = (db.tables.student_fee_obligations ?? []).find(
              (o) => o.id === tx.obligation_id,
            );
            if (ob) {
              let toReverse = tx.amount_inr;
              const targets = tx.installment_id
                ? [ob.installments.find((i) => i.id === tx.installment_id)].filter(Boolean)
                : [...ob.installments].reverse();
              for (const inst of targets) {
                if (!inst || toReverse <= 0) break;
                const dec = Math.min(toReverse, inst.paid_inr);
                inst.paid_inr = roundInr(inst.paid_inr - dec);
                const rem = Math.max(
                  0,
                  roundInr(
                    inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr,
                  ),
                );
                inst.status = rem === 0 ? "paid" : inst.paid_inr > 0 ? "partial" : "unpaid";
                toReverse = roundInr(toReverse - dec);
              }
              ob.updated_at = now;
            }
          }
        }
      } else if (rec.record_type === "fee_adjustment" && rec.obligation_id) {
        const ob = (db.tables.student_fee_obligations ?? []).find(
          (o) => o.id === rec.obligation_id,
        );
        if (ob && ob.installments[0]) {
          const delta = rec.adjustment_direction === "increase" ? rec.amount_inr : -rec.amount_inr;
          const inst = ob.installments[0];
          inst.adjusted_inr = roundInr(inst.adjusted_inr + delta);
          const rem = Math.max(
            0,
            roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
          );
          inst.status =
            rem === 0
              ? inst.paid_inr > 0
                ? "paid"
                : "waived"
              : inst.paid_inr > 0
                ? "partial"
                : "unpaid";
          ob.updated_at = now;
        }
      }

      const origLedger = rec.related_transaction_id
        ? ledger.find((e) => e.transaction_id === rec.related_transaction_id)
        : undefined;
      if (
        origLedger &&
        (rec.record_type === "reversal" || rec.record_type === "duplicate_correction")
      ) {
        origLedger.verification_status = "reversed";
      }

      const direction: FeeLedgerEntry["direction"] =
        rec.record_type === "fee_adjustment"
          ? rec.adjustment_direction === "increase"
            ? "debit"
            : "credit"
          : "debit";

      ledger.unshift({
        id: ledgerId,
        tx_code: nextLedgerCode(db),
        branch_id: rec.branch_id,
        academic_year: rec.academic_year,
        student_id: rec.student_id,
        obligation_id: rec.obligation_id,
        installment_id: null,
        transaction_id: rec.related_transaction_id,
        receipt_id: null,
        receipt_no: rec.related_receipt_no,
        fee_category_id: null,
        category_name: rec.fee_category_name,
        entry_type:
          rec.record_type === "refund"
            ? "refund"
            : rec.record_type === "fee_adjustment"
              ? "adjustment"
              : "reversal",
        direction,
        amount_inr: rec.amount_inr,
        method: rec.payment_mode,
        reference_no: rec.reference_no,
        verification_status: "verified",
        reconciliation_status: "matched",
        reconciliation_note: input.note?.trim() || null,
        related_entry_id: origLedger?.id ?? null,
        reason: `${rec.record_type.replace(/_/g, " ")}: ${rec.reason}`,
        notes: input.note?.trim() || null,
        recorded_by: rec.requested_by,
        recorded_by_user_id: rec.requested_by_user_id,
        verified_by: actor.actorName,
        verified_at: now,
        occurred_at: todayIso,
        created_at: now,
      });

      if (student?.user_id) {
        db.tables.notifications.unshift({
          id: makeUuid(),
          branch_id: rec.branch_id,
          user_id: student.user_id,
          target_roles: ["student", "parent"],
          category: "fee",
          title: `Fee ${rec.record_type === "refund" ? "Refund" : "Adjustment / Reversal"} Processed`,
          message: `${rec.fee_category_name} · ${formatCurrencyInr(rec.amount_inr)} (${rec.reason})`,
          link_to: "/fees",
          entity_id: rec.id,
          read_by: [],
          created_at: now,
        });
      }
    }

    updated = { ...rec };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "fee_refund",
    entity_id: updated.id,
    action: `fee_${updated.record_type}_${input.decision}`,
    summary: `${input.decision} ${updated.record_type} (${formatCurrencyInr(updated.amount_inr)}) for ${student?.full_name ?? updated.student_id}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return updated;
}

export function voidFeeReceipt(
  input: { receiptId: string; reason: string },
  actorCtx?: FinanceActorContext,
): FeeRefundAdjustmentRecord {
  const dbSnap = erpRepo.getDatabase();
  const rcp = (dbSnap.tables.fee_receipts ?? []).find((r) => r.id === input.receiptId);
  if (!rcp) throw new Error("Receipt record not found.");
  if (rcp.status === "voided") throw new Error("This receipt is already voided.");
  assertFinanceStaffActor({
    actor: actorCtx,
    permission: "approve_fee_refunds",
    branchId: rcp.branch_id,
  });
  return requestRefundOrAdjustment(
    {
      student_id: rcp.student_id,
      academic_year: rcp.academic_year,
      record_type: "reversal",
      related_transaction_id: rcp.transaction_id,
      fee_category_name: rcp.line_items[0]?.category_name ?? "Tuition",
      amount_inr: rcp.amount_inr,
      payment_mode: rcp.payment_mode,
      reason: input.reason.trim() || "Authorized receipt void",
      approve_immediately: true,
    },
    actorCtx,
  );
}

/* ---------------- Overdue Fees & Follow-Up Communication Logs ---------------- */

export function renderReminderTemplate(
  template: Pick<FinanceReminderTemplateConfig, "subject" | "body_template">,
  account: StudentLedgerSummary,
): { subject: string; body: string } {
  const replaceTokens = (text: string) =>
    text
      .replace(/\{\{student_name\}\}/g, account.student.full_name)
      .replace(/\{\{admission_no\}\}/g, account.student.admission_no)
      .replace(/\{\{class_label\}\}/g, account.classLabel)
      .replace(/\{\{balance_inr\}\}/g, formatCurrencyInr(account.balanceInr))
      .replace(/\{\{due_date\}\}/g, account.nextDueDate || "Immediate")
      .replace(/\{\{academic_year\}\}/g, account.academicYear);

  return {
    subject: replaceTokens(template.subject),
    body: replaceTokens(template.body_template),
  };
}

export function listOverdueFeeAccounts(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  academicYear?: string | null;
  classId?: string | null;
  category?: string;
  onlyOverdue?: boolean;
  minAmountInr?: number;
  search?: string;
}): StudentLedgerSummary[] {
  const list = listStudentFinancialAccounts({
    userId: opts.userId,
    roles: opts.roles,
    branchId: opts.branchId,
    academicYear: opts.academicYear,
    classId: opts.classId,
    search: opts.search,
    statusFilter: "with_balance",
  });

  return list.filter((acc) => {
    if (opts.onlyOverdue && acc.overdueAmountInr <= 0) return false;
    if (opts.minAmountInr && acc.balanceInr < opts.minAmountInr) return false;
    if (opts.category && opts.category !== "all") {
      const hasCat = acc.obligations.some(
        (o) =>
          o.category_name === opts.category &&
          o.installments.some(
            (i) => i.amount_inr - i.paid_inr - i.concession_inr + i.adjusted_inr > 0,
          ),
      );
      if (!hasCat) return false;
    }
    return true;
  });
}

export function logFeeFollowup(
  input: {
    student_id: string;
    academic_year: string;
    channel: FeeFollowupLog["channel"];
    template_id?: string | null;
    template_name?: string | null;
    message_content: string;
    communication_status: FeeFollowupLog["communication_status"];
    promised_date?: string | null;
    next_followup_date?: string | null;
    notes?: string;
  },
  actorCtx?: FinanceActorContext,
): FeeFollowupLog {
  const dbSnap = erpRepo.getDatabase();
  const student = dbSnap.tables.students.find((s) => s.id === input.student_id);
  if (!student) throw new Error("Student not found.");
  const cls = dbSnap.tables.classes.find((c) => c.id === student.class_id);
  const branchId = student.campus_id ?? cls?.campus_id ?? "";
  const actor = assertFinanceStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId,
  });
  if (!input.message_content.trim() && !input.notes?.trim()) {
    throw new Error("Reminder message or follow-up notes are required.");
  }

  const acc = buildStudentFinancialAccountInternal(dbSnap, student, input.academic_year);
  const now = new Date().toISOString();
  const log: FeeFollowupLog = {
    id: makeUuid(),
    branch_id: branchId,
    academic_year: input.academic_year,
    student_id: student.id,
    channel: input.channel,
    template_id: input.template_id ?? null,
    template_name: input.template_name ?? null,
    message_content: input.message_content.trim(),
    outstanding_at_log_inr: acc.balanceInr,
    communication_status: input.communication_status,
    promised_date: input.promised_date?.trim() || null,
    next_followup_date: input.next_followup_date?.trim() || null,
    notes: input.notes?.trim() || "",
    recorded_by: actor.actorName,
    recorded_by_user_id: actor.userId,
    created_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.fee_followups ??= []).unshift(log);
    if (input.channel === "Push / In-App" && student.user_id) {
      db.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: branchId,
        user_id: student.user_id,
        target_roles: ["student", "parent"],
        category: "fee",
        title: input.template_name || "Fee Payment Reminder",
        message: log.message_content,
        link_to: "/fees",
        entity_id: log.id,
        read_by: [],
        created_at: now,
      });
    }
  });

  erpRepo.recordAuditLog({
    branch_id: branchId,
    entity_type: "fee_followup",
    entity_id: log.id,
    action: "fee_followup_logged",
    summary: `Logged ${log.channel} fee follow-up for ${student.full_name} (Balance ${formatCurrencyInr(log.outstanding_at_log_inr)})`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return log;
}

/* ---------------- Finance Dashboard Aggregations (Staff & CEO Shared Engine) ---------------- */

export interface FinanceDashboardAnalytics {
  totalAssignedInr: number;
  approvedConcessionsInr: number;
  pendingConcessionsInr: number;
  netCollectibleInr: number;
  verifiedFeeCollectedInr: number;
  verifiedCafeteriaCollectedInr: number;
  totalVerifiedRevenueInr: number;
  pendingVerificationInr: number;
  pendingVerificationCount: number;
  cafeteriaAwaitingInr: number;
  cafeteriaAwaitingCount: number;
  refundedInr: number;
  reversedInr: number;
  outstandingBalanceInr: number;
  overdueBalanceInr: number;
  collectionRatePct: number | null;
  assignedAccountsCount: number;
  overdueAccountsCount: number;
  unreconciledCount: number;
  discrepancyCount: number;
  duplicateReferenceCount: number;
  byCategory: Array<{
    category: string;
    assignedInr: number;
    collectedInr: number;
    outstandingInr: number;
  }>;
  byBranch: Array<{
    branchId: string;
    code: string;
    branchName: string;
    assignedInr: number;
    feeCollectedInr: number;
    cafeteriaCollectedInr: number;
    totalCollectedInr: number;
    pendingInr: number;
    outstandingInr: number;
    overdueInr: number;
    refundedInr: number;
    concessionsInr: number;
    collectionRatePct: number | null;
  }>;
  byMode: Array<{ mode: string; amountInr: number; count: number }>;
  byClassOutstanding: Array<{
    classId: string;
    classLabel: string;
    outstandingInr: number;
    overdueInr: number;
    studentCount: number;
  }>;
  monthlyTrend: Array<{ month: string; feeInr: number; cafeteriaInr: number; totalInr: number }>;
}

export function computeFinanceAnalyticsSnapshot(opts: {
  branchScope: string[] | null;
  academicYear?: string | null;
  categoryFilter?: string | null;
  modeFilter?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}): FinanceDashboardAnalytics {
  const db = erpRepo.getDatabase();
  const branches = (db.tables.campuses ?? []).filter(
    (b) => opts.branchScope === null || opts.branchScope.includes(b.id),
  );
  const branchIdSet = new Set(branches.map((b) => b.id));
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));

  const inDateBounds = (raw: string | null | undefined) => {
    if (!opts.dateFrom && !opts.dateTo) return true;
    const iso = raw?.slice(0, 10);
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
    if (opts.dateFrom && iso < opts.dateFrom) return false;
    if (opts.dateTo && iso > opts.dateTo) return false;
    return true;
  };

  let totalAssignedInr = 0;
  let approvedConcessionsInr = 0;
  let pendingConcessionsInr = 0;
  let netCollectibleInr = 0;
  let verifiedFeeCollectedInr = 0;
  let verifiedCafeteriaCollectedInr = 0;
  let pendingVerificationInr = 0;
  let pendingVerificationCount = 0;
  let cafeteriaAwaitingInr = 0;
  let cafeteriaAwaitingCount = 0;
  let refundedInr = 0;
  let reversedInr = 0;
  let outstandingBalanceInr = 0;
  let overdueBalanceInr = 0;
  let assignedAccountsCount = 0;
  let overdueAccountsCount = 0;
  let unreconciledCount = 0;
  let discrepancyCount = 0;

  const branchAgg = new Map<
    string,
    {
      assignedInr: number;
      feeCollectedInr: number;
      cafeteriaCollectedInr: number;
      pendingInr: number;
      outstandingInr: number;
      overdueInr: number;
      refundedInr: number;
      concessionsInr: number;
      netPayableInr: number;
    }
  >();
  for (const b of branches) {
    branchAgg.set(b.id, {
      assignedInr: 0,
      feeCollectedInr: 0,
      cafeteriaCollectedInr: 0,
      pendingInr: 0,
      outstandingInr: 0,
      overdueInr: 0,
      refundedInr: 0,
      concessionsInr: 0,
      netPayableInr: 0,
    });
  }

  const catMap = new Map<
    string,
    { assignedInr: number; collectedInr: number; outstandingInr: number }
  >();
  const ensureCat = (name: string) => {
    const key = name || "Other";
    const cur = catMap.get(key) ?? { assignedInr: 0, collectedInr: 0, outstandingInr: 0 };
    catMap.set(key, cur);
    return cur;
  };

  const classOutMap = new Map<
    string,
    { classLabel: string; outstandingInr: number; overdueInr: number; studentCount: number }
  >();

  for (const st of db.tables.students) {
    if (!isStudentActive(st)) continue;
    const branchId = st.campus_id ?? classMap.get(st.class_id)?.campus_id ?? "";
    if (!branchIdSet.has(branchId)) continue;
    const acc = buildStudentFinancialAccountInternal(db, st, opts.academicYear);
    if (acc.obligations.length > 0 || acc.totalAssignedInr > 0) {
      assignedAccountsCount += 1;
    }
    totalAssignedInr = roundInr(totalAssignedInr + acc.totalAssignedInr);
    approvedConcessionsInr = roundInr(approvedConcessionsInr + acc.approvedConcessionsInr);
    pendingConcessionsInr = roundInr(pendingConcessionsInr + acc.pendingConcessionsInr);
    netCollectibleInr = roundInr(netCollectibleInr + acc.netPayableInr);
    outstandingBalanceInr = roundInr(outstandingBalanceInr + acc.balanceInr);
    overdueBalanceInr = roundInr(overdueBalanceInr + acc.overdueAmountInr);
    if (acc.overdueAmountInr > 0) overdueAccountsCount += 1;

    const bEntry = branchAgg.get(branchId);
    if (bEntry) {
      bEntry.assignedInr = roundInr(bEntry.assignedInr + acc.totalAssignedInr);
      bEntry.concessionsInr = roundInr(bEntry.concessionsInr + acc.approvedConcessionsInr);
      bEntry.netPayableInr = roundInr(bEntry.netPayableInr + acc.netPayableInr);
      bEntry.outstandingInr = roundInr(bEntry.outstandingInr + acc.balanceInr);
      bEntry.overdueInr = roundInr(bEntry.overdueInr + acc.overdueAmountInr);
    }

    for (const ob of acc.obligations) {
      if (
        opts.categoryFilter &&
        opts.categoryFilter !== "all" &&
        ob.category_name !== opts.categoryFilter
      ) {
        continue;
      }
      const c = ensureCat(ob.category_name);
      c.assignedInr = roundInr(c.assignedInr + ob.total_amount_inr);
      const obRem = ob.installments.reduce(
        (s, i) =>
          s + Math.max(0, roundInr(i.amount_inr - i.paid_inr - i.concession_inr + i.adjusted_inr)),
        0,
      );
      c.outstandingInr = roundInr(c.outstandingInr + obRem);
    }

    if (acc.balanceInr > 0) {
      const clsEntry = classOutMap.get(acc.classId) ?? {
        classLabel: acc.classLabel,
        outstandingInr: 0,
        overdueInr: 0,
        studentCount: 0,
      };
      clsEntry.outstandingInr = roundInr(clsEntry.outstandingInr + acc.balanceInr);
      clsEntry.overdueInr = roundInr(clsEntry.overdueInr + acc.overdueAmountInr);
      clsEntry.studentCount += 1;
      classOutMap.set(acc.classId, clsEntry);
    }
  }

  const modeMap = new Map<string, { amountInr: number; count: number }>();
  const monthMap = new Map<string, { feeInr: number; cafeteriaInr: number }>();

  for (const tx of db.tables.fee_transactions ?? []) {
    if (!branchIdSet.has(tx.branch_id)) continue;
    if (
      opts.academicYear &&
      opts.academicYear !== "all" &&
      tx.academic_year !== opts.academicYear
    ) {
      continue;
    }
    const txCat = tx.category_name || "Tuition";
    if (opts.categoryFilter && opts.categoryFilter !== "all" && txCat !== opts.categoryFilter) {
      continue;
    }
    if (opts.modeFilter && opts.modeFilter !== "all" && tx.mode !== opts.modeFilter) {
      continue;
    }

    if (tx.status === "reversed" || tx.verification_status === "reversed") {
      if (inDateBounds(tx.reversed_at ?? tx.paid_on ?? tx.created_at)) {
        reversedInr = roundInr(reversedInr + tx.amount_inr);
      }
      continue;
    }
    if (tx.verification_status === "rejected") continue;

    if (tx.reconciliation_status === "discrepancy" || tx.reconciliation_status === "flagged") {
      discrepancyCount += 1;
    } else if (!tx.reconciliation_status || tx.reconciliation_status === "unreconciled") {
      unreconciledCount += 1;
    }

    const isPending =
      tx.verification_status === "pending_verification" ||
      (tx.verification_status === undefined && tx.status === "pending");
    if (isPending) {
      if (tx.created_at && !inDateBounds(tx.created_at)) continue;
      pendingVerificationInr = roundInr(pendingVerificationInr + tx.amount_inr);
      pendingVerificationCount += 1;
      const bEntry = branchAgg.get(tx.branch_id);
      if (bEntry) bEntry.pendingInr = roundInr(bEntry.pendingInr + tx.amount_inr);
      continue;
    }

    if (!inDateBounds(tx.paid_on ?? tx.verified_at)) continue;
    verifiedFeeCollectedInr = roundInr(verifiedFeeCollectedInr + tx.amount_inr);

    const bEntry = branchAgg.get(tx.branch_id);
    if (bEntry) bEntry.feeCollectedInr = roundInr(bEntry.feeCollectedInr + tx.amount_inr);

    const cat = ensureCat(txCat);
    cat.collectedInr = roundInr(cat.collectedInr + tx.amount_inr);

    const m = modeMap.get(tx.mode) ?? { amountInr: 0, count: 0 };
    m.amountInr = roundInr(m.amountInr + tx.amount_inr);
    m.count += 1;
    modeMap.set(tx.mode, m);

    const month = (tx.paid_on ?? tx.verified_at ?? getTodayIso()).slice(0, 7);
    const mo = monthMap.get(month) ?? { feeInr: 0, cafeteriaInr: 0 };
    mo.feeInr = roundInr(mo.feeInr + tx.amount_inr);
    monthMap.set(month, mo);
  }

  for (const ra of db.tables.fee_refunds_adjustments ?? []) {
    if (!branchIdSet.has(ra.branch_id) || ra.status !== "approved" || ra.record_type !== "refund") {
      continue;
    }
    if (
      opts.academicYear &&
      opts.academicYear !== "all" &&
      ra.academic_year !== opts.academicYear
    ) {
      continue;
    }
    if (!inDateBounds(ra.approved_at ?? ra.created_at)) continue;
    refundedInr = roundInr(refundedInr + ra.amount_inr);
    const bEntry = branchAgg.get(ra.branch_id);
    if (bEntry) bEntry.refundedInr = roundInr(bEntry.refundedInr + ra.amount_inr);
  }

  // Cafeteria revenue integration (strictly verified, never double counted)
  if (
    !opts.categoryFilter ||
    opts.categoryFilter === "all" ||
    opts.categoryFilter === "Cafeteria Meal Booklets"
  ) {
    for (const p of db.tables.cafeteria_booklet_purchases ?? []) {
      if (!branchIdSet.has(p.branch_id)) continue;
      if (
        opts.academicYear &&
        opts.academicYear !== "all" &&
        p.academic_year !== opts.academicYear
      ) {
        continue;
      }
      if (
        p.overall_status === "Cancelled" ||
        p.payment_status === "rejected" ||
        p.overall_status === "Payment Rejected"
      ) {
        continue;
      }
      if (p.payment_status === "awaiting_verification") {
        if (!inDateBounds(p.submitted_at ?? p.created_at)) continue;
        cafeteriaAwaitingCount += 1;
        cafeteriaAwaitingInr = roundInr(cafeteriaAwaitingInr + p.total_amount_inr);
        continue;
      }
      if (p.payment_status === "verified") {
        const effDate = p.verified_at ?? p.payment_reported_at ?? p.submitted_at ?? p.created_at;
        if (!inDateBounds(effDate)) continue;
        verifiedCafeteriaCollectedInr = roundInr(
          verifiedCafeteriaCollectedInr + p.total_amount_inr,
        );
        const bEntry = branchAgg.get(p.branch_id);
        if (bEntry) {
          bEntry.cafeteriaCollectedInr = roundInr(
            bEntry.cafeteriaCollectedInr + p.total_amount_inr,
          );
        }
        const cat = ensureCat("Cafeteria Meal Booklets");
        cat.collectedInr = roundInr(cat.collectedInr + p.total_amount_inr);
        const m = modeMap.get("Cafeteria UPI QR") ?? { amountInr: 0, count: 0 };
        m.amountInr = roundInr(m.amountInr + p.total_amount_inr);
        m.count += 1;
        modeMap.set("Cafeteria UPI QR", m);
        const month = effDate.slice(0, 7);
        const mo = monthMap.get(month) ?? { feeInr: 0, cafeteriaInr: 0 };
        mo.cafeteriaInr = roundInr(mo.cafeteriaInr + p.total_amount_inr);
        monthMap.set(month, mo);
      }
    }
  }

  const dupRefs = findDuplicatePaymentReferences();
  let duplicateReferenceCount = 0;
  for (const list of dupRefs.values()) {
    if (list.some((t) => branchIdSet.has(t.branch_id))) duplicateReferenceCount += 1;
  }

  const netFeeAfterRefunds = Math.max(0, roundInr(verifiedFeeCollectedInr - refundedInr));
  const collectionRatePct =
    netCollectibleInr > 0
      ? Math.min(100, Math.round((netFeeAfterRefunds / netCollectibleInr) * 1000) / 10)
      : null;

  return {
    totalAssignedInr,
    approvedConcessionsInr,
    pendingConcessionsInr,
    netCollectibleInr,
    verifiedFeeCollectedInr,
    verifiedCafeteriaCollectedInr,
    totalVerifiedRevenueInr: roundInr(netFeeAfterRefunds + verifiedCafeteriaCollectedInr),
    pendingVerificationInr,
    pendingVerificationCount,
    cafeteriaAwaitingInr,
    cafeteriaAwaitingCount,
    refundedInr,
    reversedInr,
    outstandingBalanceInr,
    overdueBalanceInr,
    collectionRatePct,
    assignedAccountsCount,
    overdueAccountsCount,
    unreconciledCount,
    discrepancyCount,
    duplicateReferenceCount,
    byCategory: [...catMap.entries()].map(([category, v]) => ({ category, ...v })),
    byBranch: branches.map((b) => {
      const a = branchAgg.get(b.id)!;
      const netFee = Math.max(0, roundInr(a.feeCollectedInr - a.refundedInr));
      return {
        branchId: b.id,
        code: b.code,
        branchName: b.name,
        assignedInr: a.assignedInr,
        feeCollectedInr: a.feeCollectedInr,
        cafeteriaCollectedInr: a.cafeteriaCollectedInr,
        totalCollectedInr: roundInr(netFee + a.cafeteriaCollectedInr),
        pendingInr: a.pendingInr,
        outstandingInr: a.outstandingInr,
        overdueInr: a.overdueInr,
        refundedInr: a.refundedInr,
        concessionsInr: a.concessionsInr,
        collectionRatePct:
          a.netPayableInr > 0
            ? Math.min(100, Math.round((netFee / a.netPayableInr) * 1000) / 10)
            : null,
      };
    }),
    byMode: [...modeMap.entries()].map(([mode, v]) => ({ mode, ...v })),
    byClassOutstanding: [...classOutMap.entries()]
      .map(([classId, v]) => ({ classId, ...v }))
      .sort((a, b) => b.outstandingInr - a.outstandingInr),
    monthlyTrend: [...monthMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({
        month,
        feeInr: v.feeInr,
        cafeteriaInr: v.cafeteriaInr,
        totalInr: roundInr(v.feeInr + v.cafeteriaInr),
      })),
  };
}

export function getStaffFinanceDashboard(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  academicYear?: string | null;
  categoryFilter?: string | null;
  modeFilter?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}): FinanceDashboardAnalytics {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_fees",
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  return computeFinanceAnalyticsSnapshot({
    branchScope: scope,
    academicYear: opts.academicYear,
    categoryFilter: opts.categoryFilter,
    modeFilter: opts.modeFilter,
    dateFrom: opts.dateFrom,
    dateTo: opts.dateTo,
  });
}

/* ---------------- 12 Operational Finance Reports + CSV Export ---------------- */

export type FinanceReportId =
  | "daily_collection"
  | "payment_mode"
  | "category_collection"
  | "student_ledger"
  | "class_outstanding"
  | "overdue_installments"
  | "concessions_scholarships"
  | "refunds_reversals"
  | "pending_unreconciled"
  | "cafeteria_summary"
  | "transport_fees"
  | "branch_comparison";

export interface FinanceReportMeta {
  id: FinanceReportId;
  title: string;
  description: string;
}

export const FINANCE_REPORT_CATALOG: FinanceReportMeta[] = [
  {
    id: "daily_collection",
    title: "Daily Collection Report",
    description: "Verified student fee receipts and verified cafeteria collections by date.",
  },
  {
    id: "payment_mode",
    title: "Payment Mode Collection Report",
    description:
      "Collections grouped across Cash, Bank Transfer, UPI, Card, NetBanking, Cheque, and Cafeteria.",
  },
  {
    id: "category_collection",
    title: "Fee Category Collection Report",
    description: "Assigned, collected, and outstanding amounts by fee category.",
  },
  {
    id: "student_ledger",
    title: "Student-wise Fee Ledger Summary",
    description:
      "Consolidated student billed, waivers, verified paid, refunds, and remaining balance.",
  },
  {
    id: "class_outstanding",
    title: "Class-wise & Section-wise Fee Outstanding",
    description: "Remaining and overdue student balances aggregated by class section.",
  },
  {
    id: "overdue_installments",
    title: "Overdue Fees & Installment Dues",
    description: "Past-due student installments with days overdue and follow-up status.",
  },
  {
    id: "concessions_scholarships",
    title: "Concessions & Scholarships Report",
    description: "Requested, approved, rejected, and revoked fee waivers and scholarships.",
  },
  {
    id: "refunds_reversals",
    title: "Refunds, Reversals & Adjustments",
    description:
      "Auditable list of refunds, payment reversals, duplicate corrections, and adjustments.",
  },
  {
    id: "pending_unreconciled",
    title: "Pending Verification & Unreconciled Payments",
    description:
      "Fee & cafeteria submissions awaiting verification plus manual reconciliation flags.",
  },
  {
    id: "cafeteria_summary",
    title: "Cafeteria Revenue & Issuance Summary",
    description: "Verified vs awaiting cafeteria booklet revenue and coupon issuance progress.",
  },
  {
    id: "transport_fees",
    title: "Transport Fee Collection & Dues",
    description: "Route-wise student transport charges, verified collections, and pending dues.",
  },
  {
    id: "branch_comparison",
    title: "Branch-wise Financial Comparison",
    description:
      "Branch comparison across assigned, collected, cafeteria, pending, refunds, and collection %.",
  },
];

export interface FinanceReportResult {
  id: FinanceReportId;
  title: string;
  disclaimer: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  summaryTotals: Array<{ label: string; value: string }>;
}

export function generateFinanceReport(
  reportId: FinanceReportId,
  opts: {
    userId?: string | null;
    roles?: AppRole[];
    branchId?: string | null;
    academicYear?: string | null;
    search?: string;
    dateFrom?: string | null;
    dateTo?: string | null;
  },
): FinanceReportResult {
  const actor = assertFinanceStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_fees",
  });
  const scope = resolveBranchScope(actor.userId, opts.branchId);
  const db = erpRepo.getDatabase();
  const branchMap = new Map(db.tables.campuses.map((b) => [b.id, b]));
  const studentMap = new Map(db.tables.students.map((s) => [s.id, s]));
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const q = (opts.search ?? "").trim().toLowerCase();
  const todayIso = getTodayIso();
  const disclaimer =
    "Operational ERP ledger report generated from live recorded transactions. Not a statutory general ledger or audited financial statement.";

  const inScopeBranch = (bid: string) => scope === null || scope.includes(bid);
  const inAy = (ay: string | undefined) =>
    !opts.academicYear || opts.academicYear === "all" || ay === opts.academicYear;
  const inDates = (isoRaw: string | null | undefined) => {
    if (!opts.dateFrom && !opts.dateTo) return true;
    const d = isoRaw?.slice(0, 10);
    if (!d) return false;
    if (opts.dateFrom && d < opts.dateFrom) return false;
    if (opts.dateTo && d > opts.dateTo) return false;
    return true;
  };
  const matchesQuery = (cells: Array<string | number>) =>
    !q || cells.some((c) => String(c).toLowerCase().includes(q));

  const meta = FINANCE_REPORT_CATALOG.find((m) => m.id === reportId)!;

  if (reportId === "daily_collection") {
    const rows: Array<Array<string | number>> = [];
    let total = 0;
    for (const tx of db.tables.fee_transactions ?? []) {
      if (!inScopeBranch(tx.branch_id) || !inAy(tx.academic_year)) continue;
      if (
        tx.status === "reversed" ||
        tx.verification_status === "rejected" ||
        tx.verification_status === "pending_verification" ||
        tx.status === "pending"
      )
        continue;
      const dt = tx.paid_on ?? tx.verified_at?.slice(0, 10) ?? "";
      if (!inDates(dt)) continue;
      const st = studentMap.get(tx.student_id);
      const row = [
        dt,
        tx.receipt_no,
        branchMap.get(tx.branch_id)?.code ?? tx.branch_id,
        st?.full_name ?? tx.student_id,
        st?.admission_no ?? "—",
        tx.category_name ?? "Tuition",
        tx.head_name,
        tx.mode,
        tx.reference_no ?? "—",
        tx.amount_inr,
      ];
      if (matchesQuery(row)) {
        rows.push(row);
        total = roundInr(total + tx.amount_inr);
      }
    }
    for (const p of db.tables.cafeteria_booklet_purchases ?? []) {
      if (!inScopeBranch(p.branch_id) || !inAy(p.academic_year)) continue;
      if (p.payment_status !== "verified" || p.overall_status === "Cancelled") continue;
      const dt = (p.verified_at ?? p.submitted_at).slice(0, 10);
      if (!inDates(dt)) continue;
      const row = [
        dt,
        p.request_code,
        branchMap.get(p.branch_id)?.code ?? p.branch_id,
        p.recipient_name,
        `${p.recipient_grade}-${p.recipient_section}`,
        "Cafeteria Booklets",
        `Meal Booklets (${p.total_booklets})`,
        p.payment_method,
        p.upi_reference || "—",
        p.total_amount_inr,
      ];
      if (matchesQuery(row)) {
        rows.push(row);
        total = roundInr(total + p.total_amount_inr);
      }
    }
    rows.sort((a, b) => String(b[0]).localeCompare(String(a[0])));
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Date",
        "Receipt / Order",
        "Branch",
        "Student",
        "ID / Class",
        "Category",
        "Description",
        "Mode",
        "Reference",
        "Amount (INR)",
      ],
      rows,
      summaryTotals: [
        { label: "Verified Receipts", value: String(rows.length) },
        { label: "Total Verified Collected", value: formatCurrencyInr(total) },
      ],
    };
  }

  if (reportId === "payment_mode") {
    const snap = computeFinanceAnalyticsSnapshot({
      branchScope: scope,
      academicYear: opts.academicYear,
      dateFrom: opts.dateFrom,
      dateTo: opts.dateTo,
    });
    const rows = snap.byMode
      .map((m) => [
        m.mode,
        m.count,
        m.amountInr,
        snap.verifiedFeeCollectedInr + snap.verifiedCafeteriaCollectedInr > 0
          ? `${Math.round((m.amountInr / (snap.verifiedFeeCollectedInr + snap.verifiedCafeteriaCollectedInr)) * 1000) / 10}%`
          : "0%",
      ])
      .filter(matchesQuery);
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: ["Payment Mode", "Verified Transactions", "Verified Amount (INR)", "Share %"],
      rows,
      summaryTotals: [
        {
          label: "Gross Verified Inflow",
          value: formatCurrencyInr(
            snap.verifiedFeeCollectedInr + snap.verifiedCafeteriaCollectedInr,
          ),
        },
      ],
    };
  }

  if (reportId === "category_collection") {
    const snap = computeFinanceAnalyticsSnapshot({
      branchScope: scope,
      academicYear: opts.academicYear,
      dateFrom: opts.dateFrom,
      dateTo: opts.dateTo,
    });
    const rows = snap.byCategory
      .map((c) => [c.category, c.assignedInr, c.collectedInr, c.outstandingInr])
      .filter(matchesQuery);
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: ["Fee Category", "Assigned (INR)", "Verified Collected (INR)", "Outstanding (INR)"],
      rows,
      summaryTotals: [
        { label: "Total Assigned", value: formatCurrencyInr(snap.totalAssignedInr) },
        { label: "Verified Revenue (Net)", value: formatCurrencyInr(snap.totalVerifiedRevenueInr) },
        { label: "Outstanding", value: formatCurrencyInr(snap.outstandingBalanceInr) },
      ],
    };
  }

  if (reportId === "student_ledger") {
    const accounts = listStudentFinancialAccounts({
      userId: actor.userId,
      roles: actor.roles,
      branchId: opts.branchId,
      academicYear: opts.academicYear,
      search: opts.search,
    });
    const rows = accounts.map((a) => [
      a.student.admission_no,
      a.student.full_name,
      a.classLabel,
      branchMap.get(a.branchId)?.code ?? a.branchId,
      a.totalAssignedInr,
      a.approvedConcessionsInr,
      a.verifiedPaidInr,
      a.refundedInr,
      a.balanceInr,
      a.overdueAmountInr,
      a.accountStatus.replace(/_/g, " "),
    ]);
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Admission No",
        "Student Name",
        "Class",
        "Branch",
        "Assigned (INR)",
        "Concessions (INR)",
        "Verified Paid (INR)",
        "Refunded (INR)",
        "Balance (INR)",
        "Overdue (INR)",
        "Status",
      ],
      rows,
      summaryTotals: [
        { label: "Student Accounts", value: String(accounts.length) },
        {
          label: "Total Balance",
          value: formatCurrencyInr(accounts.reduce((s, a) => s + a.balanceInr, 0)),
        },
        {
          label: "Total Overdue",
          value: formatCurrencyInr(accounts.reduce((s, a) => s + a.overdueAmountInr, 0)),
        },
      ],
    };
  }

  if (reportId === "class_outstanding") {
    const accounts = listStudentFinancialAccounts({
      userId: actor.userId,
      roles: actor.roles,
      branchId: opts.branchId,
      academicYear: opts.academicYear,
    });
    const clsAgg = new Map<
      string,
      {
        label: string;
        branch: string;
        students: number;
        withBalance: number;
        assigned: number;
        paid: number;
        outstanding: number;
        overdue: number;
      }
    >();
    for (const a of accounts) {
      const cur = clsAgg.get(a.classId) ?? {
        label: a.classLabel,
        branch: branchMap.get(a.branchId)?.code ?? a.branchId,
        students: 0,
        withBalance: 0,
        assigned: 0,
        paid: 0,
        outstanding: 0,
        overdue: 0,
      };
      cur.students += 1;
      if (a.balanceInr > 0) cur.withBalance += 1;
      cur.assigned = roundInr(cur.assigned + a.totalAssignedInr);
      cur.paid = roundInr(cur.paid + a.netCollectedInr);
      cur.outstanding = roundInr(cur.outstanding + a.balanceInr);
      cur.overdue = roundInr(cur.overdue + a.overdueAmountInr);
      clsAgg.set(a.classId, cur);
    }
    const rows = [...clsAgg.values()]
      .sort((a, b) => b.outstanding - a.outstanding)
      .map((c) => [
        c.branch,
        c.label,
        c.students,
        c.withBalance,
        c.assigned,
        c.paid,
        c.outstanding,
        c.overdue,
      ])
      .filter(matchesQuery);
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Branch",
        "Class-Section",
        "Active Students",
        "With Balance",
        "Assigned (INR)",
        "Collected (INR)",
        "Outstanding (INR)",
        "Overdue (INR)",
      ],
      rows,
      summaryTotals: [
        { label: "Classes Covered", value: String(rows.length) },
        {
          label: "Total Outstanding",
          value: formatCurrencyInr(rows.reduce((s, r) => s + Number(r[6]), 0)),
        },
      ],
    };
  }

  if (reportId === "overdue_installments") {
    const accounts = listStudentFinancialAccounts({
      userId: actor.userId,
      roles: actor.roles,
      branchId: opts.branchId,
      academicYear: opts.academicYear,
      search: opts.search,
    });
    const rows: Array<Array<string | number>> = [];
    for (const a of accounts) {
      for (const ob of a.obligations) {
        for (const inst of ob.installments) {
          const rem = Math.max(
            0,
            roundInr(inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr),
          );
          const days = diffDaysIso(inst.due_date, todayIso);
          if (rem > 0 && days > 0) {
            rows.push([
              a.student.admission_no,
              a.student.full_name,
              a.classLabel,
              ob.category_name,
              `${ob.title} · ${inst.label}`,
              inst.due_date,
              days,
              rem,
              a.lastFollowup?.communication_status ?? "none",
            ]);
          }
        }
      }
    }
    rows.sort((a, b) => Number(b[6]) - Number(a[6]));
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Admission No",
        "Student",
        "Class",
        "Category",
        "Installment",
        "Due Date",
        "Days Overdue",
        "Overdue Balance (INR)",
        "Follow-up Status",
      ],
      rows,
      summaryTotals: [
        { label: "Overdue Installments", value: String(rows.length) },
        {
          label: "Total Overdue",
          value: formatCurrencyInr(rows.reduce((s, r) => s + Number(r[7]), 0)),
        },
      ],
    };
  }

  if (reportId === "concessions_scholarships") {
    const list = listFeeConcessions({
      userId: actor.userId,
      roles: actor.roles,
      branchId: opts.branchId,
    });
    const rows = list
      .filter((c) => inAy(c.academic_year) && inDates(c.effective_date))
      .map((c) => {
        const st = studentMap.get(c.student_id);
        return [
          c.effective_date,
          st?.admission_no ?? "—",
          st?.full_name ?? c.student_id,
          c.category_label,
          c.fee_category_name,
          c.value_type === "percentage" ? `${c.raw_value}%` : formatCurrencyInr(c.raw_value),
          c.computed_amount_inr,
          c.status,
          c.reviewed_by ?? "Pending",
          c.reason,
        ];
      })
      .filter(matchesQuery);
    const approvedSum = list
      .filter((c) => c.status === "approved" && inAy(c.academic_year))
      .reduce((s, c) => s + c.computed_amount_inr, 0);
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Effective Date",
        "Admission No",
        "Student",
        "Concession Type",
        "Fee Category",
        "Rule Value",
        "Waiver (INR)",
        "Status",
        "Approver",
        "Reason",
      ],
      rows,
      summaryTotals: [
        { label: "Total Records", value: String(rows.length) },
        { label: "Approved Concessions", value: formatCurrencyInr(approvedSum) },
      ],
    };
  }

  if (reportId === "refunds_reversals") {
    const list = listRefundsAdjustments({
      userId: actor.userId,
      roles: actor.roles,
      branchId: opts.branchId,
    });
    const rows = list
      .filter((r) => inAy(r.academic_year) && inDates(r.created_at))
      .map((r) => {
        const st = studentMap.get(r.student_id);
        return [
          r.created_at.slice(0, 10),
          st?.admission_no ?? "—",
          st?.full_name ?? r.student_id,
          r.record_type.replace(/_/g, " "),
          r.related_receipt_no ?? "—",
          r.fee_category_name,
          r.amount_inr,
          r.status,
          r.approved_by ?? "Pending",
          r.reason,
        ];
      })
      .filter(matchesQuery);
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Date",
        "Admission No",
        "Student",
        "Type",
        "Related Receipt",
        "Category",
        "Amount (INR)",
        "Status",
        "Approver",
        "Reason",
      ],
      rows,
      summaryTotals: [{ label: "Total Entries", value: String(rows.length) }],
    };
  }

  if (reportId === "pending_unreconciled") {
    const rows: Array<Array<string | number>> = [];
    for (const tx of db.tables.fee_transactions ?? []) {
      if (!inScopeBranch(tx.branch_id) || !inAy(tx.academic_year)) continue;
      if (tx.status === "reversed" || tx.verification_status === "rejected") continue;
      const isPending =
        tx.verification_status === "pending_verification" ||
        (tx.verification_status === undefined && tx.status === "pending");
      const recon = tx.reconciliation_status ?? "unreconciled";
      if (!isPending && recon === "matched") continue;
      const st = studentMap.get(tx.student_id);
      const row = [
        "Fee",
        tx.receipt_no,
        branchMap.get(tx.branch_id)?.code ?? tx.branch_id,
        st?.full_name ?? tx.student_id,
        tx.mode,
        tx.reference_no ?? "Missing Ref",
        tx.amount_inr,
        tx.verification_status ?? tx.status,
        recon,
        tx.reconciliation_note ?? "—",
      ];
      if (matchesQuery(row)) rows.push(row);
    }
    for (const p of db.tables.cafeteria_booklet_purchases ?? []) {
      if (!inScopeBranch(p.branch_id) || !inAy(p.academic_year)) continue;
      if (p.payment_status !== "awaiting_verification" || p.overall_status === "Cancelled")
        continue;
      const row = [
        "Cafeteria",
        p.request_code,
        branchMap.get(p.branch_id)?.code ?? p.branch_id,
        p.recipient_name,
        p.payment_method,
        p.upi_reference || "Missing Ref",
        p.total_amount_inr,
        p.payment_status,
        "unreconciled",
        p.overall_status,
      ];
      if (matchesQuery(row)) rows.push(row);
    }
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Stream",
        "Receipt / Order",
        "Branch",
        "Student",
        "Mode",
        "Reference",
        "Amount (INR)",
        "Verification",
        "Reconciliation",
        "Notes",
      ],
      rows,
      summaryTotals: [
        { label: "Items Requiring Action", value: String(rows.length) },
        {
          label: "Total Exposure",
          value: formatCurrencyInr(rows.reduce((s, r) => s + Number(r[6]), 0)),
        },
      ],
    };
  }

  if (reportId === "cafeteria_summary") {
    const rows: Array<Array<string | number>> = [];
    let verifiedInr = 0;
    let awaitingInr = 0;
    for (const p of db.tables.cafeteria_booklet_purchases ?? []) {
      if (!inScopeBranch(p.branch_id) || !inAy(p.academic_year)) continue;
      if (!inDates(p.submitted_at)) continue;
      if (p.payment_status === "verified" && p.overall_status !== "Cancelled") {
        verifiedInr = roundInr(verifiedInr + p.total_amount_inr);
      } else if (p.payment_status === "awaiting_verification" && p.overall_status !== "Cancelled") {
        awaitingInr = roundInr(awaitingInr + p.total_amount_inr);
      }
      const row = [
        p.submitted_at.slice(0, 10),
        p.request_code,
        branchMap.get(p.branch_id)?.code ?? p.branch_id,
        p.recipient_name,
        `${p.recipient_grade}-${p.recipient_section}`,
        p.breakfast_qty,
        p.lunch_qty,
        p.total_amount_inr,
        p.payment_status,
        p.overall_status,
      ];
      if (matchesQuery(row)) rows.push(row);
    }
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Submitted",
        "Order Code",
        "Branch",
        "Recipient",
        "Class",
        "Breakfast Qty",
        "Lunch Qty",
        "Amount (INR)",
        "Payment Status",
        "Fulfilment Status",
      ],
      rows,
      summaryTotals: [
        { label: "Verified Cafeteria Revenue", value: formatCurrencyInr(verifiedInr) },
        { label: "Awaiting Verification", value: formatCurrencyInr(awaitingInr) },
      ],
    };
  }

  if (reportId === "transport_fees") {
    const accounts = listStudentFinancialAccounts({
      userId: actor.userId,
      roles: actor.roles,
      branchId: opts.branchId,
      academicYear: opts.academicYear,
      search: opts.search,
    });
    const rows: Array<Array<string | number>> = [];
    let totalAssigned = 0;
    let totalPaid = 0;
    let totalBal = 0;
    for (const a of accounts) {
      const transportObs = a.obligations.filter(
        (o) => o.source_type === "transport" || o.category_name === "Transport",
      );
      if (!a.student.transport_route && transportObs.length === 0) continue;
      const assigned = transportObs.reduce((s, o) => s + o.total_amount_inr, 0);
      const paid = transportObs.reduce(
        (s, o) => s + o.installments.reduce((si, i) => si + i.paid_inr, 0),
        0,
      );
      const bal = Math.max(
        0,
        roundInr(
          assigned -
            paid -
            transportObs.reduce(
              (s, o) => s + o.installments.reduce((si, i) => si + i.concession_inr, 0),
              0,
            ),
        ),
      );
      totalAssigned = roundInr(totalAssigned + assigned);
      totalPaid = roundInr(totalPaid + paid);
      totalBal = roundInr(totalBal + bal);
      rows.push([
        a.student.admission_no,
        a.student.full_name,
        a.classLabel,
        a.student.transport_route ?? "—",
        a.student.transport_mode ?? "—",
        assigned,
        paid,
        bal,
      ]);
    }
    return {
      id: reportId,
      title: meta.title,
      disclaimer,
      columns: [
        "Admission No",
        "Student",
        "Class",
        "Route",
        "Mode",
        "Assigned Transport Fee (INR)",
        "Paid (INR)",
        "Balance (INR)",
      ],
      rows,
      summaryTotals: [
        { label: "Transport Subscribers", value: String(rows.length) },
        { label: "Total Assigned", value: formatCurrencyInr(totalAssigned) },
        { label: "Total Paid", value: formatCurrencyInr(totalPaid) },
        { label: "Balance", value: formatCurrencyInr(totalBal) },
      ],
    };
  }

  // branch_comparison
  const snap = computeFinanceAnalyticsSnapshot({
    branchScope: scope,
    academicYear: opts.academicYear,
    dateFrom: opts.dateFrom,
    dateTo: opts.dateTo,
  });
  const rows = snap.byBranch
    .map((b) => [
      b.code,
      b.branchName,
      b.assignedInr,
      b.concessionsInr,
      b.feeCollectedInr,
      b.cafeteriaCollectedInr,
      b.totalCollectedInr,
      b.pendingInr,
      b.refundedInr,
      b.outstandingInr,
      b.overdueInr,
      b.collectionRatePct !== null ? `${b.collectionRatePct}%` : "N/A",
    ])
    .filter(matchesQuery);
  return {
    id: reportId,
    title: meta.title,
    disclaimer,
    columns: [
      "Code",
      "Branch",
      "Assigned (INR)",
      "Concessions (INR)",
      "Fee Collected (INR)",
      "Cafeteria (INR)",
      "Net Total Revenue (INR)",
      "Pending Verification (INR)",
      "Refunded (INR)",
      "Outstanding (INR)",
      "Overdue (INR)",
      "Collection %",
    ],
    rows,
    summaryTotals: [
      { label: "Branches", value: String(rows.length) },
      { label: "Net Verified Revenue", value: formatCurrencyInr(snap.totalVerifiedRevenueInr) },
      { label: "Outstanding Balance", value: formatCurrencyInr(snap.outstandingBalanceInr) },
    ],
  };
}

function csvEscape(v: string | number): string {
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildFinanceReportCsv(report: FinanceReportResult): string {
  return [
    report.columns.map(csvEscape).join(","),
    ...report.rows.map((r) => r.map(csvEscape).join(",")),
  ].join("\n");
}
