import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Paperclip, ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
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
import {
  cancelParentLeaveRequest,
  getParentChildAttendanceAndLeave,
  parentQk,
  submitParentLeaveRequest,
} from "@/lib/parent-api";
import { fileVault } from "@/lib/storage/file-vault";
import type { ParentLeaveType } from "@/lib/storage/types";
import { useParentPortal } from "@/routes/parent-portal";

export const Route = createFileRoute("/parent-portal/attendance")({
  component: ParentAttendancePage,
});

const LEAVE_TYPES: ParentLeaveType[] = [
  "Medical Leave",
  "Family Event",
  "Personal Reason",
  "Travel",
  "Other",
];

function ParentAttendancePage() {
  const { user, roles } = useAuth();
  const qc = useQueryClient();
  const { activeChild } = useParentPortal();

  const today = new Date().toISOString().slice(0, 10);
  const [leaveType, setLeaveType] = useState<ParentLeaveType>("Medical Leave");
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [reason, setReason] = useState("");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const attQ = useQuery({
    queryKey: parentQk.attendance(user?.id, activeChild?.student.id),
    enabled: Boolean(user?.id && activeChild?.student.id),
    queryFn: () =>
      getParentChildAttendanceAndLeave(activeChild!.student.id, { userId: user?.id, roles }),
  });

  async function handleSubmitLeave(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChild || submitting) return;
    setSubmitting(true);
    try {
      const created = await submitParentLeaveRequest(
        {
          studentId: activeChild.student.id,
          leaveType,
          fromDate,
          toDate,
          reason,
          attachmentFile,
        },
        { userId: user?.id, roles },
      );
      toast.success(`Leave request ${created.request_code} submitted for approval.`);
      setReason("");
      setAttachmentFile(null);
      await qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  function handleCancel(requestId: string) {
    try {
      const cancelled = cancelParentLeaveRequest(requestId, { userId: user?.id, roles });
      toast.success(`Leave request ${cancelled.request_code} cancelled.`);
      void qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Attendance & Leave"
        title={
          activeChild
            ? `Attendance & Leave · ${activeChild.student.full_name}`
            : "Attendance & Leave Requests"
        }
        description="Reconciled class attendance register alongside parent leave applications and school approval status."
      />

      {!activeChild ? (
        <EmptyState
          icon={CalendarCheck}
          title="No active child selected"
          description="Select a linked student above to inspect attendance or apply for leave."
        />
      ) : attQ.isLoading ? (
        <LoadingRows rows={4} height={80} />
      ) : attQ.isError ? (
        <ErrorState
          message={attQ.error instanceof Error ? attQ.error.message : undefined}
          onRetry={() => void attQ.refetch()}
        />
      ) : attQ.data ? (
        <>
          {attQ.data.canViewAttendance && attQ.data.summary ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
                <StatCard
                  label="Attendance Rate"
                  value={
                    attQ.data.summary.attendancePct != null
                      ? `${attQ.data.summary.attendancePct}%`
                      : "—"
                  }
                  hint={`${attQ.data.summary.totalMarked} school days marked`}
                />
                <StatCard
                  label="Present / Late"
                  value={`${attQ.data.summary.presentCount} / ${attQ.data.summary.lateCount}`}
                  hint="Reconciled class register"
                />
                <StatCard
                  label="Absent Days"
                  value={attQ.data.summary.absentCount}
                  tone={attQ.data.summary.absentCount > 0 ? "danger" : "muted"}
                />
                <StatCard
                  label="Excused Leave Days"
                  value={attQ.data.summary.excusedCount}
                  hint="Includes approved parent leaves"
                />
              </div>

              <SectionCard
                title="Recent Attendance Register"
                description="Authoritative class teacher attendance merged with student daily records."
                bodyClassName="p-0 sm:p-0"
              >
                {attQ.data.summary.entries.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[color:var(--ink-soft)]">
                    No attendance records have been posted yet for {activeChild.student.full_name}.
                  </div>
                ) : (
                  <TableWrap>
                    <thead>
                      <tr>
                        <Th>Date</Th>
                        <Th>Status</Th>
                        <Th>Remarks</Th>
                        <Th>Source</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {attQ.data.summary.entries.slice(0, 18).map((row) => (
                        <tr key={row.date}>
                          <Td className="mono text-xs tabular-nums">{row.date}</Td>
                          <Td>
                            <StatusPill
                              status={
                                row.status === "excused"
                                  ? "leave"
                                  : row.status === "absent"
                                    ? "absent"
                                    : row.status === "late"
                                      ? "late"
                                      : "present"
                              }
                            >
                              {row.status}
                            </StatusPill>
                          </Td>
                          <Td className="text-xs text-[color:var(--ink-soft)]">
                            {row.remarks ?? "—"}
                          </Td>
                          <Td className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {row.source === "attendance_records" ? "Class Register" : "Daily Log"}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </SectionCard>
            </div>
          ) : (
            <EmptyState
              icon={ShieldAlert}
              title="Attendance view restricted"
              description="Your current guardian link does not include attendance visibility for this child."
            />
          )}

          <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr] [&>*]:min-w-0">
            <SectionCard
              title="Apply for Student Leave"
              description="Submitted requests notify the class teacher and campus office. Approved leaves sync as excused attendance."
            >
              {!attQ.data.canSubmitLeave ? (
                <EmptyState
                  icon={ShieldAlert}
                  title="Leave submission restricted"
                  description="Only guardians granted leave submission permission can submit applications for this student."
                />
              ) : (
                <form onSubmit={handleSubmitLeave} className="space-y-4">
                  <Field label="Leave Type" required>
                    <Select
                      value={leaveType}
                      onChange={(e) => setLeaveType(e.target.value as ParentLeaveType)}
                    >
                      {LEAVE_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="From Date" required>
                      <TextInput
                        type="date"
                        value={fromDate}
                        onChange={(e) => {
                          setFromDate(e.target.value);
                          if (toDate < e.target.value) setToDate(e.target.value);
                        }}
                        required
                      />
                    </Field>
                    <Field label="To Date" required>
                      <TextInput
                        type="date"
                        value={toDate}
                        min={fromDate}
                        onChange={(e) => setToDate(e.target.value)}
                        required
                      />
                    </Field>
                  </div>
                  <Field label="Reason for Leave" required>
                    <TextArea
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Describe reason or appointment details..."
                      required
                    />
                  </Field>
                  <Field label="Supporting Document (optional PDF or image)">
                    <input
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg,.webp"
                      onChange={(e) => setAttachmentFile(e.target.files?.[0] ?? null)}
                      className="block w-full text-xs text-[color:var(--ink-soft)] file:mr-3 file:rounded-[8px] file:border file:border-line file:bg-paper-2 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
                    />
                  </Field>
                  <PrimaryButton type="submit" loading={submitting} className="min-h-[44px] w-full">
                    Submit Leave Request
                  </PrimaryButton>
                </form>
              )}
            </SectionCard>

            <SectionCard
              title={`Leave Request History (${attQ.data.leaveRequests.length})`}
              description="Track approval status and teacher remarks."
            >
              {attQ.data.leaveRequests.length === 0 ? (
                <EmptyState
                  icon={CalendarCheck}
                  title="No leave requests submitted"
                  description="Leave requests submitted by you for this student appear here."
                />
              ) : (
                <div className="space-y-3">
                  {attQ.data.leaveRequests.map((lr) => (
                    <div
                      key={lr.id}
                      className="space-y-2 rounded-[14px] border border-line bg-paper-2/50 p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-foreground">
                            {lr.leave_type} ·{" "}
                            <span className="mono text-[11px]">{lr.request_code}</span>
                          </div>
                          <div className="mono mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            {lr.from_date}
                            {lr.to_date !== lr.from_date ? ` to ${lr.to_date}` : ""} (
                            {lr.days_count} day{lr.days_count > 1 ? "s" : ""})
                          </div>
                        </div>
                        <StatusPill
                          status={
                            lr.status === "approved"
                              ? "approved"
                              : lr.status === "rejected" || lr.status === "cancelled"
                                ? "declined"
                                : "pending"
                          }
                        >
                          {lr.status}
                        </StatusPill>
                      </div>
                      <p className="text-[color:var(--ink-soft)]">{lr.reason}</p>
                      {lr.review_note && (
                        <p className="rounded-[8px] border border-line bg-paper px-2.5 py-1.5 text-[11px] text-foreground">
                          <strong>School Review ({lr.reviewed_by_name}):</strong> {lr.review_note}
                        </p>
                      )}
                      {lr.synced_to_attendance && (
                        <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                          Synced to daily &amp; class attendance register as Excused
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {lr.attachment && (
                          <GhostButton
                            type="button"
                            onClick={() => void fileVault.downloadFile(lr.attachment!)}
                            className="h-8 px-2.5 text-[11px]"
                          >
                            <Paperclip className="h-3 w-3" /> {lr.attachment.name}
                          </GhostButton>
                        )}
                        {lr.status === "pending" && attQ.data?.canSubmitLeave && (
                          <GhostButton
                            type="button"
                            onClick={() => handleCancel(lr.id)}
                            className="h-8 px-2.5 text-[11px] text-destructive"
                          >
                            Cancel Request
                          </GhostButton>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </>
      ) : null}
    </div>
  );
}
