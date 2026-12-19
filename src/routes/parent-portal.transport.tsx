import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Bus, MapPin, Phone, ShieldAlert, UserCheck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  Field,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import {
  getParentChildTransportSnapshot,
  parentQk,
  submitParentRouteChangeRequest,
} from "@/lib/parent-api";
import type { TransportServiceMode } from "@/lib/storage/types";
import { useParentPortal } from "@/routes/parent-portal";

export const Route = createFileRoute("/parent-portal/transport")({
  component: ParentTransportPage,
});

function ParentTransportPage() {
  const { user, roles } = useAuth();
  const qc = useQueryClient();
  const { activeChild } = useParentPortal();

  const canViewTransport = Boolean(activeChild?.link.permissions.view_transport);

  const trQ = useQuery({
    queryKey: parentQk.transport(user?.id, activeChild?.student.id),
    enabled: Boolean(user?.id && activeChild?.student.id && canViewTransport),
    queryFn: () =>
      getParentChildTransportSnapshot(activeChild!.student.id, { userId: user?.id, roles }),
  });

  const data = trQ.data;
  const routes = useMemo(() => data?.availableBranchRoutes ?? [], [data?.availableBranchRoutes]);

  const [requestedRouteId, setRequestedRouteId] = useState("");
  const [requestedPickupStopId, setRequestedPickupStopId] = useState("");
  const [requestedDropStopId, setRequestedDropStopId] = useState("");
  const [requestedMode, setRequestedMode] = useState<TransportServiceMode>("Both");
  const [effectiveDate, setEffectiveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedRoute = useMemo(
    () => routes.find((r) => r.id === (requestedRouteId || routes[0]?.id)) ?? null,
    [routes, requestedRouteId],
  );

  async function handleRouteChangeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChild || !selectedRoute || submitting) return;
    setSubmitting(true);
    try {
      const created = submitParentRouteChangeRequest(
        {
          studentId: activeChild.student.id,
          requestedRouteId: selectedRoute.id,
          requestedPickupStopId: requestedPickupStopId || null,
          requestedDropStopId: requestedDropStopId || null,
          requestedMode,
          effectiveDate,
          reason,
        },
        { userId: user?.id, roles },
      );
      toast.success(`Route change request ${created.id} submitted to the transport desk.`);
      setReason("");
      await qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="School Transport & Bus Details"
        title={
          activeChild
            ? `Transport & Stops · ${activeChild.student.full_name}`
            : "School Bus & Transport"
        }
        description="Assigned bus route, pickup and drop stops, vehicle compliance status, HRMS-linked driver and attendant contact, recent trip logs, and route-change requests."
      />

      {!activeChild ? (
        <EmptyState
          icon={Bus}
          title="No active child selected"
          description="Select a child above to inspect their transport allocation and stops."
        />
      ) : !canViewTransport ? (
        <EmptyState
          icon={ShieldAlert}
          title="Transport access restricted"
          description="Your current guardian relationship permissions restrict transport details for this student."
        />
      ) : trQ.isLoading ? (
        <LoadingRows rows={4} height={80} />
      ) : trQ.isError ? (
        <ErrorState
          message={trQ.error instanceof Error ? trQ.error.message : undefined}
          onRetry={() => void trQ.refetch()}
        />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
            <StatCard
              label="Assigned Route"
              value={data.route ? data.route.route_code : "Not Assigned"}
              hint={data.route ? data.route.route_name : "No active bus allocation"}
              icon={Bus}
            />
            <StatCard
              label="Service Mode"
              value={data.allocation?.transport_mode ?? "—"}
              hint={
                data.allocation ? `Status: ${data.allocation.status}` : "Private / Self-Commute"
              }
            />
            <StatCard
              label="Pickup Stop"
              value={data.pickupStop?.stop_name ?? "—"}
              hint={
                data.pickupStop?.pickup_time ? `Scheduled ${data.pickupStop.pickup_time}` : "N/A"
              }
              icon={MapPin}
            />
            <StatCard
              label="Drop Stop"
              value={data.dropStop?.stop_name ?? "—"}
              hint={data.dropStop?.drop_time ? `Scheduled ${data.dropStop.drop_time}` : "N/A"}
            />
          </div>

          {data.openIncidents.length > 0 && (
            <div className="space-y-2 rounded-[16px] border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Active Route Advisories ({data.openIncidents.length})
              </div>
              {data.openIncidents.map((inc) => (
                <div key={inc.id}>
                  <span className="font-semibold">{inc.title}</span> ({inc.date}) —{" "}
                  {inc.description}
                </div>
              ))}
            </div>
          )}

          {/* Vehicle & HRMS Crew */}
          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <SectionCard
              title="Vehicle & Compliance"
              description="Assigned bus vehicle and statutory safety expiry status."
            >
              {!data.vehicle ? (
                <EmptyState
                  icon={Bus}
                  title="No bus vehicle assigned"
                  description="If your child uses school transport, submit a route allocation request below."
                />
              ) : (
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-[color:var(--ink-soft)]">Registration No.</dt>
                    <dd className="mono mt-0.5 font-semibold">{data.vehicle.registration_no}</dd>
                  </div>
                  <div>
                    <dt className="text-[color:var(--ink-soft)]">Vehicle Type &amp; Model</dt>
                    <dd className="mt-0.5 font-medium">
                      {data.vehicle.vehicle_type} · {data.vehicle.make_model}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[color:var(--ink-soft)]">Operational Status</dt>
                    <dd className="mt-0.5">
                      <StatusPill
                        status={
                          data.vehicle.operational_status === "active" ? "approved" : "pending"
                        }
                      >
                        {data.vehicle.operational_status.replace(/_/g, " ")}
                      </StatusPill>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[color:var(--ink-soft)]">Capacity</dt>
                    <dd className="mono mt-0.5 font-medium">
                      {data.vehicle.seating_capacity} seats
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[color:var(--ink-soft)]">Fitness Valid Till</dt>
                    <dd className="mono mt-0.5">{data.vehicle.fitness_expiry ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[color:var(--ink-soft)]">Insurance / PUC Till</dt>
                    <dd className="mono mt-0.5">
                      {data.vehicle.insurance_expiry ?? "—"} / {data.vehicle.puc_expiry ?? "—"}
                    </dd>
                  </div>
                </dl>
              )}
            </SectionCard>

            <SectionCard
              title="Assigned Crew (HRMS Verified)"
              description="Verified driver and bus attendant assigned to this route."
            >
              {data.crew.length === 0 ? (
                <EmptyState
                  icon={UserCheck}
                  title="No active crew listed"
                  description="Driver and attendant details appear once a route is assigned."
                />
              ) : (
                <div className="space-y-3">
                  {data.crew.map((member, idx) => (
                    <div
                      key={`${member.employeeName}-${idx}`}
                      className="flex items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-foreground">{member.employeeName}</div>
                        <div className="text-[color:var(--ink-soft)]">
                          {member.role} · {member.shift} shift
                        </div>
                      </div>
                      {member.phone && (
                        <div className="mono inline-flex items-center gap-1.5 font-medium text-foreground">
                          <Phone className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                          {member.phone}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>

          {/* Route Stops & Recent Trips */}
          {data.routeStops.length > 0 && (
            <SectionCard
              title={`Route Stops · ${data.route?.route_code ?? ""}`}
              description="Ordered pickup and drop timings along your child's assigned bus route."
              bodyClassName="p-0 sm:p-0"
            >
              <TableWrap>
                <thead>
                  <tr>
                    <Th>#</Th>
                    <Th>Stop Name</Th>
                    <Th>Landmark</Th>
                    <Th>Pickup Time</Th>
                    <Th>Drop Time</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.routeStops.map((st) => {
                    const isChildStop =
                      st.id === data.pickupStop?.id || st.id === data.dropStop?.id;
                    return (
                      <tr
                        key={st.id}
                        className={isChildStop ? "bg-[color:var(--signal-soft)]/50" : ""}
                      >
                        <Td className="mono text-xs">{st.sequence_order}</Td>
                        <Td className="font-medium">
                          {st.stop_name}
                          {isChildStop && (
                            <span className="ml-2 text-[11px] font-semibold text-[color:var(--signal)]">
                              Assigned Stop
                            </span>
                          )}
                        </Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {st.landmark ?? st.stop_address ?? "—"}
                        </Td>
                        <Td className="mono text-xs tabular-nums">{st.pickup_time ?? "—"}</Td>
                        <Td className="mono text-xs tabular-nums">{st.drop_time ?? "—"}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            </SectionCard>
          )}

          {data.recentTrips.length > 0 && (
            <SectionCard
              title="Recent Trip Logs"
              description="Latest scheduled and completed trip logs for your child's route."
              bodyClassName="p-0 sm:p-0"
            >
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Date</Th>
                    <Th>Direction</Th>
                    <Th>Scheduled</Th>
                    <Th>Actual</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentTrips.map((tr) => (
                    <tr key={tr.id}>
                      <Td className="mono text-xs tabular-nums">{tr.date}</Td>
                      <Td className="capitalize text-xs">{tr.direction}</Td>
                      <Td className="mono text-xs tabular-nums">
                        {tr.scheduled_departure ?? "—"} → {tr.scheduled_arrival ?? "—"}
                      </Td>
                      <Td className="mono text-xs tabular-nums">
                        {tr.actual_departure ?? "—"} → {tr.actual_arrival ?? "—"}
                      </Td>
                      <Td>
                        <StatusPill
                          status={
                            tr.status === "arrived" || tr.status === "completed"
                              ? "approved"
                              : tr.status === "delayed" || tr.status === "breakdown"
                                ? "declined"
                                : "pending"
                          }
                        >
                          {tr.status.replace(/_/g, " ")}
                          {tr.delay_minutes > 0 ? ` (+${tr.delay_minutes}m)` : ""}
                        </StatusPill>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </SectionCard>
          )}

          {/* Request Route or Stop Change */}
          <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr] [&>*]:min-w-0">
            <SectionCard
              title="Request Route / Stop Change"
              description="Submit a route, stop, or service-mode change request directly to the campus Transport Desk."
            >
              {routes.length === 0 ? (
                <EmptyState
                  icon={Bus}
                  title="No active campus routes"
                  description="No active transport routes are configured for this student's campus yet."
                />
              ) : (
                <form onSubmit={handleRouteChangeSubmit} className="space-y-4">
                  <Field label="Requested Route" required>
                    <Select
                      value={selectedRoute?.id ?? ""}
                      onChange={(e) => {
                        setRequestedRouteId(e.target.value);
                        setRequestedPickupStopId("");
                        setRequestedDropStopId("");
                      }}
                    >
                      {routes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.route_code} · {r.route_name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Pickup Stop">
                      <Select
                        value={requestedPickupStopId}
                        onChange={(e) => setRequestedPickupStopId(e.target.value)}
                      >
                        <option value="">Any / First Available</option>
                        {(selectedRoute?.stops ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.stop_name} ({s.pickup_time ?? "—"})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Drop Stop">
                      <Select
                        value={requestedDropStopId}
                        onChange={(e) => setRequestedDropStopId(e.target.value)}
                      >
                        <option value="">Any / Same as Pickup</option>
                        {(selectedRoute?.stops ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.stop_name} ({s.drop_time ?? "—"})
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Transport Mode" required>
                      <Select
                        value={requestedMode}
                        onChange={(e) => setRequestedMode(e.target.value as TransportServiceMode)}
                      >
                        <option value="Both">Both Pickup &amp; Drop</option>
                        <option value="Pickup Only">Pickup Only</option>
                        <option value="Drop Only">Drop Only</option>
                      </Select>
                    </Field>
                    <Field label="Effective Date" required>
                      <TextInput
                        type="date"
                        value={effectiveDate}
                        onChange={(e) => setEffectiveDate(e.target.value)}
                        required
                      />
                    </Field>
                  </div>
                  <Field label="Reason for Change" required>
                    <TextArea
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Address update, caregiver change, or schedule request..."
                      required
                    />
                  </Field>
                  <PrimaryButton type="submit" loading={submitting} className="min-h-[44px] w-full">
                    Submit Route Change Request
                  </PrimaryButton>
                </form>
              )}
            </SectionCard>

            <SectionCard
              title={`Route Change Requests (${data.routeChangeRequests.length})`}
              description="Track submitted route or stop modification requests."
            >
              {data.routeChangeRequests.length === 0 ? (
                <EmptyState
                  icon={MapPin}
                  title="No route change requests"
                  description="Submitted requests to modify pickup/drop stops appear here."
                />
              ) : (
                <div className="space-y-3">
                  {data.routeChangeRequests.map((req) => (
                    <div
                      key={req.id}
                      className="space-y-1.5 rounded-[14px] border border-line bg-paper-2/50 p-4 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-foreground">
                            {req.requested_mode} · Effective {req.effective_date}
                          </div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {req.id} · Requested by {req.requested_by}
                          </div>
                        </div>
                        <StatusPill
                          status={
                            req.status === "approved"
                              ? "approved"
                              : req.status === "rejected" || req.status === "cancelled"
                                ? "declined"
                                : "pending"
                          }
                        >
                          {req.status}
                        </StatusPill>
                      </div>
                      <p className="text-[color:var(--ink-soft)]">{req.reason}</p>
                      {req.review_note && (
                        <p className="rounded-[8px] border border-line bg-paper px-2.5 py-1.5 text-[11px]">
                          <strong>Transport Desk:</strong> {req.review_note}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </>
      ) : null}
    </div>
  );
}
