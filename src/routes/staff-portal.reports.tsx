import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { ReportsModule } from "@/components/portal/modules/reports-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/reports")({
  beforeLoad: guardStaffRoute("view_academic_reports"),
  component: StaffReportsPage,
});

function StaffReportsPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Analytics"
        title="Reports & Export"
        description="Branch-wide attendance, student performance, classwork, diary, notice, and enquiry reports."
      />
      <ReportsModule />
    </div>
  );
}
