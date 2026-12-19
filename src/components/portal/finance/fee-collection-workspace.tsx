import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Award,
  BarChart3,
  BellRing,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  IndianRupee,
  Printer,
  Receipt,
  RefreshCw,
  Scale,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import {
  FINANCE_REPORT_CATALOG,
  buildFinanceReportCsv,
  collectFeePayment,
  financeQk,
  findDuplicatePaymentReferences,
  formatCurrencyInr,
  generateFinanceReport,
  getFinanceConfig,
  getReceiptForTransaction,
  getStaffFinanceDashboard,
  getStudentFinancialAccount,
  listFeeReceipts,
  listOverdueFeeAccounts,
  listStudentFinancialAccounts,
  logFeeFollowup,
  reconcileFeeTransaction,
  renderReminderTemplate,
  requestFeeConcession,
  requestRefundOrAdjustment,
  reviewFeeConcession,
  reviewRefundOrAdjustment,
  subscribeFinanceUpdates,
  verifyOrRejectFeePayment,
  type FinanceReportId,
  type StudentLedgerSummary,
} from "@/lib/finance-api";
import { listScopedClassesWithStats } from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type {
  FeeConcessionRecord,
  FeePaymentMode,
  FeeReceiptRecord,
  FeeRefundAdjustmentRecord,
  FeeTransaction,
  FeeFollowupLog,
  FinanceReconciliationStatus,
} from "@/lib/storage/types";
import {
  EmptyState,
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
import { ReceiptPreviewModal } from "@/components/portal/finance/receipt-preview-modal";
import { cn } from "@/lib/utils";

type CollectionTab =
  "dashboard" | "collect" | "reconcile" | "accounts" | "overdue" | "receipts" | "reports";

function downloadCsvFile(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function FeeCollectionWorkspace({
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

  const canApproveConcessions = hasRolePermission(roles, "approve_fee_concessions");
  const canApproveRefunds = hasRolePermission(roles, "approve_fee_refunds");
  const canReconcile =
    hasRolePermission(roles, "reconcile_fees") || hasRolePermission(roles, "manage_fees");

  useEffect(() => {
    return subscribeFinanceUpdates(() => {
      void qc.invalidateQueries({ queryKey: ["finance"] });
      void qc.invalidateQueries({ queryKey: ["st", "fees"] });
      void qc.invalidateQueries({ queryKey: ["ceo"] });
    });
  }, [qc]);

  const [tab, setTab] = useState<CollectionTab>("dashboard");
  const [ayFilter, setAyFilter] = useState<string>("2026-27");
  const [catFilter, setCatFilter] = useState<string>("all");
  const [modeFilter, setModeFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");

  const [activeReceipt, setActiveReceipt] = useState<FeeReceiptRecord | null>(null);

  const cfgQ = useQuery({
    queryKey: financeQk.config(),
    queryFn: () => getFinanceConfig(),
  });
  const cfg = cfgQ.data ?? getFinanceConfig();
  const activePaymentMethods = (cfg.payment_methods ?? []).filter((m) => m.active);

  const dashboardQ = useQuery({
    queryKey: [
      ...financeQk.dashboard(queryBranchId ?? "all", ayFilter),
      catFilter,
      modeFilter,
      dateFrom,
      dateTo,
      user?.id,
    ],
    queryFn: () =>
      getStaffFinanceDashboard({
        userId: user?.id,
        roles,
        branchId: queryBranchId,
        academicYear: ayFilter,
        categoryFilter: catFilter,
        modeFilter,
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
      }),
  });
  const dash = dashboardQ.data;

  const accountsQ = useQuery({
    queryKey: [...financeQk.accounts(queryBranchId ?? "all", ayFilter), user?.id],
    queryFn: () =>
      listStudentFinancialAccounts({
        userId: user?.id,
        roles,
        branchId: queryBranchId,
        academicYear: ayFilter,
      }),
  });
  const accounts = useMemo(() => accountsQ.data ?? [], [accountsQ.data]);

  const receiptsQ = useQuery({
    queryKey: [...financeQk.receipts(queryBranchId ?? "all"), user?.id],
    queryFn: () =>
      listFeeReceipts({
        userId: user?.id,
        roles,
        branchId: queryBranchId,
      }),
  });
  const receipts = useMemo(() => receiptsQ.data ?? [], [receiptsQ.data]);

  const scopedClasses = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: queryBranchId }),
    [user?.id, roles, queryBranchId],
  );

  // Branch transactions list for Verification & Reconciliation
  const scopedTransactions = (() => {
    const db = erpRepo.getDatabase();
    const branchSet = queryBranchId
      ? new Set([queryBranchId])
      : new Set(accessibleBranches.map((b) => b.id));
    return (db.tables.fee_transactions ?? [])
      .filter(
        (t) => branchSet.has(t.branch_id) && (ayFilter === "all" || t.academic_year === ayFilter),
      )
      .sort((a, b) =>
        (b.created_at ?? b.paid_on ?? "").localeCompare(a.created_at ?? a.paid_on ?? ""),
      );
  })();

  const studentNameMap = (() => {
    const db = erpRepo.getDatabase();
    const classMap = new Map(db.tables.classes.map((c) => [c.id, `${c.grade}-${c.section}`]));
    return new Map(
      db.tables.students.map((s) => [
        s.id,
        { name: s.full_name, adm: s.admission_no, cls: classMap.get(s.class_id) ?? "—" },
      ]),
    );
  })();

  /* ---------------- Collect Payment State ---------------- */
  const [collectStudentSearch, setCollectStudentSearch] = useState("");
  const [collectStudentId, setCollectStudentId] = useState("");
  const resolvedCollectStudentId = useMemo(() => {
    if (collectStudentId && accounts.some((a) => a.student.id === collectStudentId)) {
      return collectStudentId;
    }
    return accounts[0]?.student.id ?? "";
  }, [collectStudentId, accounts]);

  const selectedCollectAccountQ = useQuery({
    queryKey: financeQk.account(resolvedCollectStudentId || "none", ayFilter),
    enabled: Boolean(resolvedCollectStudentId),
    queryFn: () =>
      getStudentFinancialAccount(resolvedCollectStudentId, {
        academicYear: ayFilter === "all" ? undefined : ayFilter,
        actor: { userId: user?.id, roles },
      }),
  });
  const selectedCollectAcc = selectedCollectAccountQ.data ?? null;

  const [collectObId, setCollectObId] = useState<string>("custom");
  const [collectInstId, setCollectInstId] = useState<string>("");
  const [collectHeadName, setCollectHeadName] = useState("Tuition Fee");
  const [collectCategoryName, setCollectCategoryName] = useState("Tuition");
  const [collectAmount, setCollectAmount] = useState("15000");
  const [collectMode, setCollectMode] = useState<FeePaymentMode>("UPI");
  const [collectRefNo, setCollectRefNo] = useState("");
  const [collectPaidOn, setCollectPaidOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [collectNotes, setCollectNotes] = useState("");
  const [collectImmediateVerify, setCollectImmediateVerify] = useState(false);

  const handleSelectCollectObligation = (obId: string) => {
    setCollectObId(obId);
    if (obId === "custom" || !selectedCollectAcc) {
      setCollectInstId("");
      return;
    }
    const ob = selectedCollectAcc.obligations.find((o) => o.id === obId);
    if (!ob) return;
    setCollectHeadName(ob.title);
    setCollectCategoryName(ob.category_name);
    const firstOpen =
      ob.installments.find(
        (i) => i.amount_inr - i.paid_inr - i.concession_inr + i.adjusted_inr > 0,
      ) ?? ob.installments[0];
    if (firstOpen) {
      setCollectInstId(firstOpen.id);
      const rem = Math.max(
        0,
        firstOpen.amount_inr -
          firstOpen.paid_inr -
          firstOpen.concession_inr +
          firstOpen.adjusted_inr,
      );
      setCollectAmount(String(rem || firstOpen.amount_inr));
    }
  };

  const handleSelectCollectInstallment = (instId: string) => {
    setCollectInstId(instId);
    const ob = selectedCollectAcc?.obligations.find((o) => o.id === collectObId);
    const inst = ob?.installments.find((i) => i.id === instId);
    if (inst) {
      const rem = Math.max(
        0,
        inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr,
      );
      setCollectAmount(String(rem || inst.amount_inr));
    }
  };

  const collectMut = useMutation({
    mutationFn: async () => {
      if (!selectedCollectAcc) throw new Error("Select a student first.");
      const amt = Number(collectAmount);
      if (!Number.isFinite(amt) || amt <= 0) throw new Error("Enter a valid positive INR amount.");
      const ob =
        collectObId !== "custom"
          ? selectedCollectAcc.obligations.find((o) => o.id === collectObId)
          : undefined;
      return collectFeePayment(
        {
          branch_id: selectedCollectAcc.branchId || writeBranchId,
          academic_year: ayFilter === "all" ? selectedCollectAcc.academicYear : ayFilter,
          student_id: selectedCollectAcc.student.id,
          obligation_id: ob?.id ?? null,
          installment_id: collectInstId || null,
          head_name: collectHeadName,
          category_id: ob?.fee_category_id ?? null,
          category_name: collectCategoryName,
          amount_inr: amt,
          mode: collectMode,
          reference_no: collectRefNo.trim() || null,
          paid_on: collectPaidOn || null,
          verification_status: collectImmediateVerify ? "verified" : "pending_verification",
          allow_advance_overpayment: collectObId === "custom",
          notes: collectNotes.trim() || null,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (res) => {
      toast.success(`Receipt ${res.receipt.receipt_no} recorded`);
      setCollectRefNo("");
      setCollectNotes("");
      setActiveReceipt(res.receipt);
      void qc.invalidateQueries({ queryKey: ["finance"] });
      void qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /* ---------------- Verification & Reconciliation State ---------------- */
  const [reconSearch, setReconSearch] = useState("");
  const [reconFilter, setReconFilter] = useState<string>("all");
  const [reconModalTx, setReconModalTx] = useState<FeeTransaction | null>(null);
  const [reconStatus, setReconStatus] = useState<FinanceReconciliationStatus>("matched");
  const [reconNote, setReconNote] = useState("");

  const duplicateRefsMap = findDuplicatePaymentReferences(queryBranchId);

  const verifyMut = useMutation({
    mutationFn: async (v: { id: string; decision: "verified" | "rejected" }) =>
      verifyOrRejectFeePayment(
        { transactionId: v.id, decision: v.decision },
        { userId: user?.id, roles },
      ),
    onSuccess: (tx) => {
      toast.success(`Receipt ${tx.receipt_no} marked ${tx.verification_status}`);
      void qc.invalidateQueries({ queryKey: ["finance"] });
      void qc.invalidateQueries({ queryKey: ["ceo"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reconMut = useMutation({
    mutationFn: async () => {
      if (!reconModalTx) throw new Error("No transaction selected.");
      return reconcileFeeTransaction(
        {
          transactionId: reconModalTx.id,
          reconciliationStatus: reconStatus,
          reconciliationNote: reconNote,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (tx) => {
      toast.success(`Reconciliation updated for ${tx.receipt_no}`);
      setReconModalTx(null);
      setReconNote("");
      void qc.invalidateQueries({ queryKey: ["finance"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /* ---------------- Student Ledger, Concessions & Refunds State ---------------- */
  const [accSearch, setAccSearch] = useState("");
  const [accStatusFilter, setAccStatusFilter] = useState<string>("all");
  const [selectedAccountStudentId, setSelectedAccountStudentId] = useState<string>("");
  const activeAccountStudentId =
    selectedAccountStudentId && accounts.some((a) => a.student.id === selectedAccountStudentId)
      ? selectedAccountStudentId
      : (accounts[0]?.student.id ?? "");

  const detailAccountQ = useQuery({
    queryKey: financeQk.account(activeAccountStudentId || "none", ayFilter),
    enabled: Boolean(activeAccountStudentId),
    queryFn: () =>
      getStudentFinancialAccount(activeAccountStudentId, {
        academicYear: ayFilter === "all" ? undefined : ayFilter,
        actor: { userId: user?.id, roles },
      }),
  });
  const detailAcc = detailAccountQ.data ?? null;

  // Concession Modal
  const [showConcessionModal, setShowConcessionModal] = useState(false);
  const [concCatId, setConcCatId] = useState(cfg.concession_categories[0]?.id ?? "");
  const [concValueType, setConcValueType] = useState<"percentage" | "fixed">("percentage");
  const [concRawVal, setConcRawVal] = useState("10");
  const [concObId, setConcObId] = useState<string>("");
  const [concReason, setConcReason] = useState("");
  const [concApproveNow, setConcApproveNow] = useState(false);

  const concessionMut = useMutation({
    mutationFn: async () => {
      if (!detailAcc) throw new Error("Select a student account.");
      const cat =
        cfg.concession_categories.find((c) => c.id === concCatId) ?? cfg.concession_categories[0];
      return requestFeeConcession(
        {
          student_id: detailAcc.student.id,
          academic_year: ayFilter === "all" ? detailAcc.academicYear : ayFilter,
          category_id: cat?.id ?? "cc-custom",
          category_label: cat?.label ?? "Special Concession",
          value_type: concValueType,
          raw_value: Number(concRawVal),
          obligation_id: concObId || detailAcc.obligations[0]?.id || null,
          reason: concReason,
          effective_date: new Date().toISOString().slice(0, 10),
          approve_immediately: concApproveNow && canApproveConcessions,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (rec) => {
      toast.success(`Concession (${formatCurrencyInr(rec.computed_amount_inr)}) ${rec.status}`);
      setShowConcessionModal(false);
      setConcReason("");
      void qc.invalidateQueries({ queryKey: ["finance"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Refund / Adjustment Modal
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [refType, setRefType] = useState<FeeRefundAdjustmentRecord["record_type"]>("refund");
  const [refTxId, setRefTxId] = useState("");
  const [refObId, setRefObId] = useState("");
  const [refDirection, setRefDirection] = useState<"increase" | "decrease">("decrease");
  const [refAmount, setRefAmount] = useState("");
  const [refReason, setRefReason] = useState("");
  const [refApproveNow, setRefApproveNow] = useState(false);

  const refundMut = useMutation({
    mutationFn: async () => {
      if (!detailAcc) throw new Error("Select a student account.");
      return requestRefundOrAdjustment(
        {
          student_id: detailAcc.student.id,
          academic_year: ayFilter === "all" ? detailAcc.academicYear : ayFilter,
          record_type: refType,
          related_transaction_id: refTxId || null,
          obligation_id: refObId || detailAcc.obligations[0]?.id || null,
          fee_category_name: "Tuition",
          amount_inr: Number(refAmount),
          adjustment_direction: refDirection,
          reason: refReason,
          approve_immediately: refApproveNow && canApproveRefunds,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (rec) => {
      toast.success(`${rec.record_type.replace(/_/g, " ")} ${rec.status}`);
      setShowRefundModal(false);
      setRefReason("");
      setRefAmount("");
      void qc.invalidateQueries({ queryKey: ["finance"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /* ---------------- Overdue & Follow-Up State ---------------- */
  const [overdueSearch, setOverdueSearch] = useState("");
  const [overdueOnlyPastDue, setOverdueOnlyPastDue] = useState(false);
  const [overdueClassId, setOverdueClassId] = useState("all");
  const [followupTarget, setFollowupTarget] = useState<StudentLedgerSummary | null>(null);
  const [fuChannel, setFuChannel] = useState<FeeFollowupLog["channel"]>("Push / In-App");
  const [fuTemplateId, setFuTemplateId] = useState<string>(cfg.reminder_templates[0]?.id ?? "");
  const [fuMessage, setFuMessage] = useState("");
  const [fuStatus, setFuStatus] = useState<FeeFollowupLog["communication_status"]>("logged");
  const [fuPromisedDate, setFuPromisedDate] = useState("");
  const [fuNextDate, setFuNextDate] = useState("");
  const [fuNotes, setFuNotes] = useState("");

  const openFollowupModal = (acc: StudentLedgerSummary) => {
    setFollowupTarget(acc);
    const tpl =
      cfg.reminder_templates.find((t) => t.id === fuTemplateId) ?? cfg.reminder_templates[0];
    if (tpl) {
      setFuTemplateId(tpl.id);
      setFuChannel(tpl.channel);
      setFuMessage(renderReminderTemplate(tpl, acc).body);
    } else {
      setFuMessage(
        `Fee reminder for ${acc.student.full_name}: remaining balance ${formatCurrencyInr(acc.balanceInr)}.`,
      );
    }
  };

  const followupMut = useMutation({
    mutationFn: async () => {
      if (!followupTarget) throw new Error("Select a student.");
      const tpl = cfg.reminder_templates.find((t) => t.id === fuTemplateId);
      return logFeeFollowup(
        {
          student_id: followupTarget.student.id,
          academic_year: followupTarget.academicYear,
          channel: fuChannel,
          template_id: tpl?.id ?? null,
          template_name: tpl?.name ?? null,
          message_content: fuMessage,
          communication_status: fuStatus,
          promised_date: fuPromisedDate || null,
          next_followup_date: fuNextDate || null,
          notes: fuNotes,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (log) => {
      toast.success(
        log.channel === "Push / In-App"
          ? "In-app fee reminder sent and follow-up logged"
          : `${log.channel} prepared and follow-up logged (no external SMS/Email delivery)`,
      );
      setFollowupTarget(null);
      setFuNotes("");
      void qc.invalidateQueries({ queryKey: ["finance"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const overdueAccounts = (() => {
    try {
      return listOverdueFeeAccounts({
        userId: user?.id,
        roles,
        branchId: queryBranchId,
        academicYear: ayFilter,
        classId: overdueClassId,
        onlyOverdue: overdueOnlyPastDue,
        search: overdueSearch,
      });
    } catch {
      return [];
    }
  })();

  /* ---------------- Receipts & 12 Reports State ---------------- */
  const [receiptSearch, setReceiptSearch] = useState("");
  const [selectedReportId, setSelectedReportId] = useState<FinanceReportId>("daily_collection");
  const [reportSearch, setReportSearch] = useState("");
  const [reportPage, setReportPage] = useState(1);

  const reportResult = (() => {
    try {
      return generateFinanceReport(selectedReportId, {
        userId: user?.id,
        roles,
        branchId: queryBranchId,
        academicYear: ayFilter,
        search: reportSearch,
        dateFrom: dateFrom || null,
        dateTo: dateTo || null,
      });
    } catch {
      return null;
    }
  })();

  useEscapeKey(
    Boolean(reconModalTx) ||
      Boolean(showConcessionModal) ||
      Boolean(showRefundModal) ||
      Boolean(followupTarget),
    () => {
      if (reconModalTx) setReconModalTx(null);
      else if (showConcessionModal) setShowConcessionModal(false);
      else if (showRefundModal) setShowRefundModal(false);
      else if (followupTarget) setFollowupTarget(null);
    },
  );

  const filteredReconTx = (() => {
    const q = reconSearch.trim().toLowerCase();
    return scopedTransactions.filter((t) => {
      const ver = t.verification_status ?? "verified";
      const rec = t.reconciliation_status ?? "unreconciled";
      if (reconFilter === "pending" && ver !== "pending_verification" && t.status !== "pending") {
        return false;
      }
      if (reconFilter === "unreconciled" && rec !== "unreconciled") return false;
      if (reconFilter === "discrepancy" && rec !== "discrepancy" && rec !== "flagged") return false;
      if (reconFilter === "verified" && ver !== "verified") return false;
      if (!q) return true;
      const stu = studentNameMap.get(t.student_id);
      return (
        t.receipt_no.toLowerCase().includes(q) ||
        t.head_name.toLowerCase().includes(q) ||
        (t.reference_no ?? "").toLowerCase().includes(q) ||
        (stu?.name.toLowerCase().includes(q) ?? false) ||
        (stu?.adm.toLowerCase().includes(q) ?? false)
      );
    });
  })();

  const filteredAccounts = useMemo(() => {
    const q = accSearch.trim().toLowerCase();
    return accounts.filter((a) => {
      if (accStatusFilter === "with_balance" && a.balanceInr <= 0) return false;
      if (
        accStatusFilter !== "all" &&
        accStatusFilter !== "with_balance" &&
        a.accountStatus !== accStatusFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        a.student.full_name.toLowerCase().includes(q) ||
        a.student.admission_no.toLowerCase().includes(q) ||
        a.classLabel.toLowerCase().includes(q)
      );
    });
  }, [accounts, accStatusFilter, accSearch]);

  const filteredReceipts = useMemo(() => {
    const q = receiptSearch.trim().toLowerCase();
    if (!q) return receipts;
    return receipts.filter(
      (r) =>
        r.receipt_no.toLowerCase().includes(q) ||
        r.student_name.toLowerCase().includes(q) ||
        r.admission_no.toLowerCase().includes(q) ||
        (r.reference_no ?? "").toLowerCase().includes(q),
    );
  }, [receipts, receiptSearch]);

  const reportPageSize = 15;
  const totalReportRows = reportResult?.rows.length ?? 0;
  const totalReportPages = Math.max(1, Math.ceil(totalReportRows / reportPageSize));
  const safeReportPage = Math.min(reportPage, totalReportPages);
  const reportStartIdx = (safeReportPage - 1) * reportPageSize;

  return (
    <div className="space-y-6">
      {accessibleBranches.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-medium text-[color:var(--ink-soft)]">
            Unified Student Ledger, Collections, Reconciliation, Overdue Follow-ups &amp; Finance
            Reports
          </div>
          <Select
            aria-label="Filter fee collection by branch"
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

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Assigned Fees"
          value={formatCurrencyInr(dash?.totalAssignedInr ?? 0)}
          hint={`${dash?.assignedAccountsCount ?? 0} active accounts`}
        />
        <StatCard
          label="Approved Concessions"
          value={formatCurrencyInr(dash?.approvedConcessionsInr ?? 0)}
          hint={`${formatCurrencyInr(dash?.pendingConcessionsInr ?? 0)} pending approval`}
        />
        <StatCard
          label="Net Verified Collected"
          value={formatCurrencyInr(dash?.totalVerifiedRevenueInr ?? 0)}
          hint={`Fees ${formatCurrencyInr(dash?.verifiedFeeCollectedInr ?? 0)} + Café ${formatCurrencyInr(dash?.verifiedCafeteriaCollectedInr ?? 0)}`}
          tone="signal"
        />
        <StatCard
          label="Remaining Balance"
          value={formatCurrencyInr(dash?.outstandingBalanceInr ?? 0)}
          hint={`Overdue ${formatCurrencyInr(dash?.overdueBalanceInr ?? 0)} (${dash?.overdueAccountsCount ?? 0} accts)`}
          tone={(dash?.overdueBalanceInr ?? 0) > 0 ? "ember" : "muted"}
        />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {(
          [
            { key: "dashboard", label: "Finance Dashboard", icon: BarChart3 },
            { key: "collect", label: "Collect Payment", icon: IndianRupee },
            { key: "reconcile", label: "Verification & Reconciliation", icon: Scale },
            { key: "accounts", label: "Student Ledger & Waivers", icon: BookOpenCheck },
            { key: "overdue", label: "Overdue & Follow-ups", icon: BellRing },
            { key: "receipts", label: "Receipts", icon: Receipt },
            { key: "reports", label: "12 Finance Reports", icon: FileSpreadsheet },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[10px] border px-3 py-2 text-xs font-semibold transition",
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

      {/* ---------------- TAB 1: DASHBOARD ---------------- */}
      {tab === "dashboard" && dash && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Field label="Academic Year">
              <Select value={ayFilter} onChange={(e) => setAyFilter(e.target.value)}>
                <option value="all">All Years</option>
                {cfg.academic_years.map((ay) => (
                  <option key={ay} value={ay}>
                    {ay}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fee Category">
              <Select value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                <option value="all">All Categories</option>
                {cfg.categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
                <option value="Cafeteria Meal Booklets">Cafeteria Meal Booklets</option>
              </Select>
            </Field>
            <Field label="Payment Mode">
              <Select value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
                <option value="all">All Modes</option>
                {cfg.payment_methods.map((m) => (
                  <option key={m.id} value={m.code}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Date From">
              <TextInput
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </Field>
            <Field label="Date To">
              <TextInput type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard
              label="Pending Verification"
              value={formatCurrencyInr(dash.pendingVerificationInr + dash.cafeteriaAwaitingInr)}
              hint={`${dash.pendingVerificationCount} fee + ${dash.cafeteriaAwaitingCount} café`}
              tone="ember"
            />
            <StatCard
              label="Refunds & Reversals"
              value={formatCurrencyInr(dash.refundedInr + dash.reversedInr)}
              hint={`Refunded ${formatCurrencyInr(dash.refundedInr)} · Reversed ${formatCurrencyInr(dash.reversedInr)}`}
            />
            <StatCard
              label="Collection Efficiency"
              value={dash.collectionRatePct !== null ? `${dash.collectionRatePct}%` : "N/A"}
              hint={`Net Collectible ${formatCurrencyInr(dash.netCollectibleInr)}`}
            />
            <StatCard
              label="Reconciliation Alerts"
              value={dash.unreconciledCount + dash.discrepancyCount + dash.duplicateReferenceCount}
              hint={`${dash.unreconciledCount} unreconciled · ${dash.discrepancyCount} flagged · ${dash.duplicateReferenceCount} dup refs`}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Monthly Verified Collections Trend (₹)"
              description="Verified student fee receipts stacked with verified cafeteria meal booklet revenue."
            >
              {dash.monthlyTrend.length === 0 ? (
                <EmptyState title="No verified collections in this filter range" />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={dash.monthlyTrend}
                      margin={{ top: 8, right: 8, left: -4, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: "var(--ink-soft)" }} />
                      <YAxis tick={{ fontSize: 11, fill: "var(--ink-soft)" }} />
                      <Tooltip />
                      <Bar
                        dataKey="feeInr"
                        name="Verified Fees (₹)"
                        stackId="a"
                        fill="var(--signal)"
                      />
                      <Bar
                        dataKey="cafeteriaInr"
                        name="Verified Cafeteria (₹)"
                        stackId="a"
                        fill="var(--emerald)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Category-wise Assigned vs Collected (₹)"
              description="Live breakdown across configured fee categories and cafeteria booklets."
            >
              {dash.byCategory.length === 0 ? (
                <EmptyState title="No category ledger records in scope" />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={dash.byCategory}
                      margin={{ top: 8, right: 8, left: -4, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="category" tick={{ fontSize: 10, fill: "var(--ink-soft)" }} />
                      <YAxis tick={{ fontSize: 11, fill: "var(--ink-soft)" }} />
                      <Tooltip />
                      <Bar
                        dataKey="assignedInr"
                        name="Assigned (₹)"
                        fill="var(--line)"
                        radius={[4, 4, 0, 0]}
                      />
                      <Bar
                        dataKey="collectedInr"
                        name="Collected (₹)"
                        fill="var(--signal)"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard title="Payment Mode Breakdown" bodyClassName="p-0 sm:p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Payment Mode</Th>
                      <Th className="text-right">Verified Count</Th>
                      <Th className="text-right">Verified Amount</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {dash.byMode.map((m) => (
                      <tr key={m.mode}>
                        <Td className="text-xs font-semibold">{m.mode}</Td>
                        <Td className="mono text-right text-xs">{m.count}</Td>
                        <Td className="mono text-right text-xs font-semibold">
                          {formatCurrencyInr(m.amountInr)}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            <SectionCard title="Top Class-wise Outstanding Balances" bodyClassName="p-0 sm:p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Class</Th>
                      <Th className="text-right">Accounts w/ Dues</Th>
                      <Th className="text-right">Outstanding</Th>
                      <Th className="text-right">Overdue</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {dash.byClassOutstanding.length === 0 ? (
                      <tr>
                        <Td
                          colSpan={4}
                          className="py-6 text-center text-xs text-[color:var(--ink-soft)]"
                        >
                          No outstanding class balances in this scope.
                        </Td>
                      </tr>
                    ) : (
                      dash.byClassOutstanding.slice(0, 8).map((c) => (
                        <tr key={c.classId}>
                          <Td className="text-xs font-semibold">{c.classLabel}</Td>
                          <Td className="mono text-right text-xs">{c.studentCount}</Td>
                          <Td className="mono text-right text-xs font-semibold">
                            {formatCurrencyInr(c.outstandingInr)}
                          </Td>
                          <Td className="mono text-right text-xs text-[color:var(--ember)]">
                            {formatCurrencyInr(c.overdueInr)}
                          </Td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* ---------------- TAB 2: COLLECT PAYMENT ---------------- */}
      {tab === "collect" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <SectionCard title="1. Select Student Account">
              <div className="relative mb-3">
                <Search className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
                <TextInput
                  value={collectStudentSearch}
                  onChange={(e) => setCollectStudentSearch(e.target.value)}
                  placeholder="Search student name or admission #..."
                  className="pl-8 text-xs"
                />
              </div>
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {accounts
                  .filter((a) => {
                    const q = collectStudentSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      a.student.full_name.toLowerCase().includes(q) ||
                      a.student.admission_no.toLowerCase().includes(q)
                    );
                  })
                  .map((a) => (
                    <button
                      key={a.student.id}
                      type="button"
                      onClick={() => {
                        setCollectStudentId(a.student.id);
                        setCollectObId("custom");
                        setCollectInstId("");
                      }}
                      className={cn(
                        "flex w-full items-center justify-between rounded-[12px] border px-3 py-2.5 text-left text-xs transition",
                        resolvedCollectStudentId === a.student.id
                          ? "border-signal bg-signal/10"
                          : "border-line bg-paper-2/40 hover:bg-paper-2",
                      )}
                    >
                      <div>
                        <div className="font-semibold">{a.student.full_name}</div>
                        <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                          {a.student.admission_no} · Class {a.classLabel}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="mono font-semibold text-[color:var(--ember)]">
                          Due {formatCurrencyInr(a.balanceInr)}
                        </div>
                        <div className="text-[10px] text-[color:var(--ink-soft)]">
                          {a.accountStatus.replace(/_/g, " ")}
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            </SectionCard>

            {selectedCollectAcc && (
              <SectionCard title="Account Snapshot">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-[color:var(--ink-soft)]">Assigned Fees</div>
                    <div className="mono font-semibold">
                      {formatCurrencyInr(selectedCollectAcc.totalAssignedInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[color:var(--ink-soft)]">Approved Waivers</div>
                    <div className="mono font-semibold">
                      {formatCurrencyInr(selectedCollectAcc.approvedConcessionsInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[color:var(--ink-soft)]">Verified Paid</div>
                    <div className="mono font-semibold text-[color:var(--emerald)]">
                      {formatCurrencyInr(selectedCollectAcc.verifiedPaidInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[color:var(--ink-soft)]">Remaining Balance</div>
                    <div className="mono font-bold text-[color:var(--ember)]">
                      {formatCurrencyInr(selectedCollectAcc.balanceInr)}
                    </div>
                  </div>
                </div>
              </SectionCard>
            )}
          </div>

          <div className="lg:col-span-7">
            <SectionCard
              title="2. Record Payment & Issue Deterministic Receipt"
              description="Supports full or partial payments against assigned installments, overpayment guards, duplicate reference prevention, and configurable verification workflow."
              actions={
                <PrimaryButton
                  type="button"
                  loading={collectMut.isPending}
                  onClick={() => collectMut.mutate()}
                >
                  <Receipt className="h-4 w-4" /> Record Payment &amp; Issue Receipt
                </PrimaryButton>
              }
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Target Fee Obligation" className="sm:col-span-2">
                  <Select
                    value={collectObId}
                    onChange={(e) => handleSelectCollectObligation(e.target.value)}
                  >
                    <option value="custom">Ad-hoc / Custom Fee Charge</option>
                    {(selectedCollectAcc?.obligations ?? []).map((ob) => {
                      const rem = ob.installments.reduce(
                        (s, i) =>
                          s +
                          Math.max(
                            0,
                            i.amount_inr - i.paid_inr - i.concession_inr + i.adjusted_inr,
                          ),
                        0,
                      );
                      return (
                        <option key={ob.id} value={ob.id}>
                          {ob.title} ({ob.category_name}) — Remaining {formatCurrencyInr(rem)}
                        </option>
                      );
                    })}
                  </Select>
                </Field>

                {collectObId !== "custom" && (
                  <Field label="Installment" className="sm:col-span-2">
                    <Select
                      value={collectInstId}
                      onChange={(e) => handleSelectCollectInstallment(e.target.value)}
                    >
                      {(
                        selectedCollectAcc?.obligations.find((o) => o.id === collectObId)
                          ?.installments ?? []
                      ).map((inst) => {
                        const rem = Math.max(
                          0,
                          inst.amount_inr - inst.paid_inr - inst.concession_inr + inst.adjusted_inr,
                        );
                        return (
                          <option key={inst.id} value={inst.id}>
                            {inst.label} (Due {inst.due_date}) — Rem {formatCurrencyInr(rem)}
                          </option>
                        );
                      })}
                    </Select>
                  </Field>
                )}

                <Field label="Particulars / Fee Head *">
                  <TextInput
                    value={collectHeadName}
                    onChange={(e) => setCollectHeadName(e.target.value)}
                  />
                </Field>

                <Field label="Fee Category">
                  <Select
                    value={collectCategoryName}
                    onChange={(e) => setCollectCategoryName(e.target.value)}
                  >
                    {cfg.categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Amount Paid (INR) *">
                  <TextInput
                    type="number"
                    value={collectAmount}
                    onChange={(e) => setCollectAmount(e.target.value)}
                  />
                </Field>

                <Field label="Payment Mode">
                  <Select
                    value={collectMode}
                    onChange={(e) => setCollectMode(e.target.value as FeePaymentMode)}
                  >
                    {activePaymentMethods.map((m) => (
                      <option key={m.id} value={m.code}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field label="Transaction / Cheque / Reference #">
                  <TextInput
                    value={collectRefNo}
                    onChange={(e) => setCollectRefNo(e.target.value)}
                    placeholder="UTR / Cheque / Auth Code"
                  />
                </Field>

                <Field label="Payment Date">
                  <TextInput
                    type="date"
                    value={collectPaidOn}
                    onChange={(e) => setCollectPaidOn(e.target.value)}
                  />
                </Field>

                <Field label="Internal Remarks" className="sm:col-span-2">
                  <TextInput
                    value={collectNotes}
                    onChange={(e) => setCollectNotes(e.target.value)}
                    placeholder="Optional receipt remarks"
                  />
                </Field>
              </div>

              <label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={collectImmediateVerify}
                  onChange={(e) => setCollectImmediateVerify(e.target.checked)}
                />
                Mark immediately as Accounts Verified (uncheck to queue in Pending Verification)
              </label>
            </SectionCard>
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: VERIFICATION & RECONCILIATION ---------------- */}
      {tab === "reconcile" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 px-4 py-3 text-xs">
            <div>
              <strong>Manual Reconciliation Policy:</strong> Bank statement sync is not automated.
              Accounts staff manually match external references (`UTR`, `Cheque #`, `NEFT Ref`) and
              mark items <em>Matched</em>, <em>Discrepancy</em>, or <em>Flagged</em>. Cafeteria meal
              booklet UPI submissions ({dash?.cafeteriaAwaitingCount ?? 0} awaiting ·{" "}
              {formatCurrencyInr(dash?.cafeteriaAwaitingInr ?? 0)}) are verified in{" "}
              <Link
                to="/staff-portal/cafeteria-booklets"
                className="font-semibold text-[color:var(--signal)] underline"
              >
                Cafeteria Management
              </Link>
              .
            </div>
          </div>

          {duplicateRefsMap.size > 0 && (
            <div className="flex items-start gap-2 rounded-[14px] border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong>Duplicate Payment Reference Alert:</strong>{" "}
                {[...duplicateRefsMap.entries()]
                  .map(([ref, list]) => `${ref} (${list.length} tx)`)
                  .join(", ")}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
              <TextInput
                value={reconSearch}
                onChange={(e) => setReconSearch(e.target.value)}
                placeholder="Search receipt #, reference #, student..."
                className="pl-8 text-xs"
              />
            </div>
            <Select
              aria-label="Filter reconciliation queue"
              value={reconFilter}
              onChange={(e) => setReconFilter(e.target.value)}
              className="w-52 text-xs"
            >
              <option value="all">All Transactions</option>
              <option value="pending">Pending Verification</option>
              <option value="unreconciled">Unreconciled</option>
              <option value="discrepancy">Discrepancy / Flagged</option>
              <option value="verified">Verified Only</option>
            </Select>
          </div>

          <SectionCard
            title="Payment Verification & Manual Reconciliation Queue"
            bodyClassName="p-0 sm:p-0"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Receipt &amp; Ref #</Th>
                    <Th>Student</Th>
                    <Th>Particulars</Th>
                    <Th className="text-right">Amount</Th>
                    <Th>Verification</Th>
                    <Th>Reconciliation</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReconTx.length === 0 ? (
                    <tr>
                      <Td
                        colSpan={7}
                        className="py-8 text-center text-xs text-[color:var(--ink-soft)]"
                      >
                        No transactions match the current filter.
                      </Td>
                    </tr>
                  ) : (
                    filteredReconTx.map((t) => {
                      const stu = studentNameMap.get(t.student_id);
                      const ver = t.verification_status ?? "verified";
                      const rec = t.reconciliation_status ?? "unreconciled";
                      const isReversed = t.status === "reversed" || ver === "reversed";
                      const refUpper = (t.reference_no ?? "").trim().toUpperCase();
                      const isDupRef = Boolean(refUpper && duplicateRefsMap.has(refUpper));
                      return (
                        <tr key={t.id}>
                          <Td className="text-xs">
                            <div className="mono font-semibold">{t.receipt_no}</div>
                            <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                              {t.mode} {t.reference_no ? `· ${t.reference_no}` : ""}
                            </div>
                            {isDupRef && (
                              <span className="mt-0.5 inline-block rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                                Duplicate Ref
                              </span>
                            )}
                          </Td>
                          <Td className="text-xs">
                            <div className="font-medium">{stu?.name ?? t.student_id}</div>
                            <div className="text-[color:var(--ink-soft)]">
                              {stu?.cls} · {stu?.adm}
                            </div>
                          </Td>
                          <Td className="text-xs">
                            <div>{t.head_name}</div>
                            <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                              {t.paid_on ?? "Pending"}
                            </div>
                          </Td>
                          <Td className="mono text-right text-xs font-semibold">
                            {formatCurrencyInr(t.amount_inr)}
                          </Td>
                          <Td>
                            <StatusPill
                              status={
                                isReversed || ver === "rejected"
                                  ? "declined"
                                  : ver === "pending_verification"
                                    ? "pending"
                                    : "approved"
                              }
                            >
                              {isReversed ? "reversed" : ver.replace(/_/g, " ")}
                            </StatusPill>
                          </Td>
                          <Td className="text-xs">
                            <StatusPill
                              status={
                                rec === "matched"
                                  ? "approved"
                                  : rec === "discrepancy" || rec === "flagged"
                                    ? "declined"
                                    : "pending"
                              }
                            >
                              {rec}
                            </StatusPill>
                            {t.reconciliation_note && (
                              <div className="mt-0.5 max-w-[160px] truncate text-[10px] text-[color:var(--ink-soft)]">
                                {t.reconciliation_note}
                              </div>
                            )}
                          </Td>
                          <Td className="text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                              {!isReversed && ver !== "verified" && (
                                <button
                                  type="button"
                                  disabled={verifyMut.isPending}
                                  onClick={() =>
                                    verifyMut.mutate({ id: t.id, decision: "verified" })
                                  }
                                  className="inline-flex items-center gap-1 rounded-[8px] border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                                </button>
                              )}
                              {!isReversed && ver !== "rejected" && (
                                <button
                                  type="button"
                                  disabled={verifyMut.isPending}
                                  onClick={() =>
                                    verifyMut.mutate({ id: t.id, decision: "rejected" })
                                  }
                                  className="inline-flex items-center gap-1 rounded-[8px] border border-destructive/40 bg-destructive/10 px-2 py-1 text-[11px] font-semibold text-destructive hover:bg-destructive/20"
                                >
                                  <XCircle className="h-3.5 w-3.5" /> Reject
                                </button>
                              )}
                              {canReconcile && (
                                <GhostButton
                                  type="button"
                                  onClick={() => {
                                    setReconModalTx(t);
                                    setReconStatus(t.reconciliation_status ?? "matched");
                                    setReconNote(t.reconciliation_note ?? "");
                                  }}
                                  className="px-2 py-1 text-[11px]"
                                >
                                  Reconcile
                                </GhostButton>
                              )}
                              <GhostButton
                                type="button"
                                onClick={() => {
                                  try {
                                    setActiveReceipt(
                                      getReceiptForTransaction(t.id, { userId: user?.id, roles }),
                                    );
                                  } catch (err) {
                                    toast.error(
                                      err instanceof Error ? err.message : "Receipt unavailable",
                                    );
                                  }
                                }}
                                className="px-2 py-1 text-[11px]"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </GhostButton>
                            </div>
                          </Td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* ---------------- TAB 4: STUDENT LEDGER, CONCESSIONS & REFUNDS ---------------- */}
      {tab === "accounts" && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-4">
            <SectionCard title="Student Accounts">
              <div className="space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
                  <TextInput
                    value={accSearch}
                    onChange={(e) => setAccSearch(e.target.value)}
                    placeholder="Search student / admission #..."
                    className="pl-8 text-xs"
                  />
                </div>
                <Select
                  value={accStatusFilter}
                  onChange={(e) => setAccStatusFilter(e.target.value)}
                  className="text-xs"
                >
                  <option value="all">All Account Statuses</option>
                  <option value="with_balance">With Remaining Balance</option>
                  <option value="overdue">Overdue Only</option>
                  <option value="settled">Settled</option>
                  <option value="pending_verification">Pending Verification</option>
                </Select>
              </div>
              <div className="mt-3 max-h-[520px] space-y-1.5 overflow-y-auto pr-1">
                {filteredAccounts.map((a) => (
                  <button
                    key={a.student.id}
                    type="button"
                    onClick={() => setSelectedAccountStudentId(a.student.id)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-[12px] border px-3 py-2.5 text-left text-xs transition",
                      activeAccountStudentId === a.student.id
                        ? "border-signal bg-signal/10"
                        : "border-line bg-paper-2/40 hover:bg-paper-2",
                    )}
                  >
                    <div>
                      <div className="font-semibold">{a.student.full_name}</div>
                      <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                        {a.student.admission_no} · {a.classLabel}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="mono font-semibold">{formatCurrencyInr(a.balanceInr)}</div>
                      <div className="text-[10px] text-[color:var(--ink-soft)]">
                        {a.accountStatus.replace(/_/g, " ")}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </SectionCard>
          </div>

          <div className="space-y-5 lg:col-span-8">
            {!detailAcc ? (
              <EmptyState title="Select a student account to view financial ledger" />
            ) : (
              <>
                <SectionCard
                  title={`${detailAcc.student.full_name} · Financial Ledger`}
                  description={`${detailAcc.student.admission_no} · Class ${detailAcc.classLabel} · ${detailAcc.branchName}`}
                  actions={
                    <div className="flex flex-wrap gap-2">
                      <GhostButton
                        type="button"
                        onClick={() => setShowConcessionModal(true)}
                        className="text-xs"
                      >
                        <Award className="h-3.5 w-3.5" /> Request Concession
                      </GhostButton>
                      <GhostButton
                        type="button"
                        onClick={() => {
                          setRefTxId(detailAcc.transactions[0]?.id ?? "");
                          setShowRefundModal(true);
                        }}
                        className="text-xs"
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Refund / Adjustment
                      </GhostButton>
                    </div>
                  }
                >
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
                    <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                      <div className="text-[color:var(--ink-soft)]">Assigned</div>
                      <div className="mono mt-0.5 text-sm font-bold">
                        {formatCurrencyInr(detailAcc.totalAssignedInr)}
                      </div>
                    </div>
                    <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                      <div className="text-[color:var(--ink-soft)]">Concessions</div>
                      <div className="mono mt-0.5 text-sm font-bold">
                        {formatCurrencyInr(detailAcc.approvedConcessionsInr)}
                      </div>
                    </div>
                    <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                      <div className="text-[color:var(--ink-soft)]">Verified Paid</div>
                      <div className="mono mt-0.5 text-sm font-bold text-[color:var(--emerald)]">
                        {formatCurrencyInr(detailAcc.verifiedPaidInr)}
                      </div>
                    </div>
                    <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                      <div className="text-[color:var(--ink-soft)]">Refunded</div>
                      <div className="mono mt-0.5 text-sm font-bold">
                        {formatCurrencyInr(detailAcc.refundedInr)}
                      </div>
                    </div>
                    <div className="rounded-[12px] border border-line bg-paper-2/40 p-3">
                      <div className="text-[color:var(--ink-soft)]">Balance</div>
                      <div className="mono mt-0.5 text-sm font-bold text-[color:var(--ember)]">
                        {formatCurrencyInr(detailAcc.balanceInr)}
                      </div>
                    </div>
                  </div>
                </SectionCard>

                {/* Concessions & Refunds Approvals for this student */}
                {(detailAcc.concessions.length > 0 || detailAcc.refundsAdjustments.length > 0) && (
                  <div className="grid gap-4 md:grid-cols-2">
                    {detailAcc.concessions.length > 0 && (
                      <SectionCard title="Concessions & Scholarships">
                        <div className="space-y-2 text-xs">
                          {detailAcc.concessions.map((c: FeeConcessionRecord) => (
                            <div
                              key={c.id}
                              className="rounded-[12px] border border-line bg-paper-2/40 p-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="font-semibold">{c.category_label}</div>
                                  <div className="text-[color:var(--ink-soft)]">{c.reason}</div>
                                </div>
                                <div className="text-right">
                                  <div className="mono font-bold">
                                    {formatCurrencyInr(c.computed_amount_inr)}
                                  </div>
                                  <StatusPill
                                    status={
                                      c.status === "approved"
                                        ? "approved"
                                        : c.status === "pending"
                                          ? "pending"
                                          : "declined"
                                    }
                                  >
                                    {c.status}
                                  </StatusPill>
                                </div>
                              </div>
                              {canApproveConcessions && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {c.status === "pending" && (
                                    <>
                                      <GhostButton
                                        type="button"
                                        onClick={() => {
                                          reviewFeeConcession(
                                            { concessionId: c.id, decision: "approved" },
                                            { userId: user?.id, roles },
                                          );
                                          toast.success("Concession approved");
                                          void qc.invalidateQueries({ queryKey: ["finance"] });
                                        }}
                                        className="px-2 py-1 text-[11px]"
                                      >
                                        Approve
                                      </GhostButton>
                                      <GhostButton
                                        type="button"
                                        onClick={() => {
                                          reviewFeeConcession(
                                            { concessionId: c.id, decision: "rejected" },
                                            { userId: user?.id, roles },
                                          );
                                          toast.success("Concession rejected");
                                          void qc.invalidateQueries({ queryKey: ["finance"] });
                                        }}
                                        className="px-2 py-1 text-[11px] text-destructive"
                                      >
                                        Reject
                                      </GhostButton>
                                    </>
                                  )}
                                  {c.status === "approved" && (
                                    <GhostButton
                                      type="button"
                                      onClick={() => {
                                        reviewFeeConcession(
                                          { concessionId: c.id, decision: "revoked" },
                                          { userId: user?.id, roles },
                                        );
                                        toast.success("Concession revoked");
                                        void qc.invalidateQueries({ queryKey: ["finance"] });
                                      }}
                                      className="px-2 py-1 text-[11px] text-destructive"
                                    >
                                      Revoke
                                    </GhostButton>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </SectionCard>
                    )}

                    {detailAcc.refundsAdjustments.length > 0 && (
                      <SectionCard title="Refunds, Reversals & Adjustments">
                        <div className="space-y-2 text-xs">
                          {detailAcc.refundsAdjustments.map((r: FeeRefundAdjustmentRecord) => (
                            <div
                              key={r.id}
                              className="rounded-[12px] border border-line bg-paper-2/40 p-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="font-semibold capitalize">
                                    {r.record_type.replace(/_/g, " ")}
                                  </div>
                                  <div className="text-[color:var(--ink-soft)]">{r.reason}</div>
                                </div>
                                <div className="text-right">
                                  <div className="mono font-bold">
                                    {formatCurrencyInr(r.amount_inr)}
                                  </div>
                                  <StatusPill
                                    status={
                                      r.status === "approved"
                                        ? "approved"
                                        : r.status === "pending"
                                          ? "pending"
                                          : "declined"
                                    }
                                  >
                                    {r.status}
                                  </StatusPill>
                                </div>
                              </div>
                              {canApproveRefunds && r.status === "pending" && (
                                <div className="mt-2 flex gap-1.5">
                                  <GhostButton
                                    type="button"
                                    onClick={() => {
                                      reviewRefundOrAdjustment(
                                        { recordId: r.id, decision: "approved" },
                                        { userId: user?.id, roles },
                                      );
                                      toast.success("Approved and posted to ledger");
                                      void qc.invalidateQueries({ queryKey: ["finance"] });
                                    }}
                                    className="px-2 py-1 text-[11px]"
                                  >
                                    Approve
                                  </GhostButton>
                                  <GhostButton
                                    type="button"
                                    onClick={() => {
                                      reviewRefundOrAdjustment(
                                        { recordId: r.id, decision: "rejected" },
                                        { userId: user?.id, roles },
                                      );
                                      toast.success("Rejected");
                                      void qc.invalidateQueries({ queryKey: ["finance"] });
                                    }}
                                    className="px-2 py-1 text-[11px] text-destructive"
                                  >
                                    Reject
                                  </GhostButton>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </SectionCard>
                    )}
                  </div>
                )}

                <SectionCard
                  title="Immutable Chronological Ledger"
                  description="Append-only record of every assignment, verified payment, concession, refund, adjustment, and reversal."
                  bodyClassName="p-0 sm:p-0"
                >
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[700px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Date &amp; Code</Th>
                          <Th>Entry Type</Th>
                          <Th>Description &amp; Ref</Th>
                          <Th className="text-right">Debit (+)</Th>
                          <Th className="text-right">Credit (-)</Th>
                          <Th className="text-right">Running Bal</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailAcc.ledgerEntries.length === 0 ? (
                          <tr>
                            <Td
                              colSpan={6}
                              className="py-6 text-center text-xs text-[color:var(--ink-soft)]"
                            >
                              No ledger entries recorded yet.
                            </Td>
                          </tr>
                        ) : (
                          detailAcc.ledgerEntries.map((le) => (
                            <tr key={le.id}>
                              <Td className="text-xs">
                                <div className="mono">{le.occurred_at}</div>
                                <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                                  {le.tx_code}
                                </div>
                              </Td>
                              <Td className="text-xs capitalize">
                                <div>{le.entry_type.replace(/_/g, " ")}</div>
                                <div className="text-[10px] text-[color:var(--ink-soft)]">
                                  {le.verification_status.replace(/_/g, " ")}
                                </div>
                              </Td>
                              <Td className="text-xs">
                                <div className="font-medium">{le.reason}</div>
                                <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                                  {le.receipt_no ? `${le.receipt_no} · ` : ""}
                                  {le.reference_no ?? le.recorded_by}
                                </div>
                              </Td>
                              <Td className="mono text-right text-xs">
                                {le.direction === "debit" ? formatCurrencyInr(le.amount_inr) : "—"}
                              </Td>
                              <Td className="mono text-right text-xs text-[color:var(--emerald)]">
                                {le.direction === "credit" ? formatCurrencyInr(le.amount_inr) : "—"}
                              </Td>
                              <Td className="mono text-right text-xs font-semibold">
                                {formatCurrencyInr(le.runningBalanceInr)}
                              </Td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </SectionCard>
              </>
            )}
          </div>
        </div>
      )}

      {/* ---------------- TAB 5: OVERDUE & FOLLOW-UPS ---------------- */}
      {tab === "overdue" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
              <TextInput
                value={overdueSearch}
                onChange={(e) => setOverdueSearch(e.target.value)}
                placeholder="Search student or admission #..."
                className="pl-8 text-xs"
              />
            </div>
            <Select
              value={overdueClassId}
              onChange={(e) => setOverdueClassId(e.target.value)}
              className="w-44 text-xs"
            >
              <option value="all">All Classes</option>
              {scopedClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  Class {c.label}
                </option>
              ))}
            </Select>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={overdueOnlyPastDue}
                onChange={(e) => setOverdueOnlyPastDue(e.target.checked)}
              />
              Past-Due Overdue Only
            </label>
          </div>

          <SectionCard
            title="Student Balance & Overdue Follow-up Tracker"
            description="Track remaining balances, overdue days, and log reminders or follow-ups."
            bodyClassName="p-0 sm:p-0"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Student &amp; Class</Th>
                    <Th className="text-right">Total Balance</Th>
                    <Th className="text-right">Overdue Due</Th>
                    <Th>Next Due / Days Overdue</Th>
                    <Th>Last Follow-up</Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {overdueAccounts.length === 0 ? (
                    <tr>
                      <Td
                        colSpan={6}
                        className="py-8 text-center text-xs text-[color:var(--ink-soft)]"
                      >
                        No accounts with pending or overdue fee balances in this filter.
                      </Td>
                    </tr>
                  ) : (
                    overdueAccounts.map((acc) => (
                      <tr key={acc.student.id}>
                        <Td className="text-xs">
                          <div className="font-semibold">{acc.student.full_name}</div>
                          <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                            {acc.student.admission_no} · Class {acc.classLabel}
                          </div>
                        </Td>
                        <Td className="mono text-right text-xs font-semibold">
                          {formatCurrencyInr(acc.balanceInr)}
                        </Td>
                        <Td className="mono text-right text-xs font-semibold text-[color:var(--ember)]">
                          {formatCurrencyInr(acc.overdueAmountInr)}
                        </Td>
                        <Td className="text-xs">
                          <div className="mono">{acc.nextDueDate ?? "—"}</div>
                          {acc.maxDaysOverdue > 0 && (
                            <div className="text-[10px] font-semibold text-destructive">
                              {acc.maxDaysOverdue} day(s) overdue
                            </div>
                          )}
                        </Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {acc.lastFollowup ? (
                            <>
                              <div className="font-medium text-foreground">
                                {acc.lastFollowup.communication_status.replace(/_/g, " ")}
                              </div>
                              <div>
                                {acc.lastFollowup.channel} ·{" "}
                                {acc.lastFollowup.created_at.slice(0, 10)}
                              </div>
                            </>
                          ) : (
                            "No follow-ups logged"
                          )}
                        </Td>
                        <Td className="text-right">
                          <PrimaryButton
                            type="button"
                            onClick={() => openFollowupModal(acc)}
                            className="px-3 py-1.5 text-xs"
                          >
                            <Send className="h-3.5 w-3.5" /> Follow-up / Remind
                          </PrimaryButton>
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

      {/* ---------------- TAB 6: RECEIPTS ---------------- */}
      {tab === "receipts" && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute top-3 left-3 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
            <TextInput
              value={receiptSearch}
              onChange={(e) => setReceiptSearch(e.target.value)}
              placeholder="Search receipt #, student, admission #, ref #..."
              className="pl-8 text-xs"
            />
          </div>

          <SectionCard
            title="Deterministic Official Fee Receipts"
            description="Every payment corresponds 1-to-1 to an immutable receipt number. Reopening or printing never generates new receipt IDs."
            bodyClassName="p-0 sm:p-0"
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Receipt #</Th>
                    <Th>Student</Th>
                    <Th>Mode &amp; Date</Th>
                    <Th className="text-right">Amount</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Prints</Th>
                    <Th className="text-right">Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReceipts.length === 0 ? (
                    <tr>
                      <Td
                        colSpan={7}
                        className="py-8 text-center text-xs text-[color:var(--ink-soft)]"
                      >
                        No receipts found.
                      </Td>
                    </tr>
                  ) : (
                    filteredReceipts.map((r) => (
                      <tr key={r.id}>
                        <Td className="mono text-xs font-semibold">{r.receipt_no}</Td>
                        <Td className="text-xs">
                          <div className="font-medium">{r.student_name}</div>
                          <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                            {r.admission_no} · {r.class_label}
                          </div>
                        </Td>
                        <Td className="text-xs">
                          <div>{r.payment_mode}</div>
                          <div className="mono text-[10px] text-[color:var(--ink-soft)]">
                            {r.payment_date}
                            {r.reference_no ? ` · ${r.reference_no}` : ""}
                          </div>
                        </Td>
                        <Td className="mono text-right text-xs font-semibold">
                          {formatCurrencyInr(r.amount_inr)}
                        </Td>
                        <Td>
                          <StatusPill
                            status={
                              r.status === "voided"
                                ? "declined"
                                : r.verification_status === "verified"
                                  ? "approved"
                                  : "pending"
                            }
                          >
                            {r.status === "voided"
                              ? "Voided"
                              : r.verification_status.replace(/_/g, " ")}
                          </StatusPill>
                        </Td>
                        <Td className="mono text-right text-xs">{r.print_count ?? 0}</Td>
                        <Td className="text-right">
                          <GhostButton
                            type="button"
                            onClick={() => setActiveReceipt(r)}
                            className="px-2.5 py-1 text-xs"
                          >
                            <Printer className="h-3.5 w-3.5" /> View / Print
                          </GhostButton>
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

      {/* ---------------- TAB 7: 12 FINANCE REPORTS ---------------- */}
      {tab === "reports" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Field label="Select Finance Report" className="sm:col-span-2">
              <Select
                value={selectedReportId}
                onChange={(e) => {
                  setSelectedReportId(e.target.value as FinanceReportId);
                  setReportPage(1);
                }}
              >
                {FINANCE_REPORT_CATALOG.map((rep) => (
                  <option key={rep.id} value={rep.id}>
                    {rep.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Academic Year">
              <Select
                value={ayFilter}
                onChange={(e) => {
                  setAyFilter(e.target.value);
                  setReportPage(1);
                }}
              >
                <option value="all">All Years</option>
                {cfg.academic_years.map((ay) => (
                  <option key={ay} value={ay}>
                    {ay}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Search Report Rows">
              <TextInput
                value={reportSearch}
                onChange={(e) => {
                  setReportSearch(e.target.value);
                  setReportPage(1);
                }}
                placeholder="Filter rows..."
              />
            </Field>
          </div>

          {reportResult && (
            <SectionCard
              title={reportResult.title}
              description={reportResult.disclaimer}
              actions={
                <div className="flex gap-2">
                  <GhostButton type="button" onClick={() => window.print()} className="text-xs">
                    <Printer className="h-3.5 w-3.5" /> Print
                  </GhostButton>
                  <PrimaryButton
                    type="button"
                    onClick={() => {
                      downloadCsvFile(
                        `${reportResult.id}-${new Date().toISOString().slice(0, 10)}.csv`,
                        buildFinanceReportCsv(reportResult),
                      );
                      toast.success("Finance report CSV exported");
                    }}
                    className="text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </PrimaryButton>
                </div>
              }
            >
              <div className="mb-4 flex flex-wrap gap-3">
                {reportResult.summaryTotals.map((tot) => (
                  <div
                    key={tot.label}
                    className="rounded-[12px] border border-line bg-paper-2/50 px-3.5 py-2 text-xs"
                  >
                    <span className="text-[color:var(--ink-soft)]">{tot.label}: </span>
                    <strong className="mono">{tot.value}</strong>
                  </div>
                ))}
              </div>

              <div className="overflow-x-auto rounded-[14px] border border-line">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      {reportResult.columns.map((col) => (
                        <Th key={col}>{col}</Th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reportResult.rows.length === 0 ? (
                      <tr>
                        <Td
                          colSpan={reportResult.columns.length}
                          className="py-8 text-center text-xs text-[color:var(--ink-soft)]"
                        >
                          No rows match this report scope.
                        </Td>
                      </tr>
                    ) : (
                      reportResult.rows
                        .slice(reportStartIdx, reportStartIdx + reportPageSize)
                        .map((row, idx) => (
                          <tr key={idx}>
                            {row.map((cell, ci) => (
                              <Td key={ci} className="text-xs">
                                {typeof cell === "number" &&
                                reportResult.columns[ci]?.includes("INR")
                                  ? formatCurrencyInr(cell)
                                  : String(cell)}
                              </Td>
                            ))}
                          </tr>
                        ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs text-[color:var(--ink-soft)]">
                <span>
                  Showing {totalReportRows === 0 ? 0 : reportStartIdx + 1}–
                  {Math.min(reportStartIdx + reportPageSize, totalReportRows)} of {totalReportRows}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeReportPage <= 1}
                    onClick={() => setReportPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-line px-2.5 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Prev
                  </button>
                  <span className="mono px-2">
                    {safeReportPage} / {totalReportPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeReportPage >= totalReportPages}
                    onClick={() => setReportPage((p) => Math.min(totalReportPages, p + 1))}
                    className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-line px-2.5 disabled:opacity-40"
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </SectionCard>
          )}
        </div>
      )}

      {/* ---------------- MODALS ---------------- */}
      <ReceiptPreviewModal
        receipt={activeReceipt}
        onClose={() => setActiveReceipt(null)}
        canVoid={canApproveRefunds}
        actorUserId={user?.id}
        actorRoles={roles}
        onUpdated={() => {
          void qc.invalidateQueries({ queryKey: ["finance"] });
          void qc.invalidateQueries({ queryKey: ["ceo"] });
        }}
      />

      {reconModalTx && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Manual Reconciliation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReconModalTx(null);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4"
        >
          <div className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <div>
                <h3 className="text-base font-semibold">Reconcile · {reconModalTx.receipt_no}</h3>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  {reconModalTx.mode} · {formatCurrencyInr(reconModalTx.amount_inr)}
                </p>
              </div>
              <button type="button" onClick={() => setReconModalTx(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <Field label="Manual Reconciliation Status">
                <Select
                  value={reconStatus}
                  onChange={(e) => setReconStatus(e.target.value as FinanceReconciliationStatus)}
                >
                  <option value="matched">Matched (Statement Confirmed)</option>
                  <option value="unreconciled">Unreconciled</option>
                  <option value="discrepancy">Discrepancy</option>
                  <option value="flagged">Flagged for Review</option>
                </Select>
              </Field>
              <Field label="Reconciliation Audit Note">
                <TextInput
                  value={reconNote}
                  onChange={(e) => setReconNote(e.target.value)}
                  placeholder="Bank settlement batch / UTR / discrepancy note"
                />
              </Field>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setReconModalTx(null)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={reconMut.isPending}
                onClick={() => reconMut.mutate()}
              >
                Save Reconciliation
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {showConcessionModal && detailAcc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Request Fee Concession"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConcessionModal(false);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4"
        >
          <div className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-base font-semibold">
                Concession · {detailAcc.student.full_name}
              </h3>
              <button type="button" onClick={() => setShowConcessionModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <Field label="Concession / Scholarship Type">
                <Select value={concCatId} onChange={(e) => setConcCatId(e.target.value)}>
                  {cfg.concession_categories.map((cc) => (
                    <option key={cc.id} value={cc.id}>
                      {cc.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Target Fee Obligation">
                <Select value={concObId} onChange={(e) => setConcObId(e.target.value)}>
                  {detailAcc.obligations.map((ob) => (
                    <option key={ob.id} value={ob.id}>
                      {ob.title} ({formatCurrencyInr(ob.total_amount_inr)})
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Type">
                  <Select
                    value={concValueType}
                    onChange={(e) => setConcValueType(e.target.value as "percentage" | "fixed")}
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed INR</option>
                  </Select>
                </Field>
                <Field label="Value *">
                  <TextInput
                    type="number"
                    value={concRawVal}
                    onChange={(e) => setConcRawVal(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Audit Reason *">
                <TextInput
                  value={concReason}
                  onChange={(e) => setConcReason(e.target.value)}
                  placeholder="Supporting rationale / sibling proof / merit reference"
                />
              </Field>
              {canApproveConcessions && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={concApproveNow}
                    onChange={(e) => setConcApproveNow(e.target.checked)}
                  />
                  Approve &amp; apply to balance immediately
                </label>
              )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setShowConcessionModal(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={concessionMut.isPending}
                onClick={() => concessionMut.mutate()}
              >
                Submit Concession
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {showRefundModal && detailAcc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Refund, Reversal or Adjustment"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowRefundModal(false);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4"
        >
          <div className="w-full max-w-md rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-base font-semibold">
                Refund / Adjustment · {detailAcc.student.full_name}
              </h3>
              <button type="button" onClick={() => setShowRefundModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <Field label="Action Type">
                <Select
                  value={refType}
                  onChange={(e) =>
                    setRefType(e.target.value as FeeRefundAdjustmentRecord["record_type"])
                  }
                >
                  <option value="refund">Fee Refund</option>
                  <option value="reversal">Payment Reversal</option>
                  <option value="duplicate_correction">Duplicate Payment Correction</option>
                  <option value="fee_adjustment">Fee Charge Adjustment</option>
                </Select>
              </Field>
              {refType === "fee_adjustment" ? (
                <>
                  <Field label="Obligation">
                    <Select value={refObId} onChange={(e) => setRefObId(e.target.value)}>
                      {detailAcc.obligations.map((ob) => (
                        <option key={ob.id} value={ob.id}>
                          {ob.title}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Adjustment Direction">
                    <Select
                      value={refDirection}
                      onChange={(e) => setRefDirection(e.target.value as "increase" | "decrease")}
                    >
                      <option value="decrease">Decrease Payable Fee</option>
                      <option value="increase">Increase Payable Fee</option>
                    </Select>
                  </Field>
                </>
              ) : (
                <Field label="Related Receipt">
                  <Select
                    value={refTxId}
                    onChange={(e) => {
                      setRefTxId(e.target.value);
                      const tx = detailAcc.transactions.find((t) => t.id === e.target.value);
                      if (tx) setRefAmount(String(tx.amount_inr));
                    }}
                  >
                    <option value="">Select receipt (optional for general refund)</option>
                    {detailAcc.transactions
                      .filter((t) => t.status !== "reversed")
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.receipt_no} · {t.head_name} ({formatCurrencyInr(t.amount_inr)})
                        </option>
                      ))}
                  </Select>
                </Field>
              )}
              <Field label="Amount (INR) *">
                <TextInput
                  type="number"
                  value={refAmount}
                  onChange={(e) => setRefAmount(e.target.value)}
                />
              </Field>
              <Field label="Mandatory Audit Reason *">
                <TextInput
                  value={refReason}
                  onChange={(e) => setRefReason(e.target.value)}
                  placeholder="Reason for refund, reversal, or adjustment..."
                />
              </Field>
              {canApproveRefunds && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={refApproveNow}
                    onChange={(e) => setRefApproveNow(e.target.checked)}
                  />
                  Approve immediately &amp; update ledger
                </label>
              )}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setShowRefundModal(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={refundMut.isPending}
                onClick={() => refundMut.mutate()}
              >
                Submit Request
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {followupTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fee Reminder & Follow-up"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFollowupTarget(null);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-4"
        >
          <div className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <div>
                <h3 className="text-base font-semibold">
                  Follow-up · {followupTarget.student.full_name}
                </h3>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  Balance {formatCurrencyInr(followupTarget.balanceInr)} · Overdue{" "}
                  {formatCurrencyInr(followupTarget.overdueAmountInr)}
                </p>
              </div>
              <button type="button" onClick={() => setFollowupTarget(null)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Channel">
                  <Select
                    value={fuChannel}
                    onChange={(e) => setFuChannel(e.target.value as FeeFollowupLog["channel"])}
                  >
                    <option value="Push / In-App">Push / In-App Notification</option>
                    <option value="SMS">SMS Template (Prepare Only)</option>
                    <option value="Email">Email Template (Prepare Only)</option>
                    <option value="Phone Call">Phone Call</option>
                    <option value="In-Person">In-Person Meeting</option>
                  </Select>
                </Field>
                <Field label="Reminder Template">
                  <Select
                    value={fuTemplateId}
                    onChange={(e) => {
                      setFuTemplateId(e.target.value);
                      const tpl = cfg.reminder_templates.find((t) => t.id === e.target.value);
                      if (tpl && followupTarget) {
                        setFuChannel(tpl.channel);
                        setFuMessage(renderReminderTemplate(tpl, followupTarget).body);
                      }
                    }}
                  >
                    {cfg.reminder_templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Prepared Reminder Content">
                <textarea
                  rows={3}
                  value={fuMessage}
                  onChange={(e) => setFuMessage(e.target.value)}
                  className="w-full rounded-[12px] border border-line bg-paper px-3 py-2 text-xs text-foreground"
                />
              </Field>
              {(fuChannel === "SMS" || fuChannel === "Email") && (
                <div className="flex items-center gap-2 rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Prepared message template only — external SMS/Email delivery is not configured.
                  </span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                <Field label="Outcome">
                  <Select
                    value={fuStatus}
                    onChange={(e) =>
                      setFuStatus(e.target.value as FeeFollowupLog["communication_status"])
                    }
                  >
                    <option value="template_prepared">Template Prepared</option>
                    <option value="logged">Logged / Sent</option>
                    <option value="promised_to_pay">Promised to Pay</option>
                    <option value="escalated">Escalated</option>
                    <option value="resolved">Resolved</option>
                  </Select>
                </Field>
                <Field label="Promised Date">
                  <TextInput
                    type="date"
                    value={fuPromisedDate}
                    onChange={(e) => setFuPromisedDate(e.target.value)}
                  />
                </Field>
                <Field label="Next Follow-up">
                  <TextInput
                    type="date"
                    value={fuNextDate}
                    onChange={(e) => setFuNextDate(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Staff Follow-up Notes">
                <TextInput
                  value={fuNotes}
                  onChange={(e) => setFuNotes(e.target.value)}
                  placeholder="Parent callback notes / escalation summary"
                />
              </Field>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setFollowupTarget(null)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={followupMut.isPending}
                onClick={() => followupMut.mutate()}
              >
                <UserCheck className="h-3.5 w-3.5" /> Log Follow-up
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
