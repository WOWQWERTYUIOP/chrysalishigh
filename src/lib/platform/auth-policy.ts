import { hasRolePermission } from "@/lib/permissions";
import type { AppRole, PermissionKey, PortalKind } from "@/lib/storage/types";

/**
 * Central Authorization Policy & Future Server-Side API Permission Matrix.
 *
 * SECURITY HONESTY NOTE:
 * In the current browser-local architecture, these checks enforce workflow correctness
 * and prevent accidental cross-student / cross-branch UI leaks.
 * Because client memory and `localStorage` are controlled by the browser user,
 * true security isolation MUST be enforced by re-executing this exact policy matrix
 * on a trusted backend API server with verified session tokens and database RLS.
 */

export interface ApiPolicyEntry {
  endpoint: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  module: string;
  allowedRoles: AppRole[];
  requiredPermissions: PermissionKey[];
  branchScoped: boolean;
  ownershipRule:
    "self_only" | "assigned_classes" | "authorized_branches" | "org_wide" | "admin_only";
  auditRequired: boolean;
  sensitiveData: boolean;
}

export const PORTAL_ALLOWED_ROLES: Record<PortalKind, AppRole[]> = {
  student: ["student", "parent", "system_admin"],
  parent: ["parent", "system_admin"],
  teacher: ["teacher", "system_admin"],
  staff: [
    "campus_admin",
    "transport_admin",
    "transport_staff",
    "admissions_admin",
    "admissions_staff",
    "system_admin",
  ],
  hr: ["hr_admin", "ceo", "system_admin"],
  ceo: ["ceo", "system_admin"],
  security: ["security_staff", "system_admin"],
};

export const PORTAL_LOGIN_PATHS: Record<PortalKind, string> = {
  student: "/auth",
  parent: "/parent",
  teacher: "/teacher",
  staff: "/staff",
  hr: "/hr",
  ceo: "/ceo",
  security: "/security",
};

/**
 * Canonical server-API authorization contract for backend migration.
 */
