# Chrysalis Connect — Production Readiness & Infrastructure Assessment

**Organisation:** Chrysalis High (under SCHOLISA)  
**Schema Version:** `v13` (Library Management System + Parent Portal & School Communication System + Transport, Admissions, Examinations, Report Cards & School Documents)  
**Runtime Mode:** Browser-local (`localStorage` + IndexedDB file vault) — **no remote backend connected yet**

---

## 1. Current Architecture Summary

| Layer | Implementation | Production Status |
|---|---|---|
| Core Data Repository | Centralized `erpRepo` (`src/lib/storage/repository.ts`) with schema migration registry (`v1 → v13`) | Functional (local only) |
| Persistence | Versioned `localStorage` (`chrysalis-erp-store-v2`) + recovery & pre-restore snapshots | Browser-local only |
| File Storage | IndexedDB attachment vault (`chrysalis-erp-files-v1`, 25 MB/file) + legacy `localStorage` data-URL proofs (~3.6 MB cap) | Browser-local only |
| Authentication | Student ID/email + password login (`/auth`), dedicated Parent Portal login (`/parent`), staff/teacher/HR/CEO/security portals, salted SHA-256 dev hashing, 24h session expiry | Dev-stage hygiene only |
| Authorization / RBAC | `src/lib/permissions.ts` + granular `parent_child_links` 9-flag relationship matrix + `src/lib/platform/auth-policy.ts` + `route-guards.ts` + branch scoping | Client-enforced only |
| Multi-Tenancy | `src/lib/platform/tenant-model.ts` anchored to `Chrysalis High` organisation record | Model ready; single tenant |
| Audit Trail | Append-only `audit_logs` (update/delete blocked in repository) + SHA-256 hash chain + admin CSV export | Tamper-evident locally |
| Backup & Recovery | Checksum-verified JSON export/import, schema check, dry-run diff, file-vault bundle, `"RESTORE"` guard, pre-restore rollback | Ready locally |
| Error Handling | Root TanStack error boundary + `PortalErrorBoundary` + `StoragePersistenceError` quota alerts | Implemented |

---

## 2. Hardening Implemented in This Release

1. **Removed passwordless student guest auto-login**: Landing CTAs now route to `/auth` (`Log In`) instead of silently authenticating with a hardcoded password.
2. **Dedicated Student Login UX (`/auth`)**: Added Student ID (or linked email) field, password show/hide toggle, inline validation & error states, loading & success feedback, Forgot Password / Account Recovery flow (clearly noting backend mail/OTP is pending), campus administrator contact guidance, and session-expiry banner (`?reason=expired`).
3. **Eliminated plaintext passwords in browser storage**: `sanitizeUserCredentials()` converts any legacy plaintext `user.password` entries to salted SHA-256 hashes (`dev-salted-sha256-r64-v1`) and deletes the plaintext field before writing to `localStorage` or exporting backups. Demo preview passwords are masked in the UI.
4. **Centralized authorization policy & server-API matrix (`src/lib/platform/auth-policy.ts`)**: Documents exact role, permission, branch-scope, ownership, and audit rules for every sensitive endpoint across Auth, Finance, HRMS, Attendance, Documents, Admin, and Audit.
5. **Backend adapter contracts (`src/lib/platform/backend-adapter.ts`)**: Defines interfaces for Auth, Repository, Audit, File Vault, and explicit `SCHEMA_MIGRATION_REGISTRY` (`v1 → v10`).
6. **Multi-tenant & campus model (`src/lib/platform/tenant-model.ts`)**: Anchored on the existing `Chrysalis High` organisation with branding, module toggles, campus context resolution, and deterministic tenant-scoped object storage key helpers.
7. **Append-only chained audit log (`src/lib/platform/audit-service.ts`)**: Blocks `.update()` and `.delete()` on `audit_logs` at the repository query layer, adds tenant ID, actor role, and SHA-256 hash chaining, plus CSV export and integrity verification inside the admin console.
8. **Cross-module integrity validator (`src/lib/platform/integrity-validator.ts`)**: Detects orphan references (students, classes, campuses, fee receipts, HR payroll, role assignments, cafeteria proofs), duplicate IDs/emails/admission numbers/receipts, plaintext passwords, and audit hash chain gaps.
9. **Backup, portability & safe restore (`src/lib/platform/backup-service.ts`)**: Pre-export validation, SHA-256 payload checksum, optional IndexedDB file-vault bundling, import validation & schema compatibility check, dry-run diff preview, explicit `"RESTORE"` confirmation token, automatic pre-restore rollback snapshot, and admin UI inside `Staff Portal → Master Data & Permissions → Data, Backup & Audit`.
10. **Module error containment (`src/components/portal/portal-error-boundary.tsx`)**: Wraps portal routes inside `PortalShell` so a rendering failure in one module does not collapse navigation.

---

## 3. Remaining Security Limitations (Mandatory Disclosures)

