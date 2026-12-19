# Chrysalis Connect — Examinations, Report Cards & School Documents Architecture

**Schema Version:** `v11` (migrated losslessly from `v10`)  
**Scope:** Examination Configuration, Timetable Conflict Detection, Teacher Marks Entry & Moderation, Configurable Grading Engine, PDF Report Card Generation & Confidentiality, School Documents & Publications (`/public/documents/$slug`), and CEO Executive Analytics.

---

## 1. Data Model Separation (Confidential vs Public)

| Domain | Tables | Confidentiality Model |
|---|---|---|
| **Examinations & Marks** | `exam_types`, `examinations`, `exam_subjects`, `exam_schedules`, `exam_grading_configs`, `exam_marks_submissions`, `exam_student_marks` | Scoped by campus (`branch_id`), teacher class/subject assignments, and moderation workflow stage (`draft -> submitted -> under_review -> returned / approved -> published`). Students see **only** `published` subjects and `published` timetables. |
| **Confidential Report Cards** | `report_card_templates`, `report_card_records` | Strictly `student_and_authorized_staff_only`. Never exposed via public routes. Student/Parent access requires exact `student_id` match **and** `status === "published"`. |
| **School Documents & Publications** | `school_documents`, `school_document_access_logs` | Separate institutional PDF registry (`Examination Portions`, `Timetables`, `Circulars`, `Holiday Lists`, `Policies`, etc.) supporting `public`, `school_community`, `staff_only`, and `restricted` visibility controls. |

---

## 2. Configurable School Policies (Never Hardcoded)

- **Exam Types (`exam_types`)**: Initialized with editable defaults (`school_approved: false`) and extensible via Staff Portal without code changes.
- **Grading Rules (`exam_grading_configs`)**: Percentage rounding mode (`nearest_hundredth`, `nearest_tenth`, `round_half_up`, `floor`), passing threshold, core-subject pass requirement, absent-in-denominator rule, and grade boundaries remain editable and explicitly flagged until approved (`school_approved: true`).
- **Report Card Templates (`report_card_templates`)**: Staff upload actual school PDF files (`.pdf`), inspected automatically with `pdf-lib`:
  - **Fillable AcroForm mode** (`fillable_acroform`): detects embedded AcroForm text/checkbox fields and maps ERP keys to field names.
  - **Static PDF Coordinate Overlay mode** (`overlay_static`): maps ERP keys (`student.full_name`, `result.percentage`, `result.subjects_table`, etc.) to percentage coordinates `(x_pct, y_pct, page_index, font_size, align)` via the interactive canvas mapper.
  - **Fallback Preview**: When no school PDF template is selected, `renderReportCardPdfBytes` generates a clearly watermarked `"SYSTEM DRAFT PREVIEW — AWAITING OFFICIAL SCHOOL PDF TEMPLATE"` report card rather than pretending it is an official school form.

---

## 3. Local-First Simulation Boundaries vs Production Requirements

In the current local-first browser architecture:
- PDF binaries (templates, generated report cards, school documents) are saved in browser **IndexedDB** (`chrysalis-erp-files-v1`) via `fileVault` and rendered in browser viewers using temporary `URL.createObjectURL(blob)` references.
- The unauthenticated public route `/public/documents/$slug` works seamlessly inside the browser/session where the PDF was published, enforces visibility/status/expiry checks, and never leaks metadata for `unpublished`, `expired`, or `restricted` slugs.

### Mandatory Production Backend Infrastructure Before Live School Rollout

1. **Private & Public Object Storage (S3 / GCS)**: Move PDF binaries out of browser IndexedDB to durable server-managed buckets (`buildTenantScopedKey()`), separating private confidential report-card buckets (short-lived signed URLs) from CDN-backed public publication buckets.
2. **Real Server HTTP PDF Streaming (`/api/public/documents/:slug` & `/api/report-cards/:id/pdf`)**:
   - Return `Content-Type: application/pdf`
   - Return `Content-Disposition: inline; filename="..."` (or `attachment` on explicit download)
   - Support HTTP `Accept-Ranges: bytes` and `206 Partial Content` for large multi-page PDF streaming
   - Set `ETag` / `Cache-Control` headers cleanly invalidated/updated on version replacement and immediate unpublish.
3. **Server-Side Authentication, RBAC & Multi-Tenant RLS**: Enforce teacher assignment scoping (`teacher_assignments`), student/parent report-card ownership (`student_id` + `published`), and document visibility (`staff_only` / `restricted`) on the API server and PostgreSQL Row-Level Security (RLS) rather than browser checks alone.
4. **Immutable WORM Audit Storage**: Persist `post_approval_mark_amended` and document access/publish logs in server-side append-only tables.
5. **Malware Scanning & PDF Sanitization**: Scan uploaded PDFs on the backend before storing or serving public links.
