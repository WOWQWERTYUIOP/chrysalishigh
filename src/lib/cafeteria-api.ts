import { erpRepo } from "@/lib/storage/repository";
import { makeUuid, ORG_ID } from "@/lib/storage/seed";
import { hasRolePermission } from "@/lib/permissions";
import { resolveBranchScope } from "@/lib/staff-teacher-api";
import type {
  AppRole,
  CafeteriaActivityLog,
  CafeteriaBookletIssuanceRecord,
  CafeteriaBookletLineItem,
  CafeteriaBookletProduct,
  CafeteriaBookletPurchaseRequest,
  CafeteriaDeliveryPreference,
  CafeteriaMealType,
  CafeteriaPaymentScreenshotMeta,
  CafeteriaRecipientType,
  ClassRow,
  StudentRow,
} from "@/lib/storage/types";

export function subscribeCafeteriaUpdates(callback: () => void): () => void {
  return erpRepo.subscribeDatabase(callback);
}

export function getCafeteriaRemainingQuantities(
  req: Pick<
    CafeteriaBookletPurchaseRequest,
    "breakfast_qty" | "breakfast_issued_qty" | "lunch_qty" | "lunch_issued_qty"
  >,
) {
  const breakfastRemaining = Math.max(0, req.breakfast_qty - req.breakfast_issued_qty);
  const lunchRemaining = Math.max(0, req.lunch_qty - req.lunch_issued_qty);
  return {
    breakfastRemaining,
    lunchRemaining,
    totalRemaining: breakfastRemaining + lunchRemaining,
  };
}

export function getStudentFacingStatusLabel(
  req: Pick<
    CafeteriaBookletPurchaseRequest,
    "overall_status" | "payment_status" | "delivery_preference" | "issuance_status"
  >,
): string {
  if (req.overall_status === "Cancelled") return "Cancelled";
  if (req.payment_status === "rejected" || req.overall_status === "Payment Rejected") {
    return "Payment Rejected";
  }
  if (req.payment_status === "awaiting_verification") {
    return "Awaiting Verification";
  }
  if (req.issuance_status === "partially_issued" || req.overall_status === "Partially Issued") {
    return "Partially Issued";
  }
  if (req.delivery_preference === "deliver_to_student") {
    if (
      req.issuance_status === "issued" ||
      req.overall_status === "Delivered to Student" ||
      req.overall_status === "Issued"
    ) {
      return "Delivered to Student";
    }
    if (req.overall_status === "Out for Delivery") {
      return "Out for Delivery";
    }
    return "Payment Verified — Awaiting Delivery";
  }
  if (req.issuance_status === "issued" || req.overall_status === "Issued") {
    return "Issued / Completed";
  }
  return "Ready for Collection";
}

export function getStudentVisibleActivityHistory(
  logs: CafeteriaActivityLog[] | undefined,
): CafeteriaActivityLog[] {
  if (!Array.isArray(logs)) return [];
  return logs.filter((entry) => !entry.is_internal);
}

export const CAFETERIA_ASSETS = {
  breakfastCoupon: "/assets/aistudio/image_f2cf4882.png",
  lunchCoupon: "/assets/aistudio/image_d92eea5e.png",
  paymentQr: "/assets/aistudio/image_3b776a55.png",
} as const;

export const BOOKLET_PRICING = {
  breakfast: {
    id: "booklet-breakfast" as const,
    name: "Breakfast Coupon Booklet",
    singleCouponPriceInr: 104,
    couponsPerBooklet: 20,
    bookletPriceInr: 2080,
  },
  lunch: {
    id: "booklet-lunch" as const,
    name: "Lunch Coupon Booklet",
    singleCouponPriceInr: 156,
    couponsPerBooklet: 20,
    bookletPriceInr: 3120,
  },
} as const;

export const WHOLE_YEAR_PASS_INFO = [
  {
    id: "annual-breakfast-pass",
    title: "Whole-Year Breakfast Pass",
    badge: "Contact Accounts",
    message:
      "Interested in a whole-year meal pass? Please contact the Accounts Department for pricing, eligibility and further details.",
    accent: "amber" as const,
  },
  {
    id: "annual-lunch-pass",
    title: "Whole-Year Lunch Pass",
    badge: "Contact Accounts",
    message:
      "Interested in a whole-year meal pass? Please contact the Accounts Department for pricing, eligibility and further details.",
    accent: "rose" as const,
  },
] as const;

export const PAYMENT_VERIFICATION_WARNING =
  "All payment submissions are subject to verification by the school's Accounts Department. Payment screenshots and transaction details may be checked against the school's bank records. Altered, misleading or duplicate payment evidence may result in rejection of the request.";

export const cafeteriaQk = {
  products: ["cafeteria", "products"] as const,
  myPurchases: (userId?: string | null) => ["cafeteria", "my-purchases", userId ?? "anon"] as const,
  staffPurchases: (userId?: string | null, branchId?: string | null) =>
    ["cafeteria", "staff-purchases", userId ?? "anon", branchId ?? "all"] as const,
  issuances: (userId?: string | null, branchId?: string | null) =>
    ["cafeteria", "issuances", userId ?? "anon", branchId ?? "all"] as const,
  accountContext: (userId?: string | null) =>
    ["cafeteria", "account-context", userId ?? "anon"] as const,
};

/* ---------------- Dynamic Pricing Calculation ---------------- */

