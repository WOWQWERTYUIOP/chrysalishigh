import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bell,
  BookOpen,
  Bus,
  Calendar,
  CalendarCheck,
  FileText,
  FolderOpen,
  MessageSquare,
  UsersRound,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  SectionCard,
  StatCard,
  StatusPill,
} from "@/components/portal/ui-kit";
import { getParentOverviewSnapshot, parentQk } from "@/lib/parent-api";
import { useParentPortal } from "@/routes/parent-portal";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/parent-portal/")({
  component: ParentOverviewPage,
});

function fmtInr(val: number) {
  return `₹${Math.round(val).toLocaleString("en-IN")}`;
}

function ParentOverviewPage() {
  const { user, roles } = useAuth();
  const { activeChildId, setActiveChildId } = useParentPortal();

  const overviewQ = useQuery({
    queryKey: parentQk.overview(user?.id),
    enabled: Boolean(user?.id),
    queryFn: () => getParentOverviewSnapshot({ userId: user?.id, roles }),
  });

  const data = overviewQ.data;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Parent & Guardian Portal"
        title={data?.guardian ? `Welcome, ${data.guardian.full_name}` : "Family Overview"}
        description="Unified multi-child progress, attendance & leave approvals, exam report cards, fee ledgers, bus routes, and direct school communication."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/parent-portal/attendance">
              <GhostButton as="span" className="min-h-[40px] whitespace-nowrap text-xs">
                <CalendarCheck className="h-3.5 w-3.5" /> Request Leave
              </GhostButton>
            </Link>
            <Link to="/parent-portal/messages">
              <GhostButton as="span" className="min-h-[40px] whitespace-nowrap text-xs">
                <MessageSquare className="h-3.5 w-3.5" /> Message School
              </GhostButton>
            </Link>
          </div>
        }
      />

      {overviewQ.isError ? (
        <ErrorState
          message={overviewQ.error instanceof Error ? overviewQ.error.message : undefined}
          onRetry={() => void overviewQ.refetch()}
        />
      ) : overviewQ.isLoading || !data ? (
        <LoadingRows rows={4} height={90} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
            <StatCard
              label="Linked Children"
              value={data.children.length}
              hint={
                data.guardian?.preferred_contact_method
                  ? `Prefers ${data.guardian.preferred_contact_method}`
                  : undefined
              }
              icon={UsersRound}
            />
            <StatCard
              label="Pending Leave Requests"
              value={data.totalPendingLeaves}
              hint="Awaiting teacher or campus review"
              icon={CalendarCheck}
              tone={data.totalPendingLeaves > 0 ? "ember" : "signal"}
            />
            <StatCard
              label="Unread Messages"
              value={data.totalUnreadMessages}
              hint="Replies from school & teachers"
              icon={MessageSquare}
              tone={data.totalUnreadMessages > 0 ? "ember" : "muted"}
            />
            <StatCard
              label="Unread Notifications"
              value={data.totalUnreadNotifications}
              hint="Circulars, exams & transport alerts"
              icon={Bell}
              tone="muted"
            />
          </div>

          {data.children.length === 0 ? (
            <EmptyState
              icon={UsersRound}
              title="No active student links found"
              description="Ask your campus administrator to link your guardian profile to your child's student record in Staff Portal → Parents & Guardians."
            />
          ) : (
            <div className="space-y-4">
              <h2 className="text-base font-semibold tracking-tight">Linked Students Summary</h2>
              <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
                {data.children.map((card) => {
                  const st = card.child.student;
                  const perms = card.child.link.permissions;
                  const isSelected = st.id === activeChildId;
                  return (
                    <section
                      key={st.id}
                      className={cn(
                        "rounded-[20px] border bg-paper p-5 transition",
                        isSelected ? "border-[color:var(--signal)]" : "border-line",
                      )}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                        <div className="min-w-0">
                          <h3 className="text-base font-semibold text-foreground">
                            {st.full_name}
                          </h3>
                          <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                            {card.child.classLabel} · {st.admission_no} ·{" "}
                            {card.child.campus?.name ?? "Campus"}
                          </p>
                          <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                            Class Teacher: {card.child.classTeacherName} · Relationship:{" "}
                            <span className="capitalize">{card.child.link.relationship}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveChildId(st.id)}
                          className={cn(
                            "min-h-[40px] shrink-0 whitespace-nowrap rounded-[10px] border px-3 py-1.5 text-xs font-medium transition",
                            isSelected
                              ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)] text-[color:var(--signal)]"
                              : "border-line bg-paper-2 text-foreground hover:border-[color:var(--signal)]",
                          )}
                        >
                          {isSelected ? "Active Child" : "Switch to Child"}
                        </button>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 [&>*]:min-w-0">
                        <div>
                          <div className="text-[color:var(--ink-soft)]">Attendance</div>
                          <div className="mono mt-0.5 text-sm font-semibold tabular-nums">
                            {!perms.view_attendance
                              ? "Restricted"
                              : card.attendancePct != null
                                ? `${card.attendancePct}% (${card.attendanceDaysLogged}d)`
                                : "No marks"}
                          </div>
                        </div>
                        <div>
                          <div className="text-[color:var(--ink-soft)]">Homework</div>
                          <div className="mono mt-0.5 text-sm font-semibold tabular-nums">
                            {!perms.view_homework
                              ? "Restricted"
                              : `${card.pendingHomeworkCount} pending / ${card.publishedHomeworkCount}`}
                          </div>
                        </div>
                        <div>
                          <div className="text-[color:var(--ink-soft)]">Report Cards</div>
                          <div className="mono mt-0.5 text-sm font-semibold tabular-nums">
                            {!perms.view_report_cards
                              ? "Restricted"
                              : `${card.publishedReportCardsCount} published`}
                          </div>
                        </div>
                        <div>
                          <div className="text-[color:var(--ink-soft)]">Fee Balance</div>
                          <div className="mono mt-0.5 text-sm font-semibold tabular-nums">
                            {!perms.view_fees
                              ? "Restricted"
                              : card.feeBalanceInr != null
                                ? fmtInr(card.feeBalanceInr)
                                : "—"}
                          </div>
                        </div>
                        <div>
                          <div className="text-[color:var(--ink-soft)]">Transport</div>
                          <div className="mt-0.5 truncate text-sm font-semibold">
                            {!perms.view_transport
                              ? "Restricted"
                              : (card.transportSummary ?? "Self / None")}
                          </div>
                        </div>
                        <div>
                          <div className="text-[color:var(--ink-soft)]">School Threads</div>
                          <div className="mono mt-0.5 text-sm font-semibold tabular-nums">
                            {!perms.message_school
                              ? "Restricted"
                              : `${card.unreadThreadCount} unread`}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                        <Link
                          to="/parent-portal/attendance"
                          onClick={() => setActiveChildId(st.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-line bg-paper-2 px-3 py-1.5 text-xs font-medium text-foreground hover:border-[color:var(--signal)]"
                        >
                          <CalendarCheck className="h-3.5 w-3.5" /> Attendance &amp; Leave
                        </Link>
                        <Link
                          to="/parent-portal/academics"
                          onClick={() => setActiveChildId(st.id)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-line bg-paper-2 px-3 py-1.5 text-xs font-medium text-foreground hover:border-[color:var(--signal)]"
                        >
                          <BookOpen className="h-3.5 w-3.5" /> Academics &amp; Reports
                        </Link>
                        {perms.view_fees && (
                          <Link
                            to="/parent-portal/fees"
                            onClick={() => setActiveChildId(st.id)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-line bg-paper-2 px-3 py-1.5 text-xs font-medium text-foreground hover:border-[color:var(--signal)]"
                          >
                            <Wallet className="h-3.5 w-3.5" /> Fees
                          </Link>
                        )}
                        {perms.view_transport && (
                          <Link
                            to="/parent-portal/transport"
                            onClick={() => setActiveChildId(st.id)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-line bg-paper-2 px-3 py-1.5 text-xs font-medium text-foreground hover:border-[color:var(--signal)]"
                          >
                            <Bus className="h-3.5 w-3.5" /> Transport
                          </Link>
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <SectionCard
              title="Quick Access"
              description="Jump directly to family workflows across your linked children."
            >
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Link
                  to="/parent-portal/children"
                  className="flex min-h-[44px] items-center gap-3 rounded-[12px] border border-line bg-paper-2/60 px-3.5 py-3 text-xs font-medium hover:border-[color:var(--signal)]"
                >
                  <UsersRound className="h-4 w-4 text-[color:var(--signal)]" />
                  <span>Children &amp; Permissions Matrix</span>
                </Link>
                <Link
                  to="/parent-portal/documents"
                  className="flex min-h-[44px] items-center gap-3 rounded-[12px] border border-line bg-paper-2/60 px-3.5 py-3 text-xs font-medium hover:border-[color:var(--signal)]"
                >
                  <FolderOpen className="h-4 w-4 text-[color:var(--signal)]" />
                  <span>School Circulars &amp; Publications</span>
                </Link>
                <Link
                  to="/parent-portal/academics"
                  className="flex min-h-[44px] items-center gap-3 rounded-[12px] border border-line bg-paper-2/60 px-3.5 py-3 text-xs font-medium hover:border-[color:var(--signal)]"
                >
                  <FileText className="h-4 w-4 text-[color:var(--signal)]" />
                  <span>Confidential Report Cards</span>
                </Link>
                <Link
                  to="/parent-portal/notifications"
                  className="flex min-h-[44px] items-center gap-3 rounded-[12px] border border-line bg-paper-2/60 px-3.5 py-3 text-xs font-medium hover:border-[color:var(--signal)]"
                >
                  <Bell className="h-4 w-4 text-[color:var(--signal)]" />
                  <span>Notification Centre</span>
                </Link>
              </div>
            </SectionCard>

            <SectionCard
              title="Upcoming Campus Calendar"
              description="School events, PTMs, and holidays for your children's campuses."
            >
              {data.upcomingEvents.length === 0 ? (
                <EmptyState
                  icon={Calendar}
                  title="No upcoming published events"
                  description="School events, PTMs, and holidays appear here once published."
                />
              ) : (
                <div className="space-y-2.5">
                  {data.upcomingEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-line bg-paper-2/50 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground">{ev.title}</div>
                        <div className="mono mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                          {ev.start_date} · {ev.event_type} · {ev.audience}
                        </div>
                      </div>
                      <StatusPill status={ev.is_ptm ? "submitted" : "published"}>
                        {ev.is_ptm ? "PTM" : ev.event_type}
                      </StatusPill>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
}
