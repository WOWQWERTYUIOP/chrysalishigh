import type {
  TransportConfig,
  TransportGpsSnapshot,
  TransportGpsSource,
} from "@/lib/storage/types";

/**
 * Clean vendor-neutral GPS & Live Tracking Integration Boundary.
 *
 * IMPORTANT:
 * - Chrysalis Connect currently has NO GPS hardware, SIM tracker, telematics vendor,
 *   or live mapping service connected.
 * - Operational endpoints MUST report `availability: "unavailable"` until a verified
 *   provider adapter is configured on a backend service.
 * - Any optional dev simulation snapshot is explicitly stamped `is_simulated: true`,
 *   `source: "demo_simulated"`, and `modeLabel: "DEMO / SIMULATED"` and MUST remain
 *   separate from real operational vehicle coordinates.
 */

export type GpsAvailabilityState =
  "live" | "stale" | "driver_phone_fallback" | "hardware_pending" | "disabled" | "demo_simulated";

export interface GpsTrackingStatus {
  vehicleId: string;
  availability: GpsAvailabilityState;
  source: TransportGpsSource;
  providerName: string | null;
  modeLabel: string;
  isSimulated: boolean;
  hasCoordinates: boolean;
  latitude: number | null;
  longitude: number | null;
  speedKmph: number | null;
  headingDeg: number | null;
  currentStopName: string | null;
  etaMinutes: number | null;
  delayStatus: "on_time" | "delayed" | "unknown";
  freshnessSeconds: number | null;
  freshnessLabel: string;
  driverPhoneFallback: string | null;
  recordedAt: string | null;
  guidance: string;
}

export interface GpsProviderAdapter {
  readonly providerKey: string;
  readonly displayName: string;
  readonly isLiveHardware: boolean;
  fetchVehicleSnapshot(vehicleId: string): Promise<TransportGpsSnapshot | null>;
}

/**
 * Default unconfigured adapter. Always reports unavailable without fabricating GPS points.
 */
export const UNCONFIGURED_GPS_ADAPTER: GpsProviderAdapter = {
  providerKey: "unconfigured",
  displayName: "No GPS Hardware Connected",
  isLiveHardware: false,
  async fetchVehicleSnapshot() {
    return null;
  },
};

