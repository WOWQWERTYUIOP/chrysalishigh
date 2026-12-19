export type AppRole =
  | "student"
  | "parent"
  | "teacher"
  | "campus_admin"
  | "hr_admin"
  | "ceo"
  | "system_admin"
  | "security_staff"
  | "transport_admin"
  | "transport_staff"
  | "driver"
  | "attendant"
  | "admissions_admin"
  | "admissions_staff";

export type PortalKind = "student" | "parent" | "teacher" | "staff" | "hr" | "ceo" | "security";

export interface Organisation {
  id: string;
  tenant_id?: string;
  subdomain_slug?: string;
  name: string;
  short_name: string;
  motto: string;
  academic_year: string;
  timezone?: string;
  branding?: {
    portal_footer_credit?: string;
    support_email?: string;
  };
  enabled_modules?: Record<string, boolean>;
  is_demo_data: boolean;
}

export interface Branch {
  id: string;
  organisation_id: string;
  name: string;
  slug: string;
  code: string;
  city: string;
  zone: string;
  principal_name: string;
  capacity: number;
  enrolled_students: number;
  staff_target: number;
  attendance_rate: number;
  academic_index: number;
  monthly_fee_target: number;
  monthly_fee_collected: number;
  status: "active" | "attention" | "onboarding";
  created_at: string;
}

export interface Department {
  id: string;
  organisation_id: string;
  branch_id: string | null; // null = organisation-wide standard department
  name: string;
  code: string;
  head_name: string;
  category: "Academic" | "Administration" | "HR" | "Safety & Transport" | "Co-curricular";
  budget_headcount: number;
  created_at: string;
}

export interface Designation {
  id: string;
  organisation_id: string;
  department_id: string;
  title: string;
  level: "Executive" | "Leadership" | "Senior" | "Associate" | "Support";
  pay_band: string;
  created_at: string;
}

export interface LocalUser {
  id: string;
  tenant_id?: string;
  email: string;
  /** Optional legacy field — never persisted in plaintext to localStorage. */
  password?: string;
  password_hash?: string;
  password_salt?: string;
  password_algo?: string;
  password_migrated_at?: string;
  user_metadata: Record<string, unknown>;
  email_confirmed_at: string;
  created_at: string;
}

