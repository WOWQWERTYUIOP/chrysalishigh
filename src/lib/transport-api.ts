import { erpRepo } from "@/lib/storage/repository";
import { makeUuid, ORG_ID } from "@/lib/storage/seed";
import { hasRolePermission } from "@/lib/permissions";
import { saveTransportFeeRule, syncStudentTransportObligation } from "@/lib/finance-api";
import { evaluateGpsTrackingStatus, type GpsTrackingStatus } from "@/lib/transport-gps-adapter";
import type {
  AppRole,
  HrEmployee,
  PermissionKey,
  StudentFeeObligation,
  StudentRow,
  TransportConfig,
  TransportCrewAssignment,
  TransportDirection,
  TransportFeeRule,
  TransportGpsSnapshot,
  TransportIncident,
  TransportMaintenanceLog,
  TransportRoute,
  TransportRouteChangeRequest,
  TransportServiceMode,
  TransportStop,
  TransportStudentAllocation,
  TransportTrip,
  TransportTripAttendance,
  TransportTripStatus,
  TransportVehicle,
} from "@/lib/storage/types";

export const transportQk = {
  all: ["transport"] as const,
  overview: (userId?: string | null, branchId?: string | null) =>
    ["transport", "overview", userId ?? "anon", branchId ?? "all"] as const,
};

export interface TransportActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

export function normalizeRouteCode(raw: string | null | undefined): string {
  if (!raw) return "";
  const prefix = raw.split("·")[0]?.trim() ?? raw.trim();
  const m = prefix.match(/^R-0*(\d+)$/i);
  if (m) return `R-${Number(m[1])}`;
  return prefix.toUpperCase();
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowTimeHHMM(): string {
  return new Date().toTimeString().slice(0, 5);
}

function parseMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || !/^\d{1,2}:\d{2}$/.test(hhmm.trim())) return null;
  const [h, m] = hhmm.trim().split(":").map(Number);
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function computeDelayMinutes(
  scheduled: string | null | undefined,
  actual: string | null | undefined,
): number {
  const s = parseMinutes(scheduled);
  const a = parseMinutes(actual);
  if (s === null || a === null) return 0;
  return Math.max(0, a - s);
}

function assertTransportActor(opts: {
  actor?: TransportActorContext;
  permission: PermissionKey | PermissionKey[];
  branchId?: string | null;
}): { userId: string; roles: AppRole[]; actorName: string } {
  const userId =
    opts.actor?.userId !== undefined ? opts.actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for Transport Management operations.");
  }
  const roles = opts.actor?.roles ?? erpRepo.getUserRoles(userId);
  const perms = Array.isArray(opts.permission) ? opts.permission : [opts.permission];
  const allowed = roles.includes("system_admin") || perms.some((p) => hasRolePermission(roles, p));
  if (!allowed) {
    throw new Error(`Forbidden: requires permission (${perms.join(" or ")}).`);
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(userId) !== null) {
        throw new Error("Forbidden: organisation-wide transport access required.");
      }
    } else if (!erpRepo.canAccessBranch(userId, opts.branchId)) {
      throw new Error("Forbidden: cross-branch transport access denied.");
    }
  }
  const profile = erpRepo.getProfile(userId);
  const user = erpRepo.getDatabase().users.find((u) => u.id === userId);
  return {
    userId,
    roles,
    actorName: profile?.full_name ?? user?.email ?? "Transport Staff",
  };
}

function resolveBranchScope(userId: string, branchId?: string | null): string[] | null {
  const auth = erpRepo.getAuthorizedBranchIds(userId);
  if (branchId && branchId !== "all") {
    if (auth !== null && !auth.includes(branchId)) {
      throw new Error("Forbidden: requested campus branch is outside your scope.");
    }
    return [branchId];
  }
  return auth;
}

function inScope(branchId: string, scope: string[] | null): boolean {
  return scope === null || scope.includes(branchId);
}

/* ---------------- Notifications (Local / Prepared External Mode) ---------------- */

export function emitTransportNotification(input: {
  branchId: string;
  targetRoles?: AppRole[];
  userId?: string | null;
  title: string;
  message: string;
  entityId?: string | null;
  linkTo?: string;
}): void {
  const cfg = getEffectiveTransportConfig(input.branchId);
  const modeNote =
    cfg.notification_delivery_mode === "prepared_external"
      ? " [Prepared — External SMS/Push pending backend]"
      : " [In-app local preview]";
  erpRepo.updateDatabase((db) => {
    (db.tables.notifications ??= []).unshift({
      id: makeUuid(),
      branch_id: input.branchId,
      user_id: input.userId ?? null,
      target_roles: input.targetRoles ?? ["campus_admin", "transport_admin", "system_admin"],
      category: "transport",
      title: input.title,
      message: `${input.message}${modeNote}`,
      link_to: input.linkTo ?? "/staff-portal/transport",
      entity_id: input.entityId ?? null,
      read_by: [],
      created_at: new Date().toISOString(),
    });
  });
}

/* ---------------- Configuration ---------------- */

export function getEffectiveTransportConfig(branchId?: string | null): TransportConfig {
  const db = erpRepo.getDatabase();
  const list = db.tables.transport_configs ?? [];
  const branchCfg = branchId ? list.find((c) => c.branch_id === branchId) : undefined;
  const orgCfg = list.find((c) => c.branch_id === null) ?? list[0];
  if (branchCfg) return branchCfg;
  if (orgCfg) return orgCfg;
  return {
    id: "tcfg-org-default",
    organisation_id: db.organisation?.id || ORG_ID,
    branch_id: null,
    compliance_alert_days: 30,
    enforce_capacity_hard_limit: true,
    allow_route_change_requests: true,
    auto_sync_student_fee_obligations: true,
    auto_deactivate_on_withdrawal: true,
    gps_provider_mode: "hardware_pending",
    gps_freshness_threshold_seconds: 120,
    notification_delivery_mode: "in_app_local",
    notify_on_delay: true,
    notify_on_cancellation: true,
    notify_on_breakdown: true,
    notify_on_route_change: true,
    notify_on_allocation_change: true,
    school_approved: false,
    updated_by: "Default",
    updated_at: new Date().toISOString(),
  };
}

