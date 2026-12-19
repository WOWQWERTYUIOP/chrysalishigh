import { useState } from "react";
import { Ban, Download, Printer, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { GhostButton, PrimaryButton, TextInput, useEscapeKey } from "@/components/portal/ui-kit";
import { recordReceiptPrint, voidFeeReceipt } from "@/lib/finance-api";
import type { FeeReceiptRecord } from "@/lib/storage/types";

function fmtInr(amount: number | null | undefined) {
  return `₹${Number(amount ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function downloadReceiptHtml(receipt: FeeReceiptRecord) {
  const safeVoidBanner =
    receipt.status === "voided"
      ? `<div style="background:#fee2e2;color:#991b1b;padding:10px 14px;border-radius:8px;margin-bottom:16px;font-size:12px;"><strong>VOIDED RECEIPT</strong> — ${receipt.void_reason || "Voided"} (${receipt.voided_by || "Accounts"})</div>`
      : "";
  const lineRows = receipt.line_items
    .map(
      (li) =>
        `<tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;">${li.title}${li.installment_label ? ` <span style="color:#6b7280">(${li.installment_label})</span>` : ""}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#4b5563;">${li.category_name}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${fmtInr(li.amount_inr)}</td>
        </tr>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Fee Receipt ${receipt.receipt_no}</title>
</head>
<body style="font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#f9fafb;padding:24px;">
  <div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:14px;padding:28px;">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #111827;padding-bottom:14px;margin-bottom:18px;">
      <div>
        <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#6b7280;">Chrysalis High · Accounts Office</div>
        <h1 style="margin:4px 0 0;font-size:20px;">Official Fee Receipt</h1>
        <div style="font-size:12px;color:#4b5563;margin-top:2px;">${receipt.branch_name} · AY ${receipt.academic_year}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-family:monospace;font-size:16px;font-weight:700;">${receipt.receipt_no}</div>
        <div style="font-size:11px;color:#6b7280;">Issued: ${receipt.issued_at.slice(0, 10)}</div>
      </div>
    </div>
    ${safeVoidBanner}
    <table style="width:100%;font-size:13px;border-collapse:collapse;margin-bottom:18px;">
      <tr><td style="padding:4px 0;color:#6b7280;">Student Name</td><td style="padding:4px 0;font-weight:600;text-align:right;">${receipt.student_name}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Admission No &amp; Class</td><td style="padding:4px 0;font-family:monospace;text-align:right;">${receipt.admission_no} · Class ${receipt.class_label}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Payment Date</td><td style="padding:4px 0;font-family:monospace;text-align:right;">${receipt.payment_date}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Payment Mode &amp; Ref</td><td style="padding:4px 0;text-align:right;">${receipt.payment_mode}${receipt.reference_no ? ` · Ref: ${receipt.reference_no}` : ""}</td></tr>
      <tr><td style="padding:4px 0;color:#6b7280;">Verification Status</td><td style="padding:4px 0;text-align:right;text-transform:capitalize;">${receipt.verification_status.replace(/_/g, " ")}</td></tr>
    </table>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
      <thead>
        <tr style="background:#f3f4f6;">
          <th style="padding:8px 10px;text-align:left;">Particulars</th>
          <th style="padding:8px 10px;text-align:left;">Category</th>
          <th style="padding:8px 10px;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>${lineRows}</tbody>
    </table>
    <div style="border-top:1px solid #e5e7eb;padding-top:12px;font-size:13px;">
      <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span style="color:#6b7280;">Total Paid</span><strong>${fmtInr(receipt.amount_inr)}</strong></div>
      <div style="display:flex;justify-content:space-between;color:#6b7280;font-size:12px;"><span>Balance Before → After</span><span>${receipt.balance_before_inr != null ? fmtInr(receipt.balance_before_inr) : "—"} → ${receipt.balance_after_inr != null ? fmtInr(receipt.balance_after_inr) : "—"}</span></div>
    </div>
    <div style="margin-top:20px;border-top:1px dashed #d1d5db;padding-top:10px;font-size:11px;color:#6b7280;display:flex;justify-content:space-between;">
      <span>Recorded by: ${receipt.issued_by}</span>
      <span>System-generated deterministic receipt</span>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: "text/html;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${receipt.receipt_no}.html`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReceiptPreviewModal({
  receipt,
  onClose,
  canVoid = false,
  actorUserId,
  actorRoles,
  onUpdated,
}: {
  receipt: FeeReceiptRecord | null;
  onClose: () => void;
  canVoid?: boolean;
  actorUserId?: string | null;
  actorRoles?: import("@/lib/storage/types").AppRole[];
  onUpdated?: () => void;
}) {
  const [showVoidForm, setShowVoidForm] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voiding, setVoiding] = useState(false);

  useEscapeKey(Boolean(receipt), onClose);

  if (!receipt) return null;

  const handlePrint = () => {
    try {
      recordReceiptPrint(receipt.id, { userId: actorUserId, roles: actorRoles });
      onUpdated?.();
    } catch {
      // ignore print-count tracking error on legacy items
    }
    window.print();
  };

  const handleVoid = () => {
    if (!voidReason.trim()) {
      toast.error("Please enter a mandatory void reason.");
      return;
    }
    setVoiding(true);
    try {
      voidFeeReceipt(
        { receiptId: receipt.id, reason: voidReason.trim() },
        { userId: actorUserId, roles: actorRoles },
      );
      toast.success(`Receipt ${receipt.receipt_no} voided with reversal ledger entry.`);
      setShowVoidForm(false);
      setVoidReason("");
      onUpdated?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to void receipt.");
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Receipt ${receipt.receipt_no}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 overflow-y-auto print:bg-white print:p-0"
    >
      <div className="w-full max-w-xl rounded-[20px] border border-line bg-paper p-6 shadow-2xl print:border-0 print:shadow-none">
        <div className="mb-4 flex items-start justify-between border-b border-line pb-3">
          <div>
            <div className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Chrysalis High · Official Fee Receipt
            </div>
            <h3 className="mt-0.5 flex items-center gap-2 text-lg font-bold">
              <span className="mono">{receipt.receipt_no}</span>
              {receipt.status === "voided" ? (
                <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-destructive">
                  Voided
                </span>
              ) : (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                  {receipt.verification_status.replace(/_/g, " ")}
                </span>
              )}
            </h3>
            <div className="text-xs text-[color:var(--ink-soft)]">
              {receipt.branch_name} · AY {receipt.academic_year}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt modal"
            className="rounded-full p-1 hover:bg-paper-2 print:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {receipt.status === "voided" && (
          <div className="mb-4 flex items-start gap-2 rounded-[12px] border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>VOIDED RECEIPT:</strong> {receipt.void_reason || "Voided by Accounts"} ·{" "}
              {receipt.voided_by ?? "Accounts"} (
              {receipt.voided_at ? receipt.voided_at.slice(0, 10) : ""})
            </div>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-[14px] border border-line bg-paper-2/40 p-4 text-xs">
          <div>
            <dt className="text-[color:var(--ink-soft)]">Student</dt>
            <dd className="font-semibold text-foreground">{receipt.student_name}</dd>
          </div>
          <div className="text-right">
            <dt className="text-[color:var(--ink-soft)]">Admission # · Class</dt>
            <dd className="mono font-medium">
              {receipt.admission_no} · {receipt.class_label}
            </dd>
          </div>
          <div>
            <dt className="text-[color:var(--ink-soft)]">Payment Date</dt>
            <dd className="mono font-medium">{receipt.payment_date}</dd>
          </div>
          <div className="text-right">
            <dt className="text-[color:var(--ink-soft)]">Payment Mode &amp; Ref</dt>
            <dd className="font-medium">
              {receipt.payment_mode}
              {receipt.reference_no ? ` · ${receipt.reference_no}` : ""}
            </dd>
          </div>
        </dl>

        <div className="mt-4 overflow-hidden rounded-[14px] border border-line">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-paper-2/70 text-left">
                <th className="px-3.5 py-2 font-semibold">Fee Particulars</th>
                <th className="px-3.5 py-2 font-semibold">Category</th>
                <th className="px-3.5 py-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody>
              {receipt.line_items.map((item, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="px-3.5 py-2.5 font-medium">
                    {item.title}
                    {item.installment_label && (
                      <span className="ml-1 text-[color:var(--ink-soft)]">
                        ({item.installment_label})
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-[color:var(--ink-soft)]">
                    {item.category_name}
                  </td>
                  <td className="mono px-3.5 py-2.5 text-right font-semibold">
                    {fmtInr(item.amount_inr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 space-y-1.5 rounded-[14px] border border-line bg-paper-2/40 p-4 text-xs">
          <div className="flex justify-between text-sm font-bold">
            <span>Total Receipt Amount</span>
            <span className="mono">{fmtInr(receipt.amount_inr)}</span>
          </div>
          <div className="flex justify-between text-[color:var(--ink-soft)]">
            <span>Student Balance Before → After</span>
            <span className="mono">
              {receipt.balance_before_inr != null ? fmtInr(receipt.balance_before_inr) : "—"} →{" "}
              {receipt.balance_after_inr != null ? fmtInr(receipt.balance_after_inr) : "—"}
            </span>
          </div>
          <div className="flex justify-between text-[11px] text-[color:var(--ink-soft)]">
            <span>Issued by {receipt.issued_by}</span>
            <span>Printed {receipt.print_count ?? 0} time(s)</span>
          </div>
        </div>

        {showVoidForm && canVoid && receipt.status !== "voided" && (
          <div className="mt-4 space-y-2 rounded-[14px] border border-destructive/30 bg-destructive/5 p-3.5 print:hidden">
            <div className="text-xs font-semibold text-destructive">
              Void Receipt &amp; Create Reversal Ledger Entry
            </div>
            <TextInput
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="Mandatory audit reason for voiding receipt..."
            />
            <div className="flex justify-end gap-2">
              <GhostButton
                type="button"
                onClick={() => setShowVoidForm(false)}
                className="px-3 py-1.5 text-xs"
              >
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={voiding}
                onClick={handleVoid}
                className="bg-destructive px-3 py-1.5 text-xs hover:bg-destructive/90"
              >
                Confirm Void &amp; Reverse
              </PrimaryButton>
            </div>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div>
            {canVoid && receipt.status !== "voided" && !showVoidForm && (
              <GhostButton
                type="button"
                onClick={() => setShowVoidForm(true)}
                className="border-destructive/30 text-xs text-destructive hover:bg-destructive/10"
              >
                <Ban className="h-3.5 w-3.5" /> Void Receipt
              </GhostButton>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <GhostButton type="button" onClick={onClose} className="text-xs">
              Close
            </GhostButton>
            <GhostButton
              type="button"
              onClick={() => {
                downloadReceiptHtml(receipt);
                toast.success(`Downloaded ${receipt.receipt_no}.html`);
              }}
              className="text-xs"
            >
              <Download className="h-3.5 w-3.5" /> Download Receipt
            </GhostButton>
            <PrimaryButton type="button" onClick={handlePrint} className="text-xs">
              <Printer className="h-3.5 w-3.5" /> Print / Save PDF
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}
