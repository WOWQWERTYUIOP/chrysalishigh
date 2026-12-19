import { createFileRoute } from "@tanstack/react-router";
import { Bell, Bus, Satellite, Wallet } from "lucide-react";
import { Page, PageHeader } from "@/components/portal/page";
import { BusWidget } from "@/components/portal/bus-widget";
import { useLiveStudentTransport } from "@/lib/transport";

export const Route = createFileRoute("/_portal/bus")({ component: BusPage });

function formatInr(n: number) {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function BusPage() {
  const info = useLiveStudentTransport();

  return (
    <Page>
      <PageHeader
        title="Bus & Transport"
        subtitle="Your assigned route, stops, scheduled timings, notices, and transport fee status."
      />
      <div className="grid gap-4 md:grid-cols-2">
        <BusWidget />

        <div className="card-surface p-6">
          <div className="mb-4 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
            <Bus className="h-3.5 w-3.5" />
            {info.isSelfTransport ? "Transport Details" : "Route, Stop & Crew Details"}
          </div>
          <div className="grid gap-3 text-sm">
            <Row
              label="Allocation status"
              value={info.allocationStatus === "none" ? "Not allocated" : info.allocationStatus}
            />
            <Row
              label="Transport mode"
              value={info.transportMode ?? (info.isSelfTransport ? "Self / None" : "School Bus")}
            />
            <Row label="Pickup stop" value={info.pickupLocation} />
            <Row label="Drop stop" value={info.dropLocation} />
            <Row label="Driver" value={info.driver} />
            {info.driverContact && <Row label="Driver contact" value={info.driverContact} mono />}
            <Row label="Bus attendant" value={info.attendant} />
            <Row label="Attendant contact" value={info.attendantContact} mono />
            {info.latestTripNote && <Row label="Latest trip note" value={info.latestTripNote} />}
          </div>
        </div>

        <div className="card-surface p-6">
          <div className="mb-4 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
            <Wallet className="h-3.5 w-3.5" /> Transport Fee Status
          </div>
          {info.transportFeeStatus === "no_rule" ? (
            <p className="text-sm text-[color:var(--ink-soft)]">
              No active transport fee obligation is currently assigned in the central Finance
              ledger.
            </p>
          ) : (
            <div className="grid gap-3 text-sm">
              <Row label="Status" value={info.transportFeeStatus} />
              <Row label="Billed" value={formatInr(info.transportFeeBilledInr)} mono />
              <Row label="Paid" value={formatInr(info.transportFeePaidInr)} mono />
              <Row label="Outstanding" value={formatInr(info.transportFeeOutstandingInr)} mono />
            </div>
          )}
        </div>

        <div className="card-surface p-6">
          <div className="mb-4 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
            <Satellite className="h-3.5 w-3.5" /> Tracking & Notices
          </div>
          <p className="mb-3 text-xs text-[color:var(--ink-soft)]">{info.gpsStatus.guidance}</p>
          {info.notices.length === 0 ? (
            <div className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
              <Bell className="h-3.5 w-3.5" /> No recent transport alerts.
            </div>
          ) : (
            <ul className="space-y-2">
              {info.notices.map((n) => (
                <li
                  key={n.id}
                  className="rounded-[12px] border border-line bg-paper-2/60 p-3 text-xs"
                >
                  <div className="font-semibold">{n.title}</div>
                  <div className="mt-0.5 text-[color:var(--ink-soft)]">{n.message}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Page>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line pb-2 last:border-none">
      <span className="text-xs uppercase tracking-wider text-[color:var(--ink-soft)]">{label}</span>
      <span className={`text-right text-sm font-medium capitalize ${mono ? "mono" : ""}`}>
        {value}
      </span>
    </div>
  );
}
