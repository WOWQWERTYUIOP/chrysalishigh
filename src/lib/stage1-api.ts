import { erpRepo } from "@/lib/storage/repository";
import { hasRolePermission } from "@/lib/permissions";
import { listGuardiansForStudent } from "@/lib/parent-api";
import { emitPortalNotification } from "@/lib/staff-teacher-api";
import type {
  AcademicTermConfig,
  AcademicYearRecord,
  AchievementLevel,
  AppRole,
  CounsellingStatus,
  SchoolPolicyRecord,
  StudentBehaviorRecord,
  StudentBehaviorSeverity,
  StudentBehaviorStatus,
  StudentBehaviorType,
  StudentCounsellingAppointment,
  StudentDevelopmentCategory,
  StudentDevelopmentRecord,
  StudentLifecycleEventRecord,
  StudentLifecycleEventType,
  StudentRow,
  TimetableRevisionRecord,
  TimetableSubstitutionRecord,
  TimetableSubstitutionType,
} from "@/lib/storage/types";

export interface Stage1ActorContext {
  userId?: string | null;
  actorName?: string;
  roles?: AppRole[];
  branchId?: string | null;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function requirePermission(
  ctx: Stage1ActorContext | undefined,
  permission: Parameters<typeof hasRolePermission>[1],
  actionLabel: string,
) {
  if (!ctx?.roles || ctx.roles.length === 0) return;
  if (!hasRolePermission(ctx.roles, permission)) {
    throw new Error(`Permission denied: "${permission}" is required to ${actionLabel}.`);
  }
}

function formatClassLabel(grade?: string | null, section?: string | null): string {
  if (!grade) return "—";
  return section ? `Grade ${grade} – ${section}` : `Grade ${grade}`;
}

/* ============================================================================
 * 1. ACADEMIC YEARS & TERMS
 * ========================================================================== */

export function listAcademicYears(): AcademicYearRecord[] {
  const db = erpRepo.getDatabase();
  return [...(db.tables.academic_years ?? [])].sort((a, b) =>
    b.start_date.localeCompare(a.start_date),
  );
}

export function getActiveAcademicYear(): AcademicYearRecord | null {
  const years = listAcademicYears();
  return (
    years.find((y) => y.is_current) ?? years.find((y) => y.status === "active") ?? years[0] ?? null
  );
}

export function saveAcademicYear(
  input: {
    id?: string;
    code: string;
    label: string;
    start_date: string;
    end_date: string;
    terms: AcademicTermConfig[];
    notes?: string | null;
  },
  ctx?: Stage1ActorContext,
): AcademicYearRecord {
  requirePermission(ctx, "manage_academic_years", "save academic years");
  const code = input.code.trim();
  const label = input.label.trim();
  if (!code || !label) throw new Error("Academic year code and label are required.");
  if (!input.start_date || !input.end_date || input.start_date >= input.end_date) {
    throw new Error("Start date must be earlier than end date.");
  }

  let saved!: AcademicYearRecord;
  erpRepo.updateDatabase((db) => {
    const dup = db.tables.academic_years.find(
      (y) => y.code.toLowerCase() === code.toLowerCase() && y.id !== input.id,
    );
    if (dup) throw new Error(`Academic year "${code}" already exists.`);

    const now = new Date().toISOString();
    if (input.id) {
      const idx = db.tables.academic_years.findIndex((y) => y.id === input.id);
      if (idx === -1) throw new Error("Academic year record not found.");
      const existing = db.tables.academic_years[idx]!;
      saved = {
        ...existing,
        code,
        label,
        start_date: input.start_date,
        end_date: input.end_date,
        terms: input.terms.length > 0 ? input.terms : existing.terms,
        notes: input.notes ?? existing.notes ?? null,
        updated_at: now,
      };
      db.tables.academic_years[idx] = saved;
    } else {
      saved = {
        id: makeId("ay"),
        campus_id: null,
        code,
        label,
        start_date: input.start_date,
        end_date: input.end_date,
        status: "draft",
        is_current: false,
        terms:
          input.terms.length > 0
            ? input.terms
            : [
                {
                  id: makeId("term"),
                  name: "Term 1",
                  start_date: input.start_date,
                  end_date: input.end_date,
                  is_active: false,
                },
              ],
        notes: input.notes ?? null,
        created_at: now,
        updated_at: now,
      };
      db.tables.academic_years.push(saved);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: ctx?.branchId ?? "org",
    entity_type: "academic_year",
    entity_id: saved.id,
    action: input.id ? "academic_year_updated" : "academic_year_created",
    summary: `Saved academic year ${saved.code} (${saved.start_date} to ${saved.end_date})`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });
  return saved;
}

export function activateAcademicYear(yearId: string, ctx?: Stage1ActorContext): AcademicYearRecord {
  requirePermission(ctx, "manage_academic_years", "activate an academic year");
  let activated!: AcademicYearRecord;
  erpRepo.updateDatabase((db) => {
    const target = db.tables.academic_years.find((y) => y.id === yearId);
    if (!target) throw new Error("Academic year not found.");
    if (target.status === "closed") {
      throw new Error(`Closed academic year ${target.code} cannot be reactivated directly.`);
    }
    const now = new Date().toISOString();
    for (const y of db.tables.academic_years) {
      if (y.id === yearId) {
        y.is_current = true;
        y.status = "active";
        y.updated_at = now;
        activated = { ...y };
      } else {
        y.is_current = false;
        y.updated_at = now;
      }
    }
    if (db.organisation) {
      db.organisation.academic_year = target.code;
    }
  });

  erpRepo.recordAuditLog({
    branch_id: ctx?.branchId ?? "org",
    entity_type: "academic_year",
    entity_id: activated.id,
    action: "academic_year_activated",
    summary: `Set ${activated.code} as current active academic year`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });
  return activated;
}

export function closeAcademicYear(yearId: string, ctx?: Stage1ActorContext): AcademicYearRecord {
  requirePermission(ctx, "manage_academic_years", "close an academic year");
  let closed!: AcademicYearRecord;
  erpRepo.updateDatabase((db) => {
    const target = db.tables.academic_years.find((y) => y.id === yearId);
    if (!target) throw new Error("Academic year not found.");
    const now = new Date().toISOString();
    target.status = "closed";
    target.is_current = false;
    target.closed_at = now;
    target.closed_by_name = ctx?.actorName ?? "Admin";
    target.updated_at = now;
    for (const t of target.terms) t.is_active = false;
    closed = { ...target };
  });

  erpRepo.recordAuditLog({
    branch_id: ctx?.branchId ?? "org",
    entity_type: "academic_year",
    entity_id: closed.id,
    action: "academic_year_closed",
    summary: `Closed academic year ${closed.code} and locked active flag`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });
  return closed;
}

/* ============================================================================
 * 2. STUDENT LIFECYCLE & SAFE ACADEMIC-YEAR ROLLOVER
 * ========================================================================== */

export function listStudentLifecycleHistory(opts?: {
  studentId?: string;
  academicYear?: string;
}): StudentLifecycleEventRecord[] {
  const db = erpRepo.getDatabase();
  return [...(db.tables.student_lifecycle_events ?? [])]
    .filter((ev) => {
      if (opts?.studentId && ev.student_id !== opts.studentId) return false;
      if (opts?.academicYear && ev.academic_year !== opts.academicYear) return false;
      return true;
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export interface StudentProgressionDecision {
  studentId: string;
  action: "promote" | "retain" | "graduate" | "section_change" | "withdraw";
  toClassId?: string | null;
  reason?: string;
  tcNo?: string;
}

export function promoteOrTransferStudents(
  input: {
    academicYear: string;
    targetAcademicYear?: string;
    effectiveDate?: string;
    decisions: StudentProgressionDecision[];
    rolloverBatchId?: string | null;
  },
  ctx?: Stage1ActorContext,
): { processed: number; events: StudentLifecycleEventRecord[] } {
  requirePermission(ctx, "promote_students", "promote, retain, graduate, or transfer students");
  if (!input.decisions.length) throw new Error("Select at least one student to process.");

  const effectiveDate = input.effectiveDate || new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const createdEvents: StudentLifecycleEventRecord[] = [];

  erpRepo.updateDatabase((db) => {
    const classMap = new Map(db.tables.classes.map((c) => [c.id, c]));

    for (const dec of input.decisions) {
      const student = db.tables.students.find((s) => s.id === dec.studentId);
      if (!student) throw new Error(`Student ${dec.studentId} not found.`);
      const fromCls = classMap.get(student.class_id);
      const fromLabel = fromCls ? formatClassLabel(fromCls.grade, fromCls.section) : "—";
      const toCls = dec.toClassId ? classMap.get(dec.toClassId) : undefined;
      const toLabel = toCls ? formatClassLabel(toCls.grade, toCls.section) : null;

      // Preserve historical enrollment snapshot before mutating current class/year
      const snapshotKey = `${student.id}__${input.academicYear}__${student.class_id}`;
      const hasSnap = db.tables.student_enrollments.some(
        (e) =>
          String(e.student_id) === student.id &&
          String(e.academic_year) === input.academicYear &&
          String(e.class_id) === student.class_id,
      );
      if (!hasSnap) {
        db.tables.student_enrollments.push({
          id: `enr_${snapshotKey}`,
          student_id: student.id,
          class_id: student.class_id,
          campus_id: student.campus_id ?? fromCls?.campus_id ?? null,
          academic_year: input.academicYear,
          roll_no: student.roll_no,
          status_at_close: dec.action,
          archived_at: now,
        });
      }

      let eventType: StudentLifecycleEventType = "promoted";
      if (dec.action === "promote") {
        if (!toCls) throw new Error(`Target class required to promote ${student.full_name}.`);
        student.class_id = toCls.id;
        student.campus_id = toCls.campus_id;
        student.academic_year = input.targetAcademicYear ?? student.academic_year;
        student.status = "active";
        eventType = "promoted";
      } else if (dec.action === "section_change") {
        if (!toCls) throw new Error(`Target section required for ${student.full_name}.`);
        const campusChanged = fromCls && fromCls.campus_id !== toCls.campus_id;
        student.class_id = toCls.id;
        student.campus_id = toCls.campus_id;
        eventType = campusChanged ? "campus_transferred" : "section_changed";
      } else if (dec.action === "retain") {
        student.academic_year = input.targetAcademicYear ?? student.academic_year;
        eventType = "retained";
      } else if (dec.action === "graduate") {
        student.status = "alumni";
        eventType = "graduated";
      } else if (dec.action === "withdraw") {
        student.status = "withdrawn";
        student.withdrawal_date = effectiveDate;
        student.withdrawal_reason = dec.reason?.trim() || "Administrative withdrawal";
        student.transfer_certificate_no =
          dec.tcNo?.trim() || student.transfer_certificate_no || null;
        eventType = "withdrawn";
      }
      student.updated_at = now;

      const ev: StudentLifecycleEventRecord = {
        id: makeId("sle"),
        student_id: student.id,
        admission_no: student.admission_no,
        student_name: student.full_name,
        event_type: eventType,
        academic_year: input.academicYear,
        target_academic_year: input.targetAcademicYear ?? null,
        from_class_id: fromCls?.id ?? null,
        from_class_label: fromLabel,
        to_class_id: toCls?.id ?? (dec.action === "retain" ? student.class_id : null),
        to_class_label: toLabel ?? (dec.action === "retain" ? fromLabel : null),
        from_campus_id: fromCls?.campus_id ?? null,
        to_campus_id: toCls?.campus_id ?? fromCls?.campus_id ?? null,
        effective_date: effectiveDate,
        reason: dec.reason?.trim() || null,
        tc_no: dec.tcNo?.trim() || null,
        rollover_batch_id: input.rolloverBatchId ?? null,
        actor_user_id: ctx?.userId ?? null,
        actor_name: ctx?.actorName ?? "Admin",
        created_at: now,
      };
      db.tables.student_lifecycle_events.push(ev);
      createdEvents.push(ev);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: ctx?.branchId ?? "org",
    entity_type: "student_lifecycle",
    entity_id: input.rolloverBatchId ?? createdEvents[0]?.id ?? "batch",
    action: "student_progression_processed",
    summary: `Processed ${createdEvents.length} student lifecycle transition(s) (${input.academicYear}${input.targetAcademicYear ? ` → ${input.targetAcademicYear}` : ""})`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });

  return { processed: createdEvents.length, events: createdEvents };
}

export interface RolloverPreviewResult {
  fromYear: AcademicYearRecord;
  toYear: AcademicYearRecord;
  activeStudentsCount: number;
  classesCount: number;
  timetablesToClone: number;
  feeStructuresToClone: number;
  alreadyRolledOver: boolean;
  warnings: string[];
}

export function previewAcademicYearRollover(
  fromYearId: string,
  toYearId: string,
): RolloverPreviewResult {
  const db = erpRepo.getDatabase();
  const fromYear = db.tables.academic_years.find((y) => y.id === fromYearId);
  const toYear = db.tables.academic_years.find((y) => y.id === toYearId);
  if (!fromYear || !toYear) throw new Error("Select both source and target academic years.");
  if (fromYear.id === toYear.id) {
    throw new Error("Source and target academic years must be different.");
  }

  const warnings: string[] = [];
  if (toYear.status === "closed") {
    warnings.push(`Target academic year ${toYear.code} is closed.`);
  }
  const alreadyRolledOver = Boolean(toYear.rollover_completed_at);
  if (alreadyRolledOver) {
    warnings.push(
      `Rollover into ${toYear.code} was already executed on ${toYear.rollover_completed_at?.slice(0, 10)}. Re-running skips existing cloned records.`,
    );
  }

  const activeStudentsCount = db.tables.students.filter(
    (s) => (s.status ?? "active") === "active",
  ).length;
  const classesCount = db.tables.classes.length;

  const existingTargetTimetables = new Set(
    db.tables.timetables
      .filter((t) => String(t.academic_year) === toYear.code)
      .map((t) => String(t.class_id)),
  );
  const timetablesToClone = db.tables.timetables.filter(
    (t) =>
      String(t.academic_year) === fromYear.code &&
      !existingTargetTimetables.has(String(t.class_id)),
  ).length;

  const existingTargetFees = new Set(
    db.tables.fee_structures
      .filter((f) => f.academic_year === toYear.code)
      .map((f) => `${f.branch_id}__${f.grade_band}__${f.head_name}`),
  );
  const feeStructuresToClone = db.tables.fee_structures.filter(
    (f) =>
      f.academic_year === fromYear.code &&
      !existingTargetFees.has(`${f.branch_id}__${f.grade_band}__${f.head_name}`),
  ).length;

  return {
    fromYear,
    toYear,
    activeStudentsCount,
    classesCount,
    timetablesToClone,
    feeStructuresToClone,
    alreadyRolledOver,
    warnings,
  };
}

export function executeAcademicYearRollover(
  input: {
    fromYearId: string;
    toYearId: string;
    cloneTimetables?: boolean;
    cloneFeeStructures?: boolean;
    activateTargetYear?: boolean;
    closeSourceYear?: boolean;
  },
  ctx?: Stage1ActorContext,
): {
  batchId: string;
  timetablesCloned: number;
  feeStructuresCloned: number;
  enrollmentsArchived: number;
} {
  requirePermission(ctx, "manage_academic_years", "execute academic-year rollover");
  const preview = previewAcademicYearRollover(input.fromYearId, input.toYearId);
  if (preview.toYear.status === "closed") {
    throw new Error(`Cannot roll over into closed academic year ${preview.toYear.code}.`);
  }

  const batchId = makeId("rollover");
  const now = new Date().toISOString();
  let timetablesCloned = 0;
  let feeStructuresCloned = 0;
  let enrollmentsArchived = 0;

  erpRepo.updateDatabase((db) => {
    const fromYear = db.tables.academic_years.find((y) => y.id === input.fromYearId)!;
    const toYear = db.tables.academic_years.find((y) => y.id === input.toYearId)!;

    // 1. Archive active student enrollment snapshots idempotently
    for (const s of db.tables.students) {
      if ((s.status ?? "active") !== "active") continue;
      const exists = db.tables.student_enrollments.some(
        (e) =>
          String(e.student_id) === s.id &&
          String(e.academic_year) === fromYear.code &&
          String(e.class_id) === s.class_id,
      );
      if (!exists) {
        db.tables.student_enrollments.push({
          id: `enr_${s.id}_${fromYear.code}`,
          student_id: s.id,
          class_id: s.class_id,
          campus_id: s.campus_id ?? null,
          academic_year: fromYear.code,
          roll_no: s.roll_no,
          status_at_close: "archived_on_rollover",
          rollover_batch_id: batchId,
          archived_at: now,
        });
        enrollmentsArchived++;
      }
    }

    // 2. Roll over timetables as draft copies in the target academic year
    if (input.cloneTimetables !== false) {
      const existingTarget = new Set(
        db.tables.timetables
          .filter((t) => String(t.academic_year) === toYear.code)
          .map((t) => String(t.class_id)),
      );
      const sourceTimetables = db.tables.timetables.filter(
        (t) => String(t.academic_year) === fromYear.code,
      );
      for (const tt of sourceTimetables) {
        const classId = String(tt.class_id);
        if (existingTarget.has(classId)) continue;
        const pub = Array.isArray(tt.published_slots) ? tt.published_slots : [];
        const draft = Array.isArray(tt.draft_slots) ? tt.draft_slots : [];
        const srcSlots = (pub.length ? pub : draft) as Record<string, unknown>[];
        db.tables.timetables.push({
          id: makeId("tt"),
          class_id: classId,
          academic_year: toYear.code,
          status: "draft",
          draft_slots: srcSlots.map((s) => ({ ...s })),
          published_slots: [],
          updated_by_name: ctx?.actorName ?? "Rollover Engine",
          published_by_name: null,
          published_at: null,
          updated_at: now,
        });
        timetablesCloned++;
      }
    }

    // 3. Roll over fee structures idempotently
    if (input.cloneFeeStructures !== false) {
      const existingTargetFees = new Set(
        db.tables.fee_structures
          .filter((f) => f.academic_year === toYear.code)
          .map((f) => `${f.branch_id}__${f.grade_band}__${f.head_name}`),
      );
      const srcFees = db.tables.fee_structures.filter((f) => f.academic_year === fromYear.code);
      for (const fee of srcFees) {
        const key = `${fee.branch_id}__${fee.grade_band}__${fee.head_name}`;
        if (existingTargetFees.has(key)) continue;
        db.tables.fee_structures.push({
          ...fee,
          id: makeId("fee"),
          academic_year: toYear.code,
        });
        existingTargetFees.add(key);
        feeStructuresCloned++;
      }
    }

    toYear.rollover_from_year_id = fromYear.id;
    toYear.rollover_completed_at = now;
    toYear.updated_at = now;

    if (input.closeSourceYear) {
      fromYear.status = "closed";
      fromYear.is_current = false;
      fromYear.closed_at = now;
      fromYear.closed_by_name = ctx?.actorName ?? "Admin";
      fromYear.updated_at = now;
      for (const t of fromYear.terms) t.is_active = false;
    }

    if (input.activateTargetYear) {
      for (const y of db.tables.academic_years) {
        y.is_current = y.id === toYear.id;
        if (y.id === toYear.id) y.status = "active";
      }
      if (db.organisation) db.organisation.academic_year = toYear.code;
    }
  });

  erpRepo.recordAuditLog({
    branch_id: ctx?.branchId ?? "org",
    entity_type: "academic_year_rollover",
    entity_id: batchId,
    action: "academic_year_rollover_executed",
    summary: `Rollover ${preview.fromYear.code} → ${preview.toYear.code}: ${enrollmentsArchived} enrollments archived, ${timetablesCloned} timetables cloned, ${feeStructuresCloned} fee structures cloned`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });

  return { batchId, timetablesCloned, feeStructuresCloned, enrollmentsArchived };
}

/* ============================================================================
 * 3. TIMETABLE REVISIONS & SUBSTITUTIONS
 * ========================================================================== */

export function listTimetableRevisions(opts?: {
  classId?: string;
  academicYear?: string;
}): TimetableRevisionRecord[] {
  const db = erpRepo.getDatabase();
  return [...(db.tables.timetable_revisions ?? [])]
    .filter((r) => {
      if (opts?.classId && r.class_id !== opts.classId) return false;
      if (opts?.academicYear && r.academic_year !== opts.academicYear) return false;
      return true;
    })
    .sort((a, b) => b.version_no - a.version_no || b.published_at.localeCompare(a.published_at));
}

export function listTimetableSubstitutions(opts?: {
  campusId?: string | null;
  classId?: string;
  date?: string;
  includeCancelled?: boolean;
}): TimetableSubstitutionRecord[] {
  const db = erpRepo.getDatabase();
  return [...(db.tables.timetable_substitutions ?? [])]
    .filter((s) => {
      if (!opts?.includeCancelled && s.status === "cancelled") return false;
      if (opts?.campusId && s.campus_id !== opts.campusId) return false;
      if (opts?.classId && s.class_id !== opts.classId) return false;
      if (opts?.date && s.date !== opts.date) return false;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.period_no - b.period_no);
}

export function saveTimetableSubstitution(
  input: {
    classId: string;
    academicYear: string;
    date: string;
    day: string;
    period_no: number;
    start_time: string;
    end_time: string;
    original_subject: string;
    original_teacher: string;
    substitution_type: TimetableSubstitutionType;
    substitute_teacher?: string | null;
    rescheduled_to_date?: string | null;
    rescheduled_to_time?: string | null;
    room?: string | null;
    reason: string;
  },
  ctx?: Stage1ActorContext,
): TimetableSubstitutionRecord {
  requirePermission(ctx, "manage_timetable_substitutions", "manage timetable substitutions");
  if (!input.date || !input.reason.trim()) {
    throw new Error("Date and reason are required for timetable substitution.");
  }
  if (input.substitution_type === "substitute" && !input.substitute_teacher?.trim()) {
    throw new Error("Substitute teacher name is required.");
  }

  let created!: TimetableSubstitutionRecord;
  let campusId = ctx?.branchId ?? "org";
  let classLabel = "Class";

  erpRepo.updateDatabase((db) => {
    const cls = db.tables.classes.find((c) => c.id === input.classId);
    if (!cls) throw new Error("Class not found.");
    campusId = cls.campus_id;
    classLabel = formatClassLabel(cls.grade, cls.section);

    // Prevent double-booking a substitute teacher on the same date & period
    if (input.substitution_type === "substitute" && input.substitute_teacher?.trim()) {
      const normSub = input.substitute_teacher.trim().toLowerCase();
      const clash = db.tables.timetable_substitutions.find(
        (s) =>
          s.status === "active" &&
          s.date === input.date &&
          s.period_no === input.period_no &&
          s.substitute_teacher?.trim().toLowerCase() === normSub,
      );
      if (clash) {
        throw new Error(
          `${input.substitute_teacher} is already substituting in ${clash.class_label} on ${input.date} Period ${input.period_no}.`,
        );
      }
    }

    const now = new Date().toISOString();
    created = {
      id: makeId("sub"),
      campus_id: cls.campus_id,
      class_id: cls.id,
      class_label: classLabel,
      academic_year: input.academicYear,
      date: input.date,
      day: input.day,
      period_no: input.period_no,
      start_time: input.start_time,
      end_time: input.end_time,
      original_subject: input.original_subject,
      original_teacher: input.original_teacher,
      substitution_type: input.substitution_type,
      substitute_teacher: input.substitute_teacher?.trim() || null,
      rescheduled_to_date: input.rescheduled_to_date?.trim() || null,
      rescheduled_to_time: input.rescheduled_to_time?.trim() || null,
      room: input.room?.trim() || null,
      reason: input.reason.trim(),
      status: "active",
      created_by_user_id: ctx?.userId ?? null,
      created_by_name: ctx?.actorName ?? "Admin",
      created_at: now,
      updated_at: now,
    };
    db.tables.timetable_substitutions.push(created);
  });

  emitPortalNotification({
    branch_id: campusId,
    user_id: null,
    target_roles: ["teacher", "student", "parent"],
    category: "timetable",
    title:
      input.substitution_type === "cancelled"
        ? `Class Cancelled: ${classLabel}`
        : input.substitution_type === "rescheduled"
          ? `Class Rescheduled: ${classLabel}`
          : `Substitute Assigned: ${classLabel}`,
    message: `${input.date} Period ${input.period_no} (${input.original_subject}) — ${
      input.substitution_type === "substitute"
        ? `covered by ${input.substitute_teacher}`
        : input.substitution_type === "rescheduled"
          ? `moved to ${input.rescheduled_to_date ?? "TBD"} ${input.rescheduled_to_time ?? ""}`
          : "cancelled"
    }. Reason: ${input.reason.trim()}`,
    link_to: "/timetable",
    entity_id: created.id,
  });

  erpRepo.recordAuditLog({
    branch_id: campusId,
    entity_type: "timetable_substitution",
    entity_id: created.id,
    action: "timetable_substitution_created",
    summary: `${input.substitution_type} for ${classLabel} on ${input.date} P${input.period_no}`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });
  return created;
}

export function cancelTimetableSubstitution(
  substitutionId: string,
  ctx?: Stage1ActorContext,
): void {
  requirePermission(ctx, "manage_timetable_substitutions", "cancel a timetable substitution");
  let branchId = ctx?.branchId ?? "org";
  erpRepo.updateDatabase((db) => {
    const rec = db.tables.timetable_substitutions.find((s) => s.id === substitutionId);
    if (!rec) throw new Error("Substitution record not found.");
    branchId = rec.campus_id;
    rec.status = "cancelled";
    rec.updated_at = new Date().toISOString();
  });
  erpRepo.recordAuditLog({
    branch_id: branchId,
    entity_type: "timetable_substitution",
    entity_id: substitutionId,
    action: "timetable_substitution_cancelled",
    summary: `Cancelled timetable substitution ${substitutionId}`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });
}

/* ============================================================================
 * 4. STUDENT DEVELOPMENT, BEHAVIOUR & COUNSELLING (RBAC-STRICT)
 * ========================================================================== */

export function listStudentDevelopmentRecords(opts?: {
  studentId?: string;
  campusId?: string | null;
  category?: StudentDevelopmentCategory;
  parentSafeOnly?: boolean;
}): StudentDevelopmentRecord[] {
  const db = erpRepo.getDatabase();
  return [...(db.tables.student_development_records ?? [])]
    .filter((r) => {
      if (opts?.studentId && r.student_id !== opts.studentId) return false;
      if (opts?.campusId && r.campus_id !== opts.campusId) return false;
      if (opts?.category && r.category !== opts.category) return false;
      if (opts?.parentSafeOnly && !r.visible_to_parent) return false;
      return true;
    })
    .sort((a, b) => b.event_date.localeCompare(a.event_date));
}

export function saveStudentDevelopmentRecord(
  input: {
    id?: string;
    student_id: string;
    academic_year: string;
    category: StudentDevelopmentCategory;
    title: string;
    description?: string | null;
    event_date: string;
    level: AchievementLevel;
    position_or_grade?: string | null;
    issuing_body?: string | null;
    certificate_no?: string | null;
    visible_to_parent: boolean;
  },
  ctx?: Stage1ActorContext,
): StudentDevelopmentRecord {
  requirePermission(ctx, "manage_student_development", "save student development records");
  if (!input.title.trim()) throw new Error("Achievement / activity title is required.");

  let saved!: StudentDevelopmentRecord;
  erpRepo.updateDatabase((db) => {
    const student = db.tables.students.find((s) => s.id === input.student_id);
    if (!student) throw new Error("Student not found.");
    const cls = db.tables.classes.find((c) => c.id === student.class_id);
    const campusId = student.campus_id ?? cls?.campus_id ?? ctx?.branchId ?? "";
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.tables.student_development_records.findIndex((r) => r.id === input.id);
      if (idx === -1) throw new Error("Record not found.");
      saved = {
        ...db.tables.student_development_records[idx]!,
        ...input,
        title: input.title.trim(),
        updated_at: now,
      };
      db.tables.student_development_records[idx] = saved;
    } else {
      saved = {
        id: makeId("sdev"),
        student_id: input.student_id,
        campus_id: campusId,
        academic_year: input.academic_year,
        category: input.category,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        event_date: input.event_date,
        level: input.level,
        position_or_grade: input.position_or_grade?.trim() || null,
        issuing_body: input.issuing_body?.trim() || null,
        certificate_no: input.certificate_no?.trim() || null,
        visible_to_parent: input.visible_to_parent,
        recorded_by_user_id: ctx?.userId ?? null,
        recorded_by_name: ctx?.actorName ?? "Staff",
        created_at: now,
        updated_at: now,
      };
      db.tables.student_development_records.push(saved);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: saved.campus_id,
    entity_type: "student_development",
    entity_id: saved.id,
    action: input.id ? "student_development_updated" : "student_development_created",
    summary: `Recorded ${saved.category}: ${saved.title}`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Staff",
  });
  return saved;
}

export function deleteStudentDevelopmentRecord(id: string, ctx?: Stage1ActorContext): void {
  requirePermission(ctx, "manage_student_development", "delete student development records");
  let branchId = ctx?.branchId ?? "org";
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.student_development_records.findIndex((r) => r.id === id);
    if (idx === -1) throw new Error("Development record not found.");
    branchId = db.tables.student_development_records[idx]!.campus_id;
    db.tables.student_development_records.splice(idx, 1);
  });
  erpRepo.recordAuditLog({
    branch_id: branchId,
    entity_type: "student_development",
    entity_id: id,
    action: "student_development_deleted",
    summary: `Deleted student development record ${id}`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Staff",
  });
}

export function listStudentBehaviorRecords(
  opts: {
    studentId?: string;
    campusId?: string | null;
    parentSafeOnly?: boolean;
  },
  ctx?: Stage1ActorContext,
): StudentBehaviorRecord[] {
  if (!opts.parentSafeOnly) {
    requirePermission(ctx, "view_student_behavior", "view student behaviour records");
  }
  const db = erpRepo.getDatabase();
  return [...(db.tables.student_behavior_records ?? [])]
    .filter((r) => {
      if (opts.studentId && r.student_id !== opts.studentId) return false;
      if (opts.campusId && r.campus_id !== opts.campusId) return false;
      if (opts.parentSafeOnly && !r.share_with_parent) return false;
      return true;
    })
    .sort((a, b) => b.incident_date.localeCompare(a.incident_date));
}

export function saveStudentBehaviorRecord(
  input: {
    id?: string;
    student_id: string;
    academic_year: string;
    incident_date: string;
    incident_type: StudentBehaviorType;
    category: string;
    description: string;
    action_taken?: string | null;
    severity: StudentBehaviorSeverity;
    status: StudentBehaviorStatus;
    parent_notified: boolean;
    share_with_parent: boolean;
  },
  ctx?: Stage1ActorContext,
): StudentBehaviorRecord {
  requirePermission(ctx, "manage_student_behavior", "record or update student behaviour incidents");
  if (!input.description.trim()) throw new Error("Incident description is required.");

  let saved!: StudentBehaviorRecord;
  erpRepo.updateDatabase((db) => {
    const student = db.tables.students.find((s) => s.id === input.student_id);
    if (!student) throw new Error("Student not found.");
    const cls = db.tables.classes.find((c) => c.id === student.class_id);
    const campusId = student.campus_id ?? cls?.campus_id ?? ctx?.branchId ?? "";
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.tables.student_behavior_records.findIndex((r) => r.id === input.id);
      if (idx === -1) throw new Error("Behaviour record not found.");
      saved = {
        ...db.tables.student_behavior_records[idx]!,
        ...input,
        description: input.description.trim(),
        updated_at: now,
      };
      db.tables.student_behavior_records[idx] = saved;
    } else {
      saved = {
        id: makeId("sbeh"),
        student_id: input.student_id,
        campus_id: campusId,
        academic_year: input.academic_year,
        incident_date: input.incident_date,
        incident_type: input.incident_type,
        category: input.category.trim() || "General",
        description: input.description.trim(),
        action_taken: input.action_taken?.trim() || null,
        severity: input.severity,
        status: input.status,
        parent_notified: input.parent_notified,
        share_with_parent: input.share_with_parent,
        recorded_by_user_id: ctx?.userId ?? null,
        recorded_by_name: ctx?.actorName ?? "Admin",
        created_at: now,
        updated_at: now,
      };
      db.tables.student_behavior_records.push(saved);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: saved.campus_id,
    entity_type: "student_behavior",
    entity_id: saved.id,
    action: input.id ? "student_behavior_updated" : "student_behavior_created",
    summary: `Behaviour record (${saved.incident_type}, ${saved.severity}) for student ${saved.student_id}`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });
  return saved;
}

/**
 * Lists counselling appointments while strictly redacting confidential_notes
 * unless the caller explicitly holds the `manage_counselling` permission.
 */
export function listCounsellingAppointments(
  opts?: { studentId?: string; campusId?: string | null },
  ctx?: Stage1ActorContext,
): StudentCounsellingAppointment[] {
  const canSeeNotes = ctx?.roles ? hasRolePermission(ctx.roles, "manage_counselling") : false;
  const db = erpRepo.getDatabase();
  return [...(db.tables.student_counselling_appointments ?? [])]
    .filter((a) => {
      if (opts?.studentId && a.student_id !== opts.studentId) return false;
      if (opts?.campusId && a.campus_id !== opts.campusId) return false;
      return true;
    })
    .sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date))
    .map((a) => (canSeeNotes ? a : { ...a, confidential_notes: null }));
}

export function saveCounsellingAppointment(
  input: {
    id?: string;
    student_id: string;
    academic_year: string;
    scheduled_date: string;
    scheduled_time: string;
    counsellor_name: string;
    topic_category: string;
    status: CounsellingStatus;
    shared_summary?: string | null;
    confidential_notes?: string | null;
    follow_up_date?: string | null;
  },
  ctx?: Stage1ActorContext,
): StudentCounsellingAppointment {
  requirePermission(ctx, "manage_counselling", "schedule or edit counselling appointments");
  if (!input.scheduled_date || !input.counsellor_name.trim()) {
    throw new Error("Appointment date and counsellor name are required.");
  }

  let saved!: StudentCounsellingAppointment;
  erpRepo.updateDatabase((db) => {
    const student = db.tables.students.find((s) => s.id === input.student_id);
    if (!student) throw new Error("Student not found.");
    const cls = db.tables.classes.find((c) => c.id === student.class_id);
    const campusId = student.campus_id ?? cls?.campus_id ?? ctx?.branchId ?? "";
    const now = new Date().toISOString();

    if (input.id) {
      const idx = db.tables.student_counselling_appointments.findIndex((a) => a.id === input.id);
      if (idx === -1) throw new Error("Counselling appointment not found.");
      saved = {
        ...db.tables.student_counselling_appointments[idx]!,
        ...input,
        counsellor_name: input.counsellor_name.trim(),
        updated_at: now,
      };
      db.tables.student_counselling_appointments[idx] = saved;
    } else {
      saved = {
        id: makeId("coun"),
        student_id: input.student_id,
        campus_id: campusId,
        academic_year: input.academic_year,
        scheduled_date: input.scheduled_date,
        scheduled_time: input.scheduled_time || "10:00",
        counsellor_name: input.counsellor_name.trim(),
        topic_category: input.topic_category.trim() || "Academic Support",
        status: input.status,
        shared_summary: input.shared_summary?.trim() || null,
        confidential_notes: input.confidential_notes?.trim() || null,
        follow_up_date: input.follow_up_date?.trim() || null,
        created_by_user_id: ctx?.userId ?? null,
        created_by_name: ctx?.actorName ?? "Counsellor",
        created_at: now,
        updated_at: now,
      };
      db.tables.student_counselling_appointments.push(saved);
    }
  });

  erpRepo.recordAuditLog({
    branch_id: saved.campus_id,
    entity_type: "student_counselling",
    entity_id: saved.id,
    action: input.id ? "counselling_updated" : "counselling_scheduled",
    summary: `Counselling appointment (${saved.status}) scheduled for student ${saved.student_id}`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Counsellor",
  });
  return saved;
}

/* ============================================================================
 * 5. SCHOOL POLICIES & CURRICULUM COVERAGE SUMMARY
 * ========================================================================== */

export function listSchoolPolicies(): SchoolPolicyRecord[] {
  return [...(erpRepo.getDatabase().tables.school_policies ?? [])];
}

export function saveSchoolPolicy(
  policy: Partial<SchoolPolicyRecord> & { id: string },
  ctx?: Stage1ActorContext,
): SchoolPolicyRecord {
  requirePermission(ctx, "manage_permissions", "update school policies");
  let saved!: SchoolPolicyRecord;
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.school_policies.findIndex((p) => p.id === policy.id);
    if (idx === -1) throw new Error("School policy not found.");
    saved = {
      ...db.tables.school_policies[idx]!,
      ...policy,
      updated_by_name: ctx?.actorName ?? "Admin",
      updated_at: new Date().toISOString(),
    };
    db.tables.school_policies[idx] = saved;
  });
  erpRepo.recordAuditLog({
    branch_id: ctx?.branchId ?? "org",
    entity_type: "school_policy",
    entity_id: saved.id,
    action: "school_policy_updated",
    summary: `Updated school policy: ${saved.title}`,
    actor_user_id: ctx?.userId ?? null,
    actor_name: ctx?.actorName ?? "Admin",
  });
  return saved;
}

export interface CurriculumCoverageRow {
  subject: string;
  totalTopics: number;
  completedTopics: number;
  pendingTopics: number;
  coveragePct: number;
}

export function computeCurriculumCoverageReport(opts?: {
  classId?: string;
  academicYear?: string;
}): CurriculumCoverageRow[] {
  const db = erpRepo.getDatabase();
  const plans = (db.tables.lesson_plans ?? []).filter((p) => {
    if (opts?.classId && String(p.class_id) !== opts.classId) return false;
    if (opts?.academicYear && String(p.academic_year) !== opts.academicYear) return false;
    return true;
  });
  const planById = new Map(plans.map((p) => [String(p.id), String(p.subject ?? "General")]));
  const map = new Map<string, { total: number; completed: number }>();

  for (const t of db.tables.lesson_plan_topics ?? []) {
    const subject = planById.get(String(t.lesson_plan_id));
    if (!subject) continue;
    const entry = map.get(subject) ?? { total: 0, completed: 0 };
    entry.total++;
    if (t.completed || String(t.status).toLowerCase() === "completed") entry.completed++;
    map.set(subject, entry);
  }

  return Array.from(map.entries())
    .map(([subject, stats]) => ({
      subject,
      totalTopics: stats.total,
      completedTopics: stats.completed,
      pendingTopics: stats.total - stats.completed,
      coveragePct: stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0,
    }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/* ============================================================================
 * 6. STUDENT 360° CONSOLIDATED PROJECTION (ZERO DUPLICATE DATA)
 * ========================================================================== */

export interface Student360Profile {
  student: StudentRow;
  classLabel: string;
  campusName: string;
  guardians: ReturnType<typeof listGuardiansForStudent>;
  admissionOrigin: {
    applicationNo?: string | null;
    stage?: string | null;
    source?: string | null;
  } | null;
  lifecycleHistory: StudentLifecycleEventRecord[];
  attendance: {
    totalRecords: number;
    present: number;
    absent: number;
    late: number;
    pct: number | null;
  };
  academics: {
    assessmentCount: number;
    examMarksCount: number;
    reportCardsPublished: number;
    averagePct: number | null;
  };
  fees: {
    totalBilled: number;
    totalPaid: number;
    outstandingBalance: number;
    receiptCount: number;
  };
  transport: {
    routeName: string | null;
    stopName: string | null;
    mode: string | null;
    status: string | null;
  };
  library: {
    membershipId: string | null;
    activeLoans: number;
    overdueLoans: number;
    outstandingFinesInr: number;
  };
  developmentRecords: StudentDevelopmentRecord[];
  behaviorRecords: StudentBehaviorRecord[] | null; // null if caller lacks permission
  counsellingAppointments: StudentCounsellingAppointment[] | null; // notes redacted unless manage_counselling
  documents: { id: string; title: string; source: string; status: string; date: string }[];
}

export function getStudent360Profile(
  studentId: string,
  ctx?: Stage1ActorContext,
): Student360Profile {
  requirePermission(ctx, "view_student_360", "view Student 360 profile");
  const db = erpRepo.getDatabase();
  const student = db.tables.students.find((s) => s.id === studentId);
  if (!student) throw new Error("Student not found.");

  const cls = db.tables.classes.find((c) => c.id === student.class_id);
  const campus = db.tables.campuses.find((b) => b.id === (student.campus_id ?? cls?.campus_id));
  const guardians = listGuardiansForStudent(student.id);

  // Admission history link
  const app = student.converted_from_enquiry_id
    ? db.tables.admission_applications.find(
        (a) =>
          a.source_enquiry_id === student.converted_from_enquiry_id ||
          a.converted_student_id === student.id,
      )
    : db.tables.admission_applications.find((a) => a.converted_student_id === student.id);
  const enq = student.converted_from_enquiry_id
    ? db.tables.enquiries.find((e) => e.id === student.converted_from_enquiry_id)
    : null;

  // Attendance
  const attRecs = db.tables.attendance_records.filter(
    (r) =>
      String(r.student_id) === student.id ||
      (student.user_id && String(r.student_id) === student.user_id),
  );
  const present = attRecs.filter((r) => r.status === "present").length;
  const late = attRecs.filter((r) => r.status === "late").length;
  const absent = attRecs.filter((r) => r.status === "absent").length;
  const attPct = attRecs.length > 0 ? Math.round(((present + late) / attRecs.length) * 100) : null;

  // Academics & Report Cards
  const assessResults = db.tables.assessment_results.filter((r) => r.student_id === student.id);
  const examMarks = db.tables.exam_student_marks.filter((m) => m.student_id === student.id);
  const publishedRcs = db.tables.report_card_records.filter(
    (rc) => rc.student_id === student.id && rc.status === "published",
  );
  const pctValues: number[] = [];
  for (const r of assessResults) {
    if (typeof r.marks_obtained === "number") {
      const assess = db.tables.assessments.find((a) => a.id === r.assessment_id);
      if (assess && assess.max_marks > 0) {
        pctValues.push((r.marks_obtained / assess.max_marks) * 100);
      }
    }
  }
  const averagePct =
    pctValues.length > 0
      ? Math.round(pctValues.reduce((sum, n) => sum + n, 0) / pctValues.length)
      : null;

  // Fees & Obligations (zero duplicated ledger!)
  const obligations = db.tables.student_fee_obligations.filter((o) => o.student_id === student.id);
  const totalBilled = obligations.reduce((sum, o) => sum + (o.total_amount_inr ?? 0), 0);
  const verifiedTxs = db.tables.fee_transactions.filter(
    (tx) => tx.student_id === student.id && tx.status !== "reversed",
  );
  const totalPaid = verifiedTxs.reduce((sum, tx) => sum + tx.amount_inr, 0);
  const receipts = db.tables.fee_receipts.filter(
    (rc) => rc.student_id === student.id && rc.status !== "voided",
  );

  // Transport
  const tAlloc = db.tables.transport_student_allocations.find(
    (a) => a.student_id === student.id && a.status === "active",
  );
  const route = tAlloc ? db.tables.transport_routes.find((r) => r.id === tAlloc.route_id) : null;
  const stop = tAlloc
    ? db.tables.transport_stops.find((st) => st.id === tAlloc.pickup_stop_id)
    : null;

  // Library
  const mem = db.tables.library_memberships.find(
    (m) => m.linked_record_id === student.id && m.member_type === "student",
  );
  const activeLoans = mem
    ? db.tables.library_issues.filter(
        (i) => i.member_id === mem.id && (i.status === "active" || i.status === "overdue"),
      ).length
    : 0;
  const overdueLoans = mem
    ? db.tables.library_issues.filter((i) => i.member_id === mem.id && i.status === "overdue")
        .length
    : 0;
  const outstandingFinesInr = mem
    ? db.tables.library_fines
        .filter((f) => f.member_id === mem.id && f.status === "unpaid")
        .reduce((s, f) => s + f.amount_inr, 0)
    : 0;

  // Development / Behaviour / Counselling (strictly gated)
  const devRecords = listStudentDevelopmentRecords({ studentId: student.id });
  const canViewBehavior = ctx?.roles ? hasRolePermission(ctx.roles, "view_student_behavior") : true;
  const behaviorRecords = canViewBehavior
    ? listStudentBehaviorRecords({ studentId: student.id }, ctx)
    : null;
  const canViewCounselling = ctx?.roles
    ? hasRolePermission(ctx.roles, "manage_counselling") ||
      hasRolePermission(ctx.roles, "view_student_behavior")
    : false;
  const counsellingAppointments = canViewCounselling
    ? listCounsellingAppointments({ studentId: student.id }, ctx)
    : null;

  // Documents aggregation (admissions + published school docs relevant to campus)
  const docs: Student360Profile["documents"] = [];
  if (app) {
    for (const d of db.tables.admission_documents.filter((x) => x.application_id === app.id)) {
      docs.push({
        id: d.id,
        title: d.document_type,
        source: "Admissions",
        status: d.verification_status,
        date: d.uploaded_at.slice(0, 10),
      });
    }
  }
  for (const rc of publishedRcs) {
    docs.push({
      id: rc.id,
      title: `Report Card (${rc.exam_name})`,
      source: "Examinations",
      status: rc.status,
      date: (rc.generated_at ?? "").slice(0, 10),
    });
  }

  return {
    student,
    classLabel: cls ? formatClassLabel(cls.grade, cls.section) : "—",
    campusName: campus?.name ?? "—",
    guardians,
    admissionOrigin:
      app || enq
        ? {
            applicationNo: app?.application_no ?? enq?.enquiry_no ?? null,
            stage: app?.stage ?? enq?.status ?? null,
            source: enq?.source ?? null,
          }
        : null,
    lifecycleHistory: listStudentLifecycleHistory({ studentId: student.id }),
    attendance: {
      totalRecords: attRecs.length,
      present,
      absent,
      late,
      pct: attPct,
    },
    academics: {
      assessmentCount: assessResults.length,
      examMarksCount: examMarks.length,
      reportCardsPublished: publishedRcs.length,
      averagePct,
    },
    fees: {
      totalBilled,
      totalPaid,
      outstandingBalance: Math.max(0, totalBilled - totalPaid),
      receiptCount: receipts.length,
    },
    transport: {
      routeName: route?.route_name ?? student.transport_route ?? null,
      stopName: stop?.stop_name ?? null,
      mode: tAlloc?.transport_mode ?? student.transport_mode ?? null,
      status: tAlloc?.status ?? (student.transport_route ? "legacy" : null),
    },
    library: {
      membershipId: mem?.member_id_str ?? null,
      activeLoans,
      overdueLoans,
      outstandingFinesInr,
    },
    developmentRecords: devRecords,
    behaviorRecords,
    counsellingAppointments,
    documents: docs,
  };
}