export function saveTransportConfig(
  input: Partial<Omit<TransportConfig, "id" | "organisation_id" | "updated_by" | "updated_at">> & {
    branch_id?: string | null;
  },
  actorCtx?: TransportActorContext,
): TransportConfig {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_configure_policies",
    branchId: input.branch_id ?? null,
  });
  const now = new Date().toISOString();
  const db = erpRepo.getDatabase();
  const current = getEffectiveTransportConfig(input.branch_id ?? null);
  const targetBranchId = input.branch_id ?? null;
  const existing = (db.tables.transport_configs ?? []).find(
    (c) => (c.branch_id ?? null) === targetBranchId,
  );
  const row: TransportConfig = {
    ...current,
    ...input,
    id: existing?.id ?? (targetBranchId ? `tcfg-${targetBranchId.slice(-6)}` : "tcfg-org-default"),
    organisation_id: db.organisation?.id || ORG_ID,
    branch_id: targetBranchId,
    compliance_alert_days: Math.max(
      1,
      Math.min(180, Math.floor(input.compliance_alert_days ?? current.compliance_alert_days)),
    ),
    gps_freshness_threshold_seconds: Math.max(
      30,
      Math.min(
        3600,
        Math.floor(
          input.gps_freshness_threshold_seconds ?? current.gps_freshness_threshold_seconds,
        ),
      ),
    ),
    updated_by: actor.actorName,
    updated_at: now,
  };
  erpRepo.updateDatabase((draft) => {
    const list = (draft.tables.transport_configs ??= []);
    const idx = list.findIndex((c) => c.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
  });
  erpRepo.recordAuditLog({
    branch_id: targetBranchId,
    module: "transport",
    entity_type: "transport_config",
    entity_id: row.id,
    action: "transport_config_updated",
    summary: `Updated transport settings (capacity hard limit: ${row.enforce_capacity_hard_limit ? "ON" : "OFF"}, GPS mode: ${row.gps_provider_mode}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

/* ---------------- Fleet Management ---------------- */

export function listVehicles(opts?: {
  branchId?: string | null;
  actor?: TransportActorContext;
}): TransportVehicle[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: [
      "transport_view",
      "transport_manage_fleet",
      "transport_manage_routes",
      "transport_view_reports",
    ],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  return (erpRepo.getDatabase().tables.transport_vehicles ?? [])
    .filter((v) => inScope(v.campus_id, scope))
    .sort((a, b) => a.vehicle_code.localeCompare(b.vehicle_code));
}

export function saveVehicle(
  input: Omit<TransportVehicle, "id" | "created_at" | "updated_at"> & { id?: string },
  actorCtx?: TransportActorContext,
): TransportVehicle {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_fleet",
    branchId: input.campus_id,
  });
  if (!input.registration_no.trim()) throw new Error("Vehicle registration number is required.");
  if (!input.vehicle_code.trim()) throw new Error("Vehicle code is required.");
  if (!Number.isFinite(input.seating_capacity) || input.seating_capacity < 1) {
    throw new Error("Seating capacity must be at least 1.");
  }

  const dbSnap = erpRepo.getDatabase();
  const regNorm = input.registration_no.trim().toUpperCase();
  const dupeReg = (dbSnap.tables.transport_vehicles ?? []).find(
    (v) => v.registration_no.trim().toUpperCase() === regNorm && v.id !== input.id,
  );
  if (dupeReg) {
    throw new Error(
      `Registration number ${regNorm} is already registered to ${dupeReg.vehicle_code}.`,
    );
  }

  const now = new Date().toISOString();
  const existing = input.id
    ? (dbSnap.tables.transport_vehicles ?? []).find((v) => v.id === input.id)
    : undefined;
  const row: TransportVehicle = {
    ...input,
    id: existing?.id ?? `veh-${makeUuid().slice(0, 8)}`,
    vehicle_code: input.vehicle_code.trim().toUpperCase(),
    registration_no: regNorm,
    make_model: input.make_model.trim(),
    seating_capacity: Math.floor(input.seating_capacity),
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_vehicles ??= []);
    const idx = list.findIndex((v) => v.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
  });
  erpRepo.recordAuditLog({
    branch_id: row.campus_id,
    module: "transport",
    entity_type: "transport_vehicle",
    entity_id: row.id,
    action: existing ? "vehicle_updated" : "vehicle_created",
    summary: `${existing ? "Updated" : "Registered"} vehicle ${row.vehicle_code} (${row.registration_no}, ${row.seating_capacity} seats, ${row.operational_status}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

export function listMaintenanceLogs(opts?: {
  branchId?: string | null;
  vehicleId?: string | null;
  actor?: TransportActorContext;
}): TransportMaintenanceLog[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_fleet", "transport_view_reports"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  return (erpRepo.getDatabase().tables.transport_maintenance_logs ?? [])
    .filter(
      (m) => inScope(m.branch_id, scope) && (!opts?.vehicleId || m.vehicle_id === opts.vehicleId),
    )
    .sort(
      (a, b) =>
        b.service_date.localeCompare(a.service_date) || b.created_at.localeCompare(a.created_at),
    );
}

export function saveMaintenanceLog(
  input: Omit<TransportMaintenanceLog, "id" | "recorded_by" | "created_at"> & { id?: string },
  actorCtx?: TransportActorContext,
): TransportMaintenanceLog {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_fleet",
    branchId: input.branch_id,
  });
  if (!input.summary.trim()) throw new Error("Maintenance summary is required.");
  if (input.cost_inr < 0) throw new Error("Cost cannot be negative.");
  const now = new Date().toISOString();
  const row: TransportMaintenanceLog = {
    ...input,
    id: input.id ?? `tmnt-${makeUuid().slice(0, 8)}`,
    summary: input.summary.trim(),
    cost_inr: Math.round(input.cost_inr * 100) / 100,
    recorded_by: actor.actorName,
    created_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_maintenance_logs ??= []);
    const idx = list.findIndex((m) => m.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.unshift(row);

    const veh = (db.tables.transport_vehicles ?? []).find((v) => v.id === row.vehicle_id);
    if (veh) {
      if (row.next_due_date) veh.next_service_due_date = row.next_due_date;
      if (
        row.odometer_km !== null &&
        (veh.odometer_km === null || row.odometer_km > veh.odometer_km)
      ) {
        veh.odometer_km = row.odometer_km;
      }
      if (row.log_type === "breakdown" && row.status !== "completed") {
        veh.operational_status = "under_maintenance";
      }
      veh.updated_at = now;
    }
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    module: "transport",
    entity_type: "transport_maintenance",
    entity_id: row.id,
    action: "maintenance_logged",
    summary: `Logged ${row.log_type} (${row.status}) for vehicle ${row.vehicle_id}: ${row.summary}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

/* ---------------- Compliance Expiry Alerts ---------------- */

export interface TransportComplianceAlert {
  id: string;
  branchId: string;
  source: "vehicle" | "crew_hr";
  entityId: string;
  entityLabel: string;
  documentType: string;
  expiryDate: string;
  daysRemaining: number;
  severity: "expired" | "expiring_soon";
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const f = Date.parse(`${fromIso}T00:00:00Z`);
  const t = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((t - f) / (24 * 60 * 60 * 1000));
}

export function getComplianceExpiryAlerts(opts?: {
  branchId?: string | null;
  referenceDate?: string;
  alertWindowDays?: number;
  actor?: TransportActorContext;
}): TransportComplianceAlert[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_fleet", "transport_view_reports"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  const db = erpRepo.getDatabase();
  const refDate = opts?.referenceDate ?? todayIso();
  const alerts: TransportComplianceAlert[] = [];

  for (const v of db.tables.transport_vehicles ?? []) {
    if (!inScope(v.campus_id, scope) || v.operational_status === "retired") continue;
    const windowDays =
      opts?.alertWindowDays ?? getEffectiveTransportConfig(v.campus_id).compliance_alert_days;
    const checks: Array<[string, string | null]> = [
      ["Insurance", v.insurance_expiry],
      ["Fitness Certificate", v.fitness_expiry],
      ["PUC Certificate", v.puc_expiry],
      ["Permit", v.permit_expiry],
      ["Registration", v.registration_expiry],
      ["Next Service Due", v.next_service_due_date],
    ];
    for (const [docType, exp] of checks) {
      if (!exp) continue;
      const days = daysBetweenIso(refDate, exp.slice(0, 10));
      if (days <= windowDays) {
        alerts.push({
          id: `comp-veh-${v.id}-${docType.toLowerCase().replace(/\s+/g, "-")}`,
          branchId: v.campus_id,
          source: "vehicle",
          entityId: v.id,
          entityLabel: `${v.vehicle_code} (${v.registration_no})`,
          documentType: docType,
          expiryDate: exp.slice(0, 10),
          daysRemaining: days,
          severity: days < 0 ? "expired" : "expiring_soon",
        });
      }
    }
  }

  for (const emp of db.tables.hr_employees ?? []) {
    if (!emp.transport_meta || !inScope(emp.branch_id, scope)) continue;
    const windowDays =
      opts?.alertWindowDays ?? getEffectiveTransportConfig(emp.branch_id).compliance_alert_days;
    const checks: Array<[string, string | null | undefined]> = [
      ["Driving Licence", emp.transport_meta.licence_expiry],
      ["Medical Clearance", emp.transport_meta.medical_clearance_expiry],
      ["Safety Training", emp.transport_meta.safety_training_expiry],
    ];
    for (const [docType, exp] of checks) {
      if (!exp) continue;
      const days = daysBetweenIso(refDate, exp.slice(0, 10));
      if (days <= windowDays) {
        alerts.push({
          id: `comp-emp-${emp.id}-${docType.toLowerCase().replace(/\s+/g, "-")}`,
          branchId: emp.branch_id,
          source: "crew_hr",
          entityId: emp.id,
          entityLabel: `${emp.full_name} (${emp.employee_no})`,
          documentType: docType,
          expiryDate: exp.slice(0, 10),
          daysRemaining: days,
          severity: days < 0 ? "expired" : "expiring_soon",
        });
      }
    }
  }

  return alerts.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

/* ---------------- Routes & Stops Management ---------------- */

export interface RouteCapacitySummary {
  route: TransportRoute;
  vehicle: TransportVehicle | null;
  stopsCount: number;
  effectiveCapacity: number | null;
  allocatedCount: number;
  availableSeats: number | null;
  occupancyPct: number | null;
  overcapacity: boolean;
  driverAssignment: TransportCrewAssignment | null;
  driverEmployee: HrEmployee | null;
  attendantAssignment: TransportCrewAssignment | null;
  attendantEmployee: HrEmployee | null;
}

export function computeRouteCapacitySummaries(opts?: {
  branchId?: string | null;
  includeInactive?: boolean;
}): RouteCapacitySummary[] {
  const db = erpRepo.getDatabase();
  const routes = (db.tables.transport_routes ?? []).filter(
    (r) =>
      (!opts?.branchId || opts.branchId === "all" || r.branch_id === opts.branchId) &&
      (opts?.includeInactive ? true : r.active),
  );
  const vehMap = new Map((db.tables.transport_vehicles ?? []).map((v) => [v.id, v]));
  const empMap = new Map((db.tables.hr_employees ?? []).map((e) => [e.id, e]));
  const allocs = db.tables.transport_student_allocations ?? [];
  const stops = db.tables.transport_stops ?? [];
  const crew = (db.tables.transport_crew_assignments ?? []).filter((c) => c.active);

  return routes
    .map((route) => {
      const vehicle = route.vehicle_id ? (vehMap.get(route.vehicle_id) ?? null) : null;
      const effectiveCapacity = route.capacity_override ?? vehicle?.seating_capacity ?? null;
      const allocatedCount = allocs.filter(
        (a) => a.route_id === route.id && a.status === "active",
      ).length;
      const availableSeats =
        effectiveCapacity !== null ? Math.max(0, effectiveCapacity - allocatedCount) : null;
      const occupancyPct =
        effectiveCapacity !== null && effectiveCapacity > 0
          ? Math.round((allocatedCount / effectiveCapacity) * 1000) / 10
          : null;
      const driverAssignment =
        crew.find((c) => c.route_id === route.id && c.role === "Driver") ?? null;
      const attendantAssignment =
        crew.find((c) => c.route_id === route.id && c.role === "Bus Attendant") ?? null;

      return {
        route,
        vehicle,
        stopsCount: stops.filter((s) => s.route_id === route.id && s.active).length,
        effectiveCapacity,
        allocatedCount,
        availableSeats,
        occupancyPct,
        overcapacity: effectiveCapacity !== null && allocatedCount > effectiveCapacity,
        driverAssignment,
        driverEmployee: driverAssignment
          ? (empMap.get(driverAssignment.employee_id) ?? null)
          : null,
        attendantAssignment,
        attendantEmployee: attendantAssignment
          ? (empMap.get(attendantAssignment.employee_id) ?? null)
          : null,
      };
    })
    .sort((a, b) => a.route.route_code.localeCompare(b.route.route_code));
}

export function listRoutes(opts?: {
  branchId?: string | null;
  includeInactive?: boolean;
  actor?: TransportActorContext;
}): RouteCapacitySummary[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: [
      "transport_view",
      "transport_manage_routes",
      "transport_manage_allocations",
      "transport_view_reports",
    ],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  return computeRouteCapacitySummaries({ includeInactive: opts?.includeInactive }).filter((s) =>
    inScope(s.route.branch_id, scope),
  );
}

export function saveRoute(
  input: Omit<TransportRoute, "id" | "created_at" | "updated_at"> & { id?: string },
  actorCtx?: TransportActorContext,
): TransportRoute {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_routes",
    branchId: input.branch_id,
  });
  if (!input.route_code.trim()) throw new Error("Route code is required.");
  if (!input.route_name.trim()) throw new Error("Route name is required.");

  const dbSnap = erpRepo.getDatabase();
  const codeNorm = normalizeRouteCode(input.route_code);
  const existing = input.id
    ? (dbSnap.tables.transport_routes ?? []).find((r) => r.id === input.id)
    : undefined;
  const dupe = (dbSnap.tables.transport_routes ?? []).find(
    (r) =>
      r.branch_id === input.branch_id &&
      normalizeRouteCode(r.route_code) === codeNorm &&
      r.id !== input.id &&
      r.direction === input.direction,
  );
  if (dupe) {
    throw new Error(`Route ${codeNorm} (${input.direction}) already exists for this branch.`);
  }
  if (input.vehicle_id) {
    const veh = (dbSnap.tables.transport_vehicles ?? []).find((v) => v.id === input.vehicle_id);
    if (!veh) throw new Error("Assigned vehicle not found.");
    if (veh.campus_id !== input.branch_id) {
      throw new Error("Vehicle must belong to the same campus branch as the route.");
    }
  }

  const now = new Date().toISOString();
  const row: TransportRoute = {
    ...input,
    id: existing?.id ?? `rt-${makeUuid().slice(0, 8)}`,
    route_code: codeNorm,
    route_name: input.route_name.trim(),
    created_at: existing?.created_at ?? now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_routes ??= []);
    const idx = list.findIndex((r) => r.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
    // Keep student allocations' vehicle_id & route_code aligned when route changes
    for (const a of db.tables.transport_student_allocations ?? []) {
      if (a.route_id === row.id && a.status === "active") {
        a.route_code = row.route_code;
        a.vehicle_id = row.vehicle_id;
        a.updated_at = now;
      }
    }
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    module: "transport",
    entity_type: "transport_route",
    entity_id: row.id,
    action: existing ? "route_updated" : "route_created",
    summary: `${existing ? "Updated" : "Created"} route ${row.route_code} · ${row.route_name} (${row.direction}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  if (existing && getEffectiveTransportConfig(row.branch_id).notify_on_route_change) {
    emitTransportNotification({
      branchId: row.branch_id,
      targetRoles: ["student", "parent", "teacher", "campus_admin", "transport_admin"],
      title: `Route ${row.route_code} Updated`,
      message: `${row.route_name} schedule or vehicle updated effective ${row.effective_from}.`,
      entityId: row.id,
    });
  }
  return row;
}

export function listStops(routeId: string, actorCtx?: TransportActorContext): TransportStop[] {
  const db = erpRepo.getDatabase();
  const route = (db.tables.transport_routes ?? []).find((r) => r.id === routeId);
  if (!route) return [];
  assertTransportActor({
    actor: actorCtx,
    permission: ["transport_view", "transport_manage_routes", "transport_manage_allocations"],
    branchId: route.branch_id,
  });
  return (db.tables.transport_stops ?? [])
    .filter((s) => s.route_id === routeId)
    .sort((a, b) => a.sequence_order - b.sequence_order);
}

export function saveStop(
  input: Omit<TransportStop, "id" | "updated_at"> & { id?: string },
  actorCtx?: TransportActorContext,
): TransportStop {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_routes",
    branchId: input.branch_id,
  });
  if (!input.stop_name.trim()) throw new Error("Stop name is required.");
  const now = new Date().toISOString();
  const row: TransportStop = {
    ...input,
    id: input.id ?? `stp-${makeUuid().slice(0, 8)}`,
    stop_name: input.stop_name.trim(),
    sequence_order: Math.max(1, Math.floor(input.sequence_order || 1)),
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_stops ??= []);
    const idx = list.findIndex((s) => s.id === row.id);
    if (idx >= 0) list[idx] = row;
    else list.push(row);
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    module: "transport",
    entity_type: "transport_route",
    entity_id: row.route_id,
    action: input.id ? "stop_updated" : "stop_added",
    summary: `${input.id ? "Updated" : "Added"} stop "${row.stop_name}" (#${row.sequence_order}) on route ${row.route_id}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

export function reorderRouteStops(
  routeId: string,
  orderedStopIds: string[],
  actorCtx?: TransportActorContext,
): TransportStop[] {
  const dbSnap = erpRepo.getDatabase();
  const route = (dbSnap.tables.transport_routes ?? []).find((r) => r.id === routeId);
  if (!route) throw new Error("Route not found.");
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_routes",
    branchId: route.branch_id,
  });
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    const orderMap = new Map(orderedStopIds.map((id, idx) => [id, idx + 1]));
    for (const s of db.tables.transport_stops ?? []) {
      if (s.route_id === routeId && orderMap.has(s.id)) {
        s.sequence_order = orderMap.get(s.id)!;
        s.updated_at = now;
      }
    }
  });
  erpRepo.recordAuditLog({
    branch_id: route.branch_id,
    module: "transport",
    entity_type: "transport_route",
    entity_id: routeId,
    action: "stops_reordered",
    summary: `Reordered ${orderedStopIds.length} stops on route ${route.route_code}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return (erpRepo.getDatabase().tables.transport_stops ?? [])
    .filter((s) => s.route_id === routeId)
    .sort((a, b) => a.sequence_order - b.sequence_order);
}

/* ---------------- HRMS-Integrated Driver & Attendant Management ---------------- */

export function listEligibleTransportEmployees(opts?: {
  branchId?: string | null;
  actor?: TransportActorContext;
}): HrEmployee[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_routes", "transport_manage_trips"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  const activeStatuses = new Set(["active", "probation", "on_leave"]);
  return (erpRepo.getDatabase().tables.hr_employees ?? [])
    .filter((e) => inScope(e.branch_id, scope) && activeStatuses.has(e.status))
    .sort((a, b) => {
      const aTrans = a.transport_meta ? 0 : 1;
      const bTrans = b.transport_meta ? 0 : 1;
      return aTrans - bTrans || a.full_name.localeCompare(b.full_name);
    });
}

export function listCrewAssignments(opts?: {
  branchId?: string | null;
  routeId?: string | null;
  includeInactive?: boolean;
  actor?: TransportActorContext;
}): Array<TransportCrewAssignment & { employee: HrEmployee | null; route: TransportRoute | null }> {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_routes", "transport_view_reports"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  const db = erpRepo.getDatabase();
  const empMap = new Map((db.tables.hr_employees ?? []).map((e) => [e.id, e]));
  const routeMap = new Map((db.tables.transport_routes ?? []).map((r) => [r.id, r]));
  return (db.tables.transport_crew_assignments ?? [])
    .filter(
      (c) =>
        inScope(c.branch_id, scope) &&
        (!opts?.routeId || c.route_id === opts.routeId) &&
        (opts?.includeInactive ? true : c.active),
    )
    .map((c) => ({
      ...c,
      employee: empMap.get(c.employee_id) ?? null,
      route: routeMap.get(c.route_id) ?? null,
    }))
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from));
}

