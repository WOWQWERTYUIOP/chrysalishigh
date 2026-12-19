import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  BookOpen,
  Calendar,
  Clock,
  AlertTriangle,
  CheckCircle2,
  BookmarkCheck,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { useParentPortal } from "@/routes/parent-portal";
import { getMemberLibraryAccount } from "@/lib/library-api";
import {
  EmptyState,
  SectionCard,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";

export const Route = createFileRoute("/parent-portal/library")({
  component: ParentLibraryPage,
});

export function ParentLibraryPage() {
  const { user, roles } = useAuth();
  const { activeChild } = useParentPortal();

  const libraryAccount = useMemo(() => {
    if (!activeChild?.student?.id) return null;
    return getMemberLibraryAccount(activeChild.student.id);
  }, [activeChild?.student?.id]);

  const activeIssues = libraryAccount?.activeIssues || [];
  const historyIssues = libraryAccount?.historyIssues || [];
  const reservations = libraryAccount?.reservations || [];
  const fines = libraryAccount?.fines || [];
  const unpaidFines = fines.filter((f) => f.status === "unpaid");

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Library & Reading"
        title={
          activeChild
            ? `Library Account · ${activeChild.student.full_name}`
            : "Library & Book Circulation"
        }
        description="View your child's borrowed books, return deadlines, overdue notices, past borrowing history, and outstanding library dues."
      />

      {!activeChild ? (
        <EmptyState
          icon={BookOpen}
          title="Select a child"
          description="Choose a linked student from the family selector above to view their library circulation records."
        />
      ) : (
        <>
          {/* Summary Stat Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Currently Borrowed"
              value={activeIssues.length}
              sub={`${libraryAccount?.membership?.borrowing_limit || 2} max loan limit`}
              tone="default"
              icon={BookOpen}
            />
            <StatCard
              title="Overdue Copies"
              value={activeIssues.filter((i) => i.status === "overdue").length}
              sub="Books past return deadline"
              tone={activeIssues.some((i) => i.status === "overdue") ? "danger" : "default"}
              icon={AlertTriangle}
            />
            <StatCard
              title="Active Holds"
              value={reservations.filter((r) => r.status === "active").length}
              sub="Books on hold queue"
              tone="default"
              icon={BookmarkCheck}
            />
            <StatCard
              title="Outstanding Dues"
              value={`₹${unpaidFines.reduce((sum, f) => sum + f.amount_inr, 0)}`}
              sub={`${unpaidFines.length} pending fines`}
              tone={unpaidFines.length > 0 ? "danger" : "default"}
              icon={Clock}
            />
          </div>

          {/* Currently Borrowed Books */}
          <SectionCard
            title="Currently Borrowed Books"
            subtitle="Books checked out from the school campus library"
          >
            {activeIssues.length === 0 ? (
              <div className="p-6 text-center text-xs text-[color:var(--ink-soft)]">
                No library books are currently checked out for {activeChild.student.full_name}.
              </div>
            ) : (
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Book Title & Author</Th>
                    <Th>Accession No.</Th>
                    <Th>Issued Date</Th>
                    <Th>Due Date</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {activeIssues.map((issue) => (
                    <tr key={issue.id}>
                      <Td>
                        <div className="font-bold text-foreground">{issue.book?.title}</div>
                        <div className="text-[11px] text-[color:var(--ink-soft)]">
                          {issue.book?.author}
                        </div>
                      </Td>
                      <Td className="mono text-[11px]">{issue.copy?.accession_number}</Td>
                      <Td className="mono text-[11px]">{issue.issue_date}</Td>
                      <Td
                        className={`mono text-[11px] font-bold ${
                          issue.status === "overdue" ? "text-red-600" : "text-foreground"
                        }`}
                      >
                        {issue.due_date}
                      </Td>
                      <Td>
                        <StatusPill
                          tone={issue.status === "overdue" ? "danger" : "info"}
                          label={issue.status}
                        />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </SectionCard>

          {/* Borrowing History */}
          {historyIssues.length > 0 && (
            <SectionCard
              title="Borrowing History"
              subtitle="Past books returned to the school library"
            >
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Title</Th>
                    <Th>Author</Th>
                    <Th>Returned On</Th>
                    <Th>Condition</Th>
                  </tr>
                </thead>
                <tbody>
                  {historyIssues.map((issue) => (
                    <tr key={issue.id}>
                      <Td className="font-semibold text-foreground">{issue.book?.title}</Td>
                      <Td className="text-[color:var(--ink-soft)]">{issue.book?.author}</Td>
                      <Td className="mono text-[11px]">{issue.return_date}</Td>
                      <Td className="capitalize">{issue.return_condition || "Good"}</Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </SectionCard>
          )}

          {/* Outstanding Fines */}
          {unpaidFines.length > 0 && (
            <SectionCard
              title="Library Dues & Overdue Charges"
              subtitle="Pending fine records assessed on late or damaged items"
            >
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Fine Reason</Th>
                    <Th>Date Assessed</Th>
                    <Th>Amount</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {unpaidFines.map((fine) => (
                    <tr key={fine.id}>
                      <Td className="font-bold uppercase text-foreground">{fine.fine_type}</Td>
                      <Td className="mono text-[11px]">{fine.created_at.slice(0, 10)}</Td>
                      <Td className="mono font-bold text-red-600">₹{fine.amount_inr}</Td>
                      <Td>
                        <StatusPill tone="danger" label="Unpaid" />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </SectionCard>
          )}
        </>
      )}
    </div>
  );
}
export default Route;
