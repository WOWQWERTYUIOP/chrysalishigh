import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import { hasRolePermission } from "@/lib/permissions";
import { isStudentActive } from "@/lib/attendance-reconciliation";
import {
  computeWeightedSubjectMark,
  detectScheduleConflicts,
  evaluateStudentExamResult,
  type ScheduleConflictItem,
  type StudentExamEvaluation,
} from "@/lib/grading-engine";
import type {
  AppRole,
  ClassRow,
  ExamComponentConfig,
  ExamGradingConfig,
  ExamMarksSubmission,
  ExamScheduleEntry,
  ExamStudentMarkRecord,
  ExamSubjectConfig,
  ExamTypeConfig,
  ExaminationRecord,
  ExaminationStatus,
  MarksSubmissionStage,
  NotificationCategory,
  PermissionKey,
  StudentMarkAttendanceStatus,
  StudentRow,
} from "@/lib/storage/types";

export interface ExamActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

export const examQk = {
  types: () => ["exams", "types"] as const,
  grading: (branchId?: string | null) => ["exams", "grading", branchId ?? "all"] as const,
  list: (branchId?: string | null) => ["exams", "list", branchId ?? "all"] as const,
  detail: (examId: string) => ["exams", "detail", examId] as const,
  teacherWorkspace: (userId?: string | null) => ["exams", "teacher", userId ?? "anon"] as const,
  marksSheet: (examId: string, examSubjectId: string) =>
    ["exams", "marks-sheet", examId, examSubjectId] as const,
  studentAcademics: (studentId: string) => ["exams", "student", studentId] as const,
};

function resolveActor(actor?: ExamActorContext): {
  userId: string;
  actorName: string;
  roles: AppRole[];
  primaryRole: AppRole;
} {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for examination operations.");
  }
  const db = erpRepo.getDatabase();
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  if (roles.length === 0) {
    throw new Error("Permission denied: no active role assigned.");
  }
  const user = db.users.find((u) => u.id === userId);
  const profile = db.tables.profiles.find((p) => p.id === userId);
  const actorName = String(
    profile?.full_name || user?.user_metadata?.full_name || user?.email || userId,
  );
  return { userId, actorName, roles, primaryRole: roles[0]! };
}

function assertStaffPermission(opts: {
  actor?: ExamActorContext;
  permission: PermissionKey | PermissionKey[];
  branchId?: string | null;
}) {
  const resolved = resolveActor(opts.actor);
  if (resolved.roles.every((r) => r === "student" || r === "parent")) {
    throw new Error("Permission denied: staff or faculty authorization required.");
  }
  const ok = Array.isArray(opts.permission)
    ? opts.permission.some((p) => hasRolePermission(resolved.roles, p))
    : hasRolePermission(resolved.roles, opts.permission);
  if (!ok) {
    throw new Error("Permission denied: missing examination authorization.");
  }
  if (opts.branchId) {
    if (!erpRepo.canAccessBranch(resolved.userId, opts.branchId)) {
      throw new Error("Forbidden: branch outside your authorized campus scope.");
    }
  }
  return resolved;
}

function getTeacherAssignedClassSubjects(userId: string): {
  classTeacherClassIds: Set<string>;
  assignedPairs: Array<{ classId: string; subject: string | null }>;
} {
  const db = erpRepo.getDatabase();
  const classTeacherClassIds = new Set(
    (db.tables.classes ?? []).filter((c) => c.class_teacher_id === userId).map((c) => c.id),
  );
  const assignedPairs = (db.tables.teacher_assignments ?? [])
    .filter((ta) => String(ta.teacher_id ?? "") === userId)
    .map((ta) => ({
      classId: String(ta.class_id ?? ""),
      subject: typeof ta.subject === "string" && ta.subject.trim() ? ta.subject.trim() : null,
    }))
    .filter((p) => p.classId.length > 0);
  return { classTeacherClassIds, assignedPairs };
}

export function isTeacherAssignedToExamSubject(
  userId: string,
  roles: AppRole[],
  classId: string,
  subject: string,
): boolean {
  if (roles.some((r) => r === "system_admin" || r === "campus_admin")) return true;
  if (
    hasRolePermission(roles, "exam_review_marks") ||
    hasRolePermission(roles, "exam_approve_marks")
  ) {
    return true;
  }
  const { classTeacherClassIds, assignedPairs } = getTeacherAssignedClassSubjects(userId);
  if (classTeacherClassIds.has(classId)) return true;
  const normSubj = subject.trim().toLowerCase();
  return assignedPairs.some(
    (p) => p.classId === classId && (p.subject === null || p.subject.toLowerCase() === normSubj),
  );
}

function pushExamNotification(input: {
  branchId: string | null;
  userId?: string | null;
  targetRoles: AppRole[];
  category: NotificationCategory;
  title: string;
  message: string;
  linkTo?: string;
  entityId?: string | null;
}) {
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    db.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: input.branchId,
      user_id: input.userId ?? null,
      target_roles: input.targetRoles,
      category: input.category,
      title: input.title,
      message: input.message,
      link_to: input.linkTo,
      entity_id: input.entityId ?? null,
      read_by: [],
      created_at: now,
    });
    if (db.tables.notifications.length > 350) {
      db.tables.notifications.length = 350;
    }
  });
}

/* ---------------- Configurable Exam Types & Grading Rules ---------------- */

export function listExamTypes(includeInactive = false): ExamTypeConfig[] {
  const list = erpRepo.getDatabase().tables.exam_types ?? [];
  return includeInactive ? list : list.filter((t) => t.active);
}

export function saveExamType(
  input: {
    id?: string;
    code: string;
    name: string;
    description?: string | null;
    school_approved?: boolean;
    active?: boolean;
  },
  actor?: ExamActorContext,
): ExamTypeConfig {
  const resolved = assertStaffPermission({ actor, permission: ["exam_create", "exam_edit"] });
  const code = input.code.trim().toUpperCase();
  const name = input.name.trim();
  if (!code || !name) throw new Error("Exam type code and name are required.");

  const now = new Date().toISOString();
  let saved!: ExamTypeConfig;

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.exam_types ??= []);
    const dup = list.find((t) => t.id !== input.id && t.code.trim().toUpperCase() === code);
    if (dup) throw new Error(`Exam type code "${code}" already exists.`);

    const idx = input.id ? list.findIndex((t) => t.id === input.id) : -1;
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        code,
        name,
        description: input.description ?? list[idx]!.description,
        school_approved: input.school_approved ?? list[idx]!.school_approved,
        active: input.active ?? list[idx]!.active,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      saved = {
        id: makeUuid(),
        code,
        name,
        description: input.description ?? null,
        is_system_default: false,
        school_approved: input.school_approved ?? true,
        active: input.active ?? true,
        created_at: now,
        updated_at: now,
      };
      list.push(saved);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: null,
    module: "examinations",
    entity_type: "examination",
    entity_id: saved.id,
    action: input.id ? "exam_type_updated" : "exam_type_created",
    summary: `Exam type "${saved.name}" (${saved.code}) saved.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return saved;
}

export function listGradingConfigs(branchId?: string | null): ExamGradingConfig[] {
  const list = erpRepo.getDatabase().tables.exam_grading_configs ?? [];
  if (!branchId || branchId === "all") return list;
  return list.filter((g) => g.branch_id === null || g.branch_id === branchId);
}

export function saveGradingConfig(
  input: Omit<ExamGradingConfig, "id" | "updated_by" | "updated_at"> & { id?: string },
  actor?: ExamActorContext,
): ExamGradingConfig {
  const resolved = assertStaffPermission({
    actor,
    permission: ["exam_edit", "exam_create"],
    branchId: input.branch_id,
  });
  if (!input.name.trim()) throw new Error("Grading rule name is required.");
  if (input.grade_bands.length === 0) {
    throw new Error("At least one grade boundary band is required.");
  }

  const now = new Date().toISOString();
  let saved!: ExamGradingConfig;

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.exam_grading_configs ??= []);
    const idx = input.id ? list.findIndex((g) => g.id === input.id) : -1;
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        ...input,
        id: list[idx]!.id,
        updated_by: resolved.actorName,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      saved = {
        ...input,
        id: makeUuid(),
        updated_by: resolved.actorName,
        updated_at: now,
      };
      list.unshift(saved);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: saved.branch_id,
    module: "examinations",
    entity_type: "grading_config",
    entity_id: saved.id,
    action: input.id ? "grading_config_updated" : "grading_config_created",
    summary: `Grading rule "${saved.name}" (${saved.academic_year}) saved; school_approved=${saved.school_approved}.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return saved;
}

