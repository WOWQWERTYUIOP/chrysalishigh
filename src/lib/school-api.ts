/**
 * School API — single abstraction layer over the centralized ERP repository.
 *
 * Preserves all existing data structures, query keys, and method signatures so
 * UI components stay untouched while persisting cleanly in versioned localStorage.
 */
import { sanitizeRichTextHtml, stripHtmlSafe } from "@/lib/html-sanitizer";
import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import { hasRolePermission } from "@/lib/permissions";
import { fileVault } from "@/lib/storage/file-vault";
import type {
  AppRole,
  NotificationCategory,
  PermissionKey,
  StoredAttachmentMeta,
} from "@/lib/storage/types";

function pushSchoolNotification(input: {
  branch_id: string | null;
  target_roles: AppRole[];
  category: NotificationCategory;
  title: string;
  message: string;
  link_to?: string;
  entity_id?: string | null;
}) {
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    db.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: input.branch_id,
      user_id: null,
      target_roles: input.target_roles,
      category: input.category,
      title: input.title,
      message: input.message,
      link_to: input.link_to,
      entity_id: input.entity_id ?? null,
      read_by: [],
      created_at: now,
    });
  });
}

export interface SchoolActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

function resolveSchoolActor(actor?: SchoolActorContext): { userId: string; roles: AppRole[] } {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for this operation.");
  }
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  return { userId, roles };
}

function assertCanManageClassResource(opts: {
  classId: string;
  permission?: PermissionKey;
  allowedRoles?: AppRole[];
  actor?: SchoolActorContext;
}) {
  const { userId, roles } = resolveSchoolActor(opts.actor);
  if (opts.allowedRoles && !roles.some((r) => opts.allowedRoles!.includes(r))) {
    throw new Error("Forbidden: your role is not authorized for this action.");
  }
  if (opts.permission && !hasRolePermission(roles, opts.permission)) {
    throw new Error(`Permission denied: missing ${opts.permission} authorization.`);
  }
  const db = erpRepo.getDatabase();
  const cls = db.tables.classes.find((c) => c.id === opts.classId);
  if (!cls) throw new Error("Class not found.");
  if (!erpRepo.canAccessBranch(userId, cls.campus_id)) {
    throw new Error("Forbidden: cross-branch class access denied.");
  }
  if (!hasRolePermission(roles, "view_all_branch_classes")) {
    const assigned =
      cls.class_teacher_id === userId ||
      (db.tables.teacher_assignments ?? []).some(
        (ta) => ta.teacher_id === userId && ta.class_id === opts.classId,
      );
    if (!assigned) {
      throw new Error("Forbidden: you are not assigned to this class.");
    }
  }
  return { userId, roles, cls };
}

function assertCanManageStudentRecord(opts: {
  studentId: string;
  permission?: PermissionKey;
  allowedRoles?: AppRole[];
  actor?: SchoolActorContext;
}) {
  const { userId, roles } = resolveSchoolActor(opts.actor);
  if (opts.allowedRoles && !roles.some((r) => opts.allowedRoles!.includes(r))) {
    throw new Error("Forbidden: your role is not authorized for this action.");
  }
  if (opts.permission && !hasRolePermission(roles, opts.permission)) {
    throw new Error(`Permission denied: missing ${opts.permission} authorization.`);
  }
  const db = erpRepo.getDatabase();
  const student = db.tables.students.find((s) => s.id === opts.studentId);
  if (!student) throw new Error("Student record not found.");
  const cls = db.tables.classes.find((c) => c.id === student.class_id) ?? null;
  const branchId = student.campus_id ?? cls?.campus_id ?? null;
  if (branchId && !erpRepo.canAccessBranch(userId, branchId)) {
    throw new Error("Forbidden: cross-branch student access denied.");
  }
  if (!hasRolePermission(roles, "view_all_branch_classes")) {
    const assigned =
      cls?.class_teacher_id === userId ||
      (db.tables.teacher_assignments ?? []).some(
        (ta) => ta.teacher_id === userId && ta.class_id === student.class_id,
      );
    if (!assigned) {
      throw new Error("Forbidden: you are not assigned to this student's class.");
    }
  }
  return { userId, roles, student };
}

function assertStudentSelfOwnership(studentId: string, actor?: SchoolActorContext) {
  const { userId, roles } = resolveSchoolActor(actor);
  const db = erpRepo.getDatabase();
  const student = db.tables.students.find((s) => s.id === studentId);
  if (!student) throw new Error("Student record not found.");
  if (roles.includes("system_admin")) return { userId, roles, student };
  if (!roles.some((r) => r === "student" || r === "parent")) {
    throw new Error("Forbidden: only the student account may update this student state.");
  }
  const profile = erpRepo.getProfile(userId);
  const owns =
    student.user_id === userId ||
    (Boolean(profile?.student_id) &&
      (student.admission_no === profile?.student_id || student.id === profile?.student_id));
  if (!owns) {
    throw new Error("Forbidden: cannot modify another student's record.");
  }
  return { userId, roles, student };
}

export const DEMO_CLASS_ID = "11111111-1111-4111-8111-111111111111";
export const ACADEMIC_YEAR = "2026-27";
export const TERMS = ["Term 1", "Term 2"] as const;
export const REPORT_TERMS = ["Term 1", "Term 2", "Final"] as const;
export const SUBJECTS = [
  "Mathematics",
  "Physics",
  "Chemistry",
  "Biology",
  "Science",
  "English",
  "Geography",
  "History",
  "H&C",
  "Social Studies",
  "Hindi",
  "SL",
  "III Group",
  "III Group Practical",
  "Computer Science",
  "Games",
  "Library",
] as const;

export type Term = (typeof TERMS)[number];

export const qk = {
  students: ["school", "students"] as const,
  staff: ["school", "staff"] as const,
  classes: ["school", "classes"] as const,
  mine: ["school", "mine"] as const,
  attendance: (id?: string) => ["school", "attendance", id ?? "all"] as const,
  homework: ["school", "homework"] as const,
  homeworkStatus: (id?: string) => ["school", "homework-status", id ?? "all"] as const,
  planner: ["school", "planner"] as const,
  teacherAttendance: (id?: string) => ["school", "teacher-attendance", id ?? "all"] as const,
  regularization: ["school", "regularization"] as const,
  notices: ["school", "notices"] as const,
  noticeReads: (id?: string) => ["school", "notice-reads", id ?? "all"] as const,
  timetable: (classId?: string, year?: string) =>
    ["school", "timetable", classId ?? "all", year ?? "current"] as const,
  cce: (id?: string) => ["school", "cce", id ?? "all"] as const,
  pupa: (id?: string) => ["school", "pupa", id ?? "all"] as const,
  reportCards: (id?: string) => ["school", "report-cards", id ?? "all"] as const,
};

function unwrap<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}

/* ------------------------------- roster ------------------------------- */

export type Student = {
  id: string;
  class_id: string;
  campus_id?: string | null;
  status?: "active" | "withdrawn" | "inactive" | "alumni";
  transport_route?: string | null;
  transport_mode?: "Pickup" | "Drop" | "Both" | null;
  full_name: string;
  roll_no: number;
  admission_no: string;
  dob: string | null;
  gender: string | null;
  blood_group: string | null;
  house: string | null;
  father_name: string | null;
  father_phone: string | null;
  father_email: string | null;
  father_occupation: string | null;
  mother_name: string | null;
  mother_phone: string | null;
  mother_email: string | null;
  mother_occupation: string | null;
  address: string | null;
  is_portal_demo: boolean;
};

export async function listStudents(): Promise<Student[]> {
  return unwrap(
    await erpRepo.from("students").select("*").order("roll_no", { ascending: true }),
  ) as Student[];
}

export type Staff = {
  id: string;
  full_name: string;
  email: string;
  role: string;
  subject: string | null;
  phone: string | null;
  employee_no: string | null;
  is_portal_demo: boolean;
};

export async function listStaff(): Promise<Staff[]> {
  return unwrap(await erpRepo.from("staff_members").select("*").order("full_name")) as Staff[];
}

export async function listClasses(): Promise<
  { id: string; grade: string; section: string; subject: string | null }[]
> {
  return unwrap(
    await erpRepo.from("classes").select("id, grade, section, subject").order("grade"),
  ) as { id: string; grade: string; section: string; subject: string | null }[];
}

/** The student / staff identity the current authenticated session represents. */
export async function getMyIdentity() {
  const db = erpRepo.getDatabase();
  const currentUser = erpRepo.getCurrentUser();
  const profile = currentUser ? erpRepo.getProfile(currentUser.id) : null;

  let matchedStudent: Student | null = null;
  if (currentUser) {
    matchedStudent =
      (db.tables.students.find(
        (s) =>
          s.user_id === currentUser.id ||
          (profile?.student_id && s.admission_no === profile.student_id),
      ) as unknown as Student | undefined) ?? null;
  } else {
    matchedStudent =
      (db.tables.students.find((s) => s.is_portal_demo) as unknown as Student | undefined) ?? null;
  }

  let matchedStaff: Staff | null = null;
  if (currentUser) {
    matchedStaff =
      (db.tables.staff_members.find(
        (st) =>
          st.user_id === currentUser.id ||
          (currentUser.email && st.email?.toLowerCase() === currentUser.email.toLowerCase()),
      ) as unknown as Staff | undefined) ?? null;
  } else {
    matchedStaff =
      (db.tables.staff_members.find((st) => st.is_portal_demo) as unknown as Staff | undefined) ??
      null;
  }

  return {
    student: matchedStudent,
    staff: matchedStaff,
  };
}

