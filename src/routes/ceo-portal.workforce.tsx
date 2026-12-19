import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, CalendarCheck, Clock, UserCheck, Users } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  ProgressBar,
  SectionCard,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { useBranchScope } from "@/lib/portal-scope";
import { ceoQk, getCeoConsolidatedData } from "@/lib/ceo-api";
import { useCeoDateFilter } from "@/routes/ceo-portal";

export const Route = createFileRoute("/ceo-portal/workforce")({
  component: CeoWorkforcePage,
});

function CeoWorkforcePage() {
  const { selectedBranchId } = useBranchScope();
  const { dateFilter } = useCeoDateFilter();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ceoQk.overview(
      selectedBranchId,
      dateFilter.preset,
      dateFilter.startDate,
      dateFilter.endDate,
    ),
    queryFn: () => getCeoConsolidatedData({ selectedBranchId, dateFilter }),
  });

  const branchChart = (data?.branchScorecards ?? []).map((sc) => ({
    code: sc.branch.code,
    uniqueStaff: sc.uniqueStaffCount,
    target: sc.sanctionedStaffTarget,
  }));

  const k = data?.kpis;
  const wb = data?.workforceBreakdown;
  const ta = data?.teacherAttendanceSummary;
  const ls = data?.leaveSummary;
  const rec = data?.recruitmentSummary;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Live Workforce Analytics"
        title="Deduplicated Staff, Attendance & Hiring"
        description={`Unified personnel counts across HR and Staff Directory (${data?.dateBounds.label ?? "All Recorded Dates"}).`}
        actions={
          <Link
            to="/hr-portal"
            className="inline-flex items-center gap-1.5 rounded-[12px] border border-line bg-paper px-4 py-2 text-sm font-medium hover:bg-paper-2"
          >
            Open HR Portal
          </Link>
        }
      />

      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load workforce analytics."}
          onRetry={() => refetch()}
        />
      ) : isLoading || !k || !wb || !ta || !ls || !rec || !data ? (
        <LoadingRows rows={5} height={68} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              icon={Users}
              label="Unique Active Staff"
              value={`${wb.activeUnique} / ${wb.totalUnique}`}
              hint={`${wb.mergedOverlapCount} linked · ${wb.onLeaveCount} on leave · ${wb.noticePeriodCount} notice`}
              tone="signal"
            />
            <StatCard
              icon={Clock}
              label="Teacher On-Time Rate"
              value={ta.onTimeRatePct != null ? `${ta.onTimeRatePct}%` : "No records"}
              hint={
                ta.totalPunches > 0
                  ? `${ta.totalPunches} punches · avg ${ta.avgWorkingHours ?? "—"}h · ${ta.regularizationsPending} reg. pending`
                  : "No teacher attendance punches in window"
              }
              tone="signal"
            />
            <StatCard
              icon={CalendarCheck}
              label="HR Leave Requests"
              value={`${ls.pending} pending`}
              hint={`${ls.approved} approved · ${ls.declined} declined · ${ls.totalDays} days`}
              tone={ls.pending > 0 ? "ember" : "muted"}
            />
            <StatCard
              icon={Briefcase}
              label="Open Requisitions"
              value={rec.openPositionsCount}
              hint={`${rec.openRequisitionsCount} openings · ${rec.totalCandidates} candidates`}
              tone="muted"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <SectionCard
              title="Staff Category Distribution"
              description="Teaching, Administrative, Support, Security & Transport breakdown."
            >
              {wb.byCategory.length === 0 ? (
                <p className="text-xs text-[color:var(--ink-soft)]">
                  No category metadata in scope.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {wb.byCategory.map((c) => (
                    <span
                      key={c.category}
                      className="rounded-full border border-line bg-paper-2/60 px-3 py-1 text-xs font-medium"
                    >
                      {c.category}: <strong className="mono">{c.count}</strong>
                    </span>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="HR Compliance, Documents & Exits"
              description="Live training compliance, expiry alerts, and active separation cases."
            >
              <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                  <div className="text-[color:var(--ink-soft)]">PD Compliance</div>
                  <div className="mono mt-1 font-semibold">
                    {wb.complianceSummary.mandatoryTrainingCompletionPct !== null
                      ? `${wb.complianceSummary.mandatoryTrainingCompletionPct}%`
                      : "N/A"}
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                  <div className="text-[color:var(--ink-soft)]">Overdue Training</div>
                  <div className="mono mt-1 font-semibold text-[color:var(--ember)]">
                    {wb.complianceSummary.overdueTrainingCount}
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                  <div className="text-[color:var(--ink-soft)]">Doc Expiry Risk</div>
                  <div className="mono mt-1 font-semibold text-[color:var(--ember)]">
                    {wb.complianceSummary.expiredDocumentsCount} exp ·{" "}
                    {wb.complianceSummary.expiringDocumentsCount} soon
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                  <div className="text-[color:var(--ink-soft)]">Exit / Notice</div>
                  <div className="mono mt-1 font-semibold">
                    {wb.complianceSummary.openExitCasesCount} cases ·{" "}
                    {wb.complianceSummary.noticePeriodCount} notice
                  </div>
                </div>
              </div>
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <SectionCard
              className="lg:col-span-2"
              title="Unique Staff vs Sanctioned Target by Branch"
              description="Deduplicated across hr_employees and staff_members by user ID, employee number, and email."
            >
              {branchChart.length === 0 ? (
                <EmptyState title="No branch workforce data in scope" />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={branchChart}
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
                        dataKey="uniqueStaff"
                        name="Unique Tracked Staff"
                        fill="var(--signal)"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="target"
                        name="Sanctioned Target"
                        fill="var(--paper-2)"
                        stroke="var(--line)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Department Headcount Mix"
              description="Unique employees mapped to departments vs budget."
            >
              {wb.byDepartment.length === 0 ? (
                <EmptyState title="No departments in scope" />
              ) : (
                <div className="space-y-4">
                  {wb.byDepartment.map((d) => (
                    <div key={d.departmentId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">{d.name}</span>
                        <span className="mono text-[color:var(--ink-soft)]">
                          {d.count} / {d.budgetHeadcount}
                        </span>
                      </div>
                      <ProgressBar value={d.utilizationPct ?? 0} label={d.category} />
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Teacher Attendance & Regularizations"
              description="Live punch logs and regularization queue within the selected window."
            >
              <div className="mb-4 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                  <div className="text-[color:var(--ink-soft)]">Present / Late</div>
                  <div className="mono mt-1 font-semibold">
                    {ta.presentCount} / {ta.lateCount}
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                  <div className="text-[color:var(--ink-soft)]">Avg Working Hrs</div>
                  <div className="mono mt-1 font-semibold">
                    {ta.avgWorkingHours != null ? `${ta.avgWorkingHours} hrs` : "No records"}
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                  <div className="text-[color:var(--ink-soft)]">Regularizations</div>
                  <div className="mono mt-1 font-semibold">
                    {ta.regularizationsPending} pending / {ta.regularizationsTotal}
                  </div>
                </div>
              </div>

              {ta.recentLogs.length === 0 ? (
                <EmptyState title="No teacher attendance logs in this window" icon={UserCheck} />
              ) : (
                <ul className="space-y-2">
                  {ta.recentLogs.slice(0, 5).map((log) => (
                    <li
                      key={log.id}
                      className="flex items-center justify-between rounded-[12px] border border-line bg-paper-2/40 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold">{log.staffName}</div>
                        <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                          {log.date} · {log.punchIn ?? "—"} – {log.punchOut ?? "—"} (
                          {log.workingHours != null ? `${log.workingHours}h` : "—"})
                        </div>
                      </div>
                      <StatusPill status={log.status}>{log.status}</StatusPill>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              title="Leave Breakdown & Hiring Pipeline"
              description="HR leave categories and active candidate stages."
            >
              <div className="space-y-4">
                <div>
                  <div className="mono mb-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Leave Requests by Type ({ls.total} total)
                  </div>
                  {ls.byType.length === 0 ? (
                    <p className="text-xs text-[color:var(--ink-soft)]">
                      No leave requests overlapping this window.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {ls.byType.map((lt) => (
                        <div
                          key={lt.leaveType}
                          className="rounded-[12px] border border-line bg-paper-2/40 px-3 py-2 text-xs"
                        >
                          <div className="font-medium">{lt.leaveType}</div>
                          <div className="mono mt-0.5 text-[color:var(--ink-soft)]">
                            {lt.count} req · {lt.days} days
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mono mb-2 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Recruitment Candidate Pipeline ({rec.totalCandidates} total)
                  </div>
                  {rec.byStage.length === 0 ? (
                    <p className="text-xs text-[color:var(--ink-soft)]">
                      No candidates in pipeline for this scope.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {rec.byStage.map((st) => (
                        <span
                          key={st.stage}
                          className="rounded-full border border-line bg-paper-2/50 px-3 py-1 text-xs"
                        >
                          {st.stage}: <strong className="mono">{st.count}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </SectionCard>
          </div>

          <SectionCard
            title="Branch Staffing & Live Student-to-Staff Ratio"
            description="Calculated using active student roster divided by unique tracked employees."
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[680px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Branch</Th>
                    <Th>Active Students</Th>
                    <Th>Unique Staff</Th>
                    <Th>Sanctioned Target</Th>
                    <Th>Student : Staff Ratio</Th>
                    <Th>Open Positions</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.branchScorecards.map((sc) => {
                    const branchOpenings = data.openRoles
                      .filter((o) => o.branch_id === sc.branch.id)
                      .reduce((s, o) => s + o.positions, 0);
                    return (
                      <tr key={sc.branch.id}>
                        <Td className="font-semibold">
                          {sc.shortName} ({sc.branch.code})
                        </Td>
                        <Td className="mono text-xs">
                          {sc.activeStudentsCount.toLocaleString("en-IN")}
                        </Td>
                        <Td className="mono text-xs font-semibold">{sc.uniqueStaffCount}</Td>
                        <Td className="mono text-xs text-[color:var(--ink-soft)]">
                          {sc.sanctionedStaffTarget}
                        </Td>
                        <Td className="mono text-xs">
                          {sc.studentToStaffRatio != null
                            ? `${sc.studentToStaffRatio} : 1`
                            : "No staff"}
                        </Td>
                        <Td className="mono text-xs">{branchOpenings}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