/* ---------------- Examinations, Subjects & Timetable Manager ---------------- */

export function listExaminations(opts?: {
  branchId?: string | null;
  includeArchived?: boolean;
  actor?: ExamActorContext;
}): ExaminationRecord[] {
  const db = erpRepo.getDatabase();
  const userId = opts?.actor?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  const authScope = userId ? erpRepo.getAuthorizedBranchIds(userId) : null;
  return (db.tables.examinations ?? [])
    .filter((e) => {
      if (!opts?.includeArchived && e.archived) return false;
      if (authScope && !authScope.includes(e.branch_id)) return false;
      if (opts?.branchId && opts.branchId !== "all" && e.branch_id !== opts.branchId) return false;
      return true;
    })
    .sort(
      (a, b) =>
        b.start_date.localeCompare(a.start_date) || b.created_at.localeCompare(a.created_at),
    );
}

export interface ExaminationDetail {
  exam: ExaminationRecord;
  subjects: ExamSubjectConfig[];
  schedules: ExamScheduleEntry[];
  submissions: ExamMarksSubmission[];
  conflicts: ScheduleConflictItem[];
  classes: ClassRow[];
}

export function getExaminationDetail(examId: string): ExaminationDetail | null {
  const db = erpRepo.getDatabase();
  const exam = (db.tables.examinations ?? []).find((e) => e.id === examId);
  if (!exam) return null;

  const classes = (db.tables.classes ?? []).filter((c) => exam.class_ids.includes(c.id));
  const classLabelById = new Map(classes.map((c) => [c.id, `Grade ${c.grade}-${c.section}`]));
  const subjects = (db.tables.exam_subjects ?? [])
    .filter((s) => s.exam_id === examId)
    .sort((a, b) => a.sort_order - b.sort_order || a.subject.localeCompare(b.subject));
  const schedules = (db.tables.exam_schedules ?? [])
    .filter((s) => s.exam_id === examId)
    .sort(
      (a, b) => a.exam_date.localeCompare(b.exam_date) || a.start_time.localeCompare(b.start_time),
    );
  const submissions = (db.tables.exam_marks_submissions ?? []).filter((m) => m.exam_id === examId);
  const conflicts = detectScheduleConflicts(schedules, exam, classLabelById);

  return { exam, subjects, schedules, submissions, conflicts, classes };
}

export function saveExamination(
  input: {
    id?: string;
    name: string;
    exam_type_id: string;
    academic_year: string;
    branch_id: string;
    class_ids: string[];
    start_date: string;
    end_date: string;
    marks_entry_deadline?: string | null;
    grading_config_id?: string | null;
    instructions?: string | null;
    status?: ExaminationStatus;
    school_approved?: boolean;
  },
  actor?: ExamActorContext,
): ExaminationRecord {
  const resolved = assertStaffPermission({
    actor,
    permission: input.id ? "exam_edit" : "exam_create",
    branchId: input.branch_id,
  });

  if (!input.name.trim()) throw new Error("Examination title is required.");
  if (!input.start_date || !input.end_date || input.end_date < input.start_date) {
    throw new Error("End date must be on or after start date.");
  }
  if (input.class_ids.length === 0) {
    throw new Error("Select at least one class/section for this examination.");
  }

  const db = erpRepo.getDatabase();
  const examType = (db.tables.exam_types ?? []).find((t) => t.id === input.exam_type_id);
  if (!examType) throw new Error("Selected examination type was not found.");

  const selectedClasses = (db.tables.classes ?? []).filter(
    (c) => input.class_ids.includes(c.id) && c.campus_id === input.branch_id,
  );
  if (selectedClasses.length === 0) {
    throw new Error("Selected classes do not belong to the selected campus.");
  }
  const grades = Array.from(new Set(selectedClasses.map((c) => c.grade)));
  const now = new Date().toISOString();
  let saved!: ExaminationRecord;

  erpRepo.updateDatabase((draft) => {
    const list = (draft.tables.examinations ??= []);
    const idx = input.id ? list.findIndex((e) => e.id === input.id) : -1;
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        name: input.name.trim(),
        exam_type_id: examType.id,
        exam_type_name: examType.name,
        academic_year: input.academic_year.trim(),
        branch_id: input.branch_id,
        grades,
        class_ids: selectedClasses.map((c) => c.id),
        start_date: input.start_date,
        end_date: input.end_date,
        marks_entry_deadline: input.marks_entry_deadline ?? null,
        grading_config_id: input.grading_config_id ?? list[idx]!.grading_config_id,
        instructions: input.instructions ?? null,
        status: input.status ?? list[idx]!.status,
        school_approved: input.school_approved ?? list[idx]!.school_approved,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      const seq = list.length + 101;
      saved = {
        id: makeUuid(),
        exam_code: `EXM-${examType.code}-${input.academic_year.slice(0, 4)}-${seq}`,
        name: input.name.trim(),
        exam_type_id: examType.id,
        exam_type_name: examType.name,
        academic_year: input.academic_year.trim(),
        branch_id: input.branch_id,
        grades,
        class_ids: selectedClasses.map((c) => c.id),
        start_date: input.start_date,
        end_date: input.end_date,
        marks_entry_deadline: input.marks_entry_deadline ?? null,
        grading_config_id:
          input.grading_config_id ?? draft.tables.exam_grading_configs?.[0]?.id ?? null,
        instructions: input.instructions ?? null,
        status: input.status ?? "draft",
        timetable_published: false,
        results_published: false,
        school_approved: input.school_approved ?? false,
        archived: false,
        created_by_user_id: resolved.userId,
        created_by_name: resolved.actorName,
        created_at: now,
        updated_at: now,
      };
      list.unshift(saved);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: saved.branch_id,
    module: "examinations",
    entity_type: "examination",
    entity_id: saved.id,
    action: input.id ? "examination_updated" : "examination_created",
    summary: `Examination "${saved.name}" (${saved.exam_code}) saved for grades ${saved.grades.join(", ")}.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return saved;
}

export function archiveExamination(
  examId: string,
  archived: boolean,
  actor?: ExamActorContext,
): ExaminationRecord {
  const resolved = assertStaffPermission({ actor, permission: "exam_edit" });
  const now = new Date().toISOString();
  let updated!: ExaminationRecord;
  erpRepo.updateDatabase((db) => {
    const exam = db.tables.examinations.find((e) => e.id === examId);
    if (!exam) throw new Error("Examination not found.");
    assertStaffPermission({ actor, permission: "exam_edit", branchId: exam.branch_id });
    exam.archived = archived;
    exam.status = archived ? "archived" : "draft";
    exam.updated_at = now;
    updated = { ...exam };
  });
  erpRepo.recordAuditLog({
    branch_id: updated.branch_id,
    module: "examinations",
    entity_type: "examination",
    entity_id: updated.id,
    action: archived ? "examination_archived" : "examination_unarchived",
    summary: `Examination "${updated.name}" marked ${archived ? "archived" : "active"}.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });
  return updated;
}

