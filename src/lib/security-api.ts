import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import { normalizeRouteCode } from "@/lib/transport-api";
import type { AppRole, GateBusCheck, SecurityIncident, VisitorGateLog } from "@/lib/storage/types";

export const securityQk = {
  overview: (userId?: string | null, branchId?: string | null) =>
    ["security", "overview", userId ?? "anon", branchId ?? "all"] as const,
};

export interface SecurityActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

function assertSecurityActor(opts: { actor?: SecurityActorContext; branchId?: string | null }): {
  userId: string;
  roles: AppRole[];
} {
  const userId =
    opts.actor?.userId !== undefined ? opts.actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) {
    throw new Error("Authentication required for Security Portal operations.");
  }
  const roles = opts.actor?.roles ?? erpRepo.getUserRoles(userId);
  if (!roles.some((r) => r === "security_staff" || r === "system_admin")) {
    throw new Error("Forbidden: Security Staff or System Admin role required.");
  }
  if (opts.branchId !== undefined) {
    if (opts.branchId === null) {
      if (erpRepo.getAuthorizedBranchIds(userId) !== null) {
        throw new Error("Cross-branch security access denied.");
      }
    } else if (!erpRepo.canAccessBranch(userId, opts.branchId)) {
      throw new Error("Forbidden: cross-branch security access denied.");
    }
  }
  return { userId, roles };
}

export async function getSecurityDashboardData(
  opts: {
    userId?: string | null;
    roles?: AppRole[];
    branchId?: string | null;
  } = {},
) {
  const { userId } = assertSecurityActor({ actor: { userId: opts.userId, roles: opts.roles } });
  const db = erpRepo.getDatabase();
  const branches = erpRepo.getAccessibleBranches(userId);
  const allowed = new Set(branches.map((b) => b.id));
  if (opts.branchId && opts.branchId !== "all" && !allowed.has(opts.branchId)) {
    throw new Error("Forbidden: cross-branch security dashboard access denied.");
  }
  const activeBranchId =
    opts.branchId && opts.branchId !== "all" && allowed.has(opts.branchId)
      ? opts.branchId
      : (branches[0]?.id ?? null);

  const visitors = db.tables.visitor_logs.filter((v) =>
    activeBranchId ? v.branch_id === activeBranchId : allowed.has(v.branch_id),
  );
  const buses = db.tables.gate_bus_logs.filter((b) =>
    activeBranchId ? b.branch_id === activeBranchId : allowed.has(b.branch_id),
  );
  const incidents = db.tables.security_incidents.filter((i) =>
    activeBranchId ? i.branch_id === activeBranchId : allowed.has(i.branch_id),
  );

  return { branches, activeBranchId, visitors, buses, incidents };
}

export async function logVisitorEntry(
  input: {
    branch_id: string;
    visitor_name: string;
    purpose: string;
    meeting_with: string;
    phone: string;
    badge_no: string;
  },
  actor?: SecurityActorContext,
) {
  assertSecurityActor({ actor, branchId: input.branch_id });
  const nowTime = new Date().toTimeString().slice(0, 5);
  const today = new Date().toISOString().slice(0, 10);
  const entry: VisitorGateLog = {
    id: makeUuid(),
    branch_id: input.branch_id,
    visitor_name: input.visitor_name.trim(),
    purpose: input.purpose.trim(),
    meeting_with: input.meeting_with.trim(),
    phone: input.phone.trim(),
    badge_no: input.badge_no.trim() || `V-${Math.floor(110 + Math.random() * 800)}`,
    check_in: nowTime,
    check_out: null,
    status: "on_campus",
    date: today,
  };
  erpRepo.updateDatabase((db) => {
    db.tables.visitor_logs.unshift(entry);
  });
  return entry;
}

export async function checkOutVisitor(id: string, actor?: SecurityActorContext) {
  const existing = erpRepo.getDatabase().tables.visitor_logs.find((v) => v.id === id);
  if (!existing) throw new Error("Visitor entry not found.");
  assertSecurityActor({ actor, branchId: existing.branch_id });
  const nowTime = new Date().toTimeString().slice(0, 5);
  erpRepo.updateDatabase((db) => {
    const row = db.tables.visitor_logs.find((v) => v.id === id);
    if (row) {
      row.check_out = nowTime;
      row.status = "checked_out";
    }
  });
}

