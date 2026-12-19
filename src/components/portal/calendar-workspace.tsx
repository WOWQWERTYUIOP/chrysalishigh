import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Calendar as CalendarIcon,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  MapPin,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { useBranchScope } from "@/lib/portal-scope";
import {
  DEFAULT_SCHOOL_TIMEZONE,
  getSchoolTimezone,
  getTodayInTimeZone,
} from "@/lib/date-timezone";
import { erpRepo } from "@/lib/storage/repository";
import {
  deleteCalendarEvent,
  listCalendarEventsFiltered,
  listScopedClassesWithStats,
  saveCalendarEvent,
  stQk,
} from "@/lib/staff-teacher-api";
import type { CalendarEvent, CalendarEventType } from "@/lib/storage/types";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

export type CalendarPortalBase = "student" | "teacher" | "staff" | "hr" | "ceo" | "security";

const PORTAL_CALENDAR_META: Record<
  CalendarPortalBase,
  { eyebrow: string; description: string; defaultOrganizer: string }
> = {
  student: {
    eyebrow: "Student & Parent · Academic Calendar",
    description:
      "View published holidays, PTMs, exams, and school events for your campus and class.",
    defaultOrganizer: "School Office",
  },
  teacher: {
    eyebrow: "Central Academic Calendar",
    description:
      "View holidays, PTMs, exams, and institutional events across authorized campuses. Authorized staff can schedule, edit, or save drafts.",
    defaultOrganizer: "Teacher",
  },
  staff: {
    eyebrow: "School Admin · Academic Calendar",
    description:
      "View holidays, PTMs, exams, and institutional events across authorized campuses. Authorized staff can schedule, edit, or save drafts.",
    defaultOrganizer: "Campus Admin",
  },
  hr: {
    eyebrow: "HR & Workforce · Academic Calendar",
    description:
      "View holidays, PTMs, exams, and institutional events across authorized campuses. Authorized staff can schedule, edit, or save drafts.",
    defaultOrganizer: "HR Administration",
  },
  ceo: {
    eyebrow: "CEO Executive · Academic Calendar",
    description:
      "View holidays, PTMs, exams, and institutional events across authorized campuses. Authorized staff can schedule, edit, or save drafts.",
    defaultOrganizer: "Executive Office",
  },
  security: {
    eyebrow: "Campus Security · Academic Calendar",
    description:
      "View campus holidays, PTMs, exams, and scheduled events across authorized campuses for gate planning.",
    defaultOrganizer: "Security Operations",
  },
};

const EVENT_TYPES: CalendarEventType[] = [
  "Event",
  "Holiday",
  "National Holiday",
  "Festival",
  "PTM",
  "Exam",
  "Competition",
  "Activity",
  "Assembly",
];

function badgeStatusForEvent(ev: CalendarEvent): "late" | "published" | "pending" | "absent" {
  if (ev.status === "draft") return "pending";
  if (ev.is_ptm || ev.event_type === "PTM") return "late";
  if (
    ev.event_type === "Holiday" ||
    ev.event_type === "National Holiday" ||
    ev.event_type === "Festival"
  ) {
    return "absent";
  }
  return "published";
}

function eventChipStyle(ev: CalendarEvent): string {
  if (ev.status === "draft") return "bg-paper-2 text-[color:var(--ink-soft)] border border-line";
  if (ev.is_ptm || ev.event_type === "PTM") return "bg-amber-600 text-white";
  if (
    ev.event_type === "Holiday" ||
    ev.event_type === "National Holiday" ||
    ev.event_type === "Festival"
  ) {
    return "bg-rose-600 text-white";
  }
  if (ev.event_type === "Exam") return "bg-[color:var(--violet)] text-white";
  return "bg-[color:var(--signal)] text-white";
}

