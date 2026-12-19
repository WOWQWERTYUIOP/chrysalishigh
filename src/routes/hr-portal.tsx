import { createFileRoute, Navigate, Outlet } from "@tanstack/react-router";
import { Building2, Info } from "lucide-react";
import { PortalShell } from "@/components/portal/shell";
import { hrDockNav, hrNav } from "@/components/portal/nav-config";
import { useAuth } from "@/hooks/use-auth";
import { BranchScopeProvider, useBranchScope } from "@/lib/portal-scope";
import { Select } from "@/components/portal/ui-kit";
import { guardPortalLayout } from "@/lib/route-guards";

export const Route = createFileRoute("/hr-portal")({
  ssr: false,
  beforeLoad: guardPortalLayout(["hr_admin", "system_admin", "ceo"], "/hr"),
  component: HrPortalLayout,
});

function HrScopeBar() {
  const { branches, selectedBranchId, setSelectedBranchId, canSwitchAll } = useBranchScope();
  const { isOrgWide } = useAuth();
  const activeBranch = branches.find((b) => b.id === selectedBranchId);

  return (
    <div className="border-b border-line bg-paper/70 px-4 py-2.5 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
          <Info className="h-3.5 w-3.5 shrink-0 text-[color:var(--signal)]" />
          <span>
            Illustrative workforce data stored locally in browser{" "}
            <code className="mono">localStorage</code> (dev mode) ·{" "}
            <strong className="font-medium text-foreground">
              {isOrgWide
                ? "Organisation-wide access"
                : `Scoped to ${branches.map((b) => b.code).join(", ") || "assigned branch"}`}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Building2 className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
          {canSwitchAll ? (
            <Select
              aria-label="Filter HR by branch"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-9 min-w-[210px] py-1 text-xs"
            >
              <option value="all">
                {isOrgWide
                  ? `All Branches (${branches.length})`
                  : `All Authorised Branches (${branches.length})`}
              </option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name.replace("Chrysalis High · ", "")} ({b.code})
                </option>
              ))}
            </Select>
          ) : (
            <span className="rounded-full border border-line bg-paper-2 px-3 py-1 text-xs font-medium">
              {activeBranch?.name.replace("Chrysalis High · ", "") ?? branches[0]?.name ?? "Branch"}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function HrPortalLayout() {
  const { user, loading, roles, accessibleBranches, isOrgWide } = useAuth();
  const allowed = roles.some((r) => r === "hr_admin" || r === "system_admin" || r === "ceo");

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas text-sm text-[color:var(--ink-soft)]">
        Loading HR Portal…
      </div>
    );
  }
  if (!user || !allowed) {
    return <Navigate to="/hr" />;
  }

  return (
    <BranchScopeProvider
      branches={accessibleBranches}
      canSwitchAll={isOrgWide || accessibleBranches.length > 1}
    >
      <PortalShell nav={hrNav} dock={hrDockNav} label="HR Portal">
        <HrScopeBar />
        <Outlet />
      </PortalShell>
    </BranchScopeProvider>
  );
}
