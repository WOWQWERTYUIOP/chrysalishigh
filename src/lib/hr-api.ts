import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import { ORG_ID, makeUuid } from "@/lib/storage/seed";
import type {
  AppRole,
  Branch,
  CandidateStage,
  Department,
  Designation,
  EmployeeCategory,
  EmployeeEmergencyContact,
  EmployeePriorEmployment,
  EmployeeStatus,
  EmployeeTransportMeta,
  EmploymentType,
  HrEmployee,
  HrEmployeeDocument,
  HrExitCase,
  HrLeaveRequest,
  HrOnboardingChecklist,
  HrTrainingProgram,
  HrTrainingRecord,
  LeaveStatus,
  OpeningStatus,
  RecruitmentCandidate,
  RecruitmentInterviewLog,
  RecruitmentOpening,
  StaffAppraisal,
  StaffAppraisalObjective,
  StaffMemberRow,
  StoredAttachmentMeta,
} from "@/lib/storage/types";
import {
  getEmployeeComputedAttendancePct,
  getTodaySchoolIso,
  applyLeaveRequest,
  decideLeaveStep,
} from "./hr-attendance-leave";
import { computeFinalizedPayrollSnapshot, listEmployeePayslips } from "./hr-payroll-engine";
import {
  assertHrPermission,
  assertSelfOrHrPermission,
  filterHrByBranch,
  getHrActorIdentity,
  getHrConfigSnapshot,
  isEmployeeActiveForAssignment,
  isEmployeeSeparated,
  pushHrEmployeeHistory,
  resolveEmployeeForUser,
  toSanitizedCsv,
  type HrActorContext,
} from "./hr-shared";

export * from "./hr-shared";
export * from "./hr-attendance-leave";
export * from "./hr-payroll-engine";

export const hrQk = {
  overview: (userId?: string | null, branchId?: string | null) =>
    ["hr", "overview", userId ?? "anon", branchId ?? "all"] as const,
  employees: (userId?: string | null, branchId?: string | null) =>
    ["hr", "employees", userId ?? "anon", branchId ?? "all"] as const,
  employeeDetail: (employeeId: string) => ["hr", "employee-detail", employeeId] as const,
  departments: (branchId?: string | null) => ["hr", "departments", branchId ?? "all"] as const,
  leaves: (userId?: string | null, branchId?: string | null) =>
    ["hr", "leaves", userId ?? "anon", branchId ?? "all"] as const,
  leaveBalances: (employeeId: string) => ["hr", "leave-balances", employeeId] as const,
  attendance: (userId?: string | null, branchId?: string | null, date?: string | null) =>
    ["hr", "attendance", userId ?? "anon", branchId ?? "all", date ?? "all"] as const,
  attendanceReports: (branchId?: string | null, month?: string | null, date?: string | null) =>
    ["hr", "attendance-reports", branchId ?? "all", month ?? "", date ?? ""] as const,
  recruitment: (userId?: string | null, branchId?: string | null) =>
    ["hr", "recruitment", userId ?? "anon", branchId ?? "all"] as const,
  appraisals: (userId?: string | null, branchId?: string | null) =>
    ["hr", "appraisals", userId ?? "anon", branchId ?? "all"] as const,
  compProfiles: (userId?: string | null, branchId?: string | null) =>
    ["hr", "comp-profiles", userId ?? "anon", branchId ?? "all"] as const,
  payrollRuns: (userId?: string | null, branchId?: string | null) =>
    ["hr", "payroll-runs", userId ?? "anon", branchId ?? "all"] as const,
  payrollReports: (branchId?: string | null, runId?: string | null) =>
    ["hr", "payroll-reports", branchId ?? "all", runId ?? ""] as const,
  training: (userId?: string | null, branchId?: string | null) =>
    ["hr", "training", userId ?? "anon", branchId ?? "all"] as const,
  documents: (userId?: string | null, branchId?: string | null) =>
    ["hr", "documents", userId ?? "anon", branchId ?? "all"] as const,
  onboarding: (employeeId?: string | null) => ["hr", "onboarding", employeeId ?? "all"] as const,
  exitCases: (userId?: string | null, branchId?: string | null) =>
    ["hr", "exit-cases", userId ?? "anon", branchId ?? "all"] as const,
  config: () => ["hr", "config"] as const,
  selfService: (userId?: string | null) => ["hr", "self-service", userId ?? "anon"] as const,
  transportRoster: (branchId?: string | null, date?: string | null) =>
    ["hr", "transport-roster", branchId ?? "all", date ?? "today"] as const,
};

export const CANONICAL_CANDIDATE_STAGES: CandidateStage[] = [
  "Applied",
  "Screening",
  "Shortlisted",
  "Interview Scheduled",
  "Interview Completed",
  "Selected",
  "Offer Sent",
  "Offer Accepted",
  "Joined",
  "Rejected",
  "Withdrawn",
];

const LEGACY_STAGE_MAP: Record<string, CandidateStage> = {
  "Demo Class": "Interview Scheduled",
  "Final Interview": "Interview Completed",
  Onboarded: "Joined",
  Declined: "Withdrawn",
};

