import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { CafeteriaBookletsModule } from "@/components/portal/modules/cafeteria-booklets-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/cafeteria-booklets")({
  beforeLoad: guardStaffRoute("manage_cafeteria_booklets"),
  component: StaffCafeteriaBookletsPage,
});

function StaffCafeteriaBookletsPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Accounts & Cafeteria"
        title="Cafeteria Booklet Management"
        description="Verify parent & student UPI payment screenshots, manage classroom vs Accounts collection queues, and track Breakfast & Lunch booklet issuance."
      />
      <CafeteriaBookletsModule />
    </div>
  );
}
