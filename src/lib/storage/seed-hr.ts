import type {
  HrCompensationProfile,
  HrConfig,
  HrEmployee,
  HrEmployeeDocument,
  HrEmployeeHistoryEntry,
  HrExitCase,
  HrLeaveBalance,
  HrOnboardingChecklist,
  HrPayrollItem,
  HrPayrollRun,
  HrTrainingProgram,
  HrTrainingRecord,
  StaffAttendanceCorrectionRequest,
  StaffAttendanceLog,
} from "./types";

export function createDefaultHrConfig(
  now: string,
  orgId = "00000000-0000-4000-8000-000000000000",
): HrConfig {
  return {
    id: "hr-config-default",
    organisation_id: orgId,
    employee_categories: [
      "Teaching",
      "Non-Teaching",
      "Admin",
      "HR",
      "Finance",
      "Security",
      "Transport",
      "Maintenance",
      "Management",
    ],
    employee_statuses: [
      "active",
      "probation",
      "on_leave",
      "suspended",
      "resigned",
      "terminated",
      "transferred",
      "retired",
      "notice_period",
      "inactive",
    ],
    weekly_off_days: [0],
    standard_working_hours_per_day: 8,
    standard_work_start: "08:00",
    late_grace_minutes: 15,
    half_day_hours_threshold: 4.5,
    leave_approval_chain: ["manager", "hr"],
    leave_categories: [
      {
        id: "lcat-cl",
        code: "CL",
        name: "Casual Leave",
        annual_entitlement_days: 12,
        carry_forward_allowed: false,
        max_carry_forward_days: 0,
        accrual_mode: "annual_upfront",
        paid_leave: true,
        requires_document_after_days: null,
        allow_half_day: true,
        active: true,
      },
      {
        id: "lcat-el",
        code: "EL",
        name: "Earned Leave",
        annual_entitlement_days: 15,
        carry_forward_allowed: true,
        max_carry_forward_days: 30,
        accrual_mode: "monthly",
        paid_leave: true,
        requires_document_after_days: null,
        allow_half_day: false,
        active: true,
      },
      {
        id: "lcat-ml",
        code: "ML",
        name: "Medical Leave",
        annual_entitlement_days: 10,
        carry_forward_allowed: false,
        max_carry_forward_days: 0,
        accrual_mode: "annual_upfront",
        paid_leave: true,
        requires_document_after_days: 2,
        allow_half_day: true,
        active: true,
      },
      {
        id: "lcat-ad",
        code: "AD",
        name: "Academic Duty",
        annual_entitlement_days: 10,
        carry_forward_allowed: false,
        max_carry_forward_days: 0,
        accrual_mode: "annual_upfront",
        paid_leave: true,
        requires_document_after_days: null,
        allow_half_day: true,
        active: true,
      },
      {
        id: "lcat-mp",
        code: "MP",
        name: "Maternity/Paternity",
        annual_entitlement_days: 90,
        carry_forward_allowed: false,
        max_carry_forward_days: 0,
        accrual_mode: "annual_upfront",
        paid_leave: true,
        requires_document_after_days: 1,
        allow_half_day: false,
        active: true,
      },
      {
        id: "lcat-lwp",
        code: "LWP",
        name: "Loss of Pay",
        annual_entitlement_days: 0,
        carry_forward_allowed: false,
        max_carry_forward_days: 0,
        accrual_mode: "as_earned",
        paid_leave: false,
        requires_document_after_days: null,
        allow_half_day: true,
        active: true,
      },
    ],
    salary_components: [
      {
        id: "sal-basic",
        code: "BASIC",
        name: "Basic Pay",
        kind: "earning",
        calculation_type: "fixed",
        default_value: 0,
        taxable: true,
        optional_statutory: false,
        school_approved: false,
        is_sample: true,
        active: true,
        description: "Core base salary component configured per employee.",
      },
      {
        id: "sal-hra",
        code: "HRA",
        name: "House Rent Allowance",
        kind: "earning",
        calculation_type: "percentage_of_basic",
        default_value: 40,
        taxable: true,
        optional_statutory: false,
        school_approved: false,
        is_sample: true,
        active: true,
        description: "Sample default 40% of Basic; configurable per employee or school policy.",
      },
      {
        id: "sal-trans",
        code: "CONV",
        name: "Conveyance & Special Allowance",
        kind: "earning",
        calculation_type: "fixed",
        default_value: 4500,
        taxable: true,
        optional_statutory: false,
        school_approved: false,
        is_sample: true,
        active: true,
        description: "Configurable monthly allowance.",
      },
      {
        id: "sal-pf-opt",
        code: "PF_EMP",
        name: "Provident Fund (Configurable Employee Contribution)",
        kind: "deduction",
        calculation_type: "fixed",
        default_value: 0,
        taxable: false,
        optional_statutory: true,
        school_approved: false,
        is_sample: true,
        active: true,
        description: "Disabled (₹0) until statutory applicability & school approval are confirmed.",
      },
      {
        id: "sal-pt-opt",
        code: "PT_OPT",
        name: "Professional Tax (State-Configurable)",
        kind: "deduction",
        calculation_type: "fixed",
        default_value: 0,
        taxable: false,
        optional_statutory: true,
        school_approved: false,
        is_sample: true,
        active: true,
        description: "Disabled (₹0) until state slab & school finance sign-off are configured.",
      },
      {
        id: "sal-adv",
        code: "ADV_DED",
        name: "Salary Advance / Recovery",
        kind: "deduction",
        calculation_type: "fixed",
        default_value: 0,
        taxable: false,
        optional_statutory: false,
        school_approved: false,
        is_sample: true,
        active: true,
        description: "Manual recovery or advance deduction configured per employee.",
      },
    ],
    appraisal_cycles: [
      "AY 2025-26 Annual Review",
      "AY 2026-27 Mid-Year Review",
      "Probation 90-Day Check-in",
    ],
    document_categories: [
      "Identity Proof",
      "Academic & Teaching Certificates",
      "Appointment & Contract Letter",
      "Background & Police Verification",
      "Medical Fitness",
      "Driving Licence & Transport Badge",
      "Bank & Tax Declaration",
      "Other HR Document",
    ],
    payroll_policy_disclaimer:
      "Illustrative configuration only. Salary components, statutory deductions (PF/ESI/PT/TDS), and payroll runs require explicit school management and statutory compliance sign-off prior to payout.",
    school_approved: false,
    updated_by: "System Seed (Sample Defaults)",
    updated_at: now,
  };
}