export function normalizeCandidateStage(stage: CandidateStage): CandidateStage {
  return LEGACY_STAGE_MAP[stage] ?? stage;
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function initializeEmployeeLeaveBalances(
  db: ReturnType<typeof erpRepo.getDatabase>,
  emp: HrEmployee,
  now: string,
) {
  const cfg = db.tables.hr_configs?.[0] ?? getHrConfigSnapshot();
  const ay = db.organisation?.academic_year || "2026-27";
  const balances = (db.tables.hr_leave_balances ??= []);
  for (const cat of cfg.leave_categories.filter((c) => c.active)) {
    const exists = balances.some(
      (b) => b.employee_id === emp.id && b.academic_year === ay && b.leave_code === cat.code,
    );
    if (!exists) {
      balances.push({
        id: makeUuid(),
        employee_id: emp.id,
        branch_id: emp.branch_id,
        academic_year: ay,
        leave_code: cat.code,
        leave_name: cat.name,
        allocated_days: cat.annual_entitlement_days,
        carried_forward_days: 0,
        accrued_days: cat.annual_entitlement_days,
        used_days: 0,
        pending_days: 0,
        lwp_days: 0,
        updated_at: now,
      });
    }
  }
}

function createDefaultOnboardingTasks(employee: HrEmployee): HrOnboardingChecklist["tasks"] {
  return [
    {
      id: makeUuid(),
      title: "Collect Government ID, Qualification Certificates & PAN",
      category: "Documentation",
      assigned_to: "HR Operations",
      completed: false,
      completed_at: null,
      completed_by: null,
    },
    {
      id: makeUuid(),
      title: "Background Verification & Child Protection Clearance",
      category: "Verification",
      assigned_to: "HR & Compliance",
      completed: false,
      completed_at: null,
      completed_by: null,
    },
    {
      id: makeUuid(),
      title: "Provision Chrysalis Connect Login & ID Card",
      category: "IT & Access",
      assigned_to: "Campus Admin / IT",
      completed: Boolean(employee.user_id),
      completed_at: employee.user_id ? employee.created_at : null,
      completed_by: employee.user_id ? "System" : null,
    },
    {
      id: makeUuid(),
      title: "School Policy & Safety Orientation",
      category: "Induction",
      assigned_to: employee.reporting_manager || "Principal",
      completed: false,
      completed_at: null,
      completed_by: null,
    },
    {
      id: makeUuid(),
      title: "Department & Timetable / Duty Handover",
      category: "Department",
      assigned_to: employee.reporting_manager || "Department Head",
      completed: false,
      completed_at: null,
      completed_by: null,
    },
  ];
}

function createDefaultExitHandoverItems(emp: HrEmployee): HrExitCase["handover_items"] {
  return [
    {
      id: makeUuid(),
      label:
        emp.category === "Teaching"
          ? "Class register, lesson plans, and student assessment handover"
          : "Department files and operational duties handover",
      department: "Academics / Department",
      completed: false,
      verified_by: null,
      verified_at: null,
    },
    {
      id: makeUuid(),
      label: "Laptop, ID badge, keys, and school property return",
      department: "Campus Admin & Security",
      completed: false,
      verified_by: null,
      verified_at: null,
    },
    {
      id: makeUuid(),
      label: "Library books & resource clearance",
      department: "Library",
      completed: false,
      verified_by: null,
      verified_at: null,
    },
    {
      id: makeUuid(),
      label: "Finance & advance settlement clearance",
      department: "Accounts & Payroll",
      completed: false,
      verified_by: null,
      verified_at: null,
    },
  ];
}

function unassignInactiveOrTransferredEmployee(
  db: ReturnType<typeof erpRepo.getDatabase>,
  emp: HrEmployee,
  linkedUserId: string | null,
  prevBranchId: string | null,
) {
  const nonAssignable = !isEmployeeActiveForAssignment(emp.status);
  const transferredBranch = Boolean(prevBranchId && prevBranchId !== emp.branch_id);
  if (!nonAssignable && !transferredBranch) return;

  if (linkedUserId) {
    db.tables.classes = db.tables.classes.map((c) =>
      c.class_teacher_id === linkedUserId && (nonAssignable || c.campus_id !== emp.branch_id)
        ? { ...c, class_teacher_id: null }
        : c,
    );
    if (nonAssignable) {
      db.tables.teacher_assignments = (db.tables.teacher_assignments ?? []).filter(
        (ta) => ta.teacher_id !== linkedUserId,
      );
    }
  }
}

/* ---------------- Branches, Directory & Authoritative Employee Master ---------------- */

export async function getHrBranches(userId?: string | null): Promise<Branch[]> {
  const actor = assertHrPermission({
    actor: { userId },
    permission: ["hr_view_directory", "hr_view_analytics", "hr_manage_employees"],
  });
  return erpRepo.getAccessibleBranches(actor.userId);
}

export async function listHrDirectory(
  opts: {
    userId?: string | null;
    branchId?: string | null;
    roles?: AppRole[];
    includeSeparated?: boolean;
  } = {},
) {
  const actor = assertHrPermission({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: ["hr_view_directory", "hr_manage_employees", "hr_view_analytics"],
  });
  const db = erpRepo.getDatabase();
  const branches = erpRepo.getAccessibleBranches(actor.userId);
  const includeSep = opts.includeSeparated ?? true;
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId)
    .filter((e) => includeSep || isEmployeeActiveForAssignment(e.status))
    .map((e) => {
      const computedPct = getEmployeeComputedAttendancePct(e.id);
      return computedPct !== null ? { ...e, attendance_pct: computedPct } : e;
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  return {
    branches,
    employees,
    departments: db.tables.departments,
    designations: db.tables.designations,
    config: getHrConfigSnapshot(),
  };
}

export async function listAssignableEmployees(branchId?: string | null, actorCtx?: HrActorContext) {
  const actor = assertHrPermission({
    actor: actorCtx,
    permission: ["hr_view_directory", "hr_manage_employees", "hr_manage_attendance"],
  });
  const db = erpRepo.getDatabase();
  return filterHrByBranch(db.tables.hr_employees, actor.userId, branchId)
    .filter((e) => isEmployeeActiveForAssignment(e.status))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
}

export async function getHrEmployeeDetail(employeeId: string, actorCtx?: HrActorContext) {
  const { roles, employee, isSelf } = assertSelfOrHrPermission({
    employeeId,
    hrPermission: ["hr_view_directory", "hr_manage_employees", "hr_view_analytics"],
    actor: actorCtx,
  });

  const db = erpRepo.getDatabase();
  const canViewComp =
    isSelf ||
    hasRolePermission(roles, "hr_view_compensation") ||
    hasRolePermission(roles, "hr_manage_payroll") ||
    hasRolePermission(roles, "hr_approve_payroll");

  const history = (db.tables.hr_employee_histories ?? [])
    .filter((h) => h.employee_id === employee.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const onboarding =
    (db.tables.hr_onboarding_checklists ?? []).find((o) => o.employee_id === employee.id) ?? null;
  const exitCase =
    (db.tables.hr_exit_cases ?? []).find((x) => x.employee_id === employee.id) ?? null;
  const recentLogs = (db.tables.hr_attendance_logs ?? [])
    .filter((l) => l.employee_id === employee.id)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 30);
  const ay = db.organisation?.academic_year || "2026-27";
  const leaveBalances = (db.tables.hr_leave_balances ?? []).filter(
    (b) => b.employee_id === employee.id && b.academic_year === ay,
  );
  const leaves = db.tables.hr_leave_requests
    .filter((l) => l.employee_id === employee.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const compProfile = canViewComp
    ? ((db.tables.hr_comp_profiles ?? []).find((p) => p.employee_id === employee.id) ?? null)
    : null;
  const appraisals = db.tables.staff_appraisals
    .filter((a) => a.employee_id === employee.id)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const trainingRecords = (db.tables.hr_training_records ?? []).filter(
    (t) => t.employee_id === employee.id,
  );
  const trainingPrograms = db.tables.hr_training_programs ?? [];
  const documents = (db.tables.hr_employee_documents ?? [])
    .filter((d) => d.employee_id === employee.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    employee,
    attendancePct: getEmployeeComputedAttendancePct(employee.id),
    department: db.tables.departments.find((d) => d.id === employee.department_id) ?? null,
    designation: db.tables.designations.find((d) => d.id === employee.designation_id) ?? null,
    branch: db.tables.campuses.find((b) => b.id === employee.branch_id) ?? null,
    history,
    onboarding,
    exitCase,
    recentLogs,
    leaveBalances,
    leaves,
    compProfile,
    appraisals,
    trainingRecords,
    trainingPrograms,
    documents,
  };
}

export async function saveHrEmployee(input: {
  id?: string;
  userId?: string | null;
  actor?: HrActorContext;
  branch_id: string;
  department_id: string;
  designation_id: string;
  employee_no: string;
  full_name: string;
  email: string;
  phone: string;
  gender?: string | null;
  category?: EmployeeCategory;
  employment_type: EmploymentType;
  status: EmployeeStatus;
  joining_date: string;
  probation_end_date?: string | null;
  contract_end_date?: string | null;
  confirmation_date?: string | null;
  last_working_day?: string | null;
  reporting_manager: string;
  qualification: string;
  certifications?: string[];
  subject_specialization?: string | null;
  dob?: string | null;
  address?: string | null;
  emergency_contact?: EmployeeEmergencyContact | null;
  prior_employment?: EmployeePriorEmployment[];
  bank_account_masked?: string | null;
  bank_ifsc?: string | null;
  tax_id_masked?: string | null;
  access_active?: boolean;
  transport_meta?: EmployeeTransportMeta | null;
  monthly_ctc_inr: number;
  leave_balance_days: number;
}): Promise<HrEmployee> {
  const actor = assertHrPermission({
    actor: input.actor ?? (input.userId ? { userId: input.userId } : undefined),
    permission: "hr_manage_employees",
    branchId: input.branch_id,
  });

  const empNoNorm = input.employee_no.trim().toUpperCase();
  const emailNorm = input.email.trim().toLowerCase();
  if (!empNoNorm) throw new Error("Employee ID is required.");
  if (!emailNorm || !emailNorm.includes("@")) throw new Error("Valid official email is required.");
  if (!input.full_name.trim()) throw new Error("Full name is required.");

  const now = new Date().toISOString();
  const todayIso = getTodaySchoolIso();
  let saved!: HrEmployee;

  erpRepo.updateDatabase((db) => {
    // Uniqueness checks across employee_no and email
    const dupEmpNo = db.tables.hr_employees.find(
      (e) => e.id !== input.id && e.employee_no.trim().toUpperCase() === empNoNorm,
    );
    if (dupEmpNo) {
      throw new Error(
        `Duplicate Employee ID "${empNoNorm}" already assigned to ${dupEmpNo.full_name}.`,
      );
    }
    const dupEmail = db.tables.hr_employees.find(
      (e) => e.id !== input.id && e.email.trim().toLowerCase() === emailNorm,
    );
    if (dupEmail) {
      throw new Error(`Email "${emailNorm}" already belongs to employee ${dupEmail.employee_no}.`);
    }

    let existing: HrEmployee | null = null;
    if (input.id) {
      const idx = db.tables.hr_employees.findIndex((e) => e.id === input.id);
      if (idx >= 0) {
        existing = db.tables.hr_employees[idx]!;
        if (!erpRepo.canAccessBranch(actor.userId, existing.branch_id)) {
          throw new Error("Cross-branch employee update denied.");
        }
        const { actor: _a, userId: _u, ...empPatch } = input;
        saved = {
          ...existing,
          ...empPatch,
          employee_no: empNoNorm,
          full_name: empPatch.full_name.trim(),
          email: emailNorm,
          phone: empPatch.phone.trim(),
          subject_specialization: input.subject_specialization ?? null,
          access_active:
            input.access_active ??
            (isEmployeeSeparated(input.status) ? false : (existing.access_active ?? true)),
          updated_at: now,
        };
        db.tables.hr_employees[idx] = saved;
      }
    }

    if (!saved) {
      saved = {
        id: makeUuid(),
        organisation_id: ORG_ID,
        branch_id: input.branch_id,
        department_id: input.department_id,
        designation_id: input.designation_id,
        user_id: null,
        staff_member_id: null,
        employee_no: empNoNorm,
        full_name: input.full_name.trim(),
        email: emailNorm,
        phone: input.phone.trim(),
        gender: input.gender ?? null,
        category: input.category ?? "Teaching",
        employment_type: input.employment_type,
        status: input.status,
        joining_date: input.joining_date,
        probation_end_date: input.probation_end_date ?? null,
        contract_end_date: input.contract_end_date ?? null,
        confirmation_date: input.confirmation_date ?? null,
        last_working_day: input.last_working_day ?? null,
        reporting_manager: input.reporting_manager.trim(),
        qualification: input.qualification.trim(),
        certifications: input.certifications ?? [],
        subject_specialization: input.subject_specialization ?? null,
        dob: input.dob ?? null,
        address: input.address ?? null,
        emergency_contact: input.emergency_contact ?? null,
        prior_employment: input.prior_employment ?? [],
        bank_account_masked: input.bank_account_masked ?? null,
        bank_ifsc: input.bank_ifsc ?? null,
        tax_id_masked: input.tax_id_masked ?? null,
        access_active: !isEmployeeSeparated(input.status),
        transport_meta: input.transport_meta ?? null,
        monthly_ctc_inr: input.monthly_ctc_inr,
        leave_balance_days: input.leave_balance_days,
        attendance_pct: 0,
        last_appraisal_rating: null,
        created_at: now,
        updated_at: now,
      };
      db.tables.hr_employees.push(saved);
      initializeEmployeeLeaveBalances(db, saved, now);
      pushHrEmployeeHistory(db, {
        employee_id: saved.id,
        branch_id: saved.branch_id,
        event_type: "hired",
        effective_date: saved.joining_date || todayIso,
        title: `Employee master created (${saved.employee_no})`,
        details: `${saved.full_name} joined as ${saved.employment_type} (${saved.category ?? "Staff"})`,
        previous_value: null,
        new_value: saved.status,
        actor_user_id: actor.userId,
        actor_name: actor.actorName,
      });
    } else if (existing) {
      if (existing.status !== saved.status) {
        pushHrEmployeeHistory(db, {
          employee_id: saved.id,
          branch_id: saved.branch_id,
          event_type: isEmployeeSeparated(saved.status) ? "separated" : "status_change",
          effective_date: saved.last_working_day || todayIso,
          title: `Status changed: ${existing.status} → ${saved.status}`,
          details: `Employee status updated by ${actor.actorName}`,
          previous_value: existing.status,
          new_value: saved.status,
          actor_user_id: actor.userId,
          actor_name: actor.actorName,
        });
      }
      if (existing.branch_id !== saved.branch_id) {
        pushHrEmployeeHistory(db, {
          employee_id: saved.id,
          branch_id: saved.branch_id,
          event_type: "branch_transfer",
          effective_date: todayIso,
          title: "Campus / branch transfer recorded",
          details: `Transferred branch by ${actor.actorName}`,
          previous_value: existing.branch_id,
          new_value: saved.branch_id,
          actor_user_id: actor.userId,
          actor_name: actor.actorName,
        });
      }
      if (
        existing.designation_id !== saved.designation_id ||
        existing.department_id !== saved.department_id
      ) {
        pushHrEmployeeHistory(db, {
          employee_id: saved.id,
          branch_id: saved.branch_id,
          event_type: "role_change",
          effective_date: todayIso,
          title: "Department / designation updated",
          details: `Assignment updated by ${actor.actorName}`,
          previous_value: `${existing.department_id}/${existing.designation_id}`,
          new_value: `${saved.department_id}/${saved.designation_id}`,
          actor_user_id: actor.userId,
          actor_name: actor.actorName,
        });
      }
    }

    // Bidirectional identity linkage with users, staff_members, profiles, and user_roles
    const prevEmailNorm = existing?.email.trim().toLowerCase();
    const matchedUser = db.users.find(
      (u) =>
        (saved.user_id && u.id === saved.user_id) ||
        u.email.trim().toLowerCase() === emailNorm ||
        (prevEmailNorm && u.email.trim().toLowerCase() === prevEmailNorm),
    );
    const staffIdx = db.tables.staff_members.findIndex(
      (sm) =>
        (saved.staff_member_id && sm.id === saved.staff_member_id) ||
        (saved.user_id && sm.user_id === saved.user_id) ||
        sm.employee_id === saved.id ||
        (empNoNorm && sm.employee_no?.trim().toUpperCase() === empNoNorm) ||
        (emailNorm && sm.email?.trim().toLowerCase() === emailNorm) ||
        (prevEmailNorm && sm.email?.trim().toLowerCase() === prevEmailNorm),
    );

    let linkedUserId = saved.user_id ?? matchedUser?.id ?? null;
    let prevStaffCampus: string | null = existing?.branch_id ?? null;

    if (staffIdx >= 0) {
      const prevStaff = db.tables.staff_members[staffIdx]!;
      prevStaffCampus = prevStaffCampus ?? prevStaff.campus_id;
      linkedUserId = linkedUserId ?? prevStaff.user_id ?? null;
      db.tables.staff_members[staffIdx] = {
        ...prevStaff,
        campus_id: saved.branch_id,
        user_id: linkedUserId,
        employee_id: saved.id,
        full_name: saved.full_name,
        email: saved.email,
        phone: saved.phone,
        employee_no: saved.employee_no,
        department_id: saved.department_id,
        designation_id: saved.designation_id,
        subject: saved.subject_specialization ?? prevStaff.subject,
        status: saved.status,
        updated_at: now,
      };
      saved.staff_member_id = prevStaff.id;
    } else if (saved.category === "Teaching" || linkedUserId) {
      const newStaff: StaffMemberRow = {
        id: makeUuid(),
        campus_id: saved.branch_id,
        user_id: linkedUserId,
        employee_id: saved.id,
        full_name: saved.full_name,
        email: saved.email,
        role: saved.category === "Teaching" ? "Teacher" : (saved.category ?? "Staff"),
        phone: saved.phone,
        employee_no: saved.employee_no,
        department_id: saved.department_id,
        designation_id: saved.designation_id,
        subject: saved.subject_specialization,
        status: saved.status,
        access_active: saved.access_active ?? true,
        is_portal_demo: false,
        created_at: now,
        updated_at: now,
      };
      db.tables.staff_members.push(newStaff);
      saved.staff_member_id = newStaff.id;
    }

    if (linkedUserId) {
      saved.user_id = linkedUserId;
      const profIdx = db.tables.profiles.findIndex((p) => p.id === linkedUserId);
      if (profIdx >= 0) {
        db.tables.profiles[profIdx] = {
          ...db.tables.profiles[profIdx]!,
          full_name: saved.full_name,
          campus_id: saved.branch_id,
          updated_at: now,
        };
      }
      if (existing && existing.branch_id !== saved.branch_id) {
        db.tables.user_roles = db.tables.user_roles.map((r) =>
          r.user_id === linkedUserId &&
          r.role !== "system_admin" &&
          r.role !== "ceo" &&
          r.authorized_branch_ids !== null
            ? { ...r, campus_id: saved.branch_id, authorized_branch_ids: [saved.branch_id] }
            : r,
        );
      }
    }

    const empIdx = db.tables.hr_employees.findIndex((e) => e.id === saved.id);
    if (empIdx >= 0) db.tables.hr_employees[empIdx] = saved;

    unassignInactiveOrTransferredEmployee(db, saved, linkedUserId, existing?.branch_id ?? null);
  });

  erpRepo.recordAuditLog({
    branch_id: saved.branch_id,
    entity_type: "hr_employee",
    entity_id: saved.id,
    action: input.id ? "employee_updated" : "employee_created",
    summary: `${saved.employee_no} (${saved.full_name}) saved by ${actor.actorName} — status: ${saved.status}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return saved;
}

/* ---------------- Onboarding Checklists & Controlled Exit Management ---------------- */

export async function getOrCreateOnboardingChecklist(
  employeeId: string,
  actorCtx?: HrActorContext,
): Promise<HrOnboardingChecklist> {
  const { employee } = assertSelfOrHrPermission({
    employeeId,
    hrPermission: ["hr_manage_employees", "hr_view_directory"],
    actor: actorCtx,
  });
  const dbSnap = erpRepo.getDatabase();
  const existing = (dbSnap.tables.hr_onboarding_checklists ?? []).find(
    (c) => c.employee_id === employee.id,
  );
  if (existing) return existing;

  const now = new Date().toISOString();
  const created: HrOnboardingChecklist = {
    id: makeUuid(),
    employee_id: employee.id,
    branch_id: employee.branch_id,
    candidate_id: null,
    status: "not_started",
    tasks: createDefaultOnboardingTasks(employee),
    created_at: now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    (db.tables.hr_onboarding_checklists ??= []).unshift(created);
  });
  return created;
}

export async function toggleOnboardingTask(
  input: {
    checklistId: string;
    taskId: string;
    completed: boolean;
    notes?: string;
  },
  actorCtx?: HrActorContext,
): Promise<HrOnboardingChecklist> {
  const snap = (erpRepo.getDatabase().tables.hr_onboarding_checklists ?? []).find(
    (c) => c.id === input.checklistId,
  );
  if (!snap) throw new Error("Onboarding checklist not found.");
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_employees",
    branchId: snap.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: HrOnboardingChecklist;

  erpRepo.updateDatabase((db) => {
    const checklist = (db.tables.hr_onboarding_checklists ?? []).find(
      (c) => c.id === input.checklistId,
    );
    if (!checklist) throw new Error("Onboarding checklist not found.");
    const task = checklist.tasks.find((t) => t.id === input.taskId);
    if (!task) throw new Error("Onboarding task not found.");

    task.completed = input.completed;
    task.completed_at = input.completed ? now : null;
    task.completed_by = input.completed ? actorName : null;
    if (input.notes !== undefined) task.notes = input.notes.trim() || null;

    const doneCount = checklist.tasks.filter((t) => t.completed).length;
    checklist.status =
      doneCount === 0
        ? "not_started"
        : doneCount === checklist.tasks.length
          ? "completed"
          : "in_progress";
    checklist.updated_at = now;
    updated = { ...checklist };
  });

  erpRepo.recordAuditLog({
    branch_id: snap.branch_id,
    entity_type: "hr_onboarding",
    entity_id: updated.id,
    action: "onboarding_task_updated",
    summary: `Onboarding checklist updated (${updated.status}) by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return updated;
}

export async function listExitCases(
  opts: { branchId?: string | null; actor?: HrActorContext } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: ["hr_view_directory", "hr_manage_employees", "hr_view_analytics"],
  });
  const db = erpRepo.getDatabase();
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const exits = filterHrByBranch(db.tables.hr_exit_cases ?? [], actor.userId, opts.branchId).sort(
    (a, b) => b.created_at.localeCompare(a.created_at),
  );
  return { employees, exitCases: exits };
}

export async function submitExitCase(
  input: {
    employee_id: string;
    exit_type: HrExitCase["exit_type"];
    reason: string;
    submitted_on?: string;
    notice_period_days: number;
    proposed_last_working_day: string;
  },
  actorCtx?: HrActorContext,
): Promise<HrExitCase> {
  const { employee, userId, actorName } = assertSelfOrHrPermission({
    employeeId: input.employee_id,
    hrPermission: "hr_manage_employees",
    actor: actorCtx,
  });
  if (!input.reason.trim()) throw new Error("Exit / resignation reason is required.");

  const existingOpen = (erpRepo.getDatabase().tables.hr_exit_cases ?? []).find(
    (x) => x.employee_id === employee.id && x.status !== "cancelled" && x.status !== "completed",
  );
  if (existingOpen) {
    throw new Error(
      `An active exit case (${existingOpen.status}) already exists for ${employee.full_name}.`,
    );
  }

  const now = new Date().toISOString();
  const submittedOn = input.submitted_on || getTodaySchoolIso();
  const exitCase: HrExitCase = {
    id: makeUuid(),
    employee_id: employee.id,
    branch_id: employee.branch_id,
    exit_type: input.exit_type,
    reason: input.reason.trim(),
    submitted_on: submittedOn,
    notice_period_days: Math.max(0, input.notice_period_days),
    proposed_last_working_day: input.proposed_last_working_day,
    approved_last_working_day: null,
    status: "submitted",
    exit_interview_notes: null,
    exit_interview_completed: false,
    handover_items: createDefaultExitHandoverItems(employee),
    access_deactivated: false,
    access_deactivated_at: null,
    access_deactivated_by: null,
    approved_by: null,
    approved_at: null,
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.hr_exit_cases ??= []).unshift(exitCase);
    pushHrEmployeeHistory(db, {
      employee_id: employee.id,
      branch_id: employee.branch_id,
      event_type: "exit_initiated",
      effective_date: submittedOn,
      title: `${input.exit_type} case opened`,
      details: `${input.reason.trim()} · Proposed LWD ${input.proposed_last_working_day}`,
      previous_value: employee.status,
      new_value: "submitted",
      actor_user_id: userId,
      actor_name: actorName,
    });
  });

  erpRepo.recordAuditLog({
    branch_id: employee.branch_id,
    entity_type: "hr_exit_case",
    entity_id: exitCase.id,
    action: "exit_submitted",
    summary: `${input.exit_type} submitted for ${employee.full_name} (Proposed LWD ${input.proposed_last_working_day})`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return exitCase;
}

export async function approveExitCase(
  input: {
    exitCaseId: string;
    approved_last_working_day: string;
  },
  actorCtx?: HrActorContext,
): Promise<HrExitCase> {
  const snap = (erpRepo.getDatabase().tables.hr_exit_cases ?? []).find(
    (x) => x.id === input.exitCaseId,
  );
  if (!snap) throw new Error("Exit case not found.");
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_employees",
    branchId: snap.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: HrExitCase;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.hr_exit_cases ?? []).find((x) => x.id === input.exitCaseId);
    if (!row) throw new Error("Exit case not found.");
    row.status = "clearance_in_progress";
    row.approved_last_working_day = input.approved_last_working_day;
    row.approved_by = actorName;
    row.approved_at = now;
    row.updated_at = now;

    const emp = db.tables.hr_employees.find((e) => e.id === row.employee_id);
    if (emp) {
      emp.status = "notice_period";
      emp.last_working_day = input.approved_last_working_day;
      emp.updated_at = now;
      const sm = db.tables.staff_members.find(
        (s) => s.id === emp.staff_member_id || s.employee_id === emp.id,
      );
      if (sm) {
        sm.status = "notice_period";
        sm.updated_at = now;
      }
      pushHrEmployeeHistory(db, {
        employee_id: emp.id,
        branch_id: emp.branch_id,
        event_type: "status_change",
        effective_date: input.approved_last_working_day,
        title: "Exit approved · Notice Period started",
        details: `Approved LWD: ${input.approved_last_working_day}`,
        previous_value: "active",
        new_value: "notice_period",
        actor_user_id: userId,
        actor_name: actorName,
      });
    }
    updated = { ...row };
  });

  erpRepo.recordAuditLog({
    branch_id: snap.branch_id,
    entity_type: "hr_exit_case",
    entity_id: snap.id,
    action: "exit_approved",
    summary: `Exit case approved with LWD ${input.approved_last_working_day} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return updated;
}

export async function updateExitHandoverItem(
  input: {
    exitCaseId: string;
    itemId: string;
    completed: boolean;
    remarks?: string;
  },
  actorCtx?: HrActorContext,
): Promise<HrExitCase> {
  const snap = (erpRepo.getDatabase().tables.hr_exit_cases ?? []).find(
    (x) => x.id === input.exitCaseId,
  );
  if (!snap) throw new Error("Exit case not found.");
  const { actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_employees",
    branchId: snap.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: HrExitCase;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.hr_exit_cases ?? []).find((x) => x.id === input.exitCaseId);
    if (!row) throw new Error("Exit case not found.");
    const item = row.handover_items.find((i) => i.id === input.itemId);
    if (!item) throw new Error("Handover clearance item not found.");
    item.completed = input.completed;
    item.verified_by = input.completed ? actorName : null;
    item.verified_at = input.completed ? now : null;
    if (input.remarks !== undefined) item.remarks = input.remarks.trim() || null;
    row.updated_at = now;
    updated = { ...row };
  });
  return updated;
}

export async function recordExitInterview(
  input: {
    exitCaseId: string;
    notes: string;
    completed: boolean;
  },
  actorCtx?: HrActorContext,
): Promise<HrExitCase> {
  const snap = (erpRepo.getDatabase().tables.hr_exit_cases ?? []).find(
    (x) => x.id === input.exitCaseId,
  );
  if (!snap) throw new Error("Exit case not found.");
  assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_employees",
    branchId: snap.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: HrExitCase;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.hr_exit_cases ?? []).find((x) => x.id === input.exitCaseId);
    if (!row) throw new Error("Exit case not found.");
    row.exit_interview_notes = input.notes.trim() || null;
    row.exit_interview_completed = input.completed;
    row.updated_at = now;
    updated = { ...row };
  });
  return updated;
}

export async function completeExitAndDeactivateAccess(
  input: {
    exitCaseId: string;
    finalStatus?: Extract<
      EmployeeStatus,
      "resigned" | "terminated" | "retired" | "transferred" | "inactive"
    >;
    deactivateAccess?: boolean;
  },
  actorCtx?: HrActorContext,
): Promise<HrExitCase> {
  const snap = (erpRepo.getDatabase().tables.hr_exit_cases ?? []).find(
    (x) => x.id === input.exitCaseId,
  );
  if (!snap) throw new Error("Exit case not found.");
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_employees",
    branchId: snap.branch_id,
  });

  const mappedStatus: EmployeeStatus =
    input.finalStatus ??
    (snap.exit_type === "Termination"
      ? "terminated"
      : snap.exit_type === "Retirement"
        ? "retired"
        : snap.exit_type === "Transfer Out"
          ? "transferred"
          : "resigned");
  const deactivateAccess = input.deactivateAccess ?? true;
  const now = new Date().toISOString();
  let updated!: HrExitCase;

  erpRepo.updateDatabase((db) => {
    const row = (db.tables.hr_exit_cases ?? []).find((x) => x.id === input.exitCaseId);
    if (!row) throw new Error("Exit case not found.");
    row.status = "completed";
    if (!row.approved_last_working_day) {
      row.approved_last_working_day = row.proposed_last_working_day;
    }
    if (deactivateAccess) {
      row.access_deactivated = true;
      row.access_deactivated_at = now;
      row.access_deactivated_by = actorName;
    }
    row.updated_at = now;

    // Never delete historical employee/payroll/attendance rows; mark status + deactivate access + unassign active duties
    const emp = db.tables.hr_employees.find((e) => e.id === row.employee_id);
    if (emp) {
      const prevStatus = emp.status;
      emp.status = mappedStatus;
      emp.last_working_day = row.approved_last_working_day ?? getTodaySchoolIso();
      if (deactivateAccess) emp.access_active = false;
      emp.updated_at = now;

      const sm = db.tables.staff_members.find(
        (s) => s.id === emp.staff_member_id || s.employee_id === emp.id,
      );
      if (sm) {
        sm.status = mappedStatus;
        sm.updated_at = now;
      }

      unassignInactiveOrTransferredEmployee(db, emp, emp.user_id ?? null, null);

      pushHrEmployeeHistory(db, {
        employee_id: emp.id,
        branch_id: emp.branch_id,
        event_type: "separated",
        effective_date: emp.last_working_day,
        title: `Separation completed (${mappedStatus})`,
        details: `${row.exit_type} finalized; access ${deactivateAccess ? "deactivated" : "retained"}; active class/subject assignments cleared while retaining historical records.`,
        previous_value: prevStatus,
        new_value: mappedStatus,
        actor_user_id: userId,
        actor_name: actorName,
      });

      if (deactivateAccess) {
        pushHrEmployeeHistory(db, {
          employee_id: emp.id,
          branch_id: emp.branch_id,
          event_type: "access_deactivated",
          effective_date: emp.last_working_day,
          title: "Portal access deactivated",
          details: `Explicitly deactivated upon exit completion by ${actorName}. Historical logs preserved.`,
          previous_value: "active",
          new_value: "deactivated",
          actor_user_id: userId,
          actor_name: actorName,
        });
      }
    }
    updated = { ...row };
  });

  erpRepo.recordAuditLog({
    branch_id: snap.branch_id,
    entity_type: "hr_exit_case",
    entity_id: snap.id,
    action: "exit_completed",
    summary: `Exit completed (${mappedStatus}) by ${actorName} · access_deactivated=${String(deactivateAccess)}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return updated;
}

/* ---------------- Departments & Designations ---------------- */

export async function listDepartmentsAndDesignations(actorCtx?: HrActorContext) {
  const actor = assertHrPermission({
    actor: actorCtx,
    permission: ["hr_view_directory", "hr_manage_employees", "hr_view_analytics"],
  });
  const db = erpRepo.getDatabase();
  return {
    departments: [...db.tables.departments].sort((a, b) => a.name.localeCompare(b.name)),
    designations: [...db.tables.designations].sort((a, b) => a.title.localeCompare(b.title)),
    employees: filterHrByBranch(db.tables.hr_employees, actor.userId),
  };
}

export async function createDepartment(
  input: {
    name: string;
    code: string;
    head_name: string;
    category: Department["category"];
    budget_headcount: number;
    branch_id?: string | null;
  },
  actorCtx?: HrActorContext,
): Promise<Department> {
  assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_employees",
    branchId: input.branch_id ?? null,
  });
  const now = new Date().toISOString();
  const dept: Department = {
    id: makeUuid(),
    organisation_id: ORG_ID,
    branch_id: input.branch_id ?? null,
    name: input.name.trim(),
    code: input.code.trim().toUpperCase(),
    head_name: input.head_name.trim(),
    category: input.category,
    budget_headcount: input.budget_headcount,
    created_at: now,
  };
  erpRepo.updateDatabase((db) => {
    db.tables.departments.push(dept);
  });
  return dept;
}

