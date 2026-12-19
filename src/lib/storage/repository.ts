import {
  CURRENT_SCHEMA_VERSION,
  CAMPUS_VARTHUR_ID,
  ORG_ID,
  createSeedDatabase,
  makeUuid,
} from "./seed";
import {
  hashDevPasswordSync,
  sha256HexSync,
  verifyDevPasswordSync,
} from "@/lib/platform/password-hash";
import type {
  AppRole,
  AuditLogEntry,
  AuthSession,
  Branch,
  ErpDatabaseSchema,
  LocalUser,
  ParentChildPermissions,
  StudentRow,
  UserProfile,
  UserRoleAssignment,
} from "./types";

const STORAGE_KEY = "chrysalis-erp-store-v2";
const LEGACY_V1_STORAGE_KEY = "chv-mock-db-v1";
export const RECOVERY_BACKUP_KEY = "chrysalis-erp-recovery-backup-v1";
export const PRE_RESTORE_BACKUP_KEY = "chrysalis-erp-pre-restore-snapshot-v1";
const SESSION_KEY = "chrysalis-erp-session-v2";
const LEGACY_SESSION_KEY = "chv-mock-session-v1";
let lastSessionExpired = false;

export type StorageErrorCode = "QUOTA_EXCEEDED" | "STORAGE_WRITE_FAILED";

export class StoragePersistenceError extends Error {
  readonly code: StorageErrorCode;
  readonly cause?: unknown;

  constructor(code: StorageErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "StoragePersistenceError";
    this.code = code;
    this.cause = cause;
  }
}

export interface PersistenceEvent {
  id: string;
  type: "corruption_recovered" | "write_error";
  title: string;
  message: string;
  backupKey?: string;
  recoveryResetFailed?: boolean;
  timestamp: string;
}

type Row = Record<string, any>;
type AuthCallback = (
  event: "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED",
  session: AuthSession | null,
) => void;
type DbCallback = () => void;
type PersistenceCallback = (event: PersistenceEvent) => void;

const listeners = new Set<AuthCallback>();
const dbListeners = new Set<DbCallback>();
const persistenceListeners = new Set<PersistenceCallback>();
const pendingPersistenceEvents: PersistenceEvent[] = [];
let lastPersistenceError: StoragePersistenceError | null = null;
let ssrFallbackDb: ErpDatabaseSchema | null = null;
let storageListenerAttached = false;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function deepClone<T>(value: T): T {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value);
    } catch {
      // Fallback to JSON clone below
    }
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const anyErr = err as { name?: unknown; code?: unknown };
  return (
    anyErr.name === "QuotaExceededError" ||
    anyErr.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    anyErr.code === 22 ||
    anyErr.code === 1014
  );
}

function emitPersistenceEvent(input: Omit<PersistenceEvent, "id" | "timestamp">): void {
  const event: PersistenceEvent = {
    id: makeUuid(),
    timestamp: new Date().toISOString(),
    ...input,
  };
  if (persistenceListeners.size === 0) {
    pendingPersistenceEvents.push(event);
    if (pendingPersistenceEvents.length > 20) {
      pendingPersistenceEvents.shift();
    }
    return;
  }
  for (const cb of persistenceListeners) {
    try {
      cb(event);
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribePersistenceEvents(cb: PersistenceCallback): () => void {
  persistenceListeners.add(cb);
  return () => {
    persistenceListeners.delete(cb);
  };
}

export function consumePendingPersistenceEvents(): PersistenceEvent[] {
  if (pendingPersistenceEvents.length === 0) return [];
  return pendingPersistenceEvents.splice(0, pendingPersistenceEvents.length);
}

export function getLastPersistenceError(): StoragePersistenceError | null {
  return lastPersistenceError;
}

export function clearPersistenceStateForTests(): void {
  lastPersistenceError = null;
  pendingPersistenceEvents.length = 0;
  ssrFallbackDb = null;
}

function notifyDbChange() {
  for (const cb of dbListeners) {
    try {
      cb();
    } catch {
      // Ignore subscriber errors
    }
  }
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

function ensureStorageSyncListener() {
  if (!isBrowser() || storageListenerAttached) return;
  storageListenerAttached = true;
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key === STORAGE_KEY) {
      notifyDbChange();
    }
    if (!event.key || event.key === SESSION_KEY || event.key === LEGACY_SESSION_KEY) {
      const nextSession = erpRepo.getSession();
      notifyAuth(nextSession ? "SIGNED_IN" : "SIGNED_OUT", nextSession);
      notifyDbChange();
    }
  });
}

function cloneSeed(): ErpDatabaseSchema {
  return createSeedDatabase();
}

/**
 * Safely migrates any older or partially malformed stored schema to
 * CURRENT_SCHEMA_VERSION, backfilling any missing tables or new branch fields
 * from fresh seed defaults without crashing.
 */
export function migrateDatabase(raw: unknown): ErpDatabaseSchema {
  const fresh = cloneSeed();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return fresh;
  }

  const candidate = raw as Partial<ErpDatabaseSchema>;
  const rawTables = (
    candidate.tables && typeof candidate.tables === "object" && !Array.isArray(candidate.tables)
      ? candidate.tables
      : {}
  ) as Record<string, unknown>;

  const hadTable = (key: string): boolean => Array.isArray(rawTables[key]);
  const hadUsers = Array.isArray(candidate.users);

  const isNonDemoStore = candidate.isDemoData === false;
  const REFERENCE_CONFIG_TABLES = new Set([
    "campuses",
    "role_permissions",
    "admission_stage_configs",
    "departments",
    "designations",
    "cce_config_rules",
    "cafeteria_booklet_products",
    "finance_configs",
    "hr_configs",
    "exam_types",
    "exam_grading_configs",
    "academic_years",
    "school_policies",
  ]);

  // Merge tables carefully: preserve intentionally empty arrays; for non-demo stores never backfill seeded operational rows.
  const mergedTables: Record<string, any[]> = {};
  for (const key of Object.keys(fresh.tables)) {
    const existing = rawTables[key];
    if (Array.isArray(existing)) {
      mergedTables[key] = deepClone(existing);
    } else if (isNonDemoStore && !REFERENCE_CONFIG_TABLES.has(key)) {
      mergedTables[key] = [];
    } else {
      mergedTables[key] = deepClone((fresh.tables as unknown as Record<string, any[]>)[key] ?? []);
    }
  }

  // Ensure existing branch records have v2 multi-branch metadata without resurrecting deleted branches
  const seedBranchMap = new Map(fresh.tables.campuses.map((b) => [b.id, b]));
  mergedTables.campuses = (mergedTables.campuses as Branch[]).map((b) => {
    const template = seedBranchMap.get(b.id);
    return template ? { ...template, ...b } : b;
  });

  // Normalize missing schema fields on existing rows ONLY when a table already existed (never re-insert deleted rows)
  const normalizeExistingById = (tableKey: string, idKey = "id") => {
    if (!hadTable(tableKey)) return;
    const target = mergedTables[tableKey] as Row[];
    const seeded = (fresh.tables as unknown as Record<string, Row[]>)[tableKey] ?? [];
    const seedMap = new Map(seeded.map((r) => [r[idKey], r]));
    for (let idx = 0; idx < target.length; idx++) {
      const existing = target[idx];
      if (!existing) continue;
      const seedMatch = seedMap.get(existing[idKey]);
      if (seedMatch) {
        target[idx] = { ...seedMatch, ...existing };
      }
    }
  };
  normalizeExistingById("classes");
  normalizeExistingById("students");
  normalizeExistingById("staff_members");
  normalizeExistingById("hr_employees");
  normalizeExistingById("cafeteria_booklet_products");

  // For role_permissions: add any newly introduced AppRole entries and backfill missing PermissionKey flags on existing roles
  const seededPermByRole = new Map(fresh.tables.role_permissions.map((p) => [p.role, p]));
  if (hadTable("role_permissions")) {
    const targetPerms = mergedTables.role_permissions as Row[];
    for (const seedEntry of fresh.tables.role_permissions) {
      if (!targetPerms.some((p) => p.role === seedEntry.role)) {
        targetPerms.push(deepClone(seedEntry));
      }
    }
    for (const entry of targetPerms) {
      const seedEntry = seededPermByRole.get(entry.role as AppRole);
      if (seedEntry) {
        entry.permissions =
          entry.permissions && typeof entry.permissions === "object"
            ? { ...entry.permissions }
            : {};
        for (const [k, v] of Object.entries(seedEntry.permissions)) {
          if (entry.permissions[k] === undefined) {
            entry.permissions[k] = v;
          }
        }
      }
    }
  }

  // Only normalize existing homework_items fields when homework_items table already existed
  if (hadTable("homework_items")) {
    const existingHW = mergedTables.homework_items as Row[];
    const hwSeedMap = new Map(fresh.tables.homework_items.map((h) => [h.id, h]));
    for (let i = 0; i < existingHW.length; i++) {
      const item = existingHW[i];
      if (!item) continue;
      const seedMatch = hwSeedMap.get(item.id);
      existingHW[i] = {
        ...(seedMatch ?? {}),
        ...item,
        assigned_date:
          item.assigned_date ??
          item.scheduled_for ??
          (typeof item.created_at === "string"
            ? item.created_at.slice(0, 10)
            : seedMatch?.assigned_date),
        academic_year: item.academic_year ?? seedMatch?.academic_year ?? "2026-27",
      };
    }
  }

  const mergedUsers: LocalUser[] = hadUsers
    ? deepClone(candidate.users as LocalUser[])
    : isNonDemoStore
      ? []
      : fresh.users;

  // Normalize missing authorized_branch_ids on existing role assignments without resurrecting deleted assignments
  if (hadTable("user_roles")) {
    const existingRoles = mergedTables.user_roles as UserRoleAssignment[];
    for (const target of existingRoles) {
      if (target && target.authorized_branch_ids === undefined) {
        const seedMatch = fresh.tables.user_roles.find(
          (r) => r.user_id === target.user_id && r.role === target.role,
        );
        target.authorized_branch_ids = seedMatch
          ? seedMatch.authorized_branch_ids
          : target.role === "system_admin" || target.role === "ceo"
            ? null
            : target.campus_id
              ? [target.campus_id]
              : [];
      }
    }
  }

  const migrated: ErpDatabaseSchema = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    seededAt: typeof candidate.seededAt === "string" ? candidate.seededAt : fresh.seededAt,
    isDemoData: typeof candidate.isDemoData === "boolean" ? candidate.isDemoData : true,
    organisation:
      candidate.organisation && typeof candidate.organisation === "object"
        ? {
            ...fresh.organisation,
            ...candidate.organisation,
            timezone:
              candidate.organisation.timezone || fresh.organisation.timezone || "Asia/Kolkata",
          }
        : fresh.organisation,
    users: mergedUsers,
    storage:
      candidate.storage &&
      typeof candidate.storage === "object" &&
      !Array.isArray(candidate.storage)
        ? deepClone(candidate.storage as ErpDatabaseSchema["storage"])
        : {},
    tables: mergedTables as ErpDatabaseSchema["tables"],
  };
  normalizeCafeteriaPurchases(migrated);
  normalizeHomeworkItems(migrated);
  normalizeFinanceState(migrated, fresh);
  normalizeHrState(migrated, fresh);
  normalizeTransportState(migrated, fresh);
  normalizeAdmissionsState(migrated);
  normalizeExamAndDocsState(migrated, fresh);
  normalizeParentPortalState(migrated, fresh);
  normalizeStage1State(migrated, fresh);
  sanitizeUserCredentials(migrated);
  if (migrated.isDemoData) {
    normalizeTimetables(migrated, fresh);
  }
  return migrated;
}

