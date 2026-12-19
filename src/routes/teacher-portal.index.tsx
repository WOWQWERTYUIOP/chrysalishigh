import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Calendar, CalendarCheck, School } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { StatCard } from "@/components/portal/ui-kit";
import {
  AdmissionsEnquiriesWidget,
  BirthdaysWidget,
  ClassDetailsWidget,
  DashboardNotificationsWidget,
  EventsWidget,
  ModuleShortcutGrid,
  SectionAttendanceWidget,
} from "@/components/portal/staff-dashboard-widgets";
import { listCalendarEvents, listScopedClassesWithStats, stQk } from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";

export const Route = createFileRoute("/teacher-portal/")({
  component: TeacherDashboard,
});

function TeacherDashboard() {
  const { profile, user, roles } = useAuth();
  const qc = useQueryClient();

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st"] });
      void qc.invalidateQueries({ queryKey: ["admissions"] });
      void qc.invalidateQueries({ queryKey: ["teacher-hw-count"] });
    });
  }, [qc]);

  const displayName = profile?.full_name ?? "Teacher";
  const greeting =
    new Date().getHours() < 12
      ? "Good morning"
      : new Date().getHours() < 18
        ? "Good afternoon"
        : "Good evening";

  const classesQ = useQuery({
    queryKey: stQk.dashboardClasses(user?.id, profile?.campus_id),
    queryFn: () =>
      listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
  });

  const eventsQ = useQuery({
    queryKey: stQk.events(profile?.campus_id),
    queryFn: () => listCalendarEvents({ userId: user?.id, branchId: profile?.campus_id }),
  });

  const hwCountQ = useQuery({
    queryKey: ["teacher-hw-count", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await erpRepo.from("homework_items").select("id");
      return (data ?? []).length;
    },
  });

  const classes = classesQ.data ?? [];
  const totalStudents = classes.reduce((s, c) => s + c.studentCount, 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Workspace"
        title={`${greeting}, ${displayName.split(" ")[0]}`}
        description={`${profile?.campuses?.name ?? "Chrysalis High"} · Daily classes, attendance, communication & academic workflow.`}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          icon={School}
          label="Assigned Classes"
          value={classes.length}
          hint={`${totalStudents} students in scope`}
        />
        <StatCard
          icon={BookOpen}
          label="Active Homework"
          value={hwCountQ.data ?? 0}
          hint="Published & scheduled"
          tone="muted"
        />
        <StatCard
          icon={Calendar}
          label="Upcoming Events"
          value={(eventsQ.data ?? []).length}
          hint="Academic calendar"
          tone="ember"
        />
        <StatCard
          icon={CalendarCheck}
          label="Today"
          value={new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" })}
          hint={new Date().toLocaleDateString(undefined, { weekday: "long" })}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ModuleShortcutGrid portalBase="teacher" roles={roles} />
        </div>
        <DashboardNotificationsWidget
          userId={user?.id}
          roles={roles}
          branchId={profile?.campus_id}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ClassDetailsWidget
            userId={user?.id}
            roles={roles}
            branchId={profile?.campus_id}
            portalBase="teacher"
          />
        </div>
        <EventsWidget
          userId={user?.id}
          roles={roles}
          branchId={profile?.campus_id}
          organizerName={displayName}
          calendarTo="/teacher-portal/calendar"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SectionAttendanceWidget
            userId={user?.id}
            roles={roles}
            branchId={profile?.campus_id}
            attendanceBasePath="/teacher-portal/attendance"
          />
        </div>
        <BirthdaysWidget
          userId={user?.id}
          roles={roles}
          branchId={profile?.campus_id}
          portalBase="teacher"
        />
      </div>

      <AdmissionsEnquiriesWidget
        userId={user?.id}
        roles={roles}
        branchId={profile?.campus_id}
        enquiryRoute="/teacher-portal/enquiry"
      />
    </div>
  );
}
