import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { FeesModule } from "@/components/portal/modules/fees-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/fee-collection")({
  beforeLoad: guardStaffRoute("manage_fees"),
  component: StaffFeeCollectionPage,
});

function StaffFeeCollectionPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Finance"
        title="Fee Collection"
        description="Review branch fee receipts, track pending dues, record local payments, and export fee ledgers."
      />
      <FeesModule mode="collection" />
    </div>
  );
}
