import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { DiaryModule } from "@/components/portal/modules/diary-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/diary")({
  beforeLoad: guardStaffRoute("manage_diary"),
  component: StaffDiaryPage,
});

function StaffDiaryPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Student Diary"
        title="Student Diary"
        description="Oversee and post daily student diary notes and reminders across sections."
      />
      <DiaryModule />
    </div>
  );
}
