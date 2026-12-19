import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet, GraduationCap } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  SectionCard,
  Select,
  StatCard,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { useBranchScope } from "@/lib/portal-scope";
import {
  buildCeoConsolidatedCsv,
  ceoQk,
  computeCeoAcademicExamAnalytics,
  getCeoConsolidatedData,
} from "@/lib/ceo-api";
import { useCeoDateFilter } from "@/routes/ceo-portal";

export const Route = createFileRoute("/ceo-portal/reports")({
  component: CeoReportsPage,
});

function fmtInr(n: number) {
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

function CeoReportsPage() {
  const { selectedBranchId } = useBranchScope();
  const { dateFilter } = useCeoDateFilter();
  const [acadYear, setAcadYear] = useState("all");
  const [acadGrade, setAcadGrade] = useState("all");
  const [acadExamId, setAcadExamId] = useState("all");

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ceoQk.overview(
      selectedBranchId,
      dateFilter.preset,
      dateFilter.startDate,
      dateFilter.endDate,
    ),
    queryFn: () => getCeoConsolidatedData({ selectedBranchId, dateFilter }),
  });

  const examAnalytics = useMemo(() => {
    if (!data) return null;
    try {
      return computeCeoAcademicExamAnalytics({
        selectedBranchId,
        academicYear: acadYear,
        grade: acadGrade,
        examId: acadExamId,
      });
    } catch {
      return data.academicExamAnalytics;
    }
  }, [data, selectedBranchId, acadYear, acadGrade, acadExamId]);

  const analyticsRows = (data?.branchScorecards ?? []).map((sc) => ({
    code: sc.branch.code,
    attendance: sc.periodAttendance.ratePct ?? 0,
    academic: sc.academicScorePct ?? 0,
    occupancy: sc.occupancyPct ?? 0,
  }));

  const revenueRows = (data?.branchScorecards ?? []).map((sc) => ({
    code: sc.branch.code,
    fees: sc.recordedFeeCollectedInr,
    cafeteria: sc.verifiedCafeteriaRevenueInr,
  }));

  function exportCsv() {
    if (!data || data.branchScorecards.length === 0) {
      toast.error("No consolidated records available to export.");
      return;
    }
    const csv = buildCeoConsolidatedCsv(data);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chrysalis-ceo-consolidated-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Executive consolidated CSV downloaded.");
  }

  const k = data?.kpis;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Executive Analytics"
        title="Consolidated Reports & Cross-Branch Benchmarks"
        description={`Live cross-branch report generated from centralized repository metrics (${data?.dateBounds.label ?? "All Recorded Dates"}).`}
        actions={
          <GhostButton onClick={exportCsv} disabled={!data || data.branchScorecards.length === 0}>
            <Download className="h-4 w-4" />
            Export Executive CSV
          </GhostButton>
        }
      />

      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load executive reports."}
          onRetry={() => refetch()}
        />
      ) : isLoading || !data || !k ? (
        <LoadingRows rows={5} height={70} />
      ) : data.branchScorecards.length === 0 ? (
        <EmptyState title="No branch records in your authorized scope" icon={FileSpreadsheet} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Active Students"
              value={k.totalActiveStudents.toLocaleString("en-IN")}
              hint={`${k.occupancyPct ?? 0}% of ${k.totalSanctionedCapacity.toLocaleString("en-IN")} seats`}
              tone="signal"
            />
            <StatCard
              label="Window Attendance"
              value={
                k.periodAttendanceRatePct != null ? `${k.periodAttendanceRatePct}%` : "No records"
              }
              hint={
                k.todayAttendanceRatePct != null
                  ? `Today: ${k.todayAttendanceRatePct}%`
                  : "No marks today"
              }
              tone="signal"
            />
            <StatCard
              label="Academic Benchmark"
              value={k.avgAcademicScorePct != null ? `${k.avgAcademicScorePct}%` : "No records"}
              hint={`${data.academics.evaluationCount} graded evaluations`}
              tone="muted"
            />
            <StatCard
              label="Total Recorded Revenue"
              value={fmtInr(k.totalRecordedRevenueInr)}
              hint={`Fees ${fmtInr(k.recordedFeeCollectedInr)} + Café ${fmtInr(k.verifiedCafeteriaRevenueInr)}`}
              tone="muted"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Attendance, Academic Benchmark & Seat Occupancy (%)"
              description="Branches without recorded marks display 0% in chart and 'No records' in table."
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analyticsRows}
                    margin={{ top: 8, right: 8, left: -14, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                    <XAxis
                      dataKey="code"
                      tick={{ fontSize: 11, fill: "var(--ink-soft)" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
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
                      dataKey="attendance"
                      name="Window Attendance %"
                      fill="var(--signal)"
                      radius={[5, 5, 0, 0]}
                    />
                    <Bar
                      dataKey="academic"
                      name="Academic Benchmark %"
                      fill="var(--emerald)"
                      radius={[5, 5, 0, 0]}
                    />
                    <Bar
                      dataKey="occupancy"
                      name="Seat Occupancy %"
                      fill="var(--violet)"
                      radius={[5, 5, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard
              title="Verified Revenue by Branch (₹)"
              description="Paid/partial fee collections combined with verified cafeteria booklet purchases."
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={revenueRows} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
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
                      dataKey="fees"
                      name="Verified Fees (₹)"
                      stackId="rev"
                      fill="var(--signal)"
                    />
                    <Bar
                      dataKey="cafeteria"
                      name="Verified Cafeteria (₹)"
                      stackId="rev"
                      fill="var(--emerald)"
                      radius={[5, 5, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>
          </div>

          <SectionCard
            title="Executive Consolidated Table"
            description="Matches the exported CSV columns 1-to-1."
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[820px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Branch</Th>
                    <Th>Active / Seats</Th>
                    <Th>Today / Window Att.</Th>
                    <Th>Academic Benchmark</Th>
                    <Th>Unique Staff</Th>
                    <Th>Verified Fees</Th>
                    <Th>Verified Café</Th>
                    <Th>Open Alerts / Sec.</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.branchScorecards.map((sc) => (
                    <tr key={sc.branch.id}>
                      <Td className="font-semibold">
                        {sc.shortName} ({sc.branch.code})
                      </Td>
                      <Td className="mono text-xs">
                        {sc.activeStudentsCount} / {sc.sanctionedCapacity} ({sc.occupancyPct ?? 0}%)
                      </Td>
                      <Td className="mono text-xs">
                        {sc.todayAttendance.ratePct != null
                          ? `${sc.todayAttendance.ratePct}%`
                          : "No records"}{" "}
                        /{" "}
                        {sc.periodAttendance.ratePct != null
                          ? `${sc.periodAttendance.ratePct}%`
                          : "No records"}
                      </Td>
                      <Td className="mono text-xs">
                        {sc.academicScorePct != null ? `${sc.academicScorePct}%` : "No records"}
                      </Td>
                      <Td className="mono text-xs">
                        {sc.uniqueStaffCount} / {sc.sanctionedStaffTarget}
                      </Td>
                      <Td className="mono text-xs">{fmtInr(sc.recordedFeeCollectedInr)}</Td>
                      <Td className="mono text-xs">{fmtInr(sc.verifiedCafeteriaRevenueInr)}</Td>
                      <Td className="mono text-xs">
                        {sc.openAlertsCount} / {sc.openSecurityIncidentsCount}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>

          {examAnalytics && (
            <SectionCard
              title="Examinations, Marks Approval & Academic Analytics (Non-PII)"
              description="Live aggregate examination progress across campuses, grades, and subjects. Individual student records remain confidential."
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter academic year"
                    value={acadYear}
                    onChange={(e) => setAcadYear(e.target.value)}
                    className="h-8 w-36 py-0 text-xs"
                  >
                    <option value="all">All Years</option>
                    {examAnalytics.academicYearOptions.map((y) => (
                      <option key={y} value={y}>
                        AY {y}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Filter grade"
                    value={acadGrade}
                    onChange={(e) => setAcadGrade(e.target.value)}
                    className="h-8 w-32 py-0 text-xs"
                  >
                    <option value="all">All Grades</option>
                    {examAnalytics.gradeOptions.map((g) => (
                      <option key={g} value={g}>
                        Grade {g}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label="Filter examination"
                    value={acadExamId}
                    onChange={(e) => setAcadExamId(e.target.value)}
                    className="h-8 w-44 py-0 text-xs"
                  >
                    <option value="all">All Examinations</option>
                    {examAnalytics.examOptions.map((ex) => (
                      <option key={ex.id} value={ex.id}>
                        {ex.name}
                      </option>
                    ))}
                  </Select>
                </div>
              }
            >
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
                  <StatCard
                    label="Exams Scheduled"
                    value={examAnalytics.totalExamsScheduled}
                    hint={`${examAnalytics.publishedExamsCount} results published`}
                    icon={GraduationCap}
                  />
                  <StatCard
                    label="Marks Approval Progress"
                    value={
                      examAnalytics.marksApprovalProgressPct != null
                        ? `${examAnalytics.marksApprovalProgressPct}%`
                        : "No records"
                    }
                    hint={`${examAnalytics.marksApprovedOrPublishedSheets} / ${examAnalytics.marksTotalSheets} sheets`}
                  />
                  <StatCard
                    label="Report Cards Published"
                    value={examAnalytics.reportCardsPublished}
                    hint={`${examAnalytics.reportCardsGenerated} generated total`}
                  />
                  <StatCard
                    label="Exam Pass Rate / Avg"
                    value={
                      examAnalytics.overallPassRatePct != null
                        ? `${examAnalytics.overallPassRatePct}%`
                        : "No records"
                    }
                    hint={
                      examAnalytics.overallAvgPercentage != null
                        ? `Avg score ${examAnalytics.overallAvgPercentage}% · ${examAnalytics.schoolDocumentsPublished} docs`
                        : `${examAnalytics.schoolDocumentsPublished} docs published`
                    }
                  />
                </div>

                {examAnalytics.bySubject.length > 0 && (
                  <TableWrap>
                    <thead>
                      <tr>
                        <Th>Subject</Th>
                        <Th>Evaluated Entries</Th>
                        <Th>Pass Rate %</Th>
                        <Th>Average Score %</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {examAnalytics.bySubject.map((row) => (
                        <tr key={row.subject}>
                          <Td className="font-semibold">{row.subject}</Td>
                          <Td className="mono text-xs">{row.evaluatedMarks}</Td>
                          <Td className="mono text-xs">
                            {row.passRatePct != null ? `${row.passRatePct}%` : "No records"}
                          </Td>
                          <Td className="mono text-xs">
                            {row.avgPercentage != null ? `${row.avgPercentage}%` : "No records"}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </div>
            </SectionCard>
          )}

          {data.parentCommunicationAnalytics && (
            <SectionCard
              title="Parent Portal Adoption, Leave & School Communication (Non-PII)"
              description="Aggregate guardian link coverage, parent leave requests, and two-way school communication SLA across scoped campuses."
            >
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
                  <StatCard
                    label="Active Parent Guardians"
                    value={data.parentCommunicationAnalytics.totalActiveGuardians}
                    hint={`${data.parentCommunicationAnalytics.activePortalAccounts} portal logins · ${data.parentCommunicationAnalytics.activeChildLinks} child links`}
                  />
                  <StatCard
                    label="Student Family Coverage"
                    value={
                      data.parentCommunicationAnalytics.linkedStudentCoveragePct != null
                        ? `${data.parentCommunicationAnalytics.linkedStudentCoveragePct}%`
                        : "0%"
                    }
                    hint={`${data.parentCommunicationAnalytics.linkedUniqueStudents} / ${data.parentCommunicationAnalytics.totalActiveStudents} students linked`}
                  />
                  <StatCard
                    label="Parent Leave Requests"
                    value={data.parentCommunicationAnalytics.leaveRequestsTotal}
                    hint={`${data.parentCommunicationAnalytics.leavePending} pending · ${data.parentCommunicationAnalytics.leaveApproved} approved · ${data.parentCommunicationAnalytics.leaveRejected} rejected`}
                  />
                  <StatCard
                    label="Parent Message Threads"
                    value={data.parentCommunicationAnalytics.messageThreadsTotal}
                    hint={`${data.parentCommunicationAnalytics.threadsAwaitingSchoolReply} awaiting reply · ${
                      data.parentCommunicationAnalytics.avgFirstResponseHours != null
                        ? `${data.parentCommunicationAnalytics.avgFirstResponseHours}h avg SLA`
                        : "No replies yet"
                    }`}
                  />
                </div>

                {data.parentCommunicationAnalytics.byBranch.length > 0 && (
                  <TableWrap>
                    <thead>
                      <tr>
                        <Th>Campus</Th>
                        <Th>Linked Students</Th>
                        <Th>Leave Requests</Th>
                        <Th>Pending Leave</Th>
                        <Th>Message Threads</Th>
                        <Th>Open / In-Progress</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.parentCommunicationAnalytics.byBranch.map((b) => (
                        <tr key={b.branchId}>
                          <Td className="font-semibold">
                            {b.branchName} ({b.branchCode})
                          </Td>
                          <Td className="mono text-xs">{b.linkedStudents}</Td>
                          <Td className="mono text-xs">{b.leaveTotal}</Td>
                          <Td className="mono text-xs">{b.leavePending}</Td>
                          <Td className="mono text-xs">{b.threadsTotal}</Td>
                          <Td className="mono text-xs">{b.threadsOpen}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </div>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
