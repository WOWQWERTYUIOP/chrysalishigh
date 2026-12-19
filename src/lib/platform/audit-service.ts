import { erpRepo } from "@/lib/storage/repository";
import { sha256HexSync } from "@/lib/platform/password-hash";
import type { AuditLogEntry } from "@/lib/storage/types";

export interface AuditFilterOptions {
  module?: string;
  entityType?: string;
  branchId?: string | "all";
  search?: string;
  limit?: number;
}

export interface AuditChainVerificationResult {
  totalChecked: number;
  hashedEntries: number;
  intact: boolean;
  firstBrokenEntryId: string | null;
  tamperResistanceNote: string;
}

export function computeAuditEntryHash(entry: Omit<AuditLogEntry, "entry_hash">): string {
  const canonical = JSON.stringify({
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
  });
  return sha256HexSync(canonical);
}

/**
 * Centralized read-only audit log query service.
 * Ordinary UI and domain APIs have NO edit or delete operations for audit logs.
 */
export const auditService = {
  record(
    input: Omit<AuditLogEntry, "id" | "created_at" | "entry_hash" | "prev_hash">,
  ): AuditLogEntry {
    return erpRepo.recordAuditLog(input);
  },

  list(filters: AuditFilterOptions = {}): AuditLogEntry[] {
    const db = erpRepo.getDatabase();
    let logs = [...(db.tables.audit_logs ?? [])];

    if (filters.branchId && filters.branchId !== "all") {
      logs = logs.filter((l) => l.branch_id === filters.branchId || l.branch_id === null);
    }
    if (filters.module && filters.module !== "all") {
      logs = logs.filter((l) => (l.module || inferAuditModule(l.entity_type)) === filters.module);
    }
    if (filters.entityType && filters.entityType !== "all") {
      logs = logs.filter((l) => l.entity_type === filters.entityType);
    }
    if (filters.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      logs = logs.filter((l) =>
        `${l.action} ${l.summary} ${l.actor_name} ${l.entity_type} ${l.entity_id} ${l.reason ?? ""}`
          .toLowerCase()
          .includes(q),
      );
    }
    const max = filters.limit ?? 200;
    return logs.slice(0, max);
  },

  verifyLocalChain(): AuditChainVerificationResult {
    const logs = erpRepo.getDatabase().tables.audit_logs ?? [];
    let hashedEntries = 0;
    for (let i = 0; i < logs.length; i++) {
      const entry = logs[i]!;
      if (!entry.entry_hash) continue;
      hashedEntries += 1;
      const expected = computeAuditEntryHash({
        ...entry,
      });
      if (expected !== entry.entry_hash) {
        return {
          totalChecked: logs.length,
          hashedEntries,
          intact: false,
          firstBrokenEntryId: entry.id,
          tamperResistanceNote:
            "Local hash chain mismatch detected. Note: browser-local logs are tamper-evident within normal app flows, not server WORM immutable.",
        };
      }
      const older = logs[i + 1];
      if (older && older.entry_hash && entry.prev_hash && entry.prev_hash !== older.entry_hash) {
        return {
          totalChecked: logs.length,
          hashedEntries,
          intact: false,
          firstBrokenEntryId: entry.id,
          tamperResistanceNote: "Chain linkage gap detected between consecutive audit records.",
        };
      }
    }
    return {
      totalChecked: logs.length,
      hashedEntries,
      intact: true,
      firstBrokenEntryId: null,
      tamperResistanceNote:
        "Local SHA-256 chain intact. Production deployment requires server-side append-only database logging.",
    };
  },

  exportCsv(logs: AuditLogEntry[]): string {
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const headers = [
      "Timestamp",
      "Module",
      "Entity Type",
      "Entity ID",
      "Action",
      "Actor",
      "Actor Role",
      "Branch ID",
      "Summary",
      "Reason",
      "Approver",
      "Previous",
      "Next",
      "Entry Hash",
    ];
    const rows = logs.map((l) => [
      l.created_at,
      l.module || inferAuditModule(l.entity_type),
      l.entity_type,
      l.entity_id,
      l.action,
      l.actor_name,
      l.actor_role ?? "",
      l.branch_id ?? "org",
      l.summary,
      l.reason ?? "",
      l.approver_name ?? "",
      l.previous_summary ?? "",
      l.next_summary ?? "",
      l.entry_hash ?? "",
    ]);
    return [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
  },
};

export function inferAuditModule(entityType: AuditLogEntry["entity_type"]): string {
  if (
    entityType.startsWith("fee_") ||
    entityType === "finance_config" ||
    entityType === "student_fee_account" ||
    entityType === "transport_fee_rule"
  ) {
    return "finance";
  }
  if (
    entityType.startsWith("hr_") ||
    entityType.startsWith("recruitment_") ||
    entityType.startsWith("staff_")
  ) {
    return "hrms";
  }
  if (entityType === "enquiry" || entityType === "followup" || entityType === "admission_stage") {
    return "admissions";
  }
  if (entityType === "auth") return "auth";
  if (entityType === "backup" || entityType === "tenant" || entityType === "permissions")
    return "admin";
  if (entityType === "document") return "documents";
  return "academics";
}