export async function createDesignation(
  input: {
    department_id: string;
    title: string;
    level: Designation["level"];
    pay_band: string;
  },
  actorCtx?: HrActorContext,
): Promise<Designation> {
  const dbSnapshot = erpRepo.getDatabase();
  const dept = dbSnapshot.tables.departments.find((d) => d.id === input.department_id);
  assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_employees",
    branchId: dept ? dept.branch_id : undefined,
  });
  const now = new Date().toISOString();
  const desig: Designation = {
    id: makeUuid(),
    organisation_id: ORG_ID,
    department_id: input.department_id,
    title: input.title.trim(),
    level: input.level,
    pay_band: input.pay_band.trim().toUpperCase(),
    created_at: now,
  };
  erpRepo.updateDatabase((db) => {
    db.tables.designations.push(desig);
  });
  return desig;
}

/* ---------------- Leaves (Compatibility Wrappers over hr-attendance-leave.ts) ---------------- */

export async function listHrLeavesAndAttendance(
  opts: {
    userId?: string | null;
    branchId?: string | null;
    roles?: AppRole[];
  } = {},
) {
  const actor = assertHrPermission({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: [
      "hr_view_directory",
      "hr_manage_attendance",
      "hr_approve_leave_manager",
      "hr_approve_leave_hr",
    ],
  });
  const db = erpRepo.getDatabase();
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId).map(
    (e) => {
      const pct = getEmployeeComputedAttendancePct(e.id);
      return pct !== null ? { ...e, attendance_pct: pct } : e;
    },
  );
  const leaves = filterHrByBranch(db.tables.hr_leave_requests, actor.userId, opts.branchId).sort(
    (a, b) => b.created_at.localeCompare(a.created_at),
  );
  const branches = erpRepo.getAccessibleBranches(actor.userId);
  return {
    employees,
    leaves,
    branches,
    leaveBalances: filterHrByBranch(db.tables.hr_leave_balances ?? [], actor.userId, opts.branchId),
    config: getHrConfigSnapshot(),
  };
}

