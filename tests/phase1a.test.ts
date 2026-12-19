import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isNavItemAuthorized, type NavItem } from "@/components/portal/nav-config";
import { acknowledgeOperationalAlert, getCeoConsolidatedData } from "@/lib/ceo-api";
import {
  escapeHtml,
  sanitizeRichTextHtml,
  sanitizeSafeUrl,
  stripHtmlSafe,
} from "@/lib/html-sanitizer";
import { createDepartment, listHrDirectory, saveHrEmployee } from "@/lib/hr-api";
import { importStudentMasterData } from "@/lib/master-data.functions";
import { saveExtendedNotice, withdrawNotice } from "@/lib/notice-api";
import { PERMISSION_CATALOG } from "@/lib/permissions";
import { BranchScopeProvider, useBranchScope } from "@/lib/portal-scope";
import { evaluateRouteAccess } from "@/lib/route-guards";
import {
  DEMO_CLASS_ID,
  publishTimetable,
  saveNotice,
  savePupa,
  setHomeworkStatus,
} from "@/lib/school-api";
import { getSecurityDashboardData, logVisitorEntry } from "@/lib/security-api";
import { deleteCampusUser, listCampusClasses } from "@/lib/staff-admin.functions";
import {
  canUserMarkClassAttendance,
  getStaffDirectory,
  resolveBranchScope,
  saveDiaryEntry,
} from "@/lib/staff-teacher-api";
import {
  clearPersistenceStateForTests,
  consumePendingPersistenceEvents,
  erpRepo,
  getLastPersistenceError,
  migrateDatabase,
  RECOVERY_BACKUP_KEY,
  StoragePersistenceError,
  subscribePersistenceEvents,
  type PersistenceEvent,
} from "@/lib/storage/repository";
import {
  CAMPUS_BANNERGHATTA_ID,
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_KADUGODI_X_A_ID,
  CURRENT_SCHEMA_VERSION,
  STUDENT_DEMO_ROW_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_HR_BRANCH_ID,
  USER_HR_ORG_ID,
  USER_PANEL_TEACHER_ID,
  USER_SECURITY_ID,
  USER_STUDENT_2_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
  createSeedDatabase,
} from "@/lib/storage/seed";
import type { Branch } from "@/lib/storage/types";

const PRIMARY_STORAGE_KEY = "chrysalis-erp-store-v2";
const LEGACY_V1_STORAGE_KEY = "chv-mock-db-v1";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeEach(() => {
  window.localStorage.clear();
  clearPersistenceStateForTests();
  consumePendingPersistenceEvents();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  clearPersistenceStateForTests();
});

describe("Phase 1A — Suite 1: Repository persistence safety & write/quota errors", () => {
  it("throws StoragePersistenceError on quota failure, keeps existing DB intact, returns LocalQueryBuilder error, and emits write_error", async () => {
    const initialDb = erpRepo.getDatabase();
    const initialRaw = window.localStorage.getItem(PRIMARY_STORAGE_KEY);
    expect(initialRaw).toBeTruthy();
    const initialClassCount = initialDb.tables.classes.length;

    const events: PersistenceEvent[] = [];
    const unsubscribe = subscribePersistenceEvents((evt) => events.push(evt));

    const quotaErr = Object.assign(new Error("QuotaExceededError"), {
      name: "QuotaExceededError",
      code: 22,
    });
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation((key: string) => {
      if (key === PRIMARY_STORAGE_KEY) {
        throw quotaErr;
      }
    });

    expect(() => {
      erpRepo.updateDatabase((db) => {
        db.tables.classes.push({
          id: "99999999-9999-4999-8999-999999999999",
          campus_id: CAMPUS_VARTHUR_ID,
          grade: "XI",
          section: "Z",
          subject: null,
          class_teacher_id: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        });
      });
    }).toThrowError(StoragePersistenceError);

    try {
      erpRepo.updateDatabase((db) => {
        db.tables.classes = [];
      });
    } catch (err) {
      expect(err).toBeInstanceOf(StoragePersistenceError);
      expect((err as StoragePersistenceError).code).toBe("QUOTA_EXCEEDED");
    }

    expect(getLastPersistenceError()?.code).toBe("QUOTA_EXCEEDED");
    expect(events.some((e) => e.type === "write_error")).toBe(true);

    // LocalQueryBuilder must surface error cleanly instead of crashing or lying
    const qRes = await erpRepo.from("classes").insert({
      id: "88888888-8888-4888-8888-888888888888",
      campus_id: CAMPUS_VARTHUR_ID,
      grade: "XII",
      section: "Z",
      subject: null,
      class_teacher_id: null,
    });
    expect(qRes.data).toBeNull();
    expect(qRes.error?.message).toMatch(/quota/i);

    setItemSpy.mockRestore();
    unsubscribe();

    // Persisted store must remain completely intact and uncorrupted
    expect(window.localStorage.getItem(PRIMARY_STORAGE_KEY)).toBe(initialRaw);
    expect(erpRepo.getDatabase().tables.classes.length).toBe(initialClassCount);
  });

  it("throws STORAGE_WRITE_FAILED on generic storage write exceptions", () => {
    erpRepo.getDatabase();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Disk I/O locked");
    });

    try {
      erpRepo.updateDatabase((db) => {
        db.organisation.motto = "Modified";
      });
      throw new Error("Expected StoragePersistenceError");
    } catch (err) {
      expect(err).toBeInstanceOf(StoragePersistenceError);
      expect((err as StoragePersistenceError).code).toBe("STORAGE_WRITE_FAILED");
    }
  });
});

