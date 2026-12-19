import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Bus, Layers, Plus, ShieldCheck } from "lucide-react";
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
  StatusPill,
  TableWrap,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useBranchScope } from "@/lib/portal-scope";
import {
  createDepartment,
  createDesignation,
  hrQk,
  listDepartmentsAndDesignations,
  listTransportStaffRoster,
} from "@/lib/hr-api";
import type { Department, Designation } from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/departments")({
  component: HrDepartmentsPage,
});

function HrDepartmentsPage() {
  const qc = useQueryClient();
  const { selectedBranchId } = useBranchScope();
  const [deptFormOpen, setDeptFormOpen] = useState(false);
  const [desigFormOpen, setDesigFormOpen] = useState(false);

  const [deptName, setDeptName] = useState("");
  const [deptCode, setDeptCode] = useState("");
  const [deptHead, setDeptHead] = useState("");
  const [deptCategory, setDeptCategory] = useState<Department["category"]>("Academic");
  const [deptBudget, setDeptBudget] = useState("25");

  const [desigDeptId, setDesigDeptId] = useState("");
  const [desigTitle, setDesigTitle] = useState("");
  const [desigLevel, setDesigLevel] = useState<Designation["level"]>("Associate");
  const [desigBand, setDesigBand] = useState("L2");

  const { data, isLoading } = useQuery({
    queryKey: hrQk.departments(selectedBranchId),
    queryFn: () => listDepartmentsAndDesignations(),
  });

  const transportQuery = useQuery({
    queryKey: hrQk.transportRoster(selectedBranchId),
    queryFn: () => listTransportStaffRoster({ branchId: selectedBranchId }),
  });

  const createDeptMut = useMutation({
    mutationFn: () =>
      createDepartment({
        name: deptName,
        code: deptCode,
        head_name: deptHead,
        category: deptCategory,
        budget_headcount: Number(deptBudget) || 20,
      }),
    onSuccess: () => {
      toast.success("Department created.");
      qc.invalidateQueries({ queryKey: ["hr"] });
      setDeptFormOpen(false);
      setDeptName("");
      setDeptCode("");
      setDeptHead("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const createDesigMut = useMutation({
    mutationFn: () =>
      createDesignation({
        department_id: desigDeptId || data?.departments[0]?.id || "",
        title: desigTitle,
        level: desigLevel,
        pay_band: desigBand,
      }),
    onSuccess: () => {
      toast.success("Designation added.");
      qc.invalidateQueries({ queryKey: ["hr"] });
      setDesigFormOpen(false);
      setDesigTitle("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deptById = new Map((data?.departments ?? []).map((d) => [d.id, d]));

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Organisational Structure"
        title="Departments, Designations & Transport Readiness"
        description="Manage institutional departments, headcount budgets, role designations, and driver/attendant licence compliance."
        actions={
          <div className="flex flex-wrap gap-2">
            <GhostButton onClick={() => setDesigFormOpen((o) => !o)}>
              <Plus className="h-4 w-4" />
              Add Designation
            </GhostButton>
            <PrimaryButton onClick={() => setDeptFormOpen((o) => !o)}>
              <Plus className="h-4 w-4" />
              Add Department
            </PrimaryButton>
          </div>
        }
      />

      {deptFormOpen && (
        <SectionCard className="mb-6" title="New Department">
          <form
            className="grid gap-3 sm:grid-cols-5"
            onSubmit={(e) => {
              e.preventDefault();
              createDeptMut.mutate();
            }}
          >
            <Field label="Department Name" required className="sm:col-span-2">
              <TextInput
                required
                value={deptName}
                onChange={(e) => setDeptName(e.target.value)}
                placeholder="e.g. Counselling & SEN"
              />
            </Field>
            <Field label="Code" required>
              <TextInput
                required
                value={deptCode}
                onChange={(e) => setDeptCode(e.target.value)}
                placeholder="COUN"
              />
            </Field>
            <Field label="Head of Dept" required>
              <TextInput
                required
                value={deptHead}
                onChange={(e) => setDeptHead(e.target.value)}
                placeholder="Lead Name"
              />
            </Field>
            <Field label="Category">
              <Select
                value={deptCategory}
                onChange={(e) => setDeptCategory(e.target.value as Department["category"])}
              >
                <option value="Academic">Academic</option>
                <option value="Administration">Administration</option>
                <option value="HR">HR</option>
                <option value="Safety & Transport">Safety & Transport</option>
                <option value="Co-curricular">Co-curricular</option>
              </Select>
            </Field>
            <Field label="Headcount Budget">
              <TextInput
                type="number"
                min={1}
                value={deptBudget}
                onChange={(e) => setDeptBudget(e.target.value)}
              />
            </Field>
            <div className="flex items-end gap-2 sm:col-span-4">
              <PrimaryButton type="submit" loading={createDeptMut.isPending}>
                Create Department
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setDeptFormOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {desigFormOpen && (
        <SectionCard className="mb-6" title="New Designation">
          <form
            className="grid gap-3 sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              createDesigMut.mutate();
            }}
          >
            <Field label="Department" required>
              <Select
                value={desigDeptId || data?.departments[0]?.id || ""}
                onChange={(e) => setDesigDeptId(e.target.value)}
              >
                {(data?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Designation Title" required>
              <TextInput
                required
                value={desigTitle}
                onChange={(e) => setDesigTitle(e.target.value)}
                placeholder="e.g. School Counsellor"
              />
            </Field>
            <Field label="Level">
              <Select
                value={desigLevel}
                onChange={(e) => setDesigLevel(e.target.value as Designation["level"])}
              >
                <option value="Executive">Executive</option>
                <option value="Leadership">Leadership</option>
                <option value="Senior">Senior</option>
                <option value="Associate">Associate</option>
                <option value="Support">Support</option>
              </Select>
            </Field>
            <Field label="Pay Band">
              <TextInput
                required
                value={desigBand}
                onChange={(e) => setDesigBand(e.target.value)}
                placeholder="L2"
              />
            </Field>
            <div className="flex gap-2 sm:col-span-4">
              <PrimaryButton type="submit" loading={createDesigMut.isPending}>
                Add Designation
              </PrimaryButton>
              <GhostButton type="button" onClick={() => setDesigFormOpen(false)}>
                Cancel
              </GhostButton>
            </div>
          </form>
        </SectionCard>
      )}

      {isLoading ? (
        <LoadingRows rows={5} height={60} />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(data?.departments ?? []).map((dept) => {
              const assigned = (data?.employees ?? []).filter(
                (e) => e.department_id === dept.id,
              ).length;
              const desigCount = (data?.designations ?? []).filter(
                (dg) => dg.department_id === dept.id,
              ).length;
              const pct =
                dept.budget_headcount > 0
                  ? Math.min(100, Math.round((assigned / dept.budget_headcount) * 100))
                  : 0;
              return (
                <SectionCard key={dept.id} className="flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="mono text-[10px] uppercase tracking-wider text-[color:var(--signal)]">
                          {dept.code} · {dept.category}
                        </span>
                        <h3 className="mt-1 text-base font-semibold">{dept.name}</h3>
                      </div>
                      <div className="grid h-8 w-8 place-items-center rounded-[10px] bg-[color:var(--signal-soft)] text-[color:var(--signal)]">
                        <Layers className="h-4 w-4" />
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-[color:var(--ink-soft)]">
                      Lead:{" "}
                      <strong className="font-medium text-foreground">{dept.head_name}</strong> ·{" "}
                      {desigCount} designations
                    </p>
                  </div>
                  <div className="mt-4">
                    <ProgressBar
                      value={pct}
                      label={`${assigned} of ${dept.budget_headcount} budgeted`}
                    />
                  </div>
                </SectionCard>
              );
            })}
          </div>

          <SectionCard
            title="Transport Staff Readiness & Licences"
            description="Transport drivers, bus attendants, and coordinators tracked in HR Master with today's leave/duty availability."
            actions={
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper-2 px-3 py-1 text-xs font-medium">
                <Bus className="h-3.5 w-3.5 text-[color:var(--signal)]" />
                {(transportQuery.data ?? []).length} Transport Staff
              </span>
            }
            bodyClassName="p-0 sm:p-0"
          >
            {(transportQuery.data ?? []).length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="No transport employees in this branch"
                  description="Add drivers or attendants with category 'Transport' in the Employee Directory."
                  icon={ShieldCheck}
                />
              </div>
            ) : (
              <TableWrap>
                <table className="w-full min-w-[740px] border-collapse text-sm">
                  <thead>
                    <tr>
                      <Th>Staff Member</Th>
                      <Th>Role & Route</Th>
                      <Th>Licence & Expiry</Th>
                      <Th>Medical Clearance</Th>
                      <Th>Duty Availability Today</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(transportQuery.data ?? []).map((row) => (
                      <tr key={row.employee.id}>
                        <Td>
                          <div className="font-semibold">{row.employee.full_name}</div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {row.employee.employee_no} · {row.employee.phone}
                          </div>
                        </Td>
                        <Td className="text-xs">
                          <div className="font-medium">
                            {row.employee.transport_meta?.transport_role ?? "Transport Staff"}
                          </div>
                          <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                            {row.employee.transport_meta?.assigned_route_code ?? "Unassigned"} ·{" "}
                            {row.employee.transport_meta?.assigned_vehicle_no ?? "No vehicle"}
                          </div>
                        </Td>
                        <Td className="text-xs">
                          <div className="mono">
                            {row.employee.transport_meta?.licence_number ?? "Not recorded"}
                          </div>
                          <div
                            className={
                              row.licenceExpired
                                ? "text-destructive font-semibold"
                                : "text-[color:var(--ink-soft)]"
                            }
                          >
                            {row.employee.transport_meta?.licence_expiry
                              ? `Exp: ${row.employee.transport_meta.licence_expiry}${row.licenceExpired ? " (EXPIRED)" : ""}`
                              : "No expiry set"}
                          </div>
                        </Td>
                        <Td className="text-xs">
                          <span
                            className={
                              row.medicalExpired
                                ? "text-destructive font-semibold"
                                : "text-[color:var(--ink-soft)]"
                            }
                          >
                            {row.employee.transport_meta?.medical_clearance_expiry
                              ? `${row.employee.transport_meta.medical_clearance_expiry}${row.medicalExpired ? " (EXPIRED)" : ""}`
                              : "Not logged"}
                          </span>
                        </Td>
                        <Td>
                          <StatusPill status={row.availability.available ? "approved" : "declined"}>
                            {row.availability.available ? "Available" : "Unavailable"}
                          </StatusPill>
                          <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                            {row.availability.reason}
                          </div>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </SectionCard>

          <SectionCard
            title="Designation Matrix"
            description="Standardised grades and compensation bands across departments."
            bodyClassName="p-0 sm:p-0"
          >
            <TableWrap>
              <table className="w-full min-w-[600px] border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Designation</Th>
                    <Th>Department</Th>
                    <Th>Level</Th>
                    <Th>Pay Band</Th>
                    <Th>Employees</Th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.designations ?? []).map((dg) => {
                    const dept = deptById.get(dg.department_id);
                    const count = (data?.employees ?? []).filter(
                      (e) => e.designation_id === dg.id,
                    ).length;
                    return (
                      <tr key={dg.id}>
                        <Td className="font-semibold">{dg.title}</Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {dept?.name ?? "—"}
                        </Td>
                        <Td className="text-xs">{dg.level}</Td>
                        <Td>
                          <span className="mono rounded-full border border-line bg-paper-2 px-2.5 py-0.5 text-[11px]">
                            {dg.pay_band}
                          </span>
                        </Td>
                        <Td className="mono text-xs">{count}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </TableWrap>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
