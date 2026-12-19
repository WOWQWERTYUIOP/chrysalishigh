import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { EnquiryModule } from "@/components/portal/modules/enquiry-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/enquiry")({
  beforeLoad: guardStaffRoute("manage_enquiries"),
  component: StaffEnquiryPage,
});

function StaffEnquiryPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Admissions"
        title="Admissions Enquiries & Follow-Ups"
        description="Track prospective admissions, filter by academic year and enquiry date, and record parent follow-up calls or visits."
      />
      <EnquiryModule />
    </div>
  );
}
