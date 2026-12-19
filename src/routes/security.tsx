import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { erpRepo } from "@/lib/storage/repository";
import { LoginShell, DemoAccountsPanel } from "@/components/auth/login-shell";
import { CampusSelectorField } from "@/components/auth/campus-selector-field";
import { SmoothInput, SmoothPasswordInput } from "@/components/ui/smooth-input";

export const Route = createFileRoute("/security")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { reason?: string } => ({
    ...(typeof search.reason === "string" ? { reason: search.reason } : {}),
  }),
  component: SecurityLogin,
});

function SecurityLogin() {
  const navigate = useNavigate();
  const { reason } = Route.useSearch();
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
      const isSecurity = roles.includes("security_staff");
      const isSysAdmin = roles.includes("system_admin");
      if (!isSecurity && !isSysAdmin) {
        await erpRepo.signOut();
        throw new Error("This account does not have security gate access.");
      }
      if (
        isSecurity &&
        !isSysAdmin &&
        campusId &&
        !erpRepo.canAccessBranch(session.user.id, campusId, "security_staff")
      ) {
        await erpRepo.signOut();
        throw new Error("This account is not assigned to the selected branch.");
      }
      navigate({ to: "/security-portal" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <LoginShell
      eyebrow="Campus Gate Operations"
      title="Security & Gate Portal"
      subtitle="Visitor check-ins, bus departure checks, and campus gate incident logs."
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
            <Link to="/staff" className="hover:text-[color:var(--ink)]">
              Staff
            </Link>
            <span>•</span>
            <Link to="/hr" className="hover:text-[color:var(--ink)]">
              HR
            </Link>
            <span>•</span>
            <Link to="/ceo" className="hover:text-[color:var(--ink)]">
              CEO
            </Link>
          </div>
          <DemoAccountsPanel
            accounts={[
              {
                label: "Security Officer · Varthur",
                email: "security.varthur@demo.chrysalisconnect.in",
                password: "Security@123",
                redirectTo: "/security-portal",
              },
              {
                label: "System Administrator",
                email: "superadmin@demo.chrysalisconnect.in",
                password: "SuperAdmin@123",
                redirectTo: "/security-portal",
              },
            ]}
          />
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
            Branch
          </label>
          <CampusSelectorField value={campusId} onChange={setCampusId} />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]">
            Security email
          </label>
          <SmoothInput
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="security.varthur@demo.chrysalisconnect.in"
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
          {submitting ? "…" : "Open Gate Console"}
        </button>
      </form>
    </LoginShell>
  );
}
