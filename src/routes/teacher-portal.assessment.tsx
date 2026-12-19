import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { AssessmentModule } from "@/components/portal/modules/assessment-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/assessment")({
  beforeLoad: guardTeacherRoute("manage_assessments"),
  component: TeacherAssessmentPage,
});

function TeacherAssessmentPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Academics"
        title="Assessment & Marks"
        description="Create tests, quizzes, and lab practicals and record student marks for your assigned classes."
      />
      <AssessmentModule />
    </div>
  );
}
