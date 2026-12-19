import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import { hasRolePermission } from "@/lib/permissions";
import { handleStudentLifecycleTransportSync } from "@/lib/transport-api";
import {
  computeReconciledClassAttendance,
  isStudentActive,
  type ReconciledAttendanceSummary,
} from "@/lib/attendance-reconciliation";
import {
  computeBirthdayOccurrence,
  getCalendarWeekRange,
  getSchoolTimezone,
  getTodayInTimeZone,
  isLeapYear,
} from "@/lib/date-timezone";
import {
  addEnquiryFollowUpRecord,
  listEnquiriesFiltered,
  listFollowUpsCategorized,
  saveEnquiryRecord,
} from "@/lib/admissions-api";
import {
  collectFeePayment,
  getStudentFinancialAccount,
  syncStudentTransportObligation,
  verifyOrRejectFeePayment,
} from "@/lib/finance-api";
import type {
  AdmissionEnquiry,
  AppRole,
  Assessment,
  AssessmentResult,
  CalendarEvent,
  CalendarEventType,
  CceConfigRule,
  ClassRow,
  ClassworkEntry,
  DiaryEntry,
  EnquiryFollowUp,
  EnquirySource,
  EnquiryStatus,
  FeeStructureItem,
  FeeTransaction,
  GalleryAlbum,
  MagicalMoment,
  NotificationCategory,
  NotificationPreference,
  PortalNotification,
  StaffMemberRow,
  StoredAttachmentMeta,
  StudentRow,
} from "@/lib/storage/types";

export const stQk = {
  dashboardClasses: (userId?: string | null, branchId?: string | null) =>
    ["st", "classes", userId ?? "anon", branchId ?? "all"] as const,
  sectionAttendance: (userId?: string | null, branchId?: string | null, date?: string) =>
    ["st", "section-attendance", userId ?? "anon", branchId ?? "all", date ?? "today"] as const,
  birthdays: (branchId?: string | null) => ["st", "birthdays", branchId ?? "all"] as const,
  events: (branchId?: string | null) => ["st", "events", branchId ?? "all"] as const,
  enquiries: (branchId?: string | null) => ["st", "enquiries", branchId ?? "all"] as const,
  followups: (enquiryId?: string) => ["st", "followups", enquiryId ?? "all"] as const,
  notifications: (userId?: string | null, branchId?: string | null) =>
    ["st", "notifications", userId ?? "anon", branchId ?? "all"] as const,
  notificationPrefs: (userId?: string | null) =>
    ["st", "notification-prefs", userId ?? "anon"] as const,
  classwork: (classId?: string) => ["st", "classwork", classId ?? "all"] as const,
  diary: (classId?: string) => ["st", "diary", classId ?? "all"] as const,
  moments: (classId?: string) => ["st", "moments", classId ?? "all"] as const,
  gallery: (branchId?: string | null) => ["st", "gallery", branchId ?? "all"] as const,
  assessments: (classId?: string) => ["st", "assessments", classId ?? "all"] as const,
  assessmentResults: (assessmentId?: string) =>
    ["st", "assessment-results", assessmentId ?? "none"] as const,
  cceRules: (branchId?: string | null) => ["st", "cce-rules", branchId ?? "default"] as const,
  fees: (branchId?: string | null) => ["st", "fees", branchId ?? "all"] as const,
  classRoster: (classId: string) => ["st", "roster", classId] as const,
  attendanceMatrix: (classId: string, date: string) => ["st", "attendance", classId, date] as const,
  attendanceSummary: (branchId?: string | null) =>
    ["st", "attendance-summary", branchId ?? "all"] as const,
};

export type ClassStatRow = {
  id: string;
  campus_id: string;
  branchName: string;
  grade: string;
  section: string;
  label: string;
  academic_year: string;
  subject: string | null;
  classTeacherName: string;
  studentCount: number;
  enrolledCount: number;
  teacherCount: number;
  isAssigned: boolean;
  todayMarked: number;
  todayPresent: number;
  todayAbsent: number;
  todayLate: number;
  todayExcused: number;
  todayAttendancePct: number | null;
  hasRecordedAttendance: boolean;
  colorIndex: number;
};

export type BirthdayEntry = {
  studentId: string;
  fullName: string;
  className: string;
  classId: string;
  section: string;
  branchId: string | null;
  branchName: string;
  photoUrl: string | null;
  dob: string;
  nextBirthdayIso: string;
  ageTurning: number | null;
  daysUntil: number;
  leapDayAdjusted: boolean;
  house: string | null;
  kind: "student";
};

export type StaffBirthdayEntry = {
  id: string;
  employeeId: string | null;
  staffMemberId: string | null;
  userId: string | null;
  employeeNo: string | null;
  fullName: string;
  roleLabel: string;
  departmentName: string;
  designationTitle: string;
  branchId: string | null;
  branchName: string;
  photoUrl: string | null;
  dob: string;
  nextBirthdayIso: string;
  ageTurning: number | null;
  daysUntil: number;
  leapDayAdjusted: boolean;
  kind: "staff";
};

function todayIso(): string {
  const db = erpRepo.getDatabase();
  return getTodayInTimeZone(getSchoolTimezone(db)).iso;
}

export interface StaffActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

function assertStaffActor(opts: {
  actor?: StaffActorContext;
  permission?: Parameters<typeof hasRolePermission>[1];
  branchId?: string | null;
  classId?: string | null;
  requireAssignedClass?: boolean;
}): { userId: string; roles: AppRole[] } {
  const userId =
    opts.actor?.userId !== undefined ? opts.actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for this operation.");
  }
  const roles = opts.actor?.roles ?? erpRepo.getUserRoles(userId);
  if (roles.length === 0 || roles.every((r) => r === "student" || r === "parent")) {
    throw new Error("Permission denied: staff or faculty authorization required.");
  }
  if (opts.permission && !hasRolePermission(roles, opts.permission)) {
    throw new Error(`Permission denied: missing ${opts.permission} authorization.`);
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(userId) !== null) {
        throw new Error("Cross-branch organization-wide scope denied.");
      }
    } else if (!erpRepo.canAccessBranch(userId, opts.branchId)) {
      throw new Error("Forbidden: cross-branch access denied.");
    }
  }
  if (opts.classId) {
    const db = erpRepo.getDatabase();
    const cls = db.tables.classes.find((c) => c.id === opts.classId);
    if (!cls) throw new Error("Class not found.");
    if (!erpRepo.canAccessBranch(userId, cls.campus_id)) {
      throw new Error("Forbidden: cross-branch class access denied.");
    }
    if (opts.requireAssignedClass && !hasRolePermission(roles, "view_all_branch_classes")) {
      const assigned =
        cls.class_teacher_id === userId ||
        (db.tables.teacher_assignments ?? []).some(
          (ta) => ta.teacher_id === userId && ta.class_id === opts.classId,
        );
      if (!assigned) {
        throw new Error("Forbidden: you are not assigned to this class.");
      }
    }
  }
  return { userId, roles };
}

function getReadableBranchScope(actor?: StaffActorContext): {
  userId: string | null;
  roles: AppRole[];
  branchScope: string[] | null;
  assignedClassIds: Set<string>;
  canViewAllBranchClasses: boolean;
  isStudentOnly: boolean;
  studentClassId: string | null;
  studentId: string | null;
} {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  const roles = actor?.roles ?? (userId ? erpRepo.getUserRoles(userId) : []);
  const branchScope = userId ? erpRepo.getAuthorizedBranchIds(userId) : [];
  const db = erpRepo.getDatabase();
  const assignedClassIds = new Set<string>();
  if (userId) {
    for (const ta of db.tables.teacher_assignments ?? []) {
      if (ta.teacher_id === userId && ta.class_id) assignedClassIds.add(String(ta.class_id));
    }
    for (const cls of db.tables.classes) {
      if (cls.class_teacher_id === userId) assignedClassIds.add(cls.id);
    }
  }
  const canViewAllBranchClasses = hasRolePermission(roles, "view_all_branch_classes");
  const isStudentOnly = roles.length > 0 && roles.every((r) => r === "student" || r === "parent");
  const profile = userId ? erpRepo.getProfile(userId) : null;
  const studentRow = userId
    ? (db.tables.students.find(
        (s) =>
          s.user_id === userId || (profile?.student_id && s.admission_no === profile.student_id),
      ) ?? null)
    : null;
  return {
    userId,
    roles,
    branchScope,
    assignedClassIds,
    canViewAllBranchClasses,
    isStudentOnly,
    studentClassId: studentRow?.class_id ?? null,
    studentId: studentRow?.id ?? null,
  };
}

export function resolveBranchScope(
  userId: string | null | undefined,
  branchId?: string | null,
): string[] | null {
  if (!userId) return [];
  const authBranches = erpRepo.getAuthorizedBranchIds(userId);
  if (branchId && branchId !== "all") {
    if (authBranches === null || authBranches.includes(branchId)) return [branchId];
    return []; // Unauthorized branch requested
  }
  return authBranches;
}

function resolveClassTeacherName(
  classTeacherId: string | null,
  staffMembers: StaffMemberRow[],
  profiles: { id: string; full_name: string | null }[],
): string {
  if (!classTeacherId) return "Unassigned";
  const staff = staffMembers.find((s) => s.user_id === classTeacherId || s.id === classTeacherId);
  if (staff?.full_name) return staff.full_name;
  const prof = profiles.find((p) => p.id === classTeacherId);
  if (prof?.full_name) return prof.full_name;
  return "Unassigned";
}

export function listScopedClassesWithStats(opts: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  date?: string;
}): ClassStatRow[] {
  const db = erpRepo.getDatabase();
  const branchScope = resolveBranchScope(opts.userId, opts.branchId);
  const canViewAllBranch = hasRolePermission(opts.roles, "view_all_branch_classes");

  const assignments = db.tables.teacher_assignments ?? [];
  const assignedSet = new Set(
    opts.userId
      ? assignments.filter((a) => a.teacher_id === opts.userId).map((a) => String(a.class_id))
      : [],
  );

  for (const c of db.tables.classes) {
    if (opts.userId && c.class_teacher_id === opts.userId) assignedSet.add(c.id);
  }

  const targetDate = opts.date || getTodayInTimeZone(getSchoolTimezone(db)).iso;
  const students = db.tables.students ?? [];
  const branchMap = new Map(db.tables.campuses.map((b) => [b.id, b.name]));
  const staffMembers = db.tables.staff_members ?? [];
  const profiles = db.tables.profiles ?? [];

  const visibleClasses = db.tables.classes.filter((c) => {
    if (branchScope !== null && !branchScope.includes(c.campus_id)) return false;
    if (!canViewAllBranch && opts.userId && assignedSet.size > 0) {
      return assignedSet.has(c.id);
    }
    return true;
  });

  const reconciled = computeReconciledClassAttendance({
    classes: visibleClasses,
    students,
    attendanceRecords: db.tables.attendance_records ?? [],
    attendanceDays: db.tables.attendance_days ?? [],
    date: targetDate,
  });
  const reconciledMap = new Map(reconciled.classes.map((c) => [c.classId, c]));

  return visibleClasses
    .map((c, index) => {
      const teacherIds = new Set<string>();
      if (c.class_teacher_id) teacherIds.add(c.class_teacher_id);
      for (const ta of assignments) {
        if (ta.class_id === c.id && ta.teacher_id) teacherIds.add(String(ta.teacher_id));
      }

      const stat = reconciledMap.get(c.id);
      const presentAndLate = (stat?.present ?? 0) + (stat?.late ?? 0);

      return {
        id: c.id,
        campus_id: c.campus_id,
        branchName: branchMap.get(c.campus_id) ?? "Campus",
        grade: c.grade,
        section: c.section,
        label:
          c.grade === "Demo class" ? `Demo class-${c.section}` : `Class ${c.grade}-${c.section}`,
        academic_year: c.academic_year ?? "2026-27",
        subject: c.subject,
        classTeacherName: resolveClassTeacherName(c.class_teacher_id, staffMembers, profiles),
        studentCount: stat?.activeStudents ?? 0,
        enrolledCount: stat?.totalEnrolled ?? 0,
        teacherCount: teacherIds.size,
        isAssigned: assignedSet.has(c.id),
        todayMarked: stat?.markedCount ?? 0,
        todayPresent: presentAndLate,
        todayAbsent: stat?.absent ?? 0,
        todayLate: stat?.late ?? 0,
        todayExcused: stat?.excused ?? 0,
        todayAttendancePct: stat?.attendancePct ?? null,
        hasRecordedAttendance: stat?.hasRecordedData ?? false,
        colorIndex: index,
      };
    })
    .sort((a, b) => a.grade.localeCompare(b.grade) || a.section.localeCompare(b.section));
}

