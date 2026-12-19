import type {
  AppRole,
  AuditLogEntry,
  AuthSession,
  ErpDatabaseSchema,
  StoredAttachmentMeta,
} from "@/lib/storage/types";

/**
 * Clean backend adapter boundary so future production infrastructure
 * (REST/RPC API + PostgreSQL + object storage + server-side auth)
 * can replace the current browser-local implementation without rewriting
 * Finance, HRMS, Academic, or UI components.
 */

export type AdapterMode = "local_browser" | "remote_api";

export interface AuthAdapterContract {
  readonly mode: AdapterMode;
  getSession(): AuthSession | null;
  signInWithPassword(email: string, password: string): Promise<AuthSession>;
  signInStudent(identifier: string, password: string): Promise<AuthSession>;
  signOut(): Promise<void>;
  requestPasswordRecovery(identifier: string): Promise<{
    accepted: boolean;
    deliveryMode: "backend_pending" | "email_sent";
    message: string;
  }>;
  getRoles(userId: string): AppRole[];
}

export interface RepositoryAdapterContract {
  readonly mode: AdapterMode;
  getSchemaVersion(): number;
  getDatabase(): ErpDatabaseSchema;
  runTransaction<T>(mutator: (draft: ErpDatabaseSchema) => T): T;
}

export interface AuditAdapterContract {
  readonly mode: AdapterMode;
  readonly tamperResistance: "client_hash_chain_only" | "server_append_only_worm";
  append(input: Omit<AuditLogEntry, "id" | "created_at">): AuditLogEntry;
  list(limit?: number): AuditLogEntry[];
}

export interface FileVaultAdapterContract {
  readonly mode: AdapterMode;
  saveFile(file: File, folder?: string): Promise<StoredAttachmentMeta>;
  getBlob(att: StoredAttachmentMeta): Promise<Blob | null>;
  deleteFile(storageKey: string): Promise<void>;
}

export interface SchemaMigrationDescriptor {
  fromVersion: number;
  toVersion: number;
  name: string;
  reversible: boolean;
  summary: string;
}

/**
 * Explicit migration registry documenting schema evolution through v12.
 */
export const SCHEMA_MIGRATION_REGISTRY: SchemaMigrationDescriptor[] = [
  {
    fromVersion: 1,
    toVersion: 2,
    name: "multi_branch_and_role_scope",
    reversible: false,
    summary: "Introduced campuses, authorized_branch_ids, and versioned local storage key.",
  },
  {
    fromVersion: 2,
    toVersion: 3,
    name: "unified_homework_and_calendar",
    reversible: true,
    summary: "Backfilled assigned_date, academic_year, and calendar event categorization.",
  },
  {
    fromVersion: 3,
    toVersion: 4,
    name: "permissions_matrix_and_notifications",
    reversible: true,
    summary: "Added role_permissions matrix, portal notifications, and audit log base schema.",
  },
  {
    fromVersion: 4,
    toVersion: 5,
    name: "cafeteria_booklet_fulfilment",
    reversible: true,
    summary: "Normalized cafeteria booklet purchase statuses and issuance logs.",
  },
  {
    fromVersion: 5,
    toVersion: 6,
    name: "timetable_and_academic_expansion",
    reversible: true,
    summary: "Added curriculum, classwork, diary, magical moments, assessments, and CCE rules.",
  },
  {
    fromVersion: 6,
    toVersion: 7,
    name: "finance_and_fee_ledger_system",
    reversible: true,
    summary:
      "Added fee plans, student obligations, immutable fee ledger, concessions, refunds, and receipts.",
  },
  {
    fromVersion: 7,
    toVersion: 8,
    name: "enterprise_hrms_expansion",
    reversible: true,
    summary:
      "Added HR configs, histories, onboarding/exit, attendance logs, leave balances, payroll, training, and documents.",
  },
  {
    fromVersion: 8,
    toVersion: 9,
    name: "transport_management_system",
    reversible: true,
    summary:
      "Added fleet, maintenance, routes, stops, HRMS-linked crew assignments, student allocations, route change requests, daily trips, trip attendance, incidents, and GPS boundary snapshots.",
  },
  {
    fromVersion: 9,
    toVersion: 10,
    name: "admissions_management_system",
    reversible: true,
    summary:
      "Added admission configs, document requirements, applications, IndexedDB document vault records, assessments/interviews, seat capacities, offers, fee configs, prepared communications, and review tasks.",
  },
  {
    fromVersion: 10,
    toVersion: 11,
    name: "examinations_report_cards_school_documents",
    reversible: true,
    summary:
      "Added configurable exam types, examinations, subjects, schedules, grading configs, marks submissions & amendments, report card templates & generated records, and public/restricted school documents.",
  },
  {
    fromVersion: 11,
    toVersion: 12,
    name: "parent_portal_and_communication",
    reversible: true,
    summary:
      "Added parent/guardian directory, granular parent-child relationship permissions, parent leave requests, two-way parent-school communication threads, and parent notification & document workflows.",
  },
  {
    fromVersion: 12,
    toVersion: 13,
    name: "library_management_system",
    reversible: true,
    summary:
      "Added book catalogue, accession-tracked physical copy inventory, member borrowing policies, circulation desk transactions, reservations, and overdue/lost fine records.",
  },
  {
    fromVersion: 13,
    toVersion: 14,
    name: "stage1_academic_lifecycle_timetable_student_dev",
    reversible: true,
    summary:
      "Added academic years & terms, student lifecycle event history, timetable revision snapshots & substitutions, room/lab conflict detection, student development/behaviour/counselling records, and school policies.",
  },
];

export interface ActiveBackendCapabilities {
  mode: AdapterMode;
  persistence: "localStorage" | "postgresql";
  fileStorage: "indexeddb_plus_localstorage_legacy" | "object_storage_signed_urls";
  authentication: "browser_local_salted_hash_dev" | "server_argon2_httponly_cookie";
  auditImmutability: "client_hash_chain_only" | "server_append_only_worm";
  tenantIsolation: "single_tenant_client_scope" | "server_rls_multi_tenant";
}

export const CURRENT_BACKEND_CAPABILITIES: ActiveBackendCapabilities = {
  mode: "local_browser",
  persistence: "localStorage",
  fileStorage: "indexeddb_plus_localstorage_legacy",
  authentication: "browser_local_salted_hash_dev",
  auditImmutability: "client_hash_chain_only",
  tenantIsolation: "single_tenant_client_scope",
};
