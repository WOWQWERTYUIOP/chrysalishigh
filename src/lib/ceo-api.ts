import { erpRepo } from "@/lib/storage/repository";
import { hasRolePermission } from "@/lib/permissions";
import { computeFinanceAnalyticsSnapshot } from "@/lib/finance-api";
import { computeFinalizedPayrollSnapshot } from "@/lib/hr-payroll-engine";
import {
  computeTransportExecutiveSummary,
  type TransportExecutiveSummary,
} from "@/lib/transport-api";
import {
  computeAdmissionsExecutiveSummary,
  type AdmissionsExecutiveSummary,
} from "@/lib/admissions-system-api";
import type {
  AppRole,
  Branch,
  CafeteriaBookletPurchaseRequest,
  Department,
  Designation,
  ExecutiveTask,
  FeeStructureItem,
  FeeTransaction,
  GateBusCheck,
  HrEmployee,
  HrLeaveRequest,
  OperationalAlert,
  Organisation,
  RecruitmentCandidate,
  RecruitmentOpening,
  SecurityIncident,
  StaffMemberRow,
  StudentRow,
  VisitorGateLog,
} from "@/lib/storage/types";

export type CeoDatePreset = "all" | "7d" | "30d" | "90d" | "custom";

export interface CeoDateFilter {
  preset: CeoDatePreset;
  startDate?: string | null;
  endDate?: string | null;
}

export interface CeoQueryFilter {
  selectedBranchId?: string | null;
  dateFilter?: CeoDateFilter | null;
  referenceDate?: string | null;
}

export interface CeoActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

export interface ResolvedDateBounds {
  preset: CeoDatePreset;
  startDate: string | null;
  endDate: string | null;
  referenceDate: string;
  label: string;
}

export interface AttendanceCountsSummary {
  totalMarked: number;
  present: number;
  late: number;
  absent: number;
  leave: number;
  other: number;
  presentOrLate: number;
  ratePct: number | null;
  discrepancyCount: number;
}

export interface AttendanceTrendPoint {
  date: string;
  present: number;
  late: number;
  absent: number;
  leave: number;
  totalMarked: number;
  ratePct: number | null;
}

export interface FinancialTrendPoint {
  date: string;
  feeCollectedInr: number;
  cafeteriaRevenueInr: number;
  totalRevenueInr: number;
}

export interface WorkforceMemberSummary {
  id: string;
  branchId: string;
  departmentId: string | null;
  designationId: string | null;
  userId: string | null;
  employeeNo: string | null;
  fullName: string;
  email: string;
  status: HrEmployee["status"];
  employmentType: HrEmployee["employment_type"] | "Staff Directory";
  source: "hr_employee" | "staff_directory" | "both";
  hrEmployeeId: string | null;
  staffMemberId: string | null;
  subject: string | null;
}

export interface CeoBranchScorecard {
  branch: Branch;
  shortName: string;
  activeStudentsCount: number;
  sanctionedCapacity: number;
  occupancyPct: number | null;
  classesCount: number;
  todayAttendance: AttendanceCountsSummary;
  periodAttendance: AttendanceCountsSummary;
  academicScorePct: number | null;
  academicEvaluationCount: number;
  academicSourceLabel: string;
  recordedFeeCollectedInr: number;
  recordedFeeTransactionsCount: number;
  pendingFeeRequestsInr: number;
  pendingFeeRequestsCount: number;
  verifiedCafeteriaRevenueInr: number;
  verifiedCafeteriaOrdersCount: number;
  cafeteriaAwaitingVerificationCount: number;
  cafeteriaAwaitingVerificationInr: number;
  totalRecordedRevenueInr: number;
  configuredFeeHeadsCount: number;
  assignedFeesInr: number;
  outstandingBalanceInr: number;
  overdueBalanceInr: number;
  concessionsInr: number;
  refundedInr: number;
  collectionRatePct: number | null;
  uniqueStaffCount: number;
  activeUniqueStaffCount: number;
  sanctionedStaffTarget: number;
  studentToStaffRatio: number | null;
  openAlertsCount: number;
  criticalAlertsCount: number;
  openTasksCount: number;
  openSecurityIncidentsCount: number;
  gateBusLogsCount: number;
}

export interface CeoUnifiedEvent {
  id: string;
  source: "institutional" | "calendar";
  branchId: string | null;
  title: string;
  date: string;
  endDate: string;
  category: string;
  lead: string;
  status: string;
  location?: string;
}

export interface CeoUnavailableMetric {
  value: null;
  status: "unavailable";
  label: string;
  reason: string;
}

export interface CeoConsolidatedData {
  organisation: Organisation;
  dateBounds: ResolvedDateBounds;
  selectedBranchId: string;
  branches: Branch[];
  scopedBranches: Branch[];
  branchScorecards: CeoBranchScorecard[];
  departments: Department[];
  designations: Designation[];
  employees: WorkforceMemberSummary[];
  workforceBreakdown: {
    totalUnique: number;
    activeUnique: number;
    onLeaveCount: number;
    noticePeriodCount: number;
    inactiveCount: number;
    hrOnlyCount: number;
    staffDirectoryOnlyCount: number;
    mergedOverlapCount: number;
    byDepartment: Array<{
      departmentId: string;
      name: string;
      category: Department["category"];
      count: number;
      budgetHeadcount: number;
      utilizationPct: number | null;
    }>;
    byCategory: Array<{ category: string; count: number }>;
    complianceSummary: {
      mandatoryTrainingCompletionPct: number | null;
      overdueTrainingCount: number;
      expiredDocumentsCount: number;
      expiringDocumentsCount: number;
      openExitCasesCount: number;
      noticePeriodCount: number;
    };
  };
  teacherAttendanceSummary: {
    totalPunches: number;
    presentCount: number;
    lateCount: number;
    halfDayCount: number;
    earlyDepartureCount: number;
    onTimeRatePct: number | null;
    avgWorkingHours: number | null;
    regularizationsTotal: number;
    regularizationsPending: number;
    regularizationsApproved: number;
    regularizationsDeclined: number;
    recentLogs: Array<{
      id: string;
      staffId: string;
      staffName: string;
      branchId: string;
      date: string;
      punchIn: string | null;
      punchOut: string | null;
      workingHours: number | null;
      status: string;
    }>;
  };
  leaveSummary: {
    total: number;
    pending: number;
    approved: number;
    declined: number;
    totalDays: number;
    byType: Array<{ leaveType: string; count: number; days: number }>;
    requests: HrLeaveRequest[];
  };
  leavePending: HrLeaveRequest[];
  recruitmentSummary: {
    openRequisitionsCount: number;
    closedRequisitionsCount: number;
    openPositionsCount: number;
    totalCandidates: number;
    byStage: Array<{ stage: string; count: number }>;
    openings: RecruitmentOpening[];
    candidates: RecruitmentCandidate[];
  };
  openRoles: RecruitmentOpening[];
  attendance: {
    today: AttendanceCountsSummary;
    period: AttendanceCountsSummary;
    trend: AttendanceTrendPoint[];
    reconciliationNote: string;
  };
  academics: {
    avgScorePct: number | null;
    evaluationCount: number;
    assessmentsCount: number;
    reportCardsCount: number;
    cceRecordsCount: number;
  };
  academicExamAnalytics: CeoAcademicExamAnalytics;
  parentCommunicationAnalytics: CeoParentCommunicationAnalytics;
  finance: {
    recordedFeeCollectedInr: number;
    recordedFeeTransactionsCount: number;
    pendingFeeRequestsInr: number;
    pendingFeeRequestsCount: number;
    verifiedCafeteriaRevenueInr: number;
    verifiedCafeteriaOrdersCount: number;
    verifiedCafeteriaBookletsCount: number;
    verifiedBreakfastInr: number;
    verifiedLunchInr: number;
    cafeteriaAwaitingVerificationCount: number;
    cafeteriaAwaitingVerificationInr: number;
    cafeteriaRejectedOrCancelledCount: number;
    cafeteriaRejectedOrCancelledInr: number;
    cafeteriaIssuancesCount: number;
    cafeteriaBookletsIssuedQty: number;
    totalRecordedRevenueInr: number;
    configuredFeeHeadsCount: number;
    feeByHead: Array<{ headName: string; amountInr: number; count: number }>;
    feeByMode: Array<{ mode: string; amountInr: number; count: number }>;
    feeStructures: FeeStructureItem[];
    verifiedFeeTransactions: FeeTransaction[];
    pendingFeeTransactions: FeeTransaction[];
    verifiedCafeteriaPurchases: CafeteriaBookletPurchaseRequest[];
    trend: FinancialTrendPoint[];
    ledgerSummary: {
      hasLiveStudentLedger: boolean;
      totalAssignedInr: number;
      approvedConcessionsInr: number;
      netCollectibleInr: number;
      refundedInr: number;
      reversedInr: number;
      outstandingBalanceInr: number;
      overdueBalanceInr: number;
      assignedAccountsCount: number;
      overdueAccountsCount: number;
      unreconciledCount: number;
      discrepancyCount: number;
      collectionRatePct: number | null;
    };
    payrollSummary: {
      hasFinalizedPayroll: boolean;
      finalizedRunsCount: number;
      paidRunsCount: number;
      latestPayMonth: string | null;
      totalGrossInr: number;
      totalDeductionsInr: number;
      totalNetInr: number;
    };
    unavailableMetrics: {
      outstandingBalances: CeoUnavailableMetric;
      payrollExpenditure: CeoUnavailableMetric;
    };
  };
  operations: {
    tasks: ExecutiveTask[];
    alerts: OperationalAlert[];
    events: CeoUnifiedEvent[];
    securityIncidents: SecurityIncident[];
    openSecurityIncidentsCount: number;
    resolvedSecurityIncidentsCount: number;
    visitorLogs: VisitorGateLog[];
    visitorsOnCampusCount: number;
    visitorsCheckedOutCount: number;
    gateBusLogs: GateBusCheck[];
    gateBusDelayedCount: number;
    gateBusStudentsCount: number;
    transportNote: string;
    transportSummary: TransportExecutiveSummary;
    admissionsSummary: AdmissionsExecutiveSummary;
  };
  tasks: ExecutiveTask[];
  events: CeoUnifiedEvent[];
  alerts: OperationalAlert[];
  kpis: {
    branchCount: number;
    totalActiveStudents: number;
    totalSanctionedCapacity: number;
    occupancyPct: number | null;
    totalClasses: number;
    todayAttendanceRatePct: number | null;
    periodAttendanceRatePct: number | null;
    attendanceDiscrepancies: number;
    avgAcademicScorePct: number | null;
    activeUniqueStaff: number;
    totalUniqueStaff: number;
    totalSanctionedStaffTarget: number;
    recordedFeeCollectedInr: number;
    pendingFeeRequestsInr: number;
    verifiedCafeteriaRevenueInr: number;
    totalRecordedRevenueInr: number;
    pendingTasksCount: number;
    openAlertsCount: number;
    criticalAlertsCount: number;
    openSecurityIncidentsCount: number;
  };
}

export interface CeoAcademicExamAnalytics {
  totalExamsScheduled: number;
  publishedExamsCount: number;
  marksTotalSheets: number;
  marksApprovedOrPublishedSheets: number;
  marksApprovalProgressPct: number | null;
  reportCardsGenerated: number;
  reportCardsPublished: number;
  reportCardPublishPct: number | null;
  schoolDocumentsPublished: number;
  overallPassRatePct: number | null;
  overallAvgPercentage: number | null;
  academicYearOptions: string[];
  gradeOptions: string[];
  examOptions: Array<{
    id: string;
    name: string;
    academicYear: string;
    branchId: string;
  }>;
  byCampus: Array<{
    branchId: string;
    branchName: string;
    branchCode: string;
    examsCount: number;
    sheetsApprovedPct: number | null;
    passRatePct: number | null;
    avgPercentage: number | null;
    reportCardsPublished: number;
  }>;
  byGrade: Array<{
    grade: string;
    evaluatedMarks: number;
    passRatePct: number | null;
    avgPercentage: number | null;
  }>;
  bySubject: Array<{
    subject: string;
    evaluatedMarks: number;
    passRatePct: number | null;
    avgPercentage: number | null;
  }>;
}