/* ---------------------------- student attendance ---------------------------- */

export type AttendanceDay = { id: string; student_id: string; date: string; status: string };

export async function listAttendance(
  opts: { studentId?: string; from?: string; to?: string } = {},
) {
  let q = erpRepo.from("attendance_days").select("id, student_id, date, status");
  if (opts.studentId) q = q.eq("student_id", opts.studentId);
  if (opts.from) q = q.gte("date", opts.from);
  if (opts.to) q = q.lte("date", opts.to);
  return unwrap(await q.order("date", { ascending: false })) as AttendanceDay[];
}

/* -------------------------------- homework -------------------------------- */

export type Attachment = StoredAttachmentMeta;

export type HomeworkItem = {
  id: string;
  class_id: string;
  staff_id: string | null;
  author_user_id?: string | null;
  author_name?: string | null;
  academic_year?: string;
  subject: string;
  chapter: string | null;
  topic: string | null;
  description: string | null;
  assigned_date: string;
  due_date: string | null;
  scheduled_for: string | null;
  status: string;
  assign_all: boolean;
  attachments: Attachment[];
  created_at: string;
  updated_at?: string;
};

export function subscribeHomeworkUpdates(cb: () => void): () => void {
  return erpRepo.subscribeDatabase(cb);
}

export async function listHomework(classId?: string): Promise<HomeworkItem[]> {
  let q = erpRepo.from("homework_items").select("*");
  if (classId) q = q.eq("class_id", classId);
  const rows = unwrap(await q) as unknown as HomeworkItem[];
  return rows
    .map((h) => ({
      ...h,
      assigned_date:
        h.assigned_date ||
        h.scheduled_for ||
        (typeof h.created_at === "string" && h.created_at.length >= 10
          ? h.created_at.slice(0, 10)
          : new Date().toISOString().slice(0, 10)),
      academic_year: h.academic_year || ACADEMIC_YEAR,
      attachments: Array.isArray(h.attachments) ? h.attachments : [],
    }))
    .sort(
      (a, b) =>
        b.assigned_date.localeCompare(a.assigned_date) ||
        String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")),
    );
}

/**
 * Resolves every subject available to a student's class across curriculum defaults,
 * timetables, teacher assignments, lesson plans, assessments, classwork, and homework.
 */
export async function listClassSubjectsForStudent(classId?: string | null): Promise<string[]> {
  const db = erpRepo.getDatabase();
  const seen = new Map<string, string>();
  const addSubject = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const clean = raw.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (lower === "break" || lower === "lunch" || lower === "homeroom" || lower === "orientation")
      return;
    if (!seen.has(lower)) seen.set(lower, clean);
  };

  for (const s of SUBJECTS) addSubject(s);

  if (classId) {
    for (const tt of db.tables.timetables ?? []) {
      if (tt.class_id !== classId) continue;
      for (const slot of [...(tt.published_slots ?? []), ...(tt.draft_slots ?? [])]) {
        if (!slot?.is_break) addSubject(slot?.subject);
      }
    }
    for (const ta of db.tables.teacher_assignments ?? []) {
      if (ta.class_id === classId) addSubject(ta.subject);
    }
    for (const lp of db.tables.lesson_plans ?? []) {
      if (lp.class_id === classId) addSubject(lp.subject);
    }
    for (const asmt of db.tables.assessments ?? []) {
      if (asmt.class_id === classId) addSubject(asmt.subject);
    }
    for (const cw of db.tables.classwork ?? []) {
      if (cw.class_id === classId) addSubject(cw.subject);
    }
    for (const hw of db.tables.homework_items ?? []) {
      if (hw.class_id === classId) addSubject(hw.subject);
    }
  }

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

export type TeacherHomeworkScope = {
  canManage: boolean;
  isBranchAdmin: boolean;
  authorizedClasses: {
    id: string;
    campus_id: string;
    grade: string;
    section: string;
    subject: string | null;
    label: string;
  }[];
  subjectsByClass: Record<string, string[]>;
  getAuthorizedSubjectsForClass: (classId: string) => string[];
};

export async function getTeacherHomeworkScope(actor?: {
  userId?: string | null;
  roles?: AppRole[];
}): Promise<TeacherHomeworkScope> {
  const currentUser = erpRepo.getCurrentUser();
  const userId = actor?.userId !== undefined ? actor.userId : (currentUser?.id ?? null);
  const roles =
    actor?.roles !== undefined ? actor.roles : userId ? erpRepo.getUserRoles(userId) : [];

  const canManage = hasRolePermission(roles, "manage_homework");
  const isBranchAdmin =
    hasRolePermission(roles, "view_all_branch_classes") ||
    roles.includes("system_admin") ||
    roles.includes("campus_admin");

  const db = erpRepo.getDatabase();
  const branchScope = userId ? erpRepo.getAuthorizedBranchIds(userId) : [];
  const assignments = db.tables.teacher_assignments ?? [];
  const staffRow = userId ? db.tables.staff_members.find((s) => s.user_id === userId) : null;

  const assignedClassIds = new Set<string>();
  if (userId) {
    for (const ta of assignments) {
      if (ta.teacher_id === userId && ta.class_id) assignedClassIds.add(String(ta.class_id));
    }
    for (const cls of db.tables.classes) {
      if (cls.class_teacher_id === userId) assignedClassIds.add(cls.id);
    }
  }

  const visibleClasses = db.tables.classes
    .filter((c) => {
      if (branchScope !== null && !branchScope.includes(c.campus_id)) return false;
      if (!canManage) return false;
      if (isBranchAdmin) return true;
      return assignedClassIds.has(c.id);
    })
    .map((c) => ({
      id: c.id,
      campus_id: c.campus_id,
      grade: c.grade,
      section: c.section,
      subject: c.subject,
      label: c.grade === "Demo class" ? `Demo class-${c.section}` : `Class ${c.grade}-${c.section}`,
    }))
    .sort((a, b) => a.grade.localeCompare(b.grade) || a.section.localeCompare(b.section));

  const subjectsByClass: Record<string, string[]> = {};
  for (const cls of visibleClasses) {
    if (isBranchAdmin) {
      const set = new Set<string>(SUBJECTS);
      for (const ta of assignments) {
        if (ta.class_id === cls.id && typeof ta.subject === "string" && ta.subject.trim()) {
          set.add(ta.subject.trim());
        }
      }
      subjectsByClass[cls.id] = Array.from(set).sort((a, b) => a.localeCompare(b));
    } else {
      const set = new Set<string>();
      for (const ta of assignments) {
        if (
          ta.teacher_id === userId &&
          ta.class_id === cls.id &&
          typeof ta.subject === "string" &&
          ta.subject.trim()
        ) {
          set.add(ta.subject.trim());
        }
      }
      if (set.size === 0) {
        if (
          cls.subject &&
          !["homeroom", "orientation"].includes(cls.subject.trim().toLowerCase())
        ) {
          set.add(cls.subject.trim());
        }
        if (staffRow?.subject && staffRow.subject.trim()) {
          set.add(staffRow.subject.trim());
        }
      }
      subjectsByClass[cls.id] = Array.from(set).sort((a, b) => a.localeCompare(b));
    }
  }

  return {
    canManage,
    isBranchAdmin,
    authorizedClasses: visibleClasses,
    subjectsByClass,
    getAuthorizedSubjectsForClass: (classId: string) => subjectsByClass[classId] ?? [],
  };
}

async function assertCanManageHomework(opts: {
  classId: string;
  subjects: string[];
  actor?: { userId?: string | null; roles?: AppRole[] };
}) {
  const currentUser = erpRepo.getCurrentUser();
  const userId = opts.actor?.userId !== undefined ? opts.actor.userId : (currentUser?.id ?? null);
  if (!userId) {
    throw new Error("Sign in required to manage homework.");
  }
  const scope = await getTeacherHomeworkScope({ userId, roles: opts.actor?.roles });
  if (!scope.canManage) {
    throw new Error("Forbidden: your role does not have permission to manage homework.");
  }
  if (!scope.authorizedClasses.some((c) => c.id === opts.classId)) {
    throw new Error("Forbidden: you are not assigned to this class and section.");
  }
  if (!scope.isBranchAdmin) {
    const allowed = new Set(scope.getAuthorizedSubjectsForClass(opts.classId));
    for (const subj of opts.subjects) {
      if (!allowed.has(subj)) {
        throw new Error(`Forbidden: you are not authorized to assign ${subj} for this class.`);
      }
    }
  }
}

export type HomeworkInput = {
  id?: string;
  class_id: string;
  staff_id?: string | null;
  author_user_id?: string | null;
  author_name?: string | null;
  academic_year?: string;
  subject: string;
  chapter?: string | null;
  topic?: string | null;
  description?: string | null;
  assigned_date?: string | null;
  due_date?: string | null;
  scheduled_for?: string | null;
  status?: "draft" | "scheduled" | "published" | string;
  assign_all: boolean;
  attachments?: Attachment[];
  studentIds?: string[];
};