export function calculateBookletOrderTotals(input: {
  includeBreakfast: boolean;
  breakfastQty: number;
  includeLunch: boolean;
  lunchQty: number;
}) {
  const bQty = input.includeBreakfast ? Math.max(1, Math.floor(input.breakfastQty || 1)) : 0;
  const lQty = input.includeLunch ? Math.max(1, Math.floor(input.lunchQty || 1)) : 0;
  const breakfastSubtotal = bQty * BOOKLET_PRICING.breakfast.bookletPriceInr;
  const lunchSubtotal = lQty * BOOKLET_PRICING.lunch.bookletPriceInr;
  const totalBooklets = bQty + lQty;
  const totalAmountInr = breakfastSubtotal + lunchSubtotal;

  return {
    breakfastQty: bQty,
    breakfastSubtotal,
    lunchQty: lQty,
    lunchSubtotal,
    totalBooklets,
    totalCoupons: totalBooklets * 20,
    totalAmountInr,
  };
}

/* ---------------- IST Timestamp Formatting ---------------- */

export function formatIstDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d)} IST`;
}

export function formatIstDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatIstTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d)} IST`;
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString("en-IN")}`;
}

/* ---------------- Quota-Safe Payment Screenshot Handling ---------------- */

const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error(`Unable to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

async function compressImageDataUrl(
  rawDataUrl: string,
  mimeType: string,
): Promise<{ dataUrl: string; outMime: string }> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return { dataUrl: rawDataUrl, outMime: mimeType };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || maxDim) * scale));
      const h = Math.max(1, Math.round((img.height || maxDim) * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve({ dataUrl: rawDataUrl, outMime: mimeType });
        return;
      }
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL("image/jpeg", 0.78);
      if (compressed && compressed.length < rawDataUrl.length) {
        resolve({ dataUrl: compressed, outMime: "image/jpeg" });
      } else {
        resolve({ dataUrl: rawDataUrl, outMime: mimeType });
      }
    };
    img.onerror = () => resolve({ dataUrl: rawDataUrl, outMime: mimeType });
    img.src = rawDataUrl;
  });
}

/**
 * Compresses image screenshots cleanly before persisting to the repository's localStorage
 * proof vault so large screenshots do not exhaust browser localStorage quota.
 */
export async function uploadCafeteriaPaymentScreenshot(file: File): Promise<{
  meta: CafeteriaPaymentScreenshotMeta;
  previewUrl: string;
}> {
  if (
    !ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase()) &&
    !/\.(png|jpe?g|webp)$/i.test(file.name)
  ) {
    throw new Error("Please upload a valid payment screenshot image (PNG, JPG, JPEG, or WebP).");
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error("Screenshot file exceeds 5 MB. Please upload a smaller image.");
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const { dataUrl, outMime } = await compressImageDataUrl(rawDataUrl, file.type || "image/png");

  if (dataUrl.length > 900_000) {
    throw new Error(
      "Compressed screenshot is still too large for browser localStorage. Please crop or upload a smaller screenshot.",
    );
  }

  const stored = erpRepo.saveStoredDataUrl({
    fileName: file.name,
    mimeType: outMime,
    originalSizeBytes: file.size,
    dataUrl,
    folder: "cafeteria-proofs",
  });

  return {
    meta: {
      storage_key: stored.storage_key,
      file_name: file.name,
      mime_type: outMime,
      original_size_bytes: file.size,
      stored_size_bytes: stored.stored_size_bytes,
      uploaded_at: new Date().toISOString(),
    },
    previewUrl: dataUrl,
  };
}

export function resolveScreenshotPreviewUrl(
  meta: CafeteriaPaymentScreenshotMeta | null | undefined,
): string | null {
  if (!meta) return null;
  return erpRepo.getStoredFileUrl(meta.storage_key);
}

export function removeUploadedScreenshot(storageKey: string | null | undefined) {
  erpRepo.removeStoredFile(storageKey);
}

/* ---------------- Account, Student & Class Helpers ---------------- */

export function listBookletProducts(): CafeteriaBookletProduct[] {
  const db = erpRepo.getDatabase();
  return (db.tables.cafeteria_booklet_products ?? []).filter((p) => p.active);
}

export function getActiveCafeteriaAccountContext(userId?: string | null) {
  const db = erpRepo.getDatabase();
  const session = erpRepo.getSession();
  const effectiveUserId = userId ?? session?.user.id ?? null;

  const userRecord = effectiveUserId
    ? (db.users.find((u) => u.id === effectiveUserId) ?? null)
    : null;
  const profile = effectiveUserId ? erpRepo.getProfile(effectiveUserId) : null;

  let student: StudentRow | null = null;
  if (effectiveUserId) {
    student =
      db.tables.students.find((s) => s.user_id === effectiveUserId) ??
      (profile?.student_id
        ? (db.tables.students.find((s) => s.id === profile.student_id) ?? null)
        : null);
  }

  const branchId = student?.campus_id ?? profile?.campus_id ?? db.tables.campuses[0]?.id ?? "";
  const branchClasses: ClassRow[] = (db.tables.classes ?? [])
    .filter((c) => c.campus_id === branchId)
    .sort((a, b) => a.grade.localeCompare(b.grade) || a.section.localeCompare(b.section));

  const studentClass = student
    ? (db.tables.classes.find((c) => c.id === student.class_id) ?? null)
    : null;

  const branchClassIds = new Set(branchClasses.map((c) => c.id));
  const classBranchMap = new Map((db.tables.classes ?? []).map((c) => [c.id, c.campus_id]));

  return {
    userId: effectiveUserId,
    accountHolderName:
      profile?.full_name ?? student?.full_name ?? userRecord?.email ?? "Student Account",
    accountHolderEmail: userRecord?.email ?? session?.user.email ?? "",
    branchId,
    student,
    studentClass,
    branchClasses,
    branchStudents: (db.tables.students ?? []).filter((s) => {
      if (s.status && s.status !== "active") return false;
      const sb = s.campus_id ?? classBranchMap.get(s.class_id);
      if (sb) return sb === branchId;
      return branchClassIds.has(s.class_id);
    }),
  };
}

