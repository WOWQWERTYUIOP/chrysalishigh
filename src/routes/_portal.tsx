import { createFileRoute, Outlet, useNavigate, redirect } from "@tanstack/react-router";
import { useEffect } from "react";
import { erpRepo } from "@/lib/storage/repository";
import { PortalShell } from "@/components/portal/shell";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_portal")({
  ssr: false,
  beforeLoad: async () => {
    const user = erpRepo.getCurrentUser();
    if (!user) {
      const expired = erpRepo.consumeSessionExpiredFlag();
      throw redirect({
        to: "/auth",
        ...(expired ? { search: { reason: "expired" } } : {}),
      });
    }
    const roles = erpRepo.getUserRoles(user.id);
    const allowed = ["student", "parent", "system_admin"];
    const ok = roles.some((r) => allowed.includes(r));
    if (!ok) {
      if (roles.includes("ceo")) throw redirect({ to: "/ceo-portal" });
      if (roles.includes("hr_admin")) throw redirect({ to: "/hr-portal" });
      if (roles.includes("teacher")) throw redirect({ to: "/teacher-portal" });
      if (roles.includes("campus_admin")) throw redirect({ to: "/staff-portal" });
      if (roles.includes("security_staff")) throw redirect({ to: "/security-portal" });
      throw redirect({ to: "/auth" });
    }
    return { userId: user.id };
  },
  component: PortalLayout,
});

function PortalLayout() {
  const { session, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !session) {
      const expired = erpRepo.consumeSessionExpiredFlag();
      void navigate({
        to: "/auth",
        ...(expired ? { search: { reason: "expired" } } : {}),
      });
    }
  }, [loading, session, navigate]);

  return (
    <PortalShell>
      <Outlet />
    </PortalShell>
  );
}