/**
 * Converts any legacy plaintext `user.password` entries into salted SHA-256
 * dev-stage hashes and removes the plaintext field before persistence.
 */
function sanitizeUserCredentials(db: ErpDatabaseSchema): boolean {
  let changed = false;
  if (!Array.isArray(db.users)) return false;
  const tenantId = db.organisation?.tenant_id || db.organisation?.id || ORG_ID;
  for (const user of db.users) {
    if (!user.tenant_id) {
      user.tenant_id = tenantId;
      changed = true;
    }
    if (typeof user.password === "string" && user.password.length > 0) {
      if (!user.password_hash || !user.password_salt) {
        const hashed = hashDevPasswordSync(user.password);
        user.password_hash = hashed.password_hash;
        user.password_salt = hashed.password_salt;
        user.password_algo = hashed.password_algo;
        user.password_migrated_at = hashed.password_migrated_at;
      }
      delete user.password;
      changed = true;
    } else if ("password" in user && user.password === undefined) {
      delete user.password;
      changed = true;
    }
  }
  return changed;
}

function hashAuditEntryCanonical(entry: Omit<AuditLogEntry, "entry_hash">): string {
  return sha256HexSync(
    JSON.stringify({
      id: entry.id,
      created_at: entry.created_at,
      tenant_id: entry.tenant_id ?? null,
      branch_id: entry.branch_id ?? null,
      module: entry.module ?? null,
      entity_type: entry.entity_type,
      entity_id: entry.entity_id,
      action: entry.action,
      summary: entry.summary,
      previous_summary: entry.previous_summary ?? null,
      next_summary: entry.next_summary ?? null,
      reason: entry.reason ?? null,
      approver_user_id: entry.approver_user_id ?? null,
      actor_user_id: entry.actor_user_id ?? null,
      actor_role: entry.actor_role ?? null,
      prev_hash: entry.prev_hash ?? null,
    }),
  );
}

function normalizeHrState(db: ErpDatabaseSchema, fresh?: ErpDatabaseSchema): boolean {
  let changed = false;
  const tables = db.tables;
  if (!Array.isArray(tables.hr_configs) || tables.hr_configs.length === 0) {
    const src = fresh ?? cloneSeed();
    tables.hr_configs = deepClone(src.tables.hr_configs);
    changed = true;
  }
  const ensureArr = (key: keyof ErpDatabaseSchema["tables"]) => {
    if (!Array.isArray(tables[key])) {
      (tables as unknown as Record<string, any[]>)[key] = [];
      changed = true;
    }
  };
  ensureArr("hr_employee_histories");
  ensureArr("hr_onboarding_checklists");
  ensureArr("hr_exit_cases");
  ensureArr("hr_attendance_logs");
  ensureArr("hr_attendance_corrections");
  ensureArr("hr_leave_balances");
  ensureArr("hr_comp_profiles");
  ensureArr("hr_payroll_runs");
  ensureArr("hr_payroll_items");
  ensureArr("hr_training_programs");
  ensureArr("hr_training_records");
  ensureArr("hr_employee_documents");

  const staffList = Array.isArray(tables.staff_members) ? tables.staff_members : [];
  const empList = Array.isArray(tables.hr_employees) ? tables.hr_employees : [];
  const cfg = tables.hr_configs[0];
  const now = new Date().toISOString();
  const academicYear = db.organisation?.academic_year || "2026-27";

  for (const emp of empList) {
    if (!emp.staff_member_id) {
      const matchedStaff = staffList.find(
        (s) =>
          (emp.user_id && s.user_id === emp.user_id) ||
          (emp.employee_no &&
            s.employee_no?.trim().toUpperCase() === emp.employee_no.trim().toUpperCase()) ||
          (emp.email && s.email?.trim().toLowerCase() === emp.email.trim().toLowerCase()),
      );
      if (matchedStaff) {
        emp.staff_member_id = matchedStaff.id;
        matchedStaff.employee_id = emp.id;
        changed = true;
      }
    }
    if (emp.access_active === undefined) {
      emp.access_active = !["inactive", "resigned", "terminated", "retired"].includes(emp.status);
      changed = true;
    }
    if (
      cfg &&
      !tables.hr_leave_balances.some(
        (b) => b.employee_id === emp.id && b.academic_year === academicYear,
      )
    ) {
      for (const cat of cfg.leave_categories.filter((c) => c.active)) {
        tables.hr_leave_balances.push({
          id: makeUuid(),
          employee_id: emp.id,
          branch_id: emp.branch_id,
          academic_year: academicYear,
          leave_code: cat.code,
          leave_name: cat.name,
          allocated_days: cat.annual_entitlement_days,
          carried_forward_days: 0,
          accrued_days: cat.annual_entitlement_days,
          used_days: 0,
          pending_days: 0,
          lwp_days: 0,
          updated_at: now,
        });
      }
      changed = true;
    }
  }
  return changed;
}

function normalizeTransportState(db: ErpDatabaseSchema, fresh?: ErpDatabaseSchema): boolean {
  let changed = false;
  const tables = db.tables;
  const ensureArr = (key: keyof ErpDatabaseSchema["tables"]) => {
    if (!Array.isArray(tables[key])) {
      (tables as unknown as Record<string, any[]>)[key] = [];
      changed = true;
    }
  };
  ensureArr("transport_configs");
  ensureArr("transport_vehicles");
  ensureArr("transport_maintenance_logs");
  ensureArr("transport_routes");
  ensureArr("transport_stops");
  ensureArr("transport_crew_assignments");
  ensureArr("transport_student_allocations");
  ensureArr("transport_route_change_requests");
  ensureArr("transport_trips");
  ensureArr("transport_trip_attendance");
  ensureArr("transport_incidents");
  ensureArr("transport_gps_snapshots");

  // Ensure default configurable policy entry exists without inventing school approvals
  if (tables.transport_configs.length === 0) {
    const now = new Date().toISOString();
    tables.transport_configs.push({
      id: "tcfg-org-default",
      organisation_id: db.organisation?.id || ORG_ID,
      branch_id: null,
      compliance_alert_days: 30,
      enforce_capacity_hard_limit: true,
      allow_route_change_requests: true,
      auto_sync_student_fee_obligations: true,
      auto_deactivate_on_withdrawal: true,
      gps_provider_mode: "hardware_pending",
      gps_freshness_threshold_seconds: 120,
      notification_delivery_mode: "in_app_local",
      notify_on_delay: true,
      notify_on_cancellation: true,
      notify_on_breakdown: true,
      notify_on_route_change: true,
      notify_on_allocation_change: true,
      school_approved: false,
      updated_by: "Schema v9 Migration",
      updated_at: now,
    });
    changed = true;
  }

  // On demo stores migrating from <= v8, populate anchored transport demo rows if completely empty
  if (db.isDemoData && fresh) {
    if (tables.transport_vehicles.length === 0 && Array.isArray(fresh.tables.transport_vehicles)) {
      tables.transport_vehicles = deepClone(fresh.tables.transport_vehicles);
      changed = true;
    }
    if (tables.transport_routes.length === 0 && Array.isArray(fresh.tables.transport_routes)) {
      tables.transport_routes = deepClone(fresh.tables.transport_routes);
      changed = true;
    }
    if (tables.transport_stops.length === 0 && Array.isArray(fresh.tables.transport_stops)) {
      tables.transport_stops = deepClone(fresh.tables.transport_stops);
      changed = true;
    }
    if (
      tables.transport_maintenance_logs.length === 0 &&
      Array.isArray(fresh.tables.transport_maintenance_logs)
    ) {
      tables.transport_maintenance_logs = deepClone(fresh.tables.transport_maintenance_logs);
      changed = true;
    }
    if (tables.transport_trips.length === 0 && Array.isArray(fresh.tables.transport_trips)) {
      tables.transport_trips = deepClone(fresh.tables.transport_trips);
      changed = true;
    }
    if (
      tables.transport_student_allocations.length === 0 &&
      Array.isArray(fresh.tables.transport_student_allocations)
    ) {
      const studentIds = new Set((tables.students ?? []).map((s) => s.id));
      tables.transport_student_allocations = deepClone(
        fresh.tables.transport_student_allocations.filter((a) => studentIds.has(a.student_id)),
      );
      changed = true;
    }
  }
  return changed;
}

