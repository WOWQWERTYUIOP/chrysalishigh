import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPersistenceStateForTests, erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_IX_B_ID,
  CURRENT_SCHEMA_VERSION,
  STAFF_DEMO_TEACHER_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_HR_BRANCH_ID,
  USER_HR_ORG_ID,
  USER_SECURITY_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
  createSeedDatabase,
} from "@/lib/storage/seed";
import {
  CANONICAL_CANDIDATE_STAGES,
  addCandidate,
  applyLeaveRequest,
  approveExitCase,
  calculateLeaveDaysBreakdown,
  checkStaffAvailability,
  completeExitAndDeactivateAccess,
  convertJoinedCandidateToEmployee,
  createAndCalculatePayrollRun,
  createOpening,
  createPayrollAdjustmentRun,
  csvAttendanceDeviceAdapter,
  decideAttendanceCorrection,
  decideLeaveStep,
  enrollEmployeesInTraining,
  exportAttendanceReportCsv,
  exportDocumentExpiryCsv,
  exportPayrollReportCsv,
  exportTrainingComplianceCsv,
  getDocumentExpiryReport,
  getEmployeeSelfServiceBundle,
  getHrEmployeeDetail,
  getHrOverview,
  getPayrollReportsBundle,
  getStaffAttendanceReportsBundle,
  getTrainingComplianceReport,
  importStaffAttendanceBatch,
  listEmployeePayslips,
  listTransportStaffRoster,
  markStaffAttendance,
  parseStaffAttendanceCsv,
  recalculatePayrollRun,
  recordSelfAttendanceCheckInOut,
  saveCompensationProfile,
  saveEmployeeDocument,
  saveHrEmployee,
  saveTrainingProgram,
  scheduleCandidateInterview,
  submitAttendanceCorrection,
  submitExitCase,
  submitHrAppraisalReview,
  submitManagerAppraisal,
  submitSelfAppraisal,
  toSanitizedCsv,
  toggleOnboardingTask,
  transitionPayrollRunStatus,
  updateCandidateInterviewResult,
  updateCandidateStage,
  updateTrainingRecord,
  verifyEmployeeDocument,
  withdrawLeaveRequest,
} from "@/lib/hr-api";
import { getStaffDirectory } from "@/lib/staff-teacher-api";
import { listCampusUsers } from "@/lib/staff-admin.functions";
import { getCeoConsolidatedData } from "@/lib/ceo-api";

const STORAGE_KEY = "chrysalis-erp-store-v2";

const hrOrgActor = { userId: USER_HR_ORG_ID, roles: ["hr_admin"] as "hr_admin"[] };
const hrBranchActor = { userId: USER_HR_BRANCH_ID, roles: ["hr_admin"] as "hr_admin"[] };
const adminActor = { userId: USER_ADMIN_ID, roles: ["campus_admin"] as "campus_admin"[] };
const teacherActor = { userId: USER_TEACHER_ID, roles: ["teacher"] as "teacher"[] };
const studentActor = { userId: USER_STUDENT_ID, roles: ["student"] as "student"[] };
const securityActor = { userId: USER_SECURITY_ID, roles: ["security_staff"] as "security_staff"[] };
const ceoActor = { userId: USER_CEO_ID, roles: ["ceo"] as "ceo"[] };
const superActor = { userId: USER_SUPERADMIN_ID, roles: ["system_admin"] as "system_admin"[] };

beforeEach(() => {
  window.localStorage.clear();
  clearPersistenceStateForTests();
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  clearPersistenceStateForTests();
});