describe("Phase 1A — Suite 2: Corrupt JSON recovery & backup behavior", () => {
  it("backs up corrupt primary storage payload to RECOVERY_BACKUP_KEY, emits corruption_recovered, and resets cleanly", () => {
    const corruptPayload = "{corrupt-primary-json:::";
    window.localStorage.setItem(PRIMARY_STORAGE_KEY, corruptPayload);

    const events: PersistenceEvent[] = [];
    const unsubscribe = subscribePersistenceEvents((evt) => events.push(evt));

    const db = erpRepo.getDatabase();
    unsubscribe();

    expect(db.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(db.tables.campuses.length).toBeGreaterThan(0);

    const backupRaw = window.localStorage.getItem(RECOVERY_BACKUP_KEY);
    expect(backupRaw).toBeTruthy();
    const parsedBackup = JSON.parse(backupRaw!) as { sourceKey: string; raw: string };
    expect(parsedBackup.sourceKey).toBe(PRIMARY_STORAGE_KEY);
    expect(parsedBackup.raw).toBe(corruptPayload);

    const recoveryEvt = events.find((e) => e.type === "corruption_recovered");
    expect(recoveryEvt).toBeDefined();
    expect(recoveryEvt?.backupKey).toBe(RECOVERY_BACKUP_KEY);
  });

  it("backs up corrupt legacy v1 storage payload to RECOVERY_BACKUP_KEY and emits corruption_recovered", () => {
    const corruptLegacy = "not-valid-legacy-json[";
    window.localStorage.setItem(LEGACY_V1_STORAGE_KEY, corruptLegacy);

    const events: PersistenceEvent[] = [];
    const unsubscribe = subscribePersistenceEvents((evt) => events.push(evt));

    const db = erpRepo.getDatabase();
    unsubscribe();

    expect(db.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const parsedBackup = JSON.parse(window.localStorage.getItem(RECOVERY_BACKUP_KEY)!) as {
      sourceKey: string;
      raw: string;
    };
    expect(parsedBackup.sourceKey).toBe(LEGACY_V1_STORAGE_KEY);
    expect(parsedBackup.raw).toBe(corruptLegacy);
    expect(events.some((e) => e.type === "corruption_recovered")).toBe(true);
  });

  it("re-throws StoragePersistenceError and emits write_error with recoveryResetFailed when reset write fails", () => {
    window.localStorage.setItem(PRIMARY_STORAGE_KEY, "{broken-json");

    const events: PersistenceEvent[] = [];
    const unsubscribe = subscribePersistenceEvents((evt) => events.push(evt));

    vi.spyOn(Storage.prototype, "setItem").mockImplementation((key: string) => {
      if (key === PRIMARY_STORAGE_KEY) {
        throw new Error("Simulated reset failure");
      }
    });

    expect(() => erpRepo.getDatabase()).toThrowError(StoragePersistenceError);
    unsubscribe();

    const failEvt = events.find((e) => e.type === "write_error" && e.recoveryResetFailed);
    expect(failEvt).toBeDefined();
    expect(getLastPersistenceError()).toBeInstanceOf(StoragePersistenceError);
  });
});

describe("Phase 1A — Suite 3: migrateDatabase preserves intentionally empty arrays", () => {
  it("preserves [] across seeded tables without re-injecting default rows", () => {
    const seed = createSeedDatabase();
    const raw = {
      ...seed,
      schemaVersion: 2,
      tables: {
        ...seed.tables,
        homework_items: [],
        students: [],
        notice_items: [],
        cafeteria_booklet_products: [],
      },
    };

    const migrated = migrateDatabase(raw);

    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.tables.homework_items).toEqual([]);
    expect(migrated.tables.students).toEqual([]);
    expect(migrated.tables.notice_items).toEqual([]);
    expect(migrated.tables.cafeteria_booklet_products).toEqual([]);
  });
});

describe("Phase 1A — Suite 4: migrateDatabase never resurrects deleted demo rows & backfills safely", () => {
  it("does not resurrect deleted demo rows in classes, students, cafeteria_booklet_products, homework_items, users, or user_roles", () => {
    const seed = createSeedDatabase();
    const raw = {
      schemaVersion: 3,
      seededAt: seed.seededAt,
      isDemoData: true,
      organisation: seed.organisation,
      users: seed.users.filter((u) => u.id !== USER_TEACHER_ID),
      tables: {
        ...seed.tables,
        classes: seed.tables.classes.filter((c) => c.id !== DEMO_CLASS_ID),
        students: seed.tables.students.filter((s) => s.id !== STUDENT_DEMO_ROW_ID),
        cafeteria_booklet_products: seed.tables.cafeteria_booklet_products.slice(1),
        homework_items: seed.tables.homework_items.slice(2),
        user_roles: seed.tables.user_roles.filter((r) => r.user_id !== USER_TEACHER_ID),
      },
    };

    const migrated = migrateDatabase(raw);

    expect(migrated.users.some((u) => u.id === USER_TEACHER_ID)).toBe(false);
    expect(migrated.tables.classes.some((c) => c.id === DEMO_CLASS_ID)).toBe(false);
    expect(migrated.tables.students.some((s) => s.id === STUDENT_DEMO_ROW_ID)).toBe(false);
    expect(migrated.tables.cafeteria_booklet_products.length).toBe(
      seed.tables.cafeteria_booklet_products.length - 1,
    );
    expect(migrated.tables.homework_items.length).toBe(seed.tables.homework_items.length - 2);
    expect(migrated.tables.user_roles.some((r) => r.user_id === USER_TEACHER_ID)).toBe(false);
  });

  it("backfills truly missing (undefined) tables and newly added PermissionKey entries on existing role_permissions", () => {
    const seed = createSeedDatabase();
    const partialTables = { ...seed.tables } as Record<string, unknown>;
    delete partialTables.timetables;

    const strippedRolePerms = seed.tables.role_permissions.map((rp) => {
      const copy = { ...rp, permissions: { ...rp.permissions } as Record<string, boolean> };
      if (rp.role === "campus_admin") {
        delete copy.permissions.manage_cafeteria_booklets;
      }
      return copy;
    });
    partialTables.role_permissions = strippedRolePerms;

    const migrated = migrateDatabase({
      ...seed,
      schemaVersion: 2,
      tables: partialTables,
    });

    // Missing table backfilled from seed
    expect(Array.isArray(migrated.tables.timetables)).toBe(true);
    expect(migrated.tables.timetables.length).toBe(seed.tables.timetables.length);

    // Every PermissionKey in PERMISSION_CATALOG backfilled onto existing roles
    const campusAdminPerm = migrated.tables.role_permissions.find((p) => p.role === "campus_admin");
    expect(campusAdminPerm).toBeDefined();
    for (const item of PERMISSION_CATALOG) {
      expect(typeof campusAdminPerm!.permissions[item.key]).toBe("boolean");
    }
    expect(campusAdminPerm!.permissions.manage_cafeteria_booklets).toBe(true);
  });
});

describe("Phase 1A — Suite 5: Branch scope escalation blocking & nav authorization", () => {
  it("BranchScopeProvider clamps single-branch users against 'all' or foreign branch escalation", () => {
    const db = erpRepo.getDatabase();
    const varthurBranch = db.tables.campuses.find((b) => b.id === CAMPUS_VARTHUR_ID)!;
    const twoBranches: Branch[] = db.tables.campuses.slice(0, 2);

    const mountScope = (props: {
      branches: Branch[];
      canSwitchAll: boolean;
      defaultBranchId?: string;
    }) => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      let capturedScope: ReturnType<typeof useBranchScope> | null = null;
      function Probe() {
        capturedScope = useBranchScope();
        return null;
      }
      act(() => {
        root.render(createElement(BranchScopeProvider, props, createElement(Probe)));
      });
      return {
        get: () => capturedScope!,
        cleanup: () => {
          act(() => {
            root.unmount();
          });
          host.remove();
        },
      };
    };

    // 1. Single-branch actor attempts to initialize with "all" and switch to Kadugodi
    const single = mountScope({
      branches: [varthurBranch],
      canSwitchAll: true,
      defaultBranchId: "all",
    });
    expect(single.get().canSwitchAll).toBe(false);
    expect(single.get().selectedBranchId).toBe(CAMPUS_VARTHUR_ID);

    act(() => {
      single.get().setSelectedBranchId("all");
    });
    expect(single.get().selectedBranchId).toBe(CAMPUS_VARTHUR_ID);

    act(() => {
      single.get().setSelectedBranchId(CAMPUS_KADUGODI_ID);
    });
    expect(single.get().selectedBranchId).toBe(CAMPUS_VARTHUR_ID);
    single.cleanup();

    // 2. Multi-branch actor with canSwitchAll=false cannot force "all"
    const restrictedMulti = mountScope({
      branches: twoBranches,
      canSwitchAll: false,
      defaultBranchId: "all",
    });
    expect(restrictedMulti.get().canSwitchAll).toBe(false);
    expect(restrictedMulti.get().selectedBranchId).toBe(twoBranches[0]!.id);
    restrictedMulti.cleanup();

    // 3. Multi-branch org-wide actor with canSwitchAll=true can use "all" and switch freely
    const orgMulti = mountScope({
      branches: twoBranches,
      canSwitchAll: true,
      defaultBranchId: "all",
    });
    expect(orgMulti.get().canSwitchAll).toBe(true);
    expect(orgMulti.get().selectedBranchId).toBe("all");

    act(() => {
      orgMulti.get().setSelectedBranchId(twoBranches[1]!.id);
    });
    expect(orgMulti.get().selectedBranchId).toBe(twoBranches[1]!.id);
    orgMulti.cleanup();
  });

  it("resolveBranchScope, getAccessibleBranches(null), and isNavItemAuthorized enforce boundaries", () => {
    // Unauthenticated user gets no accessible branches and empty branch scope
    expect(erpRepo.getAccessibleBranches(null)).toEqual([]);
    expect(resolveBranchScope(null, "all")).toEqual([]);
    expect(resolveBranchScope(null, CAMPUS_VARTHUR_ID)).toEqual([]);

    // Single-branch Varthur campus admin requesting "all" or Kadugodi is clamped/denied
    expect(resolveBranchScope(USER_ADMIN_ID, "all")).toEqual([CAMPUS_VARTHUR_ID]);
    expect(resolveBranchScope(USER_ADMIN_ID, CAMPUS_KADUGODI_ID)).toEqual([]);
    expect(resolveBranchScope(USER_ADMIN_ID, CAMPUS_VARTHUR_ID)).toEqual([CAMPUS_VARTHUR_ID]);

    // Super admin / CEO gets null (all branches) when "all" is requested
    expect(resolveBranchScope(USER_SUPERADMIN_ID, "all")).toBeNull();
    expect(resolveBranchScope(USER_CEO_ID, CAMPUS_KADUGODI_ID)).toEqual([CAMPUS_KADUGODI_ID]);

    // Nav authorization rejects empty roles even for items without permission gates, and rejects protected items
    const openItem = { to: "/teacher-portal", label: "Dashboard" } as NavItem;
    const permItem = {
      to: "/staff-portal/fee-setup",
      label: "Fees",
      permission: "manage_fees",
    } as NavItem;
    expect(isNavItemAuthorized(openItem, [])).toBe(false);
    expect(isNavItemAuthorized(openItem, ["teacher"])).toBe(true);
    expect(isNavItemAuthorized(permItem, ["teacher"])).toBe(false);
    expect(isNavItemAuthorized(permItem, ["campus_admin"])).toBe(true);
  });
});

