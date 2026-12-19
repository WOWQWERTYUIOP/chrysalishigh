import { beforeEach, describe, expect, it } from "vitest";
import { erpRepo, migrateDatabase, PRE_RESTORE_BACKUP_KEY } from "@/lib/storage/repository";
import { fileVault } from "@/lib/storage/file-vault";
import {
  CURRENT_SCHEMA_VERSION,
  CAMPUS_VARTHUR_ID,
  CAMPUS_KADUGODI_ID,
  USER_STUDENT_ID,
  USER_STUDENT_2_ID,
} from "@/lib/storage/seed";
import { hashDevPasswordSync, verifyDevPasswordSync } from "@/lib/platform/password-hash";
import {
  resolveCurrentTenant,
  buildTenantScopedKey,
  isModuleEnabledForTenant,
} from "@/lib/platform/tenant-model";
import {
  assertBranchScope,
  assertPermission,
  assertPortalRole,
  assertStudentRecordOwnership,
  SERVER_API_PERMISSION_MATRIX,
} from "@/lib/platform/auth-policy";
import { auditService } from "@/lib/platform/audit-service";
import { validateDatabaseIntegrity } from "@/lib/platform/integrity-validator";
import {
  applySafeBackupRestore,
  createBackupPackage,
  validateBackupJson,
} from "@/lib/platform/backup-service";
import {
  CURRENT_BACKEND_CAPABILITIES,
  SCHEMA_MIGRATION_REGISTRY,
} from "@/lib/platform/backend-adapter";

function makeMemoryLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
    get length() {
      return store.size;
    },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
  };
}