export async function decideLeaveRequest(
  input: {
    id: string;
    status: LeaveStatus;
    reviewer_note?: string | null;
    reviewer_name: string;
  },
  actorCtx?: HrActorContext,
) {
  if (input.status === "approved" || input.status === "declined") {
    return decideLeaveStep(
      {
        id: input.id,
        step: "hr",
        decision: input.status,
        note: input.reviewer_note ?? null,
      },
      actorCtx,
    );
  }
  throw new Error(`Unsupported decision status "${input.status}".`);
}

export async function createLeaveRequest(
  input: {
    employee_id: string;
    leave_type: HrLeaveRequest["leave_type"];
    from_date: string;
    to_date: string;
    days: number;
    reason: string;
    is_half_day?: boolean;
    half_day_session?: "First Half" | "Second Half" | null;
    attachment?: StoredAttachmentMeta | null;
  },
  actorCtx?: HrActorContext,
) {
  return applyLeaveRequest(input, actorCtx);
}

/* ---------------- Recruitment & 11-Stage ATS ---------------- */

export async function listRecruitment(
  opts: {
    userId?: string | null;
    branchId?: string | null;
    roles?: AppRole[];
  } = {},
) {
  const actor = assertHrPermission({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: ["hr_manage_recruitment", "hr_view_directory", "hr_view_analytics"],
  });
  const db = erpRepo.getDatabase();
  const branches = erpRepo.getAccessibleBranches(actor.userId);
  const departments = db.tables.departments;
  const openings = filterHrByBranch(db.tables.recruitment_openings, actor.userId, opts.branchId);
  const candidates = filterHrByBranch(
    db.tables.recruitment_candidates,
    actor.userId,
    opts.branchId,
  ).map((c) => ({
    ...c,
    stage: normalizeCandidateStage(c.stage),
  }));
  return { branches, departments, openings, candidates };
}

