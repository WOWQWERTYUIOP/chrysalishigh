import { erpRepo } from "@/lib/storage/repository";
import { fileVault } from "@/lib/storage/file-vault";
import { makeUuid } from "@/lib/storage/seed";
import { hasRolePermission } from "@/lib/permissions";
import { hashDevPasswordSync } from "@/lib/platform/password-hash";
import {
  normalizeAttendanceStatus,
  type AttendanceStatusNormalized,
} from "@/lib/attendance-reconciliation";
import { getStudentFinancialAccount, type StudentFinancialAccount } from "@/lib/finance-api";
import { getStudentPortalExamView, type StudentPortalExamView } from "@/lib/exam-api";
import { listPublishedReportCardsForStudent } from "@/lib/report-card-api";
import { listAuthorizedSchoolDocuments } from "@/lib/school-documents-api";
import {
  listNotificationsForUser,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/staff-teacher-api";
import { normalizeRouteCode } from "@/lib/transport-api";
import type {
  AppRole,
  Branch,
  CalendarEvent,
  ClassRow,
  HrEmployee,
  NotificationCategory,
  ParentChildLink,
  ParentChildPermissions,
  ParentGuardianRecord,
  ParentGuardianRelation,
  ParentLeaveRequest,
  ParentLeaveStatus,
  ParentLeaveType,
  ParentMessageCategory,
  ParentMessageEntry,
  ParentMessageThread,
  ParentMessageThreadStatus,
  PermissionKey,
  PortalNotification,
  ReportCardRecord,
  SchoolDocumentCategory,
  SchoolDocumentRecord,
  StoredAttachmentMeta,
  StudentRow,
  TransportIncident,
  TransportRoute,
  TransportRouteChangeRequest,
  TransportServiceMode,
  TransportStop,
  TransportStudentAllocation,
  TransportTrip,
  TransportVehicle,
} from "@/lib/storage/types";

export const parentQk = {
  all: ["parent"] as const,
  context: (userId?: string | null) => ["parent", "context", userId ?? "anon"] as const,
  overview: (userId?: string | null) => ["parent", "overview", userId ?? "anon"] as const,
  attendance: (userId?: string | null, studentId?: string | null) =>
    ["parent", "attendance", userId ?? "anon", studentId ?? "none"] as const,
  academics: (userId?: string | null, studentId?: string | null) =>
    ["parent", "academics", userId ?? "anon", studentId ?? "none"] as const,
  finance: (userId?: string | null, studentId?: string | null) =>
    ["parent", "finance", userId ?? "anon", studentId ?? "none"] as const,
  transport: (userId?: string | null, studentId?: string | null) =>
    ["parent", "transport", userId ?? "anon", studentId ?? "none"] as const,
  threads: (userId?: string | null, studentId?: string | null) =>
    ["parent", "threads", userId ?? "anon", studentId ?? "all"] as const,
  notifications: (userId?: string | null, category?: string) =>
    ["parent", "notifications", userId ?? "anon", category ?? "all"] as const,
  documents: (userId?: string | null, studentId?: string | null, category?: string, q?: string) =>
    [
      "parent",
      "documents",
      userId ?? "anon",
      studentId ?? "all",
      category ?? "all",
      q ?? "",
    ] as const,
  staffDirectory: (branchId?: string | null) =>
    ["parent", "staff-directory", branchId ?? "all"] as const,
  staffLeaveQueue: (branchId?: string | null, status?: string) =>
    ["parent", "staff-leave-queue", branchId ?? "all", status ?? "all"] as const,
  staffThreads: (branchId?: string | null, status?: string) =>
    ["parent", "staff-threads", branchId ?? "all", status ?? "all"] as const,
};

export const DEFAULT_PARENT_CHILD_PERMISSIONS: ParentChildPermissions = {
  view_attendance: true,
  submit_leave: true,
  view_homework: true,
  view_academics: true,
  view_report_cards: true,
  view_fees: true,
  view_transport: true,
  message_school: true,
  view_documents: true,
};

export const PARENT_CHILD_PERMISSION_LABELS: Array<{
  key: keyof ParentChildPermissions;
  label: string;
  description: string;
}> = [
  {
    key: "view_attendance",
    label: "View Attendance",
    description: "View daily attendance summary and calendar records.",
  },
  {
    key: "submit_leave",
    label: "Submit Leave",
    description: "Submit and cancel leave applications for this child.",
  },
  {
    key: "view_homework",
    label: "View Homework",
    description: "View published homework, schedules, and attachments.",
  },
  {
    key: "view_academics",
    label: "View Exams & Academics",
    description: "View exam timetables, published scores, and CCE.",
  },
  {
    key: "view_report_cards",
    label: "View Report Cards",
    description: "Preview and download confidential published PDF report cards.",
  },
  {
    key: "view_fees",
    label: "View Fees & Receipts",
    description: "View fee obligations, balances, ledger, and payment receipts.",
  },
  {
    key: "view_transport",
    label: "View Transport",
    description: "View bus route, pickup/drop stops, crew, trips, and request route changes.",
  },
  {
    key: "message_school",
    label: "Message School",
    description: "Message class teachers, transport desk, and campus office.",
  },
  {
    key: "view_documents",
    label: "View School Documents",
    description: "Preview and download school circulars and portion PDFs.",
  },
];

export interface ParentActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

export interface EnrichedParentChildLink {
  link: ParentChildLink;
  student: StudentRow;
  classRow: ClassRow | null;
  campus: Branch | null;
  classLabel: string;
  classTeacherName: string;
  coGuardians: Array<{
    guardian: ParentGuardianRecord;
    link: ParentChildLink;
  }>;
}

export interface ParentGuardianContextResult {
  userId: string;
  roles: AppRole[];
  guardian: ParentGuardianRecord | null;
  children: EnrichedParentChildLink[];
  allLinksForGuardian: ParentChildLink[];
}

function getActorUserAndRoles(actor?: ParentActorContext): {
  userId: string;
  roles: AppRole[];
  actorName: string;
} {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for Parent Portal operations.");
  }
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  const db = erpRepo.getDatabase();
  const profile = db.tables.profiles.find((p) => p.id === userId);
  const guardian = (db.tables.parent_guardians ?? []).find((g) => g.user_id === userId);
  const user = db.users.find((u) => u.id === userId);
  const actorName =
    guardian?.full_name ||
    profile?.full_name ||
    (typeof user?.user_metadata?.full_name === "string" ? user.user_metadata.full_name : null) ||
    user?.email ||
    "User";
  return { userId, roles, actorName };
}

function resolveTeacherName(
  classTeacherId: string | null | undefined,
  db: ReturnType<typeof erpRepo.getDatabase>,
): string {
  if (!classTeacherId) return "Class Teacher Assigned by Campus";
  const staff = db.tables.staff_members.find(
    (s) => s.user_id === classTeacherId || s.id === classTeacherId,
  );
  if (staff?.full_name) return staff.full_name;
  const prof = db.tables.profiles.find((p) => p.id === classTeacherId);
  return prof?.full_name ?? "Class Teacher";
}

