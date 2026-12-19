import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, NotebookPen, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { SUBJECTS } from "@/lib/school-api";
import {
  deleteDiaryEntry,
  getStudentsInClasses,
  listDiaryEntries,
  listScopedClassesWithStats,
  saveDiaryEntry,
  stQk,
} from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type { DiaryEntry } from "@/lib/storage/types";
import { FilePicker, type ExtendedAttachment } from "@/components/portal/file-picker";
import {
  AttachmentList,
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";

export function DiaryModule() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();

  const classes = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
    [user?.id, roles, profile?.campus_id],
  );
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const [filterClass, setFilterClass] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st", "diary"] });
    });
  }, [qc]);

  const [classId, setClassId] = useState(() => classes[0]?.id ?? "");
  const [studentId, setStudentId] = useState("");
  const [subject, setSubject] = useState<string>("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [entryType, setEntryType] = useState<DiaryEntry["entry_type"]>("Daily Note");
  const [status, setStatus] = useState<"draft" | "published">("published");
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [homeworkSummary, setHomeworkSummary] = useState("");
  const [reminder, setReminder] = useState("");
  const [teacherComment, setTeacherComment] = useState("");
  const [attachments, setAttachments] = useState<ExtendedAttachment[]>([]);

  const classStudents = useMemo(
    () =>
      classId
        ? getStudentsInClasses([classId], { userId: user?.id, roles, activeOnly: true }).sort(
            (a, b) => a.roll_no - b.roll_no,
          )
        : [],
    [classId, user?.id, roles],
  );
  const allScopedStudents = useMemo(
    () =>
      new Map(
        getStudentsInClasses(
          classes.map((c) => c.id),
          { userId: user?.id, roles },
        ).map((s) => [s.id, s]),
      ),
    [classes, user?.id, roles],
  );

  const diaryQ = useQuery({
    queryKey: [...stQk.diary(filterClass || undefined), user?.id],
    queryFn: () => listDiaryEntries(filterClass || undefined, { userId: user?.id, roles }),
  });

  const resetForm = () => {
    setEditingId(undefined);
    setClassId(classes[0]?.id ?? "");
    setStudentId("");
    setSubject("");
    setDate(new Date().toISOString().slice(0, 10));
    setEntryType("Daily Note");
    setStatus("published");
    setTitle("");
    setNotes("");
    setHomeworkSummary("");
    setReminder("");
    setTeacherComment("");
    setAttachments([]);
  };

  const openEdit = (entry: DiaryEntry) => {
    setEditingId(entry.id);
    setClassId(entry.class_id);
    setStudentId(entry.student_id ?? "");
    setSubject(entry.subject ?? "");
    setDate(entry.date);
    setEntryType(entry.entry_type);
    setStatus(entry.status ?? "published");
    setTitle(entry.title);
    setNotes(entry.notes);
    setHomeworkSummary(entry.homework_summary);
    setReminder(entry.reminder);
    setTeacherComment(entry.teacher_comment);
    setAttachments(entry.attachments ?? []);
    setOpen(true);
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!classId) throw new Error("Select a class.");
      if (!title.trim()) throw new Error("Title is required.");
      const resolvedBranchId =
        classMap.get(classId)?.campus_id ?? profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
      if (!resolvedBranchId) throw new Error("No authorized branch resolved for this class.");
      return saveDiaryEntry(
        {
          id: editingId,
          branch_id: resolvedBranchId,
          academic_year: "2026-27",
          class_id: classId,
          student_id: studentId || null,
          subject: subject || null,
          date,
          entry_type: entryType,
          title: title.trim(),
          notes: notes.trim(),
          homework_summary: homeworkSummary.trim(),
          reminder: reminder.trim(),
          teacher_comment: teacherComment.trim(),
          attachments,
          status,
          teacher_id: user?.id ?? null,
          teacher_name: profile?.full_name ?? "Teacher",
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: () => {
      toast.success(
        status === "draft"
          ? "Diary note saved as draft"
          : editingId
            ? "Diary entry updated"
            : "Diary entry posted",
      );
      setOpen(false);
      resetForm();
      void qc.invalidateQueries({ queryKey: ["st", "diary"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const publishDraft = (entry: DiaryEntry) => {
    try {
      saveDiaryEntry({ ...entry, status: "published" }, { userId: user?.id, roles });
      toast.success("Diary note published to students & parents");
      void qc.invalidateQueries({ queryKey: ["st", "diary"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not publish diary note");
    }
  };

  const q = search.trim().toLowerCase();
  const entries = (diaryQ.data ?? [])
    .filter((d) => classMap.has(d.class_id))
    .filter((d) =>
      !q
        ? true
        : d.title.toLowerCase().includes(q) ||
          d.notes.toLowerCase().includes(q) ||
          d.homework_summary.toLowerCase().includes(q) ||
          d.reminder.toLowerCase().includes(q) ||
          (d.subject ?? "").toLowerCase().includes(q),
    );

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
              placeholder="Search diary notes..."
              className="w-48 pl-9"
            />
          </div>
        </div>

        <PrimaryButton
          type="button"
          onClick={() => {
            resetForm();
            setOpen(true);
          }}
        >
          <Plus className="h-4 w-4" /> New Diary Entry
        </PrimaryButton>
      </div>

      {entries.length === 0 ? (
        <SectionCard>
          <div className="py-12 text-center text-sm text-[color:var(--ink-soft)]">
            <NotebookPen className="mx-auto mb-2 h-6 w-6 opacity-60" />
            No student diary notes recorded yet.
          </div>
        </SectionCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {entries.map((entry) => {
            const cls = classMap.get(entry.class_id);
            const st = entry.student_id ? allScopedStudents.get(entry.student_id) : null;
            const isDraft = entry.status === "draft";
            return (
              <SectionCard
                key={entry.id}
                title={entry.title}
                description={`${cls?.label ?? "Class"}${st ? ` · ${st.full_name}` : " · Entire Section"}${entry.subject ? ` · ${entry.subject}` : ""} · ${entry.date}`}
                actions={
                  <div className="flex items-center gap-1.5">
                    <StatusPill
                      status={
                        isDraft ? "draft" : entry.entry_type === "Reminder" ? "late" : "published"
                      }
                    >
                      {isDraft ? "Draft" : entry.entry_type}
                    </StatusPill>
                    {isDraft && (
                      <button
                        type="button"
                        onClick={() => publishDraft(entry)}
                        title="Publish diary entry"
                        className="inline-flex items-center gap-1 rounded-[8px] border border-[color:var(--signal)]/40 bg-[color:var(--signal-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--signal)]"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Publish
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(entry)}
                      className="p-1 text-[color:var(--ink-soft)] hover:text-foreground"
                      aria-label={`Edit ${entry.title}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          deleteDiaryEntry(entry.id, { userId: user?.id, roles });
                          toast.success("Diary entry removed");
                          void qc.invalidateQueries({ queryKey: ["st", "diary"] });
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Could not delete diary entry",
                          );
                        }
                      }}
                      className="p-1 text-[color:var(--ink-soft)] hover:text-destructive"
                      aria-label={`Delete ${entry.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                }
              >
                {entry.notes && <p className="text-sm text-foreground">{entry.notes}</p>}
                {entry.homework_summary && (
                  <div className="mt-2 text-xs text-[color:var(--ink-soft)]">
                    <strong>Homework:</strong> {entry.homework_summary}
                  </div>
                )}
                {entry.reminder && (
                  <div className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                    <strong>Reminder:</strong> {entry.reminder}
                  </div>
                )}
                {entry.teacher_comment && (
                  <div className="mt-2 rounded-[10px] border border-line bg-paper-2/50 px-3 py-2 text-xs">
                    <strong>Teacher Comment:</strong> {entry.teacher_comment}
                  </div>
                )}
                <AttachmentList items={entry.attachments ?? []} />
                <div className="mono mt-3 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  By {entry.teacher_name}
                </div>
              </SectionCard>
            );
          })}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {editingId ? "Edit Student Diary Note" : "Post Student Diary Note"}
              </h3>
              <button
                type="button"
                onClick={() => setOpen(false)}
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
                    onChange={(e) => {
                      setClassId(e.target.value);
                      setStudentId("");
                    }}
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Target Student (Optional)">
                  <Select value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                    <option value="">Entire Class Section</option>
                    {classStudents.map((s) => (
                      <option key={s.id} value={s.id}>
                        #{s.roll_no} {s.full_name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Subject (Optional)">
                  <Select value={subject} onChange={(e) => setSubject(e.target.value)}>
                    <option value="">General / All Subjects</option>
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Entry Type">
                  <Select
                    value={entryType}
                    onChange={(e) => setEntryType(e.target.value as DiaryEntry["entry_type"])}
                  >
                    <option value="Daily Note">Daily Note</option>
                    <option value="Homework">Homework</option>
                    <option value="Reminder">Reminder</option>
                    <option value="Teacher Comment">Teacher Comment</option>
                  </Select>
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Date" required>
                  <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label="Status">
                  <Select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as "draft" | "published")}
                  >
                    <option value="published">Published (Visible to Parents)</option>
                    <option value="draft">Draft (Educator Only)</option>
                  </Select>
                </Field>
              </div>
              <Field label="Title" required>
                <TextInput
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Headline for student & parent diary"
                />
              </Field>
              <Field label="Daily Notes">
                <TextArea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
              </Field>
              <Field label="Homework Reference">
                <TextInput
                  value={homeworkSummary}
                  onChange={(e) => setHomeworkSummary(e.target.value)}
                />
              </Field>
              <Field label="Reminder">
                <TextInput
                  value={reminder}
                  onChange={(e) => setReminder(e.target.value)}
                  placeholder="Items to bring / upcoming submission"
                />
              </Field>
              <Field label="Teacher Comment">
                <TextInput
                  value={teacherComment}
                  onChange={(e) => setTeacherComment(e.target.value)}
                />
              </Field>
              <FilePicker
                value={attachments}
                onChange={setAttachments}
                folder="diary"
                label="Attach handouts / notes"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setOpen(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={saveMut.isPending}
                onClick={() => saveMut.mutate()}
              >
                {editingId ? "Update Entry" : "Post Entry"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
