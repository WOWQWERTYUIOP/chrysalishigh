import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Shield, User } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { GhostButton, SectionCard } from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/security-portal/profile")({
  component: SecurityProfilePage,
});

function SecurityProfilePage() {
  const { profile, user, roles, accessibleBranches, signOut } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Security Account"
        title="Officer Profile"
        description="Your assigned branch gate and permissions."
      />
      <SectionCard>
        <div className="flex items-center gap-4">
          <div className="grid h-14 w-14 place-items-center rounded-full bg-[color:var(--signal-soft)] text-[color:var(--signal)]">
            <User className="h-6 w-6" />
          </div>
          <div>
            <div className="text-lg font-semibold">{profile?.full_name ?? "Security Officer"}</div>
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
              Assigned Branch
            </dt>
            <dd className="mt-1 text-sm font-medium">
              {accessibleBranches.map((b) => b.name).join(", ") || "—"}
            </dd>
          </div>
        </dl>

        <div className="mt-6">
          <GhostButton
            type="button"
            onClick={async () => {
              await signOut();
              navigate({ to: "/security" });
            }}
          >
            Sign out
          </GhostButton>
        </div>
      </SectionCard>
    </div>
  );
}
