# Chrysalis Connect — Transport Management System (Schema v9)

**Developer:** SCHOLISA  
**Architecture:** Central `erpRepo` (`localStorage` + IndexedDB), Schema **v9** (lossless migration from `v8`)  
**Status:** Integrated Client-Side Operational Module (Pending Backend API, Telematics Vendor & Hardware)

---

## 1. Sources of Truth (Zero Duplication)

| Domain | Canonical Source Table | Notes |
| --- | --- | --- |
| Students | `students` | `transport_student_allocations` syncs `students.transport_route` & `students.transport_mode` so Notices, Staff, and Teacher portals remain consistent. |
| Drivers & Attendants | `hr_employees` | `transport_crew_assignments` references `hr_employees.id` only and syncs `hr_employees.transport_meta`. Zero duplicate employee tables. |
| Transport Fees & Payments | `transport_fee_rules`, `student_fee_obligations`, `fee_ledger_entries` | Reuses `finance-api.ts` directly. Zero separate transport payment ledger. |
| Gate Bus Checks | `gate_bus_logs` | Bidirectionally synced with `transport_trips`. |
| Audit & Notifications | `audit_logs`, `notifications` | Uses central hash-chained local audit trail and portal notification center (`category: "transport"`). |

---

## 2. Schema v9 Tables

Added to `ErpDatabaseSchema["tables"]` with lossless `normalizeTransportState` migration:
- `transport_configs`
- `transport_vehicles`
- `transport_maintenance_logs`
- `transport_routes`
- `transport_stops`
- `transport_crew_assignments`
- `transport_student_allocations`
- `transport_route_change_requests`
- `transport_trips`
- `transport_trip_attendance`
- `transport_incidents`
- `transport_gps_snapshots`

---

## 3. Roles & Granular Permissions

Added 4 specialized roles (`transport_admin`, `transport_staff`, `driver`, `attendant`) and 9 permissions:
`transport_view`, `transport_manage_fleet`, `transport_manage_routes`, `transport_manage_allocations`, `transport_manage_trips`, `transport_manage_incidents`, `transport_manage_fees`, `transport_configure_policies`, `transport_view_reports`.

> **Security Honesty Note:** All current permission and branch-scope checks execute client-side in the browser to ensure workflow correctness. Production isolation requires enforcing `SERVER_API_PERMISSION_MATRIX` (`/api/v1/transport/*`) on a trusted backend API with PostgreSQL RLS.

---

## 4. GPS & Live Tracking Hardware Integration Contract

No live GPS hardware, SIM trackers, or external maps APIs are connected. `src/lib/transport-gps-adapter.ts` defines `GpsProviderAdapter` and reports `availability: "hardware_pending"` until configured.

To connect a real telematics vendor:
1. Provision backend env vars: `GPS_PROVIDER_KEY`, `GPS_API_BASE_URL`, `GPS_WEBHOOK_SECRET`.
2. Implement server ingestion endpoint `POST /api/v1/transport/gps/ingest` with HMAC signature verification.
3. Persist verified points with `source: "hardware"` (or `"driver_phone"`) and `is_simulated: false`.
4. Never expose vendor secrets to the browser client; gate live coordinate reads to assigned student/parent, transport staff, security, or CEO.
5. Any optional local dev preview snapshot must remain tagged `source: "demo_simulated"`, `is_simulated: true` (`DEMO / SIMULATED`).

---

## 5. Remaining Limitations Before School Rollout

- Persistence is browser-local (`localStorage` + IndexedDB); no multi-device real-time sync or backend server.
- No SMS / WhatsApp / push gateway wired (notifications are in-app local previews or labeled `prepared_external`).
- No physical RFID / biometric boarding scanners or live GPS hardware connected.
- Transport fee rules remain configurable and require formal school management approval before live billing.
- Parent login portal is prepared via self-ownership architecture (`students` link), not yet built as a separate parent login flow.
