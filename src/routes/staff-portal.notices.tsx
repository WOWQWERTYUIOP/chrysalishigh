import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { NoticeManager } from "@/components/portal/notice-composer";

export const Route = createFileRoute("/staff-portal/notices")({
  component: NoticesPage,
});

function NoticesPage() {
  const { profile } = useAuth();
  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Notice Board"
        title="Notice Board"
        description="Create Normal, Template, or SMS preview notices across Classes, Academic/Institution groups, Activities, Staff, and Transport routes."
      />
      <NoticeManager authorName={profile?.full_name ?? "School Office"} authorRole="admin" />
    </div>
  );
}
