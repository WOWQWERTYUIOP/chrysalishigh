import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Check, MessageSquare, Paperclip, Send } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { guardTeacherRoute } from "@/lib/route-guards";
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
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import {
  listLeaveRequestsForStaffOrTeacher,
  listParentThreadsForStaffOrTeacher,
  parentQk,
  replyToParentThreadAsStaff,
  reviewParentLeaveRequest,
  subscribeParentPortalUpdates,
  updateParentThreadStatusAsStaff,
} from "@/lib/parent-api";
import { fileVault } from "@/lib/storage/file-vault";
import type { ParentLeaveStatus, ParentMessageThreadStatus } from "@/lib/storage/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/teacher-portal/parents")({
  ssr: false,
  beforeLoad: guardTeacherRoute(["staff_review_parent_leave", "staff_respond_parent_messages"]),
  component: TeacherParentsPage,
});

function TeacherParentsPage() {
  const { user, roles } = useAuth();
  const qc = useQueryClient();

  const [tab, setTab] = useState<"leave" | "messages">("leave");
  const [leaveStatus, setLeaveStatus] = useState<ParentLeaveStatus | "all">("all");
  const [threadStatus, setThreadStatus] = useState<ParentMessageThreadStatus | "all">("all");
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replyStatus, setReplyStatus] = useState<ParentMessageThreadStatus>("in_progress");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    return subscribeParentPortalUpdates(() => {
      void qc.invalidateQueries({ queryKey: parentQk.all });
    });
  }, [qc]);

  const leaveQ = useQuery({
    queryKey: ["teacher", ...parentQk.staffLeaveQueue("scoped", leaveStatus)],
    enabled: Boolean(user?.id),
    queryFn: () =>
      listLeaveRequestsForStaffOrTeacher({ status: leaveStatus }, { userId: user?.id, roles }),
  });

  const threadsQ = useQuery({
    queryKey: ["teacher", ...parentQk.staffThreads("scoped", threadStatus)],
    enabled: Boolean(user?.id),
    queryFn: () =>
      listParentThreadsForStaffOrTeacher({ status: threadStatus }, { userId: user?.id, roles }),
  });

  const leaveItems = leaveQ.data ?? [];
  const threadItems = threadsQ.data ?? [];
  const pendingLeaveCount = leaveItems.filter((i) => i.request.status === "pending").length;
  const unreadThreadsCount = threadItems.filter((t) => t.thread.unread_by_school).length;

  const activeThread = useMemo(() => {
    if (threadItems.length === 0) return null;
    return threadItems.find((t) => t.thread.id === selectedThreadId) ?? threadItems[0] ?? null;
  }, [threadItems, selectedThreadId]);

  function handleReviewLeave(requestId: string, decision: "approved" | "rejected") {
    try {
      const updated = reviewParentLeaveRequest(
        { requestId, decision, reviewNote: reviewNotes[requestId] },
        { userId: user?.id, roles },
      );
      toast.success(
        `Leave request ${updated.request_code} ${decision === "approved" ? "approved & synced" : "declined"}.`,
      );
      void qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || sending) return;
    setSending(true);
    try {
      await replyToParentThreadAsStaff(
        {
          threadId: activeThread.thread.id,
          body: replyBody,
          nextStatus: replyStatus,
        },
        { userId: user?.id, roles },
      );
      toast.success("Reply sent to parent.");
      setReplyBody("");
      await qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Class Teacher · Family Desk"
        title="Class Parent Leave & Messages"
        description="Approve student leave applications for your assigned classes (automatically updating attendance) and reply to guardian inquiries."
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <StatCard
          label="Pending Class Leaves"
          value={pendingLeaveCount}
          tone={pendingLeaveCount > 0 ? "warning" : "muted"}
          icon={CalendarCheck}
        />
        <StatCard label="Total Class Leaves" value={leaveItems.length} />
        <StatCard
          label="Unread Parent Messages"
          value={unreadThreadsCount}
          tone={unreadThreadsCount > 0 ? "signal" : "muted"}
          icon={MessageSquare}
        />
        <StatCard label="Class Threads" value={threadItems.length} />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        <button
          type="button"
          onClick={() => setTab("leave")}
          className={cn(
            "inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border px-4 py-2 text-xs font-semibold transition",
            tab === "leave"
              ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
              : "border-line bg-paper text-foreground hover:border-[color:var(--signal)]/50",
          )}
        >
          <CalendarCheck className="h-4 w-4" />
          Leave Queue ({pendingLeaveCount} pending)
        </button>
        <button
          type="button"
          onClick={() => setTab("messages")}
          className={cn(
            "inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border px-4 py-2 text-xs font-semibold transition",
            tab === "messages"
              ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
              : "border-line bg-paper text-foreground hover:border-[color:var(--signal)]/50",
          )}
        >
          <MessageSquare className="h-4 w-4" />
          Parent Messages ({unreadThreadsCount} unread)
        </button>
      </div>

      {tab === "leave" ? (
        <div className="space-y-4">
          <Select
            value={leaveStatus}
            onChange={(e) => setLeaveStatus(e.target.value as ParentLeaveStatus | "all")}
            className="w-auto min-w-[180px]"
            aria-label="Filter class leave requests"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Declined</option>
          </Select>

          {leaveQ.isLoading ? (
            <LoadingRows rows={3} height={80} />
          ) : leaveQ.isError ? (
            <ErrorState
              message={leaveQ.error instanceof Error ? leaveQ.error.message : undefined}
              onRetry={() => void leaveQ.refetch()}
            />
          ) : leaveItems.length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No leave requests for your classes"
              description="Student leave requests submitted by guardians for your assigned sections appear here."
            />
          ) : (
            <div className="space-y-3">
              {leaveItems.map(({ request, studentName, admissionNo, classLabel }) => (
                <SectionCard
                  key={request.id}
                  title={`${studentName} · ${request.leave_type}`}
                  description={`${request.request_code} · Class ${classLabel} (${admissionNo}) · By ${request.parent_name}`}
                  action={
                    <StatusPill
                      status={
                        request.status === "approved"
                          ? "approved"
                          : request.status === "rejected" || request.status === "cancelled"
                            ? "declined"
                            : "pending"
                      }
                    >
                      {request.status}
                    </StatusPill>
                  }
                >
                  <div className="space-y-3 text-xs">
                    <div className="mono font-medium">
                      {request.from_date}
                      {request.to_date !== request.from_date ? ` to ${request.to_date}` : ""} (
                      {request.days_count} day{request.days_count > 1 ? "s" : ""})
                    </div>
                    <p className="text-[color:var(--ink-soft)]">{request.reason}</p>
                    {request.attachment && (
                      <GhostButton
                        type="button"
                        onClick={() => void fileVault.downloadFile(request.attachment!)}
                        className="h-8 px-2.5 text-[11px]"
                      >
                        <Paperclip className="h-3 w-3" /> {request.attachment.name}
                      </GhostButton>
                    )}

                    {request.status === "pending" ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                        <TextInput
                          value={reviewNotes[request.id] ?? ""}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({
                              ...prev,
                              [request.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional note for parent..."
                          className="min-w-[200px] flex-1"
                        />
                        <PrimaryButton
                          type="button"
                          onClick={() => handleReviewLeave(request.id, "approved")}
                          className="min-h-[40px]"
                        >
                          <Check className="h-4 w-4" /> Approve
                        </PrimaryButton>
                        <GhostButton
                          type="button"
                          onClick={() => handleReviewLeave(request.id, "rejected")}
                          className="min-h-[40px] text-destructive"
                        >
                          Decline
                        </GhostButton>
                      </div>
                    ) : (
                      <div className="border-t border-line pt-2 text-[11px] text-[color:var(--ink-soft)]">
                        Reviewed by {request.reviewed_by_name ?? "School"}
                        {request.review_note ? ` · "${request.review_note}"` : ""}
                      </div>
                    )}
                  </div>
                </SectionCard>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <Select
            value={threadStatus}
            onChange={(e) => setThreadStatus(e.target.value as ParentMessageThreadStatus | "all")}
            className="w-auto min-w-[180px]"
            aria-label="Filter class message threads"
          >
            <option value="all">All Threads</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
          </Select>

          {threadsQ.isLoading ? (
            <LoadingRows rows={3} height={80} />
          ) : threadsQ.isError ? (
            <ErrorState
              message={threadsQ.error instanceof Error ? threadsQ.error.message : undefined}
              onRetry={() => void threadsQ.refetch()}
            />
          ) : threadItems.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No parent threads assigned to your classes"
              description="Messages addressed to you or your assigned sections appear here."
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] [&>*]:min-w-0">
              <SectionCard title={`Class Threads (${threadItems.length})`}>
                <div className="space-y-2.5">
                  {threadItems.map((item) => {
                    const selected = activeThread?.thread.id === item.thread.id;
                    return (
                      <button
                        key={item.thread.id}
                        type="button"
                        onClick={() => setSelectedThreadId(item.thread.id)}
                        className={cn(
                          "w-full rounded-[14px] border p-3.5 text-left transition",
                          selected
                            ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]/50"
                            : "border-line bg-paper-2/40 hover:border-[color:var(--signal)]/50",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">
                              {item.thread.subject}
                            </div>
                            <div className="text-xs text-[color:var(--ink-soft)]">
                              {item.thread.parent_name} · {item.studentName} ({item.classLabel})
                            </div>
                          </div>
                          <StatusPill
                            status={
                              item.thread.status === "resolved" || item.thread.status === "closed"
                                ? "approved"
                                : "pending"
                            }
                          >
                            {item.thread.status.replace(/_/g, " ")}
                          </StatusPill>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </SectionCard>

              <SectionCard
                title={activeThread ? activeThread.thread.subject : "Conversation"}
                description={
                  activeThread
                    ? `${activeThread.thread.parent_name} · ${activeThread.studentName} (${activeThread.classLabel})`
                    : undefined
                }
                actions={
                  activeThread && activeThread.thread.status !== "resolved" ? (
                    <GhostButton
                      type="button"
                      onClick={() => {
                        updateParentThreadStatusAsStaff(
                          { threadId: activeThread.thread.id, status: "resolved" },
                          { userId: user?.id, roles },
                        );
                        toast.success("Thread marked resolved.");
                        void qc.invalidateQueries({ queryKey: parentQk.all });
                      }}
                      className="h-8 px-2.5 text-xs"
                    >
                      Mark Resolved
                    </GhostButton>
                  ) : undefined
                }
              >
                {activeThread && (
                  <div className="space-y-4">
                    <div className="space-y-3">
                      {activeThread.entries.map((msg) => (
                        <div
                          key={msg.id}
                          className={cn(
                            "rounded-[14px] border p-3.5 text-xs",
                            msg.sender_side === "school"
                              ? "border-[color:var(--signal)]/30 bg-[color:var(--signal-soft)]/30"
                              : "border-line bg-paper-2/60",
                          )}
                        >
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-semibold">{msg.sender_name}</span>
                            <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                              {msg.created_at.replace("T", " ").slice(0, 16)}
                            </span>
                          </div>
                          <p className="mt-1.5 whitespace-pre-wrap">{msg.body}</p>
                        </div>
                      ))}
                    </div>

                    <form onSubmit={handleReply} className="space-y-3 border-t border-line pt-4">
                      <Field label="Teacher Reply">
                        <TextArea
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          placeholder="Write your reply to the guardian..."
                          required
                        />
                      </Field>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Select
                          value={replyStatus}
                          onChange={(e) =>
                            setReplyStatus(e.target.value as ParentMessageThreadStatus)
                          }
                          className="w-auto min-w-[160px]"
                        >
                          <option value="in_progress">Set In Progress</option>
                          <option value="resolved">Set Resolved</option>
                        </Select>
                        <PrimaryButton type="submit" loading={sending} className="min-h-[40px]">
                          <Send className="h-3.5 w-3.5" /> Send Reply
                        </PrimaryButton>
                      </div>
                    </form>
                  </div>
                )}
              </SectionCard>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
