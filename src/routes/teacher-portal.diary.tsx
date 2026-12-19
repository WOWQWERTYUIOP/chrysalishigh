import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { DiaryModule } from "@/components/portal/modules/diary-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/diary")({
  beforeLoad: guardTeacherRoute("manage_diary"),
  component: TeacherDiaryPage,
});

function TeacherDiaryPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Student Diary"
        title="Student Diary"
        description="Record daily diary notes, reminders, homework summaries, and teacher comments for a class or individual student."
      />
      <DiaryModule />
    </div>
  );
}
