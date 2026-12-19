import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  acknowledgeOperationalAlert,
  buildCeoConsolidatedCsv,
  getCeoConsolidatedData,
  updateExecutiveTaskStatus,
} from "@/lib/ceo-api";
import { clearPersistenceStateForTests, erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_BANNERGHATTA_ID,
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  CLASS_KADUGODI_X_A_ID,
  DEMO_CLASS_ID,
  STUDENT_DEMO_ROW_ID,
  USER_ADMIN_ID,
  USER_CEO_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
  USER_TEACHER_ID,
} from "@/lib/storage/seed";

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function isoOffset(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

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

describe("CEO Portal — Live Data Integration & Executive Analytics", () => {
  it("1. computes branch-level live aggregations without falling back to static campuses figures", async () => {
    const varthur = await getCeoConsolidatedData(CAMPUS_VARTHUR_ID, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    expect(varthur.scopedBranches).toHaveLength(1);
    expect(varthur.branchScorecards).toHaveLength(1);
    const vCard = varthur.branchScorecards[0]!;
    // Seeded Varthur has 25 students (NOT static campuses.enrolled_students = 1328)
    expect(vCard.activeStudentsCount).toBe(25);
    expect(vCard.activeStudentsCount).not.toBe(vCard.branch.enrolled_students);
    expect(vCard.classesCount).toBe(17);
    expect(vCard.recordedFeeCollectedInr).toBe(135000); // 54000 + 54000 + 27000
    expect(vCard.pendingFeeRequestsInr).toBe(54000);
    expect(vCard.verifiedCafeteriaRevenueInr).toBe(3120);
    expect(vCard.totalRecordedRevenueInr).toBe(138120);

    // Kadugodi has 0 students, 1 class, 0 attendance/academic/fee rows -> must return 0 and null (not static 1114 / 94.1%)
    const kadugodi = await getCeoConsolidatedData(CAMPUS_KADUGODI_ID, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    const kCard = kadugodi.branchScorecards[0]!;
    expect(kCard.activeStudentsCount).toBe(0);
    expect(kCard.classesCount).toBe(1);
    expect(kCard.todayAttendance.ratePct).toBeNull();
    expect(kCard.periodAttendance.ratePct).toBeNull();
    expect(kCard.academicScorePct).toBeNull();
    expect(kCard.recordedFeeCollectedInr).toBe(0);
    expect(kCard.uniqueStaffCount).toBe(2);
  });

  it("2. computes school-wide consolidated aggregation across all branches", async () => {
    const all = await getCeoConsolidatedData("all", {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    expect(all.scopedBranches).toHaveLength(6);
    expect(all.kpis.branchCount).toBe(6);
    expect(all.kpis.totalActiveStudents).toBe(25);
    expect(all.kpis.totalClasses).toBe(18);
    expect(all.kpis.totalUniqueStaff).toBe(13); // 12 hr_employees + 1 unique staff_member (Campus Admin)
    expect(all.kpis.activeUniqueStaff).toBe(11); // 1 on_leave, 1 notice_period
    expect(all.kpis.recordedFeeCollectedInr).toBe(135000);
    expect(all.kpis.verifiedCafeteriaRevenueInr).toBe(3120);
    expect(all.kpis.totalRecordedRevenueInr).toBe(138120);
    expect(all.kpis.openAlertsCount).toBe(3);
    expect(all.kpis.criticalAlertsCount).toBe(1);
    expect(all.operations.events.length).toBe(11); // 4 institutional + 7 calendar
  });

  it("3. filters out alumni/inactive/withdrawn students and resolves branch via class_id fallback", async () => {
    erpRepo.updateDatabase((db) => {
      db.tables.students.push(
        {
          ...db.tables.students[0]!,
          id: "stu-kadugodi-no-campus",
          class_id: CLASS_KADUGODI_X_A_ID,
          campus_id: null,
          user_id: null,
          full_name: "Kadugodi Active Student",
          admission_no: "CHK-001",
          academic_group: "General",
        },
        {
          ...db.tables.students[0]!,
          id: "stu-kadugodi-alumni",
          class_id: CLASS_KADUGODI_X_A_ID,
          campus_id: CAMPUS_KADUGODI_ID,
          user_id: null,
          full_name: "Kadugodi Alumni Student",
          admission_no: "CHK-002",
          academic_group: "Alumni-CurrentYear",
        },
        {
          ...db.tables.students[0]!,
          id: "stu-kadugodi-withdrawn",
          class_id: CLASS_KADUGODI_X_A_ID,
          campus_id: CAMPUS_KADUGODI_ID,
          user_id: null,
          full_name: "Kadugodi Withdrawn Student",
          admission_no: "CHK-003",
          status: "withdrawn",
        } as (typeof db.tables.students)[0],
      );
    });

    const kad = await getCeoConsolidatedData(CAMPUS_KADUGODI_ID, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    expect(kad.kpis.totalActiveStudents).toBe(1);
  });

  it("4. reconciles attendance_records and attendance_days by canonical student+date without double counting", async () => {
    const today = isoToday();
    const yesterday = isoOffset(-1);

    erpRepo.updateDatabase((db) => {
      // Seed already has attendance_records(USER_STUDENT_ID, today, present)
      // and attendance_records(USER_STUDENT_ID, yesterday, present) + attendance_days(STUDENT_DEMO_ROW_ID, yesterday, present)
      // Add an overlapping attendance_days entry for STUDENT_DEMO_ROW_ID on today with DIFFERENT status ("absent")
      db.tables.attendance_days.push({
        id: "att-day-conflict-today",
        student_id: STUDENT_DEMO_ROW_ID,
        date: today,
        status: "absent",
        remarks: "Conflict test",
        created_at: new Date().toISOString(),
      });
      // Add a unique attendance_days entry for STUDENT_DEMO_ROW_ID two weeks ago
      db.tables.attendance_days.push({
        id: "att-day-unique-old",
        student_id: STUDENT_DEMO_ROW_ID,
        date: isoOffset(-14),
        status: "present",
        remarks: null,
        created_at: new Date().toISOString(),
      });
    });

    const res = await getCeoConsolidatedData(CAMPUS_VARTHUR_ID, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });

    // Today has 3 unique students in seed (USER_STUDENT_ID, USER_STUDENT_2_ID, USER_STUDENT_3_ID), NOT 4!
    expect(res.attendance.today.totalMarked).toBe(3);
    // Priority goes to attendance_records (present, present, late -> 3/3 = 100%)
    expect(res.attendance.today.ratePct).toBe(100);
    expect(res.attendance.today.discrepancyCount).toBe(1);

    // Seed has 5 attendance_records (3 today + 2 yesterday) + 7 attendance_days (yesterday overlaps USER_STUDENT_ID -> deduplicated) + 1 newly added unique (-14) = 12 unique marks
    expect(res.attendance.period.totalMarked).toBe(12);
    expect(res.attendance.period.discrepancyCount).toBe(1);
    expect(res.attendance.trend.some((pt) => pt.date === yesterday)).toBe(true);
  });

  it("5. counts only paid and partial fee transactions, excludes pending, and ignores branch_financials", async () => {
    erpRepo.updateDatabase((db) => {
      // Mutate static branch_financials to outrageous numbers to prove ceo-api never reads it
      for (const bf of db.tables.branch_financials) {
        bf.tuition_collected = 999999999;
        bf.pending_dues = 888888888;
      }
      // Add an extra pending fee request and a partial payment in Kadugodi
      db.tables.fee_transactions.push(
        {
          id: "ft-extra-pending",
          branch_id: CAMPUS_KADUGODI_ID,
          academic_year: "2026-27",
          student_id: STUDENT_DEMO_ROW_ID,
          receipt_no: "PEND-KAD-1",
          head_name: "Tuition Fee",
          amount_inr: 75000,
          mode: "UPI",
          status: "pending",
          paid_on: null,
          recorded_by: "System",
        },
        {
          id: "ft-extra-partial",
          branch_id: CAMPUS_KADUGODI_ID,
          academic_year: "2026-27",
          student_id: STUDENT_DEMO_ROW_ID,
          receipt_no: "RCP-KAD-1",
          head_name: "Tuition Fee",
          amount_inr: 25000,
          mode: "Card",
          status: "partial",
          paid_on: isoToday(),
          recorded_by: "Admin",
        },
      );
    });

    const data = await getCeoConsolidatedData("all", {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });

    expect(data.finance.recordedFeeCollectedInr).toBe(160000); // 135000 + 25000
    expect(data.finance.pendingFeeRequestsInr).toBe(129000); // 54000 + 75000
    expect(data.finance.unavailableMetrics.outstandingBalances.value).toBeNull();
    expect(data.finance.unavailableMetrics.payrollExpenditure.value).toBeNull();
  });

  it("6. counts only verified non-cancelled cafeteria purchases and excludes awaiting_verification, rejected, and cancelled", async () => {
    erpRepo.updateDatabase((db) => {
      const template = db.tables.cafeteria_booklet_purchases[1]!;
      db.tables.cafeteria_booklet_purchases.push(
        {
          ...template,
          id: "caf-rejected",
          request_code: "CHV-CAF-REJ",
          total_amount_inr: 10000,
          payment_status: "rejected",
          overall_status: "Payment Rejected",
        },
        {
          ...template,
          id: "caf-cancelled-after-verify",
          request_code: "CHV-CAF-CANC",
          total_amount_inr: 8000,
          payment_status: "verified",
          overall_status: "Cancelled",
        },
        {
          ...template,
          id: "caf-verified-new",
          request_code: "CHV-CAF-VER",
          total_amount_inr: 2080,
          breakfast_amount_inr: 2080,
          lunch_amount_inr: 0,
          payment_status: "verified",
          overall_status: "Issued",
          verified_at: isoToday(),
        },
      );
    });

    const data = await getCeoConsolidatedData(CAMPUS_VARTHUR_ID, {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    expect(data.finance.verifiedCafeteriaRevenueInr).toBe(5200); // 3120 + 2080
    expect(data.finance.cafeteriaAwaitingVerificationCount).toBe(1);
    expect(data.finance.cafeteriaAwaitingVerificationInr).toBe(5200);
    expect(data.finance.cafeteriaRejectedOrCancelledCount).toBe(2);
    expect(data.finance.cafeteriaRejectedOrCancelledInr).toBe(18000);
  });

  it("7. deduplicates workforce across hr_employees and staff_members while preserving unique entries", async () => {
    erpRepo.updateDatabase((db) => {
      // Duplicate existing hr_employee emp1 ("Dr. Nandini Prasad") inside staff_members by email match
      db.tables.staff_members.push({
        id: "staff-dup-principal",
        campus_id: CAMPUS_VARTHUR_ID,
        user_id: null,
        full_name: "Dr. Nandini Prasad",
        email: "NANDINI.PRASAD@CHRYSALISHIGH.DEMO",
        role: "principal",
        subject: null,
        phone: null,
        employee_no: "CHV-L001",
        is_portal_demo: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      // Add genuinely unique staff_member in Kadugodi not in hr_employees
      db.tables.staff_members.push({
        id: "staff-unique-kadugodi",
        campus_id: CAMPUS_KADUGODI_ID,
        user_id: null,
        full_name: "Kadugodi Coordinator",
        email: "coord.kadugodi@demo.in",
        role: "campus_admin",
        subject: null,
        phone: null,
        employee_no: "CHK-A099",
        is_portal_demo: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
    });

    const all = await getCeoConsolidatedData("all", {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    // 12 hr_employees + 1 Campus Admin (Varthur) + 1 Kadugodi Coordinator = 14 (dup principal merged!)
    expect(all.workforceBreakdown.totalUnique).toBe(14);
    expect(all.teacherAttendanceSummary.totalPunches).toBe(3);
    expect(all.teacherAttendanceSummary.regularizationsPending).toBe(1);
    expect(all.leaveSummary.pending).toBe(3);
    expect(all.recruitmentSummary.openPositionsCount).toBe(5);
  });

  it("8. applies 7d, 30d, and custom date-range filters across attendance, fees, cafeteria, alerts, and incidents", async () => {
    const today = isoToday();
    const tenDaysAgo = isoOffset(-10);
    const fortyDaysAgo = isoOffset(-40);

    erpRepo.updateDatabase((db) => {
      // Old alert & old security incident (40 days ago)
      db.tables.operational_alerts.push({
        id: "alert-old-40",
        branch_id: CAMPUS_VARTHUR_ID,
        severity: "warning",
        domain: "Compliance",
        title: "Old Alert",
        detail: "40 days ago",
        detected_at: `${fortyDaysAgo}T10:00:00Z`,
        acknowledged: false,
      });
      db.tables.security_incidents.push({
        id: "inc-recent-10",
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Incident 10d ago",
        location: "Main Gate",
        severity: "medium",
        reported_by: "Security",
        status: "open",
        created_at: `${tenDaysAgo}T09:00:00Z`,
      });
    });

    const d7 = await getCeoConsolidatedData(
      {
        selectedBranchId: CAMPUS_VARTHUR_ID,
        dateFilter: { preset: "7d" },
        referenceDate: today,
      },
      { userId: USER_CEO_ID, roles: ["ceo"] },
    );
    // In Varthur seed: ft-3 (-6d, 27000) is inside 7d; ft-1 (-18d) and ft-2 (-14d) are outside 7d!
    expect(d7.finance.recordedFeeCollectedInr).toBe(27000);
    expect(d7.operations.alerts.some((a) => a.id === "alert-old-40")).toBe(false);
    expect(d7.operations.securityIncidents.some((i) => i.id === "inc-recent-10")).toBe(false);
    // Cafeteria verified purchase (-24h) is within 7d
    expect(d7.finance.verifiedCafeteriaRevenueInr).toBe(3120);

    const d30 = await getCeoConsolidatedData(
      {
        selectedBranchId: CAMPUS_VARTHUR_ID,
        dateFilter: { preset: "30d" },
        referenceDate: today,
      },
      { userId: USER_CEO_ID, roles: ["ceo"] },
    );
    expect(d30.finance.recordedFeeCollectedInr).toBe(135000);
    expect(d30.operations.securityIncidents.some((i) => i.id === "inc-recent-10")).toBe(true);
    expect(d30.operations.alerts.some((a) => a.id === "alert-old-40")).toBe(false);

    const customOld = await getCeoConsolidatedData(
      {
        selectedBranchId: CAMPUS_VARTHUR_ID,
        dateFilter: {
          preset: "custom",
          startDate: isoOffset(-45),
          endDate: isoOffset(-35),
        },
        referenceDate: today,
      },
      { userId: USER_CEO_ID, roles: ["ceo"] },
    );
    expect(customOld.finance.recordedFeeCollectedInr).toBe(0);
    expect(customOld.finance.verifiedCafeteriaRevenueInr).toBe(0);
    expect(customOld.attendance.period.totalMarked).toBe(0);
    expect(customOld.attendance.period.ratePct).toBeNull();
    expect(customOld.operations.alerts.some((a) => a.id === "alert-old-40")).toBe(true);
  });

  it("9. handles empty and incomplete datasets cleanly with 0 counts and null rates", async () => {
    erpRepo.updateDatabase((db) => {
      db.tables.students = [];
      db.tables.classes = [];
      db.tables.attendance_records = [];
      db.tables.attendance_days = [];
      db.tables.assessments = [];
      db.tables.assessment_results = [];
      db.tables.report_cards = [];
      db.tables.cce_scholastic = [];
      db.tables.fee_transactions = [];
      db.tables.fee_structures = [];
      db.tables.cafeteria_booklet_purchases = [];
      db.tables.cafeteria_booklet_issuances = [];
      db.tables.hr_employees = [];
      db.tables.staff_members = [];
      db.tables.teacher_attendance = [];
      db.tables.regularization_requests = [];
      db.tables.hr_leave_requests = [];
      db.tables.recruitment_openings = [];
      db.tables.recruitment_candidates = [];
      db.tables.operational_alerts = [];
      db.tables.executive_tasks = [];
      db.tables.institutional_events = [];
      db.tables.calendar_events = [];
      db.tables.security_incidents = [];
      db.tables.visitor_logs = [];
      db.tables.gate_bus_logs = [];
    });

    const empty = await getCeoConsolidatedData("all", {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    expect(empty.kpis.totalActiveStudents).toBe(0);
    expect(empty.kpis.todayAttendanceRatePct).toBeNull();
    expect(empty.kpis.periodAttendanceRatePct).toBeNull();
    expect(empty.kpis.avgAcademicScorePct).toBeNull();
    expect(empty.kpis.totalUniqueStaff).toBe(0);
    expect(empty.kpis.totalRecordedRevenueInr).toBe(0);
    expect(empty.teacherAttendanceSummary.onTimeRatePct).toBeNull();
    expect(empty.teacherAttendanceSummary.avgWorkingHours).toBeNull();
    expect(empty.branchScorecards[0]!.occupancyPct).toBe(0);
    expect(empty.branchScorecards[0]!.academicScorePct).toBeNull();
  });

  it("10. enforces authentication, CEO/System Admin role, and branch access restrictions", async () => {
    // Unauthenticated
    await expect(getCeoConsolidatedData("all")).rejects.toThrow(/authentication required/i);

    // Non-CEO role
    await expect(
      getCeoConsolidatedData("all", { userId: USER_ADMIN_ID, roles: ["campus_admin"] }),
    ).rejects.toThrow(/forbidden/i);

    await expect(
      getCeoConsolidatedData("all", { userId: USER_TEACHER_ID, roles: ["teacher"] }),
    ).rejects.toThrow(/forbidden/i);

    // Branch-restricted system_admin / ceo user cannot read or mutate a foreign branch
    erpRepo.updateDatabase((db) => {
      const roleRow = db.tables.user_roles.find((r) => r.user_id === USER_SUPERADMIN_ID);
      if (roleRow) {
        roleRow.role = "campus_admin"; // dummy; instead create explicit restricted ceo user
      }
      db.tables.user_roles.push({
        id: "ur-restricted-ceo",
        user_id: "restricted-ceo-user",
        role: "ceo",
        campus_id: CAMPUS_VARTHUR_ID,
        authorized_branch_ids: [CAMPUS_VARTHUR_ID],
        created_at: new Date().toISOString(),
      });
    });

    // Wait: getAuthorizedBranchIds treats role === "ceo" as org-wide unless we check how repository handles it!
    // Verify repository rule: if role === "ceo", getAuthorizedBranchIds returns null; for a non-ceo or explicit branch check:
    // Let's also verify non-existent/unauthorized branch guard when role is campus_admin vs restricted assignment
    const restrictedData = await getCeoConsolidatedData(CAMPUS_VARTHUR_ID, {
      userId: USER_STUDENT_ID,
      roles: ["ceo"], // actor.roles override, while userId only has student role -> getAccessibleBranches(USER_STUDENT_ID) returns [CAMPUS_VARTHUR_ID]
    });
    expect(restrictedData.branches.map((b) => b.id)).toEqual([CAMPUS_VARTHUR_ID]);

    // USER_STUDENT_ID only has CAMPUS_VARTHUR_ID in user_roles -> accessing Bannerghatta MUST be rejected
    await expect(
      getCeoConsolidatedData(CAMPUS_BANNERGHATTA_ID, {
        userId: USER_STUDENT_ID,
        roles: ["ceo"],
      }),
    ).rejects.toThrow(/forbidden/i);

    // Cross-branch alert acknowledge & executive task update rejected for branch-restricted user
    const bannerghattaAlert = erpRepo
      .getDatabase()
      .tables.operational_alerts.find((a) => a.branch_id === CAMPUS_BANNERGHATTA_ID)!;
    const bannerghattaTask = erpRepo
      .getDatabase()
      .tables.executive_tasks.find((t) => t.branch_id === CAMPUS_BANNERGHATTA_ID)!;

    await expect(
      acknowledgeOperationalAlert(bannerghattaAlert.id, {
        userId: USER_STUDENT_ID,
        roles: ["ceo"],
      }),
    ).rejects.toThrow(/forbidden/i);

    await expect(
      updateExecutiveTaskStatus(bannerghattaTask.id, "approved", {
        userId: USER_STUDENT_ID,
        roles: ["ceo"],
      }),
    ).rejects.toThrow(/forbidden/i);
  });

  it("11. keeps dashboard KPIs, branch scorecards, and exported CSV rows 100% consistent", async () => {
    const data = await getCeoConsolidatedData("all", {
      userId: USER_CEO_ID,
      roles: ["ceo"],
    });
    const csv = buildCeoConsolidatedCsv(data);
    const lines = csv.trim().split("\n");
    expect(lines).toHaveLength(1 + data.branchScorecards.length);

    const varthurCard = data.branchScorecards.find((sc) => sc.branch.id === CAMPUS_VARTHUR_ID)!;
    const varthurCsvLine = lines.find((l) => l.startsWith(`${varthurCard.branch.code},`))!;
    expect(varthurCsvLine).toBeTruthy();

    // Parse CSV columns for Varthur row
    const cols = varthurCsvLine.split(",");
    expect(cols[0]).toBe(varthurCard.branch.code);
    expect(Number(cols[4])).toBe(varthurCard.activeStudentsCount);
    expect(Number(cols[5])).toBe(varthurCard.sanctionedCapacity);
    expect(Number(cols[7])).toBe(varthurCard.classesCount);
    expect(Number(cols[11])).toBe(varthurCard.uniqueStaffCount);
    expect(Number(cols[13])).toBe(varthurCard.recordedFeeCollectedInr);
    expect(Number(cols[14])).toBe(varthurCard.pendingFeeRequestsInr);
    expect(Number(cols[15])).toBe(varthurCard.verifiedCafeteriaRevenueInr);
    expect(Number(cols[16])).toBe(varthurCard.totalRecordedRevenueInr);

    // Verify sum of scorecards equals consolidated KPIs
    const sumStudents = data.branchScorecards.reduce((s, c) => s + c.activeStudentsCount, 0);
    const sumRevenue = data.branchScorecards.reduce((s, c) => s + c.totalRecordedRevenueInr, 0);
    expect(sumStudents).toBe(data.kpis.totalActiveStudents);
    expect(sumRevenue).toBe(data.kpis.totalRecordedRevenueInr);
  });
});
