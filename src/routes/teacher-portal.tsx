import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { erpRepo } from "@/lib/storage/repository";
import { PortalShell } from "@/components/portal/shell";
import { teacherNav, teacherDockNav } from "@/components/portal/nav-config";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/teacher-portal")({
  ssr: false,
  beforeLoad: async () => {
    const user = erpRepo.getCurrentUser();
    if (!user) {
      const expired = erpRepo.consumeSessionExpiredFlag();
      throw redirect({
        to: "/teacher",
        ...(expired ? { search: { reason: "expired" } } : {}),
      });
    }
    const roles = erpRepo.getUserRoles(user.id);
    const ok = roles.some((r) => r === "teacher" || r === "system_admin");
    if (!ok) throw redirect({ to: "/teacher" });
    return {};
  },
  component: TeacherLayout,
});

function TeacherLayout() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !session) {
      const expired = erpRepo.consumeSessionExpiredFlag();
      void navigate({
        to: "/teacher",
        ...(expired ? { search: { reason: "expired" } } : {}),
      });
    }
  }, [loading, session, navigate]);

  return (
    <PortalShell nav={teacherNav} dock={teacherDockNav} label="Teacher Portal">
      <Outlet />
    </PortalShell>
  );
}
