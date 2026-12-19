import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Plus, Save, Settings2 } from "lucide-react";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  TableWrap,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { getHrConfigSnapshot, hrQk, updateHrConfig } from "@/lib/hr-api";
import type { HrConfig, HrLeaveCategoryConfig, HrSalaryComponentConfig } from "@/lib/storage/types";

export const Route = createFileRoute("/hr-portal/settings")({
  component: HrSettingsPage,
});

const WEEKDAYS = [
  { day: 0, label: "Sun" },
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
];

function HrSettingsPage() {
  const qc = useQueryClient();
  const { data: cfg, isLoading } = useQuery({
    queryKey: hrQk.config(),
    queryFn: () => Promise.resolve(getHrConfigSnapshot()),
  });

  const [draft, setDraft] = useState<HrConfig | null>(null);
  const current = draft ?? cfg;

  const [newLeaveCode, setNewLeaveCode] = useState("");
  const [newLeaveName, setNewLeaveName] = useState("");
  const [newLeaveDays, setNewLeaveDays] = useState("6");
  const [newLeavePaid, setNewLeavePaid] = useState("true");

  const [newCompCode, setNewCompCode] = useState("");
  const [newCompName, setNewCompName] = useState("");
  const [newCompKind, setNewCompKind] = useState<HrSalaryComponentConfig["kind"]>("earning");
  const [newCompVal, setNewCompVal] = useState("2500");

  const saveMut = useMutation({
    mutationFn: (next: HrConfig) =>
      Promise.resolve(
        updateHrConfig({
          employee_categories: next.employee_categories,
          weekly_off_days: next.weekly_off_days,
          standard_working_hours_per_day: next.standard_working_hours_per_day,
          standard_work_start: next.standard_work_start,
          late_grace_minutes: next.late_grace_minutes,
          half_day_hours_threshold: next.half_day_hours_threshold,
          leave_approval_chain: next.leave_approval_chain,
          leave_categories: next.leave_categories,
          salary_components: next.salary_components,
          appraisal_cycles: next.appraisal_cycles,
          document_categories: next.document_categories,
          payroll_policy_disclaimer: next.payroll_policy_disclaimer,
          school_approved: next.school_approved,
        }),
      ),
    onSuccess: (updated) => {
      setDraft(updated);
      toast.success("HR policy configuration saved.");
      qc.invalidateQueries({ queryKey: ["hr"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || !current) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-8">
        <LoadingRows rows={5} height={60} />
      </div>
    );
  }

  function mutateDraft(updater: (prev: HrConfig) => HrConfig) {
    setDraft((prev) => updater(prev ?? current!));
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <PortalPageHeader
        eyebrow="Configuration-First HR Policy Studio"
        title="HR Policies, Shifts, Leave Rules & Salary Templates"
        description="Configure weekly offs, late grace periods, leave entitlements, approval chains, and school-approved payroll structures."
        actions={
          <PrimaryButton
            type="button"
            loading={saveMut.isPending}
            onClick={() => saveMut.mutate(current)}
          >
            <Save className="h-4 w-4" />
            Save All Policies
          </PrimaryButton>
        }
      />

      <div
        className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[16px] border p-4 text-xs ${
          current.school_approved
            ? "border-[color:var(--signal)]/30 bg-[color:var(--signal-soft)]"
            : "border-amber-500/40 bg-amber-500/10"
        }`}
      >
        <div className="flex items-start gap-2.5">
          {current.school_approved ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 text-[color:var(--signal)]" />
          ) : (
            <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-600 dark:text-amber-400" />
          )}
          <div>
            <div className="font-semibold">
              {current.school_approved
                ? "Policies Marked School-Approved"
                : "Sample / Default HR Templates (Pending School Finance & HR Approval)"}
            </div>
            <p className="mt-0.5 text-[color:var(--ink-soft)]">
              {current.payroll_policy_disclaimer}
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 font-semibold">
          <input
            type="checkbox"
            checked={current.school_approved}
            onChange={(e) =>
              mutateDraft((p) => ({
                ...p,
                school_approved: e.target.checked,
              }))
            }
          />
          School Approved Policy
        </label>
      </div>

      <div className="space-y-6">
        <SectionCard title="Work Shifts, Late Grace & Weekly Off Days">
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Standard Work Start">
              <TextInput
                type="time"
                value={current.standard_work_start}
                onChange={(e) =>
                  mutateDraft((p) => ({ ...p, standard_work_start: e.target.value }))
                }
              />
            </Field>
            <Field label="Late Grace (mins)">
              <TextInput
                type="number"
                min={0}
                max={120}
                value={String(current.late_grace_minutes)}
                onChange={(e) =>
                  mutateDraft((p) => ({ ...p, late_grace_minutes: Number(e.target.value) || 0 }))
                }
              />
            </Field>
            <Field label="Full-Day Hours">
              <TextInput
                type="number"
                step="0.5"
                min={1}
                max={16}
                value={String(current.standard_working_hours_per_day)}
                onChange={(e) =>
                  mutateDraft((p) => ({
                    ...p,
                    standard_working_hours_per_day: Number(e.target.value) || 8,
                  }))
                }
              />
            </Field>
            <Field label="Half-Day Threshold (hrs)">
              <TextInput
                type="number"
                step="0.5"
                min={1}
                max={10}
                value={String(current.half_day_hours_threshold)}
                onChange={(e) =>
                  mutateDraft((p) => ({
                    ...p,
                    half_day_hours_threshold: Number(e.target.value) || 4.5,
                  }))
                }
              />
            </Field>
          </div>
          <div className="mt-4">
            <div className="mb-2 text-xs font-medium text-[color:var(--ink-soft)]">
              Weekly Off Days (Automatically Excluded from Leave Day Counts)
            </div>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((w) => {
                const active = current.weekly_off_days.includes(w.day);
                return (
                  <button
                    key={w.day}
                    type="button"
                    onClick={() =>
                      mutateDraft((p) => ({
                        ...p,
                        weekly_off_days: active
                          ? p.weekly_off_days.filter((d) => d !== w.day)
                          : [...p.weekly_off_days, w.day],
                      }))
                    }
                    className={`rounded-full border px-3.5 py-1 text-xs font-medium transition ${
                      active
                        ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)] text-[color:var(--signal)]"
                        : "border-line bg-paper-2 text-[color:var(--ink-soft)]"
                    }`}
                  >
                    {w.label}
                  </button>
                );
              })}
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Leave Categories & Entitlements" bodyClassName="p-0 sm:p-0">
          <TableWrap>
            <table className="w-full min-w-[700px] border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Code & Leave Name</Th>
                  <Th>Annual Days</Th>
                  <Th>Accrual</Th>
                  <Th>Paid / LWP</Th>
                  <Th>Half-Day</Th>
                  <Th>Active</Th>
                </tr>
              </thead>
              <tbody>
                {current.leave_categories.map((lc) => (
                  <tr key={lc.id}>
                    <Td>
                      <span className="mono mr-2 text-xs font-semibold text-[color:var(--signal)]">
                        {lc.code}
                      </span>
                      <span className="font-medium">{lc.name}</span>
                    </Td>
                    <Td>
                      <TextInput
                        type="number"
                        min={0}
                        max={365}
                        className="h-8 w-20 py-1 text-xs"
                        value={String(lc.annual_entitlement_days)}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            leave_categories: p.leave_categories.map((x) =>
                              x.id === lc.id
                                ? { ...x, annual_entitlement_days: Number(e.target.value) || 0 }
                                : x,
                            ),
                          }))
                        }
                      />
                    </Td>
                    <Td className="text-xs">{lc.accrual_mode.replace(/_/g, " ")}</Td>
                    <Td>
                      <StatusPill status={lc.paid_leave ? "approved" : "pending"}>
                        {lc.paid_leave ? "Paid" : "LWP"}
                      </StatusPill>
                    </Td>
                    <Td className="text-xs">{lc.allow_half_day ? "Allowed" : "No"}</Td>
                    <Td>
                      <input
                        type="checkbox"
                        checked={lc.active}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            leave_categories: p.leave_categories.map((x) =>
                              x.id === lc.id ? { ...x, active: e.target.checked } : x,
                            ),
                          }))
                        }
                      />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <div className="grid gap-3 border-t border-line p-4 sm:grid-cols-5">
            <TextInput
              placeholder="Code (e.g. PL)"
              value={newLeaveCode}
              onChange={(e) => setNewLeaveCode(e.target.value)}
            />
            <TextInput
              placeholder="Leave Name"
              value={newLeaveName}
              onChange={(e) => setNewLeaveName(e.target.value)}
            />
            <TextInput
              type="number"
              min={0}
              placeholder="Days"
              value={newLeaveDays}
              onChange={(e) => setNewLeaveDays(e.target.value)}
            />
            <Select value={newLeavePaid} onChange={(e) => setNewLeavePaid(e.target.value)}>
              <option value="true">Paid Leave</option>
              <option value="false">Unpaid / LWP</option>
            </Select>
            <GhostButton
              type="button"
              onClick={() => {
                if (!newLeaveCode.trim() || !newLeaveName.trim()) {
                  toast.error("Provide code and name for new leave category.");
                  return;
                }
                const nextCat: HrLeaveCategoryConfig = {
                  id: `lc-${Date.now()}`,
                  code: newLeaveCode.trim().toUpperCase(),
                  name: newLeaveName.trim(),
                  annual_entitlement_days: Number(newLeaveDays) || 0,
                  carry_forward_allowed: false,
                  max_carry_forward_days: 0,
                  accrual_mode: "annual_upfront",
                  paid_leave: newLeavePaid === "true",
                  requires_document_after_days: null,
                  allow_half_day: true,
                  active: true,
                };
                mutateDraft((p) => ({ ...p, leave_categories: [...p.leave_categories, nextCat] }));
                setNewLeaveCode("");
                setNewLeaveName("");
              }}
            >
              <Plus className="h-4 w-4" /> Add Category
            </GhostButton>
          </div>
        </SectionCard>

        <SectionCard
          title="Salary Component Templates (Sample vs School-Approved)"
          description="No statutory PF/PT/TDS laws are hardcoded; institutions enable or configure components once approved by Finance."
          bodyClassName="p-0 sm:p-0"
        >
          <TableWrap>
            <table className="w-full min-w-[700px] border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Code & Name</Th>
                  <Th>Kind</Th>
                  <Th>Rule</Th>
                  <Th>Approval Status</Th>
                  <Th>Active</Th>
                </tr>
              </thead>
              <tbody>
                {current.salary_components.map((comp) => (
                  <tr key={comp.id}>
                    <Td>
                      <span className="mono mr-2 text-xs font-semibold">{comp.code}</span>
                      <span className="font-medium">{comp.name}</span>
                    </Td>
                    <Td className="text-xs capitalize">{comp.kind.replace(/_/g, " ")}</Td>
                    <Td className="mono text-xs">
                      {comp.calculation_type} ({comp.default_value})
                    </Td>
                    <Td>
                      <label className="inline-flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={comp.school_approved}
                          onChange={(e) =>
                            mutateDraft((p) => ({
                              ...p,
                              salary_components: p.salary_components.map((x) =>
                                x.id === comp.id
                                  ? {
                                      ...x,
                                      school_approved: e.target.checked,
                                      is_sample: !e.target.checked,
                                    }
                                  : x,
                              ),
                            }))
                          }
                        />
                        {comp.school_approved ? "School-Approved" : "Sample Template"}
                      </label>
                    </Td>
                    <Td>
                      <input
                        type="checkbox"
                        checked={comp.active}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            salary_components: p.salary_components.map((x) =>
                              x.id === comp.id ? { ...x, active: e.target.checked } : x,
                            ),
                          }))
                        }
                      />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <div className="grid gap-3 border-t border-line p-4 sm:grid-cols-5">
            <TextInput
              placeholder="Code (e.g. TRANS)"
              value={newCompCode}
              onChange={(e) => setNewCompCode(e.target.value)}
            />
            <TextInput
              placeholder="Component Name"
              value={newCompName}
              onChange={(e) => setNewCompName(e.target.value)}
            />
            <Select
              value={newCompKind}
              onChange={(e) => setNewCompKind(e.target.value as HrSalaryComponentConfig["kind"])}
            >
              <option value="earning">Earning</option>
              <option value="deduction">Deduction</option>
              <option value="employer_contribution">Employer Contribution</option>
            </Select>
            <TextInput
              type="number"
              min={0}
              placeholder="Default ₹"
              value={newCompVal}
              onChange={(e) => setNewCompVal(e.target.value)}
            />
            <GhostButton
              type="button"
              onClick={() => {
                if (!newCompCode.trim() || !newCompName.trim()) {
                  toast.error("Provide component code and name.");
                  return;
                }
                const nextComp: HrSalaryComponentConfig = {
                  id: `comp-${Date.now()}`,
                  code: newCompCode.trim().toUpperCase(),
                  name: newCompName.trim(),
                  kind: newCompKind,
                  calculation_type: "fixed",
                  default_value: Number(newCompVal) || 0,
                  school_approved: false,
                  is_sample: true,
                  active: true,
                };
                mutateDraft((p) => ({
                  ...p,
                  salary_components: [...p.salary_components, nextComp],
                }));
                setNewCompCode("");
                setNewCompName("");
              }}
            >
              <Settings2 className="h-4 w-4" /> Add Component
            </GhostButton>
          </div>
        </SectionCard>

        <SectionCard title="Payroll Policy Disclaimer & Approval Chain">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Payroll Policy Disclaimer">
              <TextArea
                className="min-h-20"
                value={current.payroll_policy_disclaimer}
                onChange={(e) =>
                  mutateDraft((p) => ({ ...p, payroll_policy_disclaimer: e.target.value }))
                }
              />
            </Field>
            <Field label="Leave Approval Chain">
              <Select
                value={current.leave_approval_chain.join(",")}
                onChange={(e) =>
                  mutateDraft((p) => ({
                    ...p,
                    leave_approval_chain: e.target.value.split(",") as ("manager" | "hr")[],
                  }))
                }
              >
                <option value="manager,hr">Two-Step: Reporting Manager → HR Approval</option>
                <option value="hr">Single-Step: Direct HR Approval</option>
              </Select>
            </Field>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