export async function createOpening(
  input: {
    branch_id: string;
    department_id: string;
    designation_title: string;
    category?: EmployeeCategory;
    employment_type?: EmploymentType;
    positions: number;
    required_qualification?: string;
    min_experience_years?: number;
    description?: string;
    priority: "high" | "normal";
    hiring_manager: string;
    target_date: string;
    published?: boolean;
  },
  actorCtx?: HrActorContext,
) {
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_recruitment",
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  const opening: RecruitmentOpening = {
    id: makeUuid(),
    branch_id: input.branch_id,
    department_id: input.department_id,
    designation_title: input.designation_title.trim(),
    category: input.category ?? "Teaching",
    employment_type: input.employment_type ?? "Full-Time",
    positions: Math.max(1, input.positions),
    required_qualification: input.required_qualification?.trim() || "",
    min_experience_years: input.min_experience_years ?? 0,
    description: input.description?.trim() || "",
    priority: input.priority,
    status: "open",
    published: input.published ?? true,
    hiring_manager: input.hiring_manager.trim(),
    target_date: input.target_date,
    created_at: now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    db.tables.recruitment_openings.unshift(opening);
  });
  erpRepo.recordAuditLog({
    branch_id: opening.branch_id,
    entity_type: "recruitment_opening",
    entity_id: opening.id,
    action: "opening_created",
    summary: `Requisition "${opening.designation_title}" (${opening.positions} pos.) created by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });
  return opening;
}

export async function updateOpeningStatus(
  id: string,
  status: OpeningStatus,
  actorCtx?: HrActorContext,
) {
  const existing = erpRepo.getDatabase().tables.recruitment_openings.find((o) => o.id === id);
  if (!existing) throw new Error("Recruitment opening not found.");
  assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_recruitment",
    branchId: existing.branch_id,
  });
  erpRepo.updateDatabase((db) => {
    const row = db.tables.recruitment_openings.find((o) => o.id === id);
    if (row) {
      row.status = status;
      row.updated_at = new Date().toISOString();
    }
  });
}

export async function addCandidate(
  input: {
    opening_id: string;
    branch_id: string;
    full_name: string;
    email: string;
    phone: string;
    qualification?: string;
    experience_years: number;
    source?: string;
    recruiter_name?: string;
    resume_doc?: StoredAttachmentMeta | null;
    notes: string;
  },
  actorCtx?: HrActorContext,
) {
  const { actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_recruitment",
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  const cand: RecruitmentCandidate = {
    id: makeUuid(),
    opening_id: input.opening_id,
    branch_id: input.branch_id,
    full_name: input.full_name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    qualification: input.qualification?.trim() || "",
    experience_years: Math.max(0, input.experience_years),
    source: input.source?.trim() || "Direct Application",
    recruiter_name: input.recruiter_name?.trim() || actorName,
    stage: "Applied",
    resume_doc: input.resume_doc ?? null,
    interviews: [],
    stage_history: [
      {
        at: now,
        from_stage: null,
        to_stage: "Applied",
        actor_name: actorName,
        note: "Candidate profile registered",
      },
    ],
    converted_employee_id: null,
    converted_at: null,
    onboarding_docs_verified: false,
    onboarding_bg_check: false,
    onboarding_system_ready: false,
    notes: input.notes.trim(),
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    db.tables.recruitment_candidates.unshift(cand);
  });
  return cand;
}

export async function updateCandidate(
  id: string,
  patch: Partial<
    Pick<
      RecruitmentCandidate,
      | "stage"
      | "onboarding_docs_verified"
      | "onboarding_bg_check"
      | "onboarding_system_ready"
      | "notes"
      | "resume_doc"
      | "qualification"
      | "source"
    >
  >,
  actorCtx?: HrActorContext,
) {
  const existing = erpRepo.getDatabase().tables.recruitment_candidates.find((c) => c.id === id);
  if (!existing) throw new Error("Candidate not found.");
  const { actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_recruitment",
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    const idx = db.tables.recruitment_candidates.findIndex((c) => c.id === id);
    if (idx >= 0) {
      const cur = db.tables.recruitment_candidates[idx]!;
      const nextStage = patch.stage ? normalizeCandidateStage(patch.stage) : cur.stage;
      const history = [...(cur.stage_history ?? [])];
      if (patch.stage && normalizeCandidateStage(cur.stage) !== nextStage) {
        history.push({
          at: now,
          from_stage: normalizeCandidateStage(cur.stage),
          to_stage: nextStage,
          actor_name: actorName,
        });
      }
      db.tables.recruitment_candidates[idx] = {
        ...cur,
        ...patch,
        stage: nextStage,
        stage_history: history,
        updated_at: now,
      };
    }
  });
}

export async function updateCandidateStage(
  input: {
    candidateId: string;
    stage: CandidateStage;
    note?: string;
  },
  actorCtx?: HrActorContext,
): Promise<RecruitmentCandidate> {
  const snap = erpRepo
    .getDatabase()
    .tables.recruitment_candidates.find((c) => c.id === input.candidateId);
  if (!snap) throw new Error("Candidate not found.");
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_recruitment",
    branchId: snap.branch_id,
  });
  const nextStage = normalizeCandidateStage(input.stage);
  const now = new Date().toISOString();
  let updated!: RecruitmentCandidate;

  erpRepo.updateDatabase((db) => {
    const cand = db.tables.recruitment_candidates.find((c) => c.id === input.candidateId);
    if (!cand) throw new Error("Candidate not found.");
    const prev = normalizeCandidateStage(cand.stage);
    cand.stage = nextStage;
    (cand.stage_history ??= []).push({
      at: now,
      from_stage: prev,
      to_stage: nextStage,
      actor_name: actorName,
      note: input.note?.trim() || undefined,
    });
    cand.updated_at = now;
    updated = { ...cand };
  });

  erpRepo.recordAuditLog({
    branch_id: snap.branch_id,
    entity_type: "recruitment_candidate",
    entity_id: snap.id,
    action: "candidate_stage_updated",
    summary: `Candidate ${snap.full_name} moved to ${nextStage} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return updated;
}

export async function scheduleCandidateInterview(
  input: {
    candidateId: string;
    round_name: string;
    scheduled_at: string;
    mode: RecruitmentInterviewLog["mode"];
    interviewer: string;
  },
  actorCtx?: HrActorContext,
): Promise<RecruitmentCandidate> {
  const snap = erpRepo
    .getDatabase()
    .tables.recruitment_candidates.find((c) => c.id === input.candidateId);
  if (!snap) throw new Error("Candidate not found.");
  const { actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_recruitment",
    branchId: snap.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: RecruitmentCandidate;
  erpRepo.updateDatabase((db) => {
    const cand = db.tables.recruitment_candidates.find((c) => c.id === input.candidateId);
    if (!cand) throw new Error("Candidate not found.");
    (cand.interviews ??= []).push({
      id: makeUuid(),
      round_name: input.round_name.trim(),
      scheduled_at: input.scheduled_at,
      mode: input.mode,
      interviewer: input.interviewer.trim(),
      status: "scheduled",
      rating: null,
      recommendation: null,
      feedback: "",
    });
    const prevStage = normalizeCandidateStage(cand.stage);
    if (prevStage === "Applied" || prevStage === "Screening" || prevStage === "Shortlisted") {
      cand.stage = "Interview Scheduled";
      (cand.stage_history ??= []).push({
        at: now,
        from_stage: prevStage,
        to_stage: "Interview Scheduled",
        actor_name: actorName,
        note: `Scheduled ${input.round_name}`,
      });
    }
    cand.updated_at = now;
    updated = { ...cand };
  });
  return updated;
}

export async function updateCandidateInterviewResult(
  input: {
    candidateId: string;
    interviewId: string;
    rating: number;
    recommendation: NonNullable<RecruitmentInterviewLog["recommendation"]>;
    feedback: string;
  },
  actorCtx?: HrActorContext,
): Promise<RecruitmentCandidate> {
  const snap = erpRepo
    .getDatabase()
    .tables.recruitment_candidates.find((c) => c.id === input.candidateId);
  if (!snap) throw new Error("Candidate not found.");
  const { actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_recruitment",
    branchId: snap.branch_id,
  });

  const now = new Date().toISOString();
  let updated!: RecruitmentCandidate;
  erpRepo.updateDatabase((db) => {
    const cand = db.tables.recruitment_candidates.find((c) => c.id === input.candidateId);
    if (!cand) throw new Error("Candidate not found.");
    const round = (cand.interviews ?? []).find((i) => i.id === input.interviewId);
    if (!round) throw new Error("Interview log not found.");
    round.status = "completed";
    round.rating = Math.max(1, Math.min(5, input.rating));
    round.recommendation = input.recommendation;
    round.feedback = input.feedback.trim();
    if (normalizeCandidateStage(cand.stage) === "Interview Scheduled") {
      cand.stage = "Interview Completed";
      (cand.stage_history ??= []).push({
        at: now,
        from_stage: "Interview Scheduled",
        to_stage: "Interview Completed",
        actor_name: actorName,
        note: `${round.round_name}: ${input.recommendation} (${round.rating}/5)`,
      });
    }
    cand.updated_at = now;
    updated = { ...cand };
  });
  return updated;
}

export async function convertJoinedCandidateToEmployee(
  input: {
    candidateId: string;
    employee_no?: string;
    joining_date?: string;
    designation_id?: string;
    employment_type?: EmploymentType;
    monthly_ctc_inr?: number;
  },
  actorCtx?: HrActorContext,
): Promise<{ employee: HrEmployee; checklist: HrOnboardingChecklist }> {
  const dbSnap = erpRepo.getDatabase();
  const candSnap = dbSnap.tables.recruitment_candidates.find((c) => c.id === input.candidateId);
  if (!candSnap) throw new Error("Candidate not found.");

  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: ["hr_manage_recruitment", "hr_manage_employees"],
    branchId: candSnap.branch_id,
  });

  const normalizedStage = normalizeCandidateStage(candSnap.stage);
  if (normalizedStage !== "Joined") {
    throw new Error(
      `Only candidates at stage "Joined" can be converted to Employee Master (current stage: ${normalizedStage}).`,
    );
  }
  if (candSnap.converted_employee_id) {
    throw new Error(
      "Duplicate conversion blocked: this candidate was already converted to an employee.",
    );
  }

  const opening = dbSnap.tables.recruitment_openings.find((o) => o.id === candSnap.opening_id);
  const emailNorm = candSnap.email.trim().toLowerCase();
  const existingEmailEmp = dbSnap.tables.hr_employees.find(
    (e) => e.email.trim().toLowerCase() === emailNorm,
  );
  if (existingEmailEmp) {
    throw new Error(
      `Duplicate conversion blocked: employee ${existingEmailEmp.employee_no} already exists with email ${emailNorm}.`,
    );
  }

  const branchCode = dbSnap.tables.campuses.find((b) => b.id === candSnap.branch_id)?.code ?? "CH";
  const generatedEmpNo = (
    input.employee_no?.trim() ||
    `${branchCode}-EMP-${String(dbSnap.tables.hr_employees.length + 101)}`
  ).toUpperCase();
  const joiningDate = input.joining_date || getTodaySchoolIso();
  const deptId = opening?.department_id ?? dbSnap.tables.departments[0]?.id ?? makeUuid();
  const matchingDesig =
    (input.designation_id
      ? dbSnap.tables.designations.find((d) => d.id === input.designation_id)
      : undefined) ??
    dbSnap.tables.designations.find(
      (d) => opening && d.title.toLowerCase() === opening.designation_title.toLowerCase(),
    ) ??
    dbSnap.tables.designations.find((d) => d.department_id === deptId) ??
    dbSnap.tables.designations[0];

  const now = new Date().toISOString();
  let employee!: HrEmployee;
  let checklist!: HrOnboardingChecklist;

  erpRepo.updateDatabase((db) => {
    const cand = db.tables.recruitment_candidates.find((c) => c.id === input.candidateId);
    if (!cand) throw new Error("Candidate not found.");
    if (cand.converted_employee_id) {
      throw new Error("Candidate already converted.");
    }
    const empId = makeUuid();
    const staffId = makeUuid();
    const category: EmployeeCategory = opening?.category ?? "Teaching";
    const employmentType: EmploymentType =
      input.employment_type ?? opening?.employment_type ?? "Probation";

    employee = {
      id: empId,
      organisation_id: ORG_ID,
      branch_id: cand.branch_id,
      department_id: deptId,
      designation_id: matchingDesig?.id ?? "",
      user_id: null,
      staff_member_id: staffId,
      employee_no: generatedEmpNo,
      full_name: cand.full_name,
      email: emailNorm,
      phone: cand.phone,
      category,
      employment_type: employmentType,
      status: employmentType === "Probation" ? "probation" : "active",
      joining_date: joiningDate,
      probation_end_date: addDaysIso(joiningDate, 180),
      reporting_manager: opening?.hiring_manager ?? "Campus Principal",
      qualification: cand.qualification || opening?.required_qualification || "Graduate",
      certifications: [],
      subject_specialization: category === "Teaching" ? (opening?.designation_title ?? null) : null,
      access_active: true,
      monthly_ctc_inr: input.monthly_ctc_inr ?? 0,
      leave_balance_days: 12,
      attendance_pct: 0,
      last_appraisal_rating: null,
      created_at: now,
      updated_at: now,
    };
    db.tables.hr_employees.push(employee);

    const staffRow: StaffMemberRow = {
      id: staffId,
      campus_id: cand.branch_id,
      user_id: null,
      employee_id: empId,
      full_name: cand.full_name,
      email: emailNorm,
      role: category === "Teaching" ? "Teacher" : category,
      phone: cand.phone,
      employee_no: generatedEmpNo,
      department_id: deptId,
      designation_id: matchingDesig?.id ?? "",
      subject: employee.subject_specialization,
      status: employee.status,
      access_active: true,
      is_portal_demo: false,
      created_at: now,
      updated_at: now,
    };
    db.tables.staff_members.push(staffRow);

    initializeEmployeeLeaveBalances(db, employee, now);

    checklist = {
      id: makeUuid(),
      employee_id: empId,
      branch_id: cand.branch_id,
      candidate_id: cand.id,
      status: cand.onboarding_docs_verified ? "in_progress" : "not_started",
      tasks: createDefaultOnboardingTasks(employee).map((t) =>
        t.category === "Documentation" && cand.onboarding_docs_verified
          ? { ...t, completed: true, completed_at: now, completed_by: actorName }
          : t.category === "Verification" && cand.onboarding_bg_check
            ? { ...t, completed: true, completed_at: now, completed_by: actorName }
            : t,
      ),
      created_at: now,
      updated_at: now,
    };
    (db.tables.hr_onboarding_checklists ??= []).unshift(checklist);

    pushHrEmployeeHistory(db, {
      employee_id: empId,
      branch_id: cand.branch_id,
      event_type: "hired",
      effective_date: joiningDate,
      title: `Converted from Recruitment (${opening?.designation_title ?? "Opening"})`,
      details: `Candidate ${cand.full_name} converted to Employee ${generatedEmpNo} with onboarding checklist.`,
      previous_value: "Joined Candidate",
      new_value: generatedEmpNo,
      actor_user_id: userId,
      actor_name: actorName,
    });

    cand.converted_employee_id = empId;
    cand.converted_at = now;
    cand.updated_at = now;
  });

  erpRepo.recordAuditLog({
    branch_id: candSnap.branch_id,
    entity_type: "recruitment_conversion",
    entity_id: employee.id,
    action: "candidate_converted_to_employee",
    summary: `Candidate ${candSnap.full_name} converted to Employee ${employee.employee_no} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return { employee, checklist };
}

/* ---------------- Multi-Actor Performance Appraisals ---------------- */

export async function listAppraisals(
  opts: {
    userId?: string | null;
    branchId?: string | null;
    roles?: AppRole[];
  } = {},
) {
  const actor = assertHrPermission({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: ["hr_manage_performance", "hr_view_directory", "hr_view_analytics"],
  });
  const db = erpRepo.getDatabase();
  const branches = erpRepo.getAccessibleBranches(actor.userId);
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const appraisals = filterHrByBranch(db.tables.staff_appraisals, actor.userId, opts.branchId);
  return { branches, employees, appraisals, config: getHrConfigSnapshot() };
}

export async function saveAppraisal(
  input: {
    employee_id: string;
    cycle: string;
    reviewer_name: string;
    rating: number;
    pedagogy_score: number;
    punctuality_score: number;
    collaboration_score: number;
    recommendation: StaffAppraisal["recommendation"];
    summary: string;
    status: StaffAppraisal["status"];
    objectives?: StaffAppraisalObjective[];
    development_plan?: string | null;
  },
  actorCtx?: HrActorContext,
) {
  const empSnapshot = erpRepo
    .getDatabase()
    .tables.hr_employees.find((e) => e.id === input.employee_id);
  if (!empSnapshot) throw new Error("Employee not found.");
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_performance",
    branchId: empSnapshot.branch_id,
  });
  const now = new Date().toISOString();
  let savedId = "";
  erpRepo.updateDatabase((db) => {
    const emp = db.tables.hr_employees.find((e) => e.id === input.employee_id);
    if (!emp) throw new Error("Employee not found.");
    const existing = db.tables.staff_appraisals.find(
      (a) => a.employee_id === input.employee_id && a.cycle === input.cycle,
    );
    if (existing) {
      Object.assign(existing, input, { updated_at: now });
      savedId = existing.id;
    } else {
      savedId = makeUuid();
      db.tables.staff_appraisals.unshift({
        id: savedId,
        branch_id: emp.branch_id,
        ...input,
        updated_at: now,
      });
    }
    emp.last_appraisal_rating = input.rating;
    emp.updated_at = now;
  });
  erpRepo.recordAuditLog({
    branch_id: empSnapshot.branch_id,
    entity_type: "staff_appraisal",
    entity_id: savedId,
    action: "appraisal_saved",
    summary: `Appraisal (${input.cycle}) saved for ${empSnapshot.full_name} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });
}