export function resolveStudentPhoto(studentId: string | null | undefined): string | null {
  if (!studentId) return null;
  const db = erpRepo.getDatabase();
  return db.tables.students.find((s) => s.id === studentId)?.photo_url ?? null;
}

/* ---------------- Student / Parent Purchase Workflows ---------------- */

export function listMyCafeteriaPurchases(
  accountUserId: string | null | undefined,
): CafeteriaBookletPurchaseRequest[] {
  if (!accountUserId) return [];
  const db = erpRepo.getDatabase();
  return (db.tables.cafeteria_booklet_purchases ?? [])
    .filter((p) => p.account_user_id === accountUserId)
    .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
}

export interface SubmitCafeteriaPurchaseInput {
  accountUserId: string;
  includeBreakfast: boolean;
  breakfastQty: number;
  includeLunch: boolean;
  lunchQty: number;
  recipientType: CafeteriaRecipientType;
  siblingFullName?: string;
  siblingClassId?: string;
  siblingGrade?: string;
  siblingSection?: string;
  deliveryPreference: CafeteriaDeliveryPreference;
  screenshot: CafeteriaPaymentScreenshotMeta;
  upiReference?: string;
  paymentReportedAt?: string | null;
  createdAt?: string;
}

export function submitCafeteriaBookletPurchase(
  input: SubmitCafeteriaPurchaseInput,
): CafeteriaBookletPurchaseRequest {
  if (!input.accountUserId) {
    throw new Error("You must be signed in to submit a cafeteria booklet purchase request.");
  }
  const totals = calculateBookletOrderTotals({
    includeBreakfast: input.includeBreakfast,
    breakfastQty: input.breakfastQty,
    includeLunch: input.includeLunch,
    lunchQty: input.lunchQty,
  });
  if (totals.totalBooklets < 1 || totals.totalAmountInr <= 0) {
    throw new Error("Please select at least 1 Breakfast or Lunch coupon booklet.");
  }
  if (!input.screenshot || !input.screenshot.storage_key) {
    throw new Error("Payment screenshot upload is mandatory before submitting.");
  }
  if (!input.deliveryPreference) {
    throw new Error("Please choose how you would like to receive the booklet.");
  }

  const db = erpRepo.getDatabase();
  const ctx = getActiveCafeteriaAccountContext(input.accountUserId);

  let recipientStudentId: string | null = null;
  let recipientName = "";
  let recipientClassId: string | null = null;
  let recipientGrade = "";
  let recipientSection = "";
  let recipientPhotoUrl: string | null = null;
  let siblingDetails: CafeteriaBookletPurchaseRequest["sibling_details"] = null;

  if (input.recipientType === "self") {
    if (!ctx.student) {
      throw new Error(
        "No student profile is linked to this account. Please select 'My sibling' or contact school admin.",
      );
    }
    recipientStudentId = ctx.student.id;
    recipientName = ctx.student.full_name;
    recipientClassId = ctx.student.class_id;
    recipientGrade = ctx.studentClass?.grade ?? "—";
    recipientSection = ctx.studentClass?.section ?? "—";
    recipientPhotoUrl = ctx.student.photo_url ?? null;
  } else {
    const sibName = (input.siblingFullName ?? "").trim();
    if (!sibName) {
      throw new Error("Sibling's full name is required.");
    }
    const matchedClass = input.siblingClassId
      ? (db.tables.classes.find((c) => c.id === input.siblingClassId) ?? null)
      : null;
    if (matchedClass && matchedClass.campus_id !== ctx.branchId) {
      throw new Error("Selected sibling class does not belong to your branch.");
    }
    const grade = (matchedClass?.grade ?? input.siblingGrade ?? "").trim();
    const section = (matchedClass?.section ?? input.siblingSection ?? "").trim();
    if (!grade || !section) {
      throw new Error("Sibling's class and section are required.");
    }

    // Match an existing active sibling record in the same branch ONLY for optional existing photo lookup.
    const existingSibling = db.tables.students.find((s) => {
      if (s.status && s.status !== "active") return false;
      const sb = s.campus_id ?? db.tables.classes.find((c) => c.id === s.class_id)?.campus_id;
      if (sb && sb !== ctx.branchId) return false;
      return (
        s.full_name.trim().toLowerCase() === sibName.toLowerCase() &&
        (!matchedClass || s.class_id === matchedClass.id)
      );
    });

    recipientStudentId = existingSibling?.id ?? null;
    recipientName = sibName;
    recipientClassId = matchedClass?.id ?? existingSibling?.class_id ?? null;
    recipientGrade = grade;
    recipientSection = section;
    recipientPhotoUrl = existingSibling?.photo_url ?? null;
    siblingDetails = {
      full_name: sibName,
      class_id: recipientClassId,
      grade,
      section,
    };
  }

  const duplicateSubmission = (db.tables.cafeteria_booklet_purchases ?? []).find(
    (p) =>
      p.account_user_id === input.accountUserId &&
      p.overall_status !== "Cancelled" &&
      p.screenshot?.storage_key === input.screenshot.storage_key,
  );
  if (duplicateSubmission) {
    throw new Error(
      `This payment screenshot was already submitted under request ${duplicateSubmission.request_code}. Upload a new payment proof for a separate order.`,
    );
  }

  const items: CafeteriaBookletLineItem[] = [];
  if (totals.breakfastQty > 0) {
    items.push({
      product_id: BOOKLET_PRICING.breakfast.id,
      meal_type: "breakfast",
      product_name: BOOKLET_PRICING.breakfast.name,
      unit_price_inr: BOOKLET_PRICING.breakfast.bookletPriceInr,
      coupons_per_booklet: BOOKLET_PRICING.breakfast.couponsPerBooklet,
      quantity_ordered: totals.breakfastQty,
      subtotal_inr: totals.breakfastSubtotal,
      quantity_issued: 0,
      quantity_remaining: totals.breakfastQty,
    });
  }
  if (totals.lunchQty > 0) {
    items.push({
      product_id: BOOKLET_PRICING.lunch.id,
      meal_type: "lunch",
      product_name: BOOKLET_PRICING.lunch.name,
      unit_price_inr: BOOKLET_PRICING.lunch.bookletPriceInr,
      coupons_per_booklet: BOOKLET_PRICING.lunch.couponsPerBooklet,
      quantity_ordered: totals.lunchQty,
      subtotal_inr: totals.lunchSubtotal,
      quantity_issued: 0,
      quantity_remaining: totals.lunchQty,
    });
  }

  const now = new Date().toISOString();
  const branchCode = db.tables.campuses.find((b) => b.id === ctx.branchId)?.code ?? "CHV";
  const maxSeq = (db.tables.cafeteria_booklet_purchases ?? []).reduce((max, p) => {
    const m = /-(\d+)$/.exec(p.request_code ?? "");
    const n = m ? Number(m[1]) : 0;
    return Number.isFinite(n) && n > max ? n : max;
  }, 1002);
  const seq = maxSeq + 1;
  const requestCode = `${branchCode}-CAF-${new Date().getFullYear()}-${seq}`;

  const purchase: CafeteriaBookletPurchaseRequest = {
    id: makeUuid(),
    request_code: requestCode,
    organisation_id: ORG_ID,
    branch_id: ctx.branchId,
    academic_year: db.organisation.academic_year || "2026-27",
    account_user_id: input.accountUserId,
    account_holder_name: ctx.accountHolderName,
    account_holder_email: ctx.accountHolderEmail,
    account_student_id: ctx.student?.id ?? null,
    recipient_type: input.recipientType,
    recipient_student_id: recipientStudentId,
    recipient_name: recipientName,
    recipient_class_id: recipientClassId,
    recipient_grade: recipientGrade,
    recipient_section: recipientSection,
    recipient_photo_url: recipientPhotoUrl,
    sibling_details: siblingDetails,
    items,
    breakfast_qty: totals.breakfastQty,
    breakfast_amount_inr: totals.breakfastSubtotal,
    lunch_qty: totals.lunchQty,
    lunch_amount_inr: totals.lunchSubtotal,
    total_booklets: totals.totalBooklets,
    total_amount_inr: totals.totalAmountInr,
    delivery_preference: input.deliveryPreference,
    payment_method: "UPI QR",
    upi_reference: (input.upiReference ?? "").trim(),
    payment_reported_at: input.paymentReportedAt || null,
    screenshot: input.screenshot,
    created_at: input.createdAt ?? now,
    screenshot_uploaded_at: input.screenshot.uploaded_at ?? now,
    submitted_at: now,
    verified_at: null,
    updated_at: now,
    overall_status: "Submitted — Awaiting Verification",
    payment_status: "awaiting_verification",
    payment_reviewed_by_user_id: null,
    payment_reviewed_by_name: null,
    payment_rejection_reason: null,
    issuance_status: "not_issued",
    breakfast_issued_qty: 0,
    lunch_issued_qty: 0,
    activity_history: [
      {
        id: makeUuid(),
        timestamp: now,
        actor_user_id: input.accountUserId,
        actor_name: ctx.accountHolderName,
        action: "Purchase Request Submitted",
        new_status: "Submitted — Awaiting Verification",
        quantity_summary: `Breakfast: ${totals.breakfastQty}, Lunch: ${totals.lunchQty}`,
        fulfilment_detail:
          input.deliveryPreference === "deliver_to_student"
            ? "Preference: Send to student"
            : "Preference: Collect from Accounts Department",
        detail: `Requested ${totals.breakfastQty} Breakfast + ${totals.lunchQty} Lunch booklet(s) (${formatInr(totals.totalAmountInr)}) for ${recipientName} (${recipientGrade}-${recipientSection}). Preference: ${input.deliveryPreference === "deliver_to_student" ? "Send to student" : "Collect from Accounts"}. Awaiting Accounts verification.`,
      },
    ],
  };

  erpRepo.updateDatabase((state) => {
    state.tables.cafeteria_booklet_purchases.unshift(purchase);
    state.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: ctx.branchId,
      user_id: null,
      target_roles: ["campus_admin", "system_admin"],
      category: "admin",
      title: `New Cafeteria Booklet Request (${purchase.request_code})`,
      message: `${ctx.accountHolderName} submitted ${formatInr(purchase.total_amount_inr)} for ${recipientName} (${recipientGrade}-${recipientSection}). Payment awaiting verification.`,
      link_to: "/staff-portal/cafeteria-booklets",
      read_by: [],
      created_at: now,
    });
  });

  return purchase;
}

