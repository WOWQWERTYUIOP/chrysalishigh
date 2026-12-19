import type { Branch, ErpDatabaseSchema, Organisation } from "@/lib/storage/types";

/**
 * Multi-school / multi-tenant & multi-campus configuration model.
 *
 * Current state: single active tenant anchored to the existing Chrysalis High
 * organisation record. No fabricated extra schools are seeded.
 *
 * Production migration target:
 * - Every database table includes `tenant_id NOT NULL` (and `branch_id` where campus-scoped).
 * - PostgreSQL Row-Level Security (RLS) or API middleware injects `tenant_id` from
 *   the verified server session JWT — never from client query params or localStorage.
 */

export type ErpModuleKey =
  | "academics"
  | "attendance"
  | "homework"
  | "diary"
  | "assessments"
  | "cce"
  | "timetable"
  | "calendar"
  | "notices"
  | "admissions"
  | "finance"
  | "cafeteria"
  | "hrms"
  | "security"
  | "transport"
  | "documents";

export interface TenantBranding {
  display_name: string;
  short_name: string;
  motto: string;
  primary_color_token: string;
  portal_footer_credit: string;
  support_email: string;
}

export interface TenantModuleConfig {
  enabled: boolean;
  configured_by: string;
  notes?: string;
}

export interface TenantConfig {
  tenant_id: string;
  slug: string;
  status: "active" | "suspended" | "provisioning";
  academic_year: string;
  timezone: string;
  isolation_mode: "browser_local_single_tenant" | "server_rls_multi_tenant";
  branding: TenantBranding;
  modules: Record<ErpModuleKey, TenantModuleConfig>;
  campus_count: number;
  is_demo_data: boolean;
}

export const DEFAULT_ENABLED_MODULES: Record<ErpModuleKey, TenantModuleConfig> = {
  academics: { enabled: true, configured_by: "system" },
  attendance: { enabled: true, configured_by: "system" },
  homework: { enabled: true, configured_by: "system" },
  diary: { enabled: true, configured_by: "system" },
  assessments: { enabled: true, configured_by: "system" },
  cce: { enabled: true, configured_by: "system" },
  timetable: { enabled: true, configured_by: "system" },
  calendar: { enabled: true, configured_by: "system" },
  notices: { enabled: true, configured_by: "system" },
  admissions: { enabled: true, configured_by: "system" },
  finance: { enabled: true, configured_by: "system" },
  cafeteria: { enabled: true, configured_by: "system" },
  hrms: { enabled: true, configured_by: "system" },
  security: { enabled: true, configured_by: "system" },
  transport: {
    enabled: true,
    configured_by: "system",
    notes: "Route tracking active; dedicated fleet module pending.",
  },
  documents: { enabled: true, configured_by: "system" },
};

export function resolveCurrentTenant(db: ErpDatabaseSchema): TenantConfig {
  const org: Organisation = db.organisation;
  const tenantId = org.tenant_id || org.id;
  const slug =
    org.subdomain_slug ||
    org.short_name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") ||
    "chrysalis-high";

  const moduleOverrides = org.enabled_modules ?? {};
  const modules = { ...DEFAULT_ENABLED_MODULES };
  for (const key of Object.keys(DEFAULT_ENABLED_MODULES) as ErpModuleKey[]) {
    if (typeof moduleOverrides[key] === "boolean") {
      modules[key] = {
        ...modules[key],
        enabled: moduleOverrides[key]!,
      };
    }
  }

  return {
    tenant_id: tenantId,
    slug,
    status: "active",
    academic_year: org.academic_year || "2026-27",
    timezone: org.timezone || "Asia/Kolkata",
    isolation_mode: "browser_local_single_tenant",
    branding: {
      display_name: org.name,
      short_name: org.short_name,
      motto: org.motto,
      primary_color_token: "--signal",
      portal_footer_credit: org.branding?.portal_footer_credit || "SCHOLISA",
      support_email: org.branding?.support_email || "support@chrysalisconnect.in",
    },
    modules,
    campus_count: db.tables.campuses.length,
    is_demo_data: db.isDemoData,
  };
}

export function isModuleEnabledForTenant(tenant: TenantConfig, moduleKey: ErpModuleKey): boolean {
  return Boolean(tenant.modules[moduleKey]?.enabled);
}

export function resolveCampusContext(
  db: ErpDatabaseSchema,
  branchId: string | null | undefined,
): { tenant: TenantConfig; campus: Branch | null } {
  const tenant = resolveCurrentTenant(db);
  if (!branchId || branchId === "all") {
    return { tenant, campus: null };
  }
  const campus =
    db.tables.campuses.find(
      (c) => c.id === branchId && (!c.organisation_id || c.organisation_id === db.organisation.id),
    ) ?? null;
  return { tenant, campus };
}

/**
 * Deterministic tenant-scoped storage / object key builder for future cloud storage
 * (e.g. S3 / GCS / R2) and namespaced caches.
 */
export function buildTenantScopedKey(
  tenantId: string,
  domain: string,
  recordId: string,
  branchId?: string | null,
): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9._-]+/g, "_");
  return branchId
    ? `tenants/${clean(tenantId)}/branches/${clean(branchId)}/${clean(domain)}/${clean(recordId)}`
    : `tenants/${clean(tenantId)}/${clean(domain)}/${clean(recordId)}`;
}