export function assignCrewMember(
  input: {
    branch_id: string;
    employee_id: string; // Strictly references hr_employees.id — NO duplicate employee creation
    route_id: string;
    role: TransportCrewAssignment["role"];
    shift: TransportCrewAssignment["shift"];
    effective_from: string;
    notes?: string | null;
    licence_number?: string | null;
    licence_expiry?: string | null;
    medical_clearance_expiry?: string | null;
  },
  actorCtx?: TransportActorContext,
): TransportCrewAssignment {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_routes",
    branchId: input.branch_id,
  });
  const dbSnap = erpRepo.getDatabase();
  const emp = (dbSnap.tables.hr_employees ?? []).find((e) => e.id === input.employee_id);
  if (!emp) {
    throw new Error("HRMS employee record not found. Create the employee in HRMS first.");
  }
  const route = (dbSnap.tables.transport_routes ?? []).find((r) => r.id === input.route_id);
  if (!route) throw new Error("Transport route not found.");
  if (route.branch_id !== input.branch_id) {
    throw new Error("Route does not belong to the selected campus branch.");
  }

  const now = new Date().toISOString();
  const row: TransportCrewAssignment = {
    id: `tcrew-${makeUuid().slice(0, 8)}`,
    branch_id: input.branch_id,
    employee_id: emp.id,
    route_id: route.id,
    vehicle_id: route.vehicle_id,
    role: input.role,
    shift: input.shift,
    effective_from: input.effective_from || todayIso(),
    effective_to: null,
    active: true,
    notes: input.notes ?? null,
    assigned_by: actor.actorName,
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_crew_assignments ??= []);
    // End prior active assignment for the same route + role + shift
    for (const prev of list) {
      if (
        prev.active &&
        prev.route_id === route.id &&
        prev.role === input.role &&
        (prev.shift === input.shift || prev.shift === "both" || input.shift === "both")
      ) {
        prev.active = false;
        prev.effective_to = row.effective_from;
        prev.updated_at = now;
      }
    }
    list.unshift(row);

    // Sync HRMS employee transport_meta (single source of truth!)
    const targetEmp = (db.tables.hr_employees ?? []).find((e) => e.id === emp.id);
    if (targetEmp) {
      const veh = route.vehicle_id
        ? (db.tables.transport_vehicles ?? []).find((v) => v.id === route.vehicle_id)
        : undefined;
      targetEmp.transport_meta = {
        ...(targetEmp.transport_meta ?? {}),
        transport_role: input.role,
        assigned_route_code: route.route_code,
        assigned_vehicle_no: veh?.registration_no ?? null,
        ...(input.licence_number !== undefined ? { licence_number: input.licence_number } : {}),
        ...(input.licence_expiry !== undefined ? { licence_expiry: input.licence_expiry } : {}),
        ...(input.medical_clearance_expiry !== undefined
          ? { medical_clearance_expiry: input.medical_clearance_expiry }
          : {}),
      };
      targetEmp.updated_at = now;
    }
  });

  erpRepo.recordAuditLog({
    branch_id: input.branch_id,
    module: "transport",
    entity_type: "transport_crew",
    entity_id: row.id,
    action: "crew_assigned",
    summary: `Assigned HRMS employee ${emp.full_name} (${emp.employee_no}) as ${input.role} on route ${route.route_code}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

export function endCrewAssignment(
  assignmentId: string,
  effectiveTo?: string,
  actorCtx?: TransportActorContext,
): void {
  const existing = (erpRepo.getDatabase().tables.transport_crew_assignments ?? []).find(
    (c) => c.id === assignmentId,
  );
  if (!existing) throw new Error("Crew assignment not found.");
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_routes",
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.transport_crew_assignments ?? []).find((c) => c.id === assignmentId);
    if (!row) return;
    row.active = false;
    row.effective_to = effectiveTo ?? todayIso();
    row.updated_at = now;
  });
  erpRepo.recordAuditLog({
    branch_id: existing.branch_id,
    module: "transport",
    entity_type: "transport_crew",
    entity_id: assignmentId,
    action: "crew_assignment_ended",
    summary: `Ended crew assignment (${existing.role}) on route ${existing.route_id}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
}

/* ---------------- Student Transport Allocations & Route Change Requests ---------------- */

export function detectSiblingsForStudent(studentId: string): StudentRow[] {
  const db = erpRepo.getDatabase();
  const target = (db.tables.students ?? []).find((s) => s.id === studentId);
  if (!target) return [];
  const fPhone = target.father_phone?.replace(/\D/g, "") ?? "";
  const mPhone = target.mother_phone?.replace(/\D/g, "") ?? "";
  if (fPhone.length < 7 && mPhone.length < 7) return [];
  return (db.tables.students ?? []).filter((s) => {
    if (s.id === target.id) return false;
    const sf = s.father_phone?.replace(/\D/g, "") ?? "";
    const sm = s.mother_phone?.replace(/\D/g, "") ?? "";
    return (
      (fPhone.length >= 7 && (sf === fPhone || sm === fPhone)) ||
      (mPhone.length >= 7 && (sf === mPhone || sm === mPhone))
    );
  });
}

export interface EnrichedStudentAllocation extends TransportStudentAllocation {
  student: StudentRow | null;
  route: TransportRoute | null;
  pickupStopName: string | null;
  dropStopName: string | null;
  vehicleNo: string | null;
  siblingNames: string[];
  transportFeeStatus: "paid" | "partial" | "pending" | "no_rule";
  transportFeeOutstandingInr: number;
}

export function listStudentAllocations(opts?: {
  branchId?: string | null;
  routeId?: string | null;
  status?: TransportStudentAllocation["status"] | "all";
  actor?: TransportActorContext;
}): EnrichedStudentAllocation[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_allocations", "transport_view_reports"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  const db = erpRepo.getDatabase();
  const stuMap = new Map((db.tables.students ?? []).map((s) => [s.id, s]));
  const routeMap = new Map((db.tables.transport_routes ?? []).map((r) => [r.id, r]));
  const stopMap = new Map((db.tables.transport_stops ?? []).map((s) => [s.id, s]));
  const vehMap = new Map((db.tables.transport_vehicles ?? []).map((v) => [v.id, v]));
  const obligations = db.tables.student_fee_obligations ?? [];

  return (db.tables.transport_student_allocations ?? [])
    .filter(
      (a) =>
        inScope(a.branch_id, scope) &&
        (!opts?.routeId || a.route_id === opts.routeId) &&
        (!opts?.status || opts.status === "all" || a.status === opts.status),
    )
    .map((a) => {
      const student = stuMap.get(a.student_id) ?? null;
      const route = routeMap.get(a.route_id) ?? null;
      const veh = a.vehicle_id ? vehMap.get(a.vehicle_id) : undefined;
      const trObs = obligations.filter(
        (o) =>
          o.student_id === a.student_id && o.source_type === "transport" && o.status === "active",
      );
      let due = 0;
      let paid = 0;
      for (const ob of trObs) {
        for (const inst of ob.installments) {
          due += Math.max(0, inst.amount_inr - inst.concession_inr - inst.adjusted_inr);
          paid += inst.paid_inr;
        }
      }
      const outstanding = Math.max(0, Math.round((due - paid) * 100) / 100);
      const transportFeeStatus: EnrichedStudentAllocation["transportFeeStatus"] =
        trObs.length === 0
          ? "no_rule"
          : outstanding <= 0
            ? "paid"
            : paid > 0
              ? "partial"
              : "pending";
      return {
        ...a,
        student,
        route,
        pickupStopName: a.pickup_stop_id
          ? (stopMap.get(a.pickup_stop_id)?.stop_name ?? null)
          : null,
        dropStopName: a.drop_stop_id ? (stopMap.get(a.drop_stop_id)?.stop_name ?? null) : null,
        vehicleNo: veh?.registration_no ?? null,
        siblingNames: student ? detectSiblingsForStudent(student.id).map((s) => s.full_name) : [],
        transportFeeStatus,
        transportFeeOutstandingInr: outstanding,
      };
    })
    .sort((a, b) => (a.student?.full_name ?? "").localeCompare(b.student?.full_name ?? ""));
}

export function allocateStudentTransport(
  input: {
    student_id: string;
    route_id: string;
    transport_mode: TransportServiceMode;
    pickup_stop_id?: string | null;
    drop_stop_id?: string | null;
    effective_from?: string;
    custom_fee_note?: string | null;
    note?: string;
  },
  actorCtx?: TransportActorContext,
): {
  allocation: TransportStudentAllocation;
  feeSync: { action: string; obligation: StudentFeeObligation | null } | null;
} {
  const dbSnap = erpRepo.getDatabase();
  const student = (dbSnap.tables.students ?? []).find((s) => s.id === input.student_id);
  if (!student) throw new Error("Student not found.");
  if (student.status === "withdrawn" || student.status === "alumni") {
    throw new Error("Cannot allocate transport to a withdrawn or alumni student.");
  }
  const route = (dbSnap.tables.transport_routes ?? []).find((r) => r.id === input.route_id);
  if (!route) throw new Error("Transport route not found.");
  if (!route.active) throw new Error("Cannot allocate student to an inactive route.");

  const stuClass = (dbSnap.tables.classes ?? []).find((c) => c.id === student.class_id);
  const stuBranchId = student.campus_id ?? stuClass?.campus_id ?? route.branch_id;
  if (stuBranchId !== route.branch_id) {
    throw new Error("Student campus does not match the selected transport route campus.");
  }

  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_allocations",
    branchId: route.branch_id,
  });

  // Capacity check (enforce hard limit when configured)
  const cfg = getEffectiveTransportConfig(route.branch_id);
  const vehicle = route.vehicle_id
    ? (dbSnap.tables.transport_vehicles ?? []).find((v) => v.id === route.vehicle_id)
    : undefined;
  const capacity = route.capacity_override ?? vehicle?.seating_capacity ?? null;
  const existingForStudent = (dbSnap.tables.transport_student_allocations ?? []).find(
    (a) => a.student_id === student.id && (a.status === "active" || a.status === "suspended"),
  );
  const otherActiveOnRoute = (dbSnap.tables.transport_student_allocations ?? []).filter(
    (a) => a.route_id === route.id && a.status === "active" && a.student_id !== student.id,
  ).length;
  if (cfg.enforce_capacity_hard_limit && capacity !== null && otherActiveOnRoute >= capacity) {
    throw new Error(
      `Capacity exceeded: Route ${route.route_code} has reached its seating capacity of ${capacity}. Assign a larger vehicle or adjust route capacity first.`,
    );
  }

  const now = new Date().toISOString();
  const effectiveFrom = input.effective_from || todayIso();
  const siblings = detectSiblingsForStudent(student.id);
  const actionKind: TransportStudentAllocation["history"][number]["action"] = existingForStudent
    ? existingForStudent.route_id !== route.id
      ? "route_changed"
      : "updated"
    : "allocated";

  const allocation: TransportStudentAllocation = existingForStudent
    ? {
        ...existingForStudent,
        route_id: route.id,
        route_code: route.route_code,
        vehicle_id: route.vehicle_id,
        transport_mode: input.transport_mode,
        pickup_stop_id:
          input.transport_mode === "Drop"
            ? null
            : (input.pickup_stop_id ?? existingForStudent.pickup_stop_id),
        drop_stop_id:
          input.transport_mode === "Pickup"
            ? null
            : (input.drop_stop_id ?? existingForStudent.drop_stop_id),
        status: "active",
        effective_from: effectiveFrom,
        effective_to: null,
        suspension_reason: null,
        withdrawal_reason: null,
        custom_fee_note: input.custom_fee_note ?? existingForStudent.custom_fee_note,
        sibling_group_hint:
          siblings.length > 0 ? siblings.map((s) => s.full_name).join(", ") : null,
        history: [
          ...existingForStudent.history,
          {
            at: now,
            by: actor.actorName,
            action: actionKind,
            route_code: route.route_code,
            transport_mode: input.transport_mode,
            note:
              input.note ??
              `${actionKind === "route_changed" ? "Changed route" : "Updated allocation"} to ${route.route_code}.`,
          },
        ],
        updated_by: actor.actorName,
        updated_at: now,
      }
    : {
        id: `talloc-${makeUuid().slice(0, 8)}`,
        branch_id: route.branch_id,
        academic_year: student.academic_year || dbSnap.organisation.academic_year || "2026-27",
        student_id: student.id,
        route_id: route.id,
        route_code: route.route_code,
        vehicle_id: route.vehicle_id,
        transport_mode: input.transport_mode,
        pickup_stop_id: input.transport_mode === "Drop" ? null : (input.pickup_stop_id ?? null),
        drop_stop_id: input.transport_mode === "Pickup" ? null : (input.drop_stop_id ?? null),
        status: "active",
        effective_from: effectiveFrom,
        effective_to: null,
        suspension_reason: null,
        withdrawal_reason: null,
        custom_fee_note: input.custom_fee_note ?? null,
        sibling_group_hint:
          siblings.length > 0 ? siblings.map((s) => s.full_name).join(", ") : null,
        history: [
          {
            at: now,
            by: actor.actorName,
            action: "allocated",
            route_code: route.route_code,
            transport_mode: input.transport_mode,
            note: input.note ?? `Allocated to route ${route.route_code} (${input.transport_mode}).`,
          },
        ],
        updated_by: actor.actorName,
        created_at: now,
        updated_at: now,
      };

  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_student_allocations ??= []);
    const idx = list.findIndex((a) => a.id === allocation.id);
    if (idx >= 0) list[idx] = allocation;
    else list.unshift(allocation);

    // Source-of-truth sync to students table so notice-api, staff-portal.students, teacher-portal.students stay consistent!
    const st = db.tables.students.find((s) => s.id === student.id);
    if (st) {
      st.transport_route = route.route_code;
      st.transport_mode = input.transport_mode;
      st.updated_at = now;
    }
  });

  // Sync with central Finance ledger if configured (NO separate transport payment ledger!)
  let feeSync: { action: string; obligation: StudentFeeObligation | null } | null = null;
  if (cfg.auto_sync_student_fee_obligations) {
    try {
      feeSync = syncStudentTransportObligation(
        { studentId: student.id, academicYear: allocation.academic_year },
        { userId: actor.userId, roles: ["system_admin"] },
      );
    } catch {
      feeSync = null;
    }
  }

  erpRepo.recordAuditLog({
    branch_id: route.branch_id,
    module: "transport",
    entity_type: "transport_allocation",
    entity_id: allocation.id,
    action: actionKind === "route_changed" ? "allocation_route_changed" : "student_allocated",
    summary: `${student.full_name} allocated to ${route.route_code} (${input.transport_mode}).`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  if (cfg.notify_on_allocation_change) {
    emitTransportNotification({
      branchId: route.branch_id,
      userId: student.user_id,
      targetRoles: student.user_id ? ["student", "parent"] : ["campus_admin", "transport_admin"],
      title: `Transport Allocation Updated`,
      message: `${student.full_name} is assigned to route ${route.route_code} (${input.transport_mode}) effective ${effectiveFrom}.`,
      entityId: allocation.id,
      linkTo: "/bus",
    });
  }

  return { allocation, feeSync };
}

export function suspendStudentAllocation(
  allocationId: string,
  reason: string,
  actorCtx?: TransportActorContext,
): TransportStudentAllocation {
  const existing = (erpRepo.getDatabase().tables.transport_student_allocations ?? []).find(
    (a) => a.id === allocationId,
  );
  if (!existing) throw new Error("Allocation not found.");
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_allocations",
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  let updated!: TransportStudentAllocation;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.transport_student_allocations ?? []).find((a) => a.id === allocationId);
    if (!row) return;
    row.status = "suspended";
    row.suspension_reason = reason.trim() || "Temporary suspension";
    row.history.push({
      at: now,
      by: actor.actorName,
      action: "suspended",
      route_code: row.route_code,
      transport_mode: row.transport_mode,
      note: row.suspension_reason,
    });
    row.updated_by = actor.actorName;
    row.updated_at = now;
    updated = row;
  });
  erpRepo.recordAuditLog({
    branch_id: existing.branch_id,
    module: "transport",
    entity_type: "transport_allocation",
    entity_id: allocationId,
    action: "allocation_suspended",
    summary: `Suspended transport allocation on ${existing.route_code}: ${reason}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return updated;
}

export function resumeStudentAllocation(
  allocationId: string,
  actorCtx?: TransportActorContext,
): TransportStudentAllocation {
  const existing = (erpRepo.getDatabase().tables.transport_student_allocations ?? []).find(
    (a) => a.id === allocationId,
  );
  if (!existing) throw new Error("Allocation not found.");
  if (existing.status !== "suspended")
    throw new Error("Only suspended allocations can be resumed.");
  return allocateStudentTransport(
    {
      student_id: existing.student_id,
      route_id: existing.route_id,
      transport_mode: existing.transport_mode,
      pickup_stop_id: existing.pickup_stop_id,
      drop_stop_id: existing.drop_stop_id,
      note: "Resumed from temporary suspension.",
    },
    actorCtx,
  ).allocation;
}

export function withdrawStudentAllocation(
  allocationId: string,
  reason: string,
  effectiveTo?: string,
  actorCtx?: TransportActorContext,
): TransportStudentAllocation {
  const existing = (erpRepo.getDatabase().tables.transport_student_allocations ?? []).find(
    (a) => a.id === allocationId,
  );
  if (!existing) throw new Error("Allocation not found.");
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_allocations",
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  const endDate = effectiveTo || todayIso();
  let updated!: TransportStudentAllocation;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.transport_student_allocations ?? []).find((a) => a.id === allocationId);
    if (!row) return;
    row.status = "withdrawn";
    row.effective_to = endDate;
    row.withdrawal_reason = reason.trim() || "Transport withdrawn";
    row.history.push({
      at: now,
      by: actor.actorName,
      action: "withdrawn",
      route_code: null,
      transport_mode: null,
      note: row.withdrawal_reason,
    });
    row.updated_by = actor.actorName;
    row.updated_at = now;
    updated = row;

    const st = db.tables.students.find((s) => s.id === row.student_id);
    if (st) {
      st.transport_route = null;
      st.transport_mode = null;
      st.updated_at = now;
    }
  });

  // Trigger Finance adjustment for unpaid transport fee obligations
  try {
    syncStudentTransportObligation(
      { studentId: existing.student_id, academicYear: existing.academic_year },
      { userId: actor.userId, roles: ["system_admin"] },
    );
  } catch {
    // Best-effort sync
  }

  erpRepo.recordAuditLog({
    branch_id: existing.branch_id,
    module: "transport",
    entity_type: "transport_allocation",
    entity_id: allocationId,
    action: "allocation_withdrawn",
    summary: `Withdrew student transport from ${existing.route_code}: ${reason}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return updated;
}

/**
 * Automatic lifecycle hook called from Student Management when a student is
 * withdrawn, transferred across branches, or marked inactive.
 */
export function handleStudentLifecycleTransportSync(
  studentId: string,
  event: "withdrawn" | "inactive" | "alumni" | "branch_transferred",
  actorName: string,
): void {
  const dbSnap = erpRepo.getDatabase();
  const active = (dbSnap.tables.transport_student_allocations ?? []).filter(
    (a) => a.student_id === studentId && a.status !== "withdrawn",
  );
  if (active.length === 0) return;
  const now = new Date().toISOString();
  const endDate = todayIso();
  erpRepo.updateDatabase((db) => {
    for (const a of db.tables.transport_student_allocations ?? []) {
      if (a.student_id === studentId && a.status !== "withdrawn") {
        a.status = "withdrawn";
        a.effective_to = endDate;
        a.withdrawal_reason = `Auto-deactivated due to student ${event.replace(/_/g, " ")}.`;
        a.history.push({
          at: now,
          by: actorName,
          action: "withdrawn",
          route_code: null,
          transport_mode: null,
          note: a.withdrawal_reason,
        });
        a.updated_by = actorName;
        a.updated_at = now;
      }
    }
    const st = db.tables.students.find((s) => s.id === studentId);
    if (st) {
      st.transport_route = null;
      st.transport_mode = null;
    }
  });
}

export function listRouteChangeRequests(opts?: {
  branchId?: string | null;
  status?: TransportRouteChangeRequest["status"] | "all";
  actor?: TransportActorContext;
}): TransportRouteChangeRequest[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_allocations"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  return (erpRepo.getDatabase().tables.transport_route_change_requests ?? [])
    .filter(
      (r) =>
        inScope(r.branch_id, scope) &&
        (!opts?.status || opts.status === "all" || r.status === opts.status),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createRouteChangeRequest(
  input: {
    branch_id: string;
    student_id: string;
    requested_route_id: string;
    requested_pickup_stop_id?: string | null;
    requested_drop_stop_id?: string | null;
    requested_mode: TransportServiceMode;
    effective_date: string;
    reason: string;
  },
  actorCtx?: TransportActorContext,
): TransportRouteChangeRequest {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: ["transport_manage_allocations", "transport_view"],
    branchId: input.branch_id,
  });
  const dbSnap = erpRepo.getDatabase();
  const current = (dbSnap.tables.transport_student_allocations ?? []).find(
    (a) => a.student_id === input.student_id && a.status !== "withdrawn",
  );
  const row: TransportRouteChangeRequest = {
    id: `trcr-${makeUuid().slice(0, 8)}`,
    branch_id: input.branch_id,
    student_id: input.student_id,
    current_allocation_id: current?.id ?? null,
    requested_route_id: input.requested_route_id,
    requested_pickup_stop_id: input.requested_pickup_stop_id ?? null,
    requested_drop_stop_id: input.requested_drop_stop_id ?? null,
    requested_mode: input.requested_mode,
    effective_date: input.effective_date || todayIso(),
    reason: input.reason.trim(),
    requested_by: actor.actorName,
    status: "pending",
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: new Date().toISOString(),
  };
  erpRepo.updateDatabase((db) => {
    (db.tables.transport_route_change_requests ??= []).unshift(row);
  });
  return row;
}

export function reviewRouteChangeRequest(
  requestId: string,
  decision: "approved" | "rejected",
  reviewNote: string,
  actorCtx?: TransportActorContext,
): TransportRouteChangeRequest {
  const existing = (erpRepo.getDatabase().tables.transport_route_change_requests ?? []).find(
    (r) => r.id === requestId,
  );
  if (!existing) throw new Error("Route change request not found.");
  if (existing.status !== "pending") throw new Error("Request has already been reviewed.");
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_allocations",
    branchId: existing.branch_id,
  });
  if (decision === "approved") {
    allocateStudentTransport(
      {
        student_id: existing.student_id,
        route_id: existing.requested_route_id,
        transport_mode: existing.requested_mode,
        pickup_stop_id: existing.requested_pickup_stop_id,
        drop_stop_id: existing.requested_drop_stop_id,
        effective_from: existing.effective_date,
        note: `Approved route change request: ${existing.reason}`,
      },
      actorCtx,
    );
  }
  const now = new Date().toISOString();
  let updated!: TransportRouteChangeRequest;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.transport_route_change_requests ?? []).find((r) => r.id === requestId);
    if (!row) return;
    row.status = decision;
    row.review_note = reviewNote.trim() || null;
    row.reviewed_by = actor.actorName;
    row.reviewed_at = now;
    updated = row;
  });
  return updated;
}

