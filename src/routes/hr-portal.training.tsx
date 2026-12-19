import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Download, FileUp, GraduationCap, Plus, Users } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import { fileVault } from "@/lib/storage/file-vault";
import {
  enrollEmployeesInTraining,
  exportTrainingComplianceCsv,
  getTodaySchoolIso,
  getTrainingComplianceReport,
  hrQk,
  listTrainingProgramsAndRecords,
  saveTrainingProgram,
  updateTrainingRecord,
} from "@/lib/hr-api";
import type { HrTrainingProgram, HrTrainingRecord } from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/training")({
  component: HrTrainingPage,
});

function HrTrainingPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { selectedBranchId, branches } = useBranchScope();
  const [formOpen, setFormOpen] = useState(false);
  const [enrollProgramId, setEnrollProgramId] = useState<string | null>(null);
  const [selectedEmpIds, setSelectedEmpIds] = useState<string[]>([]);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<HrTrainingProgram["category"]>(
    "Safety & Child Protection",
  );
  const [provider, setProvider] = useState("Internal Academic Cell");
  const [mandatory, setMandatory] = useState(true);
  const [targetCat, setTargetCat] = useState("Teaching");
  const [schedDate, setSchedDate] = useState(() => getTodaySchoolIso());
  const [dueDate, setDueDate] = useState(() => {
    const dt = new Date(Date.now() + 30 * 86400000);
    return dt.toISOString().slice(0, 10);
  });
  const [hours, setHours] = useState("4");
  const [desc, setDesc] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: hrQk.training(user?.id, selectedBranchId),
    queryFn: () => listTrainingProgramsAndRecords({ branchId: selectedBranchId }),
  });

  const compliance = getTrainingComplianceReport({ branchId: selectedBranchId });

  const createProgMut = useMutation({
    mutationFn: () =>
      saveTrainingProgram({
        branch_id: selectedBranchId === "all" ? null : selectedBranchId,
        title,
        category,
        provider,
        mandatory,
        target_categories: [targetCat],
        scheduled_date: schedDate,
        due_date: dueDate || null,
        duration_hours: Number(hours) || 2,
        status: "scheduled",
        description: desc,
      }),
    onSuccess: (prog) => {
      toast.success(`Training program "${prog.title}" created.`);
      setFormOpen(false);
      setTitle("");
      setDesc("");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const enrollMut = useMutation({
    mutationFn: () => {
      if (!enrollProgramId) throw new Error("Select a program.");
      return enrollEmployeesInTraining(enrollProgramId, selectedEmpIds);
    },
    onSuccess: (added) => {
      toast.success(`Enrolled ${added} staff member(s).`);
      setEnrollProgramId(null);
      setSelectedEmpIds([]);
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateRecMut = useMutation({
    mutationFn: (vars: Parameters<typeof updateTrainingRecord>[0]) => updateTrainingRecord(vars),
    onSuccess: () => {
      toast.success("Training record updated.");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const programs = data?.programs ?? [];
  const records = data?.records ?? [];
  const employees = data?.employees ?? [];
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const progMap = new Map(programs.map((p) => [p.id, p]));
  const branchMap = new Map(branches.map((b) => [b.id, b.code]));

  function downloadCsv() {
    const out = exportTrainingComplianceCsv(compliance);
    const blob = new Blob([out.csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = out.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Training compliance CSV downloaded.");
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Learning & PD Compliance"
        title="Staff Training & Mandatory Certifications"
        description="Organise pedagogical workshops, POCSO/safety mandates, batch enrollments, and certificate uploads."
        actions={
          <div className="flex flex-wrap gap-2">
            <GhostButton type="button" onClick={downloadCsv}>
              <Download className="h-4 w-4" />
              Compliance CSV
            </GhostButton>
            <PrimaryButton type="button" onClick={() => setFormOpen((o) => !o)}>
              <Plus className="h-4 w-4" />
              New Training Program
            </PrimaryButton>
          </div>
        }
      />

      {formOpen && (
        <SectionCard className="mb-6" title="Create Training / PD Program">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              createProgMut.mutate();
            }}
          >
            <Field label="Program Title" required>
              <TextInput
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. CBSE Inclusive Pedagogy Workshop"
              />
            </Field>
            <Field label="Category">
              <Select
                value={category}
                onChange={(e) => setCategory(e.target.value as HrTrainingProgram["category"])}
              >
                <option value="Safety & Child Protection">Safety & Child Protection</option>
                <option value="Pedagogy">Pedagogy</option>
                <option value="CBSE/Board Mandate">CBSE/Board Mandate</option>
                <option value="Transport Safety">Transport Safety</option>
                <option value="Leadership">Leadership</option>
                <option value="Technology">Technology</option>
              </Select>
            </Field>
            <Field label="Provider" required>
              <TextInput required value={provider} onChange={(e) => setProvider(e.target.value)} />
            </Field>
            <Field label="Target Staff Category">
              <Select value={targetCat} onChange={(e) => setTargetCat(e.target.value)}>
                <option value="Teaching">Teaching</option>
                <option value="Transport">Transport</option>
                <option value="Security">Security</option>
                <option value="Admin">Admin</option>
                <option value="Non-Teaching">Non-Teaching</option>
              </Select>
            </Field>
            <Field label="Scheduled Date">
              <TextInput
                type="date"
                value={schedDate}
                onChange={(e) => setSchedDate(e.target.value)}
              />
            </Field>
            <Field label="Compliance Due Date">
              <TextInput type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
            <Field label="Duration (Hours)">
              <TextInput
                type="number"
                step="0.5"
                min={0.5}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </Field>
            <Field label="Requirement">
              <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={mandatory}
                  onChange={(e) => setMandatory(e.target.checked)}
                />
                Mandatory Compliance Training
              </label>
            </Field>
            <Field label="Description" className="sm:col-span-3">
              <TextArea
                className="min-h-16"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Curriculum goals & certification guidelines…"
              />
            </Field>
            <div className="flex gap-2 sm:col-span-3">
              <PrimaryButton type="submit" loading={createProgMut.isPending}>
                Save Program
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setFormOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {enrollProgramId && (
        <SectionCard
          className="mb-6"
          title={`Enroll Employees · ${progMap.get(enrollProgramId)?.title ?? ""}`}
          description="Select staff members to enroll in this training session."
        >
          <div className="grid max-h-60 gap-2 overflow-y-auto sm:grid-cols-3">
            {employees.map((e) => {
              const checked = selectedEmpIds.includes(e.id);
              return (
                <label
                  key={e.id}
                  className="flex items-center gap-2 rounded-[10px] border border-line bg-paper-2/40 p-2.5 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setSelectedEmpIds((prev) =>
                        checked ? prev.filter((id) => id !== e.id) : [...prev, e.id],
                      )
                    }
                  />
                  <span className="truncate font-medium">
                    {e.full_name} ({e.category ?? "Staff"})
                  </span>
                </label>
              );
            })}
          </div>
          <div className="mt-3 flex gap-2">
            <PrimaryButton
              type="button"
              loading={enrollMut.isPending}
              onClick={() => enrollMut.mutate()}
            >
              Enroll Selected ({selectedEmpIds.length})
            </PrimaryButton>
            <GhostButton type="button" onClick={() => setEnrollProgramId(null)}>
              Cancel
            </GhostButton>
          </div>
        </SectionCard>
      )}

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          icon={GraduationCap}
          label="Programs"
          value={programs.length}
          hint={`${programs.filter((p) => p.mandatory).length} mandatory`}
          tone="signal"
        />
        <StatCard
          icon={CheckCircle2}
          label="Mandatory Compliance"
          value={
            compliance.mandatoryCompliancePct !== null
              ? `${compliance.mandatoryCompliancePct}%`
              : "No Mandatory"
          }
          hint={`${compliance.completedCount} / ${compliance.totalEnrollments} enrollments done`}
          tone="signal"
        />
        <StatCard
          icon={Users}
          label="Overdue Enrollments"
          value={compliance.overdueCount}
          hint="Requires completion follow-up"
          tone={compliance.overdueCount > 0 ? "ember" : "muted"}
        />
      </div>

      {isLoading ? (
        <LoadingRows rows={5} height={60} />
      ) : (
        <div className="space-y-6">
          <SectionCard title="Training Programs">
            {programs.length === 0 ? (
              <EmptyState title="No training programs created yet" />
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {programs.map((prog) => {
                  const enrolledCnt = records.filter((r) => r.program_id === prog.id).length;
                  const doneCnt = records.filter(
                    (r) => r.program_id === prog.id && r.status === "completed",
                  ).length;
                  return (
                    <div
                      key={prog.id}
                      className="rounded-[16px] border border-line bg-paper-2/40 p-4 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold">{prog.title}</h3>
                            {prog.mandatory && <StatusPill status="pending">Mandatory</StatusPill>}
                          </div>
                          <p className="mt-1 text-[color:var(--ink-soft)]">
                            {prog.category} · {prog.provider} · {prog.duration_hours}h
                          </p>
                          <p className="mono mt-1 text-[11px] text-[color:var(--ink-soft)]">
                            Scheduled {prog.scheduled_date} · Due {prog.due_date ?? "None"} ·{" "}
                            {doneCnt}/{enrolledCnt} done
                          </p>
                        </div>
                        <GhostButton
                          type="button"
                          className="px-2.5 py-1 text-xs"
                          onClick={() => {
                            setEnrollProgramId(prog.id);
                            setSelectedEmpIds([]);
                          }}
                        >
                          <Plus className="h-3.5 w-3.5" /> Enroll
                        </GhostButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard title="Staff Enrollment & Certificate Tracking" bodyClassName="p-0 sm:p-0">
            {records.length === 0 ? (
              <div className="p-6">
                <EmptyState title="No enrollments yet" />
              </div>
            ) : (
              <TableWrap>
                <table className="w-full min-w-[780px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Employee</Th>
                      <Th>Program</Th>
                      <Th>Status</Th>
                      <Th>Completed On</Th>
                      <Th>Certificate</Th>
                      <Th className="text-right">Update</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((rec) => {
                      const emp = empMap.get(rec.employee_id);
                      const prog = progMap.get(rec.program_id);
                      return (
                        <tr key={rec.id}>
                          <Td>
                            <div className="font-semibold">{emp?.full_name ?? "Employee"}</div>
                            <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                              {emp?.employee_no ?? ""} · {branchMap.get(rec.branch_id) ?? ""}
                            </div>
                          </Td>
                          <Td className="text-xs">
                            <div className="font-medium">{prog?.title ?? "Program"}</div>
                            <div className="text-[11px] text-[color:var(--ink-soft)]">
                              {prog?.mandatory ? "Mandatory" : "Optional"} · Due{" "}
                              {prog?.due_date ?? "—"}
                            </div>
                          </Td>
                          <Td>
                            <StatusPill
                              status={
                                rec.status === "completed"
                                  ? "approved"
                                  : rec.status === "overdue"
                                    ? "absent"
                                    : "pending"
                              }
                            >
                              {rec.status}
                            </StatusPill>
                          </Td>
                          <Td className="mono text-xs">{rec.completed_on ?? "—"}</Td>
                          <Td>
                            {rec.certificate_doc ? (
                              <button
                                type="button"
                                onClick={() => fileVault.downloadFile(rec.certificate_doc!)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-[color:var(--signal)] hover:underline"
                              >
                                <Download className="h-3.5 w-3.5" />
                                {rec.certificate_doc.name}
                              </button>
                            ) : (
                              <label className="inline-flex cursor-pointer items-center gap-1 text-xs text-[color:var(--ink-soft)] hover:text-foreground">
                                <FileUp className="h-3.5 w-3.5" />
                                <span>Upload Cert</span>
                                <input
                                  type="file"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const f = e.target.files?.[0];
                                    if (!f) return;
                                    try {
                                      const saved = await fileVault.saveFile(
                                        f,
                                        "hr-training-certs",
                                      );
                                      updateRecMut.mutate({
                                        recordId: rec.id,
                                        status: "completed",
                                        certificate_doc: saved,
                                      });
                                    } catch (err) {
                                      toast.error(
                                        err instanceof Error ? err.message : "Upload failed",
                                      );
                                    }
                                  }}
                                />
                              </label>
                            )}
                          </Td>
                          <Td className="text-right">
                            <Select
                              value={rec.status}
                              onChange={(e) =>
                                updateRecMut.mutate({
                                  recordId: rec.id,
                                  status: e.target.value as HrTrainingRecord["status"],
                                })
                              }
                              className="h-8 w-32 py-1 text-xs"
                            >
                              <option value="enrolled">Enrolled</option>
                              <option value="attended">Attended</option>
                              <option value="completed">Completed</option>
                              <option value="overdue">Overdue</option>
                            </Select>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