export function saveExamSubject(
  input: {
    id?: string;
    exam_id: string;
    class_id: string;
    subject: string;
    max_marks: number;
    passing_marks: number;
    has_components?: boolean;
    components?: Partial<ExamComponentConfig>;
    is_optional?: boolean;
    exclude_from_aggregate_if_exempt?: boolean;
    sort_order?: number;
  },
  actor?: ExamActorContext,
): ExamSubjectConfig {
  const exam = erpRepo.getDatabase().tables.examinations.find((e) => e.id === input.exam_id);
  if (!exam) throw new Error("Examination not found.");
  const resolved = assertStaffPermission({
    actor,
    permission: ["exam_create", "exam_edit"],
    branchId: exam.branch_id,
  });

  const subject = input.subject.trim();
  if (!subject) throw new Error("Subject name is required.");
  if (!Number.isFinite(input.max_marks) || input.max_marks <= 0) {
    throw new Error("Maximum marks must be greater than zero.");
  }
  if (
    !Number.isFinite(input.passing_marks) ||
    input.passing_marks < 0 ||
    input.passing_marks > input.max_marks
  ) {
    throw new Error("Passing marks must be between 0 and maximum marks.");
  }

  const comps: ExamComponentConfig = {
    theory_max: Number(input.components?.theory_max ?? 0),
    theory_pass: Number(input.components?.theory_pass ?? 0),
    theory_weight_pct: Number(input.components?.theory_weight_pct ?? 100),
    practical_max: Number(input.components?.practical_max ?? 0),
    practical_pass: Number(input.components?.practical_pass ?? 0),
    practical_weight_pct: Number(input.components?.practical_weight_pct ?? 0),
    internal_max: Number(input.components?.internal_max ?? 0),
    internal_pass: Number(input.components?.internal_pass ?? 0),
    internal_weight_pct: Number(input.components?.internal_weight_pct ?? 0),
  };

  if (input.has_components) {
    if (comps.theory_max <= 0 && comps.practical_max <= 0 && comps.internal_max <= 0) {
      throw new Error("Enable at least one positive theory, practical, or internal component max.");
    }
    if (
      comps.theory_pass > comps.theory_max ||
      comps.practical_pass > comps.practical_max ||
      comps.internal_pass > comps.internal_max
    ) {
      throw new Error("Component passing marks cannot exceed component max marks.");
    }
  }

  const now = new Date().toISOString();
  let saved!: ExamSubjectConfig;

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.exam_subjects ??= []);
    const dup = list.find(
      (s) =>
        s.id !== input.id &&
        s.exam_id === input.exam_id &&
        s.class_id === input.class_id &&
        s.subject.trim().toLowerCase() === subject.toLowerCase(),
    );
    if (dup) {
      throw new Error(`Subject "${subject}" is already configured for this class in ${exam.name}.`);
    }
    const idx = input.id ? list.findIndex((s) => s.id === input.id) : -1;
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        class_id: input.class_id,
        subject,
        max_marks: input.max_marks,
        passing_marks: input.passing_marks,
        has_components: Boolean(input.has_components),
        components: comps,
        is_optional: Boolean(input.is_optional),
        exclude_from_aggregate_if_exempt: input.exclude_from_aggregate_if_exempt ?? true,
        sort_order: input.sort_order ?? list[idx]!.sort_order,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      saved = {
        id: makeUuid(),
        exam_id: input.exam_id,
        class_id: input.class_id,
        subject,
        max_marks: input.max_marks,
        passing_marks: input.passing_marks,
        has_components: Boolean(input.has_components),
        components: comps,
        is_optional: Boolean(input.is_optional),
        exclude_from_aggregate_if_exempt: input.exclude_from_aggregate_if_exempt ?? true,
        sort_order: input.sort_order ?? list.filter((s) => s.exam_id === input.exam_id).length + 1,
        created_at: now,
        updated_at: now,
      };
      list.push(saved);

      // Ensure corresponding marks submission bucket starts in draft
      const subs = (db.tables.exam_marks_submissions ??= []);
      subs.push({
        id: makeUuid(),
        exam_id: input.exam_id,
        exam_subject_id: saved.id,
        branch_id: exam.branch_id,
        class_id: input.class_id,
        subject,
        stage: "draft",
        last_saved_by_user_id: null,
        last_saved_by_name: null,
        last_saved_at: null,
        submitted_by_user_id: null,
        submitted_by_name: null,
        submitted_at: null,
        reviewed_by_user_id: null,
        reviewed_by_name: null,
        reviewed_at: null,
        reviewer_remarks: null,
        approved_by_user_id: null,
        approved_by_name: null,
        approved_at: null,
        published_by_user_id: null,
        published_by_name: null,
        published_at: null,
        history: [],
        updated_at: now,
      });
    }
  });

  erpRepo.recordAuditLog({
    branch_id: exam.branch_id,
    module: "examinations",
    entity_type: "examination",
    entity_id: saved.id,
    action: input.id ? "exam_subject_updated" : "exam_subject_added",
    summary: `Subject "${saved.subject}" (Max ${saved.max_marks}, Pass ${saved.passing_marks}) configured for ${exam.name}.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return saved;
}

export function deleteExamSubject(examSubjectId: string, actor?: ExamActorContext): void {
  const db = erpRepo.getDatabase();
  const subj = db.tables.exam_subjects.find((s) => s.id === examSubjectId);
  if (!subj) return;
  const exam = db.tables.examinations.find((e) => e.id === subj.exam_id);
  const resolved = assertStaffPermission({
    actor,
    permission: "exam_edit",
    branchId: exam?.branch_id,
  });
  const hasMarks = db.tables.exam_student_marks.some((m) => m.exam_subject_id === examSubjectId);
  if (hasMarks) {
    throw new Error("Cannot delete exam subject after marks have already been entered.");
  }
  erpRepo.updateDatabase((draft) => {
    draft.tables.exam_subjects = draft.tables.exam_subjects.filter((s) => s.id !== examSubjectId);
    draft.tables.exam_schedules = draft.tables.exam_schedules.filter(
      (s) => s.exam_subject_id !== examSubjectId,
    );
    draft.tables.exam_marks_submissions = draft.tables.exam_marks_submissions.filter(
      (s) => s.exam_subject_id !== examSubjectId,
    );
  });
  erpRepo.recordAuditLog({
    branch_id: exam?.branch_id ?? null,
    module: "examinations",
    entity_type: "examination",
    entity_id: examSubjectId,
    action: "exam_subject_removed",
    summary: `Removed ungraded subject "${subj.subject}" from examination.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });
}

