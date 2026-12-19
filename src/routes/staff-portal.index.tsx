import { useEffect } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Users, GraduationCap, School, Megaphone } from "lucide-react";
import { getCampusStats } from "@/lib/staff-admin.functions";
import { useAuth } from "@/hooks/use-auth";
import { erpRepo } from "@/lib/storage/repository";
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

export const Route = createFileRoute("/staff-portal/")({
  component: StaffDashboard,
});

function StaffDashboard() {
  const { profile, user, roles } = useAuth();
  const qc = useQueryClient();

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["staff-stats"] });
      void qc.invalidateQueries({ queryKey: ["st"] });
      void qc.invalidateQueries({ queryKey: ["admissions"] });
    });
  }, [qc]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["staff-stats", profile?.campus_id ?? "default"],
    queryFn: () => getCampusStats({ data: {} }),
    staleTime: 30_000,
  });

  const displayName = profile?.full_name ?? "Admin";
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <PortalPageHeader
        eyebrow="School Admin Portal"
        title={`${greeting}, ${displayName.split(" ")[0]}`}
        description={`${profile?.campuses?.name ?? "Chrysalis High"} · Full branch oversight across classes, attendance, communication, fees, and admissions.`}
      />

      {error ? (
        <div className="rounded-[16px] border border-line bg-paper p-6 text-sm text-red-500">
          {(error as Error).message}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          icon={Users}
          label="Students"
          value={isLoading ? "…" : (data?.counts.students ?? 0)}
        />
        <StatCard
          icon={GraduationCap}
          label="Teachers"
          value={isLoading ? "…" : (data?.counts.teachers ?? 0)}
          tone="muted"
        />
        <StatCard
          icon={School}
          label="Classes"
          value={isLoading ? "…" : (data?.counts.classes ?? 0)}
          tone="ember"
        />
        <StatCard
          icon={Megaphone}
          label="Notices"
          value={isLoading ? "…" : (data?.counts.notices ?? 0)}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ModuleShortcutGrid portalBase="staff" roles={roles} />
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
            portalBase="staff"
          />
        </div>
        <EventsWidget
          userId={user?.id}
          roles={roles}
          branchId={profile?.campus_id}
          organizerName={displayName}
          calendarTo="/staff-portal/calendar"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SectionAttendanceWidget
            userId={user?.id}
            roles={roles}
            branchId={profile?.campus_id}
            attendanceBasePath="/staff-portal/attendance"
          />
        </div>
        <BirthdaysWidget
          userId={user?.id}
          roles={roles}
          branchId={profile?.campus_id}
          portalBase="staff"
        />
      </div>

      <AdmissionsEnquiriesWidget
        userId={user?.id}
        roles={roles}
        branchId={profile?.campus_id}
        enquiryRoute="/staff-portal/enquiry"
      />
    </div>
  );
}
