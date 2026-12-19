import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { CceModule } from "@/components/portal/modules/cce-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/cce")({
  beforeLoad: guardTeacherRoute("manage_cce"),
  component: TeacherCcePage,
});

function TeacherCcePage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Evaluation"
        title="CCE Assessment"
        description="Enter Term 1 and Term 2 scholastic FA/SA marks and co-scholastic skill grades."
      />
      <CceModule />
    </div>
  );
}
