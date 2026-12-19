import { erpRepo, migrateDatabase } from "@/lib/storage/repository";
import { fileVault } from "@/lib/storage/file-vault";
import { CURRENT_SCHEMA_VERSION } from "@/lib/storage/seed";
import { sha256HexSync } from "@/lib/platform/password-hash";
import {
  validateDatabaseIntegrity,
  type IntegrityReport,
} from "@/lib/platform/integrity-validator";
import { resolveCurrentTenant } from "@/lib/platform/tenant-model";
import type { ErpDatabaseSchema } from "@/lib/storage/types";

export const BACKUP_FORMAT_ID = "chrysalis-connect-erp-backup";
export const BACKUP_FORMAT_VERSION = 1;

export interface ExportedVaultItem {
  id: string;
  name: string;
  mimeType: string;
  extension: string;
  size: number;
  uploadedAt: string;
  extractedText?: string;
  base64: string;
}

export interface ErpBackupPackage {
  format: typeof BACKUP_FORMAT_ID;
  formatVersion: typeof BACKUP_FORMAT_VERSION;
  exportedAt: string;
  exportedBy: string;
  tenantId: string;
  organisationName: string;
  schemaVersion: number;
  includesFileVault: boolean;
  recordCounts: Record<string, number>;
  checksumSha256: string;
  integritySnapshot: {
    healthy: boolean;
    errorCount: number;
    warningCount: number;
  };
  database: ErpDatabaseSchema;
  fileVaultItems?: ExportedVaultItem[];
}

export interface BackupValidationPreview {
  valid: boolean;
  errors: string[];
  warnings: string[];
  checksumVerified: boolean;
  schemaCompatible: boolean;
  sourceSchemaVersion: number | null;
  targetSchemaVersion: number;
  exportedAt: string | null;
  organisationName: string | null;
  includesFileVault: boolean;
  fileVaultCount: number;
  tableDiffs: Array<{
    table: string;
    currentCount: number;
    backupCount: number;
    delta: number;
  }>;
  integrityAfterMigration: IntegrityReport | null;
  normalizedPackage: ErpBackupPackage | null;
}

function computePayloadChecksum(
  database: ErpDatabaseSchema,
  fileVaultItems?: ExportedVaultItem[],
): string {
  return sha256HexSync(
    JSON.stringify({
      schemaVersion: database.schemaVersion,
      organisation: database.organisation,
      users: database.users,
      tables: database.tables,
      storageKeys: Object.keys(database.storage ?? {}).sort(),
      fileVaultCount: fileVaultItems?.length ?? 0,
    }),
  );
}

function countTableRows(db: ErpDatabaseSchema): Record<string, number> {
  const counts: Record<string, number> = {
    users: (db.users ?? []).length,
    storage_files: Object.keys(db.storage ?? {}).length,
  };
  for (const [k, v] of Object.entries(db.tables ?? {})) {
    counts[k] = Array.isArray(v) ? v.length : 0;
  }
  return counts;
}