export interface CeoParentCommunicationAnalytics {
  totalActiveGuardians: number;
  activePortalAccounts: number;
  activeChildLinks: number;
  linkedUniqueStudents: number;
  totalActiveStudents: number;
  linkedStudentCoveragePct: number | null;
  leaveRequestsTotal: number;
  leavePending: number;
  leaveApproved: number;
  leaveRejected: number;
  leaveCancelled: number;
  messageThreadsTotal: number;
  threadsOpen: number;
  threadsInProgress: number;
  threadsResolvedOrClosed: number;
  threadsAwaitingSchoolReply: number;
  avgFirstResponseHours: number | null;
  byCategory: Array<{ category: string; count: number; openCount: number }>;
  byBranch: Array<{
    branchId: string;
    branchName: string;
    branchCode: string;
    linkedStudents: number;
    leaveTotal: number;
    leavePending: number;
    threadsTotal: number;
    threadsOpen: number;
  }>;
}

export const ceoQk = {
  overview: (
    branchId?: string | null,
    preset: CeoDatePreset = "all",
    startDate?: string | null,
    endDate?: string | null,
  ) => ["ceo", "overview", branchId ?? "all", preset, startDate ?? "", endDate ?? ""] as const,
};

export function subscribeCeoUpdates(cb: () => void): () => void {
  return erpRepo.subscribeDatabase(cb);
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function extractIsoDate(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return null;
}

function shiftIsoDate(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function resolveDateBounds(
  dateFilter?: CeoDateFilter | null,
  referenceDateRaw?: string | null,
): ResolvedDateBounds {
  const referenceDate = extractIsoDate(referenceDateRaw) ?? new Date().toISOString().slice(0, 10);
  const preset: CeoDatePreset = dateFilter?.preset ?? "all";

  if (preset === "7d") {
    const startDate = shiftIsoDate(referenceDate, -6);
    return {
      preset,
      startDate,
      endDate: referenceDate,
      referenceDate,
      label: `Last 7 Days (${startDate} – ${referenceDate})`,
    };
  }
  if (preset === "30d") {
    const startDate = shiftIsoDate(referenceDate, -29);
    return {
      preset,
      startDate,
      endDate: referenceDate,
      referenceDate,
      label: `Last 30 Days (${startDate} – ${referenceDate})`,
    };
  }
  if (preset === "90d") {
    const startDate = shiftIsoDate(referenceDate, -89);
    return {
      preset,
      startDate,
      endDate: referenceDate,
      referenceDate,
      label: `Last 90 Days (${startDate} – ${referenceDate})`,
    };
  }
  if (preset === "custom") {
    let startDate = extractIsoDate(dateFilter?.startDate);
    let endDate = extractIsoDate(dateFilter?.endDate);
    if (startDate && endDate && startDate > endDate) {
      [startDate, endDate] = [endDate, startDate];
    }
    const label =
      startDate && endDate
        ? `Custom (${startDate} – ${endDate})`
        : startDate
          ? `From ${startDate}`
          : endDate
            ? `Through ${endDate}`
            : "Custom (All Dates)";
    return { preset, startDate, endDate, referenceDate, label };
  }

  return {
    preset: "all",
    startDate: null,
    endDate: null,
    referenceDate,
    label: "All Recorded Dates",
  };
}

function isIsoDateInBounds(
  rawDate: string | null | undefined,
  bounds: ResolvedDateBounds,
): boolean {
  if (!bounds.startDate && !bounds.endDate) return true;
  const iso = extractIsoDate(rawDate);
  if (!iso) return false;
  if (bounds.startDate && iso < bounds.startDate) return false;
  if (bounds.endDate && iso > bounds.endDate) return false;
  return true;
}

function isRangeOverlappingBounds(
  rawStart: string | null | undefined,
  rawEnd: string | null | undefined,
  bounds: ResolvedDateBounds,
): boolean {
  if (!bounds.startDate && !bounds.endDate) return true;
  const start = extractIsoDate(rawStart);
  const end = extractIsoDate(rawEnd) ?? start;
  if (!start || !end) return false;
  if (bounds.endDate && start > bounds.endDate) return false;
  if (bounds.startDate && end < bounds.startDate) return false;
  return true;
}

function assertCeoActor(actor?: CeoActorContext): { userId: string; roles: AppRole[] } {
  const userId = actor?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  if (!userId) {
    throw new Error("Authentication required for Executive Portal operations.");
  }
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  if (!roles.some((r) => r === "ceo" || r === "system_admin")) {
    throw new Error("Forbidden: Executive (CEO) or System Admin role required.");
  }
  return { userId, roles };
}

function createEmptyAttendanceSummary(): AttendanceCountsSummary {
  return {
    totalMarked: 0,
    present: 0,
    late: 0,
    absent: 0,
    leave: 0,
    other: 0,
    presentOrLate: 0,
    ratePct: null,
    discrepancyCount: 0,
  };
}

function finalizeAttendanceSummary(summary: AttendanceCountsSummary): AttendanceCountsSummary {
  const presentOrLate = summary.present + summary.late;
  return {
    ...summary,
    presentOrLate,
    ratePct: summary.totalMarked > 0 ? round1((presentOrLate / summary.totalMarked) * 100) : null,
  };
}

function addAttendanceStatus(summary: AttendanceCountsSummary, statusRaw: unknown) {
  const status = String(statusRaw ?? "")
    .trim()
    .toLowerCase();
  summary.totalMarked += 1;
  if (status === "present") summary.present += 1;
  else if (status === "late") summary.late += 1;
  else if (status === "absent") summary.absent += 1;
  else if (status === "leave") summary.leave += 1;
  else summary.other += 1;
}

function isStudentActive(student: StudentRow & { status?: string }): boolean {
  const rawStatus = typeof student.status === "string" ? student.status.trim().toLowerCase() : "";
  if (rawStatus === "inactive" || rawStatus === "withdrawn" || rawStatus === "alumni") {
    return false;
  }
  if (student.academic_group === "Alumni-CurrentYear") {
    return false;
  }
  return true;
}

export async function getCeoConsolidatedData(
  branchOrFilter?: string | null | CeoQueryFilter,
  actor?: CeoActorContext,
): Promise<CeoConsolidatedData> {
  const { userId } = assertCeoActor(actor);

  const filterObj: CeoQueryFilter =
    typeof branchOrFilter === "object" && branchOrFilter !== null
      ? branchOrFilter
      : { selectedBranchId: branchOrFilter };

  const requestedBranchId =
    filterObj.selectedBranchId && filterObj.selectedBranchId !== "all"
      ? filterObj.selectedBranchId
      : "all";

  if (requestedBranchId !== "all" && !erpRepo.canAccessBranch(userId, requestedBranchId)) {
    throw new Error("Forbidden: Selected branch is outside your authorized Executive scope.");
  }

  const db = erpRepo.getDatabase();
  const dateBounds = resolveDateBounds(filterObj.dateFilter, filterObj.referenceDate);

  // Authorized branches for this executive user
  const accessibleBranches = erpRepo.getAccessibleBranches(userId);
  const accessibleBranchSet = new Set(accessibleBranches.map((b) => b.id));
  const scopedBranches =
    requestedBranchId !== "all"
      ? accessibleBranches.filter((b) => b.id === requestedBranchId)
      : accessibleBranches;
  const scopedBranchSet = new Set(scopedBranches.map((b) => b.id));

  /* ---------------- 1. Classes & Active Students ---------------- */
  const classList = Array.isArray(db.tables.classes) ? db.tables.classes : [];
  const classMap = new Map(classList.map((c) => [c.id, c]));

  const classesCountByBranch = new Map<string, number>();
  for (const cls of classList) {
    if (!accessibleBranchSet.has(cls.campus_id)) continue;
    classesCountByBranch.set(cls.campus_id, (classesCountByBranch.get(cls.campus_id) ?? 0) + 1);
  }

  const studentList = Array.isArray(db.tables.students) ? db.tables.students : [];
  const activeStudentsByBranch = new Map<string, number>();
  const studentLookup = new Map<
    string,
    { canonicalId: string; branchId: string | null; active: boolean }
  >();

  for (const student of studentList) {
    const branchId = student.campus_id ?? classMap.get(student.class_id)?.campus_id ?? null;
    const active = isStudentActive(student);
    const meta = { canonicalId: student.id, branchId, active };
    studentLookup.set(student.id, meta);
    if (student.user_id) {
      studentLookup.set(student.user_id, meta);
    }
    if (active && branchId && accessibleBranchSet.has(branchId)) {
      activeStudentsByBranch.set(branchId, (activeStudentsByBranch.get(branchId) ?? 0) + 1);
    }
  }

  /* ---------------- 2. Reconciled Student Attendance ---------------- */
  interface ReconciledAttendanceRow {
    key: string;
    branchId: string | null;
    date: string;
    status: string;
    discrepancy: boolean;
  }

  const attendanceMap = new Map<string, ReconciledAttendanceRow>();
  const attendanceRecords = Array.isArray(db.tables.attendance_records)
    ? db.tables.attendance_records
    : [];
  const attendanceDays = Array.isArray(db.tables.attendance_days) ? db.tables.attendance_days : [];

  for (const rec of attendanceRecords) {
    const date = extractIsoDate(rec.date);
    if (!date) continue;
    const studentMeta = rec.student_id ? studentLookup.get(String(rec.student_id)) : undefined;
    const branchId =
      studentMeta?.branchId ??
      (rec.class_id ? (classMap.get(String(rec.class_id))?.campus_id ?? null) : null);
    const canonicalStudentId = studentMeta?.canonicalId ?? String(rec.student_id ?? rec.id);
    const key = `${canonicalStudentId}|${date}`;
    attendanceMap.set(key, {
      key,
      branchId,
      date,
      status: String(rec.status ?? "")
        .trim()
        .toLowerCase(),
      discrepancy: false,
    });
  }

  for (const dayRow of attendanceDays) {
    const date = extractIsoDate(dayRow.date);
    if (!date) continue;
    const studentMeta = dayRow.student_id
      ? studentLookup.get(String(dayRow.student_id))
      : undefined;
    const branchId = studentMeta?.branchId ?? null;
    const canonicalStudentId = studentMeta?.canonicalId ?? String(dayRow.student_id ?? dayRow.id);
    const key = `${canonicalStudentId}|${date}`;
    const dayStatus = String(dayRow.status ?? "")
      .trim()
      .toLowerCase();
    const existing = attendanceMap.get(key);
    if (existing) {
      if (existing.status !== dayStatus) {
        existing.discrepancy = true;
      }
      if (!existing.branchId && branchId) {
        existing.branchId = branchId;
      }
    } else {
      attendanceMap.set(key, {
        key,
        branchId,
        date,
        status: dayStatus,
        discrepancy: false,
      });
    }
  }

  const todayAttByBranch = new Map<string, AttendanceCountsSummary>();
  const periodAttByBranch = new Map<string, AttendanceCountsSummary>();
  const scopedTodayAtt = createEmptyAttendanceSummary();
  const scopedPeriodAtt = createEmptyAttendanceSummary();
  const trendAttByDate = new Map<string, AttendanceCountsSummary>();

  for (const row of attendanceMap.values()) {
    if (!row.branchId || !accessibleBranchSet.has(row.branchId)) continue;

    const isToday = row.date === dateBounds.referenceDate;
    const inPeriod = isIsoDateInBounds(row.date, dateBounds);

    if (isToday) {
      const bToday = todayAttByBranch.get(row.branchId) ?? createEmptyAttendanceSummary();
      addAttendanceStatus(bToday, row.status);
      if (row.discrepancy) bToday.discrepancyCount += 1;
      todayAttByBranch.set(row.branchId, bToday);

      if (scopedBranchSet.has(row.branchId)) {
        addAttendanceStatus(scopedTodayAtt, row.status);
        if (row.discrepancy) scopedTodayAtt.discrepancyCount += 1;
      }
    }

    if (inPeriod) {
      const bPeriod = periodAttByBranch.get(row.branchId) ?? createEmptyAttendanceSummary();
      addAttendanceStatus(bPeriod, row.status);
      if (row.discrepancy) bPeriod.discrepancyCount += 1;
      periodAttByBranch.set(row.branchId, bPeriod);

      if (scopedBranchSet.has(row.branchId)) {
        addAttendanceStatus(scopedPeriodAtt, row.status);
        if (row.discrepancy) scopedPeriodAtt.discrepancyCount += 1;

        const dayTrend = trendAttByDate.get(row.date) ?? createEmptyAttendanceSummary();
        addAttendanceStatus(dayTrend, row.status);
        if (row.discrepancy) dayTrend.discrepancyCount += 1;
        trendAttByDate.set(row.date, dayTrend);
      }
    }
  }

  const attendanceTrend: AttendanceTrendPoint[] = [...trendAttByDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, raw]) => {
      const fin = finalizeAttendanceSummary(raw);
      return {
        date,
        present: fin.present,
        late: fin.late,
        absent: fin.absent,
        leave: fin.leave,
        totalMarked: fin.totalMarked,
        ratePct: fin.ratePct,
      };
    });

  /* ---------------- 3. Live Academic Benchmarks ---------------- */
  const assessments = Array.isArray(db.tables.assessments) ? db.tables.assessments : [];
  const assessmentMap = new Map(assessments.map((a) => [a.id, a]));
  const assessmentResults = Array.isArray(db.tables.assessment_results)
    ? db.tables.assessment_results
    : [];
  const reportCards = Array.isArray(db.tables.report_cards) ? db.tables.report_cards : [];
  const cceScholastic = Array.isArray(db.tables.cce_scholastic) ? db.tables.cce_scholastic : [];

  const evalScoresByBranch = new Map<string, number[]>();
  const evalSourcesByBranch = new Map<string, Set<string>>();
  let scopedAssessmentsCount = 0;
  let scopedReportCardsCount = 0;
  let scopedCceCount = 0;

  for (const a of assessments) {
    if (scopedBranchSet.has(a.branch_id) && isIsoDateInBounds(a.date, dateBounds)) {
      scopedAssessmentsCount += 1;
    }
  }

  for (const res of assessmentResults) {
    if (res.marks_obtained == null) continue;
    const asm = assessmentMap.get(res.assessment_id);
    if (!asm || asm.max_marks <= 0) continue;
    if (!accessibleBranchSet.has(asm.branch_id)) continue;
    if (!isIsoDateInBounds(asm.date, dateBounds)) continue;
    const pct = (res.marks_obtained / asm.max_marks) * 100;
    const arr = evalScoresByBranch.get(asm.branch_id) ?? [];
    arr.push(pct);
    evalScoresByBranch.set(asm.branch_id, arr);
    const srcs = evalSourcesByBranch.get(asm.branch_id) ?? new Set<string>();
    srcs.add("Assessments");
    evalSourcesByBranch.set(asm.branch_id, srcs);
  }

  for (const rc of reportCards) {
    const pct = typeof rc.percentage === "number" ? rc.percentage : null;
    if (pct == null || Number.isNaN(pct)) continue;
    const branchId = rc.student_id
      ? (studentLookup.get(String(rc.student_id))?.branchId ?? null)
      : null;
    if (!branchId || !accessibleBranchSet.has(branchId)) continue;
    const rcDate = extractIsoDate(rc.published_on ?? rc.created_at);
    if (!isIsoDateInBounds(rcDate, dateBounds)) continue;
    if (scopedBranchSet.has(branchId)) scopedReportCardsCount += 1;
    const arr = evalScoresByBranch.get(branchId) ?? [];
    arr.push(pct);
    evalScoresByBranch.set(branchId, arr);
    const srcs = evalSourcesByBranch.get(branchId) ?? new Set<string>();
    srcs.add("Report Cards");
    evalSourcesByBranch.set(branchId, srcs);
  }

  // Incorporate approved/published Schema v11 exam marks
  const v11Submissions = new Map((db.tables.exam_marks_submissions ?? []).map((s) => [s.id, s]));
  const v11Subjects = new Map((db.tables.exam_subjects ?? []).map((s) => [s.id, s]));
  const v11Exams = new Map((db.tables.examinations ?? []).map((e) => [e.id, e]));
  for (const mk of db.tables.exam_student_marks ?? []) {
    if (mk.status !== "present" || mk.marks_obtained == null) continue;
    const sub = v11Submissions.get(mk.submission_id);
    if (!sub || (sub.stage !== "approved" && sub.stage !== "published")) continue;
    const subj = v11Subjects.get(mk.exam_subject_id);
    const exam = v11Exams.get(mk.exam_id);
    if (!subj || !exam || exam.archived || subj.max_marks <= 0) continue;
    if (!accessibleBranchSet.has(mk.branch_id)) continue;
    if (!isIsoDateInBounds(exam.end_date, dateBounds)) continue;
    const pct = (mk.marks_obtained / subj.max_marks) * 100;
    const arr = evalScoresByBranch.get(mk.branch_id) ?? [];
    arr.push(pct);
    evalScoresByBranch.set(mk.branch_id, arr);
    const srcs = evalSourcesByBranch.get(mk.branch_id) ?? new Set<string>();
    srcs.add("Examinations");
    evalSourcesByBranch.set(mk.branch_id, srcs);
  }

  for (const cce of cceScholastic) {
    const branchId = cce.student_id
      ? (studentLookup.get(String(cce.student_id))?.branchId ?? null)
      : null;
    if (!branchId || !accessibleBranchSet.has(branchId)) continue;
    // Use CCE scholastic as fallback only if a branch has no assessment/report card samples yet,
    // or count scoped CCE records cleanly
    if (scopedBranchSet.has(branchId)) scopedCceCount += 1;
    const existingSamples = evalScoresByBranch.get(branchId);
    if (existingSamples && existingSamples.length > 0) continue;
    const parts = [cce.fa1, cce.fa2, cce.sa1, cce.fa3, cce.fa4, cce.sa2].filter(
      (v): v is number => typeof v === "number",
    );
    if (parts.length === 0) continue;
    const faVals = [cce.fa1, cce.fa2, cce.fa3, cce.fa4].filter(
      (v): v is number => typeof v === "number",
    );
    const saVals = [cce.sa1, cce.sa2].filter((v): v is number => typeof v === "number");
    const faPct = faVals.length
      ? (faVals.reduce((s, v) => s + v, 0) / (faVals.length * 20)) * 100
      : null;
    const saPct = saVals.length
      ? (saVals.reduce((s, v) => s + v, 0) / (saVals.length * 100)) * 100
      : null;
    const composite = faPct != null && saPct != null ? faPct * 0.4 + saPct * 0.6 : (saPct ?? faPct);
    if (composite != null) {
      const arr = evalScoresByBranch.get(branchId) ?? [];
      arr.push(composite);
      evalScoresByBranch.set(branchId, arr);
      const srcs = evalSourcesByBranch.get(branchId) ?? new Set<string>();
      srcs.add("CCE Scholastic");
      evalSourcesByBranch.set(branchId, srcs);
    }
  }

  /* ---------------- 4. Finance & Cafeteria (Strict Verified Revenue) ---------------- */
  const feeStructuresAll = Array.isArray(db.tables.fee_structures) ? db.tables.fee_structures : [];
  const feeTransactionsAll = Array.isArray(db.tables.fee_transactions)
    ? db.tables.fee_transactions
    : [];
  const cafeteriaPurchasesAll = Array.isArray(db.tables.cafeteria_booklet_purchases)
    ? db.tables.cafeteria_booklet_purchases
    : [];
  const cafeteriaIssuancesAll = Array.isArray(db.tables.cafeteria_booklet_issuances)
    ? db.tables.cafeteria_booklet_issuances
    : [];

  const feeStructuresScoped = feeStructuresAll.filter(
    (fs) => fs.active && scopedBranchSet.has(fs.branch_id),
  );
  const feeHeadsCountByBranch = new Map<string, number>();
  for (const fs of feeStructuresAll) {
    if (!fs.active || !accessibleBranchSet.has(fs.branch_id)) continue;
    feeHeadsCountByBranch.set(fs.branch_id, (feeHeadsCountByBranch.get(fs.branch_id) ?? 0) + 1);
  }

  const feeCollectedByBranch = new Map<string, number>();
  const feeTxCountByBranch = new Map<string, number>();
  const pendingFeeByBranch = new Map<string, number>();
  const pendingFeeCountByBranch = new Map<string, number>();
  const verifiedFeeTransactions: FeeTransaction[] = [];
  const pendingFeeTransactions: FeeTransaction[] = [];
  const feeByHeadMap = new Map<string, { amountInr: number; count: number }>();
  const feeByModeMap = new Map<string, { amountInr: number; count: number }>();
  const finTrendMap = new Map<string, { feeCollectedInr: number; cafeteriaRevenueInr: number }>();

  for (const tx of feeTransactionsAll) {
    if (!accessibleBranchSet.has(tx.branch_id)) continue;
    const isRejected = tx.verification_status === "rejected";
    const isReversed = tx.status === "reversed" || tx.verification_status === "reversed";
    const isVerifiedPayment =
      !isRejected &&
      !isReversed &&
      (tx.verification_status === "verified" || tx.verification_status === undefined) &&
      (tx.status === "paid" || tx.status === "partial") &&
      Boolean(extractIsoDate(tx.paid_on));

    if (isVerifiedPayment) {
      const paidDate = extractIsoDate(tx.paid_on)!;
      if (!isIsoDateInBounds(paidDate, dateBounds)) continue;
      feeCollectedByBranch.set(
        tx.branch_id,
        (feeCollectedByBranch.get(tx.branch_id) ?? 0) + tx.amount_inr,
      );
      feeTxCountByBranch.set(tx.branch_id, (feeTxCountByBranch.get(tx.branch_id) ?? 0) + 1);

      if (scopedBranchSet.has(tx.branch_id)) {
        verifiedFeeTransactions.push(tx);
        const head = feeByHeadMap.get(tx.head_name) ?? { amountInr: 0, count: 0 };
        head.amountInr += tx.amount_inr;
        head.count += 1;
        feeByHeadMap.set(tx.head_name, head);

        const mode = feeByModeMap.get(tx.mode) ?? { amountInr: 0, count: 0 };
        mode.amountInr += tx.amount_inr;
        mode.count += 1;
        feeByModeMap.set(tx.mode, mode);

        const day = finTrendMap.get(paidDate) ?? { feeCollectedInr: 0, cafeteriaRevenueInr: 0 };
        day.feeCollectedInr += tx.amount_inr;
        finTrendMap.set(paidDate, day);
      }
    } else if (
      !isRejected &&
      !isReversed &&
      (tx.status === "pending" || tx.verification_status === "pending_verification")
    ) {
      // Pending transactions without a paid_on date are backlog unless explicitly timestamped out of bounds
      const rawPendingDate = extractIsoDate((tx as unknown as { created_at?: string }).created_at);
      if (rawPendingDate && !isIsoDateInBounds(rawPendingDate, dateBounds)) continue;
      pendingFeeByBranch.set(
        tx.branch_id,
        (pendingFeeByBranch.get(tx.branch_id) ?? 0) + tx.amount_inr,
      );
      pendingFeeCountByBranch.set(
        tx.branch_id,
        (pendingFeeCountByBranch.get(tx.branch_id) ?? 0) + 1,
      );
      if (scopedBranchSet.has(tx.branch_id)) {
        pendingFeeTransactions.push(tx);
      }
    }
  }

  const cafRevByBranch = new Map<string, number>();
  const cafOrdersByBranch = new Map<string, number>();
  const cafAwaitingCountByBranch = new Map<string, number>();
  const cafAwaitingInrByBranch = new Map<string, number>();
  const verifiedCafeteriaPurchases: CafeteriaBookletPurchaseRequest[] = [];
  let verifiedCafeteriaBookletsCount = 0;
  let verifiedBreakfastInr = 0;
  let verifiedLunchInr = 0;
  let cafeteriaAwaitingVerificationCount = 0;
  let cafeteriaAwaitingVerificationInr = 0;
  let cafeteriaRejectedOrCancelledCount = 0;
  let cafeteriaRejectedOrCancelledInr = 0;

  for (const p of cafeteriaPurchasesAll) {
    if (!accessibleBranchSet.has(p.branch_id)) continue;

    const isVerified =
      p.payment_status === "verified" &&
      p.overall_status !== "Cancelled" &&
      p.overall_status !== "Payment Rejected";

    const isRejectedOrCancelled =
      p.payment_status === "rejected" ||
      p.overall_status === "Payment Rejected" ||
      p.overall_status === "Cancelled";

    if (isVerified) {
      const effectiveDate = extractIsoDate(
        p.verified_at ?? p.payment_reported_at ?? p.submitted_at ?? p.created_at,
      );
      if (!isIsoDateInBounds(effectiveDate, dateBounds)) continue;

      cafRevByBranch.set(p.branch_id, (cafRevByBranch.get(p.branch_id) ?? 0) + p.total_amount_inr);
      cafOrdersByBranch.set(p.branch_id, (cafOrdersByBranch.get(p.branch_id) ?? 0) + 1);

      if (scopedBranchSet.has(p.branch_id)) {
        verifiedCafeteriaPurchases.push(p);
        verifiedCafeteriaBookletsCount += p.total_booklets;
        verifiedBreakfastInr += p.breakfast_amount_inr;
        verifiedLunchInr += p.lunch_amount_inr;
        if (effectiveDate) {
          const day = finTrendMap.get(effectiveDate) ?? {
            feeCollectedInr: 0,
            cafeteriaRevenueInr: 0,
          };
          day.cafeteriaRevenueInr += p.total_amount_inr;
          finTrendMap.set(effectiveDate, day);
        }
      }
    } else if (isRejectedOrCancelled) {
      const rejDate = extractIsoDate(p.updated_at ?? p.submitted_at ?? p.created_at);
      if (!isIsoDateInBounds(rejDate, dateBounds)) continue;
      if (scopedBranchSet.has(p.branch_id)) {
        cafeteriaRejectedOrCancelledCount += 1;
        cafeteriaRejectedOrCancelledInr += p.total_amount_inr;
      }
    } else if (p.payment_status === "awaiting_verification") {
      const subDate = extractIsoDate(p.submitted_at ?? p.created_at);
      if (!isIsoDateInBounds(subDate, dateBounds)) continue;
      cafAwaitingCountByBranch.set(
        p.branch_id,
        (cafAwaitingCountByBranch.get(p.branch_id) ?? 0) + 1,
      );
      cafAwaitingInrByBranch.set(
        p.branch_id,
        (cafAwaitingInrByBranch.get(p.branch_id) ?? 0) + p.total_amount_inr,
      );
      if (scopedBranchSet.has(p.branch_id)) {
        cafeteriaAwaitingVerificationCount += 1;
        cafeteriaAwaitingVerificationInr += p.total_amount_inr;
      }
    }
  }

  let cafeteriaIssuancesCount = 0;
  let cafeteriaBookletsIssuedQty = 0;
  for (const iss of cafeteriaIssuancesAll) {
    if (!scopedBranchSet.has(iss.branch_id)) continue;
    if (!isIsoDateInBounds(iss.issued_at, dateBounds)) continue;
    cafeteriaIssuancesCount += 1;
    cafeteriaBookletsIssuedQty += iss.quantity_issued;
  }

  const financialTrend: FinancialTrendPoint[] = [...finTrendMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, val]) => ({
      date,
      feeCollectedInr: val.feeCollectedInr,
      cafeteriaRevenueInr: val.cafeteriaRevenueInr,
      totalRevenueInr: val.feeCollectedInr + val.cafeteriaRevenueInr,
    }));

  /* ---------------- 5. Deduplicated Workforce & HR ---------------- */
  const hrEmployees = Array.isArray(db.tables.hr_employees) ? db.tables.hr_employees : [];
  const staffMembers = Array.isArray(db.tables.staff_members) ? db.tables.staff_members : [];
  const departments = Array.isArray(db.tables.departments) ? db.tables.departments : [];
  const designations = Array.isArray(db.tables.designations) ? db.tables.designations : [];

  const unifiedEmployees: WorkforceMemberSummary[] = [];
  const byUserId = new Map<string, WorkforceMemberSummary>();
  const byEmpNo = new Map<string, WorkforceMemberSummary>();
  const byEmail = new Map<string, WorkforceMemberSummary>();
  const byBranchName = new Map<string, WorkforceMemberSummary>();
  const byHrId = new Map<string, WorkforceMemberSummary>();
  const byStaffId = new Map<string, WorkforceMemberSummary>();

  const registerKeys = (member: WorkforceMemberSummary) => {
    if (member.userId) byUserId.set(member.userId, member);
    if (member.employeeNo) byEmpNo.set(member.employeeNo.trim().toUpperCase(), member);
    if (member.email) byEmail.set(member.email.trim().toLowerCase(), member);
    if (member.fullName) {
      byBranchName.set(`${member.branchId}|${member.fullName.trim().toLowerCase()}`, member);
    }
    if (member.hrEmployeeId) byHrId.set(member.hrEmployeeId, member);
    if (member.staffMemberId) byStaffId.set(member.staffMemberId, member);
  };

  for (const emp of hrEmployees) {
    if (!accessibleBranchSet.has(emp.branch_id)) continue;
    const member: WorkforceMemberSummary = {
      id: emp.id,
      branchId: emp.branch_id,
      departmentId: emp.department_id ?? null,
      designationId: emp.designation_id ?? null,
      userId: emp.user_id ?? null,
      employeeNo: emp.employee_no ?? null,
      fullName: emp.full_name,
      email: emp.email,
      status: emp.status,
      employmentType: emp.employment_type,
      source: "hr_employee",
      hrEmployeeId: emp.id,
      staffMemberId: null,
      subject: emp.subject_specialization ?? null,
    };
    unifiedEmployees.push(member);
    registerKeys(member);
  }

  for (const sm of staffMembers) {
    if (!accessibleBranchSet.has(sm.campus_id)) continue;
    const empNoKey = sm.employee_no ? sm.employee_no.trim().toUpperCase() : null;
    const emailKey = sm.email ? sm.email.trim().toLowerCase() : null;
    const nameKey = `${sm.campus_id}|${sm.full_name.trim().toLowerCase()}`;

    const nameCandidate = byBranchName.get(nameKey);
    const hasConflictingEmpNo = Boolean(
      nameCandidate?.employeeNo &&
      empNoKey &&
      nameCandidate.employeeNo.trim().toUpperCase() !== empNoKey,
    );
    const hasConflictingEmail = Boolean(
      nameCandidate?.email && emailKey && nameCandidate.email.trim().toLowerCase() !== emailKey,
    );
    const safeNameMatch =
      nameCandidate && !hasConflictingEmpNo && !hasConflictingEmail ? nameCandidate : undefined;

    const matched =
      (sm.user_id ? byUserId.get(sm.user_id) : undefined) ??
      (empNoKey ? byEmpNo.get(empNoKey) : undefined) ??
      (emailKey ? byEmail.get(emailKey) : undefined) ??
      safeNameMatch;

    if (matched) {
      matched.staffMemberId = sm.id;
      if (matched.source === "hr_employee") {
        matched.source = "both";
      }
      if (!matched.departmentId && sm.department_id) matched.departmentId = sm.department_id;
      if (!matched.designationId && sm.designation_id) matched.designationId = sm.designation_id;
      if (!matched.subject && sm.subject) matched.subject = sm.subject;
      if (!matched.userId && sm.user_id) matched.userId = sm.user_id;
      byStaffId.set(sm.id, matched);
      if (matched.userId) byUserId.set(matched.userId, matched);
    } else {
      const member: WorkforceMemberSummary = {
        id: sm.id,
        branchId: sm.campus_id,
        departmentId: sm.department_id ?? null,
        designationId: sm.designation_id ?? null,
        userId: sm.user_id ?? null,
        employeeNo: sm.employee_no ?? null,
        fullName: sm.full_name,
        email: sm.email,
        status: sm.status ?? "active",
        employmentType: "Staff Directory",
        source: "staff_directory",
        hrEmployeeId: null,
        staffMemberId: sm.id,
        subject: sm.subject ?? null,
      };
      unifiedEmployees.push(member);
      registerKeys(member);
    }
  }

  const staffCountByBranch = new Map<string, number>();
  const activeStaffCountByBranch = new Map<string, number>();
  for (const m of unifiedEmployees) {
    staffCountByBranch.set(m.branchId, (staffCountByBranch.get(m.branchId) ?? 0) + 1);
    if (m.status === "active") {
      activeStaffCountByBranch.set(m.branchId, (activeStaffCountByBranch.get(m.branchId) ?? 0) + 1);
    }
  }

  const scopedEmployees = unifiedEmployees.filter((m) => scopedBranchSet.has(m.branchId));
  const scopedDepartments = departments.filter(
    (d) => d.branch_id === null || scopedBranchSet.has(d.branch_id),
  );

  // Teacher attendance & regularizations
  const staffRawMap = new Map<string, StaffMemberRow>(staffMembers.map((s) => [s.id, s]));
  const teacherAttendanceRows = Array.isArray(db.tables.teacher_attendance)
    ? db.tables.teacher_attendance
    : [];
  const regularizationRows = Array.isArray(db.tables.regularization_requests)
    ? db.tables.regularization_requests
    : [];

  let taPresent = 0;
  let taLate = 0;
  let taHalfDay = 0;
  let taEarly = 0;
  let taTotal = 0;
  let taHoursSum = 0;
  let taHoursCount = 0;
  const recentTeacherLogs: CeoConsolidatedData["teacherAttendanceSummary"]["recentLogs"] = [];

  for (const ta of teacherAttendanceRows) {
    const staffId = String(ta.staff_id ?? "");
    const member = byStaffId.get(staffId) ?? byHrId.get(staffId) ?? byUserId.get(staffId);
    const rawStaff = staffRawMap.get(staffId);
    const branchId = member?.branchId ?? rawStaff?.campus_id ?? null;
    if (!branchId || !scopedBranchSet.has(branchId)) continue;
    const date = extractIsoDate(ta.date);
    if (!isIsoDateInBounds(date, dateBounds)) continue;

    taTotal += 1;
    const st = String(ta.status ?? "").toLowerCase();
    if (st === "present") taPresent += 1;
    else if (st === "late") taLate += 1;
    else if (st === "half_day") taHalfDay += 1;
    else if (st === "early_departure") taEarly += 1;

    if (typeof ta.working_hours === "number" && !Number.isNaN(ta.working_hours)) {
      taHoursSum += ta.working_hours;
      taHoursCount += 1;
    }

    recentTeacherLogs.push({
      id: String(ta.id ?? `${staffId}-${date ?? ""}`),
      staffId,
      staffName: member?.fullName ?? rawStaff?.full_name ?? staffId,
      branchId,
      date: date ?? "",
      punchIn: typeof ta.punch_in === "string" ? ta.punch_in : null,
      punchOut: typeof ta.punch_out === "string" ? ta.punch_out : null,
      workingHours: typeof ta.working_hours === "number" ? ta.working_hours : null,
      status: st || "present",
    });
  }
  recentTeacherLogs.sort((a, b) => b.date.localeCompare(a.date));

  let regTotal = 0;
  let regPending = 0;
  let regApproved = 0;
  let regDeclined = 0;
  for (const reg of regularizationRows) {
    const staffId = String(reg.staff_id ?? "");
    const member = byStaffId.get(staffId) ?? byHrId.get(staffId) ?? byUserId.get(staffId);
    const rawStaff = staffRawMap.get(staffId);
    const branchId = member?.branchId ?? rawStaff?.campus_id ?? null;
    if (!branchId || !scopedBranchSet.has(branchId)) continue;
    if (!isIsoDateInBounds(reg.date ?? reg.created_at, dateBounds)) continue;
    regTotal += 1;
    const st = String(reg.status ?? "").toLowerCase();
    if (st === "pending") regPending += 1;
    else if (st === "approved") regApproved += 1;
    else if (st === "declined") regDeclined += 1;
  }

  // HR Leave Requests
  const allLeaveRequests = Array.isArray(db.tables.hr_leave_requests)
    ? db.tables.hr_leave_requests
    : [];
  const scopedLeaves = allLeaveRequests.filter(
    (l) =>
      scopedBranchSet.has(l.branch_id) &&
      isRangeOverlappingBounds(l.from_date, l.to_date, dateBounds),
  );
  const leaveByTypeMap = new Map<string, { count: number; days: number }>();
  let leavePendingCount = 0;
  let leaveApprovedCount = 0;
  let leaveDeclinedCount = 0;
  let leaveTotalDays = 0;
  for (const l of scopedLeaves) {
    if (l.status === "pending") leavePendingCount += 1;
    else if (l.status === "approved") leaveApprovedCount += 1;
    else if (l.status === "declined") leaveDeclinedCount += 1;
    leaveTotalDays += l.days ?? 0;
    const entry = leaveByTypeMap.get(l.leave_type) ?? { count: 0, days: 0 };
    entry.count += 1;
    entry.days += l.days ?? 0;
    leaveByTypeMap.set(l.leave_type, entry);
  }
  const leavePending = scopedLeaves.filter((l) => l.status === "pending");

  // Recruitment
  const allOpenings = Array.isArray(db.tables.recruitment_openings)
    ? db.tables.recruitment_openings
    : [];
  const allCandidates = Array.isArray(db.tables.recruitment_candidates)
    ? db.tables.recruitment_candidates
    : [];
  const scopedOpenings = allOpenings.filter((o) => scopedBranchSet.has(o.branch_id));
  const openRoles = scopedOpenings.filter((o) => o.status !== "closed");
  const scopedCandidates = allCandidates.filter((c) => scopedBranchSet.has(c.branch_id));
  const stageCounts = new Map<string, number>();
  for (const c of scopedCandidates) {
    stageCounts.set(c.stage, (stageCounts.get(c.stage) ?? 0) + 1);
  }

  /* ---------------- 6. Operations, Events & Security ---------------- */
  const allAlerts = Array.isArray(db.tables.operational_alerts) ? db.tables.operational_alerts : [];
  const allTasks = Array.isArray(db.tables.executive_tasks) ? db.tables.executive_tasks : [];
  const allInstitutionalEvents = Array.isArray(db.tables.institutional_events)
    ? db.tables.institutional_events
    : [];
  const allCalendarEvents = Array.isArray(db.tables.calendar_events)
    ? db.tables.calendar_events
    : [];
  const allSecurityIncidents = Array.isArray(db.tables.security_incidents)
    ? db.tables.security_incidents
    : [];
  const allVisitorLogs = Array.isArray(db.tables.visitor_logs) ? db.tables.visitor_logs : [];
  const allGateBusLogs = Array.isArray(db.tables.gate_bus_logs) ? db.tables.gate_bus_logs : [];

  const scopedAlerts = allAlerts.filter(
    (a) => scopedBranchSet.has(a.branch_id) && isIsoDateInBounds(a.detected_at, dateBounds),
  );
  const openAlertsByBranch = new Map<string, number>();
  const criticalAlertsByBranch = new Map<string, number>();
  for (const a of allAlerts) {
    if (!accessibleBranchSet.has(a.branch_id)) continue;
    if (!isIsoDateInBounds(a.detected_at, dateBounds)) continue;
    if (!a.acknowledged) {
      openAlertsByBranch.set(a.branch_id, (openAlertsByBranch.get(a.branch_id) ?? 0) + 1);
      if (a.severity === "critical") {
        criticalAlertsByBranch.set(a.branch_id, (criticalAlertsByBranch.get(a.branch_id) ?? 0) + 1);
      }
    }
  }

  const scopedTasks = allTasks.filter(
    (t) =>
      (t.branch_id === null && requestedBranchId === "all") ||
      (t.branch_id !== null && scopedBranchSet.has(t.branch_id)) ||
      (t.branch_id === null && requestedBranchId !== "all"),
  );
  const openTasksByBranch = new Map<string, number>();
  for (const t of allTasks) {
    if (!t.branch_id || !accessibleBranchSet.has(t.branch_id)) continue;
    if (t.status === "pending" || t.status === "in_progress") {
      openTasksByBranch.set(t.branch_id, (openTasksByBranch.get(t.branch_id) ?? 0) + 1);
    }
  }

  const combinedEvents: CeoUnifiedEvent[] = [
    ...allInstitutionalEvents
      .filter((ev) => ev.branch_id === null || scopedBranchSet.has(ev.branch_id))
      .map((ev) => ({
        id: `inst-${ev.id}`,
        source: "institutional" as const,
        branchId: ev.branch_id,
        title: ev.title,
        date: ev.date,
        endDate: ev.date,
        category: ev.category,
        lead: ev.lead,
        status: ev.status,
      })),
    ...allCalendarEvents
      .filter((ev) => ev.branch_id === null || scopedBranchSet.has(ev.branch_id))
      .map((ev) => ({
        id: `cal-${ev.id}`,
        source: "calendar" as const,
        branchId: ev.branch_id,
        title: ev.title,
        date: ev.start_date,
        endDate: ev.end_date,
        category: ev.event_type,
        lead: ev.organizer,
        status: ev.is_ptm ? "PTM" : "scheduled",
        location: ev.location,
      })),
  ]
    .filter((ev) =>
      dateBounds.preset === "custom"
        ? isRangeOverlappingBounds(ev.date, ev.endDate, dateBounds)
        : true,
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const scopedIncidents = allSecurityIncidents.filter(
    (inc) => scopedBranchSet.has(inc.branch_id) && isIsoDateInBounds(inc.created_at, dateBounds),
  );
  const openIncidentsByBranch = new Map<string, number>();
  for (const inc of allSecurityIncidents) {
    if (!accessibleBranchSet.has(inc.branch_id)) continue;
    if (!isIsoDateInBounds(inc.created_at, dateBounds)) continue;
    if (inc.status === "open") {
      openIncidentsByBranch.set(inc.branch_id, (openIncidentsByBranch.get(inc.branch_id) ?? 0) + 1);
    }
  }

  const scopedVisitors = allVisitorLogs.filter(
    (v) => scopedBranchSet.has(v.branch_id) && isIsoDateInBounds(v.date, dateBounds),
  );
  const scopedGateBusLogs = allGateBusLogs.filter(
    (g) => scopedBranchSet.has(g.branch_id) && isIsoDateInBounds(g.date, dateBounds),
  );
  const busLogsCountByBranch = new Map<string, number>();
  for (const g of allGateBusLogs) {
    if (!accessibleBranchSet.has(g.branch_id)) continue;
    if (!isIsoDateInBounds(g.date, dateBounds)) continue;
    busLogsCountByBranch.set(g.branch_id, (busLogsCountByBranch.get(g.branch_id) ?? 0) + 1);
  }

  const ledgerSnapshot = computeFinanceAnalyticsSnapshot({
    branchScope: scopedBranches.map((b) => b.id),
    dateFrom: dateBounds.startDate,
    dateTo: dateBounds.endDate,
  });
  const ledgerByBranchMap = new Map(ledgerSnapshot.byBranch.map((b) => [b.branchId, b]));
  const payrollSnapshot = computeFinalizedPayrollSnapshot({
    branchScope: scopedBranches.map((b) => b.id),
  });

  // HR Category, Compliance & Exit Summaries
  const scopedHrEmployees = hrEmployees.filter((e) => scopedBranchSet.has(e.branch_id));
  const scopedHrEmpIds = new Set(scopedHrEmployees.map((e) => e.id));
  const categoryMap = new Map<string, number>();
  for (const e of scopedHrEmployees) {
    const cat = e.category ?? "Teaching";
    categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + 1);
  }
  const todayIso = dateBounds.referenceDate;
  const expiringCutoffIso = shiftIsoDate(todayIso, 45);
  const scopedTrainingPrograms = new Map(
    (db.tables.hr_training_programs ?? []).map((p) => [p.id, p]),
  );
  const scopedTrainingRecords = (db.tables.hr_training_records ?? []).filter((r) =>
    scopedHrEmpIds.has(r.employee_id),
  );
  const mandatoryRecords = scopedTrainingRecords.filter((r) =>
    Boolean(scopedTrainingPrograms.get(r.program_id)?.mandatory),
  );
  const mandatoryDoneCount = mandatoryRecords.filter((r) => r.status === "completed").length;
  const overdueTrainingCount = scopedTrainingRecords.filter((r) => {
    const prog = scopedTrainingPrograms.get(r.program_id);
    return (
      r.status === "overdue" ||
      (r.status !== "completed" &&
        Boolean(prog?.mandatory && prog?.due_date && prog.due_date < todayIso))
    );
  }).length;
  const scopedEmpDocs = (db.tables.hr_employee_documents ?? []).filter((d) =>
    scopedHrEmpIds.has(d.employee_id),
  );
  const expiredDocumentsCount = scopedEmpDocs.filter((d) =>
    Boolean(d.expiry_date && d.expiry_date < todayIso),
  ).length;
  const expiringDocumentsCount = scopedEmpDocs.filter((d) =>
    Boolean(d.expiry_date && d.expiry_date >= todayIso && d.expiry_date <= expiringCutoffIso),
  ).length;
  const openExitCasesCount = (db.tables.hr_exit_cases ?? []).filter(
    (x) => scopedBranchSet.has(x.branch_id) && x.status !== "completed" && x.status !== "cancelled",
  ).length;

  /* ---------------- 7. Branch Scorecards & Consolidated KPIs ---------------- */
  const buildScorecard = (branch: Branch): CeoBranchScorecard => {
    const activeStudentsCount = activeStudentsByBranch.get(branch.id) ?? 0;
    const sanctionedCapacity = branch.capacity;
    const occupancyPct =
      sanctionedCapacity > 0 ? round1((activeStudentsCount / sanctionedCapacity) * 100) : null;
    const classesCount = classesCountByBranch.get(branch.id) ?? 0;

    const todayAttendance = finalizeAttendanceSummary(
      todayAttByBranch.get(branch.id) ?? createEmptyAttendanceSummary(),
    );
    const periodAttendance = finalizeAttendanceSummary(
      periodAttByBranch.get(branch.id) ?? createEmptyAttendanceSummary(),
    );

    const evalSamples = evalScoresByBranch.get(branch.id) ?? [];
    const academicScorePct =
      evalSamples.length > 0
        ? round1(evalSamples.reduce((s, v) => s + v, 0) / evalSamples.length)
        : null;
    const academicSources = evalSourcesByBranch.get(branch.id);
    const academicSourceLabel =
      academicSources && academicSources.size > 0 ? [...academicSources].join(" + ") : "No records";

    const recordedFeeCollectedInr = feeCollectedByBranch.get(branch.id) ?? 0;
    const recordedFeeTransactionsCount = feeTxCountByBranch.get(branch.id) ?? 0;
    const pendingFeeRequestsInr = pendingFeeByBranch.get(branch.id) ?? 0;
    const pendingFeeRequestsCount = pendingFeeCountByBranch.get(branch.id) ?? 0;
    const verifiedCafeteriaRevenueInr = cafRevByBranch.get(branch.id) ?? 0;
    const verifiedCafeteriaOrdersCount = cafOrdersByBranch.get(branch.id) ?? 0;
    const cafeteriaAwaitingVerificationCount = cafAwaitingCountByBranch.get(branch.id) ?? 0;
    const cafeteriaAwaitingVerificationInr = cafAwaitingInrByBranch.get(branch.id) ?? 0;
    const branchLedger = ledgerByBranchMap.get(branch.id);

    const uniqueStaffCount = staffCountByBranch.get(branch.id) ?? 0;
    const activeUniqueStaffCount = activeStaffCountByBranch.get(branch.id) ?? 0;
    const studentToStaffRatio =
      uniqueStaffCount > 0 ? round1(activeStudentsCount / uniqueStaffCount) : null;

    return {
      branch,
      shortName: branch.name.replace("Chrysalis High · ", ""),
      activeStudentsCount,
      sanctionedCapacity,
      occupancyPct,
      classesCount,
      todayAttendance,
      periodAttendance,
      academicScorePct,
      academicEvaluationCount: evalSamples.length,
      academicSourceLabel,
      recordedFeeCollectedInr,
      recordedFeeTransactionsCount,
      pendingFeeRequestsInr,
      pendingFeeRequestsCount,
      verifiedCafeteriaRevenueInr,
      verifiedCafeteriaOrdersCount,
      cafeteriaAwaitingVerificationCount,
      cafeteriaAwaitingVerificationInr,
      totalRecordedRevenueInr: recordedFeeCollectedInr + verifiedCafeteriaRevenueInr,
      configuredFeeHeadsCount: feeHeadsCountByBranch.get(branch.id) ?? 0,
      assignedFeesInr: branchLedger?.assignedInr ?? 0,
      outstandingBalanceInr: branchLedger?.outstandingInr ?? 0,
      overdueBalanceInr: branchLedger?.overdueInr ?? 0,
      concessionsInr: branchLedger?.concessionsInr ?? 0,
      refundedInr: branchLedger?.refundedInr ?? 0,
      collectionRatePct: branchLedger?.collectionRatePct ?? null,
      uniqueStaffCount,
      activeUniqueStaffCount,
      sanctionedStaffTarget: branch.staff_target,
      studentToStaffRatio,
      openAlertsCount: openAlertsByBranch.get(branch.id) ?? 0,
      criticalAlertsCount: criticalAlertsByBranch.get(branch.id) ?? 0,
      openTasksCount: openTasksByBranch.get(branch.id) ?? 0,
      openSecurityIncidentsCount: openIncidentsByBranch.get(branch.id) ?? 0,
      gateBusLogsCount: busLogsCountByBranch.get(branch.id) ?? 0,
    };
  };

  const orderedBranches = [...accessibleBranches].sort(
    (a, b) =>
      (activeStudentsByBranch.get(b.id) ?? 0) - (activeStudentsByBranch.get(a.id) ?? 0) ||
      a.name.localeCompare(b.name),
  );
  const allScorecards = orderedBranches.map(buildScorecard);
  const branchScorecards =
    requestedBranchId !== "all"
      ? allScorecards.filter((sc) => sc.branch.id === requestedBranchId)
      : allScorecards;

  const totalActiveStudents = branchScorecards.reduce((s, sc) => s + sc.activeStudentsCount, 0);
  const totalSanctionedCapacity = branchScorecards.reduce((s, sc) => s + sc.sanctionedCapacity, 0);
  const totalClasses = branchScorecards.reduce((s, sc) => s + sc.classesCount, 0);
  const totalSanctionedStaffTarget = branchScorecards.reduce(
    (s, sc) => s + sc.sanctionedStaffTarget,
    0,
  );

  const finalizedTodayAtt = finalizeAttendanceSummary(scopedTodayAtt);
  const finalizedPeriodAtt = finalizeAttendanceSummary(scopedPeriodAtt);

  const scopedEvalSamples: number[] = [];
  for (const sc of branchScorecards) {
    const arr = evalScoresByBranch.get(sc.branch.id);
    if (arr) scopedEvalSamples.push(...arr);
  }
  const avgAcademicScorePct =
    scopedEvalSamples.length > 0
      ? round1(scopedEvalSamples.reduce((s, v) => s + v, 0) / scopedEvalSamples.length)
      : null;

  const recordedFeeCollectedInr = branchScorecards.reduce(
    (s, sc) => s + sc.recordedFeeCollectedInr,
    0,
  );
  const recordedFeeTransactionsCount = branchScorecards.reduce(
    (s, sc) => s + sc.recordedFeeTransactionsCount,
    0,
  );
  const pendingFeeRequestsInr = branchScorecards.reduce((s, sc) => s + sc.pendingFeeRequestsInr, 0);
  const pendingFeeRequestsCount = branchScorecards.reduce(
    (s, sc) => s + sc.pendingFeeRequestsCount,
    0,
  );
  const verifiedCafeteriaRevenueInr = branchScorecards.reduce(
    (s, sc) => s + sc.verifiedCafeteriaRevenueInr,
    0,
  );
  const verifiedCafeteriaOrdersCount = branchScorecards.reduce(
    (s, sc) => s + sc.verifiedCafeteriaOrdersCount,
    0,
  );
  const totalRecordedRevenueInr = recordedFeeCollectedInr + verifiedCafeteriaRevenueInr;

  const activeUniqueStaff = scopedEmployees.filter((m) => m.status === "active").length;
  const pendingTasksCount = scopedTasks.filter(
    (t) => t.status === "pending" || t.status === "in_progress",
  ).length;
  const openAlertsCount = scopedAlerts.filter((a) => !a.acknowledged).length;
  const criticalAlertsCount = scopedAlerts.filter(
    (a) => !a.acknowledged && a.severity === "critical",
  ).length;
  const openSecurityIncidentsCount = scopedIncidents.filter((i) => i.status === "open").length;

  return {
    organisation: db.organisation,
    dateBounds,
    selectedBranchId: requestedBranchId,
    branches: orderedBranches,
    scopedBranches,
    branchScorecards,
    departments: scopedDepartments,
    designations,
    employees: scopedEmployees,
    workforceBreakdown: {
      totalUnique: scopedEmployees.length,
      activeUnique: activeUniqueStaff,
      onLeaveCount: scopedEmployees.filter((e) => e.status === "on_leave").length,
      noticePeriodCount: scopedEmployees.filter((e) => e.status === "notice_period").length,
      inactiveCount: scopedEmployees.filter((e) => e.status === "inactive").length,
      hrOnlyCount: scopedEmployees.filter((e) => e.source === "hr_employee").length,
      staffDirectoryOnlyCount: scopedEmployees.filter((e) => e.source === "staff_directory").length,
      mergedOverlapCount: scopedEmployees.filter((e) => e.source === "both").length,
      byDepartment: scopedDepartments.map((d) => {
        const count = scopedEmployees.filter((e) => e.departmentId === d.id).length;
        const utilizationPct =
          d.budget_headcount > 0 ? Math.min(100, round1((count / d.budget_headcount) * 100)) : null;
        return {
          departmentId: d.id,
          name: d.name,
          category: d.category,
          count,
          budgetHeadcount: d.budget_headcount,
          utilizationPct,
        };
      }),
      byCategory: [...categoryMap.entries()].map(([category, count]) => ({ category, count })),
      complianceSummary: {
        mandatoryTrainingCompletionPct:
          mandatoryRecords.length > 0
            ? round1((mandatoryDoneCount / mandatoryRecords.length) * 100)
            : null,
        overdueTrainingCount,
        expiredDocumentsCount,
        expiringDocumentsCount,
        openExitCasesCount,
        noticePeriodCount: scopedEmployees.filter((e) => e.status === "notice_period").length,
      },
    },
    teacherAttendanceSummary: {
      totalPunches: taTotal,
      presentCount: taPresent,
      lateCount: taLate,
      halfDayCount: taHalfDay,
      earlyDepartureCount: taEarly,
      onTimeRatePct: taTotal > 0 ? round1((taPresent / taTotal) * 100) : null,
      avgWorkingHours: taHoursCount > 0 ? round1(taHoursSum / taHoursCount) : null,
      regularizationsTotal: regTotal,
      regularizationsPending: regPending,
      regularizationsApproved: regApproved,
      regularizationsDeclined: regDeclined,
      recentLogs: recentTeacherLogs.slice(0, 12),
    },
    leaveSummary: {
      total: scopedLeaves.length,
      pending: leavePendingCount,
      approved: leaveApprovedCount,
      declined: leaveDeclinedCount,
      totalDays: leaveTotalDays,
      byType: [...leaveByTypeMap.entries()].map(([leaveType, val]) => ({
        leaveType,
        count: val.count,
        days: val.days,
      })),
      requests: scopedLeaves,
    },
    leavePending,
    recruitmentSummary: {
      openRequisitionsCount: openRoles.length,
      closedRequisitionsCount: scopedOpenings.filter((o) => o.status === "closed").length,
      openPositionsCount: openRoles.reduce((s, r) => s + r.positions, 0),
      totalCandidates: scopedCandidates.length,
      byStage: [...stageCounts.entries()].map(([stage, count]) => ({ stage, count })),
      openings: scopedOpenings,
      candidates: scopedCandidates,
    },
    openRoles,
    attendance: {
      today: finalizedTodayAtt,
      period: finalizedPeriodAtt,
      trend: attendanceTrend,
      reconciliationNote:
        "Reconciled across teacher class registers (attendance_records) and daily student logs (attendance_days) without double-counting.",
    },
    academics: {
      avgScorePct: avgAcademicScorePct,
      evaluationCount: scopedEvalSamples.length,
      assessmentsCount: scopedAssessmentsCount,
      reportCardsCount: scopedReportCardsCount,
      cceRecordsCount: scopedCceCount,
    },
    academicExamAnalytics: computeCeoAcademicExamAnalytics(
      {
        selectedBranchId: requestedBranchId,
      },
      actor,
    ),
    parentCommunicationAnalytics: computeCeoParentCommunicationAnalytics(
      {
        selectedBranchId: requestedBranchId,
      },
      actor,
    ),
    finance: {
      recordedFeeCollectedInr,
      recordedFeeTransactionsCount,
      pendingFeeRequestsInr,
      pendingFeeRequestsCount,
      verifiedCafeteriaRevenueInr,
      verifiedCafeteriaOrdersCount,
      verifiedCafeteriaBookletsCount,
      verifiedBreakfastInr,
      verifiedLunchInr,
      cafeteriaAwaitingVerificationCount,
      cafeteriaAwaitingVerificationInr,
      cafeteriaRejectedOrCancelledCount,
      cafeteriaRejectedOrCancelledInr,
      cafeteriaIssuancesCount,
      cafeteriaBookletsIssuedQty,
      totalRecordedRevenueInr,
      configuredFeeHeadsCount: feeStructuresScoped.length,
      feeByHead: [...feeByHeadMap.entries()].map(([headName, val]) => ({
        headName,
        amountInr: val.amountInr,
        count: val.count,
      })),
      feeByMode: [...feeByModeMap.entries()].map(([mode, val]) => ({
        mode,
        amountInr: val.amountInr,
        count: val.count,
      })),
      feeStructures: feeStructuresScoped,
      verifiedFeeTransactions,
      pendingFeeTransactions,
      verifiedCafeteriaPurchases,
      trend: financialTrend,
      ledgerSummary: {
        hasLiveStudentLedger: ledgerSnapshot.assignedAccountsCount > 0,
        totalAssignedInr: ledgerSnapshot.totalAssignedInr,
        approvedConcessionsInr: ledgerSnapshot.approvedConcessionsInr,
        netCollectibleInr: ledgerSnapshot.netCollectibleInr,
        refundedInr: ledgerSnapshot.refundedInr,
        reversedInr: ledgerSnapshot.reversedInr,
        outstandingBalanceInr: ledgerSnapshot.outstandingBalanceInr,
        overdueBalanceInr: ledgerSnapshot.overdueBalanceInr,
        assignedAccountsCount: ledgerSnapshot.assignedAccountsCount,
        overdueAccountsCount: ledgerSnapshot.overdueAccountsCount,
        unreconciledCount: ledgerSnapshot.unreconciledCount,
        discrepancyCount: ledgerSnapshot.discrepancyCount,
        collectionRatePct: ledgerSnapshot.collectionRatePct,
      },
      payrollSummary: {
        hasFinalizedPayroll: payrollSnapshot.hasFinalizedPayroll,
        finalizedRunsCount: payrollSnapshot.finalizedRunsCount,
        paidRunsCount: payrollSnapshot.paidRunsCount,
        latestPayMonth: payrollSnapshot.latestPayMonth,
        totalGrossInr: payrollSnapshot.totalGrossInr,
        totalDeductionsInr: payrollSnapshot.totalDeductionsInr,
        totalNetInr: payrollSnapshot.totalNetInr,
      },
      unavailableMetrics: {
        outstandingBalances: {
          value: null,
          status: "unavailable",
          label: "Outstanding Student Balances",
          reason:
            "Unavailable — awaiting school fee billing policy & per-student ledger integration.",
        },
        payrollExpenditure: {
          value: null,
          status: "unavailable",
          label: "Payroll Expenditure & Deductions",
          reason:
            "Unavailable — awaiting school payroll rules, salary structures & statutory deduction setup.",
        },
      },
    },
    operations: {
      tasks: scopedTasks,
      alerts: scopedAlerts,
      events: combinedEvents,
      securityIncidents: scopedIncidents,
      openSecurityIncidentsCount,
      resolvedSecurityIncidentsCount: scopedIncidents.filter((i) => i.status === "resolved").length,
      visitorLogs: scopedVisitors,
      visitorsOnCampusCount: scopedVisitors.filter((v) => v.status === "on_campus").length,
      visitorsCheckedOutCount: scopedVisitors.filter((v) => v.status === "checked_out").length,
      gateBusLogs: scopedGateBusLogs,
      gateBusDelayedCount: scopedGateBusLogs.filter((g) => g.status === "delayed").length,
      gateBusStudentsCount: scopedGateBusLogs.reduce((s, g) => s + (g.students_count ?? 0), 0),
      transportNote:
        "Live data-derived from Transport Management, HRMS crew master, Finance obligations, and Security Gate logs. Live GPS telematics pending hardware integration.",
      transportSummary: computeTransportExecutiveSummary({
        branchScopeIds: scopedBranches.map((b) => b.id),
        dateFrom: dateBounds.startDate,
        dateTo: dateBounds.endDate,
      }),
      admissionsSummary: computeAdmissionsExecutiveSummary({
        branchScopeIds: scopedBranches.map((b) => b.id),
      }),
    },
    tasks: scopedTasks,
    events: combinedEvents,
    alerts: scopedAlerts,
    kpis: {
      branchCount: scopedBranches.length,
      totalActiveStudents,
      totalSanctionedCapacity,
      occupancyPct:
        totalSanctionedCapacity > 0
          ? round1((totalActiveStudents / totalSanctionedCapacity) * 100)
          : null,
      totalClasses,
      todayAttendanceRatePct: finalizedTodayAtt.ratePct,
      periodAttendanceRatePct: finalizedPeriodAtt.ratePct,
      attendanceDiscrepancies: finalizedPeriodAtt.discrepancyCount,
      avgAcademicScorePct,
      activeUniqueStaff,
      totalUniqueStaff: scopedEmployees.length,
      totalSanctionedStaffTarget,
      recordedFeeCollectedInr,
      pendingFeeRequestsInr,
      verifiedCafeteriaRevenueInr,
      totalRecordedRevenueInr,
      pendingTasksCount,
      openAlertsCount,
      criticalAlertsCount,
      openSecurityIncidentsCount,
    },
  };
}

