import { useState } from "react";
import { Lock } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { SectionCard } from "@/components/portal/ui-kit";
import { FeeSetupWorkspace } from "@/components/portal/finance/fee-setup-workspace";
import { FeeCollectionWorkspace } from "@/components/portal/finance/fee-collection-workspace";

export function FeesModule({ mode }: { mode: "setup" | "collection" }) {
  const { roles, profile, accessibleBranches } = useAuth();
  const defaultBranchId = profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
  const [selectedBranch, setSelectedBranch] = useState<string>(
    accessibleBranches.length > 1 ? "all" : defaultBranchId,
  );
  const canManage = hasRolePermission(roles, "manage_fees");

  if (!canManage) {
    return (
      <SectionCard>
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <Lock className="h-7 w-7 text-[color:var(--ember)]" />
          <div className="text-base font-semibold">Fee Management Restricted</div>
          <p className="max-w-md text-sm text-[color:var(--ink-soft)]">
            Fee Setup and Fee Collection require the{" "}
            <span className="font-medium">Fee Setup &amp; Fee Collection</span> permission.
          </p>
        </div>
      </SectionCard>
    );
  }

  return mode === "setup" ? (
    <FeeSetupWorkspace selectedBranch={selectedBranch} onBranchChange={setSelectedBranch} />
  ) : (
    <FeeCollectionWorkspace selectedBranch={selectedBranch} onBranchChange={setSelectedBranch} />
  );
}