function normalizeAdmissionsState(db: ErpDatabaseSchema): boolean {
  let changed = false;
  const tables = db.tables;
  const ensureArr = (key: keyof ErpDatabaseSchema["tables"]) => {
    if (!Array.isArray(tables[key])) {
      (tables as unknown as Record<string, any[]>)[key] = [];
      changed = true;
    }
  };
  ensureArr("admission_configs");
  ensureArr("admission_document_requirements");
  ensureArr("admission_applications");
  ensureArr("admission_documents");
  ensureArr("admission_assessments");
  ensureArr("admission_seat_capacities");
  ensureArr("admission_offers");
  ensureArr("admission_fee_configs");
  ensureArr("admission_communications");
  ensureArr("admission_follow_up_tasks");

  if (tables.admission_configs.length === 0) {
    const now = new Date().toISOString();
    tables.admission_configs.push({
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
        "PROVISIONAL ADMISSION OFFER (Draft Template — Pending School Legal Review)\n\nOffer No: {{offer_no}}\nDate: {{offer_date}}\nApplicant: {{student_name}}\nCampus: {{campus_name}}\nAcademic Year: {{academic_year}}\nGrade: {{grade}}\nAcceptance Deadline: {{acceptance_deadline}}\n\nPlease confirm acceptance with the campus admissions office.",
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
      policy_note:
        "Default unapproved template. Configure policies, fees, capacities, and legal terms before live use.",
      updated_at: now,
      updated_by: "Schema v10 Migration",
    });
    changed = true;
  }

  return changed;
}

function normalizeExamAndDocsState(db: ErpDatabaseSchema, fresh?: ErpDatabaseSchema): boolean {
  let changed = false;
  const tables = db.tables;
  const ensureArr = (key: keyof ErpDatabaseSchema["tables"]) => {
    if (!Array.isArray(tables[key])) {
      (tables as unknown as Record<string, any[]>)[key] = [];
      changed = true;
    }
  };
  ensureArr("exam_types");
  ensureArr("examinations");
  ensureArr("exam_subjects");
  ensureArr("exam_schedules");
  ensureArr("exam_grading_configs");
  ensureArr("exam_marks_submissions");
  ensureArr("exam_student_marks");
  ensureArr("report_card_templates");
  ensureArr("report_card_records");
  ensureArr("school_documents");
  ensureArr("school_document_access_logs");

  if (tables.exam_types.length === 0) {
    const src = fresh ?? cloneSeed();
    tables.exam_types = deepClone(src.tables.exam_types);
    changed = true;
  }
  if (tables.exam_grading_configs.length === 0) {
    const src = fresh ?? cloneSeed();
    tables.exam_grading_configs = deepClone(src.tables.exam_grading_configs);
    changed = true;
  }
  return changed;
}

function normalizeParentPortalState(db: ErpDatabaseSchema, fresh?: ErpDatabaseSchema): boolean {
  let changed = false;
  const tables = db.tables;
  const hadGuardiansTable = Array.isArray(tables.parent_guardians);
  const ensureArr = (key: keyof ErpDatabaseSchema["tables"]) => {
    if (!Array.isArray(tables[key])) {
      (tables as unknown as Record<string, any[]>)[key] = [];
      changed = true;
    }
  };
  ensureArr("parent_guardians");
  ensureArr("parent_child_links");
  ensureArr("parent_leave_requests");
  ensureArr("parent_message_threads");
  ensureArr("parent_message_entries");

  // Lossless upgrade of pre-existing demo stores (v11 -> v12) without resurrecting deleted rows once v12 exists
  if (db.isDemoData && !hadGuardiansTable) {
    const src = fresh ?? cloneSeed();
    const existingUserIds = new Set((db.users ?? []).map((u) => u.id));
    for (const u of src.users) {
      const rolesForUser = src.tables.user_roles.filter((r) => r.user_id === u.id);
      if (rolesForUser.some((r) => r.role === "parent") && !existingUserIds.has(u.id)) {
        db.users.push(deepClone(u));
        existingUserIds.add(u.id);
        const prof = src.tables.profiles.find((p) => p.id === u.id);
        if (prof && !tables.profiles.some((p) => p.id === u.id)) {
          tables.profiles.push(deepClone(prof));
        }
        for (const ur of rolesForUser) {
          if (!tables.user_roles.some((r) => r.user_id === u.id && r.role === ur.role)) {
            tables.user_roles.push(deepClone(ur));
          }
        }
        changed = true;
      }
    }
    const studentIds = new Set((tables.students ?? []).map((s) => s.id));
    tables.parent_guardians = deepClone(src.tables.parent_guardians);
    tables.parent_child_links = deepClone(
      src.tables.parent_child_links.filter((l) => studentIds.has(l.student_id)),
    );
    tables.parent_leave_requests = deepClone(
      src.tables.parent_leave_requests.filter((lr) => studentIds.has(lr.student_id)),
    );
    tables.parent_message_threads = deepClone(
      src.tables.parent_message_threads.filter((th) => studentIds.has(th.student_id)),
    );
    const activeThreadIds = new Set(tables.parent_message_threads.map((th) => th.id));
    tables.parent_message_entries = deepClone(
      src.tables.parent_message_entries.filter((me) => activeThreadIds.has(me.thread_id)),
    );
    changed = true;
  }

  return changed;
}

function normalizeStage1State(db: ErpDatabaseSchema, fresh?: ErpDatabaseSchema): boolean {
  let changed = false;
  const tables = db.tables;
  const ensureArr = (key: keyof ErpDatabaseSchema["tables"]) => {
    if (!Array.isArray(tables[key])) {
      (tables as unknown as Record<string, unknown[]>)[key] = [];
      changed = true;
    }
  };
  ensureArr("academic_years");
  ensureArr("student_lifecycle_events");
  ensureArr("timetable_revisions");
  ensureArr("timetable_substitutions");
  ensureArr("student_development_records");
  ensureArr("student_behavior_records");
  ensureArr("student_counselling_appointments");
  ensureArr("school_policies");
  if (tables.academic_years.length === 0) {
    const src = fresh ?? cloneSeed();
    tables.academic_years = deepClone(src.tables.academic_years);
    changed = true;
  }
  if (tables.school_policies.length === 0) {
    const src = fresh ?? cloneSeed();
    tables.school_policies = deepClone(src.tables.school_policies);
    changed = true;
  }
  return changed;
}

function normalizeFinanceState(db: ErpDatabaseSchema, fresh?: ErpDatabaseSchema): boolean {
  let changed = false;
  const tables = db.tables;
  if (!Array.isArray(tables.finance_configs) || tables.finance_configs.length === 0) {
    const src = fresh ?? cloneSeed();
    tables.finance_configs = deepClone(src.tables.finance_configs);
    changed = true;
  }
  const ensureArr = (key: keyof ErpDatabaseSchema["tables"]) => {
    if (!Array.isArray(tables[key])) {
      (tables as unknown as Record<string, any[]>)[key] = [];
      changed = true;
    }
  };
  ensureArr("fee_plans");
  ensureArr("student_fee_obligations");
  ensureArr("fee_ledger_entries");
  ensureArr("fee_concessions");
  ensureArr("fee_refunds_adjustments");
  ensureArr("fee_receipts");
  ensureArr("fee_followups");
  ensureArr("transport_fee_rules");

  // Backfill 1-to-1 deterministic receipt records for any existing fee_transactions missing a receipt row
  const txList = Array.isArray(tables.fee_transactions) ? tables.fee_transactions : [];
  const receiptByTx = new Set((tables.fee_receipts ?? []).map((r) => r.transaction_id));
  const studentMap = new Map((tables.students ?? []).map((s) => [s.id, s]));
  const classMap = new Map((tables.classes ?? []).map((c) => [c.id, c]));
  const branchMap = new Map((tables.campuses ?? []).map((b) => [b.id, b]));
  for (const tx of txList) {
    if (receiptByTx.has(tx.id)) continue;
    const st = studentMap.get(tx.student_id);
    const cls = st ? classMap.get(st.class_id) : undefined;
    const br = branchMap.get(tx.branch_id);
    const vStatus =
      tx.verification_status ?? (tx.status === "pending" ? "pending_verification" : "verified");
    const recId = tx.receipt_id ?? makeUuid();
    tables.fee_receipts.push({
      id: recId,
      receipt_no: tx.receipt_no,
      transaction_id: tx.id,
      ledger_entry_id: null,
      branch_id: tx.branch_id,
      branch_name: br?.name ?? tx.branch_id,
      academic_year: tx.academic_year,
      student_id: tx.student_id,
      student_name: st?.full_name ?? tx.student_id,
      admission_no: st?.admission_no ?? "—",
      class_label: cls ? `${cls.grade}-${cls.section}` : "—",
      payment_mode: tx.mode,
      reference_no: tx.reference_no ?? null,
      payment_date:
        tx.paid_on ?? tx.created_at?.slice(0, 10) ?? new Date().toISOString().slice(0, 10),
      amount_inr: tx.amount_inr,
      verification_status: vStatus,
      balance_before_inr: null,
      balance_after_inr: null,
      line_items: [
        {
          title: tx.head_name,
          category_name: tx.category_name ?? "Fee Payment",
          amount_inr: tx.amount_inr,
        },
      ],
      status: tx.status === "reversed" ? "voided" : "issued",
      void_reason: tx.reversal_reason ?? null,
      voided_by: tx.reversed_by ?? null,
      voided_at: tx.reversed_at ?? null,
      issued_by: tx.recorded_by,
      issued_at: tx.verified_at ?? tx.paid_on ?? new Date().toISOString(),
      print_count: 1,
      last_printed_at: null,
    });
    tx.receipt_id = recId;
    receiptByTx.add(tx.id);
    changed = true;
  }
  return changed;
}