export function listAllBranchClasses(opts: {
  userId?: string | null;
  branchId?: string | null;
  date?: string;
}): ClassStatRow[] {
  const db = erpRepo.getDatabase();
  const branchScope = resolveBranchScope(opts.userId, opts.branchId);
  const assignments = db.tables.teacher_assignments ?? [];
  const assignedSet = new Set(
    opts.userId
      ? assignments.filter((a) => a.teacher_id === opts.userId).map((a) => String(a.class_id))
      : [],
  );
  for (const c of db.tables.classes) {
    if (opts.userId && c.class_teacher_id === opts.userId) assignedSet.add(c.id);
  }
  const targetDate = opts.date || getTodayInTimeZone(getSchoolTimezone(db)).iso;
  const branchClasses = db.tables.classes.filter(
    (c) => branchScope === null || branchScope.includes(c.campus_id),
  );
  const branchMap = new Map(db.tables.campuses.map((b) => [b.id, b.name]));
  const staffMembers = db.tables.staff_members ?? [];
  const profiles = db.tables.profiles ?? [];
  const reconciled = computeReconciledClassAttendance({
    classes: branchClasses,
    students: db.tables.students ?? [],
    attendanceRecords: db.tables.attendance_records ?? [],
    attendanceDays: db.tables.attendance_days ?? [],
    date: targetDate,
  });
  const reconciledMap = new Map(reconciled.classes.map((c) => [c.classId, c]));

  return branchClasses
    .map((c, index) => {
      const teacherIds = new Set<string>();
      if (c.class_teacher_id) teacherIds.add(c.class_teacher_id);
      for (const ta of assignments) {
        if (ta.class_id === c.id && ta.teacher_id) teacherIds.add(String(ta.teacher_id));
      }
      const stat = reconciledMap.get(c.id);
      return {
        id: c.id,
        campus_id: c.campus_id,
        branchName: branchMap.get(c.campus_id) ?? "Campus",
        grade: c.grade,
        section: c.section,
        label:
          c.grade === "Demo class" ? `Demo class-${c.section}` : `Class ${c.grade}-${c.section}`,
        academic_year: c.academic_year ?? "2026-27",
        subject: c.subject,
        classTeacherName: resolveClassTeacherName(c.class_teacher_id, staffMembers, profiles),
        studentCount: stat?.activeStudents ?? 0,
        enrolledCount: stat?.totalEnrolled ?? 0,
        teacherCount: teacherIds.size,
        isAssigned: assignedSet.has(c.id),
        todayMarked: stat?.markedCount ?? 0,
        todayPresent: (stat?.present ?? 0) + (stat?.late ?? 0),
        todayAbsent: stat?.absent ?? 0,
        todayLate: stat?.late ?? 0,
        todayExcused: stat?.excused ?? 0,
        todayAttendancePct: stat?.attendancePct ?? null,
        hasRecordedAttendance: stat?.hasRecordedData ?? false,
        colorIndex: index,
      };
    })
    .sort((a, b) => a.grade.localeCompare(b.grade) || a.section.localeCompare(b.section));
}

export type ClassDetailedBreakdown = {
  classRow: ClassRow;
  label: string;
  branchName: string;
  classTeacherName: string;
  classTeacherId: string | null;
  subjectAssignments: {
    id: string;
    subject: string;
    teacherId: string;
    teacherName: string;
  }[];
  students: {
    id: string;
    fullName: string;
    admissionNo: string;
    rollNo: number;
    status: NonNullable<StudentRow["status"]> | "active";
  }[];
  activeStudentCount: number;
  enrolledStudentCount: number;
  attendanceDate: string;
  attendance: {
    present: number;
    absent: number;
    late: number;
    excused: number;
    markedCount: number;
    attendancePct: number | null;
    hasRecordedData: boolean;
  };
};

export function getClassDetailedBreakdown(
  classId: string,
  actorCtx?: StaffActorContext,
  date?: string,
): ClassDetailedBreakdown {
  assertStaffActor({
    actor: actorCtx,
    permission: "view_dashboard",
    classId,
    requireAssignedClass: true,
  });

  const db = erpRepo.getDatabase();
  const cls = db.tables.classes.find((c) => c.id === classId);
  if (!cls) throw new Error("Class not found.");

  const branchName = db.tables.campuses.find((b) => b.id === cls.campus_id)?.name ?? "Campus";
  const staffMembers = db.tables.staff_members ?? [];
  const profiles = db.tables.profiles ?? [];
  const classTeacherName = resolveClassTeacherName(cls.class_teacher_id, staffMembers, profiles);

  const resolveTeacherName = (teacherId: string): string => {
    const staff = staffMembers.find((s) => s.user_id === teacherId || s.id === teacherId);
    if (staff?.full_name) return staff.full_name;
    const prof = profiles.find((p) => p.id === teacherId);
    if (prof?.full_name) return prof.full_name;
    const user = db.users.find((u) => u.id === teacherId);
    if (typeof user?.user_metadata?.full_name === "string") return user.user_metadata.full_name;
    return "Faculty";
  };

  const seenAssignments = new Set<string>();
  const subjectAssignments: ClassDetailedBreakdown["subjectAssignments"] = [];
  for (const ta of db.tables.teacher_assignments ?? []) {
    if (ta.class_id !== classId || !ta.teacher_id) continue;
    const subject = String(ta.subject ?? cls.subject ?? "General");
    const teacherId = String(ta.teacher_id);
    const dedupeKey = `${teacherId}::${subject.toLowerCase()}`;
    if (seenAssignments.has(dedupeKey)) continue;
    seenAssignments.add(dedupeKey);
    subjectAssignments.push({
      id: String(ta.id ?? dedupeKey),
      subject,
      teacherId,
      teacherName: resolveTeacherName(teacherId),
    });
  }
  subjectAssignments.sort(
    (a, b) => a.subject.localeCompare(b.subject) || a.teacherName.localeCompare(b.teacherName),
  );

  const classStudents = (db.tables.students ?? [])
    .filter((s) => s.class_id === classId)
    .sort((a, b) => a.roll_no - b.roll_no || a.full_name.localeCompare(b.full_name))
    .map((s) => ({
      id: s.id,
      fullName: s.full_name,
      admissionNo: s.admission_no,
      rollNo: s.roll_no,
      status: (s.status ?? "active") as NonNullable<StudentRow["status"]> | "active",
    }));

  const targetDate = date || getTodayInTimeZone(getSchoolTimezone(db)).iso;
  const reconciled = computeReconciledClassAttendance({
    classes: [cls],
    students: db.tables.students ?? [],
    attendanceRecords: db.tables.attendance_records ?? [],
    attendanceDays: db.tables.attendance_days ?? [],
    date: targetDate,
  });
  const stat = reconciled.classes[0];

  return {
    classRow: cls,
    label:
      cls.grade === "Demo class"
        ? `Demo class-${cls.section}`
        : `Class ${cls.grade}-${cls.section}`,
    branchName,
    classTeacherName,
    classTeacherId: cls.class_teacher_id,
    subjectAssignments,
    students: classStudents,
    activeStudentCount:
      stat?.activeStudents ?? classStudents.filter((s) => s.status === "active").length,
    enrolledStudentCount: stat?.totalEnrolled ?? classStudents.length,
    attendanceDate: targetDate,
    attendance: {
      present: (stat?.present ?? 0) + (stat?.late ?? 0),
      absent: stat?.absent ?? 0,
      late: stat?.late ?? 0,
      excused: stat?.excused ?? 0,
      markedCount: stat?.markedCount ?? 0,
      attendancePct: stat?.attendancePct ?? null,
      hasRecordedData: stat?.hasRecordedData ?? false,
    },
  };
}

export function getSectionAttendanceSnapshot(opts: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  date?: string;
}): ReconciledAttendanceSummary {
  const db = erpRepo.getDatabase();
  const branchScope = resolveBranchScope(opts.userId, opts.branchId);
  const canViewAllBranch = hasRolePermission(opts.roles, "view_all_branch_classes");

  const assignments = db.tables.teacher_assignments ?? [];
  const assignedSet = new Set(
    opts.userId
      ? assignments.filter((a) => a.teacher_id === opts.userId).map((a) => String(a.class_id))
      : [],
  );
  for (const c of db.tables.classes) {
    if (opts.userId && c.class_teacher_id === opts.userId) assignedSet.add(c.id);
  }

  const visibleClasses = db.tables.classes
    .filter((c) => {
      if (branchScope !== null && !branchScope.includes(c.campus_id)) return false;
      if (!canViewAllBranch && opts.userId && assignedSet.size > 0) {
        return assignedSet.has(c.id);
      }
      return true;
    })
    .sort((a, b) => a.grade.localeCompare(b.grade) || a.section.localeCompare(b.section));

  const targetDate = opts.date || getTodayInTimeZone(getSchoolTimezone(db)).iso;
  return computeReconciledClassAttendance({
    classes: visibleClasses,
    students: db.tables.students ?? [],
    attendanceRecords: db.tables.attendance_records ?? [],
    attendanceDays: db.tables.attendance_days ?? [],
    date: targetDate,
  });
}

export function canUserMarkClassAttendance(opts: {
  userId?: string | null;
  roles: AppRole[];
  classId: string;
}): { allowed: boolean; reason?: string } {
  if (!opts.userId) return { allowed: false, reason: "Sign in required." };
  const db = erpRepo.getDatabase();
  const cls = db.tables.classes.find((c) => c.id === opts.classId);
  if (!cls) return { allowed: false, reason: "Class not found." };
  if (!erpRepo.canAccessBranch(opts.userId, cls.campus_id)) {
    return { allowed: false, reason: "You do not have access to this branch." };
  }
  if (hasRolePermission(opts.roles, "mark_any_class_attendance")) {
    return { allowed: true };
  }
  if (!hasRolePermission(opts.roles, "mark_assigned_attendance")) {
    return { allowed: false, reason: "Your role does not have attendance marking permission." };
  }
  const assigned =
    cls.class_teacher_id === opts.userId ||
    (db.tables.teacher_assignments ?? []).some(
      (ta) => ta.teacher_id === opts.userId && ta.class_id === opts.classId,
    );
  if (!assigned) {
    return {
      allowed: false,
      reason: `You are not assigned to Class ${cls.grade}-${cls.section}. Ask a School Admin or grant "Mark Any Branch Class Attendance".`,
    };
  }
  return { allowed: true };
}

