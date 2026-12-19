import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import type {
  HrCompensationProfile,
  HrPayrollItem,
  HrPayrollLineBreakdown,
  HrPayrollRun,
  HrPayrollRunStatus,
  HrSalaryComponentAssignment,
} from "@/lib/storage/types";
import {
  assertHrPermission,
  assertSelfOrHrPermission,
  filterHrByBranch,
  getHrActorIdentity,
  getHrConfigSnapshot,
  isEmployeeSeparated,
  resolveEmployeeForUser,
  toSanitizedCsv,
  type HrActorContext,
} from "./hr-shared";

function roundInr(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n);
}

function getMonthDateRange(payMonth: string): {
  start: string;
  end: string;
  label: string;
  daysInMonth: number;
} {
  const m = /^(\d{4})-(\d{2})$/.exec(payMonth.trim());
  if (!m) throw new Error("Pay month must be formatted as YYYY-MM (e.g. 2026-04).");
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) throw new Error("Invalid month in YYYY-MM.");
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const end = `${year}-${String(month).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;
  const label = new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
  return { start, end, label, daysInMonth };
}

function countWorkingDaysInMonth(payMonth: string, branchId: string): number {
  const { daysInMonth } = getMonthDateRange(payMonth);
  const cfg = getHrConfigSnapshot();
  const weeklyOffs = new Set(cfg.weekly_off_days ?? [0]);
  const db = erpRepo.getDatabase();
  const holidays = new Set<string>();
  const [yStr, mStr] = payMonth.split("-");
  const prefix = `${yStr}-${mStr}-`;
  for (const ev of db.tables.calendar_events ?? []) {
    if (ev.event_type !== "Holiday" && ev.event_type !== "National Holiday") continue;
    if (ev.branch_id && ev.branch_id !== branchId) continue;
    const [sy, sm, sd] = ev.start_date.slice(0, 10).split("-").map(Number);
    const [ey, em, ed] = ev.end_date.slice(0, 10).split("-").map(Number);
    if (!sy || !sm || !sd || !ey || !em || !ed) continue;
    for (let ms = Date.UTC(sy, sm - 1, sd); ms <= Date.UTC(ey, em - 1, ed); ms += 86400000) {
      const iso = new Date(ms).toISOString().slice(0, 10);
      if (iso.startsWith(prefix)) holidays.add(iso);
    }
  }
  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${prefix}${String(d).padStart(2, "0")}`;
    const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
    if (!weeklyOffs.has(dow) && !holidays.has(iso)) {
      count += 1;
    }
  }
  return Math.max(1, count);
}

export async function listCompensationProfiles(
  opts: {
    branchId?: string | null;
    actor?: HrActorContext;
  } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: ["hr_view_compensation", "hr_manage_payroll", "hr_approve_payroll"],
  });
  const db = erpRepo.getDatabase();
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const empSet = new Set(employees.map((e) => e.id));
  const profiles = (db.tables.hr_comp_profiles ?? []).filter((p) => empSet.has(p.employee_id));
  const config = getHrConfigSnapshot();
  return { employees, profiles, config };
}

