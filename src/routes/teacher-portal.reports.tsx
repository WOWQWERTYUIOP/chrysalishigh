import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { ReportsModule } from "@/components/portal/modules/reports-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/reports")({
  beforeLoad: guardTeacherRoute("view_academic_reports"),
  component: TeacherReportsPage,
});

function TeacherReportsPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Analytics"
        title="Reports & Export"
        description="Generate attendance, performance, classwork, assessment, and diary reports for your assigned classes."
      />
      <ReportsModule />
    </div>
  );
}