export function getClassRosterAndAttendance(
  classId: string,
  date: string,
  actor?: StaffActorContext,
) {
  assertStaffActor({
    actor,
    permission: "mark_assigned_attendance",
    classId,
  });
  const db = erpRepo.getDatabase();
  const cls = db.tables.classes.find((c) => c.id === classId) ?? null;
  const records = (db.tables.attendance_records ?? []).filter(
    (r) => r.class_id === classId && r.date === date,
  );
  const recordedStudentIds = new Set(records.map((r) => String(r.student_id)));
  const students = (db.tables.students ?? [])
    .filter(
      (s) =>
        s.class_id === classId &&
        (!s.status ||
          s.status === "active" ||
          recordedStudentIds.has(s.id) ||
          Boolean(s.user_id && recordedStudentIds.has(s.user_id))),
    )
    .sort((a, b) => a.roll_no - b.roll_no);
  const statusByStudentId: Record<
    string,
    { status: string; remarks?: string | null; marked_by?: string }
  > = {};
  for (const s of students) {
    const rec = records.find(
      (r) => r.student_id === s.id || (s.user_id && r.student_id === s.user_id),
    );
    if (rec) {
      statusByStudentId[s.id] = {
        status: String(rec.status),
        remarks: (rec.remarks as string | null) ?? null,
        marked_by: String(rec.marked_by ?? ""),
      };
    }
  }

  const allRecordsForClass = (db.tables.attendance_records ?? []).filter(
    (r) => r.class_id === classId,
  );
  const recentDates = Array.from(new Set(allRecordsForClass.map((r) => String(r.date))))
    .sort()
    .reverse()
    .slice(0, 10)
    .map((d) => {
      const dayRows = allRecordsForClass.filter((r) => r.date === d);
      return {
        date: d,
        present: dayRows.filter((r) => r.status === "present").length,
        absent: dayRows.filter((r) => r.status === "absent").length,
        late: dayRows.filter((r) => r.status === "late").length,
        excused: dayRows.filter((r) => r.status === "excused").length,
        total: dayRows.length,
      };
    });

  return { cls, students, statusByStudentId, recentDates };
}

export function markClassAttendanceBatch(input: {
  userId: string;
  roles: AppRole[];
  classId: string;
  date: string;
  entries: {
    studentId: string;
    status: "present" | "absent" | "late" | "excused";
    remarks?: string;
  }[];
}) {
  const perm = canUserMarkClassAttendance({
    userId: input.userId,
    roles: input.roles,
    classId: input.classId,
  });
  if (!perm.allowed) {
    throw new Error(perm.reason || "Unauthorized to mark attendance for this class.");
  }

  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    const records = db.tables.attendance_records;
    const students = db.tables.students;
    for (const entry of input.entries) {
      const student = students.find((s) => s.id === entry.studentId);
      // Remove legacy alias entry if user_id was used previously for this date/class
      const idx = records.findIndex(
        (r) =>
          r.class_id === input.classId &&
          r.date === input.date &&
          (r.student_id === entry.studentId ||
            (student?.user_id && r.student_id === student.user_id)),
      );
      if (idx >= 0) {
        records[idx] = {
          ...records[idx],
          student_id: entry.studentId,
          status: entry.status,
          remarks: entry.remarks ?? null,
          marked_by: input.userId,
          updated_at: now,
        };
      } else {
        records.push({
          id: makeUuid(),
          class_id: input.classId,
          student_id: entry.studentId,
          date: input.date,
          status: entry.status,
          remarks: entry.remarks ?? null,
          marked_by: input.userId,
          created_at: now,
          updated_at: now,
        });
      }

      // Sync attendance_days for student portal view too
      const dayIdx = db.tables.attendance_days.findIndex(
        (d) => d.student_id === entry.studentId && d.date === input.date,
      );
      if (dayIdx >= 0) {
        db.tables.attendance_days[dayIdx] = {
          ...db.tables.attendance_days[dayIdx],
          status: entry.status,
          remarks: entry.remarks ?? null,
        };
      } else {
        db.tables.attendance_days.push({
          id: makeUuid(),
          student_id: entry.studentId,
          date: input.date,
          status: entry.status,
          remarks: entry.remarks ?? null,
          created_at: now,
        });
      }
    }
  });
}

/* ---------------- Birthdays (Computed dynamically in School Timezone) ---------------- */

export function listBranchBirthdays(opts: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  classId?: string;
  section?: string;
  department?: string;
  search?: string;
  now?: Date;
}): {
  today: BirthdayEntry[];
  week: BirthdayEntry[];
  month: BirthdayEntry[];
  upcoming: BirthdayEntry[];
  students: {
    today: BirthdayEntry[];
    week: BirthdayEntry[];
    month: BirthdayEntry[];
    upcoming: BirthdayEntry[];
  };
  staff: {
    today: StaffBirthdayEntry[];
    week: StaffBirthdayEntry[];
    month: StaffBirthdayEntry[];
    upcoming: StaffBirthdayEntry[];
  };
  meta: {
    todayIso: string;
    timezone: string;
    leapYear: boolean;
    canViewStaffBirthdays: boolean;
  };
} {
  const db = erpRepo.getDatabase();
  const scopeInfo = getReadableBranchScope({ userId: opts.userId, roles: opts.roles });
  const branchScope = resolveBranchScope(scopeInfo.userId, opts.branchId);
  const tz = getSchoolTimezone(db);
  const todayParts = getTodayInTimeZone(tz, opts.now);

  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const branchMap = new Map(db.tables.campuses.map((b) => [b.id, b.name]));
  const deptMap = new Map((db.tables.departments ?? []).map((d) => [d.id, d.name]));
  const desigMap = new Map((db.tables.designations ?? []).map((d) => [d.id, d.title]));
  const q = opts.search?.trim().toLowerCase() ?? "";

  const stToday: BirthdayEntry[] = [];
  const stWeek: BirthdayEntry[] = [];
  const stMonth: BirthdayEntry[] = [];
  const stUpcoming: BirthdayEntry[] = [];

  for (const s of db.tables.students) {
    if (!isStudentActive(s)) continue;
    const cls = classMap.get(s.class_id);
    const sBranch = s.campus_id ?? cls?.campus_id ?? null;
    if (branchScope !== null && (!sBranch || !branchScope.includes(sBranch))) continue;

    // RBAC scope: students/parents see own class; teachers without view_all_branch_classes see assigned classes
    if (scopeInfo.isStudentOnly) {
      if (scopeInfo.studentClassId && s.class_id !== scopeInfo.studentClassId) continue;
    } else if (!scopeInfo.canViewAllBranchClasses && scopeInfo.assignedClassIds.size > 0) {
      if (!scopeInfo.assignedClassIds.has(s.class_id)) continue;
    }

    if (opts.classId && opts.classId !== "all" && s.class_id !== opts.classId) continue;
    if (opts.section && opts.section !== "all" && cls?.section !== opts.section) continue;
    if (q) {
      const hay =
        `${s.full_name} ${cls?.grade ?? ""} ${cls?.section ?? ""} ${s.admission_no}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const occ = computeBirthdayOccurrence(s.dob, todayParts, 30);
    if (!occ) continue;

    const entry: BirthdayEntry = {
      studentId: s.id,
      fullName: s.full_name,
      className: cls ? `${cls.grade}-${cls.section}` : "—",
      classId: s.class_id,
      section: cls?.section ?? "—",
      branchId: sBranch,
      branchName: sBranch ? (branchMap.get(sBranch) ?? "—") : "—",
      photoUrl: s.photo_url ?? null,
      dob: occ.dobIso,
      nextBirthdayIso: occ.nextBirthdayIso,
      ageTurning: scopeInfo.isStudentOnly ? null : occ.ageTurning,
      daysUntil: occ.daysUntil,
      leapDayAdjusted: occ.leapDayAdjusted,
      house: s.house,
      kind: "student",
    };

    if (occ.isToday) stToday.push(entry);
    if (occ.inCurrentWeek) stWeek.push(entry);
    if (occ.inCurrentMonth) stMonth.push(entry);
    if (occ.isUpcoming) stUpcoming.push(entry);
  }

  const sortStudents = (a: BirthdayEntry, b: BirthdayEntry) =>
    a.daysUntil - b.daysUntil || a.fullName.localeCompare(b.fullName);
  stToday.sort(sortStudents);
  stWeek.sort(sortStudents);
  stMonth.sort(sortStudents);
  stUpcoming.sort(sortStudents);

  // Staff Birthdays — strictly restricted to staff/teacher/HR/CEO/admin roles (never students/parents)
  const canViewStaffBirthdays =
    !scopeInfo.isStudentOnly &&
    scopeInfo.roles.some(
      (r) =>
        r === "teacher" ||
        r === "campus_admin" ||
        r === "hr_admin" ||
        r === "ceo" ||
        r === "system_admin" ||
        r === "security_staff",
    );

  const staffToday: StaffBirthdayEntry[] = [];
  const staffWeek: StaffBirthdayEntry[] = [];
  const staffMonth: StaffBirthdayEntry[] = [];
  const staffUpcoming: StaffBirthdayEntry[] = [];

  if (canViewStaffBirthdays) {
    // Deduplicate across hr_employees (authoritative) + staff_members
    type StaffCandidate = {
      key: string;
      id: string;
      employeeId: string | null;
      staffMemberId: string | null;
      userId: string | null;
      employeeNo: string | null;
      fullName: string;
      roleLabel: string;
      departmentName: string;
      designationTitle: string;
      branchId: string | null;
      photoUrl: string | null;
      dob: string | null | undefined;
    };

    const staffByKey = new Map<string, StaffCandidate>();

    for (const emp of db.tables.hr_employees ?? []) {
      if (emp.status === "inactive") continue;
      const key =
        (emp.user_id ? `u:${emp.user_id}` : "") ||
        (emp.employee_no ? `e:${emp.employee_no.toLowerCase()}` : "") ||
        `m:${emp.email.toLowerCase()}`;
      staffByKey.set(key, {
        key,
        id: emp.id,
        employeeId: emp.id,
        staffMemberId: null,
        userId: emp.user_id,
        employeeNo: emp.employee_no,
        fullName: emp.full_name,
        roleLabel: desigMap.get(emp.designation_id) ?? "Staff",
        departmentName: deptMap.get(emp.department_id) ?? "General",
        designationTitle: desigMap.get(emp.designation_id) ?? "Staff",
        branchId: emp.branch_id,
        photoUrl: emp.photo_url ?? null,
        dob: emp.dob,
      });
    }

    for (const sm of db.tables.staff_members ?? []) {
      const key =
        (sm.user_id ? `u:${sm.user_id}` : "") ||
        (sm.employee_no ? `e:${sm.employee_no.toLowerCase()}` : "") ||
        `m:${sm.email.toLowerCase()}`;
      const existing = staffByKey.get(key);
      if (existing) {
        existing.staffMemberId = sm.id;
        if (!existing.dob && sm.dob) existing.dob = sm.dob;
        if (!existing.photoUrl && sm.photo_url) existing.photoUrl = sm.photo_url;
        continue;
      }
      staffByKey.set(key, {
        key,
        id: sm.id,
        employeeId: null,
        staffMemberId: sm.id,
        userId: sm.user_id,
        employeeNo: sm.employee_no,
        fullName: sm.full_name,
        roleLabel: sm.role === "campus_admin" ? "Campus Admin" : sm.subject || "Educator",
        departmentName: (sm.department_id && deptMap.get(sm.department_id)) || "Campus Staff",
        designationTitle:
          (sm.designation_id && desigMap.get(sm.designation_id)) ||
          (sm.role === "campus_admin" ? "Campus Administrator" : "Educator"),
        branchId: sm.campus_id,
        photoUrl: sm.photo_url ?? null,
        dob: sm.dob,
      });
    }

    for (const st of staffByKey.values()) {
      if (branchScope !== null && (!st.branchId || !branchScope.includes(st.branchId))) continue;
      if (opts.department && opts.department !== "all" && st.departmentName !== opts.department) {
        continue;
      }
      if (q) {
        const hay =
          `${st.fullName} ${st.departmentName} ${st.designationTitle} ${st.employeeNo ?? ""}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const occ = computeBirthdayOccurrence(st.dob, todayParts, 30);
      if (!occ) continue;

      const showStaffAge = scopeInfo.roles.some(
        (r) => r === "hr_admin" || r === "system_admin" || r === "ceo" || r === "campus_admin",
      );

      const entry: StaffBirthdayEntry = {
        id: st.id,
        employeeId: st.employeeId,
        staffMemberId: st.staffMemberId,
        userId: st.userId,
        employeeNo: st.employeeNo,
        fullName: st.fullName,
        roleLabel: st.roleLabel,
        departmentName: st.departmentName,
        designationTitle: st.designationTitle,
        branchId: st.branchId,
        branchName: st.branchId ? (branchMap.get(st.branchId) ?? "—") : "All Branches",
        photoUrl: st.photoUrl,
        dob: occ.dobIso,
        nextBirthdayIso: occ.nextBirthdayIso,
        ageTurning: showStaffAge ? occ.ageTurning : null,
        daysUntil: occ.daysUntil,
        leapDayAdjusted: occ.leapDayAdjusted,
        kind: "staff",
      };

      if (occ.isToday) staffToday.push(entry);
      if (occ.inCurrentWeek) staffWeek.push(entry);
      if (occ.inCurrentMonth) staffMonth.push(entry);
      if (occ.isUpcoming) staffUpcoming.push(entry);
    }

    const sortStaff = (a: StaffBirthdayEntry, b: StaffBirthdayEntry) =>
      a.daysUntil - b.daysUntil || a.fullName.localeCompare(b.fullName);
    staffToday.sort(sortStaff);
    staffWeek.sort(sortStaff);
    staffMonth.sort(sortStaff);
    staffUpcoming.sort(sortStaff);
  }

  return {
    today: stToday,
    week: stWeek,
    month: stMonth,
    upcoming: stUpcoming,
    students: {
      today: stToday,
      week: stWeek,
      month: stMonth,
      upcoming: stUpcoming,
    },
    staff: {
      today: staffToday,
      week: staffWeek,
      month: staffMonth,
      upcoming: staffUpcoming,
    },
    meta: {
      todayIso: todayParts.iso,
      timezone: tz,
      leapYear: isLeapYear(todayParts.year),
      canViewStaffBirthdays,
    },
  };
}