export async function submitSelfAppraisal(
  input: {
    employee_id: string;
    cycle: string;
    self_rating: number;
    self_summary: string;
    objectives?: StaffAppraisalObjective[];
  },
  actorCtx?: HrActorContext,
): Promise<StaffAppraisal> {
  const { employee } = assertSelfOrHrPermission({
    employeeId: input.employee_id,
    hrPermission: "hr_manage_performance",
    actor: actorCtx,
  });
  const now = new Date().toISOString();
  let saved!: StaffAppraisal;
  erpRepo.updateDatabase((db) => {
    const existing = db.tables.staff_appraisals.find(
      (a) => a.employee_id === employee.id && a.cycle === input.cycle,
    );
    if (existing) {
      existing.self_rating = input.self_rating;
      existing.self_summary = input.self_summary.trim();
      existing.self_submitted_at = now;
      if (input.objectives) existing.objectives = input.objectives;
      if (existing.status === "self_pending" || existing.status === "scheduled") {
        existing.status = "manager_review";
      }
      existing.updated_at = now;
      saved = { ...existing };
    } else {
      saved = {
        id: makeUuid(),
        employee_id: employee.id,
        branch_id: employee.branch_id,
        cycle: input.cycle,
        reviewer_name: employee.reporting_manager || "Manager",
        rating: input.self_rating,
        pedagogy_score: 0,
        punctuality_score: 0,
        collaboration_score: 0,
        self_rating: input.self_rating,
        self_summary: input.self_summary.trim(),
        self_submitted_at: now,
        objectives: input.objectives ?? [],
        recommendation: "Meets Expectations",
        summary: input.self_summary.trim(),
        status: "manager_review",
        updated_at: now,
      };
      db.tables.staff_appraisals.unshift(saved);
    }
  });
  return saved;
}

export async function submitManagerAppraisal(
  input: {
    appraisalId: string;
    manager_rating: number;
    manager_comments: string;
    pedagogy_score: number;
    punctuality_score: number;
    collaboration_score: number;
    recommendation: StaffAppraisal["recommendation"];
    development_plan?: string | null;
  },
  actorCtx?: HrActorContext,
): Promise<StaffAppraisal> {
  const snap = erpRepo
    .getDatabase()
    .tables.staff_appraisals.find((a) => a.id === input.appraisalId);
  if (!snap) throw new Error("Appraisal record not found.");
  const { actorName } = assertHrPermission({
    actor: actorCtx,
    permission: ["hr_manage_performance", "hr_approve_leave_manager"],
    branchId: snap.branch_id,
  });
  const now = new Date().toISOString();
  let updated!: StaffAppraisal;
  erpRepo.updateDatabase((db) => {
    const row = db.tables.staff_appraisals.find((a) => a.id === input.appraisalId);
    if (!row) throw new Error("Appraisal record not found.");
    row.reviewer_name = actorName;
    row.manager_rating = input.manager_rating;
    row.manager_comments = input.manager_comments.trim();
    row.manager_reviewed_at = now;
    row.rating = input.manager_rating;
    row.pedagogy_score = input.pedagogy_score;
    row.punctuality_score = input.punctuality_score;
    row.collaboration_score = input.collaboration_score;
    row.recommendation = input.recommendation;
    row.development_plan = input.development_plan?.trim() || row.development_plan || null;
    row.summary = input.manager_comments.trim();
    row.status = "hr_review";
    row.updated_at = now;
    updated = { ...row };
  });
  return updated;
}

export async function submitHrAppraisalReview(
  input: {
    appraisalId: string;
    hr_review_notes: string;
    final_rating?: number;
    recommendation?: StaffAppraisal["recommendation"];
  },
  actorCtx?: HrActorContext,
): Promise<StaffAppraisal> {
  const snap = erpRepo
    .getDatabase()
    .tables.staff_appraisals.find((a) => a.id === input.appraisalId);
  if (!snap) throw new Error("Appraisal record not found.");
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_performance",
    branchId: snap.branch_id,
  });
  const now = new Date().toISOString();
  let updated!: StaffAppraisal;
  erpRepo.updateDatabase((db) => {
    const row = db.tables.staff_appraisals.find((a) => a.id === input.appraisalId);
    if (!row) throw new Error("Appraisal record not found.");
    row.hr_review_notes = input.hr_review_notes.trim();
    row.hr_reviewed_by = actorName;
    row.hr_reviewed_at = now;
    if (input.final_rating !== undefined) row.rating = input.final_rating;
    if (input.recommendation) row.recommendation = input.recommendation;
    row.status = "completed";
    row.updated_at = now;

    const emp = db.tables.hr_employees.find((e) => e.id === row.employee_id);
    if (emp) {
      emp.last_appraisal_rating = row.rating;
      emp.updated_at = now;
    }
    updated = { ...row };
  });
  erpRepo.recordAuditLog({
    branch_id: snap.branch_id,
    entity_type: "staff_appraisal",
    entity_id: snap.id,
    action: "appraisal_completed",
    summary: `HR review finalized (${updated.cycle}) at ${updated.rating}/5 by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });
  return updated;
}

/* ---------------- Training & Professional Development Compliance ---------------- */

export async function listTrainingProgramsAndRecords(
  opts: { branchId?: string | null; actor?: HrActorContext } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: ["hr_manage_training", "hr_view_directory", "hr_view_analytics"],
  });
  const db = erpRepo.getDatabase();
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const programs = filterHrByBranch(
    db.tables.hr_training_programs ?? [],
    actor.userId,
    opts.branchId,
  );
  const empSet = new Set(employees.map((e) => e.id));
  const records = (db.tables.hr_training_records ?? []).filter((r) => empSet.has(r.employee_id));
  return { employees, programs, records };
}

export async function saveTrainingProgram(
  input: {
    id?: string;
    branch_id: string | null;
    title: string;
    category: HrTrainingProgram["category"];
    provider: string;
    mandatory: boolean;
    target_categories: EmployeeCategory[];
    scheduled_date: string;
    due_date: string | null;
    duration_hours: number;
    status: HrTrainingProgram["status"];
    description: string;
  },
  actorCtx?: HrActorContext,
): Promise<HrTrainingProgram> {
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_training",
    branchId: input.branch_id,
  });
  const now = new Date().toISOString();
  let saved!: HrTrainingProgram;
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.hr_training_programs ??= []);
    if (input.id) {
      const idx = list.findIndex((p) => p.id === input.id);
      if (idx >= 0) {
        saved = { ...list[idx]!, ...input };
        list[idx] = saved;
        return;
      }
    }
    saved = {
      id: makeUuid(),
      branch_id: input.branch_id,
      title: input.title.trim(),
      category: input.category,
      provider: input.provider.trim(),
      mandatory: input.mandatory,
      target_categories: input.target_categories.length ? input.target_categories : ["Teaching"],
      scheduled_date: input.scheduled_date,
      due_date: input.due_date || null,
      duration_hours: Math.max(0.5, input.duration_hours),
      status: input.status,
      description: input.description.trim(),
      created_by: actorName,
      created_at: now,
    };
    list.unshift(saved);
  });
  erpRepo.recordAuditLog({
    branch_id: input.branch_id,
    entity_type: "hr_training_program",
    entity_id: saved.id,
    action: input.id ? "training_program_updated" : "training_program_created",
    summary: `Training program "${saved.title}" saved by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });
  return saved;
}