describe("Phase 1A — Suite 6: Cross-branch & wrong-role rejection across domain APIs", () => {
  it("rejects cross-branch and unauthorized mutations in staff-teacher-api, notice-api, hr-api, ceo-api, and security-api", async () => {
    // staff-teacher-api: Varthur campus admin gets zero rows for Kadugodi staff directory & throws on cross-branch mutation
    expect(
      getStaffDirectory(CAMPUS_KADUGODI_ID, { userId: USER_ADMIN_ID, roles: ["campus_admin"] }),
    ).toEqual([]);
    expect(() =>
      saveDiaryEntry(
        {
          branch_id: CAMPUS_KADUGODI_ID,
          class_id: CLASS_KADUGODI_X_A_ID,
          student_id: null,
          teacher_id: USER_ADMIN_ID,
          teacher_name: "Varthur Admin",
          date: "2026-04-01",
          category: "note",
          subject: "General",
          title: "Cross-branch write",
          content: "Should fail",
        },
        { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      ),
    ).toThrow(/forbidden|cross-branch/i);

    // notice-api: Teacher (no publish_school_notices) cannot publish school-wide or SMS notices
    expect(() =>
      saveExtendedNotice({
        campus_id: CAMPUS_VARTHUR_ID,
        title: "Unauthorized School Blast",
        body: "Test",
        details_html: "<p>Test</p>",
        notice_type: "normal",
        status: "published",
        scope: "school",
        class_ids: [],
        student_ids: [],
        recipient_groups: [],
        recipient_labels: [],
        unique_recipient_count: 0,
        attachments: [],
        author_name: "Demo Teacher",
        author_role: "teacher",
        actor: { userId: USER_TEACHER_ID, roles: ["teacher"] },
      }),
    ).toThrow(/publish_school_notices/i);

    expect(() =>
      saveExtendedNotice({
        campus_id: CAMPUS_VARTHUR_ID,
        title: "Unauthorized SMS",
        body: "SMS text",
        details_html: "<p>SMS</p>",
        notice_type: "sms",
        status: "published",
        scope: "class",
        class_ids: [DEMO_CLASS_ID],
        student_ids: [],
        recipient_groups: [],
        recipient_labels: [],
        unique_recipient_count: 1,
        attachments: [],
        author_name: "Demo Teacher",
        author_role: "teacher",
        actor: { userId: USER_TEACHER_ID, roles: ["teacher"] },
      }),
    ).toThrow(/publish_school_notices/i);

    // notice-api: Varthur campus admin cannot create notice targeting Kadugodi or withdraw foreign notice
    expect(() =>
      saveExtendedNotice({
        campus_id: CAMPUS_KADUGODI_ID,
        title: "Cross Branch Notice",
        body: "Body",
        details_html: "<p>Body</p>",
        notice_type: "normal",
        status: "published",
        scope: "class",
        class_ids: [CLASS_KADUGODI_X_A_ID],
        student_ids: [],
        recipient_groups: [],
        recipient_labels: [],
        unique_recipient_count: 1,
        attachments: [],
        author_name: "Campus Admin",
        author_role: "campus_admin",
        actor: { userId: USER_ADMIN_ID, roles: ["campus_admin"] },
      }),
    ).toThrow(/cross-branch/i);

    const kadNotice = saveExtendedNotice({
      campus_id: CAMPUS_KADUGODI_ID,
      title: "Kadugodi Notice",
      body: "Valid",
      details_html: "<p>Valid</p>",
      notice_type: "normal",
      status: "published",
      scope: "class",
      class_ids: [CLASS_KADUGODI_X_A_ID],
      student_ids: [],
      recipient_groups: [],
      recipient_labels: [],
      unique_recipient_count: 1,
      attachments: [],
      author_name: "Super Admin",
      author_role: "system_admin",
      actor: { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] },
    });
    expect(() =>
      withdrawNotice(kadNotice.id, "Varthur Admin", {
        userId: USER_ADMIN_ID,
        roles: ["campus_admin"],
      }),
    ).toThrow(/cross-branch/i);

    // hr-api: Teacher rejected; Varthur HR admin cannot create employee in Kadugodi or org-wide department
    await expect(listHrDirectory({ userId: USER_TEACHER_ID, roles: ["teacher"] })).rejects.toThrow(
      /forbidden/i,
    );

    await expect(
      saveHrEmployee({
        actor: { userId: USER_HR_BRANCH_ID, roles: ["hr_admin"] },
        branch_id: CAMPUS_KADUGODI_ID,
        department_id: "d0000000-0000-4000-8000-000000000001",
        designation_id: "e0000000-0000-4000-8000-000000000003",
        employee_no: "EMP-X1",
        full_name: "Cross Branch Hire",
        email: "cross@demo.in",
        phone: "9999999999",
        employment_type: "full_time",
        status: "active",
        joining_date: "2026-04-01",
        reporting_manager: "Principal",
        qualification: "M.Sc",
        monthly_ctc_inr: 50000,
        leave_balance_days: 12,
      }),
    ).rejects.toThrow(/cross-branch/i);

    await expect(
      createDepartment(
        {
          name: "Global Dept",
          code: "GLB",
          head_name: "Lead",
          category: "academic",
          budget_headcount: 5,
          branch_id: null,
        },
        { userId: USER_HR_BRANCH_ID, roles: ["hr_admin"] },
      ),
    ).rejects.toThrow(/organization-wide/i);

    // Org-wide HR admin succeeds on Kadugodi
    const orgHrDir = await listHrDirectory({ userId: USER_HR_ORG_ID, roles: ["hr_admin"] });
    expect(orgHrDir.branches.length).toBeGreaterThan(1);

    // ceo-api: Campus admin / teacher rejected; CEO allowed
    await expect(
      getCeoConsolidatedData("all", { userId: USER_ADMIN_ID, roles: ["campus_admin"] }),
    ).rejects.toThrow(/forbidden/i);
    await expect(
      acknowledgeOperationalAlert("non-existent-id", {
        userId: USER_TEACHER_ID,
        roles: ["teacher"],
      }),
    ).rejects.toThrow(/forbidden/i);

    // security-api: Teacher rejected; Varthur Security Staff rejected on Bannerghatta branch
    await expect(
      getSecurityDashboardData({ userId: USER_TEACHER_ID, roles: ["teacher"] }),
    ).rejects.toThrow(/forbidden/i);
    await expect(
      logVisitorEntry(
        {
          branch_id: CAMPUS_BANNERGHATTA_ID,
          visitor_name: "Intruder",
          purpose: "Test",
          meeting_with: "Principal",
          phone: "9000000000",
          badge_no: "V-999",
        },
        { userId: USER_SECURITY_ID, roles: ["security_staff"] },
      ),
    ).rejects.toThrow(/cross-branch/i);
  });

  it("enforces actor & branch boundaries in staff-admin.functions, master-data.functions, and school-api", async () => {
    // Sign in as Varthur campus admin
    await erpRepo.signInWithPassword("admin.varthur@demo.chrysalisconnect.in", "Admin@123");

    // Cross-branch class list rejected for single-branch campus admin
    await expect(listCampusClasses({ data: { campusId: CAMPUS_KADUGODI_ID } })).rejects.toThrow(
      /forbidden|cross-branch/i,
    );

    // Campus admin cannot delete system_admin or ceo or self
    await expect(
      deleteCampusUser({ data: { campusId: CAMPUS_VARTHUR_ID, userId: USER_SUPERADMIN_ID } }),
    ).rejects.toThrow(/system admin/i);
    await expect(
      deleteCampusUser({ data: { campusId: CAMPUS_VARTHUR_ID, userId: USER_CEO_ID } }),
    ).rejects.toThrow(/system admin/i);
    await expect(
      deleteCampusUser({ data: { campusId: CAMPUS_VARTHUR_ID, userId: USER_ADMIN_ID } }),
    ).rejects.toThrow(/currently signed-in/i);

    // Master data cross-branch import rejected
    await expect(
      importStudentMasterData({
        data: {
          campusId: CAMPUS_KADUGODI_ID,
          rows: [{ rowNumber: 1, full_name: "Test Student", grade: "X", section: "A" }],
        },
      }),
    ).rejects.toThrow(/own campus|forbidden/i);

    // Non-admin teacher rejected from master data import
    await erpRepo.signInWithPassword("teacher.varthur@demo.chrysalisconnect.in", "Teacher@123");
    await expect(
      importStudentMasterData({
        data: {
          campusId: CAMPUS_VARTHUR_ID,
          rows: [{ rowNumber: 1, full_name: "Test Student", grade: "X", section: "C" }],
        },
      }),
    ).rejects.toThrow(/admin role|forbidden/i);

    // school-api: cross-branch timetable publish & unauthorized student homework mutation & PUPA save
    await expect(
      publishTimetable(
        { classId: CLASS_KADUGODI_X_A_ID, slots: [], editorName: "Teacher" },
        { userId: USER_TEACHER_ID, roles: ["teacher"] },
      ),
    ).rejects.toThrow(/cross-branch|forbidden/i);

    await expect(
      saveNotice(
        {
          campus_id: CAMPUS_VARTHUR_ID,
          title: "School Notice",
          scope: "school",
          body: "Hello",
        },
        { userId: USER_TEACHER_ID, roles: ["teacher"] },
      ),
    ).rejects.toThrow(/publish_school_notices/i);

    await expect(
      savePupa(
        { student_id: STUDENT_DEMO_ROW_ID, term: "Term 1", status: "draft" },
        { userId: USER_STUDENT_ID, roles: ["student"] },
      ),
    ).rejects.toThrow(/forbidden/i);

    // Student 2 trying to submit Student 1's homework status must be blocked
    await expect(
      setHomeworkStatus(
        {
          homework_id: "50000000-0000-4000-8000-000000000001",
          student_id: STUDENT_DEMO_ROW_ID,
          status: "submitted",
        },
        { userId: USER_STUDENT_2_ID, roles: ["student"] },
      ),
    ).rejects.toThrow(/another student|forbidden/i);
  });
});