export async function updateBusGateStatus(
  id: string,
  status: GateBusCheck["status"],
  actor?: SecurityActorContext,
) {
  const existing = erpRepo.getDatabase().tables.gate_bus_logs.find((b) => b.id === id);
  if (!existing) throw new Error("Bus gate record not found.");
  assertSecurityActor({ actor, branchId: existing.branch_id });
  const nowTime = new Date().toTimeString().slice(0, 5);
  const nowIso = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    const row = db.tables.gate_bus_logs.find((b) => b.id === id);
    if (!row) return;
    row.status = status;
    if (status === "departed") row.evening_departure = nowTime;
    if (status === "arrived" && !row.morning_arrival) row.morning_arrival = nowTime;

    // Sync corresponding TransportTrip record for real-time cross-portal visibility
    const normCode = normalizeRouteCode(row.route_code);
    const trip = (db.tables.transport_trips ?? []).find(
      (t) =>
        (row.transport_trip_id && t.id === row.transport_trip_id) ||
        (t.branch_id === row.branch_id &&
          t.date === row.date &&
          normalizeRouteCode(t.route_code) === normCode),
    );
    if (trip) {
      row.transport_trip_id = trip.id;
      trip.linked_gate_bus_log_id = row.id;
      if (status === "arrived") {
        trip.status = "arrived";
        trip.actual_arrival = row.morning_arrival || nowTime;
      } else if (status === "delayed") {
        trip.status = "delayed";
      } else if (status === "departed") {
        trip.status = "completed";
        trip.actual_departure = row.evening_departure || nowTime;
      }
      trip.updated_at = nowIso;
    }
  });
}

export async function logSecurityIncident(
  input: {
    branch_id: string;
    title: string;
    location: string;
    severity: SecurityIncident["severity"];
    reported_by: string;
    is_transport_related?: boolean;
    route_code?: string | null;
  },
  actor?: SecurityActorContext,
) {
  assertSecurityActor({ actor, branchId: input.branch_id });
  const nowIso = new Date().toISOString();
  const row: SecurityIncident = {
    id: makeUuid(),
    branch_id: input.branch_id,
    title: input.title.trim(),
    location: input.location.trim(),
    severity: input.severity,
    reported_by: input.reported_by,
    status: "open",
    created_at: nowIso,
  };
  erpRepo.updateDatabase((db) => {
    db.tables.security_incidents.unshift(row);
    if (input.is_transport_related) {
      const norm = normalizeRouteCode(input.route_code);
      const matchedRoute = norm
        ? (db.tables.transport_routes ?? []).find(
            (r) => r.branch_id === input.branch_id && normalizeRouteCode(r.route_code) === norm,
          )
        : undefined;
      (db.tables.transport_incidents ??= []).unshift({
        id: `tinc-${makeUuid().slice(0, 8)}`,
        branch_id: input.branch_id,
        date: nowIso.slice(0, 10),
        incident_type: "security_gate",
        severity: input.severity,
        title: row.title,
        description: `Gate security incident at ${row.location}.`,
        vehicle_id: matchedRoute?.vehicle_id ?? null,
        route_id: matchedRoute?.id ?? null,
        trip_id: null,
        employee_id: null,
        location: row.location,
        reported_by: row.reported_by,
        reported_by_source: "security_gate",
        status: "open",
        resolution_note: null,
        resolved_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });
    }
  });
  return row;
}

export async function resolveSecurityIncident(id: string, actor?: SecurityActorContext) {
  const existing = erpRepo.getDatabase().tables.security_incidents.find((i) => i.id === id);
  if (!existing) throw new Error("Security incident not found.");
  assertSecurityActor({ actor, branchId: existing.branch_id });
  erpRepo.updateDatabase((db) => {
    const row = db.tables.security_incidents.find((i) => i.id === id);
    if (row) row.status = "resolved";
  });
}