export function cancelMyCafeteriaPurchase(
  purchaseId: string,
  accountUserId: string,
  actorName: string,
) {
  const now = new Date().toISOString();
  erpRepo.updateDatabase((state) => {
    const req = state.tables.cafeteria_booklet_purchases.find(
      (p) => p.id === purchaseId && p.account_user_id === accountUserId,
    );
    if (!req) throw new Error("Purchase request not found.");
    if (req.payment_status !== "awaiting_verification") {
      throw new Error("Only requests awaiting payment verification can be cancelled.");
    }
    const previousStatus = req.overall_status;
    req.overall_status = "Cancelled";
    req.updated_at = now;
    req.activity_history.unshift({
      id: makeUuid(),
      timestamp: now,
      actor_user_id: accountUserId,
      actor_name: actorName,
      action: "Request Cancelled",
      previous_status: previousStatus,
      new_status: "Cancelled",
      detail: "Cancelled by the account holder prior to verification.",
    });
  });
}

/* ---------------- Staff Portal: Verification & Booklet Issuance ---------------- */

function assertCafeteriaAdminAccess(
  userId: string | null | undefined,
  roles: AppRole[],
  branchId?: string | null,
) {
  if (!userId) {
    throw new Error("Authentication required.");
  }
  if (!hasRolePermission(roles, "manage_cafeteria_booklets")) {
    throw new Error(
      "Access denied: Accounts / Cafeteria Booklet verification permission is required.",
    );
  }
  if (branchId && !erpRepo.canAccessBranch(userId, branchId)) {
    throw new Error("Access denied: You are not authorized for this school branch.");
  }
}