function enumerateIsoDatesInclusive(fromIso: string, toIso: string): string[] {
  const start = new Date(`${fromIso.slice(0, 10)}T12:00:00Z`);
  const end = new Date(`${toIso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return [];
  }
  const dates: string[] = [];
  const cur = new Date(start);
  let guard = 0;
  while (cur <= end && guard < 60) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return dates;
}

function nextSequentialCode(prefix: string, existingCodes: string[]): string {
  const year = new Date().getFullYear();
  const maxSeq = existingCodes.reduce((max, code) => {
    const m = /-(\d+)$/.exec(code ?? "");
    const n = m ? Number(m[1]) : 0;
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `${prefix}-${year}-${String(maxSeq + 1).padStart(4, "0")}`;
}

export function subscribeParentPortalUpdates(callback: () => void): () => void {
  return erpRepo.subscribeDatabase(callback);
}

/* ---------------- Guardian & Active Child Context Resolution ---------------- */

export function getActiveParentGuardianContext(
  actor?: ParentActorContext,
): ParentGuardianContextResult {
  const { userId, roles } = getActorUserAndRoles(actor);
  if (!roles.includes("parent") && !roles.includes("system_admin")) {
    throw new Error("Forbidden: Parent Portal account required.");
  }
  if (!hasRolePermission(roles, "parent_portal_access") && !roles.includes("system_admin")) {
    throw new Error("Forbidden: Parent Portal access permission disabled for your role.");
  }

  const db = erpRepo.getDatabase();
  const guardian = (db.tables.parent_guardians ?? []).find((g) => g.user_id === userId) ?? null;

  if (!guardian || guardian.status !== "active") {
    return {
      userId,
      roles,
      guardian,
      children: [],
      allLinksForGuardian: [],
    };
  }

  const allLinksForGuardian = (db.tables.parent_child_links ?? []).filter(
    (l) => l.parent_id === guardian.id,
  );
  const activeLinks = allLinksForGuardian.filter((l) => l.status === "active");

  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const campusMap = new Map(db.tables.campuses.map((b) => [b.id, b]));
  const studentMap = new Map(db.tables.students.map((s) => [s.id, s]));
  const guardianMap = new Map((db.tables.parent_guardians ?? []).map((g) => [g.id, g]));

  const children: EnrichedParentChildLink[] = [];
  for (const link of activeLinks) {
    const student = studentMap.get(link.student_id);
    if (!student) continue;
    const classRow = classMap.get(student.class_id) ?? null;
    const branchId = student.campus_id || classRow?.campus_id || "";
    const campus = branchId ? (campusMap.get(branchId) ?? null) : null;
    const classLabel = classRow
      ? classRow.grade === "Demo class"
        ? `Demo class-${classRow.section}`
        : `Grade ${classRow.grade}-${classRow.section}`
      : "Unassigned Class";
    const classTeacherName = resolveTeacherName(classRow?.class_teacher_id, db);
    const coGuardians = (db.tables.parent_child_links ?? [])
      .filter((l) => l.student_id === student.id && l.status === "active")
      .map((l) => ({
        guardian: guardianMap.get(l.parent_id)!,
        link: l,
      }))
      .filter((x) => Boolean(x.guardian));

    children.push({
      link,
      student,
      classRow,
      campus,
      classLabel,
      classTeacherName,
      coGuardians,
    });
  }

  children.sort(
    (a, b) =>
      Number(b.link.is_primary_guardian) - Number(a.link.is_primary_guardian) ||
      a.student.full_name.localeCompare(b.student.full_name),
  );

  return {
    userId,
    roles,
    guardian,
    children,
    allLinksForGuardian,
  };
}

export function assertParentChildAccess(opts: {
  studentId: string;
  permission?: keyof ParentChildPermissions;
  actor?: ParentActorContext;
}): {
  userId: string;
  roles: AppRole[];
  actorName: string;
  guardian: ParentGuardianRecord;
  child: EnrichedParentChildLink;
} {
  const ctx = getActiveParentGuardianContext(opts.actor);
  if (!ctx.guardian || ctx.guardian.status !== "active") {
    throw new Error("Forbidden: No active guardian profile is linked to this account.");
  }
  const child = ctx.children.find((c) => c.student.id === opts.studentId);
  if (!child || child.link.status !== "active") {
    throw new Error("Forbidden: Student is not actively linked to your guardian account.");
  }
  if (opts.permission && !child.link.permissions?.[opts.permission]) {
    throw new Error(
      `Forbidden: '${opts.permission}' permission is disabled for ${child.student.full_name}.`,
    );
  }
  return {
    userId: ctx.userId,
    roles: ctx.roles,
    actorName: ctx.guardian.full_name,
    guardian: ctx.guardian,
    child,
  };
}

function assertStaffParentActor(opts: {
  permission: PermissionKey | PermissionKey[];
  branchId?: string | null;
  actor?: ParentActorContext;
}): { userId: string; roles: AppRole[]; actorName: string; teacherClassIds: Set<string> | null } {
  const { userId, roles, actorName } = getActorUserAndRoles(opts.actor);
  const perms = Array.isArray(opts.permission) ? opts.permission : [opts.permission];
  const allowed = roles.includes("system_admin") || perms.some((p) => hasRolePermission(roles, p));
  if (!allowed) {
    throw new Error(`Forbidden: requires ${perms.join(" or ")} permission.`);
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(userId) !== null) {
        throw new Error("Forbidden: organisation-wide scope required.");
      }
    } else if (!erpRepo.canAccessBranch(userId, opts.branchId)) {
      throw new Error("Forbidden: cross-campus access denied.");
    }
  }
  // If user is a Teacher without branch-wide admin roles or view_all_branch_classes, scope to assigned classes
  const hasBroadStaffScope =
    roles.includes("system_admin") ||
    roles.includes("campus_admin") ||
    roles.includes("transport_admin") ||
    hasRolePermission(roles, "staff_manage_parents");
  let teacherClassIds: Set<string> | null = null;
  if (!hasBroadStaffScope && roles.includes("teacher")) {
    const db = erpRepo.getDatabase();
    const set = new Set<string>();
    for (const cls of db.tables.classes) {
      if (cls.class_teacher_id === userId) set.add(cls.id);
    }
    for (const ta of db.tables.teacher_assignments ?? []) {
      if (ta.teacher_id === userId && ta.class_id) set.add(String(ta.class_id));
    }
    teacherClassIds = set;
  }
  return { userId, roles, actorName, teacherClassIds };
}

/* ---------------- Child Attendance Reconciliation Helper ---------------- */

export interface ChildAttendanceEntry {
  date: string;
  status: AttendanceStatusNormalized;
  remarks: string | null;
  source: "attendance_records" | "attendance_days";
}

function buildReconciledChildAttendance(
  student: StudentRow,
  db: ReturnType<typeof erpRepo.getDatabase>,
): {
  entries: ChildAttendanceEntry[];
  presentCount: number;
  lateCount: number;
  absentCount: number;
  excusedCount: number;
  totalMarked: number;
  attendancePct: number | null;
} {
  const byDate = new Map<string, ChildAttendanceEntry>();

  for (const d of db.tables.attendance_days ?? []) {
    if (d.student_id === student.id || (student.user_id && d.student_id === student.user_id)) {
      const date = String(d.date ?? "").slice(0, 10);
      if (!date) continue;
      byDate.set(date, {
        date,
        status: normalizeAttendanceStatus(d.status),
        remarks: d.remarks ? String(d.remarks) : null,
        source: "attendance_days",
      });
    }
  }

  // Authoritative attendance_records overrides attendance_days for the same date
  for (const r of db.tables.attendance_records ?? []) {
    if (r.student_id === student.id || (student.user_id && r.student_id === student.user_id)) {
      const date = String(r.date ?? "").slice(0, 10);
      if (!date) continue;
      byDate.set(date, {
        date,
        status: normalizeAttendanceStatus(r.status),
        remarks: r.remarks ? String(r.remarks) : null,
        source: "attendance_records",
      });
    }
  }

  const entries = Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  const presentCount = entries.filter((e) => e.status === "present").length;
  const lateCount = entries.filter((e) => e.status === "late").length;
  const absentCount = entries.filter((e) => e.status === "absent").length;
  const excusedCount = entries.filter((e) => e.status === "excused").length;
  const totalMarked = entries.length;
  const attendancePct =
    totalMarked > 0 ? Math.round(((presentCount + lateCount) / totalMarked) * 100) : null;

  return {
    entries,
    presentCount,
    lateCount,
    absentCount,
    excusedCount,
    totalMarked,
    attendancePct,
  };
}

/* ---------------- 1. Parent Overview Snapshot ---------------- */

export interface ParentChildOverviewCard {
  child: EnrichedParentChildLink;
  attendancePct: number | null;
  attendanceDaysLogged: number;
  pendingLeaveCount: number;
  publishedHomeworkCount: number;
  pendingHomeworkCount: number;
  publishedReportCardsCount: number;
  feeBalanceInr: number | null;
  overdueInstallmentsCount: number;
  transportSummary: string | null;
  unreadThreadCount: number;
}

export interface ParentOverviewSnapshot {
  guardian: ParentGuardianRecord | null;
  children: ParentChildOverviewCard[];
  totalUnreadNotifications: number;
  totalUnreadMessages: number;
  totalPendingLeaves: number;
  upcomingEvents: CalendarEvent[];
}

export function getParentOverviewSnapshot(actor?: ParentActorContext): ParentOverviewSnapshot {
  const ctx = getActiveParentGuardianContext(actor);
  const db = erpRepo.getDatabase();

  const allThreads = ctx.guardian
    ? (db.tables.parent_message_threads ?? []).filter((t) => t.parent_id === ctx.guardian!.id)
    : [];
  const allLeaves = ctx.guardian
    ? (db.tables.parent_leave_requests ?? []).filter((l) => l.parent_id === ctx.guardian!.id)
    : [];

  const childrenCards: ParentChildOverviewCard[] = ctx.children.map((child) => {
    const st = child.student;
    const perms = child.link.permissions;

    const att = perms.view_attendance
      ? buildReconciledChildAttendance(st, db)
      : { attendancePct: null, totalMarked: 0 };

    const pendingLeaveCount = allLeaves.filter(
      (l) => l.student_id === st.id && l.status === "pending",
    ).length;

    let publishedHomeworkCount = 0;
    let pendingHomeworkCount = 0;
    if (perms.view_homework) {
      const classHw = (db.tables.homework_items ?? []).filter(
        (h) => h.class_id === st.class_id && (h.status === "published" || !h.status),
      );
      const statuses = new Map(
        (db.tables.homework_status ?? [])
          .filter((hs) => hs.student_id === st.id || (st.user_id && hs.student_id === st.user_id))
          .map((hs) => [hs.homework_id, String(hs.status)]),
      );
      publishedHomeworkCount = classHw.length;
      pendingHomeworkCount = classHw.filter((h) => statuses.get(h.id) !== "completed").length;
    }

    const publishedReportCardsCount = perms.view_report_cards
      ? (db.tables.report_card_records ?? []).filter(
          (rc) => rc.student_id === st.id && rc.status === "published" && rc.parent_portal_ready,
        ).length
      : 0;

    let feeBalanceInr: number | null = null;
    let overdueInstallmentsCount = 0;
    if (perms.view_fees) {
      try {
        const fin = getStudentFinancialAccount(st.id, {
          actor: { userId: ctx.userId, roles: ["parent"] },
        });
        feeBalanceInr = fin.balanceInr;
        overdueInstallmentsCount = fin.overdueInstallmentsCount;
      } catch {
        feeBalanceInr = null;
      }
    }

    let transportSummary: string | null = null;
    if (perms.view_transport) {
      const alloc = (db.tables.transport_student_allocations ?? []).find(
        (a) => a.student_id === st.id && a.status === "active",
      );
      if (alloc) {
        transportSummary = `${alloc.route_code} · ${alloc.transport_mode}`;
      } else if (st.transport_route) {
        transportSummary = `${st.transport_route}${st.transport_mode ? ` · ${st.transport_mode}` : ""}`;
      }
    }

    const unreadThreadCount = perms.message_school
      ? allThreads.filter((t) => t.student_id === st.id && t.unread_by_parent).length
      : 0;

    return {
      child,
      attendancePct: att.attendancePct,
      attendanceDaysLogged: att.totalMarked,
      pendingLeaveCount,
      publishedHomeworkCount,
      pendingHomeworkCount,
      publishedReportCardsCount,
      feeBalanceInr,
      overdueInstallmentsCount,
      transportSummary,
      unreadThreadCount,
    };
  });

  const notifSummary = listParentNotifications(ctx.userId, "all", actor);
  const childBranches = new Set(
    ctx.children.map((c) => c.student.campus_id || c.classRow?.campus_id).filter(Boolean),
  );
  const today = new Date().toISOString().slice(0, 10);
  const upcomingEvents = (db.tables.calendar_events ?? [])
    .filter(
      (ev) =>
        ev.status !== "draft" &&
        ev.end_date >= today &&
        (ev.branch_id === null || childBranches.has(ev.branch_id)),
    )
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .slice(0, 6);

  return {
    guardian: ctx.guardian,
    children: childrenCards,
    totalUnreadNotifications: notifSummary.unreadCount,
    totalUnreadMessages: childrenCards.reduce((sum, c) => sum + c.unreadThreadCount, 0),
    totalPendingLeaves: childrenCards.reduce((sum, c) => sum + c.pendingLeaveCount, 0),
    upcomingEvents,
  };
}

/* ---------------- 2. Attendance & Leave Requests ---------------- */

export interface ParentChildAttendanceSnapshot {
  child: EnrichedParentChildLink;
  canViewAttendance: boolean;
  canSubmitLeave: boolean;
  summary: ReturnType<typeof buildReconciledChildAttendance> | null;
  leaveRequests: ParentLeaveRequest[];
}

export function getParentChildAttendanceAndLeave(
  studentId: string,
  actor?: ParentActorContext,
): ParentChildAttendanceSnapshot {
  const { guardian, child } = assertParentChildAccess({
    studentId,
    actor,
  });
  const perms = child.link.permissions;
  if (!perms.view_attendance && !perms.submit_leave) {
    throw new Error(
      `Forbidden: neither view_attendance nor submit_leave is enabled for ${child.student.full_name}.`,
    );
  }
  const db = erpRepo.getDatabase();
  const summary = perms.view_attendance ? buildReconciledChildAttendance(child.student, db) : null;
  const leaveRequests = (db.tables.parent_leave_requests ?? [])
    .filter((lr) => lr.student_id === studentId && lr.parent_id === guardian.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    child,
    canViewAttendance: perms.view_attendance,
    canSubmitLeave: perms.submit_leave,
    summary,
    leaveRequests,
  };
}

export async function submitParentLeaveRequest(
  input: {
    studentId: string;
    leaveType: ParentLeaveType;
    fromDate: string;
    toDate: string;
    reason: string;
    attachmentFile?: File | null;
  },
  actor?: ParentActorContext,
): Promise<ParentLeaveRequest> {
  const { userId, roles, guardian, child } = assertParentChildAccess({
    studentId: input.studentId,
    permission: "submit_leave",
    actor,
  });
  if (!hasRolePermission(roles, "parent_submit_leave") && !roles.includes("system_admin")) {
    throw new Error("Forbidden: role does not have leave submission permission.");
  }
  const fromDate = input.fromDate.trim().slice(0, 10);
  const toDate = (input.toDate || input.fromDate).trim().slice(0, 10);
  if (!fromDate || !toDate || toDate < fromDate) {
    throw new Error(
      "Please select a valid leave date range (End date must be on or after start date).",
    );
  }
  const dates = enumerateIsoDatesInclusive(fromDate, toDate);
  if (dates.length === 0) {
    throw new Error("Unable to compute leave days from the selected date range.");
  }
  const reason = input.reason.trim();
  if (reason.length < 4) {
    throw new Error("Please provide a short reason for the leave request.");
  }

  let attachment: StoredAttachmentMeta | null = null;
  if (input.attachmentFile) {
    attachment = await fileVault.saveFile(input.attachmentFile, "parent-leave");
  }

  const dbSnap = erpRepo.getDatabase();
  const branchId =
    child.student.campus_id || child.classRow?.campus_id || guardian.preferred_campus_id || "";
  const requestCode = nextSequentialCode(
    "PLV",
    (dbSnap.tables.parent_leave_requests ?? []).map((r) => r.request_code),
  );
  const now = new Date().toISOString();

  const record: ParentLeaveRequest = {
    id: `plv-${makeUuid().slice(0, 8)}`,
    request_code: requestCode,
    student_id: child.student.id,
    parent_id: guardian.id,
    parent_user_id: userId,
    parent_name: guardian.full_name,
    branch_id: branchId,
    class_id: child.student.class_id,
    leave_type: input.leaveType,
    from_date: fromDate,
    to_date: toDate,
    days_count: dates.length,
    reason,
    attachment,
    status: "pending",
    reviewed_by_user_id: null,
    reviewed_by_name: null,
    reviewed_at: null,
    review_note: null,
    synced_to_attendance: false,
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.parent_leave_requests ??= []).unshift(record);
    (db.tables.notifications ??= []).unshift({
      id: makeUuid(),
      branch_id: branchId || null,
      user_id: child.classRow?.class_teacher_id ?? null,
      target_roles: child.classRow?.class_teacher_id
        ? ["teacher", "campus_admin"]
        : ["campus_admin", "system_admin"],
      category: "leave",
      title: `New Leave Request: ${child.student.full_name} (${child.classLabel})`,
      message: `${guardian.full_name} submitted ${input.leaveType} (${fromDate}${fromDate !== toDate ? ` to ${toDate}` : ""}).`,
      link_to: "/staff-portal/parents",
      entity_id: record.id,
      read_by: [],
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: branchId || null,
    module: "parents",
    entity_type: "parent_leave_request",
    entity_id: record.id,
    action: "parent_leave_submitted",
    summary: `${guardian.full_name} submitted leave ${record.request_code} for ${child.student.full_name} (${dates.length} day(s)).`,
    actor_user_id: userId,
    actor_name: guardian.full_name,
  });

  return record;
}

export function cancelParentLeaveRequest(
  requestId: string,
  actor?: ParentActorContext,
): ParentLeaveRequest {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.parent_leave_requests ?? []).find((r) => r.id === requestId);
  if (!existing) throw new Error("Leave request not found.");

  const { userId, guardian, child } = assertParentChildAccess({
    studentId: existing.student_id,
    permission: "submit_leave",
    actor,
  });
  if (existing.parent_id !== guardian.id) {
    throw new Error("Forbidden: only the submitting guardian may cancel this leave request.");
  }
  if (existing.status !== "pending") {
    throw new Error(`Cannot cancel a leave request that is already ${existing.status}.`);
  }

  const now = new Date().toISOString();
  let updated!: ParentLeaveRequest;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.parent_leave_requests ?? []).find((r) => r.id === requestId);
    if (!row) return;
    row.status = "cancelled";
    row.updated_at = now;
    updated = { ...row };
  });

  erpRepo.recordAuditLog({
    branch_id: existing.branch_id || null,
    module: "parents",
    entity_type: "parent_leave_request",
    entity_id: existing.id,
    action: "parent_leave_cancelled",
    summary: `${guardian.full_name} cancelled leave request ${existing.request_code} for ${child.student.full_name}.`,
    actor_user_id: userId,
    actor_name: guardian.full_name,
  });

  return updated;
}

/* ---------------- 3. Homework, Examinations, CCE & Confidential Report Cards ---------------- */

export interface ParentChildAcademicsSnapshot {
  child: EnrichedParentChildLink;
  permissions: ParentChildPermissions;
  homework: Array<{
    item: Record<string, any>;
    completionStatus: string;
    submittedAt: string | null;
  }>;
  examView: StudentPortalExamView;
  reportCards: ReportCardRecord[];
  cceScholastic: Record<string, any>[];
  assessments: Array<{
    assessment: Record<string, any>;
    result: Record<string, any> | null;
  }>;
}

export function getParentChildAcademicsSnapshot(
  studentId: string,
  actor?: ParentActorContext,
): ParentChildAcademicsSnapshot {
  const { userId, child } = assertParentChildAccess({
    studentId,
    actor,
  });
  const perms = child.link.permissions;
  if (!perms.view_homework && !perms.view_academics && !perms.view_report_cards) {
    throw new Error(
      `Forbidden: Homework, Academics, and Report Card permissions are all disabled for ${child.student.full_name}.`,
    );
  }
  const db = erpRepo.getDatabase();
  const st = child.student;

  const homework: ParentChildAcademicsSnapshot["homework"] = perms.view_homework
    ? (db.tables.homework_items ?? [])
        .filter((h) => h.class_id === st.class_id && (h.status === "published" || !h.status))
        .sort((a, b) =>
          String(b.assigned_date || b.created_at || "").localeCompare(
            String(a.assigned_date || a.created_at || ""),
          ),
        )
        .map((item) => {
          const stRow = (db.tables.homework_status ?? []).find(
            (hs) =>
              hs.homework_id === item.id &&
              (hs.student_id === st.id || (st.user_id && hs.student_id === st.user_id)),
          );
          return {
            item,
            completionStatus: stRow?.status ? String(stRow.status) : "pending",
            submittedAt: stRow?.submitted_at ? String(stRow.submitted_at) : null,
          };
        })
    : [];

  const examView: StudentPortalExamView = perms.view_academics
    ? getStudentPortalExamView(userId, st.id)
    : { upcomingExams: [], publishedResults: [] };

  const reportCards = perms.view_report_cards
    ? listPublishedReportCardsForStudent(userId, st.id)
    : [];

  const cceScholastic = perms.view_academics
    ? (db.tables.cce_scholastic ?? []).filter(
        (r) => r.student_id === st.id || (st.user_id && r.student_id === st.user_id),
      )
    : [];

  const assessments = perms.view_academics
    ? (db.tables.assessments ?? [])
        .filter((a) => a.class_id === st.class_id && a.status !== "draft")
        .map((a) => ({
          assessment: a,
          result:
            (db.tables.assessment_results ?? []).find(
              (res) =>
                res.assessment_id === a.id &&
                (res.student_id === st.id || (st.user_id && res.student_id === st.user_id)),
            ) ?? null,
        }))
    : [];

  return {
    child,
    permissions: perms,
    homework,
    examView,
    reportCards,
    cceScholastic,
    assessments,
  };
}

/* ---------------- 4. Finance & Fee Information ---------------- */

export interface ParentChildFinanceSnapshot {
  child: EnrichedParentChildLink;
  account: StudentFinancialAccount;
}

export function getParentChildFinanceSnapshot(
  studentId: string,
  actor?: ParentActorContext,
): ParentChildFinanceSnapshot {
  const { userId, child } = assertParentChildAccess({
    studentId,
    permission: "view_fees",
    actor,
  });
  const account = getStudentFinancialAccount(child.student.id, {
    actor: { userId, roles: ["parent"] },
  });
  return { child, account };
}

/* ---------------- 5. Transport Integration ---------------- */

export interface ParentChildTransportSnapshot {
  child: EnrichedParentChildLink;
  allocation: TransportStudentAllocation | null;
  route: TransportRoute | null;
  vehicle: TransportVehicle | null;
  pickupStop: TransportStop | null;
  dropStop: TransportStop | null;
  routeStops: TransportStop[];
  crew: Array<{
    role: string;
    shift: string;
    employeeName: string;
    phone: string | null;
  }>;
  recentTrips: TransportTrip[];
  openIncidents: TransportIncident[];
  availableBranchRoutes: Array<TransportRoute & { stops: TransportStop[] }>;
  routeChangeRequests: TransportRouteChangeRequest[];
}

export function getParentChildTransportSnapshot(
  studentId: string,
  actor?: ParentActorContext,
): ParentChildTransportSnapshot {
  const { child } = assertParentChildAccess({
    studentId,
    permission: "view_transport",
    actor,
  });
  const db = erpRepo.getDatabase();
  const st = child.student;
  const branchId = st.campus_id || child.classRow?.campus_id || "";

  const allocation =
    (db.tables.transport_student_allocations ?? [])
      .filter((a) => a.student_id === st.id && a.status !== "withdrawn")
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;

  const fallbackRouteCode = st.transport_route ? normalizeRouteCode(st.transport_route) : null;
  const route = allocation
    ? ((db.tables.transport_routes ?? []).find((r) => r.id === allocation.route_id) ?? null)
    : fallbackRouteCode
      ? ((db.tables.transport_routes ?? []).find(
          (r) => r.branch_id === branchId && normalizeRouteCode(r.route_code) === fallbackRouteCode,
        ) ?? null)
      : null;

  const vehicleId = allocation?.vehicle_id || route?.vehicle_id || null;
  const vehicle = vehicleId
    ? ((db.tables.transport_vehicles ?? []).find((v) => v.id === vehicleId) ?? null)
    : null;

  const routeStops = route
    ? (db.tables.transport_stops ?? [])
        .filter((s) => s.route_id === route.id && s.active)
        .sort((a, b) => a.sequence_order - b.sequence_order)
    : [];

  const pickupStop = allocation?.pickup_stop_id
    ? (routeStops.find((s) => s.id === allocation.pickup_stop_id) ?? null)
    : null;
  const dropStop = allocation?.drop_stop_id
    ? (routeStops.find((s) => s.id === allocation.drop_stop_id) ?? null)
    : null;

  const empMap = new Map<string, HrEmployee>((db.tables.hr_employees ?? []).map((e) => [e.id, e]));
  const crew = route
    ? (db.tables.transport_crew_assignments ?? [])
        .filter((c) => c.route_id === route.id && c.active)
        .map((c) => {
          const emp = empMap.get(c.employee_id);
          return {
            role: c.role,
            shift: c.shift,
            employeeName: emp?.full_name ?? "Assigned Crew",
            phone: emp?.phone ?? null,
          };
        })
    : [];

  const recentTrips = route
    ? (db.tables.transport_trips ?? [])
        .filter((t) => t.route_id === route.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at))
        .slice(0, 8)
    : [];

  const openIncidents = route
    ? (db.tables.transport_incidents ?? []).filter(
        (inc) => inc.route_id === route.id && inc.status !== "resolved",
      )
    : [];

  const allStops = db.tables.transport_stops ?? [];
  const availableBranchRoutes = (db.tables.transport_routes ?? [])
    .filter((r) => r.branch_id === branchId && r.active)
    .map((r) => ({
      ...r,
      stops: allStops
        .filter((s) => s.route_id === r.id && s.active)
        .sort((a, b) => a.sequence_order - b.sequence_order),
    }));

  const routeChangeRequests = (db.tables.transport_route_change_requests ?? [])
    .filter((r) => r.student_id === st.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    child,
    allocation,
    route,
    vehicle,
    pickupStop,
    dropStop,
    routeStops,
    crew,
    recentTrips,
    openIncidents,
    availableBranchRoutes,
    routeChangeRequests,
  };
}

export function submitParentRouteChangeRequest(
  input: {
    studentId: string;
    requestedRouteId: string;
    requestedPickupStopId?: string | null;
    requestedDropStopId?: string | null;
    requestedMode: TransportServiceMode;
    effectiveDate: string;
    reason: string;
  },
  actor?: ParentActorContext,
): TransportRouteChangeRequest {
  const { userId, guardian, child } = assertParentChildAccess({
    studentId: input.studentId,
    permission: "view_transport",
    actor,
  });
  const dbSnap = erpRepo.getDatabase();
  const branchId = child.student.campus_id || child.classRow?.campus_id || "";
  const route = (dbSnap.tables.transport_routes ?? []).find(
    (r) => r.id === input.requestedRouteId && r.branch_id === branchId && r.active,
  );
  if (!route) {
    throw new Error("Selected transport route is not available for this student's campus.");
  }
  const reason = input.reason.trim();
  if (reason.length < 4) {
    throw new Error("Please state a reason for the transport route change request.");
  }
  const currentAlloc = (dbSnap.tables.transport_student_allocations ?? []).find(
    (a) => a.student_id === child.student.id && a.status !== "withdrawn",
  );
  const now = new Date().toISOString();
  const row: TransportRouteChangeRequest = {
    id: `trcr-${makeUuid().slice(0, 8)}`,
    branch_id: branchId,
    student_id: child.student.id,
    current_allocation_id: currentAlloc?.id ?? null,
    requested_route_id: route.id,
    requested_pickup_stop_id: input.requestedPickupStopId ?? null,
    requested_drop_stop_id: input.requestedDropStopId ?? null,
    requested_mode: input.requestedMode,
    effective_date: input.effectiveDate || now.slice(0, 10),
    reason,
    requested_by: `${guardian.full_name} (Parent)`,
    status: "pending",
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.transport_route_change_requests ??= []).unshift(row);
    (db.tables.notifications ??= []).unshift({
      id: makeUuid(),
      branch_id: branchId || null,
      user_id: null,
      target_roles: ["transport_admin", "campus_admin"],
      category: "transport",
      title: `Parent Route Change Request: ${child.student.full_name}`,
      message: `${guardian.full_name} requested change to ${route.route_code} (${route.route_name}) from ${row.effective_date}.`,
      link_to: "/staff-portal/transport",
      entity_id: row.id,
      read_by: [],
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: branchId || null,
    module: "parents",
    entity_type: "transport_allocation",
    entity_id: row.id,
    action: "parent_route_change_requested",
    summary: `${guardian.full_name} requested transport change for ${child.student.full_name} to ${route.route_code}.`,
    actor_user_id: userId,
    actor_name: guardian.full_name,
  });

  return row;
}

/* ---------------- 6. Parent Communication Centre ---------------- */

export interface EnrichedParentThread {
  thread: ParentMessageThread;
  entries: ParentMessageEntry[];
  studentName: string;
  studentAdmissionNo: string;
  classLabel: string;
  branchName: string;
}

function enrichThreads(
  threads: ParentMessageThread[],
  db: ReturnType<typeof erpRepo.getDatabase>,
): EnrichedParentThread[] {
  const entriesByThread = new Map<string, ParentMessageEntry[]>();
  for (const e of db.tables.parent_message_entries ?? []) {
    const arr = entriesByThread.get(e.thread_id) ?? [];
    arr.push(e);
    entriesByThread.set(e.thread_id, arr);
  }
  const studentMap = new Map(db.tables.students.map((s) => [s.id, s]));
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const campusMap = new Map(db.tables.campuses.map((b) => [b.id, b]));

  return threads
    .map((th) => {
      const st = studentMap.get(th.student_id);
      const cls = classMap.get(th.class_id || st?.class_id || "");
      const br = campusMap.get(th.branch_id);
      const entries = (entriesByThread.get(th.id) ?? []).sort((a, b) =>
        a.created_at.localeCompare(b.created_at),
      );
      return {
        thread: th,
        entries,
        studentName: st?.full_name ?? "Student",
        studentAdmissionNo: st?.admission_no ?? "—",
        classLabel: cls
          ? cls.grade === "Demo class"
            ? `Demo class-${cls.section}`
            : `Grade ${cls.grade}-${cls.section}`
          : "—",
        branchName: br?.name ?? "Campus",
      };
    })
    .sort((a, b) => b.thread.last_message_at.localeCompare(a.thread.last_message_at));
}

export function listParentThreadsForGuardian(
  opts?: { studentId?: string | null },
  actor?: ParentActorContext,
): EnrichedParentThread[] {
  const ctx = getActiveParentGuardianContext(actor);
  if (!ctx.guardian || ctx.guardian.status !== "active") return [];
  const allowedStudentIds = new Set(
    ctx.children
      .filter((c) => c.link.permissions.message_school)
      .filter((c) => !opts?.studentId || c.student.id === opts.studentId)
      .map((c) => c.student.id),
  );
  if (allowedStudentIds.size === 0) return [];
  const db = erpRepo.getDatabase();
  const matched = (db.tables.parent_message_threads ?? []).filter(
    (t) => t.parent_id === ctx.guardian!.id && allowedStudentIds.has(t.student_id),
  );
  return enrichThreads(matched, db);
}

export async function createParentMessageThread(
  input: {
    studentId: string;
    category: ParentMessageCategory;
    subject: string;
    body: string;
    assignedRecipientRole?: ParentMessageThread["assigned_recipient_role"];
    priority?: "normal" | "urgent";
    attachmentFile?: File | null;
  },
  actor?: ParentActorContext,
): Promise<EnrichedParentThread> {
  const { userId, roles, guardian, child } = assertParentChildAccess({
    studentId: input.studentId,
    permission: "message_school",
    actor,
  });
  if (!hasRolePermission(roles, "parent_message_school") && !roles.includes("system_admin")) {
    throw new Error("Forbidden: role does not allow school messaging.");
  }
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (subject.length < 3 || body.length < 3) {
    throw new Error("Subject and message body are required.");
  }

  let attachment: StoredAttachmentMeta | null = null;
  if (input.attachmentFile) {
    attachment = await fileVault.saveFile(input.attachmentFile, "parent-messages");
  }

  const dbSnap = erpRepo.getDatabase();
  const branchId = child.student.campus_id || child.classRow?.campus_id || "";
  const defaultRole: ParentMessageThread["assigned_recipient_role"] =
    input.assignedRecipientRole ??
    (input.category === "Transport"
      ? "transport_admin"
      : input.category === "Fees & Finance" || input.category === "Campus Administration"
        ? "campus_admin"
        : "teacher");

  const targetTeacherId =
    defaultRole === "teacher" ? (child.classRow?.class_teacher_id ?? null) : null;
  const targetTeacherName = targetTeacherId ? resolveTeacherName(targetTeacherId, dbSnap) : null;

  const now = new Date().toISOString();
  const threadCode = nextSequentialCode(
    "MSG",
    (dbSnap.tables.parent_message_threads ?? []).map((t) => t.thread_code),
  );
  const thread: ParentMessageThread = {
    id: `pmth-${makeUuid().slice(0, 8)}`,
    thread_code: threadCode,
    branch_id: branchId,
    student_id: child.student.id,
    class_id: child.student.class_id,
    parent_id: guardian.id,
    parent_user_id: userId,
    parent_name: guardian.full_name,
    category: input.category,
    subject,
    assigned_recipient_role: defaultRole,
    assigned_staff_user_id: targetTeacherId,
    assigned_staff_name: targetTeacherName,
    status: "open",
    priority: input.priority ?? "normal",
    last_message_at: now,
    last_message_by_side: "parent",
    unread_by_parent: false,
    unread_by_school: true,
    first_school_response_at: null,
    resolved_at: null,
    created_at: now,
    updated_at: now,
  };

  const entry: ParentMessageEntry = {
    id: `pmsg-${makeUuid().slice(0, 8)}`,
    thread_id: thread.id,
    sender_user_id: userId,
    sender_name: guardian.full_name,
    sender_role: "parent",
    sender_side: "parent",
    body,
    attachment,
    created_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.parent_message_threads ??= []).unshift(thread);
    (db.tables.parent_message_entries ??= []).push(entry);
    (db.tables.notifications ??= []).unshift({
      id: makeUuid(),
      branch_id: branchId || null,
      user_id: targetTeacherId,
      target_roles:
        defaultRole === "transport_admin"
          ? ["transport_admin", "campus_admin"]
          : defaultRole === "teacher"
            ? ["teacher", "campus_admin"]
            : ["campus_admin", "system_admin"],
      category: "message",
      title: `Parent Message (${input.category}): ${child.student.full_name}`,
      message: `${guardian.full_name}: "${subject}"`,
      link_to: defaultRole === "teacher" ? "/teacher-portal/parents" : "/staff-portal/parents",
      entity_id: thread.id,
      read_by: [],
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: branchId || null,
    module: "parents",
    entity_type: "parent_message_thread",
    entity_id: thread.id,
    action: "parent_thread_created",
    summary: `${guardian.full_name} started message ${threadCode} (${input.category}) for ${child.student.full_name}.`,
    actor_user_id: userId,
    actor_name: guardian.full_name,
  });

  return enrichThreads([thread], erpRepo.getDatabase())[0]!;
}

export async function replyToParentThreadAsParent(
  input: {
    threadId: string;
    body: string;
    attachmentFile?: File | null;
  },
  actor?: ParentActorContext,
): Promise<EnrichedParentThread> {
  const dbSnap = erpRepo.getDatabase();
  const thread = (dbSnap.tables.parent_message_threads ?? []).find((t) => t.id === input.threadId);
  if (!thread) throw new Error("Message thread not found.");
  const { userId, guardian } = assertParentChildAccess({
    studentId: thread.student_id,
    permission: "message_school",
    actor,
  });
  if (thread.parent_id !== guardian.id) {
    throw new Error("Forbidden: thread belongs to another guardian.");
  }
  const body = input.body.trim();
  if (body.length < 2) throw new Error("Reply message cannot be empty.");

  let attachment: StoredAttachmentMeta | null = null;
  if (input.attachmentFile) {
    attachment = await fileVault.saveFile(input.attachmentFile, "parent-messages");
  }
  const now = new Date().toISOString();
  const entry: ParentMessageEntry = {
    id: `pmsg-${makeUuid().slice(0, 8)}`,
    thread_id: thread.id,
    sender_user_id: userId,
    sender_name: guardian.full_name,
    sender_role: "parent",
    sender_side: "parent",
    body,
    attachment,
    created_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.parent_message_entries ??= []).push(entry);
    const th = (db.tables.parent_message_threads ?? []).find((t) => t.id === input.threadId);
    if (th) {
      th.last_message_at = now;
      th.last_message_by_side = "parent";
      th.unread_by_school = true;
      th.unread_by_parent = false;
      if (th.status === "resolved" || th.status === "closed") {
        th.status = "open";
        th.resolved_at = null;
      }
      th.updated_at = now;
    }
    (db.tables.notifications ??= []).unshift({
      id: makeUuid(),
      branch_id: thread.branch_id || null,
      user_id: thread.assigned_staff_user_id,
      target_roles:
        thread.assigned_recipient_role === "teacher"
          ? ["teacher", "campus_admin"]
          : ["campus_admin", "transport_admin"],
      category: "message",
      title: `Parent Reply on ${thread.thread_code}`,
      message: `${guardian.full_name} replied on "${thread.subject}".`,
      link_to:
        thread.assigned_recipient_role === "teacher"
          ? "/teacher-portal/parents"
          : "/staff-portal/parents",
      entity_id: thread.id,
      read_by: [],
      created_at: now,
    });
  });

  const refreshed = (erpRepo.getDatabase().tables.parent_message_threads ?? []).find(
    (t) => t.id === input.threadId,
  )!;
  return enrichThreads([refreshed], erpRepo.getDatabase())[0]!;
}

export function markParentThreadReadAsParent(threadId: string, actor?: ParentActorContext): void {
  const dbSnap = erpRepo.getDatabase();
  const thread = (dbSnap.tables.parent_message_threads ?? []).find((t) => t.id === threadId);
  if (!thread || !thread.unread_by_parent) return;
  const ctx = getActiveParentGuardianContext(actor);
  if (!ctx.guardian || thread.parent_id !== ctx.guardian.id) return;
  erpRepo.updateDatabase((db) => {
    const th = (db.tables.parent_message_threads ?? []).find((t) => t.id === threadId);
    if (th) th.unread_by_parent = false;
  });
}

/* ---------------- 7. Parent Notification Centre & School Documents ---------------- */

export function listParentNotifications(
  userIdOverride?: string | null,
  category: NotificationCategory | "all" = "all",
  actor?: ParentActorContext,
): { notifications: (PortalNotification & { isRead: boolean })[]; unreadCount: number } {
  const ctx = getActiveParentGuardianContext({
    userId: userIdOverride ?? actor?.userId,
    roles: actor?.roles,
  });
  const allowedBranches = new Set<string>();
  for (const ch of ctx.children) {
    const bId = ch.student.campus_id || ch.classRow?.campus_id;
    if (bId) allowedBranches.add(bId);
  }
  if (ctx.guardian?.preferred_campus_id) {
    allowedBranches.add(ctx.guardian.preferred_campus_id);
  }

  // Filter across user's role & linked children's branches
  const all = listNotificationsForUser({
    userId: ctx.userId,
    roles: ["parent"],
    respectPreferences: true,
    category,
  }).filter((n) => !n.branch_id || allowedBranches.size === 0 || allowedBranches.has(n.branch_id));

  return {
    notifications: all,
    unreadCount: all.filter((n) => !n.isRead).length,
  };
}

export function markParentNotificationRead(
  notificationId: string,
  actor?: ParentActorContext,
): void {
  const ctx = getActiveParentGuardianContext(actor);
  markNotificationRead(notificationId, ctx.userId);
}

export function markAllParentNotificationsRead(actor?: ParentActorContext): void {
  const ctx = getActiveParentGuardianContext(actor);
  markAllNotificationsRead(ctx.userId, ["parent"]);
}

export function listParentSchoolDocuments(
  opts?: {
    studentId?: string | null;
    category?: SchoolDocumentCategory | "all";
    search?: string;
  },
  actor?: ParentActorContext,
): SchoolDocumentRecord[] {
  const ctx = getActiveParentGuardianContext(actor);
  const authorizedChildren = ctx.children.filter(
    (c) =>
      c.link.permissions.view_documents && (!opts?.studentId || c.student.id === opts.studentId),
  );
  if (authorizedChildren.length === 0) return [];

  const allAuthorized = listAuthorizedSchoolDocuments(
    { category: opts?.category, search: opts?.search },
    { userId: ctx.userId, roles: ["parent"] },
  );

  // If filtering for a specific child, further narrow to documents applicable to that child's campus & grade
  if (opts?.studentId) {
    const target = authorizedChildren[0]!;
    const branchId = target.student.campus_id || target.classRow?.campus_id || "";
    const grade = target.classRow?.grade ?? "";
    return allAuthorized.filter(
      (doc) =>
        doc.visibility === "public" ||
        ((!doc.branch_ids.length || (branchId && doc.branch_ids.includes(branchId))) &&
          (!doc.grades.length || (grade && doc.grades.includes(grade)))),
    );
  }
  return allAuthorized;
}

/* ---------------- 8. Staff & Teacher Parent Management Operations ---------------- */

export interface StaffGuardianDirectoryItem {
  guardian: ParentGuardianRecord;
  hasLoginAccount: boolean;
  links: Array<{
    link: ParentChildLink;
    studentName: string;
    admissionNo: string;
    classLabel: string;
    branchId: string;
    branchName: string;
  }>;
}

export function listGuardiansForStudent(studentId: string): Array<{
  guardian: ParentGuardianRecord;
  link: ParentChildLink;
}> {
  const db = erpRepo.getDatabase();
  const guardianMap = new Map((db.tables.parent_guardians ?? []).map((g) => [g.id, g]));
  return (db.tables.parent_child_links ?? [])
    .filter((l) => l.student_id === studentId)
    .map((link) => ({
      guardian: guardianMap.get(link.parent_id)!,
      link,
    }))
    .filter((item) => Boolean(item.guardian));
}

export function listParentManagementDirectory(
  opts?: { branchId?: string | null; search?: string },
  actor?: ParentActorContext,
): {
  guardians: StaffGuardianDirectoryItem[];
  branchStudents: Array<StudentRow & { classLabel: string; branchName: string }>;
} {
  const staff = assertStaffParentActor({
    permission: [
      "staff_manage_parents",
      "staff_review_parent_leave",
      "staff_respond_parent_messages",
    ],
    branchId: opts?.branchId && opts.branchId !== "all" ? opts.branchId : undefined,
    actor,
  });

  const scope = erpRepo.getAuthorizedBranchIds(staff.userId);
  const requestedBranch = opts?.branchId && opts.branchId !== "all" ? opts.branchId : null;
  const db = erpRepo.getDatabase();
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const campusMap = new Map(db.tables.campuses.map((b) => [b.id, b]));
  const studentMap = new Map(db.tables.students.map((s) => [s.id, s]));
  const userIds = new Set(db.users.map((u) => u.id));

  const branchInScope = (bId: string | null | undefined): boolean => {
    if (!bId) return scope === null && !requestedBranch;
    if (requestedBranch && bId !== requestedBranch) return false;
    return scope === null || scope.includes(bId);
  };

  const linksByGuardian = new Map<string, StaffGuardianDirectoryItem["links"]>();
  for (const link of db.tables.parent_child_links ?? []) {
    const st = studentMap.get(link.student_id);
    if (!st) continue;
    const cls = classMap.get(st.class_id);
    const bId = st.campus_id || cls?.campus_id || "";
    const br = campusMap.get(bId);
    const arr = linksByGuardian.get(link.parent_id) ?? [];
    arr.push({
      link,
      studentName: st.full_name,
      admissionNo: st.admission_no,
      classLabel: cls ? `${cls.grade}-${cls.section}` : "—",
      branchId: bId,
      branchName: br?.name ?? "Campus",
    });
    linksByGuardian.set(link.parent_id, arr);
  }

  const q = opts?.search?.trim().toLowerCase() ?? "";
  const guardians: StaffGuardianDirectoryItem[] = (db.tables.parent_guardians ?? [])
    .map((guardian) => {
      const allLinks = linksByGuardian.get(guardian.id) ?? [];
      return {
        guardian,
        hasLoginAccount: Boolean(guardian.user_id && userIds.has(guardian.user_id)),
        links: allLinks,
      };
    })
    .filter((item) => {
      const matchesBranch =
        item.links.some((l) => branchInScope(l.branchId)) ||
        branchInScope(item.guardian.preferred_campus_id) ||
        item.links.length === 0;
      if (!matchesBranch) return false;
      if (!q) return true;
      const hay =
        `${item.guardian.full_name} ${item.guardian.email} ${item.guardian.phone} ${item.links.map((l) => `${l.studentName} ${l.admissionNo}`).join(" ")}`.toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => a.guardian.full_name.localeCompare(b.guardian.full_name));

  const branchStudents = (db.tables.students ?? [])
    .filter((st) => {
      const cls = classMap.get(st.class_id);
      const bId = st.campus_id || cls?.campus_id || "";
      return branchInScope(bId);
    })
    .map((st) => {
      const cls = classMap.get(st.class_id);
      const bId = st.campus_id || cls?.campus_id || "";
      return {
        ...st,
        classLabel: cls ? `${cls.grade}-${cls.section}` : "—",
        branchName: campusMap.get(bId)?.name ?? "Campus",
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return { guardians, branchStudents };
}

export function upsertParentGuardian(
  input: {
    id?: string;
    full_name: string;
    email: string;
    phone: string;
    alternate_phone?: string | null;
    occupation?: string | null;
    address?: string | null;
    preferred_contact_method?: "in_app" | "email" | "phone";
    emergency_contact?: boolean;
    preferred_campus_id?: string | null;
    status?: "active" | "suspended" | "inactive";
    notes?: string | null;
    createPortalAccount?: boolean;
    portalPassword?: string;
  },
  actor?: ParentActorContext,
): ParentGuardianRecord {
  const staff = assertStaffParentActor({
    permission: "staff_manage_parents",
    branchId: input.preferred_campus_id ?? undefined,
    actor,
  });

  const fullName = input.full_name.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  if (fullName.length < 2 || !email.includes("@") || phone.length < 6) {
    throw new Error("Guardian full name, valid email, and phone number are required.");
  }

  const now = new Date().toISOString();
  const dbSnap = erpRepo.getDatabase();
  const existing = input.id
    ? (dbSnap.tables.parent_guardians ?? []).find((g) => g.id === input.id)
    : undefined;
  const recordId = existing?.id ?? `pg-${makeUuid().slice(0, 8)}`;

  let linkedUserId = existing?.user_id ?? null;
  if (input.createPortalAccount && !linkedUserId) {
    const existingUser = dbSnap.users.find((u) => u.email.toLowerCase() === email);
    if (existingUser) {
      const existingRoles = erpRepo.getUserRoles(existingUser.id);
      if (!existingRoles.includes("parent")) {
        throw new Error(`Email "${email}" is already used by a non-parent account.`);
      }
      linkedUserId = existingUser.id;
    } else {
      const rawPw = input.portalPassword?.trim() || "Parent@123";
      if (rawPw.length < 6) {
        throw new Error("Portal password must be at least 6 characters.");
      }
      const userId = makeUuid();
      const hashed = hashDevPasswordSync(rawPw);
      const campusId =
        input.preferred_campus_id ??
        erpRepo.getAccessibleBranches(staff.userId)[0]?.id ??
        dbSnap.tables.campuses[0]?.id ??
        null;

      erpRepo.updateDatabase((db) => {
        db.users.push({
          id: userId,
          tenant_id: db.organisation?.id,
          email,
          ...hashed,
          user_metadata: { full_name: fullName, guardian_id: recordId },
          email_confirmed_at: now,
          created_at: now,
        });
        db.tables.profiles.push({
          id: userId,
          organisation_id: db.organisation?.id ?? "00000000-0000-4000-8000-000000000000",
          full_name: fullName,
          campus_id: campusId,
          student_id: null,
          grade: "Parent Portal",
          house: null,
          avatar_url: null,
          designation: "Parent / Legal Guardian",
          department: "Family Portal",
          created_at: now,
          updated_at: now,
        });
        db.tables.user_roles.push({
          id: makeUuid(),
          user_id: userId,
          role: "parent",
          campus_id: campusId,
          authorized_branch_ids: campusId ? [campusId] : null,
          created_at: now,
        });
      });
      linkedUserId = userId;
    }
  }

  const saved: ParentGuardianRecord = {
    id: recordId,
    user_id: linkedUserId,
    full_name: fullName,
    email,
    phone,
    alternate_phone: input.alternate_phone?.trim() || null,
    occupation: input.occupation?.trim() || null,
    address: input.address?.trim() || null,
    preferred_contact_method: input.preferred_contact_method ?? "in_app",
    emergency_contact: input.emergency_contact ?? true,
    preferred_campus_id: input.preferred_campus_id ?? existing?.preferred_campus_id ?? null,
    status: input.status ?? existing?.status ?? "active",
    notes: input.notes?.trim() || null,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.parent_guardians ??= []);
    const idx = list.findIndex((g) => g.id === saved.id);
    if (idx >= 0) list[idx] = saved;
    else list.unshift(saved);
  });

  erpRepo.recordAuditLog({
    branch_id: saved.preferred_campus_id ?? null,
    module: "parents",
    entity_type: "parent_guardian",
    entity_id: saved.id,
    action: existing ? "guardian_updated" : "guardian_created",
    summary: `${staff.actorName} ${existing ? "updated" : "created"} guardian profile "${saved.full_name}" (${saved.email}).`,
    actor_user_id: staff.userId,
    actor_name: staff.actorName,
  });

  return saved;
}

export function upsertParentChildLink(
  input: {
    id?: string;
    parent_id: string;
    student_id: string;
    relationship: ParentGuardianRelation;
    is_primary_guardian: boolean;
    is_fee_payer: boolean;
    can_pickup: boolean;
    status: "active" | "suspended" | "revoked";
    permissions: ParentChildPermissions;
    notes?: string | null;
  },
  actor?: ParentActorContext,
): ParentChildLink {
  const dbSnap = erpRepo.getDatabase();
  const guardian = (dbSnap.tables.parent_guardians ?? []).find((g) => g.id === input.parent_id);
  if (!guardian) throw new Error("Guardian record not found.");
  const student = dbSnap.tables.students.find((s) => s.id === input.student_id);
  if (!student) throw new Error("Student record not found.");
  const cls = dbSnap.tables.classes.find((c) => c.id === student.class_id);
  const branchId = student.campus_id || cls?.campus_id || "";

  const staff = assertStaffParentActor({
    permission: "staff_manage_parents",
    branchId: branchId || undefined,
    actor,
  });

  const existing = input.id
    ? (dbSnap.tables.parent_child_links ?? []).find((l) => l.id === input.id)
    : (dbSnap.tables.parent_child_links ?? []).find(
        (l) => l.parent_id === input.parent_id && l.student_id === input.student_id,
      );

  const now = new Date().toISOString();
  const saved: ParentChildLink = {
    id: existing?.id ?? `pcl-${makeUuid().slice(0, 8)}`,
    parent_id: input.parent_id,
    student_id: input.student_id,
    relationship: input.relationship,
    is_primary_guardian: input.is_primary_guardian,
    is_fee_payer: input.is_fee_payer,
    can_pickup: input.can_pickup,
    status: input.status,
    permissions: { ...DEFAULT_PARENT_CHILD_PERMISSIONS, ...input.permissions },
    linked_by_user_id: existing?.linked_by_user_id ?? staff.userId,
    linked_by_name: existing?.linked_by_name ?? staff.actorName,
    notes: input.notes?.trim() || null,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.parent_child_links ??= []);
    const idx = list.findIndex((l) => l.id === saved.id);
    if (idx >= 0) list[idx] = saved;
    else list.unshift(saved);

    // Ensure parent user branch authorization includes this child's campus
    if (guardian.user_id && branchId && saved.status === "active") {
      const roleRow = db.tables.user_roles.find(
        (r) => r.user_id === guardian.user_id && r.role === "parent",
      );
      if (roleRow && Array.isArray(roleRow.authorized_branch_ids)) {
        if (!roleRow.authorized_branch_ids.includes(branchId)) {
          roleRow.authorized_branch_ids.push(branchId);
        }
      }
    }
  });

  erpRepo.recordAuditLog({
    branch_id: branchId || null,
    module: "parents",
    entity_type: "parent_child_link",
    entity_id: saved.id,
    action: existing ? "parent_child_link_updated" : "parent_child_link_created",
    summary: `${staff.actorName} set ${guardian.full_name} (${input.relationship}) -> ${student.full_name} [${saved.status}].`,
    actor_user_id: staff.userId,
    actor_name: staff.actorName,
  });

  return saved;
}

export interface EnrichedStaffLeaveItem {
  request: ParentLeaveRequest;
  studentName: string;
  admissionNo: string;
  classLabel: string;
  branchName: string;
}

export function listLeaveRequestsForStaffOrTeacher(
  opts?: { branchId?: string | null; status?: ParentLeaveStatus | "all" },
  actor?: ParentActorContext,
): EnrichedStaffLeaveItem[] {
  const staff = assertStaffParentActor({
    permission: "staff_review_parent_leave",
    branchId: opts?.branchId && opts.branchId !== "all" ? opts.branchId : undefined,
    actor,
  });
  const scope = erpRepo.getAuthorizedBranchIds(staff.userId);
  const reqBranch = opts?.branchId && opts.branchId !== "all" ? opts.branchId : null;
  const db = erpRepo.getDatabase();
  const studentMap = new Map(db.tables.students.map((s) => [s.id, s]));
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const campusMap = new Map(db.tables.campuses.map((b) => [b.id, b]));

  return (db.tables.parent_leave_requests ?? [])
    .filter((lr) => {
      if (reqBranch && lr.branch_id !== reqBranch) return false;
      if (scope !== null && lr.branch_id && !scope.includes(lr.branch_id)) return false;
      if (staff.teacherClassIds && !staff.teacherClassIds.has(lr.class_id)) return false;
      if (opts?.status && opts.status !== "all" && lr.status !== opts.status) return false;
      return true;
    })
    .map((request) => {
      const st = studentMap.get(request.student_id);
      const cls = classMap.get(request.class_id);
      const br = campusMap.get(request.branch_id);
      return {
        request,
        studentName: st?.full_name ?? "Student",
        admissionNo: st?.admission_no ?? "—",
        classLabel: cls ? `${cls.grade}-${cls.section}` : "—",
        branchName: br?.name ?? "Campus",
      };
    })
    .sort((a, b) => b.request.created_at.localeCompare(a.request.created_at));
}

export function reviewParentLeaveRequest(
  input: {
    requestId: string;
    decision: "approved" | "rejected";
    reviewNote?: string;
  },
  actor?: ParentActorContext,
): ParentLeaveRequest {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.parent_leave_requests ?? []).find(
    (r) => r.id === input.requestId,
  );
  if (!existing) throw new Error("Leave request not found.");

  const staff = assertStaffParentActor({
    permission: "staff_review_parent_leave",
    branchId: existing.branch_id || undefined,
    actor,
  });
  if (staff.teacherClassIds && !staff.teacherClassIds.has(existing.class_id)) {
    throw new Error(
      "Forbidden: teachers can only review leave requests for their assigned classes.",
    );
  }
  if (existing.status !== "pending") {
    throw new Error(`Leave request ${existing.request_code} has already been ${existing.status}.`);
  }

  const now = new Date().toISOString();
  const student = dbSnap.tables.students.find((s) => s.id === existing.student_id);
  const dates =
    input.decision === "approved"
      ? enumerateIsoDatesInclusive(existing.from_date, existing.to_date)
      : [];
  const syncNote = `Approved Parent Leave (${existing.request_code}): ${existing.leave_type}`;

  let updated!: ParentLeaveRequest;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.parent_leave_requests ?? []).find((r) => r.id === input.requestId);
    if (!row) return;
    row.status = input.decision;
    row.reviewed_by_user_id = staff.userId;
    row.reviewed_by_name = staff.actorName;
    row.reviewed_at = now;
    row.review_note = input.reviewNote?.trim() || null;
    row.synced_to_attendance = input.decision === "approved" && dates.length > 0;
    row.updated_at = now;
    updated = { ...row };

    if (input.decision === "approved" && student) {
      const records = (db.tables.attendance_records ??= []);
      const days = (db.tables.attendance_days ??= []);
      for (const d of dates) {
        const recIdx = records.findIndex(
          (r) =>
            r.class_id === row.class_id &&
            String(r.date).slice(0, 10) === d &&
            (r.student_id === student.id || (student.user_id && r.student_id === student.user_id)),
        );
        if (recIdx >= 0) {
          records[recIdx] = {
            ...records[recIdx],
            student_id: student.id,
            status: "excused",
            remarks: syncNote,
            marked_by: staff.userId,
            updated_at: now,
          };
        } else {
          records.push({
            id: makeUuid(),
            class_id: row.class_id,
            student_id: student.id,
            date: d,
            status: "excused",
            remarks: syncNote,
            marked_by: staff.userId,
            created_at: now,
            updated_at: now,
          });
        }

        const dayIdx = days.findIndex(
          (dayRow) =>
            String(dayRow.date).slice(0, 10) === d &&
            (dayRow.student_id === student.id ||
              (student.user_id && dayRow.student_id === student.user_id)),
        );
        if (dayIdx >= 0) {
          days[dayIdx] = {
            ...days[dayIdx],
            student_id: student.id,
            status: "excused",
            remarks: syncNote,
          };
        } else {
          days.push({
            id: makeUuid(),
            student_id: student.id,
            date: d,
            status: "excused",
            remarks: syncNote,
            created_at: now,
          });
        }
      }
    }

    (db.tables.notifications ??= []).unshift({
      id: makeUuid(),
      branch_id: existing.branch_id || null,
      user_id: existing.parent_user_id,
      target_roles: ["parent"],
      category: "leave",
      title: `Leave Request ${input.decision === "approved" ? "Approved" : "Declined"}: ${student?.full_name ?? "Student"}`,
      message: `${staff.actorName} ${input.decision} ${existing.request_code} (${existing.from_date}${existing.from_date !== existing.to_date ? ` to ${existing.to_date}` : ""}).${input.reviewNote?.trim() ? ` Note: ${input.reviewNote.trim()}` : ""}`,
      link_to: "/parent-portal/attendance",
      entity_id: existing.id,
      read_by: [],
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: existing.branch_id || null,
    module: "parents",
    entity_type: "parent_leave_request",
    entity_id: existing.id,
    action: `parent_leave_${input.decision}`,
    summary: `${staff.actorName} ${input.decision} parent leave ${existing.request_code} for ${student?.full_name ?? existing.student_id}.`,
    actor_user_id: staff.userId,
    actor_name: staff.actorName,
  });

  return updated;
}

export function listParentThreadsForStaffOrTeacher(
  opts?: { branchId?: string | null; status?: ParentMessageThreadStatus | "all" },
  actor?: ParentActorContext,
): EnrichedParentThread[] {
  const staff = assertStaffParentActor({
    permission: "staff_respond_parent_messages",
    branchId: opts?.branchId && opts.branchId !== "all" ? opts.branchId : undefined,
    actor,
  });
  const scope = erpRepo.getAuthorizedBranchIds(staff.userId);
  const reqBranch = opts?.branchId && opts.branchId !== "all" ? opts.branchId : null;
  const db = erpRepo.getDatabase();

  const matched = (db.tables.parent_message_threads ?? []).filter((th) => {
    if (reqBranch && th.branch_id !== reqBranch) return false;
    if (scope !== null && th.branch_id && !scope.includes(th.branch_id)) return false;
    if (
      staff.teacherClassIds &&
      !staff.teacherClassIds.has(th.class_id) &&
      th.assigned_staff_user_id !== staff.userId
    ) {
      return false;
    }
    if (opts?.status && opts.status !== "all" && th.status !== opts.status) return false;
    return true;
  });

  return enrichThreads(matched, db);
}

export async function replyToParentThreadAsStaff(
  input: {
    threadId: string;
    body: string;
    nextStatus?: ParentMessageThreadStatus;
    attachmentFile?: File | null;
  },
  actor?: ParentActorContext,
): Promise<EnrichedParentThread> {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.parent_message_threads ?? []).find(
    (t) => t.id === input.threadId,
  );
  if (!existing) throw new Error("Message thread not found.");

  const staff = assertStaffParentActor({
    permission: "staff_respond_parent_messages",
    branchId: existing.branch_id || undefined,
    actor,
  });
  if (
    staff.teacherClassIds &&
    !staff.teacherClassIds.has(existing.class_id) &&
    existing.assigned_staff_user_id !== staff.userId
  ) {
    throw new Error("Forbidden: teachers can only reply to threads for their assigned classes.");
  }
  const body = input.body.trim();
  if (body.length < 2) throw new Error("Reply body cannot be empty.");

  let attachment: StoredAttachmentMeta | null = null;
  if (input.attachmentFile) {
    attachment = await fileVault.saveFile(input.attachmentFile, "parent-messages");
  }
  const now = new Date().toISOString();
  const nextStatus: ParentMessageThreadStatus =
    input.nextStatus ?? (existing.status === "open" ? "in_progress" : existing.status);

  const entry: ParentMessageEntry = {
    id: `pmsg-${makeUuid().slice(0, 8)}`,
    thread_id: existing.id,
    sender_user_id: staff.userId,
    sender_name: staff.actorName,
    sender_role: staff.roles[0] ?? "campus_admin",
    sender_side: "school",
    body,
    attachment,
    created_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.parent_message_entries ??= []).push(entry);
    const th = (db.tables.parent_message_threads ?? []).find((t) => t.id === input.threadId);
    if (th) {
      th.status = nextStatus;
      th.assigned_staff_user_id = th.assigned_staff_user_id ?? staff.userId;
      th.assigned_staff_name = th.assigned_staff_name ?? staff.actorName;
      th.last_message_at = now;
      th.last_message_by_side = "school";
      th.unread_by_parent = true;
      th.unread_by_school = false;
      if (!th.first_school_response_at) th.first_school_response_at = now;
      if ((nextStatus === "resolved" || nextStatus === "closed") && !th.resolved_at) {
        th.resolved_at = now;
      } else if (nextStatus === "open" || nextStatus === "in_progress") {
        th.resolved_at = null;
      }
      th.updated_at = now;
    }

    (db.tables.notifications ??= []).unshift({
      id: makeUuid(),
      branch_id: existing.branch_id || null,
      user_id: existing.parent_user_id,
      target_roles: ["parent"],
      category: "message",
      title: `School Reply on ${existing.thread_code}: ${existing.subject}`,
      message: `${staff.actorName}: ${body.slice(0, 110)}${body.length > 110 ? "..." : ""}`,
      link_to: "/parent-portal/messages",
      entity_id: existing.id,
      read_by: [],
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: existing.branch_id || null,
    module: "parents",
    entity_type: "parent_message_thread",
    entity_id: existing.id,
    action: "staff_replied_parent_thread",
    summary: `${staff.actorName} replied to parent thread ${existing.thread_code} (status: ${nextStatus}).`,
    actor_user_id: staff.userId,
    actor_name: staff.actorName,
  });

  const refreshed = (erpRepo.getDatabase().tables.parent_message_threads ?? []).find(
    (t) => t.id === input.threadId,
  )!;
  return enrichThreads([refreshed], erpRepo.getDatabase())[0]!;
}

export function updateParentThreadStatusAsStaff(
  input: { threadId: string; status: ParentMessageThreadStatus },
  actor?: ParentActorContext,
): ParentMessageThread {
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.parent_message_threads ?? []).find(
    (t) => t.id === input.threadId,
  );
  if (!existing) throw new Error("Message thread not found.");
  const staff = assertStaffParentActor({
    permission: "staff_respond_parent_messages",
    branchId: existing.branch_id || undefined,
    actor,
  });
  if (
    staff.teacherClassIds &&
    !staff.teacherClassIds.has(existing.class_id) &&
    existing.assigned_staff_user_id !== staff.userId
  ) {
    throw new Error("Forbidden: teachers can only manage threads for their assigned classes.");
  }

  const now = new Date().toISOString();
  let updated!: ParentMessageThread;
  erpRepo.updateDatabase((db) => {
    const th = (db.tables.parent_message_threads ?? []).find((t) => t.id === input.threadId);
    if (!th) return;
    th.status = input.status;
    th.unread_by_school = false;
    th.resolved_at =
      input.status === "resolved" || input.status === "closed" ? (th.resolved_at ?? now) : null;
    th.updated_at = now;
    updated = { ...th };
  });

  erpRepo.recordAuditLog({
    branch_id: existing.branch_id || null,
    module: "parents",
    entity_type: "parent_message_thread",
    entity_id: existing.id,
    action: "parent_thread_status_updated",
    summary: `${staff.actorName} marked thread ${existing.thread_code} as ${input.status}.`,
    actor_user_id: staff.userId,
    actor_name: staff.actorName,
  });

  return updated;
}