export async function saveHomework(
  input: HomeworkInput,
  actor?: { userId?: string | null; roles?: AppRole[]; skipNotification?: boolean },
) {
  const cleanSubject = input.subject.trim();
  if (!cleanSubject) throw new Error("Subject is required.");
  await assertCanManageHomework({ classId: input.class_id, subjects: [cleanSubject], actor });

  const { studentIds, ...row } = input;
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const currentUser = erpRepo.getCurrentUser();
  const resolvedUserId = actor?.userId ?? row.author_user_id ?? currentUser?.id ?? null;
  const profile = resolvedUserId ? erpRepo.getProfile(resolvedUserId) : null;
  const db = erpRepo.getDatabase();
  const staffRow = resolvedUserId
    ? db.tables.staff_members.find((s) => s.user_id === resolvedUserId)
    : null;

  const assignedDate = row.assigned_date || row.scheduled_for || today;
  const authorName =
    row.author_name ??
    staffRow?.full_name ??
    profile?.full_name ??
    (currentUser?.user_metadata?.full_name as string | undefined) ??
    "Teacher";
  const savedId = row.id ?? makeUuid();

  erpRepo.updateDatabase((state) => {
    const items = state.tables.homework_items;
    const idx = items.findIndex((h) => h.id === savedId);
    const prev = idx >= 0 ? items[idx] : null;
    const nextRow = {
      ...(prev ?? {}),
      ...row,
      id: savedId,
      subject: cleanSubject,
      staff_id: row.staff_id ?? staffRow?.id ?? null,
      author_user_id: resolvedUserId,
      author_name: authorName,
      academic_year: row.academic_year || ACADEMIC_YEAR,
      assigned_date: assignedDate,
      attachments: (row.attachments ?? []) as never,
      created_at: prev?.created_at ?? now,
      updated_at: now,
    };
    if (idx >= 0) items[idx] = nextRow;
    else items.push(nextRow);

    state.tables.homework_targets = state.tables.homework_targets.filter(
      (t) => t.homework_id !== savedId,
    );
    if (!input.assign_all && studentIds?.length) {
      for (const student_id of studentIds) {
        state.tables.homework_targets.push({
          id: makeUuid(),
          homework_id: savedId,
          student_id,
          created_at: now,
        });
      }
    }

    if (!actor?.skipNotification && nextRow.status !== "draft") {
      const cls = state.tables.classes.find((c) => c.id === row.class_id);
      const clsLabel = cls ? `Class ${cls.grade}-${cls.section}` : "Class";
      state.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: cls?.campus_id ?? null,
        user_id: null,
        target_roles: ["student", "parent", "teacher", "campus_admin"],
        category: "homework",
        title: `Homework Published: ${cleanSubject}`,
        message: `${clsLabel}${row.topic ? ` · ${row.topic}` : ""}${row.due_date ? ` · Due ${row.due_date}` : ""}`,
        link_to: "/homework",
        entity_id: savedId,
        read_by: [],
        created_at: now,
      });
    }
  });

  return { id: savedId };
}

export async function saveHomeworkBatch(
  input: Omit<HomeworkInput, "id" | "subject"> & { subjects: string[] },
  actor?: { userId?: string | null; roles?: AppRole[] },
): Promise<{ ids: string[] }> {
  const uniqueSubjects = Array.from(new Set(input.subjects.map((s) => s.trim()).filter(Boolean)));
  if (uniqueSubjects.length === 0) {
    throw new Error("Select at least one subject.");
  }
  await assertCanManageHomework({ classId: input.class_id, subjects: uniqueSubjects, actor });

  const { subjects: _subs, studentIds, ...baseRow } = input;
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const currentUser = erpRepo.getCurrentUser();
  const resolvedUserId = actor?.userId ?? baseRow.author_user_id ?? currentUser?.id ?? null;
  const profile = resolvedUserId ? erpRepo.getProfile(resolvedUserId) : null;
  const ids: string[] = [];

  erpRepo.updateDatabase((state) => {
    const staffRow = resolvedUserId
      ? state.tables.staff_members.find((s) => s.user_id === resolvedUserId)
      : null;
    const assignedDate = baseRow.assigned_date || baseRow.scheduled_for || today;
    const authorName =
      baseRow.author_name ??
      staffRow?.full_name ??
      profile?.full_name ??
      (currentUser?.user_metadata?.full_name as string | undefined) ??
      "Teacher";

    for (const subject of uniqueSubjects) {
      const savedId = makeUuid();
      ids.push(savedId);
      state.tables.homework_items.push({
        ...baseRow,
        id: savedId,
        subject,
        staff_id: baseRow.staff_id ?? staffRow?.id ?? null,
        author_user_id: resolvedUserId,
        author_name: authorName,
        academic_year: baseRow.academic_year || ACADEMIC_YEAR,
        assigned_date: assignedDate,
        attachments: (baseRow.attachments ?? []) as never,
        created_at: now,
        updated_at: now,
      });
      if (!input.assign_all && studentIds?.length) {
        for (const student_id of studentIds) {
          state.tables.homework_targets.push({
            id: makeUuid(),
            homework_id: savedId,
            student_id,
            created_at: now,
          });
        }
      }
    }

    if (input.status !== "draft") {
      const cls = state.tables.classes.find((c) => c.id === input.class_id);
      const clsLabel = cls ? `Class ${cls.grade}-${cls.section}` : "Class";
      state.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: cls?.campus_id ?? null,
        user_id: null,
        target_roles: ["student", "parent", "teacher", "campus_admin"],
        category: "homework",
        title: `Homework Published (${uniqueSubjects.join(", ")})`,
        message: `${clsLabel}${input.topic ? ` · ${input.topic}` : ""}${input.due_date ? ` · Due ${input.due_date}` : ""}`,
        link_to: "/homework",
        entity_id: ids[0] ?? null,
        read_by: [],
        created_at: now,
      });
    }
  });

  return { ids };
}

export async function deleteHomework(
  id: string,
  actor?: { userId?: string | null; roles?: AppRole[] },
) {
  const existing = (await erpRepo.from("homework_items").select("*").eq("id", id).maybeSingle())
    .data as HomeworkItem | null;
  if (existing) {
    await assertCanManageHomework({
      classId: existing.class_id,
      subjects: [existing.subject],
      actor,
    });
  }
  erpRepo.updateDatabase((state) => {
    state.tables.homework_targets = state.tables.homework_targets.filter(
      (t) => t.homework_id !== id,
    );
    state.tables.homework_status = state.tables.homework_status.filter((s) => s.homework_id !== id);
    state.tables.homework_items = state.tables.homework_items.filter((h) => h.id !== id);
  });
}

export async function listHomeworkTargets(homeworkIds: string[]) {
  if (!homeworkIds.length) return [];
  return unwrap(
    await erpRepo
      .from("homework_targets")
      .select("homework_id, student_id")
      .in("homework_id", homeworkIds),
  ) as { homework_id: string; student_id: string }[];
}

export async function listHomeworkStatus(studentId?: string) {
  let q = erpRepo.from("homework_status").select("homework_id, student_id, status, submitted_at");
  if (studentId) q = q.eq("student_id", studentId);
  return unwrap(await q) as {
    homework_id: string;
    student_id: string;
    status: string;
    submitted_at: string | null;
  }[];
}

export type HomeworkSearchHit = {
  homework: HomeworkItem;
  classLabel: string;
  assignedDateFormatted: string;
  dueDateFormatted: string;
  matchedAttachmentName: string | null;
  matchedContentSnippet: string | null;
  matchReason: "subject" | "topic" | "instructions" | "date" | "attachment" | "content" | "recent";
};

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildSearchableDateForms(iso: string | null | undefined): {
  formatted: string;
  searchable: string;
} {
  if (!iso) return { formatted: "No due date", searchable: "" };
  const datePart = iso.slice(0, 10);
  const dt = new Date(`${datePart}T12:00:00`);
  if (Number.isNaN(dt.getTime())) {
    return { formatted: iso, searchable: iso.toLowerCase() };
  }
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  const shortMonth = dt.toLocaleDateString("en-US", { month: "short" });
  const longMonth = dt.toLocaleDateString("en-US", { month: "long" });
  const formatted = `${dd}/${mm}/${yyyy}`;
  const forms = [
    datePart,
    formatted,
    `${dd}-${mm}-${yyyy}`,
    `${dd} ${shortMonth} ${yyyy}`,
    `${shortMonth} ${dd} ${yyyy}`,
    `${dd} ${longMonth} ${yyyy}`,
    `${longMonth} ${dd} ${yyyy}`,
    `${shortMonth} ${yyyy}`,
    `${longMonth} ${yyyy}`,
  ];
  return {
    formatted,
    searchable: forms.join(" ").toLowerCase(),
  };
}

function buildContentSnippet(text: string, tokens: string[]): string | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  let matchIdx = -1;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
      matchIdx = idx;
    }
  }
  if (matchIdx === -1) return null;
  const radius = 44;
  const start = Math.max(0, matchIdx - radius);
  const end = Math.min(text.length, matchIdx + radius + 24);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < text.length ? "…" : "";
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

function getAttachmentLookupKey(att: Attachment): string | null {
  if (att.storageKey) return att.storageKey;
  if (att.url?.startsWith("idb://")) return att.url.slice(6);
  return null;
}

/**
 * Returns deduplicated homework records strictly scoped to what the acting user/role
 * is authorized to read in the current portal context.
 */
