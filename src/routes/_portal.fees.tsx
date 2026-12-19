import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Award, Clock, Info, Printer, Receipt, RefreshCw } from "lucide-react";
import { Page, PageHeader } from "@/components/portal/page";
import { CountUp } from "@/components/portal/count-up";
import { ReceiptPreviewModal } from "@/components/portal/finance/receipt-preview-modal";
import {
  EmptyState,
  GhostButton,
  LoadingRows,
  SectionCard,
  StatusPill,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { getMyIdentity, qk } from "@/lib/school-api";
import { financeQk, getStudentFinancialAccount, subscribeFinanceUpdates } from "@/lib/finance-api";
import { listStudentFees } from "@/lib/staff-teacher-api";
import type { FeeReceiptRecord, FeeTransaction } from "@/lib/storage/types";
import { format } from "date-fns";

export const Route = createFileRoute("/_portal/fees")({ component: FeesPage });

function fmtInr(val: number) {
  return `₹${Number(val || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function FeesPage() {
  const { user, roles, profile } = useAuth();
  const qc = useQueryClient();
  const [selectedReceipt, setSelectedReceipt] = useState<FeeReceiptRecord | null>(null);

  useEffect(() => {
    return subscribeFinanceUpdates(() => {
      void qc.invalidateQueries({ queryKey: ["finance"] });
      void qc.invalidateQueries({ queryKey: ["st", "fees"] });
    });
  }, [qc]);

  const meQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const student = meQ.data?.student ?? null;

  const accountQ = useQuery({
    queryKey: financeQk.account(student?.id ?? "none"),
    queryFn: () =>
      getStudentFinancialAccount(student!.id, {
        actor: { userId: user?.id, roles },
      }),
    enabled: Boolean(student?.id && user?.id),
  });

  const legacyFeesQ = useQuery({
    queryKey: ["st", "fees", profile?.campus_id ?? "all", "student", student?.id],
    queryFn: () => listStudentFees(student!.id, profile?.campus_id ?? undefined),
    enabled: Boolean(student?.id),
  });

  const account = accountQ.data ?? null;
  const legacyStructures = legacyFeesQ.data?.structures ?? [];
  const totalAssigned = account?.totalAssignedInr ?? 0;
  const approvedConcessions = account?.approvedConcessionsInr ?? 0;
  const verifiedPaid = account?.verifiedPaidInr ?? 0;
  const balance = account?.balanceInr ?? 0;
  const netPayable = account?.netPayableInr ?? totalAssigned;
  const settledPct =
    netPayable > 0
      ? Math.min(100, Math.round(((account?.netCollectedInr ?? verifiedPaid) / netPayable) * 100))
      : account && totalAssigned === 0 && verifiedPaid === 0
        ? 0
        : 100;

  const openReceiptForTx = (tx: FeeTransaction) => {
    const matched = account?.receipts.find((r) => r.transaction_id === tx.id);
    if (matched) {
      setSelectedReceipt(matched);
      return;
    }
    setSelectedReceipt({
      id: `view-${tx.id}`,
      receipt_no: tx.receipt_no,
      transaction_id: tx.id,
      ledger_entry_id: null,
      branch_id: tx.branch_id,
      branch_name: account?.branchName ?? "Chrysalis High",
      academic_year: tx.academic_year,
      student_id: tx.student_id,
      student_name: student?.full_name ?? "Student",
      admission_no: student?.admission_no ?? "—",
      class_label: account?.classLabel ?? "—",
      payment_mode: tx.mode,
      reference_no: tx.reference_no ?? null,
      payment_date: tx.paid_on ?? tx.created_at?.slice(0, 10) ?? "—",
      amount_inr: tx.amount_inr,
      verification_status: tx.verification_status ?? "verified",
      balance_before_inr: balance + tx.amount_inr,
      balance_after_inr: balance,
      line_items: [
        {
          title: tx.head_name,
          category_name: tx.category_name ?? "Tuition",
          amount_inr: tx.amount_inr,
          installment_label: null,
        },
      ],
      status:
        tx.status === "reversed" || tx.verification_status === "rejected" ? "voided" : "issued",
      void_reason: tx.reversal_reason ?? null,
      voided_by: tx.reversed_by ?? null,
      voided_at: tx.reversed_at ?? null,
      issued_by: tx.recorded_by,
      issued_at: tx.created_at ?? new Date().toISOString(),
      print_count: 0,
      last_printed_at: null,
    });
  };

  return (
    <Page>
      <PageHeader
        title="Fee Details"
        subtitle="Assigned fee schedule, installment dues, approved concessions, and verified Accounts receipts."
      />

      {meQ.isLoading || accountQ.isLoading ? (
        <LoadingRows rows={4} height={80} />
      ) : !student ? (
        <EmptyState
          icon={Receipt}
          title="No linked student fee account"
          description="Your portal profile is not linked to an active student financial ledger."
        />
      ) : (
        <>
          <div className="card-surface mb-6 overflow-hidden p-6">
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Total Assigned Fees" value={totalAssigned} />
              <Stat label="Approved Concessions" value={approvedConcessions} />
              <Stat label="Verified Paid" value={verifiedPaid} accent="emerald" />
              <Stat label="Remaining Balance" value={balance} accent="ember" />
            </div>

            <div className="mt-6 h-2 w-full overflow-hidden rounded-full bg-paper-2">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[color:var(--emerald)] to-[color:var(--signal)] transition-all"
                style={{ width: `${settledPct}%` }}
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-line bg-paper-2/60 px-4 py-3 text-xs text-[color:var(--ink-soft)]">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 shrink-0 text-[color:var(--signal)]" />
                <span>
                  Online payment gateway checkout is disabled awaiting school configuration. Please
                  pay via school-approved channels and share reference details with the Accounts
                  Office for official receipt verification.
                </span>
              </div>
              <span className="mono font-semibold text-foreground">{settledPct}% settled</span>
            </div>

            {(account?.overdueAmountInr ?? 0) > 0 && (
              <div className="mt-3 flex items-center gap-2 rounded-[12px] border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  <strong>Overdue Balance:</strong> {fmtInr(account!.overdueAmountInr)} across{" "}
                  {account!.overdueInstallmentsCount} installment(s) ({account!.maxDaysOverdue}{" "}
                  day(s) past due date).
                </span>
              </div>
            )}

            {(account?.pendingVerificationInr ?? 0) > 0 && (
              <div className="mt-3 flex items-center gap-2 rounded-[12px] border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                <Clock className="h-4 w-4 shrink-0" />
                <span>
                  <strong>Pending Accounts Verification:</strong>{" "}
                  {fmtInr(account!.pendingVerificationInr)} submitted and awaiting reconciliation
                  (excluded from verified paid totals until approved).
                </span>
              </div>
            )}
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Assigned Fee Plans & Installments"
              description={`Academic Year ${account?.academicYear ?? "2026-27"} · Class ${account?.classLabel ?? "—"}`}
            >
              {(account?.obligations ?? []).length === 0 ? (
                legacyStructures.length === 0 ? (
                  <EmptyState
                    icon={Receipt}
                    title="No fee plans assigned yet"
                    description="Assigned fee plans and installment due dates will appear here once issued by Accounts."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {legacyStructures.map((s) => (
                      <div
                        key={s.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/60 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold">{s.head_name}</span>
                            {!s.school_approved && (
                              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                Sample · Pending Sign-off
                              </span>
                            )}
                          </div>
                          <div className="mono mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            {s.category ?? "Tuition"} · {s.frequency} · Due {s.due_date}
                          </div>
                        </div>
                        <div className="mono text-sm font-semibold">{fmtInr(s.amount_inr)}</div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  {account!.obligations.map((ob) => {
                    const obRemaining = ob.installments.reduce(
                      (s, i) =>
                        s +
                        Math.max(0, i.amount_inr - i.paid_inr - i.concession_inr + i.adjusted_inr),
                      0,
                    );
                    return (
                      <div
                        key={ob.id}
                        className="rounded-[14px] border border-line bg-paper-2/50 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-sm">{ob.title}</div>
                            <div className="text-[11px] text-[color:var(--ink-soft)]">
                              {ob.category_name} · {ob.compulsory ? "Compulsory" : "Optional"} ·{" "}
                              {ob.partial_payment_permitted ? "Partial allowed" : "Full payment"}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="mono text-sm font-semibold">
                              {fmtInr(ob.total_amount_inr)}
                            </div>
                            <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                              Due {fmtInr(obRemaining)}
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 space-y-1.5 border-t border-line/70 pt-2.5">
                          {ob.installments.map((inst) => {
                            const instRem = Math.max(
                              0,
                              inst.amount_inr -
                                inst.paid_inr -
                                inst.concession_inr +
                                inst.adjusted_inr,
                            );
                            const pill =
                              inst.status === "paid" || inst.status === "waived"
                                ? "approved"
                                : inst.status === "partial"
                                  ? "pending"
                                  : "closed";
                            return (
                              <div
                                key={inst.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-paper px-3 py-2 text-xs"
                              >
                                <div>
                                  <span className="font-medium">{inst.label}</span>
                                  <span className="mono ml-2 text-[11px] text-[color:var(--ink-soft)]">
                                    Due {inst.due_date}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="mono">
                                    {instRem > 0
                                      ? `Rem ${fmtInr(instRem)}`
                                      : fmtInr(inst.amount_inr)}
                                  </span>
                                  <StatusPill status={pill}>{inst.status}</StatusPill>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Payment History & Official Receipts"
              description="Transactions and deterministic receipts recorded by the Accounts Office."
            >
              {(account?.transactions ?? []).length === 0 ? (
                <EmptyState
                  icon={Receipt}
                  title="No payments recorded yet"
                  description="Receipts issued by the school Accounts Office will appear here."
                />
              ) : (
                <div className="space-y-2.5">
                  {account!.transactions.map((t) => {
                    const verStatus = t.verification_status ?? "verified";
                    const isReversed = t.status === "reversed" || verStatus === "reversed";
                    const pillStatus =
                      isReversed || verStatus === "rejected"
                        ? "declined"
                        : verStatus === "pending_verification"
                          ? "pending"
                          : "approved";
                    return (
                      <div
                        key={t.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2 px-4 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-semibold">{t.head_name}</span>
                            <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                              {t.receipt_no}
                            </span>
                          </div>
                          <div className="mono mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            {t.paid_on ? format(new Date(t.paid_on), "d MMM yyyy") : "Pending"} ·{" "}
                            {t.mode}
                            {t.reference_no ? ` · Ref ${t.reference_no}` : ""}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <div className="text-right">
                            <div className="mono text-sm font-semibold">{fmtInr(t.amount_inr)}</div>
                            <StatusPill status={pillStatus}>
                              {isReversed ? "reversed" : verStatus.replace(/_/g, " ")}
                            </StatusPill>
                          </div>
                          <GhostButton
                            type="button"
                            onClick={() => openReceiptForTx(t)}
                            className="px-2.5 py-1.5 text-xs"
                            title="View / Print Receipt"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </GhostButton>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SectionCard>
          </div>

          {((account?.concessions ?? []).length > 0 ||
            (account?.refundsAdjustments ?? []).length > 0) && (
            <div className="mt-6 grid gap-6 lg:grid-cols-2">
              {(account?.concessions ?? []).length > 0 && (
                <SectionCard
                  title="Concessions & Scholarships"
                  description="Approved fee waivers automatically reduce your net payable balance."
                >
                  <div className="space-y-2">
                    {account!.concessions.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-3 rounded-[12px] border border-line bg-paper-2/50 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-semibold">
                            <Award className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                            {c.category_label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            {c.fee_category_name} · {c.reason}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="mono font-semibold">{fmtInr(c.computed_amount_inr)}</div>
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
                    ))}
                  </div>
                </SectionCard>
              )}

              {(account?.refundsAdjustments ?? []).length > 0 && (
                <SectionCard
                  title="Refunds, Reversals & Adjustments"
                  description="Auditable ledger adjustments recorded against your student fee account."
                >
                  <div className="space-y-2">
                    {account!.refundsAdjustments.map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 rounded-[12px] border border-line bg-paper-2/50 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-semibold capitalize">
                            <RefreshCw className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                            {r.record_type.replace(/_/g, " ")}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                            {r.fee_category_name} · {r.reason}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="mono font-semibold">{fmtInr(r.amount_inr)}</div>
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
                    ))}
                  </div>
                </SectionCard>
              )}
            </div>
          )}
        </>
      )}

      <ReceiptPreviewModal
        receipt={selectedReceipt}
        onClose={() => setSelectedReceipt(null)}
        actorUserId={user?.id}
        actorRoles={roles}
      />
    </Page>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: "emerald" | "ember";
}) {
  const color =
    accent === "emerald"
      ? "text-[color:var(--emerald)]"
      : accent === "ember"
        ? "text-[color:var(--ember)]"
        : "";
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-[color:var(--ink-soft)]">
        {label}
      </div>
      <div className={`mono mt-1 text-[28px] font-semibold leading-none ${color}`}>
        ₹<CountUp to={value} />
      </div>
    </div>
  );
}
