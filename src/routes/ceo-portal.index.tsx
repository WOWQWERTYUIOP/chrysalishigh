import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  IndianRupee,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  SectionCard,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { useBranchScope } from "@/lib/portal-scope";
import {
  acknowledgeOperationalAlert,
  ceoQk,
  getCeoConsolidatedData,
  updateExecutiveTaskStatus,
} from "@/lib/ceo-api";
import { useCeoDateFilter } from "@/routes/ceo-portal";

export const Route = createFileRoute("/ceo-portal/")({
  component: CeoDashboardPage,
});

function formatCroreOrLakh(amount: number) {
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(2)} Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)} L`;
  return `₹${amount.toLocaleString("en-IN")}`;
}

function CeoDashboardPage() {
  const qc = useQueryClient();
  const { selectedBranchId, setSelectedBranchId, canSwitchAll } = useBranchScope();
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

  const taskMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "approved" | "resolved" | "in_progress" }) =>
      updateExecutiveTaskStatus(id, status),
    onSuccess: () => {
      toast.success("Executive task updated.");
      qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update executive task.");
    },
  });

  const ackMut = useMutation({
    mutationFn: (id: string) => acknowledgeOperationalAlert(id),
    onSuccess: () => {
      toast.success("Operational alert acknowledged.");
      qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not acknowledge alert.");
    },
  });

  const kpis = data?.kpis;
  const activeBranch = data?.branches.find((b) => b.id === selectedBranchId);
  const branchChartData = (data?.branchScorecards ?? []).map((sc) => ({
    code: sc.branch.code,
    students: sc.activeStudentsCount,
    staff: sc.uniqueStaffCount,
    revenueThousand: Math.round(sc.totalRecordedRevenueInr / 1000),
  }));

  const attendanceLabel =
    kpis?.todayAttendanceRatePct != null
      ? `${kpis.todayAttendanceRatePct}%`
      : kpis?.periodAttendanceRatePct != null
        ? `${kpis.periodAttendanceRatePct}%`
        : "No records";

  const attendanceHint = kpis
    ? [
        kpis.todayAttendanceRatePct != null
          ? `Today ${kpis.todayAttendanceRatePct}%`
          : "No marks today",
        kpis.periodAttendanceRatePct != null
          ? `Window ${kpis.periodAttendanceRatePct}%`
          : "No window marks",
        kpis.avgAcademicScorePct != null ? `Acad ${kpis.avgAcademicScorePct}%` : "Acad n/a",
      ].join(" · ")
    : "";

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow={data?.organisation.name ?? "Chrysalis High"}
        title={
          activeBranch
            ? `${activeBranch.name.replace("Chrysalis High · ", "")} · Executive Brief`
            : "Consolidated Executive Overview"
        }
        description={
          activeBranch
            ? `Principal: ${activeBranch.principal_name} · ${activeBranch.zone} · ${data?.dateBounds.label ?? "All Dates"} · AY ${data?.organisation.academic_year ?? "2026-27"}`
            : `Live metrics across ${kpis?.branchCount ?? 0} authorized campuses · ${data?.dateBounds.label ?? "All Dates"} · AY ${data?.organisation.academic_year ?? "2026-27"}`
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {canSwitchAll && activeBranch && (
              <GhostButton onClick={() => setSelectedBranchId("all")}>
                Back to All Branches
              </GhostButton>
            )}
            <Link
              to="/ceo-portal/reports"
              className="inline-flex items-center gap-1.5 rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
            >
              Consolidated Reports
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        }
      />

      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load executive overview."}
          onRetry={() => refetch()}
        />
      ) : isLoading || !kpis || !data ? (
        <LoadingRows rows={6} height={70} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              icon={GraduationCap}
              label="Active Students"
              value={kpis.totalActiveStudents.toLocaleString("en-IN")}
              hint={`${kpis.occupancyPct ?? 0}% of ${kpis.totalSanctionedCapacity.toLocaleString("en-IN")} seats · ${kpis.totalClasses} classes`}
              tone="signal"
            />
            <StatCard
              icon={Users}
              label="Attendance & Benchmark"
              value={attendanceLabel}
              hint={attendanceHint}
              tone="signal"
            />
            <StatCard
              icon={IndianRupee}
              label="Recorded Revenue"
              value={formatCroreOrLakh(kpis.totalRecordedRevenueInr)}
              hint={`Fees ${formatCroreOrLakh(kpis.recordedFeeCollectedInr)} + Café ${formatCroreOrLakh(kpis.verifiedCafeteriaRevenueInr)} (${formatCroreOrLakh(kpis.pendingFeeRequestsInr)} pending)`}
              tone="muted"
            />
            <StatCard
              icon={AlertTriangle}
              label="Staff, Alerts & Tasks"
              value={`${kpis.activeUniqueStaff}/${kpis.totalUniqueStaff}`}
              hint={`${kpis.openAlertsCount} open alerts (${kpis.criticalAlertsCount} critical) · ${kpis.pendingTasksCount} tasks`}
              tone={kpis.criticalAlertsCount > 0 ? "ember" : "muted"}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <SectionCard
              className="lg:col-span-2"
              title="Branch Active Strength & Verified Revenue (₹K)"
              description="Live student roster counts and verified fee + cafeteria collections by branch."
              actions={
                <Link
                  to="/ceo-portal/branches"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  Branch Scorecards
                </Link>
              }
            >
              {branchChartData.length === 0 ? (
                <EmptyState title="No branch records available" />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={branchChartData}
                      margin={{ top: 8, right: 8, left: -10, bottom: 0 }}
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
                        dataKey="students"
                        name="Active Students"
                        fill="var(--signal)"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="revenueThousand"
                        name="Verified Revenue (₹K)"
                        fill="var(--emerald)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Operational Alerts"
              description="Unacknowledged branch exceptions"
              actions={
                <Link
                  to="/ceo-portal/operations"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  Manage all
                </Link>
              }
            >
              {data.alerts.filter((a) => !a.acknowledged).length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-8 text-center text-xs text-[color:var(--ink-soft)]">
                  <CheckCircle2 className="h-6 w-6 text-[color:var(--emerald)]" />
                  All alerts in this scope acknowledged.
                </div>
              ) : (
                <ul className="space-y-3">
                  {data.alerts
                    .filter((a) => !a.acknowledged)
                    .slice(0, 4)
                    .map((a) => (
                      <li
                        key={a.id}
                        className="rounded-[12px] border border-line bg-paper-2/60 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                            {a.domain}
                          </span>
                          <StatusPill
                            status={
                              a.severity === "critical"
                                ? "declined"
                                : a.severity === "warning"
                                  ? "pending"
                                  : "info_requested"
                            }
                          >
                            {a.severity}
                          </StatusPill>
                        </div>
                        <div className="mt-1 text-xs font-semibold">{a.title}</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[color:var(--ink-soft)]">
                          {a.detail}
                        </p>
                        <button
                          type="button"
                          disabled={ackMut.isPending}
                          onClick={() => ackMut.mutate(a.id)}
                          className="mt-2 text-[11px] font-semibold text-[color:var(--signal)] hover:underline disabled:opacity-50"
                        >
                          Acknowledge alert
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Reconciled Student Attendance Trend"
              description={data.attendance.reconciliationNote}
            >
              {data.attendance.trend.length === 0 ? (
                <EmptyState
                  title="No attendance marks in this window"
                  description="No student attendance records exist for the selected branch and date range."
                />
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={data.attendance.trend}
                      margin={{ top: 8, right: 12, left: -14, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 10, fill: "var(--ink-soft)" }}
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
                      <Line
                        type="monotone"
                        dataKey="ratePct"
                        name="Attendance %"
                        stroke="var(--signal)"
                        strokeWidth={2}
                        dot={{ r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Daily Verified Revenue Trend (₹)"
              description="Combined verified tuition receipts and verified cafeteria booklet orders."
            >
              {data.finance.trend.length === 0 ? (
                <EmptyState
                  title="No verified collections in this window"
                  description="Pending fee requests and unverified cafeteria orders are excluded from revenue."
                />
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.finance.trend}
                      margin={{ top: 8, right: 12, left: -6, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 10, fill: "var(--ink-soft)" }}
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
                        dataKey="feeCollectedInr"
                        name="Fee Collections (₹)"
                        stackId="rev"
                        fill="var(--signal)"
                        radius={[0, 0, 0, 0]}
                      />
                      <Bar
                        dataKey="cafeteriaRevenueInr"
                        name="Cafeteria Verified (₹)"
                        stackId="rev"
                        fill="var(--emerald)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>
          </div>

          <SectionCard
            title="Comparative Branch Performance Matrix"
            description="Live repository totals per campus. Click a branch row to drill down across all widgets."
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[820px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Branch</Th>
                    <Th>Active Students / Seats</Th>
                    <Th>Attendance (Today / Window)</Th>
                    <Th>Academic Benchmark</Th>
                    <Th>Recorded Revenue</Th>
                    <Th>Unique Staff / Target</Th>
                    <Th>Alerts / Incidents</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.branchScorecards.map((sc) => {
                    const isSelected = selectedBranchId === sc.branch.id;
                    return (
                      <tr
                        key={sc.branch.id}
                        onClick={() =>
                          canSwitchAll && setSelectedBranchId(isSelected ? "all" : sc.branch.id)
                        }
                        className={`transition-colors ${
                          canSwitchAll ? "cursor-pointer hover:bg-paper-2/60" : ""
                        } ${isSelected ? "bg-[color:var(--signal-soft)]/45" : ""}`}
                      >
                        <Td>
                          <div className="flex items-center gap-2 font-semibold">
                            <Building2 className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                            <span>{sc.shortName}</span>
                          </div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {sc.branch.code} · {sc.branch.principal_name}
                          </div>
                        </Td>
                        <Td>
                          <div className="mono text-xs font-semibold">
                            {sc.activeStudentsCount} / {sc.sanctionedCapacity}
                          </div>
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            {sc.occupancyPct ?? 0}% seats · {sc.classesCount} classes
                          </div>
                        </Td>
                        <Td>
                          <div className="mono text-xs font-semibold">
                            {sc.todayAttendance.ratePct != null
                              ? `${sc.todayAttendance.ratePct}%`
                              : "No data"}
                          </div>
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            Window:{" "}
                            {sc.periodAttendance.ratePct != null
                              ? `${sc.periodAttendance.ratePct}% (${sc.periodAttendance.totalMarked})`
                              : "No marks"}
                          </div>
                        </Td>
                        <Td>
                          <div className="mono text-xs font-semibold">
                            {sc.academicScorePct != null ? `${sc.academicScorePct}%` : "No records"}
                          </div>
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            {sc.academicSourceLabel}
                          </div>
                        </Td>
                        <Td>
                          <div className="mono text-xs font-semibold">
                            {formatCroreOrLakh(sc.totalRecordedRevenueInr)}
                          </div>
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            Fees {formatCroreOrLakh(sc.recordedFeeCollectedInr)} · Café{" "}
                            {formatCroreOrLakh(sc.verifiedCafeteriaRevenueInr)}
                          </div>
                        </Td>
                        <Td className="mono text-xs">
                          {sc.uniqueStaffCount} / {sc.sanctionedStaffTarget}
                        </Td>
                        <Td>
                          <div className="mono text-xs">
                            {sc.openAlertsCount} alerts · {sc.openSecurityIncidentsCount} sec.
                          </div>
                        </Td>
                        <Td>
                          <StatusPill
                            status={
                              sc.branch.status === "active"
                                ? "approved"
                                : sc.branch.status === "attention"
                                  ? "pending"
                                  : "info_requested"
                            }
                          >
                            {sc.branch.status}
                          </StatusPill>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Pending Executive Tasks"
              description="High-level approvals and cross-branch sign-offs"
              actions={
                <Link
                  to="/ceo-portal/operations"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  All tasks
                </Link>
              }
            >
              {data.tasks.filter((t) => t.status === "pending" || t.status === "in_progress")
                .length === 0 ? (
                <EmptyState title="No pending executive tasks" icon={ShieldCheck} />
              ) : (
                <ul className="space-y-3">
                  {data.tasks
                    .filter((t) => t.status === "pending" || t.status === "in_progress")
                    .slice(0, 4)
                    .map((t) => (
                      <li
                        key={t.id}
                        className="flex items-start justify-between gap-3 rounded-[12px] border border-line bg-paper-2/50 p-3.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <ClipboardCheck className="h-3.5 w-3.5 shrink-0 text-[color:var(--signal)]" />
                            <span className="text-sm font-semibold">{t.title}</span>
                          </div>
                          <div className="mt-1 text-xs text-[color:var(--ink-soft)]">
                            {t.category} · Owner: {t.owner} · Due {t.due_date}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={taskMut.isPending}
                          onClick={() => taskMut.mutate({ id: t.id, status: "approved" })}
                          className="shrink-0 rounded-[10px] border border-line bg-paper px-2.5 py-1 text-xs font-semibold text-[color:var(--signal)] hover:bg-[color:var(--signal-soft)] disabled:opacity-50"
                        >
                          Approve
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              title="Upcoming Institutional & Calendar Events"
              description="Combined organisation milestones and campus calendar entries"
              actions={
                <Link
                  to="/ceo-portal/calendar"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  View Calendar
                </Link>
              }
            >
              {data.events.length === 0 ? (
                <EmptyState title="No events in this scope" icon={Calendar} />
              ) : (
                <ul className="space-y-3">
                  {data.events.slice(0, 4).map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-start justify-between gap-3 rounded-[12px] border border-line bg-paper-2/50 p-3.5"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <Calendar className="h-3.5 w-3.5 shrink-0 text-[color:var(--signal)]" />
                          <span className="text-sm font-semibold">{ev.title}</span>
                        </div>
                        <div className="mt-1 text-xs text-[color:var(--ink-soft)]">
                          {ev.category} · Lead: {ev.lead}
                          {ev.location ? ` · ${ev.location}` : ""}
                        </div>
                      </div>
                      <span className="mono shrink-0 rounded-full border border-line bg-paper px-2.5 py-1 text-[11px]">
                        {ev.date}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      )}
    </div>
  );
}
