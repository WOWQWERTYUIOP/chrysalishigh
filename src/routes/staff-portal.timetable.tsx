import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { TimetableEditor } from "@/components/portal/timetable-editor";

export const Route = createFileRoute("/staff-portal/timetable")({
  head: () => ({
    meta: [
      { title: "Timetable — Chrysalis Staff Portal" },
      {
        name: "description",
        content:
          "Edit and publish campus class timetables, download PDF or Excel schedules, and print.",
      },
    ],
  }),
  component: AdminTimetable,
});

function AdminTimetable() {
  const { profile } = useAuth();
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <TimetableEditor
        editorName={profile?.full_name ?? "School Office"}
        subtitle="Edit any class schedule, export to PDF or Excel, and publish directly to students."
      />
    </div>
  );
}
