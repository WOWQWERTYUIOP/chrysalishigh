import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { CurriculumModule } from "@/components/portal/modules/curriculum-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/planner")({
  beforeLoad: guardTeacherRoute("manage_curriculum"),
  head: () => ({
    meta: [
      { title: "Curriculum & Planner — Chrysalis Teacher Portal" },
      {
        name: "description",
        content:
          "Track syllabus coverage chapter by chapter, attach study materials, and mark topics complete.",
      },
    ],
  }),
  component: PlannerPage,
});

function PlannerPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
      <PortalPageHeader
        eyebrow="Curriculum & Academic Planner"
        title="Curriculum & Syllabus Coverage"
        description="Manage subject-wise syllabus units, chapters, learning objectives, and study materials per class section."
      />
      <CurriculumModule />
    </div>
  );
}
