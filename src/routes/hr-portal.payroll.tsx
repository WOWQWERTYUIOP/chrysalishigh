import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Download,
  Eye,
  History,
  IndianRupee,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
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
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { useBranchScope } from "@/lib/portal-scope";
import {
  buildPrintablePayslipHtml,
  createAndCalculatePayrollRun,
  createPayrollAdjustmentRun,
  getTodaySchoolIso,
  hrQk,
  listCompensationProfiles,
  listHrDirectory,
  listPayrollRuns,
  recalculatePayrollRun,
  saveCompensationProfile,
  transitionPayrollRunStatus,
} from "@/lib/hr-api";
import type { HrCompensationProfile, HrPayrollItem, HrPayrollRun } from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/payroll")({
  component: HrPayrollPage,
});

function HrPayrollPage() {
  const qc = useQueryClient();
  const { user, roles } = useAuth();
  const { selectedBranchId, branches } = useBranchScope();
  const [tab, setTab] = useState<"runs" | "compensation" | "payslips">("runs");

  const canManagePayroll = hasRolePermission(roles, "hr_manage_payroll");
  const canApprovePayroll = hasRolePermission(roles, "hr_approve_payroll");

  const [payMonth, setPayMonth] = useState(() => getTodaySchoolIso().slice(0, 7));
  const [runBranchId, setRunBranchId] = useState<string>("scope");
  const [runNotes, setRunNotes] = useState("");
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [reverseTarget, setReverseTarget] = useState<HrPayrollRun | null>(null);
  const [reverseReason, setReverseReason] = useState("");
  const [adjustTarget, setAdjustTarget] = useState<HrPayrollRun | null>(null);
  const [adjEmpId, setAdjEmpId] = useState("");
  const [adjEarn, setAdjEarn] = useState("2000");
  const [adjDed, setAdjDed] = useState("0");
  const [adjRemarks, setAdjRemarks] = useState("");

  // Compensation editing modal
  const [editCompEmpId, setEditCompEmpId] = useState<string | null>(null);
  const [basicInr, setBasicInr] = useState("30000");
  const [hraInr, setHraInr] = useState("12000");
  const [daInr, setDaInr] = useState("6000");
  const [sampleDedInr, setSampleDedInr] = useState("0");
  const [revEffective, setRevEffective] = useState(() => getTodaySchoolIso());
  const [revReason, setRevReason] = useState("");
  const [historyProfile, setHistoryProfile] = useState<HrCompensationProfile | null>(null);

  // Payslip preview modal
  const [previewHtml, setPreviewHtml] = useState<{ html: string; title: string } | null>(null);

  const runsQuery = useQuery({
    queryKey: hrQk.payrollRuns(user?.id, selectedBranchId),
    queryFn: () => listPayrollRuns({ branchId: selectedBranchId }),
  });

  const compQuery = useQuery({
    queryKey: hrQk.compProfiles(user?.id, selectedBranchId),
    queryFn: () => listCompensationProfiles({ branchId: selectedBranchId }),
  });

  const dirQuery = useQuery({
    queryKey: hrQk.employees(user?.id, selectedBranchId),
    queryFn: () => listHrDirectory({ userId: user?.id, branchId: selectedBranchId }),
  });

  const createRunMut = useMutation({
    mutationFn: () => {
      const targetBranch =
        runBranchId === "scope"
          ? selectedBranchId === "all"
            ? null
            : selectedBranchId
          : runBranchId === "all"
            ? null
            : runBranchId;
      return createAndCalculatePayrollRun({
        pay_month: payMonth,
        branch_id: targetBranch,
        notes: runNotes || null,
      });
    },
    onSuccess: ({ run }) => {
      toast.success(`Payroll ${run.run_code} calculated (${run.employee_count} staff).`);
      setSelectedRunId(run.id);
      setRunNotes("");
      qc.invalidateQueries({ queryKey: ["hr"] });
      qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const recalcMut = useMutation({
    mutationFn: (runId: string) => recalculatePayrollRun(runId),
    onSuccess: ({ run }) => {
      toast.success(`Recalculated ${run.run_code}.`);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const transitionMut = useMutation({
    mutationFn: (vars: Parameters<typeof transitionPayrollRunStatus>[0]) =>
      transitionPayrollRunStatus(vars),
    onSuccess: (run) => {
      toast.success(`${run.run_code} moved to ${run.status}.`);
      setReverseTarget(null);
      setReverseReason("");
      qc.invalidateQueries({ queryKey: ["hr"] });
      qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const adjustMut = useMutation({
    mutationFn: () => {
      if (!adjustTarget) throw new Error("No base run selected.");
      return createPayrollAdjustmentRun({
        related_run_id: adjustTarget.id,
        adjustments: [
          {
            employee_id: adjEmpId || compQuery.data?.employees[0]?.id || "",
            delta_earning_inr: Number(adjEarn) || 0,
            delta_deduction_inr: Number(adjDed) || 0,
            remarks: adjRemarks || "Manual post-finalisation adjustment",
          },
        ],
      });
    },
    onSuccess: ({ run }) => {
      toast.success(`Adjustment run ${run.run_code} created.`);
      setAdjustTarget(null);
      setSelectedRunId(run.id);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveCompMut = useMutation({
    mutationFn: () => {
      if (!editCompEmpId) throw new Error("No employee selected.");
      const dedVal = Number(sampleDedInr) || 0;
      return saveCompensationProfile({
        employee_id: editCompEmpId,
        effective_from: revEffective,
        basic_inr: Number(basicInr) || 0,
        allowances: [
          {
            component_id: "comp-hra",
            code: "HRA",
            name: "House Rent Allowance (Sample Template)",
            kind: "earning",
            amount_inr: Number(hraInr) || 0,
          },
          {
            component_id: "comp-da",
            code: "DA",
            name: "Dearness / Academic Allowance (Sample Template)",
            kind: "earning",
            amount_inr: Number(daInr) || 0,
          },
        ],
        deductions:
          dedVal > 0
            ? [
                {
                  component_id: "comp-custom-ded",
                  code: "DED",
                  name: "Configured Deduction (Optional)",
                  kind: "deduction",
                  amount_inr: dedVal,
                },
              ]
            : [],
        reason: revReason,
      });
    },
    onSuccess: () => {
      toast.success("Compensation profile & revision history saved.");
      setEditCompEmpId(null);
      setRevReason("");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const runs = runsQuery.data?.runs ?? [];
  const allItems = runsQuery.data?.items ?? [];
  const activeRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;
  const activeRunItems = activeRun ? allItems.filter((i) => i.run_id === activeRun.id) : [];

  const deptMap = new Map((dirQuery.data?.departments ?? []).map((d) => [d.id, d.name]));
  const desigMap = new Map((dirQuery.data?.designations ?? []).map((d) => [d.id, d.title]));
  const branchMap = new Map((dirQuery.data?.branches ?? []).map((b) => [b.id, b.name]));
  const empMap = new Map((compQuery.data?.employees ?? []).map((e) => [e.id, e]));
  const compByEmp = new Map((compQuery.data?.profiles ?? []).map((p) => [p.employee_id, p]));
  const config = runsQuery.data?.config ?? compQuery.data?.config;

  const finalizedRuns = runs.filter((r) => r.status === "Finalised" || r.status === "Paid");
  const finalizedItems = allItems.filter((i) => finalizedRuns.some((r) => r.id === i.run_id));
  const runById = new Map(runs.map((r) => [r.id, r]));

  function openPayslipModal(item: HrPayrollItem, run: HrPayrollRun) {
    const emp = empMap.get(item.employee_id);
    const html = buildPrintablePayslipHtml({
      employee: {
        employee_no: item.employee_no,
        full_name: item.employee_name,
        email: emp?.email ?? "",
        joining_date: emp?.joining_date ?? "",
        bank_account_masked: emp?.bank_account_masked ?? null,
      },
      departmentName: deptMap.get(item.department_id) ?? "Department",
      designationTitle: desigMap.get(item.designation_id) ?? "Staff",
      branchName: branchMap.get(item.branch_id) ?? "Chrysalis High",
      run,
      item,
    });
    setPreviewHtml({ html, title: `Payslip · ${item.employee_name} · ${run.period_label}` });
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Payroll & Compensation"
        title="Monthly Payroll Engine & Salary Structures"
        description="Configuration-first payroll calculation with LWP proration, immutable Finalised/Paid locking, Reversal/Adjustment auditability, and printable payslips."
      />

      {config && (
        <div
          className={`mb-6 flex items-start gap-3 rounded-[16px] border p-4 text-xs ${
            config.school_approved
              ? "border-[color:var(--signal)]/30 bg-[color:var(--signal-soft)] text-foreground"
              : "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">
              {config.school_approved
                ? "School-Approved Compensation & Payroll Policy"
                : "Configuration-First Sample Policy (Awaiting School Finance Approval)"}
            </div>
            <p className="mt-0.5">{config.payroll_policy_disclaimer}</p>
          </div>
        </div>
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          icon={IndianRupee}
          label="Payroll Runs"
          value={runs.length}
          hint={`${finalizedRuns.length} finalised / paid`}
          tone="signal"
        />
        <StatCard
          icon={CheckCircle2}
          label="Latest Active Run Net"
          value={activeRun ? `₹${activeRun.total_net_inr.toLocaleString("en-IN")}` : "₹0"}
          hint={activeRun ? `${activeRun.run_code} · ${activeRun.status}` : "No run calculated yet"}
          tone="signal"
        />
        <StatCard
          icon={Lock}
          label="Compensation Profiles"
          value={compQuery.data?.profiles.length ?? 0}
          hint="With revision history"
          tone="muted"
        />
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        {(
          [
            ["runs", "Monthly Payroll Runs"],
            ["compensation", "Compensation Profiles"],
            ["payslips", `Printable Payslips (${finalizedItems.length})`],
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

      {runsQuery.isLoading ? (
        <LoadingRows rows={5} height={58} />
      ) : tab === "runs" ? (
        <div className="space-y-6">
          {canManagePayroll && (
            <SectionCard
              title="Calculate New Monthly Payroll Run"
              description="Duplicate active runs for the same branch and month are blocked automatically; use Adjustment runs for post-finalisation changes."
            >
              <form
                className="grid gap-3 sm:grid-cols-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  createRunMut.mutate();
                }}
              >
                <Field label="Pay Month (YYYY-MM)" required>
                  <TextInput
                    type="month"
                    required
                    value={payMonth}
                    onChange={(e) => setPayMonth(e.target.value)}
                  />
                </Field>
                <Field label="Branch Scope">
                  <Select value={runBranchId} onChange={(e) => setRunBranchId(e.target.value)}>
                    <option value="scope">
                      {selectedBranchId === "all"
                        ? "All Authorised Branches"
                        : "Current Selected Branch"}
                    </option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Run Notes">
                  <TextInput
                    value={runNotes}
                    onChange={(e) => setRunNotes(e.target.value)}
                    placeholder="Monthly cycle notes…"
                  />
                </Field>
                <div className="flex items-end">
                  <PrimaryButton type="submit" loading={createRunMut.isPending} className="w-full">
                    <Calculator className="h-4 w-4" />
                    Calculate Payroll
                  </PrimaryButton>
                </div>
              </form>
            </SectionCard>
          )}

          <SectionCard title="Payroll Runs Ledger" bodyClassName="p-0 sm:p-0">
            {runs.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No payroll runs calculated yet"
                  description="Use 'Calculate Payroll' above to generate a draft monthly payroll register."
                />
              </div>
            ) : (
              <TableWrap>
                <table className="w-full min-w-[820px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Run Code & Period</Th>
                      <Th>Type</Th>
                      <Th>Staff</Th>
                      <Th>Gross / Net (INR)</Th>
                      <Th>Status</Th>
                      <Th className="text-right">Workflow Actions</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((r) => {
                      const isLocked =
                        r.status === "Finalised" || r.status === "Paid" || r.status === "Reversed";
                      return (
                        <tr
                          key={r.id}
                          className={`cursor-pointer transition hover:bg-paper-2/50 ${
                            activeRun?.id === r.id ? "bg-[color:var(--signal-soft)]/30" : ""
                          }`}
                          onClick={() => setSelectedRunId(r.id)}
                        >
                          <Td>
                            <div className="mono text-xs font-semibold">{r.run_code}</div>
                            <div className="text-xs text-[color:var(--ink-soft)]">
                              {r.period_label} ·{" "}
                              {r.branch_id
                                ? (branchMap.get(r.branch_id)?.replace("Chrysalis High · ", "") ??
                                  r.branch_id)
                                : "All Branches"}
                            </div>
                          </Td>
                          <Td className="text-xs capitalize">{r.run_type}</Td>
                          <Td className="mono text-xs">{r.employee_count}</Td>
                          <Td>
                            <div className="mono text-xs">
                              Gross ₹{r.total_gross_inr.toLocaleString("en-IN")}
                            </div>
                            <div className="mono text-xs font-semibold text-[color:var(--signal)]">
                              Net ₹{r.total_net_inr.toLocaleString("en-IN")}
                            </div>
                          </Td>
                          <Td>
                            <StatusPill
                              status={
                                r.status === "Finalised" || r.status === "Paid"
                                  ? "approved"
                                  : r.status === "Reversed"
                                    ? "declined"
                                    : "pending"
                              }
                            >
                              {r.status}
                            </StatusPill>
                          </Td>
                          <Td className="text-right">
                            <div
                              className="inline-flex flex-wrap justify-end gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!isLocked && canManagePayroll && (
                                <GhostButton
                                  type="button"
                                  className="px-2.5 py-1 text-xs"
                                  onClick={() => recalcMut.mutate(r.id)}
                                >
                                  <RefreshCw className="h-3 w-3" /> Recalc
                                </GhostButton>
                              )}
                              {r.status === "Calculated" && canManagePayroll && (
                                <GhostButton
                                  type="button"
                                  className="px-2.5 py-1 text-xs"
                                  onClick={() =>
                                    transitionMut.mutate({
                                      runId: r.id,
                                      targetStatus: "Under Review",
                                    })
                                  }
                                >
                                  Submit Review
                                </GhostButton>
                              )}
                              {(r.status === "Calculated" || r.status === "Under Review") &&
                                canApprovePayroll && (
                                  <PrimaryButton
                                    type="button"
                                    className="px-2.5 py-1 text-xs"
                                    onClick={() =>
                                      transitionMut.mutate({
                                        runId: r.id,
                                        targetStatus: "Approved",
                                      })
                                    }
                                  >
                                    Approve
                                  </PrimaryButton>
                                )}
                              {r.status === "Approved" && canApprovePayroll && (
                                <PrimaryButton
                                  type="button"
                                  className="px-2.5 py-1 text-xs"
                                  onClick={() =>
                                    transitionMut.mutate({ runId: r.id, targetStatus: "Finalised" })
                                  }
                                >
                                  <Lock className="h-3 w-3" /> Finalise
                                </PrimaryButton>
                              )}
                              {r.status === "Finalised" && canApprovePayroll && (
                                <PrimaryButton
                                  type="button"
                                  className="px-2.5 py-1 text-xs"
                                  onClick={() =>
                                    transitionMut.mutate({ runId: r.id, targetStatus: "Paid" })
                                  }
                                >
                                  Mark Paid
                                </PrimaryButton>
                              )}
                              {(r.status === "Finalised" || r.status === "Paid") &&
                                canManagePayroll && (
                                  <GhostButton
                                    type="button"
                                    className="px-2.5 py-1 text-xs"
                                    onClick={() => {
                                      setAdjustTarget(r);
                                      setAdjEmpId(compQuery.data?.employees[0]?.id ?? "");
                                    }}
                                  >
                                    <Plus className="h-3 w-3" /> Adjust
                                  </GhostButton>
                                )}
                              {r.status !== "Reversed" && canApprovePayroll && (
                                <GhostButton
                                  type="button"
                                  className="px-2.5 py-1 text-xs text-destructive"
                                  onClick={() => setReverseTarget(r)}
                                >
                                  <RotateCcw className="h-3 w-3" /> Reverse
                                </GhostButton>
                              )}
                            </div>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>

          {activeRun && (
            <SectionCard
              title={`Register Breakdown · ${activeRun.run_code} (${activeRun.status})`}
              description={`Pay Period: ${activeRun.period_label} · LWP Deduction Total: ₹${activeRun.total_lwp_deduction_inr.toLocaleString("en-IN")}`}
              bodyClassName="p-0 sm:p-0"
            >
              <TableWrap>
                <table className="w-full min-w-[780px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Employee</Th>
                      <Th>Working / Payable / LWP</Th>
                      <Th>Gross Pay</Th>
                      <Th>Deductions</Th>
                      <Th>Net Pay</Th>
                      <Th className="text-right">Payslip</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeRunItems.map((item) => (
                      <tr key={item.id}>
                        <Td>
                          <div className="font-semibold">{item.employee_name}</div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {item.employee_no}
                          </div>
                        </Td>
                        <Td className="mono text-xs">
                          {item.working_days}d / {item.payable_days}d ·{" "}
                          <span
                            className={
                              item.lwp_days > 0 ? "text-amber-600 dark:text-amber-400" : ""
                            }
                          >
                            {item.lwp_days}d LWP
                          </span>
                        </Td>
                        <Td className="mono text-xs">
                          ₹{item.gross_pay_inr.toLocaleString("en-IN")}
                        </Td>
                        <Td className="mono text-xs">
                          ₹{item.total_deductions_inr.toLocaleString("en-IN")}
                        </Td>
                        <Td className="mono text-xs font-semibold">
                          ₹{item.net_pay_inr.toLocaleString("en-IN")}
                        </Td>
                        <Td className="text-right">
                          {activeRun.status === "Finalised" || activeRun.status === "Paid" ? (
                            <GhostButton
                              type="button"
                              className="px-2.5 py-1 text-xs"
                              onClick={() => openPayslipModal(item, activeRun)}
                            >
                              <Eye className="h-3.5 w-3.5" /> View Payslip
                            </GhostButton>
                          ) : (
                            <span className="text-[11px] text-[color:var(--ink-soft)]">
                              Finalise to issue
                            </span>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </SectionCard>
          )}
        </div>
      ) : tab === "compensation" ? (
        <SectionCard
          title="Employee Compensation Profiles"
          description="Configured salary components with immutable revision audit logs."
          bodyClassName="p-0 sm:p-0"
        >
          <TableWrap>
            <table className="w-full min-w-[780px] border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Employee</Th>
                  <Th>Effective From</Th>
                  <Th>Basic / Allowances</Th>
                  <Th>Deductions</Th>
                  <Th>Net Monthly</Th>
                  <Th className="text-right">Actions</Th>
                </tr>
              </thead>
              <tbody>
                {(compQuery.data?.employees ?? []).map((emp) => {
                  const prof = compByEmp.get(emp.id);
                  const allowTotal = prof
                    ? prof.allowances.reduce((s, a) => s + a.amount_inr, 0)
                    : Math.round(emp.monthly_ctc_inr * 0.5);
                  return (
                    <tr key={emp.id}>
                      <Td>
                        <div className="font-semibold">{emp.full_name}</div>
                        <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                          {emp.employee_no} ·{" "}
                          {prof?.is_sample !== false ? "Sample Template" : "Approved"}
                        </div>
                      </Td>
                      <Td className="mono text-xs">{prof?.effective_from ?? emp.joining_date}</Td>
                      <Td className="mono text-xs">
                        ₹
                        {(prof?.basic_inr ?? Math.round(emp.monthly_ctc_inr * 0.5)).toLocaleString(
                          "en-IN",
                        )}{" "}
                        + ₹{allowTotal.toLocaleString("en-IN")}
                      </Td>
                      <Td className="mono text-xs">
                        ₹{(prof?.total_deductions_inr ?? 0).toLocaleString("en-IN")}
                      </Td>
                      <Td className="mono text-xs font-semibold">
                        ₹{(prof?.net_monthly_inr ?? emp.monthly_ctc_inr).toLocaleString("en-IN")}
                      </Td>
                      <Td className="text-right">
                        <div className="inline-flex gap-1.5">
                          {prof && (
                            <GhostButton
                              type="button"
                              className="px-2.5 py-1 text-xs"
                              onClick={() => setHistoryProfile(prof)}
                            >
                              <History className="h-3.5 w-3.5" /> History (
                              {prof.revision_history.length})
                            </GhostButton>
                          )}
                          {canManagePayroll && (
                            <GhostButton
                              type="button"
                              className="px-2.5 py-1 text-xs"
                              onClick={() => {
                                setEditCompEmpId(emp.id);
                                setBasicInr(
                                  String(prof?.basic_inr ?? Math.round(emp.monthly_ctc_inr * 0.5)),
                                );
                                setHraInr(
                                  String(
                                    prof?.allowances[0]?.amount_inr ??
                                      Math.round(emp.monthly_ctc_inr * 0.3),
                                  ),
                                );
                                setDaInr(
                                  String(
                                    prof?.allowances[1]?.amount_inr ??
                                      Math.round(emp.monthly_ctc_inr * 0.2),
                                  ),
                                );
                                setSampleDedInr(String(prof?.total_deductions_inr ?? 0));
                              }}
                            >
                              Revise
                            </GhostButton>
                          )}
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </SectionCard>
      ) : (
        <SectionCard
          title="Issued Payslips (Finalised & Paid Runs)"
          description="Official payslips become available here once a payroll run reaches Finalised or Paid."
          bodyClassName="p-0 sm:p-0"
        >
          {finalizedItems.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No finalised payslips yet"
                description="Finalise a calculated payroll run to generate payslips."
              />
            </div>
          ) : (
            <TableWrap>
              <table className="w-full min-w-[740px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Employee</Th>
                    <Th>Period & Run</Th>
                    <Th>Gross</Th>
                    <Th>Net Pay</Th>
                    <Th className="text-right">Payslip</Th>
                  </tr>
                </thead>
                <tbody>
                  {finalizedItems.map((item) => {
                    const run = runById.get(item.run_id)!;
                    return (
                      <tr key={item.id}>
                        <Td>
                          <div className="font-semibold">{item.employee_name}</div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {item.employee_no}
                          </div>
                        </Td>
                        <Td className="text-xs">
                          {run.period_label} · {run.run_code}
                        </Td>
                        <Td className="mono text-xs">
                          ₹{item.gross_pay_inr.toLocaleString("en-IN")}
                        </Td>
                        <Td className="mono text-xs font-semibold">
                          ₹{item.net_pay_inr.toLocaleString("en-IN")}
                        </Td>
                        <Td className="text-right">
                          <GhostButton
                            type="button"
                            className="px-2.5 py-1 text-xs"
                            onClick={() => openPayslipModal(item, run)}
                          >
                            <Eye className="h-3.5 w-3.5" /> Preview / Print
                          </GhostButton>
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

      {reverseTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setReverseTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">
              Reverse Payroll Run · {reverseTarget.run_code}
            </h3>
            <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
              Reversals are permanently logged in the payroll audit trail and allow re-running the
              pay period cleanly.
            </p>
            <div className="mt-4 space-y-3">
              <Field label="Mandatory Reversal Reason" required>
                <TextInput
                  required
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="e.g. Incorrect LWP cutoff imported"
                />
              </Field>
              <div className="flex justify-end gap-2">
                <GhostButton type="button" onClick={() => setReverseTarget(null)}>
                  Cancel
                </GhostButton>
                <PrimaryButton
                  type="button"
                  loading={transitionMut.isPending}
                  onClick={() =>
                    transitionMut.mutate({
                      runId: reverseTarget.id,
                      targetStatus: "Reversed",
                      reason: reverseReason,
                    })
                  }
                >
                  Confirm Reversal
                </PrimaryButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {adjustTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setAdjustTarget(null)}
        >
          <div
            className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">Adjustment Run · {adjustTarget.run_code}</h3>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                adjustMut.mutate();
              }}
            >
              <Field label="Employee" required>
                <Select value={adjEmpId} onChange={(e) => setAdjEmpId(e.target.value)}>
                  {(compQuery.data?.employees ?? []).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} ({e.employee_no})
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Adjustment Credit (₹)">
                  <TextInput
                    type="number"
                    min={0}
                    value={adjEarn}
                    onChange={(e) => setAdjEarn(e.target.value)}
                  />
                </Field>
                <Field label="Adjustment Recovery (₹)">
                  <TextInput
                    type="number"
                    min={0}
                    value={adjDed}
                    onChange={(e) => setAdjDed(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Remarks" required>
                <TextInput
                  required
                  value={adjRemarks}
                  onChange={(e) => setAdjRemarks(e.target.value)}
                  placeholder="Arrears / leave regularization adjustment"
                />
              </Field>
              <div className="flex justify-end gap-2">
                <GhostButton type="button" onClick={() => setAdjustTarget(null)}>
                  Cancel
                </GhostButton>
                <PrimaryButton type="submit" loading={adjustMut.isPending}>
                  Create Adjustment Run
                </PrimaryButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {editCompEmpId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setEditCompEmpId(null)}
        >
          <div
            className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">
              Revise Compensation · {empMap.get(editCompEmpId)?.full_name}
            </h3>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                saveCompMut.mutate();
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                <Field label="Basic Pay (₹)">
                  <TextInput
                    type="number"
                    min={0}
                    value={basicInr}
                    onChange={(e) => setBasicInr(e.target.value)}
                  />
                </Field>
                <Field label="HRA Allowance (₹)">
                  <TextInput
                    type="number"
                    min={0}
                    value={hraInr}
                    onChange={(e) => setHraInr(e.target.value)}
                  />
                </Field>
                <Field label="DA / Academic Allowance (₹)">
                  <TextInput
                    type="number"
                    min={0}
                    value={daInr}
                    onChange={(e) => setDaInr(e.target.value)}
                  />
                </Field>
                <Field label="Configured Deduction (₹)">
                  <TextInput
                    type="number"
                    min={0}
                    value={sampleDedInr}
                    onChange={(e) => setSampleDedInr(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Effective Date">
                <TextInput
                  type="date"
                  value={revEffective}
                  onChange={(e) => setRevEffective(e.target.value)}
                />
              </Field>
              <Field label="Revision Reason" required>
                <TextInput
                  required
                  value={revReason}
                  onChange={(e) => setRevReason(e.target.value)}
                  placeholder="Annual increment / role change"
                />
              </Field>
              <div className="flex justify-end gap-2">
                <GhostButton type="button" onClick={() => setEditCompEmpId(null)}>
                  Cancel
                </GhostButton>
                <PrimaryButton type="submit" loading={saveCompMut.isPending}>
                  Save Compensation
                </PrimaryButton>
              </div>
            </form>
          </div>
        </div>
      )}

      {historyProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          onClick={() => setHistoryProfile(null)}
        >
          <div
            className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Salary Revision History</h3>
              <button type="button" onClick={() => setHistoryProfile(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {historyProfile.revision_history.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs"
                >
                  <div className="flex justify-between font-semibold">
                    <span>
                      ₹{rev.previous_gross_inr.toLocaleString("en-IN")} → ₹
                      {rev.new_gross_inr.toLocaleString("en-IN")}
                    </span>
                    <span className="mono">{rev.effective_from}</span>
                  </div>
                  <p className="mt-1 text-[color:var(--ink-soft)]">
                    {rev.reason} · By {rev.changed_by}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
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
              <h3 className="text-base font-semibold">{previewHtml.title}</h3>
              <div className="flex gap-2">
                <GhostButton
                  type="button"
                  onClick={() => {
                    const blob = new Blob([previewHtml.html], { type: "text/html;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${previewHtml.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.html`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download className="h-4 w-4" /> Download HTML
                </GhostButton>
                <GhostButton type="button" onClick={() => setPreviewHtml(null)}>
                  Close
                </GhostButton>
              </div>
            </div>
            <iframe
              title={previewHtml.title}
              srcDoc={previewHtml.html}
              className="flex-1 rounded-[12px] border border-line bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
}