export function saveExamScheduleEntry(
  input: {
    id?: string;
    exam_id: string;
    exam_subject_id: string;
    exam_date: string;
    start_time: string;
    end_time: string;
    room_venue: string;
    invigilator_user_ids?: string[];
    instructions?: string | null;
    allowConflictsSave?: boolean;
  },
  actor?: ExamActorContext,
): { entry: ExamScheduleEntry; conflicts: ScheduleConflictItem[] } {
  const db = erpRepo.getDatabase();
  const exam = db.tables.examinations.find((e) => e.id === input.exam_id);
  if (!exam) throw new Error("Examination not found.");
  const resolved = assertStaffPermission({
    actor,
    permission: "exam_manage_timetable",
    branchId: exam.branch_id,
  });

  const subj = db.tables.exam_subjects.find(
    (s) => s.id === input.exam_subject_id && s.exam_id === input.exam_id,
  );
  if (!subj) throw new Error("Exam subject configuration not found.");

  const [sh, sm] = input.start_time.split(":").map(Number);
  const [eh, em] = input.end_time.split(":").map(Number);
  const durationMinutes =
    Number.isFinite(sh) && Number.isFinite(sm) && Number.isFinite(eh) && Number.isFinite(em)
      ? eh! * 60 + em! - (sh! * 60 + sm!)
      : 0;
  if (durationMinutes <= 0) {
    throw new Error("End time must be after start time.");
  }

  const invigilatorIds = Array.from(new Set(input.invigilator_user_ids ?? []));
  const invigilatorNames = invigilatorIds.map((uid) => {
    const u = db.users.find((x) => x.id === uid);
    const s = db.tables.staff_members.find((x) => x.user_id === uid);
    return String(s?.full_name || u?.user_metadata?.full_name || u?.email || uid);
  });

  const now = new Date().toISOString();
  let saved!: ExamScheduleEntry;
  let conflicts: ScheduleConflictItem[] = [];

  erpRepo.updateDatabase((draft) => {
    const list = (draft.tables.exam_schedules ??= []);
    const idx = input.id ? list.findIndex((s) => s.id === input.id) : -1;
    if (idx >= 0) {
      saved = {
        ...list[idx]!,
        exam_date: input.exam_date,
        start_time: input.start_time,
        end_time: input.end_time,
        duration_minutes: durationMinutes,
        room_venue: input.room_venue.trim(),
        max_marks: subj.max_marks,
        invigilator_user_ids: invigilatorIds,
        invigilator_names: invigilatorNames,
        instructions: input.instructions ?? null,
        updated_at: now,
      };
      list[idx] = saved;
    } else {
      saved = {
        id: makeUuid(),
        exam_id: exam.id,
        exam_subject_id: subj.id,
        branch_id: exam.branch_id,
        class_id: subj.class_id,
        subject: subj.subject,
        exam_date: input.exam_date,
        start_time: input.start_time,
        end_time: input.end_time,
        duration_minutes: durationMinutes,
        room_venue: input.room_venue.trim(),
        max_marks: subj.max_marks,
        invigilator_user_ids: invigilatorIds,
        invigilator_names: invigilatorNames,
        instructions: input.instructions ?? null,
        published: exam.timetable_published,
        created_at: now,
        updated_at: now,
      };
      list.push(saved);
    }

    const classMap = new Map(
      draft.tables.classes.map((c) => [c.id, `Grade ${c.grade}-${c.section}`]),
    );
    conflicts = detectScheduleConflicts(list, exam, classMap);
    if (!input.allowConflictsSave && conflicts.length > 0) {
      throw new Error(conflicts[0]!.message);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: exam.branch_id,
    module: "examinations",
    entity_type: "exam_timetable",
    entity_id: saved.id,
    action: input.id ? "exam_schedule_updated" : "exam_schedule_created",
    summary: `Scheduled ${saved.subject} on ${saved.exam_date} (${saved.start_time}-${saved.end_time}) in ${saved.room_venue}.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return { entry: saved, conflicts };
}

export function deleteExamScheduleEntry(scheduleId: string, actor?: ExamActorContext): void {
  const row = erpRepo.getDatabase().tables.exam_schedules.find((s) => s.id === scheduleId);
  if (!row) return;
  const resolved = assertStaffPermission({
    actor,
    permission: "exam_manage_timetable",
    branchId: row.branch_id,
  });
  erpRepo.updateDatabase((db) => {
    db.tables.exam_schedules = db.tables.exam_schedules.filter((s) => s.id !== scheduleId);
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    module: "examinations",
    entity_type: "exam_timetable",
    entity_id: scheduleId,
    action: "exam_schedule_deleted",
    summary: `Removed ${row.subject} (${row.exam_date}) from exam timetable.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });
}

export function publishExamTimetable(
  examId: string,
  publish: boolean,
  actor?: ExamActorContext,
): ExaminationRecord {
  const db = erpRepo.getDatabase();
  const exam = db.tables.examinations.find((e) => e.id === examId);
  if (!exam) throw new Error("Examination not found.");
  const resolved = assertStaffPermission({
    actor,
    permission: "exam_manage_timetable",
    branchId: exam.branch_id,
  });

  const schedules = db.tables.exam_schedules.filter((s) => s.exam_id === examId);
  if (publish && schedules.length === 0) {
    throw new Error("Schedule at least one subject paper before publishing the exam timetable.");
  }
  const classMap = new Map(db.tables.classes.map((c) => [c.id, `Grade ${c.grade}-${c.section}`]));
  const conflicts = detectScheduleConflicts(schedules, exam, classMap);
  if (publish && conflicts.length > 0) {
    throw new Error(`Resolve timetable conflict before publishing: ${conflicts[0]!.message}`);
  }

  const now = new Date().toISOString();
  let updated!: ExaminationRecord;
  erpRepo.updateDatabase((draft) => {
    const target = draft.tables.examinations.find((e) => e.id === examId)!;
    target.timetable_published = publish;
    if (publish && target.status === "draft") {
      target.status = "scheduled";
    }
    target.updated_at = now;
    for (const s of draft.tables.exam_schedules) {
      if (s.exam_id === examId) {
        s.published = publish;
        s.updated_at = now;
      }
    }
    updated = { ...target };
  });

  erpRepo.recordAuditLog({
    branch_id: exam.branch_id,
    module: "examinations",
    entity_type: "exam_timetable",
    entity_id: exam.id,
    action: publish ? "exam_timetable_published" : "exam_timetable_unpublished",
    summary: `${publish ? "Published" : "Unpublished"} timetable for ${exam.name} (${schedules.length} entries).`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  if (publish) {
    pushExamNotification({
      branchId: exam.branch_id,
      targetRoles: ["student", "parent", "teacher"],
      category: "timetable",
      title: `Exam Timetable Published: ${exam.name}`,
      message: `${exam.name} schedule (${exam.start_date} to ${exam.end_date}) is now available in the portal.`,
      linkTo: "/academics",
      entityId: exam.id,
    });
  }

  return updated;
}

/* ---------------- Teacher Scoped Marks Entry & Approval Workflow ---------------- */

export interface TeacherAssignedExamItem {
  exam: ExaminationRecord;
  subjectConfig: ExamSubjectConfig;
  cls: ClassRow;
  submission: ExamMarksSubmission;
  totalStudents: number;
  enteredCount: number;
  incompleteCount: number;
}

export function listTeacherAssignedExamSubjects(
  actor?: ExamActorContext,
): TeacherAssignedExamItem[] {
  const resolved = assertStaffPermission({
    actor,
    permission: ["exam_enter_marks", "exam_view", "exam_review_marks"],
  });
  const db = erpRepo.getDatabase();
  const classMap = new Map((db.tables.classes ?? []).map((c) => [c.id, c]));
  const items: TeacherAssignedExamItem[] = [];

  for (const exam of db.tables.examinations ?? []) {
    if (exam.archived) continue;
    if (!erpRepo.canAccessBranch(resolved.userId, exam.branch_id)) continue;
    const subjects = (db.tables.exam_subjects ?? []).filter((s) => s.exam_id === exam.id);
    for (const subj of subjects) {
      if (
        !isTeacherAssignedToExamSubject(
          resolved.userId,
          resolved.roles,
          subj.class_id,
          subj.subject,
        )
      ) {
        continue;
      }
      const cls = classMap.get(subj.class_id);
      if (!cls) continue;
      const students = (db.tables.students ?? []).filter(
        (st) => st.class_id === subj.class_id && isStudentActive(st),
      );
      const marks = (db.tables.exam_student_marks ?? []).filter(
        (m) => m.exam_subject_id === subj.id,
      );
      const markByStudent = new Map(marks.map((m) => [m.student_id, m]));
      let enteredCount = 0;
      let incompleteCount = 0;
      for (const st of students) {
        const m = markByStudent.get(st.id);
        if (!m || m.status === "incomplete") {
          incompleteCount += 1;
        } else {
          const calc = computeWeightedSubjectMark(subj, m);
          if (calc.componentsComplete) enteredCount += 1;
          else incompleteCount += 1;
        }
      }
      const submission: ExamMarksSubmission = (db.tables.exam_marks_submissions ?? []).find(
        (s) => s.exam_subject_id === subj.id,
      ) ?? {
        id: `virtual-${subj.id}`,
        exam_id: exam.id,
        exam_subject_id: subj.id,
        branch_id: exam.branch_id,
        class_id: subj.class_id,
        subject: subj.subject,
        stage: "draft",
        last_saved_by_user_id: null,
        last_saved_by_name: null,
        last_saved_at: null,
        submitted_by_user_id: null,
        submitted_by_name: null,
        submitted_at: null,
        reviewed_by_user_id: null,
        reviewed_by_name: null,
        reviewed_at: null,
        reviewer_remarks: null,
        approved_by_user_id: null,
        approved_by_name: null,
        approved_at: null,
        published_by_user_id: null,
        published_by_name: null,
        published_at: null,
        history: [],
        updated_at: exam.updated_at,
      };
      items.push({
        exam,
        subjectConfig: subj,
        cls,
        submission,
        totalStudents: students.length,
        enteredCount,
        incompleteCount,
      });
    }
  }

  return items;
}

export interface MarksEntryRow {
  student: StudentRow;
  mark: ExamStudentMarkRecord | null;
  computedObtained: number | null;
  componentsComplete: boolean;
  validationError: string | null;
}

export interface MarksEntrySheet {
  exam: ExaminationRecord;
  subjectConfig: ExamSubjectConfig;
  cls: ClassRow;
  submission: ExamMarksSubmission;
  rows: MarksEntryRow[];
  readyToSubmit: boolean;
  incompleteStudentCount: number;
}

export function getMarksEntrySheet(
  examId: string,
  examSubjectId: string,
  actor?: ExamActorContext,
): MarksEntrySheet {
  const resolved = assertStaffPermission({
    actor,
    permission: ["exam_enter_marks", "exam_view", "exam_review_marks", "exam_approve_marks"],
  });
  const db = erpRepo.getDatabase();
  const exam = db.tables.examinations.find((e) => e.id === examId);
  if (!exam) throw new Error("Examination not found.");
  if (!erpRepo.canAccessBranch(resolved.userId, exam.branch_id)) {
    throw new Error("Forbidden: campus outside authorized branch scope.");
  }
  const subj = db.tables.exam_subjects.find((s) => s.id === examSubjectId && s.exam_id === examId);
  if (!subj) throw new Error("Exam subject not found.");
  if (
    !isTeacherAssignedToExamSubject(resolved.userId, resolved.roles, subj.class_id, subj.subject)
  ) {
    throw new Error(
      `Forbidden: you are not assigned to enter or view marks for ${subj.subject} in this class.`,
    );
  }
  const cls = db.tables.classes.find((c) => c.id === subj.class_id);
  if (!cls) throw new Error("Assigned class record not found.");

  const submission = db.tables.exam_marks_submissions.find(
    (s) => s.exam_subject_id === subj.id,
  ) ?? {
    id: makeUuid(),
    exam_id: exam.id,
    exam_subject_id: subj.id,
    branch_id: exam.branch_id,
    class_id: subj.class_id,
    subject: subj.subject,
    stage: "draft" as MarksSubmissionStage,
    last_saved_by_user_id: null,
    last_saved_by_name: null,
    last_saved_at: null,
    submitted_by_user_id: null,
    submitted_by_name: null,
    submitted_at: null,
    reviewed_by_user_id: null,
    reviewed_by_name: null,
    reviewed_at: null,
    reviewer_remarks: null,
    approved_by_user_id: null,
    approved_by_name: null,
    approved_at: null,
    published_by_user_id: null,
    published_by_name: null,
    published_at: null,
    history: [],
    updated_at: exam.updated_at,
  };

  const students = db.tables.students
    .filter((s) => s.class_id === cls.id && isStudentActive(s))
    .sort(
      (a, b) => (a.roll_no ?? 999) - (b.roll_no ?? 999) || a.full_name.localeCompare(b.full_name),
    );

  const marksMap = new Map(
    db.tables.exam_student_marks
      .filter((m) => m.exam_subject_id === subj.id)
      .map((m) => [m.student_id, m]),
  );

  let incompleteStudentCount = 0;
  const rows: MarksEntryRow[] = students.map((student) => {
    const mark = marksMap.get(student.id) ?? null;
    if (!mark) {
      incompleteStudentCount += 1;
      return {
        student,
        mark: null,
        computedObtained: null,
        componentsComplete: false,
        validationError: null,
      };
    }
    const calc = computeWeightedSubjectMark(subj, mark);
    if (!calc.componentsComplete || mark.status === "incomplete") {
      incompleteStudentCount += 1;
    }
    return {
      student,
      mark,
      computedObtained: calc.obtained,
      componentsComplete: calc.componentsComplete,
      validationError: null,
    };
  });

  return {
    exam,
    subjectConfig: subj,
    cls,
    submission,
    rows,
    readyToSubmit: students.length > 0 && incompleteStudentCount === 0,
    incompleteStudentCount,
  };
}

export interface StudentMarkInputRow {
  student_id: string;
  theory_marks?: number | null;
  practical_marks?: number | null;
  internal_marks?: number | null;
  marks_obtained?: number | null;
  status: StudentMarkAttendanceStatus;
  teacher_remarks?: string;
}

function validateStudentMarkInput(
  subj: ExamSubjectConfig,
  entry: StudentMarkInputRow,
): number | null {
  if (entry.status === "absent") return 0;
  if (entry.status === "exempted" || entry.status === "mid_year_exempt") return null;
  if (entry.status === "incomplete") return null;

  if (subj.has_components) {
    const c = subj.components;
    const checks: Array<[string, number | null | undefined, number]> = [
      ["Theory", entry.theory_marks, c.theory_max],
      ["Practical", entry.practical_marks, c.practical_max],
      ["Internal", entry.internal_marks, c.internal_max],
    ];
    for (const [label, val, max] of checks) {
      if (max <= 0) continue;
      if (val === null || val === undefined) continue;
      if (!Number.isFinite(val) || val < 0) {
        throw new Error(`${label} marks cannot be negative.`);
      }
      if (val > max) {
        throw new Error(`${label} marks (${val}) exceed component max (${max}).`);
      }
    }
    const calc = computeWeightedSubjectMark(subj, {
      theory_marks: entry.theory_marks ?? null,
      practical_marks: entry.practical_marks ?? null,
      internal_marks: entry.internal_marks ?? null,
      marks_obtained: entry.marks_obtained ?? null,
      status: entry.status,
    });
    return calc.obtained;
  }

  if (entry.marks_obtained !== null && entry.marks_obtained !== undefined) {
    if (!Number.isFinite(entry.marks_obtained) || entry.marks_obtained < 0) {
      throw new Error("Marks cannot be negative.");
    }
    if (entry.marks_obtained > subj.max_marks) {
      throw new Error(
        `Entered marks (${entry.marks_obtained}) exceed subject max (${subj.max_marks}).`,
      );
    }
    return Math.round(entry.marks_obtained * 100) / 100;
  }

  return null;
}

export function saveMarksDraftBatch(
  input: {
    exam_id: string;
    exam_subject_id: string;
    entries: StudentMarkInputRow[];
  },
  actor?: ExamActorContext,
): ExamMarksSubmission {
  const resolved = assertStaffPermission({
    actor,
    permission: ["exam_enter_marks", "exam_approve_marks"],
  });
  const db = erpRepo.getDatabase();
  const exam = db.tables.examinations.find((e) => e.id === input.exam_id);
  if (!exam) throw new Error("Examination not found.");
  if (!erpRepo.canAccessBranch(resolved.userId, exam.branch_id)) {
    throw new Error("Forbidden: campus outside authorized branch scope.");
  }
  const subj = db.tables.exam_subjects.find(
    (s) => s.id === input.exam_subject_id && s.exam_id === exam.id,
  );
  if (!subj) throw new Error("Exam subject not found.");
  if (
    !isTeacherAssignedToExamSubject(resolved.userId, resolved.roles, subj.class_id, subj.subject)
  ) {
    throw new Error(
      `Forbidden: you are not assigned to enter marks for ${subj.subject} in this class.`,
    );
  }

  const now = new Date().toISOString();
  let updatedSubmission!: ExamMarksSubmission;

  erpRepo.updateDatabase((draft) => {
    const subs = (draft.tables.exam_marks_submissions ??= []);
    let sub = subs.find((s) => s.exam_subject_id === subj.id);
    if (!sub) {
      sub = {
        id: makeUuid(),
        exam_id: exam.id,
        exam_subject_id: subj.id,
        branch_id: exam.branch_id,
        class_id: subj.class_id,
        subject: subj.subject,
        stage: "draft",
        last_saved_by_user_id: null,
        last_saved_by_name: null,
        last_saved_at: null,
        submitted_by_user_id: null,
        submitted_by_name: null,
        submitted_at: null,
        reviewed_by_user_id: null,
        reviewed_by_name: null,
        reviewed_at: null,
        reviewer_remarks: null,
        approved_by_user_id: null,
        approved_by_name: null,
        approved_at: null,
        published_by_user_id: null,
        published_by_name: null,
        published_at: null,
        history: [],
        updated_at: now,
      };
      subs.push(sub);
    }

    if (
      sub.stage === "submitted" ||
      sub.stage === "under_review" ||
      sub.stage === "approved" ||
      sub.stage === "published"
    ) {
      throw new Error(
        `Marks are locked in "${sub.stage}" stage. Use Controlled Amendment (if approved) or return to teacher for correction.`,
      );
    }

    const marksList = (draft.tables.exam_student_marks ??= []);
    const classStudentIds = new Set(
      draft.tables.students.filter((st) => st.class_id === subj.class_id).map((st) => st.id),
    );

    for (const entry of input.entries) {
      if (!classStudentIds.has(entry.student_id)) {
        throw new Error(`Student ${entry.student_id} is not enrolled in this exam class.`);
      }
      const computedMarks = validateStudentMarkInput(subj, entry);
      const existing = marksList.find(
        (m) => m.exam_subject_id === subj.id && m.student_id === entry.student_id,
      );
      if (existing) {
        if (existing.locked) {
          throw new Error("Approved marks row is locked and requires controlled amendment.");
        }
        existing.theory_marks = subj.has_components ? (entry.theory_marks ?? null) : null;
        existing.practical_marks = subj.has_components ? (entry.practical_marks ?? null) : null;
        existing.internal_marks = subj.has_components ? (entry.internal_marks ?? null) : null;
        existing.marks_obtained = computedMarks;
        existing.status = entry.status;
        existing.teacher_remarks = (entry.teacher_remarks ?? "").trim();
        existing.updated_by_user_id = resolved.userId;
        existing.updated_by_name = resolved.actorName;
        existing.updated_at = now;
      } else {
        marksList.push({
          id: makeUuid(),
          submission_id: sub.id,
          exam_id: exam.id,
          exam_subject_id: subj.id,
          branch_id: exam.branch_id,
          class_id: subj.class_id,
          student_id: entry.student_id,
          theory_marks: subj.has_components ? (entry.theory_marks ?? null) : null,
          practical_marks: subj.has_components ? (entry.practical_marks ?? null) : null,
          internal_marks: subj.has_components ? (entry.internal_marks ?? null) : null,
          marks_obtained: computedMarks,
          status: entry.status,
          teacher_remarks: (entry.teacher_remarks ?? "").trim(),
          locked: false,
          amendment_history: [],
          updated_by_user_id: resolved.userId,
          updated_by_name: resolved.actorName,
          updated_at: now,
        });
      }
    }

    sub.last_saved_by_user_id = resolved.userId;
    sub.last_saved_by_name = resolved.actorName;
    sub.last_saved_at = now;
    sub.updated_at = now;

    const targetExam = draft.tables.examinations.find((e) => e.id === exam.id);
    if (targetExam && (targetExam.status === "draft" || targetExam.status === "scheduled")) {
      targetExam.status = "marks_open";
      targetExam.updated_at = now;
    }

    updatedSubmission = { ...sub };
  });

  return updatedSubmission;
}

export function transitionMarksSubmission(
  input: {
    exam_id: string;
    exam_subject_id: string;
    action: "submit" | "start_review" | "return" | "approve" | "publish";
    remarks?: string | null;
  },
  actor?: ExamActorContext,
): ExamMarksSubmission {
  const permNeeded: PermissionKey =
    input.action === "submit"
      ? "exam_submit_marks"
      : input.action === "start_review" || input.action === "return"
        ? "exam_review_marks"
        : "exam_approve_marks";

  const db = erpRepo.getDatabase();
  const exam = db.tables.examinations.find((e) => e.id === input.exam_id);
  if (!exam) throw new Error("Examination not found.");
  const resolved = assertStaffPermission({
    actor,
    permission: permNeeded,
    branchId: exam.branch_id,
  });

  const subj = db.tables.exam_subjects.find(
    (s) => s.id === input.exam_subject_id && s.exam_id === exam.id,
  );
  if (!subj) throw new Error("Exam subject not found.");

  if (
    input.action === "submit" &&
    !isTeacherAssignedToExamSubject(resolved.userId, resolved.roles, subj.class_id, subj.subject)
  ) {
    throw new Error("Forbidden: you can only submit marks for your assigned classes & subjects.");
  }

  const now = new Date().toISOString();
  let updated!: ExamMarksSubmission;
  let notifyRecipientUserId: string | null = null;
  let fromStage: MarksSubmissionStage = "draft";

  erpRepo.updateDatabase((draft) => {
    const subs = (draft.tables.exam_marks_submissions ??= []);
    const sub = subs.find((s) => s.exam_subject_id === subj.id);
    if (!sub) throw new Error("Save marks before transitioning workflow stage.");

    fromStage = sub.stage;
    let toStage: MarksSubmissionStage = sub.stage;

    if (input.action === "submit") {
      if (sub.stage !== "draft" && sub.stage !== "returned") {
        throw new Error(`Cannot submit marks from "${sub.stage}" stage.`);
      }
      const activeStudents = draft.tables.students.filter(
        (s) => s.class_id === subj.class_id && isStudentActive(s),
      );
      const marksMap = new Map(
        draft.tables.exam_student_marks
          .filter((m) => m.exam_subject_id === subj.id)
          .map((m) => [m.student_id, m]),
      );
      for (const st of activeStudents) {
        const m = marksMap.get(st.id);
        if (!m || m.status === "incomplete") {
          throw new Error(`Cannot submit: student "${st.full_name}" still has incomplete marks.`);
        }
        const calc = computeWeightedSubjectMark(subj, m);
        if (!calc.componentsComplete) {
          throw new Error(`Cannot submit: missing mark component for "${st.full_name}".`);
        }
      }
      toStage = "submitted";
      sub.submitted_by_user_id = resolved.userId;
      sub.submitted_by_name = resolved.actorName;
      sub.submitted_at = now;
    } else if (input.action === "start_review") {
      if (sub.stage !== "submitted") {
        throw new Error("Only submitted marks can move to Under Review.");
      }
      toStage = "under_review";
      sub.reviewed_by_user_id = resolved.userId;
      sub.reviewed_by_name = resolved.actorName;
      sub.reviewed_at = now;
    } else if (input.action === "return") {
      if (sub.stage !== "submitted" && sub.stage !== "under_review") {
        throw new Error("Only submitted or under-review marks can be returned for correction.");
      }
      if (!input.remarks?.trim()) {
        throw new Error("Provide reviewer remarks explaining the requested correction.");
      }
      toStage = "returned";
      sub.reviewed_by_user_id = resolved.userId;
      sub.reviewed_by_name = resolved.actorName;
      sub.reviewed_at = now;
      sub.reviewer_remarks = input.remarks.trim();
      notifyRecipientUserId = sub.submitted_by_user_id ?? sub.last_saved_by_user_id;
    } else if (input.action === "approve") {
      if (sub.stage !== "submitted" && sub.stage !== "under_review" && sub.stage !== "draft") {
        throw new Error(`Cannot approve marks from "${sub.stage}" stage.`);
      }
      toStage = "approved";
      sub.approved_by_user_id = resolved.userId;
      sub.approved_by_name = resolved.actorName;
      sub.approved_at = now;
      if (input.remarks?.trim()) sub.reviewer_remarks = input.remarks.trim();
      notifyRecipientUserId = sub.submitted_by_user_id ?? sub.last_saved_by_user_id;
    } else if (input.action === "publish") {
      if (sub.stage !== "approved") {
        throw new Error("Marks must be approved before publishing results to students.");
      }
      toStage = "published";
      sub.published_by_user_id = resolved.userId;
      sub.published_by_name = resolved.actorName;
      sub.published_at = now;
      const targetExam = draft.tables.examinations.find((e) => e.id === exam.id);
      if (targetExam) {
        targetExam.results_published = true;
        targetExam.status = "published";
        targetExam.updated_at = now;
      }
    }

    const shouldLock = toStage !== "draft" && toStage !== "returned";
    for (const m of draft.tables.exam_student_marks) {
      if (m.exam_subject_id === subj.id) {
        m.locked = shouldLock;
      }
    }

    sub.stage = toStage;
    sub.history.unshift({
      at: now,
      actor_user_id: resolved.userId,
      actor_name: resolved.actorName,
      from_stage: fromStage,
      to_stage: toStage,
      note: input.remarks?.trim() || null,
    });
    sub.updated_at = now;
    updated = { ...sub };
  });

  erpRepo.recordAuditLog({
    branch_id: exam.branch_id,
    module: "examinations",
    entity_type: "exam_marks",
    entity_id: updated.id,
    action: `marks_${input.action}`,
    summary: `${subj.subject} marks for ${exam.name} transitioned ${fromStage} -> ${updated.stage}.`,
    previous_summary: fromStage,
    next_summary: updated.stage,
    reason: input.remarks ?? null,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  if (input.action === "submit") {
    pushExamNotification({
      branchId: exam.branch_id,
      targetRoles: ["campus_admin", "system_admin"],
      category: "assessment",
      title: `Marks Submitted for Review: ${subj.subject}`,
      message: `${resolved.actorName} submitted ${subj.subject} marks for ${exam.name}.`,
      linkTo: "/staff-portal/examinations",
      entityId: updated.id,
    });
  } else if (input.action === "return" || input.action === "approve") {
    pushExamNotification({
      branchId: exam.branch_id,
      userId: notifyRecipientUserId,
      targetRoles: ["teacher"],
      category: "assessment",
      title:
        input.action === "return"
          ? `Marks Returned for Correction: ${subj.subject}`
          : `Marks Approved: ${subj.subject}`,
      message:
        input.action === "return"
          ? `${subj.subject} (${exam.name}) returned: ${input.remarks}`
          : `${subj.subject} marks for ${exam.name} were approved by ${resolved.actorName}.`,
      linkTo: "/teacher-portal/assessment",
      entityId: updated.id,
    });
  } else if (input.action === "publish") {
    pushExamNotification({
      branchId: exam.branch_id,
      targetRoles: ["student", "parent"],
      category: "assessment",
      title: `Exam Results Published: ${exam.name}`,
      message: `${subj.subject} results for ${exam.name} have been published in Academics.`,
      linkTo: "/academics",
      entityId: exam.id,
    });
  }

  return updated;
}

export function amendApprovedStudentMark(
  input: {
    exam_id: string;
    exam_subject_id: string;
    student_id: string;
    patch: StudentMarkInputRow;
    reason: string;
  },
  actor?: ExamActorContext,
): ExamStudentMarkRecord {
  const db = erpRepo.getDatabase();
  const exam = db.tables.examinations.find((e) => e.id === input.exam_id);
  if (!exam) throw new Error("Examination not found.");
  const resolved = assertStaffPermission({
    actor,
    permission: "exam_approve_marks",
    branchId: exam.branch_id,
  });

  const reason = input.reason.trim();
  if (!reason) {
    throw new Error(
      "A documented reason is required for controlled post-approval mark amendments.",
    );
  }
  const subj = db.tables.exam_subjects.find(
    (s) => s.id === input.exam_subject_id && s.exam_id === exam.id,
  );
  if (!subj) throw new Error("Exam subject not found.");

  const newObtained = validateStudentMarkInput(subj, input.patch);
  const now = new Date().toISOString();
  let updated!: ExamStudentMarkRecord;
  let prevSummary = "";
  let nextSummary = "";

  erpRepo.updateDatabase((draft) => {
    const sub = draft.tables.exam_marks_submissions.find((s) => s.exam_subject_id === subj.id);
    if (!sub || (sub.stage !== "approved" && sub.stage !== "published")) {
      throw new Error("Controlled amendment applies only after marks have been approved.");
    }
    const rec = draft.tables.exam_student_marks.find(
      (m) => m.exam_subject_id === subj.id && m.student_id === input.student_id,
    );
    if (!rec) throw new Error("Student mark record not found.");

    const previousValue = {
      marks_obtained: rec.marks_obtained,
      theory_marks: rec.theory_marks,
      practical_marks: rec.practical_marks,
      internal_marks: rec.internal_marks,
      status: rec.status,
    };
    const nextValue = {
      marks_obtained: newObtained,
      theory_marks: subj.has_components ? (input.patch.theory_marks ?? null) : null,
      practical_marks: subj.has_components ? (input.patch.practical_marks ?? null) : null,
      internal_marks: subj.has_components ? (input.patch.internal_marks ?? null) : null,
      status: input.patch.status,
    };

    prevSummary = `${previousValue.marks_obtained ?? "—"} (${previousValue.status})`;
    nextSummary = `${nextValue.marks_obtained ?? "—"} (${nextValue.status})`;

    rec.amendment_history.unshift({
      id: makeUuid(),
      amended_at: now,
      actor_user_id: resolved.userId,
      actor_name: resolved.actorName,
      approver_user_id: resolved.userId,
      approver_name: resolved.actorName,
      reason,
      previous_value: previousValue,
      new_value: nextValue,
    });
    rec.marks_obtained = nextValue.marks_obtained;
    rec.theory_marks = nextValue.theory_marks;
    rec.practical_marks = nextValue.practical_marks;
    rec.internal_marks = nextValue.internal_marks;
    rec.status = nextValue.status;
    if (input.patch.teacher_remarks !== undefined) {
      rec.teacher_remarks = input.patch.teacher_remarks.trim();
    }
    rec.locked = true;
    rec.updated_by_user_id = resolved.userId;
    rec.updated_by_name = resolved.actorName;
    rec.updated_at = now;
    updated = { ...rec };
  });

  erpRepo.recordAuditLog({
    branch_id: exam.branch_id,
    module: "examinations",
    entity_type: "marks_amendment",
    entity_id: updated.id,
    action: "post_approval_mark_amended",
    summary: `Amended ${subj.subject} mark in ${exam.name} (${prevSummary} -> ${nextSummary}).`,
    previous_summary: prevSummary,
    next_summary: nextSummary,
    reason,
    approver_user_id: resolved.userId,
    approver_name: resolved.actorName,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return updated;
}

/* ---------------- Student Portal Examinations & Published Results View ---------------- */

export interface StudentPortalExamView {
  upcomingExams: Array<{
    exam: ExaminationRecord;
    schedules: ExamScheduleEntry[];
    subjects: ExamSubjectConfig[];
  }>;
  publishedResults: Array<{
    exam: ExaminationRecord;
    evaluation: StudentExamEvaluation;
  }>;
}

export function getStudentPortalExamView(
  userId: string,
  studentId?: string,
): StudentPortalExamView {
  const db = erpRepo.getDatabase();
  const roles = erpRepo.getUserRoles(userId);
  let student = studentId ? null : erpRepo.resolveStudentRecordForUser(userId);
  if (studentId) {
    const own = erpRepo.resolveStudentRecordForUser(userId);
    if (own && own.id === studentId) {
      student = own;
    } else if (roles.includes("parent") || roles.includes("system_admin")) {
      const linked = erpRepo.getLinkedStudentRecordsForParent(userId, "view_academics");
      student = linked.find((s) => s.id === studentId) ?? null;
      if (!student && roles.includes("system_admin")) {
        student = db.tables.students.find((s) => s.id === studentId) ?? null;
      }
      if (!student) {
        throw new Error("Forbidden: missing academic access for this student.");
      }
    } else {
      throw new Error("Forbidden: cannot view another student's examination records.");
    }
  }
  if (!student) {
    return { upcomingExams: [], publishedResults: [] };
  }

  const exams = (db.tables.examinations ?? []).filter(
    (e) =>
      !e.archived && e.branch_id === student.campus_id && e.class_ids.includes(student.class_id),
  );

  const upcomingExams: StudentPortalExamView["upcomingExams"] = [];
  const publishedResults: StudentPortalExamView["publishedResults"] = [];

  for (const exam of exams) {
    const classSubjects = (db.tables.exam_subjects ?? []).filter(
      (s) => s.exam_id === exam.id && s.class_id === student.class_id,
    );
    const publishedSchedules = (db.tables.exam_schedules ?? [])
      .filter((s) => s.exam_id === exam.id && s.class_id === student.class_id && s.published)
      .sort(
        (a, b) =>
          a.exam_date.localeCompare(b.exam_date) || a.start_time.localeCompare(b.start_time),
      );

    if (exam.timetable_published || exam.status === "scheduled" || exam.status === "marks_open") {
      upcomingExams.push({
        exam,
        schedules: publishedSchedules,
        subjects: classSubjects,
      });
    }

    // Strictly hide draft, submitted, under_review, returned, or unpublished marks from students!
    const publishedSubs = (db.tables.exam_marks_submissions ?? []).filter(
      (sub) =>
        sub.exam_id === exam.id && sub.class_id === student.class_id && sub.stage === "published",
    );
    if (publishedSubs.length === 0) continue;

    const publishedSubjectIds = new Set(publishedSubs.map((s) => s.exam_subject_id));
    const visibleSubjects = classSubjects.filter((s) => publishedSubjectIds.has(s.id));
    const marksBySubj = new Map(
      (db.tables.exam_student_marks ?? [])
        .filter(
          (m) =>
            m.exam_id === exam.id &&
            m.student_id === student.id &&
            publishedSubjectIds.has(m.exam_subject_id),
        )
        .map((m) => [m.exam_subject_id, m]),
    );
    const subsBySubj = new Map(publishedSubs.map((s) => [s.exam_subject_id, s]));
    const gradingConfig =
      (db.tables.exam_grading_configs ?? []).find((g) => g.id === exam.grading_config_id) ??
      (db.tables.exam_grading_configs ?? [])[0] ??
      null;

    const evaluation = evaluateStudentExamResult({
      db,
      studentId: student.id,
      exam,
      subjects: visibleSubjects,
      marksBySubjectId: marksBySubj,
      submissionsBySubjectId: subsBySubj,
      gradingConfig,
    });

    publishedResults.push({ exam, evaluation });
  }

  return { upcomingExams, publishedResults };
}
