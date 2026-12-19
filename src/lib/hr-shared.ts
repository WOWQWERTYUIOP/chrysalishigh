import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import { createDefaultHrConfig } from "@/lib/storage/seed-hr";
import { makeUuid } from "@/lib/storage/seed";
import type {
  AppRole,
  EmployeeStatus,
  HrConfig,
  HrEmployee,
  HrEmployeeHistoryEntry,
  PermissionKey,
} from "@/lib/storage/types";

export interface HrActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

export const SEPARATED_EMPLOYEE_STATUSES: ReadonlySet<EmployeeStatus> = new Set([
  "inactive",
  "resigned",
  "terminated",
  "retired",
  "transferred",
]);

export const NON_ASSIGNABLE_EMPLOYEE_STATUSES: ReadonlySet<EmployeeStatus> = new Set([
  "inactive",
  "resigned",
  "terminated",
  "retired",
  "suspended",
  "transferred",
]);

export function isEmployeeActiveForAssignment(status: EmployeeStatus | undefined | null): boolean {
  if (!status) return true;
  return !NON_ASSIGNABLE_EMPLOYEE_STATUSES.has(status);
}

export function isEmployeeSeparated(status: EmployeeStatus | undefined | null): boolean {
  if (!status) return false;
  return SEPARATED_EMPLOYEE_STATUSES.has(status);
}

export function getHrActorIdentity(actor?: HrActorContext): {
  userId: string;
  roles: AppRole[];
  actorName: string;
} {
  const userId = actor?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  if (!userId) {
    throw new Error("Authentication required for HR operations.");
  }
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  if (roles.length === 0) {
    throw new Error("Forbidden: no assigned role found for this user.");
  }
  const prof = erpRepo.getProfile(userId);
  const user = erpRepo.getDatabase().users.find((u) => u.id === userId);
  const actorName =
    prof?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    user?.email ||
    "Staff User";
  return { userId, roles, actorName };
}

export function assertHrPermission(opts: {
  actor?: HrActorContext;
  permission?: PermissionKey | PermissionKey[];
  branchId?: string | null;
}): { userId: string; roles: AppRole[]; actorName: string } {
  const identity = getHrActorIdentity(opts.actor);
  if (identity.roles.every((r) => r === "student" || r === "parent")) {
    throw new Error("Forbidden: staff or HR role authorization required.");
  }
  if (opts.permission) {
    const reqs = Array.isArray(opts.permission) ? opts.permission : [opts.permission];
    const ok = reqs.some((p) => hasRolePermission(identity.roles, p));
    if (!ok) {
      throw new Error(`Forbidden: missing ${reqs.join(" or ")} permission.`);
    }
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(identity.userId) !== null) {
        throw new Error("Forbidden: organization-wide HR scope required.");
      }
    } else if (
      opts.branchId !== "all" &&
      !erpRepo.canAccessBranch(identity.userId, opts.branchId)
    ) {
      throw new Error("Forbidden: cross-branch HR access denied.");
    }
  }
  return identity;
}

export function resolveEmployeeForUser(userId?: string | null): HrEmployee | null {
  const targetUserId = userId ?? erpRepo.getCurrentUser()?.id ?? null;
  if (!targetUserId) return null;
  const db = erpRepo.getDatabase();
  const user = db.users.find((u) => u.id === targetUserId);
  const email = user?.email?.trim().toLowerCase();
  const staffRow = db.tables.staff_members.find(
    (s) => s.user_id === targetUserId || (email && s.email?.trim().toLowerCase() === email),
  );
  return (
    db.tables.hr_employees.find(
      (e) =>
        e.user_id === targetUserId ||
        (staffRow?.employee_id && e.id === staffRow.employee_id) ||
        (staffRow?.id && e.staff_member_id === staffRow.id) ||
        (email && e.email?.trim().toLowerCase() === email),
    ) ?? null
  );
}