describe("Phase 1A — Suite 7: Route guard evaluation decisions", () => {
  it("returns deterministic redirect decisions for unauthenticated, unauthorized role, missing permission, multi-permission OR, and valid access", () => {
    expect(
      evaluateRouteAccess({
        userId: null,
        roles: [],
        allowedRoles: ["campus_admin"],
        unauthenticatedRedirectTo: "/staff",
      }),
    ).toEqual({
      allowed: false,
      reason: "unauthenticated",
      redirectTo: "/staff",
    });

    expect(
      evaluateRouteAccess({
        userId: USER_TEACHER_ID,
        roles: ["teacher"],
        allowedRoles: ["campus_admin", "system_admin"],
        unauthenticatedRedirectTo: "/staff",
      }),
    ).toEqual({
      allowed: false,
      reason: "unauthorized_role",
      redirectTo: "/staff",
    });

    expect(
      evaluateRouteAccess({
        userId: USER_TEACHER_ID,
        roles: ["teacher"],
        allowedRoles: ["teacher", "system_admin"],
        requiredPermission: "manage_fees",
        unauthenticatedRedirectTo: "/teacher",
        unauthorizedPermissionRedirectTo: "/teacher-portal",
      }),
    ).toEqual({
      allowed: false,
      reason: "missing_permission",
      redirectTo: "/teacher-portal",
    });

    // Multi-permission OR allows if at least one permission is satisfied
    expect(
      evaluateRouteAccess({
        userId: USER_TEACHER_ID,
        roles: ["teacher"],
        allowedRoles: ["teacher", "system_admin"],
        requiredPermission: ["manage_fees", "view_academic_reports"],
        unauthenticatedRedirectTo: "/teacher",
        unauthorizedPermissionRedirectTo: "/teacher-portal",
      }),
    ).toEqual({ allowed: true });

    expect(
      evaluateRouteAccess({
        userId: USER_ADMIN_ID,
        roles: ["campus_admin"],
        allowedRoles: ["campus_admin", "system_admin"],
        requiredPermission: "manage_fees",
        unauthenticatedRedirectTo: "/staff",
        unauthorizedPermissionRedirectTo: "/staff-portal",
      }),
    ).toEqual({ allowed: true });
  });
});

