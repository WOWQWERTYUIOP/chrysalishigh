import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { listSchoolPolicies, saveSchoolPolicy } from "@/lib/stage1-api";
import type { SchoolPolicyRecord } from "@/lib/storage/types";
import { Field, PrimaryButton, SectionCard, TextArea, TextInput } from "@/components/portal/ui-kit";

export function SchoolPoliciesPanel() {
  const { user, roles, profile } = useAuth();
  const [tick, setTick] = useState(0);
  const policies = useMemo(() => {
    void tick;
    return listSchoolPolicies();
  }, [tick]);

  const [drafts, setDrafts] = useState<Record<string, Partial<SchoolPolicyRecord>>>({});

  const getVal = <K extends keyof SchoolPolicyRecord>(
    policy: SchoolPolicyRecord,
    field: K,
  ): SchoolPolicyRecord[K] => {
    const patch = drafts[policy.id];
    if (patch && field in patch) return patch[field] as SchoolPolicyRecord[K];
    return policy[field];
  };

  const setVal = (id: string, patch: Partial<SchoolPolicyRecord>) => {
    setDrafts((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), ...patch } }));
  };

  const handleSave = (p: SchoolPolicyRecord) => {
    try {
      saveSchoolPolicy(
        { id: p.id, ...(drafts[p.id] ?? {}) },
        {
          userId: user?.id,
          actorName: profile?.full_name ?? "Admin",
          roles,
          branchId: profile?.campus_id,
        },
      );
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[p.id];
        return next;
      });
      setTick((t) => t + 1);
      toast.success(`Saved ${p.title}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Could not save policy");
    }
  };

  return (
    <div className="space-y-4">
      {policies.map((p) => (
        <SectionCard
          key={p.id}
          title={p.title}
          description={`Last updated by ${p.updated_by_name} on ${p.updated_at.slice(0, 10)}`}
          actions={
            <PrimaryButton
              type="button"
              onClick={() => handleSave(p)}
              className="px-3 py-1.5 text-xs"
            >
              <Save className="h-3.5 w-3.5" /> Save Policy
            </PrimaryButton>
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            {p.policy_key === "attendance" && (
              <Field label="Minimum Attendance %">
                <TextInput
                  type="number"
                  value={String(getVal(p, "min_attendance_pct") ?? 75)}
                  onChange={(e) => setVal(p.id, { min_attendance_pct: Number(e.target.value) })}
                />
              </Field>
            )}
            {p.policy_key === "promotion" && (
              <Field label="Minimum Promotion Score %">
                <TextInput
                  type="number"
                  value={String(getVal(p, "min_promotion_pct") ?? 40)}
                  onChange={(e) => setVal(p.id, { min_promotion_pct: Number(e.target.value) })}
                />
              </Field>
            )}
            {p.policy_key === "timetable" && (
              <>
                <Field label="Default Period Length (mins)">
                  <TextInput
                    type="number"
                    value={String(getVal(p, "default_period_minutes") ?? 45)}
                    onChange={(e) =>
                      setVal(p.id, { default_period_minutes: Number(e.target.value) })
                    }
                  />
                </Field>
                <label className="mt-6 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={Boolean(getVal(p, "allow_saturday_classes"))}
                    onChange={(e) => setVal(p.id, { allow_saturday_classes: e.target.checked })}
                  />
                  Allow Saturday Classes
                </label>
              </>
            )}
            {p.policy_key === "documents" && (
              <label className="mt-2 flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={Boolean(getVal(p, "require_document_approval"))}
                  onChange={(e) => setVal(p.id, { require_document_approval: e.target.checked })}
                />
                Require approval before public publication
              </label>
            )}
            {p.policy_key === "portal" && (
              <>
                <label className="mt-2 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={Boolean(getVal(p, "enable_parent_leave_requests"))}
                    onChange={(e) =>
                      setVal(p.id, { enable_parent_leave_requests: e.target.checked })
                    }
                  />
                  Enable Parent Leave Requests
                </label>
                <label className="mt-2 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={Boolean(getVal(p, "enable_student_self_registration_events"))}
                    onChange={(e) =>
                      setVal(p.id, { enable_student_self_registration_events: e.target.checked })
                    }
                  />
                  Enable Event Self-Registration
                </label>
              </>
            )}
          </div>
          <div className="mt-3">
            <Field label="Policy Notes">
              <TextArea
                value={String(getVal(p, "notes") ?? "")}
                onChange={(e) => setVal(p.id, { notes: e.target.value })}
              />
            </Field>
          </div>
        </SectionCard>
      ))}
    </div>
  );
}