export function assertSelfOrHrPermission(opts: {
  employeeId: string;
  hrPermission: PermissionKey | PermissionKey[];
  actor?: HrActorContext;
}): {
  userId: string;
  roles: AppRole[];
  actorName: string;
  employee: HrEmployee;
  isSelf: boolean;
} {
  const identity = getHrActorIdentity(opts.actor);
  const db = erpRepo.getDatabase();
  const emp = db.tables.hr_employees.find((e) => e.id === opts.employeeId);
  if (!emp) throw new Error("Employee record not found.");

  const selfEmp = resolveEmployeeForUser(identity.userId);
  const isSelf = Boolean(
    selfEmp?.id === emp.id || (emp.user_id && emp.user_id === identity.userId),
  );

  const reqs = Array.isArray(opts.hrPermission) ? opts.hrPermission : [opts.hrPermission];
  const hasHrPerm = reqs.some((p) => hasRolePermission(identity.roles, p));
  if (hasHrPerm && erpRepo.canAccessBranch(identity.userId, emp.branch_id)) {
    return { ...identity, employee: emp, isSelf };
  }
  if (isSelf && hasRolePermission(identity.roles, "employee_self_service")) {
    return { ...identity, employee: emp, isSelf: true };
  }
  throw new Error("Forbidden: insufficient permission for this employee record.");
}

export function filterHrByBranch<T extends { branch_id: string | null }>(
  rows: T[],
  userId: string,
  selectedBranchId?: string | null,
): T[] {
  const scope = erpRepo.getAuthorizedBranchIds(userId);
  const allowed = scope === null ? null : new Set(scope);
  return rows.filter((r) => {
    if (r.branch_id === null) {
      if (selectedBranchId && selectedBranchId !== "all") {
        // Org-wide records remain visible across branches
        return true;
      }
      return true;
    }
    if (allowed && !allowed.has(r.branch_id)) return false;
    if (selectedBranchId && selectedBranchId !== "all" && r.branch_id !== selectedBranchId) {
      return false;
    }
    return true;
  });
}

export function getHrConfigSnapshot(): HrConfig {
  const db = erpRepo.getDatabase();
  return (
    db.tables.hr_configs?.[0] ??
    createDefaultHrConfig(new Date().toISOString(), db.organisation?.id)
  );
}

export function updateHrConfig(
  patch: Partial<Omit<HrConfig, "id" | "organisation_id" | "updated_at" | "updated_by">>,
  actor?: HrActorContext,
): HrConfig {
  const { userId, actorName } = assertHrPermission({
    actor,
    permission: "hr_configure_policies",
  });
  const now = new Date().toISOString();
  let updated!: HrConfig;
  erpRepo.updateDatabase((db) => {
    if (!Array.isArray(db.tables.hr_configs) || db.tables.hr_configs.length === 0) {
      db.tables.hr_configs = [createDefaultHrConfig(now, db.organisation?.id)];
    }
    const current = db.tables.hr_configs[0]!;
    updated = {
      ...current,
      ...patch,
      updated_by: actorName,
      updated_at: now,
    };
    db.tables.hr_configs[0] = updated;
  });
  erpRepo.recordAuditLog({
    branch_id: null,
    entity_type: "hr_config",
    entity_id: updated.id,
    action: "hr_policy_updated",
    summary: `HR configuration updated by ${actorName} (school_approved=${String(updated.school_approved)})`,
    actor_user_id: userId,
    actor_name: actorName,
  });
  return updated;
}

export function pushHrEmployeeHistory(
  db: ReturnType<typeof erpRepo.getDatabase>,
  entry: Omit<HrEmployeeHistoryEntry, "id" | "created_at">,
) {
  if (!Array.isArray(db.tables.hr_employee_histories)) {
    db.tables.hr_employee_histories = [];
  }
  db.tables.hr_employee_histories.unshift({
    id: makeUuid(),
    created_at: new Date().toISOString(),
    ...entry,
  });
}

export function sanitizeCsvValue(val: string | number | null | undefined): string {
  const raw = val == null ? "" : String(val);
  const trimmedStart = raw.replace(/^\s+/, "");
  const neutralized =
    trimmedStart.length > 0 && /^[=+\-@\t\r]/.test(trimmedStart) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function toSanitizedCsv(
  headers: string[],
  rows: (string | number | null | undefined)[][],
): string {
  return [
    headers.map(sanitizeCsvValue).join(","),
    ...rows.map((r) => r.map(sanitizeCsvValue).join(",")),
  ].join("\n");
}