export async function enrollEmployeesInTraining(
  programId: string,
  employeeIds: string[],
  actorCtx?: HrActorContext,
): Promise<number> {
  const dbSnap = erpRepo.getDatabase();
  const prog = (dbSnap.tables.hr_training_programs ?? []).find((p) => p.id === programId);
  if (!prog) throw new Error("Training program not found.");
  const { userId } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_training",
    branchId: prog.branch_id,
  });

  const now = new Date().toISOString();
  let added = 0;
  erpRepo.updateDatabase((db) => {
    const records = (db.tables.hr_training_records ??= []);
    for (const empId of employeeIds) {
      const emp = db.tables.hr_employees.find((e) => e.id === empId);
      if (!emp || !erpRepo.canAccessBranch(userId, emp.branch_id)) continue;
      if (records.some((r) => r.program_id === programId && r.employee_id === empId)) continue;
      records.push({
        id: makeUuid(),
        program_id: programId,
        employee_id: emp.id,
        branch_id: emp.branch_id,
        status: "enrolled",
        attended_on: null,
        completed_on: null,
        certificate_doc: null,
        verified_by: null,
        updated_at: now,
      });
      added += 1;
    }
  });
  return added;
}

export async function updateTrainingRecord(
  input: {
    recordId: string;
    status: HrTrainingRecord["status"];
    attended_on?: string | null;
    completed_on?: string | null;
    certificate_doc?: StoredAttachmentMeta | null;
    notes?: string | null;
  },
  actorCtx?: HrActorContext,
): Promise<HrTrainingRecord> {
  const snap = (erpRepo.getDatabase().tables.hr_training_records ?? []).find(
    (r) => r.id === input.recordId,
  );
  if (!snap) throw new Error("Training record not found.");
  const { actorName } = assertSelfOrHrPermission({
    employeeId: snap.employee_id,
    hrPermission: "hr_manage_training",
    actor: actorCtx,
  });

  const now = new Date().toISOString();
  let updated!: HrTrainingRecord;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.hr_training_records ?? []).find((r) => r.id === input.recordId);
    if (!row) throw new Error("Training record not found.");
    row.status = input.status;
    if (input.attended_on !== undefined) row.attended_on = input.attended_on;
    if (input.completed_on !== undefined) row.completed_on = input.completed_on;
    if (input.certificate_doc !== undefined) row.certificate_doc = input.certificate_doc;
    if (input.notes !== undefined) row.notes = input.notes;
    if (input.status === "completed" && !row.completed_on) {
      row.completed_on = getTodaySchoolIso();
      row.verified_by = actorName;
    }
    row.updated_at = now;
    updated = { ...row };
  });
  return updated;
}

export function getTrainingComplianceReport(
  opts: { branchId?: string | null; actor?: HrActorContext } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: ["hr_manage_training", "hr_view_analytics", "hr_view_directory"],
  });
  const db = erpRepo.getDatabase();
  const today = getTodaySchoolIso();
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const empSet = new Set(employees.map((e) => e.id));
  const programs = filterHrByBranch(
    db.tables.hr_training_programs ?? [],
    actor.userId,
    opts.branchId,
  );
  const progMap = new Map(programs.map((p) => [p.id, p]));
  const records = (db.tables.hr_training_records ?? []).filter((r) => empSet.has(r.employee_id));

  const rows = records.map((r) => {
    const prog = progMap.get(r.program_id);
    const emp = empMap.get(r.employee_id);
    const isOverdue =
      r.status === "overdue" ||
      (r.status !== "completed" &&
        Boolean(prog?.mandatory && prog?.due_date && prog.due_date < today));
    return {
      recordId: r.id,
      employeeNo: emp?.employee_no ?? "—",
      employeeName: emp?.full_name ?? "Employee",
      category: emp?.category ?? "Staff",
      programTitle: prog?.title ?? "Training Program",
      mandatory: Boolean(prog?.mandatory),
      dueDate: prog?.due_date ?? "—",
      status: isOverdue ? "overdue" : r.status,
      completedOn: r.completed_on ?? "—",
      hasCertificate: Boolean(r.certificate_doc),
    };
  });

  const mandatoryTotal = rows.filter((r) => r.mandatory).length;
  const mandatoryCompleted = rows.filter((r) => r.mandatory && r.status === "completed").length;
  const overdueCount = rows.filter((r) => r.status === "overdue").length;

  return {
    rows,
    totalEnrollments: rows.length,
    completedCount: rows.filter((r) => r.status === "completed").length,
    overdueCount,
    mandatoryCompliancePct:
      mandatoryTotal > 0 ? Math.round((mandatoryCompleted / mandatoryTotal) * 1000) / 10 : null,
  };
}

export function exportTrainingComplianceCsv(
  report: ReturnType<typeof getTrainingComplianceReport>,
): { filename: string; csv: string } {
  return {
    filename: `hr-training-compliance-${getTodaySchoolIso()}.csv`,
    csv: toSanitizedCsv(
      [
        "Employee ID",
        "Employee Name",
        "Category",
        "Program",
        "Mandatory",
        "Due Date",
        "Status",
        "Completed On",
        "Certificate",
      ],
      report.rows.map((r) => [
        r.employeeNo,
        r.employeeName,
        r.category,
        r.programTitle,
        r.mandatory ? "Yes" : "No",
        r.dueDate,
        r.status,
        r.completedOn,
        r.hasCertificate ? "Attached" : "Missing",
      ]),
    ),
  };
}

/* ---------------- Employee Document Vault & Expiry Tracking ---------------- */

