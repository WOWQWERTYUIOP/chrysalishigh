import { z } from "zod";
import { computeReconciledClassAttendance } from "@/lib/attendance-reconciliation";
import { getSchoolTimezone, getTodayInTimeZone, shiftIsoDay } from "@/lib/date-timezone";
import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import type { PermissionKey } from "@/lib/storage/types";

function resolveActingCampus(
  requested?: string | null,
  requiredPermission?: PermissionKey | PermissionKey[],
): string {
  const user = erpRepo.getCurrentUser();
  if (!user) throw new Error("Sign in required.");
  const roles = erpRepo.getUserRoleAssignments(user.id);
  const roleKeys = roles.map((r) => r.role);
  const isSystem = roleKeys.some((r) => r === "system_admin" || r === "ceo");
  const campusAdmin = roles.find((r) => r.role === "campus_admin");
  if (!isSystem && !campusAdmin) {
    throw new Error("Forbidden: campus admin access required.");
  }
  if (requiredPermission) {
    const ok = Array.isArray(requiredPermission)
      ? requiredPermission.some((perm) => hasRolePermission(roleKeys, perm))
      : hasRolePermission(roleKeys, requiredPermission);
    if (!ok) {
      throw new Error("Forbidden: missing required campus permission.");
    }
  }
  if (requested) {
    if (!erpRepo.canAccessBranch(user.id, requested)) {
      throw new Error("Forbidden: not authorized for this branch.");
    }
    return requested;
  }
  if (campusAdmin?.campus_id) return campusAdmin.campus_id;
  const branches = erpRepo.getAccessibleBranches(user.id);
  if (branches[0]?.id) return branches[0].id;
  throw new Error("No campus assigned. Ask a system admin to grant access.");
}

/* ---------------- Stats ---------------- */
export async function getCampusStats(input: { data?: { campusId?: string | null } } = {}) {
  const campusId = resolveActingCampus(input.data?.campusId ?? null, "view_dashboard");
  const db = erpRepo.getDatabase();

  const studentRoles = db.tables.user_roles.filter(
    (r) => r.role === "student" && r.campus_id === campusId,
  ).length;
  const teacherRoles = db.tables.user_roles.filter(
    (r) => r.role === "teacher" && r.campus_id === campusId,
  ).length;
  const campusClasses = db.tables.classes.filter((c) => c.campus_id === campusId);
  const classIds = new Set(campusClasses.map((c) => c.id));
  const campusStudents = db.tables.students.filter(
    (s) =>
      (!s.status || s.status === "active") &&
      (s.campus_id === campusId || (!s.campus_id && classIds.has(s.class_id))),
  ).length;
  const campusNotices = (db.tables.notice_items ?? []).filter(
    (n) =>
      (!n.campus_id || n.campus_id === campusId) &&
      n.status !== "draft" &&
      n.status !== "withdrawn",
  ).length;
  const recentHomework = db.tables.homework_items
    .filter((h) => classIds.has(h.class_id))
    .sort((a, b) =>
      String(b.assigned_date ?? b.created_at ?? "").localeCompare(
        String(a.assigned_date ?? a.created_at ?? ""),
      ),
    )
    .slice(0, 5);

  return {
    campusId,
    counts: {
      students: campusStudents || studentRoles,
      teachers: teacherRoles,
      classes: campusClasses.length,
      notices: campusNotices,
    },
    recentHomework,
  };
}

/* ---------------- List users ---------------- */
export async function listCampusUsers(input: {
  data: {
    campusId?: string | null;
    role: "student" | "teacher";
    search?: string;
    includeInactive?: boolean;
  };
}) {
  const { data } = input;
  const campusId = resolveActingCampus(data.campusId ?? null, "manage_students_master");
  const db = erpRepo.getDatabase();

  const nonActiveStatuses = new Set([
    "inactive",
    "resigned",
    "terminated",
    "retired",
    "suspended",
    "transferred",
  ]);

  const ids = new Set(
    db.tables.user_roles
      .filter((r) => r.role === data.role && r.campus_id === campusId)
      .map((r) => r.user_id),
  );
  const q = data.search?.trim().toLowerCase() ?? "";

  const users = db.tables.profiles
    .filter((p) => ids.has(p.id))
    .filter((p) => {
      if (data.role === "teacher" && !data.includeInactive) {
        const sm = db.tables.staff_members.find((s) => s.user_id === p.id);
        const hr = (db.tables.hr_employees ?? []).find((e) => e.user_id === p.id);
        if (sm?.status && nonActiveStatuses.has(sm.status)) return false;
        if (hr?.status && nonActiveStatuses.has(hr.status)) return false;
      }
      if (!q) return true;
      return (
        (p.full_name ?? "").toLowerCase().includes(q) ||
        (p.student_id ?? "").toLowerCase().includes(q)
      );
    })
    .sort((a, b) => (a.full_name ?? "").localeCompare(b.full_name ?? ""));

  return { campusId, users };
}

