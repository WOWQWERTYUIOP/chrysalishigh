import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, HelpCircle, Loader2, ShieldAlert } from "lucide-react";
import { erpRepo } from "@/lib/storage/repository";
import {
  DevelopmentAccountPanel,
  LoginShell,
  DemoAccountsPanel,
} from "@/components/auth/login-shell";
import { listCampuses } from "@/lib/campuses.functions";
import { SmoothInput, SmoothPasswordInput } from "@/components/ui/smooth-input";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { reason?: string } => ({
    ...(typeof search.reason === "string" ? { reason: search.reason } : {}),
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const { reason } = Route.useSearch();
  const [view, setView] = useState<"login" | "recovery">("login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [recoveryIdentifier, setRecoveryIdentifier] = useState("");
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);
  const [recoveryResult, setRecoveryResult] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  const { data: campuses = [] } = useQuery({
    queryKey: ["campuses"],
    queryFn: () => listCampuses(),
  });

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const cleanId = identifier.trim();
    if (!cleanId) {
      setError("Please enter your Student ID or registered school email.");
      return;
    }
    if (!password) {
      setError("Please enter your password.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setSubmitting(true);
    try {
      await erpRepo.signInStudent(cleanId, password);
      setSuccessMsg("Login successful. Opening your student dashboard…");
      await navigate({ to: "/dashboard" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecoverySubmit(e: React.FormEvent) {
    e.preventDefault();
    setRecoveryError(null);
    setRecoveryResult(null);

    const clean = recoveryIdentifier.trim();
    if (!clean) {
      setRecoveryError("Enter your Student ID or registered school email.");
      return;
    }
    setRecoverySubmitting(true);
    try {
      const res = await erpRepo.requestPasswordRecovery(clean);
      setRecoveryResult(res.message);
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : "Unable to process recovery request.");
    } finally {
      setRecoverySubmitting(false);
    }
  }

  return (
    <LoginShell
      eyebrow="Student & Parent Portal"
      title={view === "login" ? "Student Log In" : "Account Recovery"}
      subtitle={
        view === "login"
          ? "Log in with your Student ID (or linked school email) and password."
          : "Request help recovering access to your student or parent account."
      }
      footer={
        <div className="space-y-3">
          <div className="rounded-[12px] border border-line bg-paper/70 px-4 py-3 text-xs leading-relaxed text-[color:var(--ink-soft)]">
            <strong className="font-semibold text-foreground">Need help logging in?</strong> Contact
            your campus administrator or class teacher to verify your Student ID or reset your
            password.
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[color:var(--ink-soft)]">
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
            <span>•</span>
            <Link to="/security" className="hover:text-[color:var(--ink)]">
              Security
            </Link>
          </div>

          <DemoAccountsPanel
            accounts={[
              {
                label: "Student · Om Shant (CHV-S00048 · Varthur)",
                email: "student.varthur@demo.chrysalisconnect.in",
                password: "Student@123",
                redirectTo: "/dashboard",
              },
              {
                label: "Student · Aarav Menon (CHV-S00049 · Varthur)",
                email: "aarav.menon@demo.chrysalisconnect.in",
                password: "Student@123",
                redirectTo: "/dashboard",
              },
            ]}
          />

          <DevelopmentAccountPanel kind="student" campuses={campuses} />
        </div>
      }
    >
      {reason === "expired" && view === "login" && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-[10px] border border-[color:var(--amber)]/50 bg-[color:var(--amber)]/10 px-3 py-2.5 text-xs text-foreground"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--amber)]" aria-hidden />
          <span>Your session expired. Please log in again to continue.</span>
        </div>
      )}

      {view === "login" ? (
        <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
          <div>
            <label
              htmlFor="student-identifier"
              className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]"
            >
              Student ID
            </label>
            <SmoothInput
              id="student-identifier"
              type="text"
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                if (error) setError(null);
              }}
              required
              autoComplete="username"
              placeholder="e.g. CHV-S00048 or school email"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="student-password"
                className="block text-xs font-medium text-[color:var(--ink-soft)]"
              >
                Password
              </label>
              <button
                type="button"
                onClick={() => {
                  setRecoveryIdentifier(identifier);
                  setRecoveryResult(null);
                  setRecoveryError(null);
                  setView("recovery");
                }}
                className="text-xs font-medium text-[color:var(--signal)] hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <SmoothPasswordInput
              id="student-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              required
              minLength={6}
              autoComplete="current-password"
              placeholder="Enter your password"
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

          {successMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-[10px] border border-[color:var(--emerald)]/40 bg-[color:var(--emerald)]/10 px-3 py-2 text-xs text-[color:var(--emerald)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              <span>{successMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[14px] bg-[color:var(--signal)] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Logging in…
              </>
            ) : (
              "Log In"
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={handleRecoverySubmit} noValidate className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-[12px] border border-line bg-paper-2 px-3.5 py-3 text-xs leading-relaxed text-[color:var(--ink-soft)]">
            <HelpCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--signal)]"
              aria-hidden
            />
            <span>
              Automated reset emails and OTP recovery require the school&apos;s backend
              authentication service. Submit your Student ID below to record a recovery request or
              visit your campus office directly.
            </span>
          </div>

          <div>
            <label
              htmlFor="recovery-identifier"
              className="mb-1.5 block text-xs font-medium text-[color:var(--ink-soft)]"
            >
              Student ID or registered email
            </label>
            <SmoothInput
              id="recovery-identifier"
              type="text"
              value={recoveryIdentifier}
              onChange={(e) => {
                setRecoveryIdentifier(e.target.value);
                if (recoveryError) setRecoveryError(null);
              }}
              required
              placeholder="e.g. CHV-S00048"
            />
          </div>

          {recoveryError && (
            <div
              role="alert"
              className="rounded-[10px] border border-[color:var(--ember)]/40 bg-[color:var(--ember)]/10 px-3 py-2 text-xs text-[color:var(--ember)]"
            >
              {recoveryError}
            </div>
          )}

          {recoveryResult && (
            <div
              role="status"
              className="rounded-[10px] border border-[color:var(--signal)]/30 bg-[color:var(--signal-soft)] px-3 py-2.5 text-xs leading-relaxed text-foreground"
            >
              {recoveryResult}
            </div>
          )}

          <button
            type="submit"
            disabled={recoverySubmitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[14px] bg-[color:var(--signal)] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
          >
            {recoverySubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Submitting…
              </>
            ) : (
              "Request Recovery Instructions"
            )}
          </button>

          <button
            type="button"
            onClick={() => setView("login")}
            className="w-full rounded-[12px] border border-line bg-paper px-4 py-2.5 text-xs font-medium text-[color:var(--ink-soft)] transition hover:text-foreground"
          >
            Back to Log In
          </button>
        </form>
      )}
    </LoginShell>
  );
}
