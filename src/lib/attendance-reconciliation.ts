import type { ClassRow, StudentRow } from "@/lib/storage/types";

export type AttendanceStatusNormalized = "present" | "absent" | "late" | "excused" | "other";

export interface ReconciledClassAttendance {
  classId: string;
  branchId: string;
  grade: string;
  section: string;
  subject: string | null;
  academicYear: string;
  classLabel: string;
  classTeacherId: string | null;
  totalEnrolled: number;
  activeStudents: number;
  markedCount: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  other: number;
  unmarked: number;
  attendancePct: number | null;
  hasRecordedData: boolean;
  discrepancyCount: number;
}

export interface ReconciledAttendanceSummary {
  date: string;
  totalClasses: number;
  totalEnrolledStudents: number;
  totalActiveStudents: number;
  markedCount: number;
  present: number;
  absent: number;
  late: number;
  excused: number;
  other: number;
  unmarked: number;
  attendancePct: number | null;
  recordedClassesCount: number;
  discrepancyCount: number;
  classes: ReconciledClassAttendance[];
}

export function isStudentActive(
  student: Pick<StudentRow, "status"> & { withdrawn_at?: unknown },
): boolean {
  const status = String(student?.status ?? "active").toLowerCase();
  if (status === "withdrawn" || status === "inactive" || status === "alumni") {
    return false;
  }
  if (student?.withdrawn_at != null) return false;
  return true;
}

export function normalizeAttendanceStatus(rawStatus: unknown): AttendanceStatusNormalized {
  const s = String(rawStatus ?? "")
    .trim()
    .toLowerCase();
  if (s === "present" || s === "p" || s === "half_day") return "present";
  if (s === "absent" || s === "a") return "absent";
  if (s === "late" || s === "l") return "late";
  if (s === "excused" || s === "e" || s === "on_leave") return "excused";
  return "other";
}

/**
 * Reconciles `attendance_records` (authoritative staff/teacher daily register)
 * with legacy/student-portal `attendance_days` for the target ISO date without
 * double counting any student across both tables.
 */