/* ---------------- Events & Calendar ---------------- */

export function listCalendarEvents(opts: {
  userId?: string | null;
  branchId?: string | null;
  includeDrafts?: boolean;
}): CalendarEvent[] {
  const db = erpRepo.getDatabase();
  const scopeInfo = getReadableBranchScope({ userId: opts.userId });
  const branchScope = resolveBranchScope(scopeInfo.userId, opts.branchId);
  const hasManagePerm = hasRolePermission(scopeInfo.roles, "manage_events");
  const canSeeDrafts =
    hasManagePerm && (opts.includeDrafts !== undefined ? opts.includeDrafts : true);

  return (db.tables.calendar_events ?? [])
    .filter((ev) => {
      if (ev.branch_id !== null && branchScope !== null && !branchScope.includes(ev.branch_id)) {
        return false;
      }
      if (!canSeeDrafts && ev.status === "draft") return false;
      if (scopeInfo.isStudentOnly) {
        if (
          ev.class_ids &&
          ev.class_ids.length > 0 &&
          (!scopeInfo.studentClassId || !ev.class_ids.includes(scopeInfo.studentClassId))
        ) {
          return false;
        }
        if (
          /\b(staff\s*only|teachers?\s*only|internal\s*only|employees?\s*only|hr\s*only|admin\s*only|faculty\s*only|security\s*only|board\s*only)\b/i.test(
            ev.audience,
          )
        ) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
}

export function listCalendarEventsFiltered(opts: {
  userId?: string | null;
  branchId?: string | null;
  window?: "today" | "week" | "month" | "upcoming" | "all";
  eventType?: CalendarEventType | "all";
  includeDrafts?: boolean;
  now?: Date;
}): CalendarEvent[] {
  const db = erpRepo.getDatabase();
  const tz = getSchoolTimezone(db);
  const todayParts = getTodayInTimeZone(tz, opts.now);
  const weekRange = getCalendarWeekRange(todayParts.iso);
  const monthPrefix = todayParts.iso.slice(0, 7);

  const base = listCalendarEvents({
    userId: opts.userId,
    branchId: opts.branchId,
    includeDrafts: opts.includeDrafts,
  });

  return base.filter((ev) => {
    if (opts.eventType && opts.eventType !== "all" && ev.event_type !== opts.eventType) {
      return false;
    }
    const start = ev.start_date;
    const end = ev.end_date || ev.start_date;
    if (opts.window === "today") {
      return start <= todayParts.iso && end >= todayParts.iso;
    }
    if (opts.window === "week") {
      return start <= weekRange.endIso && end >= weekRange.startIso;
    }
    if (opts.window === "month") {
      return start.slice(0, 7) <= monthPrefix && end.slice(0, 7) >= monthPrefix;
    }
    if (opts.window === "upcoming") {
      return end >= todayParts.iso;
    }
    return true;
  });
}

export function saveCalendarEvent(
  input: {
    id?: string;
    branch_id: string | null;
    academic_year?: string;
    title: string;
    start_date: string;
    end_date: string;
    start_time?: string | null;
    end_time?: string | null;
    event_type: CalendarEventType;
    audience: string;
    class_ids?: string[];
    organizer: string;
    organizer_user_id?: string | null;
    location?: string;
    description?: string;
    instructions?: string;
    status?: "published" | "draft";
    is_ptm?: boolean;
  },
  actorCtx?: StaffActorContext,
): CalendarEvent {
  const actor = assertStaffActor({
    actor: actorCtx ?? (input.organizer_user_id ? { userId: input.organizer_user_id } : undefined),
    permission: "manage_events",
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  const row: CalendarEvent = {
    id: input.id ?? makeUuid(),
    branch_id: input.branch_id,
    academic_year: input.academic_year ?? "2026-27",
    title: input.title.trim(),
    start_date: input.start_date,
    end_date: input.end_date || input.start_date,
    start_time: input.start_time ?? null,
    end_time: input.end_time ?? null,
    event_type: input.event_type,
    audience: input.audience.trim() || "All Branch Classes",
    class_ids: input.class_ids ?? [],
    organizer: input.organizer,
    organizer_user_id: actor.userId,
    location: input.location?.trim(),
    description: input.description?.trim(),
    instructions: input.instructions?.trim(),
    status: input.status ?? "published",
    is_ptm: Boolean(input.is_ptm || input.event_type === "PTM"),
    created_at: now,
  };

  erpRepo.updateDatabase((db) => {
    const idx = db.tables.calendar_events.findIndex((e) => e.id === row.id);
    if (idx >= 0) {
      const existing = db.tables.calendar_events[idx]!;
      if (existing.branch_id === null && erpRepo.getAuthorizedBranchIds(actor.userId) !== null) {
        throw new Error("Cross-branch organization event modification denied.");
      }
      if (existing.branch_id && !erpRepo.canAccessBranch(actor.userId, existing.branch_id)) {
        throw new Error("Cross-branch event modification denied.");
      }
      row.created_at = existing.created_at;
      db.tables.calendar_events[idx] = row;
    } else {
      db.tables.calendar_events.push(row);
    }

    if (row.status !== "draft") {
      const timeWindow =
        row.start_time && row.end_time
          ? ` (${row.start_time}–${row.end_time})`
          : row.start_time
            ? ` (${row.start_time})`
            : "";
      db.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: row.branch_id,
        user_id: null,
        target_roles: [
          "student",
          "parent",
          "teacher",
          "campus_admin",
          "system_admin",
          "ceo",
          "hr_admin",
          "security_staff",
        ],
        category: "event",
        title: row.is_ptm ? `PTM Posted: ${row.title}` : `Event Added: ${row.title}`,
        message: `${row.start_date}${row.end_date !== row.start_date ? ` to ${row.end_date}` : ""}${timeWindow} · ${row.audience}`,
        link_to: "/calendar",
        entity_id: row.id,
        read_by: [],
        created_at: now,
      });
    }
  });

  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    entity_type: "calendar_event",
    entity_id: row.id,
    action: input.id ? "event_updated" : "event_created",
    summary: `${input.id ? "Updated" : "Published"} ${row.event_type}: ${row.title} (${row.start_date})`,
    actor_user_id: actor.userId,
    actor_name: row.organizer,
  });

  return row;
}

export function deleteCalendarEvent(id: string, actorCtx?: StaffActorContext) {
  const dbSnapshot = erpRepo.getDatabase();
  const existing = dbSnapshot.tables.calendar_events.find((e) => e.id === id);
  const actor = assertStaffActor({
    actor: actorCtx,
    permission: "manage_events",
    branchId: existing ? existing.branch_id : undefined,
  });
  if (!existing) return;
  erpRepo.updateDatabase((db) => {
    db.tables.calendar_events = db.tables.calendar_events.filter((e) => e.id !== id);
  });
  erpRepo.recordAuditLog({
    branch_id: existing.branch_id,
    entity_type: "calendar_event",
    entity_id: existing.id,
    action: "event_deleted",
    summary: `Removed ${existing.event_type}: ${existing.title}`,
    actor_user_id: actor.userId,
    actor_name: existing.organizer,
  });
}

/* ---------------- Notifications & Preferences ---------------- */

export function emitPortalNotification(
  input: Omit<PortalNotification, "id" | "read_by" | "created_at">,
): PortalNotification {
  const row: PortalNotification = {
    ...input,
    id: makeUuid(),
    read_by: [],
    created_at: new Date().toISOString(),
  };
  erpRepo.updateDatabase((db) => {
    db.tables.notifications.unshift(row);
  });
  return row;
}

export function getNotificationPreferences(userId?: string | null): NotificationPreference {
  const db = erpRepo.getDatabase();
  if (userId) {
    const existing = (db.tables.notification_preferences ?? []).find((p) => p.user_id === userId);
    if (existing) return existing;
  }
  return {
    user_id: userId ?? "anon",
    muted_categories: [],
    in_app_enabled: true,
    updated_at: new Date().toISOString(),
  };
}

export function saveNotificationPreferences(
  userId: string,
  patch: { muted_categories?: NotificationCategory[]; in_app_enabled?: boolean },
): NotificationPreference {
  const now = new Date().toISOString();
  let saved!: NotificationPreference;
  erpRepo.updateDatabase((db) => {
    if (!db.tables.notification_preferences) db.tables.notification_preferences = [];
    const idx = db.tables.notification_preferences.findIndex((p) => p.user_id === userId);
    const current =
      idx >= 0
        ? db.tables.notification_preferences[idx]!
        : {
            user_id: userId,
            muted_categories: [] as NotificationCategory[],
            in_app_enabled: true,
            updated_at: now,
          };
    saved = {
      user_id: userId,
      muted_categories: patch.muted_categories ?? current.muted_categories,
      in_app_enabled: patch.in_app_enabled ?? current.in_app_enabled,
      updated_at: now,
    };
    if (idx >= 0) db.tables.notification_preferences[idx] = saved;
    else db.tables.notification_preferences.push(saved);
  });
  return saved;
}

export function resolveNotificationRouteForRoles(
  linkTo: string | undefined,
  roles: AppRole[],
): string | undefined {
  if (!linkTo) return undefined;
  const isStaff = roles.includes("campus_admin") || roles.includes("system_admin");
  const isTeacher = roles.includes("teacher");
  const isParent = roles.includes("parent") && !isStaff && !isTeacher;

  if (linkTo.startsWith("/parent-portal")) {
    return isParent || roles.includes("system_admin") ? linkTo : undefined;
  }
  if (linkTo === "/noticeboard") {
    if (isStaff) return "/staff-portal/notices";
    if (isTeacher) return "/teacher-portal/notices";
    if (isParent) return "/parent-portal/notifications";
    return "/noticeboard";
  }
  if (linkTo === "/homework") {
    if (isStaff) return "/staff-portal/homework";
    if (isTeacher) return "/teacher-portal/homework";
    if (isParent) return "/parent-portal/academics";
    return "/homework";
  }
  if (linkTo === "/timetable" || linkTo === "/academics") {
    if (isStaff)
      return linkTo === "/academics" ? "/staff-portal/examinations" : "/staff-portal/timetable";
    if (isTeacher)
      return linkTo === "/academics" ? "/teacher-portal/examinations" : "/teacher-portal/timetable";
    if (isParent) return "/parent-portal/academics";
    return linkTo;
  }
  if (linkTo === "/calendar" || linkTo === "/staff-portal/calendar") {
    if (isStaff) return "/staff-portal/calendar";
    if (roles.includes("ceo")) return "/ceo-portal/calendar";
    if (roles.includes("hr_admin")) return "/hr-portal/calendar";
    if (roles.includes("security_staff")) return "/security-portal/calendar";
    if (isTeacher) return "/teacher-portal/calendar";
    if (isParent) return "/calendar";
    return "/calendar";
  }
  if (linkTo === "/fees") {
    if (isStaff) return "/staff-portal/fee-collection";
    if (isParent) return "/parent-portal/fees";
    return "/fees";
  }
  if (linkTo === "/bus") {
    if (isStaff) return "/staff-portal/transport";
    if (isParent) return "/parent-portal/transport";
    return "/bus";
  }
  if (linkTo === "/documents") {
    if (isStaff) return "/staff-portal/publications";
    if (isParent) return "/parent-portal/documents";
    return "/documents";
  }
  if (linkTo === "/staff-portal/admissions" || linkTo === "/staff-portal/enquiry") {
    if (isStaff) return "/staff-portal/enquiry";
    if (isTeacher) return "/teacher-portal/enquiry";
    return undefined;
  }
  return linkTo;
}

export function listNotificationsForUser(opts: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  respectPreferences?: boolean;
  category?: NotificationCategory | "all";
}): (PortalNotification & { isRead: boolean })[] {
  const db = erpRepo.getDatabase();
  const branchScope = resolveBranchScope(opts.userId, opts.branchId);
  const respectPrefs = opts.respectPreferences !== false;
  const prefs = respectPrefs && opts.userId ? getNotificationPreferences(opts.userId) : null;
  if (prefs && !prefs.in_app_enabled) return [];

  return (db.tables.notifications ?? [])
    .filter((n) => {
      if (n.user_id && opts.userId && n.user_id !== opts.userId) return false;
      if (n.user_id && !opts.userId) return false;
      if (n.branch_id && branchScope !== null && !branchScope.includes(n.branch_id)) return false;
      if (n.target_roles.length > 0 && opts.roles.length > 0) {
        if (!n.target_roles.some((r) => opts.roles.includes(r))) return false;
      }
      if (prefs && prefs.muted_categories.includes(n.category)) return false;
      if (opts.category && opts.category !== "all" && n.category !== opts.category) return false;
      return true;
    })
    .map((n) => ({
      ...n,
      isRead: Boolean(opts.userId && n.read_by.includes(opts.userId)),
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function markNotificationRead(notificationId: string, userId: string) {
  erpRepo.updateDatabase((db) => {
    const n = db.tables.notifications.find((x) => x.id === notificationId);
    if (n && !n.read_by.includes(userId)) {
      n.read_by.push(userId);
    }
  });
}

export function markAllNotificationsRead(
  userId: string,
  roles: AppRole[],
  branchId?: string | null,
) {
  const visible = listNotificationsForUser({
    userId,
    roles,
    branchId,
    respectPreferences: false,
  });
  const ids = new Set(visible.map((n) => n.id));
  erpRepo.updateDatabase((db) => {
    for (const n of db.tables.notifications) {
      if (ids.has(n.id) && !n.read_by.includes(userId)) {
        n.read_by.push(userId);
      }
    }
  });
}

/* ---------------- Admissions Enquiries & Follow-ups (Delegated to admissions-api) ---------------- */

export function listEnquiries(opts: {
  userId?: string | null;
  branchId?: string | null;
  roles?: AppRole[];
}): AdmissionEnquiry[] {
  return listEnquiriesFiltered({
    userId: opts.userId,
    branchId: opts.branchId,
    roles: opts.roles,
  });
}

export function listEnquiryFollowUps(opts: {
  userId?: string | null;
  branchId?: string | null;
  enquiryId?: string;
  roles?: AppRole[];
}): EnquiryFollowUp[] {
  const categorized = listFollowUpsCategorized({
    userId: opts.userId,
    branchId: opts.branchId,
    enquiryId: opts.enquiryId,
    roles: opts.roles,
  });
  return categorized.history;
}

export function saveEnquiry(
  input: {
    id?: string;
    branch_id: string;
    academic_year: string;
    student_name: string;
    applying_grade: string;
    parent_name: string;
    parent_phone: string;
    parent_email: string;
    source: EnquirySource;
    enquiry_date: string;
    status: EnquiryStatus;
    assigned_to: string;
    next_followup_date?: string | null;
    previous_school?: string | null;
    notes: string;
    allowDuplicate?: boolean;
  },
  actorCtx?: StaffActorContext,
): AdmissionEnquiry {
  return saveEnquiryRecord(input, actorCtx);
}

export function addEnquiryFollowUp(
  input: {
    enquiry_id: string;
    branch_id: string;
    followup_date: string;
    followup_time?: string | null;
    next_followup_date: string | null;
    mode: "Call" | "Campus Visit" | "Email" | "Message";
    summary: string;
    outcome?: string | null;
    status_after: EnquiryStatus;
    recorded_by: string;
  },
  actorCtx?: StaffActorContext,
): EnquiryFollowUp {
  return addEnquiryFollowUpRecord(input, actorCtx);
}

/* ---------------- Classwork, Diary & Magical Moments ---------------- */

export function listClasswork(classId?: string, actorCtx?: StaffActorContext): ClassworkEntry[] {
  const scope = getReadableBranchScope(actorCtx);
  const db = erpRepo.getDatabase();
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  return (db.tables.classwork ?? [])
    .filter((entry) => {
      if (classId && entry.class_id !== classId) return false;
      if (scope.isStudentOnly && entry.status === "draft") return false;
      if (scope.userId) {
        const cls = classMap.get(entry.class_id);
        const branch = entry.branch_id ?? cls?.campus_id;
        if (scope.branchScope !== null && branch && !scope.branchScope.includes(branch))
          return false;
        if (
          scope.isStudentOnly &&
          scope.studentClassId &&
          entry.class_id !== scope.studentClassId
        ) {
          return false;
        }
        if (
          !scope.isStudentOnly &&
          !scope.canViewAllBranchClasses &&
          scope.assignedClassIds.size > 0 &&
          !scope.assignedClassIds.has(entry.class_id)
        ) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
}

export function saveClasswork(
  input: Omit<ClassworkEntry, "id" | "created_at" | "updated_at"> & { id?: string },
  actorCtx?: StaffActorContext,
): ClassworkEntry {
  assertStaffActor({
    actor: actorCtx ?? (input.teacher_id ? { userId: input.teacher_id } : undefined),
    permission: "manage_classwork",
    branchId: input.branch_id,
    classId: input.class_id,
    requireAssignedClass: true,
  });
  const now = new Date().toISOString();
  const row: ClassworkEntry = {
    ...input,
    status: input.status ?? "published",
    id: input.id ?? makeUuid(),
    created_at: now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.classwork.findIndex((x) => x.id === row.id);
    if (idx >= 0) {
      row.created_at = db.tables.classwork[idx]!.created_at;
      db.tables.classwork[idx] = row;
    } else {
      db.tables.classwork.unshift(row);
    }
  });
  return row;
}

export function deleteClasswork(id: string, actorCtx?: StaffActorContext) {
  const existing = erpRepo.getDatabase().tables.classwork.find((x) => x.id === id);
  assertStaffActor({
    actor: actorCtx,
    permission: "manage_classwork",
    branchId: existing?.branch_id,
    classId: existing?.class_id,
    requireAssignedClass: true,
  });
  if (!existing) return;
  erpRepo.updateDatabase((db) => {
    db.tables.classwork = db.tables.classwork.filter((x) => x.id !== id);
  });
}

export function listDiaryEntries(classId?: string, actorCtx?: StaffActorContext): DiaryEntry[] {
  const scope = getReadableBranchScope(actorCtx);
  const db = erpRepo.getDatabase();
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  return (db.tables.diary_entries ?? [])
    .filter((d) => {
      if (classId && d.class_id !== classId) return false;
      if (scope.isStudentOnly) {
        if (d.status === "draft") return false;
        if (d.student_id && scope.studentId && d.student_id !== scope.studentId) return false;
      }
      if (scope.userId) {
        const cls = classMap.get(d.class_id);
        const branch = d.branch_id ?? cls?.campus_id;
        if (scope.branchScope !== null && branch && !scope.branchScope.includes(branch))
          return false;
        if (scope.isStudentOnly && scope.studentClassId && d.class_id !== scope.studentClassId) {
          return false;
        }
        if (
          !scope.isStudentOnly &&
          !scope.canViewAllBranchClasses &&
          scope.assignedClassIds.size > 0 &&
          !scope.assignedClassIds.has(d.class_id)
        ) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
}

export function saveDiaryEntry(
  input: Omit<DiaryEntry, "id" | "created_at"> & { id?: string },
  actorCtx?: StaffActorContext,
): DiaryEntry {
  assertStaffActor({
    actor: actorCtx ?? (input.teacher_id ? { userId: input.teacher_id } : undefined),
    permission: "manage_diary",
    branchId: input.branch_id,
    classId: input.class_id,
    requireAssignedClass: true,
  });
  const now = new Date().toISOString();
  const row: DiaryEntry = {
    ...input,
    status: input.status ?? "published",
    attachments: input.attachments ?? [],
    id: input.id ?? makeUuid(),
    created_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.diary_entries.findIndex((x) => x.id === row.id);
    if (idx >= 0) {
      row.created_at = db.tables.diary_entries[idx]!.created_at;
      db.tables.diary_entries[idx] = row;
    } else {
      db.tables.diary_entries.unshift(row);
    }
  });
  return row;
}

export function deleteDiaryEntry(id: string, actorCtx?: StaffActorContext) {
  const existing = erpRepo.getDatabase().tables.diary_entries.find((x) => x.id === id);
  assertStaffActor({
    actor: actorCtx,
    permission: "manage_diary",
    branchId: existing?.branch_id,
    classId: existing?.class_id,
    requireAssignedClass: true,
  });
  if (!existing) return;
  erpRepo.updateDatabase((db) => {
    db.tables.diary_entries = db.tables.diary_entries.filter((x) => x.id !== id);
  });
}

export function listMagicalMoments(
  classId?: string,
  actorCtx?: StaffActorContext,
): MagicalMoment[] {
  const scope = getReadableBranchScope(actorCtx);
  const db = erpRepo.getDatabase();
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  return (db.tables.magical_moments ?? [])
    .filter((m) => {
      if (classId && m.class_id !== classId) return false;
      if (scope.isStudentOnly) {
        const effStatus = m.status ?? "published";
        if (effStatus !== "published") return false;
        if (m.privacy_scope === "staff_only") return false;
      }
      if (scope.userId) {
        const cls = classMap.get(m.class_id);
        const branch = m.branch_id ?? cls?.campus_id;
        if (scope.branchScope !== null && branch && !scope.branchScope.includes(branch))
          return false;
        if (scope.isStudentOnly && scope.studentClassId && m.class_id !== scope.studentClassId) {
          return false;
        }
        if (
          !scope.isStudentOnly &&
          !scope.canViewAllBranchClasses &&
          scope.assignedClassIds.size > 0 &&
          !scope.assignedClassIds.has(m.class_id)
        ) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at));
}

export function saveMagicalMoment(
  input: Omit<MagicalMoment, "id" | "created_at"> & { id?: string },
  actorCtx?: StaffActorContext,
): MagicalMoment {
  assertStaffActor({
    actor: actorCtx ?? (input.teacher_id ? { userId: input.teacher_id } : undefined),
    permission: "manage_magical_moments",
    branchId: input.branch_id,
    classId: input.class_id,
    requireAssignedClass: true,
  });
  const now = new Date().toISOString();
  const status = input.status ?? "published";
  const row: MagicalMoment = {
    ...input,
    status,
    id: input.id ?? makeUuid(),
    created_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.magical_moments.findIndex((x) => x.id === row.id);
    if (idx >= 0) {
      row.created_at = db.tables.magical_moments[idx]!.created_at;
      db.tables.magical_moments[idx] = row;
    } else {
      db.tables.magical_moments.unshift(row);
    }
  });
  return row;
}

export function approveMagicalMoment(
  id: string,
  approverName: string,
  actorCtx?: StaffActorContext,
): MagicalMoment {
  const existing = erpRepo.getDatabase().tables.magical_moments.find((x) => x.id === id);
  if (!existing) throw new Error("Magical Moment not found.");
  assertStaffActor({
    actor: actorCtx,
    permission: "manage_magical_moments",
    branchId: existing.branch_id,
    classId: existing.class_id,
    requireAssignedClass: true,
  });
  const now = new Date().toISOString();
  let updated!: MagicalMoment;
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.magical_moments.findIndex((x) => x.id === id);
    if (idx >= 0) {
      updated = {
        ...db.tables.magical_moments[idx]!,
        status: "published",
        approved_by: approverName,
        approved_at: now,
      };
      db.tables.magical_moments[idx] = updated;
    }
  });
  return updated;
}

export function deleteMagicalMoment(id: string, actorCtx?: StaffActorContext) {
  const existing = erpRepo.getDatabase().tables.magical_moments.find((x) => x.id === id);
  assertStaffActor({
    actor: actorCtx,
    permission: "manage_magical_moments",
    branchId: existing?.branch_id,
    classId: existing?.class_id,
    requireAssignedClass: true,
  });
  if (!existing) return;
  erpRepo.updateDatabase((db) => {
    db.tables.magical_moments = db.tables.magical_moments.filter((x) => x.id !== id);
  });
}

/* ---------------- School Event Gallery Albums ---------------- */

export function listGalleryAlbums(opts?: {
  branchId?: string | null;
  includeDrafts?: boolean;
  actorCtx?: StaffActorContext;
}): GalleryAlbum[] {
  const scope = getReadableBranchScope(opts?.actorCtx);
  const branchScope = resolveBranchScope(scope.userId, opts?.branchId);
  const db = erpRepo.getDatabase();
  const canSeeUnpublished =
    opts?.includeDrafts !== undefined ? opts.includeDrafts : !scope.isStudentOnly;

  return (db.tables.gallery_albums ?? [])
    .filter((album) => {
      if (branchScope !== null && !branchScope.includes(album.branch_id)) return false;
      if (scope.isStudentOnly) {
        if (album.status !== "published") return false;
        if (album.privacy_scope === "staff_only") return false;
        if (
          album.privacy_scope === "class_only" &&
          scope.studentClassId &&
          album.class_ids.length > 0 &&
          !album.class_ids.includes(scope.studentClassId)
        ) {
          return false;
        }
      } else if (!canSeeUnpublished && album.status !== "published") {
        return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        b.event_date.localeCompare(a.event_date) || b.created_at.localeCompare(a.created_at),
    );
}

export function listPublishedGalleryForStudent(
  _studentId: string,
  classId: string,
  branchId?: string | null,
): GalleryAlbum[] {
  const db = erpRepo.getDatabase();
  return (db.tables.gallery_albums ?? [])
    .filter((album) => {
      if (album.status !== "published") return false;
      if (album.privacy_scope === "staff_only") return false;
      if (branchId && album.branch_id !== branchId) return false;
      if (
        album.privacy_scope === "class_only" &&
        album.class_ids.length > 0 &&
        !album.class_ids.includes(classId)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.event_date.localeCompare(a.event_date));
}

export function saveGalleryAlbum(
  input: Omit<GalleryAlbum, "id" | "created_at" | "updated_at"> & { id?: string },
  actorCtx?: StaffActorContext,
): GalleryAlbum {
  const actor = assertStaffActor({
    actor: actorCtx ?? (input.created_by ? { userId: input.created_by } : undefined),
    permission: "manage_magical_moments",
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  const row: GalleryAlbum = {
    ...input,
    id: input.id ?? makeUuid(),
    cover_media: input.cover_media ?? input.media[0] ?? null,
    created_by: input.created_by ?? actor.userId,
    created_at: now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    if (!db.tables.gallery_albums) db.tables.gallery_albums = [];
    const idx = db.tables.gallery_albums.findIndex((a) => a.id === row.id);
    if (idx >= 0) {
      row.created_at = db.tables.gallery_albums[idx]!.created_at;
      db.tables.gallery_albums[idx] = row;
    } else {
      db.tables.gallery_albums.unshift(row);
    }
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    entity_type: "gallery_album",
    entity_id: row.id,
    action: input.id ? "album_updated" : "album_created",
    summary: `${input.id ? "Updated" : "Created"} gallery album "${row.title}" (${row.status}, ${row.privacy_scope})`,
    actor_user_id: actor.userId,
    actor_name: row.created_by_name,
  });
  return row;
}

export function approveGalleryAlbum(
  id: string,
  approverName: string,
  actorCtx?: StaffActorContext,
): GalleryAlbum {
  const existing = (erpRepo.getDatabase().tables.gallery_albums ?? []).find((a) => a.id === id);
  if (!existing) throw new Error("Gallery album not found.");
  const actor = assertStaffActor({
    actor: actorCtx,
    permission: "manage_magical_moments",
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  let updated!: GalleryAlbum;
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.gallery_albums.findIndex((a) => a.id === id);
    if (idx >= 0) {
      updated = {
        ...db.tables.gallery_albums[idx]!,
        status: "published",
        approved_by: approverName,
        approved_at: now,
        updated_at: now,
      };
      db.tables.gallery_albums[idx] = updated;
    }
  });
  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "gallery_album",
    entity_id: updated.id,
    action: "album_approved",
    summary: `Approved & published gallery album "${updated.title}"`,
    actor_user_id: actor.userId,
    actor_name: approverName,
  });
  return updated;
}

export function deleteGalleryAlbum(id: string, actorCtx?: StaffActorContext) {
  const existing = (erpRepo.getDatabase().tables.gallery_albums ?? []).find((a) => a.id === id);
  const actor = assertStaffActor({
    actor: actorCtx,
    permission: "manage_magical_moments",
    branchId: existing?.branch_id,
  });
  if (!existing) return;
  erpRepo.updateDatabase((db) => {
    db.tables.gallery_albums = (db.tables.gallery_albums ?? []).filter((a) => a.id !== id);
  });
  erpRepo.recordAuditLog({
    branch_id: existing.branch_id,
    entity_type: "gallery_album",
    entity_id: existing.id,
    action: "album_deleted",
    summary: `Removed gallery album "${existing.title}"`,
    actor_user_id: actor.userId,
    actor_name: existing.created_by_name,
  });
}

/* ---------------- Assessments & CCE Config ---------------- */

export function listAssessments(classId?: string, actorCtx?: StaffActorContext): Assessment[] {
  const scope = getReadableBranchScope(actorCtx);
  const db = erpRepo.getDatabase();
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  return (db.tables.assessments ?? [])
    .filter((a) => {
      if (classId && a.class_id !== classId) return false;
      if (scope.isStudentOnly && a.status === "draft") return false;
      if (scope.userId) {
        const cls = classMap.get(a.class_id);
        const branch = a.branch_id ?? cls?.campus_id;
        if (scope.branchScope !== null && branch && !scope.branchScope.includes(branch))
          return false;
        if (
          !scope.isStudentOnly &&
          !scope.canViewAllBranchClasses &&
          scope.assignedClassIds.size > 0 &&
          !scope.assignedClassIds.has(a.class_id)
        ) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function saveAssessment(
  input: Omit<Assessment, "id" | "created_at"> & { id?: string },
  actorCtx?: StaffActorContext,
): Assessment {
  assertStaffActor({
    actor: actorCtx ?? (input.teacher_id ? { userId: input.teacher_id } : undefined),
    permission: "manage_assessments",
    branchId: input.branch_id,
    classId: input.class_id,
    requireAssignedClass: true,
  });
  const now = new Date().toISOString();
  const row: Assessment = {
    ...input,
    id: input.id ?? makeUuid(),
    created_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.assessments.findIndex((a) => a.id === row.id);
    if (idx >= 0) {
      row.created_at = db.tables.assessments[idx]!.created_at;
      db.tables.assessments[idx] = row;
    } else {
      db.tables.assessments.unshift(row);
    }
  });
  return row;
}

export function deleteAssessment(id: string, actorCtx?: StaffActorContext) {
  const existing = erpRepo.getDatabase().tables.assessments.find((a) => a.id === id);
  assertStaffActor({
    actor: actorCtx,
    permission: "manage_assessments",
    branchId: existing?.branch_id,
    classId: existing?.class_id,
    requireAssignedClass: true,
  });
  if (!existing) return;
  erpRepo.updateDatabase((db) => {
    db.tables.assessments = db.tables.assessments.filter((a) => a.id !== id);
    db.tables.assessment_results = (db.tables.assessment_results ?? []).filter(
      (r) => r.assessment_id !== id,
    );
  });
}

export function listAssessmentResults(
  assessmentId: string,
  actorCtx?: StaffActorContext,
): AssessmentResult[] {
  const db = erpRepo.getDatabase();
  const asm = db.tables.assessments.find((a) => a.id === assessmentId);
  if (asm) {
    assertStaffActor({
      actor: actorCtx,
      permission: "manage_assessments",
      branchId: asm.branch_id,
      classId: asm.class_id,
      requireAssignedClass: true,
    });
  }
  return (db.tables.assessment_results ?? []).filter((r) => r.assessment_id === assessmentId);
}

export function saveAssessmentResultsBatch(
  assessmentId: string,
  entries: {
    student_id: string;
    marks_obtained: number | null;
    submission_status: AssessmentResult["submission_status"];
    remarks: string;
    updated_by: string;
  }[],
  actorCtx?: StaffActorContext,
) {
  const asm = erpRepo.getDatabase().tables.assessments.find((a) => a.id === assessmentId);
  if (!asm) throw new Error("Assessment not found.");
  assertStaffActor({
    actor: actorCtx,
    permission: "manage_assessments",
    branchId: asm.branch_id,
    classId: asm.class_id,
    requireAssignedClass: true,
  });
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    const list = db.tables.assessment_results;
    for (const e of entries) {
      const idx = list.findIndex(
        (r) => r.assessment_id === assessmentId && r.student_id === e.student_id,
      );
      const row: AssessmentResult = {
        id: idx >= 0 ? list[idx]!.id : makeUuid(),
        assessment_id: assessmentId,
        student_id: e.student_id,
        marks_obtained: e.marks_obtained,
        submission_status: e.submission_status,
        remarks: e.remarks,
        updated_by: e.updated_by,
        updated_at: now,
      };
      if (idx >= 0) list[idx] = row;
      else list.push(row);
    }
    const targetAsm = db.tables.assessments.find((a) => a.id === assessmentId);
    if (targetAsm && entries.some((e) => e.submission_status === "graded")) {
      targetAsm.status = "completed";
    }
  });
}

export function getCceConfigRule(branchId: string, actorCtx?: StaffActorContext): CceConfigRule {
  const actorUserId = actorCtx?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  if (actorUserId && branchId && !erpRepo.canAccessBranch(actorUserId, branchId)) {
    throw new Error("Forbidden: cross-branch CCE configuration access denied.");
  }
  const db = erpRepo.getDatabase();
  const found =
    (db.tables.cce_config_rules ?? []).find((r) => r.branch_id === branchId) ??
    db.tables.cce_config_rules?.[0];
  if (found) return found;
  return {
    id: makeUuid(),
    branch_id: branchId,
    academic_year: "2026-27",
    name: "Default CCE Rules",
    fa_max: 20,
    sa_max: 100,
    sa_weight_pct: 60,
    co_scholastic_areas: [
      "Discipline",
      "Art Education",
      "Work Education",
      "Health & PE",
      "Life Skills",
      "Values",
      "Participation",
    ],
    grade_bands: [
      { min_pct: 91, letter: "A+", points: 10, descriptor: "Outstanding" },
      { min_pct: 81, letter: "A", points: 9, descriptor: "Excellent" },
      { min_pct: 71, letter: "B+", points: 8, descriptor: "Very Good" },
      { min_pct: 61, letter: "B", points: 7, descriptor: "Good" },
      { min_pct: 51, letter: "C+", points: 6, descriptor: "Fair" },
      { min_pct: 41, letter: "C", points: 5, descriptor: "Average" },
      { min_pct: 33, letter: "D", points: 4, descriptor: "Needs Support" },
      { min_pct: 0, letter: "E", points: 2, descriptor: "Remedial Attention" },
    ],
    updated_by: "System",
    updated_at: new Date().toISOString(),
  };
}

export function saveCceConfigRule(
  rule: CceConfigRule,
  actorCtx?: StaffActorContext,
): CceConfigRule {
  const actor = assertStaffActor({
    actor: actorCtx,
    permission: "manage_cce",
    branchId: rule.branch_id,
  });
  const updated = { ...rule, updated_at: new Date().toISOString() };
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.cce_config_rules.findIndex((r) => r.id === updated.id);
    if (idx >= 0) db.tables.cce_config_rules[idx] = updated;
    else db.tables.cce_config_rules.push(updated);
  });
  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    entity_type: "cce_config",
    entity_id: updated.id,
    action: "cce_rule_updated",
    summary: `Updated CCE rule "${updated.name}" (FA max ${updated.fa_max}, SA max ${updated.sa_max}, weight ${updated.sa_weight_pct}%)`,
    actor_user_id: actor.userId,
    actor_name: updated.updated_by,
  });
  return updated;
}

/* ---------------- Curriculum / Syllabus Topic Creation ---------------- */

export function createLessonPlanTopic(
  input: {
    classId: string;
    subject: string;
    academicYear?: string;
    unitName?: string | null;
    chapter: string;
    topic: string;
    learningObjectives?: string | null;
    expectedDate: string | null;
    remarks?: string | null;
    attachments?: StoredAttachmentMeta[];
    publishedToStudents?: boolean;
  },
  actorCtx?: StaffActorContext,
) {
  assertStaffActor({
    actor: actorCtx,
    permission: "manage_curriculum",
    classId: input.classId,
    requireAssignedClass: true,
  });
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    let plan = db.tables.lesson_plans.find(
      (p) => p.class_id === input.classId && p.subject === input.subject,
    );
    if (!plan) {
      plan = {
        id: makeUuid(),
        class_id: input.classId,
        staff_id: null,
        subject: input.subject,
        academic_year: input.academicYear ?? "2026-27",
        created_at: now,
        updated_at: now,
      };
      db.tables.lesson_plans.push(plan);
    }
    const existingTopics = db.tables.lesson_plan_topics.filter((t) => t.plan_id === plan!.id);
    db.tables.lesson_plan_topics.push({
      id: makeUuid(),
      plan_id: plan.id,
      unit_name: input.unitName?.trim() || null,
      chapter: input.chapter.trim(),
      topic: input.topic.trim(),
      learning_objectives: input.learningObjectives?.trim() || null,
      expected_date: input.expectedDate,
      completed: false,
      completed_on: null,
      remarks: input.remarks?.trim() || null,
      attachments: input.attachments ?? [],
      published_to_students: input.publishedToStudents ?? true,
      sort_order: existingTopics.length + 1,
      updated_at: now,
    });
  });
}

/* ---------------- Fee Setup & Fee Collection ---------------- */

export function listFeeData(opts: {
  userId?: string | null;
  branchId?: string | null;
  roles?: AppRole[];
}) {
  const actor = assertStaffActor({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: "manage_fees",
  });
  const db = erpRepo.getDatabase();
  const branchScope = resolveBranchScope(actor.userId, opts.branchId);
  const structures = (db.tables.fee_structures ?? []).filter(
    (f) => branchScope === null || branchScope.includes(f.branch_id),
  );
  const transactions = (db.tables.fee_transactions ?? []).filter(
    (t) => branchScope === null || branchScope.includes(t.branch_id),
  );
  return { structures, transactions };
}

export function listStudentFees(
  studentId: string,
  branchId?: string | null,
): { structures: FeeStructureItem[]; transactions: FeeTransaction[] } {
  const db = erpRepo.getDatabase();
  const student = db.tables.students.find((s) => s.id === studentId);
  const cls = student ? db.tables.classes.find((c) => c.id === student.class_id) : undefined;
  const effectiveBranch = branchId ?? student?.campus_id ?? cls?.campus_id ?? null;

  const structures = (db.tables.fee_structures ?? []).filter((f) => {
    if (!f.active) return false;
    if (effectiveBranch && f.branch_id !== effectiveBranch) return false;
    return true;
  });
  const transactions = (db.tables.fee_transactions ?? []).filter((t) => {
    if (t.student_id !== studentId) return false;
    if (effectiveBranch && t.branch_id !== effectiveBranch) return false;
    return true;
  });
  return { structures, transactions };
}

export function saveFeeStructure(
  input: Omit<FeeStructureItem, "id" | "updated_at"> & {
    id?: string;
    edited_by?: string;
    edit_summary?: string;
  },
  actorCtx?: StaffActorContext,
): FeeStructureItem {
  const actor = assertStaffActor({
    actor: actorCtx,
    permission: "manage_fees",
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  const existing = input.id
    ? (erpRepo.getDatabase().tables.fee_structures ?? []).find((s) => s.id === input.id)
    : undefined;
  const actorName = input.edited_by || erpRepo.getProfile(actor.userId)?.full_name || "Admin";
  const editHistory = [...(existing?.edit_history ?? input.edit_history ?? [])];
  if (existing) {
    editHistory.unshift({
      edited_at: now,
      edited_by: actorName,
      summary:
        input.edit_summary ||
        `Updated ${input.head_name} (${input.grade_band}) to ₹${input.amount_inr.toLocaleString("en-IN")}`,
    });
  }

  const row: FeeStructureItem = {
    id: input.id ?? makeUuid(),
    branch_id: input.branch_id,
    academic_year: input.academic_year,
    grade_band: input.grade_band,
    head_name: input.head_name,
    category: input.category ?? existing?.category ?? "Tuition",
    frequency: input.frequency,
    installment_rule: input.installment_rule ?? existing?.installment_rule,
    applicable_group: input.applicable_group ?? existing?.applicable_group ?? "All Students",
    amount_inr: input.amount_inr,
    due_date: input.due_date,
    effective_from: input.effective_from ?? existing?.effective_from ?? null,
    effective_to: input.effective_to ?? existing?.effective_to ?? null,
    active: input.active,
    school_approved: input.school_approved ?? existing?.school_approved ?? false,
    approval_note:
      input.approval_note ??
      existing?.approval_note ??
      "Sample fee head · pending final school approval",
    edit_history: editHistory,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.fee_structures.findIndex((s) => s.id === row.id);
    if (idx >= 0) db.tables.fee_structures[idx] = row;
    else db.tables.fee_structures.unshift(row);

    // Keep unified fee_plans in sync when legacy saveFeeStructure is called
    const plans = (db.tables.fee_plans ??= []);
    const planId = row.id.startsWith("fs-") ? row.id.replace(/^fs-/, "fp-") : `fp-${row.id}`;
    const existingPlanIdx = plans.findIndex((p) => p.id === planId);
    const catName = row.category ?? "Tuition";
    const catRow = (db.tables.finance_configs?.[0]?.categories ?? []).find(
      (c) => c.name.toLowerCase() === catName.toLowerCase(),
    );
    const existingPlan = existingPlanIdx >= 0 ? plans[existingPlanIdx] : undefined;
    const syncedPlan = {
      id: planId,
      branch_id: row.branch_id,
      academic_year: row.academic_year,
      name: row.head_name,
      fee_category_id: catRow?.id ?? "fcat-tuition",
      category_name: catName,
      grade_band: row.grade_band,
      class_ids: existingPlan?.class_ids ?? [],
      section_labels: existingPlan?.section_labels ?? [],
      student_category: row.applicable_group ?? "All Students",
      applicable_group: row.applicable_group ?? "All Students",
      applicable_student_ids: existingPlan?.applicable_student_ids ?? [],
      frequency: ((row.frequency as string) === "One-Time" ? "One-time" : row.frequency) as
        "One-time" | "Monthly" | "Quarterly" | "Term" | "Annual",
      amount_inr: row.amount_inr,
      schedule_type: existingPlan?.schedule_type ?? ("full_year" as const),
      installments:
        existingPlan?.installments && existingPlan.amount_inr === row.amount_inr
          ? existingPlan.installments
          : [
              {
                id: `${planId}-inst-1`,
                label: row.installment_rule || `${row.frequency} Schedule`,
                due_date: row.due_date,
                amount_inr: row.amount_inr,
                sequence: 1,
              },
            ],
      compulsory: existingPlan?.compulsory ?? true,
      installments_permitted: existingPlan?.installments_permitted ?? row.frequency !== "Annual",
      partial_payment_permitted: existingPlan?.partial_payment_permitted ?? true,
      refundable: existingPlan?.refundable ?? false,
      recurring: existingPlan?.recurring ?? row.frequency !== "Annual",
      effective_from: row.effective_from ?? null,
      effective_to: row.effective_to ?? null,
      active: row.active,
      archived: existingPlan?.archived ?? !row.active,
      school_approved: Boolean(row.school_approved),
      approval_note: row.approval_note ?? "Sample fee head · pending final school approval",
      edit_history: row.edit_history ?? [],
      created_by: existingPlan?.created_by ?? actorName,
      created_at: existingPlan?.created_at ?? now,
      updated_at: now,
    };
    if (existingPlanIdx >= 0) plans[existingPlanIdx] = syncedPlan;
    else plans.unshift(syncedPlan);
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    entity_type: "fee_structure",
    entity_id: row.id,
    action: existing ? "fee_structure_updated" : "fee_structure_created",
    summary: `${existing ? "Updated" : "Created"} fee head "${row.head_name}" (${row.grade_band}) · ₹${row.amount_inr}`,
    actor_user_id: actor.userId,
    actor_name: actorName,
  });
  return row;
}

export function recordFeePayment(
  input: Omit<FeeTransaction, "id" | "receipt_no">,
  actorCtx?: StaffActorContext,
): FeeTransaction {
  const result = collectFeePayment(
    {
      branch_id: input.branch_id,
      academic_year: input.academic_year || "2026-27",
      student_id: input.student_id,
      obligation_id: input.obligation_id ?? null,
      installment_id: input.installment_id ?? null,
      head_name: input.head_name,
      category_id: input.category_id ?? null,
      category_name: input.category_name ?? null,
      amount_billed: input.amount_billed ?? input.amount_inr,
      amount_inr: input.amount_inr,
      mode: input.mode,
      reference_no: input.reference_no ?? null,
      paid_on: input.paid_on ?? null,
      verification_status:
        input.verification_status === "verified" ? "verified" : "pending_verification",
      allow_advance_overpayment: true,
      notes: input.notes ?? null,
    },
    actorCtx,
  );
  return result.transaction;
}

export function verifyFeeTransaction(
  id: string,
  decision: "verified" | "rejected",
  actorName: string,
  actorCtx?: StaffActorContext,
): FeeTransaction {
  return verifyOrRejectFeePayment(
    {
      transactionId: id,
      decision,
      actorNameOverride: actorName,
    },
    actorCtx,
  );
}

export { getStudentFinancialAccount };

/* ---------------- Student Master Management ---------------- */

export function updateStudentMasterRecord(
  studentId: string,
  patch: Partial<
    Pick<
      StudentRow,
      | "full_name"
      | "class_id"
      | "roll_no"
      | "status"
      | "withdrawal_date"
      | "withdrawal_reason"
      | "transfer_certificate_no"
      | "father_name"
      | "father_phone"
      | "mother_name"
      | "mother_phone"
      | "address"
      | "house"
      | "guardian_relation"
      | "transport_route"
      | "transport_mode"
      | "academic_group"
      | "academic_year"
    >
  >,
  actorCtx?: StaffActorContext,
): StudentRow {
  const dbSnapshot = erpRepo.getDatabase();
  const existing = dbSnapshot.tables.students.find((s) => s.id === studentId);
  if (!existing) throw new Error("Student record not found.");
  const currentClass = dbSnapshot.tables.classes.find((c) => c.id === existing.class_id);
  const currentBranch = existing.campus_id ?? currentClass?.campus_id ?? undefined;

  const actor = assertStaffActor({
    actor: actorCtx,
    permission: "manage_students_master",
    branchId: currentBranch,
  });

  if (patch.roll_no !== undefined && (!Number.isFinite(patch.roll_no) || patch.roll_no <= 0)) {
    throw new Error("Roll number must be a positive number.");
  }

  let nextBranch = currentBranch;
  if (patch.class_id && patch.class_id !== existing.class_id) {
    const destClass = dbSnapshot.tables.classes.find((c) => c.id === patch.class_id);
    if (!destClass) throw new Error("Destination class not found.");
    if (!erpRepo.canAccessBranch(actor.userId, destClass.campus_id)) {
      throw new Error("Forbidden: cannot transfer student into an unauthorized branch.");
    }
    nextBranch = destClass.campus_id;
  }

  const now = new Date().toISOString();
  const actorName = erpRepo.getProfile(actor.userId)?.full_name ?? "Admin";
  let updated!: StudentRow;

  erpRepo.updateDatabase((db) => {
    const idx = db.tables.students.findIndex((s) => s.id === studentId);
    if (idx < 0) throw new Error("Student record not found.");
    updated = {
      ...db.tables.students[idx]!,
      ...patch,
      campus_id: nextBranch ?? db.tables.students[idx]!.campus_id,
      updated_at: now,
    };
    db.tables.students[idx] = updated;

    if (patch.class_id && patch.class_id !== existing.class_id) {
      const enrollments = (db.tables.student_enrollments ??= []);
      const enrIdx = enrollments.findIndex((e) => e.student_id === studentId);
      if (enrIdx >= 0) {
        enrollments[enrIdx] = {
          ...enrollments[enrIdx]!,
          class_id: patch.class_id,
        };
      } else {
        enrollments.push({
          id: makeUuid(),
          class_id: patch.class_id,
          student_id: studentId,
          created_at: now,
        });
      }
    }

    // Keep linked portal account profile & branch role assignment synchronized on name/house/class/branch updates
    if (updated.user_id) {
      const targetCls = db.tables.classes.find((c) => c.id === updated.class_id);
      const profIdx = db.tables.profiles.findIndex((p) => p.id === updated.user_id);
      if (profIdx >= 0) {
        db.tables.profiles[profIdx] = {
          ...db.tables.profiles[profIdx]!,
          full_name: updated.full_name,
          campus_id: nextBranch ?? db.tables.profiles[profIdx]!.campus_id,
          grade: targetCls
            ? `${targetCls.grade}-${targetCls.section}`
            : db.tables.profiles[profIdx]!.grade,
          house: updated.house ?? db.tables.profiles[profIdx]!.house,
          updated_at: now,
        };
      }
      if (nextBranch) {
        db.tables.user_roles = db.tables.user_roles.map((r) =>
          r.user_id === updated.user_id && (r.role === "student" || r.role === "parent")
            ? { ...r, campus_id: nextBranch, authorized_branch_ids: [nextBranch] }
            : r,
        );
      }
    }
  });

  erpRepo.recordAuditLog({
    branch_id: nextBranch ?? null,
    entity_type: "student",
    entity_id: updated.id,
    action:
      patch.status && patch.status !== existing.status
        ? `student_status_${patch.status}`
        : patch.class_id && patch.class_id !== existing.class_id
          ? "student_class_transferred"
          : "student_master_updated",
    summary: `Updated student master for ${updated.full_name} (${updated.admission_no})`,
    actor_user_id: actor.userId,
    actor_name: actorName,
  });

  const statusChangedToInactive =
    patch.status &&
    patch.status !== existing.status &&
    (patch.status === "withdrawn" || patch.status === "inactive" || patch.status === "alumni");
  const branchTransferred = Boolean(
    nextBranch && existing.campus_id && nextBranch !== existing.campus_id,
  );
  if (statusChangedToInactive || branchTransferred) {
    try {
      handleStudentLifecycleTransportSync(
        updated.id,
        branchTransferred
          ? "branch_transferred"
          : (patch.status as "withdrawn" | "inactive" | "alumni"),
        actorName,
      );
    } catch {
      // Best-effort lifecycle deactivation
    }
  }

  if (
    patch.transport_route !== undefined ||
    patch.transport_mode !== undefined ||
    statusChangedToInactive ||
    branchTransferred
  ) {
    try {
      syncStudentTransportObligation(
        { studentId: updated.id, academicYear: updated.academic_year },
        { userId: actor.userId, roles: actor.roles },
      );
    } catch {
      // Transport rule synchronization is best-effort if no rule matches
    }
  }

  return updated;
}

/* ---------------- Roster & CSV Report Export Helpers ---------------- */

export function getStaffDirectory(
  branchId?: string | null,
  actorCtx?: StaffActorContext & { includeInactive?: boolean },
): StaffMemberRow[] {
  const actorId = actorCtx?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  const scope = resolveBranchScope(actorId, branchId);
  const db = erpRepo.getDatabase();
  const nonActiveStatuses = new Set([
    "inactive",
    "resigned",
    "terminated",
    "retired",
    "suspended",
    "transferred",
  ]);
  const hrById = new Map((db.tables.hr_employees ?? []).map((e) => [e.id, e]));
  const hrByStaffId = new Map(
    (db.tables.hr_employees ?? [])
      .filter((e) => Boolean(e.staff_member_id))
      .map((e) => [e.staff_member_id!, e]),
  );
  const hrByUserId = new Map(
    (db.tables.hr_employees ?? []).filter((e) => Boolean(e.user_id)).map((e) => [e.user_id!, e]),
  );

  return (db.tables.staff_members ?? []).filter((s) => {
    if (scope !== null && !scope.includes(s.campus_id)) return false;
    if (actorCtx?.includeInactive) return true;
    if (s.status && nonActiveStatuses.has(s.status)) return false;
    const linkedHr =
      (s.employee_id ? hrById.get(s.employee_id) : undefined) ??
      hrByStaffId.get(s.id) ??
      (s.user_id ? hrByUserId.get(s.user_id) : undefined);
    if (linkedHr && nonActiveStatuses.has(linkedHr.status)) return false;
    return true;
  });
}

export function getStudentsInClasses(
  classIds?: string[],
  actorCtx?: StaffActorContext & { activeOnly?: boolean },
): StudentRow[] {
  const db = erpRepo.getDatabase();
  const actorId = actorCtx?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  const branchScope = actorId ? erpRepo.getAuthorizedBranchIds(actorId) : [];
  const classBranchMap = new Map(db.tables.classes.map((c) => [c.id, c.campus_id]));
  const set = classIds ? new Set(classIds) : null;
  return (db.tables.students ?? []).filter((s) => {
    if (actorCtx?.activeOnly && s.status && s.status !== "active") return false;
    if (set && !set.has(s.class_id)) return false;
    if (actorId && branchScope !== null) {
      const sb = s.campus_id ?? classBranchMap.get(s.class_id);
      if (sb && !branchScope.includes(sb)) return false;
    }
    return true;
  });
}

export function getClassMap(): Map<string, ClassRow> {
  const db = erpRepo.getDatabase();
  return new Map(db.tables.classes.map((c) => [c.id, c]));
}

export function sanitizeCsvCell(val: string | number | null | undefined): string {
  const raw = val == null ? "" : String(val);
  const trimmedStart = raw.replace(/^\s+/, "");
  const neutralized =
    trimmedStart.length > 0 && /^[=+\-@\t\r]/.test(trimmedStart) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function buildCsvString(
  headers: string[],
  rows: (string | number | null | undefined)[][],
): string {
  return [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(",")),
  ].join("\n");
}

export function exportRowsToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][],
) {
  const csv = buildCsvString(headers, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
