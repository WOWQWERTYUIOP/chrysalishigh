import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { TimetableEditor } from "@/components/portal/timetable-editor";

export const Route = createFileRoute("/teacher-portal/timetable")({
  head: () => ({
    meta: [
      { title: "Timetable — Chrysalis Teacher Portal" },
      {
        name: "description",
        content: "Edit and publish class timetables, download PDF or Excel schedules, and print.",
      },
    ],
  }),
  component: TeacherTimetable,
});

function TeacherTimetable() {
  const { profile } = useAuth();
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <TimetableEditor
        editorName={profile?.full_name ?? "Class Teacher"}
        subtitle="Edit and publish class schedules so students always see the latest published version."
      />
    </div>
  );
}
