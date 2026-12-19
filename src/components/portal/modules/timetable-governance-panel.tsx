import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CalendarClock, History, Plus, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import {
  cancelTimetableSubstitution,
  listTimetableRevisions,
  listTimetableSubstitutions,
  saveTimetableSubstitution,
} from "@/lib/stage1-api";
import type { TimetableSlot } from "@/lib/school-api";
import type { TimetableSubstitutionType } from "@/lib/storage/types";
import {
  Field,
  GhostButton,
  PrimaryButton,
  Select,
  StatusPill,
  TextInput,
} from "@/components/portal/ui-kit";

export function TimetableGovernancePanel({
  classId,
  academicYear,
  slots,
  teachers,
}: {
  classId: string;
  academicYear: string;
  slots: TimetableSlot[];
  teachers: string[];
}) {
  const { user, roles, profile } = useAuth();
  const [tick, setTick] = useState(0);
  const [showSubForm, setShowSubForm] = useState(false);

  const canManageSubs = hasRolePermission(roles, "manage_timetable_substitutions");

  const actor = useMemo(
    () => ({
      userId: user?.id,
      actorName: profile?.full_name ?? "Admin",
      roles,
      branchId: profile?.campus_id,
    }),
    [user?.id, profile?.full_name, profile?.campus_id, roles],
  );

  const subs = useMemo(() => {
    void tick;
    if (!classId) return [];
    return listTimetableSubstitutions({ classId });
  }, [classId, tick]);

  const revisions = useMemo(() => {
    void tick;
    if (!classId) return [];
    return listTimetableRevisions({ classId, academicYear });
  }, [classId, academicYear, tick]);

  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [slotId, setSlotId] = useState("");
  const [subType, setSubType] = useState<TimetableSubstitutionType>("substitute");
  const [subTeacher, setSubTeacher] = useState("");
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  const [reason, setReason] = useState("");

  const nonBreakSlots = slots.filter((s) => !s.is_break);

  const handleSaveSub = () => {
    const slot = nonBreakSlots.find((s) => s.id === slotId) ?? nonBreakSlots[0];
    if (!slot) {
      toast.error("Select a period to substitute, cancel, or reschedule.");
      return;
    }
    try {
      saveTimetableSubstitution(
        {
          classId,
          academicYear,
          date,
          day: slot.day,
          period_no: slot.period_no,
          start_time: slot.start_time,
          end_time: slot.end_time,
          original_subject: slot.subject,
          original_teacher: slot.teacher,
          substitution_type: subType,
          substitute_teacher: subType === "substitute" ? subTeacher : null,
          rescheduled_to_date: subType === "rescheduled" ? rescheduleDate : null,
          rescheduled_to_time: subType === "rescheduled" ? rescheduleTime : null,
          room: slot.room,
          reason,
        },
        actor,
      );
      setReason("");
      setSubTeacher("");
      setShowSubForm(false);
      setTick((t) => t + 1);
      toast.success("Timetable change saved and notified");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not save substitution");
    }
  };

  if (!classId) return null;

  return (
    <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <div className="rounded-[18px] border border-line bg-paper p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CalendarClock className="h-4 w-4 text-[color:var(--signal)]" />
            Substitutions &amp; Temporary Changes ({subs.length})
          </div>
          {canManageSubs && (
            <GhostButton
              type="button"
              onClick={() => setShowSubForm((v) => !v)}
              className="px-2.5 py-1 text-xs"
            >
              {showSubForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {showSubForm ? "Close" : "Add Change"}
            </GhostButton>
          )}
        </div>

        {showSubForm && canManageSubs && (
          <div className="mb-4 space-y-3 rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Date">
                <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Change Type">
                <Select
                  value={subType}
                  onChange={(e) => setSubType(e.target.value as TimetableSubstitutionType)}
                >
                  <option value="substitute">Teacher Substitution</option>
                  <option value="cancelled">Cancel Class</option>
                  <option value="rescheduled">Reschedule Class</option>
                </Select>
              </Field>
              <Field label="Period">
                <Select value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                  {nonBreakSlots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.day} P{s.period_no} · {s.subject} ({s.teacher})
                    </option>
                  ))}
                </Select>
              </Field>
              {subType === "substitute" && (
                <Field label="Substitute Teacher">
                  <Select value={subTeacher} onChange={(e) => setSubTeacher(e.target.value)}>
                    <option value="">Select teacher...</option>
                    {teachers.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {subType === "rescheduled" && (
                <>
                  <Field label="New Date">
                    <TextInput
                      type="date"
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                    />
                  </Field>
                  <Field label="New Time">
                    <TextInput
                      placeholder="14:30"
                      value={rescheduleTime}
                      onChange={(e) => setRescheduleTime(e.target.value)}
                    />
                  </Field>
                </>
              )}
            </div>
            <Field label="Reason">
              <TextInput
                placeholder="Teacher on approved leave / lab maintenance"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
            <PrimaryButton type="button" onClick={handleSaveSub} className="px-3 py-1.5 text-xs">
              Save Change
            </PrimaryButton>
          </div>
        )}

        {subs.length === 0 ? (
          <div className="text-xs text-[color:var(--ink-soft)]">
            No active substitutions, cancellations, or rescheduled periods.
          </div>
        ) : (
          <ul className="space-y-2 text-xs">
            {subs.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line px-3 py-2"
              >
                <div>
                  <div className="font-semibold">
                    {s.date} · P{s.period_no} {s.original_subject}
                  </div>
                  <div className="text-[color:var(--ink-soft)]">
                    {s.substitution_type === "substitute"
                      ? `Covered by ${s.substitute_teacher}`
                      : s.substitution_type === "rescheduled"
                        ? `Moved to ${s.rescheduled_to_date ?? "TBD"} ${s.rescheduled_to_time ?? ""}`
                        : "Class cancelled"}{" "}
                    · {s.reason}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusPill status={s.substitution_type === "cancelled" ? "absent" : "pending"}>
                    {s.substitution_type}
                  </StatusPill>
                  {canManageSubs && (
                    <button
                      type="button"
                      onClick={() => {
                        cancelTimetableSubstitution(s.id, actor);
                        setTick((t) => t + 1);
                        toast.success("Substitution cancelled");
                      }}
                      className="rounded-[6px] border border-line px-2 py-0.5 text-[10px] hover:text-destructive"
                    >
                      Undo
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-[18px] border border-line bg-paper p-4">
        <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <History className="h-4 w-4 text-[color:var(--signal)]" />
          Published Revision History ({revisions.length})
        </div>
        {revisions.length === 0 ? (
          <div className="text-xs text-[color:var(--ink-soft)]">
            Every published update creates an immutable revision snapshot here.
          </div>
        ) : (
          <ul className="space-y-2 text-xs">
            {revisions.slice(0, 6).map((rev) => (
              <li
                key={rev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line px-3 py-2"
              >
                <div>
                  <span className="mono font-semibold">v{rev.version_no}</span> · {rev.summary}
                  <div className="text-[11px] text-[color:var(--ink-soft)]">
                    By {rev.published_by_name}
                  </div>
                </div>
                <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                  {rev.published_at.slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