/* ---------------- Finance Integration (Central Ledger — NO Duplicate Payments!) ---------------- */

export function listTransportFeeRulesForTransport(opts?: {
  branchId?: string | null;
  actor?: TransportActorContext;
}): TransportFeeRule[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: [
      "transport_view",
      "transport_manage_fees",
      "transport_view_reports",
      "manage_fees",
    ],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  return (erpRepo.getDatabase().tables.transport_fee_rules ?? [])
    .filter((r) => inScope(r.branch_id, scope))
    .sort((a, b) => a.route_name.localeCompare(b.route_name));
}

export function saveTransportFeeRuleFromTransport(
  input: Omit<TransportFeeRule, "id" | "updated_at" | "updated_by"> & { id?: string },
  actorCtx?: TransportActorContext,
): TransportFeeRule {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: ["transport_manage_fees", "manage_fees"],
    branchId: input.branch_id,
  });
  // Delegate directly to central Finance API so ledger & audit stay unified
  return saveTransportFeeRule(input, { userId: actor.userId, roles: ["system_admin"] });
}

export interface TransportFeeLedgerReportRow {
  studentId: string;
  studentName: string;
  admissionNo: string;
  branchId: string;
  routeCode: string;
  transportMode: string;
  billedInr: number;
  concessionsInr: number;
  paidInr: number;
  outstandingInr: number;
  status: "paid" | "partial" | "pending" | "no_obligation";
}

