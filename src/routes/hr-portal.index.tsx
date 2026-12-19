import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Award,
  Briefcase,
  Building2,
  CalendarCheck,
  Clock,
  FileWarning,
  GraduationCap,
  IndianRupee,
  Settings2,
  UserMinus,
  Users,
  ArrowUpRight,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  LoadingRows,
  ProgressBar,
  SectionCard,
  StatCard,
  StatusPill,
} from "@/components/portal/ui-kit";
import { BirthdaysWidget } from "@/components/portal/staff-dashboard-widgets";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import { getHrOverview, hrQk } from "@/lib/hr-api";

export const Route = createFileRoute("/hr-portal/")({
  component: HrOverviewPage,
});

function formatInrCompact(amount: number) {
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
  return `₹${amount.toLocaleString("en-IN")}`;
}

function HrOverviewPage() {
  const { user, roles } = useAuth();
  const { selectedBranchId, branches } = useBranchScope();

  const { data, isLoading } = useQuery({
    queryKey: hrQk.overview(user?.id, selectedBranchId),
    queryFn: () => getHrOverview({ userId: user?.id, branchId: selectedBranchId }),
  });

  const summary = data?.summary;
  const activeBranch = branches.find((b) => b.id === selectedBranchId);
  const scopeTitle = activeBranch
    ? activeBranch.name.replace("Chrysalis High · ", "")
    : `${branches.length} Authorised Branches`;

  const pendingLeaves = (data?.leaves ?? []).filter((l) => l.status === "pending");
  const empById = new Map((data?.employees ?? []).map((e) => [e.id, e]));
  const branchById = new Map((data?.branches ?? []).map((b) => [b.id, b]));
  const payrollSnap = data?.payrollSnapshot;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Human Resources"
        title="HR Command Overview"
        description={`Enterprise workforce, compliance, payroll & lifecycle snapshot across ${scopeTitle}.`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/hr-portal/payroll"
              className="inline-flex items-center gap-1.5 rounded-[12px] border border-line bg-paper px-3.5 py-2 text-sm font-medium text-foreground hover:border-[color:var(--signal)]"
            >
              Payroll Runs
            </Link>
            <Link
              to="/hr-portal/directory"
              className="inline-flex items-center gap-1.5 rounded-[12px] bg-[color:var(--signal)] px-4 py-2 text-sm font-semibold text-white hover:opacity-95"
            >
              Employee directory
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        }
      />

      {isLoading || !summary ? (
        <LoadingRows rows={5} height={72} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              icon={Users}
              label="Total Workforce"
              value={summary.totalEmployees}
              hint={`${summary.activeEmployees} active · ${summary.noticePeriodCount} notice · ${summary.separatedCount} exited`}
              tone="signal"
            />
            <StatCard
              icon={CalendarCheck}
              label="Pending Leaves"
              value={summary.pendingLeaves}
              hint={`${summary.pendingCorrections} attendance corrections`}
              tone={summary.pendingLeaves > 0 || summary.pendingCorrections > 0 ? "ember" : "muted"}
            />
            <StatCard
              icon={Briefcase}
              label="Open Positions"
              value={summary.openPositions}
              hint={`${data?.candidates.length ?? 0} candidates in ATS`}
              tone="signal"
            />
            <StatCard
              icon={IndianRupee}
              label={payrollSnap?.hasFinalizedPayroll ? "Finalised Payroll" : "Configured CTC Pool"}
              value={formatInrCompact(summary.monthlyPayroll)}
              hint={
                payrollSnap?.hasFinalizedPayroll
                  ? `${payrollSnap.latestPayMonth} · Net ${formatInrCompact(payrollSnap.totalNetInr)}`
                  : summary.hasAttendanceLogs
                    ? `Avg attendance ${summary.avgAttendance}% · No finalised run`
                    : "No Attendance Logs · Draft pool"
              }
              tone="muted"
            />
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              icon={Clock}
              label="Attendance Health"
              value={summary.hasAttendanceLogs ? `${summary.avgAttendance}%` : "No Logs"}
              hint={
                summary.hasAttendanceLogs
                  ? `${summary.pendingCorrections} pending regularization(s)`
                  : "Mark or import staff attendance"
              }
              tone={summary.hasAttendanceLogs ? "signal" : "muted"}
            />
            <StatCard
              icon={FileWarning}
              label="Document Compliance"
              value={summary.expiredDocumentsCount + summary.expiringSoonDocumentsCount}
              hint={`${summary.expiredDocumentsCount} expired · ${summary.expiringSoonDocumentsCount} expiring <45d`}
              tone={
                summary.expiredDocumentsCount > 0
                  ? "danger"
                  : summary.expiringSoonDocumentsCount > 0
                    ? "ember"
                    : "muted"
              }
            />
            <StatCard
              icon={GraduationCap}
              label="Training Overdue"
              value={summary.overdueTrainingCount}
              hint="Mandatory PD compliance"
              tone={summary.overdueTrainingCount > 0 ? "ember" : "muted"}
            />
            <StatCard
              icon={UserMinus}
              label="Active Exit Cases"
              value={summary.openExitCasesCount}
              hint="Clearance & handover tracking"
              tone={summary.openExitCasesCount > 0 ? "ember" : "muted"}
            />
          </div>

          {(data?.byCategory?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-[16px] border border-line bg-paper px-4 py-3">
              <span className="mono mr-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                Categories:
              </span>
              {(data?.byCategory ?? []).map((cat) => (
                <span
                  key={cat.category}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-2 px-3 py-1 text-xs font-medium"
                >
                  <span>{cat.category}</span>
                  <span className="mono text-[color:var(--signal)]">{cat.count}</span>
                </span>
              ))}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-3">
            <SectionCard
              className="lg:col-span-2"
              title="Workforce Distribution Across Branches"
              description="Active staff records compared with sanctioned campus target."
              actions={
                <Link
                  to="/hr-portal/reports"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  Full analytics
                </Link>
              }
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data?.byBranch ?? []}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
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
                      dataKey="headcount"
                      name="Tracked Staff"
                      fill="var(--signal)"
                      radius={[6, 6, 0, 0]}
                    />
                    <Bar
                      dataKey="target"
                      name="Campus Target"
                      fill="var(--paper-2)"
                      stroke="var(--line)"
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard
              title="Leave Approval Queue"
              description="Pending staff leave requests"
              actions={
                <Link
                  to="/hr-portal/attendance-leave"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  Review all
                </Link>
              }
            >
              {pendingLeaves.length === 0 ? (
                <div className="py-8 text-center text-xs text-[color:var(--ink-soft)]">
                  No pending leave requests in this scope.
                </div>
              ) : (
                <ul className="space-y-3">
                  {pendingLeaves.slice(0, 5).map((l) => {
                    const emp = empById.get(l.employee_id);
                    const br = branchById.get(l.branch_id);
                    return (
                      <li
                        key={l.id}
                        className="rounded-[12px] border border-line bg-paper-2/60 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">
                              {emp?.full_name ?? "Employee"}
                            </div>
                            <div className="text-xs text-[color:var(--ink-soft)]">
                              {l.leave_type} · {l.days}d{l.is_half_day ? " (Half Day)" : ""} ·{" "}
                              {br?.code ?? ""}
                            </div>
                          </div>
                          <StatusPill status={l.status} />
                        </div>
                        <div className="mono mt-1.5 text-[11px] text-[color:var(--ink-soft)]">
                          {l.from_date} → {l.to_date}
                          {(l.lwp_days ?? 0) > 0 && (
                            <span className="ml-2 text-amber-600 dark:text-amber-400">
                              LWP {l.lwp_days}d
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Department Staffing Coverage"
              description="Current employee distribution vs budgeted headcount."
              actions={
                <Link
                  to="/hr-portal/departments"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  Departments & Transport
                </Link>
              }
            >
              <div className="space-y-4">
                {(data?.byDept ?? []).map((dept) => {
                  const pct =
                    dept.budget > 0
                      ? Math.min(100, Math.round((dept.count / dept.budget) * 100))
                      : 0;
                  return (
                    <div key={dept.departmentId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">{dept.name}</span>
                        <span className="mono text-[color:var(--ink-soft)]">
                          {dept.count} / {dept.budget} ({dept.category})
                        </span>
                      </div>
                      <ProgressBar value={pct} label={`${dept.count} assigned`} />
                    </div>
                  );
                })}
              </div>
            </SectionCard>

            <SectionCard
              title="HR Operations & Modules"
              description="Direct access across recruitment, payroll, compliance, and policies."
              actions={
                <Link
                  to="/hr-portal/calendar"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  Open Calendar
                </Link>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <QuickLink
                  to="/hr-portal/recruitment"
                  icon={Briefcase}
                  title="Recruitment Pipeline"
                  subtitle={`${data?.openings.filter((o) => o.status !== "closed").length ?? 0} active requisitions`}
                />
                <QuickLink
                  to="/hr-portal/payroll"
                  icon={IndianRupee}
                  title="Payroll & Compensation"
                  subtitle={
                    payrollSnap?.hasFinalizedPayroll
                      ? `${payrollSnap.finalizedRunsCount} finalised run(s)`
                      : "Calculate & approve monthly pay"
                  }
                />
                <QuickLink
                  to="/hr-portal/attendance-leave"
                  icon={Clock}
                  title="Attendance & Leaves"
                  subtitle={
                    summary.hasAttendanceLogs
                      ? `${summary.avgAttendance}% attendance · ${summary.pendingCorrections} corrections`
                      : "Log register, CSV import & leaves"
                  }
                />
                <QuickLink
                  to="/hr-portal/training"
                  icon={GraduationCap}
                  title="Training & PD Compliance"
                  subtitle={`${summary.overdueTrainingCount} overdue mandatory record(s)`}
                />
                <QuickLink
                  to="/hr-portal/documents"
                  icon={AlertTriangle}
                  title="Document Vault & Expiry"
                  subtitle={`${summary.expiredDocumentsCount} expired · ${summary.expiringSoonDocumentsCount} due soon`}
                />
                <QuickLink
                  to="/hr-portal/performance"
                  icon={Award}
                  title="Performance Appraisals"
                  subtitle={`${data?.appraisals.length ?? 0} multi-actor cycle reviews`}
                />
                <QuickLink
                  to="/hr-portal/reports"
                  icon={Building2}
                  title="Attendance, Payroll & HR Reports"
                  subtitle="16+ sanitized CSV exports"
                />
                <QuickLink
                  to="/hr-portal/settings"
                  icon={Settings2}
                  title="HR Policies & Templates"
                  subtitle="Leave rules, shifts & salary setup"
                />
              </div>
            </SectionCard>
          </div>
          <BirthdaysWidget
            userId={user?.id}
            roles={roles}
            branchId={selectedBranchId === "all" ? null : selectedBranchId}
            portalBase="hr"
          />
        </div>
      )}
    </div>
  );
}

function QuickLink({
  to,
  icon: Icon,
  title,
  subtitle,
}: {
  to: string;
  icon: typeof Users;
  title: string;
  subtitle: string;
}) {
  return (
    <Link
      to={to}
      className="flex items-start gap-3 rounded-[14px] border border-line bg-paper-2/60 p-3.5 transition hover:border-[color:var(--signal)] hover:bg-paper"
    >
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-[color:var(--signal-soft)] text-[color:var(--signal)]">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <div className="text-sm font-semibold">{title}</div>
        <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">{subtitle}</div>
      </div>
    </Link>
  );
}