export async function listAuthorizedHomeworkForSearch(opts?: {
  userId?: string | null;
  roles?: AppRole[];
  portalMode?: "student" | "teacher" | "staff";
}): Promise<{ items: HomeworkItem[]; classLabelMap: Map<string, string> }> {
  const db = erpRepo.getDatabase();
  const currentUser = erpRepo.getCurrentUser();
  const userId = opts?.userId !== undefined ? opts.userId : (currentUser?.id ?? null);
  const roles = opts?.roles !== undefined ? opts.roles : userId ? erpRepo.getUserRoles(userId) : [];
  const portalMode = opts?.portalMode ?? "student";
  const todayIso = getTodayIsoLocal();

  const classLabelMap = new Map<string, string>();
  for (const cls of db.tables.classes) {
    const label =
      cls.grade === "Demo class"
        ? `Demo class-${cls.section}`
        : `Class ${cls.grade}-${cls.section}`;
    classLabelMap.set(cls.id, label);
  }

  const normalizeRow = (h: (typeof db.tables.homework_items)[number]): HomeworkItem => ({
    ...(h as unknown as HomeworkItem),
    assigned_date:
      h.assigned_date ||
      h.scheduled_for ||
      (typeof h.created_at === "string" && h.created_at.length >= 10
        ? h.created_at.slice(0, 10)
        : todayIso),
    academic_year: h.academic_year || ACADEMIC_YEAR,
    attachments: Array.isArray(h.attachments) ? (h.attachments as Attachment[]) : [],
  });

  const sortAndDedupe = (list: HomeworkItem[]): HomeworkItem[] => {
    const seen = new Set<string>();
    const out: HomeworkItem[] = [];
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out.sort(
      (a, b) =>
        b.assigned_date.localeCompare(a.assigned_date) ||
        String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")),
    );
  };

  const isAcademicStaff =
    hasRolePermission(roles, "manage_homework") ||
    hasRolePermission(roles, "view_all_branch_classes") ||
    roles.includes("campus_admin") ||
    roles.includes("ceo") ||
    roles.includes("system_admin");

  const isStudentOrParent = roles.includes("student") || roles.includes("parent");

  // Teacher / Staff portal OR academic staff/admin role
  if (
    portalMode === "teacher" ||
    portalMode === "staff" ||
    (!isStudentOrParent && isAcademicStaff)
  ) {
    if (!isAcademicStaff) {
      return { items: [], classLabelMap };
    }
    const scope = await getTeacherHomeworkScope({ userId, roles });
    const isBranchViewer =
      scope.isBranchAdmin ||
      hasRolePermission(roles, "view_all_branch_classes") ||
      roles.includes("ceo") ||
      roles.includes("system_admin");
    const branchScope = userId ? erpRepo.getAuthorizedBranchIds(userId) : [];
    const allowedBranchClassIds = new Set(
      db.tables.classes
        .filter((c) => branchScope === null || branchScope.includes(c.campus_id))
        .map((c) => c.id),
    );
    const teacherClassIds = new Set(scope.authorizedClasses.map((c) => c.id));

    const visible = db.tables.homework_items.map(normalizeRow).filter((h) => {
      if (!allowedBranchClassIds.has(h.class_id)) return false;
      if (isBranchViewer) return true;
      if (!teacherClassIds.has(h.class_id)) return false;
      const allowedSubjects = scope.getAuthorizedSubjectsForClass(h.class_id);
      return allowedSubjects.includes(h.subject) || Boolean(userId && h.author_user_id === userId);
    });

    return { items: sortAndDedupe(visible), classLabelMap };
  }

  // Non-student, non-academic roles (e.g. hr_admin, security_staff) cannot read class homework
  if (!isStudentOrParent && userId && !isAcademicStaff) {
    return { items: [], classLabelMap };
  }

  // Student / Parent / public student portal demo scope
  const profile = userId ? erpRepo.getProfile(userId) : null;
  let student = userId
    ? (db.tables.students.find(
        (s) =>
          s.user_id === userId || (profile?.student_id && s.admission_no === profile.student_id),
      ) ?? null)
    : null;

  if (!student && !userId) {
    student = db.tables.students.find((s) => s.is_portal_demo) ?? null;
  }
  if (!student) {
    return { items: [], classLabelMap };
  }

  const targetedIds = new Set(
    db.tables.homework_targets.filter((t) => t.student_id === student.id).map((t) => t.homework_id),
  );

  const visible = db.tables.homework_items.map(normalizeRow).filter((h) => {
    if (h.class_id !== student.class_id) return false;
    if (h.status === "draft") return false;
    if (h.status === "scheduled" && h.scheduled_for && h.scheduled_for > todayIso) return false;
    return h.assign_all || targetedIds.has(h.id);
  });

  return { items: sortAndDedupe(visible), classLabelMap };
}

/**
 * Searches authorized homework across subject, title/topic, chapter, instructions,
 * assignment/due dates, attachment filenames/types, and extracted file text.
 */
export async function searchAuthorizedHomework(
  query: string,
  opts?: {
    userId?: string | null;
    roles?: AppRole[];
    portalMode?: "student" | "teacher" | "staff";
    limit?: number;
  },
): Promise<HomeworkSearchHit[]> {
  const { items, classLabelMap } = await listAuthorizedHomeworkForSearch(opts);
  const limit = opts?.limit ?? 24;
  if (items.length === 0) return [];

  const trimmed = query.trim().toLowerCase();
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return items.slice(0, limit).map((h) => ({
      homework: h,
      classLabel: classLabelMap.get(h.class_id) ?? "Assigned Class",
      assignedDateFormatted: buildSearchableDateForms(h.assigned_date).formatted,
      dueDateFormatted: buildSearchableDateForms(h.due_date).formatted,
      matchedAttachmentName: null,
      matchedContentSnippet: null,
      matchReason: "recent",
    }));
  }

  const allAttachments = items.flatMap((h) => h.attachments ?? []);
  const textMap = await fileVault.getSearchableTextMap(allAttachments);

  const hits: HomeworkSearchHit[] = [];

  for (const h of items) {
    const classLabel = classLabelMap.get(h.class_id) ?? "Assigned Class";
    const assignedForms = buildSearchableDateForms(h.assigned_date);
    const dueForms = buildSearchableDateForms(h.due_date);

    const subjectStr = (h.subject ?? "").toLowerCase();
    const titleStr = `${h.topic ?? ""} ${h.chapter ?? ""}`.toLowerCase();
    const instructionsStr = (h.description ?? "").toLowerCase();
    const dateStr = `${assignedForms.searchable} ${dueForms.searchable}`;
    const metaStr = `${classLabel} ${h.author_name ?? ""}`.toLowerCase();

    let matchedAttachmentName: string | null = null;
    let matchedContentSnippet: string | null = null;
    const attachmentTexts: string[] = [];

    for (const att of h.attachments ?? []) {
      const attMeta =
        `${att.name ?? ""} ${att.extension ?? ""} ${att.mimeType ?? att.type ?? ""}`.toLowerCase();
      const key = getAttachmentLookupKey(att);
      const docText = key ? (textMap.get(key) ?? "") : "";
      const docTextLower = docText.toLowerCase();
      attachmentTexts.push(attMeta, docTextLower);

      const attNameMatch = tokens.some((tok) => attMeta.includes(tok));
      const docMatch = docText ? tokens.some((tok) => docTextLower.includes(tok)) : false;

      if (!matchedAttachmentName && (attNameMatch || docMatch)) {
        matchedAttachmentName = att.name;
      }
      if (!matchedContentSnippet && docMatch && docText) {
        matchedContentSnippet = buildContentSnippet(docText, tokens);
      }
    }

    const fullCorpus = [
      subjectStr,
      titleStr,
      instructionsStr,
      dateStr,
      metaStr,
      ...attachmentTexts,
    ].join("\n");

    const allTokensMatch = tokens.every((tok) => fullCorpus.includes(tok));
    if (!allTokensMatch) continue;

    let matchReason: HomeworkSearchHit["matchReason"] = "instructions";
    if (tokens.some((tok) => subjectStr.includes(tok))) {
      matchReason = "subject";
    } else if (tokens.some((tok) => titleStr.includes(tok))) {
      matchReason = "topic";
    } else if (matchedContentSnippet) {
      matchReason = "content";
    } else if (matchedAttachmentName) {
      matchReason = "attachment";
    } else if (tokens.some((tok) => dateStr.includes(tok))) {
      matchReason = "date";
    }

    hits.push({
      homework: h,
      classLabel,
      assignedDateFormatted: assignedForms.formatted,
      dueDateFormatted: dueForms.formatted,
      matchedAttachmentName,
      matchedContentSnippet,
      matchReason,
    });

    if (hits.length >= limit) break;
  }

  return hits;
}

/* ---------------------------- academic planner ---------------------------- */

export type PlanTopic = {
  id: string;
  plan_id: string;
  unit_name?: string | null;
  chapter: string;
  topic: string;
  learning_objectives?: string | null;
  expected_date: string | null;
  completed: boolean;
  completed_on: string | null;
  remarks: string | null;
  attachments?: Attachment[];
  published_to_students?: boolean;
  sort_order: number;
  updated_at?: string | null;
};

export type LessonPlan = {
  id: string;
  subject: string;
  class_id: string;
  academic_year: string;
  lesson_plan_topics: PlanTopic[];
};

export async function listLessonPlans(classId = DEMO_CLASS_ID, academicYear?: string) {
  let q = erpRepo
    .from("lesson_plans")
    .select("id, subject, class_id, academic_year, lesson_plan_topics(*)")
    .eq("class_id", classId);
  if (academicYear && academicYear !== "all") {
    q = q.eq("academic_year", academicYear);
  }
  const plans = unwrap(await q.order("subject")) as unknown as LessonPlan[];
  return plans.map((p) => ({
    ...p,
    lesson_plan_topics: (p.lesson_plan_topics ?? []).map((t) => ({
      ...t,
      attachments: Array.isArray(t.attachments) ? t.attachments : [],
      published_to_students: t.published_to_students !== false,
    })),
  }));
}

