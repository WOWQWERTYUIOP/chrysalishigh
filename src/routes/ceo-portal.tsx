import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createFileRoute, Navigate, Outlet } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarRange, Info } from "lucide-react";
import { PortalShell } from "@/components/portal/shell";
import { ceoDockNav, ceoNav } from "@/components/portal/nav-config";
import { useAuth } from "@/hooks/use-auth";
import { BranchScopeProvider, useBranchScope } from "@/lib/portal-scope";
import { Select, TextInput } from "@/components/portal/ui-kit";
import { guardPortalLayout } from "@/lib/route-guards";
import { erpRepo } from "@/lib/storage/repository";
import { subscribeCeoUpdates, type CeoDateFilter, type CeoDatePreset } from "@/lib/ceo-api";

export const Route = createFileRoute("/ceo-portal")({
  ssr: false,
  beforeLoad: guardPortalLayout(["ceo", "system_admin"], "/ceo"),
  component: CeoPortalLayout,
});

interface CeoDateFilterContextValue {
  dateFilter: CeoDateFilter;
  setPreset: (preset: CeoDatePreset) => void;
  setCustomRange: (startDate: string, endDate: string) => void;
  resetDateFilter: () => void;
}

const DEFAULT_DATE_FILTER: CeoDateFilter = {
  preset: "all",
  startDate: null,
  endDate: null,
};

const CeoDateFilterContext = createContext<CeoDateFilterContextValue>({
  dateFilter: DEFAULT_DATE_FILTER,
  setPreset: () => {},
  setCustomRange: () => {},
  resetDateFilter: () => {},
});

export function useCeoDateFilter() {
  return useContext(CeoDateFilterContext);
}

function CeoDateFilterProvider({ children }: { children: ReactNode }) {
  const [dateFilter, setDateFilter] = useState<CeoDateFilter>(DEFAULT_DATE_FILTER);

  const setPreset = (preset: CeoDatePreset) => {
    if (preset === "custom") {
      const today = new Date().toISOString().slice(0, 10);
      const d = new Date();
      d.setDate(d.getDate() - 29);
      const thirtyAgo = d.toISOString().slice(0, 10);
      setDateFilter((prev) => ({
        preset: "custom",
        startDate: prev.startDate ?? thirtyAgo,
        endDate: prev.endDate ?? today,
      }));
      return;
    }
    setDateFilter({ preset, startDate: null, endDate: null });
  };

  const setCustomRange = (startDate: string, endDate: string) => {
    setDateFilter({
      preset: "custom",
      startDate: startDate || null,
      endDate: endDate || null,
    });
  };

  const resetDateFilter = () => {
    setDateFilter(DEFAULT_DATE_FILTER);
  };

  return (
    <CeoDateFilterContext.Provider
      value={{ dateFilter, setPreset, setCustomRange, resetDateFilter }}
    >
      {children}
    </CeoDateFilterContext.Provider>
  );
}

function CeoScopeBar() {
  const { branches, selectedBranchId, setSelectedBranchId, canSwitchAll } = useBranchScope();
  const { dateFilter, setPreset, setCustomRange, resetDateFilter } = useCeoDateFilter();
  const active = branches.find((b) => b.id === selectedBranchId);

  return (
    <div className="border-b border-line bg-paper/70 px-4 py-2.5 sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
          <Info className="h-3.5 w-3.5 shrink-0 text-[color:var(--signal)]" />
          <span>
            Live executive aggregations from school records ·{" "}
            <strong className="font-medium text-foreground">
              {active
                ? `Branch Drill-Down: ${active.name.replace("Chrysalis High · ", "")}`
                : `Consolidated Organisation (${branches.length} ${branches.length === 1 ? "Branch" : "Branches"})`}
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <CalendarRange className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
            <Select
              aria-label="CEO date window"
              value={dateFilter.preset}
              onChange={(e) => setPreset(e.target.value as CeoDatePreset)}
              className="h-9 min-w-[148px] py-1 text-xs"
            >
              <option value="all">All Recorded Dates</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="custom">Custom Range</option>
            </Select>
          </div>

          {dateFilter.preset === "custom" && (
            <div className="flex items-center gap-1.5">
              <TextInput
                type="date"
                aria-label="Start date"
                value={dateFilter.startDate ?? ""}
                onChange={(e) => setCustomRange(e.target.value, dateFilter.endDate ?? "")}
                className="h-9 w-[136px] py-1 text-xs"
              />
              <span className="text-xs text-[color:var(--ink-soft)]">to</span>
              <TextInput
                type="date"
                aria-label="End date"
                value={dateFilter.endDate ?? ""}
                onChange={(e) => setCustomRange(dateFilter.startDate ?? "", e.target.value)}
                className="h-9 w-[136px] py-1 text-xs"
              />
            </div>
          )}

          {dateFilter.preset !== "all" && (
            <button
              type="button"
              onClick={resetDateFilter}
              className="rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-[color:var(--ink-soft)] hover:bg-paper-2 hover:text-foreground"
            >
              Reset Dates
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <Building2 className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
            <Select
              aria-label="CEO branch drill-down"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="h-9 min-w-[215px] py-1 text-xs"
            >
              {canSwitchAll && (
                <option value="all">All Branches · Consolidated View ({branches.length})</option>
              )}
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name.replace("Chrysalis High · ", "")} ({b.code})
                </option>
              ))}
            </Select>
          </div>

          {canSwitchAll && selectedBranchId !== "all" && (
            <button
              type="button"
              onClick={() => setSelectedBranchId("all")}
              className="rounded-full border border-line bg-paper px-3 py-1 text-xs font-medium text-[color:var(--signal)] hover:bg-paper-2"
            >
              All Branches
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function CeoPortalLayout() {
  const qc = useQueryClient();
  const { user, loading, roles } = useAuth();
  const allowed = roles.some((r) => r === "ceo" || r === "system_admin");
  const accessibleBranches = user ? erpRepo.getAccessibleBranches(user.id) : [];

  useEffect(() => {
    return subscribeCeoUpdates(() => {
      qc.invalidateQueries({ queryKey: ["ceo"] });
    });
  }, [qc]);

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas text-sm text-[color:var(--ink-soft)]">
        Loading Executive Portal…
      </div>
    );
  }
  if (!user || !allowed) {
    return <Navigate to="/ceo" />;
  }

  return (
    <BranchScopeProvider branches={accessibleBranches} canSwitchAll={accessibleBranches.length > 1}>
      <CeoDateFilterProvider>
        <PortalShell nav={ceoNav} dock={ceoDockNav} label="CEO Portal">
          <CeoScopeBar />
          <Outlet />
        </PortalShell>
      </CeoDateFilterProvider>
    </BranchScopeProvider>
  );
}
