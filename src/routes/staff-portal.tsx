import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { erpRepo } from "@/lib/storage/repository";
import { PortalShell } from "@/components/portal/shell";
import { staffNav, staffDockNav } from "@/components/portal/nav-config";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/staff-portal")({
  ssr: false,
  beforeLoad: async () => {
    const user = erpRepo.getCurrentUser();
    if (!user) {
      const expired = erpRepo.consumeSessionExpiredFlag();
      throw redirect({
        to: "/staff",
        ...(expired ? { search: { reason: "expired" } } : {}),
      });
    }
    const roles = erpRepo.getUserRoles(user.id);
    const ok = roles.some(
      (r) =>
        r === "campus_admin" ||
        r === "transport_admin" ||
        r === "transport_staff" ||
        r === "admissions_admin" ||
        r === "admissions_staff" ||
        r === "system_admin",
    );
    if (!ok) throw redirect({ to: "/staff" });
    return {};
  },
  component: StaffLayout,
});

function StaffLayout() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !session) {
      const expired = erpRepo.consumeSessionExpiredFlag();
      void navigate({
        to: "/staff",
        ...(expired ? { search: { reason: "expired" } } : {}),
      });
    }
  }, [loading, session, navigate]);
  return (
    <PortalShell nav={staffNav} dock={staffDockNav} label="Staff Portal">
      <Outlet />
    </PortalShell>
  );
}
