import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { getMyIdentity, qk } from "@/lib/school-api";
import { listScopedClassesWithStats } from "@/lib/staff-teacher-api";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { NoticeManager } from "@/components/portal/notice-composer";

export const Route = createFileRoute("/teacher-portal/notices")({
  component: TeacherNotices,
});

function TeacherNotices() {
  const { profile, user, roles } = useAuth();
  const meQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const authorName = profile?.full_name ?? meQ.data?.staff?.full_name ?? "Class Teacher";

  const assignedClassIds = useMemo(() => {
    const classes = listScopedClassesWithStats({
      userId: user?.id,
      roles,
      branchId: profile?.campus_id,
    });
    return classes.filter((c) => c.isAssigned).map((c) => c.id);
  }, [user?.id, roles, profile?.campus_id]);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Communication · Notice Board"
        title="Notice Board"
        description="Read office circulars or compose formatted notices & drafts for your assigned classes and students."
      />
      <NoticeManager
        authorName={authorName}
        authorRole="teacher"
        defaultClassIds={assignedClassIds.slice(0, 1)}
        lockedClassIds={assignedClassIds.length ? assignedClassIds : undefined}
      />
    </div>
  );
}
