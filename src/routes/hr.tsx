import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { erpRepo } from "@/lib/storage/repository";
import { LoginShell, DemoAccountsPanel } from "@/components/auth/login-shell";
import { SmoothInput, SmoothPasswordInput } from "@/components/ui/smooth-input";

export const Route = createFileRoute("/hr")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { reason?: string } => ({
    ...(typeof search.reason === "string" ? { reason: search.reason } : {}),
  }),
  component: HrLogin,
});

function HrLogin() {
  const navigate = useNavigate();
  const { reason } = Route.useSearch();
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
      const allowed = roles.some((r) => r === "hr_admin" || r === "system_admin" || r === "ceo");
      if (!allowed) {
        await erpRepo.signOut();
        throw new Error("This account does not have HR portal access.");
      }
      navigate({ to: "/hr-portal" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <LoginShell
      eyebrow="Human Resources Portal"
      title="HR & Workforce Portal"
      subtitle="Manage employee records, branch headcount, leave approvals, recruitment pipelines, and appraisals."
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
                label: "Org HR Admin · All Branches",
                email: "hr@demo.chrysalisconnect.in",
                password: "HrAdmin@123",
                redirectTo: "/hr-portal",
              },
              {
                label: "Branch HR Partner · Varthur & Whitefield",
                email: "hr.varthur@demo.chrysalisconnect.in",
                password: "HrBranch@123",
                redirectTo: "/hr-portal",
              },
              {
                label: "System Administrator",
                email: "superadmin@demo.chrysalisconnect.in",
                password: "SuperAdmin@123",
                redirectTo: "/hr-portal",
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
            HR email
          </label>
          <SmoothInput
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="hr@demo.chrysalisconnect.in"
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
          {submitting ? "…" : "Sign in to HR Portal"}
        </button>
      </form>
    </LoginShell>
  );
}
