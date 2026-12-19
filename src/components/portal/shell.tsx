import { useMemo, useState, type ReactNode } from "react";
import { PortalSidebar } from "./sidebar";
import { TopBar } from "./topbar";
import { MobileDock } from "./mobile-dock";
import { GlobalSearchPanel, GlobalSearchProvider } from "./command-palette";
import { ScholisaFooter } from "./scholisa-footer";
import { PortalErrorBoundary } from "./portal-error-boundary";
import { studentNav, dockNav, resolvePortalNavigation, type NavItem } from "./nav-config";
import { useAuth } from "@/hooks/use-auth";

export function PortalShell({
  children,
  nav = studentNav,
  dock = dockNav,
  extraDrawerItems,
  label,
}: {
  children: ReactNode;
  nav?: NavItem[];
  dock?: NavItem[];
  extraDrawerItems?: NavItem[];
  label?: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const { roles } = useAuth();

  const resolvedNav = useMemo(
    () =>
      resolvePortalNavigation({
        nav,
        dock,
        roles,
        extraDrawerItems,
      }),
    [nav, dock, roles, extraDrawerItems],
  );

  const portalLabel =
    label ??
    (roles.includes("parent") && !roles.includes("student") ? "Parent Portal" : "Student Portal");

  return (
    <GlobalSearchProvider navItems={resolvedNav.sidebarItems}>
      <div className="flex min-h-dvh w-full bg-canvas text-foreground">
        <PortalSidebar
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
          items={resolvedNav.sidebarItems}
          label={label}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar navItems={resolvedNav.sidebarItems} />
          <div className="relative flex min-h-0 flex-1 flex-col">
            <main className="min-w-0 flex-1 pb-6 lg:pb-4">
              <PortalErrorBoundary scopeLabel={portalLabel}>{children}</PortalErrorBoundary>
            </main>
            <div className="pb-20 lg:pb-2">
              <ScholisaFooter />
            </div>
            <GlobalSearchPanel />
          </div>
        </div>
        <MobileDock
          items={resolvedNav.mobileDockItems}
          drawerItems={resolvedNav.mobileDrawerItems}
          portalLabel={portalLabel}
        />
      </div>
    </GlobalSearchProvider>
  );
}
