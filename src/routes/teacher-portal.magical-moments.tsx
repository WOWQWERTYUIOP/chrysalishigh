import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { MagicalMomentsModule } from "@/components/portal/modules/magical-moments-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/magical-moments")({
  beforeLoad: guardTeacherRoute("manage_magical_moments"),
  component: TeacherMagicalMomentsPage,
});

function TeacherMagicalMomentsPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Highlights"
        title="Magical Moments"
        description="Capture and share memorable student milestones, classroom breakthroughs, and co-curricular wins."
      />
      <MagicalMomentsModule />
    </div>
  );
}
