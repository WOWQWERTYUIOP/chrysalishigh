import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Building2, RotateCcw, Shield, User } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { GhostButton, SectionCard } from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { erpRepo } from "@/lib/storage/repository";

export const Route = createFileRoute("/ceo-portal/profile")({
  component: CeoProfilePage,
});

function CeoProfilePage() {
  const { profile, user, roles, accessibleBranches, signOut } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const org = erpRepo.getDatabase().organisation;

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Executive Identity"
        title="CEO Profile & Organisation"
        description="Executive oversight credentials and local preview storage controls."
      />
      <SectionCard>
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-full bg-[color:var(--signal-soft)] text-[color:var(--signal)]">
            <User className="h-6 w-6" />
          </div>
          <div>
            <div className="text-lg font-semibold">
              {profile?.full_name ?? "Chief Executive Officer"}
            </div>
            <div className="text-sm text-[color:var(--ink-soft)]">{user?.email}</div>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-[12px] border border-line bg-paper-2 p-3.5">
            <dt className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Organisation
            </dt>
            <dd className="mt-1 flex items-center gap-1.5 text-sm font-medium">
              <Building2 className="h-4 w-4 text-[color:var(--signal)]" />
              {org.name} ({org.academic_year})
            </dd>
          </div>
          <div className="rounded-[12px] border border-line bg-paper-2 p-3.5">
            <dt className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Access Scope
            </dt>
            <dd className="mt-1 flex items-center gap-1.5 text-sm font-medium">
              <Shield className="h-4 w-4 text-[color:var(--signal)]" />
              {roles.join(", ")} · All {accessibleBranches.length} branches
            </dd>
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          <GhostButton
            type="button"
            onClick={async () => {
              await signOut();
              navigate({ to: "/ceo" });
            }}
          >
            Sign out
          </GhostButton>
          <GhostButton
            type="button"
            onClick={() => {
              erpRepo.resetDemoDatabase();
              qc.invalidateQueries();
              toast.success("Illustrative local demo data reset to defaults.");
            }}
          >
            <RotateCcw className="h-4 w-4" />
            Reset local demo data
          </GhostButton>
        </div>
      </SectionCard>
    </div>
  );
}
