import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { erpRepo } from "@/lib/storage/repository";
import {
  DevelopmentAccountPanel,
  LoginShell,
  DemoAccountsPanel,
} from "@/components/auth/login-shell";
import { CampusSelectorField } from "@/components/auth/campus-selector-field";
import { listCampuses } from "@/lib/campuses.functions";
import { SmoothInput, SmoothPasswordInput } from "@/components/ui/smooth-input";

export const Route = createFileRoute("/staff")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { reason?: string } => ({
    ...(typeof search.reason === "string" ? { reason: search.reason } : {}),
  }),
  component: StaffLogin,
});

function StaffLogin() {
  const navigate = useNavigate();
  const { reason } = Route.useSearch();
  const { data: campuses = [] } = useQuery({
    queryKey: ["campuses"],
    queryFn: () => listCampuses(),
  });

  const [campusId, setCampusId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const session = await erpRepo.signInWithPassword(email, password);
      const roles = erpRepo.getUserRoles(session.user.id);
      const isCampusAdmin = roles.includes("campus_admin");
      const isTransportAdmin = roles.includes("transport_admin");
      const isTransportStaff = roles.includes("transport_staff");
      const isAdmissionsAdmin = roles.includes("admissions_admin");
      const isAdmissionsStaff = roles.includes("admissions_staff");
      const isSysAdmin = roles.includes("system_admin");
      if (
        !isCampusAdmin &&
        !isTransportAdmin &&
        !isTransportStaff &&
        !isAdmissionsAdmin &&
        !isAdmissionsStaff &&
        !isSysAdmin
      ) {
        await erpRepo.signOut();
        throw new Error("This account is not a staff account.");
      }
      if (!isSysAdmin && !campusId) {
        await erpRepo.signOut();
        throw new Error("Please select your campus first.");
      }
      const primaryBranchRole = isCampusAdmin
        ? "campus_admin"
        : isTransportAdmin
          ? "transport_admin"
          : isTransportStaff
            ? "transport_staff"
            : isAdmissionsAdmin
              ? "admissions_admin"
              : "admissions_staff";
      if (
        !isSysAdmin &&
        campusId &&
        !erpRepo.canAccessBranch(session.user.id, campusId, primaryBranchRole)
      ) {
        await erpRepo.signOut();
        throw new Error("This account does not belong to the selected campus.");
      }
      navigate({
        to:
          isCampusAdmin || isSysAdmin
            ? "/staff-portal"
            : isAdmissionsAdmin || isAdmissionsStaff
              ? "/staff-portal/admissions"
              : "/staff-portal/transport",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <LoginShell
      eyebrow="Staff & Admin Portal"
      title="Staff & Admin Portal"
      subtitle="Campus administrators and system admins can sign in with high-contrast, theme-aware access."
      footer={
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[color:var(--ink-soft)]">
            <Link to="/auth" className="hover:text-[color:var(--ink)]">
              Student
            </Link>
            <span>•</span>
            <Link to="/teacher" className="hover:text-[color:var(--ink)]">
              Teacher
            </Link>
            <span>•</span>
            <Link to="/hr" className="hover:text-[color:var(--ink)]">
              HR
            </Link>
            <span>•</span>
            <Link to="/ceo" className="hover:text-[color:var(--ink)]">
              CEO
            </Link>
            <span>•</span>
            <Link to="/security" className="hover:text-[color:var(--ink)]">
              Security
            </Link>
          </div>
          <DemoAccountsPanel
            accounts={[
              {
                label: "Admin Panel · Varthur",
                email: "panel.admin@demo.chrysalisconnect.in",
                password: "Chrysalis#Admin2026",
                redirectTo: "/staff-portal",
              },
              {
                label: "Campus Admin · Varthur",
                email: "admin.varthur@demo.chrysalisconnect.in",
                password: "Admin@123",
                redirectTo: "/staff-portal",
              },
              {
                label: "System Administrator",
                email: "superadmin@demo.chrysalisconnect.in",
                password: "SuperAdmin@123",
                redirectTo: "/staff-portal",
              },
            ]}
          />

          <DevelopmentAccountPanel kind="staff" campuses={campuses} />
        </div>
      }
    >
      {reason === "expired" && (
        <div
          role="status"
          className="rounded-[10px] border border-[color:var(--amber)]/50 bg-[color:var(--amber)]/10 px-3 py-2 text-xs text-foreground"
        >
          Your session expired. Please log in again to continue.
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
            Campus
          </label>
          <CampusSelectorField value={campusId} onChange={setCampusId} />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
            School email
          </label>
          <SmoothInput
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="admin.varthur@demo.chrysalisconnect.in"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
            Password
          </label>
          <SmoothPasswordInput
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="Password"
          />
        </div>
        {error && (
          <div className="rounded-[10px] border border-[color:var(--ember)]/40 bg-[color:var(--ember)]/10 px-3 py-2 text-xs text-[color:var(--ember)]">
            {error}
          </div>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-[14px] bg-[color:var(--signal)] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
        >
          {submitting ? "…" : "Sign in"}
        </button>
      </form>
    </LoginShell>
  );
}