/* ---------------- Create user ---------------- */
const createUserSchema = z.object({
  campusId: z.string().uuid().nullable().optional(),
  role: z.enum(["student", "teacher"]),
  fullName: z.string().trim().min(2).max(120),
  email: z
    .string()
    .trim()
    .email()
    .max(255)
    .transform((v) => v.toLowerCase()),
  password: z.string().min(8).max(72),
  studentId: z.string().trim().max(48).optional(),
  grade: z.string().trim().max(24).optional(),
  house: z.string().trim().max(48).optional(),
});

export async function createCampusUser(input: { data: z.input<typeof createUserSchema> }) {
  const parsed = createUserSchema.parse(input.data);
  const campusId = resolveActingCampus(parsed.campusId ?? null, "manage_students_master");
  const user = erpRepo.createAccount({
    fullName: parsed.fullName,
    email: parsed.email,
    password: parsed.password,
    role: parsed.role,
    campusId,
    studentId: parsed.studentId,
    grade: parsed.grade,
    house: parsed.house,
  });
  return { ok: true, id: user.id, email: user.email };
}

/* ---------------- Delete user ---------------- */
export async function deleteCampusUser(input: {
  data: { campusId?: string | null; userId: string };
}) {
  const campusId = resolveActingCampus(input.data.campusId ?? null, "manage_students_master");
  const actorUser = erpRepo.getCurrentUser();
  if (actorUser?.id === input.data.userId) {
    throw new Error("Cannot delete the currently signed-in account.");
  }
  const db = erpRepo.getDatabase();
  const targetRoles = db.tables.user_roles.filter((r) => r.user_id === input.data.userId);
  const actorRoles = actorUser ? erpRepo.getUserRoles(actorUser.id) : [];
  if (
    targetRoles.some((r) => r.role === "system_admin" || r.role === "ceo") &&
    !actorRoles.includes("system_admin")
  ) {
    throw new Error(
      "Forbidden: only a system admin may delete executive or system admin accounts.",
    );
  }
  const belongs = targetRoles.some((r) => r.campus_id === campusId);
  if (!belongs) throw new Error("User is not in this campus.");
  erpRepo.deleteUserAccount(input.data.userId);
  return { ok: true };
}

/* ---------------- Classes ---------------- */
export async function listCampusClasses(input: { data?: { campusId?: string | null } } = {}) {
  const campusId = resolveActingCampus(input.data?.campusId ?? null, "view_dashboard");
  const db = erpRepo.getDatabase();

  const classes = db.tables.classes
    .filter((c) => c.campus_id === campusId)
    .sort((a, b) => a.grade.localeCompare(b.grade));

  const enrolCounts: Record<string, number> = {};
  for (const r of db.tables.student_enrollments) {
    enrolCounts[r.class_id] = (enrolCounts[r.class_id] ?? 0) + 1;
  }

  const profileMap = new Map(db.tables.profiles.map((p) => [p.id, p.full_name ?? "—"]));

  return {
    campusId,
    classes: classes.map((c) => ({
      ...c,
      student_count: enrolCounts[c.id] ?? 0,
      teacher_name: c.class_teacher_id ? (profileMap.get(c.class_teacher_id) ?? null) : null,
    })),
  };
}

const createClassSchema = z.object({
  campusId: z.string().uuid().nullable().optional(),
  grade: z.string().trim().min(1).max(24),
  section: z.string().trim().min(1).max(24),
  subject: z.string().trim().max(48).optional(),
});

export async function createClass(input: { data: z.input<typeof createClassSchema> }) {
  const data = createClassSchema.parse(input.data);
  const campusId = resolveActingCampus(data.campusId ?? null, "manage_students_master");
  const id = makeUuid();
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    db.tables.classes.push({
      id,
      campus_id: campusId,
      grade: data.grade,
      section: data.section,
      subject: data.subject ?? null,
      class_teacher_id: null,
      created_at: now,
      updated_at: now,
    });
  });
  return { ok: true, id };
}

