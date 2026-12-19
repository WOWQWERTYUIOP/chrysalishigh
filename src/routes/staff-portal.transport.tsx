import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bus,
  CheckCircle2,
  ClipboardList,
  Download,
  FileWarning,
  MapPin,
  Plus,
  Route as RouteIcon,
  Satellite,
  Settings2,
  ShieldAlert,
  UserCheck,
  Users,
  Wallet,
  Wrench,
} from "lucide-react";
import { guardStaffRoute } from "@/lib/route-guards";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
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
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import {
  allocateStudentTransport,
  assignCrewMember,
  buildTransportReportCsv,
  createDailyTrip,
  createRouteChangeRequest,
  endCrewAssignment,
  getTransportDashboardBundle,
  listStops,
  logTransportIncident,
  reorderRouteStops,
  resumeStudentAllocation,
  reviewRouteChangeRequest,
  saveMaintenanceLog,
  saveRoute,
  saveStop,
  saveTransportConfig,
  saveTransportFeeRuleFromTransport,
  saveVehicle,
  suspendStudentAllocation,
  TRANSPORT_REPORT_CATALOG,
  transportQk,
  triggerCsvDownload,
  updateTransportIncidentStatus,
  updateTripStatus,
  withdrawStudentAllocation,
  type TransportReportKey,
} from "@/lib/transport-api";
import type {
  TransportConfig,
  TransportCrewAssignment,
  TransportDirection,
  TransportFeeRule,
  TransportIncident,
  TransportMaintenanceLog,
  TransportServiceMode,
  TransportTripStatus,
  TransportVehicle,
  TransportVehicleStatus,
} from "@/lib/storage/types";

export const Route = createFileRoute("/staff-portal/transport")({
  beforeLoad: guardStaffRoute([
    "transport_view",
    "transport_manage_fleet",
    "transport_manage_routes",
    "transport_manage_allocations",
    "transport_manage_trips",
  ]),
  component: TransportManagementPage,
});

type TransportTab =
  | "overview"
  | "fleet"
  | "routes"
  | "crew"
  | "allocations"
  | "trips"
  | "compliance"
  | "fees"
  | "settings";