export async function saveCompensationProfile(
  input: {
    employee_id: string;
    effective_from: string;
    basic_inr: number;
    allowances: HrSalaryComponentAssignment[];
    deductions: HrSalaryComponentAssignment[];
    reason: string;
    school_approved?: boolean;
  },
  actorCtx?: HrActorContext,
): Promise<HrCompensationProfile> {
  const dbSnap = erpRepo.getDatabase();
  const empSnap = dbSnap.tables.hr_employees.find((e) => e.id === input.employee_id);
  if (!empSnap) throw new Error("Employee not found.");

  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_payroll",
    branchId: empSnap.branch_id,
  });

  if (input.basic_inr < 0) throw new Error("Basic pay cannot be negative.");
  if (!input.reason.trim()) throw new Error("Revision reason is required.");

  const allowances = input.allowances.map((a) => ({
    ...a,
    amount_inr: Math.max(0, roundInr(a.amount_inr)),
  }));
  const deductions = input.deductions.map((d) => ({
    ...d,
    amount_inr: Math.max(0, roundInr(d.amount_inr)),
  }));
  const gross = roundInr(input.basic_inr) + allowances.reduce((s, a) => s + a.amount_inr, 0);
  const totalDed = deductions.reduce((s, d) => s + d.amount_inr, 0);
  const net = Math.max(0, gross - totalDed);

  const now = new Date().toISOString();
  let saved!: HrCompensationProfile;

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.hr_comp_profiles ??= []);
    const idx = list.findIndex((p) => p.employee_id === empSnap.id);
    const prev = idx >= 0 ? list[idx]! : null;
    const revEntry = {
      id: makeUuid(),
      effective_from: input.effective_from,
      previous_gross_inr: prev?.gross_monthly_inr ?? 0,
      new_gross_inr: gross,
      previous_net_inr: prev?.net_monthly_inr ?? 0,
      new_net_inr: net,
      reason: input.reason.trim(),
      changed_by: actorName,
      changed_at: now,
    };

    saved = {
      id: prev?.id ?? makeUuid(),
      employee_id: empSnap.id,
      branch_id: empSnap.branch_id,
      effective_from: input.effective_from,
      pay_frequency: "Monthly",
      basic_inr: roundInr(input.basic_inr),
      allowances,
      deductions,
      gross_monthly_inr: gross,
      total_deductions_inr: totalDed,
      net_monthly_inr: net,
      school_approved: input.school_approved ?? prev?.school_approved ?? false,
      is_sample: !(input.school_approved ?? false),
      revision_history: [revEntry, ...(prev?.revision_history ?? [])],
      updated_by: actorName,
      updated_at: now,
    };

    if (idx >= 0) list[idx] = saved;
    else list.unshift(saved);

    const emp = db.tables.hr_employees.find((e) => e.id === empSnap.id);
    if (emp) {
      emp.monthly_ctc_inr = gross;
      emp.updated_at = now;
    }

    (db.tables.hr_employee_histories ??= []).unshift({
      id: makeUuid(),
      employee_id: empSnap.id,
      branch_id: empSnap.branch_id,
      event_type: "salary_revision",
      effective_date: input.effective_from,
      title: `Compensation updated: ₹${gross.toLocaleString("en-IN")}/mo gross`,
      details: `${input.reason.trim()} (Net ₹${net.toLocaleString("en-IN")}/mo)`,
      previous_value: prev ? `₹${prev.gross_monthly_inr.toLocaleString("en-IN")}` : null,
      new_value: `₹${gross.toLocaleString("en-IN")}`,
      actor_user_id: userId,
      actor_name: actorName,
      created_at: now,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: empSnap.branch_id,
    entity_type: "hr_compensation",
    entity_id: saved.id,
    action: "compensation_updated",
    summary: `Compensation profile updated for ${empSnap.full_name} (Gross ₹${gross.toLocaleString("en-IN")})`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return saved;
}

function buildPayrollItemsForRun(opts: {
  runId: string;
  payMonth: string;
  employees: ReturnType<typeof erpRepo.getDatabase>["tables"]["hr_employees"];
  compProfiles: HrCompensationProfile[];
  attendanceLogs: ReturnType<typeof erpRepo.getDatabase>["tables"]["hr_attendance_logs"];
  leaveRequests: ReturnType<typeof erpRepo.getDatabase>["tables"]["hr_leave_requests"];
  now: string;
}): HrPayrollItem[] {
  const { start, end } = getMonthDateRange(opts.payMonth);
  const profByEmp = new Map(opts.compProfiles.map((p) => [p.employee_id, p]));

  return opts.employees.map((emp) => {
    const workingDays = countWorkingDaysInMonth(opts.payMonth, emp.branch_id);
    const prof = profByEmp.get(emp.id);
    const baseGross = prof?.gross_monthly_inr ?? Math.max(0, roundInr(emp.monthly_ctc_inr));
    const basic = prof?.basic_inr ?? roundInr(baseGross * 0.5);

    const monthAtt = opts.attendanceLogs.filter(
      (a) => a.employee_id === emp.id && a.date.startsWith(opts.payMonth),
    );
    const presentDays =
      monthAtt.length > 0
        ? monthAtt.reduce((s, a) => {
            if (
              a.status === "Present" ||
              a.status === "Late" ||
              a.status === "Work From Home" ||
              a.status === "Official Duty"
            )
              return s + 1;
            if (a.status === "Half Day") return s + 0.5;
            return s;
          }, 0)
        : workingDays;

    const overlappingLeaves = opts.leaveRequests.filter(
      (l) =>
        l.employee_id === emp.id &&
        l.status === "approved" &&
        !(l.to_date < start || l.from_date > end),
    );
    const lwpDays = Math.min(
      workingDays,
      overlappingLeaves.reduce(
        (s, l) => s + (l.lwp_days ?? (l.leave_type === "Loss of Pay" ? l.days : 0)),
        0,
      ) + monthAtt.filter((a) => a.status === "Absent").length,
    );
    const paidLeaveDays = overlappingLeaves.reduce(
      (s, l) => s + Math.max(0, l.days - (l.lwp_days ?? 0)),
      0,
    );
    const payableDays = Math.max(0, Math.round((workingDays - lwpDays) * 10) / 10);
    const lwpDeduction =
      workingDays > 0 && lwpDays > 0 ? roundInr((baseGross / workingDays) * lwpDays) : 0;

    const earnings: HrPayrollLineBreakdown[] = prof
      ? [
          { code: "BASIC", name: "Basic Pay", kind: "earning", amount_inr: prof.basic_inr },
          ...prof.allowances.map((a) => ({
            code: a.code,
            name: a.name,
            kind: "earning" as const,
            amount_inr: a.amount_inr,
          })),
        ]
      : [
          { code: "BASIC", name: "Basic Pay", kind: "earning", amount_inr: basic },
          {
            code: "ALLOW",
            name: "Allowances",
            kind: "earning",
            amount_inr: Math.max(0, baseGross - basic),
          },
        ];

    const deductions: HrPayrollLineBreakdown[] = [
      ...(prof?.deductions ?? []).map((d) => ({
        code: d.code,
        name: d.name,
        kind: "deduction" as const,
        amount_inr: d.amount_inr,
      })),
      ...(lwpDeduction > 0
        ? [
            {
              code: "LWP",
              name: `Loss of Pay / Unpaid Absence (${lwpDays}d)`,
              kind: "deduction" as const,
              amount_inr: lwpDeduction,
            },
          ]
        : []),
    ];

    const grossPay = earnings.reduce((s, e) => s + e.amount_inr, 0);
    const totalDeductions = deductions.reduce((s, d) => s + d.amount_inr, 0);
    const netPay = Math.max(0, grossPay - totalDeductions);

    return {
      id: makeUuid(),
      run_id: opts.runId,
      pay_month: opts.payMonth,
      employee_id: emp.id,
      employee_no: emp.employee_no,
      employee_name: emp.full_name,
      branch_id: emp.branch_id,
      department_id: emp.department_id,
      designation_id: emp.designation_id,
      working_days: workingDays,
      payable_days: payableDays,
      present_days: presentDays,
      paid_leave_days: paidLeaveDays,
      lwp_days: lwpDays,
      earnings,
      deductions,
      gross_pay_inr: grossPay,
      lwp_deduction_inr: lwpDeduction,
      total_deductions_inr: totalDeductions,
      net_pay_inr: netPay,
      payment_status: "pending",
      remarks: null,
      updated_at: opts.now,
    };
  });
}

export async function listPayrollRuns(
  opts: {
    branchId?: string | null;
    actor?: HrActorContext;
  } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: [
      "hr_view_compensation",
      "hr_manage_payroll",
      "hr_approve_payroll",
      "hr_view_analytics",
    ],
  });
  const db = erpRepo.getDatabase();
  const isOrgWide = erpRepo.getAuthorizedBranchIds(actor.userId) === null;
  const runs = (db.tables.hr_payroll_runs ?? [])
    .filter((r) => {
      if (r.branch_id === null) {
        if (!isOrgWide) return false;
        if (opts.branchId && opts.branchId !== "all") return false;
        return true;
      }
      if (!erpRepo.canAccessBranch(actor.userId, r.branch_id)) return false;
      if (opts.branchId && opts.branchId !== "all" && r.branch_id !== opts.branchId) return false;
      return true;
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const runIds = new Set(runs.map((r) => r.id));
  const items = (db.tables.hr_payroll_items ?? []).filter((i) => runIds.has(i.run_id));
  return { runs, items, config: getHrConfigSnapshot() };
}

export async function createAndCalculatePayrollRun(
  input: {
    pay_month: string;
    branch_id: string | null; // null = org-wide
    notes?: string | null;
  },
  actorCtx?: HrActorContext,
): Promise<{ run: HrPayrollRun; items: HrPayrollItem[] }> {
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_payroll",
    branchId: input.branch_id,
  });

  const { label } = getMonthDateRange(input.pay_month);
  const dbSnap = erpRepo.getDatabase();

  // Duplicate active payroll period lock
  const duplicate = (dbSnap.tables.hr_payroll_runs ?? []).find(
    (r) =>
      r.run_type === "regular" &&
      r.pay_month === input.pay_month &&
      (r.branch_id ?? null) === (input.branch_id ?? null) &&
      r.status !== "Reversed",
  );
  if (duplicate) {
    throw new Error(
      `Duplicate payroll blocked: ${duplicate.run_code} (${duplicate.status}) already exists for ${label}. Reverse or create an Adjustment run instead.`,
    );
  }

  const eligibleEmployees = filterHrByBranch(
    dbSnap.tables.hr_employees,
    userId,
    input.branch_id ?? "all",
  ).filter((e) => !isEmployeeSeparated(e.status));

  if (eligibleEmployees.length === 0) {
    throw new Error("No active employees found in scope for this payroll run.");
  }

  const cfg = getHrConfigSnapshot();
  const now = new Date().toISOString();
  const runId = makeUuid();
  const seq = (dbSnap.tables.hr_payroll_runs ?? []).length + 1;
  const runCode = `PAY-${input.pay_month.replace("-", "")}-${String(seq).padStart(3, "0")}`;

  const items = buildPayrollItemsForRun({
    runId,
    payMonth: input.pay_month,
    employees: eligibleEmployees,
    compProfiles: dbSnap.tables.hr_comp_profiles ?? [],
    attendanceLogs: dbSnap.tables.hr_attendance_logs ?? [],
    leaveRequests: dbSnap.tables.hr_leave_requests ?? [],
    now,
  });

  const run: HrPayrollRun = {
    id: runId,
    run_code: runCode,
    organisation_id: dbSnap.organisation.id,
    branch_id: input.branch_id ?? null,
    pay_month: input.pay_month,
    period_label: label,
    run_type: "regular",
    related_run_id: null,
    status: "Calculated",
    employee_count: items.length,
    total_gross_inr: items.reduce((s, i) => s + i.gross_pay_inr, 0),
    total_deductions_inr: items.reduce((s, i) => s + i.total_deductions_inr, 0),
    total_net_inr: items.reduce((s, i) => s + i.net_pay_inr, 0),
    total_lwp_deduction_inr: items.reduce((s, i) => s + i.lwp_deduction_inr, 0),
    policy_disclaimer: cfg.payroll_policy_disclaimer,
    created_by: actorName,
    created_at: now,
    notes: input.notes?.trim() || null,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.hr_payroll_runs ??= []).unshift(run);
    (db.tables.hr_payroll_items ??= []).push(...items);
  });

  erpRepo.recordAuditLog({
    branch_id: input.branch_id ?? null,
    entity_type: "hr_payroll_run",
    entity_id: run.id,
    action: "payroll_calculated",
    summary: `Calculated payroll ${run.run_code} for ${label} (${items.length} staff · Net ₹${run.total_net_inr.toLocaleString("en-IN")})`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return { run, items };
}

export async function recalculatePayrollRun(
  runId: string,
  actorCtx?: HrActorContext,
): Promise<{ run: HrPayrollRun; items: HrPayrollItem[] }> {
  const dbSnap = erpRepo.getDatabase();
  const runSnap = (dbSnap.tables.hr_payroll_runs ?? []).find((r) => r.id === runId);
  if (!runSnap) throw new Error("Payroll run not found.");
  if (
    runSnap.status === "Finalised" ||
    runSnap.status === "Paid" ||
    runSnap.status === "Reversed"
  ) {
    throw new Error(
      `Immutable lock: ${runSnap.run_code} is ${runSnap.status} and cannot be recalculated.`,
    );
  }
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_payroll",
    branchId: runSnap.branch_id,
  });

  const eligibleEmployees = filterHrByBranch(
    dbSnap.tables.hr_employees,
    userId,
    runSnap.branch_id ?? "all",
  ).filter((e) => !isEmployeeSeparated(e.status));
  const now = new Date().toISOString();
  const items = buildPayrollItemsForRun({
    runId: runSnap.id,
    payMonth: runSnap.pay_month,
    employees: eligibleEmployees,
    compProfiles: dbSnap.tables.hr_comp_profiles ?? [],
    attendanceLogs: dbSnap.tables.hr_attendance_logs ?? [],
    leaveRequests: dbSnap.tables.hr_leave_requests ?? [],
    now,
  });

  let updatedRun!: HrPayrollRun;
  erpRepo.updateDatabase((db) => {
    const idx = (db.tables.hr_payroll_runs ?? []).findIndex((r) => r.id === runId);
    if (idx < 0) throw new Error("Payroll run not found.");
    updatedRun = {
      ...db.tables.hr_payroll_runs[idx]!,
      status: "Calculated",
      employee_count: items.length,
      total_gross_inr: items.reduce((s, i) => s + i.gross_pay_inr, 0),
      total_deductions_inr: items.reduce((s, i) => s + i.total_deductions_inr, 0),
      total_net_inr: items.reduce((s, i) => s + i.net_pay_inr, 0),
      total_lwp_deduction_inr: items.reduce((s, i) => s + i.lwp_deduction_inr, 0),
      updated_at: now,
    };
    db.tables.hr_payroll_runs[idx] = updatedRun;
    db.tables.hr_payroll_items = (db.tables.hr_payroll_items ?? []).filter(
      (i) => i.run_id !== runId,
    );
    db.tables.hr_payroll_items.push(...items);
  });

  erpRepo.recordAuditLog({
    branch_id: runSnap.branch_id,
    entity_type: "hr_payroll_run",
    entity_id: runId,
    action: "payroll_recalculated",
    summary: `Recalculated ${runSnap.run_code} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return { run: updatedRun, items };
}

export async function transitionPayrollRunStatus(
  input: {
    runId: string;
    targetStatus: Extract<
      HrPayrollRunStatus,
      "Under Review" | "Approved" | "Finalised" | "Paid" | "Reversed"
    >;
    reason?: string | null;
  },
  actorCtx?: HrActorContext,
): Promise<HrPayrollRun> {
  const snap = (erpRepo.getDatabase().tables.hr_payroll_runs ?? []).find(
    (r) => r.id === input.runId,
  );
  if (!snap) throw new Error("Payroll run not found.");

  const neededPerm =
    input.targetStatus === "Under Review" ? "hr_manage_payroll" : "hr_approve_payroll";
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: neededPerm,
    branchId: snap.branch_id,
  });

  const allowedTransitions: Record<HrPayrollRunStatus, HrPayrollRunStatus[]> = {
    Draft: ["Under Review"],
    Calculated: ["Under Review", "Approved", "Reversed"],
    "Under Review": ["Approved", "Reversed"],
    Approved: ["Finalised", "Reversed"],
    Finalised: ["Paid", "Reversed"],
    Paid: ["Reversed"],
    Reversed: [],
  };

  if (!allowedTransitions[snap.status]?.includes(input.targetStatus)) {
    throw new Error(
      `Invalid payroll workflow transition from ${snap.status} to ${input.targetStatus}.`,
    );
  }
  if (input.targetStatus === "Reversed" && !input.reason?.trim()) {
    throw new Error("A reversal reason is required to reverse a payroll run.");
  }

  const now = new Date().toISOString();
  let updated!: HrPayrollRun;

  erpRepo.updateDatabase((db) => {
    const run = (db.tables.hr_payroll_runs ?? []).find((r) => r.id === input.runId);
    if (!run) throw new Error("Payroll run not found.");
    run.status = input.targetStatus;
    run.updated_at = now;
    if (input.targetStatus === "Under Review") {
      run.reviewed_by = actorName;
      run.reviewed_at = now;
    } else if (input.targetStatus === "Approved") {
      run.approved_by = actorName;
      run.approved_at = now;
    } else if (input.targetStatus === "Finalised") {
      run.finalised_by = actorName;
      run.finalised_at = now;
    } else if (input.targetStatus === "Paid") {
      run.paid_by = actorName;
      run.paid_at = now;
      for (const item of db.tables.hr_payroll_items ?? []) {
        if (item.run_id === run.id) {
          item.payment_status = "paid";
          item.updated_at = now;
        }
      }
    } else if (input.targetStatus === "Reversed") {
      run.reversed_by = actorName;
      run.reversed_at = now;
      run.reversal_reason = input.reason?.trim() || null;
      for (const item of db.tables.hr_payroll_items ?? []) {
        if (item.run_id === run.id) {
          item.payment_status = "reversed";
          item.updated_at = now;
        }
      }
    }
    updated = { ...run };
  });

  erpRepo.recordAuditLog({
    branch_id: snap.branch_id,
    entity_type: "hr_payroll_run",
    entity_id: snap.id,
    action: `payroll_${input.targetStatus.toLowerCase().replace(/\s+/g, "_")}`,
    summary: `Payroll run ${snap.run_code} moved to ${input.targetStatus} by ${actorName}${input.reason ? ` — ${input.reason}` : ""}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return updated;
}

export async function createPayrollAdjustmentRun(
  input: {
    related_run_id: string;
    adjustments: Array<{
      employee_id: string;
      delta_earning_inr: number;
      delta_deduction_inr: number;
      remarks: string;
    }>;
    notes?: string;
  },
  actorCtx?: HrActorContext,
): Promise<{ run: HrPayrollRun; items: HrPayrollItem[] }> {
  const dbSnap = erpRepo.getDatabase();
  const baseRun = (dbSnap.tables.hr_payroll_runs ?? []).find((r) => r.id === input.related_run_id);
  if (!baseRun) throw new Error("Base payroll run not found.");
  if (baseRun.status !== "Finalised" && baseRun.status !== "Paid") {
    throw new Error("Adjustments can only be created against Finalised or Paid runs.");
  }

  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_payroll",
    branchId: baseRun.branch_id,
  });
  if (input.adjustments.length === 0) {
    throw new Error("Provide at least one employee adjustment row.");
  }

  const now = new Date().toISOString();
  const runId = makeUuid();
  const cfg = getHrConfigSnapshot();
  const empMap = new Map(dbSnap.tables.hr_employees.map((e) => [e.id, e]));

  const items: HrPayrollItem[] = input.adjustments.map((adj) => {
    const emp = empMap.get(adj.employee_id);
    if (!emp) throw new Error(`Employee ${adj.employee_id} not found.`);
    const earning = Math.max(0, roundInr(adj.delta_earning_inr));
    const ded = Math.max(0, roundInr(adj.delta_deduction_inr));
    const net = earning - ded;
    return {
      id: makeUuid(),
      run_id: runId,
      pay_month: baseRun.pay_month,
      employee_id: emp.id,
      employee_no: emp.employee_no,
      employee_name: emp.full_name,
      branch_id: emp.branch_id,
      department_id: emp.department_id,
      designation_id: emp.designation_id,
      working_days: 0,
      payable_days: 0,
      present_days: 0,
      paid_leave_days: 0,
      lwp_days: 0,
      earnings:
        earning > 0
          ? [
              {
                code: "ADJ_CR",
                name: "Payroll Adjustment Credit",
                kind: "earning",
                amount_inr: earning,
              },
            ]
          : [],
      deductions:
        ded > 0
          ? [
              {
                code: "ADJ_DR",
                name: "Payroll Adjustment Recovery",
                kind: "deduction",
                amount_inr: ded,
              },
            ]
          : [],
      gross_pay_inr: earning,
      lwp_deduction_inr: 0,
      total_deductions_inr: ded,
      net_pay_inr: net,
      payment_status: "pending",
      remarks: adj.remarks.trim(),
      updated_at: now,
    };
  });

  const seq = (dbSnap.tables.hr_payroll_runs ?? []).length + 1;
  const run: HrPayrollRun = {
    id: runId,
    run_code: `ADJ-${baseRun.pay_month.replace("-", "")}-${String(seq).padStart(3, "0")}`,
    organisation_id: baseRun.organisation_id,
    branch_id: baseRun.branch_id,
    pay_month: baseRun.pay_month,
    period_label: `${baseRun.period_label} (Adjustment)`,
    run_type: "adjustment",
    related_run_id: baseRun.id,
    status: "Calculated",
    employee_count: items.length,
    total_gross_inr: items.reduce((s, i) => s + i.gross_pay_inr, 0),
    total_deductions_inr: items.reduce((s, i) => s + i.total_deductions_inr, 0),
    total_net_inr: items.reduce((s, i) => s + i.net_pay_inr, 0),
    total_lwp_deduction_inr: 0,
    policy_disclaimer: cfg.payroll_policy_disclaimer,
    created_by: actorName,
    created_at: now,
    notes: input.notes?.trim() || `Adjustment against ${baseRun.run_code}`,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.hr_payroll_runs ??= []).unshift(run);
    (db.tables.hr_payroll_items ??= []).push(...items);
  });

  erpRepo.recordAuditLog({
    branch_id: baseRun.branch_id,
    entity_type: "hr_payroll_run",
    entity_id: run.id,
    action: "payroll_adjustment_created",
    summary: `Created adjustment run ${run.run_code} against ${baseRun.run_code} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return { run, items };
}

export async function listEmployeePayslips(employeeId?: string, actorCtx?: HrActorContext) {
  const identity = getHrActorIdentity(actorCtx);
  const selfEmp = resolveEmployeeForUser(identity.userId);
  const targetId = employeeId ?? selfEmp?.id;
  if (!targetId) {
    return { employee: null, payslips: [] as Array<{ run: HrPayrollRun; item: HrPayrollItem }> };
  }

  const { employee } = assertSelfOrHrPermission({
    employeeId: targetId,
    hrPermission: ["hr_view_compensation", "hr_manage_payroll", "hr_approve_payroll"],
    actor: actorCtx,
  });

  // Strict privacy guard: non-payroll staff may ONLY fetch their own payslips
  const canViewOthers =
    hasRolePermission(identity.roles, "hr_view_compensation") ||
    hasRolePermission(identity.roles, "hr_manage_payroll") ||
    hasRolePermission(identity.roles, "hr_approve_payroll");
  if (!canViewOthers && selfEmp?.id !== employee.id) {
    throw new Error("Forbidden: employees may only view their own payslips.");
  }

  const db = erpRepo.getDatabase();
  const finalizedRuns = new Map(
    (db.tables.hr_payroll_runs ?? [])
      .filter((r) => r.status === "Finalised" || r.status === "Paid")
      .map((r) => [r.id, r]),
  );

  const payslips = (db.tables.hr_payroll_items ?? [])
    .filter((i) => i.employee_id === employee.id && finalizedRuns.has(i.run_id))
    .map((item) => ({ run: finalizedRuns.get(item.run_id)!, item }))
    .sort((a, b) => b.item.pay_month.localeCompare(a.item.pay_month));

  return { employee, payslips };
}

export function buildPrintablePayslipHtml(opts: {
  employee: {
    employee_no: string;
    full_name: string;
    email: string;
    joining_date: string;
    bank_account_masked?: string | null;
  };
  departmentName: string;
  designationTitle: string;
  branchName: string;
  run: HrPayrollRun;
  item: HrPayrollItem;
}): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const earningsRows = opts.item.earnings
    .map(
      (e) =>
        `<tr><td>${esc(e.name)} (${esc(e.code)})</td><td style="text-align:right">₹${e.amount_inr.toLocaleString("en-IN")}</td></tr>`,
    )
    .join("");
  const dedRows = opts.item.deductions.length
    ? opts.item.deductions
        .map(
          (d) =>
            `<tr><td>${esc(d.name)} (${esc(d.code)})</td><td style="text-align:right">₹${d.amount_inr.toLocaleString("en-IN")}</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="2" style="color:#64748b">No deductions recorded</td></tr>`;

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Payslip ${esc(opts.run.period_label)} - ${esc(opts.employee.full_name)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 28px; }
  .box { border: 1px solid #cbd5e1; border-radius: 12px; padding: 20px; max-width: 760px; margin: 0 auto; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  th, td { border-bottom: 1px solid #e2e8f0; padding: 8px 6px; text-align: left; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 8px 18px; font-size: 13px; margin: 14px 0; }
  .tot { background: #f8fafc; font-weight: 700; }
  .note { margin-top: 16px; padding: 10px; border: 1px dashed #94a3b8; border-radius: 8px; font-size: 11px; color: #475569; }
</style></head>
<body><div class="box">
  <h2 style="margin:0">Chrysalis High · Salary Payslip</h2>
  <p style="margin:4px 0 0;color:#475569;font-size:13px">${esc(opts.branchName)} · Period: ${esc(opts.run.period_label)} · Run ${esc(opts.run.run_code)} (${esc(opts.run.status)})</p>
  <div class="meta">
    <div><strong>Employee:</strong> ${esc(opts.employee.full_name)}</div>
    <div><strong>Employee ID:</strong> ${esc(opts.employee.employee_no)}</div>
    <div><strong>Department:</strong> ${esc(opts.departmentName)}</div>
    <div><strong>Designation:</strong> ${esc(opts.designationTitle)}</div>
    <div><strong>Working / Payable Days:</strong> ${opts.item.working_days} / ${opts.item.payable_days}</div>
    <div><strong>LWP / Unpaid Days:</strong> ${opts.item.lwp_days}</div>
  </div>
  <table><thead><tr><th>Earnings</th><th style="text-align:right">Amount (INR)</th></tr></thead><tbody>${earningsRows}<tr class="tot"><td>Gross Earnings</td><td style="text-align:right">₹${opts.item.gross_pay_inr.toLocaleString("en-IN")}</td></tr></tbody></table>
  <table><thead><tr><th>Deductions</th><th style="text-align:right">Amount (INR)</th></tr></thead><tbody>${dedRows}<tr class="tot"><td>Total Deductions</td><td style="text-align:right">₹${opts.item.total_deductions_inr.toLocaleString("en-IN")}</td></tr></tbody></table>
  <table><tbody><tr class="tot"><td>Net Pay</td><td style="text-align:right">₹${opts.item.net_pay_inr.toLocaleString("en-IN")}</td></tr></tbody></table>
  <div class="note">${esc(opts.run.policy_disclaimer)}<br/>Powered by SCHOLISA ERP</div>
</div></body></html>`;
}

export function getPayrollReportsBundle(
  opts: {
    branchId?: string | null;
    runId?: string;
    actor?: HrActorContext;
  } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: [
      "hr_view_compensation",
      "hr_manage_payroll",
      "hr_approve_payroll",
      "hr_view_analytics",
    ],
  });
  const db = erpRepo.getDatabase();
  const runs = (db.tables.hr_payroll_runs ?? []).filter((r) => {
    if (r.branch_id === null) return erpRepo.getAuthorizedBranchIds(actor.userId) === null;
    if (!erpRepo.canAccessBranch(actor.userId, r.branch_id)) return false;
    if (opts.branchId && opts.branchId !== "all" && r.branch_id !== opts.branchId) return false;
    return true;
  });
  const selectedRun =
    (opts.runId ? runs.find((r) => r.id === opts.runId) : undefined) ??
    runs.find((r) => r.status === "Finalised" || r.status === "Paid") ??
    runs[0] ??
    null;

  const items = selectedRun
    ? (db.tables.hr_payroll_items ?? []).filter((i) => i.run_id === selectedRun.id)
    : [];
  const deptMap = new Map(db.tables.departments.map((d) => [d.id, d.name]));
  const branchMap = new Map(
    db.tables.campuses.map((b) => [b.id, b.name.replace("Chrysalis High · ", "")]),
  );

  // 1. Monthly Payroll Register
  const monthlyRegister = items;

  // 2. Department Cost Breakdown
  const deptBuckets = new Map<
    string,
    { department: string; count: number; gross: number; deductions: number; net: number }
  >();
  for (const item of items) {
    const name = deptMap.get(item.department_id) ?? "General";
    const row = deptBuckets.get(name) ?? {
      department: name,
      count: 0,
      gross: 0,
      deductions: 0,
      net: 0,
    };
    row.count += 1;
    row.gross += item.gross_pay_inr;
    row.deductions += item.total_deductions_inr;
    row.net += item.net_pay_inr;
    deptBuckets.set(name, row);
  }
  const departmentBreakdown = [...deptBuckets.values()];

  // 3. Branch Payroll Summary
  const branchBuckets = new Map<
    string,
    { branch: string; count: number; gross: number; deductions: number; net: number }
  >();
  for (const item of items) {
    const name = branchMap.get(item.branch_id) ?? item.branch_id;
    const row = branchBuckets.get(name) ?? {
      branch: name,
      count: 0,
      gross: 0,
      deductions: 0,
      net: 0,
    };
    row.count += 1;
    row.gross += item.gross_pay_inr;
    row.deductions += item.total_deductions_inr;
    row.net += item.net_pay_inr;
    branchBuckets.set(name, row);
  }
  const branchSummary = [...branchBuckets.values()];

  // 4. Earnings vs Deductions Component Summary
  const compMap = new Map<
    string,
    { code: string; name: string; kind: "earning" | "deduction"; totalInr: number }
  >();
  for (const item of items) {
    for (const e of item.earnings) {
      const k = `E:${e.code}`;
      const row = compMap.get(k) ?? { code: e.code, name: e.name, kind: "earning", totalInr: 0 };
      row.totalInr += e.amount_inr;
      compMap.set(k, row);
    }
    for (const d of item.deductions) {
      const k = `D:${d.code}`;
      const row = compMap.get(k) ?? { code: d.code, name: d.name, kind: "deduction", totalInr: 0 };
      row.totalInr += d.amount_inr;
      compMap.set(k, row);
    }
  }
  const componentSummary = [...compMap.values()];

  // 5. LWP & Attendance Deduction Summary
  const lwpSummary = items.filter((i) => i.lwp_days > 0 || i.lwp_deduction_inr > 0);

  // 6. Salary Revision History
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const revisionHistory = (db.tables.hr_comp_profiles ?? [])
    .filter((p) => empMap.has(p.employee_id))
    .flatMap((p) =>
      p.revision_history.map((rev) => ({
        employeeNo: empMap.get(p.employee_id)?.employee_no ?? "—",
        employeeName: empMap.get(p.employee_id)?.full_name ?? "—",
        effectiveFrom: rev.effective_from,
        previousGross: rev.previous_gross_inr,
        newGross: rev.new_gross_inr,
        reason: rev.reason,
        changedBy: rev.changed_by,
      })),
    );

  // 7. Reversal & Adjustment Audit
  const reversalAndAdjustmentAudit = runs.filter(
    (r) => r.status === "Reversed" || r.run_type === "adjustment" || r.run_type === "reversal",
  );

  return {
    selectedRun,
    runs,
    monthlyRegister,
    departmentBreakdown,
    branchSummary,
    componentSummary,
    lwpSummary,
    revisionHistory,
    reversalAndAdjustmentAudit,
  };
}