export interface SeedHrExtraContext {
  now: string;
  orgId: string;
  academicYear: string;
  employees: HrEmployee[];
  isoDayOffset: (days: number) => string;
  makeUuid: () => string;
  campusVarthurId: string;
  campusBannerghattaId: string;
  campusWhitefieldId: string;
  staffPanelTeacherId: string;
  staffDemoTeacherId: string;
}

export interface SeedHrTables {
  hr_configs: HrConfig[];
  hr_employee_histories: HrEmployeeHistoryEntry[];
  hr_onboarding_checklists: HrOnboardingChecklist[];
  hr_exit_cases: HrExitCase[];
  hr_attendance_logs: StaffAttendanceLog[];
  hr_attendance_corrections: StaffAttendanceCorrectionRequest[];
  hr_leave_balances: HrLeaveBalance[];
  hr_comp_profiles: HrCompensationProfile[];
  hr_payroll_runs: HrPayrollRun[];
  hr_payroll_items: HrPayrollItem[];
  hr_training_programs: HrTrainingProgram[];
  hr_training_records: HrTrainingRecord[];
  hr_employee_documents: HrEmployeeDocument[];
}

export function buildLeaveBalancesForEmployee(
  emp: HrEmployee,
  config: HrConfig,
  academicYear: string,
  now: string,
  idGen: () => string,
): HrLeaveBalance[] {
  return config.leave_categories
    .filter((cat) => cat.active)
    .map((cat) => ({
      id: idGen(),
      employee_id: emp.id,
      branch_id: emp.branch_id,
      academic_year: academicYear,
      leave_code: cat.code,
      leave_name: cat.name,
      allocated_days: cat.annual_entitlement_days,
      carried_forward_days: 0,
      accrued_days: cat.annual_entitlement_days,
      used_days: cat.code === "EL" && emp.employee_no === "CHV-T015" ? 3 : 0,
      pending_days: 0,
      lwp_days: 0,
      updated_at: now,
    }));
}

