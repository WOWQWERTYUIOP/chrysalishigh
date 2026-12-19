import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeftRight, ChevronRight, LogOut, Menu, Shield, X } from "lucide-react";
import { dockNav, getSwitchablePortalWorkspaces, navItemKey, type NavItem } from "./nav-config";
import { ChrysalisLogo } from "./logo";
import { useAuth } from "@/hooks/use-auth";
import { usePerfMode } from "@/hooks/use-perf-mode";
import { cn } from "@/lib/utils";

const PORTAL_ROOTS = new Set([
  "/dashboard",
  "/teacher-portal",
  "/staff-portal",
  "/hr-portal",
  "/ceo-portal",
  "/security-portal",
]);

const ROLE_LABELS: Record<string, string> = {
  system_admin: "Super Admin",
  ceo: "CEO",
  hr_admin: "HR Admin",
  campus_admin: "School Admin",
  teacher: "Teacher",
  security_staff: "Security",
  student: "Student",
  parent: "Parent",
};

function isItemActive(item: NavItem, pathname: string, hash: string): boolean {
  const cleanHash = hash.replace(/^#/, "");
  if (item.hash) {
    return pathname === item.to && cleanHash === item.hash;
  }
  if (PORTAL_ROOTS.has(item.to)) {
    return pathname === item.to && !cleanHash;
  }
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function MobileDock({
  items = dockNav,
  drawerItems = [],
  portalLabel,
}: {
  items?: NavItem[];
  drawerItems?: NavItem[];
  portalLabel?: string;
}) {
  const { pathname, hash } = useRouterState({
    select: (s) => ({
      pathname: s.location.pathname,
      hash: s.location.hash ?? "",
    }),
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user, profile, roles, accessibleBranches, isOrgWide, signOut } = useAuth();
  const { disableAnimations } = usePerfMode();
  const navigate = useNavigate();

  const primaryItems = useMemo(() => items.slice(0, 4), [items]);
  const switchablePortals = useMemo(() => getSwitchablePortalWorkspaces(roles), [roles]);

  const drawerHasActiveRoute = useMemo(
    () => drawerItems.some((item) => isItemActive(item, pathname, hash)),
    [drawerItems, pathname, hash],
  );

  // Close drawer cleanly on route navigation
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname, hash]);

  // Escape key & scroll lock while drawer is open
  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen]);

  const groupedDrawer = useMemo(() => {
    const groups = new Map<string, NavItem[]>();
    for (const item of drawerItems) {
      const groupName = item.group ?? "Modules";
      const existing = groups.get(groupName);
      if (existing) existing.push(item);
      else groups.set(groupName, [item]);
    }
    return Array.from(groups.entries());
  }, [drawerItems]);

  const displayName = profile?.full_name ?? user?.email?.split("@")[0] ?? "User";
  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");
  const primaryRoleLabel = roles[0] ? (ROLE_LABELS[roles[0]] ?? roles[0]) : "Portal";
  const branchLabel = isOrgWide
    ? `All ${accessibleBranches.length} Branches`
    : (profile?.campuses?.name ?? accessibleBranches[0]?.name ?? null);

  const signOutTarget = pathname.startsWith("/hr-portal")
    ? "/hr"
    : pathname.startsWith("/ceo-portal")
      ? "/ceo"
      : pathname.startsWith("/security-portal")
        ? "/security"
        : pathname.startsWith("/staff-portal")
          ? "/staff"
          : pathname.startsWith("/teacher-portal")
            ? "/teacher"
            : "/auth";

  return (
    <>
      <nav
        aria-label="Mobile primary navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-[color-mix(in_srgb,var(--paper)_94%,transparent)] pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_28px_-12px_rgba(19,26,44,0.18)] backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto grid h-16 max-w-xl grid-cols-5 items-stretch px-1">
          {primaryItems.map((item) => {
            const active = isItemActive(item, pathname, hash);
            const Icon = item.icon;
            const shortLabel = item.mobileLabel ?? item.label;
            return (
              <Link
                key={navItemKey(item)}
                to={item.to}
                hash={item.hash}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-[12px] px-1 py-1.5 transition-colors",
                  active
                    ? "text-[color:var(--signal)]"
                    : "text-[color:var(--ink-soft)] hover:text-[color:var(--ink)]",
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-[2.5px] w-8 rounded-b-full bg-[color:var(--signal)]"
                  />
                )}
                <span
                  className={cn(
                    "grid h-7 w-10 place-items-center rounded-full transition-colors",
                    active && "bg-[color:var(--signal-soft)]",
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={active ? 2.1 : 1.75} />
                </span>
                <span className="max-w-full truncate text-[10px] font-medium leading-none tracking-[-0.02em] sm:text-[11px]">
                  {shortLabel}
                </span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={drawerOpen}
            aria-controls="mobile-erp-drawer"
            className={cn(
              "relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-[12px] px-1 py-1.5 transition-colors",
              drawerOpen || drawerHasActiveRoute
                ? "text-[color:var(--signal)]"
                : "text-[color:var(--ink-soft)] hover:text-[color:var(--ink)]",
            )}
          >
            {(drawerOpen || drawerHasActiveRoute) && (
              <span
                aria-hidden="true"
                className="absolute top-0 h-[2.5px] w-8 rounded-b-full bg-[color:var(--signal)]"
              />
            )}
            <span
              className={cn(
                "grid h-7 w-10 place-items-center rounded-full transition-colors",
                (drawerOpen || drawerHasActiveRoute) && "bg-[color:var(--signal-soft)]",
              )}
            >
              <Menu
                className="h-[18px] w-[18px]"
                strokeWidth={drawerOpen || drawerHasActiveRoute ? 2.1 : 1.75}
              />
            </span>
            <span className="max-w-full truncate text-[10px] font-medium leading-none tracking-[-0.02em] sm:text-[11px]">
              Menu
            </span>
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {drawerOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <motion.div
              initial={disableAnimations ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={disableAnimations ? undefined : { opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setDrawerOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            />

            <motion.aside
              id="mobile-erp-drawer"
              initial={disableAnimations ? false : { x: "100%" }}
              animate={{ x: 0 }}
              exit={disableAnimations ? undefined : { x: "100%" }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 right-0 flex h-dvh w-[min(88vw,360px)] flex-col border-l border-line bg-paper pt-[env(safe-area-inset-top)] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-foreground shadow-2xl"
            >
              {/* Drawer Header */}
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                <div className="min-w-0">
                  <ChrysalisLogo className="h-8" />
                  <div className="mt-1 flex items-center gap-2">
                    <span className="mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--signal)]">
                      {portalLabel ?? `${primaryRoleLabel} Portal`}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close navigation menu"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-paper-2 text-[color:var(--ink-soft)] transition hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Drawer Scrollable Modules */}
              <div className="flex-1 overflow-y-auto px-4 py-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                    All Modules
                  </h2>
                  <span className="mono text-[10px] text-[color:var(--ink-soft)]">
                    {drawerItems.length} {drawerItems.length === 1 ? "item" : "items"}
                  </span>
                </div>

                {groupedDrawer.length > 0 && (
                  <div className="space-y-5">
                    {groupedDrawer.map(([groupName, groupItems]) => (
                      <div key={groupName}>
                        <div className="mono mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                          {groupName}
                        </div>
                        <ul className="space-y-1">
                          {groupItems.map((item) => {
                            const Icon = item.icon;
                            const active = isItemActive(item, pathname, hash);
                            return (
                              <li key={navItemKey(item)}>
                                <Link
                                  to={item.to}
                                  hash={item.hash}
                                  onClick={() => setDrawerOpen(false)}
                                  aria-current={active ? "page" : undefined}
                                  className={cn(
                                    "flex min-h-[44px] items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-sm font-medium transition-colors",
                                    active
                                      ? "bg-[color:var(--signal-soft)] text-[color:var(--signal)]"
                                      : "text-foreground hover:bg-paper-2",
                                  )}
                                >
                                  <span className="flex min-w-0 items-center gap-3">
                                    <Icon
                                      className="h-[18px] w-[18px] shrink-0"
                                      strokeWidth={1.75}
                                    />
                                    <span className="truncate">{item.label}</span>
                                  </span>
                                  <ChevronRight
                                    className={cn(
                                      "h-4 w-4 shrink-0 transition-opacity",
                                      active
                                        ? "opacity-100 text-[color:var(--signal)]"
                                        : "opacity-40",
                                    )}
                                  />
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}

                {switchablePortals.length > 1 && (
                  <div className="mt-6 border-t border-line pt-4">
                    <div className="mono mb-1.5 flex items-center gap-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                      <ArrowLeftRight className="h-3 w-3 text-[color:var(--signal)]" />
                      Switch Portal Workspace
                    </div>
                    <ul className="space-y-1">
                      {switchablePortals.map((portal) => {
                        const isCurrentPortal =
                          portal.to === "/dashboard"
                            ? !pathname.startsWith("/teacher-portal") &&
                              !pathname.startsWith("/staff-portal") &&
                              !pathname.startsWith("/hr-portal") &&
                              !pathname.startsWith("/ceo-portal") &&
                              !pathname.startsWith("/security-portal")
                            : pathname.startsWith(portal.to);
                        return (
                          <li key={portal.to}>
                            <Link
                              to={portal.to}
                              onClick={() => setDrawerOpen(false)}
                              className={cn(
                                "flex min-h-[42px] items-center justify-between rounded-[12px] px-3 py-2 text-xs font-semibold transition-colors",
                                isCurrentPortal
                                  ? "bg-[color:var(--signal-soft)] text-[color:var(--signal)]"
                                  : "border border-line bg-paper-2/60 text-foreground hover:bg-paper-2",
                              )}
                            >
                              <span>{portal.label}</span>
                              <ChevronRight className="h-3.5 w-3.5 opacity-60" />
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>

              {/* Drawer Account Footer */}
              <div className="border-t border-line bg-paper-2/50 px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[color:var(--signal)] to-[color:var(--violet)] text-xs font-semibold text-white">
                      {initials || "?"}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">{displayName}</div>
                      <div className="mono flex items-center gap-1 truncate text-[10px] text-[color:var(--ink-soft)]">
                        <Shield className="h-2.5 w-2.5 shrink-0 text-[color:var(--signal)]" />
                        <span>
                          {profile?.grade
                            ? `${primaryRoleLabel} · ${profile.grade}`
                            : primaryRoleLabel}
                        </span>
                      </div>
                      {branchLabel && (
                        <div className="truncate text-[10px] text-[color:var(--ink-soft)]">
                          {branchLabel}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      setDrawerOpen(false);
                      await signOut();
                      navigate({ to: signOutTarget });
                    }}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-[12px] border border-line bg-paper px-3 py-1.5 text-xs font-semibold text-[color:var(--ink-soft)] transition hover:text-foreground"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