describe("Comprehensive HRMS Module", () => {
  it("migrates legacy v7 stores to v8 while preserving custom non-demo records and hydrating reference hr_configs", () => {
    const base = createSeedDatabase();
    const {
      hr_configs: _hc,
      hr_employee_histories: _hh,
      hr_onboarding_checklists: _ho,
      hr_exit_cases: _hx,
      hr_attendance_logs: _ha,
      hr_attendance_corrections: _hac,
      hr_leave_balances: _hlb,
      hr_comp_profiles: _hcp,
      hr_payroll_runs: _hpr,
      hr_payroll_items: _hpi,
      hr_training_programs: _htp,
      hr_training_records: _htr,
      hr_employee_documents: _hed,
      ...v7Tables
    } = base.tables;

    const customStudent = {
      ...base.tables.students[0]!,
      id: "40000000-0000-4000-8000-999999999999",
      full_name: "Custom Non-Demo Student",
      admission_no: "CUST-901",
    };

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...base,
        schemaVersion: 7,
        isDemoData: false,
        tables: {
          ...v7Tables,
          students: [customStudent],
          hr_employees: [],
          staff_members: [],
          hr_leave_requests: [],
        },
      }),
    );
    clearPersistenceStateForTests();

    const migrated = erpRepo.getDatabase();
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.isDemoData).toBe(false);
    expect(migrated.tables.students.some((s) => s.admission_no === "CUST-901")).toBe(true);
    // Reference config initialized, operational HR tables remain clean (no fake logs)
    expect(migrated.tables.hr_configs.length).toBe(1);
    expect(migrated.tables.hr_configs[0]!.school_approved).toBe(false);
    expect(migrated.tables.hr_attendance_logs.length).toBe(0);
    expect(migrated.tables.hr_payroll_runs.length).toBe(0);
    expect(migrated.tables.hr_exit_cases.length).toBe(0);
  });

  it("maintains single authoritative employee master with bidirectional sync, uniqueness checks, and active picker exclusion on exit", async () => {
    const db = erpRepo.getDatabase();
    const dept = db.tables.departments[0]!;
    const desig = db.tables.designations[0]!;

    // Duplicate employee_no blocked
    const existingEmp = db.tables.hr_employees[0]!;
    await expect(
      saveHrEmployee({
        actor: hrOrgActor,
        branch_id: CAMPUS_VARTHUR_ID,
        department_id: dept.id,
        designation_id: desig.id,
        employee_no: existingEmp.employee_no,
        full_name: "Duplicate Probe",
        email: "dup.probe@chrysalisconnect.in",
        phone: "9900112233",
        category: "Teaching",
        employment_type: "Full-Time",
        status: "active",
        joining_date: "2026-06-01",
        reporting_manager: "Principal",
        qualification: "M.Sc",
        monthly_ctc_inr: 45000,
        leave_balance_days: 12,
      }),
    ).rejects.toThrow(/Duplicate Employee ID/);

    // Duplicate email blocked
    await expect(
      saveHrEmployee({
        actor: hrOrgActor,
        branch_id: CAMPUS_VARTHUR_ID,
        department_id: dept.id,
        designation_id: desig.id,
        employee_no: "CH-UNIQUE-909",
        full_name: "Email Probe",
        email: existingEmp.email,
        phone: "9900112244",
        category: "Teaching",
        employment_type: "Full-Time",
        status: "active",
        joining_date: "2026-06-01",
        reporting_manager: "Principal",
        qualification: "M.Sc",
        monthly_ctc_inr: 45000,
        leave_balance_days: 12,
      }),
    ).rejects.toThrow(/already belongs to employee/);

    // Edit linked teacher master -> propagates to staff_members + profiles
    const teacherEmp = db.tables.hr_employees.find((e) => e.user_id === USER_TEACHER_ID)!;
    const updatedTeacher = await saveHrEmployee({
      ...teacherEmp,
      actor: hrOrgActor,
      full_name: "Ananya Verma (Lead Faculty)",
      subject_specialization: "Applied Physics",
    });
    expect(updatedTeacher.full_name).toBe("Ananya Verma (Lead Faculty)");

    const afterEditDb = erpRepo.getDatabase();
    const syncedStaff = afterEditDb.tables.staff_members.find(
      (s) => s.user_id === USER_TEACHER_ID,
    )!;
    const syncedProfile = afterEditDb.tables.profiles.find((p) => p.id === USER_TEACHER_ID)!;
    expect(syncedStaff.full_name).toBe("Ananya Verma (Lead Faculty)");
    expect(syncedProfile.full_name).toBe("Ananya Verma (Lead Faculty)");

    // Initiate & complete exit on demo teacher -> deactivates access, clears active class assignment, excludes from active pickers, preserves historical records
    const exitCase = await submitExitCase(
      {
        employee_id: teacherEmp.id,
        exit_type: "Resignation",
        reason: "Relocating to another city",
        notice_period_days: 30,
        proposed_last_working_day: "2026-08-31",
      },
      hrOrgActor,
    );
    await approveExitCase(
      { exitCaseId: exitCase.id, approved_last_working_day: "2026-08-31" },
      hrOrgActor,
    );
    const completedExit = await completeExitAndDeactivateAccess(
      { exitCaseId: exitCase.id, finalStatus: "resigned", deactivateAccess: true },
      hrOrgActor,
    );
    expect(completedExit.status).toBe("completed");
    expect(completedExit.access_deactivated).toBe(true);

    const postExitDb = erpRepo.getDatabase();
    const postEmp = postExitDb.tables.hr_employees.find((e) => e.id === teacherEmp.id)!;
    expect(postEmp.status).toBe("resigned");
    expect(postEmp.access_active).toBe(false);

    // Active class teacher assignment cleared without deleting historical employee/staff records
    const assignedClass = postExitDb.tables.classes.find((c) => c.id === CLASS_IX_B_ID)!;
    expect(assignedClass.class_teacher_id).toBeNull();
    expect(postExitDb.tables.hr_employees.some((e) => e.id === teacherEmp.id)).toBe(true);

    // Excluded from active staff directory & class teacher picker
    const activeDir = getStaffDirectory(CAMPUS_VARTHUR_ID, {
      userId: USER_ADMIN_ID,
      roles: ["campus_admin"],
    });
    expect(activeDir.some((s) => s.id === STAFF_DEMO_TEACHER_ID)).toBe(false);

    const adminUser = postExitDb.users.find((u) => u.id === USER_ADMIN_ID)!;
    await erpRepo.signInWithPassword(adminUser.email, "Admin@123");
    const activeTeachers = await listCampusUsers({
      data: { campusId: CAMPUS_VARTHUR_ID, role: "teacher" },
    });
    expect(activeTeachers.users.some((u) => u.id === USER_TEACHER_ID)).toBe(false);
  });

  it("enforces 11-stage ATS pipeline, interview logging, Joined-only employee conversion, and onboarding checklist creation", async () => {
    expect(CANONICAL_CANDIDATE_STAGES).toEqual([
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
    ]);

    const db = erpRepo.getDatabase();
    const dept = db.tables.departments[0]!;
    const opening = await createOpening(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        department_id: dept.id,
        designation_title: "Chemistry Educator",
        category: "Teaching",
        employment_type: "Probation",
        positions: 1,
        required_qualification: "M.Sc Chemistry, B.Ed",
        min_experience_years: 3,
        description: "Senior Secondary Chemistry Lab & CBSE",
        priority: "high",
        hiring_manager: "Principal",
        target_date: "2026-07-15",
      },
      hrOrgActor,
    );

    const cand = await addCandidate(
      {
        opening_id: opening.id,
        branch_id: CAMPUS_VARTHUR_ID,
        full_name: "Dr. Meera Subramanian",
        email: "meera.chem@example.in",
        phone: "9845011223",
        qualification: "PhD Chemistry",
        experience_years: 5,
        source: "Referral",
        notes: "Strong CBSE lab experience",
      },
      hrOrgActor,
    );
    expect(cand.stage).toBe("Applied");

    const withInt = await scheduleCandidateInterview(
      {
        candidateId: cand.id,
        round_name: "Demo Class & Subject Panel",
        scheduled_at: "2026-06-12T10:30",
        mode: "In-Person",
        interviewer: "Academic Dean",
      },
      hrOrgActor,
    );
    expect(withInt.stage).toBe("Interview Scheduled");

    const scored = await updateCandidateInterviewResult(
      {
        candidateId: cand.id,
        interviewId: withInt.interviews![0]!.id,
        rating: 5,
        recommendation: "Strong Hire",
        feedback: "Excellent lab safety and concept clarity.",
      },
      hrOrgActor,
    );
    expect(scored.stage).toBe("Interview Completed");

    // Cannot convert before stage is "Joined"
    await expect(
      convertJoinedCandidateToEmployee({ candidateId: cand.id }, hrOrgActor),
    ).rejects.toThrow(/Only candidates at stage "Joined"/);

    await updateCandidateStage(
      { candidateId: cand.id, stage: "Joined", note: "Reported on joining date" },
      hrOrgActor,
    );

    const converted = await convertJoinedCandidateToEmployee(
      {
        candidateId: cand.id,
        employee_no: "CH-VAR-888",
        joining_date: "2026-06-15",
        monthly_ctc_inr: 62000,
      },
      hrOrgActor,
    );
    expect(converted.employee.employee_no).toBe("CH-VAR-888");
    expect(converted.checklist.tasks.length).toBeGreaterThanOrEqual(4);

    // Duplicate conversion blocked
    await expect(
      convertJoinedCandidateToEmployee({ candidateId: cand.id }, hrOrgActor),
    ).rejects.toThrow(/Duplicate conversion blocked/);

    // Toggle onboarding task updates checklist completion state
    const firstTask = converted.checklist.tasks[0]!;
    const updatedChecklist = await toggleOnboardingTask(
      {
        checklistId: converted.checklist.id,
        taskId: firstTask.id,
        completed: true,
        notes: "Verified original degree certificates",
      },
      hrOrgActor,
    );
    expect(updatedChecklist.status).toBe("in_progress");
    expect(updatedChecklist.tasks[0]!.completed).toBe(true);
  });

  it("handles staff attendance marking, self check-in/out, CSV/device adapter import, regularization, and 7 sanitized CSV reports", async () => {
    const db = erpRepo.getDatabase();
    const teacherEmp = db.tables.hr_employees.find((e) => e.user_id === USER_TEACHER_ID)!;

    // Late check-in automatically flagged
    const marked = await markStaffAttendance(
      {
        employee_id: teacherEmp.id,
        date: "2026-05-11",
        status: "Present",
        check_in: "09:10",
        check_out: "16:30",
        remarks: "=CMD('injection-check')",
      },
      hrOrgActor,
    );
    expect(marked.is_late).toBe(true);
    expect(marked.status).toBe("Late");

    // Self check-in/out by teacher
    const checkInLog = await recordSelfAttendanceCheckInOut(
      { action: "check_in", date: "2026-05-12", time: "07:55" },
      teacherActor,
    );
    expect(checkInLog.check_in).toBe("07:55");
    expect(checkInLog.status).toBe("Present");

    const checkOutLog = await recordSelfAttendanceCheckInOut(
      { action: "check_out", date: "2026-05-12", time: "16:15" },
      teacherActor,
    );
    expect(checkOutLog.check_out).toBe("16:15");
    expect(checkOutLog.working_hours).toBeCloseTo(8.3, 1);

    // CSV parsing & device adapter import
    const csv = `employee_no,date,status,check_in,check_out,device_ref\n${teacherEmp.employee_no},2026-05-13,Present,07:58,16:10,GATE-BIO-1\nUNKNOWN-999,2026-05-13,Present,08:00,16:00,GATE-1`;
    const parsed = parseStaffAttendanceCsv(csv);
    expect(parsed.rows.length).toBe(2);
    const importRes = await csvAttendanceDeviceAdapter.importLogs(parsed.rows, hrOrgActor);
    expect(importRes.imported + importRes.updated).toBe(1);
    expect(importRes.errors.length).toBe(1);

    // Self attendance regularization + approval updates attendance log
    const corr = await submitAttendanceCorrection(
      {
        employee_id: teacherEmp.id,
        date: "2026-05-11",
        requested_status: "Present",
        requested_check_in: "08:00",
        requested_check_out: "16:30",
        reason: "=SUM(1,2) Morning bus breakdown",
      },
      teacherActor,
    );
    const decided = await decideAttendanceCorrection(
      { id: corr.id, decision: "approved", reviewer_note: "Approved per transport alert" },
      hrOrgActor,
    );
    expect(decided.status).toBe("approved");

    // 7 Attendance Reports + CSV formula injection defense
    const bundle = getStaffAttendanceReportsBundle({
      branchId: CAMPUS_VARTHUR_ID,
      month: "2026-05",
      date: "2026-05-11",
      actor: hrOrgActor,
    });
    expect(bundle.dailyRegister.length).toBeGreaterThan(0);
    expect(bundle.monthlySummary.length).toBeGreaterThan(0);
    expect(bundle.departmentSummary.length).toBeGreaterThan(0);
    expect(bundle.branchComparison.length).toBeGreaterThan(0);
    expect(bundle.regularizationAudit.length).toBeGreaterThan(0);

    const regCsv = exportAttendanceReportCsv("regularization_audit", bundle);
    expect(regCsv.csv).toContain("'=SUM(1,2) Morning bus breakdown");

    const sanitized = toSanitizedCsv(["Note"], [["+evil"], ["-evil"], ["@evil"], ["=evil"]]);
    expect(sanitized).toContain("'+evil");
    expect(sanitized).toContain("'-evil");
    expect(sanitized).toContain("'@evil");
    expect(sanitized).toContain("'=evil");

    // Also validate batch wrapper directly
    const batch = await importStaffAttendanceBatch(
      [{ employee_no: teacherEmp.employee_no, date: "2026-05-14", status: "Work From Home" }],
      "csv_import",
      hrOrgActor,
    );
    expect(batch.imported + batch.updated).toBe(1);
  });

  it("calculates leave days excluding holidays & weekly offs, enforces overlap & LWP spillover, multi-step approval, and withdrawal balance restoration", async () => {
    const db = erpRepo.getDatabase();
    const teacherEmp = db.tables.hr_employees.find((e) => e.user_id === USER_TEACHER_ID)!;

    // Seed a branch holiday on Wednesday 2026-06-17
    erpRepo.updateDatabase((d) => {
      d.tables.calendar_events.push({
        id: "hol-hr-test-1",
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Mid-Week Institutional Holiday",
        description: "Test holiday",
        event_type: "Holiday",
        start_date: "2026-06-17",
        end_date: "2026-06-17",
        target_audience: "All",
        created_by: USER_ADMIN_ID,
        created_at: new Date().toISOString(),
      });
    });

    // Range Tue 2026-06-16 to Mon 2026-06-22 (7 days total: excludes Sun 2026-06-21 weekly off + Wed 2026-06-17 holiday = 5 working days)
    const breakdown = calculateLeaveDaysBreakdown({
      branchId: CAMPUS_VARTHUR_ID,
      fromDate: "2026-06-16",
      toDate: "2026-06-22",
    });
    expect(breakdown.excludedHolidays).toBe(1);
    expect(breakdown.excludedWeeklyOffs).toBe(1);
    expect(breakdown.totalDays).toBe(5);

    // Half-day calc
    const halfCalc = calculateLeaveDaysBreakdown({
      branchId: CAMPUS_VARTHUR_ID,
      fromDate: "2026-06-16",
      toDate: "2026-06-16",
      isHalfDay: true,
    });
    expect(halfCalc.totalDays).toBe(0.5);

    // Apply Casual Leave exceeding remaining balance -> LWP spillover calculated cleanly
    const balBefore = erpRepo
      .getDatabase()
      .tables.hr_leave_balances.find(
        (b) => b.employee_id === teacherEmp.id && b.leave_code === "CL",
      )!;
    const reqDays = Math.max(
      2,
      balBefore.accrued_days - balBefore.used_days - balBefore.pending_days + 2,
    );
    // Find clean future weekday range without holiday conflicts
    const longLeave = await applyLeaveRequest(
      {
        employee_id: teacherEmp.id,
        leave_type: "Casual Leave",
        from_date: "2026-09-07",
        to_date: "2026-09-22",
        days: reqDays,
        reason: "Extended family function",
      },
      teacherActor,
    );
    expect(longLeave.lwp_days).toBeGreaterThan(0);

    // Overlapping leave rejected
    await expect(
      applyLeaveRequest(
        {
          employee_id: teacherEmp.id,
          leave_type: "Sick Leave",
          from_date: "2026-09-08",
          to_date: "2026-09-09",
          reason: "Overlap test",
        },
        teacherActor,
      ),
    ).rejects.toThrow(/Overlapping/);

    // Manager step -> stays pending for HR step
    const afterMgr = await decideLeaveStep(
      { id: longLeave.id, step: "manager", decision: "approved", note: "Cover arranged" },
      adminActor,
    );
    expect(afterMgr.manager_status).toBe("approved");
    expect(afterMgr.status).toBe("pending");

    // HR step -> finalizes approval and deducts balances
    const afterHr = await decideLeaveStep(
      { id: longLeave.id, step: "hr", decision: "approved", note: "Verified balances & LWP" },
      hrOrgActor,
    );
    expect(afterHr.status).toBe("approved");

    const balAfterApprove = erpRepo
      .getDatabase()
      .tables.hr_leave_balances.find(
        (b) => b.employee_id === teacherEmp.id && b.leave_code === "CL",
      )!;
    expect(balAfterApprove.used_days).toBeGreaterThan(balBefore.used_days);
    expect(balAfterApprove.lwp_days).toBeGreaterThanOrEqual(longLeave.lwp_days);

    // Employee withdraws approved leave -> balances restored
    const withdrawn = await withdrawLeaveRequest(longLeave.id, teacherActor);
    expect(withdrawn.status).toBe("withdrawn");
    const balAfterWithdraw = erpRepo
      .getDatabase()
      .tables.hr_leave_balances.find(
        (b) => b.employee_id === teacherEmp.id && b.leave_code === "CL",
      )!;
    expect(balAfterWithdraw.used_days).toBe(balBefore.used_days);
    expect(balAfterWithdraw.lwp_days).toBe(balBefore.lwp_days);
  });

  it("runs full payroll workflow with LWP proration, revision history, duplicate-period lock, immutable Finalised/Paid lock, reversal + adjustment, self-only payslips, and 7 payroll reports", async () => {
    const db = erpRepo.getDatabase();
    const teacherEmp = db.tables.hr_employees.find((e) => e.user_id === USER_TEACHER_ID)!;
    const otherEmp = db.tables.hr_employees.find(
      (e) => e.id !== teacherEmp.id && e.branch_id === CAMPUS_VARTHUR_ID,
    )!;

    // Save compensation revision & verify revision history
    const updatedProfile = await saveCompensationProfile(
      {
        employee_id: teacherEmp.id,
        effective_from: "2026-07-01",
        basic_inr: 32000,
        allowances: [
          {
            code: "HRA",
            name: "House Rent Allowance",
            kind: "earning",
            amount_inr: 12000,
            is_sample: true,
          },
        ],
        deductions: [
          {
            code: "DED_1",
            name: "Configured Deduction",
            kind: "deduction",
            amount_inr: 2000,
            is_sample: true,
          },
        ],
        reason: "Annual increment cycle",
        school_approved: false,
      },
      hrOrgActor,
    );
    expect(updatedProfile.gross_monthly_inr).toBe(44000);
    expect(updatedProfile.net_monthly_inr).toBe(42000);
    expect(updatedProfile.revision_history.length).toBeGreaterThanOrEqual(1);
    expect(updatedProfile.is_sample).toBe(true);

    // Record 2 days absent in 2026-07 so LWP deduction triggers cleanly
    await markStaffAttendance(
      { employee_id: teacherEmp.id, date: "2026-07-06", status: "Absent" },
      hrOrgActor,
    );
    await markStaffAttendance(
      { employee_id: teacherEmp.id, date: "2026-07-07", status: "Absent" },
      hrOrgActor,
    );

    const { run, items } = await createAndCalculatePayrollRun(
      { pay_month: "2026-07", branch_id: CAMPUS_VARTHUR_ID, notes: "July 2026 Varthur run" },
      hrOrgActor,
    );
    expect(run.status).toBe("Calculated");
    const teacherItem = items.find((i) => i.employee_id === teacherEmp.id)!;
    expect(teacherItem.lwp_days).toBe(2);
    expect(teacherItem.lwp_deduction_inr).toBeGreaterThan(0);

    // Duplicate period lock prevents creating another active run for same branch & month
    await expect(
      createAndCalculatePayrollRun(
        { pay_month: "2026-07", branch_id: CAMPUS_VARTHUR_ID },
        hrOrgActor,
      ),
    ).rejects.toThrow(/Duplicate payroll blocked/);

    // Workflow transitions: Calculated -> Under Review -> Approved -> Finalised -> Paid
    await transitionPayrollRunStatus({ runId: run.id, targetStatus: "Under Review" }, hrOrgActor);
    await transitionPayrollRunStatus({ runId: run.id, targetStatus: "Approved" }, hrOrgActor);
    const finalised = await transitionPayrollRunStatus(
      { runId: run.id, targetStatus: "Finalised" },
      hrOrgActor,
    );
    expect(finalised.status).toBe("Finalised");

    // Immutable lock after Finalised prevents recalculation
    await expect(recalculatePayrollRun(run.id, hrOrgActor)).rejects.toThrow(/Immutable lock/);

    const paid = await transitionPayrollRunStatus(
      { runId: run.id, targetStatus: "Paid" },
      hrOrgActor,
    );
    expect(paid.status).toBe("Paid");

    // Payslip privacy: teacher sees own finalized payslip, blocked from peer's payslip
    const ownSlips = await listEmployeePayslips(teacherEmp.id, teacherActor);
    expect(ownSlips.payslips.length).toBe(1);
    expect(ownSlips.payslips[0]!.run.id).toBe(run.id);

    await expect(listEmployeePayslips(otherEmp.id, teacherActor)).rejects.toThrow(/Forbidden/);

    // Adjustment run against Finalised/Paid run
    const adj = await createPayrollAdjustmentRun(
      {
        related_run_id: run.id,
        adjustments: [
          {
            employee_id: teacherEmp.id,
            delta_earning_inr: 1500,
            delta_deduction_inr: 0,
            remarks: "Transport duty allowance arrears",
          },
        ],
      },
      hrOrgActor,
    );
    expect(adj.run.run_type).toBe("adjustment");
    expect(adj.run.total_net_inr).toBe(1500);

    // Reversal requires mandatory reason
    await expect(
      transitionPayrollRunStatus(
        { runId: run.id, targetStatus: "Reversed", reason: "" },
        hrOrgActor,
      ),
    ).rejects.toThrow(/reversal reason is required/);

    const reversed = await transitionPayrollRunStatus(
      {
        runId: run.id,
        targetStatus: "Reversed",
        reason: "Correction required for substitute allowance",
      },
      hrOrgActor,
    );
    expect(reversed.status).toBe("Reversed");

    // Reversal frees period lock for rerun
    const rerun = await createAndCalculatePayrollRun(
      { pay_month: "2026-07", branch_id: CAMPUS_VARTHUR_ID },
      hrOrgActor,
    );
    expect(rerun.run.status).toBe("Calculated");

    // 7 Payroll Reports + CSV export
    const pBundle = getPayrollReportsBundle({
      branchId: CAMPUS_VARTHUR_ID,
      runId: rerun.run.id,
      actor: hrOrgActor,
    });
    expect(pBundle.monthlyRegister.length).toBeGreaterThan(0);
    expect(pBundle.departmentBreakdown.length).toBeGreaterThan(0);
    expect(pBundle.branchSummary.length).toBeGreaterThan(0);
    expect(pBundle.componentSummary.length).toBeGreaterThan(0);
    expect(pBundle.lwpSummary.length).toBeGreaterThan(0);
    expect(pBundle.revisionHistory.length).toBeGreaterThan(0);
    expect(pBundle.reversalAndAdjustmentAudit.length).toBeGreaterThanOrEqual(2);

    expect(exportPayrollReportCsv("register", pBundle).csv).toContain(teacherEmp.employee_no);
    expect(exportPayrollReportCsv("reversals", pBundle).csv).toContain("Reversed");
  });

  it("supports multi-actor appraisals, training compliance overdue checks, and employee document verification + expiry tracking", async () => {
    const db = erpRepo.getDatabase();
    const teacherEmp = db.tables.hr_employees.find((e) => e.user_id === USER_TEACHER_ID)!;

    // 1. Multi-actor appraisal pipeline: self -> manager -> HR -> completed
    const selfApp = await submitSelfAppraisal(
      {
        employee_id: teacherEmp.id,
        cycle: "AY 2026-27",
        self_rating: 4.4,
        self_summary: "Completed physics lab modernization and peer coaching.",
      },
      teacherActor,
    );
    expect(selfApp.status).toBe("manager_review");

    const mgrApp = await submitManagerAppraisal(
      {
        appraisalId: selfApp.id,
        manager_rating: 4.6,
        manager_comments: "Strong student outcomes in Board practicals.",
        pedagogy_score: 4.7,
        punctuality_score: 4.5,
        collaboration_score: 4.6,
        recommendation: "Merit Increment",
      },
      adminActor,
    );
    expect(mgrApp.status).toBe("hr_review");

    const hrApp = await submitHrAppraisalReview(
      {
        appraisalId: mgrApp.id,
        hr_review_notes: "Approved for increment cycle.",
        final_rating: 4.7,
      },
      hrOrgActor,
    );
    expect(hrApp.status).toBe("completed");
    expect(hrApp.rating).toBe(4.7);

    // 2. Training compliance + overdue detection
    const prog = await saveTrainingProgram(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "POCSO & Child Safety Renewal 2026",
        category: "Compliance & Safety",
        provider: "District Child Protection Unit",
        mandatory: true,
        target_categories: ["Teaching", "Support"],
        scheduled_date: "2026-01-15",
        due_date: "2026-02-01", // past due
        duration_hours: 4,
        status: "scheduled",
        description: "Mandatory annual safeguarding compliance.",
      },
      hrOrgActor,
    );
    const enrolled = await enrollEmployeesInTraining(prog.id, [teacherEmp.id], hrOrgActor);
    expect(enrolled).toBe(1);

    const tRep = getTrainingComplianceReport({ branchId: CAMPUS_VARTHUR_ID, actor: hrOrgActor });
    expect(tRep.overdueCount).toBeGreaterThanOrEqual(1);
    const tCsv = exportTrainingComplianceCsv(tRep);
    expect(tCsv.csv).toContain("POCSO & Child Safety Renewal 2026");

    const rec = tRep.rows.find((r) => r.programTitle === "POCSO & Child Safety Renewal 2026")!;
    await updateTrainingRecord({ recordId: rec.recordId, status: "completed" }, hrOrgActor);
    const tRepAfter = getTrainingComplianceReport({
      branchId: CAMPUS_VARTHUR_ID,
      actor: hrOrgActor,
    });
    const updatedRow = tRepAfter.rows.find((r) => r.recordId === rec.recordId)!;
    expect(updatedRow.status).toBe("completed");

    // 3. Employee Document Vault & expiry tracking
    const uploadedDoc = await saveEmployeeDocument(
      {
        employee_id: teacherEmp.id,
        category: "Police Verification",
        title: "Police Clearance Certificate",
        document_no: "PCC-2025-88",
        issued_on: "2025-01-01",
        expiry_date: "2026-01-01", // expired
        file: {
          storage_key: "vault-doc-1",
          file_name: "pcc.pdf",
          mime_type: "application/pdf",
          original_size_bytes: 2048,
          stored_size_bytes: 2048,
          uploaded_at: new Date().toISOString(),
        },
      },
      teacherActor,
    );
    const verifiedDoc = await verifyEmployeeDocument(
      { documentId: uploadedDoc.id, decision: "verified" },
      hrOrgActor,
    );
    expect(verifiedDoc.verification_status).toBe("verified");

    const expRep = getDocumentExpiryReport({ branchId: CAMPUS_VARTHUR_ID, actor: hrOrgActor });
    expect(expRep.expiredCount).toBeGreaterThanOrEqual(1);
    expect(exportDocumentExpiryCsv(expRep).csv).toContain("Police Clearance Certificate");
  });

  it("enforces granular RBAC, branch isolation, self-service scoping, and exposes accurate CEO Workforce + Finalized Payroll metrics", async () => {
    const db = erpRepo.getDatabase();
    const kadugodiEmp = db.tables.hr_employees.find((e) => e.branch_id === CAMPUS_KADUGODI_ID)!;
    const varthurEmp = db.tables.hr_employees.find((e) => e.branch_id === CAMPUS_VARTHUR_ID)!;

    // Student & Security cannot access HR overview or employee directory
    await expect(getHrOverview({ userId: USER_STUDENT_ID, roles: ["student"] })).rejects.toThrow(
      /Forbidden|Permission/,
    );
    await expect(getHrEmployeeDetail(varthurEmp.id, securityActor)).rejects.toThrow(/Forbidden/);
    await expect(getEmployeeSelfServiceBundle(studentActor)).rejects.toThrow(/Forbidden/);

    // Varthur Branch HR cannot view or edit Kadugodi employee or run Kadugodi payroll
    await expect(getHrEmployeeDetail(kadugodiEmp.id, hrBranchActor)).rejects.toThrow(
      /Cross-branch|Forbidden/,
    );
    await expect(
      createAndCalculatePayrollRun(
        { pay_month: "2026-08", branch_id: CAMPUS_KADUGODI_ID },
        hrBranchActor,
      ),
    ).rejects.toThrow(/Cross-branch|Forbidden/);

    // Teacher self-service bundle resolves own employee record cleanly
    const selfBundle = await getEmployeeSelfServiceBundle(teacherActor);
    expect(selfBundle.employee?.user_id).toBe(USER_TEACHER_ID);

    // Before finalizing payroll, CEO keeps unavailableMetrics.payrollExpenditure.value === null & hasFinalizedPayroll === false
    const ceoBefore = await getCeoConsolidatedData(null, ceoActor);
    expect(ceoBefore.finance.unavailableMetrics.payrollExpenditure.value).toBeNull();
    expect(ceoBefore.finance.payrollSummary.hasFinalizedPayroll).toBe(false);

    // Finalize a payroll run -> CEO Finance & Workforce reflect live finalized payroll without breaking unavailableMetrics
    const { run } = await createAndCalculatePayrollRun(
      { pay_month: "2026-08", branch_id: CAMPUS_VARTHUR_ID },
      hrOrgActor,
    );
    await transitionPayrollRunStatus({ runId: run.id, targetStatus: "Approved" }, hrOrgActor);
    await transitionPayrollRunStatus({ runId: run.id, targetStatus: "Finalised" }, hrOrgActor);

    const ceoAfter = await getCeoConsolidatedData(null, ceoActor);
    expect(ceoAfter.finance.payrollSummary.hasFinalizedPayroll).toBe(true);
    expect(ceoAfter.finance.payrollSummary.totalNetInr).toBe(run.total_net_inr);
    expect(ceoAfter.finance.unavailableMetrics.payrollExpenditure.value).toBeNull();

    // Transport Staff Readiness & Availability respects approved leave & licence expiry
    const driver = await saveHrEmployee({
      actor: superActor,
      branch_id: CAMPUS_VARTHUR_ID,
      department_id: db.tables.departments[0]!.id,
      designation_id: db.tables.designations[0]!.id,
      employee_no: "CH-TRN-701",
      full_name: "Ramesh Transport Driver",
      email: "ramesh.driver@chrysalisconnect.in",
      phone: "9880011220",
      category: "Transport",
      employment_type: "Full-Time",
      status: "active",
      joining_date: "2025-04-01",
      reporting_manager: "Transport Coordinator",
      qualification: "Heavy Vehicle Badge",
      transport_meta: {
        role_type: "Driver",
        licence_no: "KA-01-DL-9988",
        licence_expiry: "2025-12-31", // expired
        badge_no: "BG-441",
        medical_clearance_expiry: "2027-03-31",
        assigned_route_hint: "Route V-2",
      },
      monthly_ctc_inr: 24000,
      leave_balance_days: 12,
    });

    const availToday = checkStaffAvailability(driver.id, "2026-08-10");
    expect(availToday.available).toBe(true);

    const roster = listTransportStaffRoster({
      branchId: CAMPUS_VARTHUR_ID,
      date: "2026-08-10",
      actor: hrOrgActor,
    });
    const driverEntry = roster.find((r) => r.employee.id === driver.id)!;
    expect(driverEntry.licenceExpired).toBe(true);
    expect(driverEntry.medicalExpired).toBe(false);
  });
});