export function exportPayrollReportCsv(
  reportKey:
    "register" | "department" | "branch" | "components" | "lwp" | "revisions" | "reversals",
  bundle: ReturnType<typeof getPayrollReportsBundle>,
): { filename: string; csv: string } {
  const code = bundle.selectedRun?.run_code ?? "payroll";
  switch (reportKey) {
    case "register":
      return {
        filename: `${code}-register.csv`,
        csv: toSanitizedCsv(
          [
            "Employee ID",
            "Employee Name",
            "Pay Month",
            "Working Days",
            "Payable Days",
            "LWP Days",
            "Gross (INR)",
            "Deductions (INR)",
            "Net Pay (INR)",
            "Status",
          ],
          bundle.monthlyRegister.map((i) => [
            i.employee_no,
            i.employee_name,
            i.pay_month,
            i.working_days,
            i.payable_days,
            i.lwp_days,
            i.gross_pay_inr,
            i.total_deductions_inr,
            i.net_pay_inr,
            i.payment_status,
          ]),
        ),
      };
    case "department":
      return {
        filename: `${code}-department-cost.csv`,
        csv: toSanitizedCsv(
          ["Department", "Employees", "Gross (INR)", "Deductions (INR)", "Net Pay (INR)"],
          bundle.departmentBreakdown.map((r) => [
            r.department,
            r.count,
            r.gross,
            r.deductions,
            r.net,
          ]),
        ),
      };
    case "branch":
      return {
        filename: `${code}-branch-summary.csv`,
        csv: toSanitizedCsv(
          ["Branch", "Employees", "Gross (INR)", "Deductions (INR)", "Net Pay (INR)"],
          bundle.branchSummary.map((r) => [r.branch, r.count, r.gross, r.deductions, r.net]),
        ),
      };
    case "components":
      return {
        filename: `${code}-components.csv`,
        csv: toSanitizedCsv(
          ["Code", "Component", "Kind", "Total Amount (INR)"],
          bundle.componentSummary.map((r) => [r.code, r.name, r.kind, r.totalInr]),
        ),
      };
    case "lwp":
      return {
        filename: `${code}-lwp-deductions.csv`,
        csv: toSanitizedCsv(
          ["Employee ID", "Name", "Working Days", "LWP Days", "LWP Deduction (INR)"],
          bundle.lwpSummary.map((i) => [
            i.employee_no,
            i.employee_name,
            i.working_days,
            i.lwp_days,
            i.lwp_deduction_inr,
          ]),
        ),
      };
    case "revisions":
      return {
        filename: `salary-revision-history.csv`,
        csv: toSanitizedCsv(
          [
            "Employee ID",
            "Employee",
            "Effective From",
            "Previous Gross",
            "New Gross",
            "Reason",
            "Changed By",
          ],
          bundle.revisionHistory.map((r) => [
            r.employeeNo,
            r.employeeName,
            r.effectiveFrom,
            r.previousGross,
            r.newGross,
            r.reason,
            r.changedBy,
          ]),
        ),
      };
    case "reversals":
      return {
        filename: `payroll-reversal-adjustment-audit.csv`,
        csv: toSanitizedCsv(
          ["Run Code", "Type", "Pay Month", "Status", "Net Amount (INR)", "Reason / Notes"],
          bundle.reversalAndAdjustmentAudit.map((r) => [
            r.run_code,
            r.run_type,
            r.pay_month,
            r.status,
            r.total_net_inr,
            r.reversal_reason ?? r.notes ?? "",
          ]),
        ),
      };
  }
}

