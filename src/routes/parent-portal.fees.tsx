import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, IndianRupee, Printer, ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { ReceiptPreviewModal } from "@/components/portal/finance/receipt-preview-modal";
import {
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  SectionCard,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { formatCurrencyInr } from "@/lib/finance-api";
import { getParentChildFinanceSnapshot, parentQk } from "@/lib/parent-api";
import type {
  FeeConcessionRecord,
  FeeReceiptRecord,
  StudentFeeObligation,
  StudentFeeObligationInstallment,
} from "@/lib/storage/types";
import { useParentPortal } from "@/routes/parent-portal";

export const Route = createFileRoute("/parent-portal/fees")({
  component: ParentFeesPage,
});

function ParentFeesPage() {
  const { user, roles } = useAuth();
  const qc = useQueryClient();
  const { activeChild } = useParentPortal();
  const [selectedReceipt, setSelectedReceipt] = useState<FeeReceiptRecord | null>(null);

  const canViewFees = Boolean(activeChild?.link.permissions.view_fees);

  const finQ = useQuery({
    queryKey: parentQk.finance(user?.id, activeChild?.student.id),
    enabled: Boolean(user?.id && activeChild?.student.id && canViewFees),
    queryFn: () =>
      getParentChildFinanceSnapshot(activeChild!.student.id, { userId: user?.id, roles }),
  });

  const acc = finQ.data?.account;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Finance & Fee Ledger"
        title={activeChild ? `Fee Account · ${activeChild.student.full_name}` : "Fees & Receipts"}
        description="Assigned academic and transport fee obligations, installment schedule, verified payments, concessions, and official printable receipts."
      />

      {!activeChild ? (
        <EmptyState
          icon={IndianRupee}
          title="No active child selected"
          description="Select a linked student above to inspect their fee statement and receipts."
        />
      ) : !canViewFees ? (
        <EmptyState
          icon={ShieldAlert}
          title="Fee & financial access disabled"
          description="Your current guardian relationship permissions do not allow viewing fee statements or payment receipts for this student."
        />
      ) : finQ.isLoading ? (
        <LoadingRows rows={4} height={80} />
      ) : finQ.isError ? (
        <ErrorState
          message={finQ.error instanceof Error ? finQ.error.message : undefined}
          onRetry={() => void finQ.refetch()}
        />
      ) : acc ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
            <StatCard
              label="Net Payable"
              value={formatCurrencyInr(acc.netPayableInr)}
              hint={`Assigned ${formatCurrencyInr(acc.totalAssignedInr)}`}
            />
            <StatCard
              label="Concessions"
              value={formatCurrencyInr(acc.approvedConcessionsInr)}
              hint={
                acc.pendingConcessionsInr > 0
                  ? `${formatCurrencyInr(acc.pendingConcessionsInr)} pending review`
                  : "Approved fee relief"
              }
            />
            <StatCard
              label="Verified Paid"
              value={formatCurrencyInr(acc.verifiedPaidInr)}
              tone="signal"
              hint={
                acc.pendingVerificationInr > 0
                  ? `${formatCurrencyInr(acc.pendingVerificationInr)} awaiting verification`
                  : acc.lastPaymentDate
                    ? `Last paid ${acc.lastPaymentDate}`
                    : "No payments recorded"
              }
            />
            <StatCard
              label="Outstanding Balance"
              value={formatCurrencyInr(acc.balanceInr)}
              tone={acc.overdueAmountInr > 0 ? "danger" : acc.balanceInr > 0 ? "ember" : "muted"}
              hint={
                acc.overdueAmountInr > 0
                  ? `${formatCurrencyInr(acc.overdueAmountInr)} overdue (${acc.maxDaysOverdue}d)`
                  : acc.nextDueDate
                    ? `Next due ${acc.nextDueDate}`
                    : "All clear"
              }
            />
          </div>

          {acc.overdueAmountInr > 0 && (
            <div className="flex items-start gap-3 rounded-[16px] border border-destructive/35 bg-destructive/10 px-4 py-3 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong>Overdue Fee Alert:</strong> {acc.overdueInstallmentsCount} installment(s)
                totaling <strong>{formatCurrencyInr(acc.overdueAmountInr)}</strong> are past their
                due date. Please review the schedule below or contact the campus accounts desk via
                Parent Messages.
              </div>
            </div>
          )}

          {/* Fee Obligations & Installments */}
          <SectionCard
            title={`Fee Obligations (${acc.obligations.length})`}
            description={`Academic Year ${acc.academicYear} · ${acc.branchName} · Class ${acc.classLabel}`}
          >
            {acc.obligations.length === 0 ? (
              <EmptyState
                icon={IndianRupee}
                title="No fee obligations assigned"
                description="Assigned tuition, annual, and transport fee schedules will appear here."
              />
            ) : (
              <div className="space-y-4">
                {acc.obligations.map((ob: StudentFeeObligation) => (
                  <div
                    key={ob.id}
                    className="space-y-3 rounded-[14px] border border-line bg-paper-2/40 p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-foreground">{ob.title}</div>
                        <div className="text-xs text-[color:var(--ink-soft)]">
                          {ob.category_name} · {ob.source_type.replace(/_/g, " ")}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="mono text-sm font-bold tabular-nums">
                          {formatCurrencyInr(ob.total_amount_inr)}
                        </div>
                        <StatusPill status={ob.compulsory ? "published" : "draft"}>
                          {ob.compulsory ? "Compulsory" : "Optional"}
                        </StatusPill>
                      </div>
                    </div>

                    {ob.installments.length > 0 && (
                      <TableWrap>
                        <thead>
                          <tr>
                            <Th>Installment</Th>
                            <Th>Due Date</Th>
                            <Th>Assigned</Th>
                            <Th>Concession</Th>
                            <Th>Paid</Th>
                            <Th>Status</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {ob.installments.map((inst: StudentFeeObligationInstallment) => (
                            <tr key={inst.id}>
                              <Td className="font-medium">{inst.label}</Td>
                              <Td className="mono text-xs tabular-nums">{inst.due_date}</Td>
                              <Td className="mono text-xs tabular-nums">
                                {formatCurrencyInr(inst.amount_inr)}
                              </Td>
                              <Td className="mono text-xs tabular-nums text-[color:var(--ink-soft)]">
                                {inst.concession_inr > 0
                                  ? `-${formatCurrencyInr(inst.concession_inr)}`
                                  : "—"}
                              </Td>
                              <Td className="mono text-xs font-semibold tabular-nums">
                                {formatCurrencyInr(inst.paid_inr)}
                              </Td>
                              <Td>
                                <StatusPill
                                  status={
                                    inst.status === "paid" || inst.status === "waived"
                                      ? "approved"
                                      : inst.status === "partial"
                                        ? "pending"
                                        : "declined"
                                  }
                                >
                                  {inst.status}
                                </StatusPill>
                              </Td>
                            </tr>
                          ))}
                        </tbody>
                      </TableWrap>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {/* Receipts & Payment History */}
          <SectionCard
            title={`Official Fee Receipts (${acc.receipts.length})`}
            description="Preview, download HTML statements, or print official payment receipts."
            bodyClassName="p-0 sm:p-0"
          >
            {acc.receipts.length === 0 ? (
              <div className="p-6 text-center text-xs text-[color:var(--ink-soft)]">
                No payment receipts have been issued yet for this student.
              </div>
            ) : (
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Receipt #</Th>
                    <Th>Date</Th>
                    <Th>Mode &amp; Reference</Th>
                    <Th>Amount</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {acc.receipts.map((rc: FeeReceiptRecord) => (
                    <tr key={rc.id}>
                      <Td className="mono font-semibold">{rc.receipt_no}</Td>
                      <Td className="mono text-xs tabular-nums">{rc.payment_date}</Td>
                      <Td className="text-xs text-[color:var(--ink-soft)]">
                        {rc.payment_mode}
                        {rc.reference_no ? ` · ${rc.reference_no}` : ""}
                      </Td>
                      <Td className="mono font-semibold tabular-nums">
                        {formatCurrencyInr(rc.amount_inr)}
                      </Td>
                      <Td>
                        <StatusPill
                          status={
                            rc.status === "voided"
                              ? "declined"
                              : rc.verification_status === "verified"
                                ? "approved"
                                : "pending"
                          }
                        >
                          {rc.status === "voided"
                            ? "Voided"
                            : rc.verification_status.replace(/_/g, " ")}
                        </StatusPill>
                      </Td>
                      <Td className="text-right">
                        <GhostButton
                          type="button"
                          onClick={() => setSelectedReceipt(rc)}
                          className="h-9 px-3 text-xs"
                        >
                          <Printer className="h-3.5 w-3.5" /> View Receipt
                        </GhostButton>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </SectionCard>

          {/* Concessions & Adjustments */}
          {acc.concessions.length > 0 && (
            <SectionCard
              title="Concessions & Scholarships"
              description="Fee relief and adjustment requests linked to this student account."
              bodyClassName="p-0 sm:p-0"
            >
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Category</Th>
                    <Th>Fee Head</Th>
                    <Th>Effective Date</Th>
                    <Th>Amount</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {acc.concessions.map((c: FeeConcessionRecord) => (
                    <tr key={c.id}>
                      <Td className="font-medium">{c.category_label}</Td>
                      <Td className="text-xs text-[color:var(--ink-soft)]">
                        {c.fee_category_name}
                      </Td>
                      <Td className="mono text-xs tabular-nums">{c.effective_date}</Td>
                      <Td className="mono font-semibold tabular-nums">
                        {formatCurrencyInr(c.computed_amount_inr)}
                      </Td>
                      <Td>
                        <StatusPill
                          status={
                            c.status === "approved"
                              ? "approved"
                              : c.status === "rejected" || c.status === "revoked"
                                ? "declined"
                                : "pending"
                          }
                        >
                          {c.status}
                        </StatusPill>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </SectionCard>
          )}
        </>
      ) : null}

      <ReceiptPreviewModal
        receipt={selectedReceipt}
        onClose={() => setSelectedReceipt(null)}
        actorUserId={user?.id}
        actorRoles={roles}
        onUpdated={() => void qc.invalidateQueries({ queryKey: parentQk.all })}
      />
    </div>
  );
}
