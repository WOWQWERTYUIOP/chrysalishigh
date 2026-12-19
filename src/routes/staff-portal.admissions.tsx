import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Award,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Download,
  FileText,
  FileUp,
  Layers,
  Mail,
  Plus,
  Settings2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import { guardStaffRoute } from "@/lib/route-guards";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  EmptyState,
  Field,
  GhostButton,
  LoadingRows,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { useBranchScope } from "@/lib/portal-scope";
import { hasRolePermission } from "@/lib/permissions";
import { fileVault } from "@/lib/storage/file-vault";
import {
  addApplicationTask,
  ADMISSION_PIPELINE_STAGES,
  ADMISSIONS_REPORT_CATALOG,
  buildAdmissionsReportCsv,
  cancelAssessment,
  completeApplicationTask,
  convertApplicationToStudent,
  convertEnquiryToApplication,
  createAdmissionFeeObligation,
  DEFAULT_STAGE_TRANSITIONS,
  detectMatchingExistingStudents,
  expireOverdueOffers,
  getAdmissionsDashboardBundle,
  getApplicationFeeSummary,
  issueAdmissionOffer,
  prepareAdmissionCommunication,
  recordAssessmentOutcome,
  rescheduleAssessment,
  respondToAdmissionOffer,
  saveAdmissionConfig,
  saveAdmissionFeeConfig,
  saveApplication,
  saveDocumentRequirement,
  saveSeatCapacity,
  scheduleAssessmentOrInterview,
  transitionApplicationStage,
  triggerAdmissionsCsvDownload,
  triggerOfferDownload,
  uploadApplicationDocument,
  verifyOrRejectDocument,
  type AdmissionsReportKey,
} from "@/lib/admissions-system-api";
import type {
  AdmissionCommunicationEvent,
  AdmissionDocType,
  AdmissionDocumentRecord,
  AdmissionFeeType,
  AdmissionPipelineStage,
  EnquirySource,
} from "@/lib/storage/types";

export const Route = createFileRoute("/staff-portal/admissions")({
  beforeLoad: guardStaffRoute([
    "admissions_view",
    "admissions_manage_applications",
    "admissions_manage_enquiries",
    "manage_enquiries",
  ]),
  component: AdmissionsManagementPage,
});

type AdmissionsTab =
  | "dashboard"
  | "enquiries"
  | "applications"
  | "review"
  | "documents"
  | "assessments"
  | "interviews"
  | "capacity"
  | "offers"
  | "enrol"
  | "waitlist"
  | "fees"
  | "config";

const TABS: Array<{ key: AdmissionsTab; label: string; icon: typeof ClipboardCheck }> = [
  { key: "dashboard", label: "Dashboard", icon: Layers },
  { key: "enquiries", label: "Enquiries", icon: Users },
  { key: "applications", label: "Applications", icon: FileText },
  { key: "review", label: "Review Pipeline", icon: ClipboardCheck },
  { key: "documents", label: "Documents", icon: FileUp },
  { key: "assessments", label: "Assessments", icon: CalendarClock },
  { key: "interviews", label: "Interviews", icon: UserCheck },
  { key: "capacity", label: "Seat Capacity", icon: ClipboardList },
  { key: "offers", label: "Offers", icon: Award },
  { key: "enrol", label: "Confirmed & Enrol", icon: UserPlus },
  { key: "waitlist", label: "Waitlist", icon: AlertTriangle },
  { key: "fees", label: "Fees & Reports", icon: Wallet },
  { key: "config", label: "Config & Comms", icon: Settings2 },
];

const ENQUIRY_SOURCES: EnquirySource[] = [
  "Website",
  "Walk-in",
  "Phone",
  "Referral",
  "Existing Parent",
  "School Event",
  "Other",
];