const TABS: Array<{ key: TransportTab; label: string; icon: typeof Bus }> = [
  { key: "overview", label: "Overview", icon: Bus },
  { key: "fleet", label: "Fleet & Maintenance", icon: Wrench },
  { key: "routes", label: "Routes & Stops", icon: RouteIcon },
  { key: "crew", label: "Drivers & Crew", icon: UserCheck },
  { key: "allocations", label: "Allocations", icon: Users },
  { key: "trips", label: "Trips & GPS", icon: Satellite },
  { key: "compliance", label: "Compliance & Incidents", icon: ShieldAlert },
  { key: "fees", label: "Fees & Reports", icon: Wallet },
  { key: "settings", label: "Settings", icon: Settings2 },
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatInr(n: number) {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function TransportManagementPage() {
  const qc = useQueryClient();
  const { user, roles } = useAuth();
  const { selectedBranchId, branches } = useBranchScope();
  const [tab, setTab] = useState<TransportTab>("overview");
  const [search, setSearch] = useState("");
  const actor = useMemo(() => ({ userId: user?.id, roles }), [user?.id, roles]);

  const canFleet = hasRolePermission(roles, "transport_manage_fleet");
  const canRoutes = hasRolePermission(roles, "transport_manage_routes");
  const canAlloc = hasRolePermission(roles, "transport_manage_allocations");
  const canTrips = hasRolePermission(roles, "transport_manage_trips");
  const canIncidents = hasRolePermission(roles, "transport_manage_incidents");
  const canFees =
    hasRolePermission(roles, "transport_manage_fees") || hasRolePermission(roles, "manage_fees");
  const canConfig = hasRolePermission(roles, "transport_configure_policies");
  const canReports = hasRolePermission(roles, "transport_view_reports");

  const activeBranchId =
    selectedBranchId && selectedBranchId !== "all" ? selectedBranchId : (branches[0]?.id ?? "");

  const { data, isLoading, error } = useQuery({
    queryKey: transportQk.overview(user?.id, selectedBranchId),
    queryFn: () => getTransportDashboardBundle({ branchId: selectedBranchId, actor }),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["transport"] });
    void qc.invalidateQueries({ queryKey: ["ceo"] });
    void qc.invalidateQueries({ queryKey: ["security"] });
  };

  /* ---- Fleet state ---- */
  const [vehFormOpen, setVehFormOpen] = useState(false);
  const [vehCode, setVehCode] = useState("");
  const [vehReg, setVehReg] = useState("");
  const [vehType, setVehType] = useState<TransportVehicle["vehicle_type"]>("School Bus");
  const [vehModel, setVehModel] = useState("");
  const [vehCap, setVehCap] = useState("40");
  const [vehFuel, setVehFuel] = useState<TransportVehicle["fuel_type"]>("Diesel");
  const [vehStatus, setVehStatus] = useState<TransportVehicleStatus>("active");
  const [vehInsExp, setVehInsExp] = useState("");
  const [vehFitExp, setVehFitExp] = useState("");
  const [vehPucExp, setVehPucExp] = useState("");
  const [vehPermitExp, setVehPermitExp] = useState("");

  const [mntVehicleId, setMntVehicleId] = useState("");
  const [mntType, setMntType] = useState<TransportMaintenanceLog["log_type"]>("servicing");
  const [mntDate, setMntDate] = useState(todayIso());
  const [mntSummary, setMntSummary] = useState("");
  const [mntVendor, setMntVendor] = useState("");
  const [mntCost, setMntCost] = useState("0");
  const [mntFuelLitres, setMntFuelLitres] = useState("");
  const [mntStatus, setMntStatus] = useState<TransportMaintenanceLog["status"]>("completed");

  /* ---- Route & Stop state ---- */
  const [rtCode, setRtCode] = useState("");
  const [rtName, setRtName] = useState("");
  const [rtDir, setRtDir] = useState<TransportDirection | "both">("both");
  const [rtVehId, setRtVehId] = useState("");
  const [rtAmStart, setRtAmStart] = useState("06:55");
  const [rtAmArr, setRtAmArr] = useState("07:45");
  const [rtPmDep, setRtPmDep] = useState("15:15");
  const [rtPmEnd, setRtPmEnd] = useState("16:15");
  const [selectedRouteId, setSelectedRouteId] = useState<string>("");
  const [stopName, setStopName] = useState("");
  const [stopAddress, setStopAddress] = useState("");
  const [stopPickup, setStopPickup] = useState("07:10");
  const [stopDrop, setStopDrop] = useState("15:50");

  /* ---- Crew state ---- */
  const [crewEmpId, setCrewEmpId] = useState("");
  const [crewRouteId, setCrewRouteId] = useState("");
  const [crewRole, setCrewRole] = useState<TransportCrewAssignment["role"]>("Driver");
  const [crewShift, setCrewShift] = useState<TransportCrewAssignment["shift"]>("both");
  const [crewLicNo, setCrewLicNo] = useState("");
  const [crewLicExp, setCrewLicExp] = useState("");

  /* ---- Allocation state ---- */
  const [allocStudentId, setAllocStudentId] = useState("");
  const [allocRouteId, setAllocRouteId] = useState("");
  const [allocMode, setAllocMode] = useState<TransportServiceMode>("Both");
  const [allocPickupId, setAllocPickupId] = useState("");
  const [allocDropId, setAllocDropId] = useState("");
  const [reqReason, setReqReason] = useState("");

  /* ---- Trip state ---- */
  const [tripDate, setTripDate] = useState(todayIso());
  const [tripDir, setTripDir] = useState<TransportDirection>("morning");
  const [tripRouteId, setTripRouteId] = useState("");
  const [tripStatusFilter, setTripStatusFilter] = useState<string>("all");

  /* ---- Incident state ---- */
  const [incTitle, setIncTitle] = useState("");
  const [incDesc, setIncDesc] = useState("");
  const [incType, setIncType] = useState<TransportIncident["incident_type"]>("delay");
  const [incSeverity, setIncSeverity] = useState<TransportIncident["severity"]>("medium");
  const [incRouteId, setIncRouteId] = useState("");
  const [incLocation, setIncLocation] = useState("");

  /* ---- Fee rule state ---- */
  const [feeRouteName, setFeeRouteName] = useState("");
  const [feeMode, setFeeMode] = useState<TransportFeeRule["transport_mode"]>("All Modes");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeFreq, setFeeFreq] = useState<TransportFeeRule["frequency"]>("Term");
  const [feeDue, setFeeDue] = useState(todayIso());
  const [feeApproved, setFeeApproved] = useState(false);

  /* ---- Config state ---- */
  const [cfgAlertDays, setCfgAlertDays] = useState<string>("30");
  const [cfgHardCap, setCfgHardCap] = useState<boolean>(true);
  const [cfgAutoFee, setCfgAutoFee] = useState<boolean>(true);
  const [cfgAutoWithdraw, setCfgAutoWithdraw] = useState<boolean>(true);
  const [cfgGpsMode, setCfgGpsMode] =
    useState<TransportConfig["gps_provider_mode"]>("hardware_pending");
  const [cfgNotifMode, setCfgNotifMode] =
    useState<TransportConfig["notification_delivery_mode"]>("in_app_local");

  useEffect(() => {
    const cfg = data?.config;
    if (!cfg) return;
    setCfgAlertDays(String(cfg.compliance_alert_days));
    setCfgHardCap(cfg.enforce_capacity_hard_limit);
    setCfgAutoFee(cfg.auto_sync_student_fee_obligations);
    setCfgAutoWithdraw(cfg.auto_deactivate_on_withdrawal);
    setCfgGpsMode(cfg.gps_provider_mode);
    setCfgNotifMode(cfg.notification_delivery_mode);
  }, [data?.config]);

  const studentsInScope = useMemo(() => {
    if (!data) return [];
    const db = erpRepo.getDatabase();
    return (db.tables.students ?? [])
      .filter((s) => {
        if (s.status === "withdrawn" || s.status === "alumni") return false;
        const bId = s.campus_id ?? db.tables.classes.find((c) => c.id === s.class_id)?.campus_id;
        return selectedBranchId === "all" || !selectedBranchId || bId === selectedBranchId;
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name));
  }, [selectedBranchId, data]);

  const effectiveSelectedRouteId = selectedRouteId || data?.routes[0]?.route.id || "";
  const selectedRouteStops = useMemo(() => {
    if (!effectiveSelectedRouteId || !data) return [];
    try {
      return listStops(effectiveSelectedRouteId, actor);
    } catch {
      return [];
    }
  }, [effectiveSelectedRouteId, actor, data]);

  const allocRouteStops = useMemo(() => {
    if (!allocRouteId || !data) return [];
    try {
      return listStops(allocRouteId, actor);
    } catch {
      return [];
    }
  }, [allocRouteId, actor, data]);

  const addVehMut = useMutation({
    mutationFn: async () =>
      saveVehicle(
        {
          vehicle_code: vehCode,
          registration_no: vehReg,
          vehicle_type: vehType,
          make_model: vehModel || `${vehType}`,
          year_of_manufacture: new Date().getFullYear(),
          fuel_type: vehFuel,
          seating_capacity: Number(vehCap) || 32,
          campus_id: activeBranchId,
          operational_status: vehStatus,
          ownership_type: "Owned",
          odometer_km: null,
          insurance_provider: null,
          insurance_policy_no: null,
          insurance_expiry: vehInsExp || null,
          fitness_cert_no: null,
          fitness_expiry: vehFitExp || null,
          puc_cert_no: null,
          puc_expiry: vehPucExp || null,
          permit_no: null,
          permit_expiry: vehPermitExp || null,
          registration_doc_ref: null,
          registration_expiry: null,
          next_service_due_date: null,
          gps_device_id: null,
          gps_enabled: false,
          notes: null,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("Vehicle saved to fleet registry.");
      setVehFormOpen(false);
      setVehCode("");
      setVehReg("");
      setVehModel("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addMntMut = useMutation({
    mutationFn: async () => {
      const targetVeh = data?.vehicles.find((v) => v.id === mntVehicleId);
      if (!targetVeh) throw new Error("Select a vehicle first.");
      return saveMaintenanceLog(
        {
          vehicle_id: targetVeh.id,
          branch_id: targetVeh.campus_id,
          log_type: mntType,
          service_date: mntDate,
          summary: mntSummary,
          vendor_name: mntVendor.trim() || null,
          odometer_km: null,
          fuel_litres: mntFuelLitres ? Number(mntFuelLitres) : null,
          cost_inr: Number(mntCost) || 0,
          next_due_date: null,
          status: mntStatus,
          document_ref: null,
        },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("Maintenance / fuel record saved.");
      setMntSummary("");
      setMntVendor("");
      setMntCost("0");
      setMntFuelLitres("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addRouteMut = useMutation({
    mutationFn: async () =>
      saveRoute(
        {
          branch_id: activeBranchId,
          route_code: rtCode,
          route_name: rtName,
          direction: rtDir,
          vehicle_id: rtVehId || null,
          capacity_override: null,
          effective_from: todayIso(),
          effective_to: null,
          morning_start_time: rtAmStart || null,
          morning_arrival_time: rtAmArr || null,
          afternoon_departure_time: rtPmDep || null,
          afternoon_end_time: rtPmEnd || null,
          estimated_distance_km: null,
          active: true,
          change_note: null,
        },
        actor,
      ),
    onSuccess: (rt) => {
      toast.success(`Route ${rt.route_code} saved.`);
      setRtCode("");
      setRtName("");
      setSelectedRouteId(rt.id);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addStopMut = useMutation({
    mutationFn: async () => {
      const rt = data?.routes.find((r) => r.route.id === effectiveSelectedRouteId)?.route;
      if (!rt) throw new Error("Select a route first.");
      return saveStop(
        {
          route_id: rt.id,
          branch_id: rt.branch_id,
          stop_name: stopName,
          stop_address: stopAddress.trim() || null,
          landmark: null,
          sequence_order: selectedRouteStops.length + 1,
          pickup_time: stopPickup || null,
          drop_time: stopDrop || null,
          latitude: null,
          longitude: null,
          active: true,
        },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("Stop added to route.");
      setStopName("");
      setStopAddress("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const assignCrewMut = useMutation({
    mutationFn: async () => {
      const rt = data?.routes.find((r) => r.route.id === crewRouteId)?.route;
      if (!rt) throw new Error("Select a route.");
      return assignCrewMember(
        {
          branch_id: rt.branch_id,
          employee_id: crewEmpId,
          route_id: rt.id,
          role: crewRole,
          shift: crewShift,
          effective_from: todayIso(),
          licence_number: crewLicNo.trim() || undefined,
          licence_expiry: crewLicExp || undefined,
        },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("HRMS employee assigned to route.");
      setCrewLicNo("");
      setCrewLicExp("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const allocMut = useMutation({
    mutationFn: async () =>
      allocateStudentTransport(
        {
          student_id: allocStudentId,
          route_id: allocRouteId,
          transport_mode: allocMode,
          pickup_stop_id: allocPickupId || null,
          drop_stop_id: allocDropId || null,
        },
        actor,
      ),
    onSuccess: (res) => {
      toast.success(
        `Student allocated to ${res.allocation.route_code}${res.feeSync?.action === "assigned" ? " & Finance fee synced." : "."}`,
      );
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const routeReqMut = useMutation({
    mutationFn: async () => {
      const rt = data?.routes.find((r) => r.route.id === allocRouteId)?.route;
      if (!rt) throw new Error("Select requested route.");
      return createRouteChangeRequest(
        {
          branch_id: rt.branch_id,
          student_id: allocStudentId,
          requested_route_id: rt.id,
          requested_mode: allocMode,
          effective_date: todayIso(),
          reason: reqReason || "Requested route change",
        },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("Route change request submitted.");
      setReqReason("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const tripCreateMut = useMutation({
    mutationFn: async () => {
      const rt = data?.routes.find((r) => r.route.id === tripRouteId)?.route;
      if (!rt) throw new Error("Select a route.");
      return createDailyTrip(
        {
          branch_id: rt.branch_id,
          date: tripDate,
          direction: tripDir,
          route_id: rt.id,
        },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("Daily trip scheduled.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const tripStatusMut = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: TransportTripStatus }) =>
      updateTripStatus(id, { status }, actor),
    onSuccess: () => {
      toast.success("Trip status updated & synced with gate log.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const incMut = useMutation({
    mutationFn: async () =>
      logTransportIncident(
        {
          branch_id: activeBranchId,
          date: todayIso(),
          incident_type: incType,
          severity: incSeverity,
          title: incTitle,
          description: incDesc || incTitle,
          vehicle_id: data?.routes.find((r) => r.route.id === incRouteId)?.route.vehicle_id ?? null,
          route_id: incRouteId || null,
          trip_id: null,
          employee_id: null,
          location: incLocation.trim() || null,
          reported_by_source: "transport_desk",
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("Transport incident logged.");
      setIncTitle("");
      setIncDesc("");
      setIncLocation("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const feeRuleMut = useMutation({
    mutationFn: async () =>
      saveTransportFeeRuleFromTransport(
        {
          branch_id: activeBranchId,
          academic_year: erpRepo.getDatabase().organisation.academic_year || "2026-27",
          route_name: feeRouteName,
          transport_mode: feeMode,
          amount_inr: Number(feeAmount),
          frequency: feeFreq,
          installments_count: feeFreq === "Term" ? 3 : feeFreq === "Monthly" ? 10 : 1,
          due_date: feeDue,
          school_approved: feeApproved,
          approval_note: feeApproved
            ? "Approved by school management."
            : "Pending school management approval.",
          active: true,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("Transport fee rule saved to central Finance.");
      setFeeRouteName("");
      setFeeAmount("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveCfgMut = useMutation({
    mutationFn: async () =>
      saveTransportConfig(
        {
          branch_id: selectedBranchId !== "all" ? selectedBranchId : null,
          compliance_alert_days: Number(cfgAlertDays) || 30,
          enforce_capacity_hard_limit: cfgHardCap,
          auto_sync_student_fee_obligations: cfgAutoFee,
          auto_deactivate_on_withdrawal: cfgAutoWithdraw,
          gps_provider_mode: cfgGpsMode,
          notification_delivery_mode: cfgNotifMode,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("Transport configuration updated.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const moveStop = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= selectedRouteStops.length) return;
    const ids = selectedRouteStops.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved!);
    try {
      reorderRouteStops(effectiveSelectedRouteId, ids, actor);
      toast.success("Stop sequence updated.");
      invalidate();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const handleExport = (key: TransportReportKey) => {
    try {
      const res = buildTransportReportCsv(key, { branchId: selectedBranchId, actor });
      triggerCsvDownload(res.filename, res.csv);
      toast.success(`Exported ${res.rowCount} row(s) to ${res.filename}.`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (error) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <EmptyState
          title="Unable to load Transport Management"
          description={(error as Error).message}
          icon={AlertTriangle}
        />
      </div>
    );
  }

  const branchName = (bId: string) =>
    branches.find((b) => b.id === bId)?.name.replace("Chrysalis High · ", "") ?? bId;

  const q = search.trim().toLowerCase();

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <PortalPageHeader
        eyebrow="SCHOLISA Transport Operations"
        title="Transport Management System"
        description="Unified fleet, routes, HRMS-linked crew, student allocations, daily trips, compliance, and central Finance fee integration."
        actions={
          canReports ? (
            <GhostButton onClick={() => handleExport("fleet_inventory")}>
              <Download className="h-4 w-4" />
              Export Fleet CSV
            </GhostButton>
          ) : undefined
        }
      />

      <div className="mb-6 flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-semibold transition ${
                active
                  ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                  : "border-line bg-paper text-[color:var(--ink-soft)] hover:text-[color:var(--ink)]"
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {isLoading || !data ? (
        <LoadingRows rows={6} height={56} />
      ) : (
        <div className="space-y-6">
          {tab === "overview" && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard
                  icon={Bus}
                  label="Total Fleet"
                  value={data.execSummary.totalFleet}
                  hint={`${data.execSummary.activeVehicles} active · ${data.execSummary.underMaintenance} maintenance`}
                  tone="signal"
                />
                <StatCard
                  icon={RouteIcon}
                  label="Active Routes"
                  value={data.execSummary.activeRoutes}
                  hint={`${data.execSummary.totalSeatCapacity} total seats`}
                  tone="muted"
                />
                <StatCard
                  icon={Users}
                  label="Students Allocated"
                  value={data.execSummary.studentsUsingTransport}
                  hint={
                    data.execSummary.routeOccupancyPct !== null
                      ? `${data.execSummary.routeOccupancyPct}% occupancy`
                      : "No capacity set"
                  }
                  tone="signal"
                />
                <StatCard
                  icon={FileWarning}
                  label="Compliance Alerts"
                  value={
                    data.execSummary.expiredComplianceCount +
                    data.execSummary.upcomingComplianceExpiriesCount
                  }
                  hint={`${data.execSummary.expiredComplianceCount} expired`}
                  tone={data.execSummary.expiredComplianceCount > 0 ? "ember" : "muted"}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard
                  icon={CheckCircle2}
                  label="Trips Completed"
                  value={data.execSummary.tripsCompleted}
                  hint={`${data.execSummary.tripsDelayed} delayed · ${data.execSummary.tripsCancelled} cancelled`}
                  tone="muted"
                />
                <StatCard
                  icon={UserCheck}
                  label="Crew Assigned (HRMS)"
                  value={data.execSummary.crewAssignedCount}
                  hint={`${data.execSummary.driversAvailableCount} tagged in HRMS`}
                  tone="muted"
                />
                <StatCard
                  icon={ShieldAlert}
                  label="Open Incidents"
                  value={data.execSummary.openIncidentsCount}
                  hint="Transport & gate linked"
                  tone={data.execSummary.openIncidentsCount > 0 ? "ember" : "muted"}
                />
                <StatCard
                  icon={Wallet}
                  label="Outstanding Fees"
                  value={formatInr(data.execSummary.outstandingTransportFeesInr)}
                  hint="From central Finance ledger"
                  tone="muted"
                />
              </div>

              <div className="rounded-[14px] border border-line bg-paper-2/60 p-4 text-xs text-[color:var(--ink-soft)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-foreground">
                    <Satellite className="h-4 w-4 text-[color:var(--signal)]" />
                    GPS & Live Tracking Status: {data.config.gps_provider_mode.replace(/_/g, " ")}
                  </div>
                  <StatusPill status="pending">No Hardware Connected</StatusPill>
                </div>
                <p className="mt-1">
                  Operational bus coordinates are not fabricated. Daily trips are recorded manually
                  or synced from Security Gate checks until a verified telematics vendor webhook is
                  configured on the backend.
                </p>
              </div>

              <div className="grid min-w-0 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
                <SectionCard title="Route Capacity & Occupancy" bodyClassName="p-0 sm:p-0">
                  {data.routes.length === 0 ? (
                    <div className="p-6">
                      <EmptyState title="No routes configured" icon={RouteIcon} />
                    </div>
                  ) : (
                    <TableWrap>
                      <table className="w-full min-w-[520px] border-collapse text-sm">
                        <thead>
                          <tr>
                            <Th>Route</Th>
                            <Th>Vehicle</Th>
                            <Th>Seats</Th>
                            <Th>Status</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.routes.map((r) => (
                            <tr key={r.route.id}>
                              <Td>
                                <div className="font-semibold">{r.route.route_code}</div>
                                <div className="text-xs text-[color:var(--ink-soft)]">
                                  {r.route.route_name}
                                </div>
                              </Td>
                              <Td className="mono text-xs">
                                {r.vehicle?.registration_no ?? "Unassigned"}
                              </Td>
                              <Td className="mono text-xs">
                                {r.allocatedCount} / {r.effectiveCapacity ?? "—"}{" "}
                                {r.occupancyPct !== null ? `(${r.occupancyPct}%)` : ""}
                              </Td>
                              <Td>
                                <StatusPill
                                  status={
                                    r.overcapacity
                                      ? "declined"
                                      : r.route.active
                                        ? "approved"
                                        : "pending"
                                  }
                                >
                                  {r.overcapacity
                                    ? "Overcapacity"
                                    : r.route.active
                                      ? "Active"
                                      : "Inactive"}
                                </StatusPill>
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                </SectionCard>

                <SectionCard title="Upcoming & Expired Compliance" bodyClassName="p-0 sm:p-0">
                  {data.complianceAlerts.length === 0 ? (
                    <div className="p-6">
                      <EmptyState
                        title="No compliance expiries within alert window"
                        icon={CheckCircle2}
                      />
                    </div>
                  ) : (
                    <TableWrap>
                      <table className="w-full min-w-[460px] border-collapse text-sm">
                        <thead>
                          <tr>
                            <Th>Entity</Th>
                            <Th>Document</Th>
                            <Th>Expiry</Th>
                            <Th>Severity</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.complianceAlerts.slice(0, 8).map((a) => (
                            <tr key={a.id}>
                              <Td className="text-xs font-medium">{a.entityLabel}</Td>
                              <Td className="text-xs">{a.documentType}</Td>
                              <Td className="mono text-xs">{a.expiryDate}</Td>
                              <Td>
                                <StatusPill
                                  status={a.severity === "expired" ? "declined" : "pending"}
                                >
                                  {a.daysRemaining < 0
                                    ? `${Math.abs(a.daysRemaining)}d overdue`
                                    : `${a.daysRemaining}d left`}
                                </StatusPill>
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                </SectionCard>
              </div>
            </>
          )}

          {tab === "fleet" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <TextInput
                  placeholder="Search vehicle code, registration, model..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="max-w-xs"
                />
                {canFleet && (
                  <PrimaryButton onClick={() => setVehFormOpen((v) => !v)}>
                    <Plus className="h-4 w-4" /> Register Vehicle
                  </PrimaryButton>
                )}
              </div>

              {vehFormOpen && canFleet && (
                <SectionCard title="Register Fleet Vehicle">
                  <form
                    className="grid gap-3 sm:grid-cols-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addVehMut.mutate();
                    }}
                  >
                    <Field label="Vehicle Code" required>
                      <TextInput
                        required
                        placeholder="BUS-VAR-22"
                        value={vehCode}
                        onChange={(e) => setVehCode(e.target.value)}
                      />
                    </Field>
                    <Field label="Registration No" required>
                      <TextInput
                        required
                        placeholder="KA-01-CH-4422"
                        value={vehReg}
                        onChange={(e) => setVehReg(e.target.value)}
                      />
                    </Field>
                    <Field label="Type">
                      <Select
                        value={vehType}
                        onChange={(e) =>
                          setVehType(e.target.value as TransportVehicle["vehicle_type"])
                        }
                      >
                        <option value="School Bus">School Bus</option>
                        <option value="Mini Bus">Mini Bus</option>
                        <option value="Van">Van</option>
                        <option value="Shuttle">Shuttle</option>
                        <option value="Other">Other</option>
                      </Select>
                    </Field>
                    <Field label="Make / Model">
                      <TextInput
                        placeholder="Tata Starbus 40"
                        value={vehModel}
                        onChange={(e) => setVehModel(e.target.value)}
                      />
                    </Field>
                    <Field label="Seating Capacity" required>
                      <TextInput
                        type="number"
                        min={1}
                        required
                        value={vehCap}
                        onChange={(e) => setVehCap(e.target.value)}
                      />
                    </Field>
                    <Field label="Fuel Type">
                      <Select
                        value={vehFuel}
                        onChange={(e) =>
                          setVehFuel(e.target.value as TransportVehicle["fuel_type"])
                        }
                      >
                        <option value="Diesel">Diesel</option>
                        <option value="CNG">CNG</option>
                        <option value="Electric">Electric</option>
                        <option value="Petrol">Petrol</option>
                        <option value="Hybrid">Hybrid</option>
                      </Select>
                    </Field>
                    <Field label="Status">
                      <Select
                        value={vehStatus}
                        onChange={(e) => setVehStatus(e.target.value as TransportVehicleStatus)}
                      >
                        <option value="active">Active</option>
                        <option value="under_maintenance">Under Maintenance</option>
                        <option value="reserve">Reserve</option>
                        <option value="out_of_service">Out of Service</option>
                        <option value="retired">Retired</option>
                      </Select>
                    </Field>
                    <Field label="Insurance Expiry">
                      <TextInput
                        type="date"
                        value={vehInsExp}
                        onChange={(e) => setVehInsExp(e.target.value)}
                      />
                    </Field>
                    <Field label="Fitness Expiry">
                      <TextInput
                        type="date"
                        value={vehFitExp}
                        onChange={(e) => setVehFitExp(e.target.value)}
                      />
                    </Field>
                    <Field label="PUC Expiry">
                      <TextInput
                        type="date"
                        value={vehPucExp}
                        onChange={(e) => setVehPucExp(e.target.value)}
                      />
                    </Field>
                    <Field label="Permit Expiry">
                      <TextInput
                        type="date"
                        value={vehPermitExp}
                        onChange={(e) => setVehPermitExp(e.target.value)}
                      />
                    </Field>
                    <div className="flex items-end gap-2">
                      <PrimaryButton type="submit" loading={addVehMut.isPending}>
                        Save Vehicle
                      </PrimaryButton>
                      <GhostButton type="button" onClick={() => setVehFormOpen(false)}>
                        Cancel
                      </GhostButton>
                    </div>
                  </form>
                </SectionCard>
              )}

              <SectionCard title="Fleet Inventory" bodyClassName="p-0 sm:p-0">
                <TableWrap>
                  <table className="w-full min-w-[780px] border-collapse text-sm">
                    <thead>
                      <tr>
                        <Th>Vehicle</Th>
                        <Th>Campus</Th>
                        <Th>Type / Fuel</Th>
                        <Th>Capacity</Th>
                        <Th>Ins / Fit / PUC</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.vehicles
                        .filter(
                          (v) =>
                            !q ||
                            v.vehicle_code.toLowerCase().includes(q) ||
                            v.registration_no.toLowerCase().includes(q) ||
                            v.make_model.toLowerCase().includes(q),
                        )
                        .map((v) => (
                          <tr key={v.id}>
                            <Td>
                              <div className="font-semibold">{v.vehicle_code}</div>
                              <div className="mono text-xs text-[color:var(--ink-soft)]">
                                {v.registration_no} · {v.make_model}
                              </div>
                            </Td>
                            <Td className="text-xs">{branchName(v.campus_id)}</Td>
                            <Td className="text-xs">
                              {v.vehicle_type} · {v.fuel_type}
                            </Td>
                            <Td className="mono text-xs">{v.seating_capacity}</Td>
                            <Td className="mono text-[11px] text-[color:var(--ink-soft)]">
                              I: {v.insurance_expiry ?? "—"} · F: {v.fitness_expiry ?? "—"} · P:{" "}
                              {v.puc_expiry ?? "—"}
                            </Td>
                            <Td>
                              <StatusPill
                                status={
                                  v.operational_status === "active"
                                    ? "approved"
                                    : v.operational_status === "under_maintenance"
                                      ? "pending"
                                      : "declined"
                                }
                              >
                                {v.operational_status.replace(/_/g, " ")}
                              </StatusPill>
                            </Td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </TableWrap>
              </SectionCard>

              <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
                {canFleet && (
                  <SectionCard title="Log Maintenance / Fuel / Breakdown" className="lg:col-span-2">
                    <form
                      className="space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addMntMut.mutate();
                      }}
                    >
                      <Field label="Vehicle" required>
                        <Select
                          required
                          value={mntVehicleId}
                          onChange={(e) => setMntVehicleId(e.target.value)}
                        >
                          <option value="">Select vehicle...</option>
                          {data.vehicles.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.vehicle_code} · {v.registration_no}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Type">
                          <Select
                            value={mntType}
                            onChange={(e) =>
                              setMntType(e.target.value as TransportMaintenanceLog["log_type"])
                            }
                          >
                            <option value="servicing">Servicing</option>
                            <option value="repair">Repair</option>
                            <option value="fuel">Fuel</option>
                            <option value="breakdown">Breakdown</option>
                            <option value="inspection">Inspection</option>
                            <option value="tyre_battery">Tyre / Battery</option>
                          </Select>
                        </Field>
                        <Field label="Date">
                          <TextInput
                            type="date"
                            value={mntDate}
                            onChange={(e) => setMntDate(e.target.value)}
                          />
                        </Field>
                      </div>
                      <Field label="Summary" required>
                        <TextInput
                          required
                          value={mntSummary}
                          onChange={(e) => setMntSummary(e.target.value)}
                          placeholder="Service or breakdown note"
                        />
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Cost (INR)">
                          <TextInput
                            type="number"
                            min={0}
                            value={mntCost}
                            onChange={(e) => setMntCost(e.target.value)}
                          />
                        </Field>
                        <Field label="Fuel (Litres)">
                          <TextInput
                            type="number"
                            min={0}
                            step="0.1"
                            value={mntFuelLitres}
                            onChange={(e) => setMntFuelLitres(e.target.value)}
                          />
                        </Field>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Vendor">
                          <TextInput
                            value={mntVendor}
                            onChange={(e) => setMntVendor(e.target.value)}
                          />
                        </Field>
                        <Field label="Status">
                          <Select
                            value={mntStatus}
                            onChange={(e) =>
                              setMntStatus(e.target.value as TransportMaintenanceLog["status"])
                            }
                          >
                            <option value="completed">Completed</option>
                            <option value="in_progress">In Progress</option>
                            <option value="open">Open</option>
                          </Select>
                        </Field>
                      </div>
                      <PrimaryButton type="submit" loading={addMntMut.isPending}>
                        Record Log
                      </PrimaryButton>
                    </form>
                  </SectionCard>
                )}

                <SectionCard
                  title="Maintenance & Fuel History"
                  className={canFleet ? "lg:col-span-3" : "lg:col-span-5"}
                  bodyClassName="p-0 sm:p-0"
                >
                  {data.maintenanceLogs.length === 0 ? (
                    <div className="p-6">
                      <EmptyState title="No maintenance records logged" icon={Wrench} />
                    </div>
                  ) : (
                    <TableWrap>
                      <table className="w-full min-w-[540px] border-collapse text-sm">
                        <thead>
                          <tr>
                            <Th>Date</Th>
                            <Th>Type</Th>
                            <Th>Summary</Th>
                            <Th>Cost</Th>
                            <Th>Status</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.maintenanceLogs.map((m) => (
                            <tr key={m.id}>
                              <Td className="mono text-xs">{m.service_date}</Td>
                              <Td className="text-xs capitalize">
                                {m.log_type.replace(/_/g, " ")}
                              </Td>
                              <Td className="text-xs">{m.summary}</Td>
                              <Td className="mono text-xs">{formatInr(m.cost_inr)}</Td>
                              <Td>
                                <StatusPill
                                  status={m.status === "completed" ? "approved" : "pending"}
                                >
                                  {m.status}
                                </StatusPill>
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                </SectionCard>
              </div>
            </>
          )}

          {tab === "routes" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              <div className="space-y-6 lg:col-span-3">
                {canRoutes && (
                  <SectionCard title="Create / Update Route">
                    <form
                      className="grid gap-3 sm:grid-cols-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        addRouteMut.mutate();
                      }}
                    >
                      <Field label="Route Code" required>
                        <TextInput
                          required
                          placeholder="R-21"
                          value={rtCode}
                          onChange={(e) => setRtCode(e.target.value)}
                        />
                      </Field>
                      <Field label="Route Name" required>
                        <TextInput
                          required
                          placeholder="Hebbal Express"
                          value={rtName}
                          onChange={(e) => setRtName(e.target.value)}
                        />
                      </Field>
                      <Field label="Direction">
                        <Select
                          value={rtDir}
                          onChange={(e) => setRtDir(e.target.value as TransportDirection | "both")}
                        >
                          <option value="both">Morning & Afternoon</option>
                          <option value="morning">Morning Only</option>
                          <option value="afternoon">Afternoon Only</option>
                        </Select>
                      </Field>
                      <Field label="Assigned Vehicle">
                        <Select value={rtVehId} onChange={(e) => setRtVehId(e.target.value)}>
                          <option value="">Unassigned</option>
                          {data.vehicles.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.vehicle_code} ({v.seating_capacity} seats)
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="AM Start / Arrival">
                        <div className="flex gap-1.5">
                          <TextInput
                            type="time"
                            value={rtAmStart}
                            onChange={(e) => setRtAmStart(e.target.value)}
                          />
                          <TextInput
                            type="time"
                            value={rtAmArr}
                            onChange={(e) => setRtAmArr(e.target.value)}
                          />
                        </div>
                      </Field>
                      <Field label="PM Dep / End">
                        <div className="flex gap-1.5">
                          <TextInput
                            type="time"
                            value={rtPmDep}
                            onChange={(e) => setRtPmDep(e.target.value)}
                          />
                          <TextInput
                            type="time"
                            value={rtPmEnd}
                            onChange={(e) => setRtPmEnd(e.target.value)}
                          />
                        </div>
                      </Field>
                      <div className="sm:col-span-3">
                        <PrimaryButton type="submit" loading={addRouteMut.isPending}>
                          <Plus className="h-4 w-4" /> Save Route
                        </PrimaryButton>
                      </div>
                    </form>
                  </SectionCard>
                )}

                <SectionCard title="Configured Routes" bodyClassName="p-0 sm:p-0">
                  <TableWrap>
                    <table className="w-full min-w-[560px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Route</Th>
                          <Th>Timings</Th>
                          <Th>Occupancy</Th>
                          <Th>Stops</Th>
                          <Th className="text-right">Select</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.routes.map((r) => (
                          <tr
                            key={r.route.id}
                            className={
                              effectiveSelectedRouteId === r.route.id
                                ? "bg-[color:var(--signal-soft)]/40"
                                : ""
                            }
                          >
                            <Td>
                              <div className="font-semibold">
                                {r.route.route_code} · {r.route.route_name}
                              </div>
                              <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                                {r.vehicle?.registration_no ?? "No bus"} · {r.route.direction}
                              </div>
                            </Td>
                            <Td className="mono text-[11px]">
                              AM {r.route.morning_start_time ?? "—"}–
                              {r.route.morning_arrival_time ?? "—"}
                              <br />
                              PM {r.route.afternoon_departure_time ?? "—"}–
                              {r.route.afternoon_end_time ?? "—"}
                            </Td>
                            <Td className="mono text-xs">
                              {r.allocatedCount}/{r.effectiveCapacity ?? "—"}
                              {r.overcapacity && (
                                <span className="ml-1 text-[10px] font-bold text-red-600">
                                  OVER
                                </span>
                              )}
                            </Td>
                            <Td className="mono text-xs">{r.stopsCount}</Td>
                            <Td className="text-right">
                              <GhostButton
                                onClick={() => setSelectedRouteId(r.route.id)}
                                className="px-2.5 py-1 text-xs"
                              >
                                Stops
                              </GhostButton>
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                </SectionCard>
              </div>

              <SectionCard
                title="Route Stops & Sequence"
                description={
                  data.routes.find((r) => r.route.id === effectiveSelectedRouteId)?.route
                    .route_code ?? "Select a route"
                }
                className="lg:col-span-2"
              >
                <div className="space-y-2">
                  {selectedRouteStops.length === 0 ? (
                    <EmptyState title="No stops added yet" icon={MapPin} />
                  ) : (
                    selectedRouteStops.map((s, idx) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 rounded-[12px] border border-line bg-paper-2/60 p-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">
                            #{s.sequence_order} · {s.stop_name}
                          </div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            Pick {s.pickup_time ?? "—"} · Drop {s.drop_time ?? "—"}
                          </div>
                        </div>
                        {canRoutes && (
                          <div className="flex shrink-0 gap-1">
                            <button
                              type="button"
                              aria-label="Move stop up"
                              disabled={idx === 0}
                              onClick={() => moveStop(idx, -1)}
                              className="rounded border border-line p-1 hover:bg-paper disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Move stop down"
                              disabled={idx === selectedRouteStops.length - 1}
                              onClick={() => moveStop(idx, 1)}
                              className="rounded border border-line p-1 hover:bg-paper disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                {canRoutes && effectiveSelectedRouteId && (
                  <form
                    className="mt-4 space-y-2.5 border-t border-line pt-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addStopMut.mutate();
                    }}
                  >
                    <Field label="Stop Name" required>
                      <TextInput
                        required
                        value={stopName}
                        onChange={(e) => setStopName(e.target.value)}
                        placeholder="Junction / Gate name"
                      />
                    </Field>
                    <Field label="Address / Description">
                      <TextInput
                        value={stopAddress}
                        onChange={(e) => setStopAddress(e.target.value)}
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Pickup">
                        <TextInput
                          type="time"
                          value={stopPickup}
                          onChange={(e) => setStopPickup(e.target.value)}
                        />
                      </Field>
                      <Field label="Drop">
                        <TextInput
                          type="time"
                          value={stopDrop}
                          onChange={(e) => setStopDrop(e.target.value)}
                        />
                      </Field>
                    </div>
                    <PrimaryButton type="submit" loading={addStopMut.isPending}>
                      Add Stop
                    </PrimaryButton>
                  </form>
                )}
              </SectionCard>
            </div>
          )}

          {tab === "crew" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              {canRoutes && (
                <SectionCard
                  title="Assign HRMS Employee to Route"
                  description="Uses HRMS employee master as single source of truth (no duplicate employee records)."
                  className="lg:col-span-2"
                >
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      assignCrewMut.mutate();
                    }}
                  >
                    <Field label="HRMS Employee" required>
                      <Select
                        required
                        value={crewEmpId}
                        onChange={(e) => setCrewEmpId(e.target.value)}
                      >
                        <option value="">Select existing HRMS employee...</option>
                        {data.eligibleEmployees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.full_name} ({emp.employee_no})
                            {emp.transport_meta?.transport_role
                              ? ` · ${emp.transport_meta.transport_role}`
                              : ""}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Route" required>
                      <Select
                        required
                        value={crewRouteId}
                        onChange={(e) => setCrewRouteId(e.target.value)}
                      >
                        <option value="">Select route...</option>
                        {data.routes.map((r) => (
                          <option key={r.route.id} value={r.route.id}>
                            {r.route.route_code} · {r.route.route_name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Role">
                        <Select
                          value={crewRole}
                          onChange={(e) =>
                            setCrewRole(e.target.value as TransportCrewAssignment["role"])
                          }
                        >
                          <option value="Driver">Driver</option>
                          <option value="Bus Attendant">Bus Attendant</option>
                          <option value="Transport Supervisor">Transport Supervisor</option>
                        </Select>
                      </Field>
                      <Field label="Shift">
                        <Select
                          value={crewShift}
                          onChange={(e) =>
                            setCrewShift(e.target.value as TransportCrewAssignment["shift"])
                          }
                        >
                          <option value="both">Morning & Afternoon</option>
                          <option value="morning">Morning</option>
                          <option value="afternoon">Afternoon</option>
                        </Select>
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Licence No (syncs HRMS)">
                        <TextInput
                          value={crewLicNo}
                          onChange={(e) => setCrewLicNo(e.target.value)}
                          placeholder="KA01-2024-..."
                        />
                      </Field>
                      <Field label="Licence Expiry">
                        <TextInput
                          type="date"
                          value={crewLicExp}
                          onChange={(e) => setCrewLicExp(e.target.value)}
                        />
                      </Field>
                    </div>
                    <PrimaryButton type="submit" loading={assignCrewMut.isPending}>
                      Assign Crew
                    </PrimaryButton>
                  </form>
                </SectionCard>
              )}

              <SectionCard
                title="Active Route Crew Assignments"
                className={canRoutes ? "lg:col-span-3" : "lg:col-span-5"}
                bodyClassName="p-0 sm:p-0"
              >
                {data.crew.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      title="No HRMS crew assigned yet"
                      description="Assign drivers and attendants directly from the HRMS employee master."
                      icon={UserCheck}
                    />
                  </div>
                ) : (
                  <TableWrap>
                    <table className="w-full min-w-[560px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Employee (HRMS)</Th>
                          <Th>Role / Shift</Th>
                          <Th>Route</Th>
                          <Th>Licence Expiry</Th>
                          <Th className="text-right">Action</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.crew.map((c) => (
                          <tr key={c.id}>
                            <Td>
                              <div className="font-semibold">
                                {c.employee?.full_name ?? c.employee_id}
                              </div>
                              <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                                {c.employee?.employee_no ?? "—"}
                              </div>
                            </Td>
                            <Td className="text-xs">
                              {c.role} · {c.shift}
                            </Td>
                            <Td className="mono text-xs">{c.route?.route_code ?? c.route_id}</Td>
                            <Td className="mono text-xs">
                              {c.employee?.transport_meta?.licence_expiry ?? "—"}
                            </Td>
                            <Td className="text-right">
                              {canRoutes && (
                                <GhostButton
                                  className="px-2 py-1 text-xs"
                                  onClick={() => {
                                    endCrewAssignment(c.id, undefined, actor);
                                    toast.success("Crew assignment ended.");
                                    invalidate();
                                  }}
                                >
                                  End
                                </GhostButton>
                              )}
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </SectionCard>
            </div>
          )}

          {tab === "allocations" && (
            <div className="space-y-6">
              {canAlloc && (
                <SectionCard title="Allocate Student / Submit Route Change">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field label="Student" required>
                      <Select
                        value={allocStudentId}
                        onChange={(e) => setAllocStudentId(e.target.value)}
                      >
                        <option value="">Select student...</option>
                        {studentsInScope.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.full_name} ({s.admission_no})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Route" required>
                      <Select
                        value={allocRouteId}
                        onChange={(e) => setAllocRouteId(e.target.value)}
                      >
                        <option value="">Select route...</option>
                        {data.routes
                          .filter((r) => r.route.active)
                          .map((r) => (
                            <option key={r.route.id} value={r.route.id}>
                              {r.route.route_code} ({r.allocatedCount}/{r.effectiveCapacity ?? "∞"})
                            </option>
                          ))}
                      </Select>
                    </Field>
                    <Field label="Mode">
                      <Select
                        value={allocMode}
                        onChange={(e) => setAllocMode(e.target.value as TransportServiceMode)}
                      >
                        <option value="Both">Both (Pickup & Drop)</option>
                        <option value="Pickup">Pickup Only</option>
                        <option value="Drop">Drop Only</option>
                      </Select>
                    </Field>
                    <Field label="Pickup Stop">
                      <Select
                        value={allocPickupId}
                        onChange={(e) => setAllocPickupId(e.target.value)}
                      >
                        <option value="">Optional stop...</option>
                        {allocRouteStops.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.stop_name} ({s.pickup_time ?? "—"})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Drop Stop">
                      <Select value={allocDropId} onChange={(e) => setAllocDropId(e.target.value)}>
                        <option value="">Optional stop...</option>
                        {allocRouteStops.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.stop_name} ({s.drop_time ?? "—"})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Change Reason (for request)" className="sm:col-span-2">
                      <TextInput
                        value={reqReason}
                        onChange={(e) => setReqReason(e.target.value)}
                        placeholder="Optional reason if submitting as route change request"
                      />
                    </Field>
                    <div className="flex items-end gap-2">
                      <PrimaryButton
                        disabled={!allocStudentId || !allocRouteId}
                        loading={allocMut.isPending}
                        onClick={() => allocMut.mutate()}
                      >
                        Allocate
                      </PrimaryButton>
                      <GhostButton
                        disabled={!allocStudentId || !allocRouteId || routeReqMut.isPending}
                        onClick={() => routeReqMut.mutate()}
                      >
                        Request
                      </GhostButton>
                    </div>
                  </div>
                </SectionCard>
              )}

              <SectionCard title="Student Transport Allocations" bodyClassName="p-0 sm:p-0">
                {data.allocations.length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="No student transport allocations" icon={Users} />
                  </div>
                ) : (
                  <TableWrap>
                    <table className="w-full min-w-[780px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Student</Th>
                          <Th>Route & Mode</Th>
                          <Th>Stops</Th>
                          <Th>Fee Status</Th>
                          <Th>Status</Th>
                          <Th className="text-right">Actions</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.allocations.map((a) => (
                          <tr key={a.id}>
                            <Td>
                              <div className="font-semibold">
                                {a.student?.full_name ?? a.student_id}
                              </div>
                              <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                                {a.student?.admission_no ?? "—"}
                                {a.siblingNames.length > 0
                                  ? ` · Sibling: ${a.siblingNames.join(", ")}`
                                  : ""}
                              </div>
                            </Td>
                            <Td className="mono text-xs">
                              {a.route_code} · {a.transport_mode}
                            </Td>
                            <Td className="text-xs text-[color:var(--ink-soft)]">
                              P: {a.pickupStopName ?? "—"} / D: {a.dropStopName ?? "—"}
                            </Td>
                            <Td className="text-xs">
                              <StatusPill
                                status={
                                  a.transportFeeStatus === "paid"
                                    ? "approved"
                                    : a.transportFeeStatus === "no_rule"
                                      ? "draft"
                                      : "pending"
                                }
                              >
                                {a.transportFeeStatus === "no_rule"
                                  ? "No Fee Rule"
                                  : `${a.transportFeeStatus} (${formatInr(a.transportFeeOutstandingInr)})`}
                              </StatusPill>
                            </Td>
                            <Td>
                              <StatusPill
                                status={
                                  a.status === "active"
                                    ? "approved"
                                    : a.status === "suspended"
                                      ? "pending"
                                      : "declined"
                                }
                              >
                                {a.status}
                              </StatusPill>
                            </Td>
                            <Td className="text-right">
                              {canAlloc && a.status === "active" && (
                                <div className="inline-flex gap-1">
                                  <GhostButton
                                    className="px-2 py-1 text-xs"
                                    onClick={() => {
                                      suspendStudentAllocation(a.id, "Temporary pause", actor);
                                      toast.success("Allocation suspended.");
                                      invalidate();
                                    }}
                                  >
                                    Suspend
                                  </GhostButton>
                                  <GhostButton
                                    className="px-2 py-1 text-xs"
                                    onClick={() => {
                                      withdrawStudentAllocation(
                                        a.id,
                                        "Withdrawn by admin",
                                        undefined,
                                        actor,
                                      );
                                      toast.success(
                                        "Allocation withdrawn & student record synced.",
                                      );
                                      invalidate();
                                    }}
                                  >
                                    Withdraw
                                  </GhostButton>
                                </div>
                              )}
                              {canAlloc && a.status === "suspended" && (
                                <GhostButton
                                  className="px-2 py-1 text-xs"
                                  onClick={() => {
                                    resumeStudentAllocation(a.id, actor);
                                    toast.success("Allocation resumed.");
                                    invalidate();
                                  }}
                                >
                                  Resume
                                </GhostButton>
                              )}
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </SectionCard>

              {data.routeChangeRequests.length > 0 && (
                <SectionCard title="Route Change Requests" bodyClassName="p-0 sm:p-0">
                  <TableWrap>
                    <table className="w-full min-w-[640px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Student</Th>
                          <Th>Requested Route</Th>
                          <Th>Reason</Th>
                          <Th>Status</Th>
                          <Th className="text-right">Decision</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.routeChangeRequests.map((rq) => {
                          const st = studentsInScope.find((s) => s.id === rq.student_id);
                          const rt = data.routes.find((r) => r.route.id === rq.requested_route_id);
                          return (
                            <tr key={rq.id}>
                              <Td className="text-xs font-medium">
                                {st?.full_name ?? rq.student_id}
                              </Td>
                              <Td className="mono text-xs">
                                {rt?.route.route_code ?? rq.requested_route_id} ({rq.requested_mode}
                                )
                              </Td>
                              <Td className="text-xs">{rq.reason}</Td>
                              <Td>
                                <StatusPill
                                  status={
                                    rq.status === "approved"
                                      ? "approved"
                                      : rq.status === "rejected"
                                        ? "declined"
                                        : "pending"
                                  }
                                >
                                  {rq.status}
                                </StatusPill>
                              </Td>
                              <Td className="text-right">
                                {canAlloc && rq.status === "pending" && (
                                  <div className="inline-flex gap-1">
                                    <PrimaryButton
                                      className="px-2.5 py-1 text-xs"
                                      onClick={() => {
                                        reviewRouteChangeRequest(
                                          rq.id,
                                          "approved",
                                          "Approved",
                                          actor,
                                        );
                                        toast.success("Request approved & allocation updated.");
                                        invalidate();
                                      }}
                                    >
                                      Approve
                                    </PrimaryButton>
                                    <GhostButton
                                      className="px-2 py-1 text-xs"
                                      onClick={() => {
                                        reviewRouteChangeRequest(
                                          rq.id,
                                          "rejected",
                                          "Rejected",
                                          actor,
                                        );
                                        toast.success("Request rejected.");
                                        invalidate();
                                      }}
                                    >
                                      Reject
                                    </GhostButton>
                                  </div>
                                )}
                              </Td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </TableWrap>
                </SectionCard>
              )}
            </div>
          )}

          {tab === "trips" && (
            <div className="space-y-6">
              {canTrips && (
                <SectionCard title="Schedule Daily Trip">
                  <form
                    className="grid gap-3 sm:grid-cols-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      tripCreateMut.mutate();
                    }}
                  >
                    <Field label="Date">
                      <TextInput
                        type="date"
                        value={tripDate}
                        onChange={(e) => setTripDate(e.target.value)}
                      />
                    </Field>
                    <Field label="Direction">
                      <Select
                        value={tripDir}
                        onChange={(e) => setTripDir(e.target.value as TransportDirection)}
                      >
                        <option value="morning">Morning Pickup</option>
                        <option value="afternoon">Afternoon Drop</option>
                      </Select>
                    </Field>
                    <Field label="Route" required>
                      <Select
                        required
                        value={tripRouteId}
                        onChange={(e) => setTripRouteId(e.target.value)}
                      >
                        <option value="">Select route...</option>
                        {data.routes
                          .filter((r) => r.route.active)
                          .map((r) => (
                            <option key={r.route.id} value={r.route.id}>
                              {r.route.route_code} · {r.route.route_name}
                            </option>
                          ))}
                      </Select>
                    </Field>
                    <div className="flex items-end">
                      <PrimaryButton type="submit" loading={tripCreateMut.isPending}>
                        <Plus className="h-4 w-4" /> Schedule Trip
                      </PrimaryButton>
                    </div>
                  </form>
                </SectionCard>
              )}

              <SectionCard
                title="Daily Trips (Synced with Security Gate)"
                actions={
                  <Select
                    value={tripStatusFilter}
                    onChange={(e) => setTripStatusFilter(e.target.value)}
                    className="h-9 w-40 text-xs"
                  >
                    <option value="all">All Statuses</option>
                    <option value="scheduled">Scheduled</option>
                    <option value="in_progress">In Progress</option>
                    <option value="arrived">Arrived</option>
                    <option value="delayed">Delayed</option>
                    <option value="breakdown">Breakdown</option>
                    <option value="cancelled">Cancelled</option>
                    <option value="completed">Completed</option>
                  </Select>
                }
                bodyClassName="p-0 sm:p-0"
              >
                <TableWrap>
                  <table className="w-full min-w-[780px] border-collapse text-sm">
                    <thead>
                      <tr>
                        <Th>Date / Dir</Th>
                        <Th>Route & Bus</Th>
                        <Th>Driver</Th>
                        <Th>Sched / Actual</Th>
                        <Th>Delay</Th>
                        <Th>Status</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.trips
                        .filter((t) => tripStatusFilter === "all" || t.status === tripStatusFilter)
                        .map((t) => (
                          <tr key={t.id}>
                            <Td className="mono text-xs">
                              {t.date} · {t.direction === "morning" ? "AM" : "PM"}
                            </Td>
                            <Td className="text-xs">
                              <div className="font-semibold">{t.route_code}</div>
                              <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                                {t.vehicle_no} · {t.expected_students_count} exp
                              </div>
                            </Td>
                            <Td className="text-xs">{t.driver_name}</Td>
                            <Td className="mono text-[11px]">
                              S: {t.scheduled_departure ?? "—"}→{t.scheduled_arrival ?? "—"}
                              <br />
                              A: {t.actual_departure ?? "—"}→{t.actual_arrival ?? "—"}
                            </Td>
                            <Td className="mono text-xs">
                              {t.delay_minutes > 0 ? `${t.delay_minutes}m` : "On time"}
                            </Td>
                            <Td>
                              {canTrips ? (
                                <Select
                                  value={t.status}
                                  className="h-8 w-36 py-1 text-xs"
                                  onChange={(e) =>
                                    tripStatusMut.mutate({
                                      id: t.id,
                                      status: e.target.value as TransportTripStatus,
                                    })
                                  }
                                >
                                  <option value="scheduled">Scheduled</option>
                                  <option value="in_progress">In Progress</option>
                                  <option value="arrived">Arrived</option>
                                  <option value="delayed">Delayed</option>
                                  <option value="breakdown">Breakdown</option>
                                  <option value="cancelled">Cancelled</option>
                                  <option value="completed">Completed</option>
                                </Select>
                              ) : (
                                <StatusPill status="pending">{t.status}</StatusPill>
                              )}
                            </Td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </TableWrap>
              </SectionCard>

              <SectionCard
                title="GPS & Live Tracking Adapter Boundary"
                description="Clean provider interface prepared for future hardware or driver-phone integration. Zero live coordinates are fabricated."
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  {data.gpsStatuses.map((g) => {
                    const veh = data.vehicles.find((v) => v.id === g.vehicleId);
                    return (
                      <div
                        key={g.vehicleId}
                        className="rounded-[12px] border border-line bg-paper-2/50 p-3.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{veh?.vehicle_code ?? g.vehicleId}</span>
                          <StatusPill status={g.isSimulated ? "pending" : "draft"}>
                            {g.modeLabel}
                          </StatusPill>
                        </div>
                        <div className="mt-1 text-[color:var(--ink-soft)]">{g.freshnessLabel}</div>
                        <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                          Driver fallback: {g.driverPhoneFallback ?? "No phone linked in HRMS"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </SectionCard>
            </div>
          )}

          {tab === "compliance" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              <div className="space-y-6 lg:col-span-3">
                <SectionCard title="Vehicle & Crew Compliance Expiries" bodyClassName="p-0 sm:p-0">
                  {data.complianceAlerts.length === 0 ? (
                    <div className="p-6">
                      <EmptyState title="All tracked documents valid" icon={CheckCircle2} />
                    </div>
                  ) : (
                    <TableWrap>
                      <table className="w-full min-w-[560px] border-collapse text-sm">
                        <thead>
                          <tr>
                            <Th>Source</Th>
                            <Th>Entity</Th>
                            <Th>Document</Th>
                            <Th>Expiry</Th>
                            <Th>Status</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.complianceAlerts.map((a) => (
                            <tr key={a.id}>
                              <Td className="text-xs uppercase">
                                {a.source === "crew_hr" ? "HRMS Crew" : "Vehicle"}
                              </Td>
                              <Td className="text-xs font-medium">{a.entityLabel}</Td>
                              <Td className="text-xs">{a.documentType}</Td>
                              <Td className="mono text-xs">{a.expiryDate}</Td>
                              <Td>
                                <StatusPill
                                  status={a.severity === "expired" ? "declined" : "pending"}
                                >
                                  {a.daysRemaining < 0
                                    ? `Expired ${Math.abs(a.daysRemaining)}d ago`
                                    : `${a.daysRemaining}d remaining`}
                                </StatusPill>
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                </SectionCard>

                <SectionCard title="Transport Incident Log" bodyClassName="p-0 sm:p-0">
                  {data.incidents.length === 0 ? (
                    <div className="p-6">
                      <EmptyState title="No transport incidents recorded" icon={ShieldAlert} />
                    </div>
                  ) : (
                    <TableWrap>
                      <table className="w-full min-w-[560px] border-collapse text-sm">
                        <thead>
                          <tr>
                            <Th>Date</Th>
                            <Th>Incident</Th>
                            <Th>Severity</Th>
                            <Th>Status</Th>
                            <Th className="text-right">Action</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.incidents.map((i) => (
                            <tr key={i.id}>
                              <Td className="mono text-xs">{i.date}</Td>
                              <Td>
                                <div className="text-xs font-semibold">{i.title}</div>
                                <div className="text-[11px] text-[color:var(--ink-soft)]">
                                  {i.incident_type.replace(/_/g, " ")} ·{" "}
                                  {i.reported_by_source.replace(/_/g, " ")}
                                </div>
                              </Td>
                              <Td className="text-xs capitalize">{i.severity}</Td>
                              <Td>
                                <StatusPill
                                  status={
                                    i.status === "resolved"
                                      ? "approved"
                                      : i.severity === "critical" || i.severity === "high"
                                        ? "declined"
                                        : "pending"
                                  }
                                >
                                  {i.status}
                                </StatusPill>
                              </Td>
                              <Td className="text-right">
                                {canIncidents && i.status !== "resolved" && (
                                  <GhostButton
                                    className="px-2 py-1 text-xs"
                                    onClick={() => {
                                      updateTransportIncidentStatus(
                                        i.id,
                                        "resolved",
                                        "Resolved by Transport Desk",
                                        actor,
                                      );
                                      toast.success("Incident resolved.");
                                      invalidate();
                                    }}
                                  >
                                    Resolve
                                  </GhostButton>
                                )}
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                </SectionCard>
              </div>

              {canIncidents && (
                <SectionCard title="Log Transport Incident" className="lg:col-span-2">
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      incMut.mutate();
                    }}
                  >
                    <Field label="Title" required>
                      <TextInput
                        required
                        value={incTitle}
                        onChange={(e) => setIncTitle(e.target.value)}
                        placeholder="Brief incident summary"
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Type">
                        <Select
                          value={incType}
                          onChange={(e) =>
                            setIncType(e.target.value as TransportIncident["incident_type"])
                          }
                        >
                          <option value="delay">Delay</option>
                          <option value="breakdown">Breakdown</option>
                          <option value="route_deviation">Route Deviation</option>
                          <option value="safety">Safety</option>
                          <option value="minor_accident">Minor Accident</option>
                          <option value="crew_issue">Crew Issue</option>
                          <option value="security_gate">Security Gate</option>
                        </Select>
                      </Field>
                      <Field label="Severity">
                        <Select
                          value={incSeverity}
                          onChange={(e) =>
                            setIncSeverity(e.target.value as TransportIncident["severity"])
                          }
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="critical">Critical</option>
                        </Select>
                      </Field>
                    </div>
                    <Field label="Route (optional)">
                      <Select value={incRouteId} onChange={(e) => setIncRouteId(e.target.value)}>
                        <option value="">None</option>
                        {data.routes.map((r) => (
                          <option key={r.route.id} value={r.route.id}>
                            {r.route.route_code} · {r.route.route_name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Location">
                      <TextInput
                        value={incLocation}
                        onChange={(e) => setIncLocation(e.target.value)}
                      />
                    </Field>
                    <Field label="Description">
                      <TextArea
                        rows={3}
                        value={incDesc}
                        onChange={(e) => setIncDesc(e.target.value)}
                      />
                    </Field>
                    <PrimaryButton type="submit" loading={incMut.isPending}>
                      Record Incident
                    </PrimaryButton>
                  </form>
                </SectionCard>
              )}
            </div>
          )}

          {tab === "fees" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <StatCard
                  icon={Wallet}
                  label="Total Transport Billed"
                  value={formatInr(data.feeSummary.totalBilledInr)}
                  hint="Central Finance obligations"
                  tone="muted"
                />
                <StatCard
                  icon={CheckCircle2}
                  label="Total Collected"
                  value={formatInr(data.feeSummary.totalPaidInr)}
                  hint="No duplicate transport ledger"
                  tone="signal"
                />
                <StatCard
                  icon={AlertTriangle}
                  label="Outstanding Balance"
                  value={formatInr(data.feeSummary.totalOutstandingInr)}
                  hint={`${data.feeSummary.rows.length} student account(s)`}
                  tone={data.feeSummary.totalOutstandingInr > 0 ? "ember" : "muted"}
                />
              </div>

              <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
                {canFees && (
                  <SectionCard
                    title="Configure Transport Fee Rule"
                    description="Writes directly to central Finance transport_fee_rules. Do not enter unapproved policy amounts."
                    className="lg:col-span-2"
                  >
                    <form
                      className="space-y-3"
                      onSubmit={(e) => {
                        e.preventDefault();
                        feeRuleMut.mutate();
                      }}
                    >
                      <Field label="Route Code / Name" required>
                        <TextInput
                          required
                          placeholder="R-12"
                          value={feeRouteName}
                          onChange={(e) => setFeeRouteName(e.target.value)}
                        />
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Mode">
                          <Select
                            value={feeMode}
                            onChange={(e) =>
                              setFeeMode(e.target.value as TransportFeeRule["transport_mode"])
                            }
                          >
                            <option value="All Modes">All Modes</option>
                            <option value="Both">Both</option>
                            <option value="Pickup">Pickup</option>
                            <option value="Drop">Drop</option>
                          </Select>
                        </Field>
                        <Field label="Frequency">
                          <Select
                            value={feeFreq}
                            onChange={(e) =>
                              setFeeFreq(e.target.value as TransportFeeRule["frequency"])
                            }
                          >
                            <option value="Term">Term</option>
                            <option value="Monthly">Monthly</option>
                            <option value="Annual">Annual</option>
                          </Select>
                        </Field>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Amount (INR)" required>
                          <TextInput
                            type="number"
                            min={1}
                            required
                            value={feeAmount}
                            onChange={(e) => setFeeAmount(e.target.value)}
                          />
                        </Field>
                        <Field label="Due Date">
                          <TextInput
                            type="date"
                            value={feeDue}
                            onChange={(e) => setFeeDue(e.target.value)}
                          />
                        </Field>
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={feeApproved}
                          onChange={(e) => setFeeApproved(e.target.checked)}
                        />
                        Mark as school management approved
                      </label>
                      <PrimaryButton type="submit" loading={feeRuleMut.isPending}>
                        Save Fee Rule
                      </PrimaryButton>
                    </form>
                  </SectionCard>
                )}

                <SectionCard
                  title="Active Route Fee Rules (Central Finance)"
                  className={canFees ? "lg:col-span-3" : "lg:col-span-5"}
                  bodyClassName="p-0 sm:p-0"
                >
                  {data.feeRules.length === 0 ? (
                    <div className="p-6">
                      <EmptyState title="No transport fee rules configured" icon={Wallet} />
                    </div>
                  ) : (
                    <TableWrap>
                      <table className="w-full min-w-[520px] border-collapse text-sm">
                        <thead>
                          <tr>
                            <Th>Route</Th>
                            <Th>Mode / Freq</Th>
                            <Th>Amount</Th>
                            <Th>Approval</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.feeRules.map((fr) => (
                            <tr key={fr.id}>
                              <Td className="mono text-xs font-semibold">{fr.route_name}</Td>
                              <Td className="text-xs">
                                {fr.transport_mode} · {fr.frequency}
                              </Td>
                              <Td className="mono text-xs">{formatInr(fr.amount_inr)}</Td>
                              <Td>
                                <StatusPill status={fr.school_approved ? "approved" : "pending"}>
                                  {fr.school_approved ? "Approved" : "Configurable Sample"}
                                </StatusPill>
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                </SectionCard>
              </div>

              <SectionCard
                title="Operational Reports & CSV Exports"
                description="All 10 transport reports generated directly from live repository tables."
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {TRANSPORT_REPORT_CATALOG.map((rep) => (
                    <div
                      key={rep.key}
                      className="flex flex-col justify-between gap-3 rounded-[12px] border border-line bg-paper-2/50 p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <ClipboardList className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                          {rep.label}
                        </div>
                        <p className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                          {rep.description}
                        </p>
                      </div>
                      <GhostButton
                        disabled={!canReports}
                        className="w-full justify-center py-1.5 text-xs"
                        onClick={() => handleExport(rep.key)}
                      >
                        <Download className="h-3.5 w-3.5" /> Export CSV
                      </GhostButton>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          )}

          {tab === "settings" && (
            <SectionCard
              title="Transport Configuration & Policy Controls"
              description="Keep school-specific transport policies configurable until formally approved. Client-side permissions are dev-stage checks pending backend enforcement."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Compliance Expiry Alert Window (days)">
                  <TextInput
                    type="number"
                    min={1}
                    max={180}
                    value={cfgAlertDays}
                    onChange={(e) => setCfgAlertDays(e.target.value)}
                    disabled={!canConfig}
                  />
                </Field>
                <Field label="GPS Provider Boundary Mode">
                  <Select
                    value={cfgGpsMode}
                    onChange={(e) =>
                      setCfgGpsMode(e.target.value as TransportConfig["gps_provider_mode"])
                    }
                    disabled={!canConfig}
                  >
                    <option value="hardware_pending">Hardware Pending (No Live Coords)</option>
                    <option value="driver_phone">Driver Phone Fallback</option>
                    <option value="disabled">Disabled</option>
                    <option value="demo_simulated">Demo / Simulated (Non-Operational)</option>
                  </Select>
                </Field>
                <Field label="Notification Delivery Mode">
                  <Select
                    value={cfgNotifMode}
                    onChange={(e) =>
                      setCfgNotifMode(
                        e.target.value as TransportConfig["notification_delivery_mode"],
                      )
                    }
                    disabled={!canConfig}
                  >
                    <option value="in_app_local">In-App Local Preview</option>
                    <option value="prepared_external">Prepared (External SMS/Push Pending)</option>
                  </Select>
                </Field>
                <div className="flex flex-col justify-center gap-2 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={cfgHardCap}
                      onChange={(e) => setCfgHardCap(e.target.checked)}
                      disabled={!canConfig}
                    />
                    Enforce vehicle seating capacity hard limit
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={cfgAutoFee}
                      onChange={(e) => setCfgAutoFee(e.target.checked)}
                      disabled={!canConfig}
                    />
                    Auto-sync student fee obligations with Finance
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={cfgAutoWithdraw}
                      onChange={(e) => setCfgAutoWithdraw(e.target.checked)}
                      disabled={!canConfig}
                    />
                    Auto-deactivate allocations on student withdrawal/transfer
                  </label>
                </div>
              </div>
              {canConfig && (
                <div className="mt-5">
                  <PrimaryButton loading={saveCfgMut.isPending} onClick={() => saveCfgMut.mutate()}>
                    Save Transport Settings
                  </PrimaryButton>
                </div>
              )}
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
