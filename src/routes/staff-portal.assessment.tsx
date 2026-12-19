import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { AssessmentModule } from "@/components/portal/modules/assessment-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/assessment")({
  beforeLoad: guardStaffRoute("manage_assessments"),
  component: StaffAssessmentPage,
});

function StaffAssessmentPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Academics"
        title="Assessment & Marks"
        description="Review branch assessments, publish evaluations, and enter student scores."
      />
      <AssessmentModule />
    </div>
  );
}
