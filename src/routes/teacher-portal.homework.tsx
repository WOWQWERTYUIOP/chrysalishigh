import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Calendar,
  CalendarClock,
  ChevronDown,
  FilterX,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { FilePicker } from "@/components/portal/file-picker";
import { HomeworkAttachmentList } from "@/components/portal/homework-attachments";
import {
  EmptyState,
  ErrorState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import {
  ACADEMIC_YEAR,
  deleteHomework,
  getMyIdentity,
  getTeacherHomeworkScope,
  listHomework,
  listHomeworkStatus,
  listHomeworkTargets,
  listStudents,
  qk,
  saveHomework,
  saveHomeworkBatch,
  subscribeHomeworkUpdates,
  type Attachment,
  type HomeworkItem,
} from "@/lib/school-api";

export const Route = createFileRoute("/teacher-portal/homework")({
  validateSearch: (search: Record<string, unknown>): { homeworkId?: string } => ({
    homeworkId:
      typeof search.homeworkId === "string" && search.homeworkId ? search.homeworkId : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Homework — Chrysalis Teacher Portal" },
      {
        name: "description",
        content:
          "Create, draft, schedule, publish and manage class homework with multi-format attachments.",
      },
      { property: "og:title", content: "Homework — Chrysalis Teacher Portal" },
      {
        property: "og:description",
        content: "Assign, schedule and track homework for your classes.",
      },
    ],
  }),
  component: TeacherHomework,
});

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDateLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const dt = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDayHeading(iso: string, todayIso: string): string {
  const dt = new Date(`${iso}T12:00:00`);
  const formatted = Number.isNaN(dt.getTime())
    ? iso
    : dt.toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
  if (iso === todayIso) return `Today — ${formatted}`;
  return formatted;
}

type Draft = {
  id?: string;
  class_id: string;
  subjects: string[];
  chapter: string;
  topic: string;
  description: string;
  assigned_date: string;
  due_date: string;
  scheduled_for: string;
  assign_all: boolean;
  studentIds: string[];
  attachments: Attachment[];
};

