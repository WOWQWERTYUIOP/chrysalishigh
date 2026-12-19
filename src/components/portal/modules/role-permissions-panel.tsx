import { useState } from "react";
import { toast } from "sonner";
import { RotateCcw, ShieldCheck } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  hasRolePermission,
  listRolePermissions,
  PERMISSION_CATALOG,
  resetRolePermissionsToDefaults,
  updateRolePermission,
} from "@/lib/permissions";
import type { AppRole, PermissionKey, RolePermissionEntry } from "@/lib/storage/types";
import { GhostButton, SectionCard, Td, Th } from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

const EDITABLE_ROLES: AppRole[] = ["teacher", "campus_admin", "hr_admin", "ceo", "security_staff"];

export function RolePermissionsPanel() {
  const { roles } = useAuth();
  const canEdit = hasRolePermission(roles, "manage_permissions");
  const [entries, setEntries] = useState<RolePermissionEntry[]>(() => listRolePermissions());

  const handleToggle = (role: AppRole, key: PermissionKey, next: boolean) => {
    if (!canEdit) {
      toast.error("You do not have permission to edit role permissions.");
      return;
    }
    try {
      const updated = updateRolePermission(role, key, next);
      setEntries([...updated]);
      toast.success(`Updated "${key.replace(/_/g, " ")}" for ${role.replace(/_/g, " ")}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update role permissions.");
    }
  };

  const handleReset = () => {
    if (!canEdit) return;
    try {
      const reset = resetRolePermissionsToDefaults();
      setEntries([...reset]);
      toast.success("Role permissions restored to default policy");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset role permissions.");
    }
  };

  const roleEntries = EDITABLE_ROLES.map((r) => entries.find((e) => e.role === r)).filter(
    Boolean,
  ) as RolePermissionEntry[];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[color:var(--amber)]/35 bg-[color:var(--amber-soft)] px-4 py-3 text-xs text-[color:var(--ink)]">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[color:var(--amber)]" />
          <span>
            Role toggles apply immediately across the portal UI and local repository guards.
            Production deployments require server-side RBAC policy enforcement.
          </span>
        </div>
        {canEdit && (
          <GhostButton type="button" onClick={handleReset}>
            <RotateCcw className="h-3.5 w-3.5" /> Reset Defaults
          </GhostButton>
        )}
      </div>

      <SectionCard
        title="Role & Module Permission Matrix"
        description="Configure operational capabilities by staff role. Super Admin retains full access."
      >
        <div className="overflow-x-auto rounded-[14px] border border-line">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <Th>Permission</Th>
                <Th>Domain</Th>
                {roleEntries.map((r) => (
                  <Th key={r.role} className="text-center">
                    {r.label}
                  </Th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_CATALOG.map((perm) => (
                <tr key={perm.key}>
                  <Td>
                    <div className="font-medium">{perm.label}</div>
                    <div className="text-xs text-[color:var(--ink-soft)]">{perm.description}</div>
                  </Td>
                  <Td>
                    <span className="rounded-full border border-line bg-paper-2 px-2.5 py-0.5 text-[11px] font-medium">
                      {perm.group}
                    </span>
                  </Td>
                  {roleEntries.map((entry) => {
                    const enabled = Boolean(entry.permissions[perm.key]);
                    return (
                      <Td key={entry.role} className="text-center">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`${entry.label}: ${perm.label}`}
                          disabled={!canEdit}
                          onClick={() => handleToggle(entry.role, perm.key, !enabled)}
                          className={cn(
                            "inline-flex h-6 w-11 items-center rounded-full border p-0.5 transition",
                            enabled
                              ? "border-[color:var(--signal)] bg-[color:var(--signal)] justify-end"
                              : "border-line bg-paper-2 justify-start",
                            !canEdit && "cursor-not-allowed opacity-60",
                          )}
                        >
                          <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
                        </button>
                      </Td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
