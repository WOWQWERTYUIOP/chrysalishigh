import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Check, Clock, Download, FileUp, Plus, Upload, X } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import { fileVault } from "@/lib/storage/file-vault";
import {
  applyLeaveRequest,
  calculateLeaveDaysBreakdown,
  decideAttendanceCorrection,
  decideLeaveStep,
  getTodaySchoolIso,
  hrQk,
  importStaffAttendanceBatch,
  listHrLeavesAndAttendance,
  listStaffAttendance,
  markStaffAttendance,
  parseStaffAttendanceCsv,
} from "@/lib/hr-api";
import type {
  HrLeaveRequest,
  StaffAttendanceStatus,
  StoredAttachmentMeta,
} from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/attendance-leave")({
  component: HrAttendanceLeavePage,
});

const ATT_STATUSES: StaffAttendanceStatus[] = [
  "Present",
  "Late",
  "Half Day",
  "Absent",
  "On Leave",
  "Work From Home",
  "Official Duty",
  "Weekly Off",
  "Holiday",
];

function HrAttendanceLeavePage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { selectedBranchId } = useBranchScope();
  const [tab, setTab] = useState<"register" | "corrections" | "leaves">("register");
  const [attDate, setAttDate] = useState(() => getTodaySchoolIso());
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    `employee_no,date,status,check_in,check_out,device_ref\nCH-EMP-001,${getTodaySchoolIso()},Present,08:05,15:40,GATE-1`,
  );

  // Manual attendance form state
  const [markEmpId, setMarkEmpId] = useState("");
  const [markStatus, setMarkStatus] = useState<StaffAttendanceStatus>("Present");
  const [markIn, setMarkIn] = useState("08:15");
  const [markOut, setMarkOut] = useState("15:30");
  const [markNote, setMarkNote] = useState("");

  // Leave tab state
  const [statusFilter, setStatusFilter] = useState("all");
  const [newLeaveOpen, setNewLeaveOpen] = useState(false);
  const [empId, setEmpId] = useState("");
  const [leaveType, setLeaveType] = useState<HrLeaveRequest["leave_type"]>("Casual Leave");
  const [fromDate, setFromDate] = useState(() => getTodaySchoolIso());
  const [toDate, setToDate] = useState(() => getTodaySchoolIso());
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfSession, setHalfSession] = useState<"First Half" | "Second Half">("First Half");
  const [reason, setReason] = useState("");
  const [leaveAttachment, setLeaveAttachment] = useState<StoredAttachmentMeta | null>(null);

  const leavesQuery = useQuery({
    queryKey: hrQk.leaves(user?.id, selectedBranchId),
    queryFn: () => listHrLeavesAndAttendance({ userId: user?.id, branchId: selectedBranchId }),
  });

  const attQuery = useQuery({
    queryKey: hrQk.attendance(user?.id, selectedBranchId, attDate),
    queryFn: () => listStaffAttendance({ branchId: selectedBranchId, date: attDate }),
  });

  const markMut = useMutation({
    mutationFn: (vars: Parameters<typeof markStaffAttendance>[0]) => markStaffAttendance(vars),
    onSuccess: (saved) => {
      toast.success(`Marked ${saved.status} for ${saved.date}.`);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const csvMut = useMutation({
    mutationFn: async () => {
      const parsed = parseStaffAttendanceCsv(csvText);
      if (parsed.rows.length === 0) {
        throw new Error(parsed.parseErrors[0] ?? "No valid rows found in CSV.");
      }
      const res = await importStaffAttendanceBatch(parsed.rows, "csv_import");
      return { ...res, parseErrors: parsed.parseErrors };
    },
    onSuccess: (res) => {
      toast.success(`Imported ${res.imported} new, ${res.updated} updated log(s).`);
      if (res.errors.length || res.parseErrors.length) {
        toast.warning([...res.parseErrors, ...res.errors].slice(0, 2).join(" · "));
      }
      setCsvOpen(false);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decideCorrMut = useMutation({
    mutationFn: (vars: { id: string; decision: "approved" | "declined" }) =>
      decideAttendanceCorrection({
        id: vars.id,
        decision: vars.decision,
        reviewer_note: vars.decision === "approved" ? "Regularized via HR" : "Declined by HR",
      }),
    onSuccess: (_d, vars) => {
      toast.success(`Correction request ${vars.decision}.`);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decideStepMut = useMutation({
    mutationFn: (vars: { id: string; step: "manager" | "hr"; decision: "approved" | "declined" }) =>
      decideLeaveStep({
        id: vars.id,
        step: vars.step,
        decision: vars.decision,
        note: `${vars.step.toUpperCase()} ${vars.decision} via HR Console`,
      }),
    onSuccess: (_d, vars) => {
      toast.success(`Leave ${vars.step} step ${vars.decision}.`);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const createLeaveMut = useMutation({
    mutationFn: () => {
      const targetEmp = empId || leavesQuery.data?.employees[0]?.id || "";
      return applyLeaveRequest({
        employee_id: targetEmp,
        leave_type: leaveType,
        from_date: fromDate,
        to_date: toDate,
        is_half_day: isHalfDay,
        half_day_session: isHalfDay ? halfSession : null,
        reason,
        attachment: leaveAttachment,
      });
    },
    onSuccess: (created) => {
      toast.success(
        `Leave request submitted (${created.days}d${created.lwp_days ? ` · ${created.lwp_days}d LWP` : ""}).`,
      );
      qc.invalidateQueries({ queryKey: ["hr"] });
      setNewLeaveOpen(false);
      setReason("");
      setLeaveAttachment(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const employees = useMemo(() => leavesQuery.data?.employees ?? [], [leavesQuery.data?.employees]);
  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const branchMap = new Map((leavesQuery.data?.branches ?? []).map((b) => [b.id, b]));
  const dayLogsByEmp = new Map((attQuery.data?.logs ?? []).map((l) => [l.employee_id, l]));
  const corrections = attQuery.data?.corrections ?? [];
  const pendingCorrections = corrections.filter((c) => c.status === "pending");
  const leaves = (leavesQuery.data?.leaves ?? []).filter(
    (l) => statusFilter === "all" || l.status === statusFilter,
  );
  const pendingLeaves = (leavesQuery.data?.leaves ?? []).filter((l) => l.status === "pending");

  // Live preview of leave breakdown with holiday & weekly-off exclusion
  const leavePreview = useMemo(() => {
    const targetEmp = empMap.get(empId || employees[0]?.id || "");
    if (!targetEmp || !fromDate || !toDate) return { ok: false as const, text: "" };
    try {
      const res = calculateLeaveDaysBreakdown({
        branchId: targetEmp.branch_id,
        fromDate,
        toDate,
        isHalfDay,
      });
      return {
        ok: true as const,
        text: `${res.totalDays} payable/working day(s) · Excluded ${res.excludedHolidays} holiday(s) & ${res.excludedWeeklyOffs} weekly off(s)`,
      };
    } catch (err) {
      return { ok: false as const, text: err instanceof Error ? err.message : "Invalid range" };
    }
  }, [empId, employees, empMap, fromDate, toDate, isHalfDay]);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Attendance & Leave Engine"
        title="Staff Attendance, CSV Import & Multi-Step Leave"
        description="Maintain daily attendance registers, import CSV/biometric logs, process regularizations, and manage holiday-aware leave workflows."
        actions={
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => setCsvOpen((o) => !o)}>
              <Upload className="h-4 w-4" />
              CSV / Device Import
            </GhostButton>
            <PrimaryButton
              onClick={() => {
                setTab("leaves");
                setNewLeaveOpen((o) => !o);
              }}
            >
              <Plus className="h-4 w-4" />
              Apply Staff Leave
            </PrimaryButton>
          </div>
        }
      />

      {csvOpen && (
        <SectionCard
          className="mb-6"
          title="Attendance CSV / Device Adapter Import"
          description="Exchange interface for biometric/RFID CSV exports (employee_no,date,status,check_in,check_out,device_ref). No hardware data is fabricated."
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-[12px] border border-line bg-paper-2 px-3 py-2 text-xs font-medium hover:border-[color:var(--signal)]">
                <FileUp className="h-4 w-4 text-[color:var(--signal)]" />
                <span>Load .csv file</span>
                <input
                  type="file"
                  accept=".csv,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setCsvText(await f.text());
                  }}
                />
              </label>
            </div>
            <Field label="CSV Payload">
              <TextArea
                className="mono min-h-28 text-xs"
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
              />
            </Field>
            <div className="flex gap-2">
              <PrimaryButton
                type="button"
                loading={csvMut.isPending}
                onClick={() => csvMut.mutate()}
              >
                Import Attendance Batch
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setCsvOpen(false)}>
                Close
              </GhostButton>
            </div>
          </div>
        </SectionCard>
      )}

      {newLeaveOpen && (
        <SectionCard className="mb-6" title="Submit Leave Request (Holiday & Weekly-Off Excluded)">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              createLeaveMut.mutate();
            }}
          >
            <Field label="Employee" required>
              <Select
                value={empId || employees[0]?.id || ""}
                onChange={(e) => setEmpId(e.target.value)}
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.employee_no})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Leave Category">
              <Select
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as HrLeaveRequest["leave_type"])}
              >
                {(leavesQuery.data?.config?.leave_categories ?? []).map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name} ({cat.paid_leave ? "Paid" : "LWP"})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Half-Day Option">
              <div className="flex items-center gap-2 pt-2">
                <label className="inline-flex items-center gap-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={isHalfDay}
                    onChange={(e) => setIsHalfDay(e.target.checked)}
                  />
                  Half-day (0.5d)
                </label>
                {isHalfDay && (
                  <Select
                    value={halfSession}
                    onChange={(e) => setHalfSession(e.target.value as "First Half" | "Second Half")}
                    className="h-8 py-1 text-xs"
                  >
                    <option value="First Half">First Half</option>
                    <option value="Second Half">Second Half</option>
                  </Select>
                )}
              </div>
            </Field>
            <Field label="From Date" required>
              <TextInput
                type="date"
                required
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </Field>
            <Field label="To Date" required>
              <TextInput
                type="date"
                required
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </Field>
            <Field label="Supporting Document (Optional)">
              <label className="inline-flex w-full cursor-pointer items-center gap-2 rounded-[12px] border border-line bg-paper-2 px-3 py-2 text-xs">
                <FileUp className="h-4 w-4 text-[color:var(--signal)]" />
                <span className="truncate">
                  {leaveAttachment ? leaveAttachment.name : "Attach medical / duty proof"}
                </span>
                <input
                  type="file"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      setLeaveAttachment(await fileVault.saveFile(f, "hr-leave-docs"));
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Upload failed");
                    }
                  }}
                />
              </label>
            </Field>
            <div className="sm:col-span-3">
              <div
                className={`rounded-[10px] border px-3 py-2 text-xs ${
                  leavePreview.ok
                    ? "border-[color:var(--signal)]/30 bg-[color:var(--signal-soft)] text-[color:var(--signal)]"
                    : "border-destructive/30 bg-destructive/5 text-destructive"
                }`}
              >
                {leavePreview.text}
              </div>
            </div>
            <Field label="Reason" required className="sm:col-span-3">
              <TextInput
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Medical rest, family event, official invigilation…"
              />
            </Field>
            <div className="flex gap-2 sm:col-span-3">
              <PrimaryButton
                type="submit"
                loading={createLeaveMut.isPending}
                disabled={!leavePreview.ok}
              >
                Submit Leave Request
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setNewLeaveOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          icon={Clock}
          label="Daily Logs Recorded"
          value={attQuery.data?.logs.length ?? 0}
          hint={`For date ${attDate}`}
          tone="signal"
        />
        <StatCard
          icon={CalendarCheck}
          label="Pending Leaves"
          value={pendingLeaves.length}
          hint="Manager → HR approval flow"
          tone={pendingLeaves.length > 0 ? "ember" : "muted"}
        />
        <StatCard
          icon={CalendarCheck}
          label="Pending Regularizations"
          value={pendingCorrections.length}
          hint="Attendance correction queue"
          tone={pendingCorrections.length > 0 ? "ember" : "muted"}
        />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {(
          [
            ["register", "Daily Register & Manual Mark"],
            ["corrections", `Correction Requests (${pendingCorrections.length})`],
            ["leaves", `Leave Approvals (${pendingLeaves.length})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-full border px-4 py-1.5 text-xs font-semibold transition ${
              tab === k
                ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                : "border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {leavesQuery.isLoading || attQuery.isLoading ? (
        <LoadingRows rows={5} height={56} />
      ) : tab === "register" ? (
        <div className="space-y-6">
          <SectionCard
            title="Quick Mark Attendance"
            description="Mark or update an employee's attendance status, check-in, and check-out."
          >
            <form
              className="grid gap-3 sm:grid-cols-6"
              onSubmit={(e) => {
                e.preventDefault();
                markMut.mutate({
                  employee_id: markEmpId || employees[0]?.id || "",
                  date: attDate,
                  status: markStatus,
                  check_in: markIn || null,
                  check_out: markOut || null,
                  remarks: markNote || null,
                  source: "manual",
                });
              }}
            >
              <Field label="Employee" className="sm:col-span-2">
                <Select
                  value={markEmpId || employees[0]?.id || ""}
                  onChange={(e) => setMarkEmpId(e.target.value)}
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} ({e.employee_no})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Date">
                <TextInput
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                />
              </Field>
              <Field label="Status">
                <Select
                  value={markStatus}
                  onChange={(e) => setMarkStatus(e.target.value as StaffAttendanceStatus)}
                >
                  {ATT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="In">
                <TextInput type="time" value={markIn} onChange={(e) => setMarkIn(e.target.value)} />
              </Field>
              <Field label="Out">
                <TextInput
                  type="time"
                  value={markOut}
                  onChange={(e) => setMarkOut(e.target.value)}
                />
              </Field>
              <Field label="Remarks" className="sm:col-span-4">
                <TextInput
                  value={markNote}
                  onChange={(e) => setMarkNote(e.target.value)}
                  placeholder="Optional shift / duty note"
                />
              </Field>
              <div className="flex items-end sm:col-span-2">
                <PrimaryButton type="submit" loading={markMut.isPending} className="w-full">
                  Save Log
                </PrimaryButton>
              </div>
            </form>
          </SectionCard>

          <SectionCard
            title={`Staff Register · ${attDate}`}
            description="Shows actual recorded attendance logs only — unmarked staff display 'Unmarked'."
            actions={
              <TextInput
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="h-9 w-40 py-1 text-xs"
              />
            }
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th>Branch</Th>
                    <Th>Status</Th>
                    <Th>In / Out</Th>
                    <Th>Hours</Th>
                    <Th>Source</Th>
                    <Th className="text-right">Quick Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((e) => {
                    const log = dayLogsByEmp.get(e.id);
                    const br = branchMap.get(e.branch_id);
                    return (
                      <tr key={e.id}>
                        <Td>
                          <div className="font-semibold">{e.full_name}</div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {e.employee_no} · {e.category ?? "Teaching"}
                          </div>
                        </Td>
                        <Td className="text-xs">{br?.code ?? e.branch_id}</Td>
                        <Td>
                          <StatusPill
                            status={
                              !log
                                ? "draft"
                                : log.status === "Present"
                                  ? "present"
                                  : log.status === "Late"
                                    ? "late"
                                    : log.status === "Absent"
                                      ? "absent"
                                      : "leave"
                            }
                          >
                            {log?.status ?? "Unmarked"}
                          </StatusPill>
                        </Td>
                        <Td className="mono text-xs">
                          {log?.check_in ?? "—"} → {log?.check_out ?? "—"}
                        </Td>
                        <Td className="mono text-xs">
                          {log?.working_hours != null ? `${log.working_hours}h` : "—"}
                        </Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {log?.source ?? "—"}
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex gap-1.5">
                            <GhostButton
                              type="button"
                              className="px-2.5 py-1 text-xs"
                              onClick={() =>
                                markMut.mutate({
                                  employee_id: e.id,
                                  date: attDate,
                                  status: "Present",
                                  check_in: "08:00",
                                  check_out: "15:30",
                                })
                              }
                            >
                              Present
                            </GhostButton>
                            <GhostButton
                              type="button"
                              className="px-2.5 py-1 text-xs text-destructive"
                              onClick={() =>
                                markMut.mutate({
                                  employee_id: e.id,
                                  date: attDate,
                                  status: "Absent",
                                })
                              }
                            >
                              Absent
                            </GhostButton>
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>
        </div>
      ) : tab === "corrections" ? (
        <SectionCard
          title="Attendance Regularization Queue"
          description="Approving updates the employee's attendance log and recalculated summary."
          bodyClassName="p-0 sm:p-0"
        >
          {corrections.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No correction requests"
                description="Staff regularization requests appear here."
              />
            </div>
          ) : (
            <TableWrap>
              <table className="w-full min-w-[740px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th>Date & Requested</Th>
                    <Th>Reason</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Decision</Th>
                  </tr>
                </thead>
                <tbody>
                  {corrections.map((c) => {
                    const emp = empMap.get(c.employee_id);
                    return (
                      <tr key={c.id}>
                        <Td>
                          <div className="font-semibold">{emp?.full_name ?? "Employee"}</div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {emp?.employee_no ?? ""}
                          </div>
                        </Td>
                        <Td className="text-xs">
                          <div className="mono font-medium">{c.date}</div>
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            {c.requested_status} · {c.requested_check_in ?? "—"} →{" "}
                            {c.requested_check_out ?? "—"}
                          </div>
                        </Td>
                        <Td className="max-w-xs text-xs text-[color:var(--ink-soft)]">
                          {c.reason}
                        </Td>
                        <Td>
                          <StatusPill status={c.status}>{c.status}</StatusPill>
                        </Td>
                        <Td className="text-right">
                          {c.status === "pending" ? (
                            <div className="inline-flex gap-1.5">
                              <PrimaryButton
                                type="button"
                                className="px-2.5 py-1 text-xs"
                                onClick={() =>
                                  decideCorrMut.mutate({ id: c.id, decision: "approved" })
                                }
                              >
                                Approve
                              </PrimaryButton>
                              <GhostButton
                                type="button"
                                className="px-2.5 py-1 text-xs text-destructive"
                                onClick={() =>
                                  decideCorrMut.mutate({ id: c.id, decision: "declined" })
                                }
                              >
                                Decline
                              </GhostButton>
                            </div>
                          ) : (
                            <span className="text-xs text-[color:var(--ink-soft)]">
                              {c.reviewed_by ?? "Reviewed"}
                            </span>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          )}
        </SectionCard>
      ) : (
        <SectionCard
          title="Multi-Step Leave Approvals (Manager → HR)"
          description="Manager endorsement precedes HR final approval, automatically adjusting paid balances & LWP days."
          actions={
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 w-40 py-1 text-xs"
            >
              <option value="all">All Requests</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="declined">Declined</option>
              <option value="withdrawn">Withdrawn</option>
            </Select>
          }
          bodyClassName="p-0 sm:p-0"
        >
          {leaves.length === 0 ? (
            <div className="p-6">
              <EmptyState title="No leave requests" description="No requests match this filter." />
            </div>
          ) : (
            <TableWrap>
              <table className="w-full min-w-[820px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th>Type, Dates & LWP</Th>
                    <Th>Reason & Attachment</Th>
                    <Th>Approval Steps</Th>
                    <Th className="text-right">Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {leaves.map((req) => {
                    const emp = empMap.get(req.employee_id);
                    const br = branchMap.get(req.branch_id);
                    const mgrStatus = req.manager_status ?? "pending";
                    const hrStatus = req.hr_status ?? "pending";
                    return (
                      <tr key={req.id}>
                        <Td>
                          <div className="font-semibold">{emp?.full_name ?? "Employee"}</div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {br?.code ?? ""} · Bal: {emp?.leave_balance_days ?? "—"}d
                          </div>
                        </Td>
                        <Td>
                          <div className="text-xs font-medium">
                            {req.leave_type} · {req.days}d
                            {req.is_half_day ? ` (${req.half_day_session ?? "Half Day"})` : ""}
                          </div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {req.from_date} → {req.to_date}
                          </div>
                          {(req.lwp_days ?? 0) > 0 && (
                            <span className="mt-1 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                              LWP: {req.lwp_days}d
                            </span>
                          )}
                        </Td>
                        <Td className="max-w-[220px] text-xs text-[color:var(--ink-soft)]">
                          <div>{req.reason}</div>
                          {req.attachment && (
                            <button
                              type="button"
                              onClick={() => fileVault.downloadFile(req.attachment!)}
                              className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--signal)] hover:underline"
                            >
                              <Download className="h-3 w-3" />
                              {req.attachment.name}
                            </button>
                          )}
                        </Td>
                        <Td className="text-xs">
                          <div className="flex flex-col gap-1">
                            <StatusPill status={req.status}>{req.status}</StatusPill>
                            <span className="text-[11px] text-[color:var(--ink-soft)]">
                              Mgr: {mgrStatus} · HR: {hrStatus}
                            </span>
                          </div>
                        </Td>
                        <Td className="text-right">
                          {req.status === "pending" ? (
                            <div className="flex flex-wrap justify-end gap-1.5">
                              {mgrStatus === "pending" && (
                                <GhostButton
                                  type="button"
                                  disabled={decideStepMut.isPending}
                                  onClick={() =>
                                    decideStepMut.mutate({
                                      id: req.id,
                                      step: "manager",
                                      decision: "approved",
                                    })
                                  }
                                  className="px-2.5 py-1 text-xs"
                                >
                                  Mgr Endorse
                                </GhostButton>
                              )}
                              <button
                                type="button"
                                disabled={decideStepMut.isPending}
                                onClick={() =>
                                  decideStepMut.mutate({
                                    id: req.id,
                                    step: "hr",
                                    decision: "approved",
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-[10px] bg-[color:var(--signal)] px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                              >
                                <Check className="h-3.5 w-3.5" /> HR Approve
                              </button>
                              <button
                                type="button"
                                disabled={decideStepMut.isPending}
                                onClick={() =>
                                  decideStepMut.mutate({
                                    id: req.id,
                                    step: "hr",
                                    decision: "declined",
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-[10px] border border-line px-2.5 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10"
                              >
                                <X className="h-3.5 w-3.5" /> Decline
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-[color:var(--ink-soft)]">
                              {req.reviewed_by ?? "Finalised"}
                            </span>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          )}
        </SectionCard>
      )}
    </div>
  );
}
