import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CheckCircle2,
  Eye,
  FileText,
  History,
  Mail,
  MessageSquare,
  Paperclip,
  Pin,
  Save,
  Search,
  Send,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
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
import { FilePicker, type ExtendedAttachment } from "@/components/portal/file-picker";
import { RichTextEditor } from "@/components/portal/rich-text-editor";
import {
  RecipientSelector,
  type RecipientSelectionState,
} from "@/components/portal/recipient-selector";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { deleteNotice, qk } from "@/lib/school-api";
import {
  acknowledgeNotice,
  buildRecipientDirectory,
  listExtendedNotices,
  listNoticeTemplates,
  resolveDeduplicatedRecipients,
  saveExtendedNotice,
  saveNoticeTemplate,
  stripHtml,
  withdrawNotice,
  type ExtendedNotice,
} from "@/lib/notice-api";
import { escapeHtml, sanitizeRichTextHtml } from "@/lib/html-sanitizer";
import { stQk } from "@/lib/staff-teacher-api";
import type { NoticeType } from "@/lib/storage/types";
import { cn } from "@/lib/utils";

type NoticeTab = "notices" | "create" | "drafts" | "expired";

export function NoticeManager({
  authorName,
  authorRole,
  defaultClassIds = [],
  lockedClassIds,
  readOnly = false,
}: {
  authorName: string;
  authorRole: "teacher" | "admin";
  defaultClassIds?: string[];
  lockedClassIds?: string[];
  readOnly?: boolean;
}) {
  const { user, roles, profile } = useAuth();
  const qc = useQueryClient();

  const canCreate = !readOnly && hasRolePermission(roles, "create_notices");
  const canSchoolWide = hasRolePermission(roles, "publish_school_notices");

  const [tab, setTab] = useState<NoticeTab>("notices");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | NoticeType>("all");
  const [showAll, setShowAll] = useState(false);
  const [detailNotice, setDetailNotice] = useState<ExtendedNotice | null>(null);

  // Composer state
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [noticeType, setNoticeType] = useState<NoticeType>("normal");
  const [summary, setSummary] = useState("");
  const [detailsHtml, setDetailsHtml] = useState("");
  const [smsText, setSmsText] = useState("");
  const [pinned, setPinned] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");
  const [attachments, setAttachments] = useState<ExtendedAttachment[]>([]);
  const [selection, setSelection] = useState<RecipientSelectionState>({
    groupNodeIds: [],
    classIds: defaultClassIds,
    studentIds: [],
  });
  const [previewOpen, setPreviewOpen] = useState(false);

  const noticesQ = useQuery({
    queryKey: [...qk.notices, "ext", user?.id ?? "anon", profile?.campus_id ?? "all"],
    queryFn: () => listExtendedNotices({ userId: user?.id, roles, branchId: profile?.campus_id }),
    refetchInterval: 20_000,
  });

  const templatesQ = useQuery({
    queryKey: ["notice-templates"],
    queryFn: () => listNoticeTemplates(),
  });

  const directory = useMemo(
    () =>
      buildRecipientDirectory({
        branchId: profile?.campus_id,
        userId: user?.id,
        lockedClassIds,
      }),
    [profile?.campus_id, user?.id, lockedClassIds],
  );

  const resolvedRecipients = useMemo(
    () => resolveDeduplicatedRecipients(directory, selection),
    [directory, selection],
  );

  const allNotices = noticesQ.data ?? [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const isExpiredNotice = (n: ExtendedNotice) =>
    Boolean(n.expires_at && n.expires_at < todayIso) || n.status === "withdrawn";

  const publishedNotices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allNotices
      .filter((n) => n.status !== "draft" && !isExpiredNotice(n))
      .filter((n) => (typeFilter === "all" ? true : n.notice_type === typeFilter))
      .filter((n) =>
        !q
          ? true
          : n.title.toLowerCase().includes(q) ||
            (n.body ?? "").toLowerCase().includes(q) ||
            (n.recipient_labels ?? []).some((l) => l.toLowerCase().includes(q)),
      )
      .sort(
        (a, b) =>
          Number(b.pinned) - Number(a.pinned) ||
          +new Date(b.published_at ?? b.created_at) - +new Date(a.published_at ?? a.created_at),
      );
  }, [allNotices, search, typeFilter, todayIso]);

  const expiredNotices = useMemo(
    () =>
      allNotices
        .filter((n) => n.status !== "draft" && isExpiredNotice(n))
        .sort(
          (a, b) =>
            +new Date(b.updated_at ?? b.created_at) - +new Date(a.updated_at ?? a.created_at),
        ),
    [allNotices, todayIso],
  );

  const draftNotices = useMemo(
    () =>
      allNotices
        .filter((n) => n.status === "draft")
        .sort(
          (a, b) =>
            +new Date(b.updated_at ?? b.created_at) - +new Date(a.updated_at ?? a.created_at),
        ),
    [allNotices],
  );

  const resetComposer = () => {
    setEditingId(undefined);
    setNoticeType("normal");
    setSummary("");
    setDetailsHtml("");
    setSmsText("");
    setPinned(false);
    setExpiresAt("");
    setAttachments([]);
    setSelection({ groupNodeIds: [], classIds: defaultClassIds, studentIds: [] });
  };

  const loadNoticeIntoComposer = (n: ExtendedNotice) => {
    setEditingId(n.id);
    setNoticeType(n.notice_type ?? "normal");
    setSummary(n.title);
    setDetailsHtml(
      sanitizeRichTextHtml(n.details_html || (n.body ? `<p>${escapeHtml(n.body)}</p>` : "")),
    );
    setSmsText(n.body ?? "");
    setPinned(Boolean(n.pinned));
    setExpiresAt(n.expires_at ?? "");
    setAttachments(n.attachments ?? []);
    setSelection({
      groupNodeIds: n.recipient_groups ?? [],
      classIds: n.class_ids ?? [],
      studentIds: n.student_ids ?? [],
    });
    setTab("create");
  };

  const saveMut = useMutation({
    mutationFn: async (targetStatus: "published" | "draft") => {
      if (!summary.trim()) throw new Error("Summary is required.");
      const bodyText = noticeType === "sms" ? smsText.trim() : stripHtml(detailsHtml);
      if (targetStatus === "published") {
        if (!bodyText) throw new Error("Details are required before publishing.");
        if (
          resolvedRecipients.uniqueClassIds.length === 0 &&
          resolvedRecipients.uniqueStudentIds.length === 0 &&
          resolvedRecipients.uniqueStaffIds.length === 0 &&
          resolvedRecipients.selectedLabels.length === 0
        ) {
          throw new Error("Select at least one recipient group, class, or student.");
        }
      }

      return saveExtendedNotice({
        id: editingId,
        campus_id: profile?.campus_id ?? undefined,
        title: summary.trim(),
        body: bodyText,
        details_html:
          noticeType === "sms"
            ? `<p>${escapeHtml(smsText.trim())}</p>`
            : sanitizeRichTextHtml(detailsHtml),
        notice_type: noticeType,
        status: targetStatus,
        scope: resolvedRecipients.scope,
        class_ids: resolvedRecipients.uniqueClassIds,
        student_ids: resolvedRecipients.uniqueStudentIds,
        recipient_groups: selection.groupNodeIds,
        recipient_labels: resolvedRecipients.selectedLabels.map((l) => l.label),
        unique_recipient_count: resolvedRecipients.totalUniquePeople,
        attachments,
        author_name: authorName,
        author_role: authorRole,
        author_id: user?.id ?? null,
        expires_at: expiresAt || null,
        pinned,
      });
    },
    onSuccess: (saved) => {
      toast.success(
        saved.status === "draft"
          ? "Saved to Drafts"
          : saved.notice_type === "sms"
            ? "SMS preview logged locally (gateway required for live SMS)"
            : "Notice published",
      );
      resetComposer();
      setTab(saved.status === "draft" ? "drafts" : "notices");
      void qc.invalidateQueries({ queryKey: qk.notices });
      void qc.invalidateQueries({ queryKey: stQk.notifications(user?.id, profile?.campus_id) });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMut = useMutation({
    mutationFn: (id: string) => deleteNotice(id),
    onSuccess: () => {
      toast.success("Notice deleted");
      setDetailNotice(null);
      void qc.invalidateQueries({ queryKey: qk.notices });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleSaveTemplate = () => {
    if (!summary.trim()) {
      toast.error("Enter a Summary before saving as template.");
      return;
    }
    try {
      saveNoticeTemplate({
        name: summary.trim(),
        notice_type: noticeType,
        summary: summary.trim(),
        details_html:
          noticeType === "sms"
            ? `<p>${escapeHtml(smsText.trim())}</p>`
            : sanitizeRichTextHtml(detailsHtml),
        created_by: authorName,
      });
      toast.success("Saved as reusable template");
      void qc.invalidateQueries({ queryKey: ["notice-templates"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save template.");
    }
  };

  const visibleNotices = showAll ? publishedNotices : publishedNotices.slice(0, 10);

  return (
    <div className="space-y-5">
      {/* Top 3-Tab Header matching functional workflow */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("notices")}
            className={cn(
              "rounded-[10px] px-4 py-2 text-sm font-semibold transition",
              tab === "notices"
                ? "bg-[color:var(--signal)] text-white"
                : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
            )}
          >
            Notices ({publishedNotices.length})
          </button>
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => setTab("create")}
                className={cn(
                  "rounded-[10px] px-4 py-2 text-sm font-semibold transition",
                  tab === "create"
                    ? "bg-[color:var(--signal)] text-white"
                    : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
                )}
              >
                {editingId ? "Edit Notice" : "Create Notice"}
              </button>
              <button
                type="button"
                onClick={() => setTab("drafts")}
                className={cn(
                  "rounded-[10px] px-4 py-2 text-sm font-semibold transition",
                  tab === "drafts"
                    ? "bg-[color:var(--signal)] text-white"
                    : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
                )}
              >
                Drafts ({draftNotices.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("expired")}
                className={cn(
                  "rounded-[10px] px-4 py-2 text-sm font-semibold transition",
                  tab === "expired"
                    ? "bg-[color:var(--signal)] text-white"
                    : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
                )}
              >
                Expired / Archived ({expiredNotices.length})
              </button>
            </>
          )}
        </div>

        {tab === "notices" && publishedNotices.length > 10 && (
          <button
            type="button"
            onClick={() => setShowAll((s) => !s)}
            className="text-xs font-semibold text-[color:var(--signal)] hover:underline"
          >
            {showAll ? "Show latest 10" : `View all (${publishedNotices.length})`}
          </button>
        )}
      </div>

      {/* TAB 1: NOTICES FEED */}
      {tab === "notices" && (
        <SectionCard
          title="Notice Board"
          description="Published circulars, eNotes, templates, and SMS logs for your branch."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search notices or class..."
                  className="h-8 w-52 rounded-[10px] border border-line bg-paper-2 pl-8 pr-3 text-xs outline-none focus:border-[color:var(--signal)]"
                />
              </div>
              <select
                aria-label="Filter by notice type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as "all" | NoticeType)}
                className="h-8 rounded-[10px] border border-line bg-paper-2 px-2.5 text-xs outline-none"
              >
                <option value="all">All Types</option>
                <option value="normal">Normal / eNote</option>
                <option value="template">Template</option>
                <option value="sms">SMS Preview</option>
              </select>
            </div>
          }
        >
          {visibleNotices.length === 0 ? (
            <div className="py-10 text-center text-sm text-[color:var(--ink-soft)]">
              No notices match your current filter.
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {visibleNotices.map((n) => {
                const TypeIcon = n.notice_type === "sms" ? MessageSquare : Mail;
                const postedTo =
                  (n.recipient_labels ?? []).length > 0
                    ? n.recipient_labels!.slice(0, 4).join(", ") +
                      (n.recipient_labels!.length > 4
                        ? ` +${n.recipient_labels!.length - 4} more`
                        : "")
                    : n.scope === "school"
                      ? "Whole school"
                      : n.class_ids.length
                        ? `${n.class_ids.length} class(es)`
                        : `${n.student_ids.length} student(s)`;
                const acked = user?.id ? (n.acknowledged_by ?? []).includes(user.id) : false;

                return (
                  <li
                    key={n.id}
                    onClick={() => setDetailNotice(n)}
                    className="flex cursor-pointer flex-wrap items-center justify-between gap-3 py-3.5 transition hover:bg-paper-2/40"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div
                        className={cn(
                          "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[10px]",
                          n.notice_type === "sms"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : "bg-[color:var(--signal-soft)] text-[color:var(--signal)]",
                        )}
                      >
                        <TypeIcon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {n.pinned && <Pin className="h-3.5 w-3.5 text-[color:var(--signal)]" />}
                          <span className="truncate text-sm font-semibold text-[color:var(--signal)] hover:underline">
                            {n.title}
                          </span>
                          {n.status === "withdrawn" && (
                            <StatusPill status="declined">Withdrawn</StatusPill>
                          )}
                          {n.expires_at && (
                            <span className="rounded-full border border-line bg-paper-2 px-2 py-0.5 text-[10px] font-medium text-[color:var(--ink-soft)]">
                              Expires {n.expires_at}
                            </span>
                          )}
                          {n.attachments?.length ? (
                            <span className="inline-flex items-center gap-1 text-xs text-[color:var(--ink-soft)]">
                              <Paperclip className="h-3 w-3" /> {n.attachments.length}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                          Posted to <span className="font-medium text-foreground">{postedTo}</span>{" "}
                          · {new Date(n.published_at ?? n.created_at).toLocaleString()} · By{" "}
                          {n.author_name ?? "Office"}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      {acked && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-600">
                          <CheckCircle2 className="h-3 w-3" /> Read
                        </span>
                      )}
                      <span className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">
                        {n.notice_type ?? "normal"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      )}

      {/* TAB 2: CREATE / EDIT NOTICE */}
      {tab === "create" && canCreate && (
        <SectionCard
          title={editingId ? "Edit Notice" : "Create Notice"}
          description="Compose formatted notices, select classes or groups, attach files, and preview before publishing."
        >
          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-medium text-[color:var(--ink-soft)]">
                Notice? <span className="text-destructive">*</span>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {(["normal", "template", "sms"] as NoticeType[])
                  .filter((t) => (t === "sms" ? canSchoolWide : true))
                  .map((t) => (
                    <label
                      key={t}
                      className="flex cursor-pointer items-center gap-2 text-sm font-medium capitalize"
                    >
                      <input
                        type="radio"
                        name="notice-type"
                        checked={noticeType === t}
                        onChange={() => setNoticeType(t)}
                        className="h-4 w-4 accent-[color:var(--signal)]"
                      />
                      {t === "sms" ? "SMS" : t}
                    </label>
                  ))}
              </div>
            </div>

            {noticeType === "template" && (
              <div className="rounded-[14px] border border-line bg-paper-2/60 p-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <Field label="Load Saved Template" className="min-w-[260px] flex-1">
                    <Select
                      defaultValue=""
                      onChange={(e) => {
                        const tpl = (templatesQ.data ?? []).find((x) => x.id === e.target.value);
                        if (!tpl) return;
                        const cleanTplHtml = sanitizeRichTextHtml(tpl.details_html);
                        setSummary(tpl.summary);
                        setDetailsHtml(cleanTplHtml);
                        setSmsText(stripHtml(cleanTplHtml));
                        toast.success(`Loaded template "${tpl.name}"`);
                      }}
                    >
                      <option value="">Choose a template preset…</option>
                      {(templatesQ.data ?? []).map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <GhostButton type="button" onClick={handleSaveTemplate}>
                    <Save className="h-4 w-4" /> Save Current as Template
                  </GhostButton>
                </div>
              </div>
            )}

            {noticeType === "sms" && (
              <div className="rounded-[14px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
                <strong>Local SMS Preview Only:</strong> Real mobile SMS gateway dispatch is not
                configured in this local development environment. Publishing an SMS notice logs the
                formatted message preview and target recipients cleanly in the Notice Board.
              </div>
            )}

            <Field label="Summary" required>
              <TextInput
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Enter concise notice subject / headline"
              />
            </Field>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[color:var(--ink-soft)]">
                <span>Details</span>
                {noticeType === "sms" && (
                  <span className="mono text-[11px]">
                    {smsText.length} chars · {Math.max(1, Math.ceil(smsText.length / 160))} SMS
                    segment(s)
                  </span>
                )}
              </div>
              {noticeType === "sms" ? (
                <TextArea
                  rows={5}
                  value={smsText}
                  onChange={(e) => setSmsText(e.target.value)}
                  placeholder="Enter concise SMS alert message (160 chars recommended per segment)..."
                />
              ) : (
                <RichTextEditor value={detailsHtml} onChange={setDetailsHtml} />
              )}
            </div>

            {noticeType !== "sms" && (
              <div>
                <div className="mb-1.5 text-xs font-medium text-[color:var(--ink-soft)]">
                  Attachments
                </div>
                <FilePicker
                  value={attachments}
                  onChange={setAttachments}
                  folder="notices"
                  label="Choose & Upload Files"
                />
              </div>
            )}

            <RecipientSelector directory={directory} value={selection} onChange={setSelection} />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:items-end">
              <Field
                label="Expiry Date (Optional)"
                hint="Notice automatically leaves student feeds after this date."
              >
                <TextInput
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </Field>

              <label className="flex items-center gap-2 pb-2 text-xs font-medium text-[color:var(--ink-soft)]">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="h-4 w-4 accent-[color:var(--signal)]"
                />
                Pin this notice to the top of Notice Board
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <div className="flex gap-2">
                <GhostButton type="button" onClick={() => setPreviewOpen(true)}>
                  <Eye className="h-4 w-4" /> Preview Notice
                </GhostButton>
                <GhostButton
                  type="button"
                  onClick={() => saveMut.mutate("draft")}
                  disabled={saveMut.isPending}
                >
                  <FileText className="h-4 w-4" /> Save as Draft
                </GhostButton>
              </div>
              <div className="flex gap-2">
                <GhostButton
                  type="button"
                  onClick={() => {
                    resetComposer();
                    setTab("notices");
                  }}
                >
                  Cancel
                </GhostButton>
                <PrimaryButton
                  type="button"
                  loading={saveMut.isPending}
                  onClick={() => saveMut.mutate("published")}
                >
                  <Send className="h-4 w-4" /> {editingId ? "Update & Publish" : "Publish Notice"}
                </PrimaryButton>
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {/* TAB 3: DRAFTS */}
      {tab === "drafts" && canCreate && (
        <SectionCard
          title="Saved Drafts"
          description="Continue editing, preview, or publish saved drafts."
        >
          {draftNotices.length === 0 ? (
            <div className="py-10 text-center text-sm text-[color:var(--ink-soft)]">
              No saved drafts. Use "Save as Draft" inside Create Notice to keep work in progress.
            </div>
          ) : (
            <ul className="space-y-3">
              {draftNotices.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{d.title}</span>
                      <StatusPill status="draft">{d.notice_type ?? "normal"} draft</StatusPill>
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs text-[color:var(--ink-soft)]">
                      {d.body || "No body yet"}
                    </p>
                    <div className="mono mt-1 text-[10px] text-[color:var(--ink-soft)]">
                      Updated {new Date(d.updated_at ?? d.created_at).toLocaleString()} ·{" "}
                      {d.unique_recipient_count ?? 0} recipient(s)
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <GhostButton
                      type="button"
                      onClick={() => loadNoticeIntoComposer(d)}
                      className="text-xs"
                    >
                      Continue Editing
                    </GhostButton>
                    <GhostButton
                      type="button"
                      onClick={() => setDetailNotice(d)}
                      className="text-xs"
                    >
                      Preview
                    </GhostButton>
                    <GhostButton
                      type="button"
                      onClick={() => removeMut.mutate(d.id)}
                      className="text-xs text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </GhostButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      {/* TAB 4: EXPIRED / WITHDRAWN */}
      {tab === "expired" && canCreate && (
        <SectionCard
          title="Expired & Withdrawn Notices"
          description="Notices past their expiry date or withdrawn from active student feeds. Edit expiry date to republish."
        >
          {expiredNotices.length === 0 ? (
            <div className="py-10 text-center text-sm text-[color:var(--ink-soft)]">
              No expired or withdrawn notices in this branch.
            </div>
          ) : (
            <ul className="space-y-3">
              {expiredNotices.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{d.title}</span>
                      <StatusPill status={d.status === "withdrawn" ? "declined" : "closed"}>
                        {d.status === "withdrawn" ? "Withdrawn" : `Expired ${d.expires_at}`}
                      </StatusPill>
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs text-[color:var(--ink-soft)]">
                      {d.body}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <GhostButton
                      type="button"
                      onClick={() => loadNoticeIntoComposer(d)}
                      className="text-xs"
                    >
                      Edit &amp; Republish
                    </GhostButton>
                    <GhostButton
                      type="button"
                      onClick={() => setDetailNotice(d)}
                      className="text-xs"
                    >
                      Inspect
                    </GhostButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      {/* LIVE COMPOSER PREVIEW MODAL */}
      {previewOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <div>
                <div className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Notice Preview · {noticeType.toUpperCase()}
                </div>
                <h3 className="text-lg font-semibold">{summary || "(Untitled Notice)"}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mb-4 rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs">
              <strong>Recipients ({resolvedRecipients.totalUniquePeople} deduplicated):</strong>{" "}
              {resolvedRecipients.selectedLabels.map((l) => l.label).join(", ") || "None selected"}
            </div>
            {noticeType === "sms" ? (
              <div className="rounded-[12px] border border-line bg-paper-2 p-4 text-sm whitespace-pre-wrap">
                {smsText}
              </div>
            ) : (
              <div
                className="prose prose-sm max-w-none text-foreground"
                dangerouslySetInnerHTML={{
                  __html:
                    sanitizeRichTextHtml(detailsHtml) || "<p><em>No details entered yet.</em></p>",
                }}
              />
            )}
            <AttachmentList items={attachments} />
          </div>
        </div>
      )}

      {/* PUBLISHED / DRAFT DETAIL MODAL WITH ACK, EDIT, WITHDRAW & HISTORY */}
      {detailNotice && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill
                    status={detailNotice.status === "withdrawn" ? "declined" : "published"}
                  >
                    {detailNotice.status ?? "published"}
                  </StatusPill>
                  <span className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">
                    {detailNotice.notice_type ?? "normal"}
                  </span>
                </div>
                <h3 className="mt-1 text-lg font-semibold">{detailNotice.title}</h3>
                <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                  By {detailNotice.author_name ?? "School Office"} ·{" "}
                  {new Date(detailNotice.published_at ?? detailNotice.created_at).toLocaleString()}
                  {detailNotice.expires_at ? ` · Expires ${detailNotice.expires_at}` : ""}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailNotice(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs">
              <div>
                <strong>Target Groups / Classes:</strong>{" "}
                {(detailNotice.recipient_labels ?? []).join(", ") || detailNotice.scope}
              </div>
              <div className="mt-1 text-[color:var(--ink-soft)]">
                Acknowledgements: {(detailNotice.acknowledged_by ?? []).length} · Unique recipients:{" "}
                {detailNotice.unique_recipient_count ?? detailNotice.student_ids.length}
              </div>
            </div>

            {detailNotice.details_html ? (
              <div
                className="rounded-[12px] border border-line bg-paper-2/30 p-4 text-sm leading-relaxed text-foreground [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
                dangerouslySetInnerHTML={{
                  __html: sanitizeRichTextHtml(detailNotice.details_html),
                }}
              />
            ) : (
              <p className="whitespace-pre-wrap text-sm text-foreground">{detailNotice.body}</p>
            )}

            {detailNotice.attachments?.length ? (
              <div className="mt-4">
                <div className="text-xs font-semibold text-[color:var(--ink-soft)]">
                  Attachments
                </div>
                <AttachmentList items={detailNotice.attachments} />
              </div>
            ) : null}

            {(detailNotice.edit_history ?? []).length > 0 && (
              <div className="mt-4 rounded-[12px] border border-line bg-paper-2/40 p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold">
                  <History className="h-3.5 w-3.5" /> Edit History
                </div>
                <ul className="space-y-1 text-xs text-[color:var(--ink-soft)]">
                  {detailNotice.edit_history!.map((h, i) => (
                    <li key={i}>
                      {new Date(h.edited_at).toLocaleString()} · <strong>{h.edited_by}</strong> —{" "}
                      {h.note}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
              <div className="flex gap-2">
                {user?.id && (
                  <GhostButton
                    type="button"
                    onClick={() => {
                      try {
                        acknowledgeNotice(detailNotice.id, user.id);
                        toast.success("Marked notice as acknowledged");
                        setDetailNotice(null);
                        void qc.invalidateQueries({ queryKey: qk.notices });
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Failed to acknowledge notice.",
                        );
                      }
                    }}
                  >
                    <CheckCircle2 className="h-4 w-4 text-[color:var(--signal)]" /> Acknowledge Read
                  </GhostButton>
                )}
              </div>

              {canCreate && (
                <div className="flex flex-wrap gap-2">
                  <GhostButton
                    type="button"
                    onClick={() => {
                      const target = detailNotice;
                      setDetailNotice(null);
                      loadNoticeIntoComposer(target);
                    }}
                  >
                    Edit
                  </GhostButton>
                  {detailNotice.status === "published" && (
                    <GhostButton
                      type="button"
                      onClick={() => {
                        try {
                          withdrawNotice(detailNotice.id, authorName);
                          toast.success("Notice withdrawn");
                          setDetailNotice(null);
                          void qc.invalidateQueries({ queryKey: qk.notices });
                        } catch (err) {
                          toast.error(
                            err instanceof Error ? err.message : "Failed to withdraw notice.",
                          );
                        }
                      }}
                    >
                      <Undo2 className="h-4 w-4" /> Withdraw
                    </GhostButton>
                  )}
                  <GhostButton
                    type="button"
                    className="text-destructive"
                    onClick={() => removeMut.mutate(detailNotice.id)}
                  >
                    <Trash2 className="h-4 w-4" /> Delete
                  </GhostButton>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
