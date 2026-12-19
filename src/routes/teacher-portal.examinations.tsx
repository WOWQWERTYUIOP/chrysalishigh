import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Save,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import {
  getExaminationDetail,
  getMarksEntrySheet,
  listTeacherAssignedExamSubjects,
  saveMarksDraftBatch,
  transitionMarksSubmission,
  type StudentMarkInputRow,
} from "@/lib/exam-api";
import { computeWeightedSubjectMark } from "@/lib/grading-engine";
import { guardTeacherRoute } from "@/lib/route-guards";
import { erpRepo } from "@/lib/storage/repository";
import type { StudentMarkAttendanceStatus } from "@/lib/storage/types";

export const Route = createFileRoute("/teacher-portal/examinations")({
  beforeLoad: guardTeacherRoute(["exam_enter_marks", "exam_view"]),
  component: TeacherExaminationsPage,
});

interface RowDraftState {
  status: StudentMarkAttendanceStatus;
  marks_obtained: string;
  theory_marks: string;
  practical_marks: string;
  internal_marks: string;
  teacher_remarks: string;
}

function toNumberOrNull(v: string): number | null {
  const trimmed = v.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function TeacherExaminationsPage() {
  const { user } = useAuth();
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => setTick((t) => t + 1));
  }, []);

  const assignedItems = useMemo(() => {
    void tick;
    if (!user) return [];
    try {
      return listTeacherAssignedExamSubjects({ userId: user.id });
    } catch {
      return [];
    }
  }, [user, tick]);

  const [selectedSubjId, setSelectedSubjId] = useState<string>("");
  const activeSubjId = assignedItems.some((i) => i.subjectConfig.id === selectedSubjId)
    ? selectedSubjId
    : (assignedItems[0]?.subjectConfig.id ?? "");

  const activeItem = assignedItems.find((i) => i.subjectConfig.id === activeSubjId) ?? null;

  const sheet = useMemo(() => {
    void tick;
    if (!activeItem || !user) return null;
    try {
      return getMarksEntrySheet(activeItem.exam.id, activeItem.subjectConfig.id, {
        userId: user.id,
      });
    } catch {
      return null;
    }
  }, [activeItem, user, tick]);

  const schedules = useMemo(() => {
    void tick;
    if (!user) return [];
    const seenExamIds = new Set(assignedItems.map((a) => a.exam.id));
    const list: Array<{
      examName: string;
      subject: string;
      classLabel: string;
      date: string;
      time: string;
      venue: string;
      isInvigilator: boolean;
    }> = [];
    for (const examId of seenExamIds) {
      const det = getExaminationDetail(examId);
      if (!det || !det.exam.timetable_published) continue;
      for (const s of det.schedules) {
        if (!s.published) continue;
        const isInvig = s.invigilator_user_ids.includes(user.id);
        const matchesAssigned = assignedItems.some(
          (a) => a.exam.id === examId && a.subjectConfig.class_id === s.class_id,
        );
        if (!isInvig && !matchesAssigned) continue;
        const cls = det.classes.find((c) => c.id === s.class_id);
        list.push({
          examName: det.exam.name,
          subject: s.subject,
          classLabel: cls ? `Grade ${cls.grade}-${cls.section}` : s.class_id,
          date: s.exam_date,
          time: `${s.start_time}–${s.end_time}`,
          venue: s.room_venue,
          isInvigilator: isInvig,
        });
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [assignedItems, user, tick]);

  const [drafts, setDrafts] = useState<Record<string, RowDraftState>>({});
  const [autosaveState, setAutosaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [dirty, setDirty] = useState(false);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!sheet) {
      setDrafts({});
      setDirty(false);
      return;
    }
    const init: Record<string, RowDraftState> = {};
    for (const row of sheet.rows) {
      init[row.student.id] = {
        status: row.mark?.status ?? "incomplete",
        marks_obtained: row.mark?.marks_obtained != null ? String(row.mark.marks_obtained) : "",
        theory_marks: row.mark?.theory_marks != null ? String(row.mark.theory_marks) : "",
        practical_marks: row.mark?.practical_marks != null ? String(row.mark.practical_marks) : "",
        internal_marks: row.mark?.internal_marks != null ? String(row.mark.internal_marks) : "",
        teacher_remarks: row.mark?.teacher_remarks ?? "",
      };
    }
    setDrafts(init);
    setDirty(false);
    setAutosaveState("idle");
  }, [sheet?.subjectConfig.id, sheet?.submission.updated_at]);

  const isLocked =
    sheet?.submission.stage === "submitted" ||
    sheet?.submission.stage === "under_review" ||
    sheet?.submission.stage === "approved" ||
    sheet?.submission.stage === "published";

  function buildEntriesFromDrafts(): StudentMarkInputRow[] {
    if (!sheet) return [];
    return sheet.rows.map((r) => {
      const d = drafts[r.student.id] ?? {
        status: "incomplete",
        marks_obtained: "",
        theory_marks: "",
        practical_marks: "",
        internal_marks: "",
        teacher_remarks: "",
      };
      return {
        student_id: r.student.id,
        status: d.status,
        marks_obtained: toNumberOrNull(d.marks_obtained),
        theory_marks: toNumberOrNull(d.theory_marks),
        practical_marks: toNumberOrNull(d.practical_marks),
        internal_marks: toNumberOrNull(d.internal_marks),
        teacher_remarks: d.teacher_remarks,
      };
    });
  }

  function validateDraftRow(studentId: string): string | null {
    if (!sheet) return null;
    const d = drafts[studentId];
    if (!d || d.status !== "present") return null;
    const subj = sheet.subjectConfig;
    if (!subj.has_components) {
      const val = toNumberOrNull(d.marks_obtained);
      if (val == null) return null;
      if (val < 0) return "Marks cannot be negative";
      if (val > subj.max_marks) return `Exceeds max ${subj.max_marks}`;
      return null;
    }
    const c = subj.components;
    if (c.theory_max > 0) {
      const t = toNumberOrNull(d.theory_marks);
      if (t != null && (t < 0 || t > c.theory_max)) return `Theory 0–${c.theory_max}`;
    }
    if (c.practical_max > 0) {
      const p = toNumberOrNull(d.practical_marks);
      if (p != null && (p < 0 || p > c.practical_max)) return `Practical 0–${c.practical_max}`;
    }
    if (c.internal_max > 0) {
      const i = toNumberOrNull(d.internal_marks);
      if (i != null && (i < 0 || i > c.internal_max)) return `Internal 0–${c.internal_max}`;
    }
    return null;
  }

  const hasAnyValidationError = useMemo(() => {
    if (!sheet) return false;
    return sheet.rows.some((r) => validateDraftRow(r.student.id) !== null);
  }, [sheet, drafts]);

  // Debounced autosave when valid and unlocked
  useEffect(() => {
    if (!dirty || !sheet || !user || isLocked || hasAnyValidationError) return;
    setAutosaveState("saving");
    const timer = window.setTimeout(() => {
      try {
        saveMarksDraftBatch(
          {
            exam_id: sheet.exam.id,
            exam_subject_id: sheet.subjectConfig.id,
            entries: buildEntriesFromDrafts(),
          },
          { userId: user.id },
        );
        setAutosaveState("saved");
        setDirty(false);
      } catch {
        setAutosaveState("error");
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [dirty, drafts, hasAnyValidationError, isLocked, sheet, user]);

  function updateRowDraft(studentId: string, patch: Partial<RowDraftState>) {
    setDrafts((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] ?? {
          status: "incomplete",
          marks_obtained: "",
          theory_marks: "",
          practical_marks: "",
          internal_marks: "",
          teacher_remarks: "",
        }),
        ...patch,
      },
    }));
    setDirty(true);
  }

  function handleSaveDraft(silent = false) {
    if (!sheet || !user) return false;
    try {
      saveMarksDraftBatch(
        {
          exam_id: sheet.exam.id,
          exam_subject_id: sheet.subjectConfig.id,
          entries: buildEntriesFromDrafts(),
        },
        { userId: user.id },
      );
      setDirty(false);
      setAutosaveState("saved");
      if (!silent) toast.success("Marks draft saved.");
      refresh();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save draft.");
      return false;
    }
  }

  function handleSubmitMarks() {
    if (!sheet || !user) return;
    const saved = handleSaveDraft(true);
    if (!saved) return;
    try {
      transitionMarksSubmission(
        {
          exam_id: sheet.exam.id,
          exam_subject_id: sheet.subjectConfig.id,
          action: "submit",
        },
        { userId: user.id },
      );
      toast.success(
        `Submitted ${sheet.subjectConfig.subject} marks for Grade ${sheet.cls.grade}-${sheet.cls.section} for admin review.`,
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Cannot submit marks yet.");
    }
  }

  function handleRowKeyDown(e: React.KeyboardEvent<HTMLInputElement>, rowIdx: number) {
    if (e.key === "ArrowDown" || e.key === "Enter") {
      e.preventDefault();
      inputRefs.current[rowIdx + 1]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      inputRefs.current[rowIdx - 1]?.focus();
    }
  }

  const submittedCount = assignedItems.filter(
    (i) => i.submission.stage !== "draft" && i.submission.stage !== "returned",
  ).length;
  const returnedCount = assignedItems.filter((i) => i.submission.stage === "returned").length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Academics"
        title="Examinations & Marks Entry"
        description="Enter student marks for your assigned classes and subjects, track autosaved drafts, and submit sheets for moderation."
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <StatCard
          label="Assigned Papers"
          value={assignedItems.length}
          hint="Class + Subject scoped"
          icon={ClipboardCheck}
        />
        <StatCard
          label="Submitted / Approved"
          value={submittedCount}
          icon={CheckCircle2}
          tone="signal"
        />
        <StatCard
          label="Returned for Fix"
          value={returnedCount}
          icon={AlertCircle}
          tone={returnedCount > 0 ? "danger" : "muted"}
        />
        <StatCard
          label="Upcoming Papers"
          value={schedules.length}
          hint="Published schedules"
          icon={CalendarClock}
          tone="muted"
        />
      </div>

      {assignedItems.length === 0 ? (
        <EmptyState
          title="No assigned examination papers yet"
          description="Examinations configured by school administration for your assigned classes and subjects will appear here."
          icon={ClipboardCheck}
        />
      ) : (
        <div className="space-y-6">
          {/* Assigned Exam Subject Selector Cards */}
          <SectionCard
            title="Your Assigned Examination Papers"
            description="Only subjects and classes assigned to you are accessible."
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
              {assignedItems.map((item) => {
                const selected = item.subjectConfig.id === activeSubjId;
                return (
                  <button
                    key={item.subjectConfig.id}
                    type="button"
                    onClick={() => setSelectedSubjId(item.subjectConfig.id)}
                    className={`rounded-[14px] border p-3.5 text-left transition ${
                      selected
                        ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]"
                        : "border-line bg-paper-2/40 hover:border-[color:var(--signal)]/50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">
                          {item.subjectConfig.subject}
                        </div>
                        <div className="text-xs text-[color:var(--ink-soft)]">
                          Grade {item.cls.grade}-{item.cls.section} · {item.exam.name}
                        </div>
                      </div>
                      <StatusPill status={item.submission.stage}>
                        {item.submission.stage}
                      </StatusPill>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-[color:var(--ink-soft)]">
                      <span>
                        {item.enteredCount} / {item.totalStudents} entered
                      </span>
                      <span>Max {item.subjectConfig.max_marks}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </SectionCard>

          {/* Direct Marks Entry Sheet */}
          {sheet && (
            <SectionCard
              title={`${sheet.subjectConfig.subject} — Grade ${sheet.cls.grade}-${sheet.cls.section}`}
              description={`${sheet.exam.name} · Max Marks: ${sheet.subjectConfig.max_marks} · Pass Marks: ${sheet.subjectConfig.passing_marks} · Tip: Use Arrow Up/Down or Enter between rows.`}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[color:var(--ink-soft)]">
                    {isLocked
                      ? "Locked after submission"
                      : autosaveState === "saving"
                        ? "Autosaving…"
                        : autosaveState === "saved"
                          ? "All changes saved"
                          : autosaveState === "error"
                            ? "Autosave paused"
                            : "Draft ready"}
                  </span>
                  {!isLocked && (
                    <>
                      <GhostButton
                        type="button"
                        disabled={hasAnyValidationError}
                        onClick={() => handleSaveDraft(false)}
                      >
                        <Save className="h-4 w-4" />
                        Save Draft
                      </GhostButton>
                      <PrimaryButton
                        type="button"
                        disabled={hasAnyValidationError}
                        onClick={handleSubmitMarks}
                      >
                        <Send className="h-4 w-4" />
                        Submit for Review
                      </PrimaryButton>
                    </>
                  )}
                </div>
              }
            >
              {sheet.submission.stage === "returned" && sheet.submission.reviewer_remarks && (
                <div className="mb-4 rounded-[12px] border border-destructive/40 bg-destructive/10 p-3 text-xs">
                  <strong>Returned by Coordinator:</strong> {sheet.submission.reviewer_remarks}
                </div>
              )}

              {isLocked && (
                <div className="mb-4 flex items-center gap-2 rounded-[12px] border border-line bg-paper-2/60 p-3 text-xs text-[color:var(--ink-soft)]">
                  <Lock className="h-4 w-4 text-[color:var(--signal)]" />
                  Marks sheet is currently in <strong>{sheet.submission.stage}</strong> stage and
                  locked against direct edits. Contact school administration if an audited amendment
                  is required.
                </div>
              )}

              <TableWrap>
                <thead>
                  <tr>
                    <Th>Roll / Adm</Th>
                    <Th>Student Name</Th>
                    <Th>Status</Th>
                    {sheet.subjectConfig.has_components ? (
                      <>
                        {sheet.subjectConfig.components.theory_max > 0 && (
                          <Th>Theory ({sheet.subjectConfig.components.theory_max})</Th>
                        )}
                        {sheet.subjectConfig.components.practical_max > 0 && (
                          <Th>Practical ({sheet.subjectConfig.components.practical_max})</Th>
                        )}
                        {sheet.subjectConfig.components.internal_max > 0 && (
                          <Th>Internal ({sheet.subjectConfig.components.internal_max})</Th>
                        )}
                        <Th>Weighted ({sheet.subjectConfig.max_marks})</Th>
                      </>
                    ) : (
                      <Th>Marks (/{sheet.subjectConfig.max_marks})</Th>
                    )}
                    <Th>Teacher Remarks</Th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.rows.map((row, idx) => {
                    const d = drafts[row.student.id] ?? {
                      status: "incomplete" as StudentMarkAttendanceStatus,
                      marks_obtained: "",
                      theory_marks: "",
                      practical_marks: "",
                      internal_marks: "",
                      teacher_remarks: "",
                    };
                    const rowError = validateDraftRow(row.student.id);
                    const previewWeighted = sheet.subjectConfig.has_components
                      ? computeWeightedSubjectMark(sheet.subjectConfig, {
                          status: d.status,
                          theory_marks: toNumberOrNull(d.theory_marks),
                          practical_marks: toNumberOrNull(d.practical_marks),
                          internal_marks: toNumberOrNull(d.internal_marks),
                          marks_obtained: toNumberOrNull(d.marks_obtained),
                        }).obtained
                      : toNumberOrNull(d.marks_obtained);

                    return (
                      <tr key={row.student.id}>
                        <Td className="mono text-xs">
                          #{row.student.roll_no ?? "—"} · {row.student.admission_no}
                        </Td>
                        <Td className="font-medium">
                          {row.student.full_name}
                          {row.mark && row.mark.amendment_history.length > 0 && (
                            <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              Amended
                            </span>
                          )}
                        </Td>
                        <Td>
                          <Select
                            disabled={isLocked}
                            aria-label={`Status for ${row.student.full_name}`}
                            value={d.status}
                            onChange={(e) =>
                              updateRowDraft(row.student.id, {
                                status: e.target.value as StudentMarkAttendanceStatus,
                              })
                            }
                            className="h-9 w-36 py-0 text-xs"
                          >
                            <option value="present">Present</option>
                            <option value="absent">Absent</option>
                            <option value="exempted">Exempted</option>
                            <option value="mid_year_exempt">Mid-Year Exempt</option>
                            <option value="incomplete">Incomplete</option>
                          </Select>
                        </Td>

                        {sheet.subjectConfig.has_components ? (
                          <>
                            {sheet.subjectConfig.components.theory_max > 0 && (
                              <Td>
                                <TextInput
                                  disabled={isLocked || d.status !== "present"}
                                  type="number"
                                  step="0.5"
                                  value={d.theory_marks}
                                  onChange={(e) =>
                                    updateRowDraft(row.student.id, {
                                      theory_marks: e.target.value,
                                      status: d.status === "incomplete" ? "present" : d.status,
                                    })
                                  }
                                  className="h-9 w-20 py-1 text-xs"
                                />
                              </Td>
                            )}
                            {sheet.subjectConfig.components.practical_max > 0 && (
                              <Td>
                                <TextInput
                                  disabled={isLocked || d.status !== "present"}
                                  type="number"
                                  step="0.5"
                                  value={d.practical_marks}
                                  onChange={(e) =>
                                    updateRowDraft(row.student.id, {
                                      practical_marks: e.target.value,
                                      status: d.status === "incomplete" ? "present" : d.status,
                                    })
                                  }
                                  className="h-9 w-20 py-1 text-xs"
                                />
                              </Td>
                            )}
                            {sheet.subjectConfig.components.internal_max > 0 && (
                              <Td>
                                <TextInput
                                  disabled={isLocked || d.status !== "present"}
                                  type="number"
                                  step="0.5"
                                  value={d.internal_marks}
                                  onChange={(e) =>
                                    updateRowDraft(row.student.id, {
                                      internal_marks: e.target.value,
                                      status: d.status === "incomplete" ? "present" : d.status,
                                    })
                                  }
                                  className="h-9 w-20 py-1 text-xs"
                                />
                              </Td>
                            )}
                            <Td className="mono text-xs font-semibold">
                              {previewWeighted ?? "—"}
                              {rowError && (
                                <div className="text-[10px] text-destructive">{rowError}</div>
                              )}
                            </Td>
                          </>
                        ) : (
                          <Td>
                            <input
                              ref={(el) => {
                                inputRefs.current[idx] = el;
                              }}
                              disabled={isLocked || d.status !== "present"}
                              type="number"
                              step="0.5"
                              placeholder={d.status === "present" ? "0" : "—"}
                              aria-label={`Marks for ${row.student.full_name}`}
                              value={d.marks_obtained}
                              onKeyDown={(e) => handleRowKeyDown(e, idx)}
                              onChange={(e) =>
                                updateRowDraft(row.student.id, {
                                  marks_obtained: e.target.value,
                                  status:
                                    e.target.value.trim() && d.status === "incomplete"
                                      ? "present"
                                      : d.status,
                                })
                              }
                              className={`h-9 w-24 rounded-[12px] border border-line bg-paper-2 px-3 py-1 text-xs text-foreground outline-none transition placeholder:text-[color:var(--ink-soft)] focus-visible:border-[color:var(--signal)] focus-visible:ring-2 focus-visible:ring-[color:var(--signal)]/25 ${
                                rowError ? "border-destructive text-destructive" : ""
                              }`}
                            />
                            {rowError && (
                              <div className="mt-0.5 text-[10px] text-destructive">{rowError}</div>
                            )}
                          </Td>
                        )}

                        <Td>
                          <TextInput
                            disabled={isLocked}
                            placeholder="Optional remark…"
                            value={d.teacher_remarks}
                            onChange={(e) =>
                              updateRowDraft(row.student.id, { teacher_remarks: e.target.value })
                            }
                            className="h-9 min-w-[160px] py-1 text-xs"
                          />
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            </SectionCard>
          )}

          {schedules.length > 0 && (
            <SectionCard
              title="Published Exam Timetable & Invigilations"
              description="Exam schedule papers involving your assigned classes or invigilation duty."
            >
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Date & Time</Th>
                    <Th>Examination</Th>
                    <Th>Class</Th>
                    <Th>Subject</Th>
                    <Th>Venue</Th>
                    <Th>Duty</Th>
                  </tr>
                </thead>
                <tbody>
                  {schedules.map((s, i) => (
                    <tr key={i}>
                      <Td className="mono text-xs">
                        {s.date} · {s.time}
                      </Td>
                      <Td className="text-xs font-medium">{s.examName}</Td>
                      <Td className="text-xs">{s.classLabel}</Td>
                      <Td className="font-semibold">{s.subject}</Td>
                      <Td className="text-xs">{s.venue}</Td>
                      <Td>
                        <StatusPill status={s.isInvigilator ? "approved" : "draft"}>
                          {s.isInvigilator ? "Invigilator" : "Subject Class"}
                        </StatusPill>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
