import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { EnquiryModule } from "@/components/portal/modules/enquiry-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/enquiry")({
  beforeLoad: guardTeacherRoute("manage_enquiries"),
  component: TeacherEnquiryPage,
});

function TeacherEnquiryPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Admissions"
        title="Admissions Enquiries"
        description="Role-gated admissions prospect management."
      />
      <EnquiryModule />
    </div>
  );
}
