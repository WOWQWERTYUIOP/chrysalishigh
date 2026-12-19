import type {
  ErpDatabaseSchema,
  ExamGradeBand,
  ExamGradingConfig,
  ExamMarksSubmission,
  ExamScheduleEntry,
  ExamStudentMarkRecord,
  ExamSubjectConfig,
  ExaminationRecord,
  ReportCardResultSnapshot,
  ReportCardSubjectSnapshot,
  StudentMarkAttendanceStatus,
} from "@/lib/storage/types";

export function roundPercentage(
  value: number,
  mode: ExamGradingConfig["rounding_mode"] = "nearest_tenth",
): number {
  if (!Number.isFinite(value)) return 0;
  switch (mode) {
    case "nearest_hundredth":
      return Math.round(value * 100) / 100;
    case "nearest_tenth":
      return Math.round(value * 10) / 10;
    case "round_half_up":
      return Math.round(value);
    case "floor":
      return Math.floor(value);
    default:
      return Math.round(value * 10) / 10;
  }
}

export function resolveGradeForPercentage(
  pct: number | null,
  config: ExamGradingConfig | null | undefined,
): ExamGradeBand | null {
  if (
    pct === null ||
    !config ||
    !Array.isArray(config.grade_bands) ||
    config.grade_bands.length === 0
  ) {
    return null;
  }
  const sorted = [...config.grade_bands].sort((a, b) => b.min_pct - a.min_pct);
  for (const band of sorted) {
    if (pct >= band.min_pct && pct <= band.max_pct + 0.0001) {
      return band;
    }
  }
  if (pct >= sorted[0]!.min_pct) return sorted[0]!;
  return sorted[sorted.length - 1] ?? null;
}

export function computeWeightedSubjectMark(
  subject: ExamSubjectConfig,
  mark: Pick<
    ExamStudentMarkRecord,
    "theory_marks" | "practical_marks" | "internal_marks" | "marks_obtained" | "status"
  >,
): { obtained: number | null; componentsComplete: boolean; componentPassed: boolean } {
  if (mark.status === "absent") {
    return { obtained: 0, componentsComplete: true, componentPassed: false };
  }
  if (mark.status === "exempted" || mark.status === "mid_year_exempt") {
    return { obtained: null, componentsComplete: true, componentPassed: true };
  }
  if (mark.status === "incomplete") {
    return { obtained: null, componentsComplete: false, componentPassed: false };
  }

  if (!subject.has_components) {
    if (mark.marks_obtained === null || mark.marks_obtained === undefined) {
      return { obtained: null, componentsComplete: false, componentPassed: false };
    }
    return {
      obtained: mark.marks_obtained,
      componentsComplete: true,
      componentPassed: mark.marks_obtained >= subject.passing_marks,
    };
  }

  const c = subject.components;
  const activeTheory = c.theory_max > 0;
  const activePractical = c.practical_max > 0;
  const activeInternal = c.internal_max > 0;

  if (
    (activeTheory && mark.theory_marks == null) ||
    (activePractical && mark.practical_marks == null) ||
    (activeInternal && mark.internal_marks == null)
  ) {
    return { obtained: null, componentsComplete: false, componentPassed: false };
  }

  const tPct = activeTheory ? mark.theory_marks! / c.theory_max : 0;
  const pPct = activePractical ? mark.practical_marks! / c.practical_max : 0;
  const iPct = activeInternal ? mark.internal_marks! / c.internal_max : 0;

  const weightSum =
    (activeTheory ? c.theory_weight_pct : 0) +
    (activePractical ? c.practical_weight_pct : 0) +
    (activeInternal ? c.internal_weight_pct : 0);

  let obtained: number;
  if (weightSum > 0) {
    const weightedFraction =
      (activeTheory ? tPct * c.theory_weight_pct : 0) +
      (activePractical ? pPct * c.practical_weight_pct : 0) +
      (activeInternal ? iPct * c.internal_weight_pct : 0);
    obtained = Math.round((weightedFraction / weightSum) * subject.max_marks * 100) / 100;
  } else {
    obtained =
      (activeTheory ? mark.theory_marks! : 0) +
      (activePractical ? mark.practical_marks! : 0) +
      (activeInternal ? mark.internal_marks! : 0);
  }

  const componentPassed =
    (!activeTheory || mark.theory_marks! >= c.theory_pass) &&
    (!activePractical || mark.practical_marks! >= c.practical_pass) &&
    (!activeInternal || mark.internal_marks! >= c.internal_pass) &&
    obtained >= subject.passing_marks;

  return { obtained, componentsComplete: true, componentPassed };
}

