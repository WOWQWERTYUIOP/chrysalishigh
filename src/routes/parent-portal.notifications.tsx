import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  SectionCard,
  Select,
  StatusPill,
} from "@/components/portal/ui-kit";
import {
  listParentNotifications,
  markAllParentNotificationsRead,
  markParentNotificationRead,
  parentQk,
} from "@/lib/parent-api";
import { resolveNotificationRouteForRoles } from "@/lib/staff-teacher-api";
import type { NotificationCategory } from "@/lib/storage/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/parent-portal/notifications")({
  component: ParentNotificationsPage,
});

const NOTIFICATION_FILTERS: Array<{ value: NotificationCategory | "all"; label: string }> = [
  { value: "all", label: "All Categories" },
  { value: "leave", label: "Leave Decisions" },
  { value: "message", label: "Messages" },
  { value: "attendance", label: "Attendance" },
  { value: "fee", label: "Fees & Receipts" },
  { value: "transport", label: "Transport" },
  { value: "report_card", label: "Report Cards" },
  { value: "document", label: "School Documents" },
  { value: "notice", label: "Notices & Events" },
];

function ParentNotificationsPage() {
  const { user, roles } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [category, setCategory] = useState<NotificationCategory | "all">("all");

  const notifQ = useQuery({
    queryKey: parentQk.notifications(user?.id, category),
    enabled: Boolean(user?.id),
    queryFn: () => listParentNotifications(user?.id, category, { userId: user?.id, roles }),
  });

  const data = notifQ.data;

  function handleMarkAllRead() {
    markAllParentNotificationsRead({ userId: user?.id, roles });
    toast.success("All notifications marked as read.");
    void qc.invalidateQueries({ queryKey: parentQk.all });
  }

  function handleOpenNotification(id: string, linkTo?: string) {
    markParentNotificationRead(id, { userId: user?.id, roles });
    void qc.invalidateQueries({ queryKey: parentQk.all });
    const target = resolveNotificationRouteForRoles(linkTo, roles);
    if (target) {
      void navigate({ to: target });
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Notification Centre"
        title="Alerts & School Updates"
        description="Scoped family alerts covering leave approvals, school replies, fee notifications, published report cards, circulars, and transport updates."
        actions={
          data && data.unreadCount > 0 ? (
            <GhostButton type="button" onClick={handleMarkAllRead} className="min-h-[40px]">
              <CheckCheck className="h-4 w-4" /> Mark All Read ({data.unreadCount})
            </GhostButton>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select
          value={category}
          onChange={(e) => setCategory(e.target.value as NotificationCategory | "all")}
          className="w-auto min-w-[200px]"
          aria-label="Filter notifications by category"
        >
          {NOTIFICATION_FILTERS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>
      </div>

      {notifQ.isLoading ? (
        <LoadingRows rows={4} height={64} />
      ) : notifQ.isError ? (
        <ErrorState
          message={notifQ.error instanceof Error ? notifQ.error.message : undefined}
          onRetry={() => void notifQ.refetch()}
        />
      ) : !data || data.notifications.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="No notifications in this view"
          description="School alerts for your linked children will appear here automatically."
        />
      ) : (
        <SectionCard
          title={`Notifications (${data.notifications.length})`}
          description={`${data.unreadCount} unread across linked campuses`}
        >
          <div className="space-y-2.5">
            {data.notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => handleOpenNotification(n.id, n.link_to)}
                className={cn(
                  "flex w-full items-start justify-between gap-4 rounded-[14px] border p-4 text-left transition hover:border-[color:var(--signal)]/50",
                  n.isRead
                    ? "border-line bg-paper-2/30"
                    : "border-[color:var(--signal)]/40 bg-[color:var(--signal-soft)]/40",
                )}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{n.title}</span>
                    {!n.isRead && (
                      <span className="rounded-full bg-[color:var(--signal)] px-2 py-0.5 text-[10px] font-semibold text-white">
                        Unread
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[color:var(--ink-soft)]">{n.message}</p>
                </div>
                <div className="shrink-0 text-right">
                  <StatusPill status={n.isRead ? "draft" : "published"}>{n.category}</StatusPill>
                  <div className="mono mt-1.5 text-[11px] text-[color:var(--ink-soft)]">
                    {n.created_at.slice(0, 10)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </SectionCard>
      )}
    </div>
  );
}
