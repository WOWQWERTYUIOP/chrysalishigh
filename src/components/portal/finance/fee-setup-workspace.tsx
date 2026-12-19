import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertCircle,
  Archive,
  Bus,
  CheckCircle2,
  History,
  IndianRupee,
  Layers,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  assignFeePlanToStudents,
  financeQk,
  formatCurrencyInr,
  getFinanceConfig,
  listFeePlans,
  listTransportFeeRules,
  saveFeePlan,
  saveFinanceCategory,
  saveFinanceConfig,
  savePaymentMethodConfig,
  saveConcessionCategoryConfig,
  saveReminderTemplateConfig,
  saveTransportFeeRule,
  subscribeFinanceUpdates,
  syncStudentTransportObligation,
} from "@/lib/finance-api";
import { getStudentsInClasses, listScopedClassesWithStats } from "@/lib/staff-teacher-api";
import type {
  FeePlan,
  FeePlanInstallmentTemplate,
  FinanceCategoryConfig,
  FinanceConcessionCategoryConfig,
  FinanceReminderTemplateConfig,
  TransportFeeRule,
} from "@/lib/storage/types";
import {
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  Td,
  TextInput,
  Th,
  useEscapeKey,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

type SetupTab = "plans" | "categories" | "transport" | "config";

const PLAN_FREQUENCIES: FeePlan["frequency"][] = [
  "One-time",
  "Monthly",
  "Quarterly",
  "Term",
  "Annual",
];

export function FeeSetupWorkspace({
  selectedBranch,
  onBranchChange,
}: {
  selectedBranch: string;
  onBranchChange: (branch: string) => void;
}) {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();
  const defaultBranchId = profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
  const queryBranchId =
    accessibleBranches.length > 1
      ? selectedBranch === "all"
        ? undefined
        : selectedBranch
      : defaultBranchId || undefined;
  const writeBranchId =
    selectedBranch !== "all" && selectedBranch ? selectedBranch : defaultBranchId;

  useEffect(() => {
    return subscribeFinanceUpdates(() => {
      void qc.invalidateQueries({ queryKey: ["finance"] });
      void qc.invalidateQueries({ queryKey: ["st", "fees"] });
    });
  }, [qc]);

  const [tab, setTab] = useState<SetupTab>("plans");
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [includeArchived, setIncludeArchived] = useState(false);

  const configQ = useQuery({
    queryKey: financeQk.config(),
    queryFn: () => getFinanceConfig(),
  });
  const plansQ = useQuery({
    queryKey: financeQk.plans(queryBranchId ?? "all", "all"),
    queryFn: () =>
      listFeePlans({
        userId: user?.id,
        roles,
        branchId: queryBranchId,
        includeArchived: true,
      }),
  });
  const transportQ = useQuery({
    queryKey: financeQk.transportRules(queryBranchId ?? "all"),
    queryFn: () =>
      listTransportFeeRules({
        userId: user?.id,
        roles,
        branchId: queryBranchId,
      }),
  });

  const cfg = configQ.data ?? getFinanceConfig();
  const plans = useMemo(() => plansQ.data ?? [], [plansQ.data]);
  const transportRules = transportQ.data ?? [];
  const categories = cfg.categories ?? [];
  const activeCategories = categories.filter((c) => c.active && !c.archived);

  // Scoped classes & students for assignment
  const scopedClasses = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: queryBranchId }),
    [user?.id, roles, queryBranchId],
  );
  const scopedStudents = useMemo(
    () =>
      scopedClasses.length
        ? getStudentsInClasses(
            scopedClasses.map((c) => c.id),
            { userId: user?.id, roles, activeOnly: true },
          )
        : [],
    [scopedClasses, user?.id, roles],
  );

  // Plan Form State
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | undefined>(undefined);
  const [planBranchId, setPlanBranchId] = useState(writeBranchId);
  const [planAy, setPlanAy] = useState("2026-27");
  const [planName, setPlanName] = useState("");
  const [planCatId, setPlanCatId] = useState(activeCategories[0]?.id ?? "fcat-tuition");
  const [planGradeBand, setPlanGradeBand] = useState("Class I – Class V");
  const [planStudentCat, setPlanStudentCat] = useState("All Students");
  const [planFreq, setPlanFreq] = useState<FeePlan["frequency"]>("Term");
  const [planAmount, setPlanAmount] = useState("15000");
  const [planScheduleType, setPlanScheduleType] = useState<FeePlan["schedule_type"]>("full_year");
  const [planInstallments, setPlanInstallments] = useState<FeePlanInstallmentTemplate[]>([
    {
      id: "inst-1",
      label: "Term 1 Installment",
      due_date: new Date().toISOString().slice(0, 10),
      amount_inr: 15000,
      sequence: 1,
    },
  ]);
  const [planEffectiveFrom, setPlanEffectiveFrom] = useState("2026-04-01");
  const [planEffectiveTo, setPlanEffectiveTo] = useState("2027-03-31");
  const [planCompulsory, setPlanCompulsory] = useState(true);
  const [planInstallmentsPermitted, setPlanInstallmentsPermitted] = useState(true);
  const [planPartialPermitted, setPlanPartialPermitted] = useState(true);
  const [planRefundable, setPlanRefundable] = useState(false);
  const [planRecurring, setPlanRecurring] = useState(true);
  const [planSchoolApproved, setPlanSchoolApproved] = useState(false);
  const [planEditSummary, setPlanEditSummary] = useState("");

  // Modals
  const [historyPlan, setHistoryPlan] = useState<FeePlan | null>(null);
  const [assignPlanModal, setAssignPlanModal] = useState<FeePlan | null>(null);
  const [assignMode, setAssignMode] = useState<"classes" | "students">("classes");
  const [assignClassIds, setAssignClassIds] = useState<string[]>([]);
  const [assignStudentIds, setAssignStudentIds] = useState<string[]>([]);

  useEscapeKey(Boolean(historyPlan) || Boolean(assignPlanModal), () => {
    if (assignPlanModal) setAssignPlanModal(null);
    else if (historyPlan) setHistoryPlan(null);
  });

  const resetPlanForm = () => {
    const today = new Date().toISOString().slice(0, 10);
    setEditingPlanId(undefined);
    setPlanBranchId(writeBranchId);
    setPlanAy("2026-27");
    setPlanName("");
    setPlanCatId(activeCategories[0]?.id ?? "fcat-tuition");
    setPlanGradeBand("Class I – Class V");
    setPlanStudentCat("All Students");
    setPlanFreq("Term");
    setPlanAmount("15000");
    setPlanScheduleType("full_year");
    setPlanInstallments([
      { id: "inst-1", label: "Full Schedule", due_date: today, amount_inr: 15000, sequence: 1 },
    ]);
    setPlanEffectiveFrom("2026-04-01");
    setPlanEffectiveTo("2027-03-31");
    setPlanCompulsory(true);
    setPlanInstallmentsPermitted(true);
    setPlanPartialPermitted(true);
    setPlanRefundable(false);
    setPlanRecurring(true);
    setPlanSchoolApproved(false);
    setPlanEditSummary("");
  };

  const openEditPlan = (p: FeePlan) => {
    setEditingPlanId(p.id);
    setPlanBranchId(p.branch_id);
    setPlanAy(p.academic_year);
    setPlanName(p.name);
    setPlanCatId(p.fee_category_id);
    setPlanGradeBand(p.grade_band);
    setPlanStudentCat(p.student_category);
    setPlanFreq(p.frequency);
    setPlanAmount(String(p.amount_inr));
    setPlanScheduleType(p.schedule_type);
    setPlanInstallments(
      p.installments.length
        ? p.installments.map((i) => ({ ...i }))
        : [
            {
              id: "inst-1",
              label: "Full Schedule",
              due_date: new Date().toISOString().slice(0, 10),
              amount_inr: p.amount_inr,
              sequence: 1,
            },
          ],
    );
    setPlanEffectiveFrom(p.effective_from ?? "2026-04-01");
    setPlanEffectiveTo(p.effective_to ?? "2027-03-31");
    setPlanCompulsory(p.compulsory);
    setPlanInstallmentsPermitted(p.installments_permitted);
    setPlanPartialPermitted(p.partial_payment_permitted);
    setPlanRefundable(p.refundable);
    setPlanRecurring(p.recurring);
    setPlanSchoolApproved(p.school_approved);
    setPlanEditSummary("");
    setShowPlanForm(true);
  };

  const splitEqualInstallments = (count: number) => {
    const total = Number(planAmount) || 0;
    if (total <= 0) {
      toast.error("Enter a valid plan total amount first.");
      return;
    }
    const per = Math.floor((total * 100) / count) / 100;
    const rem = Math.round((total - per * count) * 100) / 100;
    const baseDate = new Date(planEffectiveFrom || "2026-04-01");
    const stepMonths = Math.max(1, Math.floor(10 / count));
    setPlanScheduleType("installments");
    setPlanInstallments(
      Array.from({ length: count }, (_, idx) => {
        const dt = new Date(baseDate);
        dt.setMonth(dt.getMonth() + idx * stepMonths);
        return {
          id: `inst-${idx + 1}`,
          label: `Installment ${idx + 1}`,
          due_date: dt.toISOString().slice(0, 10),
          amount_inr: idx === count - 1 ? Math.round((per + rem) * 100) / 100 : per,
          sequence: idx + 1,
        };
      }),
    );
  };

  const savePlanMut = useMutation({
    mutationFn: async () => {
      const cat = categories.find((c) => c.id === planCatId) ?? activeCategories[0];
      const total = Number(planAmount);
      if (!Number.isFinite(total) || total <= 0)
        throw new Error("Enter a valid positive INR amount.");
      const targetBranch = planBranchId || writeBranchId;
      if (!targetBranch) throw new Error("Select a branch for this fee plan.");
      const normalizedInsts =
        planScheduleType === "full_year"
          ? [
              {
                id: planInstallments[0]?.id || "inst-1",
                label: planInstallments[0]?.label || `${planFreq} Schedule`,
                due_date: planInstallments[0]?.due_date || new Date().toISOString().slice(0, 10),
                amount_inr: total,
                sequence: 1,
              },
            ]
          : planInstallments;

      return saveFeePlan(
        {
          id: editingPlanId,
          branch_id: targetBranch,
          academic_year: planAy,
          name: planName,
          fee_category_id: cat?.id ?? "fcat-tuition",
          category_name: cat?.name ?? "Tuition",
          grade_band: planGradeBand,
          class_ids: [],
          section_labels: [],
          student_category: planStudentCat,
          applicable_group: planStudentCat,
          applicable_student_ids: [],
          frequency: planFreq,
          amount_inr: total,
          schedule_type: planScheduleType,
          installments: normalizedInsts,
          compulsory: planCompulsory,
          installments_permitted: planInstallmentsPermitted,
          partial_payment_permitted: planPartialPermitted,
          refundable: planRefundable,
          recurring: planRecurring,
          effective_from: planEffectiveFrom || null,
          effective_to: planEffectiveTo || null,
          active: true,
          archived: false,
          school_approved: planSchoolApproved,
          approval_note: planSchoolApproved
            ? "Approved by school management"
            : "Sample fee plan · pending final school confirmation",
          edit_summary: planEditSummary.trim() || undefined,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (saved) => {
      toast.success(`${saved.name} saved`);
      resetPlanForm();
      setShowPlanForm(false);
      void qc.invalidateQueries({ queryKey: ["finance"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const assignMut = useMutation({
    mutationFn: async () => {
      if (!assignPlanModal) throw new Error("No plan selected.");
      return assignFeePlanToStudents(
        {
          planId: assignPlanModal.id,
          classIds: assignMode === "classes" ? assignClassIds : undefined,
          studentIds: assignMode === "students" ? assignStudentIds : undefined,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (res) => {
      toast.success(
        `Assigned fee plan to ${res.assignedCount} student(s)${res.skippedCount ? ` (${res.skippedCount} already assigned)` : ""}.`,
      );
      setAssignPlanModal(null);
      setAssignClassIds([]);
      setAssignStudentIds([]);
      void qc.invalidateQueries({ queryKey: ["finance"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Category Form State
  const [catEditId, setCatEditId] = useState<string | undefined>(undefined);
  const [catName, setCatName] = useState("");
  const [catCode, setCatCode] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [catRefundable, setCatRefundable] = useState(false);
  const [catRecurring, setCatRecurring] = useState(true);

  const saveCategoryMut = useMutation({
    mutationFn: async () =>
      saveFinanceCategory(
        {
          id: catEditId,
          name: catName,
          code: catCode,
          description: catDesc,
          refundable: catRefundable,
          recurring: catRecurring,
          active: true,
          archived: false,
        },
        { userId: user?.id, roles },
      ),
    onSuccess: (row) => {
      toast.success(`Category "${row.name}" saved`);
      setCatEditId(undefined);
      setCatName("");
      setCatCode("");
      setCatDesc("");
      void qc.invalidateQueries({ queryKey: financeQk.config() });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Transport Rule Form State
  const [trEditId, setTrEditId] = useState<string | undefined>(undefined);
  const [trBranchId, setTrBranchId] = useState(writeBranchId);
  const [trRouteName, setTrRouteName] = useState("");
  const [trMode, setTrMode] = useState<TransportFeeRule["transport_mode"]>("All Modes");
  const [trAmount, setTrAmount] = useState("6500");
  const [trInstCount, setTrInstCount] = useState("2");
  const [trDueDate, setTrDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [trApproved, setTrApproved] = useState(false);

  const saveTransportMut = useMutation({
    mutationFn: async () =>
      saveTransportFeeRule(
        {
          id: trEditId,
          branch_id: trBranchId || writeBranchId,
          academic_year: "2026-27",
          route_name: trRouteName,
          transport_mode: trMode,
          amount_inr: Number(trAmount),
          frequency: Number(trInstCount) > 1 ? "Term" : "Annual",
          installments_count: Number(trInstCount) || 1,
          due_date: trDueDate,
          active: true,
          school_approved: trApproved,
          approval_note: trApproved
            ? "Approved by school management"
            : "Sample transport rule · pending school confirmation",
        },
        { userId: user?.id, roles },
      ),
    onSuccess: (rule) => {
      toast.success(`Transport rule for "${rule.route_name}" saved`);
      setTrEditId(undefined);
      setTrRouteName("");
      void qc.invalidateQueries({ queryKey: ["finance"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleBatchSyncTransport = (rule: TransportFeeRule) => {
    let assigned = 0;
    const branchStudents = scopedStudents.filter((s) => {
      const b = s.campus_id ?? scopedClasses.find((c) => c.id === s.class_id)?.campus_id;
      return b === rule.branch_id && s.transport_route;
    });
    for (const st of branchStudents) {
      try {
        const res = syncStudentTransportObligation(
          { studentId: st.id, academicYear: rule.academic_year },
          { userId: user?.id, roles },
        );
        if (res.action === "assigned") assigned += 1;
      } catch {
        // skip
      }
    }
    toast.success(`Synced transport fees: ${assigned} new student obligation(s) added.`);
    void qc.invalidateQueries({ queryKey: ["finance"] });
  };

  // Config Settings Form State
  const [cfgPrefix, setCfgPrefix] = useState(cfg.receipt_prefix);
  const [cfgSeq, setCfgSeq] = useState(String(cfg.next_receipt_seq));
  const [cfgConcApprove, setCfgConcApprove] = useState(cfg.approval_required_for_concessions);
  const [cfgRefApprove, setCfgRefApprove] = useState(cfg.approval_required_for_refunds);
  const [cfgPartialDef, setCfgPartialDef] = useState(cfg.allow_partial_payments_default);
  const [cfgDisclaimer, setCfgDisclaimer] = useState(cfg.policy_disclaimer);
  const [newAy, setNewAy] = useState("");
  const [newStuCat, setNewStuCat] = useState("");

  useEffect(() => {
    if (configQ.data) {
      setCfgPrefix(configQ.data.receipt_prefix);
      setCfgSeq(String(configQ.data.next_receipt_seq));
      setCfgConcApprove(configQ.data.approval_required_for_concessions);
      setCfgRefApprove(configQ.data.approval_required_for_refunds);
      setCfgPartialDef(configQ.data.allow_partial_payments_default);
      setCfgDisclaimer(configQ.data.policy_disclaimer);
    }
  }, [configQ.data]);

  // Concession Category Quick Add
  const [ccCode, setCcCode] = useState("");
  const [ccLabel, setCcLabel] = useState("");
  const [ccType, setCcType] = useState<FinanceConcessionCategoryConfig["value_type"]>("percentage");
  const [ccDefault, setCcDefault] = useState("");

  // Reminder Template Quick Add
  const [rtName, setRtName] = useState("");
  const [rtChannel, setRtChannel] =
    useState<FinanceReminderTemplateConfig["channel"]>("Push / In-App");
  const [rtSubject, setRtSubject] = useState("");
  const [rtBody, setRtBody] = useState("");

  const filteredPlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans.filter((p) => {
      if (!includeArchived && p.archived) return false;
      if (catFilter !== "all" && p.category_name !== catFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.grade_band.toLowerCase().includes(q) ||
        p.category_name.toLowerCase().includes(q) ||
        p.student_category.toLowerCase().includes(q)
      );
    });
  }, [plans, includeArchived, catFilter, search]);

  const approvedCount = plans.filter((p) => p.active && !p.archived && p.school_approved).length;
  const activePlansCount = plans.filter((p) => p.active && !p.archived).length;

  return (
    <div className="space-y-6">
      {accessibleBranches.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-[color:var(--ink-soft)]">
            Configure branch fee plans, categories, transport rules, and institutional policies
          </div>
          <Select
            aria-label="Filter fee setup by branch"
            value={selectedBranch}
            onChange={(e) => onBranchChange(e.target.value)}
            className="h-9 w-56 text-xs"
          >
            <option value="all">All Authorized Branches</option>
            {accessibleBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Active Fee Plans" value={activePlansCount} />
        <StatCard
          label="School Approved"
          value={approvedCount}
          hint={`${Math.max(0, activePlansCount - approvedCount)} sample pending`}
        />
        <StatCard label="Fee Categories" value={activeCategories.length} />
        <StatCard label="Transport Rules" value={transportRules.filter((r) => r.active).length} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{cfg.policy_disclaimer}</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {(
          [
            { key: "plans", label: "Fee Plans & Installments", icon: Layers },
            { key: "categories", label: "Fee Categories", icon: IndianRupee },
            { key: "transport", label: "Transport Fee Rules", icon: Bus },
            { key: "config", label: "Finance Configuration", icon: Settings2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "inline-flex items-center gap-2 rounded-[10px] border px-3.5 py-2 text-xs font-semibold transition",
                tab === item.key
                  ? "border-signal bg-signal text-white"
                  : "border-line bg-paper text-foreground hover:bg-paper-2",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === "plans" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
                <TextInput
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search fee plans..."
                  className="h-9 w-52 py-1.5 pl-8 text-xs"
                />
              </div>
              <Select
                aria-label="Filter fee plans by category"
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="h-9 w-44 py-1.5 text-xs"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </Select>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[color:var(--ink-soft)]">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(e) => setIncludeArchived(e.target.checked)}
                />
                Show Archived
              </label>
            </div>

            <PrimaryButton
              type="button"
              onClick={() => {
                if (showPlanForm) {
                  setShowPlanForm(false);
                  resetPlanForm();
                } else {
                  resetPlanForm();
                  setShowPlanForm(true);
                }
              }}
            >
              {showPlanForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {showPlanForm ? "Close Form" : "Create Fee Plan"}
            </PrimaryButton>
          </div>

          {showPlanForm && (
            <SectionCard
              title={editingPlanId ? "Edit Fee Plan & Installment Schedule" : "Create Fee Plan"}
              description="Configure academic year, grade band, category, installments, and payment permissions."
              actions={
                <PrimaryButton
                  type="button"
                  loading={savePlanMut.isPending}
                  onClick={() => savePlanMut.mutate()}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {editingPlanId ? "Update Fee Plan" : "Save Fee Plan"}
                </PrimaryButton>
              }
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {accessibleBranches.length > 1 && (
                  <Field label="Branch">
                    <Select
                      value={planBranchId}
                      disabled={Boolean(editingPlanId)}
                      onChange={(e) => setPlanBranchId(e.target.value)}
                    >
                      {accessibleBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
                <Field label="Academic Year">
                  <Select value={planAy} onChange={(e) => setPlanAy(e.target.value)}>
                    {(cfg.academic_years.length ? cfg.academic_years : ["2026-27"]).map((ay) => (
                      <option key={ay} value={ay}>
                        {ay}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Plan Name *" className="lg:col-span-2">
                  <TextInput
                    value={planName}
                    onChange={(e) => setPlanName(e.target.value)}
                    placeholder="e.g. Tuition Fee (Grade I–V)"
                  />
                </Field>
                <Field label="Fee Category">
                  <Select value={planCatId} onChange={(e) => setPlanCatId(e.target.value)}>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Grade Band">
                  <TextInput
                    value={planGradeBand}
                    onChange={(e) => setPlanGradeBand(e.target.value)}
                    placeholder="Class I – Class V"
                  />
                </Field>
                <Field label="Student Category">
                  <Select
                    value={planStudentCat}
                    onChange={(e) => setPlanStudentCat(e.target.value)}
                  >
                    {(cfg.student_categories.length
                      ? cfg.student_categories
                      : ["All Students"]
                    ).map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Frequency">
                  <Select
                    value={planFreq}
                    onChange={(e) => setPlanFreq(e.target.value as FeePlan["frequency"])}
                  >
                    {PLAN_FREQUENCIES.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Total Plan Amount (INR) *">
                  <TextInput
                    type="number"
                    value={planAmount}
                    onChange={(e) => setPlanAmount(e.target.value)}
                  />
                </Field>
                <Field label="Schedule Structure">
                  <Select
                    value={planScheduleType}
                    onChange={(e) =>
                      setPlanScheduleType(e.target.value as FeePlan["schedule_type"])
                    }
                  >
                    <option value="full_year">Single / Full Schedule</option>
                    <option value="installments">Multiple Installments</option>
                  </Select>
                </Field>
                <Field label="Effective From">
                  <TextInput
                    type="date"
                    value={planEffectiveFrom}
                    onChange={(e) => setPlanEffectiveFrom(e.target.value)}
                  />
                </Field>
                <Field label="Effective To">
                  <TextInput
                    type="date"
                    value={planEffectiveTo}
                    onChange={(e) => setPlanEffectiveTo(e.target.value)}
                  />
                </Field>
              </div>

              <div className="mt-4 rounded-[14px] border border-line bg-paper-2/40 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold">
                    Installment Schedule Breakdown (Sum must match Total Amount:{" "}
                    {formatCurrencyInr(Number(planAmount) || 0)})
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <GhostButton
                      type="button"
                      onClick={() => splitEqualInstallments(2)}
                      className="px-2.5 py-1 text-[11px]"
                    >
                      Split 2 Terms
                    </GhostButton>
                    <GhostButton
                      type="button"
                      onClick={() => splitEqualInstallments(4)}
                      className="px-2.5 py-1 text-[11px]"
                    >
                      Split 4 Quarters
                    </GhostButton>
                    <GhostButton
                      type="button"
                      onClick={() => {
                        setPlanScheduleType("installments");
                        setPlanInstallments((prev) => [
                          ...prev,
                          {
                            id: `inst-${prev.length + 1}`,
                            label: `Installment ${prev.length + 1}`,
                            due_date: new Date().toISOString().slice(0, 10),
                            amount_inr: 0,
                            sequence: prev.length + 1,
                          },
                        ]);
                      }}
                      className="px-2.5 py-1 text-[11px]"
                    >
                      + Add Row
                    </GhostButton>
                  </div>
                </div>

                <div className="space-y-2">
                  {planInstallments.map((inst, idx) => (
                    <div key={inst.id} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <TextInput
                          value={inst.label}
                          onChange={(e) =>
                            setPlanInstallments((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                            )
                          }
                          placeholder="Installment label"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <TextInput
                          type="date"
                          value={inst.due_date}
                          onChange={(e) =>
                            setPlanInstallments((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, due_date: e.target.value } : r,
                              ),
                            )
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <TextInput
                          type="number"
                          value={String(inst.amount_inr)}
                          onChange={(e) =>
                            setPlanInstallments((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, amount_inr: Number(e.target.value) || 0 } : r,
                              ),
                            )
                          }
                        />
                      </div>
                      <div className="flex items-center justify-end sm:col-span-1">
                        {planInstallments.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setPlanInstallments((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="rounded-lg p-1.5 text-destructive hover:bg-destructive/10"
                            title="Remove installment"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-4 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={planCompulsory}
                    onChange={(e) => setPlanCompulsory(e.target.checked)}
                  />
                  Compulsory
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={planInstallmentsPermitted}
                    onChange={(e) => setPlanInstallmentsPermitted(e.target.checked)}
                  />
                  Installments Permitted
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={planPartialPermitted}
                    onChange={(e) => setPlanPartialPermitted(e.target.checked)}
                  />
                  Partial Payments Permitted
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={planRefundable}
                    onChange={(e) => setPlanRefundable(e.target.checked)}
                  />
                  Refundable
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={planRecurring}
                    onChange={(e) => setPlanRecurring(e.target.checked)}
                  />
                  Recurring
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-foreground">
                  <input
                    type="checkbox"
                    checked={planSchoolApproved}
                    onChange={(e) => setPlanSchoolApproved(e.target.checked)}
                  />
                  School Approved (uncheck to keep as Sample)
                </label>
              </div>

              {editingPlanId && (
                <div className="mt-3">
                  <Field label="Edit Audit Summary">
                    <TextInput
                      value={planEditSummary}
                      onChange={(e) => setPlanEditSummary(e.target.value)}
                      placeholder="Brief reason recorded in audit history"
                    />
                  </Field>
                </div>
              )}
            </SectionCard>
          )}

          <SectionCard
            title="Fee Plans & Schedules"
            description="Assign configurable fee plans to classes or specific students, track revision history, or archive unused plans."
            bodyClassName="p-0 sm:p-0"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Plan Name &amp; Category</Th>
                    <Th>Grade &amp; Student Group</Th>
                    <Th>Installments</Th>
                    <Th className="text-right">Amount</Th>
                    <Th>Approval</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPlans.length === 0 ? (
                    <tr>
                      <Td colSpan={7} className="py-8 text-center text-[color:var(--ink-soft)]">
                        No fee plans match the current filters.
                      </Td>
                    </tr>
                  ) : (
                    filteredPlans.map((p) => (
                      <tr key={p.id}>
                        <Td>
                          <div className="font-semibold">{p.name}</div>
                          <div className="text-xs text-[color:var(--ink-soft)]">
                            {p.category_name} · {p.frequency} · AY {p.academic_year}
                          </div>
                        </Td>
                        <Td className="text-xs">
                          <div className="font-medium">{p.grade_band}</div>
                          <div className="text-[color:var(--ink-soft)]">{p.student_category}</div>
                        </Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          <div>{p.installments.length} installment(s)</div>
                          <div>Due {p.installments[0]?.due_date ?? "—"}</div>
                        </Td>
                        <Td className="mono text-right font-semibold">
                          {formatCurrencyInr(p.amount_inr)}
                        </Td>
                        <Td>
                          <StatusPill status={p.school_approved ? "approved" : "pending"}>
                            {p.school_approved ? "Approved" : "Sample"}
                          </StatusPill>
                        </Td>
                        <Td>
                          <StatusPill
                            status={p.archived ? "closed" : p.active ? "published" : "closed"}
                          >
                            {p.archived ? "Archived" : p.active ? "Active" : "Paused"}
                          </StatusPill>
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {p.active && !p.archived && (
                              <GhostButton
                                type="button"
                                onClick={() => {
                                  setAssignPlanModal(p);
                                  setAssignClassIds([]);
                                  setAssignStudentIds([]);
                                }}
                                className="px-2.5 py-1 text-xs"
                              >
                                <UserPlus className="h-3.5 w-3.5" /> Assign
                              </GhostButton>
                            )}
                            <GhostButton
                              type="button"
                              onClick={() => openEditPlan(p)}
                              className="px-2.5 py-1 text-xs"
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </GhostButton>
                            <GhostButton
                              type="button"
                              onClick={() => setHistoryPlan(p)}
                              className="px-2.5 py-1 text-xs"
                            >
                              <History className="h-3.5 w-3.5" /> ({p.edit_history.length})
                            </GhostButton>
                            {!p.archived && (
                              <GhostButton
                                type="button"
                                onClick={() => {
                                  saveFeePlan(
                                    {
                                      ...p,
                                      archived: true,
                                      active: false,
                                      edit_summary: "Archived fee plan",
                                    },
                                    { userId: user?.id, roles },
                                  );
                                  toast.success(`Archived "${p.name}"`);
                                  void qc.invalidateQueries({ queryKey: ["finance"] });
                                }}
                                className="px-2.5 py-1 text-xs"
                                title="Archive Fee Plan"
                              >
                                <Archive className="h-3.5 w-3.5" />
                              </GhostButton>
                            )}
                          </div>
                        </Td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === "categories" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <SectionCard
              title={catEditId ? "Edit Fee Category" : "Create Fee Category"}
              description="Configurable categories replace hardcoded fee types across all plans and reports."
              actions={
                <PrimaryButton
                  type="button"
                  loading={saveCategoryMut.isPending}
                  onClick={() => saveCategoryMut.mutate()}
                >
                  Save Category
                </PrimaryButton>
              }
            >
              <div className="space-y-3">
                <Field label="Category Name *">
                  <TextInput
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="e.g. Laboratory & Robotics"
                  />
                </Field>
                <Field label="Category Code *">
                  <TextInput
                    value={catCode}
                    onChange={(e) => setCatCode(e.target.value)}
                    placeholder="e.g. LAB"
                  />
                </Field>
                <Field label="Description">
                  <TextInput
                    value={catDesc}
                    onChange={(e) => setCatDesc(e.target.value)}
                    placeholder="Usage and applicability notes"
                  />
                </Field>
                <div className="flex gap-4 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={catRefundable}
                      onChange={(e) => setCatRefundable(e.target.checked)}
                    />
                    Refundable
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={catRecurring}
                      onChange={(e) => setCatRecurring(e.target.checked)}
                    />
                    Recurring
                  </label>
                </div>
              </div>
            </SectionCard>
          </div>
          <div className="lg:col-span-7">
            <SectionCard title="Configured Fee Categories" bodyClassName="p-0 sm:p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Code</Th>
                      <Th>Category</Th>
                      <Th>Rules</Th>
                      <Th>Status</Th>
                      <Th className="text-right">Actions</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((c: FinanceCategoryConfig) => (
                      <tr key={c.id}>
                        <Td className="mono text-xs font-semibold">{c.code}</Td>
                        <Td className="text-xs">
                          <div className="font-semibold">{c.name}</div>
                          <div className="text-[color:var(--ink-soft)]">{c.description}</div>
                        </Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {c.recurring ? "Recurring" : "One-Time"} ·{" "}
                          {c.refundable ? "Refundable" : "Non-refundable"}
                        </Td>
                        <Td>
                          <StatusPill status={c.active ? "published" : "closed"}>
                            {c.active ? "Active" : "Inactive"}
                          </StatusPill>
                        </Td>
                        <Td className="text-right">
                          <GhostButton
                            type="button"
                            onClick={() => {
                              setCatEditId(c.id);
                              setCatName(c.name);
                              setCatCode(c.code);
                              setCatDesc(c.description);
                              setCatRefundable(c.refundable);
                              setCatRecurring(c.recurring);
                            }}
                            className="px-2.5 py-1 text-xs"
                          >
                            Edit
                          </GhostButton>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {tab === "transport" && (
        <div className="space-y-5">
          <SectionCard
            title={trEditId ? "Edit Transport Fee Rule" : "Add Route-Wise Transport Fee Rule"}
            description="Transport fees automatically sync when Student Transport Route/Mode is updated."
            actions={
              <PrimaryButton
                type="button"
                loading={saveTransportMut.isPending}
                onClick={() => saveTransportMut.mutate()}
              >
                Save Transport Rule
              </PrimaryButton>
            }
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {accessibleBranches.length > 1 && (
                <Field label="Branch">
                  <Select value={trBranchId} onChange={(e) => setTrBranchId(e.target.value)}>
                    {accessibleBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Route Name / Code *">
                <TextInput
                  value={trRouteName}
                  onChange={(e) => setTrRouteName(e.target.value)}
                  placeholder="e.g. R-12"
                />
              </Field>
              <Field label="Transport Mode">
                <Select
                  value={trMode}
                  onChange={(e) => setTrMode(e.target.value as TransportFeeRule["transport_mode"])}
                >
                  <option value="All Modes">All Modes</option>
                  <option value="School Bus">School Bus</option>
                  <option value="Drop">Drop</option>
                  <option value="Both">Both</option>
                </Select>
              </Field>
              <Field label="Amount (INR) *">
                <TextInput
                  type="number"
                  value={trAmount}
                  onChange={(e) => setTrAmount(e.target.value)}
                />
              </Field>
              <Field label="Installments Count">
                <TextInput
                  type="number"
                  value={trInstCount}
                  onChange={(e) => setTrInstCount(e.target.value)}
                />
              </Field>
              <Field label="Due Date">
                <TextInput
                  type="date"
                  value={trDueDate}
                  onChange={(e) => setTrDueDate(e.target.value)}
                />
              </Field>
            </div>
            <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={trApproved}
                onChange={(e) => setTrApproved(e.target.checked)}
              />
              Mark as School Approved Transport Rate
            </label>
          </SectionCard>

          <SectionCard title="Configured Transport Fee Rules" bodyClassName="p-0 sm:p-0">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Route</Th>
                    <Th>Mode</Th>
                    <Th className="text-right">Fee Amount</Th>
                    <Th>Installments</Th>
                    <Th>Approval</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {transportRules.length === 0 ? (
                    <tr>
                      <Td colSpan={6} className="py-8 text-center text-[color:var(--ink-soft)]">
                        No transport fee rules configured yet.
                      </Td>
                    </tr>
                  ) : (
                    transportRules.map((r) => (
                      <tr key={r.id}>
                        <Td className="font-semibold text-xs">{r.route_name}</Td>
                        <Td className="text-xs">{r.transport_mode}</Td>
                        <Td className="mono text-right font-semibold text-xs">
                          {formatCurrencyInr(r.amount_inr)}
                        </Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {r.installments_count} · Due {r.due_date}
                        </Td>
                        <Td>
                          <StatusPill status={r.school_approved ? "approved" : "pending"}>
                            {r.school_approved ? "Approved" : "Sample"}
                          </StatusPill>
                        </Td>
                        <Td className="text-right">
                          <div className="inline-flex gap-1.5">
                            <GhostButton
                              type="button"
                              onClick={() => handleBatchSyncTransport(r)}
                              className="px-2.5 py-1 text-xs"
                            >
                              Sync Subscribed Students
                            </GhostButton>
                            <GhostButton
                              type="button"
                              onClick={() => {
                                setTrEditId(r.id);
                                setTrBranchId(r.branch_id);
                                setTrRouteName(r.route_name);
                                setTrMode(r.transport_mode);
                                setTrAmount(String(r.amount_inr));
                                setTrInstCount(String(r.installments_count));
                                setTrDueDate(r.due_date);
                                setTrApproved(r.school_approved);
                              }}
                              className="px-2.5 py-1 text-xs"
                            >
                              Edit
                            </GhostButton>
                          </div>
                        </Td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === "config" && (
        <div className="space-y-6">
          <SectionCard
            title="Institutional Receipt & Approval Rules"
            description="Configure receipt numbering format, workflow approval gates, academic years, and student categories."
            actions={
              <PrimaryButton
                type="button"
                onClick={() => {
                  saveFinanceConfig(
                    {
                      receipt_prefix: cfgPrefix,
                      next_receipt_seq: Number(cfgSeq) || 2605,
                      approval_required_for_concessions: cfgConcApprove,
                      approval_required_for_refunds: cfgRefApprove,
                      allow_partial_payments_default: cfgPartialDef,
                      policy_disclaimer: cfgDisclaimer,
                    },
                    { userId: user?.id, roles },
                  );
                  toast.success("Finance configuration updated");
                  void qc.invalidateQueries({ queryKey: financeQk.config() });
                }}
              >
                Save Institutional Settings
              </PrimaryButton>
            }
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Receipt Prefix">
                <TextInput value={cfgPrefix} onChange={(e) => setCfgPrefix(e.target.value)} />
              </Field>
              <Field label="Next Receipt Sequence">
                <TextInput
                  type="number"
                  value={cfgSeq}
                  onChange={(e) => setCfgSeq(e.target.value)}
                />
              </Field>
              <Field label="Policy Disclaimer Banner">
                <TextInput
                  value={cfgDisclaimer}
                  onChange={(e) => setCfgDisclaimer(e.target.value)}
                />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-5 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfgConcApprove}
                  onChange={(e) => setCfgConcApprove(e.target.checked)}
                />
                Require approver permission for concessions
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfgRefApprove}
                  onChange={(e) => setCfgRefApprove(e.target.checked)}
                />
                Require approver permission for refunds &amp; receipt voiding
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={cfgPartialDef}
                  onChange={(e) => setCfgPartialDef(e.target.checked)}
                />
                Allow partial payments by default
              </label>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="rounded-[12px] border border-line bg-paper-2/40 p-3.5 text-xs">
                <div className="font-semibold">
                  Academic Years ({cfg.academic_years.join(", ")})
                </div>
                <div className="mt-2 flex gap-2">
                  <TextInput
                    value={newAy}
                    onChange={(e) => setNewAy(e.target.value)}
                    placeholder="Add AY e.g. 2028-29"
                  />
                  <GhostButton
                    type="button"
                    onClick={() => {
                      if (!newAy.trim()) return;
                      saveFinanceConfig(
                        { academic_years: [...new Set([...cfg.academic_years, newAy.trim()])] },
                        { userId: user?.id, roles },
                      );
                      setNewAy("");
                      void qc.invalidateQueries({ queryKey: financeQk.config() });
                    }}
                  >
                    Add
                  </GhostButton>
                </div>
              </div>
              <div className="rounded-[12px] border border-line bg-paper-2/40 p-3.5 text-xs">
                <div className="font-semibold">
                  Student Categories ({cfg.student_categories.join(", ")})
                </div>
                <div className="mt-2 flex gap-2">
                  <TextInput
                    value={newStuCat}
                    onChange={(e) => setNewStuCat(e.target.value)}
                    placeholder="Add e.g. Staff Ward"
                  />
                  <GhostButton
                    type="button"
                    onClick={() => {
                      if (!newStuCat.trim()) return;
                      saveFinanceConfig(
                        {
                          student_categories: [
                            ...new Set([...cfg.student_categories, newStuCat.trim()]),
                          ],
                        },
                        { userId: user?.id, roles },
                      );
                      setNewStuCat("");
                      void qc.invalidateQueries({ queryKey: financeQk.config() });
                    }}
                  >
                    Add
                  </GhostButton>
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Payment Methods & Verification Rules"
            description="Enable/disable collection modes and control reference number / verification requirements."
            bodyClassName="p-0 sm:p-0"
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Method</Th>
                    <Th>Active</Th>
                    <Th>Requires Verification</Th>
                    <Th>Requires Reference #</Th>
                  </tr>
                </thead>
                <tbody>
                  {cfg.payment_methods.map((pm) => (
                    <tr key={pm.id}>
                      <Td className="text-xs font-semibold">{pm.label}</Td>
                      <Td>
                        <input
                          type="checkbox"
                          checked={pm.active}
                          onChange={(e) => {
                            savePaymentMethodConfig(
                              { ...pm, active: e.target.checked },
                              { userId: user?.id, roles },
                            );
                            void qc.invalidateQueries({ queryKey: financeQk.config() });
                          }}
                        />
                      </Td>
                      <Td>
                        <input
                          type="checkbox"
                          checked={pm.requires_verification}
                          onChange={(e) => {
                            savePaymentMethodConfig(
                              { ...pm, requires_verification: e.target.checked },
                              { userId: user?.id, roles },
                            );
                            void qc.invalidateQueries({ queryKey: financeQk.config() });
                          }}
                        />
                      </Td>
                      <Td>
                        <input
                          type="checkbox"
                          checked={pm.requires_reference}
                          onChange={(e) => {
                            savePaymentMethodConfig(
                              { ...pm, requires_reference: e.target.checked },
                              { userId: user?.id, roles },
                            );
                            void qc.invalidateQueries({ queryKey: financeQk.config() });
                          }}
                        />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title="Concession & Scholarship Categories">
              <div className="space-y-2 text-xs">
                {cfg.concession_categories.map((cc) => (
                  <div
                    key={cc.id}
                    className="flex items-center justify-between rounded-[10px] border border-line bg-paper-2/40 px-3 py-2"
                  >
                    <div>
                      <span className="mono font-semibold">{cc.code}</span> · {cc.label}
                    </div>
                    <span className="text-[color:var(--ink-soft)]">
                      {cc.value_type === "percentage" ? "%" : "INR"}{" "}
                      {cc.default_value !== null ? `(${cc.default_value})` : "(Custom)"}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <TextInput
                  value={ccCode}
                  onChange={(e) => setCcCode(e.target.value)}
                  placeholder="Code (e.g. ALUMNI)"
                />
                <TextInput
                  value={ccLabel}
                  onChange={(e) => setCcLabel(e.target.value)}
                  placeholder="Label"
                />
                <Select
                  value={ccType}
                  onChange={(e) =>
                    setCcType(e.target.value as FinanceConcessionCategoryConfig["value_type"])
                  }
                >
                  <option value="percentage">Percentage</option>
                  <option value="fixed">Fixed INR</option>
                </Select>
                <TextInput
                  type="number"
                  value={ccDefault}
                  onChange={(e) => setCcDefault(e.target.value)}
                  placeholder="Default val (optional)"
                />
              </div>
              <GhostButton
                type="button"
                className="mt-3 text-xs"
                onClick={() => {
                  try {
                    saveConcessionCategoryConfig(
                      {
                        code: ccCode,
                        label: ccLabel,
                        value_type: ccType,
                        default_value: ccDefault.trim() ? Number(ccDefault) : null,
                        requires_approval: true,
                        active: true,
                      },
                      { userId: user?.id, roles },
                    );
                    toast.success("Concession category added");
                    setCcCode("");
                    setCcLabel("");
                    setCcDefault("");
                    void qc.invalidateQueries({ queryKey: financeQk.config() });
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              >
                + Add Concession Type
              </GhostButton>
            </SectionCard>

            <SectionCard title="Reminder & Follow-up Templates">
              <div className="space-y-2 text-xs">
                {cfg.reminder_templates.map((rt) => (
                  <div
                    key={rt.id}
                    className="rounded-[10px] border border-line bg-paper-2/40 px-3 py-2"
                  >
                    <div className="font-semibold">
                      {rt.name} ({rt.channel})
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-[color:var(--ink-soft)]">
                      {rt.body_template}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <TextInput
                    value={rtName}
                    onChange={(e) => setRtName(e.target.value)}
                    placeholder="Template name"
                  />
                  <Select
                    value={rtChannel}
                    onChange={(e) =>
                      setRtChannel(e.target.value as FinanceReminderTemplateConfig["channel"])
                    }
                  >
                    <option value="Push / In-App">Push / In-App</option>
                    <option value="SMS">SMS Template (Prepare Only)</option>
                    <option value="Email">Email Template (Prepare Only)</option>
                  </Select>
                </div>
                <TextInput
                  value={rtSubject}
                  onChange={(e) => setRtSubject(e.target.value)}
                  placeholder="Subject ({{student_name}})"
                />
                <TextInput
                  value={rtBody}
                  onChange={(e) => setRtBody(e.target.value)}
                  placeholder="Body with {{balance_inr}}, {{due_date}}, {{class_label}}..."
                />
              </div>
              <GhostButton
                type="button"
                className="mt-3 text-xs"
                onClick={() => {
                  try {
                    saveReminderTemplateConfig(
                      {
                        name: rtName,
                        channel: rtChannel,
                        subject: rtSubject || rtName,
                        body_template: rtBody,
                        active: true,
                      },
                      { userId: user?.id, roles },
                    );
                    toast.success("Reminder template saved");
                    setRtName("");
                    setRtSubject("");
                    setRtBody("");
                    void qc.invalidateQueries({ queryKey: financeQk.config() });
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : "Failed");
                  }
                }}
              >
                + Add Reminder Template
              </GhostButton>
            </SectionCard>
          </div>
        </div>
      )}

      {historyPlan && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fee Plan Edit History"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryPlan(null);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <div>
                <h3 className="text-base font-semibold">Edit History · {historyPlan.name}</h3>
                <p className="text-xs text-[color:var(--ink-soft)]">{historyPlan.grade_band}</p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryPlan(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {historyPlan.edit_history.length === 0 ? (
              <p className="py-6 text-center text-sm text-[color:var(--ink-soft)]">
                No modifications recorded yet for this fee plan.
              </p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto text-xs">
                {historyPlan.edit_history.map((h, i) => (
                  <li key={i} className="rounded-[12px] border border-line bg-paper-2/60 p-3">
                    <div className="font-semibold text-foreground">{h.summary}</div>
                    <div className="mt-1 text-[color:var(--ink-soft)]">
                      {new Date(h.edited_at).toLocaleString()} · {h.edited_by}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {assignPlanModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Assign Fee Plan to Students"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAssignPlanModal(null);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4"
        >
          <div className="w-full max-w-xl rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <div>
                <h3 className="text-base font-semibold">Assign Plan · {assignPlanModal.name}</h3>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  {formatCurrencyInr(assignPlanModal.amount_inr)} ·{" "}
                  {assignPlanModal.installments.length} installment(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignPlanModal(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 flex gap-2 text-xs">
              <button
                type="button"
                onClick={() => setAssignMode("classes")}
                className={cn(
                  "rounded-[8px] border px-3 py-1.5 font-semibold",
                  assignMode === "classes"
                    ? "border-signal bg-signal text-white"
                    : "border-line bg-paper-2",
                )}
              >
                By Class / Section
              </button>
              <button
                type="button"
                onClick={() => setAssignMode("students")}
                className={cn(
                  "rounded-[8px] border px-3 py-1.5 font-semibold",
                  assignMode === "students"
                    ? "border-signal bg-signal text-white"
                    : "border-line bg-paper-2",
                )}
              >
                Individual Students
              </button>
            </div>

            <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-[12px] border border-line bg-paper-2/40 p-3 text-xs">
              {assignMode === "classes"
                ? scopedClasses
                    .filter((c) => c.campus_id === assignPlanModal.branch_id)
                    .map((c) => (
                      <label
                        key={c.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg bg-paper px-3 py-2"
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={assignClassIds.includes(c.id)}
                            onChange={(e) =>
                              setAssignClassIds((prev) =>
                                e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id),
                              )
                            }
                          />
                          Class {c.label}
                        </span>
                        <span className="text-[color:var(--ink-soft)]">
                          {c.studentCount} active students
                        </span>
                      </label>
                    ))
                : scopedStudents
                    .filter((s) => {
                      const b =
                        s.campus_id ?? scopedClasses.find((c) => c.id === s.class_id)?.campus_id;
                      return b === assignPlanModal.branch_id;
                    })
                    .map((s) => (
                      <label
                        key={s.id}
                        className="flex cursor-pointer items-center justify-between rounded-lg bg-paper px-3 py-2"
                      >
                        <span className="flex items-center gap-2 font-medium">
                          <input
                            type="checkbox"
                            checked={assignStudentIds.includes(s.id)}
                            onChange={(e) =>
                              setAssignStudentIds((prev) =>
                                e.target.checked ? [...prev, s.id] : prev.filter((x) => x !== s.id),
                              )
                            }
                          />
                          {s.full_name}
                        </span>
                        <span className="mono text-[color:var(--ink-soft)]">{s.admission_no}</span>
                      </label>
                    ))}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setAssignPlanModal(null)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={assignMut.isPending}
                onClick={() => assignMut.mutate()}
              >
                Assign Fee Obligations
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
