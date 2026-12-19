import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { CceModule } from "@/components/portal/modules/cce-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/cce")({
  beforeLoad: guardStaffRoute("manage_cce"),
  component: StaffCcePage,
});

function StaffCcePage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Evaluation"
        title="CCE Assessment & Rules"
        description="Configure branch CCE grading rules and review scholastic and co-scholastic marks."
      />
      <CceModule />
    </div>
  );
}