function normalizeTimetables(db: ErpDatabaseSchema, fresh?: ErpDatabaseSchema): boolean {
  if (!db.isDemoData) return false;
  const list = db.tables.timetables;
  if (!Array.isArray(list)) return false;
  const legacyIds = new Set(["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]);
  let changed = false;

  for (let i = 0; i < list.length; i++) {
    const tt = list[i];
    if (!tt || !Array.isArray(tt.published_slots) || !Array.isArray(tt.draft_slots)) continue;
    const isUntouchedLegacyDemo =
      tt.published_slots.length > 0 &&
      tt.published_slots.length <= 8 &&
      tt.published_slots.every((s: Row) => legacyIds.has(String(s?.id ?? ""))) &&
      tt.draft_slots.every((s: Row) => legacyIds.has(String(s?.id ?? "")));
    if (isUntouchedLegacyDemo) {
      const seedDb = fresh ?? cloneSeed();
      const seedMatch = seedDb.tables.timetables.find((s) => s.class_id === tt.class_id);
      if (seedMatch) {
        tt.draft_slots = (seedMatch.draft_slots as Row[]).map((s) => ({ ...s }));
        tt.published_slots = (seedMatch.published_slots as Row[]).map((s) => ({ ...s }));
        changed = true;
      }
    }
  }
  return changed;
}

function normalizeCafeteriaPurchases(db: ErpDatabaseSchema): boolean {
  let changed = false;
  const list = db.tables.cafeteria_booklet_purchases;
  if (!Array.isArray(list)) return false;

  for (const req of list) {
    if (req.payment_status === "verified" && req.overall_status !== "Cancelled") {
      if (
        req.issuance_status === "partially_issued" &&
        req.overall_status === "Ready for Collection"
      ) {
        req.overall_status = "Partially Issued";
        changed = true;
      } else if (
        req.delivery_preference === "deliver_to_student" &&
        req.overall_status === "Ready for Collection"
      ) {
        req.overall_status =
          req.issuance_status === "issued"
            ? "Delivered to Student"
            : req.issuance_status === "partially_issued"
              ? "Partially Issued"
              : "Payment Verified — Awaiting Delivery";
        changed = true;
      } else if (
        req.delivery_preference === "deliver_to_student" &&
        req.issuance_status === "issued" &&
        req.overall_status === "Issued"
      ) {
        req.overall_status = "Delivered to Student";
        changed = true;
      }
    }
  }
  return changed;
}

function normalizeHomeworkItems(db: ErpDatabaseSchema): boolean {
  let changed = false;
  const list = db.tables.homework_items;
  if (!Array.isArray(list)) return false;
  const fallbackToday = new Date().toISOString().slice(0, 10);

  for (const item of list) {
    if (!item.assigned_date) {
      item.assigned_date =
        item.scheduled_for ||
        (typeof item.created_at === "string" && item.created_at.length >= 10
          ? item.created_at.slice(0, 10)
          : fallbackToday);
      changed = true;
    }
    if (!item.academic_year) {
      item.academic_year = db.organisation?.academic_year || "2026-27";
      changed = true;
    }
    if (!Array.isArray(item.attachments)) {
      item.attachments = [];
      changed = true;
    }
  }
  return changed;
}

function backupCorruptRawState(raw: string, sourceKey: string): boolean {
  if (!isBrowser()) return false;
  try {
    window.localStorage.setItem(
      RECOVERY_BACKUP_KEY,
      JSON.stringify({
        savedAt: new Date().toISOString(),
        sourceKey,
        raw,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

function recoverFromCorruptStorage(raw: string, sourceKey: string): ErpDatabaseSchema {
  const backupSaved = backupCorruptRawState(raw, sourceKey);
  const fresh = cloneSeed();
  try {
    writeDb(fresh, { notify: false, emitErrorEvent: false });
    emitPersistenceEvent({
      type: "corruption_recovered",
      title: "Corrupted local storage reset",
      message: backupSaved
        ? `Stored data was corrupted and reset to defaults. A recovery snapshot was preserved in "${RECOVERY_BACKUP_KEY}".`
        : "Stored data was corrupted and reset to defaults.",
      backupKey: backupSaved ? RECOVERY_BACKUP_KEY : undefined,
    });
    return fresh;
  } catch (writeErr) {
    const err =
      writeErr instanceof StoragePersistenceError
        ? writeErr
        : new StoragePersistenceError(
            "STORAGE_WRITE_FAILED",
            "Corrupt storage was detected and resetting defaults failed.",
            writeErr,
          );
    lastPersistenceError = err;
    emitPersistenceEvent({
      type: "write_error",
      title: "Storage recovery reset failed",
      message: err.message,
      backupKey: backupSaved ? RECOVERY_BACKUP_KEY : undefined,
      recoveryResetFailed: true,
    });
    throw err;
  }
}

function readDb(): ErpDatabaseSchema {
  if (!isBrowser()) {
    if (!ssrFallbackDb) ssrFallbackDb = cloneSeed();
    return ssrFallbackDb;
  }

  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      console.warn("[erp-store] Malformed JSON in primary storage; backing up and resetting.", err);
      return recoverFromCorruptStorage(raw, STORAGE_KEY);
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      console.warn("[erp-store] Invalid root object in primary storage; backing up and resetting.");
      return recoverFromCorruptStorage(raw, STORAGE_KEY);
    }

    const candidate = parsed as Partial<ErpDatabaseSchema>;
    if (
      candidate.schemaVersion === CURRENT_SCHEMA_VERSION &&
      candidate.tables &&
      typeof candidate.tables === "object" &&
      !Array.isArray(candidate.tables) &&
      Array.isArray(candidate.users)
    ) {
      const typed = candidate as ErpDatabaseSchema;
      const c1 = normalizeCafeteriaPurchases(typed);
      const c2 = normalizeHomeworkItems(typed);
      const c3 = normalizeTimetables(typed);
      const c4 = normalizeFinanceState(typed);
      const c5 = normalizeHrState(typed);
      const c6 = normalizeTransportState(typed);
      const c7 = normalizeAdmissionsState(typed);
      const c8 = normalizeExamAndDocsState(typed);
      const c9 = normalizeParentPortalState(typed);
      const c10 = sanitizeUserCredentials(typed);
      if (c1 || c2 || c3 || c4 || c5 || c6 || c7 || c8 || c9 || c10) {
        writeDb(typed, { notify: false });
      }
      return typed;
    }

    const migrated = migrateDatabase(candidate);
    writeDb(migrated, { notify: false });
    return migrated;
  }

  // Attempt one-time migration from legacy v1 key if present
  const legacyRaw = window.localStorage.getItem(LEGACY_V1_STORAGE_KEY);
  if (legacyRaw) {
    let parsedLegacy: unknown;
    try {
      parsedLegacy = JSON.parse(legacyRaw);
    } catch (err) {
      console.warn("[erp-store] Malformed JSON in legacy storage; backing up and resetting.", err);
      return recoverFromCorruptStorage(legacyRaw, LEGACY_V1_STORAGE_KEY);
    }

    if (!parsedLegacy || typeof parsedLegacy !== "object" || Array.isArray(parsedLegacy)) {
      return recoverFromCorruptStorage(legacyRaw, LEGACY_V1_STORAGE_KEY);
    }

    const migrated = migrateDatabase(parsedLegacy);
    writeDb(migrated, { notify: false });
    return migrated;
  }

  const fresh = cloneSeed();
  writeDb(fresh, { notify: false });
  return fresh;
}

function writeDb(
  db: ErpDatabaseSchema,
  opts?: { notify?: boolean; emitErrorEvent?: boolean },
): void {
  const notify = opts?.notify ?? true;
  const emitErrorEvent = opts?.emitErrorEvent ?? true;

  sanitizeUserCredentials(db);
  if (!isBrowser()) {
    ssrFallbackDb = db;
    lastPersistenceError = null;
    if (notify) notifyDbChange();
    return;
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    lastPersistenceError = null;
    if (notify) notifyDbChange();
  } catch (err) {
    const quota = isQuotaExceededError(err);
    const wrapped = new StoragePersistenceError(
      quota ? "QUOTA_EXCEEDED" : "STORAGE_WRITE_FAILED",
      quota
        ? "Browser localStorage quota reached. Remove old attachments or free browser storage before saving."
        : "Unable to persist changes to browser localStorage.",
      err,
    );
    lastPersistenceError = wrapped;
    if (emitErrorEvent) {
      emitPersistenceEvent({
        type: "write_error",
        title: quota ? "Storage quota reached" : "Save failed",
        message: wrapped.message,
      });
    }
    console.warn("[erp-store] Failed to persist state to localStorage.", wrapped);
    throw wrapped;
  }
}

function makeToken(userId: string): string {
  const header = "eyJhbGciOiJub25lIn0";
  const payload =
    typeof btoa === "function"
      ? btoa(JSON.stringify({ sub: userId })).replace(/=/g, "")
      : Buffer.from(JSON.stringify({ sub: userId })).toString("base64url");
  return `${header}.${payload}.local`;
}

function buildSession(u: LocalUser, expiresAtMs = Date.now() + SESSION_TTL_MS): AuthSession {
  const remainingSec = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
  return {
    access_token: makeToken(u.id),
    token_type: "bearer",
    expires_in: remainingSec,
    expires_at: Math.floor(expiresAtMs / 1000),
    user: {
      id: u.id,
      email: u.email,
      user_metadata: u.user_metadata,
      created_at: u.created_at,
    },
  };
}

function readStoredSession(): { userId: string | null; expiresAt?: number; expired: boolean } {
  if (!isBrowser()) return { userId: null, expired: false };
  try {
    const raw =
      window.localStorage.getItem(SESSION_KEY) ?? window.localStorage.getItem(LEGACY_SESSION_KEY);
    if (!raw) return { userId: null, expired: false };
    const parsed = JSON.parse(raw) as { userId?: string; expiresAt?: number };
    const userId = typeof parsed?.userId === "string" ? parsed.userId : null;
    if (!userId) return { userId: null, expired: false };
    if (typeof parsed.expiresAt === "number" && Date.now() > parsed.expiresAt) {
      window.localStorage.removeItem(SESSION_KEY);
      window.localStorage.removeItem(LEGACY_SESSION_KEY);
      return { userId: null, expired: true };
    }
    return {
      userId,
      expiresAt: typeof parsed.expiresAt === "number" ? parsed.expiresAt : undefined,
      expired: false,
    };
  } catch {
    return { userId: null, expired: false };
  }
}

function writeStoredSessionUserId(userId: string | null): number {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  if (!isBrowser()) return expiresAt;
  try {
    if (userId) {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify({ userId, expiresAt }));
      window.localStorage.removeItem(LEGACY_SESSION_KEY);
    } else {
      window.localStorage.removeItem(SESSION_KEY);
      window.localStorage.removeItem(LEGACY_SESSION_KEY);
    }
    return expiresAt;
  } catch (err) {
    const quota = isQuotaExceededError(err);
    const wrapped = new StoragePersistenceError(
      quota ? "QUOTA_EXCEEDED" : "STORAGE_WRITE_FAILED",
      quota
        ? "Browser localStorage quota reached. Unable to store sign-in session."
        : "Unable to persist sign-in session to browser localStorage.",
      err,
    );
    lastPersistenceError = wrapped;
    emitPersistenceEvent({
      type: "write_error",
      title: quota ? "Storage quota reached" : "Session write failed",
      message: wrapped.message,
    });
    throw wrapped;
  }
}

function notifyAuth(
  event: "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED",
  session: AuthSession | null,
) {
  for (const cb of listeners) {
    try {
      cb(event, session);
    } catch {
      // Ignore listener errors
    }
  }
}

/* ---------------- Query Builder preserving existing school-api ergonomics ---------------- */

function resolveRelations(
  table: string,
  row: Row,
  selectStr: string,
  tables: Record<string, Row[]>,
): Row {
  const out = { ...row };
  if (selectStr.includes("campuses(") && "campus_id" in row) {
    const campus = (tables.campuses ?? []).find((c) => c.id === row.campus_id) ?? null;
    out.campuses = campus ? { id: campus.id, name: campus.name, slug: campus.slug } : null;
  }
  if (selectStr.includes("classes") && "class_id" in row) {
    const cls = (tables.classes ?? []).find((c) => c.id === row.class_id) ?? null;
    out.classes = cls
      ? {
          id: cls.id,
          grade: cls.grade,
          section: cls.section,
          subject: cls.subject,
          campus_id: cls.campus_id,
        }
      : null;
  }
  if (selectStr.includes("lesson_plan_topics(") && table === "lesson_plans") {
    out.lesson_plan_topics = (tables.lesson_plan_topics ?? [])
      .filter((t) => t.plan_id === row.id)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  }
  return out;
}

function getFieldValue(row: Row, field: string, tables: Record<string, Row[]>): any {
  if (!field.includes(".")) return row[field];
  const [rel, sub] = field.split(".");
  if (rel === "classes" && row.class_id) {
    const cls = (tables.classes ?? []).find((c) => c.id === row.class_id);
    return cls ? cls[sub!] : undefined;
  }
  return row[field];
}

function matchesOrClause(row: Row, expr: string): boolean {
  const parts = expr.split(",");
  return parts.some((part) => {
    const m = /^([^.]+)\.(ilike|eq)\.(.+)$/.exec(part.trim());
    if (!m) return false;
    const [, field, op, val] = m;
    const raw = row[field!];
    if (op === "eq") return String(raw ?? "") === val;
    if (op === "ilike") {
      const needle = val!.replace(/^%+|%+$/g, "").toLowerCase();
      return String(raw ?? "")
        .toLowerCase()
        .includes(needle);
    }
    return false;
  });
}

export type QueryResult<T = Row[]> = {
  data: T;
  error: { message: string } | null;
  count?: number;
};

export class LocalQueryBuilder<T = Row[]> implements PromiseLike<QueryResult<T>> {
  private table: keyof ErpDatabaseSchema["tables"] | string;
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private selectStr = "*";
  private headOnly = false;
  private wantCount = false;
  private payload: any = null;
  private onConflictCols: string[] = [];
  private filters: Array<(row: Row, tables: Record<string, Row[]>) => boolean> = [];
  private orders: Array<{ col: string; ascending: boolean }> = [];
  private maxRows: number | null = null;
  private singleMode: "none" | "single" | "maybe" = "none";

  constructor(table: keyof ErpDatabaseSchema["tables"] | string) {
    this.table = table;
  }

  select(columns = "*", opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean }) {
    this.selectStr = columns;
    if (opts?.count) this.wantCount = true;
    if (opts?.head) this.headOnly = true;
    return this;
  }

  insert(rows: Row | Row[]) {
    this.op = "insert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  upsert(rows: Row | Row[], opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    if (opts?.onConflict) {
      this.onConflictCols = opts.onConflict.split(",").map((s) => s.trim());
    }
    return this;
  }

  update(patch: Row) {
    this.op = "update";
    this.payload = patch;
    return this;
  }

  delete() {
    this.op = "delete";
    return this;
  }

  eq(col: string, val: any) {
    this.filters.push((row, tables) => getFieldValue(row, col, tables) === val);
    return this;
  }

  in(col: string, vals: any[]) {
    const set = new Set(vals);
    this.filters.push((row, tables) => set.has(getFieldValue(row, col, tables)));
    return this;
  }

  gte(col: string, val: any) {
    this.filters.push((row, tables) => {
      const v = getFieldValue(row, col, tables);
      return v != null && v >= val;
    });
    return this;
  }

  lte(col: string, val: any) {
    this.filters.push((row, tables) => {
      const v = getFieldValue(row, col, tables);
      return v != null && v <= val;
    });
    return this;
  }

  or(expr: string) {
    this.filters.push((row) => matchesOrClause(row, expr));
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }) {
    this.orders.push({ col, ascending: opts?.ascending ?? true });
    return this;
  }

  limit(n: number) {
    this.maxRows = n;
    return this;
  }

  single(): LocalQueryBuilder<Row> {
    this.singleMode = "single";
    return this as unknown as LocalQueryBuilder<Row>;
  }

  maybeSingle(): LocalQueryBuilder<Row | null> {
    this.singleMode = "maybe";
    return this as unknown as LocalQueryBuilder<Row | null>;
  }

  execute(): QueryResult<T> {
    return this.runExecute() as QueryResult<T>;
  }

  private runExecute(): QueryResult<any> {
    const sourceDb = readDb();
    const db = this.op === "select" ? sourceDb : deepClone(sourceDb);
    const tables = db.tables as unknown as Record<string, Row[]>;
    const list = (tables[this.table as string] ??= []);
    const now = new Date().toISOString();

    if (this.op === "select") {
      let matched = list.filter((row) => this.filters.every((fn) => fn(row, tables)));
      matched = matched.map((row) =>
        resolveRelations(String(this.table), row, this.selectStr, tables),
      );
      for (const ord of [...this.orders].reverse()) {
        matched.sort((a, b) => {
          const av = a[ord.col];
          const bv = b[ord.col];
          if (av === bv) return 0;
          if (av == null) return 1;
          if (bv == null) return -1;
          const cmp = av < bv ? -1 : 1;
          return ord.ascending ? cmp : -cmp;
        });
      }
      const totalCount = matched.length;
      if (this.maxRows != null) matched = matched.slice(0, this.maxRows);

      if (this.headOnly) {
        return { data: null, error: null, count: totalCount };
      }
      if (this.singleMode === "single") {
        if (!matched.length) return { data: null, error: { message: "Row not found" } };
        return { data: matched[0], error: null, ...(this.wantCount ? { count: totalCount } : {}) };
      }
      if (this.singleMode === "maybe") {
        return {
          data: matched[0] ?? null,
          error: null,
          ...(this.wantCount ? { count: totalCount } : {}),
        };
      }
      return { data: matched, error: null, ...(this.wantCount ? { count: totalCount } : {}) };
    }

    if (this.op === "insert") {
      const inserted: Row[] = (this.payload as Row[]).map((r) => ({
        id: r.id ?? makeUuid(),
        created_at: r.created_at ?? now,
        updated_at: r.updated_at ?? now,
        ...r,
      }));
      list.push(...inserted);
      try {
        writeDb(db);
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Failed to persist insert." },
        };
      }
      const res = inserted.map((r) =>
        resolveRelations(String(this.table), r, this.selectStr, tables),
      );
      if (this.singleMode === "single" || this.singleMode === "maybe") {
        return { data: res[0] ?? null, error: null };
      }
      return { data: res, error: null };
    }

    if (this.op === "upsert") {
      const out: Row[] = [];
      for (const incoming of this.payload as Row[]) {
        const conflictCols = this.onConflictCols.length ? this.onConflictCols : ["id"];
        const idx = list.findIndex((existing) =>
          conflictCols.every((c) => incoming[c] !== undefined && existing[c] === incoming[c]),
        );
        if (idx >= 0) {
          list[idx] = { ...list[idx], ...incoming, updated_at: now };
          out.push(list[idx]!);
        } else {
          const row = {
            id: incoming.id ?? makeUuid(),
            created_at: incoming.created_at ?? now,
            updated_at: now,
            ...incoming,
          };
          list.push(row);
          out.push(row);
        }
      }
      try {
        writeDb(db);
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Failed to persist upsert." },
        };
      }
      const res = out.map((r) => resolveRelations(String(this.table), r, this.selectStr, tables));
      if (this.singleMode === "single" || this.singleMode === "maybe") {
        return { data: res[0] ?? null, error: null };
      }
      return { data: res, error: null };
    }

    if (this.op === "update") {
      if (this.table === "audit_logs") {
        return {
          data: null,
          error: { message: "Audit logs are append-only and cannot be modified." },
        };
      }
      const updated: Row[] = [];
      for (let i = 0; i < list.length; i++) {
        if (this.filters.every((fn) => fn(list[i]!, tables))) {
          list[i] = { ...list[i], ...this.payload, updated_at: now };
          updated.push(list[i]!);
        }
      }
      try {
        writeDb(db);
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Failed to persist update." },
        };
      }
      if (this.singleMode === "single" || this.singleMode === "maybe") {
        return { data: updated[0] ?? null, error: null };
      }
      return { data: updated, error: null };
    }

    if (this.op === "delete") {
      if (this.table === "audit_logs") {
        return {
          data: null,
          error: { message: "Audit logs are append-only and cannot be deleted." },
        };
      }
      const kept: Row[] = [];
      const deleted: Row[] = [];
      for (const row of list) {
        if (this.filters.every((fn) => fn(row, tables))) deleted.push(row);
        else kept.push(row);
      }
      tables[this.table as string] = kept;
      try {
        writeDb(db);
      } catch (err) {
        return {
          data: null,
          error: { message: err instanceof Error ? err.message : "Failed to persist delete." },
        };
      }
      return { data: deleted, error: null };
    }

    return { data: null, error: null };
  }

  then<TResult1 = QueryResult<T>, TResult2 = never>(
    onfulfilled?: ((value: QueryResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

/* ---------------- Centralized ERP Repository Public API ---------------- */

export const erpRepo = {
  getDatabase(): ErpDatabaseSchema {
    return readDb();
  },

  updateDatabase(mutator: (db: ErpDatabaseSchema) => void): ErpDatabaseSchema {
    const draft = deepClone(readDb());
    mutator(draft);
    writeDb(draft);
    return draft;
  },

  resetDemoDatabase(): ErpDatabaseSchema {
    const fresh = cloneSeed();
    writeDb(fresh);
    return fresh;
  },

  from(table: keyof ErpDatabaseSchema["tables"] | string) {
    return new LocalQueryBuilder(table);
  },

  recordAuditLog(input: Omit<AuditLogEntry, "id" | "created_at">): AuditLogEntry {
    let createdEntry!: AuditLogEntry;
    this.updateDatabase((db) => {
      const list = (db.tables.audit_logs ??= []);
      const prevHash = list[0]?.entry_hash ?? null;
      const tenantId =
        input.tenant_id ?? db.organisation?.tenant_id ?? db.organisation?.id ?? ORG_ID;
      const actorRoles = input.actor_user_id
        ? db.tables.user_roles.filter((r) => r.user_id === input.actor_user_id).map((r) => r.role)
        : [];
      const base: Omit<AuditLogEntry, "entry_hash"> = {
        id: makeUuid(),
        created_at: new Date().toISOString(),
        tenant_id: tenantId,
        actor_role: input.actor_role ?? (actorRoles[0] || null),
        prev_hash: prevHash,
        ...input,
      };
      const entryHash = hashAuditEntryCanonical(base);
      createdEntry = { ...base, entry_hash: entryHash };
      list.unshift(createdEntry);
      if (list.length > 1000) {
        list.length = 1000;
      }
    });
    return createdEntry;
  },

  /* -------- Backup Snapshot & Rollback (Centralized Repository Only) -------- */

  savePreRestoreSnapshot(): string | null {
    if (!isBrowser()) return null;
    try {
      const savedAt = new Date().toISOString();
      const raw = window.localStorage.getItem(STORAGE_KEY) ?? JSON.stringify(readDb());
      window.localStorage.setItem(PRE_RESTORE_BACKUP_KEY, JSON.stringify({ savedAt, raw }));
      return savedAt;
    } catch {
      return null;
    }
  },

  getPreRestoreSnapshotInfo(): { savedAt: string; sizeBytes: number } | null {
    if (!isBrowser()) return null;
    try {
      const raw = window.localStorage.getItem(PRE_RESTORE_BACKUP_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { savedAt?: string; raw?: string };
      if (!parsed.savedAt || !parsed.raw) return null;
      return { savedAt: parsed.savedAt, sizeBytes: parsed.raw.length };
    } catch {
      return null;
    }
  },

  restoreDatabaseSnapshot(
    nextDb: ErpDatabaseSchema,
    meta: {
      actorUserId: string | null;
      actorName: string;
      reason: string;
      sourceExportedAt?: string | null;
      vaultImported?: number;
    },
  ): ErpDatabaseSchema {
    const cloned = deepClone(nextDb);
    sanitizeUserCredentials(cloned);
    writeDb(cloned);
    this.recordAuditLog({
      branch_id: null,
      module: "admin",
      entity_type: "backup",
      entity_id: `restore-${Date.now()}`,
      action: "backup_restored",
      summary: `Restored ERP backup snapshot${meta.sourceExportedAt ? ` (${meta.sourceExportedAt})` : ""}${meta.vaultImported ? ` + ${meta.vaultImported} vault file(s)` : ""}.`,
      reason: meta.reason,
      actor_user_id: meta.actorUserId,
      actor_name: meta.actorName,
    });
    return cloned;
  },

  rollbackLastRestore(): { restored: boolean; savedAt: string | null } {
    if (!isBrowser()) return { restored: false, savedAt: null };
    const raw = window.localStorage.getItem(PRE_RESTORE_BACKUP_KEY);
    if (!raw) return { restored: false, savedAt: null };
    const parsed = JSON.parse(raw) as { savedAt?: string; raw?: string };
    if (!parsed.raw) return { restored: false, savedAt: null };
    const db = migrateDatabase(JSON.parse(parsed.raw));
    writeDb(db);
    const user = this.getCurrentUser();
    this.recordAuditLog({
      branch_id: null,
      module: "admin",
      entity_type: "backup",
      entity_id: `rollback-${Date.now()}`,
      action: "backup_rollback",
      summary: `Rolled back ERP database to pre-restore snapshot (${parsed.savedAt ?? "unknown time"}).`,
      actor_user_id: user?.id ?? null,
      actor_name: String(user?.user_metadata?.full_name || user?.email || "Administrator"),
    });
    return { restored: true, savedAt: parsed.savedAt ?? null };
  },

  /* -------- Auth & Session -------- */

  getSession(): AuthSession | null {
    const stored = readStoredSession();
    if (stored.expired) {
      lastSessionExpired = true;
      return null;
    }
    if (!stored.userId) return null;
    const db = readDb();
    const user = db.users.find((u) => u.id === stored.userId);
    if (!user) return null;
    lastSessionExpired = false;
    return buildSession(user, stored.expiresAt);
  },

  consumeSessionExpiredFlag(): boolean {
    const flag = lastSessionExpired;
    lastSessionExpired = false;
    return flag;
  },

  getCurrentUser(): AuthSession["user"] | null {
    return this.getSession()?.user ?? null;
  },

  resolveStudentRecordForUser(userId: string): StudentRow | null {
    if (!userId) return null;
    const db = readDb();
    const direct = db.tables.students.find((s) => s.user_id === userId);
    if (direct) return direct;
    const profile = db.tables.profiles.find((p) => p.id === userId);
    if (profile?.student_id) {
      const targetAdm = profile.student_id.trim().toLowerCase();
      return (
        db.tables.students.find((s) => s.admission_no.trim().toLowerCase() === targetAdm) ?? null
      );
    }
    return null;
  },

  subscribeDatabase(cb: DbCallback): () => void {
    ensureStorageSyncListener();
    dbListeners.add(cb);
    return () => {
      dbListeners.delete(cb);
    };
  },

  onAuthStateChange(cb: AuthCallback): () => void {
    ensureStorageSyncListener();
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  },

  async signInWithPassword(email: string, password: string): Promise<AuthSession> {
    const db = readDb();
    const norm = email.trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === norm);
    if (!user || !verifyDevPasswordSync(password, user)) {
      this.recordAuditLog({
        branch_id: null,
        module: "auth",
        entity_type: "auth",
        entity_id: norm || "unknown",
        action: "login_failed",
        summary: `Failed sign-in attempt for "${norm || "empty"}".`,
        actor_user_id: null,
        actor_name: norm || "Unauthenticated",
      });
      throw new Error("Invalid credentials. Check your ID/email and password and try again.");
    }
    const expiresAt = writeStoredSessionUserId(user.id);
    lastSessionExpired = false;
    const session = buildSession(user, expiresAt);
    this.recordAuditLog({
      branch_id: null,
      module: "auth",
      entity_type: "auth",
      entity_id: user.id,
      action: "login_success",
      summary: `User signed in (${user.email}).`,
      actor_user_id: user.id,
      actor_name: String(user.user_metadata?.full_name || user.email),
    });
    notifyAuth("SIGNED_IN", session);
    return session;
  },

  async signInStudent(identifier: string, password: string): Promise<AuthSession> {
    const clean = identifier.trim();
    if (!clean || !password) {
      throw new Error("Enter both your Student ID (or school email) and password.");
    }
    const db = readDb();
    const norm = clean.toLowerCase();

    // Match by Student ID (profiles.student_id or students.admission_no) OR linked email
    let user: LocalUser | undefined;
    const byEmail = db.users.find((u) => u.email.toLowerCase() === norm);
    if (byEmail) {
      user = byEmail;
    } else {
      const profileMatch = db.tables.profiles.find(
        (p) => p.student_id && p.student_id.trim().toLowerCase() === norm,
      );
      if (profileMatch) {
        user = db.users.find((u) => u.id === profileMatch.id);
      } else {
        const studentRow = db.tables.students.find(
          (s) => s.admission_no.trim().toLowerCase() === norm && s.user_id,
        );
        if (studentRow?.user_id) {
          user = db.users.find((u) => u.id === studentRow.user_id);
        }
      }
    }

    if (!user || !verifyDevPasswordSync(password, user)) {
      this.recordAuditLog({
        branch_id: null,
        module: "auth",
        entity_type: "auth",
        entity_id: norm,
        action: "student_login_failed",
        summary: `Failed student portal login attempt for identifier "${clean}".`,
        actor_user_id: null,
        actor_name: "Unauthenticated Student",
      });
      throw new Error(
        "Invalid Student ID or password. Please try again or contact your campus office.",
      );
    }

    const roles = db.tables.user_roles.filter((r) => r.user_id === user!.id).map((r) => r.role);
    const allowed = roles.some((r) => r === "student" || r === "parent" || r === "system_admin");
    if (!allowed) {
      throw new Error(
        "This account does not have Student Portal access. Use the matching staff portal.",
      );
    }

    const expiresAt = writeStoredSessionUserId(user.id);
    lastSessionExpired = false;
    const session = buildSession(user, expiresAt);
    const profile = db.tables.profiles.find((p) => p.id === user!.id);
    this.recordAuditLog({
      branch_id: profile?.campus_id ?? null,
      module: "auth",
      entity_type: "auth",
      entity_id: user.id,
      action: "student_login_success",
      summary: `Student portal login (${profile?.student_id || user.email}).`,
      actor_user_id: user.id,
      actor_name: String(profile?.full_name || user.user_metadata?.full_name || user.email),
    });
    notifyAuth("SIGNED_IN", session);
    return session;
  },

  async requestPasswordRecovery(identifier: string): Promise<{
    accepted: boolean;
    deliveryMode: "backend_pending";
    message: string;
  }> {
    const clean = identifier.trim();
    if (!clean) {
      throw new Error("Enter your Student ID or registered school email first.");
    }
    this.recordAuditLog({
      branch_id: null,
      module: "auth",
      entity_type: "auth",
      entity_id: clean.toLowerCase(),
      action: "password_recovery_requested",
      summary: `Password recovery requested for "${clean}" (backend mail service pending).`,
      actor_user_id: null,
      actor_name: "Recovery Request",
    });
    // Always return a generic message to avoid account enumeration.
    return {
      accepted: true,
      deliveryMode: "backend_pending",
      message:
        "Password reset emails/OTPs are not active in this local preview. Please contact your campus administrator or class teacher to reset your account.",
    };
  },

  async signUpStudent(input: {
    email: string;
    password: string;
    fullName?: string;
  }): Promise<AuthSession> {
    const db = deepClone(readDb());
    const norm = input.email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === norm)) {
      throw new Error("An account with this email already exists.");
    }
    const now = new Date().toISOString();
    const id = makeUuid();
    const displayName = input.fullName?.trim() || norm.split("@")[0] || "Student";
    const generatedStudentId = `CHV-${Date.now().toString().slice(-6)}`;
    const targetClass =
      db.tables.classes.find(
        (c) => c.campus_id === CAMPUS_VARTHUR_ID && c.grade === "X" && c.section === "C",
      ) ?? db.tables.classes.find((c) => c.campus_id === CAMPUS_VARTHUR_ID);

    const hashed = hashDevPasswordSync(input.password);
    const user: LocalUser = {
      id,
      tenant_id: db.organisation?.tenant_id || db.organisation?.id || ORG_ID,
      email: norm,
      ...hashed,
      user_metadata: { full_name: displayName },
      email_confirmed_at: now,
      created_at: now,
    };
    db.users.push(user);
    db.tables.profiles.push({
      id,
      organisation_id: ORG_ID,
      full_name: displayName,
      campus_id: CAMPUS_VARTHUR_ID,
      student_id: generatedStudentId,
      grade: targetClass ? `${targetClass.grade}-${targetClass.section}` : "X-C",
      house: "Challengers",
      avatar_url: null,
      created_at: now,
      updated_at: now,
    });
    db.tables.user_roles.push({
      id: makeUuid(),
      user_id: id,
      role: "student",
      campus_id: CAMPUS_VARTHUR_ID,
      authorized_branch_ids: [CAMPUS_VARTHUR_ID],
      created_at: now,
    });
    if (targetClass) {
      const nextRoll =
        db.tables.students
          .filter((s) => s.class_id === targetClass.id)
          .reduce((max, s) => Math.max(max, s.roll_no || 0), 0) + 1;
      const studentRowId = makeUuid();
      db.tables.students.push({
        id: studentRowId,
        class_id: targetClass.id,
        campus_id: CAMPUS_VARTHUR_ID,
        user_id: id,
        full_name: displayName,
        roll_no: nextRoll,
        admission_no: generatedStudentId,
        dob: null,
        gender: null,
        blood_group: null,
        house: "Challengers",
        academic_year: db.organisation.academic_year || "2026-27",
        status: "active",
        father_name: null,
        father_phone: null,
        father_email: null,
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
      });
      db.tables.student_enrollments.push({
        id: makeUuid(),
        class_id: targetClass.id,
        student_id: studentRowId,
        created_at: now,
      });
    }
    writeDb(db);
    const expiresAt = writeStoredSessionUserId(id);
    const session = buildSession(user, expiresAt);
    notifyAuth("SIGNED_IN", session);
    return session;
  },

  async signOut(): Promise<void> {
    const prevUser = this.getCurrentUser();
    writeStoredSessionUserId(null);
    lastSessionExpired = false;
    if (prevUser) {
      this.recordAuditLog({
        branch_id: null,
        module: "auth",
        entity_type: "auth",
        entity_id: prevUser.id,
        action: "logout",
        summary: `User signed out (${prevUser.email}).`,
        actor_user_id: prevUser.id,
        actor_name: String(prevUser.user_metadata?.full_name || prevUser.email),
      });
    }
    notifyAuth("SIGNED_OUT", null);
  },

  createAccount(input: {
    fullName: string;
    email: string;
    password: string;
    role: AppRole;
    campusId?: string | null;
    authorizedBranchIds?: string[] | null;
    grade?: string;
    section?: string;
    studentId?: string;
    house?: string;
  }): LocalUser {
    const db = deepClone(readDb());
    const norm = input.email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === norm)) {
      throw new Error("An account with this email already exists.");
    }
    const orgWide = input.role === "system_admin" || input.role === "ceo";
    const resolvedCampusId = orgWide ? null : (input.campusId ?? CAMPUS_VARTHUR_ID);
    const branchIds = orgWide
      ? null
      : (input.authorizedBranchIds ?? (resolvedCampusId ? [resolvedCampusId] : null));
    const now = new Date().toISOString();
    const userId = makeUuid();
    const generatedStudentId =
      input.role === "student" ? input.studentId || `CHV-${Date.now().toString().slice(-7)}` : null;

    const hashed = hashDevPasswordSync(input.password);
    const user: LocalUser = {
      id: userId,
      tenant_id: db.organisation?.tenant_id || db.organisation?.id || ORG_ID,
      email: norm,
      ...hashed,
      user_metadata: {
        full_name: input.fullName,
        demo: true,
        grade: input.grade,
        section: input.section,
        student_id: generatedStudentId,
      },
      email_confirmed_at: now,
      created_at: now,
    };

    db.users.push(user);
    db.tables.profiles.push({
      id: userId,
      organisation_id: ORG_ID,
      full_name: input.fullName,
      campus_id: resolvedCampusId,
      student_id: generatedStudentId,
      grade:
        input.grade && input.section ? `${input.grade}-${input.section}` : (input.grade ?? null),
      house: input.house ?? null,
      avatar_url: null,
      created_at: now,
      updated_at: now,
    });
    db.tables.user_roles.push({
      id: makeUuid(),
      user_id: userId,
      role: input.role,
      campus_id: resolvedCampusId,
      authorized_branch_ids: branchIds,
      created_at: now,
    });

    if (input.role === "student" && resolvedCampusId) {
      const normGrade = input.grade?.trim().toLowerCase();
      const normSection = input.section?.trim().toLowerCase();
      const targetClass =
        db.tables.classes.find(
          (c) =>
            c.campus_id === resolvedCampusId &&
            (!normGrade || c.grade.toLowerCase() === normGrade) &&
            (!normSection || c.section.toLowerCase() === normSection),
        ) ??
        db.tables.classes.find(
          (c) =>
            c.campus_id === resolvedCampusId && (!normGrade || c.grade.toLowerCase() === normGrade),
        ) ??
        db.tables.classes.find((c) => c.campus_id === resolvedCampusId);

      if (targetClass && generatedStudentId) {
        const nextRoll =
          db.tables.students
            .filter((s) => s.class_id === targetClass.id)
            .reduce((max, s) => Math.max(max, s.roll_no || 0), 0) + 1;
        const studentRowId = makeUuid();
        db.tables.students.push({
          id: studentRowId,
          class_id: targetClass.id,
          campus_id: resolvedCampusId,
          user_id: userId,
          full_name: input.fullName,
          roll_no: nextRoll,
          admission_no: generatedStudentId,
          dob: null,
          gender: null,
          blood_group: null,
          house: input.house ?? null,
          academic_year: db.organisation.academic_year || "2026-27",
          status: "active",
          father_name: null,
          father_phone: null,
          father_email: null,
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
        });
        db.tables.student_enrollments.push({
          id: makeUuid(),
          class_id: targetClass.id,
          student_id: studentRowId,
          created_at: now,
        });
      }
    }

    if ((input.role === "teacher" || input.role === "campus_admin") && resolvedCampusId) {
      db.tables.staff_members.push({
        id: makeUuid(),
        campus_id: resolvedCampusId,
        user_id: userId,
        full_name: input.fullName,
        email: norm,
        role: input.role,
        subject: input.grade ?? null,
        phone: null,
        employee_no: `CHV-${Date.now().toString().slice(-4)}`,
        status: "active",
        is_portal_demo: false,
        created_at: now,
        updated_at: now,
      });
    }

    writeDb(db);
    return user;
  },

  deleteUserAccount(userId: string) {
    const db = deepClone(readDb());
    db.users = db.users.filter((u) => u.id !== userId);
    db.tables.profiles = db.tables.profiles.filter((p) => p.id !== userId);
    db.tables.user_roles = db.tables.user_roles.filter((r) => r.user_id !== userId);
    db.tables.classes = db.tables.classes.map((c) =>
      c.class_teacher_id === userId ? { ...c, class_teacher_id: null } : c,
    );
    db.tables.teacher_assignments = (db.tables.teacher_assignments ?? []).filter(
      (ta) => ta.teacher_id !== userId,
    );
    db.tables.staff_members = db.tables.staff_members.map((s) =>
      s.user_id === userId ? { ...s, user_id: null, status: "inactive" } : s,
    );
    db.tables.students = db.tables.students.map((s) =>
      s.user_id === userId ? { ...s, user_id: null } : s,
    );
    db.tables.parent_guardians = (db.tables.parent_guardians ?? []).map((g) =>
      g.user_id === userId ? { ...g, user_id: null } : g,
    );
    writeDb(db);
  },

  getLinkedStudentRecordsForParent(
    userId: string,
    requiredPermission?: keyof ParentChildPermissions,
  ): StudentRow[] {
    if (!userId) return [];
    const db = readDb();
    const guardian = (db.tables.parent_guardians ?? []).find(
      (g) => g.user_id === userId && g.status === "active",
    );
    if (!guardian) return [];
    const activeLinks = (db.tables.parent_child_links ?? []).filter(
      (l) =>
        l.parent_id === guardian.id &&
        l.status === "active" &&
        (!requiredPermission || Boolean(l.permissions?.[requiredPermission])),
    );
    const allowedIds = new Set(activeLinks.map((l) => l.student_id));
    return (db.tables.students ?? []).filter((s) => allowedIds.has(s.id));
  },

  /* -------- Profile, Roles & Multi-Branch Access -------- */

  getProfile(
    userId: string,
  ): (UserProfile & { campuses: { id: string; name: string; slug: string } | null }) | null {
    const db = readDb();
    const prof = db.tables.profiles.find((p) => p.id === userId);
    if (!prof) return null;
    const campus = prof.campus_id ? db.tables.campuses.find((c) => c.id === prof.campus_id) : null;
    return {
      ...prof,
      campuses: campus ? { id: campus.id, name: campus.name, slug: campus.slug } : null,
    };
  },

  getUserRoleAssignments(userId: string): UserRoleAssignment[] {
    const db = readDb();
    return db.tables.user_roles.filter((r) => r.user_id === userId);
  },

  getUserRoles(userId: string): AppRole[] {
    return this.getUserRoleAssignments(userId).map((r) => r.role);
  },

  /**
   * Keeps role permissions separate from branch-level data access.
   * Returns `null` when the user has organisation-wide access (CEO, Super Admin,
   * or an org-wide HR Admin), or an explicit array of authorized branch IDs.
   */
  getAuthorizedBranchIds(userId: string | null | undefined, roleFilter?: AppRole): string[] | null {
    if (!userId) return [];
    const assignments = this.getUserRoleAssignments(userId);
    const relevant = roleFilter ? assignments.filter((a) => a.role === roleFilter) : assignments;
    if (relevant.length === 0) return [];
    if (
      relevant.some(
        (a) => a.role === "system_admin" || a.role === "ceo" || a.authorized_branch_ids === null,
      )
    ) {
      return null;
    }
    const set = new Set<string>();
    for (const a of relevant) {
      if (Array.isArray(a.authorized_branch_ids)) {
        for (const id of a.authorized_branch_ids) set.add(id);
      } else if (a.campus_id) {
        set.add(a.campus_id);
      }
    }
    return Array.from(set);
  },

  getAccessibleBranches(userId: string | null | undefined, roleFilter?: AppRole): Branch[] {
    if (!userId) return [];
    const db = readDb();
    const all = [...db.tables.campuses].sort((a, b) => a.name.localeCompare(b.name));
    const scope = this.getAuthorizedBranchIds(userId, roleFilter);
    if (scope === null) return all;
    return all.filter((b) => scope.includes(b.id));
  },

  canAccessBranch(
    userId: string | null | undefined,
    branchId: string,
    roleFilter?: AppRole,
  ): boolean {
    if (!userId) return false;
    const scope = this.getAuthorizedBranchIds(userId, roleFilter);
    if (scope === null) return true;
    return scope.includes(branchId);
  },

  /* -------- File Storage (Browser localStorage Data URLs with Quota Safety) -------- */

  getStorageUsageInfo(): { fileCount: number; usedBytes: number; maxBytes: number } {
    const db = readDb();
    const files = Object.values(db.storage ?? {});
    const usedBytes = files.reduce((sum, f) => sum + (f.dataUrl?.length ?? 0), 0);
    return {
      fileCount: files.length,
      usedBytes,
      maxBytes: 3_600_000, // Conservative browser localStorage budget (~3.6 MB for attachments)
    };
  },

  async saveAttachment(
    file: File,
    folder = "attachments",
  ): Promise<{ name: string; url: string; type: string; size: number }> {
    const MAX_SINGLE_FILE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB before base64 expansion (~2 MB encoded)
    if (file.size > MAX_SINGLE_FILE_BYTES) {
      throw new Error(
        `${file.name} (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds the 1.5 MB local-storage attachment limit.`,
      );
    }

    const safeName = file.name.replace(/[^\w.-]+/g, "_");
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
    const dataUrl =
      typeof FileReader !== "undefined"
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
            reader.onerror = () => reject(new Error(`Could not read file "${file.name}".`));
            reader.readAsDataURL(file);
          })
        : "";

    const db = deepClone(readDb());
    const currentBytes = Object.values(db.storage ?? {}).reduce(
      (s, f) => s + (f.dataUrl?.length ?? 0),
      0,
    );
    if (currentBytes + dataUrl.length > 3_800_000) {
      throw new Error(
        "Browser localStorage attachment limit (~3.8 MB) is full. Remove older attachments before uploading new ones.",
      );
    }

    db.storage[path] = { name: file.name, type: file.type, size: file.size, dataUrl };
    writeDb(db);
    return {
      name: file.name,
      url: dataUrl || `#attachment-${encodeURIComponent(path)}`,
      type: file.type,
      size: file.size,
    };
  },

  getStoredFileUrl(storageKey: string | null | undefined): string | null {
    if (!storageKey) return null;
    const db = readDb();
    const rec = db.storage?.[storageKey];
    if (rec?.dataUrl) return rec.dataUrl;
    return null;
  },

  saveStoredDataUrl(opts: {
    fileName: string;
    mimeType: string;
    originalSizeBytes: number;
    dataUrl: string;
    folder?: string;
  }): { storage_key: string; stored_size_bytes: number } {
    const safeName = opts.fileName.replace(/[^\w.-]+/g, "_");
    const path = `${opts.folder ?? "cafeteria-proofs"}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
    const db = deepClone(readDb());
    const currentBytes = Object.values(db.storage ?? {}).reduce(
      (s, f) => s + (f.dataUrl?.length ?? 0),
      0,
    );
    if (currentBytes + opts.dataUrl.length > 3_800_000) {
      throw new Error(
        "Browser localStorage attachment budget (~3.8 MB) is full. Remove older stored proofs before uploading new screenshots.",
      );
    }
    db.storage[path] = {
      name: opts.fileName,
      type: opts.mimeType,
      size: opts.dataUrl.length,
      dataUrl: opts.dataUrl,
    };
    writeDb(db);
    return {
      storage_key: path,
      stored_size_bytes: opts.dataUrl.length,
    };
  },

  removeStoredFile(storageKey: string | null | undefined): void {
    if (!storageKey) return;
    const db = deepClone(readDb());
    if (db.storage && db.storage[storageKey]) {
      delete db.storage[storageKey];
      writeDb(db);
    }
  },
};
