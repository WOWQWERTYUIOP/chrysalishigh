import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MessageSquare, Paperclip, Plus, Send, ShieldAlert } from "lucide-react";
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
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import {
  createParentMessageThread,
  listParentThreadsForGuardian,
  markParentThreadReadAsParent,
  parentQk,
  replyToParentThreadAsParent,
} from "@/lib/parent-api";
import { fileVault } from "@/lib/storage/file-vault";
import type { ParentMessageCategory, ParentMessageThreadStatus } from "@/lib/storage/types";
import { cn } from "@/lib/utils";
import { useParentPortal } from "@/routes/parent-portal";

export const Route = createFileRoute("/parent-portal/messages")({
  component: ParentMessagesPage,
});

const MESSAGE_CATEGORIES: ParentMessageCategory[] = [
  "Class Teacher",
  "Attendance & Leave",
  "Academics & Exams",
  "Fees & Finance",
  "Transport",
  "Campus Administration",
  "General",
];

function ParentMessagesPage() {
  const { user, roles } = useAuth();
  const qc = useQueryClient();
  const { childrenList, activeChild } = useParentPortal();

  const messageableChildren = useMemo(
    () => childrenList.filter((c) => c.link.permissions.message_school),
    [childrenList],
  );

  const [scopeStudentId, setScopeStudentId] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<ParentMessageThreadStatus | "all">("all");
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [showCompose, setShowCompose] = useState(false);

  // Compose state
  const [newStudentId, setNewStudentId] = useState("");
  const [newCategory, setNewCategory] = useState<ParentMessageCategory>("Class Teacher");
  const [newPriority, setNewPriority] = useState<"normal" | "urgent">("normal");
  const [newSubject, setNewSubject] = useState("");
  const [newBody, setNewBody] = useState("");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);

  // Reply state
  const [replyBody, setReplyBody] = useState("");
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [replying, setReplying] = useState(false);

  const threadsQ = useQuery({
    queryKey: parentQk.threads(
      user?.id,
      scopeStudentId === "active" ? activeChild?.student.id : null,
    ),
    enabled: Boolean(user?.id && messageableChildren.length > 0),
    queryFn: () =>
      listParentThreadsForGuardian(
        { studentId: scopeStudentId === "active" ? activeChild?.student.id : null },
        { userId: user?.id, roles },
      ),
  });

  const filteredThreads = useMemo(() => {
    const raw = threadsQ.data ?? [];
    if (statusFilter === "all") return raw;
    return raw.filter((item) => item.thread.status === statusFilter);
  }, [threadsQ.data, statusFilter]);

  const activeThread = useMemo(() => {
    if (filteredThreads.length === 0) return null;
    return (
      filteredThreads.find((t) => t.thread.id === selectedThreadId) ?? filteredThreads[0] ?? null
    );
  }, [filteredThreads, selectedThreadId]);

  function handleSelectThread(threadId: string) {
    setSelectedThreadId(threadId);
    markParentThreadReadAsParent(threadId, { userId: user?.id, roles });
    void qc.invalidateQueries({ queryKey: parentQk.all });
  }

  async function handleCreateThread(e: React.FormEvent) {
    e.preventDefault();
    const targetStudentId =
      newStudentId || activeChild?.student.id || messageableChildren[0]?.student.id;
    if (!targetStudentId || creating) return;
    setCreating(true);
    try {
      const created = await createParentMessageThread(
        {
          studentId: targetStudentId,
          category: newCategory,
          subject: newSubject,
          body: newBody,
          priority: newPriority,
          attachmentFile: newFile,
        },
        { userId: user?.id, roles },
      );
      toast.success(`Message thread ${created.thread.thread_code} sent to school.`);
      setNewSubject("");
      setNewBody("");
      setNewFile(null);
      setShowCompose(false);
      setSelectedThreadId(created.thread.id);
      await qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || replying) return;
    setReplying(true);
    try {
      await replyToParentThreadAsParent(
        {
          threadId: activeThread.thread.id,
          body: replyBody,
          attachmentFile: replyFile,
        },
        { userId: user?.id, roles },
      );
      toast.success("Reply sent.");
      setReplyBody("");
      setReplyFile(null);
      await qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setReplying(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Parent Communication Centre"
        title="School Messages & Inquiries"
        description="Structured two-way threads with your child's Class Teacher, Transport Desk, Accounts Office, and Campus Administration."
        actions={
          messageableChildren.length > 0 ? (
            <PrimaryButton
              type="button"
              onClick={() => {
                setNewStudentId(activeChild?.student.id || messageableChildren[0]!.student.id);
                setShowCompose((v) => !v);
              }}
              className="min-h-[40px]"
            >
              <Plus className="h-4 w-4" />
              {showCompose ? "Close Composer" : "New Message"}
            </PrimaryButton>
          ) : undefined
        }
      />

      {messageableChildren.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title="School messaging restricted"
          description="None of your current guardian relationships have the 'Message School' permission enabled."
        />
      ) : (
        <>
          {showCompose && (
            <SectionCard
              title="Start New School Conversation"
              description="Messages route automatically to the right class teacher or campus desk."
            >
              <form onSubmit={handleCreateThread} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Regarding Student" required>
                    <Select
                      value={newStudentId || messageableChildren[0]!.student.id}
                      onChange={(e) => setNewStudentId(e.target.value)}
                    >
                      {messageableChildren.map((ch) => (
                        <option key={ch.student.id} value={ch.student.id}>
                          {ch.student.full_name} ({ch.classLabel})
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Topic / Recipient Desk" required>
                    <Select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value as ParentMessageCategory)}
                    >
                      {MESSAGE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Priority">
                    <Select
                      value={newPriority}
                      onChange={(e) => setNewPriority(e.target.value as "normal" | "urgent")}
                    >
                      <option value="normal">Normal</option>
                      <option value="urgent">Urgent</option>
                    </Select>
                  </Field>
                </div>
                <Field label="Subject" required>
                  <TextInput
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    placeholder="Concise summary of your question or update..."
                    required
                  />
                </Field>
                <Field label="Message" required>
                  <TextArea
                    value={newBody}
                    onChange={(e) => setNewBody(e.target.value)}
                    placeholder="Write your message for the teacher or campus team..."
                    required
                  />
                </Field>
                <Field label="Attachment (optional)">
                  <input
                    type="file"
                    onChange={(e) => setNewFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-xs text-[color:var(--ink-soft)] file:mr-3 file:rounded-[8px] file:border file:border-line file:bg-paper-2 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-foreground"
                  />
                </Field>
                <div className="flex justify-end gap-2">
                  <GhostButton type="button" onClick={() => setShowCompose(false)}>
                    Cancel
                  </GhostButton>
                  <PrimaryButton type="submit" loading={creating}>
                    <Send className="h-3.5 w-3.5" /> Send Message
                  </PrimaryButton>
                </div>
              </form>
            </SectionCard>
          )}

          {/* Filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <Select
                value={scopeStudentId}
                onChange={(e) => setScopeStudentId(e.target.value)}
                className="w-auto min-w-[180px]"
                aria-label="Filter threads by child"
              >
                <option value="all">All Linked Children</option>
                {activeChild && (
                  <option value="active">Active Child ({activeChild.student.full_name})</option>
                )}
              </Select>
              <Select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as ParentMessageThreadStatus | "all")
                }
                className="w-auto min-w-[150px]"
                aria-label="Filter threads by status"
              >
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </Select>
            </div>
          </div>

          {threadsQ.isLoading ? (
            <LoadingRows rows={4} height={70} />
          ) : threadsQ.isError ? (
            <ErrorState
              message={threadsQ.error instanceof Error ? threadsQ.error.message : undefined}
              onRetry={() => void threadsQ.refetch()}
            />
          ) : filteredThreads.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No message threads yet"
              description="Start a new message above to contact your child's class teacher or school administration."
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] [&>*]:min-w-0">
              <SectionCard title={`Conversations (${filteredThreads.length})`}>
                <div className="space-y-2.5">
                  {filteredThreads.map(({ thread, studentName, classLabel }) => {
                    const selected = activeThread?.thread.id === thread.id;
                    return (
                      <button
                        key={thread.id}
                        type="button"
                        onClick={() => handleSelectThread(thread.id)}
                        className={cn(
                          "w-full rounded-[14px] border p-3.5 text-left transition",
                          selected
                            ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]/50"
                            : "border-line bg-paper-2/40 hover:border-[color:var(--signal)]/50",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {thread.subject}
                              </span>
                              {thread.unread_by_parent && (
                                <span className="rounded-full bg-[color:var(--signal)] px-2 py-0.5 text-[10px] font-semibold text-white">
                                  New Reply
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                              {studentName} ({classLabel}) · {thread.category}
                            </div>
                          </div>
                          <StatusPill
                            status={
                              thread.status === "resolved" || thread.status === "closed"
                                ? "approved"
                                : "pending"
                            }
                          >
                            {thread.status.replace(/_/g, " ")}
                          </StatusPill>
                        </div>
                        <div className="mono mt-1.5 flex items-center justify-between text-[11px] text-[color:var(--ink-soft)]">
                          <span>{thread.thread_code}</span>
                          <span>{thread.last_message_at.slice(0, 10)}</span>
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
                    ? `${activeThread.studentName} · ${activeThread.branchName} · ${activeThread.thread.category} · Thread ${activeThread.thread.thread_code}`
                    : undefined
                }
              >
                {activeThread && (
                  <div className="space-y-4">
                    <div className="space-y-3">
                      {activeThread.entries.map((msg) => {
                        const isParent = msg.sender_side === "parent";
                        return (
                          <div
                            key={msg.id}
                            className={cn(
                              "rounded-[14px] border p-3.5 text-xs",
                              isParent
                                ? "border-[color:var(--signal)]/30 bg-[color:var(--signal-soft)]/30"
                                : "border-line bg-paper-2/60",
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">
                                {msg.sender_name}{" "}
                                <span className="font-normal text-[color:var(--ink-soft)]">
                                  ({isParent ? "Guardian" : "School"})
                                </span>
                              </span>
                              <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                                {msg.created_at.replace("T", " ").slice(0, 16)}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-foreground/90">
                              {msg.body}
                            </p>
                            {msg.attachment && (
                              <GhostButton
                                type="button"
                                onClick={() => void fileVault.downloadFile(msg.attachment!)}
                                className="mt-2 h-8 px-2.5 text-[11px]"
                              >
                                <Paperclip className="h-3 w-3" /> {msg.attachment.name}
                              </GhostButton>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <form onSubmit={handleReply} className="space-y-3 border-t border-line pt-4">
                      <Field label="Write Reply">
                        <TextArea
                          value={replyBody}
                          onChange={(e) => setReplyBody(e.target.value)}
                          placeholder="Add a follow-up message..."
                          required
                        />
                      </Field>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="file"
                          onChange={(e) => setReplyFile(e.target.files?.[0] ?? null)}
                          className="max-w-xs text-xs text-[color:var(--ink-soft)] file:mr-2 file:rounded-[8px] file:border file:border-line file:bg-paper-2 file:px-2.5 file:py-1 file:text-xs"
                        />
                        <PrimaryButton type="submit" loading={replying} className="min-h-[40px]">
                          <Send className="h-3.5 w-3.5" /> Send Reply
                        </PrimaryButton>
                      </div>
                    </form>
                  </div>
                )}
              </SectionCard>
            </div>
          )}
        </>
      )}
    </div>
  );
}
