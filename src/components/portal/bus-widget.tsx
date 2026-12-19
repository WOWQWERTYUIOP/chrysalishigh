import { Bus, Satellite } from "lucide-react";
import { useLiveStudentTransport } from "@/lib/transport";

export function BusWidget({ compact = false }: { compact?: boolean }) {
  const info = useLiveStudentTransport();

  return (
    <div className="card-surface card-hover relative overflow-hidden p-5">
      <div
        className="absolute -right-6 -top-6 h-32 w-32 rounded-full bg-[color:var(--signal-soft)] blur-2xl"
        aria-hidden
      />
      <div className="relative">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-[color:var(--signal)] text-white">
              <Bus className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                My Bus
              </div>
              <div className="mono text-lg font-semibold leading-none">{info.busNumber}</div>
            </div>
          </div>
          {(info.latestTripStatus || info.gateStatus) && (
            <span className="rounded-full border border-line bg-paper-2 px-2.5 py-0.5 text-[11px] font-medium capitalize text-[color:var(--ink-soft)]">
              {(info.latestTripStatus ?? info.gateStatus ?? "").replace(/_/g, " ")}
            </span>
          )}
        </div>

        {!compact && (
          <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
            <Row
              label="Route"
              value={info.routeName ? `${info.route} · ${info.routeName}` : info.route}
              mono
            />
            <Row label="Driver" value={info.driver} />
            <Row label="Pickup" value={info.pickupTime} mono />
            <Row label="Drop" value={info.dropTime} mono />
          </div>
        )}
        {compact && (
          <div className="mb-4 flex items-center gap-6 text-sm">
            <Row label="Pickup" value={info.pickupTime} mono />
            <Row label="Driver" value={info.driver} />
          </div>
        )}

        {!info.isSelfTransport && (
          <div className="flex items-center gap-2 rounded-[14px] border border-line bg-paper-2/70 px-3.5 py-2.5 text-xs text-[color:var(--ink-soft)]">
            <Satellite className="h-4 w-4 shrink-0 text-[color:var(--signal)]" />
            <span>
              <strong className="text-foreground">{info.gpsStatus.modeLabel}</strong>
              {" — "}
              {info.gpsStatus.isSimulated
                ? "Simulated preview only (not live hardware)"
                : info.gpsStatus.hasCoordinates
                  ? info.gpsStatus.freshnessLabel
                  : "Live GPS awaits hardware integration"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
        {label}
      </div>
      <div className={`mt-0.5 text-[13px] font-medium ${mono ? "mono" : ""}`}>{value}</div>
    </div>
  );
}
