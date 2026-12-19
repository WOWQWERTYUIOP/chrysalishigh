import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { RotateCcw, Shield, User } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { GhostButton, SectionCard } from "@/components/portal/ui-kit";
import { EmployeeSelfServiceWorkspace } from "@/components/hr/employee-self-service";
import { useAuth } from "@/hooks/use-auth";
import { erpRepo } from "@/lib/storage/repository";

export const Route = createFileRoute("/hr-portal/profile")({
  component: HrProfilePage,
});

function HrProfilePage() {
  const { profile, user, roles, accessibleBranches, isOrgWide, signOut } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  function handleResetDemo() {
    erpRepo.resetDemoDatabase();
    qc.invalidateQueries();
    toast.success("Local demo dataset restored to defaults.");
  }

  return (
    <div className="mx-auto max-w-5xl px-6 py-8 space-y-6">
      <PortalPageHeader
        eyebrow="HR Account"
        title="Profile & Self-Service"
        description="Your role permissions, authorised campus scope, and personal HR self-service workspace."
      />
      <SectionCard>
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-full bg-[color:var(--signal-soft)] text-[color:var(--signal)]">
            <User className="h-6 w-6" />
          </div>
          <div>
            <div className="text-lg font-semibold">{profile?.full_name ?? "HR Administrator"}</div>
            <div className="text-sm text-[color:var(--ink-soft)]">{user?.email}</div>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-[12px] border border-line bg-paper-2 p-3.5">
            <dt className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Roles
            </dt>
            <dd className="mt-1 flex items-center gap-1.5 text-sm font-medium">
              <Shield className="h-4 w-4 text-[color:var(--signal)]" />
              {roles.join(", ")}
            </dd>
          </div>
          <div className="rounded-[12px] border border-line bg-paper-2 p-3.5">
            <dt className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Branch Scope
            </dt>
            <dd className="mt-1 text-sm font-medium">
              {isOrgWide
                ? `All ${accessibleBranches.length} branches (Organisation-wide)`
                : accessibleBranches.map((b) => b.name.replace("Chrysalis High · ", "")).join(", ")}
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          <GhostButton
            type="button"
            onClick={async () => {
              await signOut();
              navigate({ to: "/hr" });
            }}
          >
            Sign out
          </GhostButton>
          <GhostButton type="button" onClick={handleResetDemo}>
            <RotateCcw className="h-4 w-4" />
            Reset local demo data
          </GhostButton>
        </div>
      </SectionCard>

      <EmployeeSelfServiceWorkspace
        title="My Personal HR Record"
        subtitle="Check-in/out, leave balances, payslips, and documents for your HR account."
      />
    </div>
  );
}
