import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronDown } from "lucide-react";
import { HomeworkAttachmentList } from "@/components/portal/homework-attachments";
import { Page, PageHeader } from "@/components/portal/page";
import { EmptyState, ErrorState, LoadingRows, Select } from "@/components/portal/ui-kit";
import {
  ACADEMIC_YEAR,
  getMyIdentity,
  listClassSubjectsForStudent,
  listHomework,
  listHomeworkTargets,
  qk,
  subscribeHomeworkUpdates,
  type HomeworkItem,
} from "@/lib/school-api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_portal/homework")({
  validateSearch: (search: Record<string, unknown>): { homeworkId?: string } => ({
    homeworkId:
      typeof search.homeworkId === "string" && search.homeworkId ? search.homeworkId : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Homework — Chrysalis Connect" },
      {
        name: "description",
        content:
          "Class homework assignments by subject and date with instructions, due dates and attachments.",
      },
      { property: "og:title", content: "Homework — Chrysalis Connect" },
      {
        property: "og:description",
        content: "Class homework assignments, due dates and attachments.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HomeworkPage,
});

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseIsoParts(iso: string | null | undefined): {
  month: string;
  day: string;
  formatted: string;
} {
  if (!iso) return { month: "—", day: "—", formatted: "—" };
  const datePart = iso.slice(0, 10);
  const dt = new Date(`${datePart}T12:00:00`);
  if (Number.isNaN(dt.getTime())) {
    return { month: "—", day: "—", formatted: iso };
  }
  const month = dt.toLocaleDateString("en-US", { month: "short" }).toUpperCase();
  const day = String(dt.getDate()).padStart(2, "0");
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  return { month, day, formatted: `${day}/${mm}/${yyyy}` };
}

function HomeworkPage() {
  const qc = useQueryClient();
  const { homeworkId } = Route.useSearch();
  const todayIso = getTodayIso();
  const [subject, setSubject] = useState("all");
  const [highlightedId, setHighlightedId] = useState<string | null>(homeworkId ?? null);

  const meQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const student = meQ.data?.student ?? null;

  useEffect(() => {
    return subscribeHomeworkUpdates(() => {
      void qc.invalidateQueries({ queryKey: qk.homework });
      void qc.invalidateQueries({ queryKey: ["school", "homework-targets"] });
      void qc.invalidateQueries({ queryKey: ["school", "class-subjects"] });
    });
  }, [qc]);

  const hwQ = useQuery({
    queryKey: [...qk.homework, student?.class_id ?? "none"],
    queryFn: () => listHomework(student?.class_id),
    enabled: !!student,
  });

  const subjectsQ = useQuery({
    queryKey: ["school", "class-subjects", student?.class_id ?? "none"],
    queryFn: () => listClassSubjectsForStudent(student?.class_id),
    enabled: !!student,
  });

  const targetsQ = useQuery({
    queryKey: ["school", "homework-targets", (hwQ.data ?? []).map((h) => h.id).join(",")],
    queryFn: () => listHomeworkTargets((hwQ.data ?? []).map((h) => h.id)),
    enabled: !!hwQ.data?.length,
  });

  /** Deduplicated academic-year assignments visible to this student (excludes drafts & unreleased scheduled items). */
  const mine = useMemo(() => {
    const targeted = new Set(
      (targetsQ.data ?? []).filter((t) => t.student_id === student?.id).map((t) => t.homework_id),
    );
    const seenIds = new Set<string>();
    const result: HomeworkItem[] = [];
    for (const h of hwQ.data ?? []) {
      if (seenIds.has(h.id)) continue;
      if (h.status === "draft") continue;
      if (h.status === "scheduled" && h.scheduled_for && h.scheduled_for > todayIso) continue;
      if (!h.assign_all && !targeted.has(h.id)) continue;
      seenIds.add(h.id);
      result.push(h);
    }
    return result;
  }, [hwQ.data, targetsQ.data, student?.id, todayIso]);

  const allSubjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of subjectsQ.data ?? []) {
      map.set(s.toLowerCase(), s);
    }
    for (const h of mine) {
      if (h.subject?.trim() && !map.has(h.subject.trim().toLowerCase())) {
        map.set(h.subject.trim().toLowerCase(), h.subject.trim());
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [subjectsQ.data, mine]);

  const filtered = useMemo(
    () => (subject === "all" ? mine : mine.filter((h) => h.subject === subject)),
    [mine, subject],
  );

  /** Group multiple subjects assigned on the same date into a single date section. */
  const dateGroups = useMemo(() => {
    const groups = new Map<string, HomeworkItem[]>();
    for (const h of filtered) {
      const dateKey = (h.assigned_date || h.created_at || todayIso).slice(0, 10);
      const list = groups.get(dateKey) ?? [];
      list.push(h);
      groups.set(dateKey, list);
    }
    return Array.from(groups.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(
        ([dateKey, items]) =>
          [
            dateKey,
            [...items].sort(
              (a, b) =>
                String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")) ||
                a.subject.localeCompare(b.subject),
            ),
          ] as const,
      );
  }, [filtered, todayIso]);

  /** Reset subject filter if needed and scroll directly to a global-search selected assignment. */
  useEffect(() => {
    if (!homeworkId) return;
    const match = mine.find((h) => h.id === homeworkId);
    if (!match) return;
    if (subject !== "all" && match.subject !== subject) {
      setSubject("all");
      return;
    }
    setHighlightedId(homeworkId);
    const scrollTimer = window.setTimeout(() => {
      const target = document.querySelector(`[data-homework-id="${homeworkId}"]`);
      if (target instanceof HTMLElement) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);
    const clearTimer = window.setTimeout(() => {
      setHighlightedId((prev) => (prev === homeworkId ? null : prev));
    }, 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [homeworkId, mine, subject]);

  const loading = meQ.isLoading || hwQ.isLoading;

  return (
    <Page>
      <PageHeader
        title="Homework"
        subtitle={`Academic Year ${ACADEMIC_YEAR} assignments by subject and date.`}
      />

      {/* Single Subject Dropdown Filter */}
      <div className="mb-5 flex items-center justify-between gap-3">
        <label className="flex w-full max-w-xs items-center gap-3">
          <span className="shrink-0 text-xs font-medium text-[color:var(--ink-soft)]">Subject</span>
          <div className="relative flex-1">
            <Select
              aria-label="Filter by subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            >
              <option value="all">All Subjects</option>
              {allSubjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
          </div>
        </label>
      </div>

      {loading ? (
        <LoadingRows rows={4} height={148} />
      ) : hwQ.isError ? (
        <ErrorState message={(hwQ.error as Error)?.message} onRetry={() => void hwQ.refetch()} />
      ) : dateGroups.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No homework found"
          description={
            subject === "all"
              ? "No homework has been published for your class yet."
              : `No homework assigned for ${subject}.`
          }
        />
      ) : (
        <div className="overflow-hidden rounded-[12px] border border-line bg-paper">
          {dateGroups.map(([dateKey, items]) => {
            const assigned = parseIsoParts(dateKey);

            return (
              <section
                key={dateKey}
                data-homework-date={dateKey}
                className="flex border-b border-line last:border-b-0 odd:bg-paper even:bg-paper-2/35"
              >
                {/* Shared left calendar date badge + vertical notebook margin rule */}
                <div className="flex w-14 shrink-0 justify-center border-r-2 border-double border-rose-300/75 pt-5 pb-4 dark:border-rose-500/35 sm:w-16">
                  <div
                    className="sticky top-20 h-fit w-10 overflow-hidden rounded-[4px] border border-line bg-paper shadow-2xs"
                    aria-label={`Assigned ${assigned.formatted}`}
                  >
                    <div className="bg-amber-600/90 px-1 py-0.5 text-center text-[9px] font-bold uppercase tracking-wider text-white">
                      {assigned.month}
                    </div>
                    <div className="py-1 text-center text-sm font-bold leading-none text-foreground">
                      {assigned.day}
                    </div>
                  </div>
                </div>

                {/* Right shared date section stacking all subject entries for this date vertically */}
                <div className="min-w-0 flex-1 px-3 py-4 sm:px-6 sm:py-5">
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-line/70 pb-2">
                    <p className="text-xs font-medium text-foreground">
                      Date: <span className="font-semibold">{assigned.formatted}</span>
                    </p>
                    {items.length > 1 && (
                      <span className="text-[11px] text-[color:var(--ink-soft)]">
                        {items.length} subjects
                      </span>
                    )}
                  </div>

                  <div className="space-y-4">
                    {items.map((h) => {
                      const due = h.due_date ? parseIsoParts(h.due_date).formatted : "No due date";
                      const titleText = h.topic || h.chapter || h.subject;
                      const instructionText = h.description?.trim() || h.topic?.trim() || "—";
                      const isHighlighted = highlightedId === h.id;

                      return (
                        <article
                          key={h.id}
                          data-homework-id={h.id}
                          className={cn(
                            "rounded-[8px] border border-line/80 bg-paper p-3.5 transition-shadow sm:p-4",
                            isHighlighted &&
                              "border-[color:var(--signal)] ring-2 ring-[color:var(--signal)]/30 shadow-sm",
                          )}
                        >
                          <div className="text-xs text-[color:var(--ink-soft)]">
                            <span className="font-medium text-foreground">Subject :</span>{" "}
                            {h.subject}
                          </div>
                          <h2 className="mt-0.5 text-sm font-semibold text-foreground sm:text-[15px]">
                            {titleText}
                          </h2>

                          {/* 3-Column Homework Table */}
                          <div className="mt-3 overflow-hidden rounded-[4px] border border-line bg-paper">
                            <div className="hidden border-b border-line bg-paper-2/55 text-xs font-medium text-foreground sm:grid sm:grid-cols-3">
                              <div className="border-r border-line px-3 py-2">
                                Subject / Subject(s)
                              </div>
                              <div className="border-r border-line px-3 py-2">Instructions</div>
                              <div className="px-3 py-2">To be Submitted on</div>
                            </div>

                            <div className="grid grid-cols-1 text-xs leading-relaxed text-foreground sm:grid-cols-3">
                              <div className="border-b border-line px-3 py-2.5 sm:min-h-[84px] sm:border-r sm:border-b-0">
                                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)] sm:hidden">
                                  Subject / Subject(s)
                                </span>
                                <p className="font-medium">{h.subject}</p>
                                {h.chapter && (
                                  <p className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                                    {h.chapter}
                                  </p>
                                )}
                              </div>

                              <div className="border-b border-line px-3 py-2.5 sm:min-h-[84px] sm:border-r sm:border-b-0">
                                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)] sm:hidden">
                                  Instructions
                                </span>
                                <p className="whitespace-pre-line">{instructionText}</p>
                              </div>

                              <div className="px-3 py-2.5 sm:min-h-[84px]">
                                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)] sm:hidden">
                                  To be Submitted on
                                </span>
                                <p>{due}</p>
                              </div>
                            </div>
                          </div>

                          {h.attachments?.length ? (
                            <HomeworkAttachmentList items={h.attachments} variant="inline" />
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </Page>
  );
}