export async function listPublishedCurriculumForStudent(classId: string, academicYear?: string) {
  const plans = await listLessonPlans(classId, academicYear);
  return plans
    .map((p) => ({
      ...p,
      lesson_plan_topics: p.lesson_plan_topics.filter((t) => t.published_to_students !== false),
    }))
    .filter((p) => p.lesson_plan_topics.length > 0);
}

export async function updatePlanTopic(
  id: string,
  patch: {
    unit_name?: string | null;
    chapter?: string;
    topic?: string;
    learning_objectives?: string | null;
    expected_date?: string | null;
    completed?: boolean;
    remarks?: string | null;
    completed_on?: string | null;
    attachments?: Attachment[];
    published_to_students?: boolean;
  },
  actor?: SchoolActorContext,
) {
  const db = erpRepo.getDatabase();
  const topic = db.tables.lesson_plan_topics.find((t) => t.id === id);
  if (!topic) throw new Error("Lesson plan topic not found.");
  const plan = db.tables.lesson_plans.find((p) => p.id === topic.plan_id);
  if (!plan) throw new Error("Lesson plan not found.");
  assertCanManageClassResource({
    classId: plan.class_id,
    permission: "manage_curriculum",
    actor,
  });
  unwrap(
    await erpRepo
      .from("lesson_plan_topics")
      .update({ ...patch, updated_at: new Date().toISOString() } as never)
      .eq("id", id),
  );
}

export async function deletePlanTopic(id: string, actor?: SchoolActorContext) {
  const db = erpRepo.getDatabase();
  const topic = db.tables.lesson_plan_topics.find((t) => t.id === id);
  if (!topic) return;
  const plan = db.tables.lesson_plans.find((p) => p.id === topic.plan_id);
  if (!plan) return;
  assertCanManageClassResource({
    classId: plan.class_id,
    permission: "manage_curriculum",
    actor,
  });
  unwrap(await erpRepo.from("lesson_plan_topics").delete().eq("id", id));
}

/* --------------------------- teacher attendance --------------------------- */

export type TeacherAttendance = {
  id: string;
  staff_id: string;
  date: string;
  punch_in: string | null;
  punch_out: string | null;
  working_hours: number | null;
  status: string;
};

export async function listTeacherAttendance(
  opts: { staffId?: string; from?: string; to?: string } = {},
) {
  let q = erpRepo.from("teacher_attendance").select("*");
  if (opts.staffId) q = q.eq("staff_id", opts.staffId);
  if (opts.from) q = q.gte("date", opts.from);
  if (opts.to) q = q.lte("date", opts.to);
  return unwrap(await q.order("date", { ascending: false })) as TeacherAttendance[];
}

function hoursBetween(inTime: string, outTime: string) {
  const [ih, im] = inTime.split(":").map(Number);
  const [oh, om] = outTime.split(":").map(Number);
  return Math.max(0, Math.round((oh! * 60 + om! - (ih! * 60 + im!)) / 6) / 10);
}

export async function punch(staffId: string, kind: "in" | "out", actor?: SchoolActorContext) {
  const { userId, roles } = resolveSchoolActor(actor);
  const db = erpRepo.getDatabase();
  const staff = db.tables.staff_members.find((s) => s.id === staffId);
  if (!staff) throw new Error("Staff profile not found.");
  if (!erpRepo.canAccessBranch(userId, staff.campus_id)) {
    throw new Error("Forbidden: cross-branch attendance punch denied.");
  }
  const isSelf =
    staff.user_id === userId ||
    (erpRepo.getCurrentUser()?.id === userId &&
      erpRepo.getCurrentUser()?.email?.toLowerCase() === staff.email?.toLowerCase());
  const isAdmin = roles.some(
    (r) => r === "system_admin" || r === "campus_admin" || r === "hr_admin",
  );
  if (!isSelf && !isAdmin) {
    throw new Error("Forbidden: cannot mark punch attendance for another staff member.");
  }
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toTimeString().slice(0, 5);
  const existing = (
    await erpRepo
      .from("teacher_attendance")
      .select("*")
      .eq("staff_id", staffId)
      .eq("date", today)
      .maybeSingle()
  ).data as TeacherAttendance | null;

  if (kind === "in") {
    const late = now > "08:30";
    const row = {
      staff_id: staffId,
      date: today,
      punch_in: now,
      status: late ? "late" : "present",
      working_hours: 0,
    };
    unwrap(
      await erpRepo
        .from("teacher_attendance")
        .upsert(row as never, { onConflict: "staff_id,date" }),
    );
    return;
  }

  const punchIn = existing?.punch_in ?? "08:30";
  const hours = hoursBetween(punchIn, now);
  const status =
    hours < 5 ? "half_day" : now < "15:30" ? "early_departure" : (existing?.status ?? "present");
  unwrap(
    await erpRepo.from("teacher_attendance").upsert(
      {
        staff_id: staffId,
        date: today,
        punch_in: punchIn,
        punch_out: now,
        working_hours: hours,
        status,
      } as never,
      { onConflict: "staff_id,date" },
    ),
  );
}

/* --------------------------- regularization --------------------------- */

export type Regularization = {
  id: string;
  staff_id: string;
  attendance_id: string | null;
  date: string;
  reason: string;
  explanation: string;
  document_url: string | null;
  status: string;
  hr_note: string | null;
  email_body: string | null;
  created_at: string;
};

export async function listRegularizations(staffId?: string) {
  let q = erpRepo.from("regularization_requests").select("*");
  if (staffId) q = q.eq("staff_id", staffId);
  return unwrap(await q.order("created_at", { ascending: false })) as Regularization[];
}