export function listStaffCafeteriaPurchases(opts: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
}): CafeteriaBookletPurchaseRequest[] {
  assertCafeteriaAdminAccess(opts.userId, opts.roles);
  const db = erpRepo.getDatabase();
  const scope = resolveBranchScope(opts.userId, opts.branchId);

  return (db.tables.cafeteria_booklet_purchases ?? [])
    .filter((p) => scope === null || scope.includes(p.branch_id))
    .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
}

export function listBookletIssuanceRecords(opts: {
  userId?: string | null;
  roles: AppRole[];
  branchId?: string | null;
  purchaseId?: string;
}): CafeteriaBookletIssuanceRecord[] {
  assertCafeteriaAdminAccess(opts.userId, opts.roles);
  const db = erpRepo.getDatabase();
  const scope = resolveBranchScope(opts.userId, opts.branchId);

  return (db.tables.cafeteria_booklet_issuances ?? [])
    .filter((r) => {
      if (scope !== null && !scope.includes(r.branch_id)) return false;
      if (opts.purchaseId && r.purchase_id !== opts.purchaseId) return false;
      return true;
    })
    .sort((a, b) => b.issued_at.localeCompare(a.issued_at));
}

export function getCafeteriaDashboardSummary(purchases: CafeteriaBookletPurchaseRequest[]) {
  let awaitingVerification = 0;
  let verified = 0;
  let readyForCollection = 0;
  let awaitingDelivery = 0;
  let outForDelivery = 0;
  let issued = 0;
  let rejected = 0;
  let totalBreakfastBooklets = 0;
  let totalLunchBooklets = 0;

  for (const p of purchases) {
    if (p.payment_status === "awaiting_verification" && p.overall_status !== "Cancelled") {
      awaitingVerification += 1;
    }
    if (p.payment_status === "verified" && p.overall_status !== "Cancelled") {
      verified += 1;
      if (p.issuance_status !== "issued") {
        if (p.delivery_preference === "collect_from_accounts") {
          readyForCollection += 1;
        } else {
          awaitingDelivery += 1;
          if (p.overall_status === "Out for Delivery") {
            outForDelivery += 1;
          }
        }
      }
    }
    if (
      p.issuance_status === "issued" ||
      p.overall_status === "Issued" ||
      p.overall_status === "Delivered to Student"
    ) {
      issued += 1;
    }
    if (p.payment_status === "rejected") {
      rejected += 1;
    }
    if (p.payment_status !== "rejected" && p.overall_status !== "Cancelled") {
      totalBreakfastBooklets += p.breakfast_qty;
      totalLunchBooklets += p.lunch_qty;
    }
  }

  return {
    totalRequests: purchases.length,
    awaitingVerification,
    verified,
    readyForCollection,
    awaitingDelivery,
    outForDelivery,
    pendingFulfilment: readyForCollection + awaitingDelivery,
    issued,
    rejected,
    totalBreakfastBooklets,
    totalLunchBooklets,
  };
}

export function verifyCafeteriaPurchasePayment(input: {
  purchaseId: string;
  reviewerUserId: string;
  reviewerName: string;
  roles: AppRole[];
}): CafeteriaBookletPurchaseRequest {
  assertCafeteriaAdminAccess(input.reviewerUserId, input.roles);
  const now = new Date().toISOString();
  let updated!: CafeteriaBookletPurchaseRequest;

  erpRepo.updateDatabase((state) => {
    const req = state.tables.cafeteria_booklet_purchases.find((p) => p.id === input.purchaseId);
    if (!req) throw new Error("Purchase request not found.");
    assertCafeteriaAdminAccess(input.reviewerUserId, input.roles, req.branch_id);

    if (req.overall_status === "Cancelled") {
      throw new Error("Cancelled requests cannot be verified.");
    }
    if (req.payment_status === "verified") {
      throw new Error("Payment is already verified.");
    }

    const previousStatus = req.overall_status;
    req.payment_status = "verified";
    req.payment_reviewed_by_user_id = input.reviewerUserId;
    req.payment_reviewed_by_name = input.reviewerName;
    req.payment_rejection_reason = null;
    req.verified_at = now;
    req.updated_at = now;

    if (req.issuance_status === "issued") {
      req.overall_status =
        req.delivery_preference === "deliver_to_student" ? "Delivered to Student" : "Issued";
    } else if (req.delivery_preference === "deliver_to_student") {
      req.overall_status = "Payment Verified — Awaiting Delivery";
    } else {
      req.overall_status = "Ready for Collection";
    }

    const fulfilmentDetail =
      req.delivery_preference === "deliver_to_student"
        ? `Scheduled for delivery to ${req.recipient_name} (Class ${req.recipient_grade}-${req.recipient_section})`
        : "Ready for counter collection at the Accounts Department";

    req.activity_history.unshift({
      id: makeUuid(),
      timestamp: now,
      actor_user_id: input.reviewerUserId,
      actor_name: input.reviewerName,
      action: "Payment Verified",
      previous_status: previousStatus,
      new_status: req.overall_status,
      fulfilment_detail: fulfilmentDetail,
      detail: `Verified ${formatInr(req.total_amount_inr)}${req.upi_reference ? ` (Ref: ${req.upi_reference})` : ""}. ${fulfilmentDetail}.`,
    });

    state.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: req.branch_id,
      user_id: req.account_user_id,
      target_roles: ["student", "parent"],
      category: "admin",
      title: `Payment Verified: ${req.request_code}`,
      message:
        req.delivery_preference === "collect_from_accounts"
          ? `Your cafeteria booklet payment (${formatInr(req.total_amount_inr)}) is verified. Ready for collection from the Accounts Department.`
          : `Your cafeteria booklet payment (${formatInr(req.total_amount_inr)}) is verified and awaiting classroom delivery to ${req.recipient_name}.`,
      link_to: "/cafeteria",
      read_by: [],
      created_at: now,
    });

    updated = { ...req };
  });

  return updated;
}