export async function createBackupPackage(opts?: {
  includeFileVault?: boolean;
  actorName?: string;
}): Promise<{ pkg: ErpBackupPackage; integrity: IntegrityReport; json: string }> {
  const db = erpRepo.getDatabase();
  const tenant = resolveCurrentTenant(db);
  const integrity = validateDatabaseIntegrity(db);
  const includeFileVault = Boolean(opts?.includeFileVault);
  const fileVaultItems = includeFileVault ? await fileVault.exportAllRecords() : undefined;
  const user = erpRepo.getCurrentUser();
  const exportedBy =
    opts?.actorName || String(user?.user_metadata?.full_name || user?.email || "Administrator");

  // Deep copy via JSON so exported backup strictly matches persisted state (zero plaintext passwords)
  const sanitizedDb = JSON.parse(JSON.stringify(db)) as ErpDatabaseSchema;
  for (const u of sanitizedDb.users ?? []) {
    delete u.password;
  }

  const pkg: ErpBackupPackage = {
    format: BACKUP_FORMAT_ID,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    exportedBy,
    tenantId: tenant.tenant_id,
    organisationName: db.organisation.name,
    schemaVersion: sanitizedDb.schemaVersion,
    includesFileVault: includeFileVault,
    recordCounts: countTableRows(sanitizedDb),
    checksumSha256: computePayloadChecksum(sanitizedDb, fileVaultItems),
    integritySnapshot: {
      healthy: integrity.healthy,
      errorCount: integrity.errorCount,
      warningCount: integrity.warningCount,
    },
    database: sanitizedDb,
    ...(includeFileVault ? { fileVaultItems } : {}),
  };

  erpRepo.recordAuditLog({
    branch_id: null,
    module: "admin",
    entity_type: "backup",
    entity_id: `export-${pkg.exportedAt}`,
    action: "backup_exported",
    summary: `Exported ERP backup (schema v${pkg.schemaVersion}, ${Object.keys(sanitizedDb.tables).length} tables${includeFileVault ? `, ${fileVaultItems?.length ?? 0} vault files` : ""}).`,
    actor_user_id: user?.id ?? null,
    actor_name: exportedBy,
    metadata: {
      checksumSha256: pkg.checksumSha256,
      includesFileVault: includeFileVault,
      errorCount: integrity.errorCount,
      warningCount: integrity.warningCount,
    },
  });

  return {
    pkg,
    integrity,
    json: JSON.stringify(pkg, null, 2),
  };
}

export function validateBackupJson(rawJson: string): BackupValidationPreview {
  const errors: string[] = [];
  const warnings: string[] = [];
  const currentDb = erpRepo.getDatabase();

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      valid: false,
      errors: ["File is not valid JSON."],
      warnings,
      checksumVerified: false,
      schemaCompatible: false,
      sourceSchemaVersion: null,
      targetSchemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: null,
      organisationName: null,
      includesFileVault: false,
      fileVaultCount: 0,
      tableDiffs: [],
      integrityAfterMigration: null,
      normalizedPackage: null,
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      valid: false,
      errors: ["Backup root must be a JSON object."],
      warnings,
      checksumVerified: false,
      schemaCompatible: false,
      sourceSchemaVersion: null,
      targetSchemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: null,
      organisationName: null,
      includesFileVault: false,
      fileVaultCount: 0,
      tableDiffs: [],
      integrityAfterMigration: null,
      normalizedPackage: null,
    };
  }

  const candidate = parsed as Partial<ErpBackupPackage>;
  if (candidate.format !== BACKUP_FORMAT_ID) {
    errors.push(
      `Unrecognized backup format "${String(candidate.format ?? "unknown")}". Expected "${BACKUP_FORMAT_ID}".`,
    );
  }
  if (!candidate.database || typeof candidate.database !== "object" || !candidate.database.tables) {
    errors.push("Backup payload is missing the database tables object.");
  }

  const sourceSchemaVersion =
    typeof candidate.database?.schemaVersion === "number"
      ? candidate.database.schemaVersion
      : typeof candidate.schemaVersion === "number"
        ? candidate.schemaVersion
        : null;

  const schemaCompatible =
    sourceSchemaVersion !== null &&
    sourceSchemaVersion >= 1 &&
    sourceSchemaVersion <= CURRENT_SCHEMA_VERSION;
  if (!schemaCompatible) {
    errors.push(
      `Schema version ${String(sourceSchemaVersion)} is not compatible with current version v${CURRENT_SCHEMA_VERSION}.`,
    );
  } else if (sourceSchemaVersion !== CURRENT_SCHEMA_VERSION) {
    warnings.push(
      `Backup uses older schema v${sourceSchemaVersion}. It will be safely migrated to v${CURRENT_SCHEMA_VERSION} during restore.`,
    );
  }

  if (errors.length > 0 || !candidate.database) {
    return {
      valid: false,
      errors,
      warnings,
      checksumVerified: false,
      schemaCompatible,
      sourceSchemaVersion,
      targetSchemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: typeof candidate.exportedAt === "string" ? candidate.exportedAt : null,
      organisationName:
        typeof candidate.organisationName === "string" ? candidate.organisationName : null,
      includesFileVault: Boolean(candidate.includesFileVault),
      fileVaultCount: Array.isArray(candidate.fileVaultItems) ? candidate.fileVaultItems.length : 0,
      tableDiffs: [],
      integrityAfterMigration: null,
      normalizedPackage: null,
    };
  }

  const expectedChecksum = computePayloadChecksum(candidate.database, candidate.fileVaultItems);
  const checksumVerified = Boolean(
    candidate.checksumSha256 && candidate.checksumSha256 === expectedChecksum,
  );
  if (!checksumVerified) {
    errors.push("Backup checksum mismatch — the file may have been edited or corrupted.");
  }

  const migratedPreview = migrateDatabase(candidate.database);
  const integrityAfterMigration = validateDatabaseIntegrity(migratedPreview);
  if (integrityAfterMigration.errorCount > 0) {
    warnings.push(
      `Integrity scan found ${integrityAfterMigration.errorCount} error(s) and ${integrityAfterMigration.warningCount} warning(s) inside the backup data.`,
    );
  }

  const currentCounts = countTableRows(currentDb);
  const backupCounts = countTableRows(migratedPreview);
  const keys = Array.from(
    new Set([...Object.keys(currentCounts), ...Object.keys(backupCounts)]),
  ).sort();
  const tableDiffs = keys
    .map((table) => ({
      table,
      currentCount: currentCounts[table] ?? 0,
      backupCount: backupCounts[table] ?? 0,
      delta: (backupCounts[table] ?? 0) - (currentCounts[table] ?? 0),
    }))
    .filter((d) => d.currentCount > 0 || d.backupCount > 0);

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    checksumVerified,
    schemaCompatible,
    sourceSchemaVersion,
    targetSchemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: typeof candidate.exportedAt === "string" ? candidate.exportedAt : null,
    organisationName: candidate.organisationName ?? migratedPreview.organisation?.name ?? null,
    includesFileVault: Boolean(candidate.includesFileVault),
    fileVaultCount: Array.isArray(candidate.fileVaultItems) ? candidate.fileVaultItems.length : 0,
    tableDiffs,
    integrityAfterMigration,
    normalizedPackage:
      errors.length === 0
        ? {
            ...(candidate as ErpBackupPackage),
            database: migratedPreview,
          }
        : null,
  };
}

