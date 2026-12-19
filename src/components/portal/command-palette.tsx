import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CalendarDays,
  FileText,
  HelpCircle,
  Paperclip,
  PhoneCall,
  Search,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useIsMac } from "@/lib/theme";
import { hasRolePermission } from "@/lib/permissions";
import {
  ACADEMIC_YEAR,
  getMyIdentity,
  listNotices,
  listReportCards,
  noticesForStudent,
  searchAuthorizedHomework,
  subscribeHomeworkUpdates,
  type HomeworkSearchHit,
  type Notice,
  type ReportCard,
} from "@/lib/school-api";
import {
  getStudentsInClasses,
  listCalendarEvents,
  listScopedClassesWithStats,
  type ClassStatRow,
} from "@/lib/staff-teacher-api";
import {
  listEnquiriesFiltered,
  listFollowUpsCategorized,
  type FollowUpWithEnquiry,
} from "@/lib/admissions-api";
import type { AdmissionEnquiry, CalendarEvent, StudentRow } from "@/lib/storage/types";
import { cn } from "@/lib/utils";
import { studentNav, type NavItem } from "./nav-config";

type SearchCategory =
  | "all"
  | "students"
  | "enquiries"
  | "followups"
  | "events"
  | "homework"
  | "notices"
  | "reports"
  | "pages";

type StudentSearchHit = {
  student: StudentRow;
  classLabel: string;
};

type SelectableSearchEntry = {
  id: string;
  onSelect: () => void;
};

type GlobalSearchContextValue = {
  open: boolean;
  setOpen: (next: boolean) => void;
  openSearch: (selectText?: boolean) => void;
  closeSearch: () => void;
  query: string;
  setQuery: (q: string) => void;
  category: SearchCategory;
  setCategory: (cat: SearchCategory) => void;
  activeIndex: number;
  setActiveIndex: (idx: number) => void;
  searchingHw: boolean;
  hwHits: HomeworkSearchHit[];
  filteredStudents: StudentSearchHit[];
  filteredEnquiries: AdmissionEnquiry[];
  filteredFollowUps: FollowUpWithEnquiry[];
  filteredEvents: CalendarEvent[];
  filteredNotices: Notice[];
  filteredReports: ReportCard[];
  filteredNavItems: NavItem[];
  isStudentPortal: boolean;
  canSearchStudents: boolean;
  canSearchAdmissions: boolean;
  portalMode: "student" | "teacher" | "staff";
  flatEntries: SelectableSearchEntry[];
  openHomeworkHit: (hit: HomeworkSearchHit) => void;
  openStudentHit: (hit: StudentSearchHit) => void;
  openEnquiryHit: () => void;
  openCalendarHit: () => void;
  go: (to: string) => void;
  noticeTargetRoute: string;
  handleInputKeyDown: (e: ReactKeyboardEvent<HTMLInputElement>) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  headerSearchRef: RefObject<HTMLDivElement | null>;
  panelCardRef: RefObject<HTMLElement | null>;
};

const GlobalSearchContext = createContext<GlobalSearchContextValue | null>(null);

