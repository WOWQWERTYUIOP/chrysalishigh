import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarPlus,
  ChevronDown,
  Coffee,
  Copy,
  Eye,
  Loader2,
  Pencil,
  Plus,
  Save,
  Send,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { getStaffDirectory, listScopedClassesWithStats } from "@/lib/staff-teacher-api";
import {
  ACADEMIC_YEAR,
  DAYS,
  SUBJECTS,
  detectTimetableConflicts,
  getTimetable,
  listTeacherTimetableSchedule,
  publishTimetable,
  qk,
  saveTimetableDraft,
  sortSlots,
  subscribeTimetableUpdates,
  todayDay,
  type Timetable,
  type TimetableSlot,
} from "@/lib/school-api";
import {
  BASE_WEEK_DAYS,
  buildTimetableMatrix,
  columnKeyForSlot,
  type TimetableColumn,
} from "@/lib/timetable-matrix";
import { Field, GhostButton, PrimaryButton, Select, TextInput } from "@/components/portal/ui-kit";
import { TimetableActionsToolbar, TimetableGrid } from "@/components/portal/timetable-grid";
import { TimetableGovernancePanel } from "@/components/portal/modules/timetable-governance-panel";
import { cn } from "@/lib/utils";

const YEARS = [ACADEMIC_YEAR, "2025-26", "2027-28"];

const STANDARD_PERIOD_TEMPLATE: {
  period_no: number;
  start_time: string;
  end_time: string;
  is_break?: boolean;
}[] = [
  { period_no: 1, start_time: "08:10", end_time: "08:50" },
  { period_no: 2, start_time: "08:50", end_time: "09:35" },
  { period_no: 3, start_time: "09:35", end_time: "09:55", is_break: true },
  { period_no: 4, start_time: "09:55", end_time: "10:40" },
  { period_no: 5, start_time: "10:40", end_time: "11:25" },
  { period_no: 6, start_time: "11:25", end_time: "12:10" },
  { period_no: 7, start_time: "12:10", end_time: "12:55" },
  { period_no: 8, start_time: "12:55", end_time: "13:40" },
  { period_no: 9, start_time: "13:40", end_time: "14:25" },
];

