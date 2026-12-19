import { beforeEach, describe, expect, it } from "vitest";
import { erpRepo } from "@/lib/storage/repository";
import {
  CAMPUS_KADUGODI_ID,
  CAMPUS_VARTHUR_ID,
  createSeedDatabase,
  CURRENT_SCHEMA_VERSION,
  STUDENT_2_ROW_ID,
  STUDENT_3_ROW_ID,
  STUDENT_DEMO_ROW_ID,
  USER_ADMIN_ID,
  USER_SECURITY_ID,
  USER_STUDENT_2_ID,
  USER_STUDENT_ID,
  USER_SUPERADMIN_ID,
} from "@/lib/storage/seed";
import { SCHEMA_MIGRATION_REGISTRY } from "@/lib/platform/backend-adapter";
import { validateDatabaseIntegrity } from "@/lib/platform/integrity-validator";
import {
  allocateStudentTransport,
  assignCrewMember,
  buildTransportReportCsv,
  computeTransportExecutiveSummary,
  createDailyTrip,
  createRouteChangeRequest,
  getComplianceExpiryAlerts,
  handleStudentLifecycleTransportSync,
  logTransportIncident,
  normalizeRouteCode,
  reorderRouteStops,
  resumeStudentAllocation,
  reviewRouteChangeRequest,
  saveMaintenanceLog,
  saveRoute,
  saveStop,
  saveTransportFeeRuleFromTransport,
  saveVehicle,
  suspendStudentAllocation,
  TRANSPORT_REPORT_CATALOG,
  updateTripStatus,
  withdrawStudentAllocation,
} from "@/lib/transport-api";
import { evaluateGpsTrackingStatus } from "@/lib/transport-gps-adapter";
import { resolveLiveStudentTransport } from "@/lib/transport";
import { logSecurityIncident, updateBusGateStatus } from "@/lib/security-api";

const ADMIN = { userId: USER_ADMIN_ID, roles: ["campus_admin" as const] };
const SUPER = { userId: USER_SUPERADMIN_ID, roles: ["system_admin" as const] };
const SECURITY = { userId: USER_SECURITY_ID, roles: ["security_staff" as const] };

