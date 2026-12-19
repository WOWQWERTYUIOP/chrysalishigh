import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  Lock,
  PackageCheck,
  Receipt,
  Search,
  Truck,
  Utensils,
  X,
  XCircle,
  ZoomIn,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import { exportRowsToCsv } from "@/lib/staff-teacher-api";
import {
  cafeteriaQk,
  confirmCafeteriaDeliveryCompleted,
  formatInr,
  formatIstDate,
  formatIstDateTime,
  getCafeteriaDashboardSummary,
  issueCafeteriaBooklets,
  listBookletIssuanceRecords,
  listStaffCafeteriaPurchases,
  markCafeteriaDeliveryDispatched,
  rejectCafeteriaPurchasePayment,
  resolveScreenshotPreviewUrl,
  subscribeCafeteriaUpdates,
  verifyCafeteriaPurchasePayment,
} from "@/lib/cafeteria-api";
import type {
  CafeteriaBookletPurchaseRequest,
  CafeteriaDeliveryPreference,
  CafeteriaIssuanceStatus,
  CafeteriaMealType,
  CafeteriaPaymentStatus,
} from "@/lib/storage/types";
import { StudentAvatar } from "@/components/portal/cafeteria-booklet-flow";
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
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

type ModuleTab = "requests" | "queues" | "distribution";
type MealTypeFilter = "all" | "breakfast_only" | "lunch_only" | "both";
type SortOrder = "newest" | "oldest" | "amount_desc" | "amount_asc";

