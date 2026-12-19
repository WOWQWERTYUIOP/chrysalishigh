import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarCheck,
  Check,
  KeyRound,
  Link2,
  MessageSquare,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  UsersRound,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { guardStaffRoute } from "@/lib/route-guards";
import { hasRolePermission } from "@/lib/permissions";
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
  DEFAULT_PARENT_CHILD_PERMISSIONS,
  listLeaveRequestsForStaffOrTeacher,
  listParentManagementDirectory,
  listParentThreadsForStaffOrTeacher,
  PARENT_CHILD_PERMISSION_LABELS,
  parentQk,
  replyToParentThreadAsStaff,
  reviewParentLeaveRequest,
  subscribeParentPortalUpdates,
  updateParentThreadStatusAsStaff,
  upsertParentChildLink,
  upsertParentGuardian,
} from "@/lib/parent-api";
import { fileVault } from "@/lib/storage/file-vault";
import type {
  ParentChildLink,
  ParentChildPermissions,
  ParentGuardianRecord,
  ParentGuardianRelation,
  ParentLeaveStatus,
  ParentMessageThreadStatus,
} from "@/lib/storage/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/staff-portal/parents")({
  ssr: false,
  beforeLoad: guardStaffRoute([
    "staff_manage_parents",
    "staff_review_parent_leave",
    "staff_respond_parent_messages",
  ]),
  component: StaffParentsPage,
});

const RELATIONS: ParentGuardianRelation[] = [
  "Father",
  "Mother",
  "Legal Guardian",
  "Grandparent",
  "Authorized Carer",
  "Other",
];