export async function listEmployeeDocuments(
  opts: { branchId?: string | null; employeeId?: string; actor?: HrActorContext } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: ["hr_manage_documents", "hr_view_directory", "hr_view_analytics"],
  });
  const db = erpRepo.getDatabase();
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const empSet = new Set(employees.map((e) => e.id));
  const documents = (db.tables.hr_employee_documents ?? [])
    .filter((d) => {
      if (!empSet.has(d.employee_id)) return false;
      if (opts.employeeId && d.employee_id !== opts.employeeId) return false;
      return true;
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { employees, documents, config: getHrConfigSnapshot() };
}

export async function saveEmployeeDocument(
  input: {
    employee_id: string;
    category: string;
    title: string;
    document_no?: string | null;
    issued_on?: string | null;
    expiry_date?: string | null;
    file: StoredAttachmentMeta;
  },
  actorCtx?: HrActorContext,
): Promise<HrEmployeeDocument> {
  const { employee, userId, actorName } = assertSelfOrHrPermission({
    employeeId: input.employee_id,
    hrPermission: "hr_manage_documents",
    actor: actorCtx,
  });
  if (!input.title.trim()) throw new Error("Document title is required.");
  const now = new Date().toISOString();
  const doc: HrEmployeeDocument = {
    id: makeUuid(),
    employee_id: employee.id,
    branch_id: employee.branch_id,
    category: input.category,
    title: input.title.trim(),
    document_no: input.document_no?.trim() || null,
    issued_on: input.issued_on || null,
    expiry_date: input.expiry_date || null,
    file: input.file,
    verification_status: "pending",
    verified_by: null,
    verified_at: null,
    rejection_reason: null,
    uploaded_by: actorName,
    uploaded_by_user_id: userId,
    created_at: now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    (db.tables.hr_employee_documents ??= []).unshift(doc);
  });
  erpRepo.recordAuditLog({
    branch_id: employee.branch_id,
    entity_type: "hr_employee_document",
    entity_id: doc.id,
    action: "employee_document_uploaded",
    summary: `${doc.category} "${doc.title}" uploaded for ${employee.full_name} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });
  return doc;
}

export async function verifyEmployeeDocument(
  input: {
    documentId: string;
    decision: "verified" | "rejected";
    reason?: string | null;
  },
  actorCtx?: HrActorContext,
): Promise<HrEmployeeDocument> {
  const snap = (erpRepo.getDatabase().tables.hr_employee_documents ?? []).find(
    (d) => d.id === input.documentId,
  );
  if (!snap) throw new Error("Document record not found.");
  const { userId, actorName } = assertHrPermission({
    actor: actorCtx,
    permission: "hr_manage_documents",
    branchId: snap.branch_id,
  });
  if (input.decision === "rejected" && !input.reason?.trim()) {
    throw new Error("A rejection reason is required when rejecting a document.");
  }

  const now = new Date().toISOString();
  let updated!: HrEmployeeDocument;
  erpRepo.updateDatabase((db) => {
    const doc = (db.tables.hr_employee_documents ?? []).find((d) => d.id === input.documentId);
    if (!doc) throw new Error("Document record not found.");
    doc.verification_status = input.decision;
    doc.verified_by = actorName;
    doc.verified_at = now;
    doc.rejection_reason = input.decision === "rejected" ? input.reason?.trim() || null : null;
    doc.updated_at = now;
    updated = { ...doc };
  });

  erpRepo.recordAuditLog({
    branch_id: snap.branch_id,
    entity_type: "hr_employee_document",
    entity_id: snap.id,
    action: `employee_document_${input.decision}`,
    summary: `Document "${snap.title}" ${input.decision} by ${actorName}`,
    actor_user_id: userId,
    actor_name: actorName,
  });

  return updated;
}

export function getDocumentExpiryReport(
  opts: { branchId?: string | null; withinDays?: number; actor?: HrActorContext } = {},
) {
  const actor = assertHrPermission({
    actor: opts.actor,
    permission: ["hr_manage_documents", "hr_view_analytics", "hr_view_directory"],
  });
  const db = erpRepo.getDatabase();
  const today = getTodaySchoolIso();
  const cutoff = addDaysIso(today, opts.withinDays ?? 45);
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId);
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const empSet = new Set(employees.map((e) => e.id));

  const docs = (db.tables.hr_employee_documents ?? [])
    .filter((d) => empSet.has(d.employee_id))
    .map((d) => {
      const emp = empMap.get(d.employee_id);
      const expiryState: "expired" | "expiring_soon" | "valid" | "no_expiry" = !d.expiry_date
        ? "no_expiry"
        : d.expiry_date < today
          ? "expired"
          : d.expiry_date <= cutoff
            ? "expiring_soon"
            : "valid";
      return {
        ...d,
        employeeNo: emp?.employee_no ?? "—",
        employeeName: emp?.full_name ?? "Employee",
        categoryRole: emp?.category ?? "Staff",
        expiryState,
      };
    });

  return {
    rows: docs,
    expiredCount: docs.filter((d) => d.expiryState === "expired").length,
    expiringSoonCount: docs.filter((d) => d.expiryState === "expiring_soon").length,
    pendingVerificationCount: docs.filter((d) => d.verification_status === "pending").length,
    verifiedCount: docs.filter((d) => d.verification_status === "verified").length,
  };
}

export function exportDocumentExpiryCsv(report: ReturnType<typeof getDocumentExpiryReport>): {
  filename: string;
  csv: string;
} {
  return {
    filename: `hr-document-compliance-${getTodaySchoolIso()}.csv`,
    csv: toSanitizedCsv(
      [
        "Employee ID",
        "Employee",
        "Category",
        "Document Title",
        "Document No",
        "Expiry Date",
        "Expiry State",
        "Verification",
      ],
      report.rows.map((r) => [
        r.employeeNo,
        r.employeeName,
        r.category,
        r.title,
        r.document_no ?? "—",
        r.expiry_date ?? "None",
        r.expiryState,
        r.verification_status,
      ]),
    ),
  };
}

/* ---------------- Employee Self-Service Hub ---------------- */

export async function getEmployeeSelfServiceBundle(actorCtx?: HrActorContext) {
  const { userId, roles } = getHrActorIdentity(actorCtx);
  if (!hasRolePermission(roles, "employee_self_service")) {
    throw new Error("Forbidden: employee self-service access is required.");
  }

  const employee = resolveEmployeeForUser(userId);
  const config = getHrConfigSnapshot();
  const today = getTodaySchoolIso();
  if (!employee) {
    return {
      employee: null,
      department: null,
      designation: null,
      branch: null,
      today,
      todayLog: null,
      attendancePct: null,
      recentLogs: [],
      corrections: [],
      leaveBalances: [],
      leaves: [],
      payslips: [],
      compProfile: null,
      appraisals: [],
      trainingRecords: [],
      trainingPrograms: [],
      documents: [],
      history: [],
      config,
    };
  }

  const db = erpRepo.getDatabase();
  const logs = (db.tables.hr_attendance_logs ?? [])
    .filter((l) => l.employee_id === employee.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const todayLog = logs.find((l) => l.date === today) ?? null;
  const corrections = (db.tables.hr_attendance_corrections ?? [])
    .filter((c) => c.employee_id === employee.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const ay = db.organisation?.academic_year || "2026-27";
  const leaveBalances = (db.tables.hr_leave_balances ?? []).filter(
    (b) => b.employee_id === employee.id && b.academic_year === ay,
  );
  const leaves = db.tables.hr_leave_requests
    .filter((l) => l.employee_id === employee.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const { payslips } = await listEmployeePayslips(employee.id, { userId, roles });
  const compProfile =
    (db.tables.hr_comp_profiles ?? []).find((p) => p.employee_id === employee.id) ?? null;
  const appraisals = db.tables.staff_appraisals
    .filter((a) => a.employee_id === employee.id)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const trainingRecords = (db.tables.hr_training_records ?? []).filter(
    (r) => r.employee_id === employee.id,
  );
  const trainingPrograms = db.tables.hr_training_programs ?? [];
  const documents = (db.tables.hr_employee_documents ?? [])
    .filter((d) => d.employee_id === employee.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const history = (db.tables.hr_employee_histories ?? [])
    .filter((h) => h.employee_id === employee.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  return {
    employee,
    department: db.tables.departments.find((d) => d.id === employee.department_id) ?? null,
    designation: db.tables.designations.find((d) => d.id === employee.designation_id) ?? null,
    branch: db.tables.campuses.find((b) => b.id === employee.branch_id) ?? null,
    today,
    todayLog,
    attendancePct: getEmployeeComputedAttendancePct(employee.id),
    recentLogs: logs.slice(0, 30),
    corrections,
    leaveBalances,
    leaves,
    payslips,
    compProfile,
    appraisals,
    trainingRecords,
    trainingPrograms,
    documents,
    history,
    config,
  };
}

/* ---------------- Repo-Derived HR Analytics Overview ---------------- */

export async function getHrOverview(
  opts: {
    userId?: string | null;
    branchId?: string | null;
    roles?: AppRole[];
  } = {},
) {
  const actor = assertHrPermission({
    actor: { userId: opts.userId, roles: opts.roles },
    permission: ["hr_view_analytics", "hr_view_directory", "hr_manage_employees"],
  });
  const db = erpRepo.getDatabase();
  const branches = erpRepo.getAccessibleBranches(actor.userId);
  const today = getTodaySchoolIso();
  const employees = filterHrByBranch(db.tables.hr_employees, actor.userId, opts.branchId).map(
    (e) => {
      const computedPct = getEmployeeComputedAttendancePct(e.id);
      return computedPct !== null ? { ...e, attendance_pct: computedPct } : e;
    },
  );
  const empSet = new Set(employees.map((e) => e.id));
  const leaves = filterHrByBranch(db.tables.hr_leave_requests, actor.userId, opts.branchId);
  const openings = filterHrByBranch(db.tables.recruitment_openings, actor.userId, opts.branchId);
  const candidates = filterHrByBranch(
    db.tables.recruitment_candidates,
    actor.userId,
    opts.branchId,
  ).map((c) => ({ ...c, stage: normalizeCandidateStage(c.stage) }));
  const appraisals = filterHrByBranch(db.tables.staff_appraisals, actor.userId, opts.branchId);
  const exits = filterHrByBranch(db.tables.hr_exit_cases ?? [], actor.userId, opts.branchId);
  const docs = (db.tables.hr_employee_documents ?? []).filter((d) => empSet.has(d.employee_id));
  const trainingRecords = (db.tables.hr_training_records ?? []).filter((r) =>
    empSet.has(r.employee_id),
  );
  const programsById = new Map((db.tables.hr_training_programs ?? []).map((p) => [p.id, p]));

  const byBranch = branches.map((b) => {
    const bEmps = db.tables.hr_employees.filter((e) => e.branch_id === b.id);
    const activeCount = bEmps.filter(
      (e) => e.status === "active" || e.status === "probation",
    ).length;
    const pcts = bEmps
      .map((e) => getEmployeeComputedAttendancePct(e.id))
      .filter((v): v is number => v !== null);
    const avgAttendance = pcts.length
      ? Math.round((pcts.reduce((s, v) => s + v, 0) / pcts.length) * 10) / 10
      : null;
    const configuredCtc = bEmps.reduce((s, e) => s + (e.monthly_ctc_inr || 0), 0);
    return {
      branchId: b.id,
      code: b.code,
      name: b.name.replace("Chrysalis High · ", ""),
      headcount: bEmps.length,
      target: b.staff_target,
      activeCount,
      avgAttendance: avgAttendance ?? 0,
      hasAttendanceLogs: pcts.length > 0,
      monthlyPayroll: configuredCtc,
      openRoles: db.tables.recruitment_openings
        .filter((o) => o.branch_id === b.id && o.status !== "closed")
        .reduce((s, o) => s + o.positions, 0),
    };
  });

  const byDept = db.tables.departments.map((d) => ({
    departmentId: d.id,
    name: d.name,
    category: d.category,
    count: employees.filter((e) => e.department_id === d.id).length,
    budget: d.budget_headcount,
  }));

  const categoryCounts = new Map<string, number>();
  for (const e of employees) {
    const cat = e.category ?? "Teaching";
    categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
  }
  const byCategory = [...categoryCounts.entries()].map(([category, count]) => ({
    category,
    count,
  }));

  const payrollSnapshot = computeFinalizedPayrollSnapshot({
    branchScope:
      opts.branchId && opts.branchId !== "all" ? [opts.branchId] : branches.map((b) => b.id),
  });

  const pctList = employees
    .map((e) => getEmployeeComputedAttendancePct(e.id))
    .filter((v): v is number => v !== null);
  const computedAvgAttendance = pctList.length
    ? Math.round((pctList.reduce((s, v) => s + v, 0) / pctList.length) * 10) / 10
    : null;

  const expiredDocs = docs.filter((d) => Boolean(d.expiry_date && d.expiry_date < today)).length;
  const expiringCutoff = addDaysIso(today, 45);
  const expiringSoonDocs = docs.filter((d) =>
    Boolean(d.expiry_date && d.expiry_date >= today && d.expiry_date <= expiringCutoff),
  ).length;
  const overdueTraining = trainingRecords.filter((r) => {
    const prog = programsById.get(r.program_id);
    return (
      r.status === "overdue" ||
      (r.status !== "completed" &&
        Boolean(prog?.mandatory && prog?.due_date && prog.due_date < today))
    );
  }).length;

  return {
    branches,
    departments: db.tables.departments,
    designations: db.tables.designations,
    employees,
    leaves,
    openings,
    candidates,
    appraisals,
    exits,
    byBranch,
    byDept,
    byCategory,
    payrollSnapshot,
    summary: {
      totalEmployees: employees.length,
      activeEmployees: employees.filter((e) => e.status === "active" || e.status === "probation")
        .length,
      onLeaveOrNotice: employees.filter(
        (e) =>
          !isEmployeeActiveForAssignment(e.status) ||
          e.status === "on_leave" ||
          e.status === "notice_period",
      ).length,
      separatedCount: employees.filter((e) => isEmployeeSeparated(e.status)).length,
      noticePeriodCount: employees.filter((e) => e.status === "notice_period").length,
      pendingLeaves: leaves.filter((l) => l.status === "pending").length,
      pendingCorrections: (db.tables.hr_attendance_corrections ?? []).filter(
        (c) => empSet.has(c.employee_id) && c.status === "pending",
      ).length,
      openPositions: openings
        .filter((o) => o.status !== "closed")
        .reduce((s, o) => s + o.positions, 0),
      avgAttendance: computedAvgAttendance ?? 0,
      hasAttendanceLogs: pctList.length > 0,
      avgRating: (() => {
        const rated = employees.filter((e) => e.last_appraisal_rating != null);
        return rated.length
          ? Math.round(
              (rated.reduce((s, e) => s + (e.last_appraisal_rating ?? 0), 0) / rated.length) * 10,
            ) / 10
          : 0;
      })(),
      monthlyPayroll: payrollSnapshot.hasFinalizedPayroll
        ? payrollSnapshot.totalGrossInr
        : employees.reduce((s, e) => s + e.monthly_ctc_inr, 0),
      finalizedPayrollNetInr: payrollSnapshot.hasFinalizedPayroll
        ? payrollSnapshot.totalNetInr
        : null,
      expiredDocumentsCount: expiredDocs,
      expiringSoonDocumentsCount: expiringSoonDocs,
      overdueTrainingCount: overdueTraining,
      openExitCasesCount: exits.filter((x) => x.status !== "completed" && x.status !== "cancelled")
        .length,
    },
  };
}