export interface UserProfile {
  id: string;
  organisation_id: string;
  full_name: string | null;
  campus_id: string | null;
  student_id: string | null;
  grade: string | null;
  house: string | null;
  avatar_url: string | null;
  designation?: string | null;
  department?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserRoleAssignment {
  id: string;
  user_id: string;
  role: AppRole;
  /** Primary campus for single-campus staff/students, or null for org-wide roles */
  campus_id: string | null;
  /** Explicit branch scope separate from role permissions. null = all branches. */
  authorized_branch_ids: string[] | null;
  created_at: string;
}

export interface AuthSession {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  expires_at: number;
  user: {
    id: string;
    email: string;
    user_metadata: Record<string, unknown>;
    created_at: string;
  };
}

export interface ClassRow {
  id: string;
  campus_id: string;
  grade: string;
  section: string;
  subject: string | null;
  academic_year?: string;
  class_teacher_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffMemberRow {
  id: string;
  campus_id: string;
  user_id: string | null;
  employee_id?: string | null;
  full_name: string;
  email: string;
  role: string;
  category?: EmployeeCategory;
  subject: string | null;
  phone: string | null;
  employee_no: string | null;
  department_id?: string | null;
  designation_id?: string | null;
  dob?: string | null;
  photo_url?: string | null;
  status?: EmployeeStatus;
  access_active?: boolean;
  is_portal_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface StudentRow {
  id: string;
  class_id: string;
  campus_id?: string | null;
  user_id: string | null;
  full_name: string;
  roll_no: number;
  admission_no: string;
  dob: string | null;
  gender: string | null;
  blood_group: string | null;
  house: string | null;
  academic_year?: string;
  academic_group?: string | null;
  status?: "active" | "withdrawn" | "inactive" | "alumni";
  withdrawal_date?: string | null;
  withdrawal_reason?: string | null;
  transfer_certificate_no?: string | null;
  guardian_relation?: string | null;
  converted_from_enquiry_id?: string | null;
  activities?: string[];
  transport_route?: string | null;
  transport_mode?: "Pickup" | "Drop" | "Both" | null;
  father_name: string | null;
  father_phone: string | null;
  father_email: string | null;
  father_occupation: string | null;
  mother_name: string | null;
  mother_phone: string | null;
  mother_email: string | null;
  mother_occupation: string | null;
  address: string | null;
  photo_url: string | null;
  is_portal_demo: boolean;
  created_at: string;
  updated_at: string;
}

/* ---------------- Staff / Teacher Academic & Communication Entities ---------------- */

export type PermissionKey =
  | "view_dashboard"
  | "view_all_branch_classes"
  | "mark_assigned_attendance"
  | "mark_any_class_attendance"
  | "manage_curriculum"
  | "manage_homework"
  | "manage_classwork"
  | "manage_diary"
  | "manage_magical_moments"
  | "manage_assessments"
  | "manage_cce"
  | "view_academic_reports"
  | "create_notices"
  | "publish_school_notices"
  | "manage_events"
  | "manage_enquiries"
  | "manage_fees"
  | "approve_fee_concessions"
  | "approve_fee_refunds"
  | "reconcile_fees"
  | "manage_cafeteria_booklets"
  | "manage_students_master"
  | "manage_permissions"
  | "hr_view_directory"
  | "hr_manage_employees"
  | "hr_manage_recruitment"
  | "hr_manage_attendance"
  | "hr_approve_leave_manager"
  | "hr_approve_leave_hr"
  | "hr_view_compensation"
  | "hr_manage_payroll"
  | "hr_approve_payroll"
  | "hr_manage_performance"
  | "hr_manage_training"
  | "hr_manage_documents"
  | "hr_configure_policies"
  | "hr_view_analytics"
  | "employee_self_service"
  | "transport_view"
  | "transport_manage_fleet"
  | "transport_manage_routes"
  | "transport_manage_allocations"
  | "transport_manage_trips"
  | "transport_manage_incidents"
  | "transport_manage_fees"
  | "transport_configure_policies"
  | "transport_view_reports"
  | "admissions_view"
  | "admissions_manage_enquiries"
  | "admissions_manage_applications"
  | "admissions_verify_documents"
  | "admissions_manage_assessments"
  | "admissions_manage_decisions"
  | "admissions_manage_capacity"
  | "admissions_convert_students"
  | "admissions_manage_fees"
  | "admissions_configure_policies"
  | "admissions_view_reports"
  | "exam_view"
  | "exam_create"
  | "exam_edit"
  | "exam_manage_timetable"
  | "exam_enter_marks"
  | "exam_submit_marks"
  | "exam_review_marks"
  | "exam_approve_marks"
  | "rc_manage_templates"
  | "rc_generate"
  | "rc_review"
  | "rc_publish"
  | "rc_view_history"
  | "doc_upload"
  | "doc_edit_metadata"
  | "doc_publish_public"
  | "doc_unpublish"
  | "doc_manage_versions"
  | "doc_view_restricted"
  | "parent_portal_access"
  | "parent_submit_leave"
  | "parent_message_school"
  | "staff_manage_parents"
  | "staff_review_parent_leave"
  | "staff_respond_parent_messages"
  | "view_parent_analytics"
  | "view_library_dashboard"
  | "manage_library_catalogue"
  | "manage_library_copies"
  | "manage_library_memberships"
  | "issue_library_books"
  | "return_library_books"
  | "manage_library_reservations"
  | "manage_library_fines"
  | "approve_library_fine_waivers"
  | "manage_library_policies"
  | "view_library_reports"
  | "export_library_reports"
  | "manage_academic_years"
  | "promote_students"
  | "manage_timetable_substitutions"
  | "manage_student_development"
  | "view_student_behavior"
  | "manage_student_behavior"
  | "manage_counselling"
  | "view_student_360";

export interface RolePermissionEntry {
  id: string;
  role: AppRole;
  label: string;
  description: string;
  permissions: Record<PermissionKey, boolean>;
  updated_at: string;
}

export type NoticeType = "normal" | "template" | "sms";
export type NoticeStatus = "published" | "draft" | "withdrawn";

export interface NoticeEditLog {
  edited_at: string;
  edited_by: string;
  note: string;
}

export interface NoticeTemplate {
  id: string;
  name: string;
  notice_type: NoticeType;
  summary: string;
  details_html: string;
  created_by: string;
  created_at: string;
}

export type CalendarEventType =
  | "Holiday"
  | "National Holiday"
  | "Festival"
  | "Exam"
  | "PTM"
  | "Event"
  | "Competition"
  | "Activity"
  | "Assembly";

export interface CalendarEvent {
  id: string;
  branch_id: string | null;
  academic_year: string;
  title: string;
  start_date: string;
  end_date: string;
  start_time?: string | null;
  end_time?: string | null;
  event_type: CalendarEventType;
  audience: string;
  class_ids?: string[];
  organizer: string;
  organizer_user_id?: string | null;
  location?: string;
  description?: string;
  instructions?: string;
  status?: "published" | "draft";
  is_ptm?: boolean;
  created_at: string;
}

export type EnquiryStatus =
  | "New"
  | "Scheduled Visit"
  | "Interaction Done"
  | "Offered"
  | "Enrolled"
  | "Closed"
  | "Enquiry Received"
  | "Contacted"
  | "Follow-up Scheduled"
  | "Visit Scheduled"
  | "Application Started"
  | "Application Submitted"
  | "Under Review"
  | "Selected"
  | "Admission Confirmed"
  | "Not Interested"
  | "Waitlisted"
  | "Rejected"
  | "Withdrawn"
  | (string & {});

export type EnquirySource =
  | "Walk-in"
  | "Website"
  | "Referral"
  | "Phone"
  | "Telephone"
  | "Existing Parent"
  | "School Event"
  | "Other";

export interface AdmissionEnquiry {
  id: string;
  branch_id: string;
  academic_year: string;
  enquiry_no: string;
  student_name: string;
  applying_grade: string;
  parent_name: string;
  parent_phone: string;
  parent_email: string;
  source: EnquirySource;
  enquiry_date: string;
  status: EnquiryStatus;
  assigned_to: string;
  assigned_counsellor_id?: string | null;
  next_followup_date?: string | null;
  archived?: boolean;
  closed_reason?: string | null;
  converted_student_id?: string | null;
  converted_at?: string | null;
  previous_school?: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface EnquiryFollowUp {
  id: string;
  enquiry_id: string;
  branch_id: string;
  followup_date: string;
  followup_time?: string | null;
  next_followup_date: string | null;
  mode: "Call" | "Campus Visit" | "Email" | "Message";
  summary: string;
  outcome?: string | null;
  status_after: EnquiryStatus;
  status?: "pending" | "completed";
  completed_at?: string | null;
  assigned_to?: string | null;
  recorded_by: string;
  created_at: string;
}

export interface AdmissionStageConfig {
  id: string;
  key: string;
  label: string;
  order: number;
  is_terminal: boolean;
  is_converted: boolean;
  color_tone: "slate" | "blue" | "amber" | "violet" | "emerald" | "rose";
  active: boolean;
  school_policy_note?: string;
  allowed_transitions?: string[];
  requires_assessment?: boolean;
  requires_interview?: boolean;
}

export interface AdmissionInteraction {
  id: string;
  enquiry_id: string;
  branch_id: string;
  interaction_type:
    "note" | "call" | "visit" | "email" | "stage_change" | "assignment" | "conversion" | "archive";
  summary: string;
  from_status?: string | null;
  to_status?: string | null;
  actor_user_id: string | null;
  actor_name: string;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  tenant_id?: string | null;
  branch_id: string | null;
  module?: string;
  entity_type:
    | "enquiry"
    | "followup"
    | "admission_stage"
    | "student"
    | "calendar_event"
    | "fee_structure"
    | "fee_transaction"
    | "finance_config"
    | "fee_plan"
    | "student_fee_account"
    | "fee_ledger"
    | "fee_concession"
    | "fee_refund"
    | "fee_receipt"
    | "fee_followup"
    | "transport_fee_rule"
    | "gallery_album"
    | "cce_config"
    | "timetable"
    | "hr_employee"
    | "hr_onboarding"
    | "hr_exit_case"
    | "recruitment_opening"
    | "recruitment_candidate"
    | "recruitment_conversion"
    | "staff_appraisal"
    | "hr_training_program"
    | "hr_employee_document"
    | "staff_attendance"
    | "staff_attendance_import"
    | "staff_attendance_correction"
    | "hr_leave_request"
    | "hr_compensation"
    | "hr_payroll_run"
    | "hr_config"
    | "auth"
    | "backup"
    | "tenant"
    | "permissions"
    | "document"
    | "transport_vehicle"
    | "transport_maintenance"
    | "transport_route"
    | "transport_crew"
    | "transport_allocation"
    | "transport_trip"
    | "transport_incident"
    | "transport_config"
    | "admission_application"
    | "admission_document"
    | "admission_assessment"
    | "admission_offer"
    | "admission_capacity"
    | "admission_fee_config"
    | "admission_config"
    | "admission_communication"
    | "examination"
    | "exam_timetable"
    | "exam_marks"
    | "marks_amendment"
    | "grading_config"
    | "report_card_template"
    | "report_card"
    | "school_document"
    | "parent_guardian"
    | "parent_child_link"
    | "parent_leave_request"
    | "parent_message_thread"
    | "academic_year"
    | "academic_year_rollover"
    | "student_lifecycle"
    | "timetable_substitution"
    | "student_development"
    | "student_behavior"
    | "student_counselling"
    | "school_policy";
  entity_id: string;
  action: string;
  summary: string;
  previous_summary?: string | null;
  next_summary?: string | null;
  reason?: string | null;
  approver_user_id?: string | null;
  approver_name?: string | null;
  actor_user_id: string | null;
  actor_role?: string | null;
  actor_name: string;
  prev_hash?: string | null;
  entry_hash?: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export type NotificationCategory =
  | "notice"
  | "timetable"
  | "event"
  | "homework"
  | "fee"
  | "enquiry"
  | "task"
  | "assessment"
  | "admin"
  | "transport"
  | "admissions"
  | "report_card"
  | "document"
  | "leave"
  | "message"
  | "attendance";

export interface PortalNotification {
  id: string;
  branch_id: string | null;
  user_id: string | null;
  target_roles: AppRole[];
  category: NotificationCategory;
  title: string;
  message: string;
  link_to?: string;
  entity_id?: string | null;
  read_by: string[];
  created_at: string;
}

export interface NotificationPreference {
  user_id: string;
  muted_categories: NotificationCategory[];
  in_app_enabled: boolean;
  updated_at: string;
}

export interface ClassworkEntry {
  id: string;
  branch_id: string;
  academic_year: string;
  class_id: string;
  subject: string;
  date: string;
  topic: string;
  description: string;
  instructions: string;
  attachments: StoredAttachmentMeta[];
  status?: "draft" | "published";
  teacher_id: string | null;
  teacher_name: string;
  created_at: string;
  updated_at: string;
}

export interface DiaryEntry {
  id: string;
  branch_id: string;
  academic_year: string;
  class_id: string;
  student_id: string | null; // null = entire class section
  subject?: string | null;
  date: string;
  entry_type: "Daily Note" | "Homework" | "Reminder" | "Teacher Comment";
  title: string;
  notes: string;
  homework_summary: string;
  reminder: string;
  teacher_comment: string;
  attachments?: StoredAttachmentMeta[];
  status?: "draft" | "published";
  teacher_id: string | null;
  teacher_name: string;
  created_at: string;
}

export interface MagicalMoment {
  id: string;
  branch_id: string;
  academic_year: string;
  class_id: string;
  student_id: string;
  date: string;
  title: string;
  category: "Academic" | "Sports" | "Arts & Culture" | "Leadership" | "Kindness" | "STEM";
  description: string;
  media: StoredAttachmentMeta[];
  privacy_scope: "teachers_and_parents" | "class_only" | "staff_only";
  status?: "draft" | "pending_approval" | "published";
  calendar_event_id?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  teacher_id: string | null;
  teacher_name: string;
  created_at: string;
}

export interface GalleryAlbum {
  id: string;
  branch_id: string;
  academic_year: string;
  title: string;
  description: string;
  event_date: string;
  category: "Events" | "Sports" | "Academics" | "Arts & Culture" | "Celebrations" | "Campus Life";
  class_ids: string[];
  privacy_scope: "school_wide" | "class_only" | "staff_only";
  status: "draft" | "pending_approval" | "published";
  calendar_event_id?: string | null;
  cover_media: StoredAttachmentMeta | null;
  media: StoredAttachmentMeta[];
  created_by: string | null;
  created_by_name: string;
  approved_by?: string | null;
  approved_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type AssessmentType = "Unit Test" | "Quiz" | "Lab Practical" | "Project" | "Term Exam";

export interface Assessment {
  id: string;
  branch_id: string;
  academic_year: string;
  class_id: string;
  subject: string;
  title: string;
  assessment_type: AssessmentType;
  date: string;
  max_marks: number;
  passing_marks: number;
  teacher_id: string | null;
  teacher_name: string;
  status: "draft" | "open" | "completed";
  created_at: string;
}

export interface AssessmentResult {
  id: string;
  assessment_id: string;
  student_id: string;
  marks_obtained: number | null;
  submission_status: "graded" | "submitted" | "pending" | "absent";
  remarks: string;
  updated_by: string;
  updated_at: string;
}

export interface CceGradeBand {
  min_pct: number;
  letter: string;
  points: number;
  descriptor: string;
}

export interface CceConfigRule {
  id: string;
  branch_id: string;
  academic_year: string;
  name: string;
  fa_max: number;
  sa_max: number;
  sa_weight_pct: number;
  co_scholastic_areas: string[];
  grade_bands: CceGradeBand[];
  competencies?: string[];
  school_approved?: boolean;
  approval_note?: string;
  updated_by: string;
  updated_at: string;
}

export interface FeeStructureEditEntry {
  edited_at: string;
  edited_by: string;
  summary: string;
}

export interface FeeStructureItem {
  id: string;
  branch_id: string;
  academic_year: string;
  grade_band: string;
  head_name: string;
  category?: "Tuition" | "Transport" | "Activity" | "Exam" | "Books & Uniform" | "Other";
  frequency: "Term" | "Annual" | "Monthly";
  installment_rule?: string;
  applicable_group?: string;
  amount_inr: number;
  due_date: string;
  effective_from?: string | null;
  effective_to?: string | null;
  active: boolean;
  school_approved?: boolean;
  approval_note?: string;
  edit_history?: FeeStructureEditEntry[];
  updated_at: string;
}

export type FeePaymentMode =
  "Cash" | "Bank Transfer" | "UPI" | "Card" | "NetBanking" | "Cheque" | "Online Gateway";

export type FinanceReconciliationStatus = "unreconciled" | "matched" | "discrepancy" | "flagged";

export interface FeeTransaction {
  id: string;
  branch_id: string;
  academic_year: string;
  student_id: string;
  receipt_no: string;
  head_name: string;
  amount_billed?: number;
  amount_inr: number;
  mode: FeePaymentMode;
  reference_no?: string | null;
  status: "paid" | "pending" | "partial" | "reversed";
  verification_status?: "pending_verification" | "verified" | "rejected" | "reversed";
  verified_by?: string | null;
  verified_at?: string | null;
  paid_on: string | null;
  recorded_by: string;
  recorded_by_user_id?: string | null;
  obligation_id?: string | null;
  installment_id?: string | null;
  category_id?: string | null;
  category_name?: string | null;
  receipt_id?: string | null;
  reconciliation_status?: FinanceReconciliationStatus;
  reconciliation_note?: string | null;
  reconciled_by?: string | null;
  reconciled_at?: string | null;
  reversed_by?: string | null;
  reversed_at?: string | null;
  reversal_reason?: string | null;
  notes?: string | null;
  created_at?: string;
}

export interface FinanceCategoryConfig {
  id: string;
  name: string;
  code: string;
  description: string;
  refundable: boolean;
  recurring: boolean;
  active: boolean;
  archived?: boolean;
}

export interface FinancePaymentMethodConfig {
  id: string;
  code: FeePaymentMode;
  label: string;
  active: boolean;
  requires_verification: boolean;
  requires_reference: boolean;
  instructions?: string;
}

export interface FinanceConcessionCategoryConfig {
  id: string;
  code: string;
  label: string;
  value_type: "fixed" | "percentage";
  default_value?: number | null;
  requires_approval: boolean;
  active: boolean;
}

export interface FinanceInstallmentPresetConfig {
  id: string;
  label: string;
  count: number;
  description: string;
  active: boolean;
}

export interface FinanceReminderTemplateConfig {
  id: string;
  name: string;
  channel: "SMS" | "Email" | "Push / In-App";
  subject: string;
  body_template: string;
  active: boolean;
}

export interface FinanceConfig {
  id: string;
  organisation_id: string;
  receipt_prefix: string;
  receipt_separator: string;
  next_receipt_seq: number;
  academic_years: string[];
  student_categories: string[];
  categories: FinanceCategoryConfig[];
  payment_methods: FinancePaymentMethodConfig[];
  concession_categories: FinanceConcessionCategoryConfig[];
  installment_presets: FinanceInstallmentPresetConfig[];
  reminder_templates: FinanceReminderTemplateConfig[];
  approval_required_for_concessions: boolean;
  approval_required_for_refunds: boolean;
  allow_partial_payments_default: boolean;
  policy_disclaimer: string;
  updated_at: string;
  updated_by: string;
}

export interface FeePlanInstallmentTemplate {
  id: string;
  label: string;
  due_date: string;
  amount_inr: number;
  sequence: number;
}

export interface FeePlan {
  id: string;
  branch_id: string;
  academic_year: string;
  name: string;
  fee_category_id: string;
  category_name: string;
  class_ids: string[];
  section_labels: string[];
  grade_band: string;
  student_category: string;
  applicable_group: string;
  applicable_student_ids: string[];
  amount_inr: number;
  frequency: "One-time" | "Monthly" | "Quarterly" | "Term" | "Annual";
  schedule_type: "full_year" | "installments";
  installments: FeePlanInstallmentTemplate[];
  compulsory: boolean;
  installments_permitted: boolean;
  partial_payment_permitted: boolean;
  refundable: boolean;
  recurring: boolean;
  effective_from: string | null;
  effective_to: string | null;
  school_approved: boolean;
  approval_note: string;
  active: boolean;
  archived?: boolean;
  edit_history: FeeStructureEditEntry[];
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface StudentFeeObligationInstallment {
  id: string;
  label: string;
  due_date: string;
  amount_inr: number;
  paid_inr: number;
  concession_inr: number;
  adjusted_inr: number;
  status: "unpaid" | "partial" | "paid" | "waived";
}

export interface StudentFeeObligation {
  id: string;
  branch_id: string;
  academic_year: string;
  student_id: string;
  fee_plan_id: string | null;
  source_type: "fee_plan" | "transport" | "manual";
  fee_category_id: string;
  category_name: string;
  title: string;
  total_amount_inr: number;
  compulsory: boolean;
  installments_permitted: boolean;
  partial_payment_permitted: boolean;
  refundable: boolean;
  installments: StudentFeeObligationInstallment[];
  status: "active" | "cancelled";
  assigned_by: string;
  assigned_at: string;
  updated_at: string;
}

export type FinanceLedgerEntryType =
  | "fee_assignment"
  | "payment_received"
  | "partial_payment"
  | "concession"
  | "refund"
  | "adjustment"
  | "reversal"
  | "payment_rejection";

export interface FeeLedgerEntry {
  id: string;
  tx_code: string;
  branch_id: string;
  academic_year: string;
  student_id: string;
  obligation_id: string | null;
  installment_id: string | null;
  transaction_id: string | null;
  receipt_id: string | null;
  receipt_no: string | null;
  fee_category_id: string | null;
  category_name: string;
  entry_type: FinanceLedgerEntryType;
  direction: "debit" | "credit";
  amount_inr: number;
  method: FeePaymentMode | null;
  reference_no: string | null;
  verification_status:
    "not_applicable" | "pending_verification" | "verified" | "rejected" | "reversed";
  reconciliation_status: FinanceReconciliationStatus;
  reconciliation_note: string | null;
  related_entry_id: string | null;
  reason: string;
  notes: string | null;
  recorded_by: string;
  recorded_by_user_id: string | null;
  verified_by: string | null;
  verified_at: string | null;
  occurred_at: string;
  created_at: string;
}

export interface FeeConcessionRecord {
  id: string;
  branch_id: string;
  academic_year: string;
  student_id: string;
  category_id: string;
  category_label: string;
  value_type: "fixed" | "percentage";
  raw_value: number;
  computed_amount_inr: number;
  fee_category_id: string | null;
  fee_category_name: string;
  obligation_id: string | null;
  reason: string;
  effective_date: string;
  supporting_doc: StoredAttachmentMeta | null;
  status: "pending" | "approved" | "rejected" | "revoked";
  requested_by: string;
  requested_by_user_id: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  ledger_entry_id: string | null;
  audit_history: Array<{ at: string; actor: string; action: string; note: string }>;
  created_at: string;
  updated_at: string;
}

export interface FeeRefundAdjustmentRecord {
  id: string;
  branch_id: string;
  academic_year: string;
  student_id: string;
  record_type: "refund" | "reversal" | "duplicate_correction" | "fee_adjustment";
  related_transaction_id: string | null;
  related_receipt_no: string | null;
  obligation_id: string | null;
  fee_category_name: string;
  amount_inr: number;
  adjustment_direction?: "increase" | "decrease";
  payment_mode: FeePaymentMode | null;
  reference_no: string | null;
  reason: string;
  status: "pending" | "approved" | "rejected";
  requested_by: string;
  requested_by_user_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  review_note: string | null;
  ledger_entry_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface FeeReceiptRecord {
  id: string;
  receipt_no: string;
  transaction_id: string;
  ledger_entry_id: string | null;
  branch_id: string;
  branch_name: string;
  academic_year: string;
  student_id: string;
  student_name: string;
  admission_no: string;
  class_label: string;
  payment_mode: FeePaymentMode;
  reference_no: string | null;
  payment_date: string;
  amount_inr: number;
  verification_status: "pending_verification" | "verified" | "rejected" | "reversed";
  balance_before_inr: number | null;
  balance_after_inr: number | null;
  line_items: Array<{
    title: string;
    category_name: string;
    amount_inr: number;
    installment_label?: string | null;
  }>;
  status: "issued" | "voided";
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  issued_by: string;
  issued_at: string;
  print_count: number;
  last_printed_at: string | null;
}

export interface FeeFollowupLog {
  id: string;
  branch_id: string;
  academic_year: string;
  student_id: string;
  channel: "SMS" | "Email" | "Push / In-App" | "Phone Call" | "In-Person";
  template_id: string | null;
  template_name: string | null;
  message_content: string;
  outstanding_at_log_inr: number;
  communication_status:
    "template_prepared" | "logged" | "promised_to_pay" | "escalated" | "resolved";
  promised_date: string | null;
  next_followup_date: string | null;
  notes: string;
  recorded_by: string;
  recorded_by_user_id: string | null;
  created_at: string;
}

export interface TransportFeeRule {
  id: string;
  branch_id: string;
  academic_year: string;
  route_name: string;
  transport_mode: "Pickup" | "Drop" | "Both" | "All Modes";
  amount_inr: number;
  frequency: "Monthly" | "Term" | "Annual";
  installments_count: number;
  due_date: string;
  school_approved: boolean;
  approval_note: string;
  active: boolean;
  updated_by: string;
  updated_at: string;
}

export interface StoredAttachmentMeta {
  id?: string;
  name: string;
  url: string;
  type?: string;
  size?: number;
  mimeType?: string;
  extension?: string;
  storageBackend?: "indexeddb" | "external";
  storageKey?: string;
  uploadedAt?: string;
}

export interface HomeworkAttachment {
  id: string;
  name: string;
  url: string;
  type?: string;
  mimeType: string;
  extension: string;
  size: number;
  storageBackend: "indexeddb" | "external";
  storageKey: string;
  uploadedAt: string;
}

/* ---------------- Cafeteria Meal Booklet Entities ---------------- */

export type CafeteriaMealType = "breakfast" | "lunch";
export type CafeteriaPurchaseStatus =
  | "Submitted — Awaiting Verification"
  | "Payment Verified"
  | "Payment Verified — Awaiting Delivery"
  | "Out for Delivery"
  | "Delivered to Student"
  | "Ready for Collection"
  | "Partially Issued"
  | "Issued"
  | "Payment Rejected"
  | "Cancelled";
export type CafeteriaPaymentStatus = "awaiting_verification" | "verified" | "rejected";
export type CafeteriaIssuanceStatus = "not_issued" | "partially_issued" | "issued";
export type CafeteriaDeliveryPreference = "deliver_to_student" | "collect_from_accounts";
export type CafeteriaRecipientType = "self" | "sibling";

export interface CafeteriaBookletProduct {
  id: "booklet-breakfast" | "booklet-lunch";
  meal_type: CafeteriaMealType;
  name: string;
  single_coupon_price_inr: number;
  coupons_per_booklet: number;
  booklet_price_inr: number;
  preview_image_url: string;
  active: boolean;
}

export interface CafeteriaBookletLineItem {
  product_id: "booklet-breakfast" | "booklet-lunch";
  meal_type: CafeteriaMealType;
  product_name: string;
  unit_price_inr: number;
  coupons_per_booklet: number;
  quantity_ordered: number;
  subtotal_inr: number;
  quantity_issued: number;
  quantity_remaining: number;
}

export interface CafeteriaPaymentScreenshotMeta {
  storage_key: string;
  file_name: string;
  mime_type: string;
  original_size_bytes: number;
  stored_size_bytes: number;
  uploaded_at: string;
}

export interface CafeteriaActivityLog {
  id: string;
  timestamp: string;
  actor_user_id: string | null;
  actor_name: string;
  action: string;
  detail: string;
  previous_status?: string;
  new_status?: string;
  quantity_summary?: string;
  fulfilment_detail?: string;
  is_internal?: boolean;
}

export interface CafeteriaBookletIssuanceRecord {
  id: string;
  purchase_id: string;
  request_code: string;
  branch_id: string;
  meal_type: CafeteriaMealType;
  quantity_issued: number;
  recipient_name: string;
  recipient_class_label: string;
  delivery_preference: CafeteriaDeliveryPreference;
  issued_by_user_id: string;
  issued_by_name: string;
  issued_at: string;
  notes?: string;
}

export interface CafeteriaBookletPurchaseRequest {
  id: string;
  request_code: string;
  organisation_id: string;
  branch_id: string;
  academic_year: string;
  account_user_id: string;
  account_holder_name: string;
  account_holder_email: string;
  account_student_id: string | null;
  recipient_type: CafeteriaRecipientType;
  recipient_student_id: string | null;
  recipient_name: string;
  recipient_class_id: string | null;
  recipient_grade: string;
  recipient_section: string;
  recipient_photo_url: string | null;
  sibling_details: {
    full_name: string;
    class_id: string | null;
    grade: string;
    section: string;
  } | null;
  items: CafeteriaBookletLineItem[];
  breakfast_qty: number;
  breakfast_amount_inr: number;
  lunch_qty: number;
  lunch_amount_inr: number;
  total_booklets: number;
  total_amount_inr: number;
  delivery_preference: CafeteriaDeliveryPreference;
  payment_method: "UPI QR";
  upi_reference: string;
  payment_reported_at: string | null;
  screenshot: CafeteriaPaymentScreenshotMeta | null;
  created_at: string;
  screenshot_uploaded_at: string | null;
  submitted_at: string;
  verified_at: string | null;
  updated_at: string;
  overall_status: CafeteriaPurchaseStatus;
  payment_status: CafeteriaPaymentStatus;
  payment_reviewed_by_user_id: string | null;
  payment_reviewed_by_name: string | null;
  payment_rejection_reason: string | null;
  issuance_status: CafeteriaIssuanceStatus;
  breakfast_issued_qty: number;
  lunch_issued_qty: number;
  delivery_dispatched_at?: string | null;
  delivery_dispatched_by_user_id?: string | null;
  delivery_dispatched_by_name?: string | null;
  delivery_confirmed_at?: string | null;
  delivery_confirmed_by_user_id?: string | null;
  delivery_confirmed_by_name?: string | null;
  activity_history: CafeteriaActivityLog[];
}

/* ---------------- HR Portal & Enterprise HRMS Entities ---------------- */

export type EmploymentType = "Full-Time" | "Part-Time" | "Contract" | "Probation";
export type EmployeeCategory =
  | "Teaching"
  | "Non-Teaching"
  | "Admin"
  | "HR"
  | "Finance"
  | "Security"
  | "Transport"
  | "Maintenance"
  | "Management"
  | string;

export type EmployeeStatus =
  | "active"
  | "probation"
  | "on_leave"
  | "suspended"
  | "resigned"
  | "terminated"
  | "transferred"
  | "retired"
  | "notice_period"
  | "inactive";

export interface EmployeeEmergencyContact {
  name: string;
  relation: string;
  phone: string;
}

export interface EmployeePriorEmployment {
  institution: string;
  role: string;
  from_year: string;
  to_year: string;
}

export interface EmployeeTransportMeta {
  transport_role?: "Driver" | "Bus Attendant" | "Transport Supervisor" | "Transport Coordinator";
  licence_number?: string | null;
  licence_class?: string | null;
  licence_expiry?: string | null;
  verification_status?: "pending" | "verified" | "expired" | "flagged";
  medical_clearance_expiry?: string | null;
  safety_training_expiry?: string | null;
  assigned_vehicle_no?: string | null;
  assigned_route_code?: string | null;
}

export interface HrEmployee {
  id: string;
  organisation_id: string;
  branch_id: string;
  department_id: string;
  designation_id: string;
  user_id: string | null;
  staff_member_id?: string | null;
  employee_no: string;
  full_name: string;
  email: string;
  phone: string;
  gender?: string | null;
  category?: EmployeeCategory;
  employment_type: EmploymentType;
  status: EmployeeStatus;
  joining_date: string;
  probation_end_date?: string | null;
  contract_end_date?: string | null;
  confirmation_date?: string | null;
  last_working_day?: string | null;
  reporting_manager: string;
  reporting_manager_id?: string | null;
  qualification: string;
  certifications?: string[];
  subject_specialization: string | null;
  dob?: string | null;
  photo_url?: string | null;
  address?: string | null;
  emergency_contact?: EmployeeEmergencyContact | null;
  prior_employment?: EmployeePriorEmployment[];
  bank_account_masked?: string | null;
  bank_ifsc?: string | null;
  tax_id_masked?: string | null;
  access_active?: boolean;
  transport_meta?: EmployeeTransportMeta | null;
  monthly_ctc_inr: number;
  leave_balance_days: number;
  attendance_pct: number;
  last_appraisal_rating: number | null; // 1-5 scale
  created_at: string;
  updated_at: string;
}

export interface HrEmployeeHistoryEntry {
  id: string;
  employee_id: string;
  branch_id: string;
  event_type:
    | "hired"
    | "onboarding"
    | "confirmed"
    | "role_change"
    | "department_change"
    | "branch_transfer"
    | "status_change"
    | "salary_revision"
    | "exit_initiated"
    | "separated"
    | "access_deactivated"
    | "profile_update";
  effective_date: string;
  title: string;
  details: string;
  previous_value?: string | null;
  new_value?: string | null;
  actor_user_id: string | null;
  actor_name: string;
  created_at: string;
}

export interface HrOnboardingTask {
  id: string;
  title: string;
  category: "Documentation" | "Verification" | "IT & Access" | "Induction" | "Department";
  assigned_to: string;
  completed: boolean;
  completed_at: string | null;
  completed_by: string | null;
  notes?: string | null;
}

export interface HrOnboardingChecklist {
  id: string;
  employee_id: string;
  branch_id: string;
  candidate_id?: string | null;
  status: "not_started" | "in_progress" | "completed";
  tasks: HrOnboardingTask[];
  created_at: string;
  updated_at: string;
}

export interface HrExitHandoverItem {
  id: string;
  label: string;
  department: string;
  completed: boolean;
  verified_by: string | null;
  verified_at: string | null;
  remarks?: string | null;
}

export interface HrExitCase {
  id: string;
  employee_id: string;
  branch_id: string;
  exit_type: "Resignation" | "Termination" | "Retirement" | "Contract End" | "Transfer Out";
  reason: string;
  submitted_on: string;
  notice_period_days: number;
  proposed_last_working_day: string;
  approved_last_working_day: string | null;
  status: "submitted" | "approved" | "clearance_in_progress" | "completed" | "cancelled";
  exit_interview_notes: string | null;
  exit_interview_completed: boolean;
  handover_items: HrExitHandoverItem[];
  access_deactivated: boolean;
  access_deactivated_at: string | null;
  access_deactivated_by: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export type StaffAttendanceStatus =
  | "Present"
  | "Absent"
  | "Half Day"
  | "Late"
  | "On Leave"
  | "Weekly Off"
  | "Holiday"
  | "Work From Home"
  | "Official Duty";

export interface StaffAttendanceLog {
  id: string;
  employee_id: string;
  staff_member_id?: string | null;
  branch_id: string;
  date: string; // YYYY-MM-DD
  status: StaffAttendanceStatus;
  check_in: string | null; // HH:mm
  check_out: string | null; // HH:mm
  working_hours: number | null;
  is_late: boolean;
  is_early_departure: boolean;
  source: "manual" | "self_checkin" | "csv_import" | "device_adapter" | "leave_sync";
  device_ref?: string | null;
  remarks?: string | null;
  marked_by: string;
  marked_at: string;
  updated_at: string;
}

export interface StaffAttendanceCorrectionRequest {
  id: string;
  employee_id: string;
  branch_id: string;
  date: string;
  requested_status: StaffAttendanceStatus;
  requested_check_in: string | null;
  requested_check_out: string | null;
  reason: string;
  status: "pending" | "approved" | "declined";
  reviewed_by: string | null;
  reviewed_at: string | null;
  reviewer_note: string | null;
  created_at: string;
}

export type LeaveStatus = "pending" | "approved" | "declined" | "withdrawn";
export type LeaveType =
  | "Casual Leave"
  | "Earned Leave"
  | "Medical Leave"
  | "Academic Duty"
  | "Maternity/Paternity"
  | "Loss of Pay"
  | string;

export interface HrLeaveApprovalStep {
  step: "manager" | "hr";
  decision: "pending" | "approved" | "declined" | "skipped";
  actor_user_id: string | null;
  actor_name: string | null;
  note: string | null;
  decided_at: string | null;
}

export interface HrLeaveRequest {
  id: string;
  employee_id: string;
  branch_id: string;
  leave_type: LeaveType;
  category_code?: string;
  from_date: string;
  to_date: string;
  is_half_day?: boolean;
  half_day_session?: "First Half" | "Second Half" | null;
  days: number;
  lwp_days?: number;
  reason: string;
  attachment?: StoredAttachmentMeta | null;
  status: LeaveStatus;
  manager_status?: "pending" | "approved" | "declined" | "skipped";
  hr_status?: "pending" | "approved" | "declined";
  approval_history?: HrLeaveApprovalStep[];
  reviewer_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at?: string;
}

export interface HrLeaveBalance {
  id: string;
  employee_id: string;
  branch_id: string;
  academic_year: string;
  leave_code: string;
  leave_name: string;
  allocated_days: number;
  carried_forward_days: number;
  accrued_days: number;
  used_days: number;
  pending_days: number;
  lwp_days: number;
  updated_at: string;
}

export type OpeningStatus = "open" | "interviewing" | "offer_released" | "closed";

export interface RecruitmentOpening {
  id: string;
  branch_id: string;
  department_id: string;
  designation_title: string;
  category?: EmployeeCategory;
  employment_type?: EmploymentType;
  positions: number;
  required_qualification?: string;
  min_experience_years?: number;
  description?: string;
  priority: "high" | "normal";
  status: OpeningStatus;
  published?: boolean;
  hiring_manager: string;
  target_date: string;
  created_at: string;
  updated_at?: string;
}

export type CandidateStage =
  | "Applied"
  | "Screening"
  | "Shortlisted"
  | "Interview Scheduled"
  | "Interview Completed"
  | "Selected"
  | "Offer Sent"
  | "Offer Accepted"
  | "Joined"
  | "Rejected"
  | "Withdrawn"
  // Legacy stage names retained for backwards compatibility
  | "Demo Class"
  | "Final Interview"
  | "Onboarded"
  | "Declined";

export interface RecruitmentInterviewLog {
  id: string;
  round_name: string;
  scheduled_at: string;
  mode: "In-Person" | "Demo Lesson" | "Video" | "Phone";
  interviewer: string;
  status: "scheduled" | "completed" | "cancelled";
  rating?: number | null;
  recommendation?: "Strong Hire" | "Proceed" | "Hold" | "Reject" | null;
  feedback?: string;
}

export interface RecruitmentStageLog {
  at: string;
  from_stage: CandidateStage | null;
  to_stage: CandidateStage;
  actor_name: string;
  note?: string;
}

export interface RecruitmentCandidate {
  id: string;
  opening_id: string;
  branch_id: string;
  full_name: string;
  email: string;
  phone: string;
  qualification?: string;
  experience_years: number;
  source?: string;
  recruiter_name?: string;
  stage: CandidateStage;
  resume_doc?: StoredAttachmentMeta | null;
  interviews?: RecruitmentInterviewLog[];
  stage_history?: RecruitmentStageLog[];
  converted_employee_id?: string | null;
  converted_at?: string | null;
  onboarding_docs_verified: boolean;
  onboarding_bg_check: boolean;
  onboarding_system_ready: boolean;
  notes: string;
  updated_at: string;
}

export interface StaffAppraisalObjective {
  id: string;
  title: string;
  weight_pct: number;
  target: string;
  self_score?: number | null;
  manager_score?: number | null;
}

export interface StaffAppraisal {
  id: string;
  employee_id: string;
  branch_id: string;
  cycle: string;
  reviewer_name: string;
  rating: number; // 1 to 5
  pedagogy_score: number; // 0-100
  punctuality_score: number; // 0-100
  collaboration_score: number; // 0-100
  self_rating?: number | null;
  self_summary?: string | null;
  self_submitted_at?: string | null;
  manager_rating?: number | null;
  manager_comments?: string | null;
  manager_reviewed_at?: string | null;
  hr_review_notes?: string | null;
  hr_reviewed_by?: string | null;
  hr_reviewed_at?: string | null;
  objectives?: StaffAppraisalObjective[];
  development_plan?: string | null;
  recommendation:
    "Exceeds Expectations" | "Meets Expectations" | "Needs Coaching" | "Promotion Ready";
  summary: string;
  status: "self_pending" | "manager_review" | "hr_review" | "completed" | "in_review" | "scheduled";
  updated_at: string;
}

export interface HrSalaryComponentConfig {
  id: string;
  code: string;
  name: string;
  kind: "earning" | "deduction" | "employer_contribution";
  calculation_type: "fixed" | "percentage_of_basic" | "percentage_of_gross" | "attendance_prorated";
  default_value: number;
  taxable?: boolean;
  optional_statutory?: boolean;
  school_approved: boolean;
  is_sample: boolean;
  active: boolean;
  description?: string;
}

export interface HrSalaryComponentAssignment {
  component_id: string;
  code: string;
  name: string;
  kind: "earning" | "deduction" | "employer_contribution";
  amount_inr: number;
}

export interface HrSalaryRevisionEntry {
  id: string;
  effective_from: string;
  previous_gross_inr: number;
  new_gross_inr: number;
  previous_net_inr: number;
  new_net_inr: number;
  reason: string;
  changed_by: string;
  changed_at: string;
}

export interface HrCompensationProfile {
  id: string;
  employee_id: string;
  branch_id: string;
  effective_from: string;
  pay_frequency: "Monthly";
  basic_inr: number;
  allowances: HrSalaryComponentAssignment[];
  deductions: HrSalaryComponentAssignment[];
  gross_monthly_inr: number;
  total_deductions_inr: number;
  net_monthly_inr: number;
  school_approved: boolean;
  is_sample: boolean;
  revision_history: HrSalaryRevisionEntry[];
  updated_by: string;
  updated_at: string;
}

export type HrPayrollRunStatus =
  "Draft" | "Calculated" | "Under Review" | "Approved" | "Finalised" | "Paid" | "Reversed";

export interface HrPayrollRun {
  id: string;
  run_code: string;
  organisation_id: string;
  branch_id: string | null; // null = All Branches consolidated run
  pay_month: string; // YYYY-MM
  period_label: string;
  run_type: "regular" | "adjustment" | "reversal";
  related_run_id?: string | null;
  status: HrPayrollRunStatus;
  employee_count: number;
  total_gross_inr: number;
  total_deductions_inr: number;
  total_net_inr: number;
  total_lwp_deduction_inr: number;
  policy_disclaimer: string;
  created_by: string;
  created_at: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  finalised_by?: string | null;
  finalised_at?: string | null;
  paid_by?: string | null;
  paid_at?: string | null;
  reversed_by?: string | null;
  reversed_at?: string | null;
  reversal_reason?: string | null;
  notes?: string | null;
  updated_at: string;
}

export interface HrPayrollLineBreakdown {
  code: string;
  name: string;
  kind: "earning" | "deduction";
  amount_inr: number;
}

export interface HrPayrollItem {
  id: string;
  run_id: string;
  pay_month: string;
  employee_id: string;
  employee_no: string;
  employee_name: string;
  branch_id: string;
  department_id: string;
  designation_id: string;
  working_days: number;
  payable_days: number;
  present_days: number;
  paid_leave_days: number;
  lwp_days: number;
  earnings: HrPayrollLineBreakdown[];
  deductions: HrPayrollLineBreakdown[];
  gross_pay_inr: number;
  lwp_deduction_inr: number;
  total_deductions_inr: number;
  net_pay_inr: number;
  payment_status: "pending" | "paid" | "reversed";
  remarks?: string | null;
  updated_at: string;
}

export interface HrTrainingProgram {
  id: string;
  branch_id: string | null;
  title: string;
  category:
    | "Pedagogy"
    | "Safety & Child Protection"
    | "CBSE/Board Mandate"
    | "Leadership"
    | "Transport Safety"
    | "Technology";
  provider: string;
  mandatory: boolean;
  target_categories: EmployeeCategory[];
  scheduled_date: string;
  due_date: string | null;
  duration_hours: number;
  status: "scheduled" | "in_progress" | "completed" | "archived";
  description: string;
  created_by: string;
  created_at: string;
}

export interface HrTrainingRecord {
  id: string;
  program_id: string;
  employee_id: string;
  branch_id: string;
  status: "enrolled" | "attended" | "completed" | "overdue";
  attended_on: string | null;
  completed_on: string | null;
  certificate_doc?: StoredAttachmentMeta | null;
  verified_by: string | null;
  notes?: string | null;
  updated_at: string;
}

export interface HrEmployeeDocument {
  id: string;
  employee_id: string;
  branch_id: string;
  category: string;
  title: string;
  document_no?: string | null;
  issued_on?: string | null;
  expiry_date?: string | null;
  file: StoredAttachmentMeta;
  verification_status: "pending" | "verified" | "rejected";
  verified_by: string | null;
  verified_at: string | null;
  rejection_reason?: string | null;
  uploaded_by: string;
  uploaded_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface HrLeaveCategoryConfig {
  id: string;
  code: string;
  name: string;
  annual_entitlement_days: number;
  carry_forward_allowed: boolean;
  max_carry_forward_days: number;
  accrual_mode: "annual_upfront" | "monthly" | "as_earned";
  paid_leave: boolean;
  requires_document_after_days: number | null;
  allow_half_day: boolean;
  active: boolean;
}

export interface HrConfig {
  id: string;
  organisation_id: string;
  employee_categories: string[];
  employee_statuses: EmployeeStatus[];
  weekly_off_days: number[]; // 0=Sun..6=Sat
  standard_working_hours_per_day: number;
  standard_work_start: string;
  late_grace_minutes: number;
  half_day_hours_threshold: number;
  leave_approval_chain: ("manager" | "hr")[];
  leave_categories: HrLeaveCategoryConfig[];
  salary_components: HrSalaryComponentConfig[];
  appraisal_cycles: string[];
  document_categories: string[];
  payroll_policy_disclaimer: string;
  school_approved: boolean;
  updated_by: string;
  updated_at: string;
}

/* ---------------- CEO / Executive & Security Entities ---------------- */

export interface BranchFinancial {
  id: string;
  branch_id: string;
  term: string;
  tuition_billed: number;
  tuition_collected: number;
  transport_collected: number;
  pending_dues: number;
  overdue_accounts: number;
  operating_expense: number;
  updated_at: string;
}

export interface ExecutiveTask {
  id: string;
  branch_id: string | null; // null = org-wide
  title: string;
  category: "Finance" | "Compliance" | "HR" | "Academics" | "Infrastructure";
  owner: string;
  due_date: string;
  priority: "critical" | "high" | "medium";
  status: "pending" | "in_progress" | "approved" | "resolved";
  notes: string;
}

export interface InstitutionalEvent {
  id: string;
  branch_id: string | null; // null = all branches
  title: string;
  date: string;
  category: "Board Review" | "Academic" | "Inspection" | "Community" | "Sports";
  lead: string;
  status: "scheduled" | "confirmed";
}

export interface OperationalAlert {
  id: string;
  branch_id: string;
  severity: "critical" | "warning" | "info";
  domain: "Attendance" | "Finance" | "Staffing" | "Safety" | "Compliance";
  title: string;
  detail: string;
  detected_at: string;
  acknowledged: boolean;
}

export interface VisitorGateLog {
  id: string;
  branch_id: string;
  visitor_name: string;
  purpose: string;
  meeting_with: string;
  phone: string;
  badge_no: string;
  check_in: string;
  check_out: string | null;
  status: "on_campus" | "checked_out";
  date: string;
}

export interface GateBusCheck {
  id: string;
  branch_id: string;
  route_code: string;
  vehicle_no: string;
  driver_name: string;
  driver_employee_id?: string | null;
  transport_trip_id?: string | null;
  students_count: number;
  morning_arrival: string;
  evening_departure: string | null;
  status: "arrived" | "departed" | "delayed";
  date: string;
}

/* ---------------- Transport Management System Entities (Schema v9) ---------------- */

export type TransportVehicleStatus =
  "active" | "under_maintenance" | "out_of_service" | "reserve" | "retired";

export type TransportDirection = "morning" | "afternoon";

export type TransportServiceMode = "Pickup" | "Drop" | "Both";

export type TransportTripStatus =
  "scheduled" | "in_progress" | "arrived" | "delayed" | "cancelled" | "breakdown" | "completed";

export type TransportGpsSource = "hardware" | "driver_phone" | "demo_simulated" | "unavailable";

export interface TransportConfig {
  id: string;
  organisation_id: string;
  branch_id: string | null; // null = org-wide defaults
  compliance_alert_days: number;
  enforce_capacity_hard_limit: boolean;
  allow_route_change_requests: boolean;
  auto_sync_student_fee_obligations: boolean;
  auto_deactivate_on_withdrawal: boolean;
  gps_provider_mode: "disabled" | "hardware_pending" | "driver_phone" | "demo_simulated";
  gps_freshness_threshold_seconds: number;
  notification_delivery_mode: "in_app_local" | "prepared_external";
  notify_on_delay: boolean;
  notify_on_cancellation: boolean;
  notify_on_breakdown: boolean;
  notify_on_route_change: boolean;
  notify_on_allocation_change: boolean;
  school_approved: boolean;
  updated_by: string;
  updated_at: string;
}

export interface TransportVehicle {
  id: string;
  vehicle_code: string;
  registration_no: string;
  vehicle_type: "School Bus" | "Mini Bus" | "Van" | "Shuttle" | "Other";
  make_model: string;
  year_of_manufacture: number | null;
  fuel_type: "Diesel" | "Petrol" | "CNG" | "Electric" | "Hybrid" | "Other";
  seating_capacity: number;
  campus_id: string;
  operational_status: TransportVehicleStatus;
  ownership_type: "Owned" | "Leased" | "Contracted";
  odometer_km: number | null;
  insurance_provider: string | null;
  insurance_policy_no: string | null;
  insurance_expiry: string | null;
  fitness_cert_no: string | null;
  fitness_expiry: string | null;
  puc_cert_no: string | null;
  puc_expiry: string | null;
  permit_no: string | null;
  permit_expiry: string | null;
  registration_doc_ref: string | null;
  registration_expiry: string | null;
  next_service_due_date: string | null;
  gps_device_id: string | null;
  gps_enabled: boolean;
  notes: string | null;
  is_demo_data?: boolean;
  created_at: string;
  updated_at: string;
}

export interface TransportMaintenanceLog {
  id: string;
  vehicle_id: string;
  branch_id: string;
  log_type: "servicing" | "repair" | "fuel" | "breakdown" | "inspection" | "tyre_battery" | "other";
  service_date: string;
  summary: string;
  vendor_name: string | null;
  odometer_km: number | null;
  fuel_litres: number | null;
  cost_inr: number;
  next_due_date: string | null;
  status: "open" | "in_progress" | "completed";
  document_ref: string | null;
  recorded_by: string;
  created_at: string;
}

export interface TransportRoute {
  id: string;
  branch_id: string;
  route_code: string;
  route_name: string;
  direction: TransportDirection | "both";
  vehicle_id: string | null;
  capacity_override: number | null;
  effective_from: string;
  effective_to: string | null;
  morning_start_time: string | null;
  morning_arrival_time: string | null;
  afternoon_departure_time: string | null;
  afternoon_end_time: string | null;
  estimated_distance_km: number | null;
  active: boolean;
  change_note: string | null;
  is_demo_data?: boolean;
  created_at: string;
  updated_at: string;
}

export interface TransportStop {
  id: string;
  route_id: string;
  branch_id: string;
  stop_name: string;
  stop_address: string | null;
  landmark: string | null;
  sequence_order: number;
  pickup_time: string | null;
  drop_time: string | null;
  latitude: number | null;
  longitude: number | null;
  active: boolean;
  updated_at: string;
}

export interface TransportCrewAssignment {
  id: string;
  branch_id: string;
  employee_id: string; // Source of truth: hr_employees.id (NO duplicate employee records)
  route_id: string;
  vehicle_id: string | null;
  role: "Driver" | "Bus Attendant" | "Transport Supervisor";
  shift: "morning" | "afternoon" | "both";
  effective_from: string;
  effective_to: string | null;
  active: boolean;
  notes: string | null;
  assigned_by: string;
  created_at: string;
  updated_at: string;
}

export interface TransportStudentAllocationHistoryEntry {
  at: string;
  by: string;
  action: "allocated" | "updated" | "route_changed" | "suspended" | "resumed" | "withdrawn";
  route_code: string | null;
  transport_mode: TransportServiceMode | null;
  note: string;
}

export interface TransportStudentAllocation {
  id: string;
  branch_id: string;
  academic_year: string;
  student_id: string; // Source of truth: students.id
  route_id: string;
  route_code: string;
  vehicle_id: string | null;
  transport_mode: TransportServiceMode;
  pickup_stop_id: string | null;
  drop_stop_id: string | null;
  status: "active" | "suspended" | "withdrawn";
  effective_from: string;
  effective_to: string | null;
  suspension_reason: string | null;
  withdrawal_reason: string | null;
  custom_fee_note: string | null;
  sibling_group_hint: string | null;
  history: TransportStudentAllocationHistoryEntry[];
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface TransportRouteChangeRequest {
  id: string;
  branch_id: string;
  student_id: string;
  current_allocation_id: string | null;
  requested_route_id: string;
  requested_pickup_stop_id: string | null;
  requested_drop_stop_id: string | null;
  requested_mode: TransportServiceMode;
  effective_date: string;
  reason: string;
  requested_by: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  review_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface TransportTrip {
  id: string;
  branch_id: string;
  date: string;
  direction: TransportDirection;
  route_id: string;
  route_code: string;
  vehicle_id: string | null;
  vehicle_no: string;
  driver_employee_id: string | null; // Source of truth: hr_employees.id
  driver_name: string;
  attendant_employee_id: string | null;
  attendant_name: string | null;
  scheduled_departure: string | null;
  actual_departure: string | null;
  scheduled_arrival: string | null;
  actual_arrival: string | null;
  delay_minutes: number;
  status: TransportTripStatus;
  cancellation_or_delay_reason: string | null;
  expected_students_count: number;
  boarded_students_count: number | null;
  linked_gate_bus_log_id: string | null;
  notes: string | null;
  recorded_by: string;
  created_at: string;
  updated_at: string;
}

export interface TransportTripAttendance {
  id: string;
  trip_id: string;
  branch_id: string;
  date: string;
  employee_id: string; // Source of truth: hr_employees.id
  role: "Driver" | "Bus Attendant" | "Transport Supervisor";
  status: "present" | "absent" | "late" | "replaced";
  check_in_time: string | null;
  check_out_time: string | null;
  replacement_employee_id: string | null;
  notes: string | null;
  recorded_by: string;
  created_at: string;
}

export interface TransportIncident {
  id: string;
  branch_id: string;
  date: string;
  incident_type:
    | "breakdown"
    | "delay"
    | "route_deviation"
    | "safety"
    | "minor_accident"
    | "crew_issue"
    | "student_conduct"
    | "security_gate"
    | "other";
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  description: string;
  vehicle_id: string | null;
  route_id: string | null;
  trip_id: string | null;
  employee_id: string | null; // Driver/attendant HR employee ID if applicable
  location: string | null;
  reported_by: string;
  reported_by_source: "transport_desk" | "security_gate" | "driver" | "school_admin";
  status: "open" | "investigating" | "resolved";
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TransportGpsSnapshot {
  id: string;
  branch_id: string;
  vehicle_id: string;
  route_id: string | null;
  trip_id: string | null;
  source: TransportGpsSource;
  provider_name: string | null;
  latitude: number | null;
  longitude: number | null;
  speed_kmph: number | null;
  heading_deg: number | null;
  current_stop_name: string | null;
  eta_minutes: number | null;
  delay_status: "on_time" | "delayed" | "unknown";
  driver_phone_fallback: string | null;
  is_simulated: boolean;
  recorded_at: string;
}

export interface SecurityIncident {
  id: string;
  branch_id: string;
  title: string;
  location: string;
  severity: "low" | "medium" | "high";
  reported_by: string;
  status: "open" | "resolved";
  created_at: string;
}

export interface StoredFile {
  name: string;
  type: string;
  size?: number;
  dataUrl: string;
}

export interface ErpDatabaseSchema {
  schemaVersion: number;
  seededAt: string;
  isDemoData: boolean;
  organisation: Organisation;
  users: LocalUser[];
  storage: Record<string, StoredFile>;
  tables: {
    campuses: Branch[];
    departments: Department[];
    designations: Designation[];
    profiles: UserProfile[];
    user_roles: UserRoleAssignment[];
    role_permissions: RolePermissionEntry[];
    classes: ClassRow[];
    staff_members: StaffMemberRow[];
    students: StudentRow[];
    teacher_assignments: Record<string, unknown>[];
    student_enrollments: Record<string, unknown>[];
    attendance_days: Record<string, unknown>[];
    attendance_records: Record<string, unknown>[];
    homework: Record<string, unknown>[];
    homework_items: Record<string, unknown>[];
    homework_targets: Record<string, unknown>[];
    homework_status: Record<string, unknown>[];
    lesson_plans: Record<string, unknown>[];
    lesson_plan_topics: Record<string, unknown>[];
    teacher_attendance: Record<string, unknown>[];
    regularization_requests: Record<string, unknown>[];
    notices: Record<string, unknown>[];
    notice_items: Record<string, unknown>[];
    notice_reads: Record<string, unknown>[];
    notice_templates: NoticeTemplate[];
    calendar_events: CalendarEvent[];
    enquiries: AdmissionEnquiry[];
    enquiry_followups: EnquiryFollowUp[];
    admission_stage_configs: AdmissionStageConfig[];
    admission_interactions: AdmissionInteraction[];
    audit_logs: AuditLogEntry[];
    notifications: PortalNotification[];
    notification_preferences: NotificationPreference[];
    classwork: ClassworkEntry[];
    diary_entries: DiaryEntry[];
    magical_moments: MagicalMoment[];
    gallery_albums: GalleryAlbum[];
    assessments: Assessment[];
    assessment_results: AssessmentResult[];
    cce_config_rules: CceConfigRule[];
    fee_structures: FeeStructureItem[];
    fee_transactions: FeeTransaction[];
    finance_configs: FinanceConfig[];
    fee_plans: FeePlan[];
    student_fee_obligations: StudentFeeObligation[];
    fee_ledger_entries: FeeLedgerEntry[];
    fee_concessions: FeeConcessionRecord[];
    fee_refunds_adjustments: FeeRefundAdjustmentRecord[];
    fee_receipts: FeeReceiptRecord[];
    fee_followups: FeeFollowupLog[];
    transport_fee_rules: TransportFeeRule[];
    cafeteria_booklet_products: CafeteriaBookletProduct[];
    cafeteria_booklet_purchases: CafeteriaBookletPurchaseRequest[];
    cafeteria_booklet_issuances: CafeteriaBookletIssuanceRecord[];
    cce_scholastic: Record<string, unknown>[];
    cce_coscholastic: Record<string, unknown>[];
    pupa_reports: Record<string, unknown>[];
    report_cards: Record<string, unknown>[];
    timetables: Record<string, unknown>[];
    hr_configs: HrConfig[];
    hr_employees: HrEmployee[];
    hr_employee_histories: HrEmployeeHistoryEntry[];
    hr_onboarding_checklists: HrOnboardingChecklist[];
    hr_exit_cases: HrExitCase[];
    hr_attendance_logs: StaffAttendanceLog[];
    hr_attendance_corrections: StaffAttendanceCorrectionRequest[];
    hr_leave_requests: HrLeaveRequest[];
    hr_leave_balances: HrLeaveBalance[];
    hr_comp_profiles: HrCompensationProfile[];
    hr_payroll_runs: HrPayrollRun[];
    hr_payroll_items: HrPayrollItem[];
    hr_training_programs: HrTrainingProgram[];
    hr_training_records: HrTrainingRecord[];
    hr_employee_documents: HrEmployeeDocument[];
    recruitment_openings: RecruitmentOpening[];
    recruitment_candidates: RecruitmentCandidate[];
    staff_appraisals: StaffAppraisal[];
    branch_financials: BranchFinancial[];
    executive_tasks: ExecutiveTask[];
    institutional_events: InstitutionalEvent[];
    operational_alerts: OperationalAlert[];
    visitor_logs: VisitorGateLog[];
    gate_bus_logs: GateBusCheck[];
    security_incidents: SecurityIncident[];
    transport_configs: TransportConfig[];
    transport_vehicles: TransportVehicle[];
    transport_maintenance_logs: TransportMaintenanceLog[];
    transport_routes: TransportRoute[];
    transport_stops: TransportStop[];
    transport_crew_assignments: TransportCrewAssignment[];
    transport_student_allocations: TransportStudentAllocation[];
    transport_route_change_requests: TransportRouteChangeRequest[];
    transport_trips: TransportTrip[];
    transport_trip_attendance: TransportTripAttendance[];
    transport_incidents: TransportIncident[];
    transport_gps_snapshots: TransportGpsSnapshot[];
    admission_configs: AdmissionConfig[];
    admission_document_requirements: AdmissionDocumentRequirement[];
    admission_applications: AdmissionApplication[];
    admission_documents: AdmissionDocumentRecord[];
    admission_assessments: AdmissionAssessmentRecord[];
    admission_seat_capacities: AdmissionSeatCapacity[];
    admission_offers: AdmissionOfferRecord[];
    admission_fee_configs: AdmissionFeeConfig[];
    admission_communications: AdmissionCommunicationLog[];
    admission_follow_up_tasks: AdmissionFollowUpTask[];
    exam_types: ExamTypeConfig[];
    examinations: ExaminationRecord[];
    exam_subjects: ExamSubjectConfig[];
    exam_schedules: ExamScheduleEntry[];
    exam_grading_configs: ExamGradingConfig[];
    exam_marks_submissions: ExamMarksSubmission[];
    exam_student_marks: ExamStudentMarkRecord[];
    report_card_templates: ReportCardTemplate[];
    report_card_records: ReportCardRecord[];
    school_documents: SchoolDocumentRecord[];
    school_document_access_logs: SchoolDocumentAccessLog[];
    parent_guardians: ParentGuardianRecord[];
    parent_child_links: ParentChildLink[];
    parent_leave_requests: ParentLeaveRequest[];
    parent_message_threads: ParentMessageThread[];
    parent_message_entries: ParentMessageEntry[];
    library_books: LibraryBookRecord[];
    library_physical_copies: LibraryPhysicalCopyRecord[];
    library_memberships: LibraryMembershipRecord[];
    library_borrowing_policies: LibraryBorrowingPolicyRecord[];
    library_issues: LibraryIssueRecord[];
    library_reservations: LibraryReservationRecord[];
    library_fines: LibraryFineRecord[];
    library_inventory_audits: LibraryInventoryAuditRecord[];
    academic_years: AcademicYearRecord[];
    student_lifecycle_events: StudentLifecycleEventRecord[];
    timetable_revisions: TimetableRevisionRecord[];
    timetable_substitutions: TimetableSubstitutionRecord[];
    student_development_records: StudentDevelopmentRecord[];
    student_behavior_records: StudentBehaviorRecord[];
    student_counselling_appointments: StudentCounsellingAppointment[];
    school_policies: SchoolPolicyRecord[];
  };
}

/* ---------------- Admissions Management System (Schema v10) ---------------- */

export type AdmissionPipelineStage =
  | "Enquiry"
  | "Application Started"
  | "Application Submitted"
  | "Documents Pending"
  | "Documents Under Verification"
  | "Assessment Scheduled"
  | "Assessment Completed"
  | "Interview"
  | "Admission Decision Pending"
  | "Offered"
  | "Accepted"
  | "Fee Payment Pending"
  | "Admission Confirmed"
  | "Enrolled"
  | "Waitlisted"
  | "Rejected"
  | "Withdrawn";

export type AdmissionDocType =
  | "birth_certificate"
  | "previous_academic_records"
  | "transfer_certificate"
  | "student_photograph"
  | "address_proof"
  | "other";

export type AdmissionDocStatus = "pending" | "verified" | "rejected" | "replaced";

export type AdmissionFeeType = "application" | "registration" | "admission" | "other";

export type AdmissionCommunicationEvent =
  | "enquiry_acknowledgement"
  | "application_submitted"
  | "missing_document"
  | "assessment_scheduled"
  | "interview_scheduled"
  | "admission_decision"
  | "offer_reminder"
  | "fee_reminder"
  | "enrolment_confirmation";

export interface AdmissionConfig {
  id: string;
  branch_id: string | null;
  school_approved: boolean;
  require_assessment_default: boolean;
  require_interview_default: boolean;
  enforce_seat_capacity: boolean;
  allow_online_application_prep: boolean;
  default_offer_validity_days: number;
  external_messaging_mode: "prepared_local" | "gateway_pending";
  offer_letter_template: string;
  online_form_enabled_fields: string[];
  policy_note: string | null;
  updated_at: string;
  updated_by: string | null;
}

export interface AdmissionDocumentRequirement {
  id: string;
  branch_id: string | null;
  academic_year: string | null;
  grade: string | null; // null = applies to all grades
  document_type: AdmissionDocType;
  label: string;
  description: string | null;
  required: boolean; // configurable — never invented as mandatory
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdmissionStatusHistoryEntry {
  from_stage: string | null;
  to_stage: string;
  changed_at: string;
  changed_by_user_id: string | null;
  changed_by_name: string;
  note: string | null;
}

export interface AdmissionApplication {
  id: string;
  application_no: string;
  source_enquiry_id: string | null;
  enquiry_source: EnquirySource;
  submission_channel: "manual" | "online_prep";
  branch_id: string;
  academic_year: string;
  applying_grade: string;
  student_name: string;
  dob: string | null;
  gender: string | null;
  parent_name: string;
  parent_relation: string | null;
  parent_phone: string;
  parent_email: string;
  secondary_guardian_name: string | null;
  secondary_guardian_phone: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  address: string | null;
  previous_school: string | null;
  previous_grade: string | null;
  academic_history: string | null;
  stage: AdmissionPipelineStage;
  status_history: AdmissionStatusHistoryEntry[];
  assigned_reviewer_id: string | null;
  assigned_reviewer_name: string | null;
  internal_remarks: string | null;
  decision_date: string | null;
  rejection_reason: string | null;
  withdrawal_reason: string | null;
  approved_by_user_id: string | null;
  approved_by_name: string | null;
  converted_student_id: string | null;
  converted_at: string | null;
  converted_by_user_id: string | null;
  converted_by_name: string | null;
  linked_existing_student_id: string | null;
  fee_obligation_ids: string[];
  submitted_at: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdmissionDocumentRecord {
  id: string;
  application_id: string;
  branch_id: string;
  requirement_id: string | null;
  document_type: AdmissionDocType;
  label: string;
  attachment: StoredAttachmentMeta;
  verification_status: AdmissionDocStatus;
  rejection_reason: string | null;
  verified_by_user_id: string | null;
  verified_by_name: string | null;
  verified_at: string | null;
  version: number;
  previous_document_id: string | null;
  transferred_to_student_id: string | null;
  transferred_at: string | null;
  uploaded_by_name: string;
  uploaded_at: string;
}

export interface AdmissionAssessmentRecord {
  id: string;
  application_id: string;
  branch_id: string;
  academic_year: string;
  grade: string;
  kind: "assessment" | "interview";
  assessment_type: string;
  scheduled_date: string;
  scheduled_time: string;
  evaluator_employee_id: string | null;
  evaluator_name: string;
  status: "scheduled" | "completed" | "rescheduled" | "cancelled";
  outcome: "pending" | "recommended" | "hold" | "not_recommended" | null;
  remarks: string | null;
  reschedule_history: Array<{
    from_date: string;
    from_time: string;
    to_date: string;
    to_time: string;
    reason: string | null;
    changed_at: string;
  }>;
  created_at: string;
  updated_at: string;
}

export interface AdmissionSeatCapacity {
  id: string;
  branch_id: string;
  academic_year: string;
  grade: string;
  approved_capacity: number; // never invented; 0 means unset/pending approval
  school_approved: boolean;
  notes: string | null;
  updated_at: string;
  updated_by: string | null;
}

export interface AdmissionOfferRecord {
  id: string;
  offer_no: string;
  application_id: string;
  branch_id: string;
  academic_year: string;
  grade: string;
  offer_date: string;
  acceptance_deadline: string;
  status:
    "draft" | "issued" | "accepted" | "declined" | "withdrawn" | "expired" | "waitlist_promoted";
  template_snapshot: string;
  decision_note: string | null;
  issued_by_name: string;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdmissionFeeConfig {
  id: string;
  branch_id: string;
  academic_year: string;
  grade: string | null; // null = all grades
  fee_type: AdmissionFeeType;
  label: string;
  amount_inr: number; // 0 if unset; never invent school fee amounts
  school_approved: boolean;
  approval_note: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdmissionCommunicationLog {
  id: string;
  branch_id: string;
  application_id: string | null;
  enquiry_id: string | null;
  event_type: AdmissionCommunicationEvent;
  channel: "in_app" | "email" | "sms" | "whatsapp";
  recipient_name: string;
  recipient_contact: string;
  subject: string;
  body: string;
  delivery_status: "prepared_local" | "in_app_logged";
  external_gateway_connected: false;
  prepared_by_name: string;
  created_at: string;
}

export interface AdmissionFollowUpTask {
  id: string;
  application_id: string;
  branch_id: string;
  title: string;
  owner_name: string;
  due_date: string;
  status: "open" | "completed" | "cancelled";
  completed_at: string | null;
  notes: string | null;
  created_at: string;
}

/* ---------------- Examinations, Report Cards & School Documents (Schema v11) ---------------- */

export type ExaminationStatus =
  "draft" | "scheduled" | "marks_open" | "completed" | "published" | "archived";

export type MarksSubmissionStage =
  "draft" | "submitted" | "under_review" | "returned" | "approved" | "published";

export type StudentMarkAttendanceStatus =
  "present" | "absent" | "exempted" | "incomplete" | "mid_year_exempt";

export interface ExamTypeConfig {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_system_default: boolean;
  school_approved: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ExaminationRecord {
  id: string;
  exam_code: string;
  name: string;
  exam_type_id: string;
  exam_type_name: string;
  academic_year: string;
  branch_id: string;
  grades: string[];
  class_ids: string[];
  start_date: string;
  end_date: string;
  marks_entry_deadline: string | null;
  grading_config_id: string | null;
  instructions: string | null;
  status: ExaminationStatus;
  timetable_published: boolean;
  results_published: boolean;
  school_approved: boolean;
  archived: boolean;
  created_by_user_id: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface ExamComponentConfig {
  theory_max: number;
  theory_pass: number;
  theory_weight_pct: number;
  practical_max: number;
  practical_pass: number;
  practical_weight_pct: number;
  internal_max: number;
  internal_pass: number;
  internal_weight_pct: number;
}

export interface ExamSubjectConfig {
  id: string;
  exam_id: string;
  class_id: string;
  subject: string;
  max_marks: number;
  passing_marks: number;
  has_components: boolean;
  components: ExamComponentConfig;
  is_optional: boolean;
  exclude_from_aggregate_if_exempt: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface ExamScheduleEntry {
  id: string;
  exam_id: string;
  exam_subject_id: string;
  branch_id: string;
  class_id: string;
  subject: string;
  exam_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  room_venue: string;
  max_marks: number;
  invigilator_user_ids: string[];
  invigilator_names: string[];
  instructions: string | null;
  published: boolean;
  created_at: string;
  updated_at: string;
}

export interface ExamGradeBand {
  id: string;
  min_pct: number;
  max_pct: number;
  grade: string;
  grade_points: number | null;
  descriptor: string;
  pass_grade: boolean;
}

export interface ExamGradingConfig {
  id: string;
  branch_id: string | null;
  academic_year: string;
  name: string;
  scale_label: string;
  pass_threshold_pct: number;
  require_subject_pass: boolean;
  absent_counts_in_denominator: boolean;
  rounding_mode: "nearest_hundredth" | "nearest_tenth" | "round_half_up" | "floor";
  grade_bands: ExamGradeBand[];
  school_approved: boolean;
  policy_note: string | null;
  active: boolean;
  updated_by: string;
  updated_at: string;
}

export interface MarksWorkflowHistoryEntry {
  at: string;
  actor_user_id: string | null;
  actor_name: string;
  from_stage: MarksSubmissionStage | null;
  to_stage: MarksSubmissionStage;
  note: string | null;
}

export interface ExamMarksSubmission {
  id: string;
  exam_id: string;
  exam_subject_id: string;
  branch_id: string;
  class_id: string;
  subject: string;
  stage: MarksSubmissionStage;
  last_saved_by_user_id: string | null;
  last_saved_by_name: string | null;
  last_saved_at: string | null;
  submitted_by_user_id: string | null;
  submitted_by_name: string | null;
  submitted_at: string | null;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  reviewer_remarks: string | null;
  approved_by_user_id: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  published_by_user_id: string | null;
  published_by_name: string | null;
  published_at: string | null;
  history: MarksWorkflowHistoryEntry[];
  updated_at: string;
}

export interface ExamMarkAmendmentEntry {
  id: string;
  amended_at: string;
  actor_user_id: string | null;
  actor_name: string;
  approver_user_id: string | null;
  approver_name: string | null;
  reason: string;
  previous_value: {
    marks_obtained: number | null;
    theory_marks: number | null;
    practical_marks: number | null;
    internal_marks: number | null;
    status: StudentMarkAttendanceStatus;
  };
  new_value: {
    marks_obtained: number | null;
    theory_marks: number | null;
    practical_marks: number | null;
    internal_marks: number | null;
    status: StudentMarkAttendanceStatus;
  };
}

export interface ExamStudentMarkRecord {
  id: string;
  submission_id: string;
  exam_id: string;
  exam_subject_id: string;
  branch_id: string;
  class_id: string;
  student_id: string;
  theory_marks: number | null;
  practical_marks: number | null;
  internal_marks: number | null;
  marks_obtained: number | null;
  status: StudentMarkAttendanceStatus;
  teacher_remarks: string;
  locked: boolean;
  amendment_history: ExamMarkAmendmentEntry[];
  updated_by_user_id: string | null;
  updated_by_name: string;
  updated_at: string;
}

export type ReportCardTemplateMode = "fillable_acroform" | "overlay_static";

export interface ReportCardDetectedAcroField {
  name: string;
  field_type: "text" | "checkbox" | "dropdown" | "radio" | "unknown";
}

export type ReportCardErpDataKey =
  | "student.full_name"
  | "student.admission_no"
  | "student.roll_no"
  | "student.dob"
  | "student.class_section"
  | "student.house"
  | "student.father_name"
  | "student.mother_name"
  | "campus.name"
  | "exam.name"
  | "exam.academic_year"
  | "result.total_obtained"
  | "result.total_max"
  | "result.percentage"
  | "result.overall_grade"
  | "result.overall_status"
  | "result.subjects_table"
  | "attendance.present_days"
  | "attendance.total_days"
  | "attendance.percentage"
  | "remarks.teacher"
  | "remarks.principal"
  | "meta.report_no"
  | "meta.published_date"
  | `subject.${string}.marks`
  | `subject.${string}.max`
  | `subject.${string}.grade`;

export interface ReportCardFieldMapping {
  id: string;
  erp_key: ReportCardErpDataKey | string;
  label: string;
  acro_field_name?: string | null;
  page_index: number; // 0-indexed
  x_pct: number; // 0..100 from left
  y_pct: number; // 0..100 from top
  width_pct: number;
  font_size: number;
  align: "left" | "center" | "right";
  bold?: boolean;
}

export interface ReportCardTemplateVersion {
  version: number;
  attachment: StoredAttachmentMeta;
  mode: ReportCardTemplateMode;
  detected_acro_fields: ReportCardDetectedAcroField[];
  page_dimensions: Array<{ width: number; height: number }>;
  field_mappings: ReportCardFieldMapping[];
  uploaded_by_name: string;
  uploaded_at: string;
  change_note: string | null;
}

export interface ReportCardTemplate {
  id: string;
  name: string;
  description: string | null;
  branch_id: string | null;
  academic_year: string;
  grades: string[];
  mode: ReportCardTemplateMode;
  school_approved: boolean;
  active: boolean;
  current_version: number;
  attachment: StoredAttachmentMeta;
  detected_acro_fields: ReportCardDetectedAcroField[];
  page_dimensions: Array<{ width: number; height: number }>;
  field_mappings: ReportCardFieldMapping[];
  version_history: ReportCardTemplateVersion[];
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface ReportCardSubjectSnapshot {
  subject: string;
  max_marks: number;
  passing_marks: number;
  theory_marks: number | null;
  practical_marks: number | null;
  internal_marks: number | null;
  marks_obtained: number | null;
  effective_max_marks: number;
  effective_obtained: number;
  percentage: number | null;
  grade: string | null;
  grade_points: number | null;
  status: StudentMarkAttendanceStatus;
  passed: boolean | null;
  teacher_remarks: string;
}

export interface ReportCardResultSnapshot {
  total_obtained: number;
  total_max: number;
  percentage: number | null;
  overall_grade: string | null;
  grade_points_avg: number | null;
  overall_passed: boolean | null;
  pass_fail_label: "PASS" | "NEEDS IMPROVEMENT" | "INCOMPLETE";
  attendance_present_days: number;
  attendance_total_days: number;
  attendance_pct: number | null;
  subjects: ReportCardSubjectSnapshot[];
}

export interface ReportCardRecord {
  id: string;
  report_no: string;
  exam_id: string;
  exam_name: string;
  grading_config_id: string | null;
  template_id: string | null;
  template_name: string;
  template_version: number;
  used_approved_template: boolean;
  student_id: string;
  class_id: string;
  branch_id: string;
  academic_year: string;
  version: number;
  status: "generated" | "reviewed" | "approved" | "published" | "superseded";
  filename: string;
  attachment: StoredAttachmentMeta;
  result_snapshot: ReportCardResultSnapshot;
  teacher_remarks: string;
  principal_remarks: string;
  superseded_by_id: string | null;
  parent_portal_ready: boolean;
  confidentiality_scope: "student_and_authorized_staff_only";
  generated_by_user_id: string | null;
  generated_by_name: string;
  generated_at: string;
  approved_by_user_id: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  published_by_user_id: string | null;
  published_by_name: string | null;
  published_at: string | null;
  updated_at: string;
}

export type SchoolDocumentCategory =
  | "Examination Portions"
  | "Timetables"
  | "Academic Calendars"
  | "Circulars"
  | "Holiday Lists"
  | "School Notices"
  | "Admission Information"
  | "Policies"
  | "General Publications";

export type SchoolDocumentVisibility = "public" | "school_community" | "staff_only" | "restricted";

export type SchoolDocumentStatus = "draft" | "published" | "unpublished" | "archived";

export interface SchoolDocumentVersion {
  version: number;
  attachment: StoredAttachmentMeta;
  uploaded_by_user_id: string | null;
  uploaded_by_name: string;
  uploaded_at: string;
  change_note: string | null;
}

export interface SchoolDocumentRecord {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: SchoolDocumentCategory;
  academic_year: string;
  branch_ids: string[]; // empty = all campuses
  grades: string[]; // empty = all grades
  visibility: SchoolDocumentVisibility;
  restricted_roles: AppRole[];
  restricted_user_ids: string[];
  tags: string[];
  publication_date: string;
  expiry_date: string | null;
  status: SchoolDocumentStatus;
  current_version: number;
  current_attachment: StoredAttachmentMeta;
  version_history: SchoolDocumentVersion[];
  cache_etag: string;
  created_by_user_id: string | null;
  created_by_name: string;
  published_at: string | null;
  unpublished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SchoolDocumentAccessLog {
  id: string;
  document_id: string;
  slug: string;
  version: number;
  actor_user_id: string | null;
  actor_name: string;
  actor_role: AppRole | "anonymous_public";
  access_type: "preview" | "download" | "public_view";
  accessed_at: string;
}

/* ---------------- Parent Portal & School Communication (Schema v12) ---------------- */

export type ParentGuardianRelation =
  "Father" | "Mother" | "Legal Guardian" | "Grandparent" | "Authorized Carer" | "Other";

export interface ParentGuardianRecord {
  id: string;
  user_id: string | null;
  full_name: string;
  email: string;
  phone: string;
  alternate_phone?: string | null;
  occupation?: string | null;
  address?: string | null;
  preferred_contact_method: "in_app" | "email" | "phone";
  emergency_contact?: boolean;
  preferred_campus_id?: string | null;
  status: "active" | "suspended" | "inactive";
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParentChildPermissions {
  view_attendance: boolean;
  submit_leave: boolean;
  view_homework: boolean;
  view_academics: boolean;
  view_report_cards: boolean;
  view_fees: boolean;
  view_transport: boolean;
  message_school: boolean;
  view_documents: boolean;
}

export interface ParentChildLink {
  id: string;
  parent_id: string;
  student_id: string;
  relationship: ParentGuardianRelation;
  is_primary_guardian: boolean;
  is_fee_payer: boolean;
  can_pickup: boolean;
  status: "active" | "suspended" | "revoked";
  permissions: ParentChildPermissions;
  linked_by_user_id: string | null;
  linked_by_name: string;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type ParentLeaveType =
  | "Medical Leave"
  | "Family Event"
  | "Travel"
  | "Emergency"
  | "Academic / Competition"
  | "Personal Reason"
  | "Other";

export type ParentLeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface ParentLeaveRequest {
  id: string;
  request_code: string;
  student_id: string;
  parent_id: string;
  parent_user_id: string | null;
  parent_name: string;
  branch_id: string;
  class_id: string;
  leave_type: ParentLeaveType;
  from_date: string;
  to_date: string;
  days_count: number;
  reason: string;
  attachment?: StoredAttachmentMeta | null;
  status: ParentLeaveStatus;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  synced_to_attendance: boolean;
  created_at: string;
  updated_at: string;
}

export type ParentMessageCategory =
  | "Class Teacher"
  | "Attendance & Leave"
  | "Academics & Exams"
  | "Fees & Finance"
  | "Transport"
  | "Campus Administration"
  | "General";

export type ParentMessageThreadStatus = "open" | "in_progress" | "resolved" | "closed";

export interface ParentMessageThread {
  id: string;
  thread_code: string;
  branch_id: string;
  student_id: string;
  class_id: string;
  parent_id: string;
  parent_user_id: string | null;
  parent_name: string;
  category: ParentMessageCategory;
  subject: string;
  assigned_recipient_role: "teacher" | "campus_admin" | "transport_admin" | "finance";
  assigned_staff_user_id: string | null;
  assigned_staff_name: string | null;
  status: ParentMessageThreadStatus;
  priority: "normal" | "urgent";
  last_message_at: string;
  last_message_by_side: "parent" | "school";
  unread_by_parent: boolean;
  unread_by_school: boolean;
  first_school_response_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParentMessageEntry {
  id: string;
  thread_id: string;
  sender_user_id: string | null;
  sender_name: string;
  sender_role: AppRole;
  sender_side: "parent" | "school";
  body: string;
  attachment?: StoredAttachmentMeta | null;
  created_at: string;
}

/* ---------------- Library Management System (Schema v13) ---------------- */

export type LibraryBookCategory =
  | "Fiction"
  | "Non-fiction"
  | "Reference books"
  | "Textbooks"
  | "Encyclopedias"
  | "Dictionaries"
  | "Science"
  | "Mathematics"
  | "History"
  | "Geography"
  | "Literature"
  | "Languages"
  | "Computer Science"
  | "General Knowledge"
  | "Children's Literature"
  | "Competitive Examination Preparation"
  | "Custom";

export interface LibraryBookRecord {
  id: string;
  campus_id: string;
  title: string;
  isbn_10?: string | null;
  isbn_13?: string | null;
  author: string;
  co_authors?: string | null;
  publisher: string;
  publication_year: number;
  edition?: string | null;
  language: string;
  subject: string;
  category: LibraryBookCategory | string;
  description?: string | null;
  cover_image_url?: string | null;
  keywords?: string[];
  shelf_location: string;
  rack_number: string;
  academic_relevance?: string | null;
  acquisition_source?: string | null;
  acquisition_date: string;
  purchase_price: number;
  classification_number: string;
  total_copies: number;
  available_copies: number;
  created_at: string;
  updated_at: string;
}

export type LibraryPhysicalCopyCondition = "good" | "fair" | "damaged" | "poor";
export type LibraryPhysicalCopyStatus =
  | "available"
  | "issued"
  | "reserved"
  | "overdue"
  | "maintenance"
  | "lost"
  | "damaged"
  | "written_off";

export interface LibraryPhysicalCopyRecord {
  id: string;
  book_id: string;
  accession_number: string;
  campus_id: string;
  library_location: string;
  shelf: string;
  acquisition_date: string;
  purchase_price: number;
  condition: LibraryPhysicalCopyCondition;
  status: LibraryPhysicalCopyStatus;
  current_borrower_id?: string | null;
  current_issue_id?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type LibraryMembershipCategory = "Student" | "Teacher" | "Staff" | "Other";
export type LibraryMembershipStatus = "active" | "suspended" | "expired";

export interface LibraryMembershipRecord {
  id: string;
  user_id: string | null;
  linked_record_id: string;
  member_type: "student" | "teacher" | "staff" | "other";
  member_id_str: string;
  full_name: string;
  campus_id: string;
  category: LibraryMembershipCategory;
  activation_date: string;
  expiry_date: string;
  borrowing_limit: number;
  status: LibraryMembershipStatus;
  outstanding_fines: number;
  created_at: string;
  updated_at: string;
}

export interface LibraryBorrowingPolicyRecord {
  id: string;
  campus_id: string;
  member_category: string;
  loan_period_days: number;
  renewal_limit: number;
  overdue_fine_per_day_inr: number;
  fine_cap_inr: number;
  created_at: string;
  updated_at: string;
}

export type LibraryIssueStatus = "active" | "returned" | "overdue" | "lost" | "damaged";

export interface LibraryIssueRecord {
  id: string;
  physical_copy_id: string;
  book_id: string;
  member_id: string;
  borrower_name: string;
  issue_date: string;
  due_date: string;
  return_date?: string | null;
  status: LibraryIssueStatus;
  issued_by_user_id: string | null;
  issued_by_name: string;
  returned_by_user_id?: string | null;
  returned_by_name?: string | null;
  initial_condition: LibraryPhysicalCopyCondition;
  return_condition?: LibraryPhysicalCopyCondition | null;
  overdue_days: number;
  fine_assessed: number;
  receipt_number?: string | null;
  created_at: string;
  updated_at: string;
}

export type LibraryReservationStatus =
  "active" | "allocated" | "collected" | "cancelled" | "expired";

export interface LibraryReservationRecord {
  id: string;
  book_id: string;
  member_id: string;
  request_date: string;
  status: LibraryReservationStatus;
  collection_deadline?: string | null;
  allocated_copy_id?: string | null;
  created_at: string;
  updated_at: string;
}

export type LibraryFineStatus = "unpaid" | "paid" | "waived";

export interface LibraryFineRecord {
  id: string;
  issue_id?: string | null;
  member_id: string;
  fine_type: "overdue" | "lost" | "damage";
  amount_inr: number;
  status: LibraryFineStatus;
  payment_reference?: string | null;
  waiver_reason?: string | null;
  authorized_by_user_id?: string | null;
  authorized_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LibraryInventoryAuditRecord {
  id: string;
  campus_id: string;
  audit_date: string;
  conducted_by_user_id: string;
  conducted_by_name: string;
  total_checked: number;
  matched_count: number;
  missing_count: number;
  damaged_count: number;
  discrepancy_notes?: string | null;
  created_at: string;
  updated_at: string;
}

/* ---------------- Stage 1: Academic Lifecycle, Timetable Governance & Student Development (Schema v14) ---------------- */

export type AcademicYearStatus = "draft" | "active" | "closed";

export interface AcademicTermConfig {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
}

export interface AcademicYearRecord {
  id: string;
  campus_id: string | null; // null = organisation-wide
  code: string; // e.g. "2026-27"
  label: string; // e.g. "Academic Year 2026–27"
  start_date: string;
  end_date: string;
  status: AcademicYearStatus;
  is_current: boolean;
  terms: AcademicTermConfig[];
  rollover_from_year_id?: string | null;
  rollover_completed_at?: string | null;
  closed_at?: string | null;
  closed_by_name?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type StudentLifecycleEventType =
  | "enrolled"
  | "promoted"
  | "retained"
  | "section_changed"
  | "campus_transferred"
  | "withdrawn"
  | "graduated"
  | "reactivated";

export interface StudentLifecycleEventRecord {
  id: string;
  student_id: string;
  admission_no: string;
  student_name: string;
  event_type: StudentLifecycleEventType;
  academic_year: string;
  target_academic_year?: string | null;
  from_class_id?: string | null;
  from_class_label?: string | null;
  to_class_id?: string | null;
  to_class_label?: string | null;
  from_campus_id?: string | null;
  to_campus_id?: string | null;
  effective_date: string;
  reason?: string | null;
  tc_no?: string | null;
  rollover_batch_id?: string | null;
  actor_user_id?: string | null;
  actor_name: string;
  created_at: string;
}

export interface TimetableRevisionRecord {
  id: string;
  timetable_id?: string | null;
  class_id: string;
  class_label: string;
  academic_year: string;
  version_no: number;
  slots_snapshot: Record<string, unknown>[];
  summary: string;
  published_by_user_id?: string | null;
  published_by_name: string;
  published_at: string;
}

export type TimetableSubstitutionType = "substitute" | "cancelled" | "rescheduled";
export type TimetableSubstitutionStatus = "active" | "completed" | "cancelled";

export interface TimetableSubstitutionRecord {
  id: string;
  campus_id: string;
  class_id: string;
  class_label: string;
  academic_year: string;
  date: string; // YYYY-MM-DD
  day: string; // Mon..Sat
  period_no: number;
  start_time: string;
  end_time: string;
  original_subject: string;
  original_teacher: string;
  substitution_type: TimetableSubstitutionType;
  substitute_teacher?: string | null;
  rescheduled_to_date?: string | null;
  rescheduled_to_time?: string | null;
  room?: string | null;
  reason: string;
  status: TimetableSubstitutionStatus;
  created_by_user_id?: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export type StudentDevelopmentCategory =
  "achievement" | "award" | "club" | "sports" | "competition" | "certificate";

export type AchievementLevel =
  "school" | "inter_school" | "district" | "state" | "national" | "international";

export interface StudentDevelopmentRecord {
  id: string;
  student_id: string;
  campus_id: string;
  academic_year: string;
  category: StudentDevelopmentCategory;
  title: string;
  description?: string | null;
  event_date: string;
  level: AchievementLevel;
  position_or_grade?: string | null;
  issuing_body?: string | null;
  certificate_no?: string | null;
  visible_to_parent: boolean;
  recorded_by_user_id?: string | null;
  recorded_by_name: string;
  created_at: string;
  updated_at: string;
}

export type StudentBehaviorType =
  "commendation" | "warning" | "minor_infraction" | "major_infraction" | "suspension" | "resolved";

export type StudentBehaviorSeverity = "low" | "medium" | "high";
export type StudentBehaviorStatus = "open" | "under_review" | "resolved";

export interface StudentBehaviorRecord {
  id: string;
  student_id: string;
  campus_id: string;
  academic_year: string;
  incident_date: string;
  incident_type: StudentBehaviorType;
  category: string;
  description: string;
  action_taken?: string | null;
  severity: StudentBehaviorSeverity;
  status: StudentBehaviorStatus;
  parent_notified: boolean;
  share_with_parent: boolean;
  recorded_by_user_id?: string | null;
  recorded_by_name: string;
  created_at: string;
  updated_at: string;
}

export type CounsellingStatus = "scheduled" | "completed" | "cancelled" | "no_show";

export interface StudentCounsellingAppointment {
  id: string;
  student_id: string;
  campus_id: string;
  academic_year: string;
  scheduled_date: string;
  scheduled_time: string;
  counsellor_name: string;
  topic_category: string;
  status: CounsellingStatus;
  shared_summary?: string | null;
  confidential_notes?: string | null;
  follow_up_date?: string | null;
  created_by_user_id?: string | null;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface SchoolPolicyRecord {
  id: string;
  campus_id: string | null; // null = org-wide default
  policy_key: "attendance" | "promotion" | "timetable" | "documents" | "portal" | "notifications";
  title: string;
  min_attendance_pct?: number;
  min_promotion_pct?: number;
  default_period_minutes?: number;
  allow_saturday_classes?: boolean;
  require_document_approval?: boolean;
  enable_parent_leave_requests?: boolean;
  enable_student_self_registration_events?: boolean;
  notes?: string | null;
  updated_by_name: string;
  updated_at: string;
}
