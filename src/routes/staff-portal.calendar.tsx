import { createFileRoute } from "@tanstack/react-router";
import { CalendarWorkspace } from "@/components/portal/calendar-workspace";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/calendar")({
  beforeLoad: guardStaffRoute("view_dashboard"),
  component: StaffCalendarPage,
});

function StaffCalendarPage() {
  return <CalendarWorkspace portalBase="staff" />;
}