export function computeTransportFeeSummary(opts?: { branchId?: string | null }): {
  totalBilledInr: number;
  totalPaidInr: number;
  totalOutstandingInr: number;
  rows: TransportFeeLedgerReportRow[];
} {
  const db = erpRepo.getDatabase();
  const branchFilter = opts?.branchId && opts.branchId !== "all" ? opts.branchId : null;
  const obligations = (db.tables.student_fee_obligations ?? []).filter(
    (o) =>
      o.source_type === "transport" &&
      o.status === "active" &&
      (!branchFilter || o.branch_id === branchFilter),
  );
  const stuMap = new Map((db.tables.students ?? []).map((s) => [s.id, s]));
  const allocMap = new Map(
    (db.tables.transport_student_allocations ?? [])
      .filter((a) => a.status === "active")
      .map((a) => [a.student_id, a]),
  );

  const byStudent = new Map<string, TransportFeeLedgerReportRow>();
  for (const ob of obligations) {
    const st = stuMap.get(ob.student_id);
    if (!st) continue;
    const alloc = allocMap.get(st.id);
    const existing = byStudent.get(st.id) ?? {
      studentId: st.id,
      studentName: st.full_name,
      admissionNo: st.admission_no,
      branchId: ob.branch_id,
      routeCode: alloc?.route_code ?? st.transport_route ?? "—",
      transportMode: alloc?.transport_mode ?? st.transport_mode ?? "—",
      billedInr: 0,
      concessionsInr: 0,
      paidInr: 0,
      outstandingInr: 0,
      status: "no_obligation" as const,
    };
    for (const inst of ob.installments) {
      existing.billedInr += inst.amount_inr;
      existing.concessionsInr += inst.concession_inr + inst.adjusted_inr;
      existing.paidInr += inst.paid_inr;
    }
    byStudent.set(st.id, existing);
  }

  let totalBilledInr = 0;
  let totalPaidInr = 0;
  let totalOutstandingInr = 0;
  const rows: TransportFeeLedgerReportRow[] = [];
  for (const row of byStudent.values()) {
    row.outstandingInr = Math.max(
      0,
      Math.round((row.billedInr - row.concessionsInr - row.paidInr) * 100) / 100,
    );
    row.status = row.outstandingInr <= 0 ? "paid" : row.paidInr > 0 ? "partial" : "pending";
    totalBilledInr += row.billedInr;
    totalPaidInr += row.paidInr;
    totalOutstandingInr += row.outstandingInr;
    rows.push(row);
  }

  return {
    totalBilledInr: Math.round(totalBilledInr * 100) / 100,
    totalPaidInr: Math.round(totalPaidInr * 100) / 100,
    totalOutstandingInr: Math.round(totalOutstandingInr * 100) / 100,
    rows: rows.sort((a, b) => b.outstandingInr - a.outstandingInr),
  };
}

/* ---------------- Trip Management & Security Gate Sync ---------------- */

export function listTrips(opts?: {
  branchId?: string | null;
  date?: string | null;
  direction?: TransportDirection | "all";
  actor?: TransportActorContext;
}): TransportTrip[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_trips", "transport_view_reports"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  return (erpRepo.getDatabase().tables.transport_trips ?? [])
    .filter(
      (t) =>
        inScope(t.branch_id, scope) &&
        (!opts?.date || t.date === opts.date) &&
        (!opts?.direction || opts.direction === "all" || t.direction === opts.direction),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.route_code.localeCompare(b.route_code));
}