function TeacherHomework() {
  const qc = useQueryClient();
  const { homeworkId } = Route.useSearch();
  const { user, roles } = useAuth();
  const todayIso = getTodayIso();

  const [draft, setDraft] = useState<Draft | null>(null);
  const [classFilter, setClassFilter] = useState("all");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(homeworkId ?? null);

  useEffect(() => {
    return subscribeHomeworkUpdates(() => {
      void qc.invalidateQueries({ queryKey: qk.homework });
      void qc.invalidateQueries({ queryKey: ["school", "homework-targets"] });
      void qc.invalidateQueries({ queryKey: qk.homeworkStatus() });
      void qc.invalidateQueries({ queryKey: ["school", "teacher-homework-scope"] });
    });
  }, [qc]);

  const identityQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const scopeQ = useQuery({
    queryKey: ["school", "teacher-homework-scope", user?.id ?? "anon", roles.join(",")],
    queryFn: () => getTeacherHomeworkScope({ userId: user?.id ?? null, roles }),
  });
  const studentsQ = useQuery({ queryKey: qk.students, queryFn: listStudents, staleTime: 300_000 });
  const homeworkQ = useQuery({
    queryKey: qk.homework,
    queryFn: () => listHomework(),
  });
  const ids = (homeworkQ.data ?? []).map((h) => h.id);
  const targetsQ = useQuery({
    queryKey: ["school", "homework-targets", ids.join(",")],
    queryFn: () => listHomeworkTargets(ids),
    enabled: ids.length > 0,
  });
  const statusQ = useQuery({ queryKey: qk.homeworkStatus(), queryFn: () => listHomeworkStatus() });

  const scope = scopeQ.data;
  const authorizedClasses = useMemo(() => scope?.authorizedClasses ?? [], [scope]);
  const classLabelMap = useMemo(
    () => new Map(authorizedClasses.map((c) => [c.id, c.label])),
    [authorizedClasses],
  );
  const authorizedClassIds = useMemo(
    () => new Set(authorizedClasses.map((c) => c.id)),
    [authorizedClasses],
  );

  const actor = useMemo(
    () => (user?.id ? { userId: user.id, roles } : undefined),
    [user?.id, roles],
  );

  function createEmptyDraft(): Draft {
    const firstClass = authorizedClasses[0]?.id ?? "";
    const firstSubjects = firstClass
      ? (scope?.getAuthorizedSubjectsForClass(firstClass) ?? [])
      : [];
    return {
      class_id: firstClass,
      subjects: firstSubjects[0] ? [firstSubjects[0]] : [],
      chapter: "",
      topic: "",
      description: "",
      assigned_date: todayIso,
      due_date: todayIso,
      scheduled_for: "",
      assign_all: true,
      studentIds: [],
      attachments: [],
    };
  }

  const classStudents = useMemo(() => {
    if (!draft?.class_id) return [];
    return (studentsQ.data ?? []).filter(
      (s) => s.class_id === draft.class_id && (!s.status || s.status === "active"),
    );
  }, [studentsQ.data, draft?.class_id]);

  const draftAuthorizedSubjects = useMemo(() => {
    if (!draft?.class_id || !scope) return [];
    return scope.getAuthorizedSubjectsForClass(draft.class_id);
  }, [draft?.class_id, scope]);

  const submissions = useMemo(() => {
    const map = new Map<string, { submitted: number; total: number }>();
    for (const s of statusQ.data ?? []) {
      const entry = map.get(s.homework_id) ?? { submitted: 0, total: 0 };
      entry.total += 1;
      if (s.status === "submitted") entry.submitted += 1;
      map.set(s.homework_id, entry);
    }
    return map;
  }, [statusQ.data]);

  /** Only show homework belonging to classes (and subjects for teachers) this user can manage. */
  const scopedHomework = useMemo(() => {
    if (!scope?.canManage) return [];
    return (homeworkQ.data ?? []).filter((h) => {
      if (!authorizedClassIds.has(h.class_id)) return false;
      if (scope.isBranchAdmin) return true;
      const allowedSubjects = scope.getAuthorizedSubjectsForClass(h.class_id);
      return allowedSubjects.includes(h.subject) || (user?.id && h.author_user_id === user.id);
    });
  }, [homeworkQ.data, scope, authorizedClassIds, user?.id]);

  const availableSubjectFilters = useMemo(() => {
    const set = new Set<string>();
    for (const h of scopedHomework) {
      if (h.subject) set.add(h.subject);
    }
    for (const cls of authorizedClasses) {
      for (const s of scope?.getAuthorizedSubjectsForClass(cls.id) ?? []) {
        set.add(s);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scopedHomework, authorizedClasses, scope]);

  const filteredList = useMemo(() => {
    return scopedHomework.filter((h) => {
      if (classFilter !== "all" && h.class_id !== classFilter) return false;
      if (subjectFilter !== "all" && h.subject !== subjectFilter) return false;
      if (statusFilter !== "all" && h.status !== statusFilter) return false;
      if (dateFilter && h.assigned_date !== dateFilter) return false;
      return true;
    });
  }, [scopedHomework, classFilter, subjectFilter, statusFilter, dateFilter]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, HomeworkItem[]>();
    for (const item of filteredList) {
      const key = item.assigned_date || todayIso;
      const arr = groups.get(key) ?? [];
      arr.push(item);
      groups.set(key, arr);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [filteredList, todayIso]);

  useEffect(() => {
    if (!homeworkId) return;
    const match = scopedHomework.find((h) => h.id === homeworkId);
    if (!match) return;
    const isHidden =
      (classFilter !== "all" && match.class_id !== classFilter) ||
      (subjectFilter !== "all" && match.subject !== subjectFilter) ||
      (statusFilter !== "all" && match.status !== statusFilter) ||
      (dateFilter !== "" && match.assigned_date !== dateFilter);
    if (isHidden) {
      setClassFilter("all");
      setSubjectFilter("all");
      setStatusFilter("all");
      setDateFilter("");
      return;
    }
    setHighlightedId(homeworkId);
    const scrollTimer = window.setTimeout(() => {
      const el = document.querySelector(`[data-homework-id="${homeworkId}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 80);
    const clearTimer = window.setTimeout(() => {
      setHighlightedId((prev) => (prev === homeworkId ? null : prev));
    }, 4500);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [homeworkId, scopedHomework, classFilter, subjectFilter, statusFilter, dateFilter]);

  const saveMutation = useMutation({
    mutationFn: async ({ d, mode }: { d: Draft; mode: "draft" | "publish" }) => {
      if (!d.class_id) throw new Error("Select a class & section.");
      if (d.subjects.length === 0) throw new Error("Select at least one subject.");
      if (!d.topic.trim()) throw new Error("Homework title is required.");
      if (!d.assigned_date) throw new Error("Assignment date is required.");
      if (!d.due_date) throw new Error("Due date is required.");
      if (d.due_date < d.assigned_date) {
        throw new Error("Due date cannot be earlier than the assignment date.");
      }
      if (!d.assign_all && d.studentIds.length === 0) {
        throw new Error("Select at least one student or switch to Whole class.");
      }

      const resolvedStatus: "draft" | "scheduled" | "published" =
        mode === "draft"
          ? "draft"
          : d.scheduled_for && d.scheduled_for > todayIso
            ? "scheduled"
            : "published";

      if (d.id) {
        return saveHomework(
          {
            id: d.id,
            class_id: d.class_id,
            staff_id: identityQ.data?.staff?.id ?? null,
            academic_year: ACADEMIC_YEAR,
            subject: d.subjects[0]!,
            chapter: d.chapter.trim() || null,
            topic: d.topic.trim(),
            description: d.description.trim() || null,
            assigned_date: d.assigned_date,
            due_date: d.due_date,
            scheduled_for: d.scheduled_for || null,
            status: resolvedStatus,
            assign_all: d.assign_all,
            attachments: d.attachments,
            studentIds: d.studentIds,
          },
          actor,
        );
      }

      return saveHomeworkBatch(
        {
          class_id: d.class_id,
          staff_id: identityQ.data?.staff?.id ?? null,
          academic_year: ACADEMIC_YEAR,
          subjects: d.subjects,
          chapter: d.chapter.trim() || null,
          topic: d.topic.trim(),
          description: d.description.trim() || null,
          assigned_date: d.assigned_date,
          due_date: d.due_date,
          scheduled_for: d.scheduled_for || null,
          status: resolvedStatus,
          assign_all: d.assign_all,
          attachments: d.attachments,
          studentIds: d.studentIds,
        },
        actor,
      );
    },
    onSuccess: (_res, vars) => {
      toast.success(
        vars.mode === "draft"
          ? "Saved as draft (hidden from students until published)"
          : vars.d.scheduled_for && vars.d.scheduled_for > todayIso
            ? "Homework scheduled"
            : vars.d.id
              ? "Homework updated"
              : `Homework published for ${vars.d.subjects.length} subject${vars.d.subjects.length > 1 ? "s" : ""}`,
      );
      setDraft(null);
      void qc.invalidateQueries({ queryKey: qk.homework });
      void qc.invalidateQueries({ queryKey: ["school", "homework-targets"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not save homework"),
  });

  const publishDraftMutation = useMutation({
    mutationFn: async (h: HomeworkItem) => {
      const nextStatus = h.scheduled_for && h.scheduled_for > todayIso ? "scheduled" : "published";
      const targets = (targetsQ.data ?? [])
        .filter((t) => t.homework_id === h.id)
        .map((t) => t.student_id);
      return saveHomework(
        {
          id: h.id,
          class_id: h.class_id,
          staff_id: h.staff_id,
          academic_year: h.academic_year ?? ACADEMIC_YEAR,
          subject: h.subject,
          chapter: h.chapter,
          topic: h.topic,
          description: h.description,
          assigned_date: h.assigned_date,
          due_date: h.due_date,
          scheduled_for: h.scheduled_for,
          status: nextStatus,
          assign_all: h.assign_all,
          attachments: h.attachments,
          studentIds: targets,
        },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("Homework published to students");
      void qc.invalidateQueries({ queryKey: qk.homework });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not publish homework"),
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteHomework(id, actor),
    onSuccess: () => {
      toast.success("Homework deleted");
      setConfirmDeleteId(null);
      void qc.invalidateQueries({ queryKey: qk.homework });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not delete homework"),
  });

  function startEdit(h: HomeworkItem) {
    setDraft({
      id: h.id,
      class_id: h.class_id,
      subjects: [h.subject],
      chapter: h.chapter ?? "",
      topic: h.topic ?? "",
      description: h.description ?? "",
      assigned_date: h.assigned_date || todayIso,
      due_date: h.due_date ?? todayIso,
      scheduled_for: h.scheduled_for ?? "",
      assign_all: h.assign_all,
      studentIds: (targetsQ.data ?? [])
        .filter((t) => t.homework_id === h.id)
        .map((t) => t.student_id),
      attachments: h.attachments ?? [],
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleDraftSubject(subj: string) {
    if (!draft) return;
    const exists = draft.subjects.includes(subj);
    setDraft({
      ...draft,
      subjects: exists ? draft.subjects.filter((s) => s !== subj) : [...draft.subjects, subj],
    });
  }

  const hasFilters =
    classFilter !== "all" ||
    subjectFilter !== "all" ||
    statusFilter !== "all" ||
    Boolean(dateFilter);

  if (scopeQ.isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <PortalPageHeader
          eyebrow="Homework"
          title="Assign & manage homework"
          description="Loading authorized classes and subjects…"
        />
        <LoadingRows rows={4} height={96} />
      </div>
    );
  }

  if (scope && !scope.canManage) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <PortalPageHeader
          eyebrow="Homework"
          title="Assign & manage homework"
          description="Role permission check"
        />
        <EmptyState
          icon={ShieldAlert}
          title="Homework management is restricted"
          description="Your current role does not have permission to create or manage class homework."
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <PortalPageHeader
        eyebrow="Homework"
        title="Assign & manage homework"
        description="Create, save as draft, schedule, or publish assignments for your authorized classes with multi-format attachments."
        actions={
          <PrimaryButton
            type="button"
            disabled={authorizedClasses.length === 0}
            onClick={() => setDraft(draft ? null : createEmptyDraft())}
          >
            <Plus className="h-4 w-4" /> {draft ? "Close form" : "New homework"}
          </PrimaryButton>
        }
      />

      {draft && (
        <SectionCard
          className="mb-6"
          title={draft.id ? "Edit homework" : "Create homework"}
          description="Select an authorized class and subject(s), set dates, add instructions, and attach supporting files."
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Class & Section" required>
              <div className="relative">
                <Select
                  aria-label="Class and section"
                  value={draft.class_id}
                  onChange={(e) => {
                    const nextClassId = e.target.value;
                    const nextSubjects = scope?.getAuthorizedSubjectsForClass(nextClassId) ?? [];
                    setDraft({
                      ...draft,
                      class_id: nextClassId,
                      subjects: nextSubjects[0] ? [nextSubjects[0]] : [],
                      studentIds: [],
                    });
                  }}
                >
                  {authorizedClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
              </div>
            </Field>

            {draft.id ? (
              <Field label="Subject" required>
                <div className="relative">
                  <Select
                    aria-label="Subject"
                    value={draft.subjects[0] ?? ""}
                    onChange={(e) => setDraft({ ...draft, subjects: [e.target.value] })}
                  >
                    {Array.from(new Set([...draftAuthorizedSubjects, ...draft.subjects])).map(
                      (s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ),
                    )}
                  </Select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
                </div>
              </Field>
            ) : (
              <Field label="Assign to">
                <div className="relative">
                  <Select
                    aria-label="Audience"
                    value={draft.assign_all ? "all" : "selected"}
                    onChange={(e) => setDraft({ ...draft, assign_all: e.target.value === "all" })}
                  >
                    <option value="all">Whole class ({classStudents.length} students)</option>
                    <option value="selected">Selected students</option>
                  </Select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
                </div>
              </Field>
            )}
          </div>

          {!draft.id && (
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[color:var(--ink-soft)]">
                  Subject(s) <span className="text-destructive">*</span>{" "}
                  <span className="text-[11px] font-normal">
                    ({draft.subjects.length} selected · scoped to your authorized subjects for this
                    class)
                  </span>
                </span>
                {draftAuthorizedSubjects.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        subjects:
                          draft.subjects.length === draftAuthorizedSubjects.length
                            ? []
                            : [...draftAuthorizedSubjects],
                      })
                    }
                    className="text-xs font-medium text-[color:var(--signal)] hover:underline"
                  >
                    {draft.subjects.length === draftAuthorizedSubjects.length
                      ? "Clear all"
                      : "Select all"}
                  </button>
                )}
              </div>

              {draftAuthorizedSubjects.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-line bg-paper-2/50 px-3 py-2.5 text-xs text-[color:var(--ink-soft)]">
                  No subjects are assigned to you for this class.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 rounded-[14px] border border-line bg-paper-2/40 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {draftAuthorizedSubjects.map((s) => {
                    const checked = draft.subjects.includes(s);
                    return (
                      <label
                        key={s}
                        className="flex cursor-pointer items-center gap-2 rounded-[10px] border border-transparent px-2.5 py-1.5 text-sm transition hover:border-line hover:bg-paper"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDraftSubject(s)}
                          className="h-4 w-4 rounded border-line accent-[color:var(--signal)]"
                        />
                        <span className="truncate font-medium text-foreground">{s}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Homework Title" required>
              <TextInput
                value={draft.topic}
                placeholder="e.g. Solving Quadratic Equations by Factorisation"
                onChange={(e) => setDraft({ ...draft, topic: e.target.value })}
              />
            </Field>
            <Field label="Chapter (Optional)">
              <TextInput
                value={draft.chapter}
                placeholder="e.g. Chapter 4 — Quadratic Equations"
                onChange={(e) => setDraft({ ...draft, chapter: e.target.value })}
              />
            </Field>
            <Field label="Assignment Date" required>
              <TextInput
                type="date"
                value={draft.assigned_date}
                onChange={(e) => setDraft({ ...draft, assigned_date: e.target.value })}
              />
            </Field>
            <Field label="Due Date" required>
              <TextInput
                type="date"
                value={draft.due_date}
                onChange={(e) => setDraft({ ...draft, due_date: e.target.value })}
              />
            </Field>
            <Field
              label="Schedule For (Optional)"
              hint="Leave blank to publish immediately for students."
            >
              <TextInput
                type="date"
                value={draft.scheduled_for}
                onChange={(e) => setDraft({ ...draft, scheduled_for: e.target.value })}
              />
            </Field>
            {draft.id && (
              <Field label="Assign to">
                <div className="relative">
                  <Select
                    aria-label="Audience"
                    value={draft.assign_all ? "all" : "selected"}
                    onChange={(e) => setDraft({ ...draft, assign_all: e.target.value === "all" })}
                  >
                    <option value="all">Whole class ({classStudents.length} students)</option>
                    <option value="selected">Selected students</option>
                  </Select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
                </div>
              </Field>
            )}
          </div>

          <div className="mt-4">
            <Field label="Detailed Instructions">
              <TextArea
                value={draft.description}
                placeholder="Provide clear expectations, page numbers, questions to solve, or submission format…"
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>
          </div>

          {!draft.assign_all && (
            <div className="mt-4 rounded-[14px] border border-line bg-paper-2/50 p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-[color:var(--ink-soft)]">
                  Class Roster ({draft.studentIds.length} of {classStudents.length} selected)
                </span>
                {classStudents.length > 0 && (
                  <GhostButton
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        studentIds:
                          draft.studentIds.length === classStudents.length
                            ? []
                            : classStudents.map((s) => s.id),
                      })
                    }
                  >
                    {draft.studentIds.length === classStudents.length ? "Clear all" : "Select all"}
                  </GhostButton>
                )}
              </div>
              {classStudents.length === 0 ? (
                <p className="text-xs text-[color:var(--ink-soft)]">
                  No enrolled students found in this class section.
                </p>
              ) : (
                <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
                  {classStudents.map((s) => {
                    const checked = draft.studentIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2 py-1.5 text-sm hover:bg-paper"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setDraft({
                              ...draft,
                              studentIds: checked
                                ? draft.studentIds.filter((id) => id !== s.id)
                                : [...draft.studentIds, s.id],
                            })
                          }
                          className="h-4 w-4 rounded border-line accent-[color:var(--signal)]"
                        />
                        <span className="truncate">
                          {s.roll_no}. {s.full_name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="mt-4">
            <FilePicker
              folder="homework"
              value={draft.attachments}
              onChange={(attachments) => setDraft({ ...draft, attachments })}
            />
          </div>

          <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-4">
            <PrimaryButton
              type="button"
              loading={saveMutation.isPending}
              onClick={() => saveMutation.mutate({ d: draft, mode: "publish" })}
            >
              <Send className="h-4 w-4" />
              {draft.id
                ? draft.scheduled_for && draft.scheduled_for > todayIso
                  ? "Update Schedule"
                  : "Update & Publish"
                : draft.scheduled_for && draft.scheduled_for > todayIso
                  ? "Schedule Homework"
                  : "Publish Homework"}
            </PrimaryButton>
            <GhostButton
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate({ d: draft, mode: "draft" })}
            >
              Save as Draft
            </GhostButton>
            <GhostButton type="button" onClick={() => setDraft(null)}>
              Cancel
            </GhostButton>
          </div>
        </SectionCard>
      )}

      {/* Filter Toolbar */}
      <div className="mb-6 rounded-[18px] border border-line bg-paper p-4 shadow-xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
              Class & Section
            </span>
            <div className="relative">
              <Select
                aria-label="Filter by class and section"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
              >
                <option value="all">All Authorized Classes</option>
                {authorizedClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
            </div>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
              Subject
            </span>
            <div className="relative">
              <Select
                aria-label="Filter by subject"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
              >
                <option value="all">All Subjects</option>
                {availableSubjectFilters.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
            </div>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
              Status
            </span>
            <div className="relative">
              <Select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Statuses</option>
                <option value="published">Published</option>
                <option value="scheduled">Scheduled</option>
                <option value="draft">Drafts</option>
              </Select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
            </div>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
              Assigned Date
            </span>
            <TextInput
              type="date"
              aria-label="Filter by assigned date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </label>
        </div>

        {hasFilters && (
          <div className="mt-3 flex justify-end border-t border-line pt-3">
            <GhostButton
              type="button"
              onClick={() => {
                setClassFilter("all");
                setSubjectFilter("all");
                setStatusFilter("all");
                setDateFilter("");
              }}
              className="py-1.5 text-xs"
            >
              <FilterX className="h-3.5 w-3.5" />
              Clear filters
            </GhostButton>
          </div>
        )}
      </div>

      {homeworkQ.isLoading ? (
        <LoadingRows rows={4} height={96} />
      ) : homeworkQ.isError ? (
        <ErrorState
          message={(homeworkQ.error as Error)?.message}
          onRetry={() => void homeworkQ.refetch()}
        />
      ) : groupedByDate.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title={hasFilters ? "No homework matches these filters" : "No homework assigned yet"}
          description={
            hasFilters
              ? "Adjust your class, subject, status, or date filters."
              : "Create your first assignment — published work appears immediately in the student portal."
          }
          action={
            authorizedClasses.length > 0 ? (
              <PrimaryButton type="button" onClick={() => setDraft(createEmptyDraft())}>
                <Plus className="h-4 w-4" /> New homework
              </PrimaryButton>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {groupedByDate.map(([dateIso, items]) => (
            <SectionCard
              key={dateIso}
              title={formatDayHeading(dateIso, todayIso)}
              description={`${items.length} assignment${items.length === 1 ? "" : "s"}`}
              bodyClassName="p-4 sm:p-5"
            >
              <ul className="space-y-3">
                {items.map((h) => {
                  const sub = submissions.get(h.id);
                  const classLabel = classLabelMap.get(h.class_id) ?? "Assigned Class";
                  const isDeleting = confirmDeleteId === h.id;
                  return (
                    <li
                      key={h.id}
                      data-homework-id={h.id}
                      className={`rounded-[16px] border p-4 transition hover:bg-paper-2/70 ${
                        highlightedId === h.id
                          ? "border-[color:var(--signal)] bg-paper ring-2 ring-[color:var(--signal)]/30 shadow-sm"
                          : "border-line bg-paper-2/40"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md border border-line bg-paper px-2 py-0.5 text-[11px] font-semibold text-foreground">
                              {classLabel}
                            </span>
                            <span className="mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--signal)]">
                              {h.subject}
                            </span>
                            <StatusPill status={h.status} />
                            {!h.assign_all && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[color:var(--ink-soft)]">
                                <Users className="h-3 w-3" /> Selected students
                              </span>
                            )}
                          </div>

                          <p className="mt-1.5 text-sm font-semibold tracking-tight text-foreground">
                            {h.topic || h.chapter || h.subject}
                          </p>
                          {h.chapter && h.topic && h.chapter !== h.topic && (
                            <p className="mt-0.5 text-xs font-medium text-[color:var(--ink-soft)]">
                              {h.chapter}
                            </p>
                          )}
                          {h.description && (
                            <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-[color:var(--ink-soft)]">
                              {h.description}
                            </p>
                          )}

                          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[color:var(--ink-soft)]">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              Assigned {formatDateLabel(h.assigned_date)}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <CalendarClock className="h-3 w-3" />
                              Due {formatDateLabel(h.due_date)}
                            </span>
                            {h.scheduled_for && (
                              <span>Scheduled for {formatDateLabel(h.scheduled_for)}</span>
                            )}
                            {sub && (
                              <span>
                                {sub.submitted}/{sub.total} submitted
                              </span>
                            )}
                          </div>

                          <HomeworkAttachmentList items={h.attachments ?? []} />
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {h.status === "draft" && (
                            <PrimaryButton
                              type="button"
                              className="px-3 py-1.5 text-xs"
                              loading={publishDraftMutation.isPending}
                              onClick={() => publishDraftMutation.mutate(h)}
                            >
                              <Send className="h-3.5 w-3.5" /> Publish
                            </PrimaryButton>
                          )}
                          <GhostButton
                            type="button"
                            aria-label="Edit homework"
                            onClick={() => startEdit(h)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </GhostButton>

                          {isDeleting ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={removeMutation.isPending}
                                onClick={() => removeMutation.mutate(h.id)}
                                className="rounded-[10px] bg-destructive px-2.5 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-60"
                              >
                                Confirm
                              </button>
                              <GhostButton
                                type="button"
                                className="px-2.5 py-1.5 text-xs"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </GhostButton>
                            </div>
                          ) : (
                            <GhostButton
                              type="button"
                              aria-label="Delete homework"
                              className="hover:text-destructive"
                              onClick={() => setConfirmDeleteId(h.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </GhostButton>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </SectionCard>
          ))}
        </div>
      )}
    </div>
  );
}
