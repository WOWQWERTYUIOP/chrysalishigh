import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookOpen, CheckCircle2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { SUBJECTS } from "@/lib/school-api";
import {
  deleteClasswork,
  listClasswork,
  listScopedClassesWithStats,
  saveClasswork,
  stQk,
} from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type { ClassworkEntry } from "@/lib/storage/types";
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

export function ClassworkModule() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();

  const classes = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
    [user?.id, roles, profile?.campus_id],
  );
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const [filterClass, setFilterClass] = useState("");
  const [filterSubject, setFilterSubject] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["st", "classwork"] });
    });
  }, [qc]);

  const [classId, setClassId] = useState(() => classes[0]?.id ?? "");
  const [subject, setSubject] = useState<string>(SUBJECTS[0]);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [topic, setTopic] = useState("");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");
  const [status, setStatus] = useState<"draft" | "published">("published");
  const [attachments, setAttachments] = useState<ExtendedAttachment[]>([]);

  const cwQ = useQuery({
    queryKey: [...stQk.classwork(filterClass || undefined), user?.id],
    queryFn: () => listClasswork(filterClass || undefined, { userId: user?.id, roles }),
  });

  const resetForm = () => {
    setEditingId(undefined);
    setClassId(classes[0]?.id ?? "");
    setSubject(SUBJECTS[0]);
    setDate(new Date().toISOString().slice(0, 10));
    setTopic("");
    setDescription("");
    setInstructions("");
    setStatus("published");
    setAttachments([]);
  };

  const openEdit = (entry: ClassworkEntry) => {
    setEditingId(entry.id);
    setClassId(entry.class_id);
    setSubject(entry.subject);
    setDate(entry.date);
    setTopic(entry.topic);
    setDescription(entry.description);
    setInstructions(entry.instructions);
    setStatus(entry.status ?? "published");
    setAttachments(entry.attachments ?? []);
    setOpen(true);
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!classId) throw new Error("Select a class.");
      if (!topic.trim()) throw new Error("Topic is required.");
      const resolvedBranchId =
        classMap.get(classId)?.campus_id ?? profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
      if (!resolvedBranchId) throw new Error("No authorized branch resolved for this class.");
      return saveClasswork(
        {
          id: editingId,
          branch_id: resolvedBranchId,
          academic_year: "2026-27",
          class_id: classId,
          subject,
          date,
          topic: topic.trim(),
          description: description.trim(),
          instructions: instructions.trim(),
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
          ? "Classwork saved as draft"
          : editingId
            ? "Classwork updated"
            : "Classwork published",
      );
      setOpen(false);
      resetForm();
      void qc.invalidateQueries({ queryKey: ["st", "classwork"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const publishDraft = (entry: ClassworkEntry) => {
    try {
      saveClasswork({ ...entry, status: "published" }, { userId: user?.id, roles });
      toast.success("Classwork published to students");
      void qc.invalidateQueries({ queryKey: ["st", "classwork"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not publish classwork");
    }
  };

  const q = search.trim().toLowerCase();
  const entries = (cwQ.data ?? [])
    .filter((c) => !filterSubject || c.subject === filterSubject)
    .filter((c) => classMap.has(c.class_id))
    .filter((c) =>
      !q
        ? true
        : c.topic.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.instructions.toLowerCase().includes(q) ||
          c.subject.toLowerCase().includes(q),
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Select
            value={filterClass}
            onChange={(e) => setFilterClass(e.target.value)}
            className="w-48"
          >
            <option value="">All My Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
          <Select
            value={filterSubject}
            onChange={(e) => setFilterSubject(e.target.value)}
            className="w-44"
          >
            <option value="">All Subjects</option>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
          <div className="relative">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[color:var(--ink-soft)]" />
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search topic, notes..."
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
          <Plus className="h-4 w-4" /> Log Classwork
        </PrimaryButton>
      </div>

      {entries.length === 0 ? (
        <SectionCard>
          <div className="py-12 text-center text-sm text-[color:var(--ink-soft)]">
            <BookOpen className="mx-auto mb-2 h-6 w-6 opacity-60" />
            No classwork entries yet. Click &quot;Log Classwork&quot; to record today&apos;s lesson
            activity.
          </div>
        </SectionCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {entries.map((entry) => {
            const cls = classMap.get(entry.class_id);
            const isDraft = entry.status === "draft";
            return (
              <SectionCard
                key={entry.id}
                title={entry.topic}
                description={`${cls?.label ?? "Class"} · ${entry.subject} · ${entry.date}`}
                actions={
                  <div className="flex items-center gap-1.5">
                    <StatusPill status={isDraft ? "draft" : "published"}>
                      {isDraft ? "Draft" : entry.subject}
                    </StatusPill>
                    {isDraft && (
                      <button
                        type="button"
                        onClick={() => publishDraft(entry)}
                        title="Publish to students"
                        className="inline-flex items-center gap-1 rounded-[8px] border border-[color:var(--signal)]/40 bg-[color:var(--signal-soft)] px-2 py-0.5 text-[11px] font-semibold text-[color:var(--signal)]"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Publish
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(entry)}
                      className="p-1 text-[color:var(--ink-soft)] hover:text-foreground"
                      aria-label={`Edit ${entry.topic}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          deleteClasswork(entry.id, { userId: user?.id, roles });
                          toast.success("Classwork removed");
                          void qc.invalidateQueries({ queryKey: ["st", "classwork"] });
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Could not delete classwork",
                          );
                        }
                      }}
                      className="p-1 text-[color:var(--ink-soft)] hover:text-destructive"
                      aria-label={`Delete ${entry.topic}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                }
              >
                {entry.description && (
                  <p className="text-sm text-foreground">{entry.description}</p>
                )}
                {entry.instructions && (
                  <p className="mt-2 rounded-[10px] border border-line bg-paper-2/50 px-3 py-2 text-xs text-[color:var(--ink-soft)]">
                    <strong>Instructions:</strong> {entry.instructions}
                  </p>
                )}
                <AttachmentList items={entry.attachments ?? []} />
                <div className="mono mt-3 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Logged by {entry.teacher_name}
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
                {editingId ? "Edit Classwork Entry" : "Record Daily Classwork"}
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
                  <Select value={classId} onChange={(e) => setClassId(e.target.value)}>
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
              <div className="grid grid-cols-2 gap-3">
                <Field label="Date" required>
                  <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label="Status">
                  <Select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as "draft" | "published")}
                  >
                    <option value="published">Published (Visible to Students)</option>
                    <option value="draft">Draft (Educator Only)</option>
                  </Select>
                </Field>
              </div>
              <Field label="Topic Covered" required>
                <TextInput
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Discriminant & Nature of Roots"
                />
              </Field>
              <Field label="Classwork Summary">
                <TextArea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                />
              </Field>
              <Field label="Follow-up Instructions">
                <TextInput value={instructions} onChange={(e) => setInstructions(e.target.value)} />
              </Field>
              <FilePicker
                value={attachments}
                onChange={setAttachments}
                folder="classwork"
                label="Attach worksheets / board notes"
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
                {editingId ? "Update Classwork" : "Save Classwork"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
