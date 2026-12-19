import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowRightLeft,
  CalendarRange,
  CheckCircle2,
  History,
  Lock,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { guardStaffRoute } from "@/lib/route-guards";
import {
  activateAcademicYear,
  closeAcademicYear,
  executeAcademicYearRollover,
  listAcademicYears,
  listStudentLifecycleHistory,
  previewAcademicYearRollover,
  promoteOrTransferStudents,
  saveAcademicYear,
} from "@/lib/stage1-api";
import { listAllBranchClasses } from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import { PortalPageHeader } from "@/components/portal/coming-soon";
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
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/staff-portal/lifecycle")({
  beforeLoad: guardStaffRoute(["manage_academic_years", "promote_students"]),
  head: () => ({
    meta: [{ title: "Academic Year & Student Lifecycle — Chrysalis Staff Portal" }],
  }),
  component: AcademicLifecyclePage,
});

function AcademicLifecyclePage() {
  const { user, roles, profile } = useAuth();
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<"years" | "promotion" | "rollover" | "history">("years");

  const actor = useMemo(
    () => ({
      userId: user?.id,
      actorName: profile?.full_name ?? "Admin",
      roles,
      branchId: profile?.campus_id,
    }),
    [user?.id, profile?.full_name, profile?.campus_id, roles],
  );

  const years = useMemo(() => {
    void tick;
    return listAcademicYears();
  }, [tick]);

  const history = useMemo(() => {
    void tick;
    return listStudentLifecycleHistory();
  }, [tick]);

  const db = erpRepo.getDatabase();
  const classes = useMemo(
    () => listAllBranchClasses({ userId: user?.id, branchId: profile?.campus_id }),
    [user?.id, profile?.campus_id, tick],
  );

  // Add year form
  const [newCode, setNewCode] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newStart, setNewStart] = useState("2028-04-01");
  const [newEnd, setNewEnd] = useState("2029-03-31");

  // Promotion state
  const [sourceClassId, setSourceClassId] = useState("");
  const [targetClassId, setTargetClassId] = useState("");
  const [actionType, setActionType] = useState<
    "promote" | "retain" | "section_change" | "graduate" | "withdraw"
  >("promote");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [promoReason, setPromoReason] = useState("");

  // Rollover state
  const [fromYearId, setFromYearId] = useState("");
  const [toYearId, setToYearId] = useState("");
  const [cloneTimetables, setCloneTimetables] = useState(true);
  const [cloneFees, setCloneFees] = useState(true);
  const [activateTarget, setActivateTarget] = useState(false);

  const classStudents = useMemo(() => {
    void tick;
    if (!sourceClassId) return [];
    return db.tables.students.filter(
      (s) => s.class_id === sourceClassId && (s.status ?? "active") === "active",
    );
  }, [sourceClassId, db.tables.students, tick]);

  const preview = useMemo(() => {
    void tick;
    if (!fromYearId || !toYearId || fromYearId === toYearId) return null;
    try {
      return previewAcademicYearRollover(fromYearId, toYearId);
    } catch {
      return null;
    }
  }, [fromYearId, toYearId, tick]);

  const handleCreateYear = () => {
    try {
      saveAcademicYear(
        {
          code: newCode,
          label: newLabel || `Academic Year ${newCode}`,
          start_date: newStart,
          end_date: newEnd,
          terms: [
            {
              id: `t1_${Date.now()}`,
              name: "Term 1",
              start_date: newStart,
              end_date: newStart,
              is_active: false,
            },
          ],
        },
        actor,
      );
      setNewCode("");
      setNewLabel("");
      setTick((t) => t + 1);
      toast.success("Academic year created");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not create academic year");
    }
  };

  const handleRunPromotion = () => {
    try {
      const currentAy = years.find((y) => y.is_current)?.code ?? "2026-27";
      const res = promoteOrTransferStudents(
        {
          academicYear: currentAy,
          decisions: selectedStudentIds.map((studentId) => ({
            studentId,
            action: actionType,
            toClassId:
              actionType === "promote" || actionType === "section_change" ? targetClassId : null,
            reason: promoReason || `Bulk ${actionType}`,
          })),
        },
        actor,
      );
      setSelectedStudentIds([]);
      setPromoReason("");
      setTick((t) => t + 1);
      toast.success(`Processed ${res.processed} student lifecycle transition(s)`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Progression failed");
    }
  };

  const handleExecuteRollover = () => {
    try {
      const res = executeAcademicYearRollover(
        {
          fromYearId,
          toYearId,
          cloneTimetables,
          cloneFeeStructures: cloneFees,
          activateTargetYear: activateTarget,
        },
        actor,
      );
      setTick((t) => t + 1);
      toast.success(
        `Rollover complete: ${res.enrollmentsArchived} enrollments archived, ${res.timetablesCloned} timetables cloned, ${res.feeStructuresCloned} fee structures cloned.`,
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Rollover failed");
    }
  };

  const navTabs: { id: typeof tab; label: string; icon: typeof CalendarRange }[] = [
    { id: "years", label: "Academic Years", icon: CalendarRange },
    { id: "promotion", label: "Student Promotion & Transfer", icon: ArrowRightLeft },
    { id: "rollover", label: "Safe Year Rollover", icon: RefreshCw },
    { id: "history", label: "Lifecycle History", icon: History },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Governance"
        title="Academic Year & Student Lifecycle"
        description="Configure academic sessions and terms, promote or transfer students safely with historical snapshots, and run idempotent year rollovers."
      />

      <div className="flex gap-1 overflow-x-auto rounded-[12px] border border-line bg-paper-2/60 p-1 text-xs">
        {navTabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-[9px] px-3 py-1.5 font-semibold transition",
                tab === t.id
                  ? "bg-paper text-foreground shadow-xs"
                  : "text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === "years" && (
        <div className="space-y-6">
          <SectionCard title="Configured Academic Years" description={`${years.length} sessions`}>
            <div className="overflow-x-auto rounded-[14px] border border-line">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Code</Th>
                    <Th>Label</Th>
                    <Th>Dates</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((y) => (
                    <tr key={y.id}>
                      <Td className="mono font-semibold">{y.code}</Td>
                      <Td>{y.label}</Td>
                      <Td className="text-xs text-[color:var(--ink-soft)]">
                        {y.start_date} → {y.end_date}
                      </Td>
                      <Td>
                        <StatusPill
                          status={
                            y.is_current ? "approved" : y.status === "closed" ? "absent" : "pending"
                          }
                        >
                          {y.is_current ? "Current Active" : y.status}
                        </StatusPill>
                      </Td>
                      <Td className="text-right">
                        <div className="inline-flex gap-1.5">
                          {y.status !== "closed" && !y.is_current && (
                            <GhostButton
                              type="button"
                              onClick={() => {
                                try {
                                  activateAcademicYear(y.id, actor);
                                  setTick((t) => t + 1);
                                  toast.success(`Activated ${y.code}`);
                                } catch (e: unknown) {
                                  toast.error(e instanceof Error ? e.message : "Failed");
                                }
                              }}
                              className="px-2.5 py-1 text-xs"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Activate
                            </GhostButton>
                          )}
                          {y.status !== "closed" && (
                            <GhostButton
                              type="button"
                              onClick={() => {
                                try {
                                  closeAcademicYear(y.id, actor);
                                  setTick((t) => t + 1);
                                  toast.success(`Closed ${y.code}`);
                                } catch (e: unknown) {
                                  toast.error(e instanceof Error ? e.message : "Failed");
                                }
                              }}
                              className="px-2.5 py-1 text-xs"
                            >
                              <Lock className="h-3.5 w-3.5" /> Close
                            </GhostButton>
                          )}
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard title="Create New Academic Year">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Code">
                <TextInput
                  placeholder="2028-29"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                />
              </Field>
              <Field label="Label">
                <TextInput
                  placeholder="Academic Year 2028–29"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                />
              </Field>
              <Field label="Start Date">
                <TextInput
                  type="date"
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                />
              </Field>
              <Field label="End Date">
                <TextInput type="date" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} />
              </Field>
            </div>
            <div className="mt-4">
              <PrimaryButton type="button" onClick={handleCreateYear}>
                <Plus className="h-4 w-4" /> Create Academic Year
              </PrimaryButton>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === "promotion" && (
        <SectionCard
          title="Bulk Student Promotion, Retention, Transfer & Graduation"
          description="Historical enrollment snapshots are preserved automatically before mutating current class assignments."
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Source Class">
              <Select
                value={sourceClassId}
                onChange={(e) => {
                  setSourceClassId(e.target.value);
                  setSelectedStudentIds([]);
                }}
              >
                <option value="">Select class...</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Transition Action">
              <Select
                value={actionType}
                onChange={(e) => setActionType(e.target.value as typeof actionType)}
              >
                <option value="promote">Promote to Target Class</option>
                <option value="section_change">Section / Campus Transfer</option>
                <option value="retain">Retain in Current Class</option>
                <option value="graduate">Graduate (Alumni)</option>
                <option value="withdraw">Withdraw</option>
              </Select>
            </Field>
            {(actionType === "promote" || actionType === "section_change") && (
              <Field label="Target Class">
                <Select value={targetClassId} onChange={(e) => setTargetClassId(e.target.value)}>
                  <option value="">Select target class...</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {sourceClassId && (
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">
                  Active Students ({classStudents.length}) · Selected: {selectedStudentIds.length}
                </span>
                <button
                  type="button"
                  className="text-[color:var(--signal)] hover:underline"
                  onClick={() =>
                    setSelectedStudentIds(
                      selectedStudentIds.length === classStudents.length
                        ? []
                        : classStudents.map((s) => s.id),
                    )
                  }
                >
                  {selectedStudentIds.length === classStudents.length ? "Clear all" : "Select all"}
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {classStudents.map((s) => {
                  const checked = selectedStudentIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-[10px] border px-3 py-2 text-xs",
                        checked
                          ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]/30"
                          : "border-line",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedStudentIds((prev) =>
                            prev.includes(s.id)
                              ? prev.filter((id) => id !== s.id)
                              : [...prev, s.id],
                          )
                        }
                      />
                      <span className="font-semibold">{s.full_name}</span>
                      <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                        #{s.roll_no} · {s.admission_no}
                      </span>
                    </label>
                  );
                })}
              </div>
              <Field label="Reason / Remarks">
                <TextInput
                  placeholder="Annual progression after Term 2 final results"
                  value={promoReason}
                  onChange={(e) => setPromoReason(e.target.value)}
                />
              </Field>
              <PrimaryButton
                type="button"
                disabled={selectedStudentIds.length === 0}
                onClick={handleRunPromotion}
              >
                Apply Transition ({selectedStudentIds.length})
              </PrimaryButton>
            </div>
          )}
        </SectionCard>
      )}

      {tab === "rollover" && (
        <SectionCard
          title="Safe Academic-Year Rollover"
          description="Preview impact before cloning timetables and fee structures. Operations are idempotent and preserve archived enrollments."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Source Year">
              <Select value={fromYearId} onChange={(e) => setFromYearId(e.target.value)}>
                <option value="">Select source year...</option>
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.code} ({y.status})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Target Year">
              <Select value={toYearId} onChange={(e) => setToYearId(e.target.value)}>
                <option value="">Select target year...</option>
                {years.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.code} ({y.status})
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="mt-4 flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cloneTimetables}
                onChange={(e) => setCloneTimetables(e.target.checked)}
              />
              Clone timetables as drafts
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={cloneFees}
                onChange={(e) => setCloneFees(e.target.checked)}
              />
              Clone fee structures
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={activateTarget}
                onChange={(e) => setActivateTarget(e.target.checked)}
              />
              Activate target year immediately
            </label>
          </div>

          {preview && (
            <div className="mt-4 space-y-3 rounded-[14px] border border-line bg-paper-2/50 p-4 text-xs">
              <div className="font-semibold">
                Rollover Preview: {preview.fromYear.code} → {preview.toYear.code}
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="text-[color:var(--ink-soft)]">Active Students</div>
                  <div className="text-base font-bold">{preview.activeStudentsCount}</div>
                </div>
                <div>
                  <div className="text-[color:var(--ink-soft)]">Classes</div>
                  <div className="text-base font-bold">{preview.classesCount}</div>
                </div>
                <div>
                  <div className="text-[color:var(--ink-soft)]">Timetables to Clone</div>
                  <div className="text-base font-bold">{preview.timetablesToClone}</div>
                </div>
                <div>
                  <div className="text-[color:var(--ink-soft)]">Fee Structures to Clone</div>
                  <div className="text-base font-bold">{preview.feeStructuresToClone}</div>
                </div>
              </div>
              {preview.warnings.length > 0 && (
                <ul className="list-disc pl-4 text-amber-700">
                  {preview.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <PrimaryButton type="button" onClick={handleExecuteRollover}>
                Confirm & Execute Rollover
              </PrimaryButton>
            </div>
          )}
        </SectionCard>
      )}

      {tab === "history" && (
        <SectionCard title="Student Lifecycle Audit Log" description={`${history.length} events`}>
          <div className="overflow-x-auto rounded-[14px] border border-line">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Student</Th>
                  <Th>Event</Th>
                  <Th>Transition</Th>
                  <Th>Reason</Th>
                  <Th>By</Th>
                </tr>
              </thead>
              <tbody>
                {history.length === 0 ? (
                  <tr>
                    <Td
                      colSpan={6}
                      className="py-8 text-center text-xs text-[color:var(--ink-soft)]"
                    >
                      No lifecycle events recorded yet.
                    </Td>
                  </tr>
                ) : (
                  history.map((ev) => (
                    <tr key={ev.id}>
                      <Td className="mono text-xs">{ev.effective_date}</Td>
                      <Td className="font-semibold">
                        {ev.student_name}
                        <div className="mono text-[10px] font-normal text-[color:var(--ink-soft)]">
                          {ev.admission_no}
                        </div>
                      </Td>
                      <Td>
                        <StatusPill status="published">
                          {ev.event_type.replace(/_/g, " ")}
                        </StatusPill>
                      </Td>
                      <Td className="text-xs">
                        {ev.from_class_label ?? "—"} → {ev.to_class_label ?? "—"}
                      </Td>
                      <Td className="text-xs text-[color:var(--ink-soft)]">{ev.reason ?? "—"}</Td>
                      <Td className="text-xs">{ev.actor_name}</Td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
