import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { ClassworkModule } from "@/components/portal/modules/classwork-module";
import { guardTeacherRoute } from "@/lib/route-guards";

export const Route = createFileRoute("/teacher-portal/classwork")({
  beforeLoad: guardTeacherRoute("manage_classwork"),
  component: TeacherClassworkPage,
});

function TeacherClassworkPage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Academics"
        title="Classwork"
        description="Log daily classwork topics, instructions, and board notes or worksheets for your assigned classes."
      />
      <ClassworkModule />
    </div>
  );
}
