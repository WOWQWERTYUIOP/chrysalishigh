import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getMyIdentity, qk } from "@/lib/school-api";
import { erpRepo } from "@/lib/storage/repository";
import { normalizeRouteCode } from "@/lib/transport-api";
import { evaluateGpsTrackingStatus, type GpsTrackingStatus } from "@/lib/transport-gps-adapter";
import type { PortalNotification, TransportTripStatus } from "@/lib/storage/types";

export interface LiveTransportView {
  authenticated: boolean;
  isSelfTransport: boolean;
  allocationStatus: "active" | "suspended" | "withdrawn" | "none";
  route: string;
  routeName: string | null;
  transportMode: string | null;
  busNumber: string;
  vehicleCode: string | null;
  driver: string;
  driverContact: string | null;
  pickupLocation: string;
  pickupTime: string;
  dropLocation: string;
  dropTime: string;
  attendant: string;
  attendantContact: string;
  gateStatus: "arrived" | "departed" | "delayed" | null;
  latestTripStatus: TransportTripStatus | null;
  latestTripDelayMinutes: number;
  latestTripNote: string | null;
  transportFeeStatus: "paid" | "partial" | "pending" | "no_rule";
  transportFeeBilledInr: number;
  transportFeePaidInr: number;
  transportFeeOutstandingInr: number;
  notices: PortalNotification[];
  gpsStatus: GpsTrackingStatus;
}

function emptyGpsStatus(): GpsTrackingStatus {
  return evaluateGpsTrackingStatus({
    vehicleId: "unassigned",
    gpsEnabled: false,
    gpsDeviceId: null,
    snapshot: null,
    config: { gps_provider_mode: "hardware_pending", gps_freshness_threshold_seconds: 120 },
    driverPhoneFallback: null,
  });
}

/**
 * Resolves transport details STRICTLY for the currently authenticated student user.
 * Never falls back to another student's record or hardcoded mock data.
 */
