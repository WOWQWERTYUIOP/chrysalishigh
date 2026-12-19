import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Award,
  Briefcase,
  CalendarCheck,
  Clock,
  Download,
  FileText,
  GraduationCap,
  History,
  IndianRupee,
  LogIn,
  LogOut,
  Plus,
  Printer,
  ShieldCheck,
  Upload,
  User,
} from "lucide-react";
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
import { fileVault } from "@/lib/storage/file-vault";
import type { StaffAppraisal } from "@/lib/storage/types";
import {
  applyLeaveRequest,
  buildPrintablePayslipHtml,
  calculateLeaveDaysBreakdown,
  getEmployeeSelfServiceBundle,
  getLeaveRemainingDays,
  hrQk,
  recordSelfAttendanceCheckInOut,
  saveEmployeeDocument,
  submitAttendanceCorrection,
  submitSelfAppraisal,
  withdrawLeaveRequest,
} from "@/lib/hr-api";
import type { StaffAttendanceStatus, StoredAttachmentMeta } from "@/lib/storage/types";

type SelfServiceTab = "overview" | "attendance" | "leaves" | "payslips" | "documents" | "growth";

export function EmployeeSelfServiceWorkspace({
  title = "Employee Self-Service & Profile",
  subtitle = "View your employment record, attendance punches, leave balances, payslips, documents, and performance reviews.",
}: {
  title?: string;
  subtitle?: string;
}) {
  const { user, roles } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<SelfServiceTab>("overview");
  const [corrOpen, setCorrOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [docOpen, setDocOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<{ title: string; html: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: hrQk.selfService(user?.id),
    queryFn: () => getEmployeeSelfServiceBundle({ userId: user?.id, roles }),
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["hr"] });
  };

  const punchMut = useMutation({
    mutationFn: (action: "check_in" | "check_out") =>
      recordSelfAttendanceCheckInOut({ action }, { userId: user?.id, roles }),
    onSuccess: (log) => {
      toast.success(
        log.check_out
          ? `Checked out at ${log.check_out} (${log.working_hours ?? 0} hrs)`
          : `Checked in at ${log.check_in}`,
      );
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const withdrawMut = useMutation({
    mutationFn: (leaveId: string) => withdrawLeaveRequest(leaveId, { userId: user?.id, roles }),
    onSuccess: () => {
      toast.success("Leave request withdrawn and balance restored.");
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) {
    return <LoadingRows rows={5} height={72} />;
  }

  if (!data?.employee) {
    return (
      <SectionCard title={title} description={subtitle}>
        <EmptyState
          icon={User}
          title="No linked HR employee master record"
          description="Your portal login does not currently map to an employee record in hr_employees. Ask HR Operations to link your official email to your Employee ID to unlock self-service attendance, leave, and payslips."
        />
      </SectionCard>
    );
  }

  const emp = data.employee;
  const totalLeaveRemaining = data.leaveBalances
    .filter((b) => b.leave_code !== "LWP")
    .reduce((s, b) => s + getLeaveRemainingDays(b), 0);
  const overdueTraining = data.trainingRecords.filter((r) => r.status === "overdue").length;

  return (
    <div className="space-y-6">
      <div className="rounded-[20px] border border-line bg-paper p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <span className="mono text-[10px] uppercase tracking-[0.16em] text-[color:var(--signal)]">
              {emp.employee_no} · {emp.category ?? "Staff"}
            </span>
            <h2 className="mt-1 text-xl font-bold tracking-tight">{emp.full_name}</h2>
            <p className="text-xs text-[color:var(--ink-soft)]">
              {data.designation?.title ?? "Staff Member"} · {data.department?.name ?? "Department"}{" "}
              · {data.branch?.name.replace("Chrysalis High · ", "") ?? "Campus"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              status={
                emp.status === "active"
                  ? "approved"
                  : emp.status === "on_leave"
                    ? "leave"
                    : "pending"
              }
            >
              {emp.status.replace(/_/g, " ")}
            </StatusPill>
            <GhostButton
              type="button"
              onClick={() => punchMut.mutate("check_in")}
              disabled={punchMut.isPending || Boolean(data.todayLog?.check_in)}
              className="text-xs"
            >
              <LogIn className="h-3.5 w-3.5" />
              {data.todayLog?.check_in ? `In ${data.todayLog.check_in}` : "Check In Today"}
            </GhostButton>
            <PrimaryButton
              type="button"
              onClick={() => punchMut.mutate("check_out")}
              loading={punchMut.isPending}
              disabled={!data.todayLog?.check_in || Boolean(data.todayLog?.check_out)}
              className="text-xs"
            >
              <LogOut className="h-3.5 w-3.5" />
              {data.todayLog?.check_out ? `Out ${data.todayLog.check_out}` : "Check Out"}
            </PrimaryButton>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
          {(
            [
              ["overview", "Profile & Timeline"],
              ["attendance", "Attendance & Regularization"],
              ["leaves", "Leave Balances & Apply"],
              ["payslips", "Payslips & Compensation"],
              ["documents", "HR Documents"],
              ["growth", "Appraisals & Training"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-[10px] px-3 py-1.5 text-xs font-medium transition ${
                tab === id
                  ? "bg-[color:var(--signal)] text-white"
                  : "border border-line bg-paper-2 text-[color:var(--ink-soft)] hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          icon={Clock}
          label="Computed Attendance"
          value={data.attendancePct !== null ? `${data.attendancePct}%` : "No Logs"}
          hint={
            data.todayLog
              ? `Today (${data.today}): ${data.todayLog.status}`
              : `Today (${data.today}): Not punched`
          }
          tone="signal"
        />
        <StatCard
          icon={CalendarCheck}
          label="Leave Balance"
          value={`${totalLeaveRemaining}d`}
          hint={`${data.leaves.filter((l) => l.status === "pending").length} pending request(s)`}
          tone="signal"
        />
        <StatCard
          icon={IndianRupee}
          label="Payslips Available"
          value={data.payslips.length}
          hint="Finalised & Paid runs only"
          tone="muted"
        />
        <StatCard
          icon={GraduationCap}
          label="Documents & Training"
          value={`${data.documents.length} docs`}
          hint={`${overdueTraining} overdue training · ${data.appraisals.length} reviews`}
          tone={overdueTraining > 0 ? "ember" : "muted"}
        />
      </div>

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard
            title="Employment Master Record"
            description="Read-only HR details synced across Chrysalis Connect."
          >
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <InfoTile label="Employee ID" value={emp.employee_no} />
              <InfoTile label="Official Email" value={emp.email} />
              <InfoTile label="Phone" value={emp.phone} />
              <InfoTile label="Employment Type" value={emp.employment_type} />
              <InfoTile label="Joining Date" value={emp.joining_date} />
              <InfoTile label="Reporting Manager" value={emp.reporting_manager} />
              <InfoTile label="Qualification" value={emp.qualification} />
              <InfoTile
                label="Bank Account (Masked)"
                value={
                  emp.bank_account_masked
                    ? `${emp.bank_account_masked} (${emp.bank_ifsc ?? "—"})`
                    : "Not configured"
                }
              />
            </dl>
            {emp.emergency_contact && (
              <div className="mt-4 rounded-[12px] border border-line bg-paper-2 p-3 text-xs">
                <div className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Emergency Contact
                </div>
                <div className="mt-1 font-medium">
                  {emp.emergency_contact.name} ({emp.emergency_contact.relation}) ·{" "}
                  {emp.emergency_contact.phone}
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Employment History Timeline"
            description="Append-only milestones, transfers, confirmations, and compensation revisions."
          >
            {data.history.length === 0 ? (
              <EmptyState icon={History} title="No employment history entries yet" />
            ) : (
              <ul className="space-y-3">
                {data.history.slice(0, 8).map((h) => (
                  <li
                    key={h.id}
                    className="rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">{h.title}</span>
                      <span className="mono text-[10px] text-[color:var(--ink-soft)]">
                        {h.effective_date}
                      </span>
                    </div>
                    <p className="mt-1 text-[color:var(--ink-soft)]">{h.details}</p>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {tab === "attendance" && (
        <div className="space-y-6">
          <SectionCard
            title="My Attendance Log & Regularization"
            description="Daily check-in/out records and correction requests submitted to HR."
            actions={
              <PrimaryButton type="button" onClick={() => setCorrOpen(true)} className="text-xs">
                <Plus className="h-3.5 w-3.5" /> Request Correction
              </PrimaryButton>
            }
            bodyClassName="p-0 sm:p-0"
          >
            {data.recentLogs.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={Clock}
                  title="No attendance logs recorded yet"
                  description="Use Check In Today above or ask Campus Admin/HR to import attendance."
                />
              </div>
            ) : (
              <TableWrap>
                <table className="w-full min-w-[640px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Status</Th>
                      <Th>Check In</Th>
                      <Th>Check Out</Th>
                      <Th>Hours</Th>
                      <Th>Source</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentLogs.map((log) => (
                      <tr key={log.id}>
                        <Td className="mono text-xs">{log.date}</Td>
                        <Td>
                          <StatusPill
                            status={
                              log.status === "Present" ||
                              log.status === "Work From Home" ||
                              log.status === "Official Duty"
                                ? "present"
                                : log.status === "Absent"
                                  ? "absent"
                                  : "late"
                            }
                          >
                            {log.status}
                          </StatusPill>
                        </Td>
                        <Td className="mono text-xs">{log.check_in ?? "—"}</Td>
                        <Td className="mono text-xs">{log.check_out ?? "—"}</Td>
                        <Td className="mono text-xs">
                          {log.working_hours != null ? `${log.working_hours}h` : "—"}
                        </Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {log.source.replace(/_/g, " ")}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>

          <SectionCard
            title="My Correction Requests"
            description="Track HR approval on submitted punch regularizations."
          >
            {data.corrections.length === 0 ? (
              <EmptyState title="No correction requests submitted" />
            ) : (
              <ul className="space-y-2">
                {data.corrections.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-line bg-paper-2/40 px-4 py-3 text-xs"
                  >
                    <div>
                      <span className="mono font-semibold">{c.date}</span> · Requested{" "}
                      <strong>{c.requested_status}</strong> ({c.requested_check_in ?? "—"}–
                      {c.requested_check_out ?? "—"})
                      <div className="mt-0.5 text-[color:var(--ink-soft)]">{c.reason}</div>
                    </div>
                    <StatusPill status={c.status}>{c.status}</StatusPill>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {tab === "leaves" && (
        <div className="space-y-6">
          <SectionCard
            title="Leave Entitlements & Balances"
            description="Policy-configured categories for the current academic year."
            actions={
              <PrimaryButton type="button" onClick={() => setLeaveOpen(true)} className="text-xs">
                <Plus className="h-3.5 w-3.5" /> Apply for Leave
              </PrimaryButton>
            }
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {data.leaveBalances.map((b) => (
                <div
                  key={b.id}
                  className="rounded-[14px] border border-line bg-paper-2/50 p-3.5 text-xs"
                >
                  <div className="mono text-[10px] uppercase tracking-wider text-[color:var(--signal)]">
                    {b.leave_code}
                  </div>
                  <div className="mt-0.5 font-semibold">{b.leave_name}</div>
                  <div className="mono mt-2 text-lg font-bold">
                    {getLeaveRemainingDays(b)}d{" "}
                    <span className="text-[11px] font-normal text-[color:var(--ink-soft)]">
                      avail
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                    Used {b.used_days}d · Pending {b.pending_days}d
                    {b.lwp_days > 0 ? ` · LWP ${b.lwp_days}d` : ""}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="My Leave History"
            description="Withdraw pending requests or download supporting attachments."
          >
            {data.leaves.length === 0 ? (
              <EmptyState title="No leave requests submitted" />
            ) : (
              <ul className="space-y-3">
                {data.leaves.map((l) => (
                  <li
                    key={l.id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-[14px] border border-line bg-paper-2/40 p-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm">{l.leave_type}</span>
                        <StatusPill status={l.status}>{l.status}</StatusPill>
                        {l.is_half_day && (
                          <span className="rounded-full border border-line bg-paper px-2 py-0.5 text-[10px]">
                            Half Day ({l.half_day_session})
                          </span>
                        )}
                        {(l.lwp_days ?? 0) > 0 && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                            LWP: {l.lwp_days}d
                          </span>
                        )}
                      </div>
                      <div className="mono text-[color:var(--ink-soft)]">
                        {l.from_date} → {l.to_date} ({l.days} working day(s))
                      </div>
                      <p className="text-[color:var(--ink-soft)]">{l.reason}</p>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        Manager: <strong>{l.manager_status ?? "pending"}</strong> · HR:{" "}
                        <strong>{l.hr_status ?? l.status}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {l.attachment && (
                        <GhostButton
                          type="button"
                          onClick={() => fileVault.downloadFile(l.attachment!)}
                          className="px-2.5 py-1 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Attachment
                        </GhostButton>
                      )}
                      {l.status === "pending" && (
                        <GhostButton
                          type="button"
                          disabled={withdrawMut.isPending}
                          onClick={() => withdrawMut.mutate(l.id)}
                          className="px-2.5 py-1 text-xs text-destructive"
                        >
                          Withdraw
                        </GhostButton>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {tab === "payslips" && (
        <div className="space-y-6">
          <SectionCard
            title="My Compensation Structure (Read-Only)"
            description="Only visible to you and authorised Payroll/HR admins."
          >
            {!data.compProfile ? (
              <p className="text-xs text-[color:var(--ink-soft)]">
                Detailed salary component structure has not been published for your profile yet.
                Configured monthly CTC reference: ₹{emp.monthly_ctc_inr.toLocaleString("en-IN")}.
              </p>
            ) : (
              <div className="space-y-3">
                {data.compProfile.is_sample && !data.compProfile.school_approved && (
                  <div className="rounded-[12px] border border-amber-500/30 bg-amber-500/5 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200">
                    Sample structure pending school-approved compensation policy sign-off.
                  </div>
                )}
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <InfoTile
                    label="Gross Monthly"
                    value={`₹${data.compProfile.gross_monthly_inr.toLocaleString("en-IN")}`}
                  />
                  <InfoTile
                    label="Deductions"
                    value={`₹${data.compProfile.total_deductions_inr.toLocaleString("en-IN")}`}
                  />
                  <InfoTile
                    label="Net Monthly"
                    value={`₹${data.compProfile.net_monthly_inr.toLocaleString("en-IN")}`}
                  />
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="My Published Payslips"
            description="Generated exclusively from Finalised or Paid payroll runs."
          >
            {data.payslips.length === 0 ? (
              <EmptyState
                icon={Briefcase}
                title="No finalized payslips available yet"
                description="Payslips appear here automatically once HR/CEO finalises a monthly payroll run."
              />
            ) : (
              <div className="space-y-3">
                {data.payslips.map(({ run, item }) => {
                  const html = buildPrintablePayslipHtml({
                    employee: emp,
                    departmentName: data.department?.name ?? "Department",
                    designationTitle: data.designation?.title ?? "Staff",
                    branchName: data.branch?.name ?? "Chrysalis High",
                    run,
                    item,
                  });
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/40 p-4 text-xs"
                    >
                      <div>
                        <div className="text-sm font-semibold">
                          {run.period_label} · <span className="mono">{run.run_code}</span>
                        </div>
                        <div className="mt-1 text-[color:var(--ink-soft)]">
                          Payable {item.payable_days}/{item.working_days}d · Gross ₹
                          {item.gross_pay_inr.toLocaleString("en-IN")} · Deductions ₹
                          {item.total_deductions_inr.toLocaleString("en-IN")} ·{" "}
                          <strong className="text-foreground">
                            Net ₹{item.net_pay_inr.toLocaleString("en-IN")}
                          </strong>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill status={run.status === "Paid" ? "approved" : "final"}>
                          {run.status}
                        </StatusPill>
                        <GhostButton
                          type="button"
                          onClick={() =>
                            setPreviewHtml({
                              title: `Payslip · ${run.period_label}`,
                              html,
                            })
                          }
                          className="px-3 py-1.5 text-xs"
                        >
                          <Printer className="h-3.5 w-3.5" /> View / Print
                        </GhostButton>
                        <PrimaryButton
                          type="button"
                          onClick={() => {
                            const blob = new Blob([html], { type: "text/html;charset=utf-8" });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `payslip-${emp.employee_no}-${item.pay_month}.html`;
                            a.click();
                            setTimeout(() => URL.revokeObjectURL(url), 1000);
                          }}
                          className="px-3 py-1.5 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Download
                        </PrimaryButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {tab === "documents" && (
        <SectionCard
          title="My HR Documents & Verification Status"
          description="Upload ID proof, qualifications, certificates, or licences directly to the IndexedDB file vault."
          actions={
            <PrimaryButton type="button" onClick={() => setDocOpen(true)} className="text-xs">
              <Upload className="h-3.5 w-3.5" /> Upload Document
            </PrimaryButton>
          }
        >
          {data.documents.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No HR documents uploaded yet"
              description="Upload your degree, B.Ed certificate, ID proof, or medical clearance for HR verification."
            />
          ) : (
            <div className="space-y-3">
              {data.documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/40 p-4 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm">{doc.title}</span>
                      <StatusPill
                        status={
                          doc.verification_status === "verified"
                            ? "approved"
                            : doc.verification_status === "rejected"
                              ? "declined"
                              : "pending"
                        }
                      >
                        {doc.verification_status}
                      </StatusPill>
                    </div>
                    <div className="mt-1 text-[color:var(--ink-soft)]">
                      {doc.category}
                      {doc.document_no ? ` · No: ${doc.document_no}` : ""}
                      {doc.expiry_date ? ` · Expires ${doc.expiry_date}` : ""}
                    </div>
                  </div>
                  <GhostButton
                    type="button"
                    onClick={() => fileVault.downloadFile(doc.file)}
                    className="px-3 py-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Download
                  </GhostButton>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {tab === "growth" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <SelfAppraisalCard
            employeeId={emp.id}
            cycles={data.config.appraisal_cycles}
            appraisals={data.appraisals}
            onSaved={invalidateAll}
          />
          <SectionCard
            title="Assigned Training & Compliance"
            description="Mandatory school workshops, safety sessions, and certifications."
          >
            {data.trainingRecords.length === 0 ? (
              <EmptyState icon={ShieldCheck} title="No training enrollments assigned" />
            ) : (
              <ul className="space-y-3">
                {data.trainingRecords.map((rec) => {
                  const prog = data.trainingPrograms.find((p) => p.id === rec.program_id);
                  return (
                    <li
                      key={rec.id}
                      className="rounded-[12px] border border-line bg-paper-2/40 p-3.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-sm">
                            {prog?.title ?? "Training Program"}
                          </div>
                          <div className="mt-0.5 text-[color:var(--ink-soft)]">
                            {prog?.category ?? "PD"} · {prog?.duration_hours ?? 0}h ·{" "}
                            {prog?.mandatory ? "Mandatory" : "Optional"}
                          </div>
                        </div>
                        <StatusPill
                          status={
                            rec.status === "completed"
                              ? "approved"
                              : rec.status === "overdue"
                                ? "absent"
                                : "pending"
                          }
                        >
                          {rec.status}
                        </StatusPill>
                      </div>
                      {prog?.due_date && (
                        <div className="mono mt-1.5 text-[11px] text-[color:var(--ink-soft)]">
                          Due: {prog.due_date}
                          {rec.completed_on ? ` · Completed: ${rec.completed_on}` : ""}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {corrOpen && (
        <CorrectionRequestModal
          employeeId={emp.id}
          defaultDate={data.today}
          onClose={() => setCorrOpen(false)}
          onSubmitted={() => {
            setCorrOpen(false);
            invalidateAll();
          }}
        />
      )}

      {leaveOpen && (
        <SelfLeaveModal
          employeeId={emp.id}
          branchId={emp.branch_id}
          leaveCategories={data.config.leave_categories.filter((c) => c.active)}
          onClose={() => setLeaveOpen(false)}
          onSubmitted={() => {
            setLeaveOpen(false);
            invalidateAll();
          }}
        />
      )}

      {docOpen && (
        <SelfDocUploadModal
          employeeId={emp.id}
          categories={data.config.document_categories}
          onClose={() => setDocOpen(false)}
          onSubmitted={() => {
            setDocOpen(false);
            invalidateAll();
          }}
        />
      )}

      {previewHtml && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setPreviewHtml(null)}
        >
          <div
            className="flex h-[85dvh] w-full max-w-3xl flex-col rounded-[20px] border border-line bg-paper p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{previewHtml.title}</h3>
              <GhostButton type="button" onClick={() => setPreviewHtml(null)} className="text-xs">
                Close
              </GhostButton>
            </div>
            <iframe
              title={previewHtml.title}
              srcDoc={previewHtml.html}
              className="w-full flex-1 rounded-[12px] border border-line bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function InfoTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] border border-line bg-paper-2/50 px-3 py-2.5">
      <dt className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
        {label}
      </dt>
      <dd className="mt-0.5 truncate font-semibold text-foreground">{value}</dd>
    </div>
  );
}

function CorrectionRequestModal({
  employeeId,
  defaultDate,
  onClose,
  onSubmitted,
}: {
  employeeId: string;
  defaultDate: string;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const { user, roles } = useAuth();
  const [date, setDate] = useState(defaultDate);
  const [status, setStatus] = useState<StaffAttendanceStatus>("Present");
  const [checkIn, setCheckIn] = useState("08:00");
  const [checkOut, setCheckOut] = useState("15:30");
  const [reason, setReason] = useState("");

  const mut = useMutation({
    mutationFn: () =>
      submitAttendanceCorrection(
        {
          employee_id: employeeId,
          date,
          requested_status: status,
          requested_check_in: checkIn || null,
          requested_check_out: checkOut || null,
          reason,
        },
        { userId: user?.id, roles },
      ),
    onSuccess: () => {
      toast.success("Attendance correction submitted to HR.");
      onSubmitted();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold">Request Attendance Regularization</h3>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date" required>
              <TextInput
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Requested Status" required>
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as StaffAttendanceStatus)}
              >
                <option value="Present">Present</option>
                <option value="Half Day">Half Day</option>
                <option value="Official Duty">Official Duty</option>
                <option value="Work From Home">Work From Home</option>
              </Select>
            </Field>
            <Field label="Check-In (HH:mm)">
              <TextInput type="time" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
            </Field>
            <Field label="Check-Out (HH:mm)">
              <TextInput
                type="time"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Reason" required>
            <TextArea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Missed morning punch while conducting assembly duty"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <GhostButton type="button" onClick={onClose}>
              Cancel
            </GhostButton>
            <PrimaryButton type="submit" loading={mut.isPending}>
              Submit Request
            </PrimaryButton>
          </div>
        </form>
      </div>
    </div>
  );
}

function SelfLeaveModal({
  employeeId,
  branchId,
  leaveCategories,
  onClose,
  onSubmitted,
}: {
  employeeId: string;
  branchId: string;
  leaveCategories: {
    code: string;
    name: string;
    allow_half_day: boolean;
    requires_document_after_days: number | null;
  }[];
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const { user, roles } = useAuth();
  const [leaveType, setLeaveType] = useState(leaveCategories[0]?.name ?? "Casual Leave");
  const today = new Date().toISOString().slice(0, 10);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [session, setSession] = useState<"First Half" | "Second Half">("First Half");
  const [reason, setReason] = useState("");
  const [attachment, setAttachment] = useState<StoredAttachmentMeta | null>(null);
  const [uploading, setUploading] = useState(false);

  const preview = useMemo(() => {
    try {
      return {
        ok: true as const,
        ...calculateLeaveDaysBreakdown({
          branchId,
          fromDate,
          toDate,
          isHalfDay,
        }),
      };
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : "Invalid date range" };
    }
  }, [branchId, fromDate, toDate, isHalfDay]);

  const mut = useMutation({
    mutationFn: () =>
      applyLeaveRequest(
        {
          employee_id: employeeId,
          leave_type: leaveType,
          from_date: fromDate,
          to_date: toDate,
          is_half_day: isHalfDay,
          half_day_session: isHalfDay ? session : null,
          reason,
          attachment,
        },
        { userId: user?.id, roles },
      ),
    onSuccess: () => {
      toast.success("Leave request submitted for approval.");
      onSubmitted();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold">Apply for Leave</h3>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
        >
          <Field label="Leave Category" required>
            <Select value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
              {leaveCategories.map((c) => (
                <option key={c.code} value={c.name}>
                  {c.name} ({c.code})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From Date" required>
              <TextInput
                type="date"
                required
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  if (isHalfDay || toDate < e.target.value) setToDate(e.target.value);
                }}
              />
            </Field>
            <Field label="To Date" required>
              <TextInput
                type="date"
                required
                value={isHalfDay ? fromDate : toDate}
                disabled={isHalfDay}
                onChange={(e) => setToDate(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={isHalfDay}
                onChange={(e) => {
                  setIsHalfDay(e.target.checked);
                  if (e.target.checked) setToDate(fromDate);
                }}
              />
              Half-day leave (0.5 day)
            </label>
            {isHalfDay && (
              <Select
                value={session}
                onChange={(e) => setSession(e.target.value as "First Half" | "Second Half")}
                className="w-40"
              >
                <option value="First Half">First Half</option>
                <option value="Second Half">Second Half</option>
              </Select>
            )}
          </div>
          <div className="rounded-[12px] border border-line bg-paper-2/60 px-3 py-2 text-xs">
            {preview.ok ? (
              <span>
                Net Working Leave Days: <strong className="mono">{preview.totalDays}d</strong>{" "}
                (Excluded {preview.excludedHolidays} holiday(s), {preview.excludedWeeklyOffs} weekly
                off(s))
              </span>
            ) : (
              <span className="text-destructive">{preview.message}</span>
            )}
          </div>
          <Field label="Reason" required>
            <TextArea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <Field label="Supporting Document (Medical / Official Note)">
            <input
              type="file"
              className="block w-full text-xs text-[color:var(--ink-soft)]"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setUploading(true);
                try {
                  const meta = await fileVault.saveFile(file, "hr-leave-docs");
                  setAttachment(meta);
                  toast.success(`Attached ${file.name}`);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Upload failed.");
                } finally {
                  setUploading(false);
                }
              }}
            />
            {attachment && (
              <span className="mt-1 block text-[11px] text-[color:var(--signal)]">
                Attached: {attachment.name}
              </span>
            )}
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <GhostButton type="button" onClick={onClose}>
              Cancel
            </GhostButton>
            <PrimaryButton
              type="submit"
              loading={mut.isPending || uploading}
              disabled={!preview.ok}
            >
              Submit Leave Request
            </PrimaryButton>
          </div>
        </form>
      </div>
    </div>
  );
}

function SelfDocUploadModal({
  employeeId,
  categories,
  onClose,
  onSubmitted,
}: {
  employeeId: string;
  categories: string[];
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const { user, roles } = useAuth();
  const [category, setCategory] = useState(categories[0] ?? "ID Proof");
  const [title, setTitle] = useState("");
  const [docNo, setDocNo] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [fileMeta, setFileMeta] = useState<StoredAttachmentMeta | null>(null);
  const [uploading, setUploading] = useState(false);

  const mut = useMutation({
    mutationFn: () => {
      if (!fileMeta) throw new Error("Please attach a valid file first.");
      return saveEmployeeDocument(
        {
          employee_id: employeeId,
          category,
          title,
          document_no: docNo || null,
          expiry_date: expiryDate || null,
          file: fileMeta,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: () => {
      toast.success("Document uploaded for HR verification.");
      onSubmitted();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-semibold">Upload HR Document</h3>
        <form
          className="mt-4 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            mut.mutate();
          }}
        >
          <Field label="Document Category" required>
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Document Title" required>
            <TextInput
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., B.Ed Degree Certificate"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Document No (Optional)">
              <TextInput value={docNo} onChange={(e) => setDocNo(e.target.value)} />
            </Field>
            <Field label="Expiry Date (If any)">
              <TextInput
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Select File (PDF / Image / Office)" required>
            <input
              type="file"
              required
              className="block w-full text-xs text-[color:var(--ink-soft)]"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setUploading(true);
                try {
                  const meta = await fileVault.saveFile(file, "hr-employee-docs");
                  setFileMeta(meta);
                  toast.success(`Uploaded ${file.name}`);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Upload failed.");
                } finally {
                  setUploading(false);
                }
              }}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <GhostButton type="button" onClick={onClose}>
              Cancel
            </GhostButton>
            <PrimaryButton type="submit" loading={mut.isPending || uploading} disabled={!fileMeta}>
              Save Document
            </PrimaryButton>
          </div>
        </form>
      </div>
    </div>
  );
}

function SelfAppraisalCard({
  employeeId,
  cycles,
  appraisals,
  onSaved,
}: {
  employeeId: string;
  cycles: string[];
  appraisals: StaffAppraisal[];
  onSaved: () => void;
}) {
  const { user, roles } = useAuth();
  const [cycle, setCycle] = useState(cycles[0] ?? "AY 2026-27 Mid-Year");
  const [selfRating, setSelfRating] = useState("4");
  const [selfSummary, setSelfSummary] = useState("");

  const mut = useMutation({
    mutationFn: () =>
      submitSelfAppraisal(
        {
          employee_id: employeeId,
          cycle,
          self_rating: Number(selfRating) || 4,
          self_summary: selfSummary,
        },
        { userId: user?.id, roles },
      ),
    onSuccess: () => {
      toast.success("Self-appraisal submitted to your reporting manager.");
      setSelfSummary("");
      onSaved();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <SectionCard
      title="My Performance & Self-Appraisal"
      description="Submit your self-assessment for the active review cycle and inspect past reviews."
    >
      <form
        className="space-y-3 border-b border-line pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Appraisal Cycle">
            <Select value={cycle} onChange={(e) => setCycle(e.target.value)}>
              {cycles.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Self Rating (1–5)">
            <TextInput
              type="number"
              min={1}
              max={5}
              step={0.1}
              value={selfRating}
              onChange={(e) => setSelfRating(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Key Achievements & Development Goals" required>
          <TextArea
            required
            rows={2}
            value={selfSummary}
            onChange={(e) => setSelfSummary(e.target.value)}
            placeholder="Summarize milestones, classroom outcomes, or PD targets…"
          />
        </Field>
        <PrimaryButton type="submit" loading={mut.isPending} className="text-xs">
          <Award className="h-3.5 w-3.5" /> Submit Self-Appraisal
        </PrimaryButton>
      </form>

      <div className="mt-4 space-y-2.5">
        {appraisals.length === 0 ? (
          <p className="text-xs text-[color:var(--ink-soft)]">No appraisal cycles logged yet.</p>
        ) : (
          appraisals.map((a) => (
            <div key={a.id} className="rounded-[12px] border border-line bg-paper-2/40 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{a.cycle}</span>
                <StatusPill status={a.status === "completed" ? "approved" : "pending"}>
                  {a.status.replace(/_/g, " ")}
                </StatusPill>
              </div>
              <div className="mt-1 text-[color:var(--ink-soft)]">
                Self: {a.self_rating ?? "—"}/5 · Manager/Final: {a.rating}/5 ·{" "}
                <strong>{a.recommendation}</strong>
              </div>
              {a.summary && <p className="mt-1 text-[color:var(--ink-soft)]">{a.summary}</p>}
            </div>
          ))
        )}
      </div>
    </SectionCard>
  );
}
