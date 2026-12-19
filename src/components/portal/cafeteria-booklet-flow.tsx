import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  ImagePlus,
  Info,
  Minus,
  PackageCheck,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Truck,
  User,
  Users,
  X,
  ZoomIn,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  BOOKLET_PRICING,
  CAFETERIA_ASSETS,
  cafeteriaQk,
  calculateBookletOrderTotals,
  cancelMyCafeteriaPurchase,
  formatInr,
  formatIstDateTime,
  getActiveCafeteriaAccountContext,
  getCafeteriaRemainingQuantities,
  getStudentFacingStatusLabel,
  getStudentVisibleActivityHistory,
  listMyCafeteriaPurchases,
  PAYMENT_VERIFICATION_WARNING,
  removeUploadedScreenshot,
  resolveScreenshotPreviewUrl,
  submitCafeteriaBookletPurchase,
  subscribeCafeteriaUpdates,
  uploadCafeteriaPaymentScreenshot,
  WHOLE_YEAR_PASS_INFO,
} from "@/lib/cafeteria-api";
import type {
  CafeteriaBookletPurchaseRequest,
  CafeteriaDeliveryPreference,
  CafeteriaPaymentScreenshotMeta,
  CafeteriaRecipientType,
} from "@/lib/storage/types";
import {
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  TextInput,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

type CheckoutStep = 1 | 2 | 3 | 4;

export function CafeteriaBookletsSection() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const ctx = useMemo(() => getActiveCafeteriaAccountContext(user?.id), [user?.id]);

  // Booklet selection state (persists nicely into checkout)
  const [includeBreakfast, setIncludeBreakfast] = useState(true);
  const [breakfastQty, setBreakfastQty] = useState(1);
  const [includeLunch, setIncludeLunch] = useState(true);
  const [lunchQty, setLunchQty] = useState(1);

  // Guided checkout modal state
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [step, setStep] = useState<CheckoutStep>(1);
  const [submittedRequest, setSubmittedRequest] = useState<CafeteriaBookletPurchaseRequest | null>(
    null,
  );

  // Step 2 state: recipient & delivery preference
  const [recipientType, setRecipientType] = useState<CafeteriaRecipientType>("self");
  const [siblingFullName, setSiblingFullName] = useState("");
  const [siblingGrade, setSiblingGrade] = useState("");
  const [siblingSection, setSiblingSection] = useState("");
  const [deliveryPreference, setDeliveryPreference] = useState<CafeteriaDeliveryPreference | "">(
    "",
  );

  // Step 3 state: screenshot upload & UTR
  const [screenshotMeta, setScreenshotMeta] = useState<CafeteriaPaymentScreenshotMeta | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [uploadingProof, setUploadingProof] = useState(false);
  const [upiReference, setUpiReference] = useState("");
  const [paymentReportedAt, setPaymentReportedAt] = useState("");
  const [checkoutCreatedAt, setCheckoutCreatedAt] = useState<string>(() =>
    new Date().toISOString(),
  );
  const screenshotInputRef = useRef<HTMLInputElement>(null);

  // Enlarged image preview modal (coupons, QR, or uploaded proof)
  const [lightbox, setLightbox] = useState<{ title: string; src: string; caption?: string } | null>(
    null,
  );
  // Expanded request detail modal
  const [detailRequest, setDetailRequest] = useState<CafeteriaBookletPurchaseRequest | null>(null);

  const myPurchasesQ = useQuery({
    queryKey: cafeteriaQk.myPurchases(user?.id),
    enabled: !!user?.id,
    queryFn: () => listMyCafeteriaPurchases(user?.id),
  });

  useEffect(() => {
    return subscribeCafeteriaUpdates(() => {
      void qc.invalidateQueries({ queryKey: ["cafeteria"] });
      void qc.invalidateQueries({ queryKey: ["st", "notifications"] });
    });
  }, [qc]);

  const totals = useMemo(
    () =>
      calculateBookletOrderTotals({
        includeBreakfast,
        breakfastQty,
        includeLunch,
        lunchQty,
      }),
    [includeBreakfast, breakfastQty, includeLunch, lunchQty],
  );

  // Distinct grades & sections from school records
  const gradeOptions = useMemo(() => {
    const set = new Set(ctx.branchClasses.map((c) => c.grade));
    return Array.from(set).sort();
  }, [ctx.branchClasses]);

  const sectionsForSelectedGrade = useMemo(() => {
    if (!siblingGrade) return [];
    return ctx.branchClasses.filter((c) => c.grade === siblingGrade);
  }, [ctx.branchClasses, siblingGrade]);

  const matchedClassRecord = useMemo(() => {
    if (!siblingGrade || !siblingSection) return null;
    return (
      ctx.branchClasses.find((c) => c.grade === siblingGrade && c.section === siblingSection) ??
      null
    );
  }, [ctx.branchClasses, siblingGrade, siblingSection]);

  const matchedSiblingStudent = useMemo(() => {
    if (recipientType !== "sibling" || !siblingFullName.trim()) return null;
    const norm = siblingFullName.trim().toLowerCase();
    return (
      ctx.branchStudents.find(
        (s) =>
          s.full_name.trim().toLowerCase() === norm &&
          (!matchedClassRecord || s.class_id === matchedClassRecord.id),
      ) ?? null
    );
  }, [recipientType, siblingFullName, matchedClassRecord, ctx.branchStudents]);

  const openCheckout = () => {
    if (!user?.id) {
      toast.error("Please sign in to purchase meal coupon booklets.");
      return;
    }
    if (totals.totalBooklets < 1) {
      toast.error("Select at least one Breakfast or Lunch coupon booklet first.");
      return;
    }
    setSubmittedRequest(null);
    setStep(1);
    setCheckoutCreatedAt(new Date().toISOString());
    setCheckoutOpen(true);
  };

  const resetCheckoutForm = () => {
    setRecipientType("self");
    setSiblingFullName("");
    setSiblingGrade("");
    setSiblingSection("");
    setDeliveryPreference("");
    setScreenshotMeta(null);
    setScreenshotPreview(null);
    setUpiReference("");
    setPaymentReportedAt("");
    setSubmittedRequest(null);
    setStep(1);
  };

  const handleScreenshotSelected = async (file: File | null) => {
    if (!file) return;
    setUploadingProof(true);
    try {
      if (screenshotMeta?.storage_key) {
        removeUploadedScreenshot(screenshotMeta.storage_key);
      }
      const res = await uploadCafeteriaPaymentScreenshot(file);
      setScreenshotMeta(res.meta);
      setScreenshotPreview(res.previewUrl);
      toast.success("Payment screenshot attached");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to attach payment screenshot");
    } finally {
      setUploadingProof(false);
      if (screenshotInputRef.current) screenshotInputRef.current.value = "";
    }
  };

  const handleRemoveScreenshot = () => {
    if (screenshotMeta?.storage_key) {
      removeUploadedScreenshot(screenshotMeta.storage_key);
    }
    setScreenshotMeta(null);
    setScreenshotPreview(null);
  };

  const submitMut = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Sign in required.");
      if (!deliveryPreference)
        throw new Error("Please choose how you would like to receive the booklet.");
      if (!screenshotMeta)
        throw new Error("Payment screenshot upload is required before submitting.");

      return submitCafeteriaBookletPurchase({
        accountUserId: user.id,
        includeBreakfast,
        breakfastQty,
        includeLunch,
        lunchQty,
        recipientType,
        siblingFullName,
        siblingClassId: matchedClassRecord?.id,
        siblingGrade,
        siblingSection,
        deliveryPreference,
        screenshot: screenshotMeta,
        upiReference,
        paymentReportedAt: paymentReportedAt ? new Date(paymentReportedAt).toISOString() : null,
        createdAt: checkoutCreatedAt,
      });
    },
    onSuccess: (created) => {
      setSubmittedRequest(created);
      toast.success(`Request ${created.request_code} submitted for Accounts verification`);
      void qc.invalidateQueries({ queryKey: cafeteriaQk.myPurchases(user?.id) });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const cancelMut = useMutation({
    mutationFn: async (purchaseId: string) => {
      if (!user?.id) throw new Error("Sign in required.");
      cancelMyCafeteriaPurchase(purchaseId, user.id, ctx.accountHolderName);
    },
    onSuccess: () => {
      toast.success("Purchase request cancelled");
      void qc.invalidateQueries({ queryKey: cafeteriaQk.myPurchases(user?.id) });
      setDetailRequest(null);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const validateStep2 = () => {
    if (recipientType === "self" && !ctx.student) {
      toast.error(
        "No student profile is associated with this account. Select 'My sibling' instead.",
      );
      return false;
    }
    if (recipientType === "sibling") {
      if (!siblingFullName.trim()) {
        toast.error("Please enter the sibling's full name.");
        return false;
      }
      if (!siblingGrade.trim() || !siblingSection.trim()) {
        toast.error("Please select the sibling's class and section.");
        return false;
      }
    }
    if (!deliveryPreference) {
      toast.error("Please choose how you would like to receive the booklet.");
      return false;
    }
    return true;
  };

  const myPurchases = useMemo(() => myPurchasesQ.data ?? [], [myPurchasesQ.data]);

  const activeDetailRequest = useMemo(
    () =>
      detailRequest ? (myPurchases.find((p) => p.id === detailRequest.id) ?? detailRequest) : null,
    [detailRequest, myPurchases],
  );

  return (
    <div className="mt-8 space-y-6">
      {/* Main Purchase Meal Coupon Booklets Section */}
      <SectionCard
        title="Purchase Meal Coupon Booklets"
        description="Purchase breakfast and lunch coupon booklets for use throughout the academic year."
        actions={
          <span className="rounded-full border border-line bg-paper-2 px-3 py-1 text-xs font-medium text-[color:var(--ink-soft)]">
            20 Coupons per Booklet
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Breakfast Booklet Card */}
          <div
            className={cn(
              "flex flex-col justify-between rounded-[18px] border p-4 transition sm:p-5",
              includeBreakfast
                ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]/35"
                : "border-line bg-paper-2/50",
            )}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <button
                type="button"
                onClick={() =>
                  setLightbox({
                    title: "Breakfast Coupon Booklet Preview",
                    src: CAFETERIA_ASSETS.breakfastCoupon,
                    caption: "20 coupons per booklet · ₹104 per coupon · ₹2,080 per booklet",
                  })
                }
                className="group relative w-full shrink-0 overflow-hidden rounded-[12px] border border-line bg-white p-1.5 sm:w-44"
                title="Click to enlarge Breakfast coupon"
              >
                <img
                  src={CAFETERIA_ASSETS.breakfastCoupon}
                  alt="Chrysalis High Breakfast Coupon"
                  className="h-28 w-full object-contain transition group-hover:scale-[1.02]"
                />
                <span className="mt-1 flex items-center justify-center gap-1 text-[11px] font-medium text-[color:var(--ink-soft)]">
                  <ZoomIn className="h-3 w-3" /> Enlarge coupon
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold tracking-tight">
                      {BOOKLET_PRICING.breakfast.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                      {BOOKLET_PRICING.breakfast.couponsPerBooklet} coupons ·{" "}
                      {formatInr(BOOKLET_PRICING.breakfast.singleCouponPriceInr)} per coupon
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-paper px-3 py-1 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={includeBreakfast}
                      onChange={(e) => {
                        setIncludeBreakfast(e.target.checked);
                        if (e.target.checked && breakfastQty < 1) setBreakfastQty(1);
                      }}
                      className="accent-[color:var(--signal)]"
                    />
                    Select
                  </label>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline gap-2">
                  <span className="text-2xl font-bold tracking-tight">
                    {formatInr(BOOKLET_PRICING.breakfast.bookletPriceInr)}
                  </span>
                  <span className="text-xs text-[color:var(--ink-soft)]">
                    per booklet (20 coupons)
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1 rounded-[10px] border border-line bg-paper p-1">
                    <button
                      type="button"
                      aria-label="Decrease breakfast booklet quantity"
                      disabled={!includeBreakfast || breakfastQty <= 1}
                      onClick={() => setBreakfastQty((q) => Math.max(1, q - 1))}
                      className="grid h-8 w-8 place-items-center rounded-[8px] text-[color:var(--ink)] hover:bg-paper-2 disabled:opacity-40"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-10 text-center text-sm font-semibold">
                      {includeBreakfast ? breakfastQty : 0}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase breakfast booklet quantity"
                      disabled={!includeBreakfast}
                      onClick={() => setBreakfastQty((q) => q + 1)}
                      className="grid h-8 w-8 place-items-center rounded-[8px] text-[color:var(--ink)] hover:bg-paper-2 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                      Subtotal
                    </div>
                    <div className="text-sm font-semibold">
                      {formatInr(totals.breakfastSubtotal)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Lunch Booklet Card */}
          <div
            className={cn(
              "flex flex-col justify-between rounded-[18px] border p-4 transition sm:p-5",
              includeLunch
                ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]/35"
                : "border-line bg-paper-2/50",
            )}
          >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <button
                type="button"
                onClick={() =>
                  setLightbox({
                    title: "Lunch Coupon Booklet Preview",
                    src: CAFETERIA_ASSETS.lunchCoupon,
                    caption: "20 coupons per booklet · ₹156 per coupon · ₹3,120 per booklet",
                  })
                }
                className="group relative w-full shrink-0 overflow-hidden rounded-[12px] border border-line bg-white p-1.5 sm:w-44"
                title="Click to enlarge Lunch coupon"
              >
                <img
                  src={CAFETERIA_ASSETS.lunchCoupon}
                  alt="Chrysalis High Lunch Coupon"
                  className="h-28 w-full object-contain transition group-hover:scale-[1.02]"
                />
                <span className="mt-1 flex items-center justify-center gap-1 text-[11px] font-medium text-[color:var(--ink-soft)]">
                  <ZoomIn className="h-3 w-3" /> Enlarge coupon
                </span>
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold tracking-tight">
                      {BOOKLET_PRICING.lunch.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                      {BOOKLET_PRICING.lunch.couponsPerBooklet} coupons ·{" "}
                      {formatInr(BOOKLET_PRICING.lunch.singleCouponPriceInr)} per coupon
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-paper px-3 py-1 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={includeLunch}
                      onChange={(e) => {
                        setIncludeLunch(e.target.checked);
                        if (e.target.checked && lunchQty < 1) setLunchQty(1);
                      }}
                      className="accent-[color:var(--signal)]"
                    />
                    Select
                  </label>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline gap-2">
                  <span className="text-2xl font-bold tracking-tight">
                    {formatInr(BOOKLET_PRICING.lunch.bookletPriceInr)}
                  </span>
                  <span className="text-xs text-[color:var(--ink-soft)]">
                    per booklet (20 coupons)
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1 rounded-[10px] border border-line bg-paper p-1">
                    <button
                      type="button"
                      aria-label="Decrease lunch booklet quantity"
                      disabled={!includeLunch || lunchQty <= 1}
                      onClick={() => setLunchQty((q) => Math.max(1, q - 1))}
                      className="grid h-8 w-8 place-items-center rounded-[8px] text-[color:var(--ink)] hover:bg-paper-2 disabled:opacity-40"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-10 text-center text-sm font-semibold">
                      {includeLunch ? lunchQty : 0}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase lunch booklet quantity"
                      disabled={!includeLunch}
                      onClick={() => setLunchQty((q) => q + 1)}
                      className="grid h-8 w-8 place-items-center rounded-[8px] text-[color:var(--ink)] hover:bg-paper-2 disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                      Subtotal
                    </div>
                    <div className="text-sm font-semibold">{formatInr(totals.lunchSubtotal)}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Live Order Summary Bar */}
        <div className="mt-5 flex flex-col justify-between gap-4 rounded-[16px] border border-line bg-paper-2 p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="space-y-1">
            <div className="mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ink-soft)]">
              Live Order Summary
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              {totals.breakfastQty > 0 && (
                <span>
                  Breakfast: <strong>{totals.breakfastQty}</strong> × ₹2,080 ={" "}
                  <strong>{formatInr(totals.breakfastSubtotal)}</strong>
                </span>
              )}
              {totals.lunchQty > 0 && (
                <span>
                  Lunch: <strong>{totals.lunchQty}</strong> × ₹3,120 ={" "}
                  <strong>{formatInr(totals.lunchSubtotal)}</strong>
                </span>
              )}
              {totals.totalBooklets === 0 && (
                <span className="text-[color:var(--ink-soft)]">
                  Select at least one booklet above to continue.
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="text-left sm:text-right">
              <div className="text-xs text-[color:var(--ink-soft)]">
                Total ({totals.totalBooklets} {totals.totalBooklets === 1 ? "booklet" : "booklets"}{" "}
                · {totals.totalCoupons} coupons)
              </div>
              <div className="text-2xl font-bold tracking-tight text-[color:var(--signal)]">
                {formatInr(totals.totalAmountInr)}
              </div>
            </div>
            <PrimaryButton type="button" disabled={totals.totalBooklets < 1} onClick={openCheckout}>
              Proceed to Payment <ArrowRight className="h-4 w-4" />
            </PrimaryButton>
          </div>
        </div>

        {/* Informational-only Whole-Year Meal Pass Options */}
        <div className="mt-6 border-t border-line pt-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
            <Info className="h-4 w-4 text-[color:var(--signal)]" />
            Whole-Year Meal Pass Options (Accounts Enquiry Only)
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {WHOLE_YEAR_PASS_INFO.map((pass) => (
              <div
                key={pass.id}
                className="flex flex-col justify-between gap-3 rounded-[16px] border border-dashed border-line bg-paper-2/60 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold">{pass.title}</h4>
                    <p className="mt-1 text-xs leading-relaxed text-[color:var(--ink-soft)]">
                      {pass.message}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-line bg-paper px-2.5 py-1 text-[11px] font-semibold text-[color:var(--ink-soft)]">
                    {pass.badge}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </SectionCard>

      {/* Submitted Purchase Requests for Current Logged-In Account Only */}
      <SectionCard
        title="My Booklet Purchase Requests"
        description={`Purchase requests submitted under ${ctx.accountHolderName}. Only requests belonging to your signed-in account appear here.`}
      >
        {myPurchases.length === 0 ? (
          <div className="rounded-[14px] border border-dashed border-line bg-paper-2/40 py-8 text-center text-sm text-[color:var(--ink-soft)]">
            You have not submitted any cafeteria booklet purchase requests yet.
          </div>
        ) : (
          <div className="space-y-3">
            {myPurchases.map((req) => {
              const statusLabel = getStudentFacingStatusLabel(req);
              const rem = getCafeteriaRemainingQuantities(req);
              return (
                <div
                  key={req.id}
                  className="flex flex-col justify-between gap-4 rounded-[16px] border border-line bg-paper-2/60 p-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mono text-xs font-semibold">{req.request_code}</span>
                      <StatusPill status={statusTone(statusLabel)}>{statusLabel}</StatusPill>
                      <StatusPill
                        status={
                          req.payment_status === "verified"
                            ? "published"
                            : req.payment_status === "rejected"
                              ? "declined"
                              : "pending"
                        }
                      >
                        {req.payment_status === "verified"
                          ? "Payment Verified"
                          : req.payment_status === "rejected"
                            ? "Payment Rejected"
                            : "Awaiting Verification"}
                      </StatusPill>
                      {req.recipient_type === "sibling" && (
                        <span className="rounded-full border border-line bg-paper px-2 py-0.5 text-[11px] font-medium">
                          For Sibling
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-medium">
                      Recipient: {req.recipient_name} (Class {req.recipient_grade}-
                      {req.recipient_section})
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[color:var(--ink-soft)]">
                      {req.breakfast_qty > 0 && (
                        <span>
                          Breakfast: {req.breakfast_qty} ordered · {req.breakfast_issued_qty}{" "}
                          issued/delivered · {rem.breakfastRemaining} remaining
                        </span>
                      )}
                      {req.lunch_qty > 0 && (
                        <span>
                          Lunch: {req.lunch_qty} ordered · {req.lunch_issued_qty} issued/delivered ·{" "}
                          {rem.lunchRemaining} remaining
                        </span>
                      )}
                      <span>
                        Preference:{" "}
                        {req.delivery_preference === "deliver_to_student"
                          ? "Send to student"
                          : "Collect from Accounts Department"}
                      </span>
                      <span>Purchased: {formatIstDateTime(req.submitted_at)}</span>
                      <span>Updated: {formatIstDateTime(req.updated_at)}</span>
                    </div>
                    {req.payment_status === "rejected" && req.payment_rejection_reason && (
                      <div className="mt-1 text-xs font-medium text-destructive">
                        Rejection reason: {req.payment_rejection_reason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="text-left sm:text-right">
                      <div className="text-base font-bold">{formatInr(req.total_amount_inr)}</div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        {req.total_booklets} {req.total_booklets === 1 ? "booklet" : "booklets"} ·{" "}
                        {rem.totalRemaining} remaining
                      </div>
                    </div>
                    <GhostButton type="button" onClick={() => setDetailRequest(req)}>
                      <Eye className="h-3.5 w-3.5" /> Details
                    </GhostButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* Guided Multi-Step Checkout Modal */}
      {checkoutOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Purchase Meal Coupon Booklets"
        >
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-line bg-paper shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
              <div>
                <h2 className="text-base font-semibold tracking-tight sm:text-lg">
                  Cafeteria Coupon Booklet Checkout
                </h2>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  {submittedRequest
                    ? `Request ${submittedRequest.request_code} submitted — Pending Accounts verification`
                    : `Step ${step} of 4 · Complete all steps including UPI screenshot upload`}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close checkout"
                onClick={() => {
                  setCheckoutOpen(false);
                  if (submittedRequest) resetCheckoutForm();
                }}
                className="rounded-full p-1.5 text-[color:var(--ink-soft)] hover:bg-paper-2 hover:text-[color:var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Stepper Progress */}
            {!submittedRequest && (
              <div className="grid grid-cols-4 gap-2 border-b border-line bg-paper-2/60 px-5 py-3 text-xs sm:px-6">
                {(
                  [
                    [1, "1. Select Booklets"],
                    [2, "2. Recipient & Delivery"],
                    [3, "3. Pay & Screenshot"],
                    [4, "4. Review & Submit"],
                  ] as const
                ).map(([s, label]) => (
                  <div
                    key={s}
                    className={cn(
                      "rounded-[10px] px-2.5 py-1.5 text-center font-medium transition",
                      step === s
                        ? "bg-[color:var(--signal)] text-white"
                        : step > s
                          ? "bg-[color:var(--signal-soft)] text-[color:var(--signal)]"
                          : "bg-paper text-[color:var(--ink-soft)]",
                    )}
                  >
                    {label}
                  </div>
                ))}
              </div>
            )}

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {submittedRequest ? (
                <div className="mx-auto max-w-xl space-y-5 py-4 text-center">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                    <Clock className="h-7 w-7" />
                  </div>
                  <div>
                    <StatusPill status="pending">{submittedRequest.overall_status}</StatusPill>
                    <h3 className="mt-3 text-xl font-semibold">Purchase Request Submitted</h3>
                    <p className="mt-1.5 text-sm text-[color:var(--ink-soft)]">
                      Your request has been saved and queued for the school’s Accounts Department to
                      verify your UPI payment screenshot against bank records. Booklets are not
                      marked paid or issued until verification is complete.
                    </p>
                  </div>

                  <div className="rounded-[16px] border border-line bg-paper-2 p-4 text-left text-sm">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div>
                        <span className="text-xs text-[color:var(--ink-soft)]">Request ID</span>
                        <div className="mono font-semibold">{submittedRequest.request_code}</div>
                      </div>
                      <div>
                        <span className="text-xs text-[color:var(--ink-soft)]">
                          Submitted (IST)
                        </span>
                        <div className="font-medium">
                          {formatIstDateTime(submittedRequest.submitted_at)}
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-[color:var(--ink-soft)]">
                          Intended Recipient
                        </span>
                        <div className="font-medium">
                          {submittedRequest.recipient_name} (Class{" "}
                          {submittedRequest.recipient_grade}-{submittedRequest.recipient_section})
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-[color:var(--ink-soft)]">
                          Total Amount Submitted
                        </span>
                        <div className="font-semibold text-[color:var(--signal)]">
                          {formatInr(submittedRequest.total_amount_inr)} (
                          {submittedRequest.total_booklets} booklets)
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-center gap-3">
                    <PrimaryButton
                      type="button"
                      onClick={() => {
                        setCheckoutOpen(false);
                        resetCheckoutForm();
                      }}
                    >
                      Done · View My Requests
                    </PrimaryButton>
                  </div>
                </div>
              ) : (
                <>
                  {/* STEP 1 — SELECT BOOKLETS */}
                  {step === 1 && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="rounded-[16px] border border-line bg-paper-2/50 p-4">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{BOOKLET_PRICING.breakfast.name}</span>
                            <input
                              type="checkbox"
                              checked={includeBreakfast}
                              onChange={(e) => {
                                setIncludeBreakfast(e.target.checked);
                                if (e.target.checked && breakfastQty < 1) setBreakfastQty(1);
                              }}
                              aria-label="Include Breakfast Booklet"
                              className="h-4 w-4 accent-[color:var(--signal)]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                title: "Breakfast Coupon Preview",
                                src: CAFETERIA_ASSETS.breakfastCoupon,
                              })
                            }
                            className="mt-3 block w-full rounded-[12px] border border-line bg-white p-2"
                          >
                            <img
                              src={CAFETERIA_ASSETS.breakfastCoupon}
                              alt="Breakfast Coupon"
                              className="mx-auto h-32 object-contain"
                            />
                          </button>
                          <div className="mt-3 flex items-center justify-between">
                            <div>
                              <div className="text-lg font-bold">₹2,080</div>
                              <div className="text-xs text-[color:var(--ink-soft)]">
                                20 coupons × ₹104
                              </div>
                            </div>
                            <div className="inline-flex items-center gap-1 rounded-[10px] border border-line bg-paper p-1">
                              <button
                                type="button"
                                disabled={!includeBreakfast || breakfastQty <= 1}
                                onClick={() => setBreakfastQty((q) => Math.max(1, q - 1))}
                                className="grid h-8 w-8 place-items-center rounded-[8px] hover:bg-paper-2 disabled:opacity-40"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-8 text-center text-sm font-semibold">
                                {includeBreakfast ? breakfastQty : 0}
                              </span>
                              <button
                                type="button"
                                disabled={!includeBreakfast}
                                onClick={() => setBreakfastQty((q) => q + 1)}
                                className="grid h-8 w-8 place-items-center rounded-[8px] hover:bg-paper-2 disabled:opacity-40"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-[16px] border border-line bg-paper-2/50 p-4">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{BOOKLET_PRICING.lunch.name}</span>
                            <input
                              type="checkbox"
                              checked={includeLunch}
                              onChange={(e) => {
                                setIncludeLunch(e.target.checked);
                                if (e.target.checked && lunchQty < 1) setLunchQty(1);
                              }}
                              aria-label="Include Lunch Booklet"
                              className="h-4 w-4 accent-[color:var(--signal)]"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                title: "Lunch Coupon Preview",
                                src: CAFETERIA_ASSETS.lunchCoupon,
                              })
                            }
                            className="mt-3 block w-full rounded-[12px] border border-line bg-white p-2"
                          >
                            <img
                              src={CAFETERIA_ASSETS.lunchCoupon}
                              alt="Lunch Coupon"
                              className="mx-auto h-32 object-contain"
                            />
                          </button>
                          <div className="mt-3 flex items-center justify-between">
                            <div>
                              <div className="text-lg font-bold">₹3,120</div>
                              <div className="text-xs text-[color:var(--ink-soft)]">
                                20 coupons × ₹156
                              </div>
                            </div>
                            <div className="inline-flex items-center gap-1 rounded-[10px] border border-line bg-paper p-1">
                              <button
                                type="button"
                                disabled={!includeLunch || lunchQty <= 1}
                                onClick={() => setLunchQty((q) => Math.max(1, q - 1))}
                                className="grid h-8 w-8 place-items-center rounded-[8px] hover:bg-paper-2 disabled:opacity-40"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="min-w-8 text-center text-sm font-semibold">
                                {includeLunch ? lunchQty : 0}
                              </span>
                              <button
                                type="button"
                                disabled={!includeLunch}
                                onClick={() => setLunchQty((q) => q + 1)}
                                className="grid h-8 w-8 place-items-center rounded-[8px] hover:bg-paper-2 disabled:opacity-40"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2 p-4">
                        <div className="text-sm">
                          Selected: <strong>{totals.totalBooklets}</strong> booklet(s) (
                          {totals.totalCoupons} total coupons)
                        </div>
                        <div className="text-xl font-bold text-[color:var(--signal)]">
                          Total Payable: {formatInr(totals.totalAmountInr)}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 2 — RECIPIENT & COLLECTION/DELIVERY PREFERENCE */}
                  {step === 2 && (
                    <div className="space-y-6">
                      <div>
                        <h3 className="text-sm font-semibold">Who is this booklet for?</h3>
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => setRecipientType("self")}
                            className={cn(
                              "flex items-start gap-3 rounded-[14px] border p-4 text-left transition",
                              recipientType === "self"
                                ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]"
                                : "border-line bg-paper-2/50 hover:bg-paper-2",
                            )}
                          >
                            <User className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--signal)]" />
                            <div>
                              <div className="text-sm font-semibold">
                                Myself / The student associated with this school account.
                              </div>
                              <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                                Uses your account’s registered student record automatically.
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setRecipientType("sibling")}
                            className={cn(
                              "flex items-start gap-3 rounded-[14px] border p-4 text-left transition",
                              recipientType === "sibling"
                                ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]"
                                : "border-line bg-paper-2/50 hover:bg-paper-2",
                            )}
                          >
                            <Users className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--signal)]" />
                            <div>
                              <div className="text-sm font-semibold">My sibling.</div>
                              <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                                Enter your sibling’s name, class, and section separately.
                              </div>
                            </div>
                          </button>
                        </div>

                        {recipientType === "self" ? (
                          <div className="mt-3 flex items-center gap-4 rounded-[14px] border border-line bg-paper-2 p-4">
                            <StudentAvatar
                              name={ctx.student?.full_name ?? ctx.accountHolderName}
                              photoUrl={ctx.student?.photo_url}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs uppercase tracking-wider text-[color:var(--ink-soft)]">
                                Registered Account Student
                              </div>
                              <div className="text-sm font-semibold">
                                {ctx.student?.full_name ?? "No linked student record"}
                              </div>
                              <div className="text-xs text-[color:var(--ink-soft)]">
                                {ctx.studentClass
                                  ? `Class ${ctx.studentClass.grade}-${ctx.studentClass.section}`
                                  : "Class unavailable"}{" "}
                                {ctx.student?.admission_no ? `· ${ctx.student.admission_no}` : ""}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-3 space-y-4 rounded-[14px] border border-line bg-paper-2 p-4">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <Field label="Sibling's Full Name" required>
                                <TextInput
                                  value={siblingFullName}
                                  onChange={(e) => setSiblingFullName(e.target.value)}
                                  placeholder="Enter sibling's full name"
                                />
                              </Field>
                              <Field label="Class" required>
                                <Select
                                  value={siblingGrade}
                                  onChange={(e) => {
                                    setSiblingGrade(e.target.value);
                                    setSiblingSection("");
                                  }}
                                >
                                  <option value="">Select Class</option>
                                  {gradeOptions.map((g) => (
                                    <option key={g} value={g}>
                                      {g === "Demo class" ? g : `Class ${g}`}
                                    </option>
                                  ))}
                                </Select>
                              </Field>
                              <Field label="Section" required>
                                {sectionsForSelectedGrade.length > 0 ? (
                                  <Select
                                    value={siblingSection}
                                    onChange={(e) => setSiblingSection(e.target.value)}
                                  >
                                    <option value="">Select Section</option>
                                    {sectionsForSelectedGrade.map((c) => (
                                      <option key={c.id} value={c.section}>
                                        Section {c.section}
                                      </option>
                                    ))}
                                  </Select>
                                ) : (
                                  <TextInput
                                    value={siblingSection}
                                    onChange={(e) => setSiblingSection(e.target.value)}
                                    placeholder="e.g. A, B, C"
                                  />
                                )}
                              </Field>
                            </div>

                            {siblingFullName.trim() && (
                              <div className="flex items-center gap-3 rounded-[12px] border border-line bg-paper p-3 text-xs">
                                <StudentAvatar
                                  name={siblingFullName}
                                  photoUrl={matchedSiblingStudent?.photo_url}
                                  size="sm"
                                />
                                <div>
                                  <div className="font-semibold">{siblingFullName}</div>
                                  <div className="text-[color:var(--ink-soft)]">
                                    {siblingGrade && siblingSection
                                      ? `Class ${siblingGrade}-${siblingSection}`
                                      : "Select class & section"}{" "}
                                    · Stored separately as sibling recipient (Account holder remains{" "}
                                    {ctx.accountHolderName})
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="border-t border-line pt-5">
                        <h3 className="text-sm font-semibold">
                          How would you like to receive the booklet?{" "}
                          <span className="text-destructive">*</span>
                        </h3>
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => setDeliveryPreference("deliver_to_student")}
                            className={cn(
                              "flex items-start gap-3 rounded-[14px] border p-4 text-left transition",
                              deliveryPreference === "deliver_to_student"
                                ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]"
                                : "border-line bg-paper-2/50 hover:bg-paper-2",
                            )}
                          >
                            <Truck className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--signal)]" />
                            <div>
                              <div className="text-sm font-semibold">
                                Please send the booklet to the student.
                              </div>
                              <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                                Accounts will dispatch verified booklets to the student's classroom.
                              </div>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeliveryPreference("collect_from_accounts")}
                            className={cn(
                              "flex items-start gap-3 rounded-[14px] border p-4 text-left transition",
                              deliveryPreference === "collect_from_accounts"
                                ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]"
                                : "border-line bg-paper-2/50 hover:bg-paper-2",
                            )}
                          >
                            <Building2 className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--signal)]" />
                            <div>
                              <div className="text-sm font-semibold">
                                The student will collect the booklet from the Accounts Department.
                              </div>
                              <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                                Student or parent collects directly from Accounts once payment is
                                verified.
                              </div>
                            </div>
                          </button>
                        </div>

                        {deliveryPreference === "deliver_to_student" && (
                          <div className="mt-3 rounded-[12px] border border-[color:var(--signal)]/35 bg-[color:var(--signal-soft)]/50 p-3 text-xs">
                            Confirmation: After payment verification, the booklet(s) will be sent to{" "}
                            <strong>
                              {recipientType === "self"
                                ? (ctx.student?.full_name ?? ctx.accountHolderName)
                                : siblingFullName || "Selected Sibling"}
                            </strong>{" "}
                            (
                            {recipientType === "self"
                              ? ctx.studentClass
                                ? `Class ${ctx.studentClass.grade}-${ctx.studentClass.section}`
                                : "—"
                              : siblingGrade && siblingSection
                                ? `Class ${siblingGrade}-${siblingSection}`
                                : "Class pending"}
                            ). Submission alone does not mark the booklet as issued.
                          </div>
                        )}

                        {deliveryPreference === "collect_from_accounts" && (
                          <div className="mt-3 rounded-[12px] border border-[color:var(--signal)]/35 bg-[color:var(--signal-soft)]/50 p-3 text-xs">
                            Note: Please ask the student to collect the booklet from the{" "}
                            <strong>Accounts Department</strong> once your status updates to{" "}
                            <strong>Ready for Collection</strong>.
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* STEP 3 — PAYMENT (SIDE-BY-SIDE ORDER + QR CODE) & MANDATORY SCREENSHOT UPLOAD */}
                  {step === 3 && (
                    <div className="space-y-6">
                      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                        {/* Left side: Selected Booklets & Amount */}
                        <div className="flex flex-col justify-between rounded-[16px] border border-line bg-paper-2 p-4 sm:p-5">
                          <div>
                            <div className="mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ink-soft)]">
                              Order Breakdown
                            </div>
                            <h3 className="mt-1 text-base font-semibold">Selected Booklets</h3>
                            <div className="mt-4 space-y-3 text-sm">
                              {totals.breakfastQty > 0 && (
                                <div className="flex items-center justify-between border-b border-line pb-2.5">
                                  <div>
                                    <div className="font-medium">Breakfast Coupon Booklet</div>
                                    <div className="text-xs text-[color:var(--ink-soft)]">
                                      {totals.breakfastQty} × ₹2,080 ({totals.breakfastQty * 20}{" "}
                                      coupons)
                                    </div>
                                  </div>
                                  <div className="font-semibold">
                                    {formatInr(totals.breakfastSubtotal)}
                                  </div>
                                </div>
                              )}
                              {totals.lunchQty > 0 && (
                                <div className="flex items-center justify-between border-b border-line pb-2.5">
                                  <div>
                                    <div className="font-medium">Lunch Coupon Booklet</div>
                                    <div className="text-xs text-[color:var(--ink-soft)]">
                                      {totals.lunchQty} × ₹3,120 ({totals.lunchQty * 20} coupons)
                                    </div>
                                  </div>
                                  <div className="font-semibold">
                                    {formatInr(totals.lunchSubtotal)}
                                  </div>
                                </div>
                              )}
                              <div className="flex items-center justify-between text-xs text-[color:var(--ink-soft)]">
                                <span>Subtotal ({totals.totalBooklets} booklets)</span>
                                <span>{formatInr(totals.totalAmountInr)}</span>
                              </div>
                            </div>
                          </div>

                          <div className="mt-5 rounded-[12px] border border-[color:var(--signal)]/35 bg-paper p-3.5">
                            <div className="text-xs text-[color:var(--ink-soft)]">
                              Total Payable Amount
                            </div>
                            <div className="text-2xl font-bold tracking-tight text-[color:var(--signal)]">
                              {formatInr(totals.totalAmountInr)}
                            </div>
                          </div>
                        </div>

                        {/* Right side: Official Payment QR Code */}
                        <div className="flex flex-col items-center rounded-[16px] border border-line bg-paper-2 p-4 text-center sm:p-5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                            <QrCode className="h-4 w-4 text-[color:var(--signal)]" /> Official
                            School Payment QR
                          </div>
                          <p className="mt-2 text-xs leading-relaxed text-[color:var(--ink-soft)]">
                            Scan the QR code using your UPI application and pay the exact amount
                            displayed below.
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                title: "Official School Payment QR Code",
                                src: CAFETERIA_ASSETS.paymentQr,
                                caption: `Amount to Pay: ${formatInr(totals.totalAmountInr)}`,
                              })
                            }
                            className="group mt-3 overflow-hidden rounded-[14px] border border-line bg-white p-2 shadow-sm"
                            title="Click to enlarge QR code"
                          >
                            <img
                              src={CAFETERIA_ASSETS.paymentQr}
                              alt="Official Chrysalis High Payment QR Code"
                              className="h-56 w-auto object-contain transition group-hover:scale-[1.02]"
                            />
                            <span className="mt-1.5 flex items-center justify-center gap-1 text-[11px] font-semibold text-[color:var(--signal)]">
                              <ZoomIn className="h-3.5 w-3.5" /> Enlarge QR Code
                            </span>
                          </button>

                          <div className="mt-3 w-full rounded-[12px] bg-[color:var(--signal)] px-4 py-2.5 text-sm font-bold text-white">
                            Amount to Pay: {formatInr(totals.totalAmountInr)}
                          </div>
                        </div>
                      </div>

                      {/* Impossible-to-miss Upload Payment Screenshot Step */}
                      <div className="rounded-[16px] border-2 border-[color:var(--signal)]/50 bg-paper p-4 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-base font-semibold">
                              Upload Payment Screenshot <span className="text-destructive">*</span>
                            </h3>
                            <p className="text-xs text-[color:var(--ink-soft)]">
                              Required before submitting. Screenshots are compressed locally in
                              browser storage for development preview; production uses centralized
                              object storage.
                            </p>
                          </div>
                          {screenshotMeta && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Attached
                            </span>
                          )}
                        </div>

                        <input
                          ref={screenshotInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/jpg,image/webp"
                          className="sr-only"
                          onChange={(e) =>
                            void handleScreenshotSelected(e.target.files?.[0] ?? null)
                          }
                        />

                        {!screenshotMeta ? (
                          <div className="mt-4 flex flex-col items-center justify-center rounded-[14px] border border-dashed border-line bg-paper-2/70 p-6 text-center">
                            <ImagePlus className="h-7 w-7 text-[color:var(--signal)]" />
                            <div className="mt-2 text-sm font-medium">
                              Upload your completed UPI transaction screenshot
                            </div>
                            <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                              PNG, JPG, JPEG, or WebP · Max 5 MB
                            </div>
                            <div className="mt-3">
                              <PrimaryButton
                                type="button"
                                loading={uploadingProof}
                                onClick={() => screenshotInputRef.current?.click()}
                              >
                                <ImagePlus className="h-4 w-4" /> Choose Payment Screenshot
                              </PrimaryButton>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-4 flex flex-col gap-4 rounded-[14px] border border-line bg-paper-2 p-4 sm:flex-row sm:items-center">
                            {screenshotPreview && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightbox({
                                    title: "Uploaded Payment Screenshot",
                                    src: screenshotPreview,
                                    caption: `${screenshotMeta.file_name} · Uploaded ${formatIstDateTime(screenshotMeta.uploaded_at)}`,
                                  })
                                }
                                className="shrink-0 overflow-hidden rounded-[10px] border border-line bg-white p-1"
                              >
                                <img
                                  src={screenshotPreview}
                                  alt="Payment screenshot preview"
                                  className="h-24 w-24 object-contain"
                                />
                              </button>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="truncate text-sm font-semibold">
                                {screenshotMeta.file_name}
                              </div>
                              <div className="text-xs text-[color:var(--ink-soft)]">
                                Uploaded: {formatIstDateTime(screenshotMeta.uploaded_at)} · Stored
                                size:{" "}
                                {Math.max(1, Math.round(screenshotMeta.stored_size_bytes / 1024))}{" "}
                                KB
                              </div>
                              <div className="flex flex-wrap gap-2 pt-1">
                                <GhostButton
                                  type="button"
                                  onClick={() => screenshotInputRef.current?.click()}
                                  disabled={uploadingProof}
                                >
                                  <RefreshCw className="h-3.5 w-3.5" /> Replace
                                </GhostButton>
                                <GhostButton type="button" onClick={handleRemoveScreenshot}>
                                  <Trash2 className="h-3.5 w-3.5" /> Remove
                                </GhostButton>
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <Field label="UPI Transaction Reference / UTR Number (Optional)">
                            <TextInput
                              value={upiReference}
                              onChange={(e) => setUpiReference(e.target.value)}
                              placeholder="e.g. 419082331094"
                            />
                          </Field>
                          <Field label="Payment Date & Time (Optional)">
                            <TextInput
                              type="datetime-local"
                              value={paymentReportedAt}
                              onChange={(e) => setPaymentReportedAt(e.target.value)}
                            />
                          </Field>
                        </div>

                        {/* Payment Verification Warning */}
                        <div className="mt-4 flex items-start gap-2.5 rounded-[12px] border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-[color:var(--ink)]">
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span>{PAYMENT_VERIFICATION_WARNING}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 4 — FINAL REVIEW AND CONFIRMATION */}
                  {step === 4 && (
                    <div className="space-y-5">
                      <div className="rounded-[16px] border border-line bg-paper-2 p-5">
                        <div className="mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ink-soft)]">
                          Final Order Review
                        </div>
                        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">Account Holder</dt>
                            <dd className="font-semibold">{ctx.accountHolderName}</dd>
                          </div>
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">
                              Intended Booklet Recipient
                            </dt>
                            <dd className="font-semibold">
                              {recipientType === "self"
                                ? (ctx.student?.full_name ?? ctx.accountHolderName)
                                : siblingFullName}
                              {recipientType === "sibling" && (
                                <span className="ml-1.5 rounded-full border border-line bg-paper px-2 py-0.5 text-[11px]">
                                  Sibling
                                </span>
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">
                              Recipient Class & Section
                            </dt>
                            <dd className="font-medium">
                              {recipientType === "self"
                                ? ctx.studentClass
                                  ? `Class ${ctx.studentClass.grade}-${ctx.studentClass.section}`
                                  : "—"
                                : `Class ${siblingGrade}-${siblingSection}`}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">
                              Delivery / Collection Preference
                            </dt>
                            <dd className="font-medium">
                              {deliveryPreference === "deliver_to_student"
                                ? "Send the booklet to the student"
                                : "Collect the booklet from the Accounts Department"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">
                              Breakfast Booklet Quantity
                            </dt>
                            <dd className="font-medium">
                              {totals.breakfastQty} ({formatInr(totals.breakfastSubtotal)})
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">
                              Lunch Booklet Quantity
                            </dt>
                            <dd className="font-medium">
                              {totals.lunchQty} ({formatInr(totals.lunchSubtotal)})
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">
                              Total Booklets & Payable
                            </dt>
                            <dd className="text-base font-bold text-[color:var(--signal)]">
                              {totals.totalBooklets} booklets · {formatInr(totals.totalAmountInr)}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-xs text-[color:var(--ink-soft)]">
                              Payment Screenshot & Reference
                            </dt>
                            <dd className="font-medium">
                              {screenshotMeta
                                ? `Attached (${screenshotMeta.file_name})`
                                : "Missing"}
                              {upiReference.trim() ? ` · UTR: ${upiReference.trim()}` : ""}
                            </dd>
                          </div>
                        </dl>
                      </div>

                      <div className="flex items-start gap-2.5 rounded-[12px] border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs leading-relaxed">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>{PAYMENT_VERIFICATION_WARNING}</span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer Controls */}
            {!submittedRequest && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-paper-2/60 px-5 py-3.5 sm:px-6">
                <div>
                  {step > 1 && (
                    <GhostButton
                      type="button"
                      onClick={() => setStep((s) => (s - 1) as CheckoutStep)}
                    >
                      <ArrowLeft className="h-4 w-4" /> Back
                    </GhostButton>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right text-xs">
                    <span className="text-[color:var(--ink-soft)]">Total: </span>
                    <span className="text-sm font-bold text-[color:var(--signal)]">
                      {formatInr(totals.totalAmountInr)}
                    </span>
                  </div>

                  {step === 1 && (
                    <PrimaryButton
                      type="button"
                      disabled={totals.totalBooklets < 1}
                      onClick={() => setStep(2)}
                    >
                      Continue to Recipient <ArrowRight className="h-4 w-4" />
                    </PrimaryButton>
                  )}
                  {step === 2 && (
                    <PrimaryButton
                      type="button"
                      onClick={() => {
                        if (validateStep2()) setStep(3);
                      }}
                    >
                      Continue to Payment <ArrowRight className="h-4 w-4" />
                    </PrimaryButton>
                  )}
                  {step === 3 && (
                    <PrimaryButton
                      type="button"
                      onClick={() => {
                        if (!screenshotMeta) {
                          toast.error(
                            "Please upload your UPI payment screenshot before continuing.",
                          );
                          return;
                        }
                        setStep(4);
                      }}
                    >
                      Review Order <ArrowRight className="h-4 w-4" />
                    </PrimaryButton>
                  )}
                  {step === 4 && (
                    <PrimaryButton
                      type="button"
                      loading={submitMut.isPending}
                      onClick={() => submitMut.mutate()}
                    >
                      <PackageCheck className="h-4 w-4" /> Submit Booklet Purchase Request
                    </PrimaryButton>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Request Details Modal */}
      {activeDetailRequest &&
        (() => {
          const detailStatusLabel = getStudentFacingStatusLabel(activeDetailRequest);
          const detailRem = getCafeteriaRemainingQuantities(activeDetailRequest);
          const visibleHistory = getStudentVisibleActivityHistory(
            activeDetailRequest.activity_history,
          );
          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
              role="dialog"
              aria-modal="true"
              aria-label={`Details for ${activeDetailRequest.request_code}`}
            >
              <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[20px] border border-line bg-paper p-5 shadow-2xl sm:p-6">
                <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <div className="mono text-xs text-[color:var(--ink-soft)]">
                      {activeDetailRequest.request_code}
                    </div>
                    <h3 className="text-lg font-semibold">Cafeteria Booklet Request</h3>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <StatusPill status={statusTone(detailStatusLabel)}>
                        {detailStatusLabel}
                      </StatusPill>
                      <StatusPill
                        status={
                          activeDetailRequest.payment_status === "verified"
                            ? "published"
                            : activeDetailRequest.payment_status === "rejected"
                              ? "declined"
                              : "pending"
                        }
                      >
                        {activeDetailRequest.payment_status === "verified"
                          ? "Payment Verified"
                          : activeDetailRequest.payment_status === "rejected"
                            ? "Payment Rejected"
                            : "Awaiting Verification"}
                      </StatusPill>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close request details"
                    onClick={() => setDetailRequest(null)}
                    className="rounded-full p-1 hover:bg-paper-2"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">Account Holder</div>
                    <div className="font-medium">{activeDetailRequest.account_holder_name}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">Intended Recipient</div>
                    <div className="font-medium">
                      {activeDetailRequest.recipient_name} (Class{" "}
                      {activeDetailRequest.recipient_grade}-{activeDetailRequest.recipient_section})
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">
                      Booklets Ordered & Remaining
                    </div>
                    <div className="space-y-0.5 text-xs">
                      {activeDetailRequest.breakfast_qty > 0 && (
                        <div>
                          Breakfast: <strong>{activeDetailRequest.breakfast_qty}</strong> ordered ·{" "}
                          {activeDetailRequest.breakfast_issued_qty} issued/delivered ·{" "}
                          <strong>{detailRem.breakfastRemaining}</strong> remaining
                        </div>
                      )}
                      {activeDetailRequest.lunch_qty > 0 && (
                        <div>
                          Lunch: <strong>{activeDetailRequest.lunch_qty}</strong> ordered ·{" "}
                          {activeDetailRequest.lunch_issued_qty} issued/delivered ·{" "}
                          <strong>{detailRem.lunchRemaining}</strong> remaining
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">Total Payable</div>
                    <div className="font-semibold text-[color:var(--signal)]">
                      {formatInr(activeDetailRequest.total_amount_inr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">Delivery Preference</div>
                    <div>
                      {activeDetailRequest.delivery_preference === "deliver_to_student"
                        ? "Send to student"
                        : "Collect from Accounts Department"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">
                      Submitted & Updated (IST)
                    </div>
                    <div className="text-xs">
                      <div>Submitted: {formatIstDateTime(activeDetailRequest.submitted_at)}</div>
                      <div className="text-[color:var(--ink-soft)]">
                        Last updated: {formatIstDateTime(activeDetailRequest.updated_at)}
                      </div>
                    </div>
                  </div>
                </div>

                {activeDetailRequest.payment_status === "rejected" &&
                  activeDetailRequest.payment_rejection_reason && (
                    <div className="mt-4 rounded-[12px] border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive">
                      <strong>Rejection reason:</strong>{" "}
                      {activeDetailRequest.payment_rejection_reason}
                    </div>
                  )}

                {activeDetailRequest.screenshot && (
                  <div className="mt-4 rounded-[12px] border border-line bg-paper-2 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        Payment Screenshot: {activeDetailRequest.screenshot.file_name}
                      </span>
                      {resolveScreenshotPreviewUrl(activeDetailRequest.screenshot) && (
                        <GhostButton
                          type="button"
                          onClick={() => {
                            const url = resolveScreenshotPreviewUrl(activeDetailRequest.screenshot);
                            if (url) {
                              setLightbox({
                                title: `Payment Screenshot · ${activeDetailRequest.request_code}`,
                                src: url,
                              });
                            }
                          }}
                        >
                          <Receipt className="h-3.5 w-3.5" /> View Screenshot
                        </GhostButton>
                      )}
                    </div>
                    {activeDetailRequest.upi_reference && (
                      <div className="mt-1 text-[color:var(--ink-soft)]">
                        UTR / Ref: {activeDetailRequest.upi_reference}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-4">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                    Activity History
                  </div>
                  <div className="space-y-2">
                    {visibleHistory.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-[10px] border border-line bg-paper-2 p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">{log.action}</span>
                          <span className="text-[color:var(--ink-soft)]">
                            {formatIstDateTime(log.timestamp)}
                          </span>
                        </div>
                        {(log.previous_status || log.new_status) && (
                          <div className="mt-1 text-[11px] font-medium text-[color:var(--signal)]">
                            {log.previous_status ? `${log.previous_status} → ` : ""}
                            {log.new_status ?? ""}
                          </div>
                        )}
                        <p className="mt-1 text-[color:var(--ink-soft)]">{log.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {activeDetailRequest.payment_status === "awaiting_verification" &&
                  activeDetailRequest.overall_status !== "Cancelled" && (
                    <div className="mt-5 flex justify-end border-t border-line pt-4">
                      <GhostButton
                        type="button"
                        disabled={cancelMut.isPending}
                        onClick={() => cancelMut.mutate(activeDetailRequest.id)}
                      >
                        Cancel Request
                      </GhostButton>
                    </div>
                  )}
              </div>
            </div>
          );
        })()}

      {/* Enlarge Image Lightbox */}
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

export function StudentAvatar({
  name,
  photoUrl,
  size = "sm",
}: {
  name: string;
  photoUrl?: string | null;
  size?: "sm" | "md";
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const dim = size === "md" ? "h-12 w-12 text-sm" : "h-8 w-8 text-[11px]";

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        className={cn(dim, "shrink-0 rounded-full border border-line object-cover")}
      />
    );
  }
  return (
    <div
      className={cn(
        dim,
        "grid shrink-0 place-items-center rounded-full border border-line bg-[color:var(--signal-soft)] font-semibold text-[color:var(--signal)]",
      )}
    >
      {initials || "ST"}
    </div>
  );
}

function statusTone(status: string): string {
  switch (status) {
    case "Issued":
    case "Issued / Completed":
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
