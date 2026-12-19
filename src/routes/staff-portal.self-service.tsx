import { createFileRoute } from "@tanstack/react-router";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { EmployeeSelfServiceWorkspace } from "@/components/hr/employee-self-service";

export const Route = createFileRoute("/staff-portal/self-service")({
  component: StaffSelfServicePage,
});

function StaffSelfServicePage() {
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Staff Account & HR"
        title="My HR & Self-Service"
        description="Manage your attendance check-in/out, leave requests, payslips, HR documents, and self-appraisals."
      />
      <EmployeeSelfServiceWorkspace />
    </div>
  );
}
