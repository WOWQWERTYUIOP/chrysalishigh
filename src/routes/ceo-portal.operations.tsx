import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bus,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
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

export const Route = createFileRoute("/ceo-portal/operations")({
  component: CeoOperationsPage,
});

function CeoOperationsPage() {
  const qc = useQueryClient();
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

  const taskMut = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: string;
      status: "pending" | "in_progress" | "approved" | "resolved";
    }) => updateExecutiveTaskStatus(id, status),
    onSuccess: () => {
      toast.success("Task status saved.");
      qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not update task status.");
    },
  });

  const ackMut = useMutation({
    mutationFn: (id: string) => acknowledgeOperationalAlert(id),
    onSuccess: () => {
      toast.success("Alert acknowledged.");
      qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "Could not acknowledge alert.");
    },
  });

  const branchMap = new Map((data?.branches ?? []).map((b) => [b.id, b]));
  const ops = data?.operations;
  const kpis = data?.kpis;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Governance, Safety & Oversight"
        title="Operations, Security Logs & Events"
        description={`Live executive tasks, alerts, campus events, security incidents, visitor desk logs, and manual bus gate checks (${data?.dateBounds.label ?? "All Recorded Dates"}).`}
      />

      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load operations summary."}
          onRetry={() => refetch()}
        />
      ) : isLoading || !data || !ops || !kpis ? (
        <LoadingRows rows={6} height={70} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              icon={AlertTriangle}
              label="Operational Alerts"
              value={`${kpis.openAlertsCount} open`}
              hint={`${kpis.criticalAlertsCount} critical · ${ops.alerts.length} in window`}
              tone={kpis.criticalAlertsCount > 0 ? "ember" : "muted"}
            />
            <StatCard
              icon={ClipboardCheck}
              label="Executive Tasks"
              value={`${kpis.pendingTasksCount} active`}
              hint={`${ops.tasks.length} total tasks in scope`}
              tone="signal"
            />
            <StatCard
              icon={ShieldAlert}
              label="Security & Visitors"
              value={`${ops.openSecurityIncidentsCount} open`}
              hint={`${ops.visitorsOnCampusCount} on campus · ${ops.visitorsCheckedOutCount} checked out`}
              tone={ops.openSecurityIncidentsCount > 0 ? "ember" : "muted"}
            />
            <StatCard
              icon={Bus}
              label="Manual Gate Bus Logs"
              value={`${ops.gateBusLogs.length} checks`}
              hint={`${ops.gateBusDelayedCount} delayed · ${ops.gateBusStudentsCount} students`}
              tone="muted"
            />
          </div>

          <SectionCard
            title="Operational Alerts & Exceptions"
            description="Branch risks and escalations filtered by branch and date window."
          >
            {ops.alerts.length === 0 ? (
              <EmptyState title="No alerts in this scope" icon={CheckCircle2} />
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {ops.alerts.map((a) => {
                  const br = branchMap.get(a.branch_id);
                  return (
                    <div key={a.id} className="rounded-[16px] border border-line bg-paper-2/50 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertTriangle
                            className={`h-4 w-4 ${a.severity === "critical" ? "text-destructive" : "text-[color:var(--ember)]"}`}
                          />
                          <span className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                            {br?.code ?? "ORG"} · {a.domain}
                          </span>
                        </div>
                        <StatusPill
                          status={
                            a.acknowledged
                              ? "approved"
                              : a.severity === "critical"
                                ? "declined"
                                : "pending"
                          }
                        >
                          {a.acknowledged ? "acknowledged" : a.severity}
                        </StatusPill>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold">{a.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed text-[color:var(--ink-soft)]">
                        {a.detail}
                      </p>
                      <div className="mt-3 flex items-center justify-between text-[11px] text-[color:var(--ink-soft)]">
                        <span className="mono">{a.detected_at.slice(0, 10)}</span>
                        {!a.acknowledged && (
                          <button
                            type="button"
                            disabled={ackMut.isPending}
                            onClick={() => ackMut.mutate(a.id)}
                            className="font-semibold text-[color:var(--signal)] hover:underline disabled:opacity-50"
                          >
                            Acknowledge
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Administrative & Executive Tasks"
              description="Sign off or move items forward."
            >
              {ops.tasks.length === 0 ? (
                <EmptyState title="No executive tasks in this scope" />
              ) : (
                <ul className="space-y-3">
                  {ops.tasks.map((t) => {
                    const br = t.branch_id ? branchMap.get(t.branch_id) : null;
                    return (
                      <li
                        key={t.id}
                        className="rounded-[14px] border border-line bg-paper-2/50 p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <ClipboardCheck className="h-4 w-4 text-[color:var(--signal)]" />
                              <span className="text-sm font-semibold">{t.title}</span>
                            </div>
                            <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
                              {br ? br.name.replace("Chrysalis High · ", "") : "Organisation-wide"}{" "}
                              · {t.category} · Owner: {t.owner}
                            </p>
                            <div className="mono mt-1 text-[11px] text-[color:var(--ink-soft)]">
                              Due: {t.due_date} · Priority: {t.priority}
                            </div>
                          </div>
                          <StatusPill
                            status={
                              t.status === "approved" || t.status === "resolved"
                                ? "approved"
                                : t.status === "in_progress"
                                  ? "info_requested"
                                  : "pending"
                            }
                          >
                            {t.status.replace(/_/g, " ")}
                          </StatusPill>
                        </div>

                        {(t.status === "pending" || t.status === "in_progress") && (
                          <div className="mt-3 flex gap-2">
                            {t.status === "pending" && (
                              <button
                                type="button"
                                disabled={taskMut.isPending}
                                onClick={() => taskMut.mutate({ id: t.id, status: "in_progress" })}
                                className="rounded-[10px] border border-line bg-paper px-2.5 py-1 text-xs font-medium hover:bg-paper-2 disabled:opacity-50"
                              >
                                Mark In Progress
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={taskMut.isPending}
                              onClick={() => taskMut.mutate({ id: t.id, status: "approved" })}
                              className="rounded-[10px] bg-[color:var(--signal)] px-2.5 py-1 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                            >
                              Approve / Resolve
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              title="Institutional & Academic Calendar Events"
              description="Unified schedule from institutional milestones and campus calendar."
              actions={
                <Link
                  to="/ceo-portal/calendar"
                  className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                >
                  View Calendar
                </Link>
              }
            >
              {ops.events.length === 0 ? (
                <EmptyState title="No events in this scope" icon={Calendar} />
              ) : (
                <ul className="space-y-3">
                  {ops.events.map((ev) => {
                    const br = ev.branchId ? branchMap.get(ev.branchId) : null;
                    return (
                      <li
                        key={ev.id}
                        className="flex items-start justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-4"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <Calendar className="h-4 w-4 text-[color:var(--signal)]" />
                            <span className="text-sm font-semibold">{ev.title}</span>
                          </div>
                          <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
                            {br ? br.name.replace("Chrysalis High · ", "") : "All Campuses"} ·{" "}
                            {ev.category} ({ev.source})
                          </p>
                          <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                            Lead: {ev.lead} · {ev.status}
                            {ev.location ? ` · ${ev.location}` : ""}
                          </p>
                        </div>
                        <span className="mono shrink-0 rounded-full border border-line bg-paper px-3 py-1 text-[11px] font-medium">
                          {ev.date}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Campus Security Incidents"
              description="Live incidents logged by campus security desks."
            >
              {ops.securityIncidents.length === 0 ? (
                <EmptyState title="No security incidents in this window" icon={CheckCircle2} />
              ) : (
                <ul className="space-y-3">
                  {ops.securityIncidents.map((inc) => {
                    const br = branchMap.get(inc.branch_id);
                    return (
                      <li
                        key={inc.id}
                        className="rounded-[14px] border border-line bg-paper-2/50 p-3.5 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-sm">{inc.title}</span>
                          <StatusPill status={inc.status === "resolved" ? "approved" : "declined"}>
                            {inc.status} · {inc.severity}
                          </StatusPill>
                        </div>
                        <div className="mt-1 text-[color:var(--ink-soft)]">
                          {br?.code ?? inc.branch_id} · {inc.location} · Reported by{" "}
                          {inc.reported_by}
                        </div>
                        <div className="mono mt-1 text-[11px] text-[color:var(--ink-soft)]">
                          {inc.created_at.slice(0, 10)}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              title="Gate Visitor Logs"
              description="Active and checked-out visitors recorded at campus reception."
            >
              {ops.visitorLogs.length === 0 ? (
                <EmptyState title="No visitor gate logs in this window" icon={UserCheck} />
              ) : (
                <ul className="space-y-3">
                  {ops.visitorLogs.map((v) => {
                    const br = branchMap.get(v.branch_id);
                    return (
                      <li
                        key={v.id}
                        className="flex items-start justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-3.5 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-sm">{v.visitor_name}</div>
                          <div className="mt-0.5 text-[color:var(--ink-soft)]">
                            {br?.code ?? v.branch_id} · {v.purpose} · Meeting {v.meeting_with}
                          </div>
                          <div className="mono mt-1 text-[11px] text-[color:var(--ink-soft)]">
                            {v.date} · Badge {v.badge_no} · In {v.check_in}
                            {v.check_out ? ` · Out ${v.check_out}` : ""}
                          </div>
                        </div>
                        <StatusPill status={v.status === "on_campus" ? "pending" : "approved"}>
                          {v.status.replace(/_/g, " ")}
                        </StatusPill>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>
          </div>

          <SectionCard
            title="Transport Executive Analytics"
            description={ops.transportNote}
            bodyClassName="p-5"
          >
            <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-[12px] border border-line bg-paper-2/50 p-3.5">
                <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Fleet Active
                </div>
                <div className="mono mt-1 text-xl font-semibold">
                  {ops.transportSummary.activeVehicles} / {ops.transportSummary.totalFleet}
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.transportSummary.underMaintenance} in maintenance
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2/50 p-3.5">
                <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Routes & Occupancy
                </div>
                <div className="mono mt-1 text-xl font-semibold">
                  {ops.transportSummary.activeRoutes}
                  {ops.transportSummary.routeOccupancyPct !== null
                    ? ` · ${ops.transportSummary.routeOccupancyPct}%`
                    : ""}
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.transportSummary.studentsUsingTransport} students allocated
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2/50 p-3.5">
                <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Trips & Crew
                </div>
                <div className="mono mt-1 text-xl font-semibold">
                  {ops.transportSummary.tripsCompleted} done
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.transportSummary.tripsDelayed} delayed ·{" "}
                  {ops.transportSummary.tripsCancelled} cancelled ·{" "}
                  {ops.transportSummary.crewAssignedCount} crew
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2/50 p-3.5">
                <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Fees & Compliance
                </div>
                <div className="mono mt-1 text-xl font-semibold">
                  ₹
                  {Math.round(ops.transportSummary.outstandingTransportFeesInr).toLocaleString(
                    "en-IN",
                  )}
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.transportSummary.expiredComplianceCount} expired ·{" "}
                  {ops.transportSummary.upcomingComplianceExpiriesCount} expiring
                </div>
              </div>
            </div>

            {ops.transportSummary.byBranch.length > 0 && (
              <TableWrap>
                <table className="w-full min-w-[740px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Campus</Th>
                      <Th>Fleet</Th>
                      <Th>Routes</Th>
                      <Th>Students / Seats</Th>
                      <Th>Crew</Th>
                      <Th>Trips (Done / Delay)</Th>
                      <Th>Expiries</Th>
                      <Th>Fee Dues</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {ops.transportSummary.byBranch.map((bm) => (
                      <tr key={bm.branchId}>
                        <Td className="text-xs font-semibold">{bm.branchName}</Td>
                        <Td className="mono text-xs">
                          {bm.activeVehicles}/{bm.totalFleet}
                        </Td>
                        <Td className="mono text-xs">{bm.activeRoutes}</Td>
                        <Td className="mono text-xs">
                          {bm.studentsAllocated}/{bm.totalSeatCapacity}
                          {bm.occupancyPct !== null ? ` (${bm.occupancyPct}%)` : ""}
                        </Td>
                        <Td className="mono text-xs">{bm.crewAssigned}</Td>
                        <Td className="mono text-xs">
                          {bm.tripsCompleted} / {bm.tripsDelayed}
                        </Td>
                        <Td className="mono text-xs">{bm.complianceAlerts}</Td>
                        <Td className="mono text-xs">
                          ₹{Math.round(bm.outstandingTransportFeesInr).toLocaleString("en-IN")}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>

          <SectionCard
            title="Admissions Executive Analytics"
            description="Live data-derived from enquiries, applications, assessments, offers, seat capacities, and Student Management conversions. Zero fabricated figures."
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-[12px] border border-line bg-paper-2 p-3">
                <div className="text-[11px] font-medium text-[color:var(--ink-soft)]">
                  Enquiries
                </div>
                <div className="mono mt-1 text-lg font-bold">
                  {ops.admissionsSummary.totalEnquiries}
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2 p-3">
                <div className="text-[11px] font-medium text-[color:var(--ink-soft)]">
                  Applications
                </div>
                <div className="mono mt-1 text-lg font-bold">
                  {ops.admissionsSummary.applicationsReceived}
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.admissionsSummary.applicationsUnderReview} in review
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2 p-3">
                <div className="text-[11px] font-medium text-[color:var(--ink-soft)]">Offers</div>
                <div className="mono mt-1 text-lg font-bold">
                  {ops.admissionsSummary.offersIssued}
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.admissionsSummary.offersAccepted} accepted
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2 p-3">
                <div className="text-[11px] font-medium text-[color:var(--ink-soft)]">
                  Confirmed
                </div>
                <div className="mono mt-1 text-lg font-bold">
                  {ops.admissionsSummary.confirmedAdmissions}
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.admissionsSummary.enrolledCount} enrolled
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2 p-3">
                <div className="text-[11px] font-medium text-[color:var(--ink-soft)]">
                  Conversion
                </div>
                <div className="mono mt-1 text-lg font-bold">
                  {ops.admissionsSummary.enrolmentConversionRatePct}%
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.admissionsSummary.assessmentsPending} assess. pending
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2 p-3">
                <div className="text-[11px] font-medium text-[color:var(--ink-soft)]">
                  Seats / Waitlist
                </div>
                <div className="mono mt-1 text-lg font-bold">
                  {ops.admissionsSummary.availableSeats}
                </div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {ops.admissionsSummary.waitlistedApplications} waitlisted
                </div>
              </div>
            </div>

            {ops.admissionsSummary.byCampus.length > 0 && (
              <div className="mt-4">
                <TableWrap>
                  <table className="w-full min-w-[600px] border-collapse text-sm">
                    <thead>
                      <tr>
                        <Th>Campus</Th>
                        <Th>Enquiries</Th>
                        <Th>Applications</Th>
                        <Th>Offers</Th>
                        <Th>Confirmed</Th>
                        <Th>Enrolled</Th>
                        <Th>Waitlisted</Th>
                        <Th>Avail. Seats</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {ops.admissionsSummary.byCampus.map((c) => (
                        <tr key={c.branchId} className="border-t border-line">
                          <Td className="font-medium">{c.branchName}</Td>
                          <Td className="mono text-xs">{c.enquiries}</Td>
                          <Td className="mono text-xs">{c.applications}</Td>
                          <Td className="mono text-xs">{c.offers}</Td>
                          <Td className="mono text-xs">{c.confirmed}</Td>
                          <Td className="mono text-xs font-semibold">{c.enrolled}</Td>
                          <Td className="mono text-xs">{c.waitlisted}</Td>
                          <Td className="mono text-xs">{c.availableSeats}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableWrap>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="School Bus Gate Check Register (Manual Logs)"
            description="Gate arrival and departure checks synced with daily Transport trips."
            bodyClassName="p-0 sm:p-0"
          >
            {ops.gateBusLogs.length === 0 ? (
              <div className="p-6">
                <EmptyState title="No gate bus checks recorded in this window" icon={Bus} />
              </div>
            ) : (
              <TableWrap>
                <table className="w-full min-w-[720px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Branch</Th>
                      <Th>Date</Th>
                      <Th>Route</Th>
                      <Th>Vehicle & Driver</Th>
                      <Th>Students</Th>
                      <Th>Arrival / Departure</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {ops.gateBusLogs.map((g) => {
                      const br = branchMap.get(g.branch_id);
                      return (
                        <tr key={g.id}>
                          <Td className="text-xs font-medium">
                            {br?.name.replace("Chrysalis High · ", "") ?? g.branch_id}
                          </Td>
                          <Td className="mono text-xs">{g.date}</Td>
                          <Td className="text-xs font-semibold">{g.route_code}</Td>
                          <Td className="text-xs">
                            {g.vehicle_no} · {g.driver_name}
                          </Td>
                          <Td className="mono text-xs">{g.students_count}</Td>
                          <Td className="mono text-xs">
                            {g.morning_arrival} / {g.evening_departure ?? "—"}
                          </Td>
                          <Td>
                            <StatusPill status={g.status === "delayed" ? "late" : "approved"}>
                              {g.status}
                            </StatusPill>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