function matchesTokens(fields: (string | number | null | undefined)[], tokens: string[]): boolean {
  if (tokens.length === 0) return true;
  const hay = fields
    .filter((f) => f !== null && f !== undefined)
    .map(String)
    .join(" ")
    .toLowerCase();
  return tokens.every((tok) => hay.includes(tok));
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function GlobalSearchProvider({
  navItems = studentNav,
  children,
}: {
  navItems?: NavItem[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<SearchCategory>("all");
  const [activeIndex, setActiveIndex] = useState(0);
  const [dbRevision, setDbRevision] = useState(0);
  const [hwHits, setHwHits] = useState<HomeworkSearchHit[]>([]);
  const [studentList, setStudentList] = useState<StudentSearchHit[]>([]);
  const [enquiryList, setEnquiryList] = useState<AdmissionEnquiry[]>([]);
  const [followUpList, setFollowUpList] = useState<FollowUpWithEnquiry[]>([]);
  const [eventList, setEventList] = useState<CalendarEvent[]>([]);
  const [noticesList, setNoticesList] = useState<Notice[]>([]);
  const [reportList, setReportList] = useState<ReportCard[]>([]);
  const [searchingHw, setSearchingHw] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const headerSearchRef = useRef<HTMLDivElement | null>(null);
  const panelCardRef = useRef<HTMLElement | null>(null);

  const navigate = useNavigate();
  const { user, roles, profile } = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const portalMode: "student" | "teacher" | "staff" = pathname.startsWith("/teacher-portal")
    ? "teacher"
    : pathname.startsWith("/staff-portal") ||
        pathname.startsWith("/hr-portal") ||
        pathname.startsWith("/ceo-portal") ||
        pathname.startsWith("/security-portal")
      ? "staff"
      : "student";

  const isStudentPortal = portalMode === "student";
  const canSearchStudents =
    !isStudentPortal &&
    roles.some((r) => r === "teacher" || r === "campus_admin" || r === "system_admin");
  const canSearchAdmissions = !isStudentPortal && hasRolePermission(roles, "manage_enquiries");

  const openSearch = useCallback((selectText = false) => {
    setOpen(true);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        if (selectText && el.value) {
          el.select();
        }
      }
    });
  }, []);

  const closeSearch = useCallback(() => {
    setOpen(false);
    setCategory("all");
    setActiveIndex(0);
    if (document.activeElement === inputRef.current) {
      inputRef.current?.blur();
    }
  }, []);

  const resetAfterNavigation = useCallback(() => {
    setOpen(false);
    setQuery("");
    setCategory("all");
    setActiveIndex(0);
    setHwHits([]);
    setSearchingHw(false);
    if (document.activeElement === inputRef.current) {
      inputRef.current?.blur();
    }
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (open && document.activeElement === inputRef.current) {
          closeSearch();
        } else {
          openSearch(true);
        }
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        closeSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openSearch, closeSearch]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (headerSearchRef.current?.contains(target)) return;
      if (panelCardRef.current?.contains(target)) return;
      closeSearch();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, closeSearch]);

  useEffect(() => {
    if (!open) return;
    return subscribeHomeworkUpdates(() => {
      setDbRevision((r) => r + 1);
    });
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, category, open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    async function loadPortalRecords() {
      try {
        const allNotices = await listNotices();
        const events = listCalendarEvents({
          userId: user?.id,
          branchId: profile?.campus_id,
          includeDrafts: !isStudentPortal && hasRolePermission(roles, "manage_events"),
        });

        let studentsScoped: StudentSearchHit[] = [];
        if (canSearchStudents) {
          const classes: ClassStatRow[] = listScopedClassesWithStats({
            userId: user?.id,
            roles,
            branchId: profile?.campus_id,
          });
          const clsMap = new Map(classes.map((c) => [c.id, c.label]));
          const rawStudents = getStudentsInClasses(classes.map((c) => c.id));
          studentsScoped = rawStudents.map((student) => ({
            student,
            classLabel: clsMap.get(student.class_id) ?? "Class",
          }));
        }

        let enquiriesScoped: AdmissionEnquiry[] = [];
        let followUpsScoped: FollowUpWithEnquiry[] = [];
        if (canSearchAdmissions) {
          enquiriesScoped = listEnquiriesFiltered({
            userId: user?.id,
            roles,
            branchId: profile?.campus_id,
            includeArchived: false,
          });
          const fups = listFollowUpsCategorized({
            userId: user?.id,
            roles,
            branchId: profile?.campus_id,
          });
          followUpsScoped = fups.history;
        }

        if (isStudentPortal) {
          const identity = await getMyIdentity();
          const studentNotices = noticesForStudent(allNotices, identity.student);
          const cards = identity.student ? await listReportCards(identity.student.id) : [];
          if (!cancelled) {
            setNoticesList(studentNotices);
            setReportList(cards);
            setEventList(events);
            setStudentList([]);
            setEnquiryList([]);
            setFollowUpList([]);
          }
        } else if (!cancelled) {
          setNoticesList(allNotices);
          setReportList([]);
          setEventList(events);
          setStudentList(studentsScoped);
          setEnquiryList(enquiriesScoped);
          setFollowUpList(followUpsScoped);
        }
      } catch {
        if (!cancelled) {
          setNoticesList([]);
          setReportList([]);
          setEventList([]);
          setStudentList([]);
          setEnquiryList([]);
          setFollowUpList([]);
        }
      }
    }

    void loadPortalRecords();
    return () => {
      cancelled = true;
    };
  }, [
    open,
    isStudentPortal,
    canSearchStudents,
    canSearchAdmissions,
    dbRevision,
    user?.id,
    roles,
    profile?.campus_id,
  ]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSearchingHw(true);

    async function runHomeworkSearch() {
      try {
        const hits = await searchAuthorizedHomework(query, {
          userId: user?.id ?? null,
          roles,
          portalMode,
          limit: query.trim() ? 30 : 10,
        });
        if (!cancelled) {
          setHwHits(hits);
        }
      } catch {
        if (!cancelled) setHwHits([]);
      } finally {
        if (!cancelled) setSearchingHw(false);
      }
    }

    void runHomeworkSearch();
    return () => {
      cancelled = true;
    };
  }, [open, query, user?.id, roles, portalMode, dbRevision]);

  const tokens = useMemo(() => query.trim().toLowerCase().split(/\s+/).filter(Boolean), [query]);

  const filteredNavItems = useMemo(
    () => navItems.filter((item) => matchesTokens([item.label, item.to, item.group], tokens)),
    [navItems, tokens],
  );

  const filteredStudents = useMemo(
    () =>
      canSearchStudents
        ? studentList
            .filter(({ student, classLabel }) =>
              matchesTokens(
                [
                  student.full_name,
                  student.admission_no,
                  student.roll_no,
                  classLabel,
                  student.house,
                ],
                tokens,
              ),
            )
            .slice(0, tokens.length ? 16 : 6)
        : [],
    [canSearchStudents, studentList, tokens],
  );

  const filteredEnquiries = useMemo(
    () =>
      canSearchAdmissions
        ? enquiryList
            .filter((e) =>
              matchesTokens(
                [
                  e.enquiry_no,
                  e.student_name,
                  e.parent_name,
                  e.applying_grade,
                  e.status,
                  e.assigned_to,
                  e.source,
                ],
                tokens,
              ),
            )
            .slice(0, tokens.length ? 16 : 5)
        : [],
    [canSearchAdmissions, enquiryList, tokens],
  );

  const filteredFollowUps = useMemo(
    () =>
      canSearchAdmissions
        ? followUpList
            .filter((f) =>
              matchesTokens(
                [
                  f.enquiry?.student_name,
                  f.enquiry?.enquiry_no,
                  f.summary,
                  f.outcome,
                  f.mode,
                  f.assigned_to,
                  f.recorded_by,
                  f.effectiveDueDate,
                ],
                tokens,
              ),
            )
            .slice(0, tokens.length ? 12 : 4)
        : [],
    [canSearchAdmissions, followUpList, tokens],
  );

  const filteredEvents = useMemo(
    () =>
      eventList
        .filter((ev) =>
          matchesTokens(
            [ev.title, ev.event_type, ev.audience, ev.location, ev.start_date, ev.description],
            tokens,
          ),
        )
        .slice(0, tokens.length ? 12 : 5),
    [eventList, tokens],
  );

  const filteredNotices = useMemo(
    () =>
      noticesList
        .filter((n) => matchesTokens([n.title, n.body, n.author_name, n.scope], tokens))
        .slice(0, tokens.length ? 16 : 6),
    [noticesList, tokens],
  );

  const filteredReports = useMemo(
    () =>
      isStudentPortal
        ? reportList
            .filter((r) =>
              matchesTokens([r.term, ACADEMIC_YEAR, r.overall_grade, r.published_on], tokens),
            )
            .slice(0, 8)
        : [],
    [isStudentPortal, reportList, tokens],
  );

  const go = useCallback(
    async (to: string) => {
      try {
        await navigate({ to });
        resetAfterNavigation();
      } catch {
        // Ignore aborted navigation
      }
    },
    [navigate, resetAfterNavigation],
  );

  const openHomeworkHit = useCallback(
    async (hit: HomeworkSearchHit) => {
      try {
        if (portalMode === "teacher") {
          await navigate({
            to: "/teacher-portal/homework",
            search: { homeworkId: hit.homework.id },
          });
        } else if (portalMode === "staff") {
          await navigate({
            to: "/staff-portal/homework",
            search: { homeworkId: hit.homework.id },
          });
        } else {
          await navigate({
            to: "/homework",
            search: { homeworkId: hit.homework.id },
          });
        }
        resetAfterNavigation();
      } catch {
        // Ignore aborted navigation
      }
    },
    [navigate, portalMode, resetAfterNavigation],
  );

  const openStudentHit = useCallback(
    async (hit: StudentSearchHit) => {
      try {
        const target =
          portalMode === "teacher" ? "/teacher-portal/students" : "/staff-portal/students";
        await navigate({
          to: target,
          search: { classId: hit.student.class_id, studentId: hit.student.id },
        });
        resetAfterNavigation();
      } catch {
        // Ignore aborted navigation
      }
    },
    [navigate, portalMode, resetAfterNavigation],
  );

  const openEnquiryHit = useCallback(async () => {
    try {
      const target = portalMode === "teacher" ? "/teacher-portal/enquiry" : "/staff-portal/enquiry";
      await navigate({ to: target });
      resetAfterNavigation();
    } catch {
      // Ignore aborted navigation
    }
  }, [navigate, portalMode, resetAfterNavigation]);

  const openCalendarHit = useCallback(async () => {
    try {
      const target =
        portalMode === "teacher"
          ? "/teacher-portal/calendar"
          : pathname.startsWith("/ceo-portal")
            ? "/ceo-portal/calendar"
            : pathname.startsWith("/hr-portal")
              ? "/hr-portal/calendar"
              : pathname.startsWith("/security-portal")
                ? "/security-portal/calendar"
                : portalMode === "staff"
                  ? "/staff-portal/calendar"
                  : "/calendar";
      await navigate({ to: target });
      resetAfterNavigation();
    } catch {
      // Ignore aborted navigation
    }
  }, [navigate, pathname, portalMode, resetAfterNavigation]);

  const noticeTargetRoute =
    portalMode === "teacher"
      ? "/teacher-portal/notices"
      : portalMode === "staff"
        ? "/staff-portal/notices"
        : "/noticeboard";

  const showStudents =
    canSearchStudents &&
    (category === "all" || category === "students") &&
    filteredStudents.length > 0;
  const showEnquiries =
    canSearchAdmissions &&
    (category === "all" || category === "enquiries") &&
    filteredEnquiries.length > 0;
  const showFollowUps =
    canSearchAdmissions &&
    (category === "all" || category === "followups") &&
    filteredFollowUps.length > 0;
  const showEvents = (category === "all" || category === "events") && filteredEvents.length > 0;
  const showHomework = (category === "all" || category === "homework") && hwHits.length > 0;
  const showNotices = (category === "all" || category === "notices") && filteredNotices.length > 0;
  const showReports = (category === "all" || category === "reports") && filteredReports.length > 0;
  const showPages = (category === "all" || category === "pages") && filteredNavItems.length > 0;

  const flatEntries = useMemo<SelectableSearchEntry[]>(() => {
    const list: SelectableSearchEntry[] = [];
    if (showStudents) {
      for (const hit of filteredStudents) {
        list.push({ id: `student-${hit.student.id}`, onSelect: () => openStudentHit(hit) });
      }
    }
    if (showEnquiries) {
      for (const e of filteredEnquiries) {
        list.push({ id: `enq-${e.id}`, onSelect: () => openEnquiryHit() });
      }
    }
    if (showFollowUps) {
      for (const f of filteredFollowUps) {
        list.push({ id: `fup-${f.id}`, onSelect: () => openEnquiryHit() });
      }
    }
    if (showEvents) {
      for (const ev of filteredEvents) {
        list.push({ id: `ev-${ev.id}`, onSelect: () => openCalendarHit() });
      }
    }
    if (showHomework) {
      for (const hit of hwHits) {
        list.push({ id: `hw-${hit.homework.id}`, onSelect: () => openHomeworkHit(hit) });
      }
    }
    if (showNotices) {
      for (const n of filteredNotices) {
        list.push({ id: `notice-${n.id}`, onSelect: () => go(noticeTargetRoute) });
      }
    }
    if (showReports) {
      for (const r of filteredReports) {
        list.push({ id: `report-${r.id}`, onSelect: () => go("/report-cards") });
      }
    }
    if (showPages) {
      for (const item of filteredNavItems) {
        list.push({ id: `page-${item.to}`, onSelect: () => go(item.to) });
      }
    }
    return list;
  }, [
    showStudents,
    showEnquiries,
    showFollowUps,
    showEvents,
    showHomework,
    showNotices,
    showReports,
    showPages,
    filteredStudents,
    filteredEnquiries,
    filteredFollowUps,
    filteredEvents,
    hwHits,
    filteredNotices,
    filteredReports,
    filteredNavItems,
    openStudentHit,
    openEnquiryHit,
    openCalendarHit,
    openHomeworkHit,
    go,
    noticeTargetRoute,
  ]);

  const scrollEntryIntoView = (idx: number) => {
    requestAnimationFrame(() => {
      const el = panelCardRef.current?.querySelector(`[data-search-index="${idx}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: "nearest" });
      }
    });
  };

  const handleInputKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeSearch();
        return;
      }
      if (!open) {
        if (e.key === "ArrowDown" || e.key === "Enter") {
          openSearch();
        }
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (flatEntries.length === 0) return;
        const next = (activeIndex + 1) % flatEntries.length;
        setActiveIndex(next);
        scrollEntryIntoView(next);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (flatEntries.length === 0) return;
        const prev = (activeIndex - 1 + flatEntries.length) % flatEntries.length;
        setActiveIndex(prev);
        scrollEntryIntoView(prev);
      } else if (e.key === "Enter") {
        const entry = flatEntries[activeIndex] ?? flatEntries[0];
        if (entry) {
          e.preventDefault();
          entry.onSelect();
        }
      }
    },
    [open, openSearch, closeSearch, flatEntries, activeIndex],
  );

  const value: GlobalSearchContextValue = {
    open,
    setOpen,
    openSearch,
    closeSearch,
    query,
    setQuery,
    category,
    setCategory,
    activeIndex,
    setActiveIndex,
    searchingHw,
    hwHits,
    filteredStudents,
    filteredEnquiries,
    filteredFollowUps,
    filteredEvents,
    filteredNotices,
    filteredReports,
    filteredNavItems,
    isStudentPortal,
    canSearchStudents,
    canSearchAdmissions,
    portalMode,
    flatEntries,
    openHomeworkHit,
    openStudentHit,
    openEnquiryHit,
    openCalendarHit,
    go,
    noticeTargetRoute,
    handleInputKeyDown,
    inputRef,
    headerSearchRef,
    panelCardRef,
  };

  return <GlobalSearchContext.Provider value={value}>{children}</GlobalSearchContext.Provider>;
}

function useGlobalSearch() {
  return useContext(GlobalSearchContext);
}

/** Integrated header search input staying in its exact TopBar position across all portals. */
export function SearchTrigger({ onClick }: { onClick?: () => void }) {
  const isMac = useIsMac();
  const ctx = useGlobalSearch();

  if (!ctx) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="glass flex h-10 min-w-0 flex-1 max-w-xl lg:max-w-3xl items-center gap-3 rounded-full px-4 text-sm text-[color:var(--ink-soft)] transition hover:text-[color:var(--ink)] sm:min-w-[200px]"
      >
        <Search className="h-4 w-4 shrink-0" />
        <span className="truncate">Search homework, notices, events…</span>
        <kbd className="mono ml-auto hidden shrink-0 items-center rounded-md border border-line bg-paper-2 px-2 py-0.5 text-[11px] sm:inline-flex">
          {isMac ? "⌘K" : "Ctrl+K"}
        </kbd>
      </button>
    );
  }

  const {
    open,
    openSearch,
    closeSearch,
    query,
    setQuery,
    handleInputKeyDown,
    inputRef,
    headerSearchRef,
    isStudentPortal,
  } = ctx;

  const placeholderText = isStudentPortal
    ? "Search homework, notices, events, reports…"
    : "Search students, enquiries, events, homework…";

  return (
    <div
      ref={headerSearchRef}
      role="search"
      onClick={() => openSearch()}
      className={cn(
        "glass flex h-10 min-w-0 flex-1 max-w-xl lg:max-w-3xl cursor-text items-center gap-2.5 rounded-full px-4 text-sm transition sm:min-w-[200px]",
        open
          ? "border-[color:var(--signal)]/50 bg-paper text-foreground ring-2 ring-[color:var(--signal)]/15"
          : "text-[color:var(--ink-soft)] hover:text-[color:var(--ink)]",
      )}
    >
      <Search
        className={cn(
          "h-4 w-4 shrink-0 transition-colors",
          open ? "text-[color:var(--signal)]" : "text-[color:var(--ink-soft)]",
        )}
      />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onFocus={() => openSearch()}
        onChange={(e) => {
          if (!open) openSearch();
          setQuery(e.target.value);
        }}
        onKeyDown={handleInputKeyDown}
        aria-label="Global search"
        aria-expanded={open}
        aria-controls="erp-global-search-panel"
        placeholder={placeholderText}
        className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-[color:var(--ink-soft)] [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setQuery("");
            inputRef.current?.focus();
          }}
          aria-label="Clear search query"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[color:var(--ink-soft)] transition hover:bg-paper-2 hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {open ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            closeSearch();
          }}
          aria-label="Close global search"
          className="mono hidden shrink-0 items-center rounded-md border border-line bg-paper-2 px-2 py-0.5 text-[11px] text-[color:var(--ink-soft)] transition hover:text-foreground sm:inline-flex"
        >
          Esc
        </button>
      ) : (
        <kbd className="mono ml-auto hidden shrink-0 items-center rounded-md border border-line bg-paper-2 px-2 py-0.5 text-[11px] sm:inline-flex">
          {isMac ? "⌘K" : "Ctrl+K"}
        </kbd>
      )}
    </div>
  );
}

/** Large integrated workspace search results panel directly below TopBar inside main content area. */
export function GlobalSearchPanel() {
  const ctx = useGlobalSearch();
  if (!ctx || !ctx.open) return null;

  const {
    closeSearch,
    query,
    setQuery,
    category,
    setCategory,
    activeIndex,
    setActiveIndex,
    searchingHw,
    hwHits,
    filteredStudents,
    filteredEnquiries,
    filteredFollowUps,
    filteredEvents,
    filteredNotices,
    filteredReports,
    filteredNavItems,
    isStudentPortal,
    canSearchStudents,
    canSearchAdmissions,
    portalMode,
    flatEntries,
    openHomeworkHit,
    openStudentHit,
    openEnquiryHit,
    openCalendarHit,
    go,
    noticeTargetRoute,
    panelCardRef,
    inputRef,
  } = ctx;

  const trimmedQuery = query.trim();
  const totalCount =
    filteredStudents.length +
    filteredEnquiries.length +
    filteredFollowUps.length +
    filteredEvents.length +
    hwHits.length +
    filteredNotices.length +
    filteredReports.length +
    filteredNavItems.length;

  const showStudents =
    canSearchStudents &&
    (category === "all" || category === "students") &&
    filteredStudents.length > 0;
  const showEnquiries =
    canSearchAdmissions &&
    (category === "all" || category === "enquiries") &&
    filteredEnquiries.length > 0;
  const showFollowUps =
    canSearchAdmissions &&
    (category === "all" || category === "followups") &&
    filteredFollowUps.length > 0;
  const showEvents = (category === "all" || category === "events") && filteredEvents.length > 0;
  const showHomework = (category === "all" || category === "homework") && hwHits.length > 0;
  const showNotices = (category === "all" || category === "notices") && filteredNotices.length > 0;
  const showReports = (category === "all" || category === "reports") && filteredReports.length > 0;
  const showPages = (category === "all" || category === "pages") && filteredNavItems.length > 0;

  const indexById = new Map<string, number>();
  flatEntries.forEach((entry, idx) => indexById.set(entry.id, idx));

  const tabs: { id: SearchCategory; label: string; count: number; show: boolean }[] = [
    { id: "all", label: "All", count: totalCount, show: true },
    {
      id: "students",
      label: "Students",
      count: filteredStudents.length,
      show: canSearchStudents && (filteredStudents.length > 0 || category === "students"),
    },
    {
      id: "enquiries",
      label: "Enquiries",
      count: filteredEnquiries.length,
      show: canSearchAdmissions && (filteredEnquiries.length > 0 || category === "enquiries"),
    },
    {
      id: "followups",
      label: "Follow-ups",
      count: filteredFollowUps.length,
      show: canSearchAdmissions && (filteredFollowUps.length > 0 || category === "followups"),
    },
    {
      id: "events",
      label: "Events",
      count: filteredEvents.length,
      show: filteredEvents.length > 0 || category === "events",
    },
    {
      id: "homework",
      label: "Homework",
      count: hwHits.length,
      show: hwHits.length > 0 || category === "homework",
    },
    {
      id: "notices",
      label: "Notices",
      count: filteredNotices.length,
      show: filteredNotices.length > 0 || category === "notices",
    },
    {
      id: "reports",
      label: "Report Cards",
      count: filteredReports.length,
      show: isStudentPortal && (filteredReports.length > 0 || category === "reports"),
    },
    {
      id: "pages",
      label: "Pages",
      count: filteredNavItems.length,
      show: filteredNavItems.length > 0 || category === "pages",
    },
  ];

  const hasVisibleResults =
    showStudents ||
    showEnquiries ||
    showFollowUps ||
    showEvents ||
    showHomework ||
    showNotices ||
    showReports ||
    showPages;

  return (
    <div className="pointer-events-none absolute inset-0 z-20" aria-hidden={false}>
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) closeSearch();
        }}
        className="pointer-events-auto sticky top-16 flex h-[calc(100dvh-4rem)] w-full flex-col bg-canvas px-3 pt-3 pb-24 sm:px-6 sm:pt-5 lg:px-8 lg:pb-6"
      >
        <section
          id="erp-global-search-panel"
          ref={panelCardRef}
          role="region"
          aria-label="Global search results"
          className="mx-auto flex min-h-0 w-full max-w-[1320px] flex-1 flex-col overflow-hidden rounded-[18px] border border-line bg-paper shadow-sm"
        >
          <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h2 className="text-sm font-semibold text-foreground sm:text-base">
                  {trimmedQuery
                    ? `Search results for “${trimmedQuery}”`
                    : "Quick Search & Suggestions"}
                </h2>
                <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                  {searchingHw
                    ? "Searching records…"
                    : `${totalCount} result${totalCount === 1 ? "" : "s"}`}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
              <div
                role="tablist"
                aria-label="Filter search categories"
                className="flex flex-wrap items-center gap-1 rounded-[10px] border border-line bg-paper-2/60 p-1"
              >
                {tabs
                  .filter((t) => t.show)
                  .map((t) => {
                    const active = category === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setCategory(t.id)}
                        className={cn(
                          "rounded-[7px] px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
                          active
                            ? "bg-paper text-foreground shadow-2xs"
                            : "text-[color:var(--ink-soft)] hover:text-foreground",
                        )}
                      >
                        {t.label}
                        <span className="ml-1.5 tabular-nums opacity-70">{t.count}</span>
                      </button>
                    );
                  })}
              </div>

              <button
                type="button"
                onClick={closeSearch}
                aria-label="Close search panel"
                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-line bg-paper px-3 text-xs font-medium text-[color:var(--ink-soft)] transition hover:bg-paper-2 hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close</span>
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {!hasVisibleResults ? (
              <div className="flex min-h-[260px] flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-paper-2/25 px-6 py-12 text-center">
                <Search className="mb-3 h-7 w-7 text-[color:var(--ink-soft)]" />
                <p className="text-sm font-semibold text-foreground">
                  {trimmedQuery
                    ? `No matches found for “${trimmedQuery}”`
                    : "No records available in this category"}
                </p>
                <p className="mt-1 max-w-md text-xs text-[color:var(--ink-soft)]">
                  Try searching by student name, admission #, enquiry #, event title, subject, or
                  module name.
                </p>
                {(trimmedQuery || category !== "all") && (
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    {trimmedQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery("");
                          inputRef.current?.focus();
                        }}
                        className="rounded-[10px] border border-line bg-paper px-3.5 py-1.5 text-xs font-medium text-foreground transition hover:bg-paper-2"
                      >
                        Clear query
                      </button>
                    )}
                    {category !== "all" && (
                      <button
                        type="button"
                        onClick={() => setCategory("all")}
                        className="rounded-[10px] border border-line bg-paper px-3.5 py-1.5 text-xs font-medium text-foreground transition hover:bg-paper-2"
                      >
                        Show all categories
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-7">
                {showStudents && (
                  <section aria-labelledby="search-cat-students">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-students"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Students
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {filteredStudents.length} student{filteredStudents.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-paper">
                      {filteredStudents.map((hit) => {
                        const entryIdx = indexById.get(`student-${hit.student.id}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        return (
                          <button
                            key={hit.student.id}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => openStudentHit(hit)}
                            className={cn(
                              "flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors",
                              isActive ? "bg-paper-2" : "hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Users className="h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {hit.student.full_name}
                                </div>
                                <div className="mono text-xs text-[color:var(--ink-soft)]">
                                  {hit.classLabel} · Roll #{hit.student.roll_no} ·{" "}
                                  {hit.student.admission_no}
                                </div>
                              </div>
                            </div>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[color:var(--ink-soft)] opacity-60" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showEnquiries && (
                  <section aria-labelledby="search-cat-enquiries">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-enquiries"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Admissions Enquiries
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {filteredEnquiries.length} record{filteredEnquiries.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-paper">
                      {filteredEnquiries.map((e) => {
                        const entryIdx = indexById.get(`enq-${e.id}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        return (
                          <button
                            key={e.id}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => openEnquiryHit()}
                            className={cn(
                              "flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors",
                              isActive ? "bg-paper-2" : "hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <HelpCircle className="h-4 w-4 shrink-0 text-[color:var(--ember)]" />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-foreground">
                                  <span>{e.student_name}</span>
                                  <span className="mono text-xs text-[color:var(--signal)]">
                                    {e.enquiry_no}
                                  </span>
                                </div>
                                <div className="text-xs text-[color:var(--ink-soft)]">
                                  {e.applying_grade} · Parent: {e.parent_name} · {e.status}
                                </div>
                              </div>
                            </div>
                            <span className="mono shrink-0 text-xs text-[color:var(--ink-soft)]">
                              {e.enquiry_date}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showFollowUps && (
                  <section aria-labelledby="search-cat-followups">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-followups"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Follow-ups Queue
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {filteredFollowUps.length} item{filteredFollowUps.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-paper">
                      {filteredFollowUps.map((f) => {
                        const entryIdx = indexById.get(`fup-${f.id}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => openEnquiryHit()}
                            className={cn(
                              "flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors",
                              isActive ? "bg-paper-2" : "hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <PhoneCall className="h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {f.enquiry?.student_name ?? "Prospect"} · {f.mode}
                                </div>
                                <div className="line-clamp-1 text-xs text-[color:var(--ink-soft)]">
                                  {f.summary}
                                </div>
                              </div>
                            </div>
                            <span className="mono shrink-0 text-xs text-[color:var(--ink-soft)]">
                              {f.effectiveDueDate ?? f.followup_date}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showEvents && (
                  <section aria-labelledby="search-cat-events">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-events"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Calendar Events & Holidays
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {filteredEvents.length} event{filteredEvents.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-paper">
                      {filteredEvents.map((ev) => {
                        const entryIdx = indexById.get(`ev-${ev.id}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => openCalendarHit()}
                            className={cn(
                              "flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors",
                              isActive ? "bg-paper-2" : "hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <CalendarDays className="h-4 w-4 shrink-0 text-[color:var(--violet)]" />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {ev.title}
                                </div>
                                <div className="text-xs text-[color:var(--ink-soft)]">
                                  {ev.event_type} · {ev.audience}
                                  {ev.location ? ` · ${ev.location}` : ""}
                                </div>
                              </div>
                            </div>
                            <span className="mono shrink-0 text-xs text-[color:var(--ink-soft)]">
                              {formatShortDate(ev.start_date)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showHomework && (
                  <section aria-labelledby="search-cat-homework">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-homework"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Homework
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {hwHits.length} item{hwHits.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-paper">
                      {hwHits.map((hit) => {
                        const entryIdx = indexById.get(`hw-${hit.homework.id}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        const title =
                          hit.homework.topic || hit.homework.chapter || hit.homework.subject;
                        const attCount = hit.homework.attachments?.length ?? 0;
                        const descriptionPreview = hit.homework.description?.trim();

                        return (
                          <button
                            key={hit.homework.id}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => openHomeworkHit(hit)}
                            className={cn(
                              "flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-4",
                              isActive ? "bg-paper-2" : "hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                              <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                                  <span className="font-semibold text-[color:var(--signal)]">
                                    {hit.homework.subject}
                                  </span>
                                  {portalMode !== "student" && (
                                    <>
                                      <span
                                        aria-hidden="true"
                                        className="text-[color:var(--ink-soft)]"
                                      >
                                        ·
                                      </span>
                                      <span className="text-xs text-[color:var(--ink-soft)]">
                                        {hit.classLabel}
                                      </span>
                                    </>
                                  )}
                                  <span aria-hidden="true" className="text-[color:var(--ink-soft)]">
                                    ·
                                  </span>
                                  <span className="font-medium text-foreground">{title}</span>
                                </div>

                                {(descriptionPreview ||
                                  hit.matchedAttachmentName ||
                                  hit.matchedContentSnippet ||
                                  attCount > 0) && (
                                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[color:var(--ink-soft)]">
                                    {hit.matchedAttachmentName ? (
                                      <span className="inline-flex items-center gap-1 font-medium text-foreground">
                                        <Paperclip className="h-3 w-3 text-[color:var(--signal)]" />
                                        {hit.matchedAttachmentName}
                                      </span>
                                    ) : attCount > 0 ? (
                                      <span className="inline-flex items-center gap-1">
                                        <Paperclip className="h-3 w-3" />
                                        {attCount} attachment{attCount === 1 ? "" : "s"}
                                      </span>
                                    ) : null}
                                    {hit.matchedContentSnippet ? (
                                      <span className="truncate italic">
                                        “{hit.matchedContentSnippet}”
                                      </span>
                                    ) : descriptionPreview ? (
                                      <span className="line-clamp-1">{descriptionPreview}</span>
                                    ) : null}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-3 pl-7 text-xs tabular-nums text-[color:var(--ink-soft)] sm:pl-0">
                              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                <Calendar className="h-3.5 w-3.5" />
                                {hit.assignedDateFormatted}
                              </span>
                              <ArrowRight className="hidden h-3.5 w-3.5 opacity-60 sm:block" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showNotices && (
                  <section aria-labelledby="search-cat-notices">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-notices"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Notices
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {filteredNotices.length} item{filteredNotices.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line bg-paper">
                      {filteredNotices.map((n) => {
                        const entryIdx = indexById.get(`notice-${n.id}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        const dateStr = formatShortDate(n.published_at || n.created_at);

                        return (
                          <button
                            key={n.id}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => go(noticeTargetRoute)}
                            className={cn(
                              "flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-4",
                              isActive ? "bg-paper-2" : "hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--ink-soft)]" />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {n.title}
                                </div>
                                {(n.body || n.author_name) && (
                                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[color:var(--ink-soft)]">
                                    {n.author_name && <span>{n.author_name}</span>}
                                    {n.author_name && n.body && <span aria-hidden="true">·</span>}
                                    {n.body && <span className="line-clamp-1">{n.body}</span>}
                                  </div>
                                )}
                              </div>
                            </div>

                            {dateStr && (
                              <span className="shrink-0 pl-7 text-xs tabular-nums text-[color:var(--ink-soft)] sm:pl-0">
                                {dateStr}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showReports && (
                  <section aria-labelledby="search-cat-reports">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-reports"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Report Cards
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {filteredReports.length} item{filteredReports.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredReports.map((r) => {
                        const entryIdx = indexById.get(`report-${r.id}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        const pubDate = formatShortDate(r.published_on);

                        return (
                          <button
                            key={r.id}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => go("/report-cards")}
                            className={cn(
                              "flex items-center justify-between gap-3 rounded-[12px] border border-line px-4 py-3 text-left transition-colors",
                              isActive ? "bg-paper-2" : "bg-paper hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <Award className="h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-medium text-foreground">
                                  {r.term} · {ACADEMIC_YEAR}
                                </div>
                                <div className="mt-0.5 flex items-center gap-2 text-xs tabular-nums text-[color:var(--ink-soft)]">
                                  {r.overall_grade && <span>Grade {r.overall_grade}</span>}
                                  {r.overall_grade && r.percentage != null && (
                                    <span aria-hidden="true">·</span>
                                  )}
                                  {r.percentage != null && <span>{r.percentage}%</span>}
                                </div>
                              </div>
                            </div>
                            {pubDate && (
                              <span className="shrink-0 text-xs tabular-nums text-[color:var(--ink-soft)]">
                                {pubDate}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

                {showPages && (
                  <section aria-labelledby="search-cat-pages">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2">
                      <h3
                        id="search-cat-pages"
                        className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]"
                      >
                        Pages
                      </h3>
                      <span className="text-xs tabular-nums text-[color:var(--ink-soft)]">
                        {filteredNavItems.length} module{filteredNavItems.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
                      {filteredNavItems.map((item) => {
                        const entryIdx = indexById.get(`page-${item.to}`) ?? -1;
                        const isActive = entryIdx === activeIndex;
                        const Icon = item.icon;

                        return (
                          <button
                            key={item.to}
                            type="button"
                            data-search-index={entryIdx}
                            onMouseEnter={() => {
                              if (entryIdx >= 0) setActiveIndex(entryIdx);
                            }}
                            onClick={() => go(item.to)}
                            className={cn(
                              "flex items-center justify-between gap-3 rounded-[12px] border border-line px-3.5 py-2.5 text-left transition-colors",
                              isActive ? "bg-paper-2" : "bg-paper hover:bg-paper-2/60",
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Icon className="h-4 w-4 shrink-0 text-[color:var(--ink-soft)]" />
                              <span className="truncate text-sm font-medium text-foreground">
                                {item.label}
                              </span>
                            </div>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[color:var(--ink-soft)] opacity-60" />
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Backwards-compatible wrapper if rendered standalone outside PortalShell. */
export function CommandPalette({ navItems = studentNav }: { navItems?: NavItem[] }) {
  const ctx = useGlobalSearch();
  if (ctx) return null;
  return (
    <GlobalSearchProvider navItems={navItems}>
      <GlobalSearchPanel />
    </GlobalSearchProvider>
  );
}