function StaffParentsPage() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();

  const canManageParents =
    roles.includes("system_admin") || hasRolePermission(roles, "staff_manage_parents");
  const canReviewLeave =
    roles.includes("system_admin") || hasRolePermission(roles, "staff_review_parent_leave");
  const canRespondMessages =
    roles.includes("system_admin") || hasRolePermission(roles, "staff_respond_parent_messages");

  const [activeTab, setActiveTab] = useState<"guardians" | "leave" | "messages">(() =>
    canManageParents ? "guardians" : canReviewLeave ? "leave" : "messages",
  );
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [leaveStatusFilter, setLeaveStatusFilter] = useState<ParentLeaveStatus | "all">("all");
  const [threadStatusFilter, setThreadStatusFilter] = useState<ParentMessageThreadStatus | "all">(
    "all",
  );

  // Guardian form panel state
  const [showGuardianForm, setShowGuardianForm] = useState(false);
  const [editingGuardianId, setEditingGuardianId] = useState<string | undefined>(undefined);
  const [gName, setGName] = useState("");
  const [gEmail, setGEmail] = useState("");
  const [gPhone, setGPhone] = useState("");
  const [gAltPhone, setGAltPhone] = useState("");
  const [gOccupation, setGOccupation] = useState("");
  const [gAddress, setGAddress] = useState("");
  const [gContactMethod, setGContactMethod] = useState<"in_app" | "email" | "phone">("in_app");
  const [gCampusId, setGCampusId] = useState("");
  const [gStatus, setGStatus] = useState<"active" | "suspended" | "inactive">("active");
  const [gCreateAccount, setGCreateAccount] = useState(true);
  const [gPassword, setGPassword] = useState("Parent@123");

  // Link & Permission Matrix panel state
  const [linkPanelOpen, setLinkPanelOpen] = useState(false);
  const [editingLinkId, setEditingLinkId] = useState<string | undefined>(undefined);
  const [linkParentId, setLinkParentId] = useState("");
  const [linkStudentId, setLinkStudentId] = useState("");
  const [linkRelation, setLinkRelation] = useState<ParentGuardianRelation>("Father");
  const [linkStatus, setLinkStatus] = useState<"active" | "suspended" | "revoked">("active");
  const [linkPrimary, setLinkPrimary] = useState(true);
  const [linkFeePayer, setLinkFeePayer] = useState(true);
  const [linkCanPickup, setLinkCanPickup] = useState(true);
  const [linkPerms, setLinkPerms] = useState<ParentChildPermissions>({
    ...DEFAULT_PARENT_CHILD_PERMISSIONS,
  });

  // Leave review notes by ID
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // Messaging inbox selection & reply
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [staffReplyBody, setStaffReplyBody] = useState("");
  const [staffReplyStatus, setStaffReplyStatus] =
    useState<ParentMessageThreadStatus>("in_progress");
  const [sendingReply, setSendingReply] = useState(false);

  const effectiveBranchId =
    accessibleBranches.length > 1
      ? branchFilter === "all"
        ? null
        : branchFilter
      : (profile?.campus_id ?? accessibleBranches[0]?.id ?? null);

  useEffect(() => {
    return subscribeParentPortalUpdates(() => {
      void qc.invalidateQueries({ queryKey: parentQk.all });
    });
  }, [qc]);

  const dirQ = useQuery({
    queryKey: [...parentQk.staffDirectory(effectiveBranchId ?? "all"), search],
    enabled: Boolean(user?.id),
    queryFn: () =>
      listParentManagementDirectory(
        { branchId: effectiveBranchId, search },
        { userId: user?.id, roles },
      ),
  });

  const leaveQ = useQuery({
    queryKey: parentQk.staffLeaveQueue(effectiveBranchId ?? "all", leaveStatusFilter),
    enabled: Boolean(user?.id && canReviewLeave),
    queryFn: () =>
      listLeaveRequestsForStaffOrTeacher(
        { branchId: effectiveBranchId, status: leaveStatusFilter },
        { userId: user?.id, roles },
      ),
  });

  const threadsQ = useQuery({
    queryKey: parentQk.staffThreads(effectiveBranchId ?? "all", threadStatusFilter),
    enabled: Boolean(user?.id && canRespondMessages),
    queryFn: () =>
      listParentThreadsForStaffOrTeacher(
        { branchId: effectiveBranchId, status: threadStatusFilter },
        { userId: user?.id, roles },
      ),
  });

  const guardians = dirQ.data?.guardians ?? [];
  const branchStudents = dirQ.data?.branchStudents ?? [];
  const leaveItems = leaveQ.data ?? [];
  const threadItems = threadsQ.data ?? [];

  const pendingLeaveCount = leaveItems.filter((i) => i.request.status === "pending").length;
  const unreadThreadsCount = threadItems.filter((t) => t.thread.unread_by_school).length;

  const activeThread = useMemo(() => {
    if (threadItems.length === 0) return null;
    return threadItems.find((t) => t.thread.id === selectedThreadId) ?? threadItems[0] ?? null;
  }, [threadItems, selectedThreadId]);

  function openNewGuardianForm() {
    setEditingGuardianId(undefined);
    setGName("");
    setGEmail("");
    setGPhone("");
    setGAltPhone("");
    setGOccupation("");
    setGAddress("");
    setGContactMethod("in_app");
    setGCampusId(effectiveBranchId ?? accessibleBranches[0]?.id ?? "");
    setGStatus("active");
    setGCreateAccount(true);
    setGPassword("Parent@123");
    setShowGuardianForm(true);
  }

  function openEditGuardianForm(g: ParentGuardianRecord) {
    setEditingGuardianId(g.id);
    setGName(g.full_name);
    setGEmail(g.email);
    setGPhone(g.phone);
    setGAltPhone(g.alternate_phone ?? "");
    setGOccupation(g.occupation ?? "");
    setGAddress(g.address ?? "");
    setGContactMethod(g.preferred_contact_method);
    setGCampusId(g.preferred_campus_id ?? effectiveBranchId ?? accessibleBranches[0]?.id ?? "");
    setGStatus(g.status);
    setGCreateAccount(!g.user_id);
    setGPassword("Parent@123");
    setShowGuardianForm(true);
  }

  function handleSaveGuardian(e: React.FormEvent) {
    e.preventDefault();
    try {
      const saved = upsertParentGuardian(
        {
          id: editingGuardianId,
          full_name: gName,
          email: gEmail,
          phone: gPhone,
          alternate_phone: gAltPhone || null,
          occupation: gOccupation || null,
          address: gAddress || null,
          preferred_contact_method: gContactMethod,
          preferred_campus_id: gCampusId || null,
          status: gStatus,
          createPortalAccount: gCreateAccount,
          portalPassword: gPassword,
        },
        { userId: user?.id, roles },
      );
      toast.success(
        `Guardian profile "${saved.full_name}" ${editingGuardianId ? "updated" : "created"}.`,
      );
      setShowGuardianForm(false);
      void qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  function openNewLinkPanel(guardianId?: string) {
    setEditingLinkId(undefined);
    setLinkParentId(guardianId ?? guardians[0]?.guardian.id ?? "");
    setLinkStudentId(branchStudents[0]?.id ?? "");
    setLinkRelation("Father");
    setLinkStatus("active");
    setLinkPrimary(true);
    setLinkFeePayer(true);
    setLinkCanPickup(true);
    setLinkPerms({ ...DEFAULT_PARENT_CHILD_PERMISSIONS });
    setLinkPanelOpen(true);
  }

  function openEditLinkPanel(link: ParentChildLink) {
    setEditingLinkId(link.id);
    setLinkParentId(link.parent_id);
    setLinkStudentId(link.student_id);
    setLinkRelation(link.relationship);
    setLinkStatus(link.status);
    setLinkPrimary(link.is_primary_guardian);
    setLinkFeePayer(link.is_fee_payer);
    setLinkCanPickup(link.can_pickup);
    setLinkPerms({ ...link.permissions });
    setLinkPanelOpen(true);
  }

  function handleSaveLink(e: React.FormEvent) {
    e.preventDefault();
    try {
      const saved = upsertParentChildLink(
        {
          id: editingLinkId,
          parent_id: linkParentId,
          student_id: linkStudentId,
          relationship: linkRelation,
          is_primary_guardian: linkPrimary,
          is_fee_payer: linkFeePayer,
          can_pickup: linkCanPickup,
          status: linkStatus,
          permissions: linkPerms,
        },
        { userId: user?.id, roles },
      );
      toast.success(`Guardian-student relationship updated (${saved.status}).`);
      setLinkPanelOpen(false);
      void qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  function handleLeaveDecision(requestId: string, decision: "approved" | "rejected") {
    try {
      const updated = reviewParentLeaveRequest(
        { requestId, decision, reviewNote: reviewNotes[requestId] },
        { userId: user?.id, roles },
      );
      toast.success(
        `Leave request ${updated.request_code} ${decision === "approved" ? "approved & synced to attendance" : "declined"}.`,
      );
      void qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleStaffReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || sendingReply) return;
    setSendingReply(true);
    try {
      await replyToParentThreadAsStaff(
        {
          threadId: activeThread.thread.id,
          body: staffReplyBody,
          nextStatus: staffReplyStatus,
        },
        { userId: user?.id, roles },
      );
      toast.success("Reply sent to guardian.");
      setStaffReplyBody("");
      await qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSendingReply(false);
    }
  }

  function handleStatusChange(threadId: string, status: ParentMessageThreadStatus) {
    try {
      updateParentThreadStatusAsStaff({ threadId, status }, { userId: user?.id, roles });
      toast.success(`Thread marked as ${status.replace(/_/g, " ")}.`);
      void qc.invalidateQueries({ queryKey: parentQk.all });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Staff · Family Operations"
        title="Parents, Guardians & Family Desk"
        description="Manage guardian profiles, multi-child links, 9-flag relationship permissions, parent leave approvals, and parent communication threads."
        actions={
          <div className="flex flex-wrap gap-2">
            {accessibleBranches.length > 1 && (
              <Select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="w-auto min-w-[180px]"
                aria-label="Filter by campus"
              >
                <option value="all">All Campuses</option>
                {accessibleBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            )}
            {canManageParents && (
              <>
                <GhostButton
                  type="button"
                  onClick={() => openNewLinkPanel()}
                  className="min-h-[40px]"
                >
                  <Link2 className="h-4 w-4" /> Link Child
                </GhostButton>
                <PrimaryButton type="button" onClick={openNewGuardianForm} className="min-h-[40px]">
                  <Plus className="h-4 w-4" /> Add Guardian
                </PrimaryButton>
              </>
            )}
          </div>
        }
      />

      {/* Summary metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <StatCard
          label="Guardians in Scope"
          value={guardians.length}
          hint={`${guardians.filter((g) => g.hasLoginAccount).length} with active login`}
          icon={UsersRound}
        />
        <StatCard
          label="Active Student Links"
          value={guardians.reduce(
            (sum, g) => sum + g.links.filter((l) => l.link.status === "active").length,
            0,
          )}
          hint="Granular permission matrix"
        />
        <StatCard
          label="Pending Leave Requests"
          value={pendingLeaveCount}
          tone={pendingLeaveCount > 0 ? "warning" : "muted"}
          icon={CalendarCheck}
        />
        <StatCard
          label="Unread Parent Messages"
          value={unreadThreadsCount}
          tone={unreadThreadsCount > 0 ? "signal" : "muted"}
          icon={MessageSquare}
        />
      </div>

      {/* Tab switcher */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {canManageParents && (
          <button
            type="button"
            onClick={() => setActiveTab("guardians")}
            className={cn(
              "inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border px-4 py-2 text-xs font-semibold transition",
              activeTab === "guardians"
                ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                : "border-line bg-paper text-foreground hover:border-[color:var(--signal)]/50",
            )}
          >
            <UsersRound className="h-4 w-4" />
            Guardians &amp; Child Links ({guardians.length})
          </button>
        )}
        {canReviewLeave && (
          <button
            type="button"
            onClick={() => setActiveTab("leave")}
            className={cn(
              "inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border px-4 py-2 text-xs font-semibold transition",
              activeTab === "leave"
                ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                : "border-line bg-paper text-foreground hover:border-[color:var(--signal)]/50",
            )}
          >
            <CalendarCheck className="h-4 w-4" />
            Leave Approval Queue ({pendingLeaveCount} pending)
          </button>
        )}
        {canRespondMessages && (
          <button
            type="button"
            onClick={() => setActiveTab("messages")}
            className={cn(
              "inline-flex min-h-[40px] items-center gap-2 rounded-[10px] border px-4 py-2 text-xs font-semibold transition",
              activeTab === "messages"
                ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                : "border-line bg-paper text-foreground hover:border-[color:var(--signal)]/50",
            )}
          >
            <MessageSquare className="h-4 w-4" />
            Parent Messages Inbox ({unreadThreadsCount} unread)
          </button>
        )}
      </div>

      {/* Add / Edit Guardian Panel */}
      {showGuardianForm && canManageParents && (
        <SectionCard
          title={editingGuardianId ? "Edit Guardian Profile" : "Add New Guardian"}
          description="Provision guardian contact details and optionally create an instant Parent Portal account."
          actions={
            <button
              type="button"
              onClick={() => setShowGuardianForm(false)}
              aria-label="Close guardian form"
              className="rounded-full p-1 hover:bg-paper-2"
            >
              <X className="h-4 w-4" />
            </button>
          }
        >
          <form onSubmit={handleSaveGuardian} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Full Name" required>
                <TextInput value={gName} onChange={(e) => setGName(e.target.value)} required />
              </Field>
              <Field label="Email (used for portal sign-in)" required>
                <TextInput
                  type="email"
                  value={gEmail}
                  onChange={(e) => setGEmail(e.target.value)}
                  required
                />
              </Field>
              <Field label="Primary Phone" required>
                <TextInput value={gPhone} onChange={(e) => setGPhone(e.target.value)} required />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Alternate Phone">
                <TextInput value={gAltPhone} onChange={(e) => setGAltPhone(e.target.value)} />
              </Field>
              <Field label="Occupation">
                <TextInput value={gOccupation} onChange={(e) => setGOccupation(e.target.value)} />
              </Field>
              <Field label="Preferred Contact">
                <Select
                  value={gContactMethod}
                  onChange={(e) =>
                    setGContactMethod(e.target.value as "in_app" | "email" | "phone")
                  }
                >
                  <option value="in_app">In-App Portal</option>
                  <option value="email">Email</option>
                  <option value="phone">Phone Call</option>
                </Select>
              </Field>
              <Field label="Status">
                <Select
                  value={gStatus}
                  onChange={(e) =>
                    setGStatus(e.target.value as "active" | "suspended" | "inactive")
                  }
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="inactive">Inactive</option>
                </Select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Residential Address">
                <TextInput value={gAddress} onChange={(e) => setGAddress(e.target.value)} />
              </Field>
              <Field label="Preferred Campus">
                <Select value={gCampusId} onChange={(e) => setGCampusId(e.target.value)}>
                  <option value="">Across Campuses</option>
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-4 rounded-[12px] border border-line bg-paper-2/40 p-3 text-xs">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={gCreateAccount}
                  onChange={(e) => setGCreateAccount(e.target.checked)}
                />
                <KeyRound className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                Provision Parent Portal login account if missing
              </label>
              {gCreateAccount && (
                <div className="flex items-center gap-2">
                  <span>Initial Password:</span>
                  <TextInput
                    value={gPassword}
                    onChange={(e) => setGPassword(e.target.value)}
                    className="h-8 w-40 text-xs"
                  />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setShowGuardianForm(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton type="submit">Save Guardian</PrimaryButton>
            </div>
          </form>
        </SectionCard>
      )}

      {/* Link Child & 9-Permission Matrix Editor */}
      {linkPanelOpen && canManageParents && (
        <SectionCard
          title={editingLinkId ? "Edit Guardian-Child Permissions" : "Link Guardian to Student"}
          description="Configure guardian custody role, fee-payer status, pickup authorization, and per-child feature permissions."
          action={
            <button
              type="button"
              onClick={() => setLinkPanelOpen(false)}
              aria-label="Close permission panel"
              className="rounded-full p-1 hover:bg-paper-2"
            >
              <X className="h-4 w-4" />
            </button>
          }
        >
          <form onSubmit={handleSaveLink} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Guardian" required>
                <Select
                  value={linkParentId}
                  onChange={(e) => setLinkParentId(e.target.value)}
                  disabled={Boolean(editingLinkId)}
                >
                  {guardians.map((g) => (
                    <option key={g.guardian.id} value={g.guardian.id}>
                      {g.guardian.full_name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Student" required>
                <Select
                  value={linkStudentId}
                  onChange={(e) => setLinkStudentId(e.target.value)}
                  disabled={Boolean(editingLinkId)}
                >
                  {branchStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name} ({st.classLabel} · {st.admission_no})
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Relationship" required>
                <Select
                  value={linkRelation}
                  onChange={(e) => setLinkRelation(e.target.value as ParentGuardianRelation)}
                >
                  {RELATIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Link Status" required>
                <Select
                  value={linkStatus}
                  onChange={(e) =>
                    setLinkStatus(e.target.value as "active" | "suspended" | "revoked")
                  }
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="revoked">Revoked</option>
                </Select>
              </Field>
            </div>

            <div className="flex flex-wrap gap-5 rounded-[12px] border border-line bg-paper-2/40 px-4 py-3 text-xs">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={linkPrimary}
                  onChange={(e) => setLinkPrimary(e.target.checked)}
                />
                Primary Guardian
              </label>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={linkFeePayer}
                  onChange={(e) => setLinkFeePayer(e.target.checked)}
                />
                Designated Fee Payer
              </label>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={linkCanPickup}
                  onChange={(e) => setLinkCanPickup(e.target.checked)}
                />
                Authorized for Campus Pickup
              </label>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <ShieldCheck className="h-4 w-4 text-[color:var(--signal)]" />
                Granular Relationship Permissions (enforced immediately at API &amp; UI boundaries)
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {PARENT_CHILD_PERMISSION_LABELS.map((perm) => (
                  <label
                    key={perm.key}
                    className="flex cursor-pointer items-start gap-2.5 rounded-[12px] border border-line bg-paper p-3 text-xs hover:border-[color:var(--signal)]/40"
                  >
                    <input
                      type="checkbox"
                      checked={linkPerms[perm.key]}
                      onChange={(e) =>
                        setLinkPerms((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                      }
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-semibold text-foreground">{perm.label}</div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        {perm.description}
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setLinkPanelOpen(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton type="submit">Save Relationship &amp; Permissions</PrimaryButton>
            </div>
          </form>
        </SectionCard>
      )}

      {/* TAB 1: GUARDIANS & CHILD LINKS */}
      {activeTab === "guardians" && canManageParents && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search guardian name, email, phone, student, or admission no..."
              className="max-w-md"
            />
          </div>

          {dirQ.isLoading ? (
            <LoadingRows rows={4} height={80} />
          ) : dirQ.isError ? (
            <ErrorState
              message={dirQ.error instanceof Error ? dirQ.error.message : undefined}
              onRetry={() => void dirQ.refetch()}
            />
          ) : guardians.length === 0 ? (
            <EmptyState
              icon={UsersRound}
              title="No guardian records matched"
              description="Use Add Guardian above to register a guardian and link students."
            />
          ) : (
            <div className="space-y-4">
              {guardians.map(({ guardian, hasLoginAccount, links }) => (
                <SectionCard
                  key={guardian.id}
                  title={guardian.full_name}
                  description={`${guardian.email} · ${guardian.phone}${guardian.occupation ? ` · ${guardian.occupation}` : ""}`}
                  actions={
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill status={guardian.status === "active" ? "approved" : "declined"}>
                        {guardian.status}
                      </StatusPill>
                      <StatusPill status={hasLoginAccount ? "published" : "draft"}>
                        {hasLoginAccount ? "Login Active" : "No Login"}
                      </StatusPill>
                      <GhostButton
                        type="button"
                        onClick={() => openEditGuardianForm(guardian)}
                        className="h-8 px-2.5 text-xs"
                      >
                        Edit
                      </GhostButton>
                      <GhostButton
                        type="button"
                        onClick={() => openNewLinkPanel(guardian.id)}
                        className="h-8 px-2.5 text-xs"
                      >
                        <Link2 className="h-3.5 w-3.5" /> Link Child
                      </GhostButton>
                    </div>
                  }
                >
                  {links.length === 0 ? (
                    <div className="text-xs text-[color:var(--ink-soft)]">
                      No students linked yet. Click <strong>Link Child</strong> to associate a
                      student.
                    </div>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-2 [&>*]:min-w-0">
                      {links.map((item) => {
                        const enabledCount = PARENT_CHILD_PERMISSION_LABELS.filter(
                          (p) => item.link.permissions[p.key],
                        ).length;
                        return (
                          <div
                            key={item.link.id}
                            className="flex items-start justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-3.5 text-xs"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-foreground">
                                  {item.studentName}
                                </span>
                                <StatusPill
                                  status={item.link.status === "active" ? "approved" : "declined"}
                                >
                                  {item.link.status}
                                </StatusPill>
                              </div>
                              <div className="text-[color:var(--ink-soft)]">
                                {item.link.relationship} · Class {item.classLabel} ·{" "}
                                {item.admissionNo} · {item.branchName}
                              </div>
                              <div className="text-[11px] text-[color:var(--ink-soft)]">
                                {enabledCount}/9 permissions enabled
                                {item.link.is_primary_guardian ? " · Primary" : ""}
                                {item.link.is_fee_payer ? " · Fee Payer" : ""}
                                {item.link.can_pickup ? " · Pickup Auth" : ""}
                              </div>
                            </div>
                            <GhostButton
                              type="button"
                              onClick={() => openEditLinkPanel(item.link)}
                              className="h-8 shrink-0 px-2.5 text-[11px]"
                            >
                              Permissions
                            </GhostButton>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </SectionCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: LEAVE APPROVAL QUEUE */}
      {activeTab === "leave" && canReviewLeave && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Select
              value={leaveStatusFilter}
              onChange={(e) => setLeaveStatusFilter(e.target.value as ParentLeaveStatus | "all")}
              className="w-auto min-w-[180px]"
              aria-label="Filter leave requests by status"
            >
              <option value="all">All Requests</option>
              <option value="pending">Pending Review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Declined</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>

          {leaveQ.isLoading ? (
            <LoadingRows rows={4} height={80} />
          ) : leaveQ.isError ? (
            <ErrorState
              message={leaveQ.error instanceof Error ? leaveQ.error.message : undefined}
              onRetry={() => void leaveQ.refetch()}
            />
          ) : leaveItems.length === 0 ? (
            <EmptyState
              icon={CalendarCheck}
              title="No parent leave requests"
              description="Submitted parent leave applications appear here for review and automatic excused attendance sync."
            />
          ) : (
            <div className="space-y-3">
              {leaveItems.map(({ request, studentName, admissionNo, classLabel, branchName }) => (
                <SectionCard
                  key={request.id}
                  title={`${studentName} · ${request.leave_type}`}
                  description={`${request.request_code} · Class ${classLabel} (${admissionNo}) · ${branchName} · Submitted by ${request.parent_name}`}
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
                    <div className="mono font-medium text-foreground">
                      Dates: {request.from_date}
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
                          placeholder="Optional review note for parent..."
                          className="min-w-[220px] flex-1"
                        />
                        <PrimaryButton
                          type="button"
                          onClick={() => handleLeaveDecision(request.id, "approved")}
                          className="min-h-[40px]"
                        >
                          <Check className="h-4 w-4" /> Approve &amp; Sync Attendance
                        </PrimaryButton>
                        <GhostButton
                          type="button"
                          onClick={() => handleLeaveDecision(request.id, "rejected")}
                          className="min-h-[40px] text-destructive"
                        >
                          Decline
                        </GhostButton>
                      </div>
                    ) : (
                      <div className="border-t border-line pt-2 text-[11px] text-[color:var(--ink-soft)]">
                        Reviewed by {request.reviewed_by_name ?? "School"}
                        {request.review_note ? ` · "${request.review_note}"` : ""}
                        {request.synced_to_attendance ? " · Synced to attendance as Excused" : ""}
                      </div>
                    )}
                  </div>
                </SectionCard>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PARENT MESSAGES INBOX */}
      {activeTab === "messages" && canRespondMessages && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Select
              value={threadStatusFilter}
              onChange={(e) =>
                setThreadStatusFilter(e.target.value as ParentMessageThreadStatus | "all")
              }
              className="w-auto min-w-[180px]"
              aria-label="Filter threads by status"
            >
              <option value="all">All Threads</option>
              <option value="open">Open</option>
              <option value="in_progress">In Progress</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </Select>
          </div>

          {threadsQ.isLoading ? (
            <LoadingRows rows={4} height={80} />
          ) : threadsQ.isError ? (
            <ErrorState
              message={threadsQ.error instanceof Error ? threadsQ.error.message : undefined}
              onRetry={() => void threadsQ.refetch()}
            />
          ) : threadItems.length === 0 ? (
            <EmptyState
              icon={MessageSquare}
              title="No parent message threads"
              description="Parent inquiries for your authorized campuses appear here."
            />
          ) : (
            <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr] [&>*]:min-w-0">
              <SectionCard title={`Inbox (${threadItems.length})`}>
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
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-semibold">
                                {item.thread.subject}
                              </span>
                              {item.thread.unread_by_school && (
                                <span className="rounded-full bg-[color:var(--signal)] px-2 py-0.5 text-[10px] font-semibold text-white">
                                  Unread
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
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
                        <div className="mono mt-1 flex items-center justify-between text-[11px] text-[color:var(--ink-soft)]">
                          <span>
                            {item.thread.thread_code} · {item.thread.category}
                          </span>
                          <span>{item.thread.last_message_at.slice(0, 10)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </SectionCard>

              <SectionCard
                title={activeThread ? activeThread.thread.subject : "Select a thread"}
                description={
                  activeThread
                    ? `${activeThread.thread.parent_name} -> ${activeThread.studentName} (${activeThread.branchName})`
                    : undefined
                }
                actions={
                  activeThread ? (
                    <div className="flex gap-1.5">
                      {activeThread.thread.status !== "resolved" ? (
                        <GhostButton
                          type="button"
                          onClick={() => handleStatusChange(activeThread.thread.id, "resolved")}
                          className="h-8 px-2.5 text-xs"
                        >
                          Mark Resolved
                        </GhostButton>
                      ) : (
                        <GhostButton
                          type="button"
                          onClick={() => handleStatusChange(activeThread.thread.id, "open")}
                          className="h-8 px-2.5 text-xs"
                        >
                          Reopen
                        </GhostButton>
                      )}
                    </div>
                  ) : undefined
                }
              >
                {activeThread && (
                  <div className="space-y-4">
                    <div className="space-y-3">
                      {activeThread.entries.map((msg) => {
                        const isSchool = msg.sender_side === "school";
                        return (
                          <div
                            key={msg.id}
                            className={cn(
                              "rounded-[14px] border p-3.5 text-xs",
                              isSchool
                                ? "border-[color:var(--signal)]/30 bg-[color:var(--signal-soft)]/30"
                                : "border-line bg-paper-2/60",
                            )}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold">
                                {msg.sender_name}{" "}
                                <span className="font-normal text-[color:var(--ink-soft)]">
                                  ({isSchool ? "School" : "Parent"})
                                </span>
                              </span>
                              <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                                {msg.created_at.replace("T", " ").slice(0, 16)}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap">{msg.body}</p>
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

                    <form
                      onSubmit={handleStaffReply}
                      className="space-y-3 border-t border-line pt-4"
                    >
                      <Field label="School Reply">
                        <TextArea
                          value={staffReplyBody}
                          onChange={(e) => setStaffReplyBody(e.target.value)}
                          placeholder="Reply to guardian..."
                          required
                        />
                      </Field>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Select
                          value={staffReplyStatus}
                          onChange={(e) =>
                            setStaffReplyStatus(e.target.value as ParentMessageThreadStatus)
                          }
                          className="w-auto min-w-[170px]"
                        >
                          <option value="in_progress">Set In Progress</option>
                          <option value="resolved">Set Resolved</option>
                          <option value="closed">Set Closed</option>
                        </Select>
                        <PrimaryButton
                          type="submit"
                          loading={sendingReply}
                          className="min-h-[40px]"
                        >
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
