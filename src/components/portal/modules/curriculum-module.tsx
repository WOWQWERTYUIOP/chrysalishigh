import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  ChevronDown,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  AttachmentList,
  EmptyState,
  ErrorState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  ProgressBar,
  SectionCard,
  Select,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import { FilePicker, type ExtendedAttachment } from "@/components/portal/file-picker";
import { useAuth } from "@/hooks/use-auth";
import {
  ACADEMIC_YEAR,
  deletePlanTopic,
  listLessonPlans,
  qk,
  SUBJECTS,
  updatePlanTopic,
  type PlanTopic,
} from "@/lib/school-api";
import { createLessonPlanTopic, listScopedClassesWithStats } from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import { cn } from "@/lib/utils";

type TopicFormState = {
  editingId: string | null;
  subject: string;
  unitName: string;
  chapter: string;
  topic: string;
  learningObjectives: string;
  expectedDate: string;
  remarks: string;
  publishedToStudents: boolean;
  attachments: ExtendedAttachment[];
};

const EMPTY_FORM: TopicFormState = {
  editingId: null,
  subject: SUBJECTS[0],
  unitName: "",
  chapter: "",
  topic: "",
  learningObjectives: "",
  expectedDate: "",
  remarks: "",
  publishedToStudents: true,
  attachments: [],
};