const DOC_TYPES: Array<{ value: AdmissionDocType; label: string }> = [
  { value: "birth_certificate", label: "Birth Certificate" },
  { value: "previous_academic_records", label: "Previous Academic Records" },
  { value: "transfer_certificate", label: "Transfer Certificate" },
  { value: "student_photograph", label: "Student Photograph" },
  { value: "address_proof", label: "Address Documentation" },
  { value: "other", label: "Other Document" },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function stageStatus(stage: AdmissionPipelineStage): string {
  if (stage === "Enrolled" || stage === "Admission Confirmed" || stage === "Accepted") {
    return "approved";
  }
  if (stage === "Rejected" || stage === "Withdrawn") return "declined";
  if (stage === "Waitlisted" || stage === "Documents Pending" || stage === "Fee Payment Pending") {
    return "pending";
  }
  return "draft";
}

function AdmissionsManagementPage() {
  const qc = useQueryClient();
  const { user, roles } = useAuth();
  const { selectedBranchId, branches } = useBranchScope();
  const actor = useMemo(() => ({ userId: user?.id ?? null, roles }), [user?.id, roles]);

  const canManageApps =
    hasRolePermission(roles, "admissions_manage_applications") ||
    hasRolePermission(roles, "manage_enquiries");
  const canVerifyDocs = hasRolePermission(roles, "admissions_verify_documents");
  const canAssess = hasRolePermission(roles, "admissions_manage_assessments");
  const canDecide = hasRolePermission(roles, "admissions_manage_decisions");
  const canCapacity = hasRolePermission(roles, "admissions_manage_capacity");
  const canEnrol =
    hasRolePermission(roles, "admissions_convert_students") ||
    hasRolePermission(roles, "manage_students_master");
  const canFees =
    hasRolePermission(roles, "admissions_manage_fees") || hasRolePermission(roles, "manage_fees");
  const canConfig =
    hasRolePermission(roles, "admissions_configure_policies") ||
    hasRolePermission(roles, "manage_permissions");
  const canReports =
    hasRolePermission(roles, "admissions_view_reports") ||
    hasRolePermission(roles, "manage_enquiries");

  const [tab, setTab] = useState<AdmissionsTab>("dashboard");
  const [filterYear, setFilterYear] = useState<string>("all");
  const [filterGrade, setFilterGrade] = useState<string>("all");
  const [filterStage, setFilterStage] = useState<string>("all");
  const [filterSource, setFilterSource] = useState<string>("all");
  const [filterReviewer, setFilterReviewer] = useState<string>("all");
  const [search, setSearch] = useState<string>("");

  const { data, isLoading } = useQuery({
    queryKey: ["admissions-v10", selectedBranchId, filterYear, user?.id],
    queryFn: () =>
      getAdmissionsDashboardBundle({
        branchId: selectedBranchId,
        academicYear: filterYear,
        actor,
      }),
    enabled: Boolean(user?.id),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["admissions-v10"] });
    void qc.invalidateQueries({ queryKey: ["admissions"] });
    void qc.invalidateQueries({ queryKey: ["ceo"] });
  };

  const defaultBranchId =
    selectedBranchId && selectedBranchId !== "all"
      ? selectedBranchId
      : (branches[0]?.id ?? data?.campuses[0]?.id ?? "");

  /* ---- Manual / Online-Prep Application Form State ---- */
  const [appChannel, setAppChannel] = useState<"manual" | "online_prep">("manual");
  const [appName, setAppName] = useState("");
  const [appDob, setAppDob] = useState("");
  const [appGender, setAppGender] = useState("");
  const [appGrade, setAppGrade] = useState("Grade 1");
  const [appYear, setAppYear] = useState("2026-27");
  const [appParentName, setAppParentName] = useState("");
  const [appParentPhone, setAppParentPhone] = useState("");
  const [appParentEmail, setAppParentEmail] = useState("");
  const [appPrevSchool, setAppPrevSchool] = useState("");
  const [appHistory, setAppHistory] = useState("");
  const [appAddress, setAppAddress] = useState("");
  const [appEmergName, setAppEmergName] = useState("");
  const [appEmergPhone, setAppEmergPhone] = useState("");
  const [appSource, setAppSource] = useState<EnquirySource>("Walk-in");

  /* ---- Review Pipeline State ---- */
  const [selectedAppId, setSelectedAppId] = useState("");
  const [nextStage, setNextStage] = useState<AdmissionPipelineStage>(
    "Documents Under Verification",
  );
  const [stageNote, setStageNote] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDue, setTaskDue] = useState(todayIso());

  /* ---- Document Upload State ---- */
  const [docAppId, setDocAppId] = useState("");
  const [docType, setDocType] = useState<AdmissionDocType>("birth_certificate");
  const [docLabel, setDocLabel] = useState("Birth Certificate");
  const [docFile, setDocFile] = useState<File | null>(null);
  const [replaceDocId, setReplaceDocId] = useState<string>("");
  const [rejectReasonMap, setRejectReasonMap] = useState<Record<string, string>>({});

  /* ---- Assessment / Interview State ---- */
  const [asmtAppId, setAsmtAppId] = useState("");
  const [asmtType, setAsmtType] = useState("Interaction & Readiness Check");
  const [asmtDate, setAsmtDate] = useState(todayIso());
  const [asmtTime, setAsmtTime] = useState("10:00");
  const [asmtEval, setAsmtEval] = useState("");
  const [asmtRemarks, setAsmtRemarks] = useState("");

  /* ---- Capacity State ---- */
  const [capGrade, setCapGrade] = useState("Grade 1");
  const [capYear, setCapYear] = useState("2026-27");
  const [capValue, setCapValue] = useState("0");
  const [capApproved, setCapApproved] = useState(false);

  /* ---- Offer State ---- */
  const [offerAppId, setOfferAppId] = useState("");
  const [offerDeadline, setOfferDeadline] = useState("");
  const [offerNote, setOfferNote] = useState("");

  /* ---- Enrol State ---- */
  const [enrolAppId, setEnrolAppId] = useState("");
  const [enrolClassId, setEnrolClassId] = useState("");
  const [enrolAdmNo, setEnrolAdmNo] = useState("");
  const [enrolOverrideDup, setEnrolOverrideDup] = useState(false);

  /* ---- Fee Config & Obligation State ---- */
  const [feeType, setFeeType] = useState<AdmissionFeeType>("application");
  const [feeLabel, setFeeLabel] = useState("");
  const [feeAmount, setFeeAmount] = useState("0");
  const [feeApproved, setFeeApproved] = useState(false);
  const [feeTargetAppId, setFeeTargetAppId] = useState("");
  const [feeTargetCfgId, setFeeTargetCfgId] = useState("");

  /* ---- Config & Comms State ---- */
  const [cfgApproved, setCfgApproved] = useState(false);
  const [cfgReqAsmt, setCfgReqAsmt] = useState(false);
  const [cfgReqIntv, setCfgReqIntv] = useState(false);
  const [cfgEnforceCap, setCfgEnforceCap] = useState(true);
  const [cfgValidity, setCfgValidity] = useState("7");
  const [cfgTemplate, setCfgTemplate] = useState("");
  const [reqDocType, setReqDocType] = useState<AdmissionDocType>("other");
  const [reqDocLabel, setReqDocLabel] = useState("");
  const [reqDocMandatory, setReqDocMandatory] = useState(false);
  const [commEvent, setCommEvent] = useState<AdmissionCommunicationEvent>("offer_reminder");
  const [commChannel, setCommChannel] = useState<"in_app" | "email" | "sms" | "whatsapp">("email");
  const [commAppId, setCommAppId] = useState("");
  const [commBody, setCommBody] = useState("");

  useEffect(() => {
    const cfg = data?.config;
    if (!cfg) return;
    setCfgApproved(cfg.school_approved);
    setCfgReqAsmt(cfg.require_assessment_default);
    setCfgReqIntv(cfg.require_interview_default);
    setCfgEnforceCap(cfg.enforce_seat_capacity);
    setCfgValidity(String(cfg.default_offer_validity_days));
    setCfgTemplate(cfg.offer_letter_template);
  }, [data?.config]);

  const filteredApps = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.applications.filter((a) => {
      if (filterGrade !== "all" && a.applying_grade !== filterGrade) return false;
      if (filterStage !== "all" && a.stage !== filterStage) return false;
      if (filterSource !== "all" && a.enquiry_source !== filterSource) return false;
      if (filterReviewer !== "all" && (a.assigned_reviewer_name ?? "") !== filterReviewer)
        return false;
      if (q) {
        const hay =
          `${a.application_no} ${a.student_name} ${a.parent_name} ${a.parent_phone} ${a.applying_grade}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, filterGrade, filterStage, filterSource, filterReviewer, search]);

  const activeReviewApp = useMemo(
    () =>
      data?.applications.find((a) => a.id === (selectedAppId || data?.applications[0]?.id)) ?? null,
    [data, selectedAppId],
  );

  const duplicateStudentMatches = useMemo(() => {
    if (!enrolAppId || !data) return [];
    return detectMatchingExistingStudents(enrolAppId);
  }, [enrolAppId, data]);

  /* ---- Mutations (all async for React Query v5) ---- */
  const convertEnqMut = useMutation({
    mutationFn: async (enquiryId: string) => convertEnquiryToApplication(enquiryId, actor),
    onSuccess: (app) => {
      toast.success(`Converted enquiry to application ${app.application_no}.`);
      setSelectedAppId(app.id);
      setTab("applications");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveAppMut = useMutation({
    mutationFn: async () =>
      saveApplication(
        {
          branch_id: defaultBranchId,
          academic_year: appYear,
          applying_grade: appGrade,
          student_name: appName,
          dob: appDob || null,
          gender: appGender || null,
          parent_name: appParentName,
          parent_phone: appParentPhone,
          parent_email: appParentEmail,
          previous_school: appPrevSchool || null,
          academic_history: appHistory || null,
          address: appAddress || null,
          emergency_contact_name: appEmergName || null,
          emergency_contact_phone: appEmergPhone || null,
          enquiry_source: appSource,
          submission_channel: appChannel,
          stage: "Application Submitted",
        },
        actor,
      ),
    onSuccess: (app) => {
      toast.success(`Application ${app.application_no} submitted.`);
      setAppName("");
      setAppParentName("");
      setAppParentPhone("");
      setAppParentEmail("");
      setAppPrevSchool("");
      setAppHistory("");
      setAppAddress("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const stageMut = useMutation({
    mutationFn: async () => {
      if (!activeReviewApp) throw new Error("Select an application first.");
      return transitionApplicationStage(
        {
          applicationId: activeReviewApp.id,
          toStage: nextStage,
          note: stageNote,
          rejectionReason: nextStage === "Rejected" ? stageNote : undefined,
          withdrawalReason: nextStage === "Withdrawn" ? stageNote : undefined,
        },
        actor,
      );
    },
    onSuccess: (app) => {
      toast.success(`Moved ${app.application_no} to ${app.stage}.`);
      setStageNote("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const taskMut = useMutation({
    mutationFn: async () => {
      if (!activeReviewApp) throw new Error("Select an application first.");
      return addApplicationTask(
        { application_id: activeReviewApp.id, title: taskTitle, due_date: taskDue },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("Follow-up task added.");
      setTaskTitle("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const uploadDocMut = useMutation({
    mutationFn: async () => {
      if (!docAppId) throw new Error("Select an application.");
      if (!docFile) throw new Error("Choose a document file to upload.");
      return uploadApplicationDocument(
        {
          applicationId: docAppId,
          documentType: docType,
          label: docLabel || docFile.name,
          file: docFile,
          replaceDocumentId: replaceDocId || null,
        },
        actor,
      );
    },
    onSuccess: (rec) => {
      toast.success(`Uploaded ${rec.label} (v${rec.version}) to IndexedDB vault.`);
      setDocFile(null);
      setReplaceDocId("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const verifyDocMut = useMutation({
    mutationFn: async (input: { id: string; decision: "verified" | "rejected"; reason?: string }) =>
      verifyOrRejectDocument(
        { documentId: input.id, decision: input.decision, rejectionReason: input.reason },
        actor,
      ),
    onSuccess: (rec) => {
      toast.success(`Document marked ${rec.verification_status}.`);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const scheduleMut = useMutation({
    mutationFn: async (kind: "assessment" | "interview") =>
      scheduleAssessmentOrInterview(
        {
          application_id: asmtAppId,
          kind,
          assessment_type: asmtType,
          scheduled_date: asmtDate,
          scheduled_time: asmtTime,
          evaluator_name: asmtEval || user?.email || "Evaluator",
          remarks: asmtRemarks || null,
        },
        actor,
      ),
    onSuccess: (rec) => {
      toast.success(`Scheduled ${rec.kind} on ${rec.scheduled_date}.`);
      setAsmtRemarks("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const outcomeMut = useMutation({
    mutationFn: async (input: {
      id: string;
      outcome: "recommended" | "hold" | "not_recommended";
    }) => recordAssessmentOutcome({ assessmentId: input.id, outcome: input.outcome }, actor),
    onSuccess: () => {
      toast.success("Outcome recorded.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const capMut = useMutation({
    mutationFn: async () =>
      saveSeatCapacity(
        {
          branch_id: defaultBranchId,
          academic_year: capYear,
          grade: capGrade,
          approved_capacity: Number(capValue) || 0,
          school_approved: capApproved,
        },
        actor,
      ),
    onSuccess: (c) => {
      toast.success(`Saved seat capacity for ${c.grade}: ${c.approved_capacity}.`);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const offerMut = useMutation({
    mutationFn: async (opts: { appId: string; fromWaitlist?: boolean }) =>
      issueAdmissionOffer(
        {
          applicationId: opts.appId,
          acceptanceDeadline: offerDeadline || undefined,
          decisionNote: offerNote || undefined,
          fromWaitlist: opts.fromWaitlist,
        },
        actor,
      ),
    onSuccess: (off) => {
      toast.success(`Offer ${off.offer_no} issued.`);
      setOfferNote("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const offerRespMut = useMutation({
    mutationFn: async (input: {
      offerId: string;
      response: "accepted" | "declined" | "withdrawn";
    }) => respondToAdmissionOffer(input, actor),
    onSuccess: (off) => {
      toast.success(`Offer ${off.offer_no} marked ${off.status}.`);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const enrolMut = useMutation({
    mutationFn: async () =>
      convertApplicationToStudent(
        {
          applicationId: enrolAppId,
          classId: enrolClassId,
          admissionNo: enrolAdmNo || undefined,
          allowDuplicateOverride: enrolOverrideDup,
        },
        actor,
      ),
    onSuccess: (res) => {
      toast.success(
        `Enrolled ${res.student.full_name} (${res.student.admission_no}) · ${res.documentsTransferred} doc(s) transferred · ${res.financeObligationsLinked} fee obligation(s) linked.`,
      );
      setEnrolAdmNo("");
      setEnrolOverrideDup(false);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const feeCfgMut = useMutation({
    mutationFn: async () =>
      saveAdmissionFeeConfig(
        {
          branch_id: defaultBranchId,
          academic_year: filterYear !== "all" ? filterYear : "2026-27",
          fee_type: feeType,
          label: feeLabel,
          amount_inr: Number(feeAmount) || 0,
          school_approved: feeApproved,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("Admission fee rule saved.");
      setFeeLabel("");
      setFeeAmount("0");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const feeOblMut = useMutation({
    mutationFn: async () =>
      createAdmissionFeeObligation(
        { applicationId: feeTargetAppId, feeConfigId: feeTargetCfgId },
        actor,
      ),
    onSuccess: () => {
      toast.success("Posted admission fee obligation to central Finance ledger.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const cfgMut = useMutation({
    mutationFn: async () =>
      saveAdmissionConfig(
        {
          branch_id: selectedBranchId !== "all" ? selectedBranchId : null,
          school_approved: cfgApproved,
          require_assessment_default: cfgReqAsmt,
          require_interview_default: cfgReqIntv,
          enforce_seat_capacity: cfgEnforceCap,
          default_offer_validity_days: Number(cfgValidity) || 7,
          offer_letter_template: cfgTemplate,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("Admissions configuration saved.");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const docReqMut = useMutation({
    mutationFn: async () =>
      saveDocumentRequirement(
        {
          document_type: reqDocType,
          label: reqDocLabel,
          required: reqDocMandatory,
        },
        actor,
      ),
    onSuccess: () => {
      toast.success("Document requirement saved.");
      setReqDocLabel("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const commMut = useMutation({
    mutationFn: async () => {
      const app = data?.applications.find((a) => a.id === commAppId);
      if (!app) throw new Error("Select an applicant.");
      return prepareAdmissionCommunication(
        {
          branch_id: app.branch_id,
          application_id: app.id,
          event_type: commEvent,
          channel: commChannel,
          recipient_name: app.parent_name,
          recipient_contact:
            commChannel === "email" ? app.parent_email || app.parent_phone : app.parent_phone,
          subject: `Admissions Update — ${app.application_no}`,
          body:
            commBody ||
            `Prepared local notice for ${app.student_name} (${app.application_no}). External gateway pending.`,
        },
        actor,
      );
    },
    onSuccess: () => {
      toast.success("Communication prepared locally (external gateway not connected).");
      setCommBody("");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handlePreviewDoc = async (doc: AdmissionDocumentRecord) => {
    const blob = await fileVault.getBlob(doc.attachment);
    if (!blob) {
      toast.error("File blob not found in local IndexedDB vault.");
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = doc.attachment.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleExportCsv = (key: AdmissionsReportKey) => {
    try {
      const out = buildAdmissionsReportCsv(key, {
        branchId: selectedBranchId,
        academicYear: filterYear,
        actor,
      });
      triggerAdmissionsCsvDownload(out.filename, out.csv);
      toast.success(`Exported ${out.filename}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const distinctGrades = useMemo(() => {
    const set = new Set<string>([
      "Grade 1",
      "Grade 2",
      "Grade 3",
      "Grade 4",
      "Grade 5",
      "Grade 6",
      "Grade 7",
      "Grade 8",
      "Grade 9",
      "Grade 10",
    ]);
    for (const a of data?.applications ?? []) set.add(a.applying_grade);
    for (const c of data?.classes ?? []) set.add(String(c.grade));
    return Array.from(set).sort();
  }, [data]);

  const distinctReviewers = useMemo(() => {
    const set = new Set<string>();
    for (const a of data?.applications ?? []) {
      if (a.assigned_reviewer_name) set.add(a.assigned_reviewer_name);
    }
    return Array.from(set).sort();
  }, [data]);

  return (
    <div className="mx-auto min-w-0 max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Admissions"
        title="Admissions Management"
        description="End-to-end student acquisition, review pipeline, IndexedDB document verification, seat capacity, offers, central Finance linkage, and Student Management enrolment."
        actions={
          <Link to="/staff-portal/enquiry">
            <GhostButton>Open Legacy Enquiry Queue</GhostButton>
          </Link>
        }
      />

      <div className="mb-6 flex gap-1.5 overflow-x-auto pb-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-[12px] border px-3 py-2 text-xs font-semibold transition ${
                active
                  ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                  : "border-line bg-paper text-[color:var(--ink-soft)] hover:text-[color:var(--ink)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {isLoading || !data ? (
        <LoadingRows rows={6} />
      ) : (
        <div className="min-w-0 space-y-6">
          {/* ---- 1. DASHBOARD ---- */}
          {tab === "dashboard" && (
            <div className="min-w-0 space-y-6">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  icon={Users}
                  label="Total Enquiries"
                  value={data.execSummary.totalEnquiries}
                  hint="Active & non-archived"
                  tone="muted"
                />
                <StatCard
                  icon={FileText}
                  label="Applications"
                  value={data.execSummary.applicationsReceived}
                  hint={`${data.execSummary.applicationsUnderReview} under review`}
                  tone="muted"
                />
                <StatCard
                  icon={Award}
                  label="Offers Issued"
                  value={data.execSummary.offersIssued}
                  hint={`${data.execSummary.offersAccepted} accepted`}
                  tone="signal"
                />
                <StatCard
                  icon={UserPlus}
                  label="Enrolled"
                  value={data.execSummary.enrolledCount}
                  hint={`${data.execSummary.enrolmentConversionRatePct}% conversion`}
                  tone="signal"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard
                  icon={CalendarClock}
                  label="Assessments Pending"
                  value={data.execSummary.assessmentsPending}
                  tone="muted"
                />
                <StatCard
                  icon={AlertTriangle}
                  label="Waitlisted"
                  value={data.execSummary.waitlistedApplications}
                  tone={data.execSummary.waitlistedApplications > 0 ? "ember" : "muted"}
                />
                <StatCard
                  icon={ClipboardList}
                  label="Available Seats"
                  value={data.execSummary.availableSeats}
                  hint="Approved capacity basis"
                  tone="muted"
                />
                <StatCard
                  icon={FileUp}
                  label="Missing Doc Alerts"
                  value={data.missingDocAlerts.length}
                  tone={data.missingDocAlerts.length > 0 ? "ember" : "muted"}
                />
              </div>

              <div className="grid min-w-0 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
                <SectionCard title="Campus-Wise Admissions" bodyClassName="p-0 sm:p-0">
                  <TableWrap>
                    <table className="w-full min-w-[480px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Campus</Th>
                          <Th>Enq.</Th>
                          <Th>Apps</Th>
                          <Th>Offers</Th>
                          <Th>Enrolled</Th>
                          <Th>Seats</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.execSummary.byCampus.map((c) => (
                          <tr key={c.branchId} className="border-t border-line">
                            <Td className="font-medium">{c.branchName}</Td>
                            <Td className="mono">{c.enquiries}</Td>
                            <Td className="mono">{c.applications}</Td>
                            <Td className="mono">{c.offers}</Td>
                            <Td className="mono font-semibold">{c.enrolled}</Td>
                            <Td className="mono">{c.availableSeats}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                </SectionCard>

                <SectionCard title="Enquiry Source Performance" bodyClassName="p-0 sm:p-0">
                  {data.execSummary.bySource.length === 0 ? (
                    <div className="p-6">
                      <EmptyState title="No source data yet" icon={Users} />
                    </div>
                  ) : (
                    <TableWrap>
                      <table className="w-full min-w-[360px] border-collapse text-sm">
                        <thead>
                          <tr>
                            <Th>Source</Th>
                            <Th>Enquiries</Th>
                            <Th>Applications</Th>
                            <Th>Enrolled</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.execSummary.bySource.map((s) => (
                            <tr key={s.source} className="border-t border-line">
                              <Td className="font-medium">{s.source}</Td>
                              <Td className="mono">{s.enquiries}</Td>
                              <Td className="mono">{s.applications}</Td>
                              <Td className="mono font-semibold">{s.enrolled}</Td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableWrap>
                  )}
                </SectionCard>
              </div>
            </div>
          )}

          {/* ---- 2. ENQUIRIES -> APPLICATION BRIDGE ---- */}
          {tab === "enquiries" && (
            <SectionCard
              title="Enquiries Ready for Application Conversion"
              description="Convert existing enquiry records into full applications with one click without re-entering information."
              bodyClassName="p-0 sm:p-0"
            >
              {data.enquiries.length === 0 ? (
                <div className="p-6">
                  <EmptyState title="No active enquiries" icon={Users} />
                </div>
              ) : (
                <TableWrap>
                  <table className="w-full min-w-[680px] border-collapse text-sm">
                    <thead>
                      <tr>
                        <Th>Enquiry #</Th>
                        <Th>Student</Th>
                        <Th>Grade</Th>
                        <Th>Parent</Th>
                        <Th>Source</Th>
                        <Th>Status</Th>
                        <Th>Action</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.enquiries.map((e) => {
                        const alreadyApp = data.applications.find(
                          (a) => a.source_enquiry_id === e.id,
                        );
                        return (
                          <tr key={e.id} className="border-t border-line">
                            <Td className="mono text-xs">{e.enquiry_no}</Td>
                            <Td className="font-medium">{e.student_name}</Td>
                            <Td>{e.applying_grade}</Td>
                            <Td>{e.parent_name}</Td>
                            <Td>{e.source}</Td>
                            <Td>
                              <StatusPill status="draft">{e.status}</StatusPill>
                            </Td>
                            <Td>
                              {alreadyApp ? (
                                <span className="mono text-xs text-[color:var(--ink-soft)]">
                                  {alreadyApp.application_no}
                                </span>
                              ) : canManageApps ? (
                                <GhostButton onClick={() => convertEnqMut.mutate(e.id)}>
                                  Convert to App
                                </GhostButton>
                              ) : null}
                            </Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </SectionCard>
          )}

          {/* ---- 3. APPLICATIONS (MANUAL + ONLINE PREP) ---- */}
          {tab === "applications" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              {canManageApps && (
                <SectionCard
                  title="New Application"
                  description="Manual entry or future public-portal online preparation (admin UI stays strictly internal)."
                  className="lg:col-span-2"
                >
                  <form
                    className="space-y-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveAppMut.mutate();
                    }}
                  >
                    <Field label="Submission Channel">
                      <Select
                        value={appChannel}
                        onChange={(e) => setAppChannel(e.target.value as "manual" | "online_prep")}
                      >
                        <option value="manual">Manual (Admissions Staff)</option>
                        <option value="online_prep">Online Application Prep</option>
                      </Select>
                    </Field>
                    <Field label="Applicant Student Name *">
                      <TextInput
                        value={appName}
                        onChange={(e) => setAppName(e.target.value)}
                        required
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Date of Birth">
                        <TextInput
                          type="date"
                          value={appDob}
                          onChange={(e) => setAppDob(e.target.value)}
                        />
                      </Field>
                      <Field label="Gender (optional)">
                        <Select value={appGender} onChange={(e) => setAppGender(e.target.value)}>
                          <option value="">Not specified</option>
                          <option value="Female">Female</option>
                          <option value="Male">Male</option>
                          <option value="Other">Other</option>
                        </Select>
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Grade Applied For *">
                        <TextInput
                          value={appGrade}
                          onChange={(e) => setAppGrade(e.target.value)}
                          required
                        />
                      </Field>
                      <Field label="Academic Year">
                        <TextInput value={appYear} onChange={(e) => setAppYear(e.target.value)} />
                      </Field>
                    </div>
                    <Field label="Parent / Guardian Name *">
                      <TextInput
                        value={appParentName}
                        onChange={(e) => setAppParentName(e.target.value)}
                        required
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Phone *">
                        <TextInput
                          value={appParentPhone}
                          onChange={(e) => setAppParentPhone(e.target.value)}
                          required
                        />
                      </Field>
                      <Field label="Source">
                        <Select
                          value={appSource}
                          onChange={(e) => setAppSource(e.target.value as EnquirySource)}
                        >
                          {ENQUIRY_SOURCES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                    <Field label="Email">
                      <TextInput
                        type="email"
                        value={appParentEmail}
                        onChange={(e) => setAppParentEmail(e.target.value)}
                      />
                    </Field>
                    <Field label="Previous School">
                      <TextInput
                        value={appPrevSchool}
                        onChange={(e) => setAppPrevSchool(e.target.value)}
                      />
                    </Field>
                    <Field label="Academic History">
                      <TextArea
                        value={appHistory}
                        onChange={(e) => setAppHistory(e.target.value)}
                        rows={2}
                      />
                    </Field>
                    <Field label="Address">
                      <TextInput
                        value={appAddress}
                        onChange={(e) => setAppAddress(e.target.value)}
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Emergency Contact">
                        <TextInput
                          value={appEmergName}
                          onChange={(e) => setAppEmergName(e.target.value)}
                        />
                      </Field>
                      <Field label="Emergency Phone">
                        <TextInput
                          value={appEmergPhone}
                          onChange={(e) => setAppEmergPhone(e.target.value)}
                        />
                      </Field>
                    </div>
                    <PrimaryButton
                      type="submit"
                      disabled={saveAppMut.isPending}
                      className="w-full justify-center"
                    >
                      <Plus className="h-4 w-4" /> Save Application
                    </PrimaryButton>
                  </form>
                </SectionCard>
              )}

              <SectionCard
                title="Applications Register"
                description={`${filteredApps.length} application(s)`}
                className={canManageApps ? "lg:col-span-3" : "lg:col-span-5"}
                bodyClassName="space-y-4"
              >
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <TextInput
                    placeholder="Search..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <Select value={filterYear} onChange={(e) => setFilterYear(e.target.value)}>
                    <option value="all">All Years</option>
                    <option value="2026-27">2026-27</option>
                    <option value="2027-28">2027-28</option>
                  </Select>
                  <Select value={filterGrade} onChange={(e) => setFilterGrade(e.target.value)}>
                    <option value="all">All Grades</option>
                    {distinctGrades.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </Select>
                  <Select value={filterStage} onChange={(e) => setFilterStage(e.target.value)}>
                    <option value="all">All Stages</option>
                    {ADMISSION_PIPELINE_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={filterReviewer}
                    onChange={(e) => setFilterReviewer(e.target.value)}
                  >
                    <option value="all">All Reviewers</option>
                    {distinctReviewers.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </Select>
                </div>

                {filteredApps.length === 0 ? (
                  <EmptyState
                    title="No applications yet"
                    description="Convert an enquiry or submit a manual application."
                    icon={FileText}
                  />
                ) : (
                  <TableWrap>
                    <table className="w-full min-w-[600px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>App #</Th>
                          <Th>Applicant</Th>
                          <Th>Grade</Th>
                          <Th>Channel</Th>
                          <Th>Stage</Th>
                          <Th>Reviewer</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredApps.map((a) => (
                          <tr
                            key={a.id}
                            className="cursor-pointer border-t border-line hover:bg-paper-2"
                            onClick={() => {
                              setSelectedAppId(a.id);
                              setTab("review");
                            }}
                          >
                            <Td className="mono text-xs">{a.application_no}</Td>
                            <Td className="font-medium">{a.student_name}</Td>
                            <Td>{a.applying_grade}</Td>
                            <Td className="capitalize">{a.submission_channel.replace("_", " ")}</Td>
                            <Td>
                              <StatusPill status={stageStatus(a.stage)}>{a.stage}</StatusPill>
                            </Td>
                            <Td className="text-xs">{a.assigned_reviewer_name ?? "—"}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </SectionCard>
            </div>
          )}

          {/* ---- 4. REVIEW PIPELINE ---- */}
          {tab === "review" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              <SectionCard title="Select Applicant" className="lg:col-span-2">
                {data.applications.length === 0 ? (
                  <EmptyState title="No applications" icon={ClipboardCheck} />
                ) : (
                  <div className="space-y-3">
                    <Select
                      value={activeReviewApp?.id ?? ""}
                      onChange={(e) => setSelectedAppId(e.target.value)}
                    >
                      {data.applications.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.application_no} · {a.student_name} ({a.stage})
                        </option>
                      ))}
                    </Select>
                    {activeReviewApp && (
                      <div className="space-y-2 rounded-[14px] border border-line bg-paper-2 p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold">{activeReviewApp.student_name}</span>
                          <StatusPill status={stageStatus(activeReviewApp.stage)}>
                            {activeReviewApp.stage}
                          </StatusPill>
                        </div>
                        <p className="text-[color:var(--ink-soft)]">
                          Grade {activeReviewApp.applying_grade} · {activeReviewApp.academic_year}
                        </p>
                        <p className="text-[color:var(--ink-soft)]">
                          Parent: {activeReviewApp.parent_name} ({activeReviewApp.parent_phone})
                        </p>
                        {canManageApps && (
                          <div className="space-y-2 pt-2 border-t border-line">
                            <Field label="Valid Next Stage">
                              <Select
                                value={nextStage}
                                onChange={(e) =>
                                  setNextStage(e.target.value as AdmissionPipelineStage)
                                }
                              >
                                {(DEFAULT_STAGE_TRANSITIONS[activeReviewApp.stage] ?? []).map(
                                  (st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ),
                                )}
                              </Select>
                            </Field>
                            <Field label="Remarks / Reason">
                              <TextInput
                                value={stageNote}
                                onChange={(e) => setStageNote(e.target.value)}
                              />
                            </Field>
                            <PrimaryButton
                              onClick={() => stageMut.mutate()}
                              disabled={stageMut.isPending}
                              className="w-full justify-center"
                            >
                              Advance Stage
                            </PrimaryButton>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title="Status History & Follow-Up Tasks"
                className="lg:col-span-3"
                bodyClassName="space-y-5"
              >
                {activeReviewApp ? (
                  <>
                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--ink-soft)]">
                        Stage Transition History
                      </h3>
                      <div className="space-y-2">
                        {activeReviewApp.status_history.map((h, i) => (
                          <div
                            key={i}
                            className="rounded-[10px] border border-line px-3 py-2 text-xs"
                          >
                            <span className="font-semibold">
                              {h.from_stage ?? "Start"} → {h.to_stage}
                            </span>
                            <span className="ml-2 text-[color:var(--ink-soft)]">
                              by {h.changed_by_name}
                            </span>
                            {h.note && (
                              <p className="mt-0.5 text-[color:var(--ink-soft)]">{h.note}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[color:var(--ink-soft)]">
                        Review Tasks
                      </h3>
                      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                        <TextInput
                          placeholder="Task title..."
                          value={taskTitle}
                          onChange={(e) => setTaskTitle(e.target.value)}
                        />
                        <TextInput
                          type="date"
                          value={taskDue}
                          onChange={(e) => setTaskDue(e.target.value)}
                        />
                        <GhostButton onClick={() => taskMut.mutate()}>Add Task</GhostButton>
                      </div>
                      <div className="space-y-1.5">
                        {data.tasks
                          .filter((t) => t.application_id === activeReviewApp.id)
                          .map((t) => (
                            <div
                              key={t.id}
                              className="flex items-center justify-between rounded-[10px] border border-line px-3 py-2 text-xs"
                            >
                              <div>
                                <span className="font-medium">{t.title}</span>
                                <span className="ml-2 text-[color:var(--ink-soft)]">
                                  Due {t.due_date}
                                </span>
                              </div>
                              {t.status === "open" ? (
                                <GhostButton
                                  onClick={() => {
                                    completeApplicationTask(t.id, actor);
                                    invalidate();
                                  }}
                                >
                                  Done
                                </GhostButton>
                              ) : (
                                <StatusPill status="approved">Completed</StatusPill>
                              )}
                            </div>
                          ))}
                      </div>
                    </div>
                  </>
                ) : (
                  <EmptyState title="Select an application" icon={ClipboardCheck} />
                )}
              </SectionCard>
            </div>
          )}

          {/* ---- 5. DOCUMENTS (INDEXEDDB FILE VAULT) ---- */}
          {tab === "documents" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              {canVerifyDocs && (
                <SectionCard
                  title="Upload Applicant Document"
                  description="Stored in local IndexedDB file vault."
                  className="lg:col-span-2"
                >
                  <div className="space-y-3">
                    <Field label="Application">
                      <Select value={docAppId} onChange={(e) => setDocAppId(e.target.value)}>
                        <option value="">Select application...</option>
                        {data.applications.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.application_no} · {a.student_name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Document Type">
                      <Select
                        value={docType}
                        onChange={(e) => {
                          const dt = e.target.value as AdmissionDocType;
                          setDocType(dt);
                          setDocLabel(DOC_TYPES.find((d) => d.value === dt)?.label ?? dt);
                        }}
                      >
                        {DOC_TYPES.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Label">
                      <TextInput value={docLabel} onChange={(e) => setDocLabel(e.target.value)} />
                    </Field>
                    <Field label="File">
                      <input
                        type="file"
                        onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                        className="w-full text-xs"
                      />
                    </Field>
                    <PrimaryButton
                      onClick={() => uploadDocMut.mutate()}
                      disabled={uploadDocMut.isPending}
                      className="w-full justify-center"
                    >
                      <FileUp className="h-4 w-4" /> Upload to Vault
                    </PrimaryButton>
                  </div>
                </SectionCard>
              )}

              <SectionCard
                title="Document Verification Queue"
                description={`${data.missingDocAlerts.length} missing-doc alert(s)`}
                className={canVerifyDocs ? "lg:col-span-3" : "lg:col-span-5"}
                bodyClassName="p-0 sm:p-0"
              >
                {data.documents.length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="No documents uploaded yet" icon={FileUp} />
                  </div>
                ) : (
                  <TableWrap>
                    <table className="w-full min-w-[600px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Document</Th>
                          <Th>Ver.</Th>
                          <Th>Status</Th>
                          <Th>Actions</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.documents.map((doc) => (
                          <tr key={doc.id} className="border-t border-line">
                            <Td>
                              <div className="font-medium">{doc.label}</div>
                              <div className="text-xs text-[color:var(--ink-soft)]">
                                {doc.attachment.name}
                              </div>
                              {doc.rejection_reason && (
                                <div className="text-xs text-[color:var(--ember)]">
                                  Reason: {doc.rejection_reason}
                                </div>
                              )}
                            </Td>
                            <Td className="mono">v{doc.version}</Td>
                            <Td>
                              <StatusPill
                                status={
                                  doc.verification_status === "verified"
                                    ? "approved"
                                    : doc.verification_status === "rejected"
                                      ? "declined"
                                      : "pending"
                                }
                              >
                                {doc.verification_status}
                              </StatusPill>
                            </Td>
                            <Td>
                              <div className="flex flex-wrap gap-1">
                                <GhostButton onClick={() => void handlePreviewDoc(doc)}>
                                  Download
                                </GhostButton>
                                {canVerifyDocs && doc.verification_status === "pending" && (
                                  <>
                                    <GhostButton
                                      onClick={() =>
                                        verifyDocMut.mutate({ id: doc.id, decision: "verified" })
                                      }
                                    >
                                      Verify
                                    </GhostButton>
                                    <GhostButton
                                      onClick={() => {
                                        const r =
                                          rejectReasonMap[doc.id] || "Illegible or incomplete copy";
                                        verifyDocMut.mutate({
                                          id: doc.id,
                                          decision: "rejected",
                                          reason: r,
                                        });
                                      }}
                                    >
                                      Reject
                                    </GhostButton>
                                  </>
                                )}
                              </div>
                              {canVerifyDocs && doc.verification_status === "pending" && (
                                <TextInput
                                  placeholder="Optional rejection reason..."
                                  className="mt-1"
                                  value={rejectReasonMap[doc.id] ?? ""}
                                  onChange={(e) =>
                                    setRejectReasonMap((m) => ({ ...m, [doc.id]: e.target.value }))
                                  }
                                />
                              )}
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </SectionCard>
            </div>
          )}

          {/* ---- 6 & 7. ASSESSMENTS / INTERVIEWS ---- */}
          {(tab === "assessments" || tab === "interviews") && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              {canAssess && (
                <SectionCard
                  title={
                    tab === "assessments"
                      ? "Schedule Admission Assessment"
                      : "Schedule Admission Interview"
                  }
                  description="Kept strictly separate from regular academic examinations."
                  className="lg:col-span-2"
                >
                  <div className="space-y-3">
                    <Field label="Application">
                      <Select value={asmtAppId} onChange={(e) => setAsmtAppId(e.target.value)}>
                        <option value="">Select applicant...</option>
                        {data.applications.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.application_no} · {a.student_name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Type">
                      <TextInput value={asmtType} onChange={(e) => setAsmtType(e.target.value)} />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Date">
                        <TextInput
                          type="date"
                          value={asmtDate}
                          onChange={(e) => setAsmtDate(e.target.value)}
                        />
                      </Field>
                      <Field label="Time">
                        <TextInput
                          type="time"
                          value={asmtTime}
                          onChange={(e) => setAsmtTime(e.target.value)}
                        />
                      </Field>
                    </div>
                    <Field label="Evaluator Name">
                      <TextInput
                        value={asmtEval}
                        onChange={(e) => setAsmtEval(e.target.value)}
                        placeholder="Staff evaluator"
                      />
                    </Field>
                    <Field label="Remarks">
                      <TextInput
                        value={asmtRemarks}
                        onChange={(e) => setAsmtRemarks(e.target.value)}
                      />
                    </Field>
                    <PrimaryButton
                      onClick={() =>
                        scheduleMut.mutate(tab === "assessments" ? "assessment" : "interview")
                      }
                      disabled={scheduleMut.isPending}
                      className="w-full justify-center"
                    >
                      Schedule {tab === "assessments" ? "Assessment" : "Interview"}
                    </PrimaryButton>
                  </div>
                </SectionCard>
              )}

              <SectionCard
                title={tab === "assessments" ? "Assessment Schedule" : "Interview Schedule"}
                className={canAssess ? "lg:col-span-3" : "lg:col-span-5"}
                bodyClassName="p-0 sm:p-0"
              >
                <TableWrap>
                  <table className="w-full min-w-[580px] border-collapse text-sm">
                    <thead>
                      <tr>
                        <Th>Applicant</Th>
                        <Th>Type</Th>
                        <Th>Date / Time</Th>
                        <Th>Status</Th>
                        <Th>Actions</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.assessments
                        .filter(
                          (x) => x.kind === (tab === "assessments" ? "assessment" : "interview"),
                        )
                        .map((x) => {
                          const app = data.applications.find((a) => a.id === x.application_id);
                          return (
                            <tr key={x.id} className="border-t border-line">
                              <Td className="font-medium">
                                {app?.student_name ?? x.application_id}
                              </Td>
                              <Td>{x.assessment_type}</Td>
                              <Td className="mono text-xs">
                                {x.scheduled_date} {x.scheduled_time}
                              </Td>
                              <Td>
                                <StatusPill
                                  status={
                                    x.status === "completed"
                                      ? "approved"
                                      : x.status === "cancelled"
                                        ? "declined"
                                        : "scheduled"
                                  }
                                >
                                  {x.outcome && x.outcome !== "pending" ? x.outcome : x.status}
                                </StatusPill>
                              </Td>
                              <Td>
                                {canAssess && x.status !== "cancelled" && (
                                  <div className="flex flex-wrap gap-1">
                                    <GhostButton
                                      onClick={() =>
                                        outcomeMut.mutate({ id: x.id, outcome: "recommended" })
                                      }
                                    >
                                      Recommend
                                    </GhostButton>
                                    <GhostButton
                                      onClick={() =>
                                        outcomeMut.mutate({ id: x.id, outcome: "hold" })
                                      }
                                    >
                                      Hold
                                    </GhostButton>
                                    <GhostButton
                                      onClick={() => {
                                        rescheduleAssessment(
                                          {
                                            assessmentId: x.id,
                                            newDate: todayIso(),
                                            newTime: "11:30",
                                            reason: "Rescheduled",
                                          },
                                          actor,
                                        );
                                        invalidate();
                                      }}
                                    >
                                      Resched
                                    </GhostButton>
                                    <GhostButton
                                      onClick={() => {
                                        cancelAssessment(x.id, "Cancelled by staff", actor);
                                        invalidate();
                                      }}
                                    >
                                      Cancel
                                    </GhostButton>
                                  </div>
                                )}
                              </Td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </TableWrap>
              </SectionCard>
            </div>
          )}

          {/* ---- 8. SEAT CAPACITY ---- */}
          {tab === "capacity" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              {canCapacity && (
                <SectionCard
                  title="Configure Approved Capacity"
                  description="Do not invent capacity figures. Leave 0 until approved."
                  className="lg:col-span-2"
                >
                  <div className="space-y-3">
                    <Field label="Grade">
                      <TextInput value={capGrade} onChange={(e) => setCapGrade(e.target.value)} />
                    </Field>
                    <Field label="Academic Year">
                      <TextInput value={capYear} onChange={(e) => setCapYear(e.target.value)} />
                    </Field>
                    <Field label="Approved Capacity">
                      <TextInput
                        type="number"
                        min="0"
                        value={capValue}
                        onChange={(e) => setCapValue(e.target.value)}
                      />
                    </Field>
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={capApproved}
                        onChange={(e) => setCapApproved(e.target.checked)}
                      />
                      Approved by school leadership
                    </label>
                    <PrimaryButton
                      onClick={() => capMut.mutate()}
                      className="w-full justify-center"
                    >
                      Save Capacity
                    </PrimaryButton>
                  </div>
                </SectionCard>
              )}

              <SectionCard
                title="Live Seat Availability"
                className={canCapacity ? "lg:col-span-3" : "lg:col-span-5"}
                bodyClassName="p-0 sm:p-0"
              >
                {data.seatAvailability.length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="No seat capacities configured yet" icon={ClipboardList} />
                  </div>
                ) : (
                  <TableWrap>
                    <table className="w-full min-w-[600px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Grade</Th>
                          <Th>Approved</Th>
                          <Th>Enrolled</Th>
                          <Th>Confirmed</Th>
                          <Th>Pending</Th>
                          <Th>Waitlist</Th>
                          <Th>Available</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.seatAvailability.map((r) => (
                          <tr
                            key={`${r.branchId}-${r.academicYear}-${r.grade}`}
                            className="border-t border-line"
                          >
                            <Td className="font-medium">{r.grade}</Td>
                            <Td className="mono">{r.approvedCapacity}</Td>
                            <Td className="mono">{r.existingEnrolled}</Td>
                            <Td className="mono">{r.confirmedAdmissions}</Td>
                            <Td className="mono">{r.pendingApplications}</Td>
                            <Td className="mono">{r.waitlistedCount}</Td>
                            <Td className="mono font-semibold">{r.availableSeats}</Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </SectionCard>
            </div>
          )}

          {/* ---- 9. OFFERS ---- */}
          {tab === "offers" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-5 [&>*]:min-w-0">
              {canDecide && (
                <SectionCard
                  title="Issue Admission Offer"
                  description="Uses configurable offer template. Pending legal review."
                  className="lg:col-span-2"
                >
                  <div className="space-y-3">
                    <Field label="Application">
                      <Select value={offerAppId} onChange={(e) => setOfferAppId(e.target.value)}>
                        <option value="">Select applicant...</option>
                        {data.applications.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.application_no} · {a.student_name} ({a.stage})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Acceptance Deadline">
                      <TextInput
                        type="date"
                        value={offerDeadline}
                        onChange={(e) => setOfferDeadline(e.target.value)}
                      />
                    </Field>
                    <Field label="Decision Note">
                      <TextInput value={offerNote} onChange={(e) => setOfferNote(e.target.value)} />
                    </Field>
                    <PrimaryButton
                      onClick={() => offerMut.mutate({ appId: offerAppId })}
                      className="w-full justify-center"
                    >
                      Issue Offer
                    </PrimaryButton>
                    <GhostButton
                      onClick={() => {
                        const n = expireOverdueOffers();
                        toast.success(`Expired ${n} overdue offer(s).`);
                        invalidate();
                      }}
                      className="w-full justify-center"
                    >
                      Check & Expire Overdue Offers
                    </GhostButton>
                  </div>
                </SectionCard>
              )}

              <SectionCard
                title="Offer Register"
                className={canDecide ? "lg:col-span-3" : "lg:col-span-5"}
                bodyClassName="p-0 sm:p-0"
              >
                {data.offers.length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="No offers issued yet" icon={Award} />
                  </div>
                ) : (
                  <TableWrap>
                    <table className="w-full min-w-[600px] border-collapse text-sm">
                      <thead>
                        <tr>
                          <Th>Offer #</Th>
                          <Th>Grade</Th>
                          <Th>Deadline</Th>
                          <Th>Status</Th>
                          <Th>Actions</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.offers.map((o) => (
                          <tr key={o.id} className="border-t border-line">
                            <Td className="mono text-xs">{o.offer_no}</Td>
                            <Td>{o.grade}</Td>
                            <Td className="mono text-xs">{o.acceptance_deadline}</Td>
                            <Td>
                              <StatusPill
                                status={
                                  o.status === "accepted"
                                    ? "approved"
                                    : o.status === "expired" || o.status === "declined"
                                      ? "declined"
                                      : "pending"
                                }
                              >
                                {o.status}
                              </StatusPill>
                            </Td>
                            <Td>
                              <div className="flex flex-wrap gap-1">
                                <GhostButton
                                  onClick={() =>
                                    triggerOfferDownload(`${o.offer_no}.txt`, o.template_snapshot)
                                  }
                                >
                                  Download
                                </GhostButton>
                                {canDecide &&
                                  (o.status === "issued" || o.status === "waitlist_promoted") && (
                                    <>
                                      <GhostButton
                                        onClick={() =>
                                          offerRespMut.mutate({
                                            offerId: o.id,
                                            response: "accepted",
                                          })
                                        }
                                      >
                                        Accept
                                      </GhostButton>
                                      <GhostButton
                                        onClick={() =>
                                          offerRespMut.mutate({
                                            offerId: o.id,
                                            response: "declined",
                                          })
                                        }
                                      >
                                        Decline
                                      </GhostButton>
                                      <GhostButton
                                        onClick={() =>
                                          offerRespMut.mutate({
                                            offerId: o.id,
                                            response: "withdrawn",
                                          })
                                        }
                                      >
                                        Withdraw
                                      </GhostButton>
                                    </>
                                  )}
                              </div>
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableWrap>
                )}
              </SectionCard>
            </div>
          )}

          {/* ---- 10. CONFIRMED & ENROL ---- */}
          {tab === "enrol" && (
            <SectionCard
              title="Convert Confirmed Applicant to Student Management"
              description="Transfers verified documents metadata, re-links pre-enrolment Finance obligations, prevents duplicate students, and never auto-allocates transport."
            >
              <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Application">
                  <Select value={enrolAppId} onChange={(e) => setEnrolAppId(e.target.value)}>
                    <option value="">Select applicant...</option>
                    {data.applications
                      .filter((a) => !a.converted_student_id)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.application_no} · {a.student_name} ({a.stage})
                        </option>
                      ))}
                  </Select>
                </Field>
                <Field label="Target Class & Section">
                  <Select value={enrolClassId} onChange={(e) => setEnrolClassId(e.target.value)}>
                    <option value="">Select class...</option>
                    {data.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        Grade {c.grade}-{c.section} ({c.academic_year ?? "2026-27"})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Student Admission No (optional)">
                  <TextInput
                    value={enrolAdmNo}
                    onChange={(e) => setEnrolAdmNo(e.target.value)}
                    placeholder="Auto-generate"
                  />
                </Field>
                <div className="flex items-end">
                  {canEnrol && (
                    <PrimaryButton
                      onClick={() => enrolMut.mutate()}
                      disabled={!enrolAppId || !enrolClassId || enrolMut.isPending}
                      className="w-full justify-center"
                    >
                      <UserPlus className="h-4 w-4" /> Enrol Student
                    </PrimaryButton>
                  )}
                </div>
              </div>
              {duplicateStudentMatches.length > 0 && (
                <div className="mt-4 rounded-[12px] border border-[color:var(--ember)]/40 bg-[color:var(--ember)]/10 p-3 text-xs">
                  <p className="font-semibold text-[color:var(--ember)]">
                    Potential duplicate student detected: {duplicateStudentMatches[0]!.full_name} (
                    {duplicateStudentMatches[0]!.admission_no})
                  </p>
                  <label className="mt-1 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={enrolOverrideDup}
                      onChange={(e) => setEnrolOverrideDup(e.target.checked)}
                    />
                    Authorize creating a separate student record
                  </label>
                </div>
              )}
            </SectionCard>
          )}

          {/* ---- 11. WAITLIST ---- */}
          {tab === "waitlist" && (
            <SectionCard title="Waitlisted Applications" bodyClassName="p-0 sm:p-0">
              {data.applications.filter((a) => a.stage === "Waitlisted").length === 0 ? (
                <div className="p-6">
                  <EmptyState title="Waitlist is empty" icon={CheckCircle2} />
                </div>
              ) : (
                <TableWrap>
                  <table className="w-full min-w-[540px] border-collapse text-sm">
                    <thead>
                      <tr>
                        <Th>App #</Th>
                        <Th>Applicant</Th>
                        <Th>Grade</Th>
                        <Th>Action</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.applications
                        .filter((a) => a.stage === "Waitlisted")
                        .map((a) => (
                          <tr key={a.id} className="border-t border-line">
                            <Td className="mono text-xs">{a.application_no}</Td>
                            <Td className="font-medium">{a.student_name}</Td>
                            <Td>{a.applying_grade}</Td>
                            <Td>
                              {canDecide && (
                                <GhostButton
                                  onClick={() =>
                                    offerMut.mutate({ appId: a.id, fromWaitlist: true })
                                  }
                                >
                                  Promote to Offer
                                </GhostButton>
                              )}
                            </Td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </TableWrap>
              )}
            </SectionCard>
          )}

          {/* ---- 12. FEES & REPORTS ---- */}
          {tab === "fees" && (
            <div className="min-w-0 space-y-6">
              <div className="grid min-w-0 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
                {canFees && (
                  <SectionCard
                    title="Configure Admission Fee Rule"
                    description="Do not invent school fee amounts. Posts directly to central Finance ledger."
                  >
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Type">
                          <Select
                            value={feeType}
                            onChange={(e) => setFeeType(e.target.value as AdmissionFeeType)}
                          >
                            <option value="application">Application Fee</option>
                            <option value="registration">Registration Fee</option>
                            <option value="admission">Admission Fee</option>
                            <option value="other">Other</option>
                          </Select>
                        </Field>
                        <Field label="Amount (INR)">
                          <TextInput
                            type="number"
                            min="0"
                            value={feeAmount}
                            onChange={(e) => setFeeAmount(e.target.value)}
                          />
                        </Field>
                      </div>
                      <Field label="Label">
                        <TextInput
                          value={feeLabel}
                          onChange={(e) => setFeeLabel(e.target.value)}
                          placeholder="e.g. Admission Fee"
                        />
                      </Field>
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={feeApproved}
                          onChange={(e) => setFeeApproved(e.target.checked)}
                        />
                        School-approved fee rule
                      </label>
                      <PrimaryButton
                        onClick={() => feeCfgMut.mutate()}
                        className="w-full justify-center"
                      >
                        Save Fee Rule
                      </PrimaryButton>
                    </div>
                  </SectionCard>
                )}

                {canFees && (
                  <SectionCard title="Post Obligation to Central Finance Ledger">
                    <div className="space-y-3">
                      <Field label="Application">
                        <Select
                          value={feeTargetAppId}
                          onChange={(e) => setFeeTargetAppId(e.target.value)}
                        >
                          <option value="">Select applicant...</option>
                          {data.applications.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.application_no} · {a.student_name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Approved Fee Rule">
                        <Select
                          value={feeTargetCfgId}
                          onChange={(e) => setFeeTargetCfgId(e.target.value)}
                        >
                          <option value="">Select fee rule...</option>
                          {data.feeConfigs
                            .filter((f) => f.school_approved)
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.label} (INR {f.amount_inr})
                              </option>
                            ))}
                        </Select>
                      </Field>
                      <PrimaryButton
                        onClick={() => feeOblMut.mutate()}
                        disabled={!feeTargetAppId || !feeTargetCfgId}
                        className="w-full justify-center"
                      >
                        Post to Central Finance Ledger
                      </PrimaryButton>
                      {feeTargetAppId && (
                        <div className="rounded-[10px] border border-line bg-paper-2 p-2.5 text-xs">
                          Billed: INR {getApplicationFeeSummary(feeTargetAppId).totalBilled} · Paid:
                          INR {getApplicationFeeSummary(feeTargetAppId).totalPaid} · Outstanding:
                          INR {getApplicationFeeSummary(feeTargetAppId).totalOutstanding}
                        </div>
                      )}
                    </div>
                  </SectionCard>
                )}
              </div>

              <SectionCard
                title="Admissions Reports (12 CSV Exports)"
                description="All exports derive directly from persisted records with CSV formula protection."
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {ADMISSIONS_REPORT_CATALOG.map((r) => (
                    <div
                      key={r.key}
                      className="flex flex-col justify-between rounded-[14px] border border-line bg-paper-2 p-4"
                    >
                      <div>
                        <h3 className="text-sm font-semibold">{r.title}</h3>
                        <p className="mt-1 text-xs text-[color:var(--ink-soft)]">{r.description}</p>
                      </div>
                      {canReports && (
                        <GhostButton
                          onClick={() => handleExportCsv(r.key)}
                          className="mt-3 justify-center"
                        >
                          <Download className="h-3.5 w-3.5" /> Export CSV
                        </GhostButton>
                      )}
                    </div>
                  ))}
                </div>
              </SectionCard>
            </div>
          )}

          {/* ---- 13. CONFIG & COMMS ---- */}
          {tab === "config" && (
            <div className="grid min-w-0 gap-6 lg:grid-cols-2 [&>*]:min-w-0">
              {canConfig && (
                <SectionCard
                  title="Admissions Policy Configuration"
                  description="Unapproved defaults until explicitly signed off by school leadership."
                >
                  <div className="space-y-3 text-xs">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cfgApproved}
                        onChange={(e) => setCfgApproved(e.target.checked)}
                      />{" "}
                      School-approved configuration
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cfgReqAsmt}
                        onChange={(e) => setCfgReqAsmt(e.target.checked)}
                      />{" "}
                      Require entrance assessment by default
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cfgReqIntv}
                        onChange={(e) => setCfgReqIntv(e.target.checked)}
                      />{" "}
                      Require interview by default
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cfgEnforceCap}
                        onChange={(e) => setCfgEnforceCap(e.target.checked)}
                      />{" "}
                      Enforce seat capacity on confirmation/enrolment
                    </label>
                    <Field label="Default Offer Validity (days)">
                      <TextInput
                        type="number"
                        min="1"
                        value={cfgValidity}
                        onChange={(e) => setCfgValidity(e.target.value)}
                      />
                    </Field>
                    <Field label="Offer Letter Template (placeholders: {{offer_no}}, {{student_name}}, {{grade}}, {{acceptance_deadline}})">
                      <TextArea
                        value={cfgTemplate}
                        onChange={(e) => setCfgTemplate(e.target.value)}
                        rows={4}
                      />
                    </Field>
                    <PrimaryButton
                      onClick={() => cfgMut.mutate()}
                      className="w-full justify-center"
                    >
                      Save Policy Config
                    </PrimaryButton>
                  </div>
                </SectionCard>
              )}

              <div className="min-w-0 space-y-6">
                {canConfig && (
                  <SectionCard title="Configurable Document Requirements">
                    <div className="space-y-2 mb-3">
                      {data.documentRequirements.map((r) => (
                        <div
                          key={r.id}
                          className="flex items-center justify-between rounded-[10px] border border-line px-3 py-1.5 text-xs"
                        >
                          <span>{r.label}</span>
                          <StatusPill status={r.required ? "pending" : "draft"}>
                            {r.required ? "Required" : "Optional"}
                          </StatusPill>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Select
                        value={reqDocType}
                        onChange={(e) => setReqDocType(e.target.value as AdmissionDocType)}
                      >
                        {DOC_TYPES.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </Select>
                      <TextInput
                        placeholder="Label..."
                        value={reqDocLabel}
                        onChange={(e) => setReqDocLabel(e.target.value)}
                      />
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={reqDocMandatory}
                          onChange={(e) => setReqDocMandatory(e.target.checked)}
                        />
                        Mark required
                      </label>
                      <GhostButton onClick={() => docReqMut.mutate()}>Add Rule</GhostButton>
                    </div>
                  </SectionCard>
                )}

                <SectionCard
                  title="Prepared Communications (Local Only)"
                  description="External SMS/Email/WhatsApp gateways are NOT connected. Notices are saved as prepared_local drafts."
                >
                  <div className="space-y-2">
                    <Select value={commAppId} onChange={(e) => setCommAppId(e.target.value)}>
                      <option value="">Select applicant...</option>
                      {data.applications.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.application_no} · {a.student_name}
                        </option>
                      ))}
                    </Select>
                    <div className="grid grid-cols-2 gap-2">
                      <Select
                        value={commEvent}
                        onChange={(e) =>
                          setCommEvent(e.target.value as AdmissionCommunicationEvent)
                        }
                      >
                        <option value="enquiry_acknowledgement">Enquiry Acknowledgement</option>
                        <option value="application_submitted">Application Submitted</option>
                        <option value="missing_document">Missing Document</option>
                        <option value="assessment_scheduled">Assessment Scheduled</option>
                        <option value="interview_scheduled">Interview Scheduled</option>
                        <option value="admission_decision">Admission Decision</option>
                        <option value="offer_reminder">Offer Reminder</option>
                        <option value="fee_reminder">Fee Reminder</option>
                        <option value="enrolment_confirmation">Enrolment Confirmation</option>
                      </Select>
                      <Select
                        value={commChannel}
                        onChange={(e) =>
                          setCommChannel(e.target.value as "in_app" | "email" | "sms" | "whatsapp")
                        }
                      >
                        <option value="email">Email (prepared_local)</option>
                        <option value="sms">SMS (prepared_local)</option>
                        <option value="whatsapp">WhatsApp (prepared_local)</option>
                        <option value="in_app">In-App Log</option>
                      </Select>
                    </div>
                    <TextArea
                      value={commBody}
                      onChange={(e) => setCommBody(e.target.value)}
                      rows={2}
                      placeholder="Message draft..."
                    />
                    <PrimaryButton
                      onClick={() => commMut.mutate()}
                      className="w-full justify-center"
                    >
                      <Mail className="h-4 w-4" /> Prepare Notice Locally
                    </PrimaryButton>
                    <p className="text-[11px] text-[color:var(--ink-soft)]">
                      Prepared log entries: {data.communications.length}
                    </p>
                  </div>
                </SectionCard>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