export function computeReconciledClassAttendance(opts: {
  classes: ClassRow[];
  students: StudentRow[];
  attendanceRecords: Record<string, unknown>[];
  attendanceDays: Record<string, unknown>[];
  date: string;
}): ReconciledAttendanceSummary {
  const { classes, students, attendanceRecords, attendanceDays, date } = opts;

  const classMap = new Map<string, ClassRow>();
  for (const cls of classes) classMap.set(cls.id, cls);

  const studentByAnyId = new Map<string, StudentRow>();
  for (const st of students) {
    if (st.id) studentByAnyId.set(st.id, st);
    if (st.user_id) studentByAnyId.set(st.user_id, st);
  }

  // Group all and active students by class_id
  const enrolledByClass = new Map<string, StudentRow[]>();
  const activeByClass = new Map<string, StudentRow[]>();
  const activeStudentIds = new Set<string>();

  for (const st of students) {
    if (!classMap.has(st.class_id)) continue;
    const allList = enrolledByClass.get(st.class_id) ?? [];
    allList.push(st);
    enrolledByClass.set(st.class_id, allList);

    if (isStudentActive(st)) {
      activeStudentIds.add(st.id);
      const actList = activeByClass.get(st.class_id) ?? [];
      actList.push(st);
      activeByClass.set(st.class_id, actList);
    }
  }

  // Deduplicate student+date entries: attendance_records is authoritative
  interface ReconciledEntry {
    studentId: string;
    classId: string;
    status: AttendanceStatusNormalized;
    source: "attendance_records" | "attendance_days";
  }

  const perClassEntries = new Map<string, Map<string, ReconciledEntry>>();
  const ensureClassBucket = (classId: string) => {
    let bucket = perClassEntries.get(classId);
    if (!bucket) {
      bucket = new Map();
      perClassEntries.set(classId, bucket);
    }
    return bucket;
  };

  for (const rec of attendanceRecords) {
    if (String(rec?.date ?? "").slice(0, 10) !== date) continue;
    const student = rec.student_id ? studentByAnyId.get(String(rec.student_id)) : undefined;
    const classId = String(rec.class_id || student?.class_id || "");
    if (!classMap.has(classId)) continue;
    const canonicalStudentId = student?.id ?? String(rec.student_id ?? "");
    if (!canonicalStudentId) continue;
    // Ignore attendance rows for withdrawn/inactive students if student record exists
    if (student && !activeStudentIds.has(student.id)) continue;

    ensureClassBucket(classId).set(canonicalStudentId, {
      studentId: canonicalStudentId,
      classId,
      status: normalizeAttendanceStatus(rec.status),
      source: "attendance_records",
    });
  }

  let discrepancyCount = 0;

  for (const dayRow of attendanceDays) {
    if (String(dayRow?.date ?? "").slice(0, 10) !== date) continue;
    const student = dayRow.student_id ? studentByAnyId.get(String(dayRow.student_id)) : undefined;
    const classId = String(dayRow.class_id || student?.class_id || "");
    if (!classMap.has(classId)) continue;
    const canonicalStudentId = student?.id ?? String(dayRow.student_id ?? "");
    if (!canonicalStudentId) continue;
    if (student && !activeStudentIds.has(student.id)) continue;

    const bucket = ensureClassBucket(classId);
    const existing = bucket.get(canonicalStudentId);
    const dayStatus = normalizeAttendanceStatus(dayRow.status);
    if (existing) {
      if (existing.status !== dayStatus) {
        discrepancyCount++;
      }
      continue; // attendance_records stays authoritative
    }
    bucket.set(canonicalStudentId, {
      studentId: canonicalStudentId,
      classId,
      status: dayStatus,
      source: "attendance_days",
    });
  }

  let totalEnrolledStudents = 0;
  let totalActiveStudents = 0;
  let totalMarked = 0;
  let totalPresent = 0;
  let totalAbsent = 0;
  let totalLate = 0;
  let totalExcused = 0;
  let totalOther = 0;
  let recordedClassesCount = 0;

  const classResults: ReconciledClassAttendance[] = classes.map((cls) => {
    const enrolled = enrolledByClass.get(cls.id)?.length ?? 0;
    const active = activeByClass.get(cls.id)?.length ?? 0;
    const entries = Array.from(perClassEntries.get(cls.id)?.values() ?? []);

    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    let other = 0;

    for (const e of entries) {
      if (e.status === "present") present++;
      else if (e.status === "absent") absent++;
      else if (e.status === "late") late++;
      else if (e.status === "excused") excused++;
      else other++;
    }

    const markedCount = entries.length;
    const hasRecordedData = markedCount > 0;
    const unmarked = Math.max(0, active - markedCount);
    const attendancePct =
      markedCount > 0 ? Math.round(((present + late) / markedCount) * 100) : null;

    totalEnrolledStudents += enrolled;
    totalActiveStudents += active;
    totalMarked += markedCount;
    totalPresent += present;
    totalAbsent += absent;
    totalLate += late;
    totalExcused += excused;
    totalOther += other;
    if (hasRecordedData) recordedClassesCount++;

    return {
      classId: cls.id,
      branchId: cls.campus_id,
      grade: cls.grade,
      section: cls.section,
      subject: cls.subject ?? null,
      academicYear: cls.academic_year ?? "2026-27",
      classLabel:
        cls.grade === "Demo class"
          ? `Demo class-${cls.section}`
          : `Class ${cls.grade}-${cls.section}`,
      classTeacherId: cls.class_teacher_id ?? null,
      totalEnrolled: enrolled,
      activeStudents: active,
      markedCount,
      present,
      absent,
      late,
      excused,
      other,
      unmarked,
      attendancePct,
      hasRecordedData,
      discrepancyCount: 0,
    };
  });

  const overallPct =
    totalMarked > 0 ? Math.round(((totalPresent + totalLate) / totalMarked) * 100) : null;

  return {
    date,
    totalClasses: classes.length,
    totalEnrolledStudents,
    totalActiveStudents,
    markedCount: totalMarked,
    present: totalPresent,
    absent: totalAbsent,
    late: totalLate,
    excused: totalExcused,
    other: totalOther,
    unmarked: Math.max(0, totalActiveStudents - totalMarked),
    attendancePct: overallPct,
    recordedClassesCount,
    discrepancyCount,
    classes: classResults,
  };
}