export function CurriculumModule() {
  const { user, roles, profile } = useAuth();
  const qc = useQueryClient();

  const classes = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
    [user?.id, roles, profile?.campus_id],
  );

  const [classId, setClassId] = useState(
    () => (classes.find((c) => c.studentCount > 0) ?? classes[0])?.id ?? "",
  );
  const activeClassId = classes.some((c) => c.id === classId)
    ? classId
    : ((classes.find((c) => c.studentCount > 0) ?? classes[0])?.id ?? "");
  const [academicYear, setAcademicYear] = useState(ACADEMIC_YEAR);
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "completed" | "pending">("all");
  const [search, setSearch] = useState("");
  const [openPlanId, setOpenPlanId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<TopicFormState>(EMPTY_FORM);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: qk.planner });
    });
  }, [qc]);

  const plansQ = useQuery({
    queryKey: [...qk.planner, activeClassId, academicYear],
    enabled: !!activeClassId,
    queryFn: () => listLessonPlans(activeClassId, academicYear),
  });

  const updateMut = useMutation({
    mutationFn: (v: { id: string; patch: Parameters<typeof updatePlanTopic>[1] }) =>
      updatePlanTopic(v.id, v.patch, { userId: user?.id, roles }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.planner }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not update topic"),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deletePlanTopic(id, { userId: user?.id, roles }),
    onSuccess: () => {
      toast.success("Curriculum topic removed");
      void qc.invalidateQueries({ queryKey: qk.planner });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Could not delete topic"),
  });

  const saveTopicMut = useMutation({
    mutationFn: async () => {
      if (!activeClassId) throw new Error("No class selected.");
      if (!form.chapter.trim() || !form.topic.trim()) {
        throw new Error("Chapter and topic are required.");
      }
      if (form.editingId) {
        await updatePlanTopic(
          form.editingId,
          {
            unit_name: form.unitName.trim() || null,
            chapter: form.chapter.trim(),
            topic: form.topic.trim(),
            learning_objectives: form.learningObjectives.trim() || null,
            expected_date: form.expectedDate || null,
            remarks: form.remarks.trim() || null,
            published_to_students: form.publishedToStudents,
            attachments: form.attachments,
          },
          { userId: user?.id, roles },
        );
        return "updated";
      }
      createLessonPlanTopic(
        {
          classId: activeClassId,
          subject: form.subject,
          academicYear: academicYear === "all" ? ACADEMIC_YEAR : academicYear,
          unitName: form.unitName.trim() || null,
          chapter: form.chapter.trim(),
          topic: form.topic.trim(),
          learningObjectives: form.learningObjectives.trim() || null,
          expectedDate: form.expectedDate || null,
          remarks: form.remarks.trim() || null,
          attachments: form.attachments,
          publishedToStudents: form.publishedToStudents,
        },
        { userId: user?.id, roles },
      );
      return "created";
    },
    onSuccess: (mode) => {
      toast.success(mode === "updated" ? "Curriculum topic updated" : "Curriculum topic added");
      setModalOpen(false);
      setForm(EMPTY_FORM);
      void qc.invalidateQueries({ queryKey: qk.planner });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const allPlans = plansQ.data ?? [];
  const availableSubjects = useMemo(
    () => Array.from(new Set(allPlans.map((p) => p.subject))).sort((a, b) => a.localeCompare(b)),
    [allPlans],
  );
  const modalSubjects = useMemo(
    () =>
      Array.from(new Set([...SUBJECTS, ...availableSubjects])).sort((a, b) => a.localeCompare(b)),
    [availableSubjects],
  );
  const isTopicFiltering = Boolean(search.trim()) || statusFilter !== "all";
  const plans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPlans
      .filter((p) => (subjectFilter === "all" ? true : p.subject === subjectFilter))
      .map((plan) => {
        const filteredTopics = plan.lesson_plan_topics.filter((t) => {
          if (statusFilter === "completed" && !t.completed) return false;
          if (statusFilter === "pending" && t.completed) return false;
          if (!q) return true;
          return (
            t.chapter.toLowerCase().includes(q) ||
            t.topic.toLowerCase().includes(q) ||
            (t.unit_name ?? "").toLowerCase().includes(q) ||
            (t.learning_objectives ?? "").toLowerCase().includes(q) ||
            plan.subject.toLowerCase().includes(q)
          );
        });
        return { ...plan, lesson_plan_topics: filteredTopics };
      })
      .filter((plan) => (!isTopicFiltering ? true : plan.lesson_plan_topics.length > 0));
  }, [allPlans, subjectFilter, statusFilter, search, isTopicFiltering]);

  const overall = useMemo(() => {
    const basePlans =
      subjectFilter === "all" ? allPlans : allPlans.filter((p) => p.subject === subjectFilter);
    const topics = basePlans.flatMap((p) => p.lesson_plan_topics);
    const done = topics.filter((t) => t.completed).length;
    const published = topics.filter((t) => t.published_to_students !== false).length;
    return {
      done,
      total: topics.length,
      published,
      pct: topics.length ? (done / topics.length) * 100 : 0,
    };
  }, [allPlans, subjectFilter]);

  function openCreateModal() {
    setForm({
      ...EMPTY_FORM,
      subject: subjectFilter !== "all" ? subjectFilter : (availableSubjects[0] ?? SUBJECTS[0]),
    });
    setModalOpen(true);
  }

  function openEditModal(subject: string, t: PlanTopic) {
    setForm({
      editingId: t.id,
      subject,
      unitName: t.unit_name ?? "",
      chapter: t.chapter,
      topic: t.topic,
      learningObjectives: t.learning_objectives ?? "",
      expectedDate: t.expected_date ?? "",
      remarks: t.remarks ?? "",
      publishedToStudents: t.published_to_students !== false,
      attachments: t.attachments ?? [],
    });
    setModalOpen(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Class & Section">
            <Select value={activeClassId} onChange={(e) => setClassId(e.target.value)}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Academic Year">
            <Select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)}>
              <option value="2026-27">2026-27</option>
              <option value="2027-28">2027-28</option>
              <option value="all">All Years</option>
            </Select>
          </Field>
          <Field label="Subject Filter">
            <Select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)}>
              <option value="all">All Subjects</option>
              {availableSubjects.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Completion Status">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | "completed" | "pending")}
            >
              <option value="all">All Topics</option>
              <option value="pending">Pending</option>
              <option value="completed">Completed</option>
            </Select>
          </Field>
          <Field label="Search Syllabus">
            <div className="relative">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[color:var(--ink-soft)]" />
              <TextInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Unit, chapter, topic..."
                className="pl-9"
              />
            </div>
          </Field>
        </div>

        <PrimaryButton type="button" onClick={openCreateModal} disabled={!activeClassId}>
          <Plus className="h-4 w-4" /> Add Syllabus Topic
        </PrimaryButton>
      </div>

      <SectionCard
        title="Overall syllabus coverage"
        description={`${overall.done} of ${overall.total} topics completed · ${overall.published} visible to students & parents`}
      >
        <ProgressBar value={overall.pct} label="Syllabus completed" />
      </SectionCard>

      {plansQ.isLoading ? (
        <LoadingRows rows={4} height={64} />
      ) : plansQ.isError ? (
        <ErrorState
          message={(plansQ.error as Error)?.message}
          onRetry={() => void plansQ.refetch()}
        />
      ) : plans.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title="No curriculum topics for this selection yet"
          description="Click Add Syllabus Topic to organize units, chapters, learning objectives, and study handouts."
        />
      ) : (
        <div className="space-y-3">
          {plans.map((plan) => {
            const topics = [...plan.lesson_plan_topics].sort((a, b) => a.sort_order - b.sort_order);
            const done = topics.filter((t) => t.completed).length;
            const pct = topics.length ? (done / topics.length) * 100 : 0;
            const expanded = isTopicFiltering || openPlanId === plan.id || plans.length === 1;
            return (
              <div
                key={plan.id}
                className="overflow-hidden rounded-[20px] border border-line bg-paper"
              >
                <button
                  type="button"
                  onClick={() => setOpenPlanId(openPlanId === plan.id ? null : plan.id)}
                  aria-expanded={expanded}
                  className="flex w-full items-center gap-4 px-5 py-4 text-left transition hover:bg-paper-2/50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold tracking-tight">{plan.subject}</span>
                      <span className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                        {plan.academic_year}
                      </span>
                    </div>
                    <div className="mt-2">
                      <ProgressBar value={pct} label={`${done}/${topics.length} topics`} />
                    </div>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 shrink-0 transition-transform",
                      expanded && "rotate-180",
                    )}
                  />
                </button>

                {expanded && (
                  <ul className="divide-y divide-line border-t border-line">
                    {topics.map((t) => (
                      <li key={t.id} className="flex flex-wrap items-start gap-3 px-5 py-4">
                        <input
                          type="checkbox"
                          checked={t.completed}
                          aria-label={`Mark ${t.topic} complete`}
                          className="mt-1 h-4 w-4 rounded border-line accent-[color:var(--signal)]"
                          onChange={(e) =>
                            updateMut.mutate({
                              id: t.id,
                              patch: {
                                completed: e.target.checked,
                                completed_on: e.target.checked
                                  ? new Date().toISOString().slice(0, 10)
                                  : null,
                              },
                            })
                          }
                        />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {t.unit_name && (
                                <span className="rounded-md border border-line bg-paper-2 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                                  {t.unit_name}
                                </span>
                              )}
                              <span
                                className={cn(
                                  "text-sm font-semibold",
                                  t.completed && "text-[color:var(--ink-soft)] line-through",
                                )}
                              >
                                {t.topic}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateMut.mutate({
                                    id: t.id,
                                    patch: {
                                      published_to_students: t.published_to_students === false,
                                    },
                                  })
                                }
                                title="Toggle student/parent visibility"
                                className="inline-flex items-center gap-1 rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[10px] font-semibold transition hover:border-[color:var(--signal)]/50"
                              >
                                {t.published_to_students !== false ? (
                                  <>
                                    <Eye className="h-3 w-3 text-[color:var(--signal)]" /> Student
                                    Visible
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="h-3 w-3 text-[color:var(--ink-soft)]" />{" "}
                                    Draft / Hidden
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(plan.subject, t)}
                                aria-label={`Edit ${t.topic}`}
                                className="rounded-md p-1 text-[color:var(--ink-soft)] hover:bg-paper-2 hover:text-foreground"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={deleteMut.isPending}
                                onClick={() => deleteMut.mutate(t.id)}
                                aria-label={`Delete ${t.topic}`}
                                className="rounded-md p-1 text-[color:var(--ink-soft)] hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                            {t.chapter}
                            {t.expected_date
                              ? ` · expected ${new Date(t.expected_date).toLocaleDateString()}`
                              : ""}
                            {t.completed_on
                              ? ` · done ${new Date(t.completed_on).toLocaleDateString()}`
                              : ""}
                            {t.updated_at
                              ? ` · updated ${new Date(t.updated_at).toLocaleDateString()}`
                              : ""}
                          </div>

                          {t.learning_objectives && (
                            <p className="rounded-[10px] border border-line bg-paper-2/50 px-3 py-2 text-xs text-foreground">
                              <strong className="text-[color:var(--ink-soft)]">
                                Learning Objectives:
                              </strong>{" "}
                              {t.learning_objectives}
                            </p>
                          )}

                          <AttachmentList items={t.attachments ?? []} />

                          <TextInput
                            defaultValue={t.remarks ?? ""}
                            placeholder="Remarks or pacing note (optional)"
                            className="mt-1.5"
                            onBlur={(e) => {
                              if (e.target.value !== (t.remarks ?? "")) {
                                updateMut.mutate({
                                  id: t.id,
                                  patch: { remarks: e.target.value || null },
                                });
                              }
                            }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {form.editingId ? "Edit Curriculum Topic" : "Add Curriculum Chapter / Topic"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Subject">
                  <Select
                    value={form.subject}
                    disabled={Boolean(form.editingId)}
                    onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                  >
                    {modalSubjects.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Unit / Module (Optional)">
                  <TextInput
                    value={form.unitName}
                    onChange={(e) => setForm((f) => ({ ...f, unitName: e.target.value }))}
                    placeholder="e.g. Unit II — Algebra"
                  />
                </Field>
              </div>
              <Field label="Chapter" required>
                <TextInput
                  value={form.chapter}
                  onChange={(e) => setForm((f) => ({ ...f, chapter: e.target.value }))}
                  placeholder="e.g. Ch. 5 Arithmetic Progressions"
                />
              </Field>
              <Field label="Topic" required>
                <TextInput
                  value={form.topic}
                  onChange={(e) => setForm((f) => ({ ...f, topic: e.target.value }))}
                  placeholder="e.g. nth Term of an AP"
                />
              </Field>
              <Field label="Learning Objectives">
                <TextArea
                  rows={3}
                  value={form.learningObjectives}
                  onChange={(e) => setForm((f) => ({ ...f, learningObjectives: e.target.value }))}
                  placeholder="Students will be able to derive and apply..."
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Expected Completion Date">
                  <TextInput
                    type="date"
                    value={form.expectedDate}
                    onChange={(e) => setForm((f) => ({ ...f, expectedDate: e.target.value }))}
                  />
                </Field>
                <Field label="Remarks">
                  <TextInput
                    value={form.remarks}
                    onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))}
                    placeholder="Optional teacher note"
                  />
                </Field>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={form.publishedToStudents}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, publishedToStudents: e.target.checked }))
                  }
                  className="h-4 w-4 accent-[color:var(--signal)]"
                />
                Publish topic &amp; study material to Student / Parent Academics portal
              </label>
              <div>
                <div className="mb-1.5 text-xs font-medium text-[color:var(--ink-soft)]">
                  Syllabus Resources / Worksheets
                </div>
                <FilePicker
                  value={form.attachments}
                  onChange={(attachments) => setForm((f) => ({ ...f, attachments }))}
                  folder="curriculum"
                  label="Attach handouts or lesson notes"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setModalOpen(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={saveTopicMut.isPending}
                onClick={() => saveTopicMut.mutate()}
              >
                {form.editingId ? "Save Changes" : "Add Topic"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