export async function updateExecutiveTaskStatus(
  id: string,
  status: ExecutiveTask["status"],
  actor?: CeoActorContext,
) {
  const { userId } = assertCeoActor(actor);
  erpRepo.updateDatabase((db) => {
    const task = db.tables.executive_tasks.find((t) => t.id === id);
    if (!task) return;
    if (task.branch_id && !erpRepo.canAccessBranch(userId, task.branch_id)) {
      throw new Error("Forbidden: Cannot update executive task outside authorized branch scope.");
    }
    task.status = status;
  });
}

export async function acknowledgeOperationalAlert(id: string, actor?: CeoActorContext) {
  const { userId } = assertCeoActor(actor);
  erpRepo.updateDatabase((db) => {
    const alert = db.tables.operational_alerts.find((a) => a.id === id);
    if (!alert) return;
    if (alert.branch_id && !erpRepo.canAccessBranch(userId, alert.branch_id)) {
      throw new Error("Forbidden: Cannot acknowledge alert outside authorized branch scope.");
    }
    alert.acknowledged = true;
  });
}

function csvCell(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return "Unavailable";
  const str = String(val);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCeoConsolidatedCsv(data: CeoConsolidatedData): string {
  const headers = [
    "Code",
    "Branch",
    "Principal",
    "Date Window",
    "Active Students",
    "Sanctioned Capacity",
    "Occupancy %",
    "Classes",
    "Today Attendance %",
    "Period Attendance %",
    "Academic Benchmark %",
    "Unique Staff",
    "Sanctioned Staff Target",
    "Recorded Fee Collected INR",
    "Pending Fee Requests INR",
    "Verified Cafeteria Revenue INR",
    "Total Recorded Revenue INR",
    "Open Alerts",
    "Open Security Incidents",
  ];

  const rows = data.branchScorecards.map((sc) =>
    [
      sc.branch.code,
      sc.branch.name,
      sc.branch.principal_name,
      data.dateBounds.label,
      sc.activeStudentsCount,
      sc.sanctionedCapacity,
      sc.occupancyPct,
      sc.classesCount,
      sc.todayAttendance.ratePct,
      sc.periodAttendance.ratePct,
      sc.academicScorePct,
      sc.uniqueStaffCount,
      sc.sanctionedStaffTarget,
      sc.recordedFeeCollectedInr,
      sc.pendingFeeRequestsInr,
      sc.verifiedCafeteriaRevenueInr,
      sc.totalRecordedRevenueInr,
      sc.openAlertsCount,
      sc.openSecurityIncidentsCount,
    ]
      .map(csvCell)
      .join(","),
  );

  return [headers.map(csvCell).join(","), ...rows].join("\n");
}

/**
 * Filterable, aggregate, strictly non-PII Academic & Examination analytics for the CEO Portal.
 * Never returns student names, roll numbers, admission numbers, or personal marks.
 */
export function computeCeoAcademicExamAnalytics(
  opts?: {
    selectedBranchId?: string | null;
    academicYear?: string | null;
    grade?: string | null;
    examId?: string | null;
  },
  actor?: CeoActorContext,
): CeoAcademicExamAnalytics {
  const { userId } = assertCeoActor(actor);
  const db = erpRepo.getDatabase();
  const accessibleBranches = erpRepo.getAccessibleBranches(userId);
  const accessibleSet = new Set(accessibleBranches.map((b) => b.id));

  const branchFilter =
    opts?.selectedBranchId && opts.selectedBranchId !== "all" ? opts.selectedBranchId : null;
  if (branchFilter && !accessibleSet.has(branchFilter)) {
    throw new Error("Forbidden: Selected branch is outside your authorized Executive scope.");
  }

  const scopedBranches = branchFilter
    ? accessibleBranches.filter((b) => b.id === branchFilter)
    : accessibleBranches;
  const scopedSet = new Set(scopedBranches.map((b) => b.id));

  const allExams = (db.tables.examinations ?? []).filter(
    (e) => !e.archived && scopedSet.has(e.branch_id),
  );
  const academicYearOptions = [...new Set(allExams.map((e) => e.academic_year))].sort().reverse();
  const classList = db.tables.classes ?? [];
  const classMap = new Map(classList.map((c) => [c.id, c]));
  const gradeOptions = [
    ...new Set(classList.filter((c) => scopedSet.has(c.campus_id)).map((c) => c.grade)),
  ].sort();

  const yearFilter = opts?.academicYear && opts.academicYear !== "all" ? opts.academicYear : null;
  const gradeFilter = opts?.grade && opts.grade !== "all" ? opts.grade : null;
  const examIdFilter = opts?.examId && opts.examId !== "all" ? opts.examId : null;

  const filteredExams = allExams.filter((e) => {
    if (yearFilter && e.academic_year !== yearFilter) return false;
    if (gradeFilter && !e.grades.includes(gradeFilter)) return false;
    if (examIdFilter && e.id !== examIdFilter) return false;
    return true;
  });
  const examIdSet = new Set(filteredExams.map((e) => e.id));

  const examOptions = allExams
    .filter((e) => !yearFilter || e.academic_year === yearFilter)
    .map((e) => ({
      id: e.id,
      name: e.name,
      academicYear: e.academic_year,
      branchId: e.branch_id,
    }));

  const examSubjects = (db.tables.exam_subjects ?? []).filter((s) => {
    if (!examIdSet.has(s.exam_id)) return false;
    if (gradeFilter && classMap.get(s.class_id)?.grade !== gradeFilter) return false;
    return true;
  });
  const subjMap = new Map(examSubjects.map((s) => [s.id, s]));

  const submissions = (db.tables.exam_marks_submissions ?? []).filter((sub) => {
    if (!examIdSet.has(sub.exam_id)) return false;
    if (gradeFilter && classMap.get(sub.class_id)?.grade !== gradeFilter) return false;
    return true;
  });
  const approvedSubSet = new Set(
    submissions.filter((s) => s.stage === "approved" || s.stage === "published").map((s) => s.id),
  );

  const reportCards = (db.tables.report_card_records ?? []).filter((r) => {
    if (r.status === "superseded") return false;
    if (!examIdSet.has(r.exam_id)) return false;
    if (gradeFilter && classMap.get(r.class_id)?.grade !== gradeFilter) return false;
    return true;
  });

  const marks = (db.tables.exam_student_marks ?? []).filter((m) => {
    if (!approvedSubSet.has(m.submission_id)) return false;
    if (!subjMap.has(m.exam_subject_id)) return false;
    return m.status === "present" || m.status === "absent";
  });

  let overallPassed = 0;
  let overallEvaluated = 0;
  let overallPctSum = 0;

  const byGradeMap = new Map<string, { passed: number; evaluated: number; pctSum: number }>();
  const bySubjectMap = new Map<string, { passed: number; evaluated: number; pctSum: number }>();
  const byBranchMarksMap = new Map<string, { passed: number; evaluated: number; pctSum: number }>();

  for (const mk of marks) {
    const subj = subjMap.get(mk.exam_subject_id);
    if (!subj || subj.max_marks <= 0) continue;
    const obtained = mk.status === "present" ? (mk.marks_obtained ?? 0) : 0;
    const pct = (obtained / subj.max_marks) * 100;
    const passed = mk.status === "present" && obtained >= subj.passing_marks;
    const grade = classMap.get(mk.class_id)?.grade ?? "Unknown";

    overallEvaluated += 1;
    overallPctSum += pct;
    if (passed) overallPassed += 1;

    const gEntry = byGradeMap.get(grade) ?? { passed: 0, evaluated: 0, pctSum: 0 };
    gEntry.evaluated += 1;
    gEntry.pctSum += pct;
    if (passed) gEntry.passed += 1;
    byGradeMap.set(grade, gEntry);

    const sEntry = bySubjectMap.get(subj.subject) ?? { passed: 0, evaluated: 0, pctSum: 0 };
    sEntry.evaluated += 1;
    sEntry.pctSum += pct;
    if (passed) sEntry.passed += 1;
    bySubjectMap.set(subj.subject, sEntry);

    const bEntry = byBranchMarksMap.get(mk.branch_id) ?? { passed: 0, evaluated: 0, pctSum: 0 };
    bEntry.evaluated += 1;
    bEntry.pctSum += pct;
    if (passed) bEntry.passed += 1;
    byBranchMarksMap.set(mk.branch_id, bEntry);
  }

  const publishedDocsCount = (db.tables.school_documents ?? []).filter((doc) => {
    if (doc.status !== "published") return false;
    if (yearFilter && doc.academic_year !== yearFilter) return false;
    if (doc.branch_ids.length > 0 && !doc.branch_ids.some((b) => scopedSet.has(b))) return false;
    return true;
  }).length;

  return {
    totalExamsScheduled: filteredExams.length,
    publishedExamsCount: filteredExams.filter((e) => e.results_published).length,
    marksTotalSheets: submissions.length,
    marksApprovedOrPublishedSheets: approvedSubSet.size,
    marksApprovalProgressPct:
      submissions.length > 0 ? round1((approvedSubSet.size / submissions.length) * 100) : null,
    reportCardsGenerated: reportCards.length,
    reportCardsPublished: reportCards.filter((r) => r.status === "published").length,
    reportCardPublishPct:
      reportCards.length > 0
        ? round1(
            (reportCards.filter((r) => r.status === "published").length / reportCards.length) * 100,
          )
        : null,
    schoolDocumentsPublished: publishedDocsCount,
    overallPassRatePct:
      overallEvaluated > 0 ? round1((overallPassed / overallEvaluated) * 100) : null,
    overallAvgPercentage: overallEvaluated > 0 ? round1(overallPctSum / overallEvaluated) : null,
    academicYearOptions,
    gradeOptions,
    examOptions,
    byCampus: scopedBranches.map((branch) => {
      const branchExams = filteredExams.filter((e) => e.branch_id === branch.id);
      const branchSubs = submissions.filter((s) => s.branch_id === branch.id);
      const branchApprovedSubs = branchSubs.filter(
        (s) => s.stage === "approved" || s.stage === "published",
      );
      const branchMarks = byBranchMarksMap.get(branch.id);
      const branchRcs = reportCards.filter(
        (r) => r.branch_id === branch.id && r.status === "published",
      );
      return {
        branchId: branch.id,
        branchName: branch.name.replace("Chrysalis High · ", ""),
        branchCode: branch.code,
        examsCount: branchExams.length,
        sheetsApprovedPct:
          branchSubs.length > 0
            ? round1((branchApprovedSubs.length / branchSubs.length) * 100)
            : null,
        passRatePct:
          branchMarks && branchMarks.evaluated > 0
            ? round1((branchMarks.passed / branchMarks.evaluated) * 100)
            : null,
        avgPercentage:
          branchMarks && branchMarks.evaluated > 0
            ? round1(branchMarks.pctSum / branchMarks.evaluated)
            : null,
        reportCardsPublished: branchRcs.length,
      };
    }),
    byGrade: [...byGradeMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([grade, val]) => ({
        grade,
        evaluatedMarks: val.evaluated,
        passRatePct: val.evaluated > 0 ? round1((val.passed / val.evaluated) * 100) : null,
        avgPercentage: val.evaluated > 0 ? round1(val.pctSum / val.evaluated) : null,
      })),
    bySubject: [...bySubjectMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([subject, val]) => ({
        subject,
        evaluatedMarks: val.evaluated,
        passRatePct: val.evaluated > 0 ? round1((val.passed / val.evaluated) * 100) : null,
        avgPercentage: val.evaluated > 0 ? round1(val.pctSum / val.evaluated) : null,
      })),
  };
}

/**
 * Strictly aggregate, non-PII Parent Portal & Communication metrics for Executive overview.
 * Never returns guardian names, emails, phones, student names, or message bodies.
 */
export function computeCeoParentCommunicationAnalytics(
  opts?: { selectedBranchId?: string | null },
  actor?: CeoActorContext,
): CeoParentCommunicationAnalytics {
  const { userId, roles } = assertCeoActor(actor);
  if (!hasRolePermission(roles, "view_parent_analytics") && !roles.includes("system_admin")) {
    throw new Error("Forbidden: view_parent_analytics permission required.");
  }

  const db = erpRepo.getDatabase();
  const accessibleBranches = erpRepo.getAccessibleBranches(userId);
  const accessibleSet = new Set(accessibleBranches.map((b) => b.id));
  const branchFilter =
    opts?.selectedBranchId && opts.selectedBranchId !== "all" ? opts.selectedBranchId : null;
  if (branchFilter && !accessibleSet.has(branchFilter)) {
    throw new Error("Forbidden: Selected branch is outside your authorized Executive scope.");
  }

  const scopedBranches = branchFilter
    ? accessibleBranches.filter((b) => b.id === branchFilter)
    : accessibleBranches;
  const scopedSet = new Set(scopedBranches.map((b) => b.id));

  const classMap = new Map((db.tables.classes ?? []).map((c) => [c.id, c]));
  const studentBranchMap = new Map<string, string>();
  let totalActiveStudents = 0;
  for (const st of db.tables.students ?? []) {
    const bId = st.campus_id || classMap.get(st.class_id)?.campus_id || "";
    if (bId) studentBranchMap.set(st.id, bId);
    if (bId && scopedSet.has(bId) && isStudentActive(st)) {
      totalActiveStudents += 1;
    }
  }

  const activeGuardians = (db.tables.parent_guardians ?? []).filter((g) => g.status === "active");
  const activeGuardianSet = new Set(activeGuardians.map((g) => g.id));
  const userIds = new Set((db.users ?? []).map((u) => u.id));

  const activeLinks = (db.tables.parent_child_links ?? []).filter((link) => {
    if (link.status !== "active") return false;
    if (!activeGuardianSet.has(link.parent_id)) return false;
    const bId = studentBranchMap.get(link.student_id);
    return Boolean(bId && scopedSet.has(bId));
  });

  const linkedGuardianIds = new Set(activeLinks.map((l) => l.parent_id));
  const scopedGuardians = activeGuardians.filter(
    (g) =>
      linkedGuardianIds.has(g.id) ||
      (g.preferred_campus_id ? scopedSet.has(g.preferred_campus_id) : false),
  );
  const activePortalAccounts = scopedGuardians.filter((g) =>
    Boolean(g.user_id && userIds.has(g.user_id)),
  ).length;

  const linkedUniqueStudentSet = new Set(activeLinks.map((l) => l.student_id));

  const scopedLeaves = (db.tables.parent_leave_requests ?? []).filter(
    (lr) => lr.branch_id && scopedSet.has(lr.branch_id),
  );
  const scopedThreads = (db.tables.parent_message_threads ?? []).filter(
    (th) => th.branch_id && scopedSet.has(th.branch_id),
  );

  let responseHoursSum = 0;
  let responseCount = 0;
  const byCategoryMap = new Map<string, { count: number; openCount: number }>();

  for (const th of scopedThreads) {
    const isOpen = th.status === "open" || th.status === "in_progress";
    const cat = byCategoryMap.get(th.category) ?? { count: 0, openCount: 0 };
    cat.count += 1;
    if (isOpen) cat.openCount += 1;
    byCategoryMap.set(th.category, cat);

    if (th.first_school_response_at && th.created_at) {
      const startMs = Date.parse(th.created_at);
      const respMs = Date.parse(th.first_school_response_at);
      if (Number.isFinite(startMs) && Number.isFinite(respMs) && respMs >= startMs) {
        responseHoursSum += (respMs - startMs) / (1000 * 60 * 60);
        responseCount += 1;
      }
    }
  }

  return {
    totalActiveGuardians: scopedGuardians.length,
    activePortalAccounts,
    activeChildLinks: activeLinks.length,
    linkedUniqueStudents: linkedUniqueStudentSet.size,
    totalActiveStudents,
    linkedStudentCoveragePct:
      totalActiveStudents > 0
        ? round1((linkedUniqueStudentSet.size / totalActiveStudents) * 100)
        : null,
    leaveRequestsTotal: scopedLeaves.length,
    leavePending: scopedLeaves.filter((l) => l.status === "pending").length,
    leaveApproved: scopedLeaves.filter((l) => l.status === "approved").length,
    leaveRejected: scopedLeaves.filter((l) => l.status === "rejected").length,
    leaveCancelled: scopedLeaves.filter((l) => l.status === "cancelled").length,
    messageThreadsTotal: scopedThreads.length,
    threadsOpen: scopedThreads.filter((t) => t.status === "open").length,
    threadsInProgress: scopedThreads.filter((t) => t.status === "in_progress").length,
    threadsResolvedOrClosed: scopedThreads.filter(
      (t) => t.status === "resolved" || t.status === "closed",
    ).length,
    threadsAwaitingSchoolReply: scopedThreads.filter((t) => t.unread_by_school).length,
    avgFirstResponseHours: responseCount > 0 ? round1(responseHoursSum / responseCount) : null,
    byCategory: [...byCategoryMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([category, val]) => ({
        category,
        count: val.count,
        openCount: val.openCount,
      })),
    byBranch: scopedBranches.map((branch) => {
      const bLinkedStudents = new Set(
        activeLinks
          .filter((l) => studentBranchMap.get(l.student_id) === branch.id)
          .map((l) => l.student_id),
      ).size;
      const bLeaves = scopedLeaves.filter((l) => l.branch_id === branch.id);
      const bThreads = scopedThreads.filter((t) => t.branch_id === branch.id);
      return {
        branchId: branch.id,
        branchName: branch.name.replace("Chrysalis High · ", ""),
        branchCode: branch.code,
        linkedStudents: bLinkedStudents,
        leaveTotal: bLeaves.length,
        leavePending: bLeaves.filter((l) => l.status === "pending").length,
        threadsTotal: bThreads.length,
        threadsOpen: bThreads.filter((t) => t.status === "open" || t.status === "in_progress")
          .length,
      };
    }),
  };
}

export interface CeoLibraryExecutiveSummary {
  totalTitles: number;
  totalCopies: number;
  availableCopies: number;
  issuedCopies: number;
  overdueCopies: number;
  activeMembers: number;
  pendingReservations: number;
  totalFinesAssessedInr: number;
  totalFinesCollectedInr: number;
  outstandingFinesInr: number;
  byBranch: {
    branchId: string;
    branchName: string;
    branchCode: string;
    totalTitles: number;
    totalCopies: number;
    availableCopies: number;
    issuedCopies: number;
    overdueCopies: number;
    outstandingFinesInr: number;
  }[];
}

export function computeCeoLibraryExecutiveSummary(
  opts?: { selectedBranchId?: string | null },
  actor?: CeoActorContext,
): CeoLibraryExecutiveSummary {
  const { userId, roles } = assertCeoActor(actor);
  if (!hasRolePermission(roles, "view_library_reports") && !roles.includes("system_admin")) {
    throw new Error("Forbidden: view_library_reports permission required.");
  }

  const db = erpRepo.getDatabase();
  const accessibleBranches = erpRepo.getAccessibleBranches(userId);
  const accessibleSet = new Set(accessibleBranches.map((b) => b.id));
  const branchFilter =
    opts?.selectedBranchId && opts.selectedBranchId !== "all" ? opts.selectedBranchId : null;
  if (branchFilter && !accessibleSet.has(branchFilter)) {
    throw new Error("Forbidden: Selected branch is outside your authorized Executive scope.");
  }

  const scopedBranches = branchFilter
    ? accessibleBranches.filter((b) => b.id === branchFilter)
    : accessibleBranches;
  const scopedSet = new Set(scopedBranches.map((b) => b.id));

  const allBooks = db.tables.library_books || [];
  const allCopies = db.tables.library_physical_copies || [];
  const allMembers = db.tables.library_memberships || [];
  const allIssues = db.tables.library_issues || [];
  const allReservations = db.tables.library_reservations || [];
  const allFines = db.tables.library_fines || [];

  const scopedBooks = allBooks.filter((b) => !b.campus_id || scopedSet.has(b.campus_id));
  const scopedCopies = allCopies.filter((c) => scopedSet.has(c.campus_id));
  const scopedMembers = allMembers.filter((m) => scopedSet.has(m.campus_id));

  const scopedIssues = allIssues.filter((i) => {
    const copy = allCopies.find((c) => c.id === i.physical_copy_id);
    return copy && scopedSet.has(copy.campus_id);
  });

  const availableCopies = scopedCopies.filter((c) => c.status === "available").length;
  const issuedCopies = scopedCopies.filter(
    (c) => c.status === "issued" || c.status === "overdue",
  ).length;
  const overdueCopies = scopedCopies.filter((c) => c.status === "overdue").length;
  const activeMembers = scopedMembers.filter((m) => m.status === "active").length;
  const pendingReservations = allReservations.filter((r) => r.status === "active").length;

  const totalFinesAssessed = allFines.reduce((sum, f) => sum + f.amount_inr, 0);
  const totalFinesCollected = allFines
    .filter((f) => f.status === "paid")
    .reduce((sum, f) => sum + f.amount_inr, 0);
  const outstandingFines = allFines
    .filter((f) => f.status === "unpaid")
    .reduce((sum, f) => sum + f.amount_inr, 0);

  const byBranch = scopedBranches.map((branch) => {
    const bCopies = allCopies.filter((c) => c.campus_id === branch.id);
    const bBooks = allBooks.filter((b) => b.campus_id === branch.id);
    const bAvail = bCopies.filter((c) => c.status === "available").length;
    const bIssued = bCopies.filter((c) => c.status === "issued" || c.status === "overdue").length;
    const bOverdue = bCopies.filter((c) => c.status === "overdue").length;

    const bMemberIds = new Set(
      allMembers.filter((m) => m.campus_id === branch.id).map((m) => m.id),
    );
    const bFines = allFines.filter((f) => bMemberIds.has(f.member_id) && f.status === "unpaid");
    const bOutstanding = bFines.reduce((sum, f) => sum + f.amount_inr, 0);

    return {
      branchId: branch.id,
      branchName: branch.name.replace("Chrysalis High · ", ""),
      branchCode: branch.code,
      totalTitles: bBooks.length,
      totalCopies: bCopies.length,
      availableCopies: bAvail,
      issuedCopies: bIssued,
      overdueCopies: bOverdue,
      outstandingFinesInr: bOutstanding,
    };
  });

  return {
    totalTitles: scopedBooks.length,
    totalCopies: scopedCopies.length,
    availableCopies,
    issuedCopies,
    overdueCopies,
    activeMembers,
    pendingReservations,
    totalFinesAssessedInr: totalFinesAssessed,
    totalFinesCollectedInr: totalFinesCollected,
    outstandingFinesInr: outstandingFines,
    byBranch,
  };
}