describe("Phase 1A — Suite 8: Attendance marking cross-branch & assignment enforcement", () => {
  it("blocks foreign-branch class even when role holds mark_any_class_attendance, and enforces teacher class assignment", () => {
    // Varthur campus_admin has mark_any_class_attendance, yet Kadugodi class MUST be denied
    const crossBranch = canUserMarkClassAttendance({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      classId: CLASS_KADUGODI_X_A_ID,
    });
    expect(crossBranch.allowed).toBe(false);
    expect(crossBranch.reason).toMatch(/branch/i);

    // Varthur campus_admin allowed on same-branch class
    const sameBranchAdmin = canUserMarkClassAttendance({
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
      classId: DEMO_CLASS_ID,
    });
    expect(sameBranchAdmin.allowed).toBe(true);

    // Panel teacher assigned to Class IX-B / Demo check: verify unassigned class is rejected
    const db = erpRepo.getDatabase();
    const unassignedVarthurClass = db.tables.classes.find(
      (c) =>
        c.campus_id === CAMPUS_VARTHUR_ID &&
        c.class_teacher_id !== USER_PANEL_TEACHER_ID &&
        !db.tables.teacher_assignments.some(
          (ta) => ta.teacher_id === USER_PANEL_TEACHER_ID && ta.class_id === c.id,
        ),
    );
    expect(unassignedVarthurClass).toBeDefined();

    const unassignedCheck = canUserMarkClassAttendance({
      userId: USER_PANEL_TEACHER_ID,
      roles: ["teacher"],
      classId: unassignedVarthurClass!.id,
    });
    expect(unassignedCheck.allowed).toBe(false);
    expect(unassignedCheck.reason).toMatch(/not assigned/i);
  });
});