export function evaluateGpsTrackingStatus(opts: {
  vehicleId: string;
  gpsEnabled: boolean;
  gpsDeviceId: string | null;
  snapshot: TransportGpsSnapshot | null;
  config: Pick<TransportConfig, "gps_provider_mode" | "gps_freshness_threshold_seconds"> | null;
  driverPhoneFallback: string | null;
  nowMs?: number;
}): GpsTrackingStatus {
  const thresholdSec = opts.config?.gps_freshness_threshold_seconds ?? 120;
  const providerMode = opts.config?.gps_provider_mode ?? "hardware_pending";
  const nowMs = opts.nowMs ?? Date.now();

  if (providerMode === "disabled") {
    return {
      vehicleId: opts.vehicleId,
      availability: "disabled",
      source: "unavailable",
      providerName: null,
      modeLabel: "Tracking Disabled",
      isSimulated: false,
      hasCoordinates: false,
      latitude: null,
      longitude: null,
      speedKmph: null,
      headingDeg: null,
      currentStopName: null,
      etaMinutes: null,
      delayStatus: "unknown",
      freshnessSeconds: null,
      freshnessLabel: "Disabled by school policy",
      driverPhoneFallback: opts.driverPhoneFallback,
      recordedAt: null,
      guidance: "Live GPS tracking is disabled in Transport Settings.",
    };
  }

  const snap = opts.snapshot;
  if (snap && snap.source === "demo_simulated") {
    const recordedMs = Date.parse(snap.recorded_at);
    const freshnessSeconds = Number.isFinite(recordedMs)
      ? Math.max(0, Math.round((nowMs - recordedMs) / 1000))
      : null;
    return {
      vehicleId: opts.vehicleId,
      availability: "demo_simulated",
      source: "demo_simulated",
      providerName: snap.provider_name ?? "Local Dev Simulator",
      modeLabel: "DEMO / SIMULATED",
      isSimulated: true,
      hasCoordinates: snap.latitude !== null && snap.longitude !== null,
      latitude: snap.latitude,
      longitude: snap.longitude,
      speedKmph: snap.speed_kmph,
      headingDeg: snap.heading_deg,
      currentStopName: snap.current_stop_name,
      etaMinutes: snap.eta_minutes,
      delayStatus: snap.delay_status,
      freshnessSeconds,
      freshnessLabel:
        freshnessSeconds !== null ? `Simulated ${freshnessSeconds}s ago` : "Simulated snapshot",
      driverPhoneFallback: snap.driver_phone_fallback ?? opts.driverPhoneFallback,
      recordedAt: snap.recorded_at,
      guidance: "Non-operational DEMO/SIMULATED preview snapshot. Not real vehicle telemetry.",
    };
  }

  if (
    snap &&
    (snap.source === "hardware" || snap.source === "driver_phone") &&
    !snap.is_simulated
  ) {
    const recordedMs = Date.parse(snap.recorded_at);
    const freshnessSeconds = Number.isFinite(recordedMs)
      ? Math.max(0, Math.round((nowMs - recordedMs) / 1000))
      : null;
    const isFresh = freshnessSeconds !== null && freshnessSeconds <= thresholdSec;
    return {
      vehicleId: opts.vehicleId,
      availability: isFresh
        ? snap.source === "driver_phone"
          ? "driver_phone_fallback"
          : "live"
        : "stale",
      source: snap.source,
      providerName:
        snap.provider_name ??
        (snap.source === "driver_phone" ? "Driver Phone Check-in" : "Hardware Telematics"),
      modeLabel: isFresh
        ? snap.source === "driver_phone"
          ? "Driver Phone Fallback"
          : "Live GPS"
        : "Signal Stale",
      isSimulated: false,
      hasCoordinates: snap.latitude !== null && snap.longitude !== null,
      latitude: snap.latitude,
      longitude: snap.longitude,
      speedKmph: snap.speed_kmph,
      headingDeg: snap.heading_deg,
      currentStopName: snap.current_stop_name,
      etaMinutes: snap.eta_minutes,
      delayStatus: snap.delay_status,
      freshnessSeconds,
      freshnessLabel:
        freshnessSeconds !== null
          ? freshnessSeconds < 60
            ? `Updated ${freshnessSeconds}s ago`
            : `Updated ${Math.round(freshnessSeconds / 60)}m ago`
          : "Timestamp unavailable",
      driverPhoneFallback: snap.driver_phone_fallback ?? opts.driverPhoneFallback,
      recordedAt: snap.recorded_at,
      guidance: isFresh
        ? "Location feed active."
        : "Last location update exceeded freshness threshold; confirm status via driver phone.",
    };
  }

  return {
    vehicleId: opts.vehicleId,
    availability: providerMode === "driver_phone" ? "driver_phone_fallback" : "hardware_pending",
    source: providerMode === "driver_phone" ? "driver_phone" : "unavailable",
    providerName: null,
    modeLabel:
      providerMode === "driver_phone" ? "Driver Phone Fallback" : "Live GPS Pending Hardware",
    isSimulated: false,
    hasCoordinates: false,
    latitude: null,
    longitude: null,
    speedKmph: null,
    headingDeg: null,
    currentStopName: null,
    etaMinutes: null,
    delayStatus: "unknown",
    freshnessSeconds: null,
    freshnessLabel: "No live telemetry received",
    driverPhoneFallback: opts.driverPhoneFallback,
    recordedAt: null,
    guidance:
      opts.gpsEnabled && opts.gpsDeviceId
        ? `Device ${opts.gpsDeviceId} registered; awaiting backend telematics ingestion endpoint.`
        : "No GPS hardware connected. Connect a telematics vendor adapter or use manual trip check-ins.",
  };
}

/**
 * Helper describing required backend fields when integrating a real telematics vendor.
 */
export const GPS_HARDWARE_INTEGRATION_CONTRACT = {
  requiredEnvVars: ["GPS_PROVIDER_KEY", "GPS_API_BASE_URL", "GPS_WEBHOOK_SECRET"],
  ingestionEndpoint: "/api/v1/transport/gps/ingest",
  supportedSources: ["hardware", "driver_phone"] as const,
  securityNotes: [
    "Verify vendor webhook HMAC signature on the server before accepting coordinates.",
    "Never expose raw GPS vendor API keys to the browser client.",
    "Scope live bus location queries strictly to assigned student/parent, transport staff, security, or CEO.",
  ],
};