describe("Transport Management System (Schema v9)", () => {
  beforeEach(() => {
    erpRepo.resetDemoDatabase();
  });

  it("bumps schema to v9 with matching migration registry and healthy integrity", () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(9);
    const v9Migration = SCHEMA_MIGRATION_REGISTRY.find(
      (m) => m.fromVersion === 8 && m.toVersion === 9,
    );
    expect(v9Migration).toBeDefined();
    expect(v9Migration?.toVersion).toBe(9);
    expect(v9Migration?.fromVersion).toBe(8);

    const db = erpRepo.getDatabase();
    expect(db.schemaVersion).toBeGreaterThanOrEqual(9);
    const report = validateDatabaseIntegrity(db);
    expect(report.healthy).toBe(true);
    expect(report.counts.transportVehicles).toBeGreaterThanOrEqual(3);
    expect(report.counts.transportRoutes).toBeGreaterThanOrEqual(3);
    expect(db.tables.transport_gps_snapshots).toEqual([]);
  });

  it("losslessly migrates a v8 non-demo payload to v9 without inventing fake rows", () => {
    const v8 = createSeedDatabase();
    v8.schemaVersion = 8;
    v8.isDemoData = false;
    const raw = v8 as unknown as { tables: Record<string, unknown> };
    delete raw.tables.transport_configs;
    delete raw.tables.transport_vehicles;
    delete raw.tables.transport_routes;
    delete raw.tables.transport_student_allocations;
    delete raw.tables.transport_trips;
    delete raw.tables.transport_gps_snapshots;

    const existingStudentCount = v8.tables.students.length;
    const storageKey = "chrysalis-erp-store-v2";
    window.localStorage.setItem(storageKey, JSON.stringify(v8));
    const migrated = erpRepo.getDatabase();

    expect(migrated.schemaVersion).toBeGreaterThanOrEqual(9);
    expect(migrated.tables.students.length).toBe(existingStudentCount);
    expect(migrated.tables.transport_vehicles).toEqual([]);
    expect(migrated.tables.transport_routes).toEqual([]);
    expect(migrated.tables.transport_gps_snapshots).toEqual([]);
    expect(migrated.tables.transport_configs.length).toBe(1);
    expect(migrated.tables.transport_configs[0]?.school_approved).toBe(false);
  });

  it("supports fleet CRUD, rejects duplicate registrations, and tracks breakdowns", () => {
    const veh = saveVehicle(
      {
        vehicle_code: "BUS-VAR-99",
        registration_no: "ka-01-ch-9999",
        vehicle_type: "Mini Bus",
        make_model: "Force Traveller",
        year_of_manufacture: 2024,
        fuel_type: "Diesel",
        seating_capacity: 20,
        campus_id: CAMPUS_VARTHUR_ID,
        operational_status: "active",
        ownership_type: "Owned",
        odometer_km: 1200,
        insurance_provider: null,
        insurance_policy_no: null,
        insurance_expiry: "2026-12-20",
        fitness_cert_no: null,
        fitness_expiry: null,
        puc_cert_no: null,
        puc_expiry: null,
        permit_no: null,
        permit_expiry: null,
        registration_doc_ref: null,
        registration_expiry: null,
        next_service_due_date: null,
        gps_device_id: null,
        gps_enabled: false,
        notes: null,
      },
      ADMIN,
    );
    expect(veh.registration_no).toBe("KA-01-CH-9999");

    expect(() =>
      saveVehicle(
        {
          ...veh,
          id: undefined,
          vehicle_code: "BUS-DUP",
        },
        ADMIN,
      ),
    ).toThrow(/already registered/i);

    saveMaintenanceLog(
      {
        vehicle_id: veh.id,
        branch_id: CAMPUS_VARTHUR_ID,
        log_type: "breakdown",
        service_date: "2026-12-18",
        summary: "Alternator failure",
        vendor_name: "City Garage",
        odometer_km: 1350,
        fuel_litres: null,
        cost_inr: 4500,
        next_due_date: null,
        status: "open",
        document_ref: null,
      },
      ADMIN,
    );

    const updatedVeh = erpRepo.getDatabase().tables.transport_vehicles.find((v) => v.id === veh.id);
    expect(updatedVeh?.operational_status).toBe("under_maintenance");
    expect(updatedVeh?.odometer_km).toBe(1350);

    const alerts = getComplianceExpiryAlerts({
      branchId: CAMPUS_VARTHUR_ID,
      referenceDate: "2026-12-18",
      alertWindowDays: 30,
      actor: ADMIN,
    });
    expect(alerts.some((a) => a.entityId === veh.id && a.documentType === "Insurance")).toBe(true);
  });

  it("manages routes, stop reordering, and HRMS-only crew assignment without duplicates", () => {
    expect(normalizeRouteCode("R-07 · Sarjapur Road")).toBe("R-7");

    const veh = saveVehicle(
      {
        vehicle_code: "BUS-TEST-1",
        registration_no: "KA-01-TT-0001",
        vehicle_type: "Van",
        make_model: "Test Van",
        year_of_manufacture: 2025,
        fuel_type: "CNG",
        seating_capacity: 2,
        campus_id: CAMPUS_VARTHUR_ID,
        operational_status: "active",
        ownership_type: "Owned",
        odometer_km: 500,
        insurance_provider: null,
        insurance_policy_no: null,
        insurance_expiry: null,
        fitness_cert_no: null,
        fitness_expiry: null,
        puc_cert_no: null,
        puc_expiry: null,
        permit_no: null,
        permit_expiry: null,
        registration_doc_ref: null,
        registration_expiry: null,
        next_service_due_date: null,
        gps_device_id: null,
        gps_enabled: false,
        notes: null,
      },
      ADMIN,
    );

    const route = saveRoute(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        route_code: "R-25",
        route_name: "Bellandur Express",
        direction: "both",
        vehicle_id: veh.id,
        capacity_override: null,
        effective_from: "2026-04-01",
        effective_to: null,
        morning_start_time: "07:00",
        morning_arrival_time: "07:45",
        afternoon_departure_time: "15:15",
        afternoon_end_time: "16:00",
        estimated_distance_km: 12,
        active: true,
        change_note: null,
      },
      ADMIN,
    );

    const s1 = saveStop(
      {
        route_id: route.id,
        branch_id: CAMPUS_VARTHUR_ID,
        stop_name: "Stop A",
        stop_address: null,
        landmark: null,
        sequence_order: 1,
        pickup_time: "07:05",
        drop_time: "15:55",
        latitude: null,
        longitude: null,
        active: true,
      },
      ADMIN,
    );
    const s2 = saveStop(
      {
        route_id: route.id,
        branch_id: CAMPUS_VARTHUR_ID,
        stop_name: "Stop B",
        stop_address: null,
        landmark: null,
        sequence_order: 2,
        pickup_time: "07:20",
        drop_time: "15:40",
        latitude: null,
        longitude: null,
        active: true,
      },
      ADMIN,
    );
    const reordered = reorderRouteStops(route.id, [s2.id, s1.id], ADMIN);
    expect(reordered[0]?.id).toBe(s2.id);
    expect(reordered[0]?.sequence_order).toBe(1);

    // Reject unknown HRMS employee ID
    expect(() =>
      assignCrewMember(
        {
          branch_id: CAMPUS_VARTHUR_ID,
          employee_id: "non-existent-emp",
          route_id: route.id,
          role: "Driver",
          shift: "both",
          effective_from: "2026-12-18",
        },
        ADMIN,
      ),
    ).toThrow(/HRMS employee record not found/i);

    const hrBeforeCount = erpRepo.getDatabase().tables.hr_employees.length;
    const hrEmp = erpRepo
      .getDatabase()
      .tables.hr_employees.find((e) => e.branch_id === CAMPUS_VARTHUR_ID)!;
    assignCrewMember(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        employee_id: hrEmp.id,
        route_id: route.id,
        role: "Driver",
        shift: "both",
        effective_from: "2026-12-18",
        licence_number: "KA01-DRV-77",
        licence_expiry: "2027-06-30",
      },
      ADMIN,
    );
    const dbAfter = erpRepo.getDatabase();
    expect(dbAfter.tables.hr_employees.length).toBe(hrBeforeCount);
    const refreshedEmp = dbAfter.tables.hr_employees.find((e) => e.id === hrEmp.id);
    expect(refreshedEmp?.transport_meta?.assigned_route_code).toBe("R-25");
    expect(refreshedEmp?.transport_meta?.licence_number).toBe("KA01-DRV-77");
  });

  it("enforces seating capacity, syncs students & central Finance ledger, and handles lifecycle", () => {
    const veh = saveVehicle(
      {
        vehicle_code: "BUS-CAP-1",
        registration_no: "KA-01-CP-0001",
        vehicle_type: "Van",
        make_model: "Cap Van",
        year_of_manufacture: 2025,
        fuel_type: "Electric",
        seating_capacity: 1,
        campus_id: CAMPUS_VARTHUR_ID,
        operational_status: "active",
        ownership_type: "Owned",
        odometer_km: 100,
        insurance_provider: null,
        insurance_policy_no: null,
        insurance_expiry: null,
        fitness_cert_no: null,
        fitness_expiry: null,
        puc_cert_no: null,
        puc_expiry: null,
        permit_no: null,
        permit_expiry: null,
        registration_doc_ref: null,
        registration_expiry: null,
        next_service_due_date: null,
        gps_device_id: null,
        gps_enabled: false,
        notes: null,
      },
      ADMIN,
    );
    const route = saveRoute(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        route_code: "R-30",
        route_name: "Tiny Shuttle",
        direction: "both",
        vehicle_id: veh.id,
        capacity_override: null,
        effective_from: "2026-04-01",
        effective_to: null,
        morning_start_time: "07:10",
        morning_arrival_time: "07:40",
        afternoon_departure_time: "15:20",
        afternoon_end_time: "15:50",
        estimated_distance_km: 5,
        active: true,
        change_note: null,
      },
      ADMIN,
    );

    // Configure route fee rule via central Finance
    saveTransportFeeRuleFromTransport(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        academic_year: "2026-27",
        route_name: "R-30",
        transport_mode: "All Modes",
        amount_inr: 12000,
        frequency: "Term",
        installments_count: 1,
        due_date: "2027-01-15",
        school_approved: false,
        approval_note: "Test configurable rule",
        active: true,
      },
      ADMIN,
    );

    const alloc1 = allocateStudentTransport(
      {
        student_id: STUDENT_3_ROW_ID,
        route_id: route.id,
        transport_mode: "Both",
      },
      ADMIN,
    );
    expect(alloc1.allocation.route_code).toBe("R-30");
    expect(alloc1.feeSync?.action).toBe("assigned");

    const stu3 = erpRepo.getDatabase().tables.students.find((s) => s.id === STUDENT_3_ROW_ID);
    expect(stu3?.transport_route).toBe("R-30");
    expect(stu3?.transport_mode).toBe("Both");

    // Second student blocked by hard capacity limit (1)
    expect(() =>
      allocateStudentTransport(
        {
          student_id: STUDENT_2_ROW_ID,
          route_id: route.id,
          transport_mode: "Both",
        },
        ADMIN,
      ),
    ).toThrow(/Capacity exceeded/i);

    // Suspend & resume
    const susp = suspendStudentAllocation(alloc1.allocation.id, "Medical leave", ADMIN);
    expect(susp.status).toBe("suspended");
    const res = resumeStudentAllocation(alloc1.allocation.id, ADMIN);
    expect(res.status).toBe("active");

    // Withdraw cancels unpaid Finance transport obligation and clears student transport_route
    withdrawStudentAllocation(alloc1.allocation.id, "Shifted residence", "2026-12-18", ADMIN);
    const stu3After = erpRepo.getDatabase().tables.students.find((s) => s.id === STUDENT_3_ROW_ID);
    expect(stu3After?.transport_route).toBeNull();
    const obsAfter = erpRepo
      .getDatabase()
      .tables.student_fee_obligations.filter(
        (o) => o.student_id === STUDENT_3_ROW_ID && o.source_type === "transport",
      );
    expect(obsAfter.every((o) => o.status === "cancelled")).toBe(true);

    // Route change request & lifecycle auto-deactivation
    const req = createRouteChangeRequest(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        student_id: STUDENT_3_ROW_ID,
        requested_route_id: route.id,
        requested_mode: "Pickup",
        effective_date: "2026-12-20",
        reason: "Changed pickup preference",
      },
      ADMIN,
    );
    const approved = reviewRouteChangeRequest(req.id, "approved", "Seats available", ADMIN);
    expect(approved.status).toBe("approved");
    handleStudentLifecycleTransportSync(STUDENT_3_ROW_ID, "withdrawn", "Test Admin");
    const activeForStu3 = erpRepo
      .getDatabase()
      .tables.transport_student_allocations.filter(
        (a) => a.student_id === STUDENT_3_ROW_ID && a.status === "active",
      );
    expect(activeForStu3).toHaveLength(0);
  });

  it("syncs trips bidirectionally with Security Gate and mirrors transport incidents", async () => {
    const trip = createDailyTrip(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        date: erpRepo.getDatabase().tables.gate_bus_logs[0]!.date,
        direction: "morning",
        route_id: "rt-var-r12",
      },
      ADMIN,
    );
    const updated = updateTripStatus(trip.id, { status: "delayed", reason: "Heavy fog" }, ADMIN);
    expect(updated.status).toBe("delayed");

    const gateLog = erpRepo
      .getDatabase()
      .tables.gate_bus_logs.find((g) => g.route_code.startsWith("R-12"))!;
    await updateBusGateStatus(gateLog.id, "arrived", SECURITY);
    const syncedTrip = erpRepo.getDatabase().tables.transport_trips.find((t) => t.id === trip.id);
    expect(syncedTrip?.status).toBe("arrived");

    await logSecurityIncident(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        title: "Minor gate bumper scrape",
        location: "North Transport Gate",
        severity: "low",
        reported_by: "Gate Officer",
        is_transport_related: true,
        route_code: "R-12",
      },
      SECURITY,
    );
    expect(
      erpRepo
        .getDatabase()
        .tables.transport_incidents.some((i) => i.title === "Minor gate bumper scrape"),
    ).toBe(true);

    const directInc = logTransportIncident(
      {
        branch_id: CAMPUS_VARTHUR_ID,
        date: "2026-12-18",
        incident_type: "delay",
        severity: "low",
        title: "Signal jam at junction",
        description: "10 min delay",
        vehicle_id: "veh-var-4412",
        route_id: "rt-var-r12",
        trip_id: trip.id,
        employee_id: null,
        location: "Hope Farm",
        reported_by_source: "transport_desk",
      },
      ADMIN,
    );
    expect(directInc.status).toBe("open");
  });

  it("never fabricates live GPS coordinates and clearly labels demo_simulated snapshots", () => {
    const unavailable = evaluateGpsTrackingStatus({
      vehicleId: "veh-var-4412",
      gpsEnabled: false,
      gpsDeviceId: null,
      snapshot: null,
      config: { gps_provider_mode: "hardware_pending", gps_freshness_threshold_seconds: 120 },
      driverPhoneFallback: "+91 90000 00000",
    });
    expect(unavailable.availability).toBe("hardware_pending");
    expect(unavailable.hasCoordinates).toBe(false);
    expect(unavailable.latitude).toBeNull();
    expect(unavailable.isSimulated).toBe(false);

    const sim = evaluateGpsTrackingStatus({
      vehicleId: "veh-var-4412",
      gpsEnabled: false,
      gpsDeviceId: null,
      snapshot: {
        id: "sim-1",
        branch_id: CAMPUS_VARTHUR_ID,
        vehicle_id: "veh-var-4412",
        route_id: "rt-var-r12",
        trip_id: null,
        source: "demo_simulated",
        provider_name: "Dev Simulator",
        latitude: 12.95,
        longitude: 77.74,
        speed_kmph: 24,
        heading_deg: 90,
        current_stop_name: "Hope Farm",
        eta_minutes: 8,
        delay_status: "on_time",
        driver_phone_fallback: null,
        is_simulated: true,
        recorded_at: new Date().toISOString(),
      },
      config: { gps_provider_mode: "demo_simulated", gps_freshness_threshold_seconds: 120 },
      driverPhoneFallback: null,
    });
    expect(sim.isSimulated).toBe(true);
    expect(sim.modeLabel).toBe("DEMO / SIMULATED");
  });

  it("enforces student self-only transport privacy and branch scoping", () => {
    const unauth = resolveLiveStudentTransport(null);
    expect(unauth.authenticated).toBe(false);
    expect(unauth.route).toBe("Sign in required");

    const stu1 = resolveLiveStudentTransport(USER_STUDENT_ID);
    const stu2 = resolveLiveStudentTransport(USER_STUDENT_2_ID);
    expect(stu1.route).toBe("R-12");
    expect(stu2.route).toBe("R-7");
    expect(stu1.route).not.toBe(stu2.route);

    // Branch isolation: Varthur campus admin cannot create Kadugodi vehicles
    expect(() =>
      saveVehicle(
        {
          vehicle_code: "BUS-KDG-1",
          registration_no: "KA-01-KG-0001",
          vehicle_type: "School Bus",
          make_model: "Cross Branch Bus",
          year_of_manufacture: 2025,
          fuel_type: "Diesel",
          seating_capacity: 40,
          campus_id: CAMPUS_KADUGODI_ID,
          operational_status: "active",
          ownership_type: "Owned",
          odometer_km: 0,
          insurance_provider: null,
          insurance_policy_no: null,
          insurance_expiry: null,
          fitness_cert_no: null,
          fitness_expiry: null,
          puc_cert_no: null,
          puc_expiry: null,
          permit_no: null,
          permit_expiry: null,
          registration_doc_ref: null,
          registration_expiry: null,
          next_service_due_date: null,
          gps_device_id: null,
          gps_enabled: false,
          notes: null,
        },
        ADMIN,
      ),
    ).toThrow(/cross-branch/i);

    const exec = computeTransportExecutiveSummary({ branchScopeIds: [CAMPUS_VARTHUR_ID] });
    expect(exec.totalFleet).toBeGreaterThanOrEqual(3);
    expect(exec.activeRoutes).toBeGreaterThanOrEqual(3);

    // All 10 CSV reports generate cleanly
    expect(TRANSPORT_REPORT_CATALOG).toHaveLength(10);
    for (const rep of TRANSPORT_REPORT_CATALOG) {
      const out = buildTransportReportCsv(rep.key, { branchId: "all", actor: SUPER });
      expect(out.csv.length).toBeGreaterThan(10);
      expect(out.filename.endsWith(".csv")).toBe(true);
    }

    // Sanity check STUDENT_DEMO_ROW_ID remains cleanly allocated
    const demoAlloc = erpRepo
      .getDatabase()
      .tables.transport_student_allocations.find((a) => a.student_id === STUDENT_DEMO_ROW_ID);
    expect(demoAlloc?.route_code).toBe("R-12");
  });
});