export function createDailyTrip(
  input: {
    branch_id: string;
    date: string;
    direction: TransportDirection;
    route_id: string;
    vehicle_id?: string | null;
    driver_employee_id?: string | null;
    driver_name?: string | null;
    attendant_employee_id?: string | null;
    attendant_name?: string | null;
    scheduled_departure?: string | null;
    scheduled_arrival?: string | null;
    notes?: string | null;
  },
  actorCtx?: TransportActorContext,
): TransportTrip {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_trips",
    branchId: input.branch_id,
  });
  const dbSnap = erpRepo.getDatabase();
  const route = (dbSnap.tables.transport_routes ?? []).find((r) => r.id === input.route_id);
  if (!route) throw new Error("Transport route not found.");
  const vehId = input.vehicle_id ?? route.vehicle_id;
  const veh = vehId
    ? (dbSnap.tables.transport_vehicles ?? []).find((v) => v.id === vehId)
    : undefined;
  const crew = (dbSnap.tables.transport_crew_assignments ?? []).filter(
    (c) => c.route_id === route.id && c.active,
  );
  const driverAssn = crew.find((c) => c.role === "Driver");
  const attAssn = crew.find((c) => c.role === "Bus Attendant");
  const empMap = new Map((dbSnap.tables.hr_employees ?? []).map((e) => [e.id, e]));
  const driverEmpId = input.driver_employee_id ?? driverAssn?.employee_id ?? null;
  const driverEmp = driverEmpId ? empMap.get(driverEmpId) : undefined;
  const attEmpId = input.attendant_employee_id ?? attAssn?.employee_id ?? null;
  const attEmp = attEmpId ? empMap.get(attEmpId) : undefined;

  const expectedCount = (dbSnap.tables.transport_student_allocations ?? []).filter(
    (a) =>
      a.route_id === route.id &&
      a.status === "active" &&
      (input.direction === "morning"
        ? a.transport_mode === "Pickup" || a.transport_mode === "Both"
        : a.transport_mode === "Drop" || a.transport_mode === "Both"),
  ).length;

  const now = new Date().toISOString();
  const trip: TransportTrip = {
    id: `trip-${makeUuid().slice(0, 8)}`,
    branch_id: input.branch_id,
    date: input.date || todayIso(),
    direction: input.direction,
    route_id: route.id,
    route_code: route.route_code,
    vehicle_id: veh?.id ?? null,
    vehicle_no: veh?.registration_no ?? "Unassigned",
    driver_employee_id: driverEmp?.id ?? driverEmpId,
    driver_name: input.driver_name?.trim() || driverEmp?.full_name || "Unassigned",
    attendant_employee_id: attEmp?.id ?? attEmpId,
    attendant_name: input.attendant_name?.trim() || attEmp?.full_name || null,
    scheduled_departure:
      input.scheduled_departure ??
      (input.direction === "morning" ? route.morning_start_time : route.afternoon_departure_time),
    actual_departure: null,
    scheduled_arrival:
      input.scheduled_arrival ??
      (input.direction === "morning" ? route.morning_arrival_time : route.afternoon_end_time),
    actual_arrival: null,
    delay_minutes: 0,
    status: "scheduled",
    cancellation_or_delay_reason: null,
    expected_students_count: expectedCount,
    boarded_students_count: null,
    linked_gate_bus_log_id: null,
    notes: input.notes ?? null,
    recorded_by: actor.actorName,
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    (db.tables.transport_trips ??= []).unshift(trip);
  });
  erpRepo.recordAuditLog({
    branch_id: trip.branch_id,
    module: "transport",
    entity_type: "transport_trip",
    entity_id: trip.id,
    action: "trip_created",
    summary: `Scheduled ${trip.direction} trip for ${trip.route_code} on ${trip.date}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return trip;
}

export function updateTripStatus(
  tripId: string,
  patch: {
    status: TransportTripStatus;
    actual_departure?: string | null;
    actual_arrival?: string | null;
    boarded_students_count?: number | null;
    reason?: string | null;
    notes?: string | null;
  },
  actorCtx?: TransportActorContext,
): TransportTrip {
  const existing = (erpRepo.getDatabase().tables.transport_trips ?? []).find(
    (t) => t.id === tripId,
  );
  if (!existing) throw new Error("Trip not found.");
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_trips",
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  const hhmm = nowTimeHHMM();
  let updated!: TransportTrip;

  erpRepo.updateDatabase((db) => {
    const trip = (db.tables.transport_trips ?? []).find((t) => t.id === tripId);
    if (!trip) return;
    trip.status = patch.status;
    if (patch.actual_departure !== undefined) trip.actual_departure = patch.actual_departure;
    else if (patch.status === "in_progress" && !trip.actual_departure) trip.actual_departure = hhmm;

    if (patch.actual_arrival !== undefined) trip.actual_arrival = patch.actual_arrival;
    else if ((patch.status === "arrived" || patch.status === "completed") && !trip.actual_arrival) {
      trip.actual_arrival = hhmm;
    }

    if (patch.boarded_students_count !== undefined) {
      trip.boarded_students_count = patch.boarded_students_count;
    }
    if (patch.reason !== undefined) trip.cancellation_or_delay_reason = patch.reason;
    if (patch.notes !== undefined) trip.notes = patch.notes;

    trip.delay_minutes = Math.max(
      computeDelayMinutes(trip.scheduled_departure, trip.actual_departure),
      computeDelayMinutes(trip.scheduled_arrival, trip.actual_arrival),
    );
    trip.updated_at = now;
    updated = trip;

    // Sync corresponding Security Gate Bus Log row if linked or matching route/date
    const gateLog = (db.tables.gate_bus_logs ?? []).find(
      (g) =>
        (trip.linked_gate_bus_log_id && g.id === trip.linked_gate_bus_log_id) ||
        (g.branch_id === trip.branch_id &&
          g.date === trip.date &&
          normalizeRouteCode(g.route_code) === normalizeRouteCode(trip.route_code)),
    );
    if (gateLog) {
      trip.linked_gate_bus_log_id = gateLog.id;
      gateLog.transport_trip_id = trip.id;
      if (patch.status === "arrived" || patch.status === "completed") {
        gateLog.status = trip.direction === "afternoon" ? "departed" : "arrived";
        if (trip.direction === "morning" && trip.actual_arrival)
          gateLog.morning_arrival = trip.actual_arrival;
        if (trip.direction === "afternoon" && trip.actual_departure)
          gateLog.evening_departure = trip.actual_departure;
      } else if (patch.status === "delayed" || patch.status === "breakdown") {
        gateLog.status = "delayed";
      } else if (patch.status === "in_progress" && trip.direction === "afternoon") {
        gateLog.status = "departed";
        gateLog.evening_departure = trip.actual_departure ?? hhmm;
      }
    }
  });

  const cfg = getEffectiveTransportConfig(existing.branch_id);
  if (
    (patch.status === "delayed" && cfg.notify_on_delay) ||
    (patch.status === "cancelled" && cfg.notify_on_cancellation) ||
    (patch.status === "breakdown" && cfg.notify_on_breakdown)
  ) {
    emitTransportNotification({
      branchId: existing.branch_id,
      targetRoles: ["student", "parent", "campus_admin", "transport_admin", "security_staff"],
      title: `Bus Route ${existing.route_code} · ${patch.status.toUpperCase()}`,
      message: `${existing.direction === "morning" ? "Morning pickup" : "Afternoon drop"} trip on ${existing.date} marked ${patch.status}.${patch.reason ? ` Reason: ${patch.reason}` : ""}`,
      entityId: tripId,
      linkTo: "/bus",
    });
  }

  erpRepo.recordAuditLog({
    branch_id: existing.branch_id,
    module: "transport",
    entity_type: "transport_trip",
    entity_id: tripId,
    action: `trip_status_${patch.status}`,
    summary: `Trip ${existing.route_code} (${existing.direction}, ${existing.date}) updated to ${patch.status}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });

  return updated;
}

export function recordTripAttendance(
  input: Omit<TransportTripAttendance, "id" | "recorded_by" | "created_at">,
  actorCtx?: TransportActorContext,
): TransportTripAttendance {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_trips",
    branchId: input.branch_id,
  });
  const emp = (erpRepo.getDatabase().tables.hr_employees ?? []).find(
    (e) => e.id === input.employee_id,
  );
  if (!emp) throw new Error("HRMS employee not found for trip attendance.");
  const row: TransportTripAttendance = {
    ...input,
    id: `tatt-${makeUuid().slice(0, 8)}`,
    recorded_by: actor.actorName,
    created_at: new Date().toISOString(),
  };
  erpRepo.updateDatabase((db) => {
    const list = (db.tables.transport_trip_attendance ??= []);
    const idx = list.findIndex(
      (x) => x.trip_id === row.trip_id && x.employee_id === row.employee_id,
    );
    if (idx >= 0) list[idx] = row;
    else list.unshift(row);
  });
  return row;
}

export function listTripAttendance(
  tripId: string,
  actorCtx?: TransportActorContext,
): TransportTripAttendance[] {
  const db = erpRepo.getDatabase();
  const trip = (db.tables.transport_trips ?? []).find((t) => t.id === tripId);
  if (!trip) return [];
  assertTransportActor({
    actor: actorCtx,
    permission: ["transport_view", "transport_manage_trips", "transport_view_reports"],
    branchId: trip.branch_id,
  });
  return (db.tables.transport_trip_attendance ?? []).filter((a) => a.trip_id === tripId);
}

/* ---------------- Incident Reporting ---------------- */

export function listTransportIncidents(opts?: {
  branchId?: string | null;
  status?: TransportIncident["status"] | "all";
  actor?: TransportActorContext;
}): TransportIncident[] {
  const actor = assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view", "transport_manage_incidents", "transport_view_reports"],
  });
  const scope = resolveBranchScope(actor.userId, opts?.branchId);
  return (erpRepo.getDatabase().tables.transport_incidents ?? [])
    .filter(
      (i) =>
        inScope(i.branch_id, scope) &&
        (!opts?.status || opts.status === "all" || i.status === opts.status),
    )
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function logTransportIncident(
  input: Omit<
    TransportIncident,
    | "id"
    | "status"
    | "resolution_note"
    | "resolved_at"
    | "created_at"
    | "updated_at"
    | "reported_by"
  > & {
    reported_by?: string;
  },
  actorCtx?: TransportActorContext,
): TransportIncident {
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: ["transport_manage_incidents", "transport_manage_trips"],
    branchId: input.branch_id,
  });
  if (!input.title.trim()) throw new Error("Incident title is required.");
  const now = new Date().toISOString();
  const row: TransportIncident = {
    ...input,
    id: `tinc-${makeUuid().slice(0, 8)}`,
    title: input.title.trim(),
    description: input.description.trim(),
    reported_by: input.reported_by?.trim() || actor.actorName,
    status: "open",
    resolution_note: null,
    resolved_at: null,
    created_at: now,
    updated_at: now,
  };
  erpRepo.updateDatabase((db) => {
    (db.tables.transport_incidents ??= []).unshift(row);
  });
  erpRepo.recordAuditLog({
    branch_id: row.branch_id,
    module: "transport",
    entity_type: "transport_incident",
    entity_id: row.id,
    action: "incident_logged",
    summary: `Transport incident (${row.severity}): ${row.title}`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return row;
}

export function updateTransportIncidentStatus(
  incidentId: string,
  status: TransportIncident["status"],
  resolutionNote?: string,
  actorCtx?: TransportActorContext,
): TransportIncident {
  const existing = (erpRepo.getDatabase().tables.transport_incidents ?? []).find(
    (i) => i.id === incidentId,
  );
  if (!existing) throw new Error("Incident not found.");
  const actor = assertTransportActor({
    actor: actorCtx,
    permission: "transport_manage_incidents",
    branchId: existing.branch_id,
  });
  const now = new Date().toISOString();
  let updated!: TransportIncident;
  erpRepo.updateDatabase((db) => {
    const row = (db.tables.transport_incidents ?? []).find((i) => i.id === incidentId);
    if (!row) return;
    row.status = status;
    if (resolutionNote !== undefined) row.resolution_note = resolutionNote.trim() || null;
    if (status === "resolved") row.resolved_at = now;
    row.updated_at = now;
    updated = row;
  });
  erpRepo.recordAuditLog({
    branch_id: existing.branch_id,
    module: "transport",
    entity_type: "transport_incident",
    entity_id: incidentId,
    action: `incident_${status}`,
    summary: `Transport incident "${existing.title}" marked ${status}.`,
    actor_user_id: actor.userId,
    actor_name: actor.actorName,
  });
  return updated;
}

/* ---------------- GPS Status Lookup ---------------- */

export function getVehicleGpsStatus(vehicleId: string): GpsTrackingStatus | null {
  const db = erpRepo.getDatabase();
  const veh = (db.tables.transport_vehicles ?? []).find((v) => v.id === vehicleId);
  if (!veh) return null;
  const cfg = getEffectiveTransportConfig(veh.campus_id);
  const snap: TransportGpsSnapshot | null =
    (db.tables.transport_gps_snapshots ?? [])
      .filter((s) => s.vehicle_id === vehicleId)
      .sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))[0] ?? null;
  const driverCrew = (db.tables.transport_crew_assignments ?? []).find(
    (c) => c.vehicle_id === vehicleId && c.role === "Driver" && c.active,
  );
  const driverEmp = driverCrew
    ? (db.tables.hr_employees ?? []).find((e) => e.id === driverCrew.employee_id)
    : undefined;
  return evaluateGpsTrackingStatus({
    vehicleId,
    gpsEnabled: veh.gps_enabled,
    gpsDeviceId: veh.gps_device_id,
    snapshot: snap,
    config: cfg,
    driverPhoneFallback: driverEmp?.phone ?? null,
  });
}

