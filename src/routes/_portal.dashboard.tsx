import { useEffect, useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  CalendarCheck,
  FileText,
  Megaphone,
  Upload,
  Utensils,
  Wallet,
} from "lucide-react";
import { SoftAurora } from "@/components/portal/aurora";
import { Page, StaggerGrid, StaggerItem } from "@/components/portal/page";
import { BusWidget } from "@/components/portal/bus-widget";
import { CountUp } from "@/components/portal/count-up";
import { useAuth } from "@/hooks/use-auth";
import {
  getMyIdentity,
  listAttendance,
  listHomework,
  listHomeworkStatus,
  listHomeworkTargets,
  listNotices,
  listReportCards,
  noticesForStudent,
  qk,
} from "@/lib/school-api";
import { listCalendarEventsFiltered, listStudentFees, stQk } from "@/lib/staff-teacher-api";
import { cafeteriaQk, listBookletProducts, listMyCafeteriaPurchases } from "@/lib/cafeteria-api";
import { erpRepo } from "@/lib/storage/repository";
import { format } from "date-fns";

export const Route = createFileRoute("/_portal/dashboard")({ component: Dashboard });

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function Dashboard() {
  const { user, profile } = useAuth();
  const qc = useQueryClient();

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st"] });
      void qc.invalidateQueries({ queryKey: ["school"] });
      void qc.invalidateQueries({ queryKey: ["cafeteria"] });
    });
  }, [qc]);

  const meQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const student = meQ.data?.student ?? null;

  const noticesQ = useQuery({ queryKey: qk.notices, queryFn: () => listNotices() });
  const attendanceQ = useQuery({
    queryKey: qk.attendance(student?.id),
    queryFn: () => listAttendance({ studentId: student!.id }),
    enabled: !!student,
  });
  const hwQ = useQuery({
    queryKey: [...qk.homework, student?.class_id],
    queryFn: () => listHomework(student!.class_id),
    enabled: !!student,
  });
  const statusQ = useQuery({
    queryKey: qk.homeworkStatus(student?.id),
    queryFn: () => listHomeworkStatus(student!.id),
    enabled: !!student,
  });
  const targetsQ = useQuery({
    queryKey: ["school", "homework-targets", student?.class_id],
    queryFn: () => listHomeworkTargets((hwQ.data ?? []).map((h) => h.id)),
    enabled: !!student && !!hwQ.data?.length,
  });
  const cardsQ = useQuery({
    queryKey: qk.reportCards(student?.id),
    queryFn: () => listReportCards(student!.id),
    enabled: !!student,
  });
  const feesQ = useQuery({
    queryKey: [...stQk.fees(profile?.campus_id), "student", student?.id],
    queryFn: () => listStudentFees(student!.id, profile?.campus_id ?? undefined),
    enabled: !!student,
  });
  const productsQ = useQuery({
    queryKey: cafeteriaQk.products,
    queryFn: listBookletProducts,
  });
  const purchasesQ = useQuery({
    queryKey: cafeteriaQk.myPurchases(user?.id),
    queryFn: () => listMyCafeteriaPurchases(user?.id),
  });
  const upcomingQ = useQuery({
    queryKey: [...stQk.events(profile?.campus_id), "student-dashboard-upcoming"],
    queryFn: () =>
      listCalendarEventsFiltered({
        userId: user?.id,
        branchId: profile?.campus_id,
        window: "upcoming",
        includeDrafts: false,
      }),
  });

  const db = erpRepo.getDatabase();
  const studentCls = useMemo(
    () => (student ? (db.tables.classes.find((c) => c.id === student.class_id) ?? null) : null),
    [db.tables.classes, student],
  );
  const firstName =
    student?.full_name.split(" ")[0] ?? profile?.full_name?.split(" ")[0] ?? "Student";
  const motto = db.organisation.motto || "Preparing children for the exam called LIFE.";

  const activeNotices = useMemo(
    () => noticesForStudent(noticesQ.data ?? [], student),
    [noticesQ.data, student],
  );
  const latestNotice = activeNotices[0] ?? null;

  const attendancePct = useMemo(() => {
    const days = attendanceQ.data ?? [];
    if (!days.length) return 100;
    const present = days.filter((d) => d.status === "present" || d.status === "late").length;
    return Math.round((present / days.length) * 100);
  }, [attendanceQ.data]);

  const pendingHW = useMemo(() => {
    if (!student) return [];
    const items = hwQ.data ?? [];
    const targets = targetsQ.data ?? [];
    const statusMap = new Map((statusQ.data ?? []).map((s) => [s.homework_id, s.status]));
    const todayIso = new Date().toISOString().slice(0, 10);
    return items.filter((h) => {
      if (h.status === "draft") return false;
      if (h.status === "scheduled" && h.scheduled_for && h.scheduled_for > todayIso) return false;
      const targeted =
        h.assign_all || targets.some((t) => t.homework_id === h.id && t.student_id === student.id);
      if (!targeted) return false;
      return (statusMap.get(h.id) ?? "pending") !== "submitted";
    });
  }, [hwQ.data, targetsQ.data, statusQ.data, student]);

  const feeTotals = useMemo(() => {
    const structures = feesQ.data?.structures ?? [];
    const transactions = feesQ.data?.transactions ?? [];
    const total = structures.reduce((sum, s) => sum + Number(s.amount_inr || 0), 0);
    const paid = transactions
      .filter((t) => t.verification_status !== "rejected")
      .reduce((sum, t) => sum + Number(t.amount_inr || 0), 0);
    const outstanding = Math.max(0, total - paid);
    return { total, paid, outstanding };
  }, [feesQ.data]);

  const latestReport = useMemo(() => {
    const cards = [...(cardsQ.data ?? [])].sort((a, b) =>
      String(b.published_on ?? "").localeCompare(String(a.published_on ?? "")),
    );
    return cards[0] ?? null;
  }, [cardsQ.data]);

  const activeBookletOrders = purchasesQ.data ?? [];
  const activeBookletProducts = productsQ.data ?? [];
  const upcoming = (upcomingQ.data ?? []).slice(0, 3);

  return (
    <Page>
      {/* Aurora hero */}
      <div className="relative overflow-hidden rounded-[28px] border border-line">
        <SoftAurora />
        <div className="relative px-6 py-10 sm:px-10 sm:py-14">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
          >
            <div className="mono inline-flex items-center gap-2 rounded-full border border-line bg-paper/70 px-3 py-1 text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)] backdrop-blur">
              <span>{format(new Date(), "EEEE, d MMMM")}</span>
              {studentCls && (
                <span>
                  ·{" "}
                  {studentCls.grade === "Demo class"
                    ? `Demo class-${studentCls.section}`
                    : `Class ${studentCls.grade}-${studentCls.section}`}
                </span>
              )}
            </div>
            <h1 className="mt-4 max-w-2xl text-[34px] font-semibold leading-tight tracking-tight sm:text-[42px]">
              {greeting()}, {firstName}
            </h1>
            <p className="mt-3 max-w-xl text-[15px] text-[color:var(--ink-soft)]">{motto}</p>
          </motion.div>
        </div>
      </div>

      {/* Bento grid — noticeboard prominent */}
      <StaggerGrid className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-6 lg:gap-5">
        {/* Latest Notice — spans 4 */}
        <StaggerItem className="md:col-span-4">
          <Link to="/noticeboard" className="card-surface card-hover group block h-full p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
                <Megaphone className="h-3.5 w-3.5" /> Latest notice
              </div>
              {latestNotice?.pinned && (
                <span className="mono inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--ember)_15%,transparent)] px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-[color:var(--ember)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--ember)]" /> Pinned
                </span>
              )}
            </div>
            {latestNotice ? (
              <>
                <h2 className="text-xl font-semibold leading-snug tracking-tight">
                  {latestNotice.title}
                </h2>
                <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[color:var(--ink-soft)]">
                  {latestNotice.body || "Open the noticeboard to view full circular details."}
                </p>
                <div className="mt-5 flex items-center justify-between text-xs text-[color:var(--ink-soft)]">
                  <div>
                    <span className="mono">{latestNotice.author_name ?? "School Office"}</span> ·{" "}
                    <span className="mono">
                      {latestNotice.published_at
                        ? format(new Date(latestNotice.published_at), "d MMM")
                        : "Recent"}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[color:var(--signal)] transition group-hover:translate-x-0.5">
                    All {activeNotices.length} notices <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </>
            ) : (
              <div className="py-4 text-sm text-[color:var(--ink-soft)]">
                No active notices for your class right now.
              </div>
            )}
          </Link>
        </StaggerItem>

        {/* Bus widget — 2 */}
        <StaggerItem className="md:col-span-2">
          <BusWidget compact />
        </StaggerItem>

        {/* Attendance ring — 2 */}
        <StaggerItem className="md:col-span-2">
          <Link
            to="/attendance"
            className="card-surface card-hover group flex h-full items-center gap-5 p-6"
          >
            <AttendanceRing value={attendancePct} />
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                Attendance
              </div>
              <div className="mono mt-1 text-[28px] font-semibold leading-none">
                <CountUp to={attendancePct} suffix="%" />
              </div>
              <div className="mt-2 text-xs text-[color:var(--ink-soft)]">
                {attendanceQ.data?.length ?? 0} sessions recorded
              </div>
            </div>
          </Link>
        </StaggerItem>

        {/* Homework due — 2 */}
        <StaggerItem className="md:col-span-2">
          <Link
            to="/homework"
            className="card-surface card-hover group flex h-full flex-col justify-between p-6"
          >
            <div>
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
                <BookOpen className="h-3.5 w-3.5" /> Homework active
              </div>
              <div className="mono mt-3 text-[36px] font-semibold leading-none text-[color:var(--ember)]">
                <CountUp to={pendingHW.length} />
              </div>
            </div>
            <div className="mt-4 truncate text-xs text-[color:var(--ink-soft)]">
              {pendingHW[0] ? (
                <>
                  Next: {pendingHW[0].subject}
                  {pendingHW[0].due_date ? (
                    <>
                      {" "}
                      —{" "}
                      <span className="mono">
                        {format(new Date(pendingHW[0].due_date), "d MMM")}
                      </span>
                    </>
                  ) : null}
                </>
              ) : (
                "All published homework reviewed"
              )}
            </div>
          </Link>
        </StaggerItem>

        {/* Fee status — 2 */}
        <StaggerItem className="md:col-span-2">
          <Link
            to="/fees"
            className="card-surface card-hover group flex h-full flex-col justify-between p-6"
          >
            <div>
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
                <Wallet className="h-3.5 w-3.5" /> Balance / Fees
              </div>
              <div className="mono mt-3 text-[28px] font-semibold leading-none">
                ₹<CountUp to={feeTotals.outstanding} />
              </div>
            </div>
            <div className="mt-4 text-xs text-[color:var(--ink-soft)]">
              Paid <span className="mono">₹{feeTotals.paid.toLocaleString("en-IN")}</span> of{" "}
              <span className="mono">₹{feeTotals.total.toLocaleString("en-IN")}</span>
            </div>
          </Link>
        </StaggerItem>

        {/* Report Card — 3 */}
        <StaggerItem className="md:col-span-3">
          <Link
            to="/academics"
            className="card-surface card-hover flex h-full items-center gap-5 p-6"
          >
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-[14px] bg-[color-mix(in_srgb,var(--violet)_15%,transparent)] text-[color:var(--violet)]">
              <FileText className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                Latest report card
              </div>
              <div className="mt-1 truncate text-base font-semibold">
                {latestReport
                  ? `${latestReport.term}${latestReport.overall_grade ? ` · Grade ${latestReport.overall_grade}` : ""}`
                  : "Report cards & CCE"}
              </div>
              <div className="mono mt-1 text-xs text-[color:var(--ink-soft)]">
                {latestReport?.published_on
                  ? `Released ${format(new Date(latestReport.published_on), "d MMM yyyy")}`
                  : "View marks, curriculum & assessments"}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[color:var(--ink-soft)]" />
          </Link>
        </StaggerItem>

        {/* Cafeteria — 3 */}
        <StaggerItem className="md:col-span-3">
          <Link
            to="/cafeteria"
            className="card-surface card-hover flex h-full items-center gap-5 p-6"
          >
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-[14px] bg-[color-mix(in_srgb,var(--emerald)_15%,transparent)] text-[color:var(--emerald)]">
              <Utensils className="h-6 w-6" strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                Cafeteria & Meal Booklets
              </div>
              <div className="mt-1 truncate text-base font-semibold">
                {activeBookletOrders[0]
                  ? `${activeBookletOrders[0].request_code} · ${activeBookletOrders[0].overall_status}`
                  : `${activeBookletProducts.length} coupon booklet plan(s) available`}
              </div>
              <div className="mono mt-1 text-xs text-[color:var(--ink-soft)]">
                {activeBookletOrders.length > 0
                  ? `${activeBookletOrders.length} booklet order(s) tracked`
                  : "Order Breakfast & Lunch booklets"}
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[color:var(--ink-soft)]" />
          </Link>
        </StaggerItem>

        {/* Upcoming events — 4 */}
        <StaggerItem className="md:col-span-4">
          <div className="card-surface h-full p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
                <CalendarCheck className="h-3.5 w-3.5" /> Upcoming events
              </div>
              <Link to="/calendar" className="text-xs text-[color:var(--signal)]">
                See calendar
              </Link>
            </div>
            {upcoming.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-line bg-paper-2/40 px-4 py-6 text-center text-xs text-[color:var(--ink-soft)]">
                No upcoming school events scheduled.
              </div>
            ) : (
              <ul className="space-y-2">
                {upcoming.map((e) => (
                  <li
                    key={e.id}
                    className="flex items-center gap-4 rounded-[14px] border border-line bg-paper-2 px-4 py-3"
                  >
                    <div className="mono grid h-11 w-14 shrink-0 place-items-center rounded-[10px] bg-paper text-center leading-none">
                      <div>
                        <div className="text-[10px] uppercase text-[color:var(--ink-soft)]">
                          {format(new Date(`${e.start_date}T12:00:00`), "MMM")}
                        </div>
                        <div className="text-lg font-semibold">
                          {format(new Date(`${e.start_date}T12:00:00`), "d")}
                        </div>
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{e.title}</div>
                      <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                        {e.event_type}
                        {e.start_time ? ` · ${e.start_time}` : ""}
                      </div>
                    </div>
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        e.event_type === "Exam"
                          ? "bg-[color:var(--violet)]"
                          : e.event_type === "Holiday" ||
                              e.event_type === "National Holiday" ||
                              e.event_type === "Festival"
                            ? "bg-[color:var(--ember)]"
                            : "bg-[color:var(--signal)]"
                      }`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </StaggerItem>

        {/* Quick links — 2 */}
        <StaggerItem className="md:col-span-2">
          <div className="card-surface h-full p-6">
            <div className="mb-4 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
              Quick links
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { icon: Upload, label: "Homework", to: "/homework" },
                { icon: FileText, label: "Academics", to: "/academics" },
                { icon: Wallet, label: "Fee Ledger", to: "/fees" },
                { icon: CalendarCheck, label: "Calendar", to: "/calendar" },
              ].map((q) => (
                <Link
                  key={q.label}
                  to={q.to}
                  className="flex flex-col items-start gap-2 rounded-[14px] border border-line bg-paper-2 p-3 transition hover:border-[color:var(--signal)] hover:text-[color:var(--signal)]"
                >
                  <q.icon className="h-4 w-4" strokeWidth={1.75} />
                  <div className="text-xs font-medium">{q.label}</div>
                </Link>
              ))}
            </div>
          </div>
        </StaggerItem>
      </StaggerGrid>
    </Page>
  );
}

function AttendanceRing({ value }: { value: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <svg width="70" height="70" viewBox="0 0 70 70" className="shrink-0">
      <circle
        cx="35"
        cy="35"
        r={r}
        strokeWidth="6"
        className="stroke-[color:var(--line)]"
        fill="none"
      />
      <motion.circle
        cx="35"
        cy="35"
        r={r}
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
        className="stroke-[color:var(--emerald)]"
        transform="rotate(-90 35 35)"
        strokeDasharray={c}
        initial={{ strokeDashoffset: c }}
        animate={{ strokeDashoffset: c - (c * value) / 100 }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}
