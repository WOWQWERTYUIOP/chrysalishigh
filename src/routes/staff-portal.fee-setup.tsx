import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { FeesModule } from "@/components/portal/modules/fees-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/fee-setup")({
  beforeLoad: guardStaffRoute("manage_fees"),
  component: StaffFeeSetupPage,
});

function StaffFeeSetupPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Finance"
        title="Fee Setup"
        description="Configure grade-band fee heads, billing frequencies, due dates, and active statuses."
      />
      <FeesModule mode="setup" />
    </div>
  );
}