export function buildSampleCompProfile(
  emp: HrEmployee,
  now: string,
  idGen: () => string,
): HrCompensationProfile {
  const gross = Math.max(0, Math.round(emp.monthly_ctc_inr || 0));
  const basic = Math.round(gross * 0.5);
  const hra = Math.round(basic * 0.4);
  const conv = Math.max(0, gross - basic - hra);
  return {
    id: idGen(),
    employee_id: emp.id,
    branch_id: emp.branch_id,
    effective_from: emp.joining_date || "2026-04-01",
    pay_frequency: "Monthly",
    basic_inr: basic,
    allowances: [
      {
        component_id: "sal-hra",
        code: "HRA",
        name: "House Rent Allowance",
        kind: "earning",
        amount_inr: hra,
      },
      {
        component_id: "sal-trans",
        code: "CONV",
        name: "Conveyance & Special Allowance",
        kind: "earning",
        amount_inr: conv,
      },
    ],
    deductions: [],
    gross_monthly_inr: basic + hra + conv,
    total_deductions_inr: 0,
    net_monthly_inr: basic + hra + conv,
    school_approved: false,
    is_sample: true,
    revision_history: [
      {
        id: idGen(),
        effective_from: emp.joining_date || "2026-04-01",
        previous_gross_inr: 0,
        new_gross_inr: basic + hra + conv,
        previous_net_inr: 0,
        new_net_inr: basic + hra + conv,
        reason: "Initial sample compensation structure (awaiting school approval)",
        changed_by: "System Seed",
        changed_at: now,
      },
    ],
    updated_by: "System Seed",
    updated_at: now,
  };
}