export function rejectCafeteriaPurchasePayment(input: {
  purchaseId: string;
  reviewerUserId: string;
  reviewerName: string;
  roles: AppRole[];
  reason: string;
}): CafeteriaBookletPurchaseRequest {
  assertCafeteriaAdminAccess(input.reviewerUserId, input.roles);
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error("A rejection reason is required when rejecting a payment.");
  }

  const now = new Date().toISOString();
  let updated!: CafeteriaBookletPurchaseRequest;

  erpRepo.updateDatabase((state) => {
    const req = state.tables.cafeteria_booklet_purchases.find((p) => p.id === input.purchaseId);
    if (!req) throw new Error("Purchase request not found.");
    assertCafeteriaAdminAccess(input.reviewerUserId, input.roles, req.branch_id);

    if (req.issuance_status !== "not_issued") {
      throw new Error("Cannot reject a payment after booklets have already been issued.");
    }

    const previousStatus = req.overall_status;
    req.payment_status = "rejected";
    req.overall_status = "Payment Rejected";
    req.payment_reviewed_by_user_id = input.reviewerUserId;
    req.payment_reviewed_by_name = input.reviewerName;
    req.payment_rejection_reason = cleanReason;
    req.verified_at = now;
    req.updated_at = now;

    req.activity_history.unshift({
      id: makeUuid(),
      timestamp: now,
      actor_user_id: input.reviewerUserId,
      actor_name: input.reviewerName,
      action: "Payment Rejected",
      previous_status: previousStatus,
      new_status: "Payment Rejected",
      detail: `Rejected by Accounts: ${cleanReason}`,
    });

    state.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: req.branch_id,
      user_id: req.account_user_id,
      target_roles: ["student", "parent"],
      category: "admin",
      title: `Payment Rejected: ${req.request_code}`,
      message: `Your cafeteria booklet payment could not be verified. Reason: ${cleanReason}`,
      link_to: "/cafeteria",
      read_by: [],
      created_at: now,
    });

    updated = { ...req };
  });

  return updated;
}

export function markCafeteriaDeliveryDispatched(input: {
  purchaseId: string;
  staffUserId: string;
  staffName: string;
  roles: AppRole[];
  internalNote?: string;
}): CafeteriaBookletPurchaseRequest {
  assertCafeteriaAdminAccess(input.staffUserId, input.roles);
  const now = new Date().toISOString();
  let updated!: CafeteriaBookletPurchaseRequest;

  erpRepo.updateDatabase((state) => {
    const req = state.tables.cafeteria_booklet_purchases.find((p) => p.id === input.purchaseId);
    if (!req) throw new Error("Purchase request not found.");
    assertCafeteriaAdminAccess(input.staffUserId, input.roles, req.branch_id);

    if (req.overall_status === "Cancelled") {
      throw new Error("Cancelled requests cannot be dispatched.");
    }
    if (req.payment_status !== "verified") {
      throw new Error("Payment must be verified before dispatching booklets for student delivery.");
    }
    if (req.delivery_preference !== "deliver_to_student") {
      throw new Error("Delivery dispatch is only available for 'Send to student' orders.");
    }
    if (req.issuance_status === "issued" || req.overall_status === "Delivered to Student") {
      throw new Error("All booklets for this order have already been delivered.");
    }

    const previousStatus = req.overall_status;
    req.delivery_dispatched_at = now;
    req.delivery_dispatched_by_user_id = input.staffUserId;
    req.delivery_dispatched_by_name = input.staffName;
    req.overall_status = "Out for Delivery";
    req.updated_at = now;

    const rem = getCafeteriaRemainingQuantities(req);
    const qtySummary = `Remaining to deliver: ${rem.breakfastRemaining} Breakfast, ${rem.lunchRemaining} Lunch`;

    req.activity_history.unshift({
      id: makeUuid(),
      timestamp: now,
      actor_user_id: input.staffUserId,
      actor_name: input.staffName,
      action: "Out for Delivery",
      previous_status: previousStatus,
      new_status: "Out for Delivery",
      quantity_summary: qtySummary,
      fulfilment_detail: `Classroom dispatch initiated for ${req.recipient_name} (Class ${req.recipient_grade}-${req.recipient_section})`,
      detail: `Booklets dispatched by Accounts for classroom delivery to ${req.recipient_name} (Class ${req.recipient_grade}-${req.recipient_section}).`,
    });

    if (input.internalNote?.trim()) {
      req.activity_history.unshift({
        id: makeUuid(),
        timestamp: now,
        actor_user_id: input.staffUserId,
        actor_name: input.staffName,
        action: "Internal Staff Note",
        detail: input.internalNote.trim(),
        is_internal: true,
      });
    }

    state.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: req.branch_id,
      user_id: req.account_user_id,
      target_roles: ["student", "parent"],
      category: "admin",
      title: `Out for Delivery: ${req.request_code}`,
      message: `Your cafeteria coupon booklet(s) for ${req.recipient_name} (${req.recipient_grade}-${req.recipient_section}) are out for classroom delivery.`,
      link_to: "/cafeteria",
      read_by: [],
      created_at: now,
    });

    updated = { ...req };
  });

  return updated;
}

