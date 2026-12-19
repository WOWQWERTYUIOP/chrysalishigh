import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { CurriculumModule } from "@/components/portal/modules/curriculum-module";
import { guardStaffRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/staff-portal/curriculum")({
  beforeLoad: guardStaffRoute("manage_curriculum"),
  head: () => ({
    meta: [
      { title: "Curriculum & Syllabus — Chrysalis Staff Portal" },
      {
        name: "description",
        content:
          "Manage branch syllabus coverage, units, learning objectives, and study materials.",
      },
    ],
  }),
  component: StaffCurriculumPage,
});

function StaffCurriculumPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Academics"
        title="Curriculum & Syllabus Coverage"
        description="Manage subject-wise units, learning objectives, study attachments, and topic completion across branch sections."
      />
      <CurriculumModule />
    </div>
  );
}
