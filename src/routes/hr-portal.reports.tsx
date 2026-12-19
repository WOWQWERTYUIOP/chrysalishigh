import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  GhostButton,
  LoadingRows,
  SectionCard,
  Select,
  StatusPill,
  TableWrap,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import {
  exportAttendanceReportCsv,
  exportDocumentExpiryCsv,
  exportPayrollReportCsv,
  exportTrainingComplianceCsv,
  getDocumentExpiryReport,
  getHrOverview,
  getPayrollReportsBundle,
  getStaffAttendanceReportsBundle,
  getTodaySchoolIso,
  getTrainingComplianceReport,
  hrQk,
  toSanitizedCsv,
} from "@/lib/hr-api";

export const Route = createFileRoute("/hr-portal/reports")({
  component: HrReportsPage,
});

const PIE_COLORS = ["#3b6cff", "#0f9f76", "#f59e0b", "#8b5cf6"];

function downloadCsvFile(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast.success(`Downloaded ${filename}`);
}

function HrReportsPage() {
  const { user } = useAuth();
  const { selectedBranchId } = useBranchScope();
  const [tab, setTab] = useState<"workforce" | "attendance" | "payroll" | "compliance">(
    "workforce",
  );
  const [reportDate, setReportDate] = useState(() => getTodaySchoolIso());
  const [reportMonth, setReportMonth] = useState(() => getTodaySchoolIso().slice(0, 7));
  const [attSubReport, setAttSubReport] = useState<
    | "daily_register"
    | "monthly_summary"
    | "anomalies"
    | "absenteeism"
    | "department_summary"
    | "branch_comparison"
    | "regularization_audit"
  >("daily_register");
  const [paySubReport, setPaySubReport] = useState<
    "register" | "department" | "branch" | "components" | "lwp" | "revisions" | "reversals"
  >("register");

  const overviewQuery = useQuery({
    queryKey: hrQk.overview(user?.id, selectedBranchId),
    queryFn: () => getHrOverview({ userId: user?.id, branchId: selectedBranchId }),
  });

  const attBundleQuery = useQuery({
    queryKey: hrQk.attendanceReports(selectedBranchId, reportMonth, reportDate),
    queryFn: () =>
      getStaffAttendanceReportsBundle({
        branchId: selectedBranchId,
        month: reportMonth,
        date: reportDate,
      }),
    enabled: tab === "attendance",
  });

  const payBundleQuery = useQuery({
    queryKey: hrQk.payrollReports(selectedBranchId, null),
    queryFn: () => getPayrollReportsBundle({ branchId: selectedBranchId }),
    enabled: tab === "payroll",
  });

  const trainingRepQuery = useQuery({
    queryKey: ["hr", "training-report", selectedBranchId],
    queryFn: () => getTrainingComplianceReport({ branchId: selectedBranchId }),
    enabled: tab === "compliance",
  });

  const docRepQuery = useQuery({
    queryKey: ["hr", "doc-report", selectedBranchId],
    queryFn: () => getDocumentExpiryReport({ branchId: selectedBranchId }),
    enabled: tab === "compliance",
  });

  const data = overviewQuery.data;
  const typeCounts = ["Full-Time", "Part-Time", "Contract", "Probation"]
    .map((t) => ({
      name: t,
      value: (data?.employees ?? []).filter((e) => e.employment_type === t).length,
    }))
    .filter((x) => x.value > 0);

  function exportWorkforceCsv() {
    const rows = data?.employees ?? [];
    if (!rows.length) return;
    const csv = toSanitizedCsv(
      [
        "Employee No",
        "Full Name",
        "Branch ID",
        "Category",
        "Type",
        "Status",
        "Attendance %",
        "Leave Balance",
        "Monthly CTC",
      ],
      rows.map((e) => [
        e.employee_no,
        e.full_name,
        e.branch_id,
        e.category ?? "Teaching",
        e.employment_type,
        e.status,
        e.attendance_pct,
        e.leave_balance_days,
        e.monthly_ctc_inr,
      ]),
    );
    downloadCsvFile(`chrysalis-hr-workforce-${getTodaySchoolIso()}.csv`, csv);
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Enterprise HR Analytics"
        title="HR, Attendance, Payroll & Compliance Reports"
        description="Sanitized CSV exports and real repository analytics across workforce distribution, 7 attendance reports, 7 payroll reports, training & document compliance."
        actions={
          <GhostButton onClick={exportWorkforceCsv}>
            <Download className="h-4 w-4" />
            Export Workforce CSV
          </GhostButton>
        }
      />

      <div className="mb-6 flex flex-wrap gap-2">
        {(
          [
            ["workforce", "Workforce & Attrition"],
            ["attendance", "7 Attendance Reports"],
            ["payroll", "7 Payroll Reports"],
            ["compliance", "Training & Document Compliance"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-full border px-4 py-1.5 text-xs font-semibold transition ${
              tab === k
                ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                : "border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {overviewQuery.isLoading ? (
        <LoadingRows rows={5} height={70} />
      ) : tab === "workforce" ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <SectionCard className="lg:col-span-2" title="Branch Attendance & Open Roles">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data?.byBranch ?? []}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="code"
                      tick={{ fontSize: 11, fill: "var(--ink-soft)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "var(--ink-soft)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--paper)",
                        borderColor: "var(--line)",
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="avgAttendance"
                      name="Avg Attendance %"
                      fill="var(--emerald)"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="openRoles"
                      name="Open Roles"
                      fill="var(--ember)"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard title="Employment Type Mix">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={typeCounts}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={48}
                      outerRadius={80}
                      paddingAngle={4}
                    >
                      {typeCounts.map((_, idx) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-wrap justify-center gap-3 text-xs">
                {typeCounts.map((t, idx) => (
                  <div key={t.name} className="flex items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                    />
                    <span>
                      {t.name}: <strong>{t.value}</strong>
                    </span>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          <SectionCard title="Branch HR Summary Matrix" bodyClassName="p-0 sm:p-0">
            <TableWrap>
              <table className="w-full min-w-[660px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Branch</Th>
                    <Th>Tracked Staff</Th>
                    <Th>Target Headcount</Th>
                    <Th>Active</Th>
                    <Th>Open Positions</Th>
                    <Th>Avg Attendance</Th>
                    <Th>Configured CTC Pool / mo</Th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.byBranch ?? []).map((row) => (
                    <tr key={row.branchId}>
                      <Td className="font-semibold">
                        {row.name} ({row.code})
                      </Td>
                      <Td className="mono">{row.headcount}</Td>
                      <Td className="mono text-[color:var(--ink-soft)]">{row.target}</Td>
                      <Td className="mono">{row.activeCount}</Td>
                      <Td className="mono">{row.openRoles}</Td>
                      <Td className="mono">
                        {row.hasAttendanceLogs ? `${row.avgAttendance}%` : "No Logs"}
                      </Td>
                      <Td className="mono">₹{row.monthlyPayroll.toLocaleString("en-IN")}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>
        </div>
      ) : tab === "attendance" ? (
        <SectionCard
          title="Staff Attendance Reports (7 Standard Reports)"
          description="Computed solely from recorded attendance logs, leave requests, and regularization records."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <TextInput
                type="date"
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className="h-9 w-36 py-1 text-xs"
              />
              <TextInput
                type="month"
                value={reportMonth}
                onChange={(e) => setReportMonth(e.target.value)}
                className="h-9 w-36 py-1 text-xs"
              />
              <Select
                value={attSubReport}
                onChange={(e) => setAttSubReport(e.target.value as typeof attSubReport)}
                className="h-9 w-56 py-1 text-xs"
              >
                <option value="daily_register">1. Daily Attendance Register</option>
                <option value="monthly_summary">2. Monthly Staff Summary</option>
                <option value="anomalies">3. Late & Early Departure Anomalies</option>
                <option value="absenteeism">4. Absenteeism & Leave Overlap</option>
                <option value="department_summary">5. Department Attendance Summary</option>
                <option value="branch_comparison">6. Branch Attendance Comparison</option>
                <option value="regularization_audit">7. Regularization Audit Trail</option>
              </Select>
              {attBundleQuery.data && (
                <GhostButton
                  type="button"
                  onClick={() => {
                    const out = exportAttendanceReportCsv(attSubReport, attBundleQuery.data!);
                    downloadCsvFile(out.filename, out.csv);
                  }}
                >
                  <Download className="h-4 w-4" /> CSV
                </GhostButton>
              )}
            </div>
          }
          bodyClassName="p-0 sm:p-0"
        >
          {attBundleQuery.isLoading || !attBundleQuery.data ? (
            <div className="p-6">
              <LoadingRows rows={4} height={44} />
            </div>
          ) : (
            <AttendanceReportTable reportKey={attSubReport} bundle={attBundleQuery.data} />
          )}
        </SectionCard>
      ) : tab === "payroll" ? (
        <SectionCard
          title="Payroll & Compensation Reports (7 Standard Reports)"
          description="Includes register, department/branch costs, component totals, LWP deductions, revision history, and reversal audits."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={paySubReport}
                onChange={(e) => setPaySubReport(e.target.value as typeof paySubReport)}
                className="h-9 w-56 py-1 text-xs"
              >
                <option value="register">1. Monthly Payroll Register</option>
                <option value="department">2. Department Cost Breakdown</option>
                <option value="branch">3. Branch Payroll Summary</option>
                <option value="components">4. Earnings vs Deductions Components</option>
                <option value="lwp">5. LWP & Attendance Deductions</option>
                <option value="revisions">6. Salary Revision History</option>
                <option value="reversals">7. Reversal & Adjustment Audit</option>
              </Select>
              {payBundleQuery.data && (
                <GhostButton
                  type="button"
                  onClick={() => {
                    const out = exportPayrollReportCsv(paySubReport, payBundleQuery.data!);
                    downloadCsvFile(out.filename, out.csv);
                  }}
                >
                  <Download className="h-4 w-4" /> CSV
                </GhostButton>
              )}
            </div>
          }
          bodyClassName="p-0 sm:p-0"
        >
          {payBundleQuery.isLoading || !payBundleQuery.data ? (
            <div className="p-6">
              <LoadingRows rows={4} height={44} />
            </div>
          ) : (
            <PayrollReportTable reportKey={paySubReport} bundle={payBundleQuery.data} />
          )}
        </SectionCard>
      ) : (
        <div className="space-y-6">
          <SectionCard
            title="Mandatory Training & PD Compliance Report"
            description={
              trainingRepQuery.data
                ? `${trainingRepQuery.data.completedCount}/${trainingRepQuery.data.totalEnrollments} completed · ${trainingRepQuery.data.overdueCount} overdue`
                : ""
            }
            actions={
              trainingRepQuery.data && (
                <GhostButton
                  type="button"
                  onClick={() => {
                    const out = exportTrainingComplianceCsv(trainingRepQuery.data!);
                    downloadCsvFile(out.filename, out.csv);
                  }}
                >
                  <Download className="h-4 w-4" /> Export CSV
                </GhostButton>
              )
            }
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[680px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th>Program</Th>
                    <Th>Due Date</Th>
                    <Th>Status</Th>
                    <Th>Certificate</Th>
                  </tr>
                </thead>
                <tbody>
                  {(trainingRepQuery.data?.rows ?? []).map((r) => (
                    <tr key={r.recordId}>
                      <Td>
                        {r.employeeName} ({r.employeeNo})
                      </Td>
                      <Td>{r.programTitle}</Td>
                      <Td className="mono text-xs">{r.dueDate}</Td>
                      <Td>
                        <StatusPill
                          status={
                            r.status === "completed"
                              ? "approved"
                              : r.status === "overdue"
                                ? "absent"
                                : "pending"
                          }
                        >
                          {r.status}
                        </StatusPill>
                      </Td>
                      <Td className="text-xs">{r.hasCertificate ? "Attached" : "Pending"}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>

          <SectionCard
            title="Document Vault & Expiry Compliance Report"
            description={
              docRepQuery.data
                ? `${docRepQuery.data.expiredCount} expired · ${docRepQuery.data.expiringSoonCount} expiring within 45 days`
                : ""
            }
            actions={
              docRepQuery.data && (
                <GhostButton
                  type="button"
                  onClick={() => {
                    const out = exportDocumentExpiryCsv(docRepQuery.data!);
                    downloadCsvFile(out.filename, out.csv);
                  }}
                >
                  <Download className="h-4 w-4" /> Export CSV
                </GhostButton>
              )
            }
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[680px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th>Document</Th>
                    <Th>Expiry</Th>
                    <Th>Expiry State</Th>
                    <Th>Verification</Th>
                  </tr>
                </thead>
                <tbody>
                  {(docRepQuery.data?.rows ?? []).map((d) => (
                    <tr key={d.id}>
                      <Td>
                        {d.employeeName} ({d.employeeNo})
                      </Td>
                      <Td>
                        {d.title} ({d.category})
                      </Td>
                      <Td className="mono text-xs">{d.expiry_date ?? "None"}</Td>
                      <Td>
                        <StatusPill
                          status={
                            d.expiryState === "expired"
                              ? "absent"
                              : d.expiryState === "expiring_soon"
                                ? "pending"
                                : "approved"
                          }
                        >
                          {d.expiryState.replace(/_/g, " ")}
                        </StatusPill>
                      </Td>
                      <Td>
                        <StatusPill
                          status={
                            d.verification_status === "verified"
                              ? "approved"
                              : d.verification_status === "rejected"
                                ? "declined"
                                : "pending"
                          }
                        >
                          {d.verification_status}
                        </StatusPill>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>
        </div>
      )}
    </div>
  );
}

function AttendanceReportTable({
  reportKey,
  bundle,
}: {
  reportKey: string;
  bundle: ReturnType<typeof getStaffAttendanceReportsBundle>;
}) {
  if (reportKey === "daily_register") {
    return (
      <TableWrap>
        <table className="w-full min-w-[700px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>ID</Th>
              <Th>Employee</Th>
              <Th>Branch</Th>
              <Th>Status</Th>
              <Th>Check In/Out</Th>
              <Th>Source</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.dailyRegister.map((r) => (
              <tr key={r.employeeId}>
                <Td className="mono text-xs">{r.employeeNo}</Td>
                <Td className="font-medium">{r.fullName}</Td>
                <Td className="text-xs">{r.branchName}</Td>
                <Td>
                  <StatusPill
                    status={
                      r.status === "Present"
                        ? "present"
                        : r.status === "Absent"
                          ? "absent"
                          : "draft"
                    }
                  >
                    {r.status}
                  </StatusPill>
                </Td>
                <Td className="mono text-xs">
                  {r.checkIn} → {r.checkOut}
                </Td>
                <Td className="text-xs">{r.source}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "monthly_summary") {
    return (
      <TableWrap>
        <table className="w-full min-w-[700px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>ID</Th>
              <Th>Employee</Th>
              <Th>Marked</Th>
              <Th>Present</Th>
              <Th>Late</Th>
              <Th>Half</Th>
              <Th>Absent</Th>
              <Th>Rate</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.monthlySummary.map((r) => (
              <tr key={r.employeeId}>
                <Td className="mono text-xs">{r.employeeNo}</Td>
                <Td className="font-medium">{r.fullName}</Td>
                <Td className="mono">{r.markedDays}</Td>
                <Td className="mono">{r.present}</Td>
                <Td className="mono">{r.late}</Td>
                <Td className="mono">{r.halfDay}</Td>
                <Td className="mono">{r.absent}</Td>
                <Td className="mono">
                  {r.attendancePct !== null ? `${r.attendancePct}%` : "No Logs"}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "anomalies") {
    return bundle.anomalies.length === 0 ? (
      <div className="p-6">
        <EmptyState title="No late/early anomalies in this month" />
      </div>
    ) : (
      <TableWrap>
        <table className="w-full min-w-[660px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Employee</Th>
              <Th>Type</Th>
              <Th>In/Out</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.anomalies.map((r) => (
              <tr key={r.id}>
                <Td className="mono text-xs">{r.date}</Td>
                <Td>
                  {r.fullName} ({r.employeeNo})
                </Td>
                <Td>{r.anomalyType}</Td>
                <Td className="mono text-xs">
                  {r.checkIn} → {r.checkOut}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "absenteeism") {
    return bundle.absenteeismConflicts.length === 0 ? (
      <div className="p-6">
        <EmptyState title="No absenteeism entries in this month" />
      </div>
    ) : (
      <TableWrap>
        <table className="w-full min-w-[660px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Date</Th>
              <Th>Employee</Th>
              <Th>Approved Leave</Th>
              <Th>Details</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.absenteeismConflicts.map((r, idx) => (
              <tr key={idx}>
                <Td className="mono text-xs">{r.date}</Td>
                <Td>{r.fullName}</Td>
                <Td>{r.hasApprovedLeave ? "Yes" : "No"}</Td>
                <Td className="text-xs">{r.leaveType}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "department_summary") {
    return (
      <TableWrap>
        <table className="w-full min-w-[600px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Department</Th>
              <Th>Headcount</Th>
              <Th>Logs Count</Th>
              <Th>Present Rate</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.departmentSummary.map((r) => (
              <tr key={r.departmentId}>
                <Td className="font-medium">{r.departmentName}</Td>
                <Td className="mono">{r.headcount}</Td>
                <Td className="mono">{r.totalMarked}</Td>
                <Td className="mono">
                  {r.presentRatePct != null ? `${r.presentRatePct}%` : "No Logs"}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "branch_comparison") {
    return (
      <TableWrap>
        <table className="w-full min-w-[600px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Branch</Th>
              <Th>Headcount</Th>
              <Th>Logs Count</Th>
              <Th>Present Rate</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.branchComparison.map((r) => (
              <tr key={r.branchId}>
                <Td className="font-medium">
                  {r.branchName} ({r.branchCode})
                </Td>
                <Td className="mono">{r.headcount}</Td>
                <Td className="mono">{r.logsCount}</Td>
                <Td className="mono">
                  {r.presentRatePct != null ? `${r.presentRatePct}%` : "No Logs"}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  return bundle.regularizationAudit.length === 0 ? (
    <div className="p-6">
      <EmptyState title="No regularization audit rows" />
    </div>
  ) : (
    <TableWrap>
      <table className="w-full min-w-[660px] border-collapse text-sm">
        <thead>
          <tr>
            <Th>Date</Th>
            <Th>Employee</Th>
            <Th>Requested</Th>
            <Th>Status</Th>
            <Th>Reviewer</Th>
            <Th>Reason</Th>
          </tr>
        </thead>
        <tbody>
          {bundle.regularizationAudit.map((r) => (
            <tr key={r.id}>
              <Td className="mono text-xs">{r.date}</Td>
              <Td>{r.fullName}</Td>
              <Td>{r.requestedStatus}</Td>
              <Td>
                <StatusPill status={r.status}>{r.status}</StatusPill>
              </Td>
              <Td className="text-xs">{r.reviewedBy}</Td>
              <Td className="text-xs">{r.reason}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

function PayrollReportTable({
  reportKey,
  bundle,
}: {
  reportKey: string;
  bundle: ReturnType<typeof getPayrollReportsBundle>;
}) {
  if (reportKey === "register") {
    return bundle.monthlyRegister.length === 0 ? (
      <div className="p-6">
        <EmptyState
          title="No payroll register items yet"
          description="Calculate a monthly payroll run in Payroll & Compensation first."
        />
      </div>
    ) : (
      <TableWrap>
        <table className="w-full min-w-[740px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>ID</Th>
              <Th>Employee</Th>
              <Th>Days (Pay/Work)</Th>
              <Th>LWP</Th>
              <Th>Gross</Th>
              <Th>Deductions</Th>
              <Th>Net Pay</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.monthlyRegister.map((i) => (
              <tr key={i.id}>
                <Td className="mono text-xs">{i.employee_no}</Td>
                <Td className="font-medium">{i.employee_name}</Td>
                <Td className="mono text-xs">
                  {i.payable_days} / {i.working_days}
                </Td>
                <Td className="mono text-xs">{i.lwp_days}</Td>
                <Td className="mono">₹{i.gross_pay_inr.toLocaleString("en-IN")}</Td>
                <Td className="mono">₹{i.total_deductions_inr.toLocaleString("en-IN")}</Td>
                <Td className="mono font-semibold">₹{i.net_pay_inr.toLocaleString("en-IN")}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "department") {
    return (
      <TableWrap>
        <table className="w-full min-w-[600px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Department</Th>
              <Th>Staff</Th>
              <Th>Gross</Th>
              <Th>Deductions</Th>
              <Th>Net Pay</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.departmentBreakdown.map((r) => (
              <tr key={r.department}>
                <Td className="font-medium">{r.department}</Td>
                <Td className="mono">{r.count}</Td>
                <Td className="mono">₹{r.gross.toLocaleString("en-IN")}</Td>
                <Td className="mono">₹{r.deductions.toLocaleString("en-IN")}</Td>
                <Td className="mono font-semibold">₹{r.net.toLocaleString("en-IN")}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "branch") {
    return (
      <TableWrap>
        <table className="w-full min-w-[600px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Branch</Th>
              <Th>Staff</Th>
              <Th>Gross</Th>
              <Th>Deductions</Th>
              <Th>Net Pay</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.branchSummary.map((r) => (
              <tr key={r.branch}>
                <Td className="font-medium">{r.branch}</Td>
                <Td className="mono">{r.count}</Td>
                <Td className="mono">₹{r.gross.toLocaleString("en-IN")}</Td>
                <Td className="mono">₹{r.deductions.toLocaleString("en-IN")}</Td>
                <Td className="mono font-semibold">₹{r.net.toLocaleString("en-IN")}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "components") {
    return (
      <TableWrap>
        <table className="w-full min-w-[600px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Code</Th>
              <Th>Component</Th>
              <Th>Kind</Th>
              <Th>Total (INR)</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.componentSummary.map((r) => (
              <tr key={`${r.kind}-${r.code}`}>
                <Td className="mono text-xs">{r.code}</Td>
                <Td className="font-medium">{r.name}</Td>
                <Td className="capitalize">{r.kind}</Td>
                <Td className="mono">₹{r.totalInr.toLocaleString("en-IN")}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "lwp") {
    return bundle.lwpSummary.length === 0 ? (
      <div className="p-6">
        <EmptyState title="No LWP deductions in selected run" />
      </div>
    ) : (
      <TableWrap>
        <table className="w-full min-w-[600px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>ID</Th>
              <Th>Employee</Th>
              <Th>Working Days</Th>
              <Th>LWP Days</Th>
              <Th>Deduction</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.lwpSummary.map((i) => (
              <tr key={i.id}>
                <Td className="mono text-xs">{i.employee_no}</Td>
                <Td>{i.employee_name}</Td>
                <Td className="mono">{i.working_days}</Td>
                <Td className="mono">{i.lwp_days}</Td>
                <Td className="mono">₹{i.lwp_deduction_inr.toLocaleString("en-IN")}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  if (reportKey === "revisions") {
    return (
      <TableWrap>
        <table className="w-full min-w-[660px] border-collapse text-sm">
          <thead>
            <tr>
              <Th>Employee</Th>
              <Th>Effective</Th>
              <Th>Prev Gross</Th>
              <Th>New Gross</Th>
              <Th>Reason</Th>
              <Th>Changed By</Th>
            </tr>
          </thead>
          <tbody>
            {bundle.revisionHistory.map((r, idx) => (
              <tr key={idx}>
                <Td>
                  {r.employeeName} ({r.employeeNo})
                </Td>
                <Td className="mono text-xs">{r.effectiveFrom}</Td>
                <Td className="mono">₹{r.previousGross.toLocaleString("en-IN")}</Td>
                <Td className="mono">₹{r.newGross.toLocaleString("en-IN")}</Td>
                <Td className="text-xs">{r.reason}</Td>
                <Td className="text-xs">{r.changedBy}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    );
  }
  return bundle.reversalAndAdjustmentAudit.length === 0 ? (
    <div className="p-6">
      <EmptyState title="No payroll reversals or adjustments recorded" />
    </div>
  ) : (
    <TableWrap>
      <table className="w-full min-w-[660px] border-collapse text-sm">
        <thead>
          <tr>
            <Th>Run Code</Th>
            <Th>Type</Th>
            <Th>Month</Th>
            <Th>Status</Th>
            <Th>Net Amount</Th>
            <Th>Reason</Th>
          </tr>
        </thead>
        <tbody>
          {bundle.reversalAndAdjustmentAudit.map((r) => (
            <tr key={r.id}>
              <Td className="mono text-xs">{r.run_code}</Td>
              <Td className="capitalize">{r.run_type}</Td>
              <Td className="mono text-xs">{r.pay_month}</Td>
              <Td>
                <StatusPill status={r.status === "Reversed" ? "declined" : "pending"}>
                  {r.status}
                </StatusPill>
              </Td>
              <Td className="mono">₹{r.total_net_inr.toLocaleString("en-IN")}</Td>
              <Td className="text-xs">{r.reversal_reason ?? r.notes ?? "—"}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}
