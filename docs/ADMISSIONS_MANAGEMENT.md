# Chrysalis Connect — Admissions Management System (Schema v10)

**Organisation:** Chrysalis High (under SCHOLISA)  
**Schema Version:** `v10` (lossless in-place migration from `v9`)  
**Runtime Mode:** Browser-local (`localStorage` + IndexedDB file vault) — **no external backend or messaging gateway connected**

---

## 1. Architecture & Sources of Truth

- **Enquiries (existing):** `enquiries`, `enquiry_followups`, `admission_interactions`, `admission_stage_configs` via `src/lib/admissions-api.ts` (100% preserved).
- **Applications & Lifecycle (v10):** `src/lib/admissions-system-api.ts` manages `admission_configs`, `admission_document_requirements`, `admission_applications`, `admission_documents`, `admission_assessments`, `admission_seat_capacities`, `admission_offers`, `admission_fee_configs`, `admission_communications`, and `admission_follow_up_tasks`.
- **Documents:** Uses existing IndexedDB vault (`src/lib/storage/file-vault.ts`, folder `"admissions"`) with upload, verification/rejection reason, versioned replacement, missing-document alerts, and transfer metadata upon enrolment.
- **Finance:** Zero duplicate admissions payment ledger. Approved `admission_fee_configs` post directly into `student_fee_obligations` and `fee_ledger_entries` (using pre-enrolment key `adm-app:<application_id>`, automatically relinked to real `student.id` upon enrolment).
- **Student Management:** `convertApplicationToStudent()` creates `students` + `student_enrollments`, enforces capacity (when configured), detects duplicate students, transfers verified document references, preserves the original application, and never auto-allocates a transport route.
- **Assessments & Interviews:** Stored in `admission_assessments`, strictly separate from regular academic examinations (`assessments`).

---

## 2. Permissions & Roles

Added roles: `admissions_admin`, `admissions_staff`.  
Added permission keys (`group: "Admissions"`):
- `admissions_view`
- `admissions_manage_enquiries`
- `admissions_manage_applications`
- `admissions_verify_documents`
- `admissions_manage_assessments`
- `admissions_manage_decisions`
- `admissions_manage_capacity`
- `admissions_convert_students`
- `admissions_manage_fees`
- `admissions_configure_policies`
- `admissions_view_reports`

> **Security honesty note:** Current role, permission, and branch checks execute client-side for workflow correctness in browser-local dev mode. True isolation requires server-enforced APIs and PostgreSQL RLS (`src/lib/platform/auth-policy.ts`).

---

## 3. Configurable Defaults (No Invented Policies)

- No fake applicants, no invented seat capacities, no invented fee amounts, and no mandatory document mandates are hardcoded.
- `admission_configs` starts with `school_approved: false` and `external_messaging_mode: "prepared_local"`.
- Offer templates include a draft placeholder notice pending school legal review.
- Communications (`email`, `sms`, `whatsapp`) are saved strictly as `prepared_local` (`external_gateway_connected: false`).
