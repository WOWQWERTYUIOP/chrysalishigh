import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Building2,
  CheckSquare,
  Download,
  History,
  Mail,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  Square,
  UserCheck,
  UserMinus,
  X,
} from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  ProgressBar,
  SectionCard,
  Select,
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
  approveExitCase,
  completeExitAndDeactivateAccess,
  getHrEmployeeDetail,
  getOrCreateOnboardingChecklist,
  hrQk,
  isEmployeeSeparated,
  listHrDirectory,
  recordExitInterview,
  saveHrEmployee,
  submitExitCase,
  toggleOnboardingTask,
  updateExitHandoverItem,
} from "@/lib/hr-api";
import type {
  EmployeeCategory,
  EmployeeStatus,
  EmployeeTransportMeta,
  EmploymentType,
  HrEmployee,
  HrExitCase,
} from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/directory")({
  validateSearch: (search: Record<string, unknown>): { employeeId?: string } => ({
    employeeId: typeof search.employeeId === "string" ? search.employeeId : undefined,
  }),
  component: HrDirectoryPage,
});

const STATUS_BADGE_MAP: Record<EmployeeStatus, string> = {
  active: "approved",
  probation: "pending",
  on_leave: "leave",
  notice_period: "pending",
  suspended: "declined",
  resigned: "declined",
  terminated: "declined",
  transferred: "draft",
  retired: "draft",
  inactive: "declined",
};