Because no trusted backend server is connected yet:
- **Client-side RBAC is NOT security isolation**: Any user with browser DevTools can inspect or alter client memory and `localStorage`.
- **Client-side password hashing is storage hygiene only**: Production authentication **must** use server-side Argon2id/scrypt/bcrypt with per-user salts, rate limiting, account lockout, MFA for privileged roles, and HTTP-only `Secure` `SameSite=Lax/Strict` session cookies.
- **Session tokens are unsigned browser tokens**: Production requires server-issued opaque sessions or asymmetrically signed short-lived JWTs with refresh rotation and server-side revocation.
- **Audit logs are NOT WORM-immutable in browser storage**: Local SHA-256 chaining catches accidental/ordinary mutation, whereas production requires server-side append-only database tables with restricted DB grants or immutable cloud log sinks.
- **No true multi-tenant isolation**: Real multi-school isolation requires `tenant_id NOT NULL` columns + PostgreSQL Row-Level Security (RLS) enforced from the verified server session.

---

## 4. Privacy & Data Minimization Review

Data categories present in Chrysalis Connect include student identity/academic records, parent contact details, employee records/compensation/payroll, emergency contacts, uploaded identity/HR documents, and attendance logs.

Recommended controls before live school onboarding (without claiming legal certification):
- Collect only operationally required PII per role; restrict salary/compensation and parent contact fields via server-side column/projection rules.
- Replace browser `localStorage` storage of payment proofs and employee documents with encrypted private object storage accessed strictly through short-lived signed URLs authorized per request.
- Define institutional retention, consent, and deletion/anonymization policies with school leadership and legal counsel prior to production launch.
- Enforce TLS everywhere (HTTPS/HSTS), Content Security Policy headers, and automated dependency vulnerability scanning in CI.

---

## 5. Backend Migration & Production Deployment Plan

1. **Database & Schema**: Provision managed PostgreSQL with versioned migrations derived from `SCHEMA_MIGRATION_REGISTRY` (`v1 → v10`), adding `tenant_id NOT NULL`, foreign-key constraints, unique indexes (`admission_no`, `application_no`, `offer_no`, `employee_no`, `receipt_no`, `email`, `vehicle_reg_no`), and RLS policies.
2. **Backend API & Auth Service**: Implement the contracts in `src/lib/platform/auth-policy.ts` and `src/lib/platform/backend-adapter.ts` over Express/Node or RPC endpoints with Argon2id password verification, email/OTP recovery, CSRF protection, and HTTP-only session cookies.
3. **File Storage**: Move IndexedDB attachments and legacy `localStorage` cafeteria proofs to private S3-compatible/GCS buckets keyed by `buildTenantScopedKey()`.
4. **Operational Infrastructure**: Automated encrypted daily database backups with point-in-time recovery (PITR), tested restore drills (RPO ≤ 15 min, RTO ≤ 2 hours), structured server logging, error monitoring, uptime checks, environment secret management, and staging/production separation with per-tenant custom domains.
5. **Cutover Migration**: Run a dry-run import of the verified JSON backup package into staging, reconcile row counts and financial ledger totals, verify Finance/HRMS/Student portal workflows across roles, and retire browser-local demo credentials.

---

## 6. Transparent Production-Readiness Score

| Category | Weight | Current Score | Notes |
|---|---|---|---|
| Functional ERP Modules (Academics, Finance v7, HRMS v8, Transport v9, Admissions v10, Exams & Docs v11, Parent Portal v12, Library v13) | 25% | 25 / 25 | Comprehensive workflows across all 8 modules; barcode scanner & payment gateways simulated |
| Data Model, Validation & Migration Hygiene | 15% | 12 / 15 | Clean adapter boundary, integrity scan, v1→v10 migrations |
| Backup, Portability & Recovery Readiness | 10% | 8 / 10 | Checksummed export, dry-run diff, vault bundle, rollback |
| Operational Reliability & Responsive UX | 10% | 8 / 10 | Error boundaries, quota handling, desktop/mobile verified |
| Authentication & Session Security | 15% | 3 / 15 | UI flow & dev hashing done; needs server auth/cookies/MFA |
| Authorization, RBAC & Multi-Tenant Isolation | 15% | 3 / 15 | Policy matrix ready; requires server API & DB RLS |
| Infrastructure, Monitoring & Production Backups | 10% | 1 / 10 | No hosted DB, API, object storage, monitoring, or CI/CD |
| **Total Transparent Readiness** | **100%** | **59% (Internal Prototype / Pre-Backend Beta)** | **0% ready for live school PII until backend blockers close** |

---

## 7. Prioritized Blockers Before Real School Deployment

1. **P0 — Server-Side Auth & Session Service** (Argon2id/bcrypt, HTTP-only cookies, rate limiting, real password recovery, MFA for Admin/HR/CEO).
2. **P0 — Server-Side Database & Authorization** (PostgreSQL + RLS enforcing `tenant_id`, `branch_id`, role permissions, and student self-ownership on every request).
3. **P0 — Private Encrypted Object Storage** (signed URLs for HR documents, homework attachments, and payment proofs).
4. **P0 — Server Append-Only Audit Log** (tamper-resistant DB table / immutable sink for Finance, Payroll, Auth, and Permissions).
5. **P1 — Automated Encrypted Backups & Monitoring** (PITR, restore drills, uptime/error alerting, secret rotation).
6. **P1 — Legal/Institutional Policies** (school-approved fee/HR/payroll rules, retention schedule, privacy notice, and onboarding/support SOPs).