export function CalendarWorkspace({ portalBase }: { portalBase: CalendarPortalBase }) {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const { selectedBranchId: portalScopedBranchId, branches: portalScopedBranches } =
    useBranchScope();
  const qc = useQueryClient();
  const canManage = portalBase !== "student" && hasRolePermission(roles, "manage_events");
  const tz = getSchoolTimezone(erpRepo.getDatabase()) || DEFAULT_SCHOOL_TIMEZONE;
  const todayIso = getTodayInTimeZone(tz).iso;
  const portalMeta = PORTAL_CALENDAR_META[portalBase];

  const [cursor, setCursor] = useState(() => {
    const [y, m] = todayIso.split("-").map(Number);
    return new Date(y, (m || 1) - 1, 1);
  });
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const [windowTab, setWindowTab] = useState<"upcoming" | "today" | "week" | "month" | "all">(
    "all",
  );
  const [typeFilter, setTypeFilter] = useState<CalendarEventType | "all">("all");
  const [branchFilter, setBranchFilter] = useState<string>(() =>
    portalScopedBranches.length > 0 ? portalScopedBranchId || "all" : (profile?.campus_id ?? "all"),
  );
  const [detailEvent, setDetailEvent] = useState<CalendarEvent | null>(null);

  const [modalOpen, setModalOpen] = useState<null | "event" | "ptm" | "edit">(null);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [title, setTitle] = useState("");
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [eventType, setEventType] = useState<CalendarEventType>("Event");
  const [eventStatus, setEventStatus] = useState<"published" | "draft">("published");
  const [eventBranchId, setEventBranchId] = useState<string>(profile?.campus_id ?? "");
  const [audience, setAudience] = useState("All Campus Classes");
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st", "events"] });
      void qc.invalidateQueries({ queryKey: ["ceo"] });
    });
  }, [qc]);

  useEffect(() => {
    if (portalScopedBranches.length > 0) {
      setBranchFilter(portalScopedBranchId || "all");
    }
  }, [portalScopedBranchId, portalScopedBranches.length]);

  const effectiveBranchFilter = branchFilter === "all" ? null : branchFilter;

  const classesQ = useQuery({
    queryKey: stQk.dashboardClasses(user?.id, eventBranchId || null),
    enabled: canManage,
    queryFn: () =>
      listScopedClassesWithStats({
        userId: user?.id,
        roles,
        branchId: eventBranchId || null,
      }),
  });

  const eventsQ = useQuery({
    queryKey: [
      ...stQk.events(effectiveBranchFilter),
      user?.id ?? "anon",
      portalBase,
      windowTab,
      typeFilter,
      canManage,
    ],
    queryFn: () =>
      listCalendarEventsFiltered({
        userId: user?.id,
        branchId: effectiveBranchFilter,
        window: windowTab,
        eventType: typeFilter,
        includeDrafts: canManage,
      }),
  });

  const monthGridEventsQ = useQuery({
    queryKey: [
      ...stQk.events(effectiveBranchFilter),
      "month-grid",
      user?.id ?? "anon",
      portalBase,
      typeFilter,
      canManage,
    ],
    queryFn: () =>
      listCalendarEventsFiltered({
        userId: user?.id,
        branchId: effectiveBranchFilter,
        window: "all",
        eventType: typeFilter,
        includeDrafts: canManage,
      }),
  });

  const branchNameMap = useMemo(
    () => new Map(accessibleBranches.map((b) => [b.id, b.name.replace("Chrysalis High · ", "")])),
    [accessibleBranches],
  );

  const classLabelMap = useMemo(() => {
    const db = erpRepo.getDatabase();
    return new Map((db.tables.classes ?? []).map((c) => [c.id, `${c.grade}-${c.section}`]));
  }, []);

  const yearOptions = useMemo(() => {
    const baseYear = Number(todayIso.slice(0, 4)) || new Date().getFullYear();
    const set = new Set<number>();
    for (let y = baseYear - 2; y <= baseYear + 4; y++) set.add(y);
    set.add(cursor.getFullYear());
    return Array.from(set).sort((a, b) => a - b);
  }, [cursor, todayIso]);

  const openCreateModal = (mode: "event" | "ptm", prefillDate?: string) => {
    if (!canManage) return;
    const d = prefillDate || selectedDayIso || todayIso;
    setEditingId(undefined);
    setModalOpen(mode);
    setTitle(mode === "ptm" ? "Parent-Teacher Meeting (PTM)" : "");
    setStartDate(d);
    setEndDate(d);
    setStartTime(mode === "ptm" ? "09:00" : "");
    setEndTime(mode === "ptm" ? "13:00" : "");
    setEventType(mode === "ptm" ? "PTM" : "Event");
    setEventStatus("published");
    setEventBranchId(
      (effectiveBranchFilter ?? profile?.campus_id ?? accessibleBranches[0]?.id) || "",
    );
    setAudience(mode === "ptm" ? "Parents & Class Teachers" : "All Campus Classes");
    setSelectedClassIds([]);
    setLocation("");
    setDescription("");
    setInstructions("");
  };

  const openEditModal = (ev: CalendarEvent) => {
    if (!canManage) return;
    setDetailEvent(null);
    setEditingId(ev.id);
    setModalOpen("edit");
    setTitle(ev.title);
    setStartDate(ev.start_date);
    setEndDate(ev.end_date || ev.start_date);
    setStartTime(ev.start_time ?? "");
    setEndTime(ev.end_time ?? "");
    setEventType(ev.event_type);
    setEventStatus(ev.status === "draft" ? "draft" : "published");
    setEventBranchId(ev.branch_id ?? "");
    setAudience(ev.audience);
    setSelectedClassIds(ev.class_ids ?? []);
    setLocation(ev.location ?? "");
    setDescription(ev.description ?? "");
    setInstructions(ev.instructions ?? "");
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!canManage) throw new Error("Permission denied: missing manage_events authorization.");
      if (!title.trim()) throw new Error("Event title is required.");
      if (!startDate) throw new Error("Start date is required.");
      const normalizedEnd = endDate && endDate >= startDate ? endDate : startDate;
      return saveCalendarEvent(
        {
          id: editingId,
          branch_id: eventBranchId || null,
          title,
          start_date: startDate,
          end_date: normalizedEnd,
          start_time: startTime || null,
          end_time: endTime || null,
          event_type: modalOpen === "ptm" ? "PTM" : eventType,
          audience,
          class_ids: selectedClassIds,
          organizer: profile?.full_name ?? portalMeta.defaultOrganizer,
          organizer_user_id: user?.id ?? null,
          location,
          description,
          instructions,
          status: eventStatus,
          is_ptm: modalOpen === "ptm" || eventType === "PTM",
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: () => {
      toast.success(editingId ? "Calendar event updated" : "Calendar event saved");
      setModalOpen(null);
      setEditingId(undefined);
      setTitle("");
      void qc.invalidateQueries({ queryKey: ["st", "events"] });
      void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
      void qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const events = useMemo(() => eventsQ.data ?? [], [eventsQ.data]);
  const gridEvents = monthGridEventsQ.data ?? [];

  const displayedEvents = useMemo(() => {
    if (!selectedDayIso) return events;
    return events.filter(
      (ev) => selectedDayIso >= ev.start_date && selectedDayIso <= (ev.end_date || ev.start_date),
    );
  }, [events, selectedDayIso]);

  const monthDays = useMemo(() => {
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: { day: number | null; iso: string | null }[] = [];
    for (let i = 0; i < firstWeekday; i++) cells.push({ day: null, iso: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ day: d, iso });
    }
    return cells;
  }, [cursor]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow={portalMeta.eyebrow}
        title="Calendar, Events & Holidays"
        description={portalMeta.description}
        actions={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              <GhostButton type="button" onClick={() => openCreateModal("ptm")}>
                <CalendarPlus className="h-4 w-4" /> + Post PTM
              </GhostButton>
              <PrimaryButton type="button" onClick={() => openCreateModal("event")}>
                + Event / Holiday
              </PrimaryButton>
            </div>
          ) : null
        }
      />

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-line bg-paper p-3">
        <div className="flex flex-wrap gap-1 rounded-[10px] border border-line bg-paper-2/60 p-1 text-xs">
          {(
            [
              ["all", "All"],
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
                "rounded-[8px] px-3 py-1.5 font-medium transition",
                windowTab === key
                  ? "bg-paper text-foreground shadow-xs"
                  : "text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accessibleBranches.length > 1 && portalBase !== "student" && (
            <Select
              aria-label="Filter branch"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-44 py-1.5 text-xs"
            >
              <option value="all">All Authorized Branches</option>
              {accessibleBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name.replace("Chrysalis High · ", "")}
                </option>
              ))}
            </Select>
          )}
          <Select
            aria-label="Filter category"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as CalendarEventType | "all")}
            className="w-40 py-1.5 text-xs"
          >
            <option value="all">All Categories</option>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          {selectedDayIso && (
            <GhostButton
              type="button"
              onClick={() => setSelectedDayIso(null)}
              className="py-1.5 text-xs"
            >
              Clear day ({selectedDayIso})
            </GhostButton>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title={cursor.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
          description={
            canManage
              ? `Timezone: ${tz} · Click any date to filter or create an event`
              : `Timezone: ${tz} · Click any date to inspect scheduled events`
          }
          actions={
            <div className="flex flex-wrap items-center gap-1">
              <GhostButton
                type="button"
                onClick={() => {
                  const [y, m] = todayIso.split("-").map(Number);
                  setCursor(new Date(y, (m || 1) - 1, 1));
                  setSelectedDayIso(todayIso);
                }}
                className="text-xs"
              >
                Today
              </GhostButton>
              <Select
                aria-label="Select year"
                value={String(cursor.getFullYear())}
                onChange={(e) => {
                  const nextYear = Number(e.target.value);
                  if (!Number.isNaN(nextYear)) {
                    setCursor((d) => new Date(nextYear, d.getMonth(), 1));
                  }
                }}
                className="w-24 py-1 text-xs"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
              <GhostButton
                type="button"
                aria-label="Previous month"
                onClick={() => setCursor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </GhostButton>
              <GhostButton
                type="button"
                aria-label="Next month"
                onClick={() => setCursor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </GhostButton>
            </div>
          }
        >
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-[color:var(--ink-soft)]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1.5">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthDays.map((cell, idx) => {
              if (!cell.day || !cell.iso) {
                return <div key={`empty-${idx}`} className="h-20 rounded-[10px] bg-paper-2/30" />;
              }
              const dayEvents = gridEvents.filter(
                (e) => cell.iso! >= e.start_date && cell.iso! <= (e.end_date || e.start_date),
              );
              const isToday = cell.iso === todayIso;
              const isSelected = cell.iso === selectedDayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  data-calendar-date={cell.iso}
                  onClick={() => setSelectedDayIso((prev) => (prev === cell.iso ? null : cell.iso))}
                  className={cn(
                    "flex h-20 flex-col rounded-[10px] border p-1.5 text-left text-xs transition hover:border-[color:var(--signal)]",
                    isSelected
                      ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]/50 ring-1 ring-[color:var(--signal)]"
                      : isToday
                        ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]/20"
                        : "border-line bg-paper-2/40",
                  )}
                >
                  <span className={cn("font-semibold", isToday && "text-[color:var(--signal)]")}>
                    {cell.day}
                  </span>
                  <div className="mt-1 w-full space-y-0.5 overflow-hidden">
                    {dayEvents.slice(0, 2).map((ev) => (
                      <div
                        key={ev.id}
                        title={ev.title}
                        className={cn(
                          "truncate rounded px-1 py-0.5 text-[9px] font-medium",
                          eventChipStyle(ev),
                        )}
                      >
                        {ev.title}
                      </div>
                    ))}
                    {dayEvents.length > 2 && (
                      <div className="text-[9px] text-[color:var(--ink-soft)]">
                        +{dayEvents.length - 2} more
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard
          title={selectedDayIso ? `Events on ${selectedDayIso}` : "Schedule List"}
          description={`${displayedEvents.length} item${displayedEvents.length === 1 ? "" : "s"} shown`}
          actions={
            canManage && selectedDayIso ? (
              <button
                type="button"
                onClick={() => openCreateModal("event", selectedDayIso)}
                className="text-xs font-medium text-[color:var(--signal)] hover:underline"
              >
                + Add on day
              </button>
            ) : null
          }
        >
          {displayedEvents.length === 0 ? (
            <div className="py-8 text-center text-xs text-[color:var(--ink-soft)]">
              <CalendarIcon className="mx-auto mb-2 h-5 w-5 opacity-60" />
              No matching calendar events found.
            </div>
          ) : (
            <ul className="max-h-[480px] space-y-2.5 overflow-y-auto pr-1">
              {displayedEvents.map((ev) => (
                <li key={ev.id} className="rounded-[12px] border border-line bg-paper-2/50 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setDetailEvent(ev)}
                        className="text-left text-xs font-semibold hover:text-[color:var(--signal)] hover:underline"
                      >
                        {ev.title}
                      </button>
                      <div className="mono mt-0.5 text-[10px] text-[color:var(--ink-soft)]">
                        {ev.start_date}
                        {ev.end_date && ev.end_date !== ev.start_date ? ` → ${ev.end_date}` : ""}
                        {(ev.start_time || ev.end_time) && (
                          <span>
                            {" "}
                            · {ev.start_time || "—"}
                            {ev.end_time ? `–${ev.end_time}` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <StatusPill status={badgeStatusForEvent(ev)}>
                        {ev.status === "draft" ? `${ev.event_type} · Draft` : ev.event_type}
                      </StatusPill>
                      {canManage && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(ev)}
                            className="p-1 text-[color:var(--ink-soft)] hover:text-[color:var(--signal)]"
                            aria-label={`Edit ${ev.title}`}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                deleteCalendarEvent(ev.id, { userId: user?.id, roles });
                                toast.success("Event removed");
                                void qc.invalidateQueries({ queryKey: ["st", "events"] });
                                void qc.invalidateQueries({ queryKey: ["ceo"] });
                              } catch (err) {
                                toast.error(
                                  err instanceof Error ? err.message : "Could not remove event",
                                );
                              }
                            }}
                            className="p-1 text-[color:var(--ink-soft)] hover:text-destructive"
                            aria-label={`Delete ${ev.title}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-[color:var(--ink-soft)]">
                    <span>{ev.audience}</span>
                    {ev.class_ids && ev.class_ids.length > 0 && (
                      <span>· {ev.class_ids.length} targeted class(es)</span>
                    )}
                    {ev.branch_id ? (
                      <span>· {branchNameMap.get(ev.branch_id) ?? "Campus"}</span>
                    ) : (
                      <span>· All Campuses</span>
                    )}
                    {ev.location && (
                      <span className="inline-flex items-center gap-0.5">
                        · <MapPin className="h-3 w-3" /> {ev.location}
                      </span>
                    )}
                  </div>
                  {ev.description && (
                    <p className="mt-1.5 line-clamp-2 text-[11px] text-[color:var(--ink-soft)]">
                      {ev.description}
                    </p>
                  )}
                  {ev.instructions && (
                    <p className="mt-1 text-[11px] font-medium text-[color:var(--signal)]">
                      Note: {ev.instructions}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      {detailEvent && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Event details: ${detailEvent.title}`}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="space-y-1">
                <StatusPill status={badgeStatusForEvent(detailEvent)}>
                  {detailEvent.status === "draft"
                    ? `${detailEvent.event_type} · Draft`
                    : detailEvent.event_type}
                </StatusPill>
                <h3 className="text-base font-semibold">{detailEvent.title}</h3>
              </div>
              <button
                type="button"
                aria-label="Close event details"
                onClick={() => setDetailEvent(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-[12px] border border-line bg-paper-2/50 p-3">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Dates
                  </div>
                  <div className="mono mt-0.5 font-medium">
                    {detailEvent.start_date}
                    {detailEvent.end_date && detailEvent.end_date !== detailEvent.start_date
                      ? ` → ${detailEvent.end_date}`
                      : ""}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Time Window
                  </div>
                  <div className="mono mt-0.5 flex items-center gap-1 font-medium">
                    <Clock className="h-3 w-3 text-[color:var(--ink-soft)]" />
                    {detailEvent.start_time || detailEvent.end_time
                      ? `${detailEvent.start_time || "—"}${detailEvent.end_time ? ` – ${detailEvent.end_time}` : ""}`
                      : "All day"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Campus Scope
                  </div>
                  <div className="mt-0.5 font-medium">
                    {detailEvent.branch_id
                      ? (branchNameMap.get(detailEvent.branch_id) ?? "Campus")
                      : "All Campuses"}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Organizer
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 font-medium">
                    <User className="h-3 w-3 text-[color:var(--ink-soft)]" />
                    {detailEvent.organizer}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[color:var(--ink-soft)]">
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> {detailEvent.audience}
                </span>
                {detailEvent.location && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" /> {detailEvent.location}
                  </span>
                )}
              </div>

              {detailEvent.class_ids && detailEvent.class_ids.length > 0 && (
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Targeted Classes
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detailEvent.class_ids.map((cid) => (
                      <span
                        key={cid}
                        className="rounded-md border border-line bg-paper-2 px-2 py-0.5 text-[11px] font-medium"
                      >
                        {classLabelMap.get(cid) ?? cid}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {detailEvent.description && (
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Description
                  </div>
                  <p className="leading-relaxed text-foreground">{detailEvent.description}</p>
                </div>
              )}

              {detailEvent.instructions && (
                <div className="rounded-[12px] border border-line bg-[color:var(--signal-soft)]/30 p-3">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--signal)]">
                    Preparation / Instructions
                  </div>
                  <p className="mt-1 text-foreground">{detailEvent.instructions}</p>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              {canManage && (
                <GhostButton type="button" onClick={() => openEditModal(detailEvent)}>
                  <Edit3 className="h-3.5 w-3.5" /> Edit Event
                </GhostButton>
              )}
              <PrimaryButton type="button" onClick={() => setDetailEvent(null)}>
                Close
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {canManage && modalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {modalOpen === "edit"
                  ? "Edit Calendar Event"
                  : modalOpen === "ptm"
                    ? "Post Parent-Teacher Meeting"
                    : "Create Calendar Event"}
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setModalOpen(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3">
              <Field label="Title" required>
                <TextInput value={title} onChange={(e) => setTitle(e.target.value)} />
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
              <div className="grid grid-cols-2 gap-3">
                <Field label="Category">
                  <Select
                    value={eventType}
                    onChange={(e) => setEventType(e.target.value as CalendarEventType)}
                  >
                    {EVENT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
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
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Branch Scope">
                  <Select
                    value={eventBranchId}
                    onChange={(e) => {
                      setEventBranchId(e.target.value);
                      setSelectedClassIds([]);
                    }}
                  >
                    <option value="">All Branches</option>
                    {accessibleBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name.replace("Chrysalis High · ", "")}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Audience">
                  <TextInput value={audience} onChange={(e) => setAudience(e.target.value)} />
                </Field>
              </div>
              {(classesQ.data ?? []).length > 0 && (
                <Field label="Target Classes / Sections (leave unchecked for all)">
                  <div className="flex max-h-24 flex-wrap gap-2 overflow-y-auto rounded-[10px] border border-line bg-paper-2/40 p-2 text-xs">
                    {(classesQ.data ?? []).map((cls) => {
                      const checked = selectedClassIds.includes(cls.id);
                      return (
                        <label
                          key={cls.id}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-line bg-paper px-2 py-1"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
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
                      );
                    })}
                  </div>
                </Field>
              )}
              <Field label="Location">
                <TextInput
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Auditorium / Campus Ground"
                />
              </Field>
              <Field label="Description">
                <TextArea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                />
              </Field>
              <Field label="Instructions / Preparation Note">
                <TextArea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  rows={2}
                  placeholder="Optional slots, reporting gate, or dress code instructions..."
                />
              </Field>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setModalOpen(null)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={saveMut.isPending}
                onClick={() => saveMut.mutate()}
              >
                {editingId ? "Update Event" : "Save Event"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