export function createSeedHrTables(ctx: SeedHrExtraContext): SeedHrTables {
  const config = createDefaultHrConfig(ctx.now, ctx.orgId);
  const { employees, isoDayOffset, makeUuid, now } = ctx;

  const empMap = new Map(employees.map((e) => [e.employee_no, e]));
  const empPanel = empMap.get("CHV-T014");
  const empDemo = empMap.get("CHV-T015");
  const empShruti = empMap.get("CHW-T009");
  const empVikram = empMap.get("CHB-A003");
  const empSec = empMap.get("CHV-SEC01");
  const empPrincipal = empMap.get("CHV-L001");

  const hr_employee_histories: HrEmployeeHistoryEntry[] = employees.map((emp) => ({
    id: makeUuid(),
    employee_id: emp.id,
    branch_id: emp.branch_id,
    event_type: "hired",
    effective_date: emp.joining_date,
    title: `Joined as ${emp.category ?? "Staff"} (${emp.employment_type})`,
    details: `Assigned employee ID ${emp.employee_no}. Reporting to ${emp.reporting_manager}.`,
    previous_value: null,
    new_value: emp.status,
    actor_user_id: null,
    actor_name: "HR Administration",
    created_at: now,
  }));

  if (empVikram) {
    hr_employee_histories.unshift({
      id: makeUuid(),
      employee_id: empVikram.id,
      branch_id: empVikram.branch_id,
      event_type: "exit_initiated",
      effective_date: isoDayOffset(-7),
      title: "Resignation submitted · Notice Period",
      details: "Serving contractual notice period; handover checklist initiated.",
      previous_value: "active",
      new_value: "notice_period",
      actor_user_id: null,
      actor_name: "Ananya Deshmukh",
      created_at: now,
    });
  }

  const hr_onboarding_checklists: HrOnboardingChecklist[] = [];
  if (empShruti) {
    hr_onboarding_checklists.push({
      id: makeUuid(),
      employee_id: empShruti.id,
      branch_id: empShruti.branch_id,
      candidate_id: null,
      status: "in_progress",
      tasks: [
        {
          id: makeUuid(),
          title: "Verify degree & B.Ed. certificates",
          category: "Documentation",
          assigned_to: "Ananya Deshmukh",
          completed: true,
          completed_at: isoDayOffset(-20),
          completed_by: "Ananya Deshmukh",
        },
        {
          id: makeUuid(),
          title: "Background & child-safety clearance",
          category: "Verification",
          assigned_to: "HR Compliance",
          completed: true,
          completed_at: isoDayOffset(-15),
          completed_by: "Ananya Deshmukh",
        },
        {
          id: makeUuid(),
          title: "ERP account & timetable orientation",
          category: "IT & Access",
          assigned_to: "Deepa Krishnan",
          completed: false,
          completed_at: null,
          completed_by: null,
        },
        {
          id: makeUuid(),
          title: "90-day probation induction review",
          category: "Induction",
          assigned_to: "Deepa Krishnan",
          completed: false,
          completed_at: null,
          completed_by: null,
        },
      ],
      created_at: now,
      updated_at: now,
    });
  }

  const hr_exit_cases: HrExitCase[] = empVikram
    ? [
        {
          id: makeUuid(),
          employee_id: empVikram.id,
          branch_id: empVikram.branch_id,
          exit_type: "Resignation",
          reason: "Relocating to hometown for personal family commitments.",
          submitted_on: isoDayOffset(-7),
          notice_period_days: 30,
          proposed_last_working_day: isoDayOffset(23),
          approved_last_working_day: isoDayOffset(23),
          status: "clearance_in_progress",
          exit_interview_notes: null,
          exit_interview_completed: false,
          handover_items: [
            {
              id: makeUuid(),
              label: "Vendor & transport keys handover",
              department: "Administration",
              completed: true,
              verified_by: "Suresh Iyer",
              verified_at: isoDayOffset(-2),
            },
            {
              id: makeUuid(),
              label: "Campus ID badge & laptop return",
              department: "IT & Security",
              completed: false,
              verified_by: null,
              verified_at: null,
            },
            {
              id: makeUuid(),
              label: "Finance & advance settlement check",
              department: "Finance",
              completed: false,
              verified_by: null,
              verified_at: null,
            },
          ],
          access_deactivated: false,
          access_deactivated_at: null,
          access_deactivated_by: null,
          approved_by: "Ananya Deshmukh",
          approved_at: isoDayOffset(-6),
          created_at: now,
          updated_at: now,
        },
      ]
    : [];

  const hr_attendance_logs: StaffAttendanceLog[] = [];
  if (empPanel) {
    hr_attendance_logs.push(
      {
        id: makeUuid(),
        employee_id: empPanel.id,
        staff_member_id: ctx.staffPanelTeacherId,
        branch_id: empPanel.branch_id,
        date: isoDayOffset(-2),
        status: "Present",
        check_in: "07:45",
        check_out: "15:40",
        working_hours: 7.9,
        is_late: false,
        is_early_departure: false,
        source: "self_checkin",
        marked_by: empPanel.full_name,
        marked_at: now,
        updated_at: now,
      },
      {
        id: makeUuid(),
        employee_id: empPanel.id,
        staff_member_id: ctx.staffPanelTeacherId,
        branch_id: empPanel.branch_id,
        date: isoDayOffset(-1),
        status: "Late",
        check_in: "08:25",
        check_out: "15:50",
        working_hours: 7.4,
        is_late: true,
        is_early_departure: false,
        source: "self_checkin",
        remarks: "Arrived 25 mins past 08:00 shift start",
        marked_by: empPanel.full_name,
        marked_at: now,
        updated_at: now,
      },
    );
  }
  if (empDemo) {
    hr_attendance_logs.push({
      id: makeUuid(),
      employee_id: empDemo.id,
      staff_member_id: ctx.staffDemoTeacherId,
      branch_id: empDemo.branch_id,
      date: isoDayOffset(-1),
      status: "Present",
      check_in: "07:50",
      check_out: "15:35",
      working_hours: 7.8,
      is_late: false,
      is_early_departure: false,
      source: "self_checkin",
      marked_by: empDemo.full_name,
      marked_at: now,
      updated_at: now,
    });
  }
  if (empPrincipal) {
    hr_attendance_logs.push({
      id: makeUuid(),
      employee_id: empPrincipal.id,
      staff_member_id: null,
      branch_id: empPrincipal.branch_id,
      date: isoDayOffset(0),
      status: "Present",
      check_in: "07:40",
      check_out: null,
      working_hours: null,
      is_late: false,
      is_early_departure: false,
      source: "manual",
      marked_by: "Ananya Deshmukh",
      marked_at: now,
      updated_at: now,
    });
  }

  const hr_attendance_corrections: StaffAttendanceCorrectionRequest[] = empPanel
    ? [
        {
          id: makeUuid(),
          employee_id: empPanel.id,
          branch_id: empPanel.branch_id,
          date: isoDayOffset(-1),
          requested_status: "Present",
          requested_check_in: "07:55",
          requested_check_out: "15:50",
          reason: "Gate bus morning supervision duty prior to biometric check-in.",
          status: "pending",
          reviewed_by: null,
          reviewed_at: null,
          reviewer_note: null,
          created_at: now,
        },
      ]
    : [];

  const hr_leave_balances: HrLeaveBalance[] = employees.flatMap((emp) =>
    buildLeaveBalancesForEmployee(emp, config, ctx.academicYear, now, makeUuid),
  );

  const hr_comp_profiles: HrCompensationProfile[] = employees.map((emp) =>
    buildSampleCompProfile(emp, now, makeUuid),
  );

  const progSafetyId = makeUuid();
  const progPedagogyId = makeUuid();
  const progTransportId = makeUuid();

  const hr_training_programs: HrTrainingProgram[] = [
    {
      id: progSafetyId,
      branch_id: null,
      title: "POCSO & Child Safeguarding Annual Compliance",
      category: "Safety & Child Protection",
      provider: "Chrysalis Safeguarding Council",
      mandatory: true,
      target_categories: ["Teaching", "Non-Teaching", "Admin", "Security", "Transport"],
      scheduled_date: isoDayOffset(-30),
      due_date: isoDayOffset(15),
      duration_hours: 4,
      status: "in_progress",
      description:
        "Mandatory annual safeguarding, student welfare, and campus reporting protocol workshop.",
      created_by: "Ananya Deshmukh",
      created_at: now,
    },
    {
      id: progPedagogyId,
      branch_id: ctx.campusVarthurId,
      title: "CBSE NEP Competency & CCE Rubric Calibration",
      category: "Pedagogy",
      provider: "Chrysalis Academic Excellence Cell",
      mandatory: true,
      target_categories: ["Teaching"],
      scheduled_date: isoDayOffset(-15),
      due_date: isoDayOffset(25),
      duration_hours: 6,
      status: "in_progress",
      description: "Assessment moderation, PUPA qualitative feedback, and experiential lab design.",
      created_by: "Dr. Nandini Prasad",
      created_at: now,
    },
    {
      id: progTransportId,
      branch_id: null,
      title: "School Fleet Defensive Driving & Emergency Evacuation",
      category: "Transport Safety",
      provider: "Regional Road Safety Academy",
      mandatory: true,
      target_categories: ["Transport", "Security"],
      scheduled_date: isoDayOffset(10),
      due_date: isoDayOffset(30),
      duration_hours: 5,
      status: "scheduled",
      description:
        "Mandatory fleet safety drill, first-aid readiness, and student boarding verification.",
      created_by: "Ananya Deshmukh",
      created_at: now,
    },
  ];

  const hr_training_records: HrTrainingRecord[] = [];
  if (empPanel) {
    hr_training_records.push(
      {
        id: makeUuid(),
        program_id: progSafetyId,
        employee_id: empPanel.id,
        branch_id: empPanel.branch_id,
        status: "completed",
        attended_on: isoDayOffset(-28),
        completed_on: isoDayOffset(-28),
        certificate_doc: null,
        verified_by: "Ananya Deshmukh",
        updated_at: now,
      },
      {
        id: makeUuid(),
        program_id: progPedagogyId,
        employee_id: empPanel.id,
        branch_id: empPanel.branch_id,
        status: "enrolled",
        attended_on: null,
        completed_on: null,
        certificate_doc: null,
        verified_by: null,
        updated_at: now,
      },
    );
  }
  if (empDemo) {
    hr_training_records.push({
      id: makeUuid(),
      program_id: progSafetyId,
      employee_id: empDemo.id,
      branch_id: empDemo.branch_id,
      status: "overdue",
      attended_on: null,
      completed_on: null,
      certificate_doc: null,
      verified_by: null,
      notes: "Reminder issued for safety certification completion.",
      updated_at: now,
    });
  }
  if (empSec) {
    hr_training_records.push({
      id: makeUuid(),
      program_id: progTransportId,
      employee_id: empSec.id,
      branch_id: empSec.branch_id,
      status: "enrolled",
      attended_on: null,
      completed_on: null,
      certificate_doc: null,
      verified_by: null,
      updated_at: now,
    });
  }

  const hr_employee_documents: HrEmployeeDocument[] = [];
  if (empPanel) {
    hr_employee_documents.push({
      id: makeUuid(),
      employee_id: empPanel.id,
      branch_id: empPanel.branch_id,
      category: "Academic & Teaching Certificates",
      title: "M.Sc. Mathematics & B.Ed. Provisional Verification",
      document_no: "BED-2016-8841",
      issued_on: "2016-06-15",
      expiry_date: null,
      file: {
        name: "BEd_Degree_Certificate_Sample.pdf",
        url: "#hr-doc-sample-bed",
        type: "application/pdf",
        size: 142000,
        storageBackend: "external",
      },
      verification_status: "verified",
      verified_by: "Ananya Deshmukh",
      verified_at: isoDayOffset(-40),
      uploaded_by: "Ananya Deshmukh",
      uploaded_by_user_id: null,
      created_at: now,
      updated_at: now,
    });
  }
  if (empSec) {
    hr_employee_documents.push({
      id: makeUuid(),
      employee_id: empSec.id,
      branch_id: empSec.branch_id,
      category: "Background & Police Verification",
      title: "Police & Safety Clearance Certificate",
      document_no: "BLR-SEC-4410",
      issued_on: isoDayOffset(-335),
      expiry_date: isoDayOffset(25),
      file: {
        name: "Security_Clearance_2025.pdf",
        url: "#hr-doc-sample-sec",
        type: "application/pdf",
        size: 98000,
        storageBackend: "external",
      },
      verification_status: "verified",
      verified_by: "Ananya Deshmukh",
      verified_at: isoDayOffset(-330),
      uploaded_by: "Mahesh Gowda",
      uploaded_by_user_id: null,
      created_at: now,
      updated_at: now,
    });
  }

  return {
    hr_configs: [config],
    hr_employee_histories,
    hr_onboarding_checklists,
    hr_exit_cases,
    hr_attendance_logs,
    hr_attendance_corrections,
    hr_leave_balances,
    hr_comp_profiles,
    hr_payroll_runs: [],
    hr_payroll_items: [],
    hr_training_programs,
    hr_training_records,
    hr_employee_documents,
  };
}