describe("Phase 1A — Suite 9: HTML sanitizer strips XSS vectors and unsafe URLs", () => {
  it("strips script, event handlers, iframe, svg, math, javascript:, data:text/html, data:image/svg+xml, and CSS expression()", () => {
    const dirty = [
      `<p>Safe intro</p>`,
      `<script>alert('xss')</script>`,
      `<img src="https://example.com/a.png" onerror="alert(1)" onload="steal()" />`,
      `<a href="javascript:alert(2)" onclick="hack()">Click</a>`,
      `<a href="data:text/html,<script>alert(3)</script>">Bad Data Link</a>`,
      `<img src="data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=" />`,
      `<iframe src="https://evil.example"></iframe>`,
      `<svg><script>alert(4)</script></svg>`,
      `<math><mi>x</mi></math>`,
      `<span style="width: expression(alert(5)); background: url(javascript:alert(6)); color: red">Styled</span>`,
    ].join("");

    const clean = sanitizeRichTextHtml(dirty);

    expect(clean).toContain("<p>Safe intro</p>");
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/onerror/i);
    expect(clean).not.toMatch(/onload/i);
    expect(clean).not.toMatch(/onclick/i);
    expect(clean).not.toMatch(/javascript:/i);
    expect(clean).not.toMatch(/data:text\/html/i);
    expect(clean).not.toMatch(/data:image\/svg\+xml/i);
    expect(clean).not.toMatch(/<iframe/i);
    expect(clean).not.toMatch(/<svg/i);
    expect(clean).not.toMatch(/<math/i);
    expect(clean).not.toMatch(/expression\(/i);

    expect(sanitizeSafeUrl("javascript:alert(1)", "link")).toBeNull();
    expect(sanitizeSafeUrl("vbscript:msgbox(1)", "link")).toBeNull();
    expect(sanitizeSafeUrl("data:text/html,<b>hi</b>", "link")).toBeNull();
    expect(sanitizeSafeUrl("data:image/svg+xml,<svg/>", "image")).toBeNull();
  });
});

