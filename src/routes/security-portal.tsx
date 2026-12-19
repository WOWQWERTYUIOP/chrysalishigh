import { createFileRoute, Navigate, Outlet } from "@tanstack/react-router";
import { Building2, Info } from "lucide-react";
import { PortalShell } from "@/components/portal/shell";
import {
  securityDockNav,
  securityDrawerExtraNav,
  securityNav,
} from "@/components/portal/nav-config";
import { useAuth } from "@/hooks/use-auth";
import { BranchScopeProvider, useBranchScope } from "@/lib/portal-scope";
import { Select } from "@/components/portal/ui-kit";
import { guardPortalLayout } from "@/lib/route-guards";

export const Route = createFileRoute("/security-portal")({
  ssr: false,
  beforeLoad: guardPortalLayout(["security_staff", "system_admin"], "/security"),
  component: SecurityPortalLayout,
});

function SecurityScopeBar() {
  const { branches, selectedBranchId, setSelectedBranchId, canSwitchAll } = useBranchScope();
  const active = branches.find((b) => b.id === selectedBranchId) ?? branches[0];

  return (
    <div className="border-b border-line bg-paper/70 px-4 py-2.5 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
          <Info className="h-3.5 w-3.5 shrink-0 text-[color:var(--signal)]" />
          <span>
            Campus Gate Operations · Local browser preview (
            <code className="mono">localStorage</code>)
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Building2 className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
          {canSwitchAll ? (
            <Select
              aria-label="Security branch"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-9 min-w-[200px] py-1 text-xs"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name.replace("Chrysalis High · ", "")} ({b.code})
                </option>
              ))}
            </Select>
          ) : (
            <span className="rounded-full border border-line bg-paper-2 px-3 py-1 text-xs font-medium">
              {active?.name.replace("Chrysalis High · ", "") ?? "Assigned Gate"}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function SecurityPortalLayout() {
  const { user, loading, roles, accessibleBranches } = useAuth();
  const allowed = roles.some((r) => r === "security_staff" || r === "system_admin");

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas text-sm text-[color:var(--ink-soft)]">
        Loading Security Portal…
      </div>
    );
  }
  if (!user || !allowed) {
    return <Navigate to="/security" />;
  }

  return (
    <BranchScopeProvider
      branches={accessibleBranches}
      canSwitchAll={accessibleBranches.length > 1}
      defaultBranchId={accessibleBranches[0]?.id}
    >
      <PortalShell
        nav={securityNav}
        dock={securityDockNav}
        extraDrawerItems={securityDrawerExtraNav}
        label="Security Gate"
      >
        <SecurityScopeBar />
        <Outlet />
      </PortalShell>
    </BranchScopeProvider>
  );
}
