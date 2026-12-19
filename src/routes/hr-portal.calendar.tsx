import { createFileRoute } from "@tanstack/react-router";
import { CalendarWorkspace } from "@/components/portal/calendar-workspace";

export const Route = createFileRoute("/hr-portal/calendar")({
  component: HrCalendarPage,
});

function HrCalendarPage() {
  return <CalendarWorkspace portalBase="hr" />;
}