export function computeStudentAttendanceSummary(
  db: ErpDatabaseSchema,
  studentId: string,
  fromDate?: string | null,
  toDate?: string | null,
): { presentDays: number; totalDays: number; pct: number | null } {
  const byDate = new Map<string, string>();
  const inWindow = (dateStr: string | undefined | null): boolean => {
    if (!dateStr) return false;
    const d = dateStr.slice(0, 10);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  for (const rec of db.tables.attendance_days ?? []) {
    if (rec.student_id !== studentId || !inWindow(rec.date)) continue;
    byDate.set(String(rec.date).slice(0, 10), String(rec.status ?? "present").toLowerCase());
  }
  for (const rec of db.tables.attendance_records ?? []) {
    if (rec.student_id !== studentId || !inWindow(rec.date)) continue;
    // Teacher register takes precedence on matching date
    byDate.set(String(rec.date).slice(0, 10), String(rec.status ?? "present").toLowerCase());
  }

  const totalDays = byDate.size;
  if (totalDays === 0) return { presentDays: 0, totalDays: 0, pct: null };
  let presentDays = 0;
  for (const st of byDate.values()) {
    if (st === "present" || st === "late") presentDays += 1;
  }
  return {
    presentDays,
    totalDays,
    pct: Math.round((presentDays / totalDays) * 1000) / 10,
  };
}

export interface EvaluateStudentExamInput {
  db: ErpDatabaseSchema;
  studentId: string;
  exam: ExaminationRecord;
  subjects: ExamSubjectConfig[];
  marksBySubjectId: Map<string, ExamStudentMarkRecord>;
  submissionsBySubjectId: Map<string, ExamMarksSubmission>;
  gradingConfig: ExamGradingConfig | null;
}

export interface StudentExamEvaluation {
  snapshot: ReportCardResultSnapshot;
  readyForReportCard: boolean;
  missingItems: string[];
}

export function evaluateStudentExamResult(input: EvaluateStudentExamInput): StudentExamEvaluation {
  const { db, studentId, exam, subjects, marksBySubjectId, submissionsBySubjectId, gradingConfig } =
    input;
  const missingItems: string[] = [];
  const subjectSnapshots: ReportCardSubjectSnapshot[] = [];

  let totalObtained = 0;
  let totalMax = 0;
  let allSubjectsPassed = true;
  let hasFailedSubject = false;
  let gradePointsSum = 0;
  let gradePointsCount = 0;

  const sortedSubjects = [...subjects].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.subject.localeCompare(b.subject),
  );

  for (const subj of sortedSubjects) {
    const sub = submissionsBySubjectId.get(subj.id);
    const mark = marksBySubjectId.get(subj.id);

    const subStage = sub?.stage ?? "draft";
    const isApproved = subStage === "approved" || subStage === "published";
    if (!isApproved) {
      missingItems.push(
        `${subj.subject}: marks workflow is "${subStage}" (must be Approved or Published)`,
      );
    }

    if (!mark) {
      missingItems.push(`${subj.subject}: no mark record recorded for student`);
      subjectSnapshots.push({
        subject: subj.subject,
        max_marks: subj.max_marks,
        passing_marks: subj.passing_marks,
        theory_marks: null,
        practical_marks: null,
        internal_marks: null,
        marks_obtained: null,
        effective_max_marks: subj.max_marks,
        effective_obtained: 0,
        percentage: null,
        grade: null,
        grade_points: null,
        status: "incomplete",
        passed: null,
        teacher_remarks: "",
      });
      continue;
    }

    const computed = computeWeightedSubjectMark(subj, mark);
    if (!computed.componentsComplete || mark.status === "incomplete") {
      missingItems.push(`${subj.subject}: student mark is incomplete`);
    }

    const isExempt = mark.status === "exempted" || mark.status === "mid_year_exempt";
    const isAbsent = mark.status === "absent";
    const absentCounted = gradingConfig?.absent_counts_in_denominator ?? true;

    let effectiveMax = subj.max_marks;
    let effectiveObtained = computed.obtained ?? 0;

    if (isExempt && (subj.exclude_from_aggregate_if_exempt || subj.is_optional || true)) {
      effectiveMax = 0;
      effectiveObtained = 0;
    } else if (isAbsent && !absentCounted) {
      effectiveMax = 0;
      effectiveObtained = 0;
    }

    if (effectiveMax > 0) {
      totalMax += effectiveMax;
      totalObtained += effectiveObtained;
    }

    const pct =
      effectiveMax > 0 && computed.obtained !== null
        ? roundPercentage(
            (effectiveObtained / effectiveMax) * 100,
            gradingConfig?.rounding_mode ?? "nearest_tenth",
          )
        : null;
    const band = resolveGradeForPercentage(pct, gradingConfig);

    if (band?.grade_points !== null && band?.grade_points !== undefined) {
      gradePointsSum += band.grade_points;
      gradePointsCount += 1;
    }

    const passed: boolean | null = isExempt
      ? true
      : computed.obtained === null
        ? null
        : isAbsent
          ? false
          : computed.componentPassed && (band ? band.pass_grade : true);

    if (passed === false && !subj.is_optional) {
      allSubjectsPassed = false;
      hasFailedSubject = true;
    }

    subjectSnapshots.push({
      subject: subj.subject,
      max_marks: subj.max_marks,
      passing_marks: subj.passing_marks,
      theory_marks: mark.theory_marks,
      practical_marks: mark.practical_marks,
      internal_marks: mark.internal_marks,
      marks_obtained: computed.obtained,
      effective_max_marks: effectiveMax,
      effective_obtained: effectiveObtained,
      percentage: pct,
      grade: isExempt ? "EX" : isAbsent ? "AB" : (band?.grade ?? null),
      grade_points: band?.grade_points ?? null,
      status: mark.status,
      passed,
      teacher_remarks: mark.teacher_remarks ?? "",
    });
  }

  if (sortedSubjects.length === 0) {
    missingItems.push("No exam subjects configured for this student's class.");
  }

  const overallPct =
    totalMax > 0
      ? roundPercentage(
          (totalObtained / totalMax) * 100,
          gradingConfig?.rounding_mode ?? "nearest_tenth",
        )
      : null;
  const overallBand = resolveGradeForPercentage(overallPct, gradingConfig);
  const passThreshold = gradingConfig?.pass_threshold_pct ?? 35;
  const requireSubjectPass = gradingConfig?.require_subject_pass ?? true;

  let overallPassed: boolean | null = null;
  let passFailLabel: ReportCardResultSnapshot["pass_fail_label"] = "INCOMPLETE";

  if (missingItems.length === 0 && overallPct !== null) {
    const meetsAggregate = overallPct >= passThreshold;
    const meetsSubjects = requireSubjectPass ? !hasFailedSubject && allSubjectsPassed : true;
    overallPassed = meetsAggregate && meetsSubjects;
    passFailLabel = overallPassed ? "PASS" : "NEEDS IMPROVEMENT";
  }

  const att = computeStudentAttendanceSummary(db, studentId, null, exam.end_date);

  return {
    snapshot: {
      total_obtained: Math.round(totalObtained * 100) / 100,
      total_max: totalMax,
      percentage: overallPct,
      overall_grade: overallBand?.grade ?? null,
      grade_points_avg:
        gradePointsCount > 0 ? Math.round((gradePointsSum / gradePointsCount) * 100) / 100 : null,
      overall_passed: overallPassed,
      pass_fail_label: passFailLabel,
      attendance_present_days: att.presentDays,
      attendance_total_days: att.totalDays,
      attendance_pct: att.pct,
      subjects: subjectSnapshots,
    },
    readyForReportCard: missingItems.length === 0,
    missingItems,
  };
}

