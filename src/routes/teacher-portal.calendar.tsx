import { createFileRoute } from "@tanstack/react-router";
import { CalendarWorkspace } from "@/components/portal/calendar-workspace";

export const Route = createFileRoute("/teacher-portal/calendar")({
  component: TeacherCalendarPage,
});

function TeacherCalendarPage() {
  return <CalendarWorkspace portalBase="teacher" />;
}