describe("Phase 1A — Suite 10: HTML sanitizer preserves benign formatting & safe text extraction", () => {
  it("preserves safe formatting tags, safe external links, safe raster images, and extracts plain text cleanly", () => {
    const safeHtml =
      `<p>Hello <b>Parents</b> &amp; <strong>Students</strong></p>` +
      `<ul><li>Uniform check</li><li>Bring lab coat</li></ul>` +
      `<p><a href="https://chrysalishigh.com/circular">Read circular</a></p>` +
      `<p><img src="https://chrysalishigh.com/banner.png" alt="Banner" /></p>` +
      `<p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" alt="Pixel" /></p>`;

    const sanitized = sanitizeRichTextHtml(safeHtml);

    expect(sanitized).toContain("<p>Hello <b>Parents</b>");
    expect(sanitized).toContain("<strong>Students</strong>");
    expect(sanitized).toContain("<ul><li>Uniform check</li><li>Bring lab coat</li></ul>");
    expect(sanitized).toContain('href="https://chrysalishigh.com/circular"');
    expect(sanitized).toContain('target="_blank"');
    expect(sanitized).toContain('rel="noopener noreferrer"');
    expect(sanitized).toContain('src="https://chrysalishigh.com/banner.png"');
    expect(sanitized).toContain("data:image/png;base64,");

    const extracted = stripHtmlSafe("<p>Line 1<script>bad()</script> <strong>Line 2</strong></p>");
    expect(extracted).toBe("Line 1 Line 2");
    expect(escapeHtml(`<a href="x">A & B</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;A &amp; B&lt;/a&gt;",
    );
  });
});