export async function deleteClass(input: { data: { campusId?: string | null; classId: string } }) {
  const campusId = resolveActingCampus(input.data.campusId ?? null, "manage_students_master");
  erpRepo.updateDatabase((db) => {
    const exists = db.tables.classes.some(
      (c) => c.id === input.data.classId && c.campus_id === campusId,
    );
    if (!exists) throw new Error("Class not in this campus.");
    const hasActiveStudents = db.tables.students.some(
      (s) => s.class_id === input.data.classId && (!s.status || s.status === "active"),
    );
    if (hasActiveStudents) {
      throw new Error("Transfer or withdraw active students from this class before deleting it.");
    }
    db.tables.classes = db.tables.classes.filter((c) => c.id !== input.data.classId);
    db.tables.teacher_assignments = (db.tables.teacher_assignments ?? []).filter(
      (ta) => ta.class_id !== input.data.classId,
    );
    db.tables.student_enrollments = (db.tables.student_enrollments ?? []).filter(
      (en) => en.class_id !== input.data.classId,
    );
  });
  return { ok: true };
}

/* ---------------- Notices ---------------- */
export async function listCampusNotices(input: { data?: { campusId?: string | null } } = {}) {
  const campusId = resolveActingCampus(input.data?.campusId ?? null, "view_dashboard");
  const db = erpRepo.getDatabase();
  const profileMap = new Map(db.tables.profiles.map((p) => [p.id, p.full_name ?? "—"]));
  const notices = db.tables.notices
    .filter((n) => n.campus_id === campusId)
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
    .map((n) => ({
      ...n,
      author_name: profileMap.get(n.author_id) ?? "—",
    }));
  return { campusId, notices };
}

const createNoticeSchema = z.object({
  campusId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().max(4000).optional(),
  pinned: z.boolean().optional(),
  audience: z.enum(["campus", "students", "teachers", "parents"]).optional(),
});

export async function createNotice(input: { data: z.input<typeof createNoticeSchema> }) {
  const data = createNoticeSchema.parse(input.data);
  const campusId = resolveActingCampus(data.campusId ?? null, "create_notices");
  const user = erpRepo.getCurrentUser();
  const id = makeUuid();
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    db.tables.notices.unshift({
      id,
      campus_id: campusId,
      author_id: user?.id ?? null,
      title: data.title,
      body: data.body ?? null,
      pinned: data.pinned ?? false,
      audience: data.audience ?? "campus",
      created_at: now,
      updated_at: now,
    });
  });
  return { ok: true, id };
}

export async function deleteNotice(input: {
  data: { campusId?: string | null; noticeId: string };
}) {
  const campusId = resolveActingCampus(input.data.campusId ?? null, "create_notices");
  erpRepo.updateDatabase((db) => {
    const exists = db.tables.notices.some(
      (n) => n.id === input.data.noticeId && n.campus_id === campusId,
    );
    if (!exists) throw new Error("Notice not in this campus.");
    db.tables.notices = db.tables.notices.filter(
      (n) => !(n.id === input.data.noticeId && n.campus_id === campusId),
    );
  });
  return { ok: true };
}

/* ---------------- Attendance overview ---------------- */
export async function getAttendanceOverview(input: { data?: { campusId?: string | null } } = {}) {
  const campusId = resolveActingCampus(input.data?.campusId ?? null, "view_dashboard");
  const db = erpRepo.getDatabase();
  const classes = db.tables.classes.filter((c) => c.campus_id === campusId);
  if (classes.length === 0) return { campusId, days: [], classes: [] };

  const tz = getSchoolTimezone(db);
  const todayIso = getTodayInTimeZone(tz).iso;
  const students = db.tables.students ?? [];
  const attendanceRecords = db.tables.attendance_records ?? [];
  const attendanceDays = db.tables.attendance_days ?? [];

  const days = [];
  for (let i = 6; i >= 0; i--) {
    const key = shiftIsoDay(todayIso, -i);
    const reconciled = computeReconciledClassAttendance({
      classes,
      students,
      attendanceRecords,
      attendanceDays,
      date: key,
    });
    days.push({
      date: key,
      present: reconciled.present,
      absent: reconciled.absent,
      late: reconciled.late,
      excused: reconciled.excused,
      total: reconciled.markedCount,
      rate: reconciled.attendancePct,
    });
  }

  const todaySummary = computeReconciledClassAttendance({
    classes,
    students,
    attendanceRecords,
    attendanceDays,
    date: todayIso,
  });

  const classRows = todaySummary.classes.map((c) => ({
    id: c.classId,
    grade: c.grade,
    section: c.section,
    present: c.present + c.late,
    total: c.markedCount,
    activeStudents: c.activeStudents,
    rate: c.attendancePct,
  }));

  return { campusId, days, classes: classRows };
}

