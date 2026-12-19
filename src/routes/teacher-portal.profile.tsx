import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { EmployeeSelfServiceWorkspace } from "@/components/hr/employee-self-service";

export const Route = createFileRoute("/teacher-portal/profile")({
  component: TeacherProfileSelfServicePage,
});

function TeacherProfileSelfServicePage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Account & HR"
        title="Employee Self-Service & Profile"
        description="Access your HR profile, employment history, leave balances, attendance corrections, finalized payslips, documents, and self-appraisals."
      />
      <EmployeeSelfServiceWorkspace />
    </div>
  );
}
