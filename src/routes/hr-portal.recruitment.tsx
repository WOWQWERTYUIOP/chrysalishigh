import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Briefcase,
  CalendarClock,
  CheckSquare,
  Download,
  FileUp,
  Plus,
  Square,
  UserCheck2,
  UserPlus,
  X,
} from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  TextArea,
  TextInput,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import { fileVault } from "@/lib/storage/file-vault";
import {
  CANONICAL_CANDIDATE_STAGES,
  addCandidate,
  convertJoinedCandidateToEmployee,
  createOpening,
  hrQk,
  listRecruitment,
  normalizeCandidateStage,
  scheduleCandidateInterview,
  updateCandidate,
  updateCandidateInterviewResult,
  updateCandidateStage,
  updateOpeningStatus,
} from "@/lib/hr-api";
import type {
  CandidateStage,
  EmployeeCategory,
  EmploymentType,
  OpeningStatus,
  RecruitmentCandidate,
  RecruitmentInterviewLog,
  StoredAttachmentMeta,
} from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/recruitment")({
  component: HrRecruitmentPage,
});

function HrRecruitmentPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { selectedBranchId, branches } = useBranchScope();
  const [reqOpen, setReqOpen] = useState(false);
  const [candOpen, setCandOpen] = useState(false);
  const [stageFilter, setStageFilter] = useState("all");
  const [interviewTarget, setInterviewTarget] = useState<RecruitmentCandidate | null>(null);

  const [reqBranch, setReqBranch] = useState("");
  const [reqDept, setReqDept] = useState("");
  const [reqTitle, setReqTitle] = useState("");
  const [reqCategory, setReqCategory] = useState<EmployeeCategory>("Teaching");
  const [reqEmpType, setReqEmpType] = useState<EmploymentType>("Full-Time");
  const [reqPositions, setReqPositions] = useState("1");
  const [reqPriority, setReqPriority] = useState<"high" | "normal">("normal");
  const [reqManager, setReqManager] = useState("Campus Principal");
  const [reqQual, setReqQual] = useState("Postgraduate + B.Ed");
  const [reqDate, setReqDate] = useState(
    new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10),
  );

  const [candOpeningId, setCandOpeningId] = useState("");
  const [candName, setCandName] = useState("");
  const [candEmail, setCandEmail] = useState("");
  const [candPhone, setCandPhone] = useState("+91 98");
  const [candQual, setCandQual] = useState("M.Sc, B.Ed");
  const [candSource, setCandSource] = useState("Direct Application");
  const [candExp, setCandExp] = useState("4");
  const [candNotes, setCandNotes] = useState("");
  const [candResume, setCandResume] = useState<StoredAttachmentMeta | null>(null);
  const [uploadingResume, setUploadingResume] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: hrQk.recruitment(user?.id, selectedBranchId),
    queryFn: () => listRecruitment({ userId: user?.id, branchId: selectedBranchId }),
  });

  const createReqMut = useMutation({
    mutationFn: () =>
      createOpening({
        branch_id:
          reqBranch || (selectedBranchId !== "all" ? selectedBranchId : branches[0]?.id || ""),
        department_id: reqDept || data?.departments[0]?.id || "",
        designation_title: reqTitle,
        category: reqCategory,
        employment_type: reqEmpType,
        required_qualification: reqQual,
        positions: Number(reqPositions) || 1,
        priority: reqPriority,
        hiring_manager: reqManager,
        target_date: reqDate,
      }),
    onSuccess: () => {
      toast.success("Job requisition created.");
      qc.invalidateQueries({ queryKey: ["hr"] });
      setReqOpen(false);
      setReqTitle("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addCandMut = useMutation({
    mutationFn: () => {
      const openingId = candOpeningId || data?.openings[0]?.id || "";
      const opening = data?.openings.find((o) => o.id === openingId);
      return addCandidate({
        opening_id: openingId,
        branch_id: opening?.branch_id ?? branches[0]?.id ?? "",
        full_name: candName,
        email: candEmail,
        phone: candPhone,
        qualification: candQual,
        source: candSource,
        experience_years: Number(candExp) || 1,
        resume_doc: candResume,
        notes: candNotes,
      });
    },
    onSuccess: () => {
      toast.success("Candidate added to 11-stage ATS pipeline.");
      qc.invalidateQueries({ queryKey: ["hr"] });
      setCandOpen(false);
      setCandName("");
      setCandEmail("");
      setCandNotes("");
      setCandResume(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const stageMut = useMutation({
    mutationFn: ({ candidateId, stage }: { candidateId: string; stage: CandidateStage }) =>
      updateCandidateStage({ candidateId, stage }),
    onSuccess: (updated) => {
      toast.success(`${updated.full_name} moved to ${updated.stage}.`);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateCandMut = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof updateCandidate>[1] }) =>
      updateCandidate(id, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hr"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const updateStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: OpeningStatus }) =>
      updateOpeningStatus(id, status),
    onSuccess: () => {
      toast.success("Opening status updated.");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
  });

  const convertMut = useMutation({
    mutationFn: (candidateId: string) => convertJoinedCandidateToEmployee({ candidateId }),
    onSuccess: ({ employee }) => {
      toast.success(
        `${employee.full_name} converted to Employee ${employee.employee_no} with Onboarding Checklist.`,
      );
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const branchMap = new Map((data?.branches ?? []).map((b) => [b.id, b]));
  const deptMap = new Map((data?.departments ?? []).map((d) => [d.id, d]));
  const openingMap = new Map((data?.openings ?? []).map((o) => [o.id, o]));
  const candidates = (data?.candidates ?? []).filter(
    (c) => stageFilter === "all" || normalizeCandidateStage(c.stage) === stageFilter,
  );

  async function handleResumePick(file: File | undefined) {
    if (!file) return;
    setUploadingResume(true);
    try {
      const stored = await fileVault.saveFile(file, "hr-candidate-cvs");
      setCandResume(stored);
      toast.success(`Uploaded CV: ${stored.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload CV.");
    } finally {
      setUploadingResume(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Talent Acquisition · 11-Stage ATS"
        title="Recruitment & Onboarding Conversion"
        description="Manage job requisitions, CVs, multi-round interview scorecards, 11-stage candidate flow, and Joined-only Employee Master conversion."
        actions={
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => setCandOpen((o) => !o)}>
              <UserPlus className="h-4 w-4" />
              Add Candidate
            </GhostButton>
            <PrimaryButton onClick={() => setReqOpen((o) => !o)}>
              <Plus className="h-4 w-4" />
              New Requisition
            </PrimaryButton>
          </div>
        }
      />

      {reqOpen && (
        <SectionCard className="mb-6" title="Open New Requisition">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              createReqMut.mutate();
            }}
          >
            <Field label="Role / Designation" required>
              <TextInput
                required
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                placeholder="e.g. TGT English"
              />
            </Field>
            <Field label="Branch" required>
              <Select
                value={
                  reqBranch ||
                  (selectedBranchId !== "all" ? selectedBranchId : branches[0]?.id || "")
                }
                onChange={(e) => setReqBranch(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Department" required>
              <Select
                value={reqDept || data?.departments[0]?.id || ""}
                onChange={(e) => setReqDept(e.target.value)}
              >
                {(data?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Category">
              <Select value={reqCategory} onChange={(e) => setReqCategory(e.target.value)}>
                <option value="Teaching">Teaching</option>
                <option value="Non-Teaching">Non-Teaching</option>
                <option value="Admin">Admin</option>
                <option value="HR">HR</option>
                <option value="Finance">Finance</option>
                <option value="Transport">Transport</option>
                <option value="Security">Security</option>
              </Select>
            </Field>
            <Field label="Employment Type">
              <Select
                value={reqEmpType}
                onChange={(e) => setReqEmpType(e.target.value as EmploymentType)}
              >
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Probation">Probation</option>
              </Select>
            </Field>
            <Field label="Required Qualification">
              <TextInput value={reqQual} onChange={(e) => setReqQual(e.target.value)} />
            </Field>
            <Field label="Positions">
              <TextInput
                type="number"
                min={1}
                max={20}
                value={reqPositions}
                onChange={(e) => setReqPositions(e.target.value)}
              />
            </Field>
            <Field label="Priority">
              <Select
                value={reqPriority}
                onChange={(e) => setReqPriority(e.target.value as "high" | "normal")}
              >
                <option value="normal">Normal</option>
                <option value="high">High Priority</option>
              </Select>
            </Field>
            <Field label="Hiring Manager">
              <TextInput value={reqManager} onChange={(e) => setReqManager(e.target.value)} />
            </Field>
            <Field label="Target Fill Date">
              <TextInput type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} />
            </Field>
            <div className="flex items-end gap-2 sm:col-span-2">
              <PrimaryButton type="submit" loading={createReqMut.isPending}>
                Create Requisition
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setReqOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {candOpen && (
        <SectionCard className="mb-6" title="Add Candidate to ATS Pipeline">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              addCandMut.mutate();
            }}
          >
            <Field label="Opening" required>
              <Select
                value={candOpeningId || data?.openings[0]?.id || ""}
                onChange={(e) => setCandOpeningId(e.target.value)}
              >
                {(data?.openings ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.designation_title} ({branchMap.get(o.branch_id)?.code ?? ""})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Candidate Name" required>
              <TextInput required value={candName} onChange={(e) => setCandName(e.target.value)} />
            </Field>
            <Field label="Email" required>
              <TextInput
                required
                type="email"
                value={candEmail}
                onChange={(e) => setCandEmail(e.target.value)}
              />
            </Field>
            <Field label="Phone">
              <TextInput value={candPhone} onChange={(e) => setCandPhone(e.target.value)} />
            </Field>
            <Field label="Qualification">
              <TextInput value={candQual} onChange={(e) => setCandQual(e.target.value)} />
            </Field>
            <Field label="Source">
              <Select value={candSource} onChange={(e) => setCandSource(e.target.value)}>
                <option value="Direct Application">Direct Application</option>
                <option value="Referral">Employee Referral</option>
                <option value="Campus Walk-In">Campus Walk-In</option>
                <option value="Job Board">Job Board</option>
              </Select>
            </Field>
            <Field label="Experience (yrs)">
              <TextInput
                type="number"
                min={0}
                max={40}
                value={candExp}
                onChange={(e) => setCandExp(e.target.value)}
              />
            </Field>
            <Field label="CV / Resume Upload (PDF/DOCX)">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-[12px] border border-line bg-paper-2 px-3 py-2 text-xs font-medium hover:border-[color:var(--signal)]">
                <FileUp className="h-4 w-4 text-[color:var(--signal)]" />
                <span>
                  {uploadingResume ? "Uploading…" : candResume ? candResume.name : "Attach CV"}
                </span>
                <input
                  type="file"
                  className="hidden"
                  accept=".pdf,.doc,.docx,.txt"
                  onChange={(e) => handleResumePick(e.target.files?.[0])}
                />
              </label>
            </Field>
            <Field label="Evaluation Notes">
              <TextInput
                value={candNotes}
                onChange={(e) => setCandNotes(e.target.value)}
                placeholder="Initial screening summary"
              />
            </Field>
            <div className="flex gap-2 sm:col-span-3">
              <PrimaryButton type="submit" loading={addCandMut.isPending || uploadingResume}>
                Add Candidate
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setCandOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {isLoading ? (
        <LoadingRows rows={5} height={64} />
      ) : (
        <div className="space-y-6">
          <SectionCard title="Open Requisitions" description="Active hiring needs across branches">
            {(data?.openings.length ?? 0) === 0 ? (
              <EmptyState title="No requisitions in this scope" icon={Briefcase} />
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {(data?.openings ?? []).map((op) => {
                  const br = branchMap.get(op.branch_id);
                  const dept = deptMap.get(op.department_id);
                  return (
                    <div
                      key={op.id}
                      className="rounded-[16px] border border-line bg-paper-2/50 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold">{op.designation_title}</h3>
                            {op.priority === "high" && (
                              <StatusPill status="pending">High Priority</StatusPill>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
                            {br?.name.replace("Chrysalis High · ", "") ?? op.branch_id} ·{" "}
                            {dept?.name ?? ""} · {op.positions} position(s)
                          </p>
                          <p className="mono mt-1 text-[11px] text-[color:var(--ink-soft)]">
                            {op.category ?? "Teaching"} · {op.employment_type ?? "Full-Time"} ·
                            Target {op.target_date}
                          </p>
                        </div>
                        <Select
                          value={op.status}
                          onChange={(e) =>
                            updateStatusMut.mutate({
                              id: op.id,
                              status: e.target.value as OpeningStatus,
                            })
                          }
                          className="h-8 w-32 py-1 text-xs"
                        >
                          <option value="open">Open</option>
                          <option value="interviewing">Interviewing</option>
                          <option value="offer_released">Offer Released</option>
                          <option value="closed">Closed</option>
                        </Select>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="11-Stage Candidate Pipeline & Conversion"
            description="Schedule interviews, attach CVs, track stage history, and convert 'Joined' candidates into the Employee Master."
            actions={
              <Select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                className="h-9 w-48 py-1 text-xs"
              >
                <option value="all">All 11 Stages ({data?.candidates.length ?? 0})</option>
                {CANONICAL_CANDIDATE_STAGES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            }
          >
            {candidates.length === 0 ? (
              <EmptyState
                title="No candidates in this stage"
                description="Add a candidate or switch stage filter."
              />
            ) : (
              <div className="space-y-3">
                {candidates.map((c) => {
                  const op = openingMap.get(c.opening_id);
                  const br = branchMap.get(c.branch_id);
                  const stage = normalizeCandidateStage(c.stage);
                  const isJoined = stage === "Joined";
                  return (
                    <div key={c.id} className="rounded-[16px] border border-line bg-paper-2/40 p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold">{c.full_name}</span>
                            <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                              {c.experience_years} yrs exp
                            </span>
                            <StatusPill
                              status={
                                stage === "Joined" ||
                                stage === "Offer Accepted" ||
                                stage === "Selected"
                                  ? "approved"
                                  : stage === "Rejected" || stage === "Withdrawn"
                                    ? "declined"
                                    : "pending"
                              }
                            >
                              {stage}
                            </StatusPill>
                            {c.converted_employee_id && (
                              <Link
                                to="/hr-portal/directory"
                                search={{ employeeId: c.converted_employee_id }}
                                className="inline-flex items-center gap-1 rounded-full bg-[color:var(--signal-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[color:var(--signal)] hover:underline"
                              >
                                <UserCheck2 className="h-3 w-3" />
                                Converted to Employee
                              </Link>
                            )}
                          </div>
                          <div className="mt-1 text-xs text-[color:var(--ink-soft)]">
                            {op?.designation_title ?? "Opening"} ·{" "}
                            {br?.name.replace("Chrysalis High · ", "") ?? ""} · {c.email} ·{" "}
                            {c.source ?? "Direct"}
                          </div>
                          {c.notes && <p className="mt-1.5 text-xs text-foreground">{c.notes}</p>}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            value={stage}
                            disabled={Boolean(c.converted_employee_id) || stageMut.isPending}
                            onChange={(e) =>
                              stageMut.mutate({
                                candidateId: c.id,
                                stage: e.target.value as CandidateStage,
                              })
                            }
                            className="h-9 w-44 py-1 text-xs"
                          >
                            {CANONICAL_CANDIDATE_STAGES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </Select>

                          <GhostButton
                            type="button"
                            className="h-9 px-3 text-xs"
                            onClick={() => setInterviewTarget(c)}
                          >
                            <CalendarClock className="h-3.5 w-3.5" />
                            Interviews ({c.interviews?.length ?? 0})
                          </GhostButton>

                          {c.resume_doc && (
                            <GhostButton
                              type="button"
                              className="h-9 px-3 text-xs"
                              onClick={async () => {
                                const ok = await fileVault.downloadFile(c.resume_doc!);
                                if (!ok) toast.error("CV file not found in local vault.");
                              }}
                            >
                              <Download className="h-3.5 w-3.5" />
                              CV
                            </GhostButton>
                          )}

                          {isJoined && !c.converted_employee_id && (
                            <PrimaryButton
                              type="button"
                              loading={convertMut.isPending}
                              onClick={() => convertMut.mutate(c.id)}
                              className="h-9 px-3 text-xs"
                            >
                              <UserCheck2 className="h-3.5 w-3.5" />
                              Convert to Employee
                            </PrimaryButton>
                          )}
                        </div>
                      </div>

                      {(c.stage_history?.length ?? 0) > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] text-[color:var(--ink-soft)]">
                          {(c.stage_history ?? []).slice(-4).map((h, i) => (
                            <span
                              key={i}
                              className="rounded-full border border-line bg-paper px-2 py-0.5"
                            >
                              {h.from_stage ? `${h.from_stage} → ` : ""}
                              <strong>{h.to_stage}</strong> ({h.at.slice(0, 10)})
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-3 flex flex-wrap gap-3 border-t border-line pt-3">
                        <ChecklistToggle
                          label="Documents Verified"
                          checked={c.onboarding_docs_verified}
                          onToggle={() =>
                            updateCandMut.mutate({
                              id: c.id,
                              patch: { onboarding_docs_verified: !c.onboarding_docs_verified },
                            })
                          }
                        />
                        <ChecklistToggle
                          label="Background Check"
                          checked={c.onboarding_bg_check}
                          onToggle={() =>
                            updateCandMut.mutate({
                              id: c.id,
                              patch: { onboarding_bg_check: !c.onboarding_bg_check },
                            })
                          }
                        />
                        <ChecklistToggle
                          label="System & ID Ready"
                          checked={c.onboarding_system_ready}
                          onToggle={() =>
                            updateCandMut.mutate({
                              id: c.id,
                              patch: { onboarding_system_ready: !c.onboarding_system_ready },
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {interviewTarget && (
        <InterviewModal
          candidate={
            (data?.candidates ?? []).find((c) => c.id === interviewTarget.id) ?? interviewTarget
          }
          onClose={() => setInterviewTarget(null)}
        />
      )}
    </div>
  );
}

function InterviewModal({
  candidate,
  onClose,
}: {
  candidate: RecruitmentCandidate;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [roundName, setRoundName] = useState("Demo Lesson & Academic Panel");
  const [scheduledAt, setScheduledAt] = useState(
    new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16),
  );
  const [mode, setMode] = useState<RecruitmentInterviewLog["mode"]>("Demo Lesson");
  const [interviewer, setInterviewer] = useState("Principal & Subject HoD");

  const [rating, setRating] = useState("4");
  const [recommendation, setRecommendation] =
    useState<NonNullable<RecruitmentInterviewLog["recommendation"]>>("Proceed");
  const [feedback, setFeedback] = useState("");

  const scheduleMut = useMutation({
    mutationFn: () =>
      scheduleCandidateInterview({
        candidateId: candidate.id,
        round_name: roundName,
        scheduled_at: scheduledAt,
        mode,
        interviewer,
      }),
    onSuccess: () => {
      toast.success("Interview round scheduled.");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const feedbackMut = useMutation({
    mutationFn: (interviewId: string) =>
      updateCandidateInterviewResult({
        candidateId: candidate.id,
        interviewId,
        rating: Number(rating) || 4,
        recommendation,
        feedback,
      }),
    onSuccess: () => {
      toast.success("Interview evaluation saved.");
      setFeedback("");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold">Interview Rounds · {candidate.full_name}</h3>
            <p className="text-xs text-[color:var(--ink-soft)]">Current Stage: {candidate.stage}</p>
          </div>
          <button type="button" onClick={onClose} className="text-[color:var(--ink-soft)]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="mt-4 grid gap-3 rounded-[14px] border border-line bg-paper-2/40 p-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            scheduleMut.mutate();
          }}
        >
          <Field label="Round Name" required>
            <TextInput required value={roundName} onChange={(e) => setRoundName(e.target.value)} />
          </Field>
          <Field label="Date & Time" required>
            <TextInput
              type="datetime-local"
              required
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
            />
          </Field>
          <Field label="Mode">
            <Select
              value={mode}
              onChange={(e) => setMode(e.target.value as RecruitmentInterviewLog["mode"])}
            >
              <option value="Demo Lesson">Demo Lesson</option>
              <option value="In-Person">In-Person</option>
              <option value="Video">Video</option>
              <option value="Phone">Phone</option>
            </Select>
          </Field>
          <Field label="Interviewer(s)" required>
            <TextInput
              required
              value={interviewer}
              onChange={(e) => setInterviewer(e.target.value)}
            />
          </Field>
          <div className="sm:col-span-2">
            <PrimaryButton type="submit" loading={scheduleMut.isPending}>
              Schedule Interview Round
            </PrimaryButton>
          </div>
        </form>

        <div className="mt-5 space-y-3">
          {(candidate.interviews ?? []).length === 0 ? (
            <p className="text-xs text-[color:var(--ink-soft)]">
              No interview rounds scheduled yet.
            </p>
          ) : (
            (candidate.interviews ?? []).map((round) => (
              <div
                key={round.id}
                className="rounded-[14px] border border-line bg-paper-2/50 p-4 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {round.round_name} ({round.mode})
                    </div>
                    <div className="text-[11px] text-[color:var(--ink-soft)]">
                      {round.scheduled_at.replace("T", " ")} · Panel: {round.interviewer}
                    </div>
                  </div>
                  <StatusPill status={round.status === "completed" ? "approved" : "pending"}>
                    {round.status}
                  </StatusPill>
                </div>

                {round.status === "completed" ? (
                  <div className="mt-2 rounded-[10px] border border-line bg-paper p-2.5">
                    <strong>Rating:</strong> {round.rating}/5 · <strong>Decision:</strong>{" "}
                    {round.recommendation}
                    <div className="mt-1 text-[color:var(--ink-soft)]">{round.feedback}</div>
                  </div>
                ) : (
                  <div className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-2">
                    <Field label="Rating (1-5)">
                      <Select value={rating} onChange={(e) => setRating(e.target.value)}>
                        <option value="5">5 — Exceptional</option>
                        <option value="4">4 — Strong</option>
                        <option value="3">3 — Satisfactory</option>
                        <option value="2">2 — Marginal</option>
                        <option value="1">1 — Unsuitable</option>
                      </Select>
                    </Field>
                    <Field label="Recommendation">
                      <Select
                        value={recommendation}
                        onChange={(e) =>
                          setRecommendation(
                            e.target.value as NonNullable<
                              RecruitmentInterviewLog["recommendation"]
                            >,
                          )
                        }
                      >
                        <option value="Strong Hire">Strong Hire</option>
                        <option value="Proceed">Proceed</option>
                        <option value="Hold">Hold</option>
                        <option value="Reject">Reject</option>
                      </Select>
                    </Field>
                    <Field label="Feedback Notes" className="sm:col-span-2">
                      <TextArea
                        className="min-h-16"
                        value={feedback}
                        onChange={(e) => setFeedback(e.target.value)}
                        placeholder="Demo class quality, communication, subject depth…"
                      />
                    </Field>
                    <div className="sm:col-span-2">
                      <PrimaryButton
                        type="button"
                        loading={feedbackMut.isPending}
                        onClick={() => feedbackMut.mutate(round.id)}
                      >
                        Save Evaluation & Complete Round
                      </PrimaryButton>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function ChecklistToggle({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1 text-xs font-medium transition hover:border-[color:var(--signal)]"
    >
      {checked ? (
        <CheckSquare className="h-3.5 w-3.5 text-[color:var(--signal)]" />
      ) : (
        <Square className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
      )}
      <span className={checked ? "text-foreground" : "text-[color:var(--ink-soft)]"}>{label}</span>
    </button>
  );
}