function HrDirectoryPage() {
  const { employeeId } = Route.useSearch();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { selectedBranchId, branches } = useBranchScope();
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedEmp, setSelectedEmp] = useState<HrEmployee | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<HrEmployee | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: hrQk.employees(user?.id, selectedBranchId),
    queryFn: () => listHrDirectory({ userId: user?.id, branchId: selectedBranchId }),
  });

  useEffect(() => {
    if (!employeeId || !data?.employees) return;
    const match = data.employees.find((e) => e.id === employeeId);
    if (match) setSelectedEmp(match);
  }, [employeeId, data?.employees]);

  const deptMap = useMemo(
    () => new Map((data?.departments ?? []).map((d) => [d.id, d])),
    [data?.departments],
  );
  const desigMap = useMemo(
    () => new Map((data?.designations ?? []).map((d) => [d.id, d])),
    [data?.designations],
  );
  const branchMap = useMemo(
    () => new Map((data?.branches ?? []).map((b) => [b.id, b])),
    [data?.branches],
  );

  const categories = data?.config?.employee_categories ?? [
    "Teaching",
    "Non-Teaching",
    "Admin",
    "HR",
    "Finance",
    "Security",
    "Transport",
    "Maintenance",
    "Management",
  ];
  const statuses: EmployeeStatus[] = data?.config?.employee_statuses ?? [
    "active",
    "probation",
    "on_leave",
    "notice_period",
    "suspended",
    "resigned",
    "terminated",
    "transferred",
    "retired",
    "inactive",
  ];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.employees ?? []).filter((e) => {
      if (deptFilter !== "all" && e.department_id !== deptFilter) return false;
      if (categoryFilter !== "all" && (e.category ?? "Teaching") !== categoryFilter) return false;
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.full_name.toLowerCase().includes(q) ||
        e.employee_no.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q) ||
        (e.category ?? "").toLowerCase().includes(q) ||
        (e.subject_specialization ?? "").toLowerCase().includes(q)
      );
    });
  }, [data?.employees, deptFilter, categoryFilter, statusFilter, search]);

  const saveMut = useMutation({
    mutationFn: (payload: Parameters<typeof saveHrEmployee>[0]) => saveHrEmployee(payload),
    onSuccess: (saved) => {
      toast.success(`${saved.full_name} saved to directory.`);
      qc.invalidateQueries({ queryKey: ["hr"] });
      setFormOpen(false);
      setEditing(null);
      if (selectedEmp?.id === saved.id) setSelectedEmp(saved);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Workforce Directory"
        title="Authoritative Employee Master"
        description="Unified staff records, 360° timelines, onboarding checklists, transport readiness, and controlled exit tracking."
        actions={
          <PrimaryButton
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Employee
          </PrimaryButton>
        }
      />

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--ink-soft)]" />
          <TextInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, ID, email, category, or specialization…"
            className="pl-10"
          />
        </div>
        <Select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="sm:w-44"
        >
          <option value="all">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </Select>
        <Select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="sm:w-44"
        >
          <option value="all">All Departments</option>
          {(data?.departments ?? []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="sm:w-40"
        >
          <option value="all">All Statuses</option>
          {statuses.map((st) => (
            <option key={st} value={st}>
              {st.replace(/_/g, " ")}
            </option>
          ))}
        </Select>
      </div>

      {isLoading ? (
        <LoadingRows rows={6} height={54} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching employees"
          description="Try clearing search filters or add a new staff member."
        />
      ) : (
        <SectionCard bodyClassName="p-0 sm:p-0">
          <TableWrap>
            <table className="w-full min-w-[820px] border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Employee</Th>
                  <Th>Branch</Th>
                  <Th>Category & Role</Th>
                  <Th>Type</Th>
                  <Th>Leave / Access</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Action</Th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((emp) => {
                  const br = branchMap.get(emp.branch_id);
                  const dept = deptMap.get(emp.department_id);
                  const desig = desigMap.get(emp.designation_id);
                  return (
                    <tr
                      key={emp.id}
                      className="cursor-pointer transition-colors hover:bg-paper-2/50"
                      onClick={() => setSelectedEmp(emp)}
                    >
                      <Td>
                        <div className="font-semibold text-foreground">{emp.full_name}</div>
                        <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                          {emp.employee_no} · {emp.email}
                        </div>
                      </Td>
                      <Td>
                        <span className="inline-flex items-center gap-1 text-xs font-medium">
                          <Building2 className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                          {br?.name.replace("Chrysalis High · ", "") ?? emp.branch_id}
                        </span>
                      </Td>
                      <Td>
                        <div className="text-xs font-medium">{desig?.title ?? "—"}</div>
                        <div className="text-[11px] text-[color:var(--ink-soft)]">
                          {emp.category ?? "Teaching"} · {dept?.name ?? "—"}
                        </div>
                      </Td>
                      <Td>
                        <span className="text-xs text-[color:var(--ink-soft)]">
                          {emp.employment_type}
                        </span>
                      </Td>
                      <Td>
                        <div className="mono text-xs font-semibold">
                          {emp.leave_balance_days}d bal
                        </div>
                        <div className="text-[11px] text-[color:var(--ink-soft)]">
                          {emp.access_active === false ? "Access Off" : "Portal Active"}
                        </div>
                      </Td>
                      <Td>
                        <StatusPill status={STATUS_BADGE_MAP[emp.status] ?? "pending"}>
                          {emp.status.replace(/_/g, " ")}
                        </StatusPill>
                      </Td>
                      <Td className="text-right">
                        <GhostButton
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditing(emp);
                            setFormOpen(true);
                          }}
                          className="px-2.5 py-1 text-xs"
                        >
                          Edit
                        </GhostButton>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </SectionCard>
      )}

      {selectedEmp && (
        <Employee360Drawer
          emp={selectedEmp}
          onClose={() => setSelectedEmp(null)}
          onEdit={() => {
            setEditing(selectedEmp);
            setFormOpen(true);
          }}
        />
      )}

      {formOpen && (
        <EmployeeFormModal
          initial={editing}
          branches={branches}
          departments={data?.departments ?? []}
          designations={data?.designations ?? []}
          categories={categories}
          statuses={statuses}
          defaultBranchId={selectedBranchId !== "all" ? selectedBranchId : (branches[0]?.id ?? "")}
          pending={saveMut.isPending}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSubmit={(vals) =>
            saveMut.mutate({
              ...vals,
              id: editing?.id,
              userId: user?.id,
            })
          }
        />
      )}
    </div>
  );
}

type DrawerTab = "overview" | "timeline" | "onboarding" | "attendance" | "docs" | "exit";

function Employee360Drawer({
  emp,
  onClose,
  onEdit,
}: {
  emp: HrEmployee;
  onClose: () => void;
  onEdit: () => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<DrawerTab>("overview");
  const [exitType, setExitType] = useState<HrExitCase["exit_type"]>("Resignation");
  const [exitReason, setExitReason] = useState("");
  const [noticeDays, setNoticeDays] = useState("30");
  const [proposedLwd, setProposedLwd] = useState(
    new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  );
  const [approvedLwd, setApprovedLwd] = useState(
    new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  );
  const [interviewNotes, setInterviewNotes] = useState("");
  const [deactivateAccess, setDeactivateAccess] = useState(true);

  const { data: detail, isLoading } = useQuery({
    queryKey: hrQk.employeeDetail(emp.id),
    queryFn: () => getHrEmployeeDetail(emp.id),
  });

  const onboardingQuery = useQuery({
    queryKey: hrQk.onboarding(emp.id),
    queryFn: () => getOrCreateOnboardingChecklist(emp.id),
    enabled: tab === "onboarding",
  });

  const toggleTaskMut = useMutation({
    mutationFn: (vars: { checklistId: string; taskId: string; completed: boolean }) =>
      toggleOnboardingTask(vars),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr"] });
      toast.success("Onboarding task updated.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const submitExitMut = useMutation({
    mutationFn: () =>
      submitExitCase({
        employee_id: emp.id,
        exit_type: exitType,
        reason: exitReason,
        notice_period_days: Number(noticeDays) || 30,
        proposed_last_working_day: proposedLwd,
      }),
    onSuccess: () => {
      toast.success("Exit case opened.");
      setExitReason("");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const approveExitMut = useMutation({
    mutationFn: (exitCaseId: string) =>
      approveExitCase({ exitCaseId, approved_last_working_day: approvedLwd }),
    onSuccess: () => {
      toast.success("Exit approved · Notice period started.");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handoverMut = useMutation({
    mutationFn: (vars: { exitCaseId: string; itemId: string; completed: boolean }) =>
      updateExitHandoverItem(vars),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hr"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const interviewMut = useMutation({
    mutationFn: (exitCaseId: string) =>
      recordExitInterview({
        exitCaseId,
        notes: interviewNotes,
        completed: true,
      }),
    onSuccess: () => {
      toast.success("Exit interview saved.");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const completeExitMut = useMutation({
    mutationFn: (exitCaseId: string) =>
      completeExitAndDeactivateAccess({
        exitCaseId,
        deactivateAccess,
      }),
    onSuccess: () => {
      toast.success("Separation completed. Historical HR & payroll records retained.");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const liveEmp = detail?.employee ?? emp;
  const exitCase = detail?.exitCase;
  const checklist = onboardingQuery.data ?? detail?.onboarding;
  const checklistDone = checklist ? checklist.tasks.filter((t) => t.completed).length : 0;
  const checklistPct = checklist?.tasks.length
    ? Math.round((checklistDone / checklist.tasks.length) * 100)
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-2xl flex-col overflow-hidden border-l border-line bg-paper shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b border-line p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span className="mono text-[10px] uppercase tracking-[0.16em] text-[color:var(--signal)]">
                {liveEmp.employee_no} · {liveEmp.category ?? "Teaching"}
              </span>
              <h3 className="mt-1 text-xl font-bold tracking-tight">{liveEmp.full_name}</h3>
              <p className="text-xs text-[color:var(--ink-soft)]">
                {detail?.designation?.title ?? "—"} · {detail?.department?.name ?? "—"} ·{" "}
                {detail?.branch?.name.replace("Chrysalis High · ", "") ?? "—"}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-line p-1.5 text-[color:var(--ink-soft)] hover:text-foreground"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <StatusPill status={STATUS_BADGE_MAP[liveEmp.status] ?? "pending"}>
              {liveEmp.status.replace(/_/g, " ")}
            </StatusPill>
            <span className="rounded-full border border-line bg-paper-2 px-2.5 py-1 text-[11px] font-medium">
              {liveEmp.employment_type}
            </span>
            {detail?.designation?.pay_band && (
              <span className="mono rounded-full border border-line bg-paper-2 px-2.5 py-1 text-[11px]">
                Band {detail.designation.pay_band}
              </span>
            )}
            <span
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                liveEmp.access_active === false
                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                  : "border-line bg-paper-2 text-foreground"
              }`}
            >
              {liveEmp.access_active === false ? "Access Deactivated" : "Portal Access Active"}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {(
              [
                ["overview", "Overview & Contract"],
                ["timeline", "Timeline"],
                ["onboarding", "Onboarding"],
                ["attendance", "Attendance & Leave"],
                ["docs", "Docs & Training"],
                ["exit", "Exit & Separation"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  tab === k
                    ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)] text-[color:var(--signal)]"
                    : "border-line bg-paper-2 text-[color:var(--ink-soft)] hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {isLoading ? (
            <LoadingRows rows={4} height={54} />
          ) : tab === "overview" ? (
            <div className="space-y-4">
              <dl className="grid gap-3 sm:grid-cols-2">
                <DetailRow label="Qualification" value={liveEmp.qualification || "—"} />
                <DetailRow label="Reporting Manager" value={liveEmp.reporting_manager || "—"} />
                <DetailRow label="Joining Date" value={liveEmp.joining_date} />
                <DetailRow
                  label="Probation / Contract End"
                  value={
                    liveEmp.probation_end_date ||
                    liveEmp.contract_end_date ||
                    "Permanent / Confirmed"
                  }
                />
                <DetailRow
                  label="Date of Birth / Gender"
                  value={`${liveEmp.dob ?? "—"} · ${liveEmp.gender ?? "—"}`}
                />
                <DetailRow
                  label="Bank / Tax ID (Masked)"
                  value={`${liveEmp.bank_account_masked ?? "—"} (${liveEmp.bank_ifsc ?? "—"}) · PAN ${liveEmp.tax_id_masked ?? "—"}`}
                />
                {detail?.compProfile && (
                  <DetailRow
                    label="Monthly Compensation (Net / Gross)"
                    value={`₹${detail.compProfile.net_monthly_inr.toLocaleString("en-IN")} / ₹${detail.compProfile.gross_monthly_inr.toLocaleString("en-IN")}`}
                  />
                )}
                <DetailRow
                  label="Last Working Day"
                  value={
                    liveEmp.last_working_day ??
                    (isEmployeeSeparated(liveEmp.status) ? "Separated" : "Active")
                  }
                />
              </dl>

              {liveEmp.address && <DetailRow label="Address" value={liveEmp.address} />}
              {liveEmp.emergency_contact && (
                <DetailRow
                  label="Emergency Contact"
                  value={`${liveEmp.emergency_contact.name} (${liveEmp.emergency_contact.relation}) · ${liveEmp.emergency_contact.phone}`}
                />
              )}
              {liveEmp.transport_meta && (
                <div className="rounded-[12px] border border-line bg-paper-2 p-3 text-xs">
                  <div className="mono text-[10px] font-semibold uppercase tracking-wider text-[color:var(--signal)]">
                    Transport Readiness Metadata
                  </div>
                  <div className="mt-1.5 grid gap-1 sm:grid-cols-2">
                    <span>Role: {liveEmp.transport_meta.transport_role ?? "—"}</span>
                    <span>Licence: {liveEmp.transport_meta.licence_number ?? "—"}</span>
                    <span>Licence Expiry: {liveEmp.transport_meta.licence_expiry ?? "—"}</span>
                    <span>
                      Medical Expiry: {liveEmp.transport_meta.medical_clearance_expiry ?? "—"}
                    </span>
                    <span>
                      Route / Vehicle: {liveEmp.transport_meta.assigned_route_code ?? "—"} /{" "}
                      {liveEmp.transport_meta.assigned_vehicle_no ?? "—"}
                    </span>
                    <span>
                      Verification: {liveEmp.transport_meta.verification_status ?? "pending"}
                    </span>
                  </div>
                </div>
              )}

              <div className="rounded-[12px] border border-line bg-paper-2 p-3">
                <dt className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Official Contact
                </dt>
                <dd className="mt-1.5 flex flex-wrap gap-4 text-xs">
                  <span className="flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                    {liveEmp.email}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                    {liveEmp.phone}
                  </span>
                </dd>
              </div>
            </div>
          ) : tab === "timeline" ? (
            <div className="space-y-3">
              {(detail?.history ?? []).length === 0 ? (
                <EmptyState title="No lifecycle events logged yet" icon={History} />
              ) : (
                (detail?.history ?? []).map((h) => (
                  <div key={h.id} className="rounded-[12px] border border-line bg-paper-2/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{h.title}</span>
                      <span className="mono text-[10px] text-[color:var(--ink-soft)]">
                        {h.effective_date}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[color:var(--ink-soft)]">{h.details}</p>
                    <p className="mt-1 text-[10px] text-[color:var(--ink-soft)]">
                      Recorded by {h.actor_name}
                    </p>
                  </div>
                ))
              )}
            </div>
          ) : tab === "onboarding" ? (
            <div className="space-y-4">
              {onboardingQuery.isLoading || !checklist ? (
                <LoadingRows rows={4} height={44} />
              ) : (
                <>
                  <ProgressBar
                    value={checklistPct}
                    label={`${checklistDone} of ${checklist.tasks.length} onboarding steps complete (${checklist.status.replace(/_/g, " ")})`}
                  />
                  <div className="space-y-2">
                    {checklist.tasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        disabled={toggleTaskMut.isPending}
                        onClick={() =>
                          toggleTaskMut.mutate({
                            checklistId: checklist.id,
                            taskId: task.id,
                            completed: !task.completed,
                          })
                        }
                        className="flex w-full items-start gap-3 rounded-[12px] border border-line bg-paper-2/50 p-3 text-left transition hover:border-[color:var(--signal)]"
                      >
                        {task.completed ? (
                          <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                        ) : (
                          <Square className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--ink-soft)]" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-xs font-semibold ${task.completed ? "line-through text-[color:var(--ink-soft)]" : ""}`}
                          >
                            {task.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            {task.category} · Owner: {task.assigned_to}
                            {task.completed_by ? ` · Completed by ${task.completed_by}` : ""}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : tab === "attendance" ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <DetailRow
                  label="Computed Attendance Rate"
                  value={
                    detail?.attendancePct !== null && detail?.attendancePct !== undefined
                      ? `${detail.attendancePct}%`
                      : "No Attendance Logs"
                  }
                />
                <DetailRow
                  label="Remaining Leave Balance"
                  value={`${liveEmp.leave_balance_days} days`}
                />
              </div>
              {(detail?.leaveBalances ?? []).length > 0 && (
                <div className="rounded-[12px] border border-line bg-paper-2/50 p-3">
                  <div className="mono mb-2 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Category Leave Balances
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(detail?.leaveBalances ?? []).map((b) => {
                      const rem = Math.max(
                        0,
                        b.accrued_days + b.carried_forward_days - b.used_days - b.pending_days,
                      );
                      return (
                        <div
                          key={b.id}
                          className="rounded-[10px] border border-line bg-paper p-2.5 text-xs"
                        >
                          <div className="font-semibold">
                            {b.leave_name} ({b.leave_code})
                          </div>
                          <div className="mono mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            Remaining {rem}d · Used {b.used_days}d · Pending {b.pending_days}d · LWP{" "}
                            {b.lwp_days}d
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Recent Attendance Logs ({detail?.recentLogs.length ?? 0})
                </h4>
                {(detail?.recentLogs ?? []).length === 0 ? (
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    No attendance logs recorded for this employee yet.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {(detail?.recentLogs ?? []).slice(0, 12).map((l) => (
                      <div
                        key={l.id}
                        className="flex items-center justify-between rounded-[10px] border border-line bg-paper-2/40 px-3 py-2 text-xs"
                      >
                        <span className="mono">{l.date}</span>
                        <span>
                          {l.check_in ?? "—"} → {l.check_out ?? "—"}
                        </span>
                        <StatusPill
                          status={
                            l.status === "Present"
                              ? "present"
                              : l.status === "Late"
                                ? "late"
                                : l.status === "Absent"
                                  ? "absent"
                                  : "leave"
                          }
                        >
                          {l.status}
                        </StatusPill>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : tab === "docs" ? (
            <div className="space-y-4">
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Employee Documents ({detail?.documents.length ?? 0})
                </h4>
                {(detail?.documents ?? []).length === 0 ? (
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    No documents uploaded in vault.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(detail?.documents ?? []).map((doc) => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs"
                      >
                        <div>
                          <div className="font-semibold">{doc.title}</div>
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            {doc.category} · Expiry: {doc.expiry_date ?? "None"} ·{" "}
                            {doc.verification_status}
                          </div>
                        </div>
                        <GhostButton
                          type="button"
                          className="px-2.5 py-1 text-xs"
                          onClick={async () => {
                            const ok = await fileVault.downloadFile(doc.file);
                            if (!ok) toast.error("File blob not found in local vault.");
                          }}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </GhostButton>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Training & PD Compliance ({detail?.trainingRecords.length ?? 0})
                </h4>
                {(detail?.trainingRecords ?? []).length === 0 ? (
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    No training enrollments yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(detail?.trainingRecords ?? []).map((tr) => {
                      const prog = detail?.trainingPrograms.find((p) => p.id === tr.program_id);
                      return (
                        <div
                          key={tr.id}
                          className="flex items-center justify-between rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs"
                        >
                          <div>
                            <div className="font-semibold">{prog?.title ?? "Training Program"}</div>
                            <div className="text-[11px] text-[color:var(--ink-soft)]">
                              {prog?.mandatory ? "Mandatory" : "Optional"} · Due{" "}
                              {prog?.due_date ?? "—"}
                            </div>
                          </div>
                          <StatusPill
                            status={
                              tr.status === "completed"
                                ? "approved"
                                : tr.status === "overdue"
                                  ? "absent"
                                  : "pending"
                            }
                          >
                            {tr.status}
                          </StatusPill>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-[12px] border border-line bg-paper-2/60 p-3 text-xs text-[color:var(--ink-soft)]">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <ShieldAlert className="h-4 w-4 text-[color:var(--signal)]" />
                  Controlled Exit & Non-Destructive Record Policy
                </div>
                <p className="mt-1">
                  Completing separation deactivates portal access and clears active class/subject
                  allocations, while preserving all historical HR, attendance, appraisal, and
                  payroll records.
                </p>
              </div>

              {!exitCase ? (
                <form
                  className="space-y-3 rounded-[14px] border border-line bg-paper-2/40 p-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitExitMut.mutate();
                  }}
                >
                  <h4 className="text-sm font-semibold">Initiate Resignation / Exit Case</h4>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Exit Type">
                      <Select
                        value={exitType}
                        onChange={(e) => setExitType(e.target.value as HrExitCase["exit_type"])}
                      >
                        <option value="Resignation">Resignation</option>
                        <option value="Termination">Termination</option>
                        <option value="Retirement">Retirement</option>
                        <option value="Contract End">Contract End</option>
                        <option value="Transfer Out">Transfer Out</option>
                      </Select>
                    </Field>
                    <Field label="Notice Period (days)">
                      <TextInput
                        type="number"
                        min={0}
                        max={180}
                        value={noticeDays}
                        onChange={(e) => setNoticeDays(e.target.value)}
                      />
                    </Field>
                    <Field label="Proposed Last Working Day" required>
                      <TextInput
                        type="date"
                        required
                        value={proposedLwd}
                        onChange={(e) => setProposedLwd(e.target.value)}
                      />
                    </Field>
                  </div>
                  <Field label="Reason / Separation Notes" required>
                    <TextArea
                      required
                      className="min-h-20"
                      value={exitReason}
                      onChange={(e) => setExitReason(e.target.value)}
                      placeholder="Relocation, contract completion, retirement…"
                    />
                  </Field>
                  <PrimaryButton type="submit" loading={submitExitMut.isPending}>
                    <UserMinus className="h-4 w-4" />
                    Submit Exit Case
                  </PrimaryButton>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-[14px] border border-line bg-paper-2/50 p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{exitCase.exit_type}</span>
                      <StatusPill status={exitCase.status === "completed" ? "approved" : "pending"}>
                        {exitCase.status.replace(/_/g, " ")}
                      </StatusPill>
                    </div>
                    <p className="mt-1 text-[color:var(--ink-soft)]">{exitCase.reason}</p>
                    <div className="mono mt-2 text-[11px] text-[color:var(--ink-soft)]">
                      Submitted {exitCase.submitted_on} · Proposed LWD{" "}
                      {exitCase.proposed_last_working_day} · Approved LWD{" "}
                      {exitCase.approved_last_working_day ?? "Pending"}
                    </div>

                    {exitCase.status === "submitted" && (
                      <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
                        <Field label="Approve Last Working Day">
                          <TextInput
                            type="date"
                            value={approvedLwd}
                            onChange={(e) => setApprovedLwd(e.target.value)}
                          />
                        </Field>
                        <PrimaryButton
                          type="button"
                          loading={approveExitMut.isPending}
                          onClick={() => approveExitMut.mutate(exitCase.id)}
                        >
                          Approve & Start Notice Period
                        </PrimaryButton>
                      </div>
                    )}
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                      Handover & Department Clearance
                    </h4>
                    <div className="space-y-2">
                      {exitCase.handover_items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          disabled={exitCase.status === "completed" || handoverMut.isPending}
                          onClick={() =>
                            handoverMut.mutate({
                              exitCaseId: exitCase.id,
                              itemId: item.id,
                              completed: !item.completed,
                            })
                          }
                          className="flex w-full items-start gap-3 rounded-[12px] border border-line bg-paper-2/50 p-3 text-left text-xs"
                        >
                          {item.completed ? (
                            <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                          ) : (
                            <Square className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--ink-soft)]" />
                          )}
                          <div>
                            <div className="font-semibold">{item.label}</div>
                            <div className="text-[11px] text-[color:var(--ink-soft)]">
                              {item.department}
                              {item.verified_by ? ` · Cleared by ${item.verified_by}` : ""}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {exitCase.status !== "completed" && (
                    <div className="space-y-3 rounded-[14px] border border-line bg-paper-2/40 p-4">
                      <Field label="Exit Interview Notes">
                        <TextArea
                          className="min-h-16"
                          value={interviewNotes || exitCase.exit_interview_notes || ""}
                          onChange={(e) => setInterviewNotes(e.target.value)}
                          placeholder="Feedback and knowledge transfer summary…"
                        />
                      </Field>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <GhostButton
                          type="button"
                          disabled={interviewMut.isPending}
                          onClick={() => interviewMut.mutate(exitCase.id)}
                        >
                          Save Exit Interview
                        </GhostButton>
                        <label className="inline-flex items-center gap-2 text-xs">
                          <input
                            type="checkbox"
                            checked={deactivateAccess}
                            onChange={(e) => setDeactivateAccess(e.target.checked)}
                          />
                          Deactivate portal access & clear class duties
                        </label>
                      </div>
                      <PrimaryButton
                        type="button"
                        loading={completeExitMut.isPending}
                        onClick={() => completeExitMut.mutate(exitCase.id)}
                        className="w-full"
                      >
                        Finalise Exit & Mark Separated
                      </PrimaryButton>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line p-4">
          <GhostButton type="button" onClick={onClose}>
            Close
          </GhostButton>
          <PrimaryButton type="button" onClick={onEdit}>
            <UserCheck className="h-4 w-4" />
            Edit Employee Master
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[12px] border border-line bg-paper-2 px-3 py-2.5">
      <dt className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm font-medium text-foreground">{value}</dd>
    </div>
  );
}

function EmployeeFormModal({
  initial,
  branches,
  departments,
  designations,
  categories,
  statuses,
  defaultBranchId,
  pending,
  onClose,
  onSubmit,
}: {
  initial: HrEmployee | null;
  branches: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  designations: { id: string; department_id: string; title: string }[];
  categories: string[];
  statuses: EmployeeStatus[];
  defaultBranchId: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: (v: {
    branch_id: string;
    department_id: string;
    designation_id: string;
    employee_no: string;
    full_name: string;
    email: string;
    phone: string;
    gender: string | null;
    category: EmployeeCategory;
    employment_type: EmploymentType;
    status: EmployeeStatus;
    joining_date: string;
    probation_end_date: string | null;
    contract_end_date: string | null;
    reporting_manager: string;
    qualification: string;
    subject_specialization: string | null;
    dob: string | null;
    address: string | null;
    emergency_contact: { name: string; relation: string; phone: string } | null;
    bank_account_masked: string | null;
    bank_ifsc: string | null;
    tax_id_masked: string | null;
    transport_meta: EmployeeTransportMeta | null;
    monthly_ctc_inr: number;
    leave_balance_days: number;
  }) => void;
}) {
  const [branchId, setBranchId] = useState(initial?.branch_id ?? defaultBranchId);
  const [deptId, setDeptId] = useState(initial?.department_id ?? departments[0]?.id ?? "");
  const filteredDesigs = designations.filter((d) => d.department_id === deptId);
  const [desigId, setDesigId] = useState(
    initial?.designation_id ?? filteredDesigs[0]?.id ?? designations[0]?.id ?? "",
  );
  const [empNo, setEmpNo] = useState(
    initial?.employee_no ?? `EMP-${Math.floor(100 + Math.random() * 900)}`,
  );
  const [fullName, setFullName] = useState(initial?.full_name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "+91 98");
  const [gender, setGender] = useState(initial?.gender ?? "");
  const [category, setCategory] = useState<EmployeeCategory>(initial?.category ?? "Teaching");
  const [empType, setEmpType] = useState<EmploymentType>(initial?.employment_type ?? "Full-Time");
  const [status, setStatus] = useState<EmployeeStatus>(initial?.status ?? "active");
  const [joiningDate, setJoiningDate] = useState(
    initial?.joining_date ?? new Date().toISOString().slice(0, 10),
  );
  const [probationEnd, setProbationEnd] = useState(initial?.probation_end_date ?? "");
  const [contractEnd, setContractEnd] = useState(initial?.contract_end_date ?? "");
  const [dob, setDob] = useState(initial?.dob ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [emergName, setEmergName] = useState(initial?.emergency_contact?.name ?? "");
  const [emergRel, setEmergRel] = useState(
    initial?.emergency_contact?.relation ?? "Spouse / Parent",
  );
  const [emergPhone, setEmergPhone] = useState(initial?.emergency_contact?.phone ?? "");
  const [bankMasked, setBankMasked] = useState(initial?.bank_account_masked ?? "");
  const [ifsc, setIfsc] = useState(initial?.bank_ifsc ?? "");
  const [taxMasked, setTaxMasked] = useState(initial?.tax_id_masked ?? "");
  const [manager, setManager] = useState(initial?.reporting_manager ?? "Campus Principal");
  const [qualification, setQualification] = useState(initial?.qualification ?? "M.Sc, B.Ed");
  const [spec, setSpec] = useState(initial?.subject_specialization ?? "");
  const [ctc, setCtc] = useState(String(initial?.monthly_ctc_inr ?? 62000));
  const [leaveBal, setLeaveBal] = useState(String(initial?.leave_balance_days ?? 12));

  // Transport metadata when category === "Transport"
  const [transportRole, setTransportRole] = useState<
    NonNullable<EmployeeTransportMeta["transport_role"]>
  >(initial?.transport_meta?.transport_role ?? "Driver");
  const [licenceNo, setLicenceNo] = useState(initial?.transport_meta?.licence_number ?? "");
  const [licenceExpiry, setLicenceExpiry] = useState(initial?.transport_meta?.licence_expiry ?? "");
  const [medicalExpiry, setMedicalExpiry] = useState(
    initial?.transport_meta?.medical_clearance_expiry ?? "",
  );
  const [routeCode, setRouteCode] = useState(initial?.transport_meta?.assigned_route_code ?? "");
  const [vehicleNo, setVehicleNo] = useState(initial?.transport_meta?.assigned_vehicle_no ?? "");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold tracking-tight">
            {initial ? "Edit Employee Master Record" : "Add New Employee"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[color:var(--ink-soft)] hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit({
              branch_id: branchId,
              department_id: deptId,
              designation_id: desigId || designations[0]?.id || "",
              employee_no: empNo,
              full_name: fullName,
              email,
              phone,
              gender: gender.trim() || null,
              category,
              employment_type: empType,
              status,
              joining_date: joiningDate,
              probation_end_date: probationEnd || null,
              contract_end_date: contractEnd || null,
              reporting_manager: manager,
              qualification,
              subject_specialization: spec.trim() || null,
              dob: dob || null,
              address: address.trim() || null,
              emergency_contact: emergName.trim()
                ? { name: emergName.trim(), relation: emergRel.trim(), phone: emergPhone.trim() }
                : null,
              bank_account_masked: bankMasked.trim() || null,
              bank_ifsc: ifsc.trim().toUpperCase() || null,
              tax_id_masked: taxMasked.trim().toUpperCase() || null,
              transport_meta:
                category === "Transport"
                  ? {
                      transport_role: transportRole,
                      licence_number: licenceNo.trim() || null,
                      licence_expiry: licenceExpiry || null,
                      medical_clearance_expiry: medicalExpiry || null,
                      assigned_route_code: routeCode.trim() || null,
                      assigned_vehicle_no: vehicleNo.trim() || null,
                      verification_status:
                        licenceExpiry && licenceExpiry < new Date().toISOString().slice(0, 10)
                          ? "expired"
                          : "verified",
                    }
                  : (initial?.transport_meta ?? null),
              monthly_ctc_inr: Number(ctc) || 50000,
              leave_balance_days: Number(leaveBal) || 0,
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Full Name" required>
              <TextInput required value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </Field>
            <Field label="Employee No" required>
              <TextInput required value={empNo} onChange={(e) => setEmpNo(e.target.value)} />
            </Field>
            <Field label="Category" required>
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Work Email" required>
              <TextInput
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Phone" required>
              <TextInput required value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label="Gender">
              <Select value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="">Prefer not to say</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Non-binary">Non-binary</option>
              </Select>
            </Field>
            <Field label="Branch" required>
              <Select value={branchId} onChange={(e) => setBranchId(e.target.value)}>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Department" required>
              <Select
                value={deptId}
                onChange={(e) => {
                  const nextDept = e.target.value;
                  setDeptId(nextDept);
                  const first = designations.find((d) => d.department_id === nextDept);
                  if (first) setDesigId(first.id);
                }}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Designation" required>
              <Select value={desigId} onChange={(e) => setDesigId(e.target.value)}>
                {(filteredDesigs.length > 0 ? filteredDesigs : designations).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Employment Type">
              <Select
                value={empType}
                onChange={(e) => setEmpType(e.target.value as EmploymentType)}
              >
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Probation">Probation</option>
              </Select>
            </Field>
            <Field label="Status">
              <Select value={status} onChange={(e) => setStatus(e.target.value as EmployeeStatus)}>
                {statuses.map((st) => (
                  <option key={st} value={st}>
                    {st.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Joining Date">
              <TextInput
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
              />
            </Field>
            <Field label="Date of Birth">
              <TextInput type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
            </Field>
            <Field label="Probation End Date">
              <TextInput
                type="date"
                value={probationEnd}
                onChange={(e) => setProbationEnd(e.target.value)}
              />
            </Field>
            <Field label="Contract End Date">
              <TextInput
                type="date"
                value={contractEnd}
                onChange={(e) => setContractEnd(e.target.value)}
              />
            </Field>
            <Field label="Reporting Manager">
              <TextInput value={manager} onChange={(e) => setManager(e.target.value)} />
            </Field>
            <Field label="Qualification">
              <TextInput value={qualification} onChange={(e) => setQualification(e.target.value)} />
            </Field>
            <Field label="Subject / Specialization">
              <TextInput
                value={spec}
                onChange={(e) => setSpec(e.target.value)}
                placeholder="Optional"
              />
            </Field>
            <Field label="Bank A/c (Masked)">
              <TextInput
                value={bankMasked}
                onChange={(e) => setBankMasked(e.target.value)}
                placeholder="XXXX-XXXX-4321"
              />
            </Field>
            <Field label="IFSC Code">
              <TextInput
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value)}
                placeholder="HDFC0000123"
              />
            </Field>
            <Field label="PAN / Tax ID (Masked)">
              <TextInput
                value={taxMasked}
                onChange={(e) => setTaxMasked(e.target.value)}
                placeholder="ABCDE1234F"
              />
            </Field>
            <Field label="Monthly CTC (₹)">
              <TextInput
                type="number"
                min={0}
                value={ctc}
                onChange={(e) => setCtc(e.target.value)}
              />
            </Field>
            <Field label="Leave Bal (days)">
              <TextInput
                type="number"
                min={0}
                value={leaveBal}
                onChange={(e) => setLeaveBal(e.target.value)}
              />
            </Field>
            <Field label="Address">
              <TextInput
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Bengaluru residential address"
              />
            </Field>
          </div>

          <div className="grid gap-3 rounded-[14px] border border-line bg-paper-2/40 p-3 sm:grid-cols-3">
            <Field label="Emergency Contact Name">
              <TextInput value={emergName} onChange={(e) => setEmergName(e.target.value)} />
            </Field>
            <Field label="Relation">
              <TextInput value={emergRel} onChange={(e) => setEmergRel(e.target.value)} />
            </Field>
            <Field label="Emergency Phone">
              <TextInput value={emergPhone} onChange={(e) => setEmergPhone(e.target.value)} />
            </Field>
          </div>

          {category === "Transport" && (
            <div className="grid gap-3 rounded-[14px] border border-line bg-paper-2/40 p-3 sm:grid-cols-3">
              <Field label="Transport Role">
                <Select
                  value={transportRole}
                  onChange={(e) =>
                    setTransportRole(
                      e.target.value as NonNullable<EmployeeTransportMeta["transport_role"]>,
                    )
                  }
                >
                  <option value="Driver">Driver</option>
                  <option value="Bus Attendant">Bus Attendant</option>
                  <option value="Transport Supervisor">Transport Supervisor</option>
                  <option value="Transport Coordinator">Transport Coordinator</option>
                </Select>
              </Field>
              <Field label="Licence Number">
                <TextInput value={licenceNo} onChange={(e) => setLicenceNo(e.target.value)} />
              </Field>
              <Field label="Licence Expiry">
                <TextInput
                  type="date"
                  value={licenceExpiry}
                  onChange={(e) => setLicenceExpiry(e.target.value)}
                />
              </Field>
              <Field label="Medical Clearance Expiry">
                <TextInput
                  type="date"
                  value={medicalExpiry}
                  onChange={(e) => setMedicalExpiry(e.target.value)}
                />
              </Field>
              <Field label="Route Code">
                <TextInput value={routeCode} onChange={(e) => setRouteCode(e.target.value)} />
              </Field>
              <Field label="Vehicle No">
                <TextInput value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} />
              </Field>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <GhostButton type="button" onClick={onClose}>
              Cancel
            </GhostButton>
            <PrimaryButton type="submit" loading={pending}>
              Save Employee
            </PrimaryButton>
          </div>
        </form>
      </div>
    </div>
  );
}
