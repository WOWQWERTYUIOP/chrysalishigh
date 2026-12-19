import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UsersRound } from "lucide-react";
import { erpRepo } from "@/lib/storage/repository";
import { guardPortalLayout } from "@/lib/route-guards";
import { PortalShell } from "@/components/portal/shell";
import { parentNav, parentDockNav } from "@/components/portal/nav-config";
import { useAuth } from "@/hooks/use-auth";
import {
  getActiveParentGuardianContext,
  getParentOverviewSnapshot,
  parentQk,
  subscribeParentPortalUpdates,
  type EnrichedParentChildLink,
  type ParentGuardianContextResult,
} from "@/lib/parent-api";
import { cn } from "@/lib/utils";

interface ParentPortalContextValue {
  context: ParentGuardianContextResult | null;
  childrenList: EnrichedParentChildLink[];
  activeChildId: string | null;
  activeChild: EnrichedParentChildLink | null;
  setActiveChildId: (studentId: string) => void;
  unreadNotifications: number;
  unreadMessages: number;
  loading: boolean;
}

const ParentPortalContext = createContext<ParentPortalContextValue>({
  context: null,
  childrenList: [],
  activeChildId: null,
  activeChild: null,
  setActiveChildId: () => {},
  unreadNotifications: 0,
  unreadMessages: 0,
  loading: true,
});

export function useParentPortal() {
  return useContext(ParentPortalContext);
}

export const Route = createFileRoute("/parent-portal")({
  ssr: false,
  beforeLoad: guardPortalLayout(["parent", "system_admin"], "/parent"),
  component: ParentPortalLayout,
});

function ParentPortalLayout() {
  const { user, roles, session, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !session) {
      const expired = erpRepo.consumeSessionExpiredFlag();
      void navigate({
        to: "/parent",
        ...(expired ? { search: { reason: "expired" } } : {}),
      });
    }
  }, [loading, session, navigate]);

  useEffect(() => {
    return subscribeParentPortalUpdates(() => {
      void qc.invalidateQueries({ queryKey: parentQk.all });
    });
  }, [qc]);

  const contextQ = useQuery({
    queryKey: parentQk.context(user?.id),
    enabled: Boolean(user?.id),
    queryFn: () => getActiveParentGuardianContext({ userId: user?.id, roles }),
  });

  const overviewQ = useQuery({
    queryKey: parentQk.overview(user?.id),
    enabled: Boolean(user?.id),
    queryFn: () => getParentOverviewSnapshot({ userId: user?.id, roles }),
  });

  const childrenList = useMemo(() => contextQ.data?.children ?? [], [contextQ.data?.children]);

  useEffect(() => {
    if (childrenList.length === 0) {
      if (selectedChildId !== null) setSelectedChildId(null);
      return;
    }
    if (!selectedChildId || !childrenList.some((c) => c.student.id === selectedChildId)) {
      setSelectedChildId(childrenList[0]!.student.id);
    }
  }, [childrenList, selectedChildId]);

  const activeChild = useMemo(
    () => childrenList.find((c) => c.student.id === selectedChildId) ?? childrenList[0] ?? null,
    [childrenList, selectedChildId],
  );

  const value: ParentPortalContextValue = {
    context: contextQ.data ?? null,
    childrenList,
    activeChildId: activeChild?.student.id ?? null,
    activeChild,
    setActiveChildId: setSelectedChildId,
    unreadNotifications: overviewQ.data?.totalUnreadNotifications ?? 0,
    unreadMessages: overviewQ.data?.totalUnreadMessages ?? 0,
    loading: loading || contextQ.isLoading,
  };

  return (
    <ParentPortalContext.Provider value={value}>
      <PortalShell nav={parentNav} dock={parentDockNav} label="Parent Portal">
        {childrenList.length > 0 && (
          <div className="border-b border-line bg-paper/70 px-4 py-2.5 sm:px-6">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
                <UsersRound className="h-3.5 w-3.5 shrink-0 text-[color:var(--signal)]" />
                <span className="font-medium text-foreground">Viewing Student</span>
                {activeChild && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeChild.campus?.name ?? "Campus"} · {activeChild.classLabel}
                    </span>
                  </>
                )}
              </div>

              <div
                role="tablist"
                aria-label="Switch active child"
                className="flex flex-wrap items-center gap-1.5"
              >
                {childrenList.map((ch) => {
                  const isActive = ch.student.id === activeChild?.student.id;
                  return (
                    <button
                      key={ch.student.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setSelectedChildId(ch.student.id)}
                      className={cn(
                        "inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-[10px] border px-3 py-1.5 text-xs font-medium transition",
                        isActive
                          ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                          : "border-line bg-paper text-[color:var(--ink-soft)] hover:border-[color:var(--signal)]/50 hover:text-foreground",
                      )}
                    >
                      <span>{ch.student.full_name}</span>
                      <span
                        className={cn(
                          "tabular-nums text-[11px]",
                          isActive ? "text-white/80" : "text-[color:var(--ink-soft)]",
                        )}
                      >
                        ({ch.classLabel.replace("Grade ", "")})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        <Outlet />
      </PortalShell>
    </ParentPortalContext.Provider>
  );
}
