import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { erpRepo } from "@/lib/storage/repository";
import { DemoAccountsPanel, LoginShell } from "@/components/auth/login-shell";
import { SmoothInput, SmoothPasswordInput } from "@/components/ui/smooth-input";

export const Route = createFileRoute("/parent")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { reason?: string } => ({
    ...(typeof search.reason === "string" ? { reason: search.reason } : {}),
  }),
  component: ParentLoginPage,
});

function ParentLoginPage() {
  const navigate = useNavigate();
  const { reason } = Route.useSearch();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("Please enter your registered parent email.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    setSubmitting(true);
    try {
      const session = await erpRepo.signInWithPassword(cleanEmail, password);
      const roles = erpRepo.getUserRoles(session.user.id);
      if (!roles.includes("parent") && !roles.includes("system_admin")) {
        await erpRepo.signOut();
        throw new Error(
          "This account is not provisioned as a Parent/Guardian portal account. Please contact your campus administrator.",
        );
      }
      await navigate({ to: "/parent-portal" });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <LoginShell
      eyebrow="Parent & Guardian Portal"
      title="Parent sign in"
      subtitle="Access attendance, leave requests, published exam report cards, fees, transport, and direct school communication for all your children."
      footer={
        <div className="space-y-3">
          <div className="rounded-[12px] border border-line bg-paper/70 px-4 py-3 text-xs leading-relaxed text-[color:var(--ink-soft)]">
            <strong className="font-semibold text-foreground">Parent onboarding:</strong> Guardian
            portal logins and child links are provisioned by your campus administrator in the
            Parents &amp; Guardians console.
          </div>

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
                label: "Parent · Rahul Menon (2 children: Aarav X-C & Kiara I-B)",
                email: "rahul.menon@demo.chrysalisconnect.in",
                password: "Parent@123",
                redirectTo: "/parent-portal",
              },
              {
                label: "Parent · Kavitha Tallalli (Om Shant X-C · Varthur)",
                email: "kavitha.tallalli@demo.chrysalisconnect.in",
                password: "Parent@123",
                redirectTo: "/parent-portal",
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
          Your session expired. Please sign in again to continue.
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="parent-email"
            className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]"
          >
            Registered Guardian Email
          </label>
          <SmoothInput
            id="parent-email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (error) setError(null);
            }}
            required
            autoComplete="email"
            placeholder="rahul.menon@demo.chrysalisconnect.in"
          />
        </div>
        <div>
          <label
            htmlFor="parent-password"
            className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]"
          >
            Password
          </label>
          <SmoothPasswordInput
            id="parent-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              if (error) setError(null);
            }}
            required
            autoComplete="current-password"
            placeholder="Enter password"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[10px] border border-[color:var(--ember)]/40 bg-[color:var(--ember)]/10 px-3 py-2 text-xs text-[color:var(--ember)]"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] w-full rounded-[14px] bg-[color:var(--signal)] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
        >
          {submitting ? "Signing in…" : "Sign in to Parent Portal"}
        </button>
      </form>
    </LoginShell>
  );
}