export function buildHrEmail(input: {
  teacherName: string;
  employeeNo?: string | null;
  date: string;
  reason: string;
  explanation: string;
}) {
  return [
    "To: HR Team, Chrysalis High",
    `Subject: Attendance regularization request — ${input.teacherName} (${input.date})`,
    "",
    "Dear HR Team,",
    "",
    `I would like to request regularization of my attendance record dated ${input.date}. The record currently reflects "${input.reason}".`,
    "",
    input.explanation,
    "",
    "I request you to kindly review and regularize the record at your convenience. Please let me know if any further information or supporting documentation is required.",
    "",
    "Thank you for your consideration.",
    "",
    "Warm regards,",
    input.teacherName,
    input.employeeNo ? `Employee No: ${input.employeeNo}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function createRegularization(
  input: {
    staff_id: string;
    attendance_id?: string | null;
    date: string;
    reason: string;
    explanation: string;
    document_url?: string | null;
    email_body: string;
  },
  actor?: SchoolActorContext,
) {
  const { userId, roles } = resolveSchoolActor(actor);
  const db = erpRepo.getDatabase();
  const staff = db.tables.staff_members.find((s) => s.id === input.staff_id);
  if (!staff) throw new Error("Staff profile not found.");
  if (!erpRepo.canAccessBranch(userId, staff.campus_id)) {
    throw new Error("Forbidden: cross-branch regularization denied.");
  }
  const isSelf =
    staff.user_id === userId ||
    (erpRepo.getCurrentUser()?.id === userId &&
      erpRepo.getCurrentUser()?.email?.toLowerCase() === staff.email?.toLowerCase());
  const isAdmin = roles.some(
    (r) => r === "system_admin" || r === "campus_admin" || r === "hr_admin",
  );
  if (!isSelf && !isAdmin) {
    throw new Error("Forbidden: cannot submit regularization on behalf of another staff member.");
  }
  unwrap(await erpRepo.from("regularization_requests").insert(input as never));
}

export async function updateRegularization(
  id: string,
  patch: { status: string; hr_note?: string | null },
  actor?: SchoolActorContext,
) {
  const { userId, roles } = resolveSchoolActor(actor);
  if (!roles.some((r) => r === "hr_admin" || r === "campus_admin" || r === "system_admin")) {
    throw new Error(
      "Forbidden: only HR or Campus Admin roles can approve or decline regularizations.",
    );
  }
  const db = erpRepo.getDatabase();
  const req = db.tables.regularization_requests.find((r) => r.id === id);
  if (!req) throw new Error("Regularization request not found.");
  const staff = db.tables.staff_members.find((s) => s.id === req.staff_id);
  if (staff && !erpRepo.canAccessBranch(userId, staff.campus_id)) {
    throw new Error("Forbidden: cross-branch regularization approval denied.");
  }
  unwrap(
    await erpRepo
      .from("regularization_requests")
      .update(patch as never)
      .eq("id", id),
  );
}

/* -------------------------------- notices -------------------------------- */

export type Notice = {
  id: string;
  campus_id?: string | null;
  title: string;
  body: string | null;
  details_html?: string | null;
  scope: string;
  class_ids: string[];
  student_ids: string[];
  attachments: Attachment[];
  author_name: string | null;
  author_role: string;
  author_id?: string | null;
  scheduled_for: string | null;
  published_at: string | null;
  expires_at?: string | null;
  pinned: boolean;
  status?: string;
  created_at: string;
};

export async function listNotices(actor?: SchoolActorContext) {
  const rows = unwrap(
    await erpRepo.from("notice_items").select("*").order("published_at", { ascending: false }),
  ) as unknown as Notice[];
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  const branchScope = userId ? erpRepo.getAuthorizedBranchIds(userId) : null;
  return rows
    .filter((n) => {
      if (userId && branchScope !== null && n.campus_id && !branchScope.includes(n.campus_id)) {
        return false;
      }
      return true;
    })
    .map((n) => ({
      ...n,
      details_html: n.details_html ? sanitizeRichTextHtml(n.details_html) : n.details_html,
    }));
}

export type NoticeInput = {
  id?: string;
  campus_id?: string | null;
  title: string;
  body?: string | null;
  details_html?: string | null;
  scope: "school" | "class" | "students";
  class_ids?: string[];
  student_ids?: string[];
  attachments?: Attachment[];
  author_name?: string | null;
  author_role?: string;
  scheduled_for?: string | null;
  published_at?: string | null;
  expires_at?: string | null;
  pinned?: boolean;
  status?: string;
};

export async function saveNotice(input: NoticeInput, actor?: SchoolActorContext) {
  const { userId, roles } = resolveSchoolActor(actor);
  if (!hasRolePermission(roles, "create_notices")) {
    throw new Error(
      "Permission denied: creating or updating notices requires create_notices permission.",
    );
  }
  if (input.scope === "school" && !hasRolePermission(roles, "publish_school_notices")) {
    throw new Error(
      "Permission denied: school-wide notices require publish_school_notices permission.",
    );
  }
  const db = erpRepo.getDatabase();
  if (input.campus_id && !erpRepo.canAccessBranch(userId, input.campus_id)) {
    throw new Error("Forbidden: cross-branch notice creation denied.");
  }
  if (input.id) {
    const prev = db.tables.notice_items.find((n) => n.id === input.id);
    if (prev?.campus_id && !erpRepo.canAccessBranch(userId, prev.campus_id)) {
      throw new Error("Forbidden: cross-branch notice update denied.");
    }
  }
  const classIds = input.class_ids ?? [];
  const canAllClasses = hasRolePermission(roles, "view_all_branch_classes");
  const assignedClassIds = new Set(
    db.tables.teacher_assignments
      .filter((ta) => ta.teacher_id === userId)
      .map((ta) => String(ta.class_id)),
  );
  for (const cls of db.tables.classes) {
    if (cls.class_teacher_id === userId) assignedClassIds.add(cls.id);
  }
  for (const cid of classIds) {
    const cls = db.tables.classes.find((c) => c.id === cid);
    if (!cls) throw new Error("One or more target classes do not exist.");
    if (!erpRepo.canAccessBranch(userId, cls.campus_id)) {
      throw new Error("Forbidden: cross-branch notice target denied.");
    }
    if (!canAllClasses && !assignedClassIds.has(cid)) {
      throw new Error("Forbidden: teachers can only target their assigned classes.");
    }
  }
  const accessible = erpRepo.getAccessibleBranches(userId);
  const resolvedCampusId = input.campus_id ?? accessible[0]?.id ?? null;
  const cleanDetailsHtml =
    input.details_html !== undefined && input.details_html !== null
      ? sanitizeRichTextHtml(input.details_html)
      : input.details_html;
  const cleanBody =
    input.body !== undefined
      ? input.body
      : cleanDetailsHtml
        ? stripHtmlSafe(cleanDetailsHtml)
        : null;

  const savedId = input.id ?? makeUuid();
  const now = new Date().toISOString();

  erpRepo.updateDatabase((state) => {
    const list = state.tables.notice_items;
    const idx = list.findIndex((n) => n.id === savedId);
    const prev = idx >= 0 ? list[idx] : null;
    const nextNotice = {
      ...(prev ?? {}),
      ...input,
      id: savedId,
      campus_id: resolvedCampusId,
      author_id: userId,
      body: cleanBody,
      ...(cleanDetailsHtml !== undefined ? { details_html: cleanDetailsHtml } : {}),
      class_ids: classIds,
      student_ids: input.student_ids ?? [],
      attachments: (input.attachments ?? []) as never,
      expires_at: input.expires_at ?? null,
      status: input.status ?? "published",
      created_at: prev?.created_at ?? now,
      updated_at: now,
    };
    if (idx >= 0) list[idx] = nextNotice;
    else list.unshift(nextNotice);

    if (!input.status || input.status === "published") {
      state.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: resolvedCampusId,
        user_id: null,
        target_roles: ["student", "parent", "teacher", "campus_admin", "system_admin"],
        category: "notice",
        title: `Notice Published: ${input.title}`,
        message: `${input.author_name ?? "School Office"} · ${input.scope}`,
        link_to: "/noticeboard",
        entity_id: savedId,
        read_by: [],
        created_at: now,
      });
    }
  });
}

export async function deleteNotice(id: string, actor?: SchoolActorContext) {
  const { userId, roles } = resolveSchoolActor(actor);
  if (!hasRolePermission(roles, "create_notices")) {
    throw new Error("Permission denied: deleting notices requires create_notices permission.");
  }
  const db = erpRepo.getDatabase();
  const existing = db.tables.notice_items.find((n) => n.id === id);
  if (existing) {
    if (existing.campus_id && !erpRepo.canAccessBranch(userId, existing.campus_id)) {
      throw new Error("Forbidden: cross-branch notice deletion denied.");
    }
    if (
      existing.author_id &&
      existing.author_id !== userId &&
      !hasRolePermission(roles, "view_all_branch_classes")
    ) {
      throw new Error("Forbidden: you can only delete notices you authored.");
    }
  }
  unwrap(await erpRepo.from("notice_items").delete().eq("id", id));
}

export function noticesForStudent(notices: Notice[], student: Student | null) {
  const todayIso = getTodayIsoLocal();
  const publishedOnly = notices.filter((n) => {
    const ext = n as {
      status?: string;
      recipient_groups?: string[];
      class_ids?: string[];
      student_ids?: string[];
    };
    if (ext.status === "draft" || ext.status === "withdrawn") return false;
    if (n.expires_at && n.expires_at.slice(0, 10) < todayIso) return false;
    const groups = Array.isArray(ext.recipient_groups) ? ext.recipient_groups : [];
    const staffOnlyTargeted =
      groups.length > 0 &&
      groups.every((g) => g.startsWith("staff_group:")) &&
      (ext.class_ids ?? []).length === 0 &&
      (ext.student_ids ?? []).length === 0;
    if (staffOnlyTargeted) return false;
    return true;
  });
  if (!student) return publishedOnly.filter((n) => n.scope === "school");
  return publishedOnly.filter(
    (n) =>
      n.scope === "school" ||
      (n.scope === "class" && n.class_ids.includes(student.class_id)) ||
      (n.scope === "students" && n.student_ids.includes(student.id)),
  );
}

/* ------------------------------ CCE assessment ------------------------------ */

export type CceScholastic = {
  id: string;
  student_id: string;
  subject: string;
  term: string;
  fa1: number | null;
  fa2: number | null;
  sa1: number | null;
  fa3: number | null;
  fa4: number | null;
  sa2: number | null;
};

export type CceCoScholastic = {
  id: string;
  student_id: string;
  term: string;
  discipline: string | null;
  art_education: string | null;
  work_education: string | null;
  health_pe: string | null;
  life_skills: string | null;
  values_grade: string | null;
  participation: string | null;
};

export async function listCce(studentId: string) {
  const [sch, co] = await Promise.all([
    erpRepo.from("cce_scholastic").select("*").eq("student_id", studentId).order("subject"),
    erpRepo.from("cce_coscholastic").select("*").eq("student_id", studentId),
  ]);
  return {
    scholastic: (sch.data ?? []) as CceScholastic[],
    coScholastic: (co.data ?? []) as CceCoScholastic[],
  };
}

export async function saveScholastic(
  row: Partial<CceScholastic> & { student_id: string; subject: string; term: string },
  actor?: SchoolActorContext,
) {
  assertCanManageStudentRecord({
    studentId: row.student_id,
    permission: "manage_cce",
    actor,
  });
  unwrap(
    await erpRepo.from("cce_scholastic").upsert({ ...row, academic_year: ACADEMIC_YEAR } as never, {
      onConflict: "student_id,subject,term,academic_year",
    }),
  );
}

export async function saveCoScholastic(
  row: Partial<CceCoScholastic> & { student_id: string; term: string },
  actor?: SchoolActorContext,
) {
  assertCanManageStudentRecord({
    studentId: row.student_id,
    permission: "manage_cce",
    actor,
  });
  unwrap(
    await erpRepo
      .from("cce_coscholastic")
      .upsert({ ...row, academic_year: ACADEMIC_YEAR } as never, {
        onConflict: "student_id,term,academic_year",
      }),
  );
}

/* ---------------------------------- PUPA ---------------------------------- */

export type PupaReport = {
  id: string;
  student_id: string;
  class_id: string | null;
  staff_id: string | null;
  academic_year: string;
  term: string;
  strengths: string | null;
  improvements: string | null;
  observations: string | null;
  parent_support: string | null;
  remarks: string | null;
  status: string;
  submitted_at: string | null;
  updated_at: string;
};

export async function getPupa(studentId: string, term: string) {
  const { data } = await erpRepo
    .from("pupa_reports")
    .select("*")
    .eq("student_id", studentId)
    .eq("term", term)
    .eq("academic_year", ACADEMIC_YEAR)
    .maybeSingle();
  return (data ?? null) as PupaReport | null;
}

export async function listPupa(studentId: string) {
  return unwrap(
    await erpRepo.from("pupa_reports").select("*").eq("student_id", studentId).order("term"),
  ) as PupaReport[];
}

export async function savePupa(
  input: {
    student_id: string;
    class_id?: string | null;
    staff_id?: string | null;
    term: string;
    strengths?: string | null;
    improvements?: string | null;
    observations?: string | null;
    parent_support?: string | null;
    remarks?: string | null;
    status: "draft" | "final";
  },
  actor?: SchoolActorContext,
) {
  assertCanManageStudentRecord({
    studentId: input.student_id,
    allowedRoles: ["teacher", "campus_admin", "system_admin"],
    actor,
  });
  unwrap(
    await erpRepo.from("pupa_reports").upsert(
      {
        ...input,
        academic_year: ACADEMIC_YEAR,
        submitted_at: input.status === "final" ? new Date().toISOString() : null,
      } as never,
      { onConflict: "student_id,academic_year,term" },
    ),
  );
}

/* ------------------------------ report cards ------------------------------ */

export type ReportCard = {
  id: string;
  student_id: string;
  term: string;
  file_url: string | null;
  overall_grade: string | null;
  percentage: number | null;
  published_on: string | null;
};

export async function listReportCards(studentId: string) {
  return unwrap(
    await erpRepo
      .from("report_cards")
      .select("*")
      .eq("student_id", studentId)
      .order("published_on"),
  ) as ReportCard[];
}

export function listStudentAssessments(studentId: string, classId: string) {
  const db = erpRepo.getDatabase();
  const classAssessments = (db.tables.assessments ?? [])
    .filter((a) => a.class_id === classId && a.status !== "draft")
    .sort((a, b) => b.date.localeCompare(a.date));
  const resultMap = new Map(
    (db.tables.assessment_results ?? [])
      .filter((r) => r.student_id === studentId)
      .map((r) => [r.assessment_id, r]),
  );
  return classAssessments.map((assessment) => ({
    assessment,
    result: resultMap.get(assessment.id) ?? null,
  }));
}

/* ------------------------------ grade helpers ------------------------------ */

export function gradeFor(percentage: number | null | undefined) {
  if (percentage == null || Number.isNaN(percentage)) return { letter: "—", points: 0 };
  if (percentage >= 91) return { letter: "A+", points: 10 };
  if (percentage >= 81) return { letter: "A", points: 9 };
  if (percentage >= 71) return { letter: "B+", points: 8 };
  if (percentage >= 61) return { letter: "B", points: 7 };
  if (percentage >= 51) return { letter: "C+", points: 6 };
  if (percentage >= 41) return { letter: "C", points: 5 };
  if (percentage >= 33) return { letter: "D", points: 4 };
  return { letter: "E", points: 2 };
}

export function subjectPercentage(row: CceScholastic) {
  const isTerm1 = row.term === "Term 1";
  const fa: (number | null)[] = [isTerm1 ? row.fa1 : row.fa3, isTerm1 ? row.fa2 : row.fa4];
  const sa = isTerm1 ? row.sa1 : row.sa2;
  const faScore = fa.reduce<number>((sum, v) => sum + (v ?? 0), 0);
  const saScore = ((sa ?? 0) / 100) * 60;
  const hasAny = fa.some((v) => v != null) || sa != null;
  if (!hasAny) return null;
  return Math.round((faScore + saScore) * 10) / 10;
}

export function overallPercentage(rows: CceScholastic[]) {
  const vals = rows.map(subjectPercentage).filter((v): v is number => v != null);
  if (!vals.length) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

/* ------------------------------ file uploads ------------------------------ */

export async function uploadAttachment(file: File, folder = "attachments"): Promise<Attachment> {
  return fileVault.saveFile(file, folder);
}

/* --------------------------- student homework status --------------------------- */

export async function setHomeworkStatus(
  input: {
    homework_id: string;
    student_id: string;
    status: "pending" | "submitted";
  },
  actor?: SchoolActorContext,
) {
  assertStudentSelfOwnership(input.student_id, actor);
  unwrap(
    await erpRepo.from("homework_status").upsert(
      {
        homework_id: input.homework_id,
        student_id: input.student_id,
        status: input.status,
        submitted_at: input.status === "submitted" ? new Date().toISOString() : null,
      } as never,
      { onConflict: "homework_id,student_id" },
    ),
  );
}

/* ------------------------------ notice reads ------------------------------ */

export type NoticeRead = { notice_id: string; student_id: string; read_at: string };

export async function listNoticeReads(studentId: string) {
  return unwrap(
    await erpRepo
      .from("notice_reads")
      .select("notice_id, student_id, read_at")
      .eq("student_id", studentId),
  ) as NoticeRead[];
}

export async function markNoticeRead(
  noticeId: string,
  studentId: string,
  actor?: SchoolActorContext,
) {
  assertStudentSelfOwnership(studentId, actor);
  unwrap(
    await erpRepo
      .from("notice_reads")
      .upsert({ notice_id: noticeId, student_id: studentId } as never, {
        onConflict: "notice_id,student_id",
      }),
  );
}

export async function markAllNoticesRead(
  noticeIds: string[],
  studentId: string,
  actor?: SchoolActorContext,
) {
  if (!noticeIds.length) return;
  assertStudentSelfOwnership(studentId, actor);
  unwrap(
    await erpRepo
      .from("notice_reads")
      .upsert(noticeIds.map((notice_id) => ({ notice_id, student_id: studentId })) as never, {
        onConflict: "notice_id,student_id",
      }),
  );
}

/* -------------------------------- timetable -------------------------------- */

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
export type Day = (typeof DAYS)[number];

export type TimetableSlot = {
  id: string;
  day: Day | string;
  period_no: number;
  start_time: string;
  end_time: string;
  subject: string;
  teacher: string;
  room: string;
  is_break?: boolean;
};

export type Timetable = {
  id: string;
  class_id: string;
  academic_year: string;
  status: string;
  draft_slots: TimetableSlot[];
  published_slots: TimetableSlot[];
  updated_by_name: string | null;
  published_by_name: string | null;
  published_at: string | null;
  updated_at: string;
};

function normaliseTimetable(row: Record<string, unknown> | null): Timetable | null {
  if (!row) return null;
  return {
    ...(row as unknown as Timetable),
    draft_slots: (row["draft_slots"] as TimetableSlot[]) ?? [],
    published_slots: (row["published_slots"] as TimetableSlot[]) ?? [],
  };
}

export async function getTimetable(classId: string, academicYear = ACADEMIC_YEAR) {
  const { data, error } = await erpRepo
    .from("timetables")
    .select("*")
    .eq("class_id", classId)
    .eq("academic_year", academicYear)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return normaliseTimetable(data as never);
}

export async function saveTimetableDraft(
  input: {
    classId: string;
    academicYear?: string;
    slots: TimetableSlot[];
    editorName: string;
  },
  actor?: SchoolActorContext,
) {
  assertCanManageClassResource({
    classId: input.classId,
    allowedRoles: ["teacher", "campus_admin", "system_admin"],
    actor,
  });
  const row = {
    class_id: input.classId,
    academic_year: input.academicYear ?? ACADEMIC_YEAR,
    draft_slots: input.slots as never,
    status: "draft",
    updated_by_name: input.editorName,
    updated_at: new Date().toISOString(),
  };
  unwrap(
    await erpRepo.from("timetables").upsert(row as never, { onConflict: "class_id,academic_year" }),
  );
}

export type TimetableConflict = {
  id: string;
  severity: "error" | "warning";
  kind: "teacher_clash" | "room_clash" | "invalid_time" | "slot_overlap" | "duplicate_period";
  day: string;
  period_no: number;
  message: string;
  conflictingClassLabel?: string;
};

function parseMinutes(hhmm: string | undefined | null): number | null {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function detectTimetableConflicts(opts: {
  classId: string;
  academicYear?: string;
  slots: TimetableSlot[];
}): TimetableConflict[] {
  const db = erpRepo.getDatabase();
  const targetCls = db.tables.classes.find((c) => c.id === opts.classId);
  const year = opts.academicYear ?? ACADEMIC_YEAR;
  const conflicts: TimetableConflict[] = [];

  // 1. Validate intra-class timings, overlaps, and duplicate periods
  const byDay = new Map<string, TimetableSlot[]>();
  for (const s of opts.slots) {
    const startM = parseMinutes(s.start_time);
    const endM = parseMinutes(s.end_time);
    if (startM === null || endM === null || startM >= endM) {
      conflicts.push({
        id: `invalid:${s.id}`,
        severity: "error",
        kind: "invalid_time",
        day: s.day,
        period_no: s.period_no,
        message: `${s.day} Period ${s.period_no}: Start time (${s.start_time}) must be earlier than end time (${s.end_time}).`,
      });
    }
    const list = byDay.get(s.day) ?? [];
    list.push(s);
    byDay.set(s.day, list);
  }

  for (const [day, daySlots] of byDay.entries()) {
    const seenPeriods = new Map<number, TimetableSlot>();
    for (let i = 0; i < daySlots.length; i++) {
      const a = daySlots[i]!;
      const prevPeriod = seenPeriods.get(a.period_no);
      if (prevPeriod && !a.is_break && !prevPeriod.is_break) {
        conflicts.push({
          id: `dup:${day}:${a.period_no}:${a.id}`,
          severity: "warning",
          kind: "duplicate_period",
          day,
          period_no: a.period_no,
          message: `${day} Period ${a.period_no} is assigned more than once (${prevPeriod.subject} and ${a.subject}).`,
        });
      } else if (!a.is_break) {
        seenPeriods.set(a.period_no, a);
      }

      const aStart = parseMinutes(a.start_time);
      const aEnd = parseMinutes(a.end_time);
      if (aStart === null || aEnd === null || aStart >= aEnd) continue;
      for (let j = i + 1; j < daySlots.length; j++) {
        const b = daySlots[j]!;
        const bStart = parseMinutes(b.start_time);
        const bEnd = parseMinutes(b.end_time);
        if (bStart === null || bEnd === null || bStart >= bEnd) continue;
        if (aStart < bEnd && bStart < aEnd) {
          conflicts.push({
            id: `overlap:${day}:${a.id}:${b.id}`,
            severity: "error",
            kind: "slot_overlap",
            day,
            period_no: a.period_no,
            message: `${day} Periods ${a.period_no} (${a.start_time}–${a.end_time}) and ${b.period_no} (${b.start_time}–${b.end_time}) overlap within the same class.`,
          });
        }
      }
    }
  }

  // 2. Cross-class teacher conflict within the same campus branch
  if (targetCls) {
    const branchClassMap = new Map(
      db.tables.classes
        .filter((c) => c.campus_id === targetCls.campus_id && c.id !== opts.classId)
        .map((c) => [c.id, c]),
    );

    for (const tt of db.tables.timetables ?? []) {
      const otherCls = branchClassMap.get(String(tt.class_id));
      if (!otherCls) continue;
      if ((tt.academic_year || ACADEMIC_YEAR) !== year) continue;
      const pub = Array.isArray(tt.published_slots) ? (tt.published_slots as TimetableSlot[]) : [];
      const draft = Array.isArray(tt.draft_slots) ? (tt.draft_slots as TimetableSlot[]) : [];
      const otherSlots = pub.length ? pub : draft;
      const otherLabel =
        otherCls.grade === "Demo class"
          ? `Demo class-${otherCls.section}`
          : `Class ${otherCls.grade}-${otherCls.section}`;

      for (const s of opts.slots) {
        if (s.is_break) continue;
        const teacherNorm = s.teacher?.trim().toLowerCase();
        const roomNorm = s.room?.trim().toLowerCase();
        const validTeacher = Boolean(
          teacherNorm && teacherNorm !== "tbd" && teacherNorm !== "break",
        );
        const validRoom = Boolean(
          roomNorm &&
          roomNorm !== "tbd" &&
          roomNorm !== "—" &&
          roomNorm !== "-" &&
          roomNorm !== "n/a",
        );
        if (!validTeacher && !validRoom) continue;
        const sStart = parseMinutes(s.start_time);
        const sEnd = parseMinutes(s.end_time);

        for (const o of otherSlots) {
          if (o.is_break) continue;
          if (o.day !== s.day) continue;

          const oStart = parseMinutes(o.start_time);
          const oEnd = parseMinutes(o.end_time);
          const timeOverlap =
            sStart !== null &&
            sEnd !== null &&
            oStart !== null &&
            oEnd !== null &&
            sStart < oEnd &&
            oStart < sEnd;
          const overlaps = timeOverlap || (sStart === null && o.period_no === s.period_no);
          if (!overlaps) continue;

          if (validTeacher && o.teacher?.trim().toLowerCase() === teacherNorm) {
            conflicts.push({
              id: `teacher:${s.id}:${otherCls.id}:${o.id}`,
              severity: "error",
              kind: "teacher_clash",
              day: s.day,
              period_no: s.period_no,
              conflictingClassLabel: otherLabel,
              message: `${s.teacher} is already scheduled in ${otherLabel} on ${s.day} (${o.start_time}–${o.end_time}, ${o.subject}).`,
            });
          }

          if (validRoom && o.room?.trim().toLowerCase() === roomNorm) {
            conflicts.push({
              id: `room:${s.id}:${otherCls.id}:${o.id}`,
              severity: "error",
              kind: "room_clash",
              day: s.day,
              period_no: s.period_no,
              conflictingClassLabel: otherLabel,
              message: `Room / Lab "${s.room}" is already booked by ${otherLabel} on ${s.day} (${o.start_time}–${o.end_time}, ${o.subject}).`,
            });
          }
        }
      }
    }
  }

  return conflicts;
}

export function listTeacherTimetableSchedule(opts: {
  teacherName: string;
  branchId?: string | null;
  academicYear?: string;
}): { classId: string; classLabel: string; slot: TimetableSlot }[] {
  const db = erpRepo.getDatabase();
  const targetNorm = opts.teacherName.trim().toLowerCase();
  if (!targetNorm) return [];
  const year = opts.academicYear ?? ACADEMIC_YEAR;
  const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));
  const results: { classId: string; classLabel: string; slot: TimetableSlot }[] = [];

  for (const tt of db.tables.timetables ?? []) {
    if ((tt.academic_year || ACADEMIC_YEAR) !== year) continue;
    const cls = classMap.get(String(tt.class_id));
    if (!cls) continue;
    if (opts.branchId && opts.branchId !== "all" && cls.campus_id !== opts.branchId) continue;
    const pub = Array.isArray(tt.published_slots) ? (tt.published_slots as TimetableSlot[]) : [];
    const draft = Array.isArray(tt.draft_slots) ? (tt.draft_slots as TimetableSlot[]) : [];
    const slots = pub.length ? pub : draft;
    const classLabel =
      cls.grade === "Demo class"
        ? `Demo class-${cls.section}`
        : `Class ${cls.grade}-${cls.section}`;
    for (const slot of slots) {
      if (slot.is_break) continue;
      if (slot.teacher?.trim().toLowerCase() === targetNorm) {
        results.push({ classId: cls.id, classLabel, slot });
      }
    }
  }
  const dayIdx = (d: string) => {
    const i = (DAYS as readonly string[]).indexOf(d);
    return i === -1 ? 99 : i;
  };
  return results.sort(
    (a, b) =>
      dayIdx(a.slot.day) - dayIdx(b.slot.day) ||
      a.slot.period_no - b.slot.period_no ||
      a.slot.start_time.localeCompare(b.slot.start_time),
  );
}

export async function publishTimetable(
  input: {
    classId: string;
    academicYear?: string;
    slots: TimetableSlot[];
    editorName: string;
    allowTeacherConflictOverride?: boolean;
  },
  actor?: SchoolActorContext,
) {
  const { userId, cls } = assertCanManageClassResource({
    classId: input.classId,
    allowedRoles: ["teacher", "campus_admin", "system_admin"],
    actor,
  });
  const conflicts = detectTimetableConflicts({
    classId: input.classId,
    academicYear: input.academicYear,
    slots: input.slots,
  });
  const hardErrors = conflicts.filter(
    (c) =>
      c.kind === "invalid_time" ||
      c.kind === "slot_overlap" ||
      c.kind === "room_clash" ||
      (c.kind === "teacher_clash" && !input.allowTeacherConflictOverride),
  );
  if (hardErrors.length > 0) {
    throw new Error(hardErrors[0]!.message);
  }
  const now = new Date().toISOString();
  const year = input.academicYear ?? ACADEMIC_YEAR;
  const row = {
    class_id: input.classId,
    academic_year: year,
    draft_slots: input.slots as never,
    published_slots: input.slots as never,
    status: "published",
    updated_by_name: input.editorName,
    published_by_name: input.editorName,
    published_at: now,
    updated_at: now,
  };
  const { data: savedRow } = unwrap(
    await erpRepo.from("timetables").upsert(row as never, { onConflict: "class_id,academic_year" }),
  );
  const clsLabel =
    cls.grade === "Demo class" ? `Demo class-${cls.section}` : `Class ${cls.grade}-${cls.section}`;
  erpRepo.updateDatabase((db) => {
    const existing = db.tables.timetable_revisions.filter(
      (r) => r.class_id === input.classId && r.academic_year === year,
    );
    const nextVersion = existing.reduce((max, r) => Math.max(max, r.version_no), 0) + 1;
    db.tables.timetable_revisions.push({
      id: `ttrev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      timetable_id: (savedRow as { id?: string } | null)?.id ?? null,
      class_id: input.classId,
      class_label: clsLabel,
      academic_year: year,
      version_no: nextVersion,
      slots_snapshot: input.slots.map((s) => ({ ...s })),
      summary: `Published v${nextVersion} (${input.slots.length} slot${input.slots.length === 1 ? "" : "s"})`,
      published_by_user_id: userId,
      published_by_name: input.editorName,
      published_at: now,
    });
  });
  pushSchoolNotification({
    branch_id: cls.campus_id,
    target_roles: ["student", "parent", "teacher", "campus_admin"],
    category: "timetable",
    title: `Timetable Published: ${clsLabel}`,
    message: `Updated ${year} weekly schedule published by ${input.editorName}.`,
    link_to: "/timetable",
    entity_id: input.classId,
  });
  erpRepo.recordAuditLog({
    branch_id: cls.campus_id,
    entity_type: "timetable",
    entity_id: input.classId,
    action: "timetable_published",
    summary: `Published timetable for ${clsLabel} (${input.slots.length} slots)`,
    actor_user_id: userId,
    actor_name: input.editorName,
  });
}

export function sortSlots(slots: TimetableSlot[]) {
  const dayIndex = (d: string) => {
    const i = (DAYS as readonly string[]).indexOf(d);
    return i === -1 ? 99 : i;
  };
  return [...slots].sort(
    (a, b) =>
      dayIndex(a.day) - dayIndex(b.day) ||
      a.period_no - b.period_no ||
      a.start_time.localeCompare(b.start_time),
  );
}

export function todayDay(): Day {
  const map: Day[] = ["Mon", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const d = new Date().getDay();
  return map[d === 0 ? 0 : d] ?? "Mon";
}

export function subscribeTimetableUpdates(cb: () => void): () => void {
  return erpRepo.subscribeDatabase(cb);
}
