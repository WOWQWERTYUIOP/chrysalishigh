import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, MapPin, ShieldAlert, TrendingUp, UserCheck } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  ProgressBar,
  SectionCard,
  StatCard,
  StatusPill,
} from "@/components/portal/ui-kit";
import { useBranchScope } from "@/lib/portal-scope";
import { ceoQk, getCeoConsolidatedData } from "@/lib/ceo-api";
import { useCeoDateFilter } from "@/routes/ceo-portal";

export const Route = createFileRoute("/ceo-portal/branches")({
  component: CeoBranchesPage,
});

function formatInr(n: number) {
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

function CeoBranchesPage() {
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

  const focused = data?.branchScorecards.find((s) => s.branch.id === selectedBranchId) ?? null;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Multi-Branch Performance"
        title="Branches & Campus Scorecards"
        description={`Live enrolment, reconciled attendance, academic benchmarks, unique staffing, and verified collections (${data?.dateBounds.label ?? "All Recorded Dates"}).`}
        actions={
          canSwitchAll && selectedBranchId !== "all" ? (
            <GhostButton onClick={() => setSelectedBranchId("all")}>
              Compare All Branches
            </GhostButton>
          ) : undefined
        }
      />

      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load branch scorecards."}
          onRetry={() => refetch()}
        />
      ) : isLoading || !data ? (
        <LoadingRows rows={5} height={72} />
      ) : data.branchScorecards.length === 0 ? (
        <EmptyState title="No branches available in your authorized scope" icon={Building2} />
      ) : (
        <div className="space-y-6">
          {focused && (
            <SectionCard
              title={`${focused.branch.name} — Branch Drill-Down`}
              description={`Code ${focused.branch.code} · ${focused.branch.zone}, ${focused.branch.city} · Principal: ${focused.branch.principal_name}`}
            >
              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                <StatCard
                  label="Active Students"
                  value={`${focused.activeStudentsCount}/${focused.sanctionedCapacity}`}
                  hint={`${focused.occupancyPct ?? 0}% of sanctioned seats · ${focused.classesCount} classes`}
                  tone="signal"
                />
                <StatCard
                  label="Student Attendance"
                  value={
                    focused.todayAttendance.ratePct != null
                      ? `${focused.todayAttendance.ratePct}%`
                      : focused.periodAttendance.ratePct != null
                        ? `${focused.periodAttendance.ratePct}%`
                        : "No records"
                  }
                  hint={
                    focused.periodAttendance.totalMarked > 0
                      ? `${focused.periodAttendance.totalMarked} marks in window`
                      : "No attendance marks in window"
                  }
                  tone="signal"
                />
                <StatCard
                  label="Academic Benchmark"
                  value={
                    focused.academicScorePct != null ? `${focused.academicScorePct}%` : "No records"
                  }
                  hint={
                    focused.academicEvaluationCount > 0
                      ? `${focused.academicEvaluationCount} samples (${focused.academicSourceLabel})`
                      : "No graded assessments or report cards"
                  }
                  tone="muted"
                />
                <StatCard
                  label="Verified Revenue"
                  value={formatInr(focused.totalRecordedRevenueInr)}
                  hint={`Alerts: ${focused.openAlertsCount} · Tasks: ${focused.openTasksCount} · Sec: ${focused.openSecurityIncidentsCount}`}
                  tone={focused.openAlertsCount > 0 ? "ember" : "muted"}
                />
              </div>
            </SectionCard>
          )}

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.branchScorecards.map((sc) => {
              const active = selectedBranchId === sc.branch.id;
              return (
                <SectionCard
                  key={sc.branch.id}
                  className={active ? "ring-2 ring-[color:var(--signal)]" : undefined}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="mono text-[10px] uppercase tracking-wider text-[color:var(--signal)]">
                        {sc.branch.code} · {sc.branch.zone}
                      </span>
                      <h3 className="mt-0.5 text-base font-semibold">{sc.shortName}</h3>
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-[color:var(--ink-soft)]">
                        <MapPin className="h-3 w-3" /> {sc.branch.principal_name}
                      </p>
                    </div>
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
                  </div>

                  <div className="mt-4 space-y-3">
                    <ProgressBar
                      value={sc.occupancyPct ?? 0}
                      label={`Active Students (${sc.activeStudentsCount}/${sc.sanctionedCapacity} seats)`}
                    />
                    {sc.periodAttendance.ratePct != null ? (
                      <ProgressBar
                        value={sc.periodAttendance.ratePct}
                        label={`Window Attendance (${sc.periodAttendance.totalMarked} marks)`}
                      />
                    ) : (
                      <div className="flex items-center justify-between text-xs text-[color:var(--ink-soft)]">
                        <span>Window Attendance</span>
                        <span className="mono">No records</span>
                      </div>
                    )}
                    {sc.academicScorePct != null ? (
                      <ProgressBar
                        value={sc.academicScorePct}
                        label={`Academic Benchmark (${sc.academicEvaluationCount} evals)`}
                      />
                    ) : (
                      <div className="flex items-center justify-between text-xs text-[color:var(--ink-soft)]">
                        <span>Academic Benchmark</span>
                        <span className="mono">No records</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-[color:var(--ink-soft)]">
                      <span className="inline-flex items-center gap-1">
                        <TrendingUp className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                        {formatInr(sc.totalRecordedRevenueInr)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <UserCheck className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                        {sc.uniqueStaffCount}/{sc.sanctionedStaffTarget}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ShieldAlert className="h-3.5 w-3.5 text-[color:var(--ember)]" />
                        {sc.openAlertsCount}
                      </span>
                    </div>
                    {canSwitchAll && (
                      <button
                        type="button"
                        onClick={() => setSelectedBranchId(active ? "all" : sc.branch.id)}
                        className="inline-flex items-center gap-1 font-semibold text-[color:var(--signal)] hover:underline"
                      >
                        <Building2 className="h-3.5 w-3.5" />
                        {active ? "Clear" : "Drill down"}
                      </button>
                    )}
                  </div>
                </SectionCard>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