export async function applySafeBackupRestore(
  preview: BackupValidationPreview,
  opts: {
    confirmToken: string;
    overwriteVaultFiles?: boolean;
    reason?: string;
  },
): Promise<{
  restored: boolean;
  preRestoreSavedAt: string | null;
  vaultImported: number;
  vaultSkipped: number;
}> {
  if (!preview.valid || !preview.normalizedPackage) {
    throw new Error("Cannot restore: backup validation failed.");
  }
  if (opts.confirmToken !== "RESTORE") {
    throw new Error("Restore cancelled: explicit confirmation token 'RESTORE' is required.");
  }

  const user = erpRepo.getCurrentUser();
  const actorName = String(user?.user_metadata?.full_name || user?.email || "Administrator");

  // Always capture a rollback snapshot before overwriting
  const preRestoreSavedAt = erpRepo.savePreRestoreSnapshot();
  const migrated = migrateDatabase(preview.normalizedPackage.database);

  let vaultImported = 0;
  let vaultSkipped = 0;
  if (
    preview.normalizedPackage.includesFileVault &&
    Array.isArray(preview.normalizedPackage.fileVaultItems) &&
    preview.normalizedPackage.fileVaultItems.length > 0
  ) {
    const res = await fileVault.importRecords(preview.normalizedPackage.fileVaultItems, {
      overwriteExisting: Boolean(opts.overwriteVaultFiles),
    });
    vaultImported = res.imported;
    vaultSkipped = res.skipped;
  }

  erpRepo.restoreDatabaseSnapshot(migrated, {
    actorUserId: user?.id ?? null,
    actorName,
    reason: opts.reason || `Restored verified backup from ${preview.exportedAt ?? "upload"}`,
    sourceExportedAt: preview.exportedAt,
    vaultImported,
  });

  return {
    restored: true,
    preRestoreSavedAt,
    vaultImported,
    vaultSkipped,
  };
}
