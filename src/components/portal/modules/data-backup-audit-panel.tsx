import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileCheck2,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  TableWrap,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { erpRepo } from "@/lib/storage/repository";
import { fileVault, formatFileSize } from "@/lib/storage/file-vault";
import { resolveCurrentTenant } from "@/lib/platform/tenant-model";
import { CURRENT_BACKEND_CAPABILITIES } from "@/lib/platform/backend-adapter";
import { auditService } from "@/lib/platform/audit-service";
import {
  validateDatabaseIntegrity,
  type IntegrityReport,
} from "@/lib/platform/integrity-validator";
import {
  applySafeBackupRestore,
  createBackupPackage,
  validateBackupJson,
  type BackupValidationPreview,
} from "@/lib/platform/backup-service";
import { useAuth } from "@/hooks/use-auth";
import { cn } from "@/lib/utils";

function triggerTextDownload(filename: string, content: string, mime = "application/json") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function DataBackupAuditPanel() {
  const qc = useQueryClient();
  const { roles } = useAuth();
  const isSystemAdmin = roles.includes("system_admin");
  const fileRef = useRef<HTMLInputElement>(null);

  const [refreshTick, setRefreshTick] = useState(0);
  const [includeVault, setIncludeVault] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [confirmToken, setConfirmToken] = useState("");
  const [restoreReason, setRestoreReason] = useState("");
  const [preview, setPreview] = useState<BackupValidationPreview | null>(null);
  const [previewFileName, setPreviewFileName] = useState<string | null>(null);
  const [vaultStats, setVaultStats] = useState<{
    count: number;
    totalBytes: number;
    backend: string;
  }>({
    count: 0,
    totalBytes: 0,
    backend: "indexeddb",
  });

  // Audit viewer filters
  const [auditModule, setAuditModule] = useState("all");
  const [auditSearch, setAuditSearch] = useState("");

  useEffect(() => {
    let active = true;
    void fileVault.getStats().then((s) => {
      if (active) setVaultStats(s);
    });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const db = useMemo(() => {
    void refreshTick;
    return erpRepo.getDatabase();
  }, [refreshTick]);

  const tenant = useMemo(() => resolveCurrentTenant(db), [db]);
  const integrity: IntegrityReport = useMemo(() => validateDatabaseIntegrity(db), [db]);
  const storageUsage = useMemo(() => {
    void refreshTick;
    return erpRepo.getStorageUsageInfo();
  }, [refreshTick]);
  const rollbackInfo = useMemo(() => {
    void refreshTick;
    return erpRepo.getPreRestoreSnapshotInfo();
  }, [refreshTick]);

  const chainCheck = useMemo(() => {
    void refreshTick;
    return auditService.verifyLocalChain();
  }, [refreshTick]);

  const auditLogs = useMemo(() => {
    void refreshTick;
    return auditService.list({
      module: auditModule,
      search: auditSearch,
      limit: 120,
    });
  }, [refreshTick, auditModule, auditSearch]);

  async function handleExport() {
    setExporting(true);
    try {
      const res = await createBackupPackage({ includeFileVault: includeVault });
      const dateTag = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
      triggerTextDownload(
        `chrysalis-erp-backup-v${res.pkg.schemaVersion}-${dateTag}.json`,
        res.json,
      );
      toast.success(
        `Backup exported (v${res.pkg.schemaVersion}${includeVault ? `, ${res.pkg.fileVaultItems?.length ?? 0} vault files` : ""}).`,
      );
      setRefreshTick((t) => t + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export backup.");
    } finally {
      setExporting(false);
    }
  }

  async function handleImportFile(file: File) {
    setPreview(null);
    setConfirmToken("");
    setPreviewFileName(file.name);
    try {
      const raw = await file.text();
      const validation = validateBackupJson(raw);
      setPreview(validation);
      if (validation.valid) {
        toast.success("Backup validated. Review the dry-run summary before restoring.");
      } else {
        toast.error(validation.errors[0] || "Backup validation failed.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read backup file.");
    }
  }

  async function handleRestore() {
    if (!preview || !preview.valid) return;
    setRestoring(true);
    try {
      const res = await applySafeBackupRestore(preview, {
        confirmToken: confirmToken.trim(),
        reason: restoreReason.trim() || "Verified admin restore",
      });
      toast.success(
        `Restore complete${res.vaultImported ? ` (${res.vaultImported} vault file(s) imported)` : ""}. Pre-restore snapshot saved.`,
      );
      setPreview(null);
      setPreviewFileName(null);
      setConfirmToken("");
      setRestoreReason("");
      setRefreshTick((t) => t + 1);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Restore failed.");
    } finally {
      setRestoring(false);
    }
  }

  async function handleRollback() {
    try {
      const res = erpRepo.rollbackLastRestore();
      if (!res.restored) {
        toast.error("No pre-restore snapshot available.");
        return;
      }
      toast.success("Rolled back to pre-restore snapshot.");
      setRefreshTick((t) => t + 1);
      await qc.invalidateQueries();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rollback failed.");
    }
  }

  function handleExportAuditCsv() {
    const csv = auditService.exportCsv(auditLogs);
    triggerTextDownload(
      `chrysalis-audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      "text/csv",
    );
    toast.success(`Exported ${auditLogs.length} audit log entries to CSV.`);
  }

  return (
    <div className="space-y-6">
      {/* Architecture & Tenant Diagnostics */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active Tenant"
          value={tenant.branding.short_name}
          hint={`${tenant.campus_count} campuses · Schema v${db.schemaVersion}`}
        />
        <StatCard
          label="Integrity Status"
          value={integrity.healthy ? "Healthy" : `${integrity.errorCount} Errors`}
          hint={`${integrity.warningCount} warnings · ${integrity.counts.plaintextPasswordUsers} plaintext pw`}
        />
        <StatCard
          label="Local Proof Storage"
          value={formatFileSize(storageUsage.usedBytes)}
          hint={`${storageUsage.fileCount} files / ${formatFileSize(storageUsage.maxBytes)} budget`}
        />
        <StatCard
          label="IndexedDB File Vault"
          value={`${vaultStats.count} files`}
          hint={`${formatFileSize(vaultStats.totalBytes)} (${vaultStats.backend})`}
        />
      </div>

      {/* Environment Boundary Notice */}
      <div className="rounded-[14px] border border-line bg-paper-2 px-4 py-3 text-xs leading-relaxed text-[color:var(--ink-soft)]">
        <strong className="font-semibold text-foreground">Current runtime boundary:</strong>{" "}
        {CURRENT_BACKEND_CAPABILITIES.persistence} + {CURRENT_BACKEND_CAPABILITIES.fileStorage}.
        Client-side hashing, RBAC checks, and SHA-256 chained audit entries improve development
        hygiene but do not replace server-side authentication, PostgreSQL Row-Level Security, or
        immutable cloud audit storage for live school deployment.
      </div>

      {/* Cross-Module Integrity Scan */}
      <SectionCard
        title="Cross-Module Data Integrity Check"
        description="Checks referential links across students, classes, finance, HRMS, cafeteria proofs, credentials, and audit chain."
        actions={
          <GhostButton onClick={() => setRefreshTick((t) => t + 1)}>
            <RefreshCw className="h-4 w-4" /> Re-scan
          </GhostButton>
        }
      >
        <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {[
            ["Students", integrity.counts.students],
            ["Users", integrity.counts.users],
            ["HR Employees", integrity.counts.hrEmployees],
            ["Fee Receipts", integrity.counts.feeReceipts],
            ["Audit Entries", integrity.counts.auditLogs],
          ].map(([label, val]) => (
            <div
              key={String(label)}
              className="rounded-[10px] border border-line bg-paper-2 px-3 py-2 text-xs"
            >
              <div className="text-[color:var(--ink-soft)]">{label}</div>
              <div className="mono mt-0.5 text-sm font-semibold text-foreground">{val}</div>
            </div>
          ))}
        </div>
        {integrity.issues.length === 0 ? (
          <div className="flex items-center gap-2 rounded-[10px] border border-[color:var(--emerald)]/30 bg-[color:var(--emerald)]/10 px-3 py-2.5 text-xs text-[color:var(--emerald)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Zero referential errors, duplicate identifiers, or plaintext passwords detected.
            </span>
          </div>
        ) : (
          <ul className="max-h-56 space-y-1.5 overflow-auto text-xs">
            {integrity.issues.slice(0, 30).map((issue) => (
              <li
                key={issue.id}
                className={cn(
                  "flex items-start gap-2 rounded-[8px] border px-3 py-2",
                  issue.severity === "error"
                    ? "border-[color:var(--ember)]/40 bg-[color:var(--ember)]/10 text-[color:var(--ember)]"
                    : "border-[color:var(--amber)]/40 bg-[color:var(--amber)]/10 text-foreground",
                )}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong className="mono uppercase">{issue.domain}</strong>: {issue.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {/* Backup Export & Safe Restore */}
      <SectionCard
        title="Backup, Portability & Safe Restore"
        description="Export a checksum-verified JSON snapshot (optionally including IndexedDB attachments). Restores never overwrite silently and always keep a rollback snapshot."
        actions={
          rollbackInfo ? (
            <GhostButton onClick={() => void handleRollback()} disabled={!isSystemAdmin}>
              <RotateCcw className="h-4 w-4" /> Rollback ({rollbackInfo.savedAt.slice(11, 19)})
            </GhostButton>
          ) : null
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-line bg-paper-2 p-4">
          <div className="space-y-1 text-xs">
            <div className="font-semibold text-foreground">Create Verified Export</div>
            <label className="flex cursor-pointer items-center gap-2 text-[color:var(--ink-soft)]">
              <input
                type="checkbox"
                checked={includeVault}
                onChange={(e) => setIncludeVault(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-line"
              />
              Include IndexedDB file vault attachments ({vaultStats.count} files,{" "}
              {formatFileSize(vaultStats.totalBytes)})
            </label>
          </div>
          <PrimaryButton onClick={() => void handleExport()} disabled={exporting}>
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            Export Backup JSON
          </PrimaryButton>
        </div>

        <div className="mt-4 rounded-[12px] border border-dashed border-line bg-paper p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-semibold text-foreground">Validate &amp; Restore Backup</div>
              <p className="mt-0.5 text-[color:var(--ink-soft)]">
                {isSystemAdmin
                  ? "Upload a Chrysalis backup JSON to verify checksum, schema compatibility, and row diffs before restoring."
                  : "Dry-run validation is available. Applying a restore requires System Administrator role."}
              </p>
            </div>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                  e.target.value = "";
                }}
              />
              <GhostButton onClick={() => fileRef.current?.click()}>
                <Upload className="h-4 w-4" /> Choose Backup JSON
              </GhostButton>
            </div>
          </div>

          {preview && (
            <div className="mt-4 space-y-3 border-t border-line pt-4 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-foreground">{previewFileName}</span>
                <span
                  className={cn(
                    "mono rounded-full border px-2 py-0.5 text-[10px] uppercase",
                    preview.valid
                      ? "border-[color:var(--emerald)] text-[color:var(--emerald)]"
                      : "border-[color:var(--ember)] text-[color:var(--ember)]",
                  )}
                >
                  {preview.valid ? "Valid" : "Rejected"}
                </span>
                {preview.sourceSchemaVersion !== null && (
                  <span className="text-[color:var(--ink-soft)]">
                    Schema v{preview.sourceSchemaVersion} → v{preview.targetSchemaVersion}
                  </span>
                )}
                <span className="text-[color:var(--ink-soft)]">
                  Checksum: {preview.checksumVerified ? "Verified" : "Failed"}
                </span>
              </div>

              {preview.errors.map((err) => (
                <div
                  key={err}
                  className="rounded-[8px] border border-[color:var(--ember)]/40 bg-[color:var(--ember)]/10 px-3 py-2 text-[color:var(--ember)]"
                >
                  {err}
                </div>
              ))}
              {preview.warnings.map((w) => (
                <div
                  key={w}
                  className="rounded-[8px] border border-[color:var(--amber)]/40 bg-[color:var(--amber)]/10 px-3 py-2 text-foreground"
                >
                  {w}
                </div>
              ))}

              {preview.valid && (
                <>
                  <div className="max-h-44 overflow-auto rounded-[10px] border border-line">
                    <table className="w-full text-xs">
                      <thead>
                        <tr>
                          <Th>Table</Th>
                          <Th>Current</Th>
                          <Th>Backup</Th>
                          <Th>Diff</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.tableDiffs
                          .filter((d) => d.delta !== 0 || d.backupCount > 0)
                          .slice(0, 20)
                          .map((d) => (
                            <tr key={d.table}>
                              <Td className="mono">{d.table}</Td>
                              <Td>{d.currentCount}</Td>
                              <Td>{d.backupCount}</Td>
                              <Td
                                className={cn(
                                  "mono",
                                  d.delta > 0
                                    ? "text-[color:var(--emerald)]"
                                    : d.delta < 0
                                      ? "text-[color:var(--ember)]"
                                      : "text-[color:var(--ink-soft)]",
                                )}
                              >
                                {d.delta > 0 ? `+${d.delta}` : d.delta}
                              </Td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>

                  {isSystemAdmin && (
                    <div className="flex flex-wrap items-end gap-3">
                      <div className="min-w-[200px] flex-1">
                        <label className="mb-1 block text-[11px] font-medium text-[color:var(--ink-soft)]">
                          Restore Reason
                        </label>
                        <TextInput
                          value={restoreReason}
                          onChange={(e) => setRestoreReason(e.target.value)}
                          placeholder="e.g. Monthly recovery drill"
                          className="h-9 text-xs"
                        />
                      </div>
                      <div className="w-[180px]">
                        <label className="mb-1 block text-[11px] font-medium text-[color:var(--ink-soft)]">
                          Type RESTORE to confirm
                        </label>
                        <TextInput
                          value={confirmToken}
                          onChange={(e) => setConfirmToken(e.target.value)}
                          placeholder="RESTORE"
                          className="mono h-9 text-xs uppercase"
                        />
                      </div>
                      <PrimaryButton
                        onClick={() => void handleRestore()}
                        disabled={restoring || confirmToken.trim() !== "RESTORE"}
                      >
                        {restoring ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <FileCheck2 className="h-4 w-4" />
                        )}
                        Apply Safe Restore
                      </PrimaryButton>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </SectionCard>

      {/* Centralized Immutable Audit Log Viewer */}
      <SectionCard
        title="Centralized Audit Log (Append-Only)"
        description={chainCheck.tamperResistanceNote}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium",
                chainCheck.intact
                  ? "border-[color:var(--emerald)]/40 bg-[color:var(--emerald)]/10 text-[color:var(--emerald)]"
                  : "border-[color:var(--ember)]/40 bg-[color:var(--ember)]/10 text-[color:var(--ember)]",
              )}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {chainCheck.intact ? `Chain intact (${chainCheck.hashedEntries})` : "Chain mismatch"}
            </span>
            <GhostButton onClick={handleExportAuditCsv}>
              <Download className="h-4 w-4" /> CSV
            </GhostButton>
          </div>
        }
      >
        <div className="mb-4 flex flex-wrap gap-3">
          <div className="min-w-[200px] flex-1">
            <TextInput
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Search actor, action, entity ID, or summary…"
              className="h-9 text-xs"
            />
          </div>
          <Select
            aria-label="Filter audit module"
            value={auditModule}
            onChange={(e) => setAuditModule(e.target.value)}
            className="h-9 min-w-[160px] py-1 text-xs"
          >
            <option value="all">All Modules</option>
            <option value="auth">Authentication</option>
            <option value="finance">Finance &amp; Fees</option>
            <option value="hrms">HRMS &amp; Payroll</option>
            <option value="admissions">Admissions</option>
            <option value="academics">Academics</option>
            <option value="admin">Admin &amp; Backups</option>
          </Select>
        </div>

        <TableWrap>
          <table className="w-full text-xs">
            <thead>
              <tr>
                <Th>Timestamp</Th>
                <Th>Module / Action</Th>
                <Th>Actor</Th>
                <Th>Summary</Th>
                <Th>Hash</Th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.length === 0 ? (
                <tr>
                  <Td colSpan={5} className="py-8 text-center text-[color:var(--ink-soft)]">
                    <History className="mx-auto mb-2 h-5 w-5 opacity-60" />
                    No audit records match the current filter.
                  </Td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id}>
                    <Td className="mono whitespace-nowrap text-[11px] text-[color:var(--ink-soft)]">
                      {log.created_at.replace("T", " ").slice(0, 19)}
                    </Td>
                    <Td>
                      <div className="font-medium text-foreground">{log.action}</div>
                      <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">
                        {log.module || log.entity_type}
                      </div>
                    </Td>
                    <Td>
                      <div className="font-medium">{log.actor_name}</div>
                      {log.actor_role && (
                        <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">
                          {log.actor_role}
                        </div>
                      )}
                    </Td>
                    <Td className="max-w-[360px]">
                      <div>{log.summary}</div>
                      {log.reason && (
                        <div className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                          Reason: {log.reason}
                        </div>
                      )}
                    </Td>
                    <Td className="mono text-[10px] text-[color:var(--ink-soft)]">
                      {log.entry_hash ? log.entry_hash.slice(0, 10) : "legacy"}
                    </Td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </TableWrap>
        <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[color:var(--ink-soft)]">
          <Database className="h-3.5 w-3.5" />
          Showing {auditLogs.length} most recent records (append-only; edit/delete operations are
          disabled at the repository layer).
        </div>
      </SectionCard>
    </div>
  );
}
