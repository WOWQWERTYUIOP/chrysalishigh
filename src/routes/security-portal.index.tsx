import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bus,
  Calendar,
  Check,
  LogOut,
  Plus,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import {
  checkOutVisitor,
  getSecurityDashboardData,
  logSecurityIncident,
  logVisitorEntry,
  resolveSecurityIncident,
  securityQk,
  updateBusGateStatus,
} from "@/lib/security-api";
import type { GateBusCheck, SecurityIncident } from "@/lib/storage/types";

export const Route = createFileRoute("/security-portal/")({
  component: SecurityOperationsPage,
});

function SecurityOperationsPage() {
  const qc = useQueryClient();
  const { user, profile } = useAuth();
  const { selectedBranchId } = useBranchScope();

  const [visitorOpen, setVisitorOpen] = useState(false);
  const [vName, setVName] = useState("");
  const [vPurpose, setVPurpose] = useState("");
  const [vMeeting, setVMeeting] = useState("");
  const [vPhone, setVPhone] = useState("");
  const [vBadge, setVBadge] = useState("");

  const [incOpen, setIncOpen] = useState(false);
  const [incTitle, setIncTitle] = useState("");
  const [incLocation, setIncLocation] = useState("");
  const [incSeverity, setIncSeverity] = useState<SecurityIncident["severity"]>("medium");
  const [incTransport, setIncTransport] = useState(false);
  const [incRouteCode, setIncRouteCode] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: securityQk.overview(user?.id, selectedBranchId),
    queryFn: () => getSecurityDashboardData({ userId: user?.id, branchId: selectedBranchId }),
  });

  const activeBranchId = data?.activeBranchId ?? selectedBranchId;

  const checkInMut = useMutation({
    mutationFn: () =>
      logVisitorEntry({
        branch_id: activeBranchId,
        visitor_name: vName,
        purpose: vPurpose,
        meeting_with: vMeeting,
        phone: vPhone,
        badge_no: vBadge,
      }),
    onSuccess: () => {
      toast.success("Visitor checked in and badge issued.");
      qc.invalidateQueries({ queryKey: ["security"] });
      setVisitorOpen(false);
      setVName("");
      setVPurpose("");
      setVMeeting("");
      setVPhone("");
      setVBadge("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const checkOutMut = useMutation({
    mutationFn: (id: string) => checkOutVisitor(id),
    onSuccess: () => {
      toast.success("Visitor checked out.");
      qc.invalidateQueries({ queryKey: ["security"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const busMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: GateBusCheck["status"] }) =>
      updateBusGateStatus(id, status),
    onSuccess: () => {
      toast.success("Bus gate status updated.");
      qc.invalidateQueries({ queryKey: ["security"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const incMut = useMutation({
    mutationFn: () =>
      logSecurityIncident({
        branch_id: activeBranchId,
        title: incTitle,
        location: incLocation,
        severity: incSeverity,
        reported_by: profile?.full_name ?? "Gate Officer",
        is_transport_related: incTransport,
        route_code: incTransport ? incRouteCode.trim() || null : null,
      }),
    onSuccess: () => {
      toast.success(
        incTransport ? "Security & linked transport incident recorded." : "Security log recorded.",
      );
      qc.invalidateQueries({ queryKey: ["security"] });
      qc.invalidateQueries({ queryKey: ["transport"] });
      setIncOpen(false);
      setIncTitle("");
      setIncLocation("");
      setIncTransport(false);
      setIncRouteCode("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const resolveMut = useMutation({
    mutationFn: (id: string) => resolveSecurityIncident(id),
    onSuccess: () => {
      toast.success("Incident marked resolved.");
      qc.invalidateQueries({ queryKey: ["security"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const onCampusVisitors = (data?.visitors ?? []).filter((v) => v.status === "on_campus").length;
  const openIncidents = (data?.incidents ?? []).filter((i) => i.status === "open").length;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Gate Security"
        title="Gate Operations & Visitor Log"
        description="Manage visitor entry badges, school bus arrival/departure checks, and security incidents."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/security-portal/calendar"
              className="inline-flex items-center gap-1.5 rounded-[12px] border border-line bg-paper px-3.5 py-2 text-xs font-semibold text-foreground transition hover:border-[color:var(--signal)]"
            >
              <Calendar className="h-4 w-4 text-[color:var(--signal)]" />
              Calendar
            </Link>
            <GhostButton onClick={() => setIncOpen((o) => !o)}>
              <AlertTriangle className="h-4 w-4" />
              Log Incident
            </GhostButton>
            <PrimaryButton onClick={() => setVisitorOpen((o) => !o)}>
              <Plus className="h-4 w-4" />
              Check In Visitor
            </PrimaryButton>
          </div>
        }
      />

      {visitorOpen && (
        <SectionCard className="mb-6" title="Check In Campus Visitor">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              checkInMut.mutate();
            }}
          >
            <Field label="Visitor Name" required>
              <TextInput required value={vName} onChange={(e) => setVName(e.target.value)} />
            </Field>
            <Field label="Purpose" required>
              <TextInput
                required
                value={vPurpose}
                onChange={(e) => setVPurpose(e.target.value)}
                placeholder="Parent Meeting / Delivery"
              />
            </Field>
            <Field label="Meeting With" required>
              <TextInput
                required
                value={vMeeting}
                onChange={(e) => setVMeeting(e.target.value)}
                placeholder="Admin Office / Principal"
              />
            </Field>
            <Field label="Phone" required>
              <TextInput
                required
                value={vPhone}
                onChange={(e) => setVPhone(e.target.value)}
                placeholder="+91 98..."
              />
            </Field>
            <Field label="Badge No (optional)">
              <TextInput
                value={vBadge}
                onChange={(e) => setVBadge(e.target.value)}
                placeholder="V-108"
              />
            </Field>
            <div className="flex items-end gap-2">
              <PrimaryButton type="submit" loading={checkInMut.isPending}>
                Issue Badge
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setVisitorOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {incOpen && (
        <SectionCard className="mb-6" title="Report Gate / Campus Security Incident">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              incMut.mutate();
            }}
          >
            <Field label="Incident Title" required>
              <TextInput
                required
                value={incTitle}
                onChange={(e) => setIncTitle(e.target.value)}
                placeholder="Brief description"
              />
            </Field>
            <Field label="Gate / Location" required>
              <TextInput
                required
                value={incLocation}
                onChange={(e) => setIncLocation(e.target.value)}
                placeholder="Main Gate / Bus Bay"
              />
            </Field>
            <Field label="Severity">
              <Select
                value={incSeverity}
                onChange={(e) => setIncSeverity(e.target.value as SecurityIncident["severity"])}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </Select>
            </Field>
            <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={incTransport}
                  onChange={(e) => setIncTransport(e.target.checked)}
                />
                Transport / bus related (mirrors to Transport Incident Log)
              </label>
              {incTransport && (
                <TextInput
                  value={incRouteCode}
                  onChange={(e) => setIncRouteCode(e.target.value)}
                  placeholder="Route code (e.g., R-12)"
                  className="max-w-[180px]"
                />
              )}
            </div>
            <div className="flex gap-2 sm:col-span-3">
              <PrimaryButton type="submit" loading={incMut.isPending}>
                Record Incident
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setIncOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {isLoading || !data ? (
        <LoadingRows rows={5} height={64} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              icon={UserCheck}
              label="Visitors On Campus"
              value={onCampusVisitors}
              hint={`${data.visitors.length} logged today`}
              tone="signal"
            />
            <StatCard
              icon={Bus}
              label="Buses Tracked"
              value={data.buses.length}
              hint="Gate arrival & departure checks"
              tone="muted"
            />
            <StatCard
              icon={ShieldAlert}
              label="Open Incidents"
              value={openIncidents}
              hint="Requires gate follow-up"
              tone={openIncidents > 0 ? "ember" : "muted"}
            />
          </div>

          <div id="visitors" className="scroll-mt-20">
            <SectionCard title="Visitor Gate Register" bodyClassName="p-0 sm:p-0">
              <TableWrap>
                <table className="w-full min-w-[700px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Badge</Th>
                      <Th>Visitor</Th>
                      <Th>Purpose & Host</Th>
                      <Th>In / Out</Th>
                      <Th>Status</Th>
                      <Th className="text-right">Action</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.visitors.map((v) => (
                      <tr key={v.id}>
                        <Td className="mono text-xs font-semibold">{v.badge_no}</Td>
                        <Td>
                          <div className="font-semibold">{v.visitor_name}</div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {v.phone}
                          </div>
                        </Td>
                        <Td>
                          <div className="text-xs font-medium">{v.purpose}</div>
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            With: {v.meeting_with}
                          </div>
                        </Td>
                        <Td className="mono text-xs">
                          {v.check_in} → {v.check_out ?? "Active"}
                        </Td>
                        <Td>
                          <StatusPill status={v.status === "on_campus" ? "pending" : "approved"}>
                            {v.status === "on_campus" ? "On Campus" : "Checked Out"}
                          </StatusPill>
                        </Td>
                        <Td className="text-right">
                          {v.status === "on_campus" && (
                            <GhostButton
                              type="button"
                              disabled={checkOutMut.isPending}
                              onClick={() => checkOutMut.mutate(v.id)}
                              className="px-2.5 py-1 text-xs"
                            >
                              <LogOut className="h-3.5 w-3.5" /> Check Out
                            </GhostButton>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div id="buses" className="scroll-mt-20">
              <SectionCard
                title="School Bus Gate Checks"
                description="Expected arrivals & departures synced with Transport trips (no student or employee PII displayed)."
              >
                <div className="space-y-3">
                  {data.buses.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-3.5"
                    >
                      <div>
                        <div className="text-sm font-semibold">
                          {b.route_code} · {b.students_count} pax
                        </div>
                        <div className="mono mt-0.5 text-xs text-[color:var(--ink-soft)]">
                          {b.vehicle_no} · Driver ID:{" "}
                          {b.driver_employee_id
                            ? b.driver_employee_id.slice(-6).toUpperCase()
                            : b.driver_name}{" "}
                          · In {b.morning_arrival}
                          {b.evening_departure ? ` · Out ${b.evening_departure}` : ""}
                        </div>
                      </div>
                      <Select
                        value={b.status}
                        disabled={busMut.isPending}
                        onChange={(e) =>
                          busMut.mutate({
                            id: b.id,
                            status: e.target.value as GateBusCheck["status"],
                          })
                        }
                        className="h-9 w-36 py-1 text-xs"
                      >
                        <option value="arrived">Arrived</option>
                        <option value="delayed">Delayed</option>
                        <option value="departed">Departed</option>
                      </Select>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>

            <div id="incidents" className="scroll-mt-20">
              <SectionCard title="Gate Incident & Watch Log">
                <div className="space-y-3">
                  {data.incidents.map((inc) => (
                    <div
                      key={inc.id}
                      className="rounded-[14px] border border-line bg-paper-2/50 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold">{inc.title}</div>
                          <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                            {inc.location} · Reported by {inc.reported_by}
                          </div>
                        </div>
                        <StatusPill
                          status={
                            inc.status === "resolved"
                              ? "approved"
                              : inc.severity === "high"
                                ? "declined"
                                : "pending"
                          }
                        >
                          {inc.status}
                        </StatusPill>
                      </div>
                      {inc.status === "open" && (
                        <button
                          type="button"
                          disabled={resolveMut.isPending}
                          onClick={() => resolveMut.mutate(inc.id)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[color:var(--signal)] hover:underline disabled:opacity-40"
                        >
                          <Check className="h-3.5 w-3.5" /> Mark Resolved
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