/* ---------------- CEO Executive Finalized Payroll Snapshot ---------------- */

export function computeFinalizedPayrollSnapshot(opts: { branchScope: string[] }): {
  hasFinalizedPayroll: boolean;
  finalizedRunsCount: number;
  latestPayMonth: string | null;
  totalGrossInr: number;
  totalDeductionsInr: number;
  totalNetInr: number;
  paidRunsCount: number;
  byBranch: Array<{ branchId: string; grossInr: number; netInr: number; employeesCount: number }>;
} {
  const db = erpRepo.getDatabase();
  const scopeSet = new Set(opts.branchScope);
  const finalizedRuns = (db.tables.hr_payroll_runs ?? []).filter(
    (r) =>
      (r.status === "Finalised" || r.status === "Paid") &&
      (r.branch_id === null || scopeSet.has(r.branch_id)),
  );
  if (finalizedRuns.length === 0) {
    return {
      hasFinalizedPayroll: false,
      finalizedRunsCount: 0,
      latestPayMonth: null,
      totalGrossInr: 0,
      totalDeductionsInr: 0,
      totalNetInr: 0,
      paidRunsCount: 0,
      byBranch: [],
    };
  }
  const runIds = new Set(finalizedRuns.map((r) => r.id));
  const scopedItems = (db.tables.hr_payroll_items ?? []).filter(
    (i) => runIds.has(i.run_id) && scopeSet.has(i.branch_id),
  );
  const byBranchMap = new Map<
    string,
    { branchId: string; grossInr: number; netInr: number; employeesCount: number }
  >();
  for (const item of scopedItems) {
    const b = byBranchMap.get(item.branch_id) ?? {
      branchId: item.branch_id,
      grossInr: 0,
      netInr: 0,
      employeesCount: 0,
    };
    b.grossInr += item.gross_pay_inr;
    b.netInr += item.net_pay_inr;
    b.employeesCount += 1;
    byBranchMap.set(item.branch_id, b);
  }
  const sortedMonths = [...finalizedRuns].map((r) => r.pay_month).sort();
  return {
    hasFinalizedPayroll: true,
    finalizedRunsCount: finalizedRuns.length,
    latestPayMonth: sortedMonths[sortedMonths.length - 1] ?? null,
    totalGrossInr: scopedItems.reduce((s, i) => s + i.gross_pay_inr, 0),
    totalDeductionsInr: scopedItems.reduce((s, i) => s + i.total_deductions_inr, 0),
    totalNetInr: scopedItems.reduce((s, i) => s + i.net_pay_inr, 0),
    paidRunsCount: finalizedRuns.filter((r) => r.status === "Paid").length,
    byBranch: [...byBranchMap.values()],
  };
}
