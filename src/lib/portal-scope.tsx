import { createContext, useContext, useState, type ReactNode } from "react";
import type { Branch } from "@/lib/storage/types";

interface BranchScopeValue {
  selectedBranchId: string;
  setSelectedBranchId: (id: string) => void;
  branches: Branch[];
  canSwitchAll: boolean;
}

const BranchScopeContext = createContext<BranchScopeValue>({
  selectedBranchId: "all",
  setSelectedBranchId: () => {},
  branches: [],
  canSwitchAll: true,
});

export function BranchScopeProvider({
  branches,
  canSwitchAll,
  defaultBranchId,
  children,
}: {
  branches: Branch[];
  canSwitchAll: boolean;
  defaultBranchId?: string;
  children: ReactNode;
}) {
  const allowAll = Boolean(canSwitchAll) && branches.length > 1;

  const clampBranchId = (candidate: string | undefined): string => {
    if (branches.length === 0) return "";
    if (!candidate) return allowAll ? "all" : branches[0]!.id;
    if (candidate === "all") return allowAll ? "all" : branches[0]!.id;
    if (branches.some((b) => b.id === candidate)) return candidate;
    return allowAll ? "all" : branches[0]!.id;
  };

  const [rawSelectedBranchId, setRawSelectedBranchId] = useState<string>(() =>
    clampBranchId(defaultBranchId),
  );

  const effectiveBranchId = clampBranchId(rawSelectedBranchId);

  const setSelectedBranchId = (id: string) => {
    setRawSelectedBranchId(clampBranchId(id));
  };

  return (
    <BranchScopeContext.Provider
      value={{
        selectedBranchId: effectiveBranchId,
        setSelectedBranchId,
        branches,
        canSwitchAll: allowAll,
      }}
    >
      {children}
    </BranchScopeContext.Provider>
  );
}

export function useBranchScope() {
  return useContext(BranchScopeContext);
}