export function resolveLiveStudentTransport(overrideUserId?: string | null): LiveTransportView {
  const db = erpRepo.getDatabase();
  const userId =
    overrideUserId !== undefined ? overrideUserId : (erpRepo.getCurrentUser()?.id ?? null);

  if (!userId) {
    return {
      authenticated: false,
      isSelfTransport: true,
      allocationStatus: "none",
      route: "Sign in required",
      routeName: null,
      transportMode: null,
      busNumber: "—",
      vehicleCode: null,
      driver: "—",
      driverContact: null,
      pickupLocation: "—",
      pickupTime: "—",
      dropLocation: "—",
      dropTime: "—",
      attendant: "—",
      attendantContact: "—",
      gateStatus: null,
      latestTripStatus: null,
      latestTripDelayMinutes: 0,
      latestTripNote: null,
      transportFeeStatus: "no_rule",
      transportFeeBilledInr: 0,
      transportFeePaidInr: 0,
      transportFeeOutstandingInr: 0,
      notices: [],
      gpsStatus: emptyGpsStatus(),
    };
  }

  const profile = erpRepo.getProfile(userId);
  const student =
    db.tables.students.find(
      (s) => s.user_id === userId || (profile?.student_id && s.admission_no === profile.student_id),
    ) ?? null;

  if (!student) {
    return {
      authenticated: true,
      isSelfTransport: true,
      allocationStatus: "none",
      route: "Not Allocated",
      routeName: null,
      transportMode: null,
      busNumber: "Self Transport",
      vehicleCode: null,
      driver: "—",
      driverContact: null,
      pickupLocation: "Private drop-off",
      pickupTime: "—",
      dropLocation: "Private pickup",
      dropTime: "—",
      attendant: "—",
      attendantContact: "—",
      gateStatus: null,
      latestTripStatus: null,
      latestTripDelayMinutes: 0,
      latestTripNote: null,
      transportFeeStatus: "no_rule",
      transportFeeBilledInr: 0,
      transportFeePaidInr: 0,
      transportFeeOutstandingInr: 0,
      notices: [],
      gpsStatus: emptyGpsStatus(),
    };
  }

  const studentClass = db.tables.classes.find((c) => c.id === student.class_id);
  const branchId = student.campus_id ?? studentClass?.campus_id ?? null;

  // Prefer active/suspended TransportStudentAllocation record
  const allocation =
    (db.tables.transport_student_allocations ?? []).find(
      (a) => a.student_id === student.id && a.status !== "withdrawn",
    ) ?? null;

  const hasExplicitNone = !allocation && !student.transport_route?.trim();

  // Transport Fee Status from central Finance ledger (strictly own student)
  const trObs = (db.tables.student_fee_obligations ?? []).filter(
    (o) => o.student_id === student.id && o.source_type === "transport" && o.status === "active",
  );
  let billed = 0;
  let adjusted = 0;
  let paid = 0;
  for (const ob of trObs) {
    for (const inst of ob.installments) {
      billed += inst.amount_inr;
      adjusted += inst.concession_inr + inst.adjusted_inr;
      paid += inst.paid_inr;
    }
  }
  const outstanding = Math.max(0, Math.round((billed - adjusted - paid) * 100) / 100);
  const transportFeeStatus: LiveTransportView["transportFeeStatus"] =
    trObs.length === 0 ? "no_rule" : outstanding <= 0 ? "paid" : paid > 0 ? "partial" : "pending";

  const notices = (db.tables.notifications ?? [])
    .filter(
      (n) =>
        n.category === "transport" &&
        (!branchId || n.branch_id === null || n.branch_id === branchId) &&
        (n.user_id === userId || n.user_id === null),
    )
    .slice(0, 5);

  if (hasExplicitNone) {
    return {
      authenticated: true,
      isSelfTransport: true,
      allocationStatus: "none",
      route: "Self / None",
      routeName: null,
      transportMode: null,
      busNumber: "Self Transport",
      vehicleCode: null,
      driver: "—",
      driverContact: null,
      pickupLocation: "Private drop-off",
      pickupTime: "—",
      dropLocation: "Private pickup",
      dropTime: "—",
      attendant: "—",
      attendantContact: "—",
      gateStatus: null,
      latestTripStatus: null,
      latestTripDelayMinutes: 0,
      latestTripNote: null,
      transportFeeStatus,
      transportFeeBilledInr: Math.round(billed * 100) / 100,
      transportFeePaidInr: Math.round(paid * 100) / 100,
      transportFeeOutstandingInr: outstanding,
      notices,
      gpsStatus: emptyGpsStatus(),
    };
  }

  const rawRoute = allocation?.route_code ?? student.transport_route?.trim() ?? "";
  const normCode = normalizeRouteCode(rawRoute);

  const routeRec =
    (allocation
      ? (db.tables.transport_routes ?? []).find((r) => r.id === allocation.route_id)
      : undefined) ??
    (db.tables.transport_routes ?? []).find(
      (r) =>
        (!branchId || r.branch_id === branchId) && normalizeRouteCode(r.route_code) === normCode,
    ) ??
    null;

  const vehicle =
    (routeRec?.vehicle_id
      ? (db.tables.transport_vehicles ?? []).find((v) => v.id === routeRec.vehicle_id)
      : undefined) ?? null;

  const pickupStop = allocation?.pickup_stop_id
    ? (db.tables.transport_stops ?? []).find((s) => s.id === allocation.pickup_stop_id)
    : undefined;
  const dropStop = allocation?.drop_stop_id
    ? (db.tables.transport_stops ?? []).find((s) => s.id === allocation.drop_stop_id)
    : undefined;

  const activeCrew = routeRec
    ? (db.tables.transport_crew_assignments ?? []).filter(
        (c) => c.route_id === routeRec.id && c.active,
      )
    : [];
  const empMap = new Map((db.tables.hr_employees ?? []).map((e) => [e.id, e]));
  const driverCrew = activeCrew.find((c) => c.role === "Driver");
  const driverEmp = driverCrew ? empMap.get(driverCrew.employee_id) : undefined;
  const attCrew = activeCrew.find((c) => c.role === "Bus Attendant");
  const attEmp = attCrew ? empMap.get(attCrew.employee_id) : undefined;

  const latestTrip =
    (db.tables.transport_trips ?? [])
      .filter(
        (t) =>
          (!branchId || t.branch_id === branchId) &&
          ((routeRec && t.route_id === routeRec.id) ||
            normalizeRouteCode(t.route_code) === normCode),
      )
      .sort(
        (a, b) => b.date.localeCompare(a.date) || b.updated_at.localeCompare(a.updated_at),
      )[0] ?? null;

  const gateLog =
    (db.tables.gate_bus_logs ?? []).find(
      (b) =>
        (!branchId || b.branch_id === branchId) && normalizeRouteCode(b.route_code) === normCode,
    ) ?? null;

  const cfgList = db.tables.transport_configs ?? [];
  const cfg =
    (branchId ? cfgList.find((c) => c.branch_id === branchId) : undefined) ??
    cfgList.find((c) => c.branch_id === null) ??
    null;
  const latestSnap = vehicle
    ? ((db.tables.transport_gps_snapshots ?? [])
        .filter((s) => s.vehicle_id === vehicle.id)
        .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))[0] ?? null)
    : null;

  const gpsStatus = evaluateGpsTrackingStatus({
    vehicleId: vehicle?.id ?? "unassigned",
    gpsEnabled: vehicle?.gps_enabled ?? false,
    gpsDeviceId: vehicle?.gps_device_id ?? null,
    snapshot: latestSnap,
    config: cfg,
    driverPhoneFallback: driverEmp?.phone ?? null,
  });

  return {
    authenticated: true,
    isSelfTransport: false,
    allocationStatus: allocation?.status ?? "active",
    route: routeRec ? routeRec.route_code : rawRoute,
    routeName: routeRec?.route_name ?? null,
    transportMode: allocation?.transport_mode ?? student.transport_mode ?? "Both",
    busNumber: vehicle?.registration_no ?? gateLog?.vehicle_no ?? "Pending assignment",
    vehicleCode: vehicle?.vehicle_code ?? null,
    driver:
      driverEmp?.full_name ?? latestTrip?.driver_name ?? gateLog?.driver_name ?? "Not assigned",
    driverContact: driverEmp?.phone ?? null,
    pickupLocation:
      pickupStop?.stop_name ??
      (routeRec ? `${routeRec.route_name} (stop pending)` : "Not assigned"),
    pickupTime:
      pickupStop?.pickup_time ??
      latestTrip?.actual_arrival ??
      routeRec?.morning_start_time ??
      gateLog?.morning_arrival ??
      "—",
    dropLocation:
      dropStop?.stop_name ?? (routeRec ? `${routeRec.route_name} (stop pending)` : "Not assigned"),
    dropTime:
      dropStop?.drop_time ??
      routeRec?.afternoon_departure_time ??
      gateLog?.evening_departure ??
      "—",
    attendant: attEmp?.full_name ?? latestTrip?.attendant_name ?? "Not assigned",
    attendantContact: attEmp?.phone ?? "—",
    gateStatus: gateLog?.status ?? null,
    latestTripStatus: latestTrip?.status ?? null,
    latestTripDelayMinutes: latestTrip?.delay_minutes ?? 0,
    latestTripNote: latestTrip?.cancellation_or_delay_reason ?? null,
    transportFeeStatus,
    transportFeeBilledInr: Math.round(billed * 100) / 100,
    transportFeePaidInr: Math.round(paid * 100) / 100,
    transportFeeOutstandingInr: outstanding,
    notices,
    gpsStatus,
  };
}

export function useLiveStudentTransport(): LiveTransportView {
  const qc = useQueryClient();
  const [, setVersion] = useState(0);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      setVersion((v) => v + 1);
      void qc.invalidateQueries({ queryKey: qk.mine });
    });
  }, [qc]);

  useQuery({
    queryKey: qk.mine,
    queryFn: getMyIdentity,
  });

  return resolveLiveStudentTransport();
}