export function confirmCafeteriaDeliveryCompleted(input: {
  purchaseId: string;
  staffUserId: string;
  staffName: string;
  roles: AppRole[];
  notes?: string;
  internalNote?: string;
}): {
  purchase: CafeteriaBookletPurchaseRequest;
  issuanceRecords: CafeteriaBookletIssuanceRecord[];
} {
  assertCafeteriaAdminAccess(input.staffUserId, input.roles);
  const now = new Date().toISOString();
  let updatedPurchase!: CafeteriaBookletPurchaseRequest;
  const createdRecords: CafeteriaBookletIssuanceRecord[] = [];

  erpRepo.updateDatabase((state) => {
    const req = state.tables.cafeteria_booklet_purchases.find((p) => p.id === input.purchaseId);
    if (!req) throw new Error("Purchase request not found.");
    assertCafeteriaAdminAccess(input.staffUserId, input.roles, req.branch_id);

    if (req.overall_status === "Cancelled") {
      throw new Error("Cancelled requests cannot be confirmed as delivered.");
    }
    if (req.payment_status !== "verified") {
      throw new Error("Payment must be verified before confirming delivery.");
    }
    if (req.delivery_preference !== "deliver_to_student") {
      throw new Error("Delivery confirmation is only for 'Send to student' orders.");
    }
    if (req.overall_status === "Delivered to Student" && req.issuance_status === "issued") {
      throw new Error("Delivery has already been confirmed for this order.");
    }

    const previousStatus = req.overall_status;
    let deliveredBreakfast = 0;
    let deliveredLunch = 0;

    for (const line of req.items) {
      if (line.quantity_remaining > 0) {
        const qty = line.quantity_remaining;
        line.quantity_issued += qty;
        line.quantity_remaining = 0;

        if (line.meal_type === "breakfast") {
          req.breakfast_issued_qty = line.quantity_issued;
          deliveredBreakfast += qty;
        } else {
          req.lunch_issued_qty = line.quantity_issued;
          deliveredLunch += qty;
        }

        const rec: CafeteriaBookletIssuanceRecord = {
          id: makeUuid(),
          purchase_id: req.id,
          request_code: req.request_code,
          branch_id: req.branch_id,
          meal_type: line.meal_type,
          quantity_issued: qty,
          recipient_name: req.recipient_name,
          recipient_class_label: `${req.recipient_grade}-${req.recipient_section}`,
          delivery_preference: req.delivery_preference,
          issued_by_user_id: input.staffUserId,
          issued_by_name: input.staffName,
          issued_at: now,
          notes: input.notes?.trim() || "Confirmed delivered to student",
        };
        state.tables.cafeteria_booklet_issuances.unshift(rec);
        createdRecords.push(rec);
      }
    }

    req.issuance_status = "issued";
    req.delivery_dispatched_at = req.delivery_dispatched_at ?? now;
    req.delivery_dispatched_by_user_id = req.delivery_dispatched_by_user_id ?? input.staffUserId;
    req.delivery_dispatched_by_name = req.delivery_dispatched_by_name ?? input.staffName;
    req.delivery_confirmed_at = now;
    req.delivery_confirmed_by_user_id = input.staffUserId;
    req.delivery_confirmed_by_name = input.staffName;
    req.overall_status = "Delivered to Student";
    req.updated_at = now;

    const deliveredParts: string[] = [];
    if (deliveredBreakfast > 0) deliveredParts.push(`${deliveredBreakfast} Breakfast`);
    if (deliveredLunch > 0) deliveredParts.push(`${deliveredLunch} Lunch`);
    const summaryText =
      deliveredParts.length > 0
        ? deliveredParts.join(" + ")
        : `${req.breakfast_issued_qty} Breakfast, ${req.lunch_issued_qty} Lunch total`;

    req.activity_history.unshift({
      id: makeUuid(),
      timestamp: now,
      actor_user_id: input.staffUserId,
      actor_name: input.staffName,
      action: "Delivered to Student",
      previous_status: previousStatus,
      new_status: "Delivered to Student",
      quantity_summary: `Delivered: ${summaryText}`,
      fulfilment_detail: `Confirmed received by ${req.recipient_name} (Class ${req.recipient_grade}-${req.recipient_section})`,
      detail: `Confirmed ${summaryText} booklet(s) delivered to ${req.recipient_name} (Class ${req.recipient_grade}-${req.recipient_section}).`,
    });

    if (input.internalNote?.trim()) {
      req.activity_history.unshift({
        id: makeUuid(),
        timestamp: now,
        actor_user_id: input.staffUserId,
        actor_name: input.staffName,
        action: "Internal Staff Note",
        detail: input.internalNote.trim(),
        is_internal: true,
      });
    }

    state.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: req.branch_id,
      user_id: req.account_user_id,
      target_roles: ["student", "parent"],
      category: "admin",
      title: `Delivered to Student: ${req.request_code}`,
      message: `Your cafeteria booklet order (${summaryText}) has been delivered to ${req.recipient_name} (Class ${req.recipient_grade}-${req.recipient_section}).`,
      link_to: "/cafeteria",
      read_by: [],
      created_at: now,
    });

    updatedPurchase = { ...req };
  });

  return { purchase: updatedPurchase, issuanceRecords: createdRecords };
}