describe("Production Readiness & Infrastructure Gap Closure", () => {
  beforeEach(() => {
    const ls = makeMemoryLocalStorage();
    Object.defineProperty(globalThis, "window", {
      value: { localStorage: ls, addEventListener: () => {} },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: ls,
      configurable: true,
      writable: true,
    });
    erpRepo.resetDemoDatabase();
  });

  it("hashes dev passwords cleanly and stores zero plaintext passwords in localStorage", async () => {
    const hashed = hashDevPasswordSync("Student@123");
    expect(hashed.password_hash).toHaveLength(64);
    expect(hashed.password_salt).toHaveLength(32);
    expect(verifyDevPasswordSync("Student@123", hashed)).toBe(true);
    expect(verifyDevPasswordSync("WrongPass", hashed)).toBe(false);

    const raw = window.localStorage.getItem("chrysalis-erp-store-v2")!;
    expect(raw).not.toContain("Student@123");
    expect(raw).not.toContain("SuperAdmin@123");
    expect(raw).not.toContain("Admin@123");

    const parsed = JSON.parse(raw);
    for (const u of parsed.users) {
      expect(u.password).toBeUndefined();
      expect(u.password_hash).toBeTruthy();
      expect(u.password_salt).toBeTruthy();
    }

    // Legacy plaintext password migration converts cleanly
    const legacyDb = erpRepo.getDatabase();
    legacyDb.users[0]!.password = "Legacy@123";
    delete legacyDb.users[0]!.password_hash;
    delete legacyDb.users[0]!.password_salt;
    const migrated = migrateDatabase(legacyDb);
    expect(migrated.users[0]!.password).toBeUndefined();
    expect(verifyDevPasswordSync("Legacy@123", migrated.users[0]!)).toBe(true);
  });

  it("supports Student ID login, email login, invalid credentials, wrong-role rejection, logout, and session expiry", async () => {
    // Student ID login
    const s1 = await erpRepo.signInStudent("CHV-S00048", "Student@123");
    expect(s1.user.id).toBe(USER_STUDENT_ID);
    await erpRepo.signOut();
    expect(erpRepo.getSession()).toBeNull();

    // Linked school email login
    const s2 = await erpRepo.signInStudent(
      "student.varthur@demo.chrysalisconnect.in",
      "Student@123",
    );
    expect(s2.user.id).toBe(USER_STUDENT_ID);

    // Invalid password rejected
    await expect(erpRepo.signInStudent("CHV-S00048", "Wrong@999")).rejects.toThrow(
      /Invalid Student ID or password/i,
    );

    // Non-student role rejected from student login endpoint
    await expect(
      erpRepo.signInStudent("teacher.varthur@demo.chrysalisconnect.in", "Teacher@123"),
    ).rejects.toThrow(/does not have Student Portal access/i);

    // Password recovery request returns non-enumerating guidance
    const rec = await erpRepo.requestPasswordRecovery("CHV-S00048");
    expect(rec.accepted).toBe(true);
    expect(rec.deliveryMode).toBe("backend_pending");

    // Expired session detection
    window.localStorage.setItem(
      "chrysalis-erp-session-v2",
      JSON.stringify({ userId: USER_STUDENT_ID, expiresAt: Date.now() - 5000 }),
    );
    expect(erpRepo.getSession()).toBeNull();
    expect(erpRepo.consumeSessionExpiredFlag()).toBe(true);
    expect(erpRepo.consumeSessionExpiredFlag()).toBe(false);
  });

  it("enforces cross-student ownership, branch scope, and central authorization policy matrix", () => {
    const ownStudent = erpRepo.resolveStudentRecordForUser(USER_STUDENT_ID);
    const otherStudent = erpRepo.resolveStudentRecordForUser(USER_STUDENT_2_ID);
    expect(ownStudent).not.toBeNull();
    expect(otherStudent).not.toBeNull();
    expect(ownStudent!.id).not.toBe(otherStudent!.id);

    const studentActor = {
      userId: USER_STUDENT_ID,
      roles: ["student" as const],
      authorizedBranchIds: [CAMPUS_VARTHUR_ID],
    };

    expect(() => assertPortalRole(studentActor, "student")).not.toThrow();
    expect(() => assertPortalRole(studentActor, "hr")).toThrow();
    expect(() => assertPermission(studentActor, "manage_fees")).toThrow();
    expect(() => assertBranchScope(studentActor, CAMPUS_VARTHUR_ID)).not.toThrow();
    expect(() => assertBranchScope(studentActor, CAMPUS_KADUGODI_ID)).toThrow();
    expect(() =>
      assertStudentRecordOwnership(studentActor, USER_STUDENT_ID, CAMPUS_VARTHUR_ID),
    ).not.toThrow();
    expect(() =>
      assertStudentRecordOwnership(studentActor, USER_STUDENT_2_ID, CAMPUS_VARTHUR_ID),
    ).toThrow(/Access denied/i);

    expect(SERVER_API_PERMISSION_MATRIX.length).toBeGreaterThanOrEqual(10);
    expect(SCHEMA_MIGRATION_REGISTRY.at(-1)?.toVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(CURRENT_BACKEND_CAPABILITIES.mode).toBe("local_browser");
  });

  it("enforces append-only audit logs with SHA-256 chain verification and tamper detection", async () => {
    await erpRepo.signInWithPassword("admin.varthur@demo.chrysalisconnect.in", "Admin@123");
    const entry = auditService.record({
      branch_id: CAMPUS_VARTHUR_ID,
      module: "admin",
      entity_type: "permissions",
      entity_id: "role-test",
      action: "permission_reviewed",
      summary: "Verified role matrix.",
      actor_user_id: null,
      actor_name: "Test Admin",
    });
    expect(entry.entry_hash).toHaveLength(64);

    // Block update & delete via repository query builder
    const updRes = await erpRepo
      .from("audit_logs")
      .update({ summary: "tampered" })
      .eq("id", entry.id);
    expect(updRes.error?.message).toMatch(/append-only/i);
    const delRes = await erpRepo.from("audit_logs").delete().eq("id", entry.id);
    expect(delRes.error?.message).toMatch(/append-only/i);

    // Intact chain check
    const intactCheck = auditService.verifyLocalChain();
    expect(intactCheck.intact).toBe(true);
    expect(intactCheck.hashedEntries).toBeGreaterThan(0);

    // CSV export contains header + row
    const csv = auditService.exportCsv(auditService.list({ limit: 5 }));
    expect(csv).toContain("Entry Hash");
    expect(csv).toContain("permission_reviewed");

    // Tamper directly in raw storage and confirm chain verification detects it
    const raw = JSON.parse(window.localStorage.getItem("chrysalis-erp-store-v2")!);
    raw.tables.audit_logs[0].summary = "TAMPERED BY DEVTOOLS";
    window.localStorage.setItem("chrysalis-erp-store-v2", JSON.stringify(raw));
    const brokenCheck = auditService.verifyLocalChain();
    expect(brokenCheck.intact).toBe(false);
  });

  it("resolves tenant model and validates cross-module database integrity", () => {
    const db = erpRepo.getDatabase();
    const tenant = resolveCurrentTenant(db);
    expect(tenant.branding.display_name).toBe("Chrysalis High");
    expect(tenant.isolation_mode).toBe("browser_local_single_tenant");
    expect(isModuleEnabledForTenant(tenant, "finance")).toBe(true);
    expect(isModuleEnabledForTenant(tenant, "hrms")).toBe(true);
    expect(
      buildTenantScopedKey(tenant.tenant_id, "documents", "doc-1", CAMPUS_VARTHUR_ID),
    ).toContain(`tenants/${tenant.tenant_id}/branches/${CAMPUS_VARTHUR_ID}/documents/doc-1`);

    const healthyReport = validateDatabaseIntegrity(db);
    expect(healthyReport.healthy).toBe(true);
    expect(healthyReport.counts.plaintextPasswordUsers).toBe(0);

    // Inject synthetic orphan student + duplicate admission_no
    const badDb = JSON.parse(JSON.stringify(db));
    badDb.tables.students.push({
      ...badDb.tables.students[0],
      id: "bad-student-id",
      class_id: "missing-class-id",
    });
    const badReport = validateDatabaseIntegrity(badDb);
    expect(badReport.healthy).toBe(false);
    expect(badReport.issues.some((i) => i.code === "ORPHAN_STUDENT_CLASS")).toBe(true);
    expect(badReport.issues.some((i) => i.code === "DUPLICATE_ADMISSION_NO")).toBe(true);
  });

  it("exports, validates, rejects corruption, bundles file vault, safely restores with confirmation, and rolls back", async () => {
    // Save a real text attachment into fileVault (memory fallback in Node test env)
    const sampleFile = new File(["Chrysalis backup test"], "backup-note.txt", {
      type: "text/plain",
    });
    const savedMeta = await fileVault.saveFile(sampleFile, "test-backups");

    const exported = await createBackupPackage({ includeFileVault: true, actorName: "QA Runner" });
    expect(exported.pkg.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(exported.pkg.fileVaultItems?.some((i) => i.id === savedMeta.storageKey)).toBe(true);

    // Reject corrupt JSON and tampered checksum
    expect(validateBackupJson("{not json").valid).toBe(false);
    const tampered = JSON.parse(exported.json);
    tampered.database.organisation.name = "Tampered School";
    expect(validateBackupJson(JSON.stringify(tampered)).valid).toBe(false);

    // Reject incompatible future schema
    const future = JSON.parse(exported.json);
    future.schemaVersion = CURRENT_SCHEMA_VERSION + 99;
    future.database.schemaVersion = CURRENT_SCHEMA_VERSION + 99;
    expect(validateBackupJson(JSON.stringify(future)).schemaCompatible).toBe(false);

    // Valid preview passes
    const preview = validateBackupJson(exported.json);
    expect(preview.valid).toBe(true);
    expect(preview.checksumVerified).toBe(true);

    // Refuse restore without explicit RESTORE token
    await expect(applySafeBackupRestore(preview, { confirmToken: "NOPE" })).rejects.toThrow(
      /confirmation token/i,
    );

    // Delete file and mutate org before restoring
    await fileVault.deleteFile(savedMeta.storageKey);
    erpRepo.updateDatabase((db) => {
      db.organisation.motto = "Temporary modified motto";
    });
    expect(erpRepo.getDatabase().organisation.motto).toBe("Temporary modified motto");

    // Apply safe restore
    const restoreRes = await applySafeBackupRestore(preview, {
      confirmToken: "RESTORE",
      reason: "Recovery test",
    });
    expect(restoreRes.restored).toBe(true);
    expect(restoreRes.vaultImported).toBeGreaterThanOrEqual(1);
    expect(erpRepo.getDatabase().organisation.motto).toBe(
      "Preparing children for the exam called LIFE.",
    );
    expect(window.localStorage.getItem(PRE_RESTORE_BACKUP_KEY)).toBeTruthy();

    // Rollback brings back pre-restore motto
    const rb = erpRepo.rollbackLastRestore();
    expect(rb.restored).toBe(true);
    expect(erpRepo.getDatabase().organisation.motto).toBe("Temporary modified motto");
  });
});
