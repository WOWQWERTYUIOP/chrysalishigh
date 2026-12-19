import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { MagicalMomentsModule } from "@/components/portal/modules/magical-moments-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/magical-moments")({
  beforeLoad: guardStaffRoute("manage_magical_moments"),
  component: StaffMagicalMomentsPage,
});

function StaffMagicalMomentsPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Highlights"
        title="Magical Moments"
        description="Browse and celebrate student highlights across the campus."
      />
      <MagicalMomentsModule />
    </div>
  );
}
