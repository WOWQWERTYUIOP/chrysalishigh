import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { AttendanceWorkspace } from "@/components/portal/attendance-workspace";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/attendance")({
  beforeLoad: guardTeacherRoute("mark_assigned_attendance"),
  validateSearch: (search: Record<string, unknown>): { classId?: string; date?: string } => ({
    classId: typeof search.classId === "string" ? search.classId : undefined,
    date: typeof search.date === "string" ? search.date : undefined,
  }),
  component: TeacherAttendance,
});

function TeacherAttendance() {
  const { classId, date } = Route.useSearch();
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Attendance"
        title="Class attendance"
        description="Mark daily attendance for your assigned classes, record remarks, inspect past dates, or export CSV summaries."
      />
      <AttendanceWorkspace initialClassId={classId} initialDate={date} />
    </div>
  );
}
