import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Ban,
  BookOpenCheck,
  Clock,
  IndianRupee,
  Receipt,
  UtensilsCrossed,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  LoadingRows,
  SectionCard,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { useBranchScope } from "@/lib/portal-scope";
import { ceoQk, getCeoConsolidatedData } from "@/lib/ceo-api";
import { useCeoDateFilter } from "@/routes/ceo-portal";

export const Route = createFileRoute("/ceo-portal/finance")({
  component: CeoFinancePage,
});

function fmtInr(n: number) {
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)} Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)} L`;
  return `₹${n.toLocaleString("en-IN")}`;
}

function CeoFinancePage() {
  const { selectedBranchId } = useBranchScope();
  const { dateFilter } = useCeoDateFilter();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ceoQk.overview(
      selectedBranchId,
      dateFilter.preset,
      dateFilter.startDate,
      dateFilter.endDate,
    ),
    queryFn: () => getCeoConsolidatedData({ selectedBranchId, dateFilter }),
  });

  const branchMap = new Map((data?.branches ?? []).map((b) => [b.id, b]));
  const fin = data?.finance;

  const branchRevenueChart = (data?.branchScorecards ?? []).map((sc) => ({
    code: sc.branch.code,
    feeInr: sc.recordedFeeCollectedInr,
    cafeteriaInr: sc.verifiedCafeteriaRevenueInr,
    pendingFeeInr: sc.pendingFeeRequestsInr,
  }));

  const hasAnyBranchRevenue = branchRevenueChart.some(
    (r) => r.feeInr > 0 || r.cafeteriaInr > 0 || r.pendingFeeInr > 0,
  );

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Live Financial Collections"
        title="Verified Fee & Cafeteria Revenue"
        description={`Aggregated strictly from verified fee receipts and verified cafeteria booklet orders (${data?.dateBounds.label ?? "All Recorded Dates"}).`}
      />

      {isError ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load financial analytics."}
          onRetry={() => refetch()}
        />
      ) : isLoading || !fin || !data ? (
        <LoadingRows rows={5} height={68} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              icon={Receipt}
              label="Verified Fee Collections"
              value={fmtInr(fin.recordedFeeCollectedInr)}
              hint={`${fin.recordedFeeTransactionsCount} paid/partial receipts`}
              tone="signal"
            />
            <StatCard
              icon={UtensilsCrossed}
              label="Verified Cafeteria"
              value={fmtInr(fin.verifiedCafeteriaRevenueInr)}
              hint={`${fin.verifiedCafeteriaOrdersCount} verified · ${fin.verifiedCafeteriaBookletsCount} booklets`}
              tone="signal"
            />
            <StatCard
              icon={IndianRupee}
              label="Total Recorded Revenue"
              value={fmtInr(fin.totalRecordedRevenueInr)}
              hint={`${fin.configuredFeeHeadsCount} active fee structures`}
              tone="muted"
            />
            <StatCard
              icon={Clock}
              label="Unverified / Pending"
              value={fmtInr(fin.pendingFeeRequestsInr + fin.cafeteriaAwaitingVerificationInr)}
              hint={`${fin.pendingFeeRequestsCount} fee + ${fin.cafeteriaAwaitingVerificationCount} café awaiting`}
              tone="ember"
            />
          </div>

          <div className="rounded-[16px] border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-[color:var(--ink-soft)]">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong className="font-semibold text-foreground">Verification Policy:</strong>{" "}
                Pending fee requests ({fmtInr(fin.pendingFeeRequestsInr)}), cafeteria requests
                awaiting payment verification ({fmtInr(fin.cafeteriaAwaitingVerificationInr)}), and
                rejected/cancelled cafeteria orders ({fin.cafeteriaRejectedOrCancelledCount} orders
                · {fmtInr(fin.cafeteriaRejectedOrCancelledInr)}) are tracked separately and excluded
                from recorded revenue.
              </span>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {fin.ledgerSummary.hasLiveStudentLedger ? (
              <div className="rounded-[18px] border border-line bg-paper p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                    Student Fee Ledger &amp; Outstanding Balances
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                    {fin.ledgerSummary.collectionRatePct !== null
                      ? `${fin.ledgerSummary.collectionRatePct}% Collected`
                      : "Live Ledger"}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <div className="text-2xl font-bold text-foreground">
                      {fmtInr(fin.ledgerSummary.outstandingBalanceInr)}
                    </div>
                    <div className="text-xs text-[color:var(--ink-soft)]">
                      Remaining across {fin.ledgerSummary.assignedAccountsCount} active account(s)
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-semibold text-[color:var(--ember)]">
                      Overdue: {fmtInr(fin.ledgerSummary.overdueBalanceInr)} (
                      {fin.ledgerSummary.overdueAccountsCount})
                    </div>
                    <div className="text-[color:var(--ink-soft)]">
                      Assigned {fmtInr(fin.ledgerSummary.totalAssignedInr)} · Waivers{" "}
                      {fmtInr(fin.ledgerSummary.approvedConcessionsInr)} · Refunds{" "}
                      {fmtInr(fin.ledgerSummary.refundedInr)}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[18px] border border-dashed border-line bg-paper-2/50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                    {fin.unavailableMetrics.outstandingBalances.label}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2.5 py-0.5 text-[10px] font-semibold uppercase text-[color:var(--ink-soft)]">
                    <Ban className="h-3 w-3" /> Unavailable
                  </span>
                </div>
                <div className="mt-2 text-lg font-semibold text-[color:var(--ink-soft)]">
                  Not Calculated
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[color:var(--ink-soft)]">
                  {fin.unavailableMetrics.outstandingBalances.reason}
                </p>
              </div>
            )}

            {fin.payrollSummary.hasFinalizedPayroll ? (
              <div className="rounded-[18px] border border-line bg-paper p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                    Finalised Payroll Expenditure &amp; Disbursements
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                    {fin.payrollSummary.paidRunsCount} Paid /{" "}
                    {fin.payrollSummary.finalizedRunsCount} Finalised
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
                  <div>
                    <div className="text-2xl font-bold text-foreground">
                      {fmtInr(fin.payrollSummary.totalGrossInr)}
                    </div>
                    <div className="text-xs text-[color:var(--ink-soft)]">
                      Gross across finalised runs (Latest:{" "}
                      {fin.payrollSummary.latestPayMonth ?? "—"})
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-semibold text-foreground">
                      Net Pay: {fmtInr(fin.payrollSummary.totalNetInr)}
                    </div>
                    <div className="text-[color:var(--ink-soft)]">
                      Deductions: {fmtInr(fin.payrollSummary.totalDeductionsInr)}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-[18px] border border-dashed border-line bg-paper-2/50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                    {fin.unavailableMetrics.payrollExpenditure.label}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2.5 py-0.5 text-[10px] font-semibold uppercase text-[color:var(--ink-soft)]">
                    <Ban className="h-3 w-3" /> Unavailable
                  </span>
                </div>
                <div className="mt-2 text-lg font-semibold text-[color:var(--ink-soft)]">
                  Not Calculated
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[color:var(--ink-soft)]">
                  {fin.unavailableMetrics.payrollExpenditure.reason}
                </p>
              </div>
            )}
          </div>

          <SectionCard
            title="Branch Financial Ledger Comparison"
            description="Consolidated assigned fees, concessions, verified inflows, refunds, and remaining balances across branches."
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[780px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Branch</Th>
                    <Th className="text-right">Assigned</Th>
                    <Th className="text-right">Concessions</Th>
                    <Th className="text-right">Verified Fees</Th>
                    <Th className="text-right">Verified Café</Th>
                    <Th className="text-right">Refunds</Th>
                    <Th className="text-right">Outstanding</Th>
                    <Th className="text-right">Collection %</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.branchScorecards.map((sc) => (
                    <tr key={sc.branch.id}>
                      <Td className="text-xs font-semibold">{sc.shortName}</Td>
                      <Td className="mono text-right text-xs">{fmtInr(sc.assignedFeesInr)}</Td>
                      <Td className="mono text-right text-xs">{fmtInr(sc.concessionsInr)}</Td>
                      <Td className="mono text-right text-xs font-semibold">
                        {fmtInr(sc.recordedFeeCollectedInr)}
                      </Td>
                      <Td className="mono text-right text-xs">
                        {fmtInr(sc.verifiedCafeteriaRevenueInr)}
                      </Td>
                      <Td className="mono text-right text-xs">{fmtInr(sc.refundedInr)}</Td>
                      <Td className="mono text-right text-xs font-semibold text-[color:var(--ember)]">
                        {fmtInr(sc.outstandingBalanceInr)}
                      </Td>
                      <Td className="mono text-right text-xs">
                        {sc.collectionRatePct !== null ? `${sc.collectionRatePct}%` : "N/A"}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Verified Collections by Branch (₹)"
              description="Paid/partial fee transactions vs verified cafeteria booklet purchases."
            >
              {!hasAnyBranchRevenue ? (
                <EmptyState title="No verified or pending transactions in scope" />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={branchRevenueChart}
                      margin={{ top: 8, right: 8, left: -4, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis
                        dataKey="code"
                        tick={{ fontSize: 11, fill: "var(--ink-soft)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "var(--ink-soft)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--paper)",
                          borderColor: "var(--line)",
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                      />
                      <Bar
                        dataKey="feeInr"
                        name="Verified Fees (₹)"
                        fill="var(--signal)"
                        radius={[6, 6, 0, 0]}
                      />
                      <Bar
                        dataKey="cafeteriaInr"
                        name="Verified Cafeteria (₹)"
                        fill="var(--emerald)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Recorded Financial Trend (₹)"
              description="Daily verified receipts across selected branch and date window."
            >
              {fin.trend.length === 0 ? (
                <EmptyState title="No verified collections in this date window" />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fin.trend} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 10, fill: "var(--ink-soft)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: "var(--ink-soft)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "var(--paper)",
                          borderColor: "var(--line)",
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                      />
                      <Bar
                        dataKey="feeCollectedInr"
                        name="Fee Collections (₹)"
                        stackId="rev"
                        fill="var(--signal)"
                      />
                      <Bar
                        dataKey="cafeteriaRevenueInr"
                        name="Cafeteria Revenue (₹)"
                        stackId="rev"
                        fill="var(--emerald)"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <SectionCard
              title="Fee Collections by Category & Payment Mode"
              description="Breakdown of verified paid & partial receipts."
            >
              {fin.feeByHead.length === 0 ? (
                <EmptyState title="No verified fee receipts in scope" />
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                      By Fee Head
                    </div>
                    {fin.feeByHead.map((item) => (
                      <div
                        key={item.headName}
                        className="flex items-center justify-between rounded-[12px] border border-line bg-paper-2/40 px-3.5 py-2.5 text-xs"
                      >
                        <span className="font-medium">{item.headName}</span>
                        <span className="mono font-semibold">
                          {fmtInr(item.amountInr)} ({item.count})
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2">
                    <div className="mono text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                      By Payment Mode
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {fin.feeByMode.map((m) => (
                        <div
                          key={m.mode}
                          className="rounded-[12px] border border-line bg-paper-2/40 px-3 py-2 text-xs"
                        >
                          <div className="text-[color:var(--ink-soft)]">{m.mode}</div>
                          <div className="mono mt-0.5 font-semibold">
                            {fmtInr(m.amountInr)} · {m.count} tx
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Cafeteria Booklet Revenue & Issuance Summary"
              description="Verified meal booklet payments vs pending verification & issuances."
            >
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3.5">
                  <div className="text-[color:var(--ink-soft)]">Breakfast (Verified)</div>
                  <div className="mono mt-1 text-base font-semibold">
                    {fmtInr(fin.verifiedBreakfastInr)}
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3.5">
                  <div className="text-[color:var(--ink-soft)]">Lunch (Verified)</div>
                  <div className="mono mt-1 text-base font-semibold">
                    {fmtInr(fin.verifiedLunchInr)}
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3.5">
                  <div className="text-[color:var(--ink-soft)]">Awaiting Verification</div>
                  <div className="mono mt-1 text-base font-semibold text-amber-600 dark:text-amber-400">
                    {fin.cafeteriaAwaitingVerificationCount} (
                    {fmtInr(fin.cafeteriaAwaitingVerificationInr)})
                  </div>
                </div>
                <div className="rounded-[12px] border border-line bg-paper-2/40 p-3.5">
                  <div className="text-[color:var(--ink-soft)]">Booklets Issued</div>
                  <div className="mono mt-1 text-base font-semibold">
                    {fin.cafeteriaBookletsIssuedQty} ({fin.cafeteriaIssuancesCount} logs)
                  </div>
                </div>
              </div>

              <div className="mt-4 text-[11px] text-[color:var(--ink-soft)]">
                Rejected or cancelled orders excluded from revenue:{" "}
                <strong className="text-foreground">{fin.cafeteriaRejectedOrCancelledCount}</strong>{" "}
                ({fmtInr(fin.cafeteriaRejectedOrCancelledInr)}).
              </div>
            </SectionCard>
          </div>

          <SectionCard
            title="Verified Fee Receipts Ledger"
            description="Only paid and partial fee transactions with recorded payment dates."
            bodyClassName="p-0 sm:p-0"
          >
            {fin.verifiedFeeTransactions.length === 0 ? (
              <div className="p-6">
                <EmptyState title="No verified fee receipts in this scope" />
              </div>
            ) : (
              <TableWrap>
                <table className="w-full min-w-[720px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Receipt</Th>
                      <Th>Branch</Th>
                      <Th>Fee Head</Th>
                      <Th>Mode</Th>
                      <Th>Paid On</Th>
                      <Th>Amount</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {fin.verifiedFeeTransactions.map((tx) => {
                      const br = branchMap.get(tx.branch_id);
                      return (
                        <tr key={tx.id}>
                          <Td className="mono text-xs font-semibold">{tx.receipt_no}</Td>
                          <Td className="text-xs">
                            {br?.name.replace("Chrysalis High · ", "") ?? tx.branch_id}
                          </Td>
                          <Td className="text-xs">{tx.head_name}</Td>
                          <Td className="mono text-xs">{tx.mode}</Td>
                          <Td className="mono text-xs">{tx.paid_on ?? "—"}</Td>
                          <Td className="mono text-xs font-semibold">{fmtInr(tx.amount_inr)}</Td>
                          <Td>
                            <StatusPill status={tx.status === "paid" ? "approved" : "pending"}>
                              {tx.status}
                            </StatusPill>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>

          <SectionCard
            title="Configured Fee Structures Reference"
            description="Active institutional fee schedule metadata (reference rates only, not student-billed totals)."
            bodyClassName="p-0 sm:p-0"
          >
            {fin.feeStructures.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No active fee structures configured in this scope"
                  icon={BookOpenCheck}
                />
              </div>
            ) : (
              <TableWrap>
                <table className="w-full min-w-[680px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Branch</Th>
                      <Th>Grade Band</Th>
                      <Th>Fee Head</Th>
                      <Th>Frequency</Th>
                      <Th>Configured Amount</Th>
                      <Th>Due Date</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {fin.feeStructures.map((fs) => {
                      const br = branchMap.get(fs.branch_id);
                      return (
                        <tr key={fs.id}>
                          <Td className="text-xs font-medium">
                            {br?.name.replace("Chrysalis High · ", "") ?? fs.branch_id}
                          </Td>
                          <Td className="text-xs">{fs.grade_band}</Td>
                          <Td className="text-xs font-semibold">{fs.head_name}</Td>
                          <Td className="mono text-xs">{fs.frequency}</Td>
                          <Td className="mono text-xs font-semibold">{fmtInr(fs.amount_inr)}</Td>
                          <Td className="mono text-xs text-[color:var(--ink-soft)]">
                            {fs.due_date}
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
