import { useEffect, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { erpRepo } from "@/lib/storage/repository";
import type { AppRole, AuthSession, Branch, UserProfile } from "@/lib/storage/types";

export type Profile = UserProfile & {
  campuses?: { id: string; name: string; slug: string } | null;
};

export type Role = AppRole;

export type AuthState = {
  session: AuthSession | null;
  user: AuthSession["user"] | null;
  profile: Profile | null;
  roles: Role[];
  authorizedBranchIds: string[] | null;
  accessibleBranches: Branch[];
  isOrgWide: boolean;
  loading: boolean;
  hasRole: (r: Role) => boolean;
  hasAnyRole: (r: Role[]) => boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SESSION_KEY = ["auth", "session"] as const;
const PROFILE_KEY = (uid: string | null | undefined) => ["auth", "profile", uid ?? "anon"] as const;

async function fetchSession(): Promise<AuthSession | null> {
  return erpRepo.getSession();
}

async function fetchProfileAndRoles(userId: string) {
  const profile = erpRepo.getProfile(userId);
  const roles = erpRepo.getUserRoles(userId);
  const authorizedBranchIds = erpRepo.getAuthorizedBranchIds(userId);
  const accessibleBranches = erpRepo.getAccessibleBranches(userId);
  return {
    profile: (profile as Profile) ?? null,
    roles,
    authorizedBranchIds,
    accessibleBranches,
  };
}

/**
 * React-Query backed auth over the centralized versioned localStorage repository.
 */
export function useAuth(): AuthState {
  const qc = useQueryClient();

  const sessionQ = useQuery({
    queryKey: SESSION_KEY,
    queryFn: fetchSession,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });

  const userId = sessionQ.data?.user.id ?? null;

  const profileQ = useQuery({
    queryKey: PROFILE_KEY(userId),
    queryFn: () => fetchProfileAndRoles(userId!),
    enabled: !!userId,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  });

  useEffect(() => {
    return erpRepo.onAuthStateChange((event, s) => {
      if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        qc.setQueryData(SESSION_KEY, s);
        if (s) void qc.invalidateQueries({ queryKey: PROFILE_KEY(s.user.id) });
      } else if (event === "SIGNED_OUT") {
        qc.setQueryData(SESSION_KEY, null);
        qc.removeQueries({ queryKey: ["auth", "profile"] });
      }
    });
  }, [qc]);

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: SESSION_KEY });
    if (userId) await qc.invalidateQueries({ queryKey: PROFILE_KEY(userId) });
  }, [qc, userId]);

  const roles = profileQ.data?.roles ?? [];
  const profile = profileQ.data?.profile ?? null;
  const session = sessionQ.data ?? null;
  const authorizedBranchIds = profileQ.data?.authorizedBranchIds ?? [];
  const accessibleBranches = profileQ.data?.accessibleBranches ?? [];

  return {
    session,
    user: session?.user ?? null,
    profile,
    roles,
    authorizedBranchIds,
    accessibleBranches,
    isOrgWide: authorizedBranchIds === null,
    loading: sessionQ.isLoading || (!!userId && profileQ.isLoading),
    hasRole: (r) => roles.includes(r),
    hasAnyRole: (rs) => rs.some((r) => roles.includes(r)),
    refresh,
    signOut: async () => {
      await erpRepo.signOut();
    },
  };
}