export const SERVER_API_PERMISSION_MATRIX: ApiPolicyEntry[] = [
  {
    endpoint: "/api/v1/auth/student/login",
    method: "POST",
    module: "auth",
    allowedRoles: ["student", "parent", "system_admin"],
    requiredPermissions: [],
    branchScoped: false,
    ownershipRule: "self_only",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/students/:studentId/fees",
    method: "GET",
    module: "finance",
    allowedRoles: ["student", "parent", "campus_admin", "ceo", "system_admin"],
    requiredPermissions: [],
    branchScoped: true,
    ownershipRule: "self_only",
    auditRequired: false,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/finance/payments",
    method: "POST",
    module: "finance",
    allowedRoles: ["campus_admin", "ceo", "system_admin"],
    requiredPermissions: ["manage_fees"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/finance/concessions/:id/approve",
    method: "POST",
    module: "finance",
    allowedRoles: ["campus_admin", "ceo", "system_admin"],
    requiredPermissions: ["approve_fee_concessions"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/finance/refunds/:id/approve",
    method: "POST",
    module: "finance",
    allowedRoles: ["campus_admin", "ceo", "system_admin"],
    requiredPermissions: ["approve_fee_refunds"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/hr/employees",
    method: "GET",
    module: "hrms",
    allowedRoles: ["hr_admin", "ceo", "campus_admin", "system_admin"],
    requiredPermissions: ["hr_view_directory"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: false,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/hr/payroll/runs",
    method: "POST",
    module: "hrms",
    allowedRoles: ["hr_admin", "system_admin"],
    requiredPermissions: ["hr_manage_payroll"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/hr/payroll/runs/:id/approve",
    method: "POST",
    module: "hrms",
    allowedRoles: ["hr_admin", "ceo", "system_admin"],
    requiredPermissions: ["hr_approve_payroll"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/hr/documents/:id/download",
    method: "GET",
    module: "documents",
    allowedRoles: ["hr_admin", "system_admin"],
    requiredPermissions: ["hr_manage_documents"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/attendance/classes/:classId",
    method: "POST",
    module: "attendance",
    allowedRoles: ["teacher", "campus_admin", "system_admin"],
    requiredPermissions: ["mark_assigned_attendance"],
    branchScoped: true,
    ownershipRule: "assigned_classes",
    auditRequired: true,
    sensitiveData: false,
  },
  {
    endpoint: "/api/v1/admin/permissions",
    method: "PATCH",
    module: "admin",
    allowedRoles: ["system_admin"],
    requiredPermissions: ["manage_permissions"],
    branchScoped: false,
    ownershipRule: "admin_only",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admin/backups/export",
    method: "POST",
    module: "admin",
    allowedRoles: ["campus_admin", "system_admin"],
    requiredPermissions: ["manage_permissions"],
    branchScoped: false,
    ownershipRule: "admin_only",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admin/backups/restore",
    method: "POST",
    module: "admin",
    allowedRoles: ["system_admin"],
    requiredPermissions: ["manage_permissions"],
    branchScoped: false,
    ownershipRule: "admin_only",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admin/audit-logs",
    method: "GET",
    module: "audit",
    allowedRoles: ["campus_admin", "hr_admin", "ceo", "system_admin"],
    requiredPermissions: ["view_dashboard"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: false,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/transport/vehicles",
    method: "POST",
    module: "transport",
    allowedRoles: ["campus_admin", "transport_admin", "system_admin"],
    requiredPermissions: ["transport_manage_fleet"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: false,
  },
  {
    endpoint: "/api/v1/transport/routes",
    method: "POST",
    module: "transport",
    allowedRoles: ["campus_admin", "transport_admin", "system_admin"],
    requiredPermissions: ["transport_manage_routes"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: false,
  },
  {
    endpoint: "/api/v1/transport/allocations",
    method: "POST",
    module: "transport",
    allowedRoles: ["campus_admin", "transport_admin", "transport_staff", "system_admin"],
    requiredPermissions: ["transport_manage_allocations"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/transport/trips/:id/status",
    method: "PATCH",
    module: "transport",
    allowedRoles: [
      "campus_admin",
      "transport_admin",
      "transport_staff",
      "security_staff",
      "driver",
      "attendant",
      "system_admin",
    ],
    requiredPermissions: ["transport_manage_trips"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: false,
  },
  {
    endpoint: "/api/v1/students/:studentId/transport",
    method: "GET",
    module: "transport",
    allowedRoles: [
      "student",
      "parent",
      "campus_admin",
      "transport_admin",
      "transport_staff",
      "ceo",
      "system_admin",
    ],
    requiredPermissions: [],
    branchScoped: true,
    ownershipRule: "self_only",
    auditRequired: false,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admissions/enquiries",
    method: "POST",
    module: "admissions",
    allowedRoles: [
      "admissions_admin",
      "admissions_staff",
      "campus_admin",
      "teacher",
      "system_admin",
    ],
    requiredPermissions: ["manage_enquiries"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admissions/applications",
    method: "POST",
    module: "admissions",
    allowedRoles: ["admissions_admin", "admissions_staff", "campus_admin", "system_admin"],
    requiredPermissions: ["admissions_manage_applications"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admissions/documents/:id/download",
    method: "GET",
    module: "admissions",
    allowedRoles: ["admissions_admin", "admissions_staff", "campus_admin", "system_admin"],
    requiredPermissions: ["admissions_verify_documents"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admissions/applications/:id/offer",
    method: "POST",
    module: "admissions",
    allowedRoles: ["admissions_admin", "campus_admin", "ceo", "system_admin"],
    requiredPermissions: ["admissions_manage_decisions"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/admissions/applications/:id/enrol",
    method: "POST",
    module: "admissions",
    allowedRoles: ["admissions_admin", "campus_admin", "system_admin"],
    requiredPermissions: ["admissions_convert_students"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/examinations",
    method: "POST",
    module: "examinations",
    allowedRoles: ["campus_admin", "system_admin"],
    requiredPermissions: ["exam_create"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: false,
  },
  {
    endpoint: "/api/v1/examinations/:examId/marks/submit",
    method: "POST",
    module: "examinations",
    allowedRoles: ["teacher", "campus_admin", "system_admin"],
    requiredPermissions: ["exam_submit_marks"],
    branchScoped: true,
    ownershipRule: "assigned_classes",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/examinations/:examId/marks/approve",
    method: "POST",
    module: "examinations",
    allowedRoles: ["campus_admin", "ceo", "system_admin"],
    requiredPermissions: ["exam_approve_marks"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/report-cards/templates",
    method: "POST",
    module: "report_cards",
    allowedRoles: ["campus_admin", "system_admin"],
    requiredPermissions: ["rc_manage_templates"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: false,
  },
  {
    endpoint: "/api/v1/report-cards/:id/publish",
    method: "POST",
    module: "report_cards",
    allowedRoles: ["campus_admin", "system_admin"],
    requiredPermissions: ["rc_publish"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/students/:studentId/report-cards/:id/download",
    method: "GET",
    module: "report_cards",
    allowedRoles: ["student", "parent", "campus_admin", "ceo", "system_admin"],
    requiredPermissions: [],
    branchScoped: true,
    ownershipRule: "self_only",
    auditRequired: true,
    sensitiveData: true,
  },
  {
    endpoint: "/api/v1/school-documents",
    method: "POST",
    module: "school_documents",
    allowedRoles: ["campus_admin", "ceo", "admissions_admin", "system_admin"],
    requiredPermissions: ["doc_upload"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: false,
  },
  {
    endpoint: "/api/v1/school-documents/:id/publish",
    method: "POST",
    module: "school_documents",
    allowedRoles: ["campus_admin", "ceo", "system_admin"],
    requiredPermissions: ["doc_publish_public"],
    branchScoped: true,
    ownershipRule: "authorized_branches",
    auditRequired: true,
    sensitiveData: false,
  },
];

export interface AuthActor {
  userId: string;
  roles: AppRole[];
  authorizedBranchIds: string[] | null;
}

export class AuthorizationError extends Error {
  readonly code:
    | "UNAUTHENTICATED"
    | "FORBIDDEN_ROLE"
    | "FORBIDDEN_PERMISSION"
    | "FORBIDDEN_BRANCH"
    | "FORBIDDEN_OWNERSHIP";

  constructor(code: AuthorizationError["code"], message: string) {
    super(message);
    this.name = "AuthorizationError";
    this.code = code;
  }
}

export function assertPortalRole(actor: AuthActor | null, portal: PortalKind): void {
  if (!actor?.userId) {
    throw new AuthorizationError("UNAUTHENTICATED", "Sign in required.");
  }
  const allowed = PORTAL_ALLOWED_ROLES[portal];
  if (!actor.roles.some((r) => allowed.includes(r))) {
    throw new AuthorizationError(
      "FORBIDDEN_ROLE",
      `Your account role is not authorized for the ${portal} portal.`,
    );
  }
}

export function assertPermission(
  actor: AuthActor | null,
  permission: PermissionKey | PermissionKey[],
): void {
  if (!actor?.userId) {
    throw new AuthorizationError("UNAUTHENTICATED", "Sign in required.");
  }
  const ok = Array.isArray(permission)
    ? permission.some((p) => hasRolePermission(actor.roles, p))
    : hasRolePermission(actor.roles, permission);
  if (!ok) {
    throw new AuthorizationError(
      "FORBIDDEN_PERMISSION",
      "You do not have permission to perform this action.",
    );
  }
}

export function assertBranchScope(actor: AuthActor | null, branchId: string): void {
  if (!actor?.userId) {
    throw new AuthorizationError("UNAUTHENTICATED", "Sign in required.");
  }
  if (actor.authorizedBranchIds === null) return;
  if (!actor.authorizedBranchIds.includes(branchId)) {
    throw new AuthorizationError(
      "FORBIDDEN_BRANCH",
      "You are not authorized to access records for this campus branch.",
    );
  }
}

export function assertStudentRecordOwnership(
  actor: AuthActor | null,
  targetStudentUserId: string | null | undefined,
  targetBranchId?: string | null,
): void {
  if (!actor?.userId) {
    throw new AuthorizationError("UNAUTHENTICATED", "Sign in required.");
  }
  if (actor.roles.includes("system_admin")) return;
  if (
    actor.roles.some((r) => r === "campus_admin" || r === "ceo" || r === "teacher") &&
    (!targetBranchId ||
      actor.authorizedBranchIds === null ||
      actor.authorizedBranchIds.includes(targetBranchId))
  ) {
    return;
  }
  if (!targetStudentUserId || targetStudentUserId !== actor.userId) {
    throw new AuthorizationError(
      "FORBIDDEN_OWNERSHIP",
      "Access denied: students and parents may only view their own linked record.",
    );
  }
}
