import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Award, CheckCircle2, Plus, Star, UserCheck } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  ProgressBar,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import {
  hrQk,
  listAppraisals,
  saveAppraisal,
  submitHrAppraisalReview,
  submitManagerAppraisal,
} from "@/lib/hr-api";
import type { StaffAppraisal } from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/performance")({
  component: HrPerformancePage,
});

function HrPerformancePage() {
  const qc = useQueryClient();
  const { user, profile } = useAuth();
  const { selectedBranchId } = useBranchScope();
  const [formOpen, setFormOpen] = useState(false);
  const [activeAction, setActiveAction] = useState<{
    appraisal: StaffAppraisal;
    mode: "manager" | "hr";
  } | null>(null);

  const [empId, setEmpId] = useState("");
  const [cycle, setCycle] = useState("2026-27 Mid-Year");
  const [pedagogy, setPedagogy] = useState("90");
  const [punctuality, setPunctuality] = useState("92");
  const [collaboration, setCollaboration] = useState("90");
  const [recommendation, setRecommendation] =
    useState<StaffAppraisal["recommendation"]>("Exceeds Expectations");
  const [status, setStatus] = useState<StaffAppraisal["status"]>("manager_review");
  const [summary, setSummary] = useState("");
  const [devPlan, setDevPlan] = useState("");

  // Manager / HR Review drawer state
  const [mgrRating, setMgrRating] = useState("4.4");
  const [mgrComments, setMgrComments] = useState("");
  const [mgrPed, setMgrPed] = useState("90");
  const [mgrPun, setMgrPun] = useState("92");
  const [mgrCol, setMgrCol] = useState("90");
  const [mgrRec, setMgrRec] = useState<StaffAppraisal["recommendation"]>("Exceeds Expectations");
  const [hrNotes, setHrNotes] = useState("");
  const [hrFinalRating, setHrFinalRating] = useState("4.5");

  const { data, isLoading } = useQuery({
    queryKey: hrQk.appraisals(user?.id, selectedBranchId),
    queryFn: () => listAppraisals({ userId: user?.id, branchId: selectedBranchId }),
  });

  const saveMut = useMutation({
    mutationFn: () => {
      const ped = Number(pedagogy) || 85;
      const pun = Number(punctuality) || 85;
      const col = Number(collaboration) || 85;
      const rating = Math.round(((ped + pun + col) / 3 / 20) * 10) / 10;
      return saveAppraisal({
        employee_id: empId || data?.employees[0]?.id || "",
        cycle,
        reviewer_name: profile?.full_name ?? "HR Review Committee",
        rating,
        pedagogy_score: ped,
        punctuality_score: pun,
        collaboration_score: col,
        recommendation,
        summary,
        development_plan: devPlan.trim() || null,
        status,
      });
    },
    onSuccess: () => {
      toast.success("Appraisal cycle record saved.");
      qc.invalidateQueries({ queryKey: ["hr"] });
      setFormOpen(false);
      setSummary("");
      setDevPlan("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const mgrMut = useMutation({
    mutationFn: (appraisalId: string) =>
      submitManagerAppraisal({
        appraisalId,
        manager_rating: Number(mgrRating) || 4,
        manager_comments: mgrComments,
        pedagogy_score: Number(mgrPed) || 85,
        punctuality_score: Number(mgrPun) || 85,
        collaboration_score: Number(mgrCol) || 85,
        recommendation: mgrRec,
        development_plan: devPlan.trim() || null,
      }),
    onSuccess: () => {
      toast.success("Manager evaluation submitted for HR Sign-off.");
      setActiveAction(null);
      setMgrComments("");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const hrSignMut = useMutation({
    mutationFn: (appraisalId: string) =>
      submitHrAppraisalReview({
        appraisalId,
        hr_review_notes: hrNotes,
        final_rating: Number(hrFinalRating) || 4.2,
      }),
    onSuccess: () => {
      toast.success("Appraisal finalized by HR.");
      setActiveAction(null);
      setHrNotes("");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const empMap = new Map((data?.employees ?? []).map((e) => [e.id, e]));
  const branchMap = new Map((data?.branches ?? []).map((b) => [b.id, b]));
  const appraisals = data?.appraisals ?? [];
  const completed = appraisals.filter((a) => a.status === "completed");
  const avgRating = completed.length
    ? Math.round((completed.reduce((s, a) => s + a.rating, 0) / completed.length) * 10) / 10
    : 0;

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Multi-Actor Performance Management"
        title="Staff Appraisals & Development Plans"
        description="Three-stage appraisal pipeline (Self Review → Manager Evaluation → HR Final Sign-off) with competency scoring and development plans."
        actions={
          <PrimaryButton onClick={() => setFormOpen((o) => !o)}>
            <Plus className="h-4 w-4" />
            Create / Update Appraisal
          </PrimaryButton>
        }
      />

      {formOpen && (
        <SectionCard className="mb-6" title="Initiate or Record Staff Appraisal">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              saveMut.mutate();
            }}
          >
            <Field label="Employee" required>
              <Select
                value={empId || data?.employees[0]?.id || ""}
                onChange={(e) => setEmpId(e.target.value)}
              >
                {(data?.employees ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name} ({e.employee_no})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Appraisal Cycle" required>
              <Select value={cycle} onChange={(e) => setCycle(e.target.value)}>
                {(data?.config?.appraisal_cycles ?? ["2026-27 Mid-Year", "2025-26 Annual"]).map(
                  (cyc) => (
                    <option key={cyc} value={cyc}>
                      {cyc}
                    </option>
                  ),
                )}
              </Select>
            </Field>
            <Field label="Workflow Stage">
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as StaffAppraisal["status"])}
              >
                <option value="self_pending">Self Review Pending</option>
                <option value="manager_review">Manager Evaluation</option>
                <option value="hr_review">HR Sign-Off</option>
                <option value="completed">Completed</option>
              </Select>
            </Field>
            <Field label="Pedagogy / Execution (%)">
              <TextInput
                type="number"
                min={1}
                max={100}
                value={pedagogy}
                onChange={(e) => setPedagogy(e.target.value)}
              />
            </Field>
            <Field label="Punctuality (%)">
              <TextInput
                type="number"
                min={1}
                max={100}
                value={punctuality}
                onChange={(e) => setPunctuality(e.target.value)}
              />
            </Field>
            <Field label="Collaboration (%)">
              <TextInput
                type="number"
                min={1}
                max={100}
                value={collaboration}
                onChange={(e) => setCollaboration(e.target.value)}
              />
            </Field>
            <Field label="Recommendation">
              <Select
                value={recommendation}
                onChange={(e) =>
                  setRecommendation(e.target.value as StaffAppraisal["recommendation"])
                }
              >
                <option value="Promotion Ready">Promotion Ready</option>
                <option value="Exceeds Expectations">Exceeds Expectations</option>
                <option value="Meets Expectations">Meets Expectations</option>
                <option value="Needs Coaching">Needs Coaching</option>
              </Select>
            </Field>
            <Field label="Development Plan">
              <TextInput
                value={devPlan}
                onChange={(e) => setDevPlan(e.target.value)}
                placeholder="PD workshops, mentoring goals…"
              />
            </Field>
            <Field label="Reviewer Summary" required className="sm:col-span-3">
              <TextArea
                required
                className="min-h-20"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Key achievements, classroom impact, and next-year goals…"
              />
            </Field>
            <div className="flex gap-2 sm:col-span-3">
              <PrimaryButton type="submit" loading={saveMut.isPending}>
                Save Appraisal
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setFormOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {activeAction && (
        <SectionCard
          className="mb-6"
          title={
            activeAction.mode === "manager"
              ? `Manager Evaluation · ${empMap.get(activeAction.appraisal.employee_id)?.full_name ?? ""}`
              : `HR Final Sign-Off · ${empMap.get(activeAction.appraisal.employee_id)?.full_name ?? ""}`
          }
        >
          {activeAction.mode === "manager" ? (
            <form
              className="grid gap-3 sm:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault();
                mgrMut.mutate(activeAction.appraisal.id);
              }}
            >
              <Field label="Manager Rating (1-5)">
                <TextInput
                  type="number"
                  step="0.1"
                  min={1}
                  max={5}
                  value={mgrRating}
                  onChange={(e) => setMgrRating(e.target.value)}
                />
              </Field>
              <Field label="Recommendation">
                <Select
                  value={mgrRec}
                  onChange={(e) => setMgrRec(e.target.value as StaffAppraisal["recommendation"])}
                >
                  <option value="Promotion Ready">Promotion Ready</option>
                  <option value="Exceeds Expectations">Exceeds Expectations</option>
                  <option value="Meets Expectations">Meets Expectations</option>
                  <option value="Needs Coaching">Needs Coaching</option>
                </Select>
              </Field>
              <Field label="Development Plan">
                <TextInput
                  value={devPlan}
                  onChange={(e) => setDevPlan(e.target.value)}
                  placeholder="Optional growth plan"
                />
              </Field>
              <Field label="Domain / Pedagogy (%)">
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  value={mgrPed}
                  onChange={(e) => setMgrPed(e.target.value)}
                />
              </Field>
              <Field label="Punctuality (%)">
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  value={mgrPun}
                  onChange={(e) => setMgrPun(e.target.value)}
                />
              </Field>
              <Field label="Collaboration (%)">
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  value={mgrCol}
                  onChange={(e) => setMgrCol(e.target.value)}
                />
              </Field>
              <Field label="Manager Comments" required className="sm:col-span-3">
                <TextArea
                  required
                  className="min-h-20"
                  value={mgrComments}
                  onChange={(e) => setMgrComments(e.target.value)}
                />
              </Field>
              <div className="flex gap-2 sm:col-span-3">
                <PrimaryButton type="submit" loading={mgrMut.isPending}>
                  Submit Manager Review
                </PrimaryButton>
                <GhostButton type="button" onClick={() => setActiveAction(null)}>
                  Cancel
                </GhostButton>
              </div>
            </form>
          ) : (
            <form
              className="grid gap-3 sm:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault();
                hrSignMut.mutate(activeAction.appraisal.id);
              }}
            >
              <Field label="Final Calibrated Rating (1-5)">
                <TextInput
                  type="number"
                  step="0.1"
                  min={1}
                  max={5}
                  value={hrFinalRating}
                  onChange={(e) => setHrFinalRating(e.target.value)}
                />
              </Field>
              <Field label="HR Calibration Notes" required className="sm:col-span-2">
                <TextInput
                  required
                  value={hrNotes}
                  onChange={(e) => setHrNotes(e.target.value)}
                  placeholder="Calibration sign-off remarks (manual compensation review if applicable)"
                />
              </Field>
              <div className="flex gap-2 sm:col-span-3">
                <PrimaryButton type="submit" loading={hrSignMut.isPending}>
                  Finalise Appraisal Cycle
                </PrimaryButton>
                <GhostButton type="button" onClick={() => setActiveAction(null)}>
                  Cancel
                </GhostButton>
              </div>
            </form>
          )}
        </SectionCard>
      )}

      {isLoading ? (
        <LoadingRows rows={4} height={80} />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatCard
              icon={Award}
              label="Reviews Logged"
              value={appraisals.length}
              hint="Across multi-actor stages"
              tone="signal"
            />
            <StatCard
              icon={Star}
              label="Average Final Rating"
              value={`${avgRating || "—"} / 5`}
              hint={`${completed.length} completed appraisal(s)`}
              tone="signal"
            />
            <StatCard
              icon={Award}
              label="Awaiting Manager / HR"
              value={appraisals.filter((a) => a.status !== "completed").length}
              hint="Active review pipeline"
              tone="muted"
            />
          </div>

          {appraisals.length === 0 ? (
            <EmptyState
              title="No appraisals recorded yet"
              description="Use 'Create / Update Appraisal' or let staff submit self-appraisals."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {appraisals.map((a) => {
                const emp = empMap.get(a.employee_id);
                const br = branchMap.get(a.branch_id);
                return (
                  <SectionCard key={a.id}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="mono text-[10px] uppercase tracking-wider text-[color:var(--signal)]">
                          {a.cycle} · {br?.code ?? ""}
                        </span>
                        <h3 className="mt-0.5 text-base font-semibold">
                          {emp?.full_name ?? "Employee"}
                        </h3>
                        <p className="text-xs text-[color:var(--ink-soft)]">
                          Reviewer: {a.reviewer_name}
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="text-xl font-bold text-[color:var(--signal)]">
                          {a.rating.toFixed(1)}/5
                        </div>
                        <StatusPill status={a.status === "completed" ? "approved" : "pending"}>
                          {a.status.replace(/_/g, " ")}
                        </StatusPill>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-1.5 text-[11px]">
                      <span className="rounded-full border border-line bg-paper-2 px-2.5 py-0.5">
                        Self: {a.self_rating != null ? `${a.self_rating}/5` : "Pending"}
                      </span>
                      <span className="rounded-full border border-line bg-paper-2 px-2.5 py-0.5">
                        Manager: {a.manager_rating != null ? `${a.manager_rating}/5` : "Pending"}
                      </span>
                      <span className="rounded-full border border-line bg-paper-2 px-2.5 py-0.5">
                        HR: {a.hr_reviewed_by ?? "Pending"}
                      </span>
                    </div>

                    <div className="mt-4 space-y-2">
                      <ProgressBar value={a.pedagogy_score} label="Domain / Pedagogy" />
                      <ProgressBar value={a.punctuality_score} label="Punctuality & Compliance" />
                      <ProgressBar
                        value={a.collaboration_score}
                        label="Collaboration & Leadership"
                      />
                    </div>

                    {a.self_summary && (
                      <div className="mt-3 rounded-[12px] border border-line bg-paper-2/40 p-2.5 text-xs">
                        <strong className="text-foreground">Self Appraisal: </strong>
                        <span className="text-[color:var(--ink-soft)]">{a.self_summary}</span>
                      </div>
                    )}

                    <div className="mt-2 rounded-[12px] border border-line bg-paper-2/60 p-3 text-xs leading-relaxed text-[color:var(--ink-soft)]">
                      <strong className="text-foreground">{a.recommendation}: </strong>
                      {a.manager_comments || a.summary}
                      {a.development_plan && (
                        <div className="mt-1.5 text-[11px] text-foreground">
                          <strong>Development Plan:</strong> {a.development_plan}
                        </div>
                      )}
                      {a.hr_review_notes && (
                        <div className="mt-1 text-[11px] text-[color:var(--signal)]">
                          <strong>HR Sign-Off:</strong> {a.hr_review_notes}
                        </div>
                      )}
                    </div>

                    {a.status !== "completed" && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <GhostButton
                          type="button"
                          className="text-xs"
                          onClick={() => {
                            setMgrRating(String(a.manager_rating ?? a.rating ?? 4.2));
                            setMgrComments(a.manager_comments ?? a.summary ?? "");
                            setActiveAction({ appraisal: a, mode: "manager" });
                          }}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          Manager Review
                        </GhostButton>
                        <PrimaryButton
                          type="button"
                          className="text-xs"
                          onClick={() => {
                            setHrFinalRating(String(a.manager_rating ?? a.rating ?? 4.2));
                            setHrNotes(a.hr_review_notes ?? "Calibrated and approved.");
                            setActiveAction({ appraisal: a, mode: "hr" });
                          }}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          HR Sign-Off
                        </PrimaryButton>
                      </div>
                    )}
                  </SectionCard>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