export function CafeteriaBookletsModule() {
  const { user, profile, roles } = useAuth();
  const qc = useQueryClient();

  const canManage = hasRolePermission(roles, "manage_cafeteria_booklets");

  const [activeTab, setActiveTab] = useState<ModuleTab>("requests");

  // Branch filter (only relevant if authorized across multiple branches)
  const db = erpRepo.getDatabase();
  const authBranches = user?.id ? erpRepo.getAuthorizedBranchIds(user.id) : null;
  const visibleCampuses = useMemo(
    () => db.tables.campuses.filter((c) => authBranches === null || authBranches.includes(c.id)),
    [db.tables.campuses, authBranches],
  );
  const campusNameMap = useMemo(
    () => new Map(db.tables.campuses.map((c) => [c.id, c.name])),
    [db.tables.campuses],
  );

  const [branchFilter, setBranchFilter] = useState<string>("all");

  // Purchase Requests Register filters
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [sectionFilter, setSectionFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [mealFilter, setMealFilter] = useState<MealTypeFilter>("all");
  const [paymentFilter, setPaymentFilter] = useState<"all" | CafeteriaPaymentStatus>("all");
  const [issuanceFilter, setIssuanceFilter] = useState<"all" | CafeteriaIssuanceStatus>("all");
  const [deliveryFilter, setDeliveryFilter] = useState<"all" | CafeteriaDeliveryPreference>("all");
  const [sortBy, setSortBy] = useState<SortOrder>("newest");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);

  // Distribution Register filters
  const [distDateFilter, setDistDateFilter] = useState("");
  const [distClassFilter, setDistClassFilter] = useState("all");
  const [distSectionFilter, setDistSectionFilter] = useState("all");
  const [distBookletFilter, setDistBookletFilter] = useState<
    "all" | "breakfast" | "lunch" | "both"
  >("all");
  const [distIssuanceFilter, setDistIssuanceFilter] = useState<"all" | CafeteriaIssuanceStatus>(
    "all",
  );

  // Selected request modal / drawer state
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [breakfastIssueQty, setBreakfastIssueQty] = useState(1);
  const [lunchIssueQty, setLunchIssueQty] = useState(1);
  const [issuanceNotes, setIssuanceNotes] = useState("");
  const [internalStaffNote, setInternalStaffNote] = useState("");
  const [lightbox, setLightbox] = useState<{ title: string; src: string; caption?: string } | null>(
    null,
  );

  const effectiveBranchId = branchFilter === "all" ? null : branchFilter;

  const purchasesQ = useQuery({
    queryKey: cafeteriaQk.staffPurchases(user?.id, effectiveBranchId),
    enabled: canManage && !!user?.id,
    queryFn: () =>
      listStaffCafeteriaPurchases({
        userId: user?.id,
        roles,
        branchId: effectiveBranchId,
      }),
  });

  const issuancesQ = useQuery({
    queryKey: cafeteriaQk.issuances(user?.id, effectiveBranchId),
    enabled: canManage && !!user?.id,
    queryFn: () =>
      listBookletIssuanceRecords({
        userId: user?.id,
        roles,
        branchId: effectiveBranchId,
      }),
  });

  const invalidateAll = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["cafeteria"] });
    void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
  }, [qc]);

  useEffect(() => {
    return subscribeCafeteriaUpdates(invalidateAll);
  }, [invalidateAll]);

  const purchases = useMemo(() => purchasesQ.data ?? [], [purchasesQ.data]);
  const issuances = useMemo(() => issuancesQ.data ?? [], [issuancesQ.data]);
  const summary = useMemo(() => getCafeteriaDashboardSummary(purchases), [purchases]);

  const distinctClasses = useMemo(
    () => Array.from(new Set(purchases.map((p) => p.recipient_grade).filter(Boolean))).sort(),
    [purchases],
  );
  const distinctSections = useMemo(
    () => Array.from(new Set(purchases.map((p) => p.recipient_section).filter(Boolean))).sort(),
    [purchases],
  );

  // Filtered + Sorted Purchase Requests
  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = purchases.filter((p) => {
      if (q) {
        const hay =
          `${p.request_code} ${p.recipient_name} ${p.account_holder_name} ${p.account_holder_email} ${p.upi_reference}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (classFilter !== "all" && p.recipient_grade !== classFilter) return false;
      if (sectionFilter !== "all" && p.recipient_section !== sectionFilter) return false;
      if (dateFilter && toIstYmd(p.submitted_at) !== dateFilter) return false;
      if (mealFilter === "breakfast_only" && !(p.breakfast_qty > 0 && p.lunch_qty === 0))
        return false;
      if (mealFilter === "lunch_only" && !(p.lunch_qty > 0 && p.breakfast_qty === 0)) return false;
      if (mealFilter === "both" && !(p.breakfast_qty > 0 && p.lunch_qty > 0)) return false;
      if (paymentFilter !== "all" && p.payment_status !== paymentFilter) return false;
      if (issuanceFilter !== "all" && p.issuance_status !== issuanceFilter) return false;
      if (deliveryFilter !== "all" && p.delivery_preference !== deliveryFilter) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "oldest") return a.submitted_at.localeCompare(b.submitted_at);
      if (sortBy === "amount_desc") return b.total_amount_inr - a.total_amount_inr;
      if (sortBy === "amount_asc") return a.total_amount_inr - b.total_amount_inr;
      return b.submitted_at.localeCompare(a.submitted_at);
    });
  }, [
    purchases,
    search,
    classFilter,
    sectionFilter,
    dateFilter,
    mealFilter,
    paymentFilter,
    issuanceFilter,
    deliveryFilter,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRequests = filteredRequests.slice((safePage - 1) * pageSize, safePage * pageSize);

  // Collection vs Delivery queues (verified & not fully issued)
  const collectionQueue = useMemo(
    () =>
      purchases.filter(
        (p) =>
          p.payment_status === "verified" &&
          p.issuance_status !== "issued" &&
          p.overall_status !== "Cancelled" &&
          p.delivery_preference === "collect_from_accounts",
      ),
    [purchases],
  );
  const deliveryQueue = useMemo(
    () =>
      purchases.filter(
        (p) =>
          p.payment_status === "verified" &&
          p.issuance_status !== "issued" &&
          p.overall_status !== "Cancelled" &&
          p.delivery_preference === "deliver_to_student",
      ),
    [purchases],
  );

  // Verified purchases for Distribution Register
  const distributionRows = useMemo(() => {
    return purchases.filter((p) => {
      if (p.payment_status !== "verified" || p.overall_status === "Cancelled") return false;
      if (distClassFilter !== "all" && p.recipient_grade !== distClassFilter) return false;
      if (distSectionFilter !== "all" && p.recipient_section !== distSectionFilter) return false;
      if (distBookletFilter === "breakfast" && p.breakfast_qty === 0) return false;
      if (distBookletFilter === "lunch" && p.lunch_qty === 0) return false;
      if (distBookletFilter === "both" && !(p.breakfast_qty > 0 && p.lunch_qty > 0)) return false;
      if (distIssuanceFilter !== "all" && p.issuance_status !== distIssuanceFilter) return false;
      if (distDateFilter) {
        const orderIssuances = issuances.filter((i) => i.purchase_id === p.id);
        const matchesOrderDate = toIstYmd(p.verified_at ?? p.submitted_at) === distDateFilter;
        const matchesIssuanceDate = orderIssuances.some(
          (i) => toIstYmd(i.issued_at) === distDateFilter,
        );
        if (!matchesOrderDate && !matchesIssuanceDate) return false;
      }
      return true;
    });
  }, [
    purchases,
    issuances,
    distDateFilter,
    distClassFilter,
    distSectionFilter,
    distBookletFilter,
    distIssuanceFilter,
  ]);

  const selectedRequest: CafeteriaBookletPurchaseRequest | null = useMemo(
    () => purchases.find((p) => p.id === selectedId) ?? null,
    [purchases, selectedId],
  );
  const selectedIssuances = useMemo(
    () => (selectedRequest ? issuances.filter((i) => i.purchase_id === selectedRequest.id) : []),
    [issuances, selectedRequest],
  );

  const verifyMut = useMutation({
    mutationFn: async (purchaseId: string) => {
      if (!user?.id) throw new Error("Not signed in.");
      return verifyCafeteriaPurchasePayment({
        purchaseId,
        reviewerUserId: user.id,
        reviewerName: profile?.full_name ?? user.email ?? "Accounts Admin",
        roles,
      });
    },
    onSuccess: (updated) => {
      const nextStepMsg =
        updated.delivery_preference === "deliver_to_student"
          ? "Ready for student delivery dispatch."
          : "Ready for Accounts counter collection.";
      toast.success(`Payment verified for ${updated.request_code}. ${nextStepMsg}`);
      setRejectMode(false);
      setRejectionReason("");
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rejectMut = useMutation({
    mutationFn: async (purchaseId: string) => {
      if (!user?.id) throw new Error("Not signed in.");
      return rejectCafeteriaPurchasePayment({
        purchaseId,
        reviewerUserId: user.id,
        reviewerName: profile?.full_name ?? user.email ?? "Accounts Admin",
        roles,
        reason: rejectionReason,
      });
    },
    onSuccess: (updated) => {
      toast.success(`Payment rejected for ${updated.request_code}.`);
      setRejectMode(false);
      setRejectionReason("");
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const dispatchMut = useMutation({
    mutationFn: async (purchaseId: string) => {
      if (!user?.id) throw new Error("Not signed in.");
      return markCafeteriaDeliveryDispatched({
        purchaseId,
        staffUserId: user.id,
        staffName: profile?.full_name ?? user.email ?? "Accounts Admin",
        roles,
        internalNote: internalStaffNote,
      });
    },
    onSuccess: (updated) => {
      toast.success(
        `Marked ${updated.request_code} as Out for Delivery to ${updated.recipient_name}.`,
      );
      setInternalStaffNote("");
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const confirmDeliveryMut = useMutation({
    mutationFn: async (purchaseId: string) => {
      if (!user?.id) throw new Error("Not signed in.");
      return confirmCafeteriaDeliveryCompleted({
        purchaseId,
        staffUserId: user.id,
        staffName: profile?.full_name ?? user.email ?? "Accounts Admin",
        roles,
        notes: issuanceNotes,
        internalNote: internalStaffNote,
      });
    },
    onSuccess: ({ purchase }) => {
      toast.success(
        `Confirmed Delivered to Student for ${purchase.request_code} (${purchase.recipient_name}).`,
      );
      setIssuanceNotes("");
      setInternalStaffNote("");
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const issueMut = useMutation({
    mutationFn: async ({
      purchaseId,
      mealType,
      quantity,
    }: {
      purchaseId: string;
      mealType: CafeteriaMealType;
      quantity: number;
    }) => {
      if (!user?.id) throw new Error("Not signed in.");
      return issueCafeteriaBooklets({
        purchaseId,
        staffUserId: user.id,
        staffName: profile?.full_name ?? user.email ?? "Accounts Admin",
        roles,
        mealType,
        quantity,
        notes: issuanceNotes,
        internalNote: internalStaffNote,
      });
    },
    onSuccess: ({ purchase, issuanceRecord }) => {
      toast.success(
        `Issued ${issuanceRecord.quantity_issued} ${issuanceRecord.meal_type} booklet(s) for ${purchase.recipient_name}. Status: ${purchase.overall_status}`,
      );
      setIssuanceNotes("");
      setInternalStaffNote("");
      setBreakfastIssueQty(1);
      setLunchIssueQty(1);
      invalidateAll();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openDetails = (req: CafeteriaBookletPurchaseRequest) => {
    setSelectedId(req.id);
    setRejectMode(false);
    setRejectionReason("");
    setIssuanceNotes("");
    setInternalStaffNote("");
    setBreakfastIssueQty(1);
    setLunchIssueQty(1);
  };

  const handleExportDistributionCsv = () => {
    const headers = [
      "Request ID",
      "Verified Date (IST)",
      "Account Holder",
      "Recipient Student",
      "Recipient Type",
      "Class",
      "Section",
      "Breakfast Ordered",
      "Breakfast Issued",
      "Breakfast Remaining",
      "Lunch Ordered",
      "Lunch Issued",
      "Lunch Remaining",
      "Total Amount (INR)",
      "Delivery Preference",
      "Issuance Status",
      "Overall Status",
      "Delivery Dispatched At (IST)",
      "Delivery Confirmed At (IST)",
      "Issued By",
      "Last Issued At (IST)",
    ];

    const rows = distributionRows.map((r) => {
      const rec = issuances.filter((i) => i.purchase_id === r.id);
      const issuers = Array.from(new Set(rec.map((i) => i.issued_by_name))).join("; ") || "Pending";
      const lastIssued = rec[0]?.issued_at ? formatIstDateTime(rec[0].issued_at) : "—";
      return [
        r.request_code,
        formatIstDateTime(r.verified_at ?? r.submitted_at),
        r.account_holder_name,
        r.recipient_name,
        r.recipient_type === "self" ? "Account Student" : "Sibling",
        r.recipient_grade,
        r.recipient_section,
        r.breakfast_qty,
        r.breakfast_issued_qty,
        Math.max(0, r.breakfast_qty - r.breakfast_issued_qty),
        r.lunch_qty,
        r.lunch_issued_qty,
        Math.max(0, r.lunch_qty - r.lunch_issued_qty),
        r.total_amount_inr,
        r.delivery_preference === "deliver_to_student"
          ? "Send to student"
          : "Collect from Accounts",
        issuanceStatusLabel(r.issuance_status),
        r.overall_status,
        r.delivery_dispatched_at ? formatIstDateTime(r.delivery_dispatched_at) : "—",
        r.delivery_confirmed_at ? formatIstDateTime(r.delivery_confirmed_at) : "—",
        issuers,
        lastIssued,
      ];
    });

    exportRowsToCsv(
      `cafeteria-booklet-distribution-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows,
    );
    toast.success(`Exported ${rows.length} distribution row(s) to CSV.`);
  };

  if (!canManage) {
    return (
      <SectionCard
        title="Restricted — Accounts & Admin Access Only"
        description="Cafeteria booklet payment verification and issuance are restricted to authorized Accounts / Campus Admin staff."
      >
        <div className="flex items-start gap-3 rounded-[14px] border border-destructive/25 bg-destructive/5 p-5 text-sm">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <div>
            <div className="font-semibold text-destructive">Access Denied</div>
            <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
              Your current role does not hold the{" "}
              <span className="mono">manage_cafeteria_booklets</span> permission. Teachers, HR
              staff, and security personnel cannot inspect payment proofs or issue meal booklets.
            </p>
          </div>
        </div>
      </SectionCard>
    );
  }

  const selectedScreenshotUrl = selectedRequest
    ? resolveScreenshotPreviewUrl(selectedRequest.screenshot)
    : null;
  const breakfastRemaining = selectedRequest
    ? Math.max(0, selectedRequest.breakfast_qty - selectedRequest.breakfast_issued_qty)
    : 0;
  const lunchRemaining = selectedRequest
    ? Math.max(0, selectedRequest.lunch_qty - selectedRequest.lunch_issued_qty)
    : 0;

  return (
    <div className="space-y-6">
      {/* Branch filter banner when admin has multi-branch scope */}
      {visibleCampuses.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-line bg-paper px-5 py-3">
          <div className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
            <Building2 className="h-4 w-4 text-[color:var(--signal)]" />
            <span>Campus scope:</span>
          </div>
          <div className="w-64">
            <Select
              aria-label="Filter by campus"
              value={branchFilter}
              onChange={(e) => {
                setBranchFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All Authorized Branches</option>
              {visibleCampuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}

      {/* A. Purchase Overview Dashboard (8 Summary Cards) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard
          label="Total Requests"
          value={summary.totalRequests}
          hint="All booklet orders"
          icon={Receipt}
          tone="signal"
        />
        <StatCard
          label="Awaiting Verification"
          value={summary.awaitingVerification}
          hint="Needs Accounts review"
          icon={Clock}
          tone="ember"
        />
        <StatCard
          label="Payments Verified"
          value={summary.verified}
          hint="Matched bank/UPI records"
          icon={CheckCircle2}
          tone="signal"
        />
        <StatCard
          label="Pending Fulfilment"
          value={summary.pendingFulfilment}
          hint={`${summary.readyForCollection} collect · ${summary.awaitingDelivery} deliver`}
          icon={PackageCheck}
          tone="ember"
        />
        <StatCard
          label="Issued / Delivered"
          value={summary.issued}
          hint="Completed orders"
          icon={ClipboardCheck}
          tone="signal"
        />
        <StatCard
          label="Rejected Requests"
          value={summary.rejected}
          hint="Verification declined"
          icon={XCircle}
          tone="danger"
        />
        <StatCard
          label="Breakfast Booklets"
          value={summary.totalBreakfastBooklets}
          hint={`${summary.totalBreakfastBooklets * 20} breakfast coupons`}
          icon={Utensils}
          tone="muted"
        />
        <StatCard
          label="Lunch Booklets"
          value={summary.totalLunchBooklets}
          hint={`${summary.totalLunchBooklets * 20} lunch coupons`}
          icon={Utensils}
          tone="muted"
        />
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
        <button
          type="button"
          onClick={() => setActiveTab("requests")}
          className={cn(
            "inline-flex items-center gap-2 rounded-[12px] px-4 py-2 text-xs font-semibold transition",
            activeTab === "requests"
              ? "bg-[color:var(--signal)] text-white"
              : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
          )}
        >
          <Receipt className="h-3.5 w-3.5" />
          All Purchase Requests ({purchases.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("queues")}
          className={cn(
            "inline-flex items-center gap-2 rounded-[12px] px-4 py-2 text-xs font-semibold transition",
            activeTab === "queues"
              ? "bg-[color:var(--signal)] text-white"
              : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
          )}
        >
          <Truck className="h-3.5 w-3.5" />
          Collection & Delivery Queues ({collectionQueue.length + deliveryQueue.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("distribution")}
          className={cn(
            "inline-flex items-center gap-2 rounded-[12px] px-4 py-2 text-xs font-semibold transition",
            activeTab === "distribution"
              ? "bg-[color:var(--signal)] text-white"
              : "border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
          )}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Booklet Distribution Register ({distributionRows.length})
        </button>
      </div>

      {/* TAB 1: ALL PURCHASE REQUESTS REGISTER */}
      {activeTab === "requests" && (
        <SectionCard
          title="All Purchase Requests Register"
          description="Inspect uploaded payment proofs, verify UPI payments against bank records, and issue Breakfast & Lunch coupon booklets."
          actions={
            <GhostButton
              type="button"
              onClick={() => {
                setSearch("");
                setClassFilter("all");
                setSectionFilter("all");
                setDateFilter("");
                setMealFilter("all");
                setPaymentFilter("all");
                setIssuanceFilter("all");
                setDeliveryFilter("all");
                setPage(1);
              }}
              className="px-3 py-1.5 text-xs"
            >
              Reset Filters
            </GhostButton>
          }
        >
          {/* Multi-criteria Filter Bar */}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[color:var(--ink-soft)]" />
              <TextInput
                aria-label="Search student, parent or request ID"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search student, parent, ID, UTR..."
                className="pl-9 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <Select
                aria-label="Filter by class"
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setPage(1);
                }}
                className="text-xs"
              >
                <option value="all">All Classes</option>
                {distinctClasses.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by section"
                value={sectionFilter}
                onChange={(e) => {
                  setSectionFilter(e.target.value);
                  setPage(1);
                }}
                className="text-xs"
              >
                <option value="all">All Sections</option>
                {distinctSections.map((s) => (
                  <option key={s} value={s}>
                    Sec {s}
                  </option>
                ))}
              </Select>
            </div>

            <TextInput
              type="date"
              aria-label="Filter by IST date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setPage(1);
              }}
              className="text-xs"
            />

            <Select
              aria-label="Filter by meal type"
              value={mealFilter}
              onChange={(e) => {
                setMealFilter(e.target.value as MealTypeFilter);
                setPage(1);
              }}
              className="text-xs"
            >
              <option value="all">Meal Type: All</option>
              <option value="breakfast_only">Breakfast Only</option>
              <option value="lunch_only">Lunch Only</option>
              <option value="both">Both Breakfast & Lunch</option>
            </Select>

            <Select
              aria-label="Filter by payment status"
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value as "all" | CafeteriaPaymentStatus);
                setPage(1);
              }}
              className="text-xs"
            >
              <option value="all">Payment Status: All</option>
              <option value="awaiting_verification">Awaiting Verification</option>
              <option value="verified">Payment Verified</option>
              <option value="rejected">Payment Rejected</option>
            </Select>

            <Select
              aria-label="Filter by issuance status"
              value={issuanceFilter}
              onChange={(e) => {
                setIssuanceFilter(e.target.value as "all" | CafeteriaIssuanceStatus);
                setPage(1);
              }}
              className="text-xs"
            >
              <option value="all">Issuance Status: All</option>
              <option value="not_issued">Not Issued</option>
              <option value="partially_issued">Partially Issued</option>
              <option value="issued">Issued (Complete)</option>
            </Select>

            <Select
              aria-label="Filter by collection or delivery preference"
              value={deliveryFilter}
              onChange={(e) => {
                setDeliveryFilter(e.target.value as "all" | CafeteriaDeliveryPreference);
                setPage(1);
              }}
              className="text-xs"
            >
              <option value="all">Delivery / Collection: All</option>
              <option value="deliver_to_student">Send to Student</option>
              <option value="collect_from_accounts">Collect from Accounts</option>
            </Select>

            <Select
              aria-label="Sort requests"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOrder)}
              className="text-xs"
            >
              <option value="newest">Sort: Newest First</option>
              <option value="oldest">Sort: Oldest First</option>
              <option value="amount_desc">Sort: Highest Amount</option>
              <option value="amount_asc">Sort: Lowest Amount</option>
            </Select>
          </div>

          {filteredRequests.length === 0 ? (
            <EmptyState
              title="No matching booklet purchase requests"
              description="Adjust your search or status filters to inspect other cafeteria booklet orders."
            />
          ) : (
            <>
              <div className="overflow-x-auto rounded-[14px] border border-line">
                <table className="w-full min-w-[1220px] border-collapse text-xs">
                  <thead>
                    <tr>
                      <Th>Request ID</Th>
                      <Th>Submitted (IST)</Th>
                      <Th>Account Holder</Th>
                      <Th>Student Recipient</Th>
                      <Th>Class / Sec</Th>
                      <Th className="text-center">Breakfast</Th>
                      <Th className="text-center">Lunch</Th>
                      <Th className="text-center">Total</Th>
                      <Th className="text-right">Amount</Th>
                      <Th>Proof</Th>
                      <Th>Payment Status</Th>
                      <Th>Collection / Delivery</Th>
                      <Th>Issuance Status</Th>
                      <Th>Overall Status</Th>
                      <Th className="text-right">Action</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRequests.map((req) => {
                      const hasPreview = Boolean(resolveScreenshotPreviewUrl(req.screenshot));
                      return (
                        <tr key={req.id} className="hover:bg-paper-2/50">
                          <Td className="mono font-semibold text-[color:var(--signal)]">
                            {req.request_code}
                          </Td>
                          <Td className="whitespace-nowrap text-[11px] text-[color:var(--ink-soft)]">
                            {formatIstDateTime(req.submitted_at)}
                          </Td>
                          <Td>
                            <div className="font-medium">{req.account_holder_name}</div>
                            <div className="text-[10px] text-[color:var(--ink-soft)]">
                              {req.account_holder_email}
                            </div>
                          </Td>
                          <Td>
                            <div className="flex items-center gap-2.5">
                              <StudentAvatar
                                name={req.recipient_name}
                                photoUrl={req.recipient_photo_url}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="truncate font-semibold">{req.recipient_name}</div>
                                <span
                                  className={cn(
                                    "inline-block rounded px-1.5 py-0.5 text-[10px] font-medium",
                                    req.recipient_type === "sibling"
                                      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                      : "bg-paper-2 text-[color:var(--ink-soft)]",
                                  )}
                                >
                                  {req.recipient_type === "sibling" ? "Sibling" : "Account Student"}
                                </span>
                              </div>
                            </div>
                          </Td>
                          <Td className="whitespace-nowrap font-medium">
                            {req.recipient_grade}-{req.recipient_section}
                          </Td>
                          <Td className="text-center">
                            {req.breakfast_qty > 0 ? (
                              <span className="mono font-medium">
                                {req.breakfast_issued_qty}/{req.breakfast_qty}
                              </span>
                            ) : (
                              <span className="text-[color:var(--ink-soft)]">—</span>
                            )}
                          </Td>
                          <Td className="text-center">
                            {req.lunch_qty > 0 ? (
                              <span className="mono font-medium">
                                {req.lunch_issued_qty}/{req.lunch_qty}
                              </span>
                            ) : (
                              <span className="text-[color:var(--ink-soft)]">—</span>
                            )}
                          </Td>
                          <Td className="text-center font-semibold">{req.total_booklets}</Td>
                          <Td className="text-right font-semibold">
                            {formatInr(req.total_amount_inr)}
                          </Td>
                          <Td>
                            <button
                              type="button"
                              onClick={() => openDetails(req)}
                              className="inline-flex items-center gap-1 rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-[11px] font-medium text-[color:var(--signal)] hover:border-[color:var(--signal)]"
                            >
                              <Eye className="h-3 w-3" />
                              {hasPreview ? "View" : "Meta"}
                            </button>
                          </Td>
                          <Td>
                            <StatusPill status={paymentStatusTone(req.payment_status)}>
                              {paymentStatusLabel(req.payment_status)}
                            </StatusPill>
                          </Td>
                          <Td>
                            <span className="inline-flex items-center gap-1 text-[11px]">
                              {req.delivery_preference === "deliver_to_student" ? (
                                <>
                                  <Truck className="h-3 w-3 text-[color:var(--signal)]" /> Send to
                                  Student
                                </>
                              ) : (
                                <>
                                  <Building2 className="h-3 w-3 text-[color:var(--ember)]" />{" "}
                                  Collect at Accounts
                                </>
                              )}
                            </span>
                          </Td>
                          <Td>
                            <StatusPill status={issuanceStatusTone(req.issuance_status)}>
                              {issuanceStatusLabel(req.issuance_status)}
                            </StatusPill>
                          </Td>
                          <Td>
                            <StatusPill status={overallStatusTone(req.overall_status)}>
                              {req.overall_status}
                            </StatusPill>
                          </Td>
                          <Td className="text-right">
                            <PrimaryButton
                              type="button"
                              onClick={() => openDetails(req)}
                              className="px-3 py-1.5 text-[11px]"
                            >
                              {req.payment_status === "awaiting_verification" ? "Review" : "Manage"}
                            </PrimaryButton>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[color:var(--ink-soft)]">
                <div className="flex items-center gap-2">
                  <span>
                    Showing {(safePage - 1) * pageSize + 1}–
                    {Math.min(safePage * pageSize, filteredRequests.length)} of{" "}
                    {filteredRequests.length}
                  </span>
                  <select
                    aria-label="Rows per page"
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
                  >
                    <option value={10}>10 / page</option>
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <GhostButton
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 text-xs"
                  >
                    Previous
                  </GhostButton>
                  <span className="mono px-2">
                    {safePage} / {totalPages}
                  </span>
                  <GhostButton
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1 text-xs"
                  >
                    Next
                  </GhostButton>
                </div>
              </div>
            </>
          )}
        </SectionCard>
      )}

      {/* TAB 2: COLLECTION & DELIVERY QUEUES */}
      {activeTab === "queues" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard
            title={`Accounts Department Collection Queue (${collectionQueue.length})`}
            description="Verified purchases where the student will collect coupon booklets from the Accounts Department."
          >
            {collectionQueue.length === 0 ? (
              <EmptyState
                title="No pending counter collections"
                description="Verified orders opting for Accounts Department collection appear here until fully issued."
              />
            ) : (
              <div className="space-y-3">
                {collectionQueue.map((req) => (
                  <QueueCard key={req.id} req={req} onOpen={() => openDetails(req)} />
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title={`Classroom / Student Delivery Queue (${deliveryQueue.length})`}
            description="Verified purchases awaiting physical dispatch directly to the student."
          >
            {deliveryQueue.length === 0 ? (
              <EmptyState
                title="No pending classroom deliveries"
                description="Verified orders requesting delivery to the student appear here until fully issued."
              />
            ) : (
              <div className="space-y-3">
                {deliveryQueue.map((req) => (
                  <QueueCard key={req.id} req={req} onOpen={() => openDetails(req)} />
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 3: DEDICATED BOOKLET DISTRIBUTION REGISTER */}
      {activeTab === "distribution" && (
        <SectionCard
          title="Booklet Distribution Register"
          description="Auditable register of verified purchases, pending collections/deliveries, and completed Breakfast & Lunch booklet issuances."
          actions={
            <PrimaryButton
              type="button"
              onClick={handleExportDistributionCsv}
              className="px-3.5 py-2 text-xs"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </PrimaryButton>
          }
        >
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <TextInput
              type="date"
              aria-label="Filter distribution by date"
              value={distDateFilter}
              onChange={(e) => setDistDateFilter(e.target.value)}
              className="text-xs"
            />
            <Select
              aria-label="Distribution class filter"
              value={distClassFilter}
              onChange={(e) => setDistClassFilter(e.target.value)}
              className="text-xs"
            >
              <option value="all">All Classes</option>
              {distinctClasses.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Distribution section filter"
              value={distSectionFilter}
              onChange={(e) => setDistSectionFilter(e.target.value)}
              className="text-xs"
            >
              <option value="all">All Sections</option>
              {distinctSections.map((s) => (
                <option key={s} value={s}>
                  Sec {s}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Distribution booklet type filter"
              value={distBookletFilter}
              onChange={(e) => setDistBookletFilter(e.target.value as typeof distBookletFilter)}
              className="text-xs"
            >
              <option value="all">All Booklet Types</option>
              <option value="breakfast">Includes Breakfast</option>
              <option value="lunch">Includes Lunch</option>
              <option value="both">Both Breakfast & Lunch</option>
            </Select>
            <Select
              aria-label="Distribution issuance status filter"
              value={distIssuanceFilter}
              onChange={(e) =>
                setDistIssuanceFilter(e.target.value as "all" | CafeteriaIssuanceStatus)
              }
              className="text-xs"
            >
              <option value="all">All Issuance Statuses</option>
              <option value="not_issued">Not Issued</option>
              <option value="partially_issued">Partially Issued</option>
              <option value="issued">Issued (Complete)</option>
            </Select>
          </div>

          {distributionRows.length === 0 ? (
            <EmptyState
              title="No distribution records match the selected filters"
              description="Only payment-verified orders appear in the Booklet Distribution Register."
            />
          ) : (
            <div className="overflow-x-auto rounded-[14px] border border-line">
              <table className="w-full min-w-[1080px] border-collapse text-xs">
                <thead>
                  <tr>
                    <Th>Request ID</Th>
                    <Th>Verified (IST)</Th>
                    <Th>Recipient Student</Th>
                    <Th>Class / Sec</Th>
                    <Th>Breakfast (Issued / Ord / Rem)</Th>
                    <Th>Lunch (Issued / Ord / Rem)</Th>
                    <Th>Method</Th>
                    <Th>Issuance Status</Th>
                    <Th>Issued By / Last Handover (IST)</Th>
                    <Th className="text-right">Manage</Th>
                  </tr>
                </thead>
                <tbody>
                  {distributionRows.map((r) => {
                    const orderIssuances = issuances.filter((i) => i.purchase_id === r.id);
                    const bRem = Math.max(0, r.breakfast_qty - r.breakfast_issued_qty);
                    const lRem = Math.max(0, r.lunch_qty - r.lunch_issued_qty);
                    const issuers = Array.from(
                      new Set(orderIssuances.map((i) => i.issued_by_name)),
                    ).join(", ");

                    return (
                      <tr key={r.id} className="hover:bg-paper-2/50">
                        <Td className="mono font-semibold text-[color:var(--signal)]">
                          {r.request_code}
                        </Td>
                        <Td className="whitespace-nowrap text-[11px] text-[color:var(--ink-soft)]">
                          {formatIstDateTime(r.verified_at ?? r.submitted_at)}
                        </Td>
                        <Td>
                          <div className="flex items-center gap-2">
                            <StudentAvatar
                              name={r.recipient_name}
                              photoUrl={r.recipient_photo_url}
                              size="sm"
                            />
                            <div>
                              <div className="font-semibold">{r.recipient_name}</div>
                              <div className="text-[10px] text-[color:var(--ink-soft)]">
                                Account: {r.account_holder_name}
                              </div>
                            </div>
                          </div>
                        </Td>
                        <Td className="font-medium">
                          {r.recipient_grade}-{r.recipient_section}
                        </Td>
                        <Td>
                          {r.breakfast_qty > 0 ? (
                            <span className="mono">
                              {r.breakfast_issued_qty} / {r.breakfast_qty} ·{" "}
                              <strong
                                className={
                                  bRem === 0
                                    ? "text-[color:var(--emerald)]"
                                    : "text-[color:var(--ember)]"
                                }
                              >
                                {bRem} rem
                              </strong>
                            </span>
                          ) : (
                            <span className="text-[color:var(--ink-soft)]">—</span>
                          )}
                        </Td>
                        <Td>
                          {r.lunch_qty > 0 ? (
                            <span className="mono">
                              {r.lunch_issued_qty} / {r.lunch_qty} ·{" "}
                              <strong
                                className={
                                  lRem === 0
                                    ? "text-[color:var(--emerald)]"
                                    : "text-[color:var(--ember)]"
                                }
                              >
                                {lRem} rem
                              </strong>
                            </span>
                          ) : (
                            <span className="text-[color:var(--ink-soft)]">—</span>
                          )}
                        </Td>
                        <Td>
                          {r.delivery_preference === "deliver_to_student"
                            ? "Send to student"
                            : "Accounts counter"}
                        </Td>
                        <Td>
                          <StatusPill status={issuanceStatusTone(r.issuance_status)}>
                            {issuanceStatusLabel(r.issuance_status)}
                          </StatusPill>
                        </Td>
                        <Td>
                          {orderIssuances.length > 0 ? (
                            <div>
                              <div className="font-medium">{issuers}</div>
                              <div className="text-[10px] text-[color:var(--ink-soft)]">
                                {formatIstDateTime(orderIssuances[0]?.issued_at)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[color:var(--ink-soft)]">Awaiting handover</span>
                          )}
                        </Td>
                        <Td className="text-right">
                          <GhostButton
                            type="button"
                            onClick={() => openDetails(r)}
                            className="px-2.5 py-1 text-[11px]"
                          >
                            Issue / View
                          </GhostButton>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* D, E & F. INDIVIDUAL PURCHASE DETAILS & ISSUANCE DRAWER / MODAL */}
      {selectedRequest && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Inspect purchase ${selectedRequest.request_code}`}
        >
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-[22px] border border-line bg-paper p-5 shadow-2xl sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
              <div className="flex items-center gap-3.5">
                <StudentAvatar
                  name={selectedRequest.recipient_name}
                  photoUrl={selectedRequest.recipient_photo_url}
                  size="md"
                />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mono text-sm font-bold text-[color:var(--signal)]">
                      {selectedRequest.request_code}
                    </span>
                    <StatusPill status={overallStatusTone(selectedRequest.overall_status)}>
                      {selectedRequest.overall_status}
                    </StatusPill>
                    <StatusPill status={paymentStatusTone(selectedRequest.payment_status)}>
                      {paymentStatusLabel(selectedRequest.payment_status)}
                    </StatusPill>
                    <StatusPill status={issuanceStatusTone(selectedRequest.issuance_status)}>
                      {issuanceStatusLabel(selectedRequest.issuance_status)}
                    </StatusPill>
                  </div>
                  <div className="mt-1 text-base font-semibold">
                    Recipient: {selectedRequest.recipient_name} ({selectedRequest.recipient_grade}-
                    {selectedRequest.recipient_section})
                  </div>
                  <div className="text-xs text-[color:var(--ink-soft)]">
                    Submitted by Account Holder:{" "}
                    <strong>{selectedRequest.account_holder_name}</strong> (
                    {selectedRequest.account_holder_email}) ·{" "}
                    {campusNameMap.get(selectedRequest.branch_id) ?? "Chrysalis High"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close purchase details"
                onClick={() => setSelectedId(null)}
                className="rounded-full p-1.5 hover:bg-paper-2"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              {/* Left column: Metadata + Verification Controls + Issuance */}
              <div className="space-y-4">
                <div className="rounded-[16px] border border-line bg-paper-2/50 p-4 text-xs">
                  <div className="mb-2.5 font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Order & Recipient Metadata
                  </div>
                  <div className="space-y-1.5">
                    <MetaRow
                      label="Intended Recipient"
                      value={`${selectedRequest.recipient_name} (${selectedRequest.recipient_type === "self" ? "Account Student" : "Sibling"})`}
                    />
                    <MetaRow
                      label="Class & Section"
                      value={`${selectedRequest.recipient_grade}-${selectedRequest.recipient_section}`}
                    />
                    <MetaRow
                      label="Delivery / Collection"
                      value={
                        selectedRequest.delivery_preference === "deliver_to_student"
                          ? "Send booklet to student"
                          : "Collect from Accounts Department"
                      }
                    />
                    <MetaRow
                      label="Breakfast Booklets"
                      value={`${selectedRequest.breakfast_qty} × ₹2,080 = ${formatInr(selectedRequest.breakfast_amount_inr)}`}
                    />
                    <MetaRow
                      label="Lunch Booklets"
                      value={`${selectedRequest.lunch_qty} × ₹3,120 = ${formatInr(selectedRequest.lunch_amount_inr)}`}
                    />
                    <MetaRow
                      label="Total Booklets"
                      value={`${selectedRequest.total_booklets} (${selectedRequest.total_booklets * 20} coupons)`}
                    />
                    <MetaRow
                      label="Total Paid (Claimed)"
                      value={<strong>{formatInr(selectedRequest.total_amount_inr)}</strong>}
                    />
                    <MetaRow
                      label="UPI Reference / UTR"
                      value={selectedRequest.upi_reference || "Not provided"}
                    />
                    <MetaRow
                      label="Reported Payment Time"
                      value={
                        selectedRequest.payment_reported_at
                          ? formatIstDateTime(selectedRequest.payment_reported_at)
                          : "Not specified"
                      }
                    />
                    <MetaRow
                      label="Submitted At (IST)"
                      value={formatIstDateTime(selectedRequest.submitted_at)}
                    />
                    <MetaRow
                      label="Screenshot Uploaded (IST)"
                      value={formatIstDateTime(selectedRequest.screenshot_uploaded_at)}
                    />
                    {selectedRequest.verified_at && (
                      <MetaRow
                        label="Reviewed At (IST)"
                        value={formatIstDateTime(selectedRequest.verified_at)}
                      />
                    )}
                    {selectedRequest.payment_reviewed_by_name && (
                      <MetaRow
                        label="Reviewed By"
                        value={selectedRequest.payment_reviewed_by_name}
                      />
                    )}
                    {selectedRequest.delivery_dispatched_at && (
                      <MetaRow
                        label="Dispatched for Delivery (IST)"
                        value={`${formatIstDateTime(selectedRequest.delivery_dispatched_at)}${selectedRequest.delivery_dispatched_by_name ? ` (${selectedRequest.delivery_dispatched_by_name})` : ""}`}
                      />
                    )}
                    {selectedRequest.delivery_confirmed_at && (
                      <MetaRow
                        label="Delivery Confirmed (IST)"
                        value={`${formatIstDateTime(selectedRequest.delivery_confirmed_at)}${selectedRequest.delivery_confirmed_by_name ? ` (${selectedRequest.delivery_confirmed_by_name})` : ""}`}
                      />
                    )}
                  </div>
                </div>

                {/* Payment Verification Actions */}
                {selectedRequest.payment_status === "awaiting_verification" &&
                  selectedRequest.overall_status !== "Cancelled" && (
                    <div className="rounded-[16px] border border-amber-500/35 bg-amber-500/5 p-4">
                      <div className="flex items-start gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Accounts Department Payment Verification Required</span>
                      </div>
                      <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
                        Verify this screenshot and UTR ({selectedRequest.upi_reference || "no UTR"})
                        against the school’s IDFC FIRST Bank statement for{" "}
                        <strong>{formatInr(selectedRequest.total_amount_inr)}</strong> before
                        approving.
                      </p>

                      {!rejectMode ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <PrimaryButton
                            type="button"
                            loading={verifyMut.isPending}
                            onClick={() => verifyMut.mutate(selectedRequest.id)}
                            className="text-xs"
                          >
                            <CheckCircle2 className="h-4 w-4" /> Verify Payment
                          </PrimaryButton>
                          <GhostButton
                            type="button"
                            onClick={() => setRejectMode(true)}
                            className="border-destructive/40 text-xs text-destructive hover:bg-destructive/5"
                          >
                            <XCircle className="h-4 w-4" /> Reject Payment
                          </GhostButton>
                        </div>
                      ) : (
                        <div className="mt-3 space-y-2.5 border-t border-amber-500/20 pt-3">
                          <Field label="Reason for Rejection" required>
                            <TextArea
                              rows={2}
                              value={rejectionReason}
                              onChange={(e) => setRejectionReason(e.target.value)}
                              placeholder="e.g., Transaction UTR does not match IDFC bank statement / Duplicate receipt."
                            />
                          </Field>
                          <div className="flex flex-wrap gap-2">
                            <PrimaryButton
                              type="button"
                              loading={rejectMut.isPending}
                              disabled={!rejectionReason.trim()}
                              onClick={() => rejectMut.mutate(selectedRequest.id)}
                              className="bg-destructive text-xs text-white"
                            >
                              Confirm Rejection
                            </PrimaryButton>
                            <GhostButton
                              type="button"
                              onClick={() => setRejectMode(false)}
                              className="text-xs"
                            >
                              Cancel
                            </GhostButton>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                {selectedRequest.payment_status === "rejected" &&
                  selectedRequest.payment_rejection_reason && (
                    <div className="rounded-[14px] border border-destructive/30 bg-destructive/5 p-3.5 text-xs">
                      <div className="font-semibold text-destructive">Payment Rejected</div>
                      <p className="mt-1 text-foreground">
                        {selectedRequest.payment_rejection_reason}
                      </p>
                      <p className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                        By {selectedRequest.payment_reviewed_by_name} on{" "}
                        {formatIstDateTime(selectedRequest.verified_at)}
                      </p>
                    </div>
                  )}

                {/* Booklet Issuance & Fulfilment Controls */}
                {selectedRequest.payment_status === "verified" && (
                  <div className="rounded-[16px] border border-line bg-paper-2/40 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                        {selectedRequest.delivery_preference === "deliver_to_student"
                          ? "Classroom Delivery & Issuance Tracking"
                          : "Booklet Issuance Tracking"}
                      </div>
                      <span className="text-[11px] text-[color:var(--ink-soft)]">
                        {selectedRequest.delivery_preference === "deliver_to_student"
                          ? "Method: Dispatch to Student"
                          : "Method: Accounts Counter Collection"}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                      {selectedRequest.delivery_preference === "deliver_to_student"
                        ? "Dispatch booklets to the student's class or confirm delivery once handed over. Status becomes Delivered to Student only when all booklets are delivered."
                        : "Track Breakfast and Lunch coupon booklets independently. Status transitions to Issued only when remaining counts for both meal types reach 0."}
                    </p>

                    {selectedRequest.delivery_preference === "deliver_to_student" &&
                      selectedRequest.overall_status !== "Delivered to Student" && (
                        <div className="mt-3 rounded-[12px] border border-sky-500/30 bg-sky-500/5 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300">
                              <Truck className="h-3.5 w-3.5" /> Classroom Delivery Actions
                            </span>
                            <span className="text-[11px] text-[color:var(--ink-soft)]">
                              Current: {selectedRequest.overall_status}
                            </span>
                          </div>
                          <div className="mt-2.5 flex flex-wrap gap-2">
                            <GhostButton
                              type="button"
                              disabled={
                                dispatchMut.isPending ||
                                selectedRequest.overall_status === "Out for Delivery" ||
                                selectedRequest.issuance_status === "issued"
                              }
                              onClick={() => dispatchMut.mutate(selectedRequest.id)}
                              className="text-xs"
                            >
                              <Truck className="h-3.5 w-3.5" />
                              {selectedRequest.overall_status === "Out for Delivery"
                                ? "Dispatched (Out for Delivery)"
                                : "Mark Out for Delivery"}
                            </GhostButton>
                            <PrimaryButton
                              type="button"
                              loading={confirmDeliveryMut.isPending}
                              disabled={breakfastRemaining === 0 && lunchRemaining === 0}
                              onClick={() => confirmDeliveryMut.mutate(selectedRequest.id)}
                              className="text-xs"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" /> Confirm Delivered to Student
                            </PrimaryButton>
                          </div>
                        </div>
                      )}

                    {(breakfastRemaining > 0 || lunchRemaining > 0) && (
                      <div className="mt-3 grid gap-2.5">
                        <Field label="Issuance / Delivery Notes (optional)">
                          <TextInput
                            value={issuanceNotes}
                            onChange={(e) => setIssuanceNotes(e.target.value)}
                            placeholder="e.g., Handed over to student at counter / sent via Class Teacher"
                            className="text-xs"
                          />
                        </Field>
                        <Field label="Internal Staff Note (hidden from student)">
                          <TextInput
                            value={internalStaffNote}
                            onChange={(e) => setInternalStaffNote(e.target.value)}
                            placeholder="e.g., Bank ledger ref #4821 checked by Accounts"
                            className="text-xs"
                          />
                        </Field>
                      </div>
                    )}

                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {selectedRequest.breakfast_qty > 0 && (
                        <div className="rounded-[12px] border border-line bg-paper p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">Breakfast Booklets</span>
                            <span className="mono text-[11px] text-[color:var(--signal)]">
                              {selectedRequest.breakfast_issued_qty}/{selectedRequest.breakfast_qty}{" "}
                              issued
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                            Remaining: <strong>{breakfastRemaining}</strong>
                          </div>
                          {breakfastRemaining > 0 ? (
                            <div className="mt-2.5 flex items-center gap-2">
                              <input
                                type="number"
                                aria-label="Breakfast quantity to issue"
                                min={1}
                                max={breakfastRemaining}
                                value={Math.min(breakfastIssueQty, breakfastRemaining)}
                                onChange={(e) =>
                                  setBreakfastIssueQty(
                                    Math.max(
                                      1,
                                      Math.min(breakfastRemaining, Number(e.target.value) || 1),
                                    ),
                                  )
                                }
                                className="w-16 rounded-[8px] border border-line bg-paper-2 px-2 py-1.5 text-center text-xs font-semibold"
                              />
                              <PrimaryButton
                                type="button"
                                loading={issueMut.isPending}
                                onClick={() =>
                                  issueMut.mutate({
                                    purchaseId: selectedRequest.id,
                                    mealType: "breakfast",
                                    quantity: Math.min(breakfastIssueQty, breakfastRemaining),
                                  })
                                }
                                className="flex-1 px-2.5 py-1.5 text-[11px]"
                              >
                                Issue Breakfast
                              </PrimaryButton>
                            </div>
                          ) : (
                            <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--emerald)]">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Breakfast completed
                            </div>
                          )}
                        </div>
                      )}

                      {selectedRequest.lunch_qty > 0 && (
                        <div className="rounded-[12px] border border-line bg-paper p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">Lunch Booklets</span>
                            <span className="mono text-[11px] text-[color:var(--signal)]">
                              {selectedRequest.lunch_issued_qty}/{selectedRequest.lunch_qty} issued
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                            Remaining: <strong>{lunchRemaining}</strong>
                          </div>
                          {lunchRemaining > 0 ? (
                            <div className="mt-2.5 flex items-center gap-2">
                              <input
                                type="number"
                                aria-label="Lunch quantity to issue"
                                min={1}
                                max={lunchRemaining}
                                value={Math.min(lunchIssueQty, lunchRemaining)}
                                onChange={(e) =>
                                  setLunchIssueQty(
                                    Math.max(
                                      1,
                                      Math.min(lunchRemaining, Number(e.target.value) || 1),
                                    ),
                                  )
                                }
                                className="w-16 rounded-[8px] border border-line bg-paper-2 px-2 py-1.5 text-center text-xs font-semibold"
                              />
                              <PrimaryButton
                                type="button"
                                loading={issueMut.isPending}
                                onClick={() =>
                                  issueMut.mutate({
                                    purchaseId: selectedRequest.id,
                                    mealType: "lunch",
                                    quantity: Math.min(lunchIssueQty, lunchRemaining),
                                  })
                                }
                                className="flex-1 px-2.5 py-1.5 text-[11px]"
                              >
                                Issue Lunch
                              </PrimaryButton>
                            </div>
                          ) : (
                            <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[color:var(--emerald)]">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Lunch completed
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Right column: Payment Screenshot + Issuance Ledger + Activity History */}
              <div className="space-y-4">
                <div className="rounded-[16px] border border-line bg-paper-2/50 p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                      Uploaded Payment Screenshot
                    </div>
                    {selectedScreenshotUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightbox({
                            title: `Payment Proof · ${selectedRequest.request_code}`,
                            src: selectedScreenshotUrl,
                            caption: `File: ${selectedRequest.screenshot?.file_name ?? "payment-proof"} · Uploaded ${formatIstDateTime(selectedRequest.screenshot_uploaded_at)}`,
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[color:var(--signal)] hover:underline"
                      >
                        <ZoomIn className="h-3.5 w-3.5" /> Enlarge
                      </button>
                    )}
                  </div>

                  {selectedScreenshotUrl ? (
                    <button
                      type="button"
                      onClick={() =>
                        setLightbox({
                          title: `Payment Proof · ${selectedRequest.request_code}`,
                          src: selectedScreenshotUrl,
                          caption: `File: ${selectedRequest.screenshot?.file_name ?? "payment-proof"} · Uploaded ${formatIstDateTime(selectedRequest.screenshot_uploaded_at)}`,
                        })
                      }
                      className="group relative block w-full overflow-hidden rounded-[12px] border border-line bg-paper p-2 text-left"
                    >
                      <img
                        src={selectedScreenshotUrl}
                        alt={`Payment proof for ${selectedRequest.request_code}`}
                        className="mx-auto max-h-60 w-auto rounded-[8px] object-contain"
                      />
                      <div className="mt-2 flex items-center justify-between text-[11px] text-[color:var(--ink-soft)]">
                        <span className="truncate">
                          {selectedRequest.screenshot?.file_name ?? "payment-proof"}
                        </span>
                        <span>{formatIstDateTime(selectedRequest.screenshot_uploaded_at)}</span>
                      </div>
                    </button>
                  ) : (
                    <div className="rounded-[12px] border border-dashed border-line bg-paper p-4 text-xs">
                      <div className="font-semibold text-foreground">
                        {selectedRequest.screenshot?.file_name ??
                          "Payment proof metadata unavailable"}
                      </div>
                      <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                        Uploaded: {formatIstDateTime(selectedRequest.screenshot_uploaded_at)} ·{" "}
                        {Math.max(
                          1,
                          Math.round(
                            (selectedRequest.screenshot?.stored_size_bytes ?? 1024) / 1024,
                          ),
                        )}{" "}
                        KB
                      </div>
                      <div className="mt-2 rounded-[8px] bg-paper-2 px-3 py-2 text-[11px] text-[color:var(--ink-soft)]">
                        Demo seeded proof metadata — upload a real screenshot via Student Checkout
                        to preview image.
                      </div>
                    </div>
                  )}
                </div>

                {selectedIssuances.length > 0 && (
                  <div className="rounded-[16px] border border-line bg-paper-2/50 p-4">
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                      Issuance Records ({selectedIssuances.length})
                    </div>
                    <ul className="space-y-2 text-xs">
                      {selectedIssuances.map((rec) => (
                        <li
                          key={rec.id}
                          className="rounded-[10px] border border-line bg-paper px-3 py-2"
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span className="capitalize">
                              {rec.quantity_issued} × {rec.meal_type} Booklet(s)
                            </span>
                            <span className="text-[11px] text-[color:var(--ink-soft)]">
                              {formatIstDateTime(rec.issued_at)}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            Issued by {rec.issued_by_name} ·{" "}
                            {rec.delivery_preference === "deliver_to_student"
                              ? "Sent to student"
                              : "Collected at Accounts"}
                            {rec.notes ? ` · ${rec.notes}` : ""}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="rounded-[16px] border border-line bg-paper-2/50 p-4">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Activity Audit Timeline (IST)
                  </div>
                  <ul className="max-h-56 space-y-2 overflow-y-auto pr-1 text-xs">
                    {selectedRequest.activity_history.map((log) => (
                      <li
                        key={log.id}
                        className="rounded-[10px] border border-line bg-paper px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            {log.action}
                            {log.is_internal && (
                              <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                Internal Staff Note
                              </span>
                            )}
                          </span>
                          <span className="mono text-[10px] font-normal text-[color:var(--ink-soft)]">
                            {formatIstDateTime(log.timestamp)}
                          </span>
                        </div>
                        {(log.previous_status || log.new_status) && (
                          <div className="mt-0.5 text-[10px] font-medium text-[color:var(--signal)]">
                            {log.previous_status ? `${log.previous_status} → ` : ""}
                            {log.new_status ?? ""}
                          </div>
                        )}
                        <p className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                          {log.detail}
                        </p>
                        <div className="mt-0.5 text-[10px] text-[color:var(--ink-soft)]">
                          Actor: {log.actor_name}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Modal for Payment Screenshot Inspection */}
      {lightbox && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.title}
          onClick={() => setLightbox(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-2xl overflow-hidden rounded-[20px] border border-line bg-paper p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{lightbox.title}</h3>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-[14px] border border-line bg-white p-3">
              <img
                src={lightbox.src}
                alt={lightbox.title}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>
            {lightbox.caption && (
              <p className="mt-2.5 text-center text-xs text-[color:var(--ink-soft)]">
                {lightbox.caption}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function QueueCard({ req, onOpen }: { req: CafeteriaBookletPurchaseRequest; onOpen: () => void }) {
  const bRem = Math.max(0, req.breakfast_qty - req.breakfast_issued_qty);
  const lRem = Math.max(0, req.lunch_qty - req.lunch_issued_qty);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-3.5">
      <div className="flex min-w-0 items-center gap-3">
        <StudentAvatar name={req.recipient_name} photoUrl={req.recipient_photo_url} size="sm" />
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold">{req.recipient_name}</span>
            <span className="mono text-[11px] font-medium text-[color:var(--signal)]">
              {req.request_code}
            </span>
            <StatusPill status={overallStatusTone(req.overall_status)}>
              {req.overall_status}
            </StatusPill>
          </div>
          <div className="text-[11px] text-[color:var(--ink-soft)]">
            {req.recipient_grade}-{req.recipient_section} · Remaining:{" "}
            {bRem > 0 ? `${bRem} Breakfast` : "0 Breakfast"} /{" "}
            {lRem > 0 ? `${lRem} Lunch` : "0 Lunch"}
          </div>
          <div className="text-[10px] text-[color:var(--ink-soft)]">
            Verified {formatIstDate(req.verified_at ?? req.submitted_at)}
            {req.delivery_dispatched_at
              ? ` · Dispatched ${formatIstDateTime(req.delivery_dispatched_at)}`
              : ""}
          </div>
        </div>
      </div>
      <PrimaryButton type="button" onClick={onOpen} className="px-3 py-1.5 text-xs">
        {req.delivery_preference === "deliver_to_student" ? "Manage Delivery" : "Open Issuance"}
      </PrimaryButton>
    </div>
  );
}

function MetaRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line/60 pb-1 last:border-b-0 last:pb-0">
      <span className="text-[color:var(--ink-soft)]">{label}</span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </div>
  );
}

function toIstYmd(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  return parts;
}

function paymentStatusLabel(status: CafeteriaPaymentStatus): string {
  switch (status) {
    case "verified":
      return "Payment Verified";
    case "rejected":
      return "Payment Rejected";
    default:
      return "Awaiting Verification";
  }
}

function paymentStatusTone(status: CafeteriaPaymentStatus): string {
  if (status === "verified") return "published";
  if (status === "rejected") return "declined";
  return "pending";
}

function issuanceStatusLabel(status: CafeteriaIssuanceStatus): string {
  switch (status) {
    case "issued":
      return "Issued";
    case "partially_issued":
      return "Partially Issued";
    default:
      return "Not Issued";
  }
}

function issuanceStatusTone(status: CafeteriaIssuanceStatus): string {
  if (status === "issued") return "published";
  if (status === "partially_issued") return "info_requested";
  return "draft";
}

function overallStatusTone(status: string): string {
  switch (status) {
    case "Issued":
    case "Delivered to Student":
    case "Payment Verified":
    case "Ready for Collection":
      return "published";
    case "Payment Verified — Awaiting Delivery":
    case "Out for Delivery":
    case "Partially Issued":
      return "info_requested";
    case "Payment Rejected":
    case "Cancelled":
      return "declined";
    default:
      return "pending";
  }
}
