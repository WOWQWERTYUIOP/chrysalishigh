import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, ChevronDown } from "lucide-react";
import { Page } from "@/components/portal/page";
import { EmptyState, ErrorState, LoadingRows, Select } from "@/components/portal/ui-kit";
import { TimetableActionsToolbar, TimetableGrid } from "@/components/portal/timetable-grid";
import {
  ACADEMIC_YEAR,
  DAYS,
  getMyIdentity,
  getTimetable,
  listClasses,
  qk,
  subscribeTimetableUpdates,
  todayDay,
} from "@/lib/school-api";
import { listTimetableSubstitutions } from "@/lib/stage1-api";

export const Route = createFileRoute("/_portal/timetable")({
  head: () => ({
    meta: [
      { title: "Timetable — Chrysalis Connect" },
      {
        name: "description",
        content:
          "Your latest published class timetable: periods, timings, subjects, teachers and rooms.",
      },
      { property: "og:title", content: "Timetable — Chrysalis Connect" },
      {
        property: "og:description",
        content: "The current published weekly schedule for your class.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StudentTimetable,
});

function StudentTimetable() {
  const qc = useQueryClient();
  const [day, setDay] = useState<string>("all");
  const [classId, setClassId] = useState<string>("");

  const meQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const classesQ = useQuery({ queryKey: qk.classes, queryFn: listClasses, staleTime: 300_000 });

  const myClassId = meQ.data?.student?.class_id ?? "";
  useEffect(() => {
    if (!classId && myClassId) setClassId(myClassId);
  }, [myClassId, classId]);

  useEffect(() => {
    return subscribeTimetableUpdates(() => {
      void qc.invalidateQueries({ queryKey: ["school", "timetable"] });
    });
  }, [qc]);

  const ttQ = useQuery({
    queryKey: qk.timetable(classId, ACADEMIC_YEAR),
    queryFn: () => getTimetable(classId, ACADEMIC_YEAR),
    enabled: !!classId,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  const classes = useMemo(
    () => (classesQ.data ?? []) as { id: string; grade: string; section: string }[],
    [classesQ.data],
  );
  const selectedClass = classes.find((c) => c.id === classId);
  const classLabel = selectedClass ? `${selectedClass.grade} – ${selectedClass.section}` : "Class";

  const slots = useMemo(() => ttQ.data?.published_slots ?? [], [ttQ.data]);
  const publishedAt = ttQ.data?.published_at ?? null;
  const lastUpdatedText = publishedAt
    ? `${new Date(publishedAt).toLocaleString()}${
        ttQ.data?.published_by_name ? ` · ${ttQ.data.published_by_name}` : ""
      }`
    : "—";
  const generatedDateText = publishedAt
    ? new Date(publishedAt).toLocaleDateString()
    : new Date().toLocaleDateString();

  const loading = meQ.isLoading || (!!classId && ttQ.isLoading);

  return (
    <Page>
      {/* Header matching reference layout with Download (PDF/Excel) & Print */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-[28px]">
            Timetable
          </h1>
          <p className="mt-1 text-sm text-[color:var(--ink-soft)]">
            Your class schedule, always the latest published version.
          </p>
        </div>
        <TimetableActionsToolbar
          classLabel={classLabel}
          academicYear={ACADEMIC_YEAR}
          slots={slots}
          dayFilter={day}
          lastUpdatedText={lastUpdatedText}
          generatedDateText={generatedDateText}
          disabled={loading}
        />
      </div>

      {/* Filters & Last Updated metadata */}
      <div className="mb-5 grid gap-3 sm:grid-cols-[minmax(0,220px)_minmax(0,190px)_1fr] sm:items-end">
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
          <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">Day</span>
          <div className="relative">
            <Select aria-label="Filter by day" value={day} onChange={(e) => setDay(e.target.value)}>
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

        <div className="mono text-[11px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)] sm:pb-2 sm:text-right">
          LAST UPDATED: {lastUpdatedText}
        </div>
      </div>

      {classId &&
        (() => {
          const changes = listTimetableSubstitutions({ classId });
          if (changes.length === 0) return null;
          return (
            <div className="mb-4 rounded-[14px] border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
              <div className="mb-1.5 font-semibold text-amber-800 dark:text-amber-200">
                Active Schedule Changes ({changes.length})
              </div>
              <ul className="space-y-1 text-[color:var(--ink-soft)]">
                {changes.slice(0, 5).map((ch) => (
                  <li key={ch.id}>
                    <strong className="text-foreground">
                      {ch.date} P{ch.period_no}
                    </strong>{" "}
                    ({ch.original_subject}) —{" "}
                    {ch.substitution_type === "substitute"
                      ? `Covered by ${ch.substitute_teacher}`
                      : ch.substitution_type === "rescheduled"
                        ? `Rescheduled to ${ch.rescheduled_to_date ?? "TBD"} ${ch.rescheduled_to_time ?? ""}`
                        : "Cancelled"}
                    {ch.reason ? ` · ${ch.reason}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          );
        })()}

      {loading ? (
        <LoadingRows rows={4} height={96} />
      ) : ttQ.isError ? (
        <ErrorState message={(ttQ.error as Error)?.message} onRetry={() => void ttQ.refetch()} />
      ) : !slots.length ? (
        <EmptyState
          icon={CalendarClock}
          title="No published timetable"
          description="Your school hasn't published a timetable for this class yet."
        />
      ) : (
        <TimetableGrid
          slots={slots}
          highlightDay={todayDay()}
          generatedDateText={generatedDateText}
          {...(day !== "all" ? { day } : {})}
        />
      )}
    </Page>
  );
}