/* ---------------- Homework oversight ---------------- */
const listHomeworkSchema = z.object({
  campusId: z.string().uuid().nullable().optional(),
  search: z.string().trim().max(120).optional(),
  grade: z.string().trim().max(24).optional(),
  teacherId: z.string().uuid().optional(),
});

export async function listCampusHomework(input: { data: z.input<typeof listHomeworkSchema> }) {
  const data = listHomeworkSchema.parse(input.data);
  const campusId = resolveActingCampus(data.campusId ?? null, [
    "manage_homework",
    "view_all_branch_classes",
  ]);
  const db = erpRepo.getDatabase();

  const classes = db.tables.classes.filter((c) => c.campus_id === campusId);
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const profileMap = new Map(db.tables.profiles.map((p) => [p.id, p.full_name ?? "—"]));
  const staffMap = new Map(db.tables.staff_members.map((s) => [s.id, s]));

  const resolveTeacher = (h: Record<string, unknown>) => {
    if (h.author_name) return String(h.author_name);
    if (typeof h.author_user_id === "string" && profileMap.has(h.author_user_id)) {
      return profileMap.get(h.author_user_id) ?? "—";
    }
    const staff = typeof h.staff_id === "string" ? staffMap.get(h.staff_id) : undefined;
    if (staff?.full_name) return staff.full_name;
    if (typeof h.teacher_id === "string" && profileMap.has(h.teacher_id)) {
      return profileMap.get(h.teacher_id) ?? "—";
    }
    return "—";
  };

  const resolveTeacherKey = (h: Record<string, unknown>): string | null => {
    if (h.author_user_id) return String(h.author_user_id);
    if (typeof h.staff_id === "string") {
      const staff = staffMap.get(h.staff_id);
      if (staff?.user_id) return staff.user_id;
      return h.staff_id;
    }
    return h.teacher_id ? String(h.teacher_id) : null;
  };

  const q = data.search?.trim().toLowerCase() ?? "";
  const homework = db.tables.homework_items
    .filter((h) => classMap.has(h.class_id))
    .filter((h) => {
      const cls = classMap.get(h.class_id);
      if (data.grade && cls?.grade !== data.grade) return false;
      const tKey = resolveTeacherKey(h);
      if (data.teacherId && tKey !== data.teacherId) return false;
      if (q) {
        const hay =
          `${h.topic ?? ""} ${h.chapter ?? ""} ${h.subject ?? ""} ${h.description ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort(
      (a, b) =>
        String(b.assigned_date ?? b.created_at ?? "").localeCompare(
          String(a.assigned_date ?? a.created_at ?? ""),
        ) || String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")),
    )
    .slice(0, 200);

  const teacherMap = new Map<string, string>();
  for (const h of homework) {
    const key = resolveTeacherKey(h);
    if (key && !teacherMap.has(key)) teacherMap.set(key, resolveTeacher(h));
  }
  const grades = Array.from(new Set(classes.map((c) => c.grade))).sort();

  return {
    campusId,
    homework: homework.map((h) => {
      const cls = classMap.get(h.class_id);
      return {
        id: String(h.id ?? ""),
        title: String(h.topic || h.chapter || h.subject || "Homework"),
        chapter: (h.chapter as string | null) ?? null,
        subject: (h.subject as string | null) ?? null,
        description: (h.description as string | null) ?? null,
        status: String(h.status ?? "published"),
        assigned_date:
          (h.assigned_date as string | null) ?? String(h.created_at ?? "").slice(0, 10),
        due_date: (h.due_date as string | null) ?? null,
        attachments_count: Array.isArray(h.attachments) ? h.attachments.length : 0,
        created_at: String(h.created_at ?? ""),
        teacher_name: resolveTeacher(h),
        class_grade: cls?.grade ?? "—",
        class_section: cls?.section ?? "—",
      };
    }),
    teachers: Array.from(teacherMap.entries()).map(([id, full_name]) => ({ id, full_name })),
    grades,
  };
}
