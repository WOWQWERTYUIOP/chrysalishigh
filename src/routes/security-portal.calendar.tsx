import { createFileRoute } from "@tanstack/react-router";
import { CalendarWorkspace } from "@/components/portal/calendar-workspace";

export const Route = createFileRoute("/security-portal/calendar")({
  component: SecurityCalendarPage,
});

function SecurityCalendarPage() {
  return <CalendarWorkspace portalBase="security" />;
}
