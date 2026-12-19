import { redirect } from "@tanstack/react-router";
import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import type { AppRole, PermissionKey } from "@/lib/storage/types";

export interface RouteAccessInput {
  userId?: string | null;
  roles: AppRole[];
  allowedRoles?: AppRole[];
  requiredPermission?: PermissionKey | PermissionKey[];
  unauthenticatedRedirectTo: string;
  unauthorizedPermissionRedirectTo?: string;
}

export type RouteAccessDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason: "unauthenticated" | "unauthorized_role" | "missing_permission";
      redirectTo: string;
    };

export function evaluateRouteAccess(input: RouteAccessInput): RouteAccessDecision {
  if (!input.userId) {
    return {
      allowed: false,
      reason: "unauthenticated",
      redirectTo: input.unauthenticatedRedirectTo,
    };
  }

  if (
    input.allowedRoles &&
    input.allowedRoles.length > 0 &&
    !input.roles.some((r) => input.allowedRoles!.includes(r))
  ) {
    return {
      allowed: false,
      reason: "unauthorized_role",
      redirectTo: input.unauthenticatedRedirectTo,
    };
  }

  if (input.requiredPermission) {
    const ok = Array.isArray(input.requiredPermission)
      ? input.requiredPermission.some((perm) => hasRolePermission(input.roles, perm))
      : hasRolePermission(input.roles, input.requiredPermission);
    if (!ok) {
      return {
        allowed: false,
        reason: "missing_permission",
        redirectTo: input.unauthorizedPermissionRedirectTo ?? input.unauthenticatedRedirectTo,
      };
    }
  }

  return { allowed: true };
}

export function enforceRouteAccess(opts: {
  allowedRoles?: AppRole[];
  requiredPermission?: PermissionKey | PermissionKey[];
  unauthenticatedRedirectTo: string;
  unauthorizedPermissionRedirectTo?: string;
}) {
  const user = erpRepo.getCurrentUser();
  const roles = user ? erpRepo.getUserRoles(user.id) : [];
  const decision = evaluateRouteAccess({
    userId: user?.id ?? null,
    roles,
    allowedRoles: opts.allowedRoles,
    requiredPermission: opts.requiredPermission,
    unauthenticatedRedirectTo: opts.unauthenticatedRedirectTo,
    unauthorizedPermissionRedirectTo: opts.unauthorizedPermissionRedirectTo,
  });
  if (!decision.allowed) {
    const expired = decision.reason === "unauthenticated" && erpRepo.consumeSessionExpiredFlag();
    throw redirect({
      to: decision.redirectTo,
      ...(expired ? { search: { reason: "expired" } } : {}),
    });
  }
  return { user, roles };
}

export function guardPortalLayout(allowedRoles: AppRole[], loginPath: string) {
  return async () =>
    enforceRouteAccess({
      allowedRoles,
      unauthenticatedRedirectTo: loginPath,
    });
}

export function guardStaffRoute(permission: PermissionKey | PermissionKey[]) {
  return async () =>
    enforceRouteAccess({
      allowedRoles: [
        "campus_admin",
        "transport_admin",
        "transport_staff",
        "admissions_admin",
        "admissions_staff",
        "system_admin",
      ],
      requiredPermission: permission,
      unauthenticatedRedirectTo: "/staff",
      unauthorizedPermissionRedirectTo: "/staff-portal",
    });
}

export function guardTeacherRoute(permission: PermissionKey | PermissionKey[]) {
  return async () =>
    enforceRouteAccess({
      allowedRoles: ["teacher", "system_admin"],
      requiredPermission: permission,
      unauthenticatedRedirectTo: "/teacher",
      unauthorizedPermissionRedirectTo: "/teacher-portal",
    });
}