export interface ScheduleConflictItem {
  id: string;
  severity: "error" | "warning";
  code:
    | "OVERLAPPING_CLASS_EXAM"
    | "OVERLAPPING_INVIGILATOR"
    | "OVERLAPPING_ROOM"
    | "OUTSIDE_EXAM_WINDOW"
    | "DUPLICATE_SUBJECT_EXAM"
    | "MISSING_CONFIG";
  message: string;
  scheduleIds: string[];
}

function toMinutes(hhmm: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function timesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const s1 = toMinutes(aStart);
  const e1 = toMinutes(aEnd);
  const s2 = toMinutes(bStart);
  const e2 = toMinutes(bEnd);
  if (s1 === null || e1 === null || s2 === null || e2 === null) return false;
  return s1 < e2 && s2 < e1;
}

export function detectScheduleConflicts(
  schedules: ExamScheduleEntry[],
  exam: ExaminationRecord,
  classLabelById?: Map<string, string>,
): ScheduleConflictItem[] {
  const conflicts: ScheduleConflictItem[] = [];
  const examSchedules = schedules.filter((s) => s.exam_id === exam.id);
  const seenSubjectKeys = new Map<string, ExamScheduleEntry[]>();

  for (const item of examSchedules) {
    const startMin = toMinutes(item.start_time);
    const endMin = toMinutes(item.end_time);
    const clsLabel = classLabelById?.get(item.class_id) ?? item.class_id;

    if (
      !item.room_venue.trim() ||
      item.max_marks <= 0 ||
      startMin === null ||
      endMin === null ||
      endMin <= startMin
    ) {
      conflicts.push({
        id: `missing-${item.id}`,
        severity: "error",
        code: "MISSING_CONFIG",
        message: `${clsLabel} · ${item.subject}: missing venue, valid time range, or positive max marks.`,
        scheduleIds: [item.id],
      });
    }

    if (item.exam_date < exam.start_date || item.exam_date > exam.end_date) {
      conflicts.push({
        id: `window-${item.id}`,
        severity: "error",
        code: "OUTSIDE_EXAM_WINDOW",
        message: `${clsLabel} · ${item.subject} on ${item.exam_date} falls outside exam window (${exam.start_date} to ${exam.end_date}).`,
        scheduleIds: [item.id],
      });
    }

    const dupKey = `${item.class_id}|${item.subject.trim().toLowerCase()}`;
    const arr = seenSubjectKeys.get(dupKey) ?? [];
    arr.push(item);
    seenSubjectKeys.set(dupKey, arr);
  }

  for (const [, group] of seenSubjectKeys.entries()) {
    if (group.length > 1) {
      const first = group[0]!;
      const clsLabel = classLabelById?.get(first.class_id) ?? first.class_id;
      conflicts.push({
        id: `dup-subj-${first.class_id}-${first.subject}`,
        severity: "error",
        code: "DUPLICATE_SUBJECT_EXAM",
        message: `Duplicate paper conflict: ${clsLabel} · ${first.subject} is scheduled ${group.length} times in ${exam.name}.`,
        scheduleIds: group.map((g) => g.id),
      });
    }
  }

  for (let i = 0; i < examSchedules.length; i++) {
    const a = examSchedules[i]!;
    for (let j = i + 1; j < examSchedules.length; j++) {
      const b = examSchedules[j]!;
      if (a.exam_date !== b.exam_date) continue;
      if (!timesOverlap(a.start_time, a.end_time, b.start_time, b.end_time)) continue;

      if (a.class_id === b.class_id) {
        const clsLabel = classLabelById?.get(a.class_id) ?? a.class_id;
        conflicts.push({
          id: `cls-overlap-${a.id}-${b.id}`,
          severity: "error",
          code: "OVERLAPPING_CLASS_EXAM",
          message: `Class conflict: ${clsLabel} has overlapping exams on ${a.exam_date}: ${a.subject} (${a.start_time}-${a.end_time}) & ${b.subject} (${b.start_time}-${b.end_time}).`,
          scheduleIds: [a.id, b.id],
        });
      }

      const bInvigSet = new Set(b.invigilator_user_ids);
      const sharedIds = a.invigilator_user_ids.filter((id) => bInvigSet.has(id));
      if (sharedIds.length > 0) {
        const names = sharedIds
          .map((uid) => {
            const idx = a.invigilator_user_ids.indexOf(uid);
            return a.invigilator_names[idx] ?? uid;
          })
          .join(", ");
        conflicts.push({
          id: `invig-overlap-${a.id}-${b.id}`,
          severity: "error",
          code: "OVERLAPPING_INVIGILATOR",
          message: `Invigilator clash on ${a.exam_date} (${a.start_time}-${a.end_time}): ${names} assigned to both ${a.subject} (${a.room_venue}) and ${b.subject} (${b.room_venue}).`,
          scheduleIds: [a.id, b.id],
        });
      }

      if (
        a.room_venue.trim() &&
        b.room_venue.trim() &&
        a.room_venue.trim().toLowerCase() === b.room_venue.trim().toLowerCase()
      ) {
        conflicts.push({
          id: `room-overlap-${a.id}-${b.id}`,
          severity: "error",
          code: "OVERLAPPING_ROOM",
          message: `Room clash on ${a.exam_date} (${a.start_time}-${a.end_time}): "${a.room_venue}" is assigned to both ${a.subject} and ${b.subject}.`,
          scheduleIds: [a.id, b.id],
        });
      }
    }
  }

  return conflicts;
}

export function normalizeStatusSummaryLabel(status: StudentMarkAttendanceStatus): string {
  switch (status) {
    case "present":
      return "Present";
    case "absent":
      return "Absent";
    case "exempted":
      return "Exempted";
    case "mid_year_exempt":
      return "Mid-Year Exempt";
    case "incomplete":
    default:
      return "Incomplete";
  }
}