export function issueCafeteriaBooklets(input: {
  purchaseId: string;
  staffUserId: string;
  staffName: string;
  roles: AppRole[];
  mealType: CafeteriaMealType;
  quantity: number;
  notes?: string;
  internalNote?: string;
}): {
  purchase: CafeteriaBookletPurchaseRequest;
  issuanceRecord: CafeteriaBookletIssuanceRecord;
} {
  assertCafeteriaAdminAccess(input.staffUserId, input.roles);
  const qty = Math.floor(input.quantity);
  if (!Number.isFinite(qty) || qty < 1) {
    throw new Error("Quantity to issue must be at least 1.");
  }

  const now = new Date().toISOString();
  let updatedPurchase!: CafeteriaBookletPurchaseRequest;
  let issuanceRecord!: CafeteriaBookletIssuanceRecord;

  erpRepo.updateDatabase((state) => {
    const req = state.tables.cafeteria_booklet_purchases.find((p) => p.id === input.purchaseId);
    if (!req) throw new Error("Purchase request not found.");
    assertCafeteriaAdminAccess(input.staffUserId, input.roles, req.branch_id);

    if (req.overall_status === "Cancelled") {
      throw new Error("Cancelled requests cannot be issued.");
    }
    if (req.payment_status !== "verified") {
      throw new Error("Payment must be verified by Accounts before booklets can be issued.");
    }

    const line = req.items.find((i) => i.meal_type === input.mealType);
    if (!line) {
      throw new Error(`This order does not include ${input.mealType} booklets.`);
    }
    if (qty > line.quantity_remaining) {
      throw new Error(
        `Cannot issue ${qty} ${input.mealType} booklet(s); only ${line.quantity_remaining} remaining.`,
      );
    }

    const previousStatus = req.overall_status;
    line.quantity_issued += qty;
    line.quantity_remaining -= qty;

    if (input.mealType === "breakfast") {
      req.breakfast_issued_qty = line.quantity_issued;
    } else {
      req.lunch_issued_qty = line.quantity_issued;
    }

    const totalRemaining = req.items.reduce((sum, i) => sum + i.quantity_remaining, 0);
    const totalIssued = req.items.reduce((sum, i) => sum + i.quantity_issued, 0);

    if (totalRemaining === 0 && totalIssued > 0) {
      req.issuance_status = "issued";
      if (req.delivery_preference === "deliver_to_student") {
        req.overall_status = "Delivered to Student";
        req.delivery_dispatched_at = req.delivery_dispatched_at ?? now;
        req.delivery_dispatched_by_user_id =
          req.delivery_dispatched_by_user_id ?? input.staffUserId;
        req.delivery_dispatched_by_name = req.delivery_dispatched_by_name ?? input.staffName;
        req.delivery_confirmed_at = now;
        req.delivery_confirmed_by_user_id = input.staffUserId;
        req.delivery_confirmed_by_name = input.staffName;
      } else {
        req.overall_status = "Issued";
      }
    } else if (totalIssued > 0) {
      req.issuance_status = "partially_issued";
      req.overall_status = "Partially Issued";
    } else {
      req.issuance_status = "not_issued";
    }
    req.updated_at = now;

    issuanceRecord = {
      id: makeUuid(),
      purchase_id: req.id,
      request_code: req.request_code,
      branch_id: req.branch_id,
      meal_type: input.mealType,
      quantity_issued: qty,
      recipient_name: req.recipient_name,
      recipient_class_label: `${req.recipient_grade}-${req.recipient_section}`,
      delivery_preference: req.delivery_preference,
      issued_by_user_id: input.staffUserId,
      issued_by_name: input.staffName,
      issued_at: now,
      notes: input.notes?.trim() || undefined,
    };

    state.tables.cafeteria_booklet_issuances.unshift(issuanceRecord);

    const mealLabel = input.mealType === "breakfast" ? "Breakfast" : "Lunch";
    const actionTitle =
      req.overall_status === "Delivered to Student"
        ? "Delivered to Student"
        : req.overall_status === "Issued"
          ? "All Booklets Issued"
          : `Issued ${qty} ${mealLabel} Booklet(s)`;

    const modePhrase =
      req.delivery_preference === "deliver_to_student"
        ? "delivered to student"
        : "collected from Accounts Department";

    req.activity_history.unshift({
      id: makeUuid(),
      timestamp: now,
      actor_user_id: input.staffUserId,
      actor_name: input.staffName,
      action: actionTitle,
      previous_status: previousStatus,
      new_status: req.overall_status,
      quantity_summary: `+${qty} ${mealLabel} (${totalRemaining} total remaining)`,
      fulfilment_detail: modePhrase,
      detail: `${qty} ${input.mealType} booklet(s) ${modePhrase} for ${req.recipient_name} (${req.recipient_grade}-${req.recipient_section}). Remaining: ${totalRemaining}.`,
    });

    if (input.internalNote?.trim() || input.notes?.trim()) {
      const noteText = (input.internalNote ?? input.notes ?? "").trim();
      if (noteText) {
        req.activity_history.unshift({
          id: makeUuid(),
          timestamp: now,
          actor_user_id: input.staffUserId,
          actor_name: input.staffName,
          action: "Internal Staff Note",
          detail: noteText,
          is_internal: true,
        });
      }
    }

    state.tables.notifications.unshift({
      id: makeUuid(),
      branch_id: req.branch_id,
      user_id: req.account_user_id,
      target_roles: ["student", "parent"],
      category: "admin",
      title: `${actionTitle}: ${req.request_code}`,
      message: `${qty} ${mealLabel} booklet(s) ${modePhrase} for ${req.recipient_name}. ${totalRemaining === 0 ? "Order completed." : `${totalRemaining} booklet(s) remaining.`}`,
      link_to: "/cafeteria",
      read_by: [],
      created_at: now,
    });

    updatedPurchase = { ...req };
  });

  return { purchase: updatedPurchase, issuanceRecord };
}