/* ---------------- CEO Executive Analytics (Real Data-Derived) ---------------- */

export interface TransportBranchMetrics {
  branchId: string;
  branchName: string;
  totalFleet: number;
  activeVehicles: number;
  underMaintenance: number;
  activeRoutes: number;
  studentsAllocated: number;
  totalSeatCapacity: number;
  occupancyPct: number | null;
  crewAssigned: number;
  tripsCompleted: number;
  tripsDelayed: number;
  tripsCancelledOrBreakdown: number;
  openIncidents: number;
  complianceAlerts: number;
  outstandingTransportFeesInr: number;
}

export interface TransportExecutiveSummary {
  totalFleet: number;
  activeVehicles: number;
  underMaintenance: number;
  outOfService: number;
  activeRoutes: number;
  studentsUsingTransport: number;
  totalSeatCapacity: number;
  routeOccupancyPct: number | null;
  crewAssignedCount: number;
  driversAvailableCount: number;
  tripsCompleted: number;
  tripsDelayed: number;
  tripsCancelled: number;
  tripsBreakdown: number;
  openIncidentsCount: number;
  upcomingComplianceExpiriesCount: number;
  expiredComplianceCount: number;
  outstandingTransportFeesInr: number;
  totalTransportFeesBilledInr: number;
  gpsMode: string;
  byBranch: TransportBranchMetrics[];
}

export function computeTransportExecutiveSummary(opts?: {
  branchScopeIds?: string[] | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}): TransportExecutiveSummary {
  const db = erpRepo.getDatabase();
  const allowedSet = opts?.branchScopeIds ? new Set(opts.branchScopeIds) : null;
  const inBranch = (bId: string) => allowedSet === null || allowedSet.has(bId);
  const inDate = (d: string) =>
    (!opts?.dateFrom || d >= opts.dateFrom) && (!opts?.dateTo || d <= opts.dateTo);

  const vehicles = (db.tables.transport_vehicles ?? []).filter((v) => inBranch(v.campus_id));
  const routes = (db.tables.transport_routes ?? []).filter((r) => inBranch(r.branch_id));
  const activeRoutesList = routes.filter((r) => r.active);
  const allocs = (db.tables.transport_student_allocations ?? []).filter(
    (a) => inBranch(a.branch_id) && a.status === "active",
  );
  const crew = (db.tables.transport_crew_assignments ?? []).filter(
    (c) => inBranch(c.branch_id) && c.active,
  );
  const trips = (db.tables.transport_trips ?? []).filter(
    (t) => inBranch(t.branch_id) && inDate(t.date),
  );
  const incidents = (db.tables.transport_incidents ?? []).filter(
    (i) => inBranch(i.branch_id) && i.status !== "resolved",
  );
  const feeSummary = computeTransportFeeSummary({ branchId: null });
  const scopedFeeRows = feeSummary.rows.filter((r) => inBranch(r.branchId));
  const outstandingTotal = scopedFeeRows.reduce((s, r) => s + r.outstandingInr, 0);
  const billedTotal = scopedFeeRows.reduce((s, r) => s + r.billedInr, 0);

  const refDate = todayIso();
  let complianceExpiring = 0;
  let complianceExpired = 0;
  const complianceByBranch = new Map<string, number>();
  for (const v of vehicles) {
    if (v.operational_status === "retired") continue;
    const win = getEffectiveTransportConfig(v.campus_id).compliance_alert_days;
    const dates = [
      v.insurance_expiry,
      v.fitness_expiry,
      v.puc_expiry,
      v.permit_expiry,
      v.registration_expiry,
    ];
    for (const d of dates) {
      if (!d) continue;
      const days = daysBetweenIso(refDate, d.slice(0, 10));
      if (days < 0) {
        complianceExpired += 1;
        complianceByBranch.set(v.campus_id, (complianceByBranch.get(v.campus_id) ?? 0) + 1);
      } else if (days <= win) {
        complianceExpiring += 1;
        complianceByBranch.set(v.campus_id, (complianceByBranch.get(v.campus_id) ?? 0) + 1);
      }
    }
  }

  const vehMap = new Map(vehicles.map((v) => [v.id, v]));
  const totalSeatCapacity = activeRoutesList.reduce((sum, r) => {
    const cap =
      r.capacity_override ??
      (r.vehicle_id ? vehMap.get(r.vehicle_id)?.seating_capacity : null) ??
      0;
    return sum + cap;
  }, 0);

  const eligibleHrDrivers = (db.tables.hr_employees ?? []).filter(
    (e) =>
      inBranch(e.branch_id) &&
      e.status === "active" &&
      (e.transport_meta?.transport_role === "Driver" ||
        e.transport_meta?.transport_role === "Bus Attendant"),
  ).length;

  const campuses = (db.tables.campuses ?? []).filter((c) => inBranch(c.id));
  const byBranch: TransportBranchMetrics[] = campuses.map((c) => {
    const bv = vehicles.filter((v) => v.campus_id === c.id);
    const br = activeRoutesList.filter((r) => r.branch_id === c.id);
    const ba = allocs.filter((a) => a.branch_id === c.id);
    const bc = crew.filter((x) => x.branch_id === c.id);
    const bt = trips.filter((t) => t.branch_id === c.id);
    const bi = incidents.filter((i) => i.branch_id === c.id);
    const bf = scopedFeeRows.filter((f) => f.branchId === c.id);
    const cap = br.reduce((sum, r) => {
      return (
        sum +
        (r.capacity_override ??
          (r.vehicle_id ? vehMap.get(r.vehicle_id)?.seating_capacity : null) ??
          0)
      );
    }, 0);
    return {
      branchId: c.id,
      branchName: c.name.replace("Chrysalis High · ", ""),
      totalFleet: bv.length,
      activeVehicles: bv.filter((v) => v.operational_status === "active").length,
      underMaintenance: bv.filter((v) => v.operational_status === "under_maintenance").length,
      activeRoutes: br.length,
      studentsAllocated: ba.length,
      totalSeatCapacity: cap,
      occupancyPct: cap > 0 ? Math.round((ba.length / cap) * 1000) / 10 : null,
      crewAssigned: bc.length,
      tripsCompleted: bt.filter((t) => t.status === "completed" || t.status === "arrived").length,
      tripsDelayed: bt.filter((t) => t.status === "delayed").length,
      tripsCancelledOrBreakdown: bt.filter(
        (t) => t.status === "cancelled" || t.status === "breakdown",
      ).length,
      openIncidents: bi.length,
      complianceAlerts: complianceByBranch.get(c.id) ?? 0,
      outstandingTransportFeesInr:
        Math.round(bf.reduce((s, f) => s + f.outstandingInr, 0) * 100) / 100,
    };
  });

  const cfg = getEffectiveTransportConfig(null);
  return {
    totalFleet: vehicles.length,
    activeVehicles: vehicles.filter((v) => v.operational_status === "active").length,
    underMaintenance: vehicles.filter((v) => v.operational_status === "under_maintenance").length,
    outOfService: vehicles.filter((v) => v.operational_status === "out_of_service").length,
    activeRoutes: activeRoutesList.length,
    studentsUsingTransport: allocs.length,
    totalSeatCapacity,
    routeOccupancyPct:
      totalSeatCapacity > 0 ? Math.round((allocs.length / totalSeatCapacity) * 1000) / 10 : null,
    crewAssignedCount: crew.length,
    driversAvailableCount: eligibleHrDrivers,
    tripsCompleted: trips.filter((t) => t.status === "completed" || t.status === "arrived").length,
    tripsDelayed: trips.filter((t) => t.status === "delayed").length,
    tripsCancelled: trips.filter((t) => t.status === "cancelled").length,
    tripsBreakdown: trips.filter((t) => t.status === "breakdown").length,
    openIncidentsCount: incidents.length,
    upcomingComplianceExpiriesCount: complianceExpiring,
    expiredComplianceCount: complianceExpired,
    outstandingTransportFeesInr: Math.round(outstandingTotal * 100) / 100,
    totalTransportFeesBilledInr: Math.round(billedTotal * 100) / 100,
    gpsMode: cfg.gps_provider_mode,
    byBranch,
  };
}

/* ---------------- Operational Reports & CSV Exports (All 10 Required) ---------------- */

export type TransportReportKey =
  | "fleet_inventory"
  | "route_allocation"
  | "student_allocation"
  | "capacity_occupancy"
  | "driver_assignments"
  | "trip_history"
  | "delays_cancellations"
  | "maintenance_history"
  | "compliance_expiry"
  | "transport_fees";

