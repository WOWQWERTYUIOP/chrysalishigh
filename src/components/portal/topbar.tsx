import {
  Bell,
  LogOut,
  MapPin,
  Moon,
  Shield,
  Sun,
  ArrowLeftRight,
  CheckCheck,
  X,
} from "lucide-react";
import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "@/lib/theme";
import { SearchTrigger } from "./command-palette";
import { useAuth } from "@/hooks/use-auth";
import { type NavItem } from "./nav-config";
import {
  listNotificationsForUser,
  markAllNotificationsRead,
  markNotificationRead,
  resolveNotificationRouteForRoles,
  stQk,
} from "@/lib/staff-teacher-api";
import { cn } from "@/lib/utils";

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

export function TopBar(_props?: { navItems?: NavItem[] }) {
  const { theme, toggle } = useTheme();
  const { profile, user, roles, accessibleBranches, isOrgWide, signOut } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const notificationsQ = useQuery({
    queryKey: stQk.notifications(user?.id, profile?.campus_id),
    enabled: !!user?.id,
    queryFn: () =>
      listNotificationsForUser({
        userId: user?.id,
        roles,
        branchId: profile?.campus_id,
      }),
    refetchInterval: 25_000,
  });

  const notifications = useMemo(() => notificationsQ.data ?? [], [notificationsQ.data]);
  const unreadCount = useMemo(() => notifications.filter((n) => !n.isRead).length, [notifications]);

  const displayName = profile?.full_name ?? user?.email?.split("@")[0] ?? "Guest";
  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");

  const primaryRole = roles[0] ? (ROLE_LABELS[roles[0]] ?? roles[0]) : null;
  const scopeLabel = isOrgWide
    ? `All ${accessibleBranches.length} Branches`
    : accessibleBranches.length > 1
      ? `${accessibleBranches.length} Branches`
      : (profile?.campuses?.name ?? accessibleBranches[0]?.name);

  const isSysAdmin = roles.includes("system_admin");
  const isCeo = roles.includes("ceo");

  const signOutTarget = pathname.startsWith("/parent-portal")
    ? "/parent"
    : pathname.startsWith("/hr-portal")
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

  const handleMarkRead = (id: string, linkTo?: string) => {
    if (user?.id) {
      markNotificationRead(id, user.id);
      void qc.invalidateQueries({ queryKey: stQk.notifications(user?.id, profile?.campus_id) });
    }
    const targetRoute = resolveNotificationRouteForRoles(linkTo, roles);
    if (targetRoute) {
      setNotifOpen(false);
      navigate({ to: targetRoute as never });
    }
  };

  const handleMarkAllRead = () => {
    if (!user?.id) return;
    markAllNotificationsRead(user.id, roles, profile?.campus_id);
    void qc.invalidateQueries({ queryKey: stQk.notifications(user?.id, profile?.campus_id) });
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-[color-mix(in_srgb,var(--canvas)_85%,transparent)] px-4 backdrop-blur-md sm:px-6 lg:px-8">
      <SearchTrigger />

      {scopeLabel && (
        <div className="hidden items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-[12px] font-medium text-[color:var(--ink-soft)] md:flex">
          <MapPin className="h-3.5 w-3.5 text-[color:var(--signal)]" />
          <span className="max-w-[220px] truncate">{scopeLabel}</span>
        </div>
      )}

      {(isSysAdmin || isCeo) && (
        <div className="relative hidden sm:block">
          <button
            type="button"
            onClick={() => setSwitcherOpen((o) => !o)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-paper px-3 text-xs font-medium text-[color:var(--ink-soft)] transition hover:text-[color:var(--ink)]"
            title="Switch portal workspace"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-[color:var(--signal)]" />
            <span>Portals</span>
          </button>
          {switcherOpen && (
            <div
              onMouseLeave={() => setSwitcherOpen(false)}
              className="absolute right-0 mt-2 w-52 rounded-[16px] border border-line bg-paper p-2 shadow-xl"
            >
              <div className="mono px-2.5 py-1 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                Switch Portal
              </div>
              {[
                { to: "/ceo-portal", label: "CEO Executive Portal", show: isSysAdmin || isCeo },
                { to: "/hr-portal", label: "HR & Workforce Portal", show: isSysAdmin || isCeo },
                { to: "/staff-portal", label: "School Admin Portal", show: isSysAdmin },
                { to: "/teacher-portal", label: "Teacher Portal", show: isSysAdmin },
                { to: "/security-portal", label: "Security Gate Portal", show: isSysAdmin },
                { to: "/parent-portal", label: "Parent Portal", show: isSysAdmin },
                { to: "/dashboard", label: "Student Portal", show: isSysAdmin },
              ]
                .filter((p) => p.show)
                .map((p) => (
                  <Link
                    key={p.to}
                    to={p.to}
                    onClick={() => setSwitcherOpen(false)}
                    className="block rounded-[10px] px-2.5 py-2 text-xs font-medium text-foreground transition hover:bg-paper-2"
                  >
                    {p.label}
                  </Link>
                ))}
            </div>
          )}
        </div>
      )}

      <div className="relative">
        <button
          type="button"
          onClick={() => setNotifOpen((o) => !o)}
          aria-label="Notifications"
          className="relative flex h-10 w-10 items-center justify-center rounded-full border border-line bg-paper text-[color:var(--ink-soft)] transition hover:text-[color:var(--ink)]"
        >
          <Bell className="h-[18px] w-[18px]" strokeWidth={1.75} />
          {unreadCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid min-h-[18px] min-w-[18px] place-items-center rounded-full bg-[color:var(--ember)] px-1 text-[10px] font-bold text-white">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>

        {notifOpen && (
          <div className="absolute right-0 mt-2 w-80 overflow-hidden rounded-[18px] border border-line bg-paper shadow-2xl sm:w-96">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <div className="text-sm font-semibold">Notifications</div>
                <div className="text-[11px] text-[color:var(--ink-soft)]">
                  {unreadCount} unread · {scopeLabel ?? "Campus"}
                </div>
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-[color:var(--signal)] hover:bg-paper-2"
                  >
                    <CheckCheck className="h-3 w-3" /> Mark all read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  aria-label="Close notifications"
                  className="grid h-7 w-7 place-items-center rounded-full text-[color:var(--ink-soft)] hover:bg-paper-2"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-line">
              {notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[color:var(--ink-soft)]">
                  No notifications for your role yet.
                </div>
              ) : (
                notifications.slice(0, 12).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleMarkRead(n.id, n.link_to)}
                    className={cn(
                      "flex w-full flex-col gap-1 px-4 py-3 text-left transition hover:bg-paper-2",
                      !n.isRead && "bg-[color-mix(in_srgb,var(--signal)_6%,transparent)]",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="mono rounded-full bg-paper-2 px-2 py-0.5 text-[9px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                        {n.category}
                      </span>
                      <span className="text-[10px] text-[color:var(--ink-soft)]">
                        {new Date(n.created_at).toLocaleString("en-IN", {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      {!n.isRead && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--signal)]" />
                      )}
                      <span className="truncate">{n.title}</span>
                    </div>
                    <p className="line-clamp-2 text-xs text-[color:var(--ink-soft)]">{n.message}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      <button
        onClick={toggle}
        aria-label="Toggle theme"
        className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-full border border-line bg-paper text-[color:var(--ink-soft)] transition hover:text-[color:var(--ink)]"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={theme}
            initial={{ rotate: -60, opacity: 0 }}
            animate={{ rotate: 0, opacity: 1 }}
            exit={{ rotate: 60, opacity: 0 }}
            transition={{ duration: 0.28 }}
          >
            {theme === "dark" ? (
              <Sun className="h-[18px] w-[18px]" strokeWidth={1.75} />
            ) : (
              <Moon className="h-[18px] w-[18px]" strokeWidth={1.75} />
            )}
          </motion.div>
        </AnimatePresence>
      </button>

      <div className="hidden items-center gap-3 rounded-full border border-line bg-paper py-1.5 pl-1.5 pr-2 sm:flex">
        <div className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-[color:var(--signal)] to-[color:var(--violet)] text-xs font-semibold text-white">
          {initials || "?"}
        </div>
        <div className="text-right leading-tight">
          <div className="text-[13px] font-semibold">{displayName}</div>
          <div className="mono flex items-center justify-end gap-1 text-[10px] text-[color:var(--ink-soft)]">
            {profile?.grade ? (
              <span>{profile.grade}</span>
            ) : primaryRole ? (
              <>
                <Shield className="h-2.5 w-2.5 text-[color:var(--signal)]" />
                <span>{primaryRole}</span>
              </>
            ) : null}
          </div>
        </div>
        <button
          onClick={async () => {
            await signOut();
            navigate({ to: signOutTarget });
          }}
          aria-label="Sign out"
          className="ml-1 flex h-8 w-8 items-center justify-center rounded-full text-[color:var(--ink-soft)] transition hover:bg-paper-2 hover:text-[color:var(--ink)]"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
