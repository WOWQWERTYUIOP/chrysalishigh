import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { ClassworkModule } from "@/components/portal/modules/classwork-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/classwork")({
  beforeLoad: guardStaffRoute("manage_classwork"),
  component: StaffClassworkPage,
});

function StaffClassworkPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Academics"
        title="Classwork"
        description="Review and manage daily classwork logs across branch sections."
      />
      <ClassworkModule />
    </div>
  );
}