export const TRANSPORT_REPORT_CATALOG: Array<{
  key: TransportReportKey;
  label: string;
  description: string;
}> = [
  {
    key: "fleet_inventory",
    label: "Fleet Inventory",
    description: "All vehicles, capacity, fuel, ownership, and operational status.",
  },
  {
    key: "route_allocation",
    label: "Route Allocation",
    description: "Routes, timings, assigned vehicles, stops, and assigned crew.",
  },
  {
    key: "student_allocation",
    label: "Student Allocation",
    description: "Active, suspended, and withdrawn student transport mappings.",
  },
  {
    key: "capacity_occupancy",
    label: "Capacity & Occupancy",
    description: "Seat capacity, allocated count, available seats, and overcapacity flags.",
  },
  {
    key: "driver_assignments",
    label: "Driver & Crew Assignments",
    description: "HRMS-linked drivers and attendants assigned across routes.",
  },
  {
    key: "trip_history",
    label: "Trip History",
    description: "Morning pickup and afternoon drop trip logs with scheduled vs actual timings.",
  },
  {
    key: "delays_cancellations",
    label: "Delays & Cancellations",
    description: "Delayed, cancelled, and breakdown trips with reasons.",
  },
  {
    key: "maintenance_history",
    label: "Maintenance & Fuel History",
    description: "Servicing, repair, breakdown, and fuel logs with recorded costs.",
  },
  {
    key: "compliance_expiry",
    label: "Compliance Expiry",
    description: "Vehicle and HRMS crew documents expiring soon or already expired.",
  },
  {
    key: "transport_fees",
    label: "Transport Fee Balances",
    description:
      "Student transport obligations billed, paid, and outstanding (central Finance ledger).",
  },
];

function csvEsc(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function toCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
  return [headers.map(csvEsc).join(","), ...rows.map((r) => r.map(csvEsc).join(","))].join("\n");
}

export function buildTransportReportCsv(
  report: TransportReportKey,
  opts?: { branchId?: string | null; actor?: TransportActorContext },
): { filename: string; csv: string; rowCount: number } {
  assertTransportActor({
    actor: opts?.actor,
    permission: ["transport_view_reports", "transport_view"],
  });
  const branchId = opts?.branchId ?? "all";
  const dateStamp = todayIso();

  switch (report) {
    case "fleet_inventory": {
      const rows = listVehicles({ branchId, actor: opts?.actor });
      return {
        filename: `transport-fleet-inventory-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          [
            "Vehicle Code",
            "Registration No",
            "Type",
            "Model",
            "Fuel",
            "Capacity",
            "Status",
            "Campus ID",
            "Insurance Expiry",
            "Fitness Expiry",
            "PUC Expiry",
            "Permit Expiry",
            "GPS Mode",
          ],
          rows.map((v) => [
            v.vehicle_code,
            v.registration_no,
            v.vehicle_type,
            v.make_model,
            v.fuel_type,
            v.seating_capacity,
            v.operational_status,
            v.campus_id,
            v.insurance_expiry,
            v.fitness_expiry,
            v.puc_expiry,
            v.permit_expiry,
            v.gps_enabled ? "Registered" : "Pending",
          ]),
        ),
      };
    }
    case "route_allocation": {
      const rows = listRoutes({ branchId, includeInactive: true, actor: opts?.actor });
      return {
        filename: `transport-route-allocation-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          [
            "Route Code",
            "Route Name",
            "Direction",
            "Active",
            "Vehicle",
            "Morning Start",
            "Morning Arrival",
            "Afternoon Departure",
            "Afternoon End",
            "Stops",
            "Driver",
            "Attendant",
          ],
          rows.map((r) => [
            r.route.route_code,
            r.route.route_name,
            r.route.direction,
            r.route.active,
            r.vehicle?.registration_no ?? "Unassigned",
            r.route.morning_start_time,
            r.route.morning_arrival_time,
            r.route.afternoon_departure_time,
            r.route.afternoon_end_time,
            r.stopsCount,
            r.driverEmployee?.full_name ?? "Unassigned",
            r.attendantEmployee?.full_name ?? "Unassigned",
          ]),
        ),
      };
    }
    case "student_allocation": {
      const rows = listStudentAllocations({ branchId, status: "all", actor: opts?.actor });
      return {
        filename: `transport-student-allocations-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          [
            "Admission No",
            "Student",
            "Route",
            "Mode",
            "Pickup Stop",
            "Drop Stop",
            "Vehicle",
            "Status",
            "Effective From",
            "Effective To",
            "Fee Status",
            "Outstanding INR",
          ],
          rows.map((a) => [
            a.student?.admission_no ?? "—",
            a.student?.full_name ?? a.student_id,
            a.route_code,
            a.transport_mode,
            a.pickupStopName ?? "—",
            a.dropStopName ?? "—",
            a.vehicleNo ?? "—",
            a.status,
            a.effective_from,
            a.effective_to ?? "",
            a.transportFeeStatus,
            a.transportFeeOutstandingInr,
          ]),
        ),
      };
    }
    case "capacity_occupancy": {
      const rows = listRoutes({ branchId, includeInactive: false, actor: opts?.actor });
      return {
        filename: `transport-capacity-occupancy-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          [
            "Route Code",
            "Route Name",
            "Vehicle",
            "Seat Capacity",
            "Allocated",
            "Available",
            "Occupancy %",
            "Overcapacity",
          ],
          rows.map((r) => [
            r.route.route_code,
            r.route.route_name,
            r.vehicle?.registration_no ?? "Unassigned",
            r.effectiveCapacity ?? "—",
            r.allocatedCount,
            r.availableSeats ?? "—",
            r.occupancyPct ?? "—",
            r.overcapacity ? "YES" : "NO",
          ]),
        ),
      };
    }
    case "driver_assignments": {
      const rows = listCrewAssignments({ branchId, includeInactive: true, actor: opts?.actor });
      return {
        filename: `transport-driver-assignments-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          [
            "Employee No",
            "Name (HRMS)",
            "Role",
            "Route",
            "Shift",
            "Active",
            "Effective From",
            "Effective To",
            "Licence Expiry",
          ],
          rows.map((c) => [
            c.employee?.employee_no ?? c.employee_id,
            c.employee?.full_name ?? "Missing HRMS Record",
            c.role,
            c.route?.route_code ?? c.route_id,
            c.shift,
            c.active,
            c.effective_from,
            c.effective_to ?? "",
            c.employee?.transport_meta?.licence_expiry ?? "",
          ]),
        ),
      };
    }
    case "trip_history": {
      const rows = listTrips({ branchId, actor: opts?.actor });
      return {
        filename: `transport-trip-history-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          [
            "Date",
            "Direction",
            "Route",
            "Vehicle",
            "Driver",
            "Scheduled Dep",
            "Actual Dep",
            "Scheduled Arr",
            "Actual Arr",
            "Delay (min)",
            "Status",
            "Expected Students",
            "Boarded Students",
          ],
          rows.map((t) => [
            t.date,
            t.direction,
            t.route_code,
            t.vehicle_no,
            t.driver_name,
            t.scheduled_departure,
            t.actual_departure,
            t.scheduled_arrival,
            t.actual_arrival,
            t.delay_minutes,
            t.status,
            t.expected_students_count,
            t.boarded_students_count ?? "",
          ]),
        ),
      };
    }
    case "delays_cancellations": {
      const rows = listTrips({ branchId, actor: opts?.actor }).filter(
        (t) =>
          t.status === "delayed" ||
          t.status === "cancelled" ||
          t.status === "breakdown" ||
          t.delay_minutes > 0,
      );
      return {
        filename: `transport-delays-cancellations-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          ["Date", "Direction", "Route", "Vehicle", "Driver", "Status", "Delay (min)", "Reason"],
          rows.map((t) => [
            t.date,
            t.direction,
            t.route_code,
            t.vehicle_no,
            t.driver_name,
            t.status,
            t.delay_minutes,
            t.cancellation_or_delay_reason ?? "",
          ]),
        ),
      };
    }
    case "maintenance_history": {
      const rows = listMaintenanceLogs({ branchId, actor: opts?.actor });
      return {
        filename: `transport-maintenance-history-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          [
            "Date",
            "Vehicle ID",
            "Type",
            "Summary",
            "Vendor",
            "Odometer km",
            "Fuel L",
            "Cost INR",
            "Status",
            "Next Due",
          ],
          rows.map((m) => [
            m.service_date,
            m.vehicle_id,
            m.log_type,
            m.summary,
            m.vendor_name ?? "",
            m.odometer_km ?? "",
            m.fuel_litres ?? "",
            m.cost_inr,
            m.status,
            m.next_due_date ?? "",
          ]),
        ),
      };
    }
    case "compliance_expiry": {
      const rows = getComplianceExpiryAlerts({ branchId, alertWindowDays: 90, actor: opts?.actor });
      return {
        filename: `transport-compliance-expiry-${dateStamp}.csv`,
        rowCount: rows.length,
        csv: toCsv(
          ["Source", "Entity", "Document Type", "Expiry Date", "Days Remaining", "Severity"],
          rows.map((a) => [
            a.source,
            a.entityLabel,
            a.documentType,
            a.expiryDate,
            a.daysRemaining,
            a.severity,
          ]),
        ),
      };
    }
    case "transport_fees": {
      const summary = computeTransportFeeSummary({ branchId });
      return {
        filename: `transport-fee-balances-${dateStamp}.csv`,
        rowCount: summary.rows.length,
        csv: toCsv(
          [
            "Admission No",
            "Student",
            "Route",
            "Mode",
            "Billed INR",
            "Concessions INR",
            "Paid INR",
            "Outstanding INR",
            "Status",
          ],
          summary.rows.map((r) => [
            r.admissionNo,
            r.studentName,
            r.routeCode,
            r.transportMode,
            r.billedInr,
            r.concessionsInr,
            r.paidInr,
            r.outstandingInr,
            r.status,
          ]),
        ),
      };
    }
  }
}

export function triggerCsvDownload(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function getTransportDashboardBundle(opts?: {
  branchId?: string | null;
  actor?: TransportActorContext;
}) {
  const branchId = opts?.branchId ?? "all";
  const actor = opts?.actor;
  const vehicles = listVehicles({ branchId, actor });
  const routes = listRoutes({ branchId, includeInactive: true, actor });
  const crew = listCrewAssignments({ branchId, includeInactive: false, actor });
  const eligibleEmployees = listEligibleTransportEmployees({ branchId, actor });
  const allocations = listStudentAllocations({ branchId, status: "all", actor });
  const routeChangeRequests = listRouteChangeRequests({ branchId, status: "all", actor });
  const trips = listTrips({ branchId, actor });
  const maintenanceLogs = listMaintenanceLogs({ branchId, actor });
  const incidents = listTransportIncidents({ branchId, status: "all", actor });
  const complianceAlerts = getComplianceExpiryAlerts({ branchId, actor });
  const feeRules = listTransportFeeRulesForTransport({ branchId, actor });
  const feeSummary = computeTransportFeeSummary({ branchId });
  const config = getEffectiveTransportConfig(branchId === "all" ? null : branchId);
  const gpsStatuses = vehicles
    .map((v) => getVehicleGpsStatus(v.id))
    .filter(Boolean) as GpsTrackingStatus[];
  const execSummary = computeTransportExecutiveSummary({
    branchScopeIds: branchId !== "all" ? [branchId] : null,
  });

  return {
    config,
    vehicles,
    routes,
    crew,
    eligibleEmployees,
    allocations,
    routeChangeRequests,
    trips,
    maintenanceLogs,
    incidents,
    complianceAlerts,
    feeRules,
    feeSummary,
    gpsStatuses,
    execSummary,
  };
}
