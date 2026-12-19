import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardCheck, Pencil, Plus, Save, Search, Trash2, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { SUBJECTS } from "@/lib/school-api";
import {
  deleteAssessment,
  getStudentsInClasses,
  listAssessmentResults,
  listAssessments,
  listScopedClassesWithStats,
  saveAssessment,
  saveAssessmentResultsBatch,
  stQk,
} from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type { Assessment, AssessmentResult, AssessmentType } from "@/lib/storage/types";
import {
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";

export function AssessmentModule() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();

  const classes = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
    [user?.id, roles, profile?.campus_id],
  );
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const [filterClass, setFilterClass] = useState("");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [assessmentStatus, setAssessmentStatus] = useState<Assessment["status"]>("open");

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st", "assessments"] });
      void qc.invalidateQueries({ queryKey: ["st", "assessment-results"] });
    });
  }, [qc]);

  // Create / Edit Assessment Form
  const [classId, setClassId] = useState(() => classes[0]?.id ?? "");
  const [subject, setSubject] = useState<string>(SUBJECTS[0]);
  const [title, setTitle] = useState("");
  const [assessmentType, setAssessmentType] = useState<AssessmentType>("Unit Test");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [maxMarks, setMaxMarks] = useState("40");
  const [passingMarks, setPassingMarks] = useState("14");

  // Local marks draft edits keyed by `${assessmentId}:${studentId}`
  const [draftMarks, setDraftMarks] = useState<
    Record<
      string,
      { marks: string; status: AssessmentResult["submission_status"]; remarks: string }
    >
  >({});

  const assessmentsQ = useQuery({
    queryKey: [...stQk.assessments(filterClass || undefined), user?.id],
    queryFn: () => listAssessments(filterClass || undefined, { userId: user?.id, roles }),
  });

  const visibleAssessments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (assessmentsQ.data ?? [])
      .filter((a) => classMap.has(a.class_id))
      .filter((a) =>
        !q
          ? true
          : a.title.toLowerCase().includes(q) ||
            a.subject.toLowerCase().includes(q) ||
            a.assessment_type.toLowerCase().includes(q),
      );
  }, [assessmentsQ.data, classMap, search]);
  const activeAssessment =
    visibleAssessments.find((a) => a.id === selectedId) ?? visibleAssessments[0] ?? null;

  const resultsQ = useQuery({
    queryKey: [...stQk.assessmentResults(activeAssessment?.id), user?.id],
    enabled: !!activeAssessment,
    queryFn: () => listAssessmentResults(activeAssessment!.id, { userId: user?.id, roles }),
  });

  const activeStudents = useMemo(
    () =>
      activeAssessment
        ? getStudentsInClasses([activeAssessment.class_id], {
            userId: user?.id,
            roles,
            activeOnly: true,
          }).sort((a, b) => a.roll_no - b.roll_no)
        : [],
    [activeAssessment, user?.id, roles],
  );

  const openCreateModal = () => {
    setEditingId(undefined);
    setClassId(filterClass || classes[0]?.id || "");
    setSubject(SUBJECTS[0]);
    setTitle("");
    setAssessmentType("Unit Test");
    setDate(new Date().toISOString().slice(0, 10));
    setMaxMarks("40");
    setPassingMarks("14");
    setAssessmentStatus("open");
    setCreateOpen(true);
  };

  const openEditModal = (a: Assessment) => {
    setEditingId(a.id);
    setClassId(a.class_id);
    setSubject(a.subject);
    setTitle(a.title);
    setAssessmentType(a.assessment_type);
    setDate(a.date);
    setMaxMarks(String(a.max_marks));
    setPassingMarks(String(a.passing_marks));
    setAssessmentStatus(a.status);
    setCreateOpen(true);
  };

  const createMut = useMutation({
    mutationFn: async () => {
      if (!classId || !title.trim()) throw new Error("Class and assessment title are required.");
      const max = Number(maxMarks);
      const pass = Number(passingMarks);
      if (!Number.isFinite(max) || max <= 0) throw new Error("Max marks must be greater than 0.");
      const resolvedBranchId =
        classMap.get(classId)?.campus_id ?? profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
      if (!resolvedBranchId) throw new Error("No authorized branch resolved for this class.");
      return saveAssessment(
        {
          id: editingId,
          branch_id: resolvedBranchId,
          academic_year: "2026-27",
          class_id: classId,
          subject,
          title: title.trim(),
          assessment_type: assessmentType,
          date,
          max_marks: max,
          passing_marks: Number.isFinite(pass) ? pass : Math.round(max * 0.35),
          teacher_id: user?.id ?? null,
          teacher_name: profile?.full_name ?? "Teacher",
          status: editingId ? assessmentStatus : "open",
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (saved) => {
      toast.success(editingId ? "Assessment updated" : "Assessment created");
      setCreateOpen(false);
      setEditingId(undefined);
      setTitle("");
      setSelectedId(saved.id);
      void qc.invalidateQueries({ queryKey: ["st", "assessments"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => deleteAssessment(id, { userId: user?.id, roles }),
    onSuccess: (_res, id) => {
      toast.success("Assessment removed");
      if (selectedId === id) setSelectedId(null);
      void qc.invalidateQueries({ queryKey: ["st", "assessments"] });
      void qc.invalidateQueries({ queryKey: ["st", "assessment-results"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveMarksMut = useMutation({
    mutationFn: async () => {
      if (!activeAssessment) return;
      const existing = resultsQ.data ?? [];
      const entries = activeStudents.map((s) => {
        const key = `${activeAssessment.id}:${s.id}`;
        const draft = draftMarks[key];
        const prev = existing.find((r) => r.student_id === s.id);
        const marksStr = draft
          ? draft.marks
          : prev?.marks_obtained != null
            ? String(prev.marks_obtained)
            : "";
        const num =
          marksStr.trim() === ""
            ? null
            : Math.min(activeAssessment.max_marks, Math.max(0, Number(marksStr)));
        return {
          student_id: s.id,
          marks_obtained: num != null && Number.isFinite(num) ? num : null,
          submission_status:
            draft?.status ?? prev?.submission_status ?? (num != null ? "graded" : "pending"),
          remarks: draft?.remarks ?? prev?.remarks ?? "",
          updated_by: profile?.full_name ?? "Teacher",
        };
      });
      saveAssessmentResultsBatch(activeAssessment.id, entries, { userId: user?.id, roles });
    },
    onSuccess: () => {
      toast.success("Assessment marks saved");
      void qc.invalidateQueries({ queryKey: ["st", "assessment-results"] });
      void qc.invalidateQueries({ queryKey: ["st", "assessments"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const existingResults = resultsQ.data ?? [];
  const summaryStats = useMemo(() => {
    if (!activeAssessment) return null;
    const graded = existingResults.filter((r) => r.marks_obtained != null);
    if (!graded.length) return { avg: null, passed: 0, graded: 0 };
    const avg = graded.reduce((s, r) => s + (r.marks_obtained ?? 0), 0) / graded.length;
    const passed = graded.filter(
      (r) => (r.marks_obtained ?? 0) >= activeAssessment.passing_marks,
    ).length;
    return { avg: Math.round(avg * 10) / 10, passed, graded: graded.length };
  }, [activeAssessment, existingResults]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="w-56"
          >
            <option value="">All My Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
          <div className="relative">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[color:var(--ink-soft)]" />
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, subject..."
              className="w-52 pl-9"
            />
          </div>
        </div>

        <PrimaryButton type="button" onClick={openCreateModal}>
          <Plus className="h-4 w-4" /> Create Assessment
        </PrimaryButton>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SectionCard
          title={`Assessments (${visibleAssessments.length})`}
          description="Select to grade students"
        >
          {visibleAssessments.length === 0 ? (
            <div className="py-10 text-center text-xs text-[color:var(--ink-soft)]">
              <ClipboardCheck className="mx-auto mb-2 h-5 w-5 opacity-60" />
              No assessments yet.
            </div>
          ) : (
            <ul className="space-y-2">
              {visibleAssessments.map((a) => {
                const cls = classMap.get(a.class_id);
                const selected = activeAssessment?.id === a.id;
                return (
                  <li key={a.id}>
                    <div
                      className={`flex items-start justify-between gap-2 rounded-[14px] border p-3 transition ${
                        selected
                          ? "border-[color:var(--signal)] bg-[color-mix(in_srgb,var(--signal)_8%,transparent)]"
                          : "border-line bg-paper-2/50 hover:border-[color:var(--signal)]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(a.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold">{a.title}</span>
                          <StatusPill status={a.status === "completed" ? "published" : "pending"}>
                            {a.status}
                          </StatusPill>
                        </div>
                        <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                          {cls?.label ?? "Class"} · {a.subject} · {a.assessment_type}
                        </div>
                        <div className="mono mt-1 text-[10px] text-[color:var(--ink-soft)]">
                          {a.date} · Max {a.max_marks} (Pass {a.passing_marks})
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(a)}
                          aria-label={`Edit ${a.title}`}
                          className="rounded-md p-1 text-[color:var(--ink-soft)] hover:bg-paper hover:text-foreground"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deleteMut.isPending}
                          onClick={() => deleteMut.mutate(a.id)}
                          aria-label={`Delete ${a.title}`}
                          className="rounded-md p-1 text-[color:var(--ink-soft)] hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          className="lg:col-span-2"
          title={activeAssessment ? activeAssessment.title : "Gradebook"}
          description={
            activeAssessment
              ? `${classMap.get(activeAssessment.class_id)?.label ?? ""} · Max ${activeAssessment.max_marks} · Pass ${activeAssessment.passing_marks}`
              : "Pick an assessment to grade"
          }
          actions={
            activeAssessment && activeStudents.length > 0 ? (
              <div className="flex items-center gap-2">
                <GhostButton type="button" onClick={() => openEditModal(activeAssessment)}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </GhostButton>
                <PrimaryButton
                  type="button"
                  loading={saveMarksMut.isPending}
                  onClick={() => saveMarksMut.mutate()}
                >
                  <Save className="h-4 w-4" /> Save Marks
                </PrimaryButton>
              </div>
            ) : null
          }
        >
          {!activeAssessment ? (
            <div className="py-12 text-center text-sm text-[color:var(--ink-soft)]">
              Create or choose an assessment from the list to enter marks.
            </div>
          ) : (
            <div className="space-y-4">
              {summaryStats && (
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-[12px] border border-line bg-paper-2/50 p-3 text-center">
                    <div className="text-lg font-bold">
                      {summaryStats.graded}/{activeStudents.length}
                    </div>
                    <div className="text-[11px] text-[color:var(--ink-soft)]">Graded</div>
                  </div>
                  <div className="rounded-[12px] border border-line bg-paper-2/50 p-3 text-center">
                    <div className="text-lg font-bold">
                      {summaryStats.avg != null
                        ? `${summaryStats.avg}/${activeAssessment.max_marks}`
                        : "—"}
                    </div>
                    <div className="text-[11px] text-[color:var(--ink-soft)]">Class Avg</div>
                  </div>
                  <div className="rounded-[12px] border border-line bg-paper-2/50 p-3 text-center">
                    <div className="text-lg font-bold">{summaryStats.passed}</div>
                    <div className="text-[11px] text-[color:var(--ink-soft)]">Passed</div>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-[14px] border border-line">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Roll</Th>
                      <Th>Student</Th>
                      <Th>Marks (/{activeAssessment.max_marks})</Th>
                      <Th>Status</Th>
                      <Th>Remarks</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeStudents.map((s) => {
                      const key = `${activeAssessment.id}:${s.id}`;
                      const prev = existingResults.find((r) => r.student_id === s.id);
                      const draft = draftMarks[key];
                      const marksVal = draft
                        ? draft.marks
                        : prev?.marks_obtained != null
                          ? String(prev.marks_obtained)
                          : "";
                      const statusVal = draft?.status ?? prev?.submission_status ?? "pending";
                      const remarksVal = draft?.remarks ?? prev?.remarks ?? "";

                      return (
                        <tr key={s.id}>
                          <Td className="mono text-xs text-[color:var(--ink-soft)]">
                            #{s.roll_no}
                          </Td>
                          <Td className="font-medium">{s.full_name}</Td>
                          <Td>
                            <input
                              type="number"
                              min={0}
                              max={activeAssessment.max_marks}
                              value={marksVal}
                              onChange={(e) =>
                                setDraftMarks((p) => ({
                                  ...p,
                                  [key]: {
                                    marks: e.target.value,
                                    status: e.target.value ? "graded" : statusVal,
                                    remarks: remarksVal,
                                  },
                                }))
                              }
                              className="w-20 rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-sm"
                            />
                          </Td>
                          <Td>
                            <select
                              aria-label={`Status for ${s.full_name}`}
                              value={statusVal}
                              onChange={(e) =>
                                setDraftMarks((p) => ({
                                  ...p,
                                  [key]: {
                                    marks: marksVal,
                                    status: e.target.value as AssessmentResult["submission_status"],
                                    remarks: remarksVal,
                                  },
                                }))
                              }
                              className="rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-xs"
                            >
                              <option value="graded">Graded</option>
                              <option value="submitted">Submitted</option>
                              <option value="pending">Pending</option>
                              <option value="absent">Absent</option>
                            </select>
                          </Td>
                          <Td>
                            <input
                              type="text"
                              value={remarksVal}
                              placeholder="Remark..."
                              onChange={(e) =>
                                setDraftMarks((p) => ({
                                  ...p,
                                  [key]: {
                                    marks: marksVal,
                                    status: statusVal,
                                    remarks: e.target.value,
                                  },
                                }))
                              }
                              className="w-full min-w-[140px] rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-xs"
                            />
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      {createOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {editingId ? "Edit Assessment" : "Create New Assessment"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  setEditingId(undefined);
                }}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Class & Section" required>
                  <Select
                    value={classId}
                    disabled={Boolean(editingId)}
                    onChange={(e) => setClassId(e.target.value)}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Subject" required>
                  <Select value={subject} onChange={(e) => setSubject(e.target.value)}>
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Assessment Title" required>
                <TextInput
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Unit Test 2 — Trigonometry"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Type">
                  <Select
                    value={assessmentType}
                    onChange={(e) => setAssessmentType(e.target.value as AssessmentType)}
                  >
                    <option value="Unit Test">Unit Test</option>
                    <option value="Quiz">Quiz</option>
                    <option value="Lab Practical">Lab Practical</option>
                    <option value="Project">Project</option>
                    <option value="Term Exam">Term Exam</option>
                  </Select>
                </Field>
                <Field label="Date">
                  <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Max Marks" required>
                  <TextInput
                    type="number"
                    value={maxMarks}
                    onChange={(e) => setMaxMarks(e.target.value)}
                  />
                </Field>
                <Field label="Passing Marks">
                  <TextInput
                    type="number"
                    value={passingMarks}
                    onChange={(e) => setPassingMarks(e.target.value)}
                  />
                </Field>
              </div>
              {editingId && (
                <Field label="Status">
                  <Select
                    value={assessmentStatus}
                    onChange={(e) => setAssessmentStatus(e.target.value as Assessment["status"])}
                  >
                    <option value="open">Open</option>
                    <option value="completed">Completed</option>
                  </Select>
                </Field>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  setEditingId(undefined);
                }}
              >
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={createMut.isPending}
                onClick={() => createMut.mutate()}
              >
                {editingId ? "Save Changes" : "Create"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
