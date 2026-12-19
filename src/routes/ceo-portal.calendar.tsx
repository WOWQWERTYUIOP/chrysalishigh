import { createFileRoute } from "@tanstack/react-router";
import { CalendarWorkspace } from "@/components/portal/calendar-workspace";

export const Route = createFileRoute("/ceo-portal/calendar")({
  component: CeoCalendarPage,
});

function CeoCalendarPage() {
  return <CalendarWorkspace portalBase="ceo" />;
}
