import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowDownUp,
  Award,
  Bell,
  BookOpen,
  Briefcase,
  Cake,
  Calendar,
  CalendarPlus,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  GraduationCap,
  HelpCircle,
  List,
  Megaphone,
  NotebookPen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  Utensils,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import {
  DEFAULT_SCHOOL_TIMEZONE,
  formatShortDisplayDate,
  getTodayInTimeZone,
  shiftIsoDay,
} from "@/lib/date-timezone";
import {
  admQk,
  findDuplicateEnquiries,
  getAdmissionsAnalytics,
  listEnquiriesFiltered,
  listFollowUpsCategorized,
  saveEnquiryRecord,
  type DateFilterOperator,
} from "@/lib/admissions-api";
import {
  deleteCalendarEvent,
  getClassDetailedBreakdown,
  getNotificationPreferences,
  getSectionAttendanceSnapshot,
  listBranchBirthdays,
  listCalendarEventsFiltered,
  listNotificationsForUser,
  listScopedClassesWithStats,
  markAllNotificationsRead,
  markNotificationRead,
  resolveNotificationRouteForRoles,
  saveCalendarEvent,
  saveNotificationPreferences,
  stQk,
  type BirthdayEntry,
  type ClassStatRow,
  type StaffBirthdayEntry,
} from "@/lib/staff-teacher-api";
import type {
  AppRole,
  CalendarEvent,
  CalendarEventType,
  NotificationCategory,
  PermissionKey,
} from "@/lib/storage/types";
import {
  ErrorState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  Td,
  TextArea,
  TextInput,
  Th,
  useEscapeKey,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

/* ---------------- 14-Module Role-Gated Shortcut Grid ---------------- */

interface ShortcutDef {
  id: string;
  label: string;
  permission: PermissionKey;
  teacherTo: string;
  staffTo: string;
  icon: typeof Wallet;
  accent: string;
}

const SHORTCUTS: ShortcutDef[] = [
  {
    id: "fee-setup",
    label: "Fee Setup",
    permission: "manage_fees",
    teacherTo: "/staff-portal/fee-setup",
    staffTo: "/staff-portal/fee-setup",
    icon: Wallet,
    accent: "var(--ember)",
  },
  {
    id: "curriculum",
    label: "Curriculum",
    permission: "manage_curriculum",
    teacherTo: "/teacher-portal/planner",
    staffTo: "/staff-portal/curriculum",
    icon: BookOpen,
    accent: "var(--signal)",
  },
  {
    id: "students",
    label: "Students",
    permission: "view_dashboard",
    teacherTo: "/teacher-portal/students",
    staffTo: "/staff-portal/students",
    icon: Users,
    accent: "var(--violet)",
  },
  {
    id: "fee-collection",
    label: "Fee Collection",
    permission: "manage_fees",
    teacherTo: "/staff-portal/fee-collection",
    staffTo: "/staff-portal/fee-collection",
    icon: Briefcase,
    accent: "var(--ember)",
  },
  {
    id: "timetable",
    label: "Timetable",
    permission: "view_dashboard",
    teacherTo: "/teacher-portal/timetable",
    staffTo: "/staff-portal/timetable",
    icon: Clock,
    accent: "var(--signal)",
  },
  {
    id: "notices",
    label: "Notice Board",
    permission: "create_notices",
    teacherTo: "/teacher-portal/notices",
    staffTo: "/staff-portal/notices",
    icon: Megaphone,
    accent: "var(--violet)",
  },
  {
    id: "classwork",
    label: "Classwork",
    permission: "manage_classwork",
    teacherTo: "/teacher-portal/classwork",
    staffTo: "/staff-portal/classwork",
    icon: GraduationCap,
    accent: "var(--emerald)",
  },
  {
    id: "diary",
    label: "Student Diary",
    permission: "manage_diary",
    teacherTo: "/teacher-portal/diary",
    staffTo: "/staff-portal/diary",
    icon: NotebookPen,
    accent: "var(--violet)",
  },
  {
    id: "magical-moments",
    label: "Magical Moments",
    permission: "manage_magical_moments",
    teacherTo: "/teacher-portal/magical-moments",
    staffTo: "/staff-portal/magical-moments",
    icon: Sparkles,
    accent: "var(--ember)",
  },
  {
    id: "assessment",
    label: "Assessment",
    permission: "manage_assessments",
    teacherTo: "/teacher-portal/assessment",
    staffTo: "/staff-portal/assessment",
    icon: ClipboardCheck,
    accent: "var(--signal)",
  },
  {
    id: "cce",
    label: "CCE Assessment",
    permission: "manage_cce",
    teacherTo: "/teacher-portal/cce",
    staffTo: "/staff-portal/cce",
    icon: Award,
    accent: "var(--emerald)",
  },
  {
    id: "reports",
    label: "Reports",
    permission: "view_academic_reports",
    teacherTo: "/teacher-portal/reports",
    staffTo: "/staff-portal/reports",
    icon: FileSpreadsheet,
    accent: "var(--emerald)",
  },
  {
    id: "enquiry",
    label: "Enquiry",
    permission: "manage_enquiries",
    teacherTo: "/teacher-portal/enquiry",
    staffTo: "/staff-portal/enquiry",
    icon: HelpCircle,
    accent: "var(--signal)",
  },
  {
    id: "cafeteria-booklets",
    label: "Meal Booklets",
    permission: "manage_cafeteria_booklets",
    teacherTo: "/staff-portal/cafeteria-booklets",
    staffTo: "/staff-portal/cafeteria-booklets",
    icon: Utensils,
    accent: "var(--ember)",
  },
];

export function ModuleShortcutGrid({
  portalBase,
  roles,
}: {
  portalBase: "teacher" | "staff";
  roles: AppRole[];
}) {
  const visible = SHORTCUTS.filter((s) => hasRolePermission(roles, s.permission));

  return (
    <SectionCard
      title="Modules & Daily Tools"
      description="Quick access tailored to your assigned role permissions."
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {visible.map((item) => {
          const Icon = item.icon;
          const target = portalBase === "teacher" ? item.teacherTo : item.staffTo;
          return (
            <Link
              key={item.id}
              to={target as never}
              className="group flex flex-col items-center justify-center gap-2.5 rounded-[16px] border border-line bg-paper-2/70 px-3 py-4 text-center transition hover:border-[color:var(--signal)] hover:bg-paper"
            >
              <div
                className="grid h-10 w-10 place-items-center rounded-[12px] transition group-hover:scale-105"
                style={{
                  backgroundColor: `color-mix(in srgb, ${item.accent} 13%, transparent)`,
                  color: item.accent,
                }}
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <span className="text-xs font-semibold text-foreground">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </SectionCard>
  );
}

/* ---------------- Notifications Activity Widget ---------------- */

const NOTIFICATION_CATEGORIES: NotificationCategory[] = [
  "notice",
  "timetable",
  "event",
  "homework",
  "fee",
  "enquiry",
  "assessment",
  "task",
];

export function DashboardNotificationsWidget({
  userId,
  roles,
  branchId,
}: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [categoryFilter, setCategoryFilter] = useState<NotificationCategory | "all">("all");
  const [prefsOpen, setPrefsOpen] = useState(false);

  const prefsQ = useQuery({
    queryKey: stQk.notificationPrefs(userId),
    enabled: !!userId,
    queryFn: () => getNotificationPreferences(userId),
  });

  const notifQ = useQuery({
    queryKey: [...stQk.notifications(userId, branchId), categoryFilter, prefsQ.data?.updated_at],
    enabled: !!userId,
    queryFn: () =>
      listNotificationsForUser({
        userId,
        roles,
        branchId,
        category: categoryFilter,
      }),
  });

  const rows = notifQ.data ?? [];
  const unread = rows.filter((r) => !r.isRead).length;
  const prefs = prefsQ.data;

  const toggleMuteCategory = (cat: NotificationCategory) => {
    if (!userId || !prefs) return;
    const isMuted = prefs.muted_categories.includes(cat);
    const nextMuted = isMuted
      ? prefs.muted_categories.filter((c) => c !== cat)
      : [...prefs.muted_categories, cat];
    saveNotificationPreferences(userId, { muted_categories: nextMuted });
    void qc.invalidateQueries({ queryKey: stQk.notificationPrefs(userId) });
    void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
  };

  return (
    <SectionCard
      title="Notification"
      description={`${unread} unread update${unread === 1 ? "" : "s"}`}
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Filter notification category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as NotificationCategory | "all")}
            className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-[11px] text-foreground"
          >
            <option value="all">All</option>
            {NOTIFICATION_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {userId && (
            <GhostButton
              type="button"
              onClick={() => setPrefsOpen((o) => !o)}
              className="px-2 py-1 text-xs"
              title="Notification preferences"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </GhostButton>
          )}
          {unread > 0 && userId && (
            <GhostButton
              type="button"
              onClick={() => {
                try {
                  markAllNotificationsRead(userId, roles, branchId);
                  void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
                } catch (err) {
                  toast.error(
                    err instanceof Error ? err.message : "Could not mark notifications read",
                  );
                }
              }}
              className="px-2.5 py-1 text-xs"
            >
              <CheckCheck className="h-3.5 w-3.5" /> Mark read
            </GhostButton>
          )}
        </div>
      }
    >
      {prefsOpen && userId && prefs && (
        <div className="mb-3 rounded-[12px] border border-line bg-paper-2/70 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Notification Preferences</span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
              <input
                type="checkbox"
                checked={prefs.in_app_enabled}
                onChange={(e) => {
                  saveNotificationPreferences(userId, { in_app_enabled: e.target.checked });
                  void qc.invalidateQueries({ queryKey: stQk.notificationPrefs(userId) });
                  void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
                }}
              />
              <span>In-app feed enabled</span>
            </label>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {NOTIFICATION_CATEGORIES.map((cat) => {
              const muted = prefs.muted_categories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleMuteCategory(cat)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize transition",
                    muted
                      ? "border-line bg-paper text-[color:var(--ink-soft)] line-through opacity-60"
                      : "border-[color:var(--signal)]/40 bg-[color-mix(in_srgb,var(--signal)_10%,transparent)] text-foreground",
                  )}
                >
                  {muted ? `Muted: ${cat}` : cat}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-[color:var(--ink-soft)]">
          <Bell className="mb-2 h-5 w-5 opacity-60" />
          {prefs && !prefs.in_app_enabled
            ? "In-app notifications are muted in your preferences."
            : "No recent activity yet."}
        </div>
      ) : (
        <ul className="max-h-64 space-y-2 overflow-y-auto pr-1">
          {rows.slice(0, 8).map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => {
                  if (userId) {
                    try {
                      markNotificationRead(n.id, userId);
                      void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
                    } catch (err) {
                      toast.error(
                        err instanceof Error ? err.message : "Could not mark notification read",
                      );
                    }
                  }
                  const targetRoute = resolveNotificationRouteForRoles(n.link_to, roles);
                  if (targetRoute) {
                    navigate({ to: targetRoute as never });
                  }
                }}
                className={cn(
                  "w-full rounded-[12px] border border-line px-3.5 py-2.5 text-left transition hover:border-[color:var(--signal)]",
                  n.isRead
                    ? "bg-paper-2/40"
                    : "bg-[color-mix(in_srgb,var(--signal)_7%,transparent)]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    {!n.isRead && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--signal)]" />
                    )}
                    {n.title}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">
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
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-[color:var(--ink-soft)]">
                  {n.message}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

/* ---------------- Class Details Widget (Search, Sort, Page Size, Pagination, Reconciled Today Attendance) ---------------- */

export function ClassDetailsWidget({
  userId,
  roles,
  branchId,
  portalBase,
}: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  portalBase: "teacher" | "staff";
}) {
  const { accessibleBranches } = useAuth();
  const [search, setSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState<string>(branchId || "all");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState(1);
  const [inspectClassId, setInspectClassId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<
    | "label"
    | "branchName"
    | "academic_year"
    | "classTeacherName"
    | "studentCount"
    | "todayAttendancePct"
    | "teacherCount"
  >("label");
  const [sortAsc, setSortAsc] = useState(true);

  const effectiveBranch =
    branchFilter === "all" ? (accessibleBranches.length > 1 ? null : branchId) : branchFilter;

  const classesQ = useQuery({
    queryKey: stQk.dashboardClasses(userId, effectiveBranch),
    queryFn: () => listScopedClassesWithStats({ userId, roles, branchId: effectiveBranch }),
  });

  const detailQ = useQuery({
    queryKey: ["st", "class-detail", inspectClassId, userId],
    enabled: Boolean(inspectClassId),
    queryFn: () => getClassDetailedBreakdown(inspectClassId!, { userId, roles }),
  });

  useEscapeKey(Boolean(inspectClassId), () => setInspectClassId(null));

  const yearOptions = useMemo(() => {
    const years = Array.from(new Set((classesQ.data ?? []).map((c) => c.academic_year))).sort();
    return years.length > 0 ? years : ["2025-26", "2026-27"];
  }, [classesQ.data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = (classesQ.data ?? []).filter((c) => {
      if (yearFilter !== "all" && c.academic_year !== yearFilter) return false;
      if (!q) return true;
      return (
        c.label.toLowerCase().includes(q) ||
        (c.subject ?? "").toLowerCase().includes(q) ||
        c.academic_year.toLowerCase().includes(q) ||
        c.classTeacherName.toLowerCase().includes(q) ||
        c.branchName.toLowerCase().includes(q)
      );
    });
    return rows.sort((a, b) => {
      const mul = sortAsc ? 1 : -1;
      if (sortBy === "studentCount") return (a.studentCount - b.studentCount) * mul;
      if (sortBy === "teacherCount") return (a.teacherCount - b.teacherCount) * mul;
      if (sortBy === "branchName") return a.branchName.localeCompare(b.branchName) * mul;
      if (sortBy === "academic_year") return a.academic_year.localeCompare(b.academic_year) * mul;
      if (sortBy === "classTeacherName")
        return a.classTeacherName.localeCompare(b.classTeacherName) * mul;
      if (sortBy === "todayAttendancePct") {
        const av = a.todayAttendancePct ?? -1;
        const bv = b.todayAttendancePct ?? -1;
        return (av - bv) * mul;
      }
      return a.label.localeCompare(b.label) * mul;
    });
  }, [classesQ.data, search, yearFilter, sortBy, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const slice = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortAsc((p) => !p);
    else {
      setSortBy(col);
      setSortAsc(true);
    }
  };

  const studentsRoute =
    portalBase === "teacher" ? "/teacher-portal/students" : "/staff-portal/students";
  const attendanceRoute =
    portalBase === "teacher" ? "/teacher-portal/attendance" : "/staff-portal/attendance";
  const isAdminActor = roles.includes("campus_admin") || roles.includes("system_admin");

  return (
    <>
      <SectionCard
        title="Class Details"
        description={`${filtered.length} class${filtered.length === 1 ? "" : "es"} in your scope`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {accessibleBranches.length > 1 && (
              <select
                aria-label="Filter branch"
                value={branchFilter}
                onChange={(e) => {
                  setBranchFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
              >
                <option value="all">All Branches</option>
                {accessibleBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.city}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Filter academic year"
              value={yearFilter}
              onChange={(e) => {
                setYearFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
            >
              <option value="all">All Years</option>
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5 text-xs text-[color:var(--ink-soft)]">
              <span>Show</span>
              <select
                aria-label="Entries per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search class / teacher..."
                className="h-8 w-44 rounded-[10px] border border-line bg-paper-2 pl-8 pr-2.5 text-xs text-foreground outline-none focus:border-[color:var(--signal)]"
              />
            </div>
          </div>
        }
      >
        {classesQ.isLoading ? (
          <LoadingRows rows={4} height={42} />
        ) : classesQ.isError ? (
          <ErrorState
            message={(classesQ.error as Error)?.message}
            onRetry={() => void classesQ.refetch()}
          />
        ) : (
          <div className="overflow-x-auto rounded-[14px] border border-line">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th className="px-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort("label")}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Class <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </Th>
                  <Th className="px-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort("branchName")}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Branch <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </Th>
                  <Th className="px-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort("classTeacherName")}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Teacher <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </Th>
                  <Th className="px-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleSort("academic_year")}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Year <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </Th>
                  <Th className="px-2.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("studentCount")}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Students <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </Th>
                  <Th className="px-2.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("todayAttendancePct")}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Att. <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </Th>
                  <Th className="px-2.5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleSort("teacherCount")}
                      className="inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      Staff <ArrowDownUp className="h-3 w-3" />
                    </button>
                  </Th>
                  <Th className="px-2.5 py-2.5 text-right">Inspect</Th>
                </tr>
              </thead>
              <tbody>
                {slice.length === 0 ? (
                  <tr>
                    <Td colSpan={8} className="text-center text-xs text-[color:var(--ink-soft)]">
                      No matching classes found.
                    </Td>
                  </tr>
                ) : (
                  slice.map((c) => (
                    <tr key={c.id} className="hover:bg-paper-2/50">
                      <Td className="px-2.5 py-2.5 whitespace-nowrap">
                        <Link
                          to={studentsRoute as never}
                          search={{ classId: c.id } as never}
                          className="font-medium text-[color:var(--signal)] hover:underline"
                        >
                          {c.label}
                        </Link>
                        {c.subject && (
                          <div className="max-w-[110px] truncate text-[11px] text-[color:var(--ink-soft)]">
                            {c.subject}
                          </div>
                        )}
                      </Td>
                      <Td className="max-w-[115px] truncate px-2.5 py-2.5 text-xs text-[color:var(--ink-soft)]">
                        <span title={c.branchName}>
                          {c.branchName.replace(/^Chrysalis High\s*·\s*/i, "")}
                        </span>
                      </Td>
                      <Td className="max-w-[120px] truncate px-2.5 py-2.5 text-xs text-foreground">
                        <span title={c.classTeacherName}>{c.classTeacherName}</span>
                      </Td>
                      <Td className="mono whitespace-nowrap px-2.5 py-2.5 text-xs text-[color:var(--ink-soft)]">
                        {c.academic_year}
                      </Td>
                      <Td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold">
                        {c.studentCount}
                        {c.enrolledCount > c.studentCount && (
                          <span className="ml-1 text-[10px] font-normal text-[color:var(--ink-soft)]">
                            /{c.enrolledCount}
                          </span>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap px-2.5 py-2.5 text-right text-xs">
                        {c.hasRecordedAttendance && c.todayAttendancePct !== null ? (
                          <span className="font-semibold text-[color:var(--emerald)]">
                            {c.todayAttendancePct}%{" "}
                            <span className="font-normal text-[color:var(--ink-soft)]">
                              ({c.todayPresent}/{c.todayMarked})
                            </span>
                          </span>
                        ) : (
                          <span className="text-[color:var(--ink-soft)]">—</span>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap px-2.5 py-2.5 text-right font-medium text-[color:var(--ink-soft)]">
                        {c.teacherCount}
                      </Td>
                      <Td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setInspectClassId(c.id)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-[11px] font-medium text-foreground transition hover:border-[color:var(--signal)] hover:text-[color:var(--signal)]"
                        >
                          <Eye className="h-3 w-3" /> Details
                        </button>
                      </Td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--ink-soft)]">
          <span>
            Showing {filtered.length === 0 ? 0 : (safePage - 1) * pageSize + 1} to{" "}
            {Math.min(safePage * pageSize, filtered.length)} of {filtered.length} entries
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-[8px] border border-line bg-paper-2 px-2.5 py-1 text-xs font-medium disabled:opacity-40"
            >
              Previous
            </button>
            <span className="mono px-1.5 text-[11px]">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-[8px] border border-line bg-paper-2 px-2.5 py-1 text-xs font-medium disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </SectionCard>

      {inspectClassId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Class Profile and Section Breakdown"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectClassId(null);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <div className="mono text-[10px] uppercase tracking-[0.16em] text-[color:var(--ink-soft)]">
                  Class Profile &amp; Section Breakdown
                </div>
                <h3 className="text-lg font-semibold">
                  {detailQ.data?.label ?? "Loading class details..."}
                </h3>
                {detailQ.data && (
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    {detailQ.data.branchName} · Academic Year{" "}
                    {detailQ.data.classRow.academic_year ?? "2026-27"} · Class Teacher:{" "}
                    <strong className="text-foreground">{detailQ.data.classTeacherName}</strong>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectClassId(null)}
                className="rounded-full p-1 hover:bg-paper-2"
                aria-label="Close class details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {detailQ.isLoading ? (
              <LoadingRows rows={4} height={48} />
            ) : detailQ.isError ? (
              <ErrorState
                message={(detailQ.error as Error)?.message}
                onRetry={() => void detailQ.refetch()}
              />
            ) : detailQ.data ? (
              <div className="flex-1 space-y-5 overflow-y-auto pr-1">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-[12px] border border-line bg-paper-2/60 p-3">
                    <div className="text-[11px] text-[color:var(--ink-soft)]">Active Students</div>
                    <div className="mt-1 text-xl font-bold">
                      {detailQ.data.activeStudentCount}
                      {detailQ.data.enrolledStudentCount > detailQ.data.activeStudentCount && (
                        <span className="ml-1 text-xs font-normal text-[color:var(--ink-soft)]">
                          /{detailQ.data.enrolledStudentCount}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-[12px] border border-line bg-paper-2/60 p-3">
                    <div className="text-[11px] text-[color:var(--ink-soft)]">
                      Attendance ({formatShortDisplayDate(detailQ.data.attendanceDate)})
                    </div>
                    <div className="mt-1 text-xl font-bold text-[color:var(--emerald)]">
                      {detailQ.data.attendance.hasRecordedData &&
                      detailQ.data.attendance.attendancePct !== null
                        ? `${detailQ.data.attendance.attendancePct}%`
                        : "Not marked"}
                    </div>
                  </div>
                  <div className="rounded-[12px] border border-line bg-paper-2/60 p-3">
                    <div className="text-[11px] text-[color:var(--ink-soft)]">Present / Absent</div>
                    <div className="mt-1 text-sm font-semibold">
                      {detailQ.data.attendance.present} Present · {detailQ.data.attendance.absent}{" "}
                      Absent
                      {detailQ.data.attendance.late > 0
                        ? ` · ${detailQ.data.attendance.late} Late`
                        : ""}
                    </div>
                  </div>
                  <div className="rounded-[12px] border border-line bg-paper-2/60 p-3">
                    <div className="text-[11px] text-[color:var(--ink-soft)]">Assigned Faculty</div>
                    <div className="mt-1 text-xl font-bold">
                      {detailQ.data.subjectAssignments.length}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Subject-wise Teacher Assignments
                  </h4>
                  {detailQ.data.subjectAssignments.length === 0 ? (
                    <p className="rounded-[12px] border border-dashed border-line p-3 text-xs text-[color:var(--ink-soft)]">
                      Only the class teacher ({detailQ.data.classTeacherName}) is currently linked.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {detailQ.data.subjectAssignments.map((sa) => (
                        <div
                          key={sa.id}
                          className="flex items-center justify-between rounded-[10px] border border-line bg-paper-2/40 px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-foreground">{sa.subject}</span>
                          <span className="text-[color:var(--ink-soft)]">{sa.teacherName}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                      Student Roster Preview ({detailQ.data.students.length})
                    </h4>
                    <Link
                      to={studentsRoute as never}
                      search={{ classId: detailQ.data.classRow.id } as never}
                      onClick={() => setInspectClassId(null)}
                      className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                    >
                      Open Full Student Roster →
                    </Link>
                  </div>
                  {detailQ.data.students.length === 0 ? (
                    <p className="rounded-[12px] border border-dashed border-line p-3 text-xs text-[color:var(--ink-soft)]">
                      No students enrolled in this class yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-[12px] border border-line">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr>
                            <Th>Roll #</Th>
                            <Th>Student Name</Th>
                            <Th>Admission No</Th>
                            <Th>Status</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailQ.data.students.slice(0, 12).map((st) => (
                            <tr key={st.id}>
                              <Td className="mono">{st.rollNo}</Td>
                              <Td className="font-medium">
                                <Link
                                  to={studentsRoute as never}
                                  search={
                                    {
                                      classId: detailQ.data!.classRow.id,
                                      studentId: st.id,
                                    } as never
                                  }
                                  onClick={() => setInspectClassId(null)}
                                  className="text-[color:var(--signal)] hover:underline"
                                >
                                  {st.fullName}
                                </Link>
                              </Td>
                              <Td className="mono text-[color:var(--ink-soft)]">
                                {st.admissionNo}
                              </Td>
                              <Td>
                                <StatusPill
                                  status={st.status === "active" ? "published" : "closed"}
                                >
                                  {st.status}
                                </StatusPill>
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <div className="flex flex-wrap gap-2">
                {detailQ.data && (
                  <>
                    <Link
                      to={studentsRoute as never}
                      search={{ classId: detailQ.data.classRow.id } as never}
                      onClick={() => setInspectClassId(null)}
                    >
                      <PrimaryButton type="button" className="px-3 py-1.5 text-xs">
                        <Users className="h-3.5 w-3.5" /> Student Roster
                      </PrimaryButton>
                    </Link>
                    <Link
                      to={attendanceRoute as never}
                      search={{ classId: detailQ.data.classRow.id } as never}
                      onClick={() => setInspectClassId(null)}
                    >
                      <GhostButton type="button" className="px-3 py-1.5 text-xs">
                        <ClipboardCheck className="h-3.5 w-3.5" /> Mark Attendance
                      </GhostButton>
                    </Link>
                    {isAdminActor && (
                      <>
                        <Link
                          to={"/staff-portal/classes" as never}
                          onClick={() => setInspectClassId(null)}
                        >
                          <GhostButton type="button" className="px-3 py-1.5 text-xs">
                            Manage Classes
                          </GhostButton>
                        </Link>
                        <Link
                          to={"/staff-portal/teachers" as never}
                          onClick={() => setInspectClassId(null)}
                        >
                          <GhostButton type="button" className="px-3 py-1.5 text-xs">
                            Faculty Directory
                          </GhostButton>
                        </Link>
                      </>
                    )}
                  </>
                )}
              </div>
              <GhostButton type="button" onClick={() => setInspectClassId(null)}>
                Close
              </GhostButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------- Events Widget (Today / Week / Monthly / Upcoming + Category Filter + Draft/Published) ---------------- */

const EVENT_CATEGORIES: CalendarEventType[] = [
  "Holiday",
  "National Holiday",
  "Festival",
  "Exam",
  "PTM",
  "Event",
  "Competition",
  "Activity",
  "Assembly",
];

export function EventsWidget({
  userId,
  roles,
  branchId,
  organizerName,
  calendarTo,
}: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  organizerName: string;
  calendarTo: string;
}) {
  const qc = useQueryClient();
  const { accessibleBranches } = useAuth();
  const canManage = hasRolePermission(roles, "manage_events");
  const defaultToday = getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso;
  const branchNameMap = useMemo(
    () => new Map(accessibleBranches.map((b) => [b.id, b.name])),
    [accessibleBranches],
  );

  const [windowTab, setWindowTab] = useState<"upcoming" | "today" | "week" | "month">("upcoming");
  const [categoryFilter, setCategoryFilter] = useState<CalendarEventType | "all">("all");
  const [modalMode, setModalMode] = useState<null | "event" | "ptm">(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventListOpen, setEventListOpen] = useState(false);
  const [listSearch, setListSearch] = useState("");
  const [listWindow, setListWindow] = useState<"upcoming" | "today" | "week" | "month" | "all">(
    "upcoming",
  );
  const [listCategory, setListCategory] = useState<CalendarEventType | "all">("all");
  const [listBranch, setListBranch] = useState<string>(branchId || "all");
  const [selectedListEvent, setSelectedListEvent] = useState<CalendarEvent | null>(null);

  useEscapeKey(Boolean(modalMode) || eventListOpen, () => {
    if (modalMode) {
      setModalMode(null);
      setEditingEventId(null);
    } else if (eventListOpen) {
      setEventListOpen(false);
    }
  });

  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState(defaultToday);
  const [endDate, setEndDate] = useState(defaultToday);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [eventType, setEventType] = useState<CalendarEventType>("Event");
  const [eventStatus, setEventStatus] = useState<"published" | "draft">("published");
  const [eventBranchId, setEventBranchId] = useState<string>(branchId ?? "");
  const [audience, setAudience] = useState("All Campus Classes");
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");

  const classesQ = useQuery({
    queryKey: stQk.dashboardClasses(userId, eventBranchId || null),
    enabled: Boolean(modalMode),
    queryFn: () =>
      listScopedClassesWithStats({
        userId,
        roles,
        branchId: eventBranchId || null,
      }),
  });

  const eventsQ = useQuery({
    queryKey: [...stQk.events(branchId), windowTab, categoryFilter],
    queryFn: () =>
      listCalendarEventsFiltered({
        userId,
        branchId,
        window: windowTab,
        eventType: categoryFilter,
        includeDrafts: canManage,
      }),
  });

  const listModalQ = useQuery({
    queryKey: [...stQk.events(listBranch), "modal", listWindow, listCategory],
    enabled: eventListOpen,
    queryFn: () =>
      listCalendarEventsFiltered({
        userId,
        branchId:
          listBranch === "all" ? (accessibleBranches.length > 1 ? null : branchId) : listBranch,
        window: listWindow,
        eventType: listCategory,
        includeDrafts: canManage,
      }),
  });

  const createMut = useMutation({
    mutationFn: async () => {
      if (!title.trim()) throw new Error("Event title is required.");
      return saveCalendarEvent(
        {
          id: editingEventId ?? undefined,
          branch_id: eventBranchId || null,
          title,
          start_date: startDate,
          end_date: endDate || startDate,
          start_time: startTime || null,
          end_time: endTime || null,
          event_type: modalMode === "ptm" ? "PTM" : eventType,
          audience,
          class_ids: selectedClassIds,
          organizer: organizerName,
          organizer_user_id: userId,
          location,
          description,
          instructions,
          status: eventStatus,
          is_ptm: modalMode === "ptm" || eventType === "PTM",
        },
        { userId, roles },
      );
    },
    onSuccess: (saved) => {
      toast.success(
        editingEventId
          ? "Calendar event updated"
          : modalMode === "ptm"
            ? "PTM posted to calendar"
            : "Event saved to calendar",
      );
      setModalMode(null);
      setEditingEventId(null);
      setTitle("");
      setLocation("");
      setDescription("");
      setInstructions("");
      setSelectedClassIds([]);
      if (selectedListEvent?.id === saved.id) setSelectedListEvent(saved);
      void qc.invalidateQueries({ queryKey: ["st", "events"] });
      void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
      void qc.invalidateQueries({ queryKey: ["school"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => deleteCalendarEvent(id, { userId, roles }),
    onSuccess: (_res, id) => {
      toast.success("Event removed from calendar");
      if (selectedListEvent?.id === id) setSelectedListEvent(null);
      void qc.invalidateQueries({ queryKey: ["st", "events"] });
      void qc.invalidateQueries({ queryKey: ["school"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openModal = (mode: "event" | "ptm") => {
    const today = getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso;
    setEditingEventId(null);
    setModalMode(mode);
    setStartDate(today);
    setEndDate(today);
    setEventType(mode === "ptm" ? "PTM" : "Event");
    setEventStatus("published");
    setEventBranchId(branchId ?? accessibleBranches[0]?.id ?? "");
    setStartTime(mode === "ptm" ? "09:00" : "");
    setEndTime(mode === "ptm" ? "13:00" : "");
    setSelectedClassIds([]);
    setLocation("");
    setDescription("");
    setInstructions("");
    setTitle(mode === "ptm" ? "Parent-Teacher Meeting (PTM)" : "");
    setAudience(mode === "ptm" ? "Parents & Homeroom Teachers" : "All Campus Classes");
  };

  const openEditModal = (ev: CalendarEvent) => {
    setEditingEventId(ev.id);
    setModalMode(ev.is_ptm || ev.event_type === "PTM" ? "ptm" : "event");
    setTitle(ev.title);
    setStartDate(ev.start_date);
    setEndDate(ev.end_date || ev.start_date);
    setStartTime(ev.start_time ?? "");
    setEndTime(ev.end_time ?? "");
    setEventType(ev.event_type);
    setEventStatus(ev.status ?? "published");
    setEventBranchId(ev.branch_id ?? "");
    setAudience(ev.audience);
    setSelectedClassIds(ev.class_ids ?? []);
    setLocation(ev.location ?? "");
    setDescription(ev.description ?? "");
    setInstructions(ev.instructions ?? "");
  };

  const allEvents = eventsQ.data ?? [];
  const visibleEvents = allEvents.slice(0, 6);

  const modalFilteredEvents = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return (listModalQ.data ?? []).filter((ev) => {
      if (!q) return true;
      return `${ev.title} ${ev.event_type} ${ev.audience} ${ev.location ?? ""} ${ev.description ?? ""} ${ev.organizer}`
        .toLowerCase()
        .includes(q);
    });
  }, [listModalQ.data, listSearch]);

  return (
    <>
      <SectionCard
        title="Events & Holidays"
        description="Live school calendar & holiday schedule"
        actions={
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {canManage && (
              <>
                <button
                  type="button"
                  onClick={() => openModal("ptm")}
                  className="font-medium text-[color:var(--signal)] hover:underline"
                >
                  + Post PTM
                </button>
                <button
                  type="button"
                  onClick={() => openModal("event")}
                  className="font-medium text-[color:var(--signal)] hover:underline"
                >
                  + Event
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setListWindow(windowTab);
                setListCategory(categoryFilter);
                setListBranch(branchId || "all");
                setListSearch("");
                setSelectedListEvent(null);
                setEventListOpen(true);
              }}
              className="inline-flex items-center gap-1 font-medium text-[color:var(--ink-soft)] hover:text-foreground"
            >
              <List className="h-3.5 w-3.5" /> Event List
            </button>
            <Link
              to={calendarTo as never}
              className="inline-flex items-center gap-1 font-medium text-[color:var(--ink-soft)] hover:text-foreground"
            >
              <Calendar className="h-3.5 w-3.5" /> View All
            </Link>
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1 rounded-[10px] border border-line bg-paper-2/60 p-0.5 text-[11px]">
            {(
              [
                ["today", "Today"],
                ["week", "This Week"],
                ["month", "Monthly"],
                ["upcoming", "Upcoming"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setWindowTab(key)}
                className={cn(
                  "rounded-[8px] px-2.5 py-1 font-medium transition",
                  windowTab === key
                    ? "bg-paper text-foreground shadow-xs"
                    : "text-[color:var(--ink-soft)] hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter event category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as CalendarEventType | "all")}
            className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-[11px] text-foreground"
          >
            <option value="all">All Categories</option>
            {EVENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {eventsQ.isLoading ? (
          <LoadingRows rows={3} height={44} />
        ) : eventsQ.isError ? (
          <ErrorState
            message={(eventsQ.error as Error)?.message}
            onRetry={() => void eventsQ.refetch()}
          />
        ) : visibleEvents.length === 0 ? (
          <div className="py-8 text-center text-xs text-[color:var(--ink-soft)]">
            No{" "}
            {windowTab === "today" ? "events scheduled today" : `events in this ${windowTab} view`}.
          </div>
        ) : (
          <ul className="space-y-3">
            {visibleEvents.map((ev) => {
              const startD = new Date(ev.start_date + "T00:00:00");
              const dayNum = startD.getDate();
              const fmt = (iso: string) =>
                new Date(iso + "T00:00:00").toLocaleDateString("en-IN", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                });
              const rangeLabel =
                ev.end_date && ev.end_date !== ev.start_date
                  ? `${fmt(ev.start_date)} – ${fmt(ev.end_date)}`
                  : fmt(ev.start_date);
              const isHoliday =
                ev.event_type === "Holiday" ||
                ev.event_type === "National Holiday" ||
                ev.event_type === "Festival";
              const branchLabel = ev.branch_id
                ? (branchNameMap.get(ev.branch_id) ?? "Campus")
                : "All Branches";
              return (
                <li key={ev.id} className="flex items-start gap-3">
                  <div
                    className={cn(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-xs font-bold text-white",
                      isHoliday ? "bg-[color:var(--ember)]" : "bg-[color:var(--emerald)]",
                    )}
                  >
                    {dayNum}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] text-[color:var(--ink-soft)]">
                      {rangeLabel}
                      {(ev.start_time || ev.end_time) && (
                        <span>
                          {" "}
                          · {ev.start_time || "—"}
                          {ev.end_time ? `–${ev.end_time}` : ""}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setListWindow(windowTab);
                        setListCategory(categoryFilter);
                        setListBranch(branchId || "all");
                        setSelectedListEvent(ev);
                        setEventListOpen(true);
                      }}
                      className="block max-w-full truncate text-left text-sm font-medium text-[color:var(--signal)] hover:underline"
                    >
                      {ev.title}
                    </button>
                    <div className="truncate text-[10px] text-[color:var(--ink-soft)]">
                      {branchLabel} · {ev.audience}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {ev.status === "draft" && <StatusPill status="draft">Draft</StatusPill>}
                    <StatusPill status={ev.is_ptm ? "late" : isHoliday ? "pending" : "published"}>
                      {ev.event_type}
                    </StatusPill>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {eventListOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Event and Holiday Directory"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEventListOpen(false);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">
                  Event &amp; Holiday Directory ({modalFilteredEvents.length})
                </h3>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  Search, inspect details, or update campus calendar events and PTMs
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEventListOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
                aria-label="Close event list"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
                <input
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="Search title, audience, location..."
                  className="h-9 w-full rounded-[10px] border border-line bg-paper-2 pl-8 pr-2.5 text-xs outline-none focus:border-[color:var(--signal)]"
                />
              </div>
              <select
                aria-label="Modal window filter"
                value={listWindow}
                onChange={(e) => setListWindow(e.target.value as typeof listWindow)}
                className="h-9 rounded-[10px] border border-line bg-paper-2 px-2.5 text-xs"
              >
                <option value="upcoming">Upcoming</option>
                <option value="today">Today</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
                <option value="all">All Dates</option>
              </select>
              <select
                aria-label="Modal category filter"
                value={listCategory}
                onChange={(e) => setListCategory(e.target.value as CalendarEventType | "all")}
                className="h-9 rounded-[10px] border border-line bg-paper-2 px-2.5 text-xs"
              >
                <option value="all">All Categories</option>
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {accessibleBranches.length > 1 && (
              <div className="mb-3">
                <select
                  aria-label="Modal branch filter"
                  value={listBranch}
                  onChange={(e) => setListBranch(e.target.value)}
                  className="h-8 rounded-[10px] border border-line bg-paper-2 px-2.5 text-xs"
                >
                  <option value="all">All Authorized Branches</option>
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedListEvent && (
              <div className="mb-3 rounded-[14px] border border-[color:var(--signal)]/40 bg-[color-mix(in_srgb,var(--signal)_6%,transparent)] p-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      {selectedListEvent.title}
                    </div>
                    <div className="mono mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                      {selectedListEvent.start_date}
                      {selectedListEvent.end_date &&
                      selectedListEvent.end_date !== selectedListEvent.start_date
                        ? ` → ${selectedListEvent.end_date}`
                        : ""}
                      {(selectedListEvent.start_time || selectedListEvent.end_time) &&
                        ` · ${selectedListEvent.start_time || "—"}${selectedListEvent.end_time ? `–${selectedListEvent.end_time}` : ""}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {canManage && (
                      <>
                        <GhostButton
                          type="button"
                          onClick={() => openEditModal(selectedListEvent)}
                          className="px-2.5 py-1 text-[11px]"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </GhostButton>
                        <GhostButton
                          type="button"
                          onClick={() => deleteMut.mutate(selectedListEvent.id)}
                          className="px-2.5 py-1 text-[11px] text-destructive"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </GhostButton>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedListEvent(null)}
                      className="rounded-full p-1 hover:bg-paper-2"
                      aria-label="Close detail"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-1.5 text-[color:var(--ink-soft)] sm:grid-cols-2">
                  <div>
                    <strong>Branch:</strong>{" "}
                    {selectedListEvent.branch_id
                      ? (branchNameMap.get(selectedListEvent.branch_id) ?? "Campus")
                      : "All Branches"}
                  </div>
                  <div>
                    <strong>Audience:</strong> {selectedListEvent.audience}
                  </div>
                  <div>
                    <strong>Organizer:</strong> {selectedListEvent.organizer}
                  </div>
                  <div>
                    <strong>Location:</strong> {selectedListEvent.location || "Campus"}
                  </div>
                </div>
                {selectedListEvent.description && (
                  <p className="mt-2 text-foreground">{selectedListEvent.description}</p>
                )}
                {selectedListEvent.instructions && (
                  <p className="mt-1.5 font-medium text-[color:var(--signal)]">
                    Instructions: {selectedListEvent.instructions}
                  </p>
                )}
              </div>
            )}

            {listModalQ.isLoading ? (
              <LoadingRows rows={3} height={54} />
            ) : modalFilteredEvents.length === 0 ? (
              <p className="py-10 text-center text-sm text-[color:var(--ink-soft)]">
                No matching events found.
              </p>
            ) : (
              <ul className="flex-1 space-y-2.5 overflow-y-auto pr-1">
                {modalFilteredEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className={cn(
                      "rounded-[12px] border p-3 text-xs transition",
                      selectedListEvent?.id === ev.id
                        ? "border-[color:var(--signal)] bg-paper"
                        : "border-line bg-paper-2/50 hover:border-[color:var(--signal)]/50",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedListEvent(ev)}
                        className="text-left"
                      >
                        <div className="font-semibold text-foreground hover:text-[color:var(--signal)]">
                          {ev.title}
                        </div>
                        <div className="mono mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                          {ev.start_date}
                          {ev.end_date && ev.end_date !== ev.start_date ? ` → ${ev.end_date}` : ""}
                          {(ev.start_time || ev.end_time) &&
                            ` · ${ev.start_time || "—"}${ev.end_time ? `–${ev.end_time}` : ""}`}
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {ev.status === "draft" && <StatusPill status="draft">Draft</StatusPill>}
                        <StatusPill status={ev.is_ptm ? "late" : "published"}>
                          {ev.event_type}
                        </StatusPill>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              aria-label={`Edit ${ev.title}`}
                              className="rounded p-1 text-[color:var(--ink-soft)] hover:bg-paper-2 hover:text-foreground"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteMut.mutate(ev.id)}
                              aria-label={`Delete ${ev.title}`}
                              className="rounded p-1 text-[color:var(--ink-soft)] hover:bg-destructive/10 hover:text-destructive"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="mt-1 text-[color:var(--ink-soft)]">
                      {ev.branch_id
                        ? (branchNameMap.get(ev.branch_id) ?? "Campus")
                        : "All Branches"}{" "}
                      · Audience: {ev.audience}
                      {ev.location ? ` · Location: ${ev.location}` : ""}
                      {ev.class_ids && ev.class_ids.length > 0
                        ? ` · ${ev.class_ids.length} class(es)`
                        : ""}
                    </div>
                    {ev.instructions && (
                      <div className="mt-1 font-medium text-[color:var(--signal)]">
                        Instructions: {ev.instructions}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={modalMode === "ptm" ? "Post Parent-Teacher Meeting" : "Calendar Event"}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setModalMode(null);
              setEditingEventId(null);
            }
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarPlus className="h-5 w-5 text-[color:var(--signal)]" />
                <h3 className="text-base font-semibold">
                  {editingEventId
                    ? "Edit Calendar Event"
                    : modalMode === "ptm"
                      ? "Post Parent-Teacher Meeting (PTM)"
                      : "Add Calendar Event"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalMode(null);
                  setEditingEventId(null);
                }}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3">
              <Field label="Title" required>
                <TextInput
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Event title"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start Date" required>
                  <TextInput
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </Field>
                <Field label="End Date">
                  <TextInput
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Start Time">
                  <TextInput
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </Field>
                <Field label="End Time">
                  <TextInput
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Category">
                  <Select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as CalendarEventType)}
                  >
                    {EVENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Status">
                  <Select
                    value={eventStatus}
                    onChange={(e) => setEventStatus(e.target.value as "published" | "draft")}
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </Select>
                </Field>
                <Field label="Audience">
                  <TextInput value={audience} onChange={(e) => setAudience(e.target.value)} />
                </Field>
              </div>
              {accessibleBranches.length > 1 && (
                <Field label="Branch Scope">
                  <Select
                    value={eventBranchId}
                    onChange={(e) => {
                      setEventBranchId(e.target.value);
                      setSelectedClassIds([]);
                    }}
                  >
                    <option value="">All Authorized Branches</option>
                    {accessibleBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {(classesQ.data ?? []).length > 0 && (
                <Field label="Target Classes / Sections (optional)">
                  <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto rounded-[10px] border border-line bg-paper-2/40 p-2 text-xs">
                    {(classesQ.data ?? []).map((cls) => (
                      <label
                        key={cls.id}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-line bg-paper px-2 py-0.5"
                      >
                        <input
                          type="checkbox"
                          checked={selectedClassIds.includes(cls.id)}
                          onChange={(e) =>
                            setSelectedClassIds((prev) =>
                              e.target.checked
                                ? [...prev, cls.id]
                                : prev.filter((id) => id !== cls.id),
                            )
                          }
                        />
                        <span>{cls.label}</span>
                      </label>
                    ))}
                  </div>
                </Field>
              )}
              <Field label="Location">
                <TextInput
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Auditorium / Homerooms"
                />
              </Field>
              <Field label="Description">
                <TextArea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                />
              </Field>
              <Field label="Instructions / Slot Details">
                <TextArea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  rows={2}
                  placeholder="Optional roll-number slots or parent prep note..."
                />
              </Field>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setModalMode(null)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={createMut.isPending}
                onClick={() => createMut.mutate()}
              >
                Save Event
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------- Section-wise Reconciled Attendance Overview Widget ---------------- */

const STRIPE_COLORS = [
  "#65a30d",
  "#ea580c",
  "#9333ea",
  "#ec4899",
  "#2563eb",
  "#14b8a6",
  "#dc2626",
  "#475569",
  "#c084fc",
];

export function SectionAttendanceWidget({
  userId,
  roles,
  branchId,
  attendanceBasePath,
}: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  attendanceBasePath: string;
}) {
  const { accessibleBranches } = useAuth();
  const todayIso = getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso;
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [branchOverride, setBranchOverride] = useState<string>(branchId || "all");
  const [classFilter, setClassFilter] = useState<string>("all");
  const [classSearch, setClassSearch] = useState("");
  const effectiveBranch = branchOverride === "all" && branchId ? branchId : branchOverride;

  const snapQ = useQuery({
    queryKey: stQk.sectionAttendance(userId, effectiveBranch, selectedDate),
    queryFn: () =>
      getSectionAttendanceSnapshot({
        userId,
        roles,
        branchId: effectiveBranch,
        date: selectedDate,
      }),
  });

  const snap = snapQ.data;
  const allClasses = useMemo(() => snap?.classes ?? [], [snap?.classes]);
  const classes = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    return allClasses.filter((c) => {
      if (classFilter !== "all" && c.classId !== classFilter) return false;
      if (q && !c.classLabel.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allClasses, classFilter, classSearch]);

  const summaryStats = useMemo(() => {
    const present = classes.reduce((s, c) => s + c.present, 0);
    const absent = classes.reduce((s, c) => s + c.absent, 0);
    const late = classes.reduce((s, c) => s + c.late, 0);
    const marked = classes.reduce((s, c) => s + c.markedCount, 0);
    const pct = marked > 0 ? Math.round(((present + late) / marked) * 100) : null;
    return { present, absent, late, marked, pct };
  }, [classes]);

  return (
    <SectionCard
      title="Class-wise Attendance Overview"
      description={
        snap
          ? snap.markedCount > 0
            ? `${snap.present + snap.late}/${snap.markedCount} present (${snap.attendancePct ?? 0}%) across ${snap.recordedClassesCount}/${snap.totalClasses} recorded sections · ${formatShortDisplayDate(selectedDate)}`
            : `No attendance recorded for ${formatShortDisplayDate(selectedDate)} yet · Select a class to mark`
          : "Loading reconciled attendance..."
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {accessibleBranches.length > 1 && (
            <select
              aria-label="Filter attendance branch"
              value={branchOverride}
              onChange={(e) => {
                setBranchOverride(e.target.value);
                setClassFilter("all");
              }}
              className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
            >
              <option value="all">All Authorized Branches</option>
              {accessibleBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.city}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Filter attendance class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
          >
            <option value="all">All Classes</option>
            {allClasses.map((c) => (
              <option key={c.classId} value={c.classId}>
                {c.classLabel}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
            <input
              value={classSearch}
              onChange={(e) => setClassSearch(e.target.value)}
              placeholder="Search section..."
              className="h-7 w-32 rounded-[10px] border border-line bg-paper-2 pl-7 pr-2 text-xs text-foreground outline-none focus:border-[color:var(--signal)]"
            />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous day attendance"
              onClick={() => setSelectedDate((d) => shiftIsoDay(d, -1))}
              className="rounded-[8px] border border-line bg-paper-2 p-1 text-xs hover:border-[color:var(--signal)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <input
              type="date"
              aria-label="Attendance date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
            />
            <button
              type="button"
              aria-label="Next day attendance"
              onClick={() => setSelectedDate((d) => shiftIsoDay(d, 1))}
              className="rounded-[8px] border border-line bg-paper-2 p-1 text-xs hover:border-[color:var(--signal)]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(todayIso)}
              className={cn(
                "rounded-[8px] border px-2 py-1 text-[11px] font-medium transition",
                selectedDate === todayIso
                  ? "border-[color:var(--signal)] bg-[color-mix(in_srgb,var(--signal)_12%,transparent)] text-[color:var(--signal)]"
                  : "border-line bg-paper-2 text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              Today
            </button>
          </div>
          <Link
            to={attendanceBasePath as never}
            className="text-xs font-medium text-[color:var(--signal)] hover:underline"
          >
            Open Register
          </Link>
        </div>
      }
    >
      {snapQ.isLoading ? (
        <LoadingRows rows={3} height={52} />
      ) : snapQ.isError ? (
        <ErrorState
          message={(snapQ.error as Error)?.message}
          onRetry={() => void snapQ.refetch()}
        />
      ) : (
        <>
          {classes.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
              <StatusPill status="published">Present: {summaryStats.present}</StatusPill>
              <StatusPill status="absent">Absent: {summaryStats.absent}</StatusPill>
              <StatusPill status="late">Late: {summaryStats.late}</StatusPill>
              {summaryStats.pct !== null && (
                <span className="mono ml-auto text-[11px] font-semibold text-[color:var(--emerald)]">
                  {summaryStats.pct}% overall ({summaryStats.marked} marked)
                </span>
              )}
            </div>
          )}

          {classes.length === 0 ? (
            <div className="py-8 text-center text-xs text-[color:var(--ink-soft)]">
              {allClasses.length === 0
                ? "No classes assigned to your account."
                : "No sections match this search."}
            </div>
          ) : (
            <div className="grid max-h-80 grid-cols-1 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {classes.map((cls, idx) => {
                const stripe = STRIPE_COLORS[idx % STRIPE_COLORS.length]!;
                return (
                  <Link
                    key={cls.classId}
                    to={attendanceBasePath as never}
                    search={{ classId: cls.classId, date: selectedDate } as never}
                    className="flex items-center justify-between overflow-hidden rounded-[12px] border border-line bg-paper-2/70 pr-3 transition hover:border-[color:var(--signal)] hover:bg-paper"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="h-16 w-2 shrink-0" style={{ backgroundColor: stripe }} />
                      <div className="min-w-0 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {cls.classLabel}
                          </span>
                          {cls.hasRecordedData && cls.attendancePct !== null && (
                            <span className="mono rounded bg-[color-mix(in_srgb,var(--emerald)_14%,transparent)] px-1 py-0.5 text-[10px] font-semibold text-[color:var(--emerald)]">
                              {cls.attendancePct}%
                            </span>
                          )}
                        </div>
                        {cls.hasRecordedData ? (
                          <div className="mt-0.5 truncate text-[11px] text-[color:var(--ink-soft)]">
                            {cls.present}P · {cls.absent}A · {cls.late}L · {cls.excused}E ·{" "}
                            {cls.activeStudents} active
                          </div>
                        ) : (
                          <div className="mt-0.5 truncate text-[11px] text-[color:var(--ink-soft)]">
                            {cls.activeStudents} active · Not recorded
                          </div>
                        )}
                        <div className="mono mt-0.5 text-[10px] text-[color:var(--ink-soft)]">
                          {formatShortDisplayDate(selectedDate)}
                        </div>
                      </div>
                    </div>
                    <span className="mono shrink-0 text-[10px] uppercase text-[color:var(--signal)]">
                      Mark
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </>
      )}
    </SectionCard>
  );
}

/* ---------------- Birthdays Widget (Students & Staff, Today / Week / Month / Upcoming, Search & Filters) ---------------- */

function getInitials(name: string): string {
  return name
    .replace(/\(Sample\)/gi, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function BirthdaysWidget({
  userId,
  roles,
  branchId,
  portalBase = "staff",
}: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
  portalBase?: "teacher" | "staff" | "hr" | "ceo";
}) {
  const qc = useQueryClient();
  const { roles: ctxRoles, accessibleBranches } = useAuth();
  const effectiveRoles = roles ?? ctxRoles;
  const [segment, setSegment] = useState<"students" | "staff">("students");
  const [bucket, setBucket] = useState<null | "today" | "week" | "month" | "upcoming">(null);
  const [search, setSearch] = useState("");
  const [filterBranch, setFilterBranch] = useState<string>(branchId || "all");
  const [filterClass, setFilterClass] = useState<string>("all");
  const [filterDepartment, setFilterDepartment] = useState<string>("all");
  const [inspectedStaff, setInspectedStaff] = useState<StaffBirthdayEntry | null>(null);

  useEscapeKey(Boolean(inspectedStaff) || Boolean(bucket), () => {
    if (inspectedStaff) setInspectedStaff(null);
    else if (bucket) setBucket(null);
  });

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st", "birthdays"] });
    });
  }, [qc]);

  const bdayQ = useQuery({
    queryKey: [...stQk.birthdays(branchId), effectiveRoles.join(",")],
    queryFn: () => listBranchBirthdays({ userId, roles: effectiveRoles, branchId }),
  });

  const data = bdayQ.data;
  const canViewStaff = Boolean(data?.meta.canViewStaffBirthdays);
  const activeSegment = canViewStaff && segment === "staff" ? "staff" : "students";

  const counts = data
    ? activeSegment === "staff"
      ? {
          today: data.staff.today.length,
          week: data.staff.week.length,
          month: data.staff.month.length,
          upcoming: data.staff.upcoming.length,
        }
      : {
          today: data.students.today.length,
          week: data.students.week.length,
          month: data.students.month.length,
          upcoming: data.students.upcoming.length,
        }
    : { today: 0, week: 0, month: 0, upcoming: 0 };

  const rawBucketList: (BirthdayEntry | StaffBirthdayEntry)[] = useMemo(() => {
    if (!data || !bucket) return [];
    return activeSegment === "staff" ? data.staff[bucket] : data.students[bucket];
  }, [data, bucket, activeSegment]);

  const classOptions = useMemo(() => {
    if (!data) return [];
    const map = new Map<string, string>();
    for (const s of [...data.students.month, ...data.students.upcoming]) {
      map.set(s.classId, s.className);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [data]);

  const deptOptions = useMemo(() => {
    if (!data) return [];
    return Array.from(
      new Set([...data.staff.month, ...data.staff.upcoming].map((s) => s.departmentName)),
    ).sort();
  }, [data]);

  const filteredModalList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawBucketList.filter((item) => {
      if (filterBranch !== "all" && item.branchId !== filterBranch) return false;
      if (item.kind === "student") {
        if (filterClass !== "all" && item.classId !== filterClass) return false;
      } else {
        if (filterDepartment !== "all" && item.departmentName !== filterDepartment) return false;
      }
      if (!q) return true;
      const hay =
        item.kind === "student"
          ? `${item.fullName} ${item.className} ${item.branchName}`.toLowerCase()
          : `${item.fullName} ${item.departmentName} ${item.designationTitle} ${item.branchName}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rawBucketList, search, filterBranch, filterClass, filterDepartment]);

  const padCount = (n: number) => String(n).padStart(2, "0");

  return (
    <>
      <SectionCard
        title="Birthdays"
        description={`Computed live in ${data?.meta.timezone ?? DEFAULT_SCHOOL_TIMEZONE}`}
        actions={
          canViewStaff ? (
            <div className="flex rounded-[10px] border border-line bg-paper-2 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setSegment("students")}
                className={cn(
                  "rounded-[8px] px-2.5 py-1 font-medium transition",
                  activeSegment === "students"
                    ? "bg-paper text-foreground shadow-xs"
                    : "text-[color:var(--ink-soft)] hover:text-foreground",
                )}
              >
                Students
              </button>
              <button
                type="button"
                onClick={() => setSegment("staff")}
                className={cn(
                  "rounded-[8px] px-2.5 py-1 font-medium transition",
                  activeSegment === "staff"
                    ? "bg-paper text-foreground shadow-xs"
                    : "text-[color:var(--ink-soft)] hover:text-foreground",
                )}
              >
                Staff
              </button>
            </div>
          ) : null
        }
      >
        {bdayQ.isLoading ? (
          <LoadingRows rows={2} height={68} />
        ) : bdayQ.isError ? (
          <ErrorState
            message={(bdayQ.error as Error)?.message}
            onRetry={() => void bdayQ.refetch()}
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ["today", "Today", counts.today, "var(--emerald)"],
                  ["week", "This Week", counts.week, "var(--signal)"],
                  ["month", "This Month", counts.month, "var(--ember)"],
                  ["upcoming", "Upcoming (30d)", counts.upcoming, "var(--violet)"],
                ] as const
              ).map(([key, label, count, accent]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setFilterClass("all");
                    setFilterDepartment("all");
                    setBucket(key);
                  }}
                  className="group flex flex-col justify-between rounded-[14px] border border-line bg-paper-2/70 p-3 text-left transition hover:border-[color:var(--signal)] hover:bg-paper"
                  style={{ borderTopWidth: "3px", borderTopColor: accent }}
                >
                  <div className="flex items-center justify-between text-[11px] font-medium text-[color:var(--ink-soft)]">
                    <span>{label}</span>
                    <Cake className="h-3.5 w-3.5 opacity-70" style={{ color: accent }} />
                  </div>
                  <div className="mt-2 text-2xl font-bold tracking-tight text-foreground">
                    {padCount(count)}
                  </div>
                </button>
              ))}
            </div>

            {(activeSegment === "students" ? data?.students.today : data?.staff.today)?.length ? (
              <div className="mt-3 rounded-[12px] border border-line bg-paper-2/50 px-3 py-2 text-xs">
                <span className="font-semibold text-[color:var(--emerald)]">Today: </span>
                <span className="text-[color:var(--ink-soft)]">
                  {(activeSegment === "students" ? data!.students.today : data!.staff.today)
                    .slice(0, 3)
                    .map((x) => x.fullName.replace(/\s*\(Sample\)/gi, ""))
                    .join(", ")}
                </span>
              </div>
            ) : null}
          </>
        )}
      </SectionCard>

      {bucket && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Birthdays Directory"
          onClick={(e) => {
            if (e.target === e.currentTarget) setBucket(null);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cake className="h-5 w-5 text-[color:var(--ember)]" />
                <div>
                  <h3 className="text-base font-semibold capitalize">
                    {activeSegment} · {bucket === "upcoming" ? "Upcoming (30 Days)" : bucket}{" "}
                    Birthdays ({filteredModalList.length})
                  </h3>
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    School timezone: {data?.meta.timezone ?? DEFAULT_SCHOOL_TIMEZONE}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBucket(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name..."
                  className="h-9 w-full rounded-[10px] border border-line bg-paper-2 pl-8 pr-2.5 text-xs outline-none focus:border-[color:var(--signal)]"
                />
              </div>

              {accessibleBranches.length > 1 && (
                <select
                  aria-label="Filter birthday branch"
                  value={filterBranch}
                  onChange={(e) => setFilterBranch(e.target.value)}
                  className="h-9 rounded-[10px] border border-line bg-paper-2 px-2.5 text-xs"
                >
                  <option value="all">All Authorized Branches</option>
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              )}

              {activeSegment === "students" ? (
                <select
                  aria-label="Filter birthday class"
                  value={filterClass}
                  onChange={(e) => setFilterClass(e.target.value)}
                  className="h-9 rounded-[10px] border border-line bg-paper-2 px-2.5 text-xs"
                >
                  <option value="all">All Classes & Sections</option>
                  {classOptions.map(([id, label]) => (
                    <option key={id} value={id}>
                      Class {label}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  aria-label="Filter birthday department"
                  value={filterDepartment}
                  onChange={(e) => setFilterDepartment(e.target.value)}
                  className="h-9 rounded-[10px] border border-line bg-paper-2 px-2.5 text-xs"
                >
                  <option value="all">All Departments</option>
                  {deptOptions.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {filteredModalList.length === 0 ? (
              <p className="py-10 text-center text-sm text-[color:var(--ink-soft)]">
                No {activeSegment} birthdays match this filter.
              </p>
            ) : (
              <ul className="flex-1 divide-y divide-line overflow-y-auto pr-1">
                {filteredModalList.map((b) => {
                  const profileLink =
                    b.kind === "student"
                      ? portalBase === "teacher"
                        ? {
                            to: "/teacher-portal/students",
                            search: { classId: b.classId, studentId: b.studentId },
                          }
                        : portalBase === "staff"
                          ? {
                              to: "/staff-portal/students",
                              search: { classId: b.classId, studentId: b.studentId },
                            }
                          : null
                      : b.employeeId &&
                          effectiveRoles.some(
                            (r) => r === "hr_admin" || r === "system_admin" || r === "ceo",
                          )
                        ? { to: "/hr-portal/directory", search: { employeeId: b.employeeId } }
                        : null;

                  return (
                    <li
                      key={b.kind === "student" ? b.studentId : b.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {b.photoUrl ? (
                          <img
                            src={b.photoUrl}
                            alt={b.fullName}
                            className="h-9 w-9 shrink-0 rounded-full border border-line object-cover"
                          />
                        ) : (
                          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-line bg-paper-2 text-xs font-bold text-[color:var(--signal)]">
                            {getInitials(b.fullName)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold">{b.fullName}</span>
                            {b.leapDayAdjusted && (
                              <span className="mono rounded bg-paper-2 px-1 py-0.5 text-[10px] text-[color:var(--ink-soft)]">
                                Feb 29 → Feb 28
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-[color:var(--ink-soft)]">
                            {b.kind === "student"
                              ? `Class ${b.className}${b.house ? ` · ${b.house}` : ""} · ${b.branchName}`
                              : `${b.designationTitle} · ${b.departmentName} · ${b.branchName}`}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-right text-xs">
                        <div>
                          <div className="font-semibold text-[color:var(--signal)]">
                            {b.daysUntil === 0
                              ? `Today · ${formatShortDisplayDate(b.nextBirthdayIso)}`
                              : `In ${b.daysUntil}d (${formatShortDisplayDate(b.nextBirthdayIso)})`}
                          </div>
                          <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                            {b.ageTurning !== null
                              ? `Turns ${b.ageTurning}`
                              : formatShortDisplayDate(b.nextBirthdayIso)}
                          </div>
                        </div>
                        {profileLink ? (
                          <Link
                            to={profileLink.to as never}
                            search={profileLink.search as never}
                            onClick={() => setBucket(null)}
                            className="rounded-[8px] border border-line bg-paper-2 p-1.5 text-[color:var(--ink-soft)] hover:border-[color:var(--signal)] hover:text-foreground"
                            title="View profile"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        ) : b.kind === "staff" ? (
                          <button
                            type="button"
                            onClick={() => setInspectedStaff(b)}
                            className="rounded-[8px] border border-line bg-paper-2 p-1.5 text-[color:var(--ink-soft)] hover:border-[color:var(--signal)] hover:text-foreground"
                            title="Staff birthday card"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {inspectedStaff && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Faculty Birthday Card"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectedStaff(null);
          }}
          className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm rounded-[20px] border border-line bg-paper p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cake className="h-4 w-4 text-[color:var(--ember)]" />
                <h4 className="text-sm font-semibold">Faculty Birthday Card</h4>
              </div>
              <button
                type="button"
                onClick={() => setInspectedStaff(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="text-base font-semibold text-foreground">
                {inspectedStaff.fullName}
              </div>
              <div className="text-[color:var(--ink-soft)]">
                {inspectedStaff.designationTitle} · {inspectedStaff.departmentName}
              </div>
              <div className="text-[color:var(--ink-soft)]">
                Branch: {inspectedStaff.branchName}
              </div>
              <div className="mono pt-1 font-medium text-[color:var(--signal)]">
                Celebration Date: {formatShortDisplayDate(inspectedStaff.nextBirthdayIso)}
                {inspectedStaff.ageTurning !== null ? ` (Turns ${inspectedStaff.ageTurning})` : ""}
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <GhostButton type="button" onClick={() => setInspectedStaff(null)}>
                Close
              </GhostButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ---------------- Admissions Enquiries Dashboard Section ---------------- */

export function AdmissionsEnquiriesWidget({
  userId,
  roles,
  branchId,
  enquiryRoute,
}: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  enquiryRoute: string;
}) {
  const qc = useQueryClient();
  const canManageEnquiries = hasRolePermission(roles, "manage_enquiries");
  const [academicYear, setAcademicYear] = useState("2026-27");
  const [dateOp, setDateOp] = useState<DateFilterOperator>("gte");
  const [filterDate, setFilterDate] = useState("");
  const [filterDateEnd, setFilterDateEnd] = useState("");
  const [appliedFilter, setAppliedFilter] = useState<{
    year: string;
    op: DateFilterOperator;
    date: string;
    dateEnd: string;
  }>({
    year: "2026-27",
    op: "gte",
    date: "",
    dateEnd: "",
  });

  const [quickOpen, setQuickOpen] = useState(false);
  useEscapeKey(quickOpen, () => setQuickOpen(false));
  const [studentName, setStudentName] = useState("");
  const [applyingGrade, setApplyingGrade] = useState("Class I");
  const [parentName, setParentName] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [allowDup, setAllowDup] = useState(false);

  const enquiriesQ = useQuery({
    queryKey: admQk.enquiries(branchId),
    enabled: canManageEnquiries,
    queryFn: () => listEnquiriesFiltered({ userId, roles, branchId }),
  });

  const followUpsQ = useQuery({
    queryKey: admQk.followups(branchId),
    enabled: canManageEnquiries,
    queryFn: () => listFollowUpsCategorized({ userId, roles, branchId }),
  });

  const analyticsQ = useQuery({
    queryKey: admQk.analytics(branchId, appliedFilter.year),
    enabled: canManageEnquiries,
    queryFn: () =>
      getAdmissionsAnalytics({ userId, roles, branchId, academicYear: appliedFilter.year }),
  });

  const { user, accessibleBranches } = useAuth();
  const resolvedQuickBranchId =
    (branchId && branchId !== "all" ? branchId : null) ?? accessibleBranches[0]?.id ?? "";

  const dupMatches = useMemo(() => {
    if (!quickOpen || !resolvedQuickBranchId) return [];
    if (!studentName.trim() && !parentPhone.trim()) return [];
    return findDuplicateEnquiries({
      branch_id: resolvedQuickBranchId,
      student_name: studentName,
      parent_name: parentName,
      parent_phone: parentPhone,
    });
  }, [quickOpen, resolvedQuickBranchId, studentName, parentName, parentPhone]);

  const quickSave = useMutation({
    mutationFn: async () => {
      if (!studentName.trim() || !parentName.trim() || !parentPhone.trim()) {
        throw new Error("Student name, parent name, and phone number are required.");
      }
      if (!resolvedQuickBranchId)
        throw new Error("No authorized branch resolved for this enquiry.");
      return saveEnquiryRecord(
        {
          branch_id: resolvedQuickBranchId,
          academic_year: academicYear === "all" ? "2026-27" : academicYear,
          student_name: studentName,
          applying_grade: applyingGrade,
          parent_name: parentName,
          parent_phone: parentPhone,
          parent_email: "",
          source: "Walk-in",
          enquiry_date: getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso,
          status: "Enquiry Received",
          assigned_to: user?.user_metadata?.full_name
            ? String(user.user_metadata.full_name)
            : "Campus Admin",
          notes: "Logged from dashboard widget.",
          allowDuplicate: allowDup,
        },
        { userId, roles },
      );
    },
    onSuccess: () => {
      toast.success("Enquiry logged");
      setQuickOpen(false);
      setStudentName("");
      setParentName("");
      setParentPhone("");
      setAllowDup(false);
      void qc.invalidateQueries({ queryKey: ["admissions"] });
      void qc.invalidateQueries({ queryKey: ["st", "enquiries"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!canManageEnquiries) return null;

  const enquiries = enquiriesQ.data ?? [];
  const followUpsData = followUpsQ.data;
  const analytics = analyticsQ.data;
  const priorityFollowUps = [
    ...(followUpsData?.overdue ?? []),
    ...(followUpsData?.today ?? []),
    ...(followUpsData?.upcoming ?? []),
  ];

  const statusMatches = enquiries.filter((e) => {
    if (
      appliedFilter.year &&
      appliedFilter.year !== "all" &&
      e.academic_year !== appliedFilter.year
    )
      return false;
    if (appliedFilter.op === "all" || !appliedFilter.date) return true;
    if (appliedFilter.op === "gte") return e.enquiry_date >= appliedFilter.date;
    if (appliedFilter.op === "lte") return e.enquiry_date <= appliedFilter.date;
    if (appliedFilter.op === "eq") return e.enquiry_date === appliedFilter.date;
    if (appliedFilter.op === "between") {
      if (e.enquiry_date < appliedFilter.date) return false;
      if (appliedFilter.dateEnd && e.enquiry_date > appliedFilter.dateEnd) return false;
      return true;
    }
    return e.enquiry_date > appliedFilter.date;
  });

  const stageCounts = statusMatches.reduce<Record<string, number>>((acc, e) => {
    acc[e.status] = (acc[e.status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SectionCard
          title="Enquiries"
          description={
            analytics
              ? `${analytics.kpis.total} active · ${analytics.kpis.confirmedCount} confirmed (${analytics.kpis.conversionRatePct}%)`
              : "Admissions pipeline"
          }
          actions={
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setQuickOpen(true)}
                className="inline-flex items-center gap-1 font-medium text-[color:var(--signal)] hover:underline"
              >
                <Plus className="h-3 w-3" /> Log
              </button>
              <Link
                to={enquiryRoute as never}
                className="font-medium text-[color:var(--signal)] hover:underline"
              >
                View All
              </Link>
            </div>
          }
        >
          {enquiriesQ.isLoading ? (
            <LoadingRows rows={3} height={44} />
          ) : enquiries.length === 0 ? (
            <p className="py-6 text-center text-xs text-[color:var(--ink-soft)]">No enquiry yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {enquiries.slice(0, 4).map((e) => (
                <li
                  key={e.id}
                  className="flex items-center justify-between gap-2 rounded-[12px] border border-line bg-paper-2/50 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold">{e.student_name}</div>
                    <div className="text-[11px] text-[color:var(--ink-soft)]">
                      {e.applying_grade} · {e.parent_name} · {e.source}
                    </div>
                  </div>
                  <StatusPill status={e.converted_student_id ? "published" : "pending"}>
                    {e.status}
                  </StatusPill>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Follow Up Details"
          description={
            followUpsData
              ? `${followUpsData.overdue.length} overdue · ${followUpsData.today.length} due today`
              : "Scheduled calls & visits"
          }
          actions={
            <Link
              to={enquiryRoute as never}
              className="text-xs font-medium text-[color:var(--signal)] hover:underline"
            >
              View All
            </Link>
          }
        >
          {followUpsQ.isLoading ? (
            <LoadingRows rows={3} height={44} />
          ) : priorityFollowUps.length === 0 ? (
            <p className="py-6 text-center text-xs text-[color:var(--ink-soft)]">
              No pending follow-ups.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {priorityFollowUps.slice(0, 4).map((f) => (
                <li
                  key={f.id}
                  className="rounded-[12px] border border-line bg-paper-2/50 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className="truncate">{f.enquiry?.student_name ?? "Prospect"}</span>
                    <StatusPill status={f.isOverdue ? "absent" : f.isDueToday ? "late" : "pending"}>
                      {f.isOverdue ? "Overdue" : f.isDueToday ? "Today" : f.mode}
                    </StatusPill>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-[color:var(--ink-soft)]">
                    {f.summary}
                  </p>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-[color:var(--ink-soft)]">
                    <span>Counsellor: {f.assigned_to || f.recorded_by}</span>
                    <span className="mono">
                      Due: {f.effectiveDueDate ?? "Completed"}
                      {f.followup_time ? ` · ${f.followup_time}` : ""}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Enquiry Status"
          description="Filter by academic year & enquiry date"
          actions={
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setAcademicYear("2026-27");
                  setDateOp("gte");
                  setFilterDate("");
                  setFilterDateEnd("");
                  setAppliedFilter({ year: "2026-27", op: "gte", date: "", dateEnd: "" });
                }}
                className="inline-flex items-center gap-1 text-[color:var(--ink-soft)] hover:text-foreground"
                title="Reset filters"
              >
                <RotateCcw className="h-3 w-3" /> Reset
              </button>
              <Link
                to={enquiryRoute as never}
                className="font-medium text-[color:var(--signal)] hover:underline"
              >
                View All
              </Link>
            </div>
          }
        >
          <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              aria-label="Academic Year"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="rounded-[10px] border border-line bg-paper-2 px-2 py-1.5 text-xs"
            >
              <option value="all">All Years</option>
              <option value="2025-26">2025-26</option>
              <option value="2026-27">2026-27</option>
              <option value="2027-28">2027-28</option>
            </select>
            <select
              aria-label="Enquiry Date Operator"
              value={dateOp}
              onChange={(e) => setDateOp(e.target.value as DateFilterOperator)}
              className="rounded-[10px] border border-line bg-paper-2 px-2 py-1.5 text-xs"
            >
              <option value="all">Any Date</option>
              <option value="gte">&gt;= On or after</option>
              <option value="gt">&gt; After</option>
              <option value="lte">&lt;= On or before</option>
              <option value="eq">= Equals</option>
              <option value="between">Between</option>
            </select>
            <div className="flex gap-1">
              <input
                type="date"
                aria-label="Enquiry Date"
                value={filterDate}
                disabled={dateOp === "all"}
                onChange={(e) => setFilterDate(e.target.value)}
                className="w-full min-w-0 rounded-[10px] border border-line bg-paper-2 px-2 py-1.5 text-xs disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() =>
                  setAppliedFilter({
                    year: academicYear,
                    op: dateOp,
                    date: filterDate,
                    dateEnd: filterDateEnd,
                  })
                }
                className="rounded-[10px] bg-[color:var(--signal)] px-2.5 text-xs font-semibold text-white"
              >
                Go
              </button>
            </div>
          </div>

          {dateOp === "between" && (
            <div className="mb-3 flex items-center gap-2 text-xs">
              <span className="text-[color:var(--ink-soft)]">End date:</span>
              <input
                type="date"
                aria-label="Enquiry End Date"
                value={filterDateEnd}
                onChange={(e) => setFilterDateEnd(e.target.value)}
                className="rounded-[10px] border border-line bg-paper-2 px-2 py-1 text-xs"
              />
            </div>
          )}

          {statusMatches.length === 0 ? (
            <p className="py-4 text-center text-xs text-[color:var(--ink-soft)]">
              No prospect details match this filter.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
                {Object.entries(stageCounts)
                  .slice(0, 6)
                  .map(([status, count]) => (
                    <div
                      key={status}
                      className="rounded-[10px] border border-line bg-paper-2/60 p-2"
                    >
                      <div className="text-base font-bold">{count}</div>
                      <div className="truncate text-[10px] text-[color:var(--ink-soft)]">
                        {status}
                      </div>
                    </div>
                  ))}
              </div>
              <ul className="space-y-1.5 pt-1">
                {statusMatches.slice(0, 3).map((p) => (
                  <li key={p.id}>
                    <Link
                      to={enquiryRoute as never}
                      className="flex items-center justify-between gap-2 rounded-[10px] border border-line bg-paper-2/40 px-2.5 py-1.5 text-[11px] hover:border-[color:var(--signal)]"
                    >
                      <span className="truncate font-medium text-foreground">
                        {p.student_name} · {p.applying_grade}
                      </span>
                      <span className="mono shrink-0 text-[10px] text-[color:var(--ink-soft)]">
                        {p.status}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard>
      </div>

      {quickOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Log Admissions Enquiry"
          onClick={(e) => {
            if (e.target === e.currentTarget) setQuickOpen(false);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">Log Admissions Enquiry</h3>
              <button
                type="button"
                onClick={() => setQuickOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3">
              <Field label="Student Name" required>
                <TextInput value={studentName} onChange={(e) => setStudentName(e.target.value)} />
              </Field>
              <Field label="Applying Grade">
                <TextInput
                  value={applyingGrade}
                  onChange={(e) => setApplyingGrade(e.target.value)}
                />
              </Field>
              <Field label="Parent Name" required>
                <TextInput value={parentName} onChange={(e) => setParentName(e.target.value)} />
              </Field>
              <Field label="Parent Phone" required>
                <TextInput value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} />
              </Field>
              {dupMatches.length > 0 && (
                <div className="rounded-[12px] border border-[color:var(--ember)]/50 bg-[color-mix(in_srgb,var(--ember)_10%,transparent)] p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-[color:var(--ember)]">
                    <AlertTriangle className="h-4 w-4" />
                    Possible duplicate enquiry ({dupMatches[0]!.enquiry.enquiry_no})
                  </div>
                  <p className="mt-1 text-[color:var(--ink-soft)]">
                    {dupMatches[0]!.enquiry.student_name} · {dupMatches[0]!.reason}
                  </p>
                  <label className="mt-2 flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={allowDup}
                      onChange={(e) => setAllowDup(e.target.checked)}
                    />
                    Create separate enquiry anyway
                  </label>
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setQuickOpen(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={quickSave.isPending}
                onClick={() => quickSave.mutate()}
              >
                Save Enquiry
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
