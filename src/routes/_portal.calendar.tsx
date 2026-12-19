import { createFileRoute } from "@tanstack/react-router";
import { CalendarWorkspace } from "@/components/portal/calendar-workspace";

export const Route = createFileRoute("/_portal/calendar")({
  component: StudentCalendarPage,
});

function StudentCalendarPage() {
  return <CalendarWorkspace portalBase="student" />;
}