function uid() {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function addMinutes(hhmm: string, mins: number) {
  const [h, m] = hhmm.split(":").map((n) => Number(n) || 0);
  const total = (h ?? 0) * 60 + (m ?? 0) + mins;
  const hh = String(Math.floor(total / 60) % 24).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

type CellSelection = {
  day: string;
  col: TimetableColumn;
  subject: string;
  teacher: string;
  room: string;
};

type ColumnSelection = {
  originalKey: string;
  periodNo: number;
  startTime: string;
  endTime: string;
  isBreak: boolean;
  label: string;
};

/**
 * Shared matrix-based timetable view & editor for Teacher and Staff/Admin portals.
 * Keeps the exact schedule layout shown to students while letting educators edit cells,
 * timings, breaks, and publish updates directly to students.
 */
export function TimetableEditor({
  editorName,
  subtitle = "Your class schedule, always the latest published version.",
}: {
  editorName: string;
  subtitle?: string;
}) {
  const { user, roles, profile } = useAuth();
  const qc = useQueryClient();
  const [viewMode, setViewMode] = useState<"class" | "teacher">("class");
  const [selectedTeacher, setSelectedTeacher] = useState<string>(profile?.full_name ?? "");
  const [classId, setClassId] = useState<string>("");
  const [year, setYear] = useState<string>(ACADEMIC_YEAR);
  const [dayFilter, setDayFilter] = useState<string>("all");
  const [includeSaturday, setIncludeSaturday] = useState<boolean>(false);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [dirty, setDirty] = useState(false);
  const [previewPublished, setPreviewPublished] = useState(false);
  const [editCell, setEditCell] = useState<CellSelection | null>(null);
  const [editColumn, setEditColumn] = useState<ColumnSelection | null>(null);
  const [copyFromDay, setCopyFromDay] = useState<string>("Mon");
  const [copyToDay, setCopyToDay] = useState<string>("");

  const classesQ = useQuery({
    queryKey: ["school", "scoped-classes", user?.id ?? "anon", profile?.campus_id ?? "default"],
    queryFn: () =>
      listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
    staleTime: 300_000,
  });
  const staffQ = useQuery({
    queryKey: ["school", "scoped-staff", user?.id ?? "anon", profile?.campus_id ?? "default"],
    queryFn: () => getStaffDirectory(profile?.campus_id, { userId: user?.id, roles }),
    staleTime: 300_000,
  });

  const classes = useMemo(
    () => (classesQ.data ?? []) as { id: string; grade: string; section: string }[],
    [classesQ.data],
  );

  useEffect(() => {
    if (!classId && classes.length) setClassId(classes[0]!.id);
  }, [classes, classId]);

  useEffect(() => {
    return subscribeTimetableUpdates(() => {
      void qc.invalidateQueries({ queryKey: ["school", "timetable"] });
    });
  }, [qc]);

  const ttQ = useQuery({
    queryKey: qk.timetable(classId, year),
    queryFn: () => getTimetable(classId, year),
    enabled: !!classId,
  });

  useEffect(() => {
    const incoming = sortSlots(ttQ.data?.draft_slots ?? []);
    setSlots(incoming);
    setIncludeSaturday(incoming.some((s) => s.day === "Sat"));
    setDirty(false);
    setEditCell(null);
    setEditColumn(null);
  }, [ttQ.data]);

  const tt: Timetable | null = ttQ.data ?? null;
  const activeSlots = previewPublished ? (tt?.published_slots ?? []) : slots;
  const publishedDiffers =
    JSON.stringify(sortSlots(tt?.published_slots ?? [])) !== JSON.stringify(sortSlots(slots));

  const selectedClass = classes.find((c) => c.id === classId);
  const classLabel = selectedClass ? `${selectedClass.grade} – ${selectedClass.section}` : "Class";

  const lastUpdatedTs = previewPublished ? tt?.published_at : tt?.updated_at;
  const lastUpdatedBy = previewPublished ? tt?.published_by_name : tt?.updated_by_name;
  const lastUpdatedText = lastUpdatedTs
    ? `${new Date(lastUpdatedTs).toLocaleString()}${lastUpdatedBy ? ` · ${lastUpdatedBy}` : ""}`
    : "—";
  const generatedDateText = lastUpdatedTs
    ? new Date(lastUpdatedTs).toLocaleDateString()
    : new Date().toLocaleDateString();

  const { columns } = useMemo(
    () => buildTimetableMatrix(slots, { includeSaturday }),
    [slots, includeSaturday],
  );

  const visibleDaysForTemplate = useMemo(
    () => (includeSaturday ? [...DAYS] : [...BASE_WEEK_DAYS]),
    [includeSaturday],
  );

  const saveDraft = useMutation({
    mutationFn: () =>
      saveTimetableDraft({ classId, academicYear: year, slots: sortSlots(slots), editorName }),
    onSuccess: () => {
      toast.success("Draft saved");
      setDirty(false);
      void qc.invalidateQueries({ queryKey: qk.timetable(classId, year) });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const publish = useMutation({
    mutationFn: () =>
      publishTimetable({ classId, academicYear: year, slots: sortSlots(slots), editorName }),
    onSuccess: () => {
      toast.success("Published — students now see this updated timetable");
      setDirty(false);
      setPreviewPublished(false);
      void qc.invalidateQueries({ queryKey: qk.timetable(classId, year) });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function applyStandardTemplate() {
    const generated: TimetableSlot[] = [];
    for (const d of visibleDaysForTemplate) {
      for (const tpl of STANDARD_PERIOD_TEMPLATE) {
        generated.push({
          id: uid(),
          day: d,
          period_no: tpl.period_no,
          start_time: tpl.start_time,
          end_time: tpl.end_time,
          subject: tpl.is_break ? "Break" : "",
          teacher: "",
          room: "",
          ...(tpl.is_break ? { is_break: true } : {}),
        });
      }
    }
    setSlots(generated);
    setDirty(true);
    toast.success("Loaded standard weekly period structure");
  }

  function addColumn(isBreak: boolean) {
    const lastCol = columns[columns.length - 1];
    const nextPeriodNo = (columns.reduce((max, c) => Math.max(max, c.periodNo), 0) || 0) + 1;
    const startTime = lastCol?.endTime ?? "08:10";
    const endTime = addMinutes(startTime, isBreak ? 20 : 45);
    const created: TimetableSlot[] = visibleDaysForTemplate.map((d) => ({
      id: uid(),
      day: d,
      period_no: nextPeriodNo,
      start_time: startTime,
      end_time: endTime,
      subject: isBreak ? "Break" : "",
      teacher: "",
      room: "",
      ...(isBreak ? { is_break: true } : {}),
    }));
    setSlots((prev) => sortSlots([...prev, ...created]));
    setDirty(true);
    setPreviewPublished(false);
    toast.success(isBreak ? "Added Break column" : `Added Period ${nextPeriodNo}`);
  }

  function openCellEditor(dayName: string, col: TimetableColumn, existing?: TimetableSlot) {
    if (previewPublished) return;
    setEditColumn(null);
    setEditCell({
      day: dayName,
      col,
      subject: existing?.subject ?? "",
      teacher: existing?.teacher ?? "",
      room: existing?.room ?? "",
    });
  }

  function saveCellEdit(clearValues = false) {
    if (!editCell) return;
    const { day, col } = editCell;
    const nextSubject = clearValues ? "" : editCell.subject.trim();
    const nextTeacher = clearValues ? "" : editCell.teacher.trim();
    const nextRoom = clearValues ? "" : editCell.room.trim();

    setSlots((prev) => {
      const idx = prev.findIndex((s) => s.day === day && columnKeyForSlot(s) === col.key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx]!,
          subject: nextSubject,
          teacher: nextTeacher,
          room: nextRoom,
        };
        return next;
      }
      const created: TimetableSlot = {
        id: uid(),
        day,
        period_no: col.periodNo,
        start_time: col.startTime,
        end_time: col.endTime,
        subject: nextSubject,
        teacher: nextTeacher,
        room: nextRoom,
        ...(col.isBreak ? { is_break: true } : {}),
      };
      return sortSlots([...prev, created]);
    });
    setDirty(true);
    setEditCell(null);
  }

  function openColumnEditor(col: TimetableColumn) {
    if (previewPublished) return;
    setEditCell(null);
    setEditColumn({
      originalKey: col.key,
      periodNo: col.periodNo,
      startTime: col.startTime,
      endTime: col.endTime,
      isBreak: col.isBreak,
      label: col.label,
    });
  }

  function saveColumnEdit() {
    if (!editColumn) return;
    setSlots((prev) =>
      sortSlots(
        prev.map((s) => {
          if (columnKeyForSlot(s) !== editColumn.originalKey) return s;
          return {
            ...s,
            period_no: Number(editColumn.periodNo) || 1,
            start_time: editColumn.startTime,
            end_time: editColumn.endTime,
            is_break: editColumn.isBreak,
            subject: editColumn.isBreak
              ? editColumn.label.trim() || "Break"
              : s.subject === "Break"
                ? ""
                : s.subject,
          };
        }),
      ),
    );
    setDirty(true);
    setEditColumn(null);
  }

  function deleteColumn() {
    if (!editColumn) return;
    setSlots((prev) => prev.filter((s) => columnKeyForSlot(s) !== editColumn.originalKey));
    setDirty(true);
    setEditColumn(null);
    toast.success("Removed column");
  }

  function copyDaySchedule() {
    if (!copyFromDay || !copyToDay || copyFromDay === copyToDay) return;
    const sourceSlots = slots.filter((s) => s.day === copyFromDay);
    if (sourceSlots.length === 0) {
      toast.error(`No periods found for ${copyFromDay}`);
      return;
    }
    const cloned = sourceSlots.map((s) => ({
      ...s,
      id: uid(),
      day: copyToDay,
    }));
    setSlots((prev) => sortSlots([...prev.filter((s) => s.day !== copyToDay), ...cloned]));
    if (copyToDay === "Sat") setIncludeSaturday(true);
    setDirty(true);
    setCopyToDay("");
    toast.success(`Copied ${copyFromDay} → ${copyToDay}`);
  }

  const teachers = useMemo(
    () => Array.from(new Set((staffQ.data ?? []).map((s) => s.full_name).filter(Boolean))).sort(),
    [staffQ.data],
  );
  const activeTeacher = teachers.includes(selectedTeacher)
    ? selectedTeacher
    : (teachers[0] ?? selectedTeacher);

  const conflicts = useMemo(() => {
    if (!classId || activeSlots.length === 0) return [];
    return detectTimetableConflicts({
      classId,
      academicYear: year,
      slots: activeSlots,
    });
  }, [classId, year, activeSlots]);

  const hardConflicts = useMemo(() => conflicts.filter((c) => c.severity === "error"), [conflicts]);

  const teacherSchedule = useMemo(() => {
    if (viewMode !== "teacher" || !activeTeacher) return [];
    return listTeacherTimetableSchedule({
      teacherName: activeTeacher,
      branchId: profile?.campus_id,
      academicYear: year,
    });
  }, [viewMode, activeTeacher, profile?.campus_id, year]);

  const rooms = useMemo(
    () => Array.from(new Set(slots.map((s) => s.room).filter(Boolean))).sort(),
    [slots],
  );

  return (
    <div className="space-y-5">
      {/* Header matching Student Timetable screenshot with Teacher Save/Publish + Download/Print */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
            Timetable
          </h1>
          <p className="mt-1 text-sm text-[color:var(--ink-soft)]">{subtitle}</p>
        </div>

        <div className="print:hidden flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[10px] border border-line bg-paper-2 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("class")}
              className={cn(
                "rounded-[8px] px-3 py-1.5 font-semibold transition",
                viewMode === "class"
                  ? "bg-paper text-foreground shadow-xs"
                  : "text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              Class Schedule
            </button>
            <button
              type="button"
              onClick={() => setViewMode("teacher")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 font-semibold transition",
                viewMode === "teacher"
                  ? "bg-paper text-foreground shadow-xs"
                  : "text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              <UserCheck className="h-3.5 w-3.5" /> Teacher Schedule
            </button>
          </div>

          {viewMode === "class" && (
            <>
              <GhostButton
                type="button"
                onClick={() => {
                  setPreviewPublished((p) => !p);
                  setEditCell(null);
                  setEditColumn(null);
                }}
              >
                <Eye className="h-4 w-4" />
                {previewPublished ? "Back to Edit Draft" : "View Published"}
              </GhostButton>

              <GhostButton
                type="button"
                onClick={() => saveDraft.mutate()}
                disabled={saveDraft.isPending || !classId || previewPublished}
              >
                {saveDraft.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                Save Draft
              </GhostButton>

              <PrimaryButton
                type="button"
                onClick={() => publish.mutate()}
                disabled={publish.isPending || !classId || hardConflicts.length > 0}
                title={
                  hardConflicts.length > 0
                    ? "Resolve timetable conflicts before publishing"
                    : "Publish schedule to students"
                }
              >
                {publish.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Publish to Students
              </PrimaryButton>

              <TimetableActionsToolbar
                classLabel={classLabel}
                academicYear={year}
                slots={activeSlots}
                dayFilter={dayFilter}
                lastUpdatedText={lastUpdatedText}
                generatedDateText={generatedDateText}
                disabled={ttQ.isLoading}
              />
            </>
          )}
        </div>
      </div>

      {viewMode === "teacher" ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Teacher / Faculty">
              <Select value={activeTeacher} onChange={(e) => setSelectedTeacher(e.target.value)}>
                {teachers.length === 0 ? (
                  <option value="">No staff found</option>
                ) : (
                  teachers.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))
                )}
              </Select>
            </Field>
            <Field label="Academic Year">
              <Select value={year} onChange={(e) => setYear(e.target.value)}>
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Day Filter">
              <Select value={dayFilter} onChange={(e) => setDayFilter(e.target.value)}>
                <option value="all">Whole week</option>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="overflow-x-auto rounded-[16px] border border-line bg-paper">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-line bg-paper-2/70 text-left mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <th className="px-4 py-3">Day</th>
                  <th className="px-4 py-3">Period &amp; Time</th>
                  <th className="px-4 py-3">Class &amp; Section</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Room</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {teacherSchedule.filter((r) => dayFilter === "all" || r.slot.day === dayFilter)
                  .length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-10 text-center text-sm text-[color:var(--ink-soft)]"
                    >
                      No assigned timetable periods found for {activeTeacher || "this teacher"} in{" "}
                      {year}.
                    </td>
                  </tr>
                ) : (
                  teacherSchedule
                    .filter((r) => dayFilter === "all" || r.slot.day === dayFilter)
                    .map((row) => (
                      <tr key={`${row.classId}-${row.slot.id}`} className="hover:bg-paper-2/40">
                        <td className="px-4 py-3 font-semibold">{row.slot.day}</td>
                        <td className="px-4 py-3 mono text-xs">
                          P{row.slot.period_no} · {row.slot.start_time}–{row.slot.end_time}
                        </td>
                        <td className="px-4 py-3 font-medium text-[color:var(--signal)]">
                          {row.classLabel}
                        </td>
                        <td className="px-4 py-3">{row.slot.subject || "—"}</td>
                        <td className="px-4 py-3 text-xs text-[color:var(--ink-soft)]">
                          {row.slot.room || "—"}
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          {/* Filters & Last Updated metadata */}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,210px)_minmax(0,175px)_minmax(0,150px)_1fr] sm:items-end">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
                Class / Section
              </span>
              <div className="relative">
                <Select
                  aria-label="Class and section"
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  disabled={!classes.length}
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.grade} – {c.section}
                    </option>
                  ))}
                </Select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
                Day
              </span>
              <div className="relative">
                <Select
                  aria-label="Filter by day"
                  value={dayFilter}
                  onChange={(e) => setDayFilter(e.target.value)}
                >
                  <option value="all">Whole week</option>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
              </div>
            </label>

            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
                Academic Year
              </span>
              <div className="relative">
                <Select
                  aria-label="Academic year"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                >
                  {YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </Select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
              </div>
            </label>

            <div className="flex flex-col items-start gap-1 sm:items-end sm:pb-1">
              <span
                className={cn(
                  "text-xs font-medium",
                  previewPublished
                    ? "text-[color:var(--signal)]"
                    : dirty || publishedDiffers
                      ? "text-[color:var(--ember)]"
                      : "text-[color:var(--emerald)]",
                )}
              >
                {previewPublished
                  ? "Viewing Published Student Schedule"
                  : dirty
                    ? "Unsaved Draft Changes"
                    : publishedDiffers
                      ? "Draft Ahead of Published"
                      : "Synced with Students"}
              </span>
              <span className="mono text-[11px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                LAST UPDATED: {lastUpdatedText}
              </span>
            </div>
          </div>

          {conflicts.length > 0 && (
            <div
              className={cn(
                "print:hidden rounded-[14px] border px-4 py-3 text-xs",
                hardConflicts.length > 0
                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200",
              )}
            >
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {hardConflicts.length > 0
                  ? `${hardConflicts.length} scheduling conflict(s) detected — resolve before publishing`
                  : `${conflicts.length} scheduling warning(s) detected`}
              </div>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                {conflicts.slice(0, 6).map((c) => (
                  <li key={c.id}>{c.message}</li>
                ))}
                {conflicts.length > 6 && <li>+{conflicts.length - 6} additional conflict(s)</li>}
              </ul>
            </div>
          )}

          {/* Teacher Schedule Structure Controls */}
          {!previewPublished && (
            <div className="print:hidden flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[color:var(--ink-soft)]">
                <Pencil className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                <span>
                  Click any cell to assign subject &amp; teacher, or click a column header to adjust
                  timings.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => addColumn(false)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line bg-paper px-2.5 text-xs font-medium text-foreground transition hover:bg-paper-2"
                >
                  <Plus className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                  Add Period
                </button>
                <button
                  type="button"
                  onClick={() => addColumn(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-line bg-paper px-2.5 text-xs font-medium text-foreground transition hover:bg-paper-2"
                >
                  <Coffee className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
                  Add Break
                </button>
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-line bg-paper px-2.5 text-xs font-medium text-foreground transition hover:bg-paper-2">
                  <input
                    type="checkbox"
                    checked={includeSaturday}
                    onChange={(e) => setIncludeSaturday(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-line accent-[color:var(--signal)]"
                  />
                  Include Sat
                </label>

                {slots.length > 0 && (
                  <div className="flex items-center gap-1.5 border-l border-line pl-2">
                    <select
                      aria-label="Copy from day"
                      value={copyFromDay}
                      onChange={(e) => setCopyFromDay(e.target.value)}
                      className="h-8 rounded-[8px] border border-line bg-paper px-2 text-xs text-foreground outline-none"
                    >
                      {visibleDaysForTemplate.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-[color:var(--ink-soft)]">→</span>
                    <select
                      aria-label="Copy to day"
                      value={copyToDay}
                      onChange={(e) => setCopyToDay(e.target.value)}
                      className="h-8 rounded-[8px] border border-line bg-paper px-2 text-xs text-foreground outline-none"
                    >
                      <option value="">Copy to…</option>
                      {visibleDaysForTemplate
                        .filter((d) => d !== copyFromDay)
                        .map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!copyToDay}
                      onClick={copyDaySchedule}
                      className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-line bg-paper px-2.5 text-xs font-medium text-foreground transition hover:bg-paper-2 disabled:opacity-45"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Inline Cell Editor Panel */}
          {editCell && !previewPublished && (
            <div className="print:hidden rounded-[14px] border border-[color:var(--signal)]/40 bg-paper p-4 shadow-xs">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Edit {editCell.day} · {editCell.col.label} ({editCell.col.startTime} -{" "}
                    {editCell.col.endTime})
                  </h2>
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    Assign subject, teacher, and optional room number for this period.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditCell(null)}
                  aria-label="Close cell editor"
                  className="grid h-8 w-8 place-items-center rounded-full text-[color:var(--ink-soft)] hover:bg-paper-2 hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Subject">
                  <TextInput
                    autoFocus
                    list="tt-subjects"
                    value={editCell.subject}
                    onChange={(e) => setEditCell({ ...editCell, subject: e.target.value })}
                    placeholder="e.g. Mathematics"
                  />
                </Field>
                <Field label="Teacher">
                  <TextInput
                    list="tt-teachers"
                    value={editCell.teacher}
                    onChange={(e) => setEditCell({ ...editCell, teacher: e.target.value })}
                    placeholder="Select or type teacher name"
                  />
                </Field>
                <Field label="Room (Optional)">
                  <TextInput
                    list="tt-rooms"
                    value={editCell.room}
                    onChange={(e) => setEditCell({ ...editCell, room: e.target.value })}
                    placeholder="e.g. R-101"
                  />
                </Field>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                <GhostButton type="button" onClick={() => saveCellEdit(true)}>
                  Clear Slot
                </GhostButton>
                <GhostButton type="button" onClick={() => setEditCell(null)}>
                  Cancel
                </GhostButton>
                <PrimaryButton type="button" onClick={() => saveCellEdit(false)}>
                  Apply Change
                </PrimaryButton>
              </div>
            </div>
          )}

          {/* Inline Column Timing / Break Editor */}
          {editColumn && !previewPublished && (
            <div className="print:hidden rounded-[14px] border border-[color:var(--signal)]/40 bg-paper p-4 shadow-xs">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Edit Column — {editColumn.label}
                  </h2>
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    Adjust period number, start/end times, or mark this column as a Break across all
                    days.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditColumn(null)}
                  aria-label="Close column editor"
                  className="grid h-8 w-8 place-items-center rounded-full text-[color:var(--ink-soft)] hover:bg-paper-2 hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Period No.">
                  <TextInput
                    type="number"
                    min={1}
                    value={editColumn.periodNo}
                    onChange={(e) =>
                      setEditColumn({ ...editColumn, periodNo: Number(e.target.value) || 1 })
                    }
                  />
                </Field>
                <Field label="Start Time">
                  <TextInput
                    type="time"
                    value={editColumn.startTime}
                    onChange={(e) => setEditColumn({ ...editColumn, startTime: e.target.value })}
                  />
                </Field>
                <Field label="End Time">
                  <TextInput
                    type="time"
                    value={editColumn.endTime}
                    onChange={(e) => setEditColumn({ ...editColumn, endTime: e.target.value })}
                  />
                </Field>
                <Field label="Column Type">
                  <label className="flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-paper px-3 text-sm">
                    <input
                      type="checkbox"
                      checked={editColumn.isBreak}
                      onChange={(e) =>
                        setEditColumn({
                          ...editColumn,
                          isBreak: e.target.checked,
                          label: e.target.checked ? "Break" : `Period ${editColumn.periodNo}`,
                        })
                      }
                      className="h-4 w-4 rounded border-line accent-[color:var(--signal)]"
                    />
                    <span>Break Column</span>
                  </label>
                </Field>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={deleteColumn}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-destructive/30 px-3 text-xs font-medium text-destructive transition hover:bg-destructive/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove Column
                </button>

                <div className="flex items-center gap-2">
                  <GhostButton type="button" onClick={() => setEditColumn(null)}>
                    Cancel
                  </GhostButton>
                  <PrimaryButton type="button" onClick={saveColumnEdit}>
                    Update Column
                  </PrimaryButton>
                </div>
              </div>
            </div>
          )}

          {/* Matrix Timetable */}
          {ttQ.isLoading ? (
            <div className="h-72 animate-pulse rounded-[16px] bg-paper-2" />
          ) : activeSlots.length === 0 ? (
            <div className="rounded-[16px] border border-dashed border-line bg-paper p-10 text-center">
              <CalendarPlus className="mx-auto mb-3 h-7 w-7 text-[color:var(--signal)]" />
              <div className="text-sm font-semibold text-foreground">
                {previewPublished
                  ? "No timetable has been published for this class yet"
                  : "No periods configured for this class yet"}
              </div>
              <p className="mx-auto mt-1 max-w-md text-xs text-[color:var(--ink-soft)]">
                {previewPublished
                  ? "Switch back to Edit Draft to configure and publish the class schedule."
                  : "Load the standard 9-period school template (Periods 1–9 + Break) or add periods manually."}
              </p>
              {!previewPublished && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <PrimaryButton type="button" onClick={applyStandardTemplate}>
                    <CalendarPlus className="h-4 w-4" />
                    Load 9-Period Template
                  </PrimaryButton>
                  <GhostButton type="button" onClick={() => addColumn(false)}>
                    <Plus className="h-4 w-4" />
                    Add Single Period
                  </GhostButton>
                </div>
              )}
            </div>
          ) : (
            <TimetableGrid
              slots={activeSlots}
              highlightDay={todayDay()}
              includeSaturday={includeSaturday}
              generatedDateText={generatedDateText}
              editable={!previewPublished}
              selectedCellKey={editCell ? `${editCell.day}__${editCell.col.key}` : null}
              selectedColumnKey={editColumn?.originalKey ?? null}
              onCellClick={openCellEditor}
              onColumnClick={openColumnEditor}
              {...(dayFilter !== "all" ? { day: dayFilter } : {})}
            />
          )}
          <TimetableGovernancePanel
            classId={classId}
            academicYear={year}
            slots={activeSlots}
            teachers={teachers}
          />
        </>
      )}

      <datalist id="tt-subjects">
        {SUBJECTS.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="tt-teachers">
        {teachers.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <datalist id="tt-rooms">
        {rooms.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
    </div>
  );
}
