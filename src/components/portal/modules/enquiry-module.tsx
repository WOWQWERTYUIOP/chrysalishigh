import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  Archive,
  ArrowUpDown,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Edit3,
  History,
  Lock,
  MessageSquarePlus,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  UserCheck,
  UserCog,
  UserPlus,
  X,
} from "lucide-react";
import { erpRepo } from "@/lib/storage/repository";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { DEFAULT_SCHOOL_TIMEZONE, getTodayInTimeZone } from "@/lib/date-timezone";
import {
  addEnquiryFollowUpRecord,
  admQk,
  archiveOrCloseEnquiry,
  completeFollowUpRecord,
  convertEnquiryToStudent,
  findDuplicateEnquiries,
  getAdmissionsAnalytics,
  listAdmissionStages,
  listAdmissionsAuditLogs,
  listEnquiriesFiltered,
  listEnquiryInteractions,
  listFollowUpsCategorized,
  saveAdmissionStages,
  saveEnquiryRecord,
  type DateFilterOperator,
} from "@/lib/admissions-api";
import { exportRowsToCsv, listAllBranchClasses } from "@/lib/staff-teacher-api";
import type {
  AdmissionEnquiry,
  AdmissionStageConfig,
  EnquirySource,
  EnquiryStatus,
} from "@/lib/storage/types";
import {
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  Td,
  TextArea,
  TextInput,
  Th,
  useEscapeKey,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

const SOURCES: EnquirySource[] = [
  "Walk-in",
  "Website",
  "Referral",
  "Phone",
  "Telephone",
  "Existing Parent",
  "School Event",
  "Other",
];

const FOLLOWUP_MODES = ["Call", "Campus Visit", "Email", "Message"] as const;
const ACADEMIC_YEARS = ["2026-27", "2027-28", "2025-26"] as const;

type WorkspaceTab = "register" | "followups" | "analytics" | "stages" | "audit";
type FollowUpBucket = "today" | "upcoming" | "overdue" | "completed" | "history" | "counsellor";

export function EnquiryModule() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();
  const canManage = hasRolePermission(roles, "manage_enquiries");
  const canConvert =
    hasRolePermission(roles, "manage_students_master") ||
    roles.includes("campus_admin") ||
    roles.includes("system_admin");
  const canConfigureStages =
    hasRolePermission(roles, "manage_permissions") ||
    roles.includes("campus_admin") ||
    roles.includes("system_admin");

  const defaultBranchId = profile?.campus_id ?? accessibleBranches[0]?.id ?? "";
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>(
    accessibleBranches.length > 1 ? "all" : defaultBranchId,
  );
  const effectiveBranchForFilter =
    selectedBranchFilter === "all" && accessibleBranches.length <= 1
      ? defaultBranchId
      : selectedBranchFilter;

  const [tab, setTab] = useState<WorkspaceTab>("register");
  const [fuBucket, setFuBucket] = useState<FollowUpBucket>("today");
  const [academicYear, setAcademicYear] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [gradeFilter, setGradeFilter] = useState<string>("all");
  const [counsellorFilter, setCounsellorFilter] = useState<string>("all");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [dateOp, setDateOp] = useState<DateFilterOperator>("all");
  const [dateVal, setDateVal] = useState<string>("");
  const [dateEnd, setDateEnd] = useState<string>("");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<
    "enquiry_date" | "student_name" | "applying_grade" | "next_followup_date" | "status"
  >("enquiry_date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10);
  const [reassignDraft, setReassignDraft] = useState("");

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["admissions"] });
    });
  }, [qc]);

  useEffect(() => {
    setPage(1);
  }, [
    effectiveBranchForFilter,
    academicYear,
    statusFilter,
    sourceFilter,
    gradeFilter,
    counsellorFilter,
    includeArchived,
    dateOp,
    dateVal,
    dateEnd,
    search,
  ]);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingEnquiry, setEditingEnquiry] = useState<AdmissionEnquiry | null>(null);
  const [formBranchId, setFormBranchId] = useState(defaultBranchId);
  const [studentName, setStudentName] = useState("");
  const [applyingGrade, setApplyingGrade] = useState("Class I");
  const [parentName, setParentName] = useState("");
  const [parentPhone, setParentPhone] = useState("");
  const [parentEmail, setParentEmail] = useState("");
  const [source, setSource] = useState<EnquirySource>("Walk-in");
  const [enquiryDate, setEnquiryDate] = useState(
    () => getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso,
  );
  const [enqYear, setEnqYear] = useState("2026-27");
  const [assignedTo, setAssignedTo] = useState(profile?.full_name ?? "Admissions Counsellor");
  const [enqStatus, setEnqStatus] = useState<EnquiryStatus>("Enquiry Received");
  const [nextFollowupForm, setNextFollowupForm] = useState("");
  const [previousSchool, setPreviousSchool] = useState("");
  const [notes, setNotes] = useState("");
  const [allowDupOverride, setAllowDupOverride] = useState(false);

  // Selected enquiry drawer
  const [selectedEnquiry, setSelectedEnquiry] = useState<AdmissionEnquiry | null>(null);
  const [fuMode, setFuMode] = useState<(typeof FOLLOWUP_MODES)[number]>("Call");
  const [fuDate, setFuDate] = useState(() => getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso);
  const [fuTime, setFuTime] = useState("10:30");
  const [fuNextDate, setFuNextDate] = useState("");
  const [fuStatusAfter, setFuStatusAfter] = useState<EnquiryStatus>("Follow-up Scheduled");
  const [fuOutcome, setFuOutcome] = useState("");
  const [fuSummary, setFuSummary] = useState("");

  // Conversion modal
  const [convertTarget, setConvertTarget] = useState<AdmissionEnquiry | null>(null);
  const [convertClassId, setConvertClassId] = useState("");
  const [convertAdmNo, setConvertAdmNo] = useState("");
  const [convertDob, setConvertDob] = useState("");
  const [convertGender, setConvertGender] = useState("Female");
  const [convertHouse, setConvertHouse] = useState("Challengers");

  // Stage config draft
  const [stageDrafts, setStageDrafts] = useState<AdmissionStageConfig[] | null>(null);

  useEscapeKey(Boolean(convertTarget) || editorOpen, () => {
    if (convertTarget) setConvertTarget(null);
    else if (editorOpen) setEditorOpen(false);
  });

  const stagesQ = useQuery({
    queryKey: admQk.stages(),
    enabled: canManage,
    queryFn: () => listAdmissionStages(),
  });

  const enquiriesQ = useQuery({
    queryKey: [
      ...admQk.enquiries(effectiveBranchForFilter),
      academicYear,
      statusFilter,
      sourceFilter,
      gradeFilter,
      counsellorFilter,
      includeArchived,
      dateOp,
      dateVal,
      dateEnd,
      search,
    ],
    enabled: canManage,
    queryFn: () =>
      listEnquiriesFiltered({
        userId: user?.id,
        roles,
        branchId: effectiveBranchForFilter,
        academicYear,
        status: statusFilter,
        source: sourceFilter,
        applyingGrade: gradeFilter,
        counsellor: counsellorFilter,
        includeArchived,
        dateOp,
        dateVal,
        dateEnd,
        search,
      }),
  });

  const allUnfilteredQ = useQuery({
    queryKey: [...admQk.enquiries(effectiveBranchForFilter), "all-for-facets"],
    enabled: canManage,
    queryFn: () =>
      listEnquiriesFiltered({
        userId: user?.id,
        roles,
        branchId: effectiveBranchForFilter,
        includeArchived: true,
      }),
  });

  const fuQueueQ = useQuery({
    queryKey: [...admQk.followups(effectiveBranchForFilter), counsellorFilter],
    enabled: canManage,
    queryFn: () =>
      listFollowUpsCategorized({
        userId: user?.id,
        roles,
        branchId: effectiveBranchForFilter,
        counsellor: counsellorFilter,
      }),
  });

  const analyticsQ = useQuery({
    queryKey: admQk.analytics(effectiveBranchForFilter, academicYear),
    enabled: canManage,
    queryFn: () =>
      getAdmissionsAnalytics({
        userId: user?.id,
        roles,
        branchId: effectiveBranchForFilter,
        academicYear,
      }),
  });

  const interactionsQ = useQuery({
    queryKey: admQk.interactions(selectedEnquiry?.id),
    enabled: canManage && Boolean(selectedEnquiry?.id),
    queryFn: () =>
      listEnquiryInteractions({
        enquiryId: selectedEnquiry!.id,
        userId: user?.id,
        roles,
      }),
  });

  const auditQ = useQuery({
    queryKey: admQk.audit(effectiveBranchForFilter),
    enabled: canManage && tab === "audit",
    queryFn: () =>
      listAdmissionsAuditLogs({
        userId: user?.id,
        roles,
        branchId: effectiveBranchForFilter,
      }),
  });

  const stages = useMemo(() => stagesQ.data ?? [], [stagesQ.data]);
  const activeStageLabels = useMemo(
    () => stages.filter((s) => s.active).map((s) => s.key),
    [stages],
  );
  const enquiries = useMemo(() => {
    const list = [...(enquiriesQ.data ?? [])];
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "enquiry_date") {
        cmp = a.enquiry_date.localeCompare(b.enquiry_date);
      } else if (sortKey === "student_name") {
        cmp = a.student_name.localeCompare(b.student_name);
      } else if (sortKey === "applying_grade") {
        cmp = a.applying_grade.localeCompare(b.applying_grade);
      } else if (sortKey === "next_followup_date") {
        cmp = (a.next_followup_date ?? "9999-12-31").localeCompare(
          b.next_followup_date ?? "9999-12-31",
        );
      } else {
        cmp = a.status.localeCompare(b.status);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return list;
  }, [enquiriesQ.data, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(enquiries.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedEnquiries = useMemo(
    () => enquiries.slice((safePage - 1) * pageSize, safePage * pageSize),
    [enquiries, safePage, pageSize],
  );

  const toggleSort = (
    key: "enquiry_date" | "student_name" | "applying_grade" | "next_followup_date" | "status",
  ) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "enquiry_date" ? "desc" : "asc");
    }
    setPage(1);
  };

  const facetSource = allUnfilteredQ.data ?? enquiries;
  const fuQueue = fuQueueQ.data;
  const analytics = analyticsQ.data;

  const gradeFacets = useMemo(
    () => Array.from(new Set(facetSource.map((e) => e.applying_grade))).sort(),
    [facetSource],
  );
  const counsellorFacets = useMemo(
    () => Array.from(new Set(facetSource.map((e) => e.assigned_to).filter(Boolean))).sort(),
    [facetSource],
  );

  const dupWarning = useMemo(() => {
    if (!editorOpen || !formBranchId) return [];
    if (!studentName.trim() && !parentPhone.trim()) return [];
    return findDuplicateEnquiries({
      id: editingEnquiry?.id,
      branch_id: formBranchId,
      student_name: studentName,
      parent_name: parentName,
      parent_phone: parentPhone,
      parent_email: parentEmail,
    });
  }, [
    editorOpen,
    editingEnquiry?.id,
    formBranchId,
    studentName,
    parentName,
    parentPhone,
    parentEmail,
  ]);

  const convertClasses = useMemo(() => {
    if (!convertTarget) return [];
    return listAllBranchClasses({ userId: user?.id, branchId: convertTarget.branch_id });
  }, [convertTarget, user?.id]);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["admissions"] });
    void qc.invalidateQueries({ queryKey: ["st"] });
  };

  const openCreateModal = () => {
    setEditingEnquiry(null);
    setFormBranchId(
      effectiveBranchForFilter && effectiveBranchForFilter !== "all"
        ? effectiveBranchForFilter
        : defaultBranchId,
    );
    setStudentName("");
    setApplyingGrade("Class I");
    setParentName("");
    setParentPhone("");
    setParentEmail("");
    setSource("Walk-in");
    setEnquiryDate(getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso);
    setEnqYear("2026-27");
    setAssignedTo(profile?.full_name ?? "Campus Admin");
    setEnqStatus(activeStageLabels[0] ?? "Enquiry Received");
    setNextFollowupForm("");
    setPreviousSchool("");
    setNotes("");
    setAllowDupOverride(false);
    setEditorOpen(true);
  };

  const openEditModal = (enq: AdmissionEnquiry) => {
    setEditingEnquiry(enq);
    setFormBranchId(enq.branch_id);
    setStudentName(enq.student_name);
    setApplyingGrade(enq.applying_grade);
    setParentName(enq.parent_name);
    setParentPhone(enq.parent_phone);
    setParentEmail(enq.parent_email);
    setSource(enq.source);
    setEnquiryDate(enq.enquiry_date);
    setEnqYear(enq.academic_year);
    setAssignedTo(enq.assigned_to);
    setEnqStatus(enq.status);
    setNextFollowupForm(enq.next_followup_date ?? "");
    setPreviousSchool(enq.previous_school ?? "");
    setNotes(enq.notes);
    setAllowDupOverride(true);
    setEditorOpen(true);
  };

  const saveEnquiryMut = useMutation({
    mutationFn: async () =>
      saveEnquiryRecord(
        {
          id: editingEnquiry?.id,
          branch_id: formBranchId,
          academic_year: enqYear,
          student_name: studentName,
          applying_grade: applyingGrade,
          parent_name: parentName,
          parent_phone: parentPhone,
          parent_email: parentEmail,
          source,
          enquiry_date: enquiryDate,
          status: enqStatus,
          assigned_to: assignedTo,
          next_followup_date: nextFollowupForm || null,
          previous_school: previousSchool || null,
          notes,
          allowDuplicate: allowDupOverride,
        },
        { userId: user?.id, roles },
      ),
    onSuccess: (saved) => {
      toast.success(
        editingEnquiry
          ? `Updated enquiry ${saved.enquiry_no}`
          : `Logged enquiry ${saved.enquiry_no}`,
      );
      setEditorOpen(false);
      if (selectedEnquiry?.id === saved.id) setSelectedEnquiry(saved);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const followUpMut = useMutation({
    mutationFn: async () => {
      if (!selectedEnquiry) throw new Error("Select an enquiry first.");
      if (!fuSummary.trim()) throw new Error("Enter a follow-up summary.");
      return addEnquiryFollowUpRecord(
        {
          enquiry_id: selectedEnquiry.id,
          branch_id: selectedEnquiry.branch_id,
          followup_date: fuDate,
          followup_time: fuTime || null,
          next_followup_date: fuNextDate || null,
          mode: fuMode,
          summary: fuSummary.trim(),
          outcome: fuOutcome.trim() || null,
          status_after: fuStatusAfter,
          recorded_by: profile?.full_name ?? "Admissions Counsellor",
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: () => {
      toast.success("Follow-up logged & enquiry updated");
      setFuSummary("");
      setFuOutcome("");
      setFuNextDate("");
      invalidateAll();
      if (selectedEnquiry) {
        const latest = listEnquiriesFiltered({
          userId: user?.id,
          roles,
          branchId: effectiveBranchForFilter,
          includeArchived: true,
        }).find((x) => x.id === selectedEnquiry.id);
        if (latest) setSelectedEnquiry(latest);
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const completeFuMut = useMutation({
    mutationFn: async (followupId: string) =>
      completeFollowUpRecord(
        { followupId, outcome: "Completed by staff" },
        { userId: user?.id, roles },
      ),
    onSuccess: () => {
      toast.success("Follow-up marked completed");
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const archiveMut = useMutation({
    mutationFn: async (opts: { enquiryId: string; mode: "archive" | "close" | "reopen" }) =>
      archiveOrCloseEnquiry(opts, { userId: user?.id, roles }),
    onSuccess: (updated) => {
      toast.success(`Enquiry ${updated.enquiry_no} updated`);
      if (selectedEnquiry?.id === updated.id) setSelectedEnquiry(updated);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const reassignMut = useMutation({
    mutationFn: async () => {
      if (!selectedEnquiry) throw new Error("Select an enquiry first.");
      const nextCounsellor = reassignDraft.trim();
      if (!nextCounsellor) throw new Error("Enter a counsellor name.");
      return saveEnquiryRecord(
        {
          id: selectedEnquiry.id,
          branch_id: selectedEnquiry.branch_id,
          academic_year: selectedEnquiry.academic_year,
          student_name: selectedEnquiry.student_name,
          applying_grade: selectedEnquiry.applying_grade,
          parent_name: selectedEnquiry.parent_name,
          parent_phone: selectedEnquiry.parent_phone,
          parent_email: selectedEnquiry.parent_email,
          source: selectedEnquiry.source,
          enquiry_date: selectedEnquiry.enquiry_date,
          status: selectedEnquiry.status,
          assigned_to: nextCounsellor,
          next_followup_date: selectedEnquiry.next_followup_date ?? null,
          previous_school: selectedEnquiry.previous_school ?? null,
          notes: selectedEnquiry.notes,
          allowDuplicate: true,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (updated) => {
      toast.success(`Reassigned ${updated.enquiry_no} to ${updated.assigned_to}`);
      setSelectedEnquiry(updated);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const convertMut = useMutation({
    mutationFn: async () => {
      if (!convertTarget) throw new Error("No enquiry selected.");
      if (!convertClassId) throw new Error("Select target class & section.");
      return convertEnquiryToStudent(
        {
          enquiryId: convertTarget.id,
          classId: convertClassId,
          admissionNo: convertAdmNo || undefined,
          dob: convertDob || null,
          gender: convertGender || null,
          house: convertHouse || null,
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: (res) => {
      toast.success(
        `Admitted ${res.student.full_name} (${res.student.admission_no}) to student roster`,
      );
      setConvertTarget(null);
      if (selectedEnquiry?.id === res.enquiry.id) setSelectedEnquiry(res.enquiry);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const saveStagesMut = useMutation({
    mutationFn: async (list: AdmissionStageConfig[]) =>
      saveAdmissionStages(list, { userId: user?.id, roles }),
    onSuccess: () => {
      toast.success("Pipeline stages updated");
      setStageDrafts(null);
      invalidateAll();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (!canManage) {
    return (
      <SectionCard>
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <Lock className="h-7 w-7 text-[color:var(--ember)]" />
          <div className="text-base font-semibold">Admissions Enquiry Access Restricted</div>
          <p className="max-w-md text-sm text-[color:var(--ink-soft)]">
            Your active role does not include the{" "}
            <span className="font-medium">Manage Admissions Enquiries</span> permission.
          </p>
        </div>
      </SectionCard>
    );
  }

  const branchNameMap = new Map(accessibleBranches.map((b) => [b.id, b.name]));
  const selectedFollowUps =
    fuQueue?.history.filter((f) => f.enquiry_id === selectedEnquiry?.id) ?? [];

  const activeFollowUpList =
    fuBucket === "today"
      ? (fuQueue?.today ?? [])
      : fuBucket === "upcoming"
        ? (fuQueue?.upcoming ?? [])
        : fuBucket === "overdue"
          ? (fuQueue?.overdue ?? [])
          : fuBucket === "completed"
            ? (fuQueue?.completed ?? [])
            : (fuQueue?.history ?? []);

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Total Enquiries" value={analytics?.kpis.total ?? 0} />
        <StatCard label="New / Received" value={analytics?.kpis.newCount ?? 0} />
        <StatCard label="Due Today" value={analytics?.kpis.dueTodayCount ?? 0} />
        <StatCard label="Overdue" value={analytics?.kpis.overdueCount ?? 0} />
        <StatCard label="In Progress" value={analytics?.kpis.inProgressCount ?? 0} />
        <StatCard
          label="Confirmed / Rate"
          value={`${analytics?.kpis.confirmedCount ?? 0} (${analytics?.kpis.conversionRatePct ?? 0}%)`}
        />
      </div>

      {/* Navigation Tabs + Branch Scope */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-[12px] border border-line bg-paper-2/70 p-1 text-xs">
          {(
            [
              ["register", "Enquiry Register", ClipboardList],
              [
                "followups",
                `Follow-Ups (${(fuQueue?.overdue.length ?? 0) + (fuQueue?.today.length ?? 0)})`,
                Phone,
              ],
              ["analytics", "Analytics & Conversion", BarChart3],
              ...(canConfigureStages ? [["stages", "Pipeline Config", Settings2] as const] : []),
              ["audit", "Audit Log", History],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id as WorkspaceTab);
                if (id === "stages" && !stageDrafts) setStageDrafts(stages);
              }}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-[9px] px-3 py-1.5 font-medium transition",
                tab === id
                  ? "bg-paper text-foreground shadow-xs"
                  : "text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accessibleBranches.length > 1 && (
            <Select
              aria-label="Admissions branch filter"
              value={selectedBranchFilter}
              onChange={(e) => setSelectedBranchFilter(e.target.value)}
              className="h-9 w-52 text-xs"
            >
              <option value="all">All Authorized Branches</option>
              {accessibleBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
          <GhostButton
            type="button"
            onClick={() => {
              exportRowsToCsv(
                `admissions-enquiries-${getTodayInTimeZone(DEFAULT_SCHOOL_TIMEZONE).iso}.csv`,
                [
                  "Enquiry No",
                  "Student",
                  "Grade",
                  "Academic Year",
                  "Branch",
                  "Parent",
                  "Phone",
                  "Email",
                  "Source",
                  "Enquiry Date",
                  "Next Follow-up",
                  "Stage",
                  "Counsellor",
                  "Converted Student ID",
                ],
                enquiries.map((e) => [
                  e.enquiry_no,
                  e.student_name,
                  e.applying_grade,
                  e.academic_year,
                  branchNameMap.get(e.branch_id) ?? e.branch_id,
                  e.parent_name,
                  e.parent_phone,
                  e.parent_email,
                  e.source,
                  e.enquiry_date,
                  e.next_followup_date ?? "",
                  e.status,
                  e.assigned_to,
                  e.converted_student_id ?? "",
                ]),
              );
              toast.success("Enquiries CSV exported safely");
            }}
          >
            <Download className="h-4 w-4" /> Export CSV
          </GhostButton>
          <PrimaryButton type="button" onClick={openCreateModal}>
            <Plus className="h-4 w-4" /> Log Enquiry
          </PrimaryButton>
        </div>
      </div>

      {/* TAB 1: ENQUIRY REGISTER */}
      {tab === "register" && (
        <>
          <SectionCard title="Filter & Search Enquiries">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <Field label="Academic Year">
                <Select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)}>
                  <option value="all">All Years</option>
                  {ACADEMIC_YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Pipeline Stage">
                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="all">All Stages</option>
                  {stages.map((s) => (
                    <option key={s.id} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Applying Grade">
                <Select value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)}>
                  <option value="all">All Grades</option>
                  {gradeFacets.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Lead Source">
                <Select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                  <option value="all">All Sources</option>
                  {SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Counsellor">
                <Select
                  value={counsellorFilter}
                  onChange={(e) => setCounsellorFilter(e.target.value)}
                >
                  <option value="all">All Counsellors</option>
                  {counsellorFacets.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Search">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[color:var(--ink-soft)]" />
                  <TextInput
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Name, phone, ID..."
                    className="pl-9"
                  />
                </div>
              </Field>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium text-[color:var(--ink-soft)]">Enquiry Date:</span>
                <Select
                  aria-label="Date comparison operator"
                  value={dateOp}
                  onChange={(e) => setDateOp(e.target.value as DateFilterOperator)}
                  className="h-9 w-36 py-1.5 text-xs"
                >
                  <option value="all">Any Date</option>
                  <option value="gte">&gt;= On or after</option>
                  <option value="gt">&gt; After</option>
                  <option value="lte">&lt;= On or before</option>
                  <option value="eq">= Equals</option>
                  <option value="between">Custom Range</option>
                </Select>
                {dateOp !== "all" && (
                  <TextInput
                    type="date"
                    value={dateVal}
                    onChange={(e) => setDateVal(e.target.value)}
                    className="h-9 w-36 py-1.5 text-xs"
                  />
                )}
                {dateOp === "between" && (
                  <TextInput
                    type="date"
                    value={dateEnd}
                    onChange={(e) => setDateEnd(e.target.value)}
                    className="h-9 w-36 py-1.5 text-xs"
                  />
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(e) => setIncludeArchived(e.target.checked)}
                />
                Show archived enquiries
              </label>
            </div>
          </SectionCard>

          <SectionCard
            title="Enquiry Register"
            description={`Showing ${pagedEnquiries.length} of ${enquiries.length} enquiry record${enquiries.length === 1 ? "" : "s"} (Page ${safePage} of ${totalPages}). Select a row for timeline, follow-up, or admission conversion.`}
            actions={
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[color:var(--ink-soft)]">Rows:</span>
                <Select
                  aria-label="Rows per page"
                  value={String(pageSize)}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value) as 10 | 25 | 50);
                    setPage(1);
                  }}
                  className="h-9 w-20 py-1.5 text-xs"
                >
                  <option value="10">10</option>
                  <option value="25">25</option>
                  <option value="50">50</option>
                </Select>
              </div>
            }
          >
            <div className="overflow-x-auto rounded-[14px] border border-line">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Enquiry #</Th>
                    <Th>
                      <button
                        type="button"
                        onClick={() => toggleSort("student_name")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Prospect <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </Th>
                    <Th>
                      <button
                        type="button"
                        onClick={() => toggleSort("applying_grade")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Grade / Branch <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </Th>
                    <Th>Parent Contact</Th>
                    <Th>
                      <button
                        type="button"
                        onClick={() => toggleSort("enquiry_date")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Source / Date <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </Th>
                    <Th>
                      <button
                        type="button"
                        onClick={() => toggleSort("next_followup_date")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Next Follow-up <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </Th>
                    <Th>
                      <button
                        type="button"
                        onClick={() => toggleSort("status")}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        Stage <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </Th>
                    <Th className="text-right">Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {pagedEnquiries.length === 0 ? (
                    <tr>
                      <Td colSpan={8} className="py-10 text-center text-[color:var(--ink-soft)]">
                        No matching admissions enquiries found.
                      </Td>
                    </tr>
                  ) : (
                    pagedEnquiries.map((enq) => {
                      const fuCount = (fuQueue?.history ?? []).filter(
                        (f) => f.enquiry_id === enq.id,
                      ).length;
                      return (
                        <tr
                          key={enq.id}
                          onClick={() => {
                            setSelectedEnquiry(enq);
                            setFuStatusAfter(enq.status);
                            setReassignDraft(enq.assigned_to);
                          }}
                          className={cn(
                            "cursor-pointer hover:bg-paper-2/50",
                            selectedEnquiry?.id === enq.id && "bg-[color:var(--signal-soft)]/50",
                          )}
                        >
                          <Td className="mono text-xs">{enq.enquiry_no}</Td>
                          <Td>
                            <div className="font-medium">{enq.student_name}</div>
                            <div className="text-xs text-[color:var(--ink-soft)]">
                              Counsellor: {enq.assigned_to}
                            </div>
                          </Td>
                          <Td>
                            <div>
                              {enq.applying_grade} ({enq.academic_year})
                            </div>
                            <div className="text-xs text-[color:var(--ink-soft)]">
                              {branchNameMap.get(enq.branch_id) ?? "Campus"}
                            </div>
                          </Td>
                          <Td>
                            <div>{enq.parent_name}</div>
                            <div className="flex items-center gap-1 text-xs text-[color:var(--ink-soft)]">
                              <Phone className="h-3 w-3" /> {enq.parent_phone}
                            </div>
                          </Td>
                          <Td>
                            <div>{enq.source}</div>
                            <div className="mono text-xs text-[color:var(--ink-soft)]">
                              {enq.enquiry_date}
                            </div>
                          </Td>
                          <Td className="mono text-xs">{enq.next_followup_date ?? "—"}</Td>
                          <Td>
                            <StatusPill
                              status={
                                enq.converted_student_id ||
                                enq.status === "Admission Confirmed" ||
                                enq.status === "Enrolled"
                                  ? "published"
                                  : enq.archived ||
                                      enq.status === "Closed" ||
                                      enq.status === "Rejected"
                                    ? "closed"
                                    : "pending"
                              }
                            >
                              {enq.status}
                            </StatusPill>
                          </Td>
                          <Td className="text-right">
                            <div
                              className="flex justify-end gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <GhostButton
                                type="button"
                                onClick={() => {
                                  setSelectedEnquiry(enq);
                                  setFuStatusAfter(enq.status);
                                  setReassignDraft(enq.assigned_to);
                                }}
                                className="px-2.5 py-1 text-xs"
                              >
                                <MessageSquarePlus className="h-3.5 w-3.5" /> ({fuCount})
                              </GhostButton>
                              <GhostButton
                                type="button"
                                onClick={() => openEditModal(enq)}
                                className="px-2 py-1 text-xs"
                                title="Edit enquiry"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </GhostButton>
                              {canConvert && !enq.converted_student_id && !enq.archived && (
                                <GhostButton
                                  type="button"
                                  onClick={() => {
                                    const branchClasses = listAllBranchClasses({
                                      userId: user?.id,
                                      branchId: enq.branch_id,
                                    });
                                    setConvertTarget(enq);
                                    setConvertClassId(branchClasses[0]?.id ?? "");
                                    setConvertAdmNo("");
                                    setConvertDob("");
                                  }}
                                  className="px-2.5 py-1 text-xs text-[color:var(--emerald)]"
                                >
                                  <UserCheck className="h-3.5 w-3.5" /> Admit
                                </GhostButton>
                              )}
                            </div>
                          </Td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {enquiries.length > pageSize && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--ink-soft)]">
                <span>
                  Showing {(safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, enquiries.length)} of {enquiries.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <GhostButton
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2.5 text-xs"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Prev
                  </GhostButton>
                  <span className="mono px-2">
                    {safePage} / {totalPages}
                  </span>
                  <GhostButton
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="h-8 px-2.5 text-xs"
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </GhostButton>
                </div>
              </div>
            )}
          </SectionCard>
        </>
      )}

      {/* TAB 2: FOLLOW-UP QUEUE */}
      {tab === "followups" && (
        <SectionCard
          title="Follow-Up Operations Queue"
          description={`Timezone: ${DEFAULT_SCHOOL_TIMEZONE} · Today: ${fuQueue?.todayIso ?? ""}`}
          actions={
            <div className="flex flex-wrap gap-1 rounded-[10px] border border-line bg-paper-2 p-0.5 text-xs">
              {(
                [
                  ["today", `Today (${fuQueue?.today.length ?? 0})`],
                  ["overdue", `Overdue (${fuQueue?.overdue.length ?? 0})`],
                  ["upcoming", `Upcoming (${fuQueue?.upcoming.length ?? 0})`],
                  ["completed", `Completed (${fuQueue?.completed.length ?? 0})`],
                  ["history", "All History"],
                  ["counsellor", "Counsellor-wise"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFuBucket(key)}
                  className={cn(
                    "rounded-[8px] px-2.5 py-1 font-medium transition",
                    fuBucket === key
                      ? "bg-paper text-foreground shadow-xs"
                      : "text-[color:var(--ink-soft)]",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          {fuBucket === "counsellor" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {(fuQueue?.byCounsellor ?? []).map((c) => (
                <div
                  key={c.counsellor}
                  className="rounded-[14px] border border-line bg-paper-2/60 p-4"
                >
                  <div className="font-semibold">{c.counsellor}</div>
                  <div className="mt-2 flex gap-4 text-xs text-[color:var(--ink-soft)]">
                    <span>
                      Pending: <strong className="text-foreground">{c.pending}</strong>
                    </span>
                    <span>
                      Overdue: <strong className="text-[color:var(--ember)]">{c.overdue}</strong>
                    </span>
                    <span>
                      Completed:{" "}
                      <strong className="text-[color:var(--emerald)]">{c.completed}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : activeFollowUpList.length === 0 ? (
            <p className="py-10 text-center text-sm text-[color:var(--ink-soft)]">
              No follow-up items in this bucket.
            </p>
          ) : (
            <div className="space-y-2.5">
              {activeFollowUpList.map((f) => (
                <div
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-3.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{f.enquiry?.student_name ?? "Prospect"}</span>
                      <span className="mono text-xs text-[color:var(--ink-soft)]">
                        {f.enquiry?.enquiry_no}
                      </span>
                      <StatusPill
                        status={
                          f.isOverdue
                            ? "absent"
                            : f.isDueToday
                              ? "late"
                              : f.isCompleted
                                ? "published"
                                : "pending"
                        }
                      >
                        {f.isOverdue
                          ? "Overdue"
                          : f.isDueToday
                            ? "Due Today"
                            : f.isCompleted
                              ? "Completed"
                              : f.mode}
                      </StatusPill>
                    </div>
                    <p className="mt-1 text-xs text-[color:var(--ink-soft)]">{f.summary}</p>
                    <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-[color:var(--ink-soft)]">
                      <span>Counsellor: {f.assigned_to || f.recorded_by}</span>
                      <span>
                        Logged: {f.followup_date}
                        {f.followup_time ? ` ${f.followup_time}` : ""}
                      </span>
                      {f.effectiveDueDate && (
                        <span className="mono">Next due: {f.effectiveDueDate}</span>
                      )}
                      {f.outcome && <span>Outcome: {f.outcome}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!f.isCompleted && (
                      <GhostButton
                        type="button"
                        disabled={completeFuMut.isPending}
                        onClick={() => completeFuMut.mutate(f.id)}
                        className="px-2.5 py-1 text-xs text-[color:var(--emerald)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                      </GhostButton>
                    )}
                    {f.enquiry && (
                      <GhostButton
                        type="button"
                        onClick={() => {
                          setSelectedEnquiry(f.enquiry);
                          setFuStatusAfter(f.enquiry!.status);
                          setReassignDraft(f.enquiry!.assigned_to);
                        }}
                        className="px-2.5 py-1 text-xs"
                      >
                        Open
                      </GhostButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* TAB 3: ANALYTICS & CONVERSION */}
      {tab === "analytics" && analytics && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard
            title="Stage Funnel"
            description="Distribution across active and converted pipeline stages"
          >
            <div className="space-y-2.5">
              {analytics.byStage.map((item) => {
                const pct =
                  analytics.kpis.total > 0
                    ? Math.round((item.count / analytics.kpis.total) * 100)
                    : 0;
                return (
                  <div key={item.stage} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium">{item.stage}</span>
                      <span className="mono">
                        {item.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-paper-2">
                      <div
                        className="h-full rounded-full bg-[color:var(--signal)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </SectionCard>

          <SectionCard
            title="Source, Grade & Branch Breakdown"
            description="Enquiries by acquisition channel, applying grade, and branch"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <div className="mb-2 text-xs font-semibold uppercase text-[color:var(--ink-soft)]">
                  By Source
                </div>
                <ul className="space-y-1.5 text-xs">
                  {analytics.bySource.map((s) => (
                    <li
                      key={s.source}
                      className="flex justify-between rounded-[8px] border border-line bg-paper-2/50 px-2.5 py-1.5"
                    >
                      <span>{s.source}</span>
                      <span className="font-semibold">{s.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="mb-2 text-xs font-semibold uppercase text-[color:var(--ink-soft)]">
                  By Grade
                </div>
                <ul className="space-y-1.5 text-xs">
                  {analytics.byGrade.map((g) => (
                    <li
                      key={g.grade}
                      className="flex justify-between rounded-[8px] border border-line bg-paper-2/50 px-2.5 py-1.5"
                    >
                      <span>{g.grade}</span>
                      <span className="font-semibold">{g.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="mb-2 text-xs font-semibold uppercase text-[color:var(--ink-soft)]">
                  By Branch
                </div>
                <ul className="space-y-1.5 text-xs">
                  {(analytics.byBranch ?? []).map((b) => (
                    <li
                      key={b.branchId}
                      className="flex justify-between rounded-[8px] border border-line bg-paper-2/50 px-2.5 py-1.5"
                    >
                      <span className="truncate pr-2">{b.branchName}</span>
                      <span className="font-semibold">{b.count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* TAB 4: CONFIGURABLE PIPELINE STAGES */}
      {tab === "stages" && canConfigureStages && (
        <SectionCard
          title="Configurable Admissions Pipeline Stages"
          description="School-policy-configurable stage list. Legacy statuses remain supported for existing records."
          actions={
            <div className="flex gap-2">
              <GhostButton
                type="button"
                onClick={() =>
                  setStageDrafts((prev) => [
                    ...(prev ?? stages),
                    {
                      id: `stg-custom-${Date.now()}`,
                      key: "Assessment Scheduled",
                      label: "Assessment Scheduled",
                      order: (prev ?? stages).length + 1,
                      is_terminal: false,
                      is_converted: false,
                      color_tone: "blue",
                      active: true,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add Stage
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={saveStagesMut.isPending}
                onClick={() => saveStagesMut.mutate(stageDrafts ?? stages)}
              >
                Save Stages
              </PrimaryButton>
            </div>
          }
        >
          <div className="overflow-x-auto rounded-[14px] border border-line">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  <Th>Order</Th>
                  <Th>Stage Key</Th>
                  <Th>Display Label</Th>
                  <Th>Terminal</Th>
                  <Th>Converted</Th>
                  <Th>Active</Th>
                </tr>
              </thead>
              <tbody>
                {(stageDrafts ?? stages).map((st, idx) => (
                  <tr key={st.id}>
                    <Td className="w-20">
                      <TextInput
                        type="number"
                        value={st.order}
                        onChange={(e) => {
                          const next = [...(stageDrafts ?? stages)];
                          next[idx] = { ...st, order: Number(e.target.value) };
                          setStageDrafts(next);
                        }}
                        className="h-8 text-xs"
                      />
                    </Td>
                    <Td>
                      <TextInput
                        value={st.key}
                        onChange={(e) => {
                          const next = [...(stageDrafts ?? stages)];
                          next[idx] = { ...st, key: e.target.value };
                          setStageDrafts(next);
                        }}
                        className="h-8 text-xs"
                      />
                    </Td>
                    <Td>
                      <TextInput
                        value={st.label}
                        onChange={(e) => {
                          const next = [...(stageDrafts ?? stages)];
                          next[idx] = { ...st, label: e.target.value };
                          setStageDrafts(next);
                        }}
                        className="h-8 text-xs"
                      />
                    </Td>
                    <Td>
                      <input
                        type="checkbox"
                        checked={st.is_terminal}
                        onChange={(e) => {
                          const next = [...(stageDrafts ?? stages)];
                          next[idx] = { ...st, is_terminal: e.target.checked };
                          setStageDrafts(next);
                        }}
                      />
                    </Td>
                    <Td>
                      <input
                        type="checkbox"
                        checked={st.is_converted}
                        onChange={(e) => {
                          const next = [...(stageDrafts ?? stages)];
                          next[idx] = { ...st, is_converted: e.target.checked };
                          setStageDrafts(next);
                        }}
                      />
                    </Td>
                    <Td>
                      <input
                        type="checkbox"
                        checked={st.active}
                        onChange={(e) => {
                          const next = [...(stageDrafts ?? stages)];
                          next[idx] = { ...st, active: e.target.checked };
                          setStageDrafts(next);
                        }}
                      />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {/* TAB 5: AUDIT LOG */}
      {tab === "audit" && (
        <SectionCard
          title="Admissions & Conversion Audit Trail"
          description="Chronological record of enquiries, follow-ups, stage changes, and student conversions"
        >
          {(auditQ.data ?? []).length === 0 ? (
            <p className="py-8 text-center text-sm text-[color:var(--ink-soft)]">
              No audit events recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {(auditQ.data ?? []).map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div>
                    <span className="font-semibold">{log.summary}</span>
                    <div className="text-[11px] text-[color:var(--ink-soft)]">
                      By {log.actor_name} · Action: <span className="mono">{log.action}</span>
                    </div>
                  </div>
                  <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                    {log.created_at.slice(0, 16).replace("T", " ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      {/* SELECTED ENQUIRY TIMELINE & FOLLOW-UP DRAWER */}
      {selectedEnquiry && (
        <SectionCard
          title={`Prospect Detail · ${selectedEnquiry.student_name} (${selectedEnquiry.enquiry_no})`}
          description={`Parent: ${selectedEnquiry.parent_name} (${selectedEnquiry.parent_phone}) · ${selectedEnquiry.applying_grade} (${selectedEnquiry.academic_year})`}
          actions={
            <div className="flex flex-wrap gap-2">
              {selectedEnquiry.archived ? (
                <GhostButton
                  type="button"
                  disabled={archiveMut.isPending}
                  onClick={() =>
                    archiveMut.mutate({ enquiryId: selectedEnquiry.id, mode: "reopen" })
                  }
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reopen
                </GhostButton>
              ) : (
                <>
                  {selectedEnquiry.status !== "Closed" &&
                    selectedEnquiry.status !== "Not Interested" &&
                    !selectedEnquiry.converted_student_id && (
                      <GhostButton
                        type="button"
                        disabled={archiveMut.isPending}
                        onClick={() =>
                          archiveMut.mutate({ enquiryId: selectedEnquiry.id, mode: "close" })
                        }
                      >
                        <X className="h-3.5 w-3.5" /> Close Enquiry
                      </GhostButton>
                    )}
                  <GhostButton
                    type="button"
                    disabled={archiveMut.isPending}
                    onClick={() =>
                      archiveMut.mutate({ enquiryId: selectedEnquiry.id, mode: "archive" })
                    }
                  >
                    <Archive className="h-3.5 w-3.5" /> Archive
                  </GhostButton>
                </>
              )}
              <GhostButton type="button" onClick={() => setSelectedEnquiry(null)}>
                <X className="h-4 w-4" /> Dismiss
              </GhostButton>
            </div>
          }
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-line bg-paper-2/60 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <UserCog className="h-4 w-4 text-[color:var(--signal)]" />
              <span className="font-medium">Assigned Counsellor:</span>
              <span className="font-semibold text-foreground">{selectedEnquiry.assigned_to}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <TextInput
                aria-label="Reassign counsellor"
                list="admissions-counsellor-list"
                value={reassignDraft}
                onChange={(e) => setReassignDraft(e.target.value)}
                placeholder="Counsellor name..."
                className="h-8 w-48 text-xs"
              />
              <datalist id="admissions-counsellor-list">
                {counsellorFacets.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <GhostButton
                type="button"
                disabled={reassignMut.isPending || !reassignDraft.trim()}
                onClick={() => reassignMut.mutate()}
                className="h-8 px-2.5 text-xs"
              >
                Reassign
              </GhostButton>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-3 rounded-[14px] border border-line bg-paper-2 p-4">
              <div className="text-sm font-semibold">Record Follow-Up & Stage Update</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Contact Mode">
                  <Select
                    value={fuMode}
                    onChange={(e) => setFuMode(e.target.value as (typeof FOLLOWUP_MODES)[number])}
                  >
                    {FOLLOWUP_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Follow-Up Date & Time">
                  <div className="flex gap-1.5">
                    <TextInput
                      type="date"
                      value={fuDate}
                      onChange={(e) => setFuDate(e.target.value)}
                    />
                    <TextInput
                      type="time"
                      value={fuTime}
                      onChange={(e) => setFuTime(e.target.value)}
                      className="w-28"
                    />
                  </div>
                </Field>
                <Field label="Updated Stage">
                  <Select
                    value={fuStatusAfter}
                    onChange={(e) => setFuStatusAfter(e.target.value as EnquiryStatus)}
                  >
                    {stages.map((s) => (
                      <option key={s.id} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Next Follow-Up Date">
                  <TextInput
                    type="date"
                    value={fuNextDate}
                    onChange={(e) => setFuNextDate(e.target.value)}
                  />
                </Field>
              </div>
              <Field label="Outcome">
                <TextInput
                  value={fuOutcome}
                  onChange={(e) => setFuOutcome(e.target.value)}
                  placeholder="e.g. Tour scheduled, Fees discussed..."
                />
              </Field>
              <Field label="Notes / Summary *">
                <TextArea
                  rows={3}
                  value={fuSummary}
                  onChange={(e) => setFuSummary(e.target.value)}
                  placeholder="Summary of call, campus visit, parent questions, next steps..."
                />
              </Field>
              <PrimaryButton
                type="button"
                loading={followUpMut.isPending}
                onClick={() => followUpMut.mutate()}
              >
                <MessageSquarePlus className="h-4 w-4" /> Save Follow-Up
              </PrimaryButton>
            </div>

            <div className="space-y-4">
              <div>
                <div className="mb-2 text-sm font-semibold">
                  Follow-Ups ({selectedFollowUps.length})
                </div>
                {selectedFollowUps.length === 0 ? (
                  <div className="rounded-[14px] border border-dashed border-line p-4 text-center text-xs text-[color:var(--ink-soft)]">
                    No follow-ups logged yet.
                  </div>
                ) : (
                  <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                    {selectedFollowUps.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-[12px] border border-line bg-paper p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">
                            {f.mode} · {f.followup_date}
                            {f.followup_time ? ` ${f.followup_time}` : ""}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <StatusPill status={f.isCompleted ? "published" : "pending"}>
                              {f.status_after}
                            </StatusPill>
                            {!f.isCompleted && (
                              <GhostButton
                                type="button"
                                disabled={completeFuMut.isPending}
                                onClick={() => completeFuMut.mutate(f.id)}
                                className="h-6 px-2 py-0.5 text-[11px] text-[color:var(--emerald)]"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Complete
                              </GhostButton>
                            )}
                          </div>
                        </div>
                        <p className="mt-1 text-[color:var(--ink-soft)]">{f.summary}</p>
                        {f.outcome && (
                          <div className="mt-1 text-[11px] font-medium text-foreground">
                            Outcome: {f.outcome}
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center justify-between text-[11px] text-[color:var(--ink-soft)]">
                          <span>By {f.recorded_by}</span>
                          {f.next_followup_date && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" /> Next: {f.next_followup_date}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 text-sm font-semibold">
                  Interaction Timeline ({(interactionsQ.data ?? []).length})
                </div>
                <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-1 text-xs">
                  {(interactionsQ.data ?? []).map((int) => (
                    <li
                      key={int.id}
                      className="rounded-[10px] border border-line bg-paper-2/50 px-3 py-2"
                    >
                      <div className="font-medium">{int.summary}</div>
                      <div className="mt-0.5 text-[10px] text-[color:var(--ink-soft)]">
                        {int.actor_name} · {int.created_at.slice(0, 16).replace("T", " ")}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </SectionCard>
      )}

      {/* CREATE / EDIT ENQUIRY MODAL */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingEnquiry ? "Edit Admissions Enquiry" : "Register Admissions Enquiry"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditorOpen(false);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-[color:var(--signal)]" />
                <h3 className="text-base font-semibold">
                  {editingEnquiry
                    ? `Edit Enquiry · ${editingEnquiry.enquiry_no}`
                    : "Register Admissions Enquiry"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Student Name" required>
                <TextInput value={studentName} onChange={(e) => setStudentName(e.target.value)} />
              </Field>
              <Field label="Applying Grade" required>
                <TextInput
                  value={applyingGrade}
                  onChange={(e) => setApplyingGrade(e.target.value)}
                />
              </Field>
              <Field label="Parent / Guardian Name" required>
                <TextInput value={parentName} onChange={(e) => setParentName(e.target.value)} />
              </Field>
              <Field label="Parent Phone" required>
                <TextInput value={parentPhone} onChange={(e) => setParentPhone(e.target.value)} />
              </Field>
              <Field label="Parent Email">
                <TextInput
                  type="email"
                  value={parentEmail}
                  onChange={(e) => setParentEmail(e.target.value)}
                />
              </Field>
              <Field label="Preferred Branch">
                <Select
                  value={formBranchId}
                  onChange={(e) => setFormBranchId(e.target.value)}
                  disabled={Boolean(editingEnquiry) || accessibleBranches.length <= 1}
                >
                  {accessibleBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Academic Year">
                <Select value={enqYear} onChange={(e) => setEnqYear(e.target.value)}>
                  {ACADEMIC_YEARS.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Enquiry Source">
                <Select value={source} onChange={(e) => setSource(e.target.value as EnquirySource)}>
                  {SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Enquiry Date">
                <TextInput
                  type="date"
                  value={enquiryDate}
                  onChange={(e) => setEnquiryDate(e.target.value)}
                />
              </Field>
              <Field label="Next Follow-up Date">
                <TextInput
                  type="date"
                  value={nextFollowupForm}
                  onChange={(e) => setNextFollowupForm(e.target.value)}
                />
              </Field>
              <Field label="Assigned Counsellor">
                <TextInput value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} />
              </Field>
              <Field label="Pipeline Stage">
                <Select
                  value={enqStatus}
                  onChange={(e) => setEnqStatus(e.target.value as EnquiryStatus)}
                >
                  {stages.map((s) => (
                    <option key={s.id} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Previous School (Optional)">
                <TextInput
                  value={previousSchool}
                  onChange={(e) => setPreviousSchool(e.target.value)}
                />
              </Field>
              <Field label="Notes">
                <TextInput value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </div>

            {dupWarning.length > 0 && !editingEnquiry && (
              <div className="mt-4 rounded-[12px] border border-[color:var(--ember)]/50 bg-[color-mix(in_srgb,var(--ember)_10%,transparent)] p-3 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[color:var(--ember)]">
                  <AlertTriangle className="h-4 w-4" />
                  Duplicate Enquiry Warning ({dupWarning[0]!.enquiry.enquiry_no})
                </div>
                <p className="mt-1 text-[color:var(--ink-soft)]">
                  Matches {dupWarning[0]!.enquiry.student_name} ({dupWarning[0]!.reason}).
                </p>
                <label className="mt-2 flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={allowDupOverride}
                    onChange={(e) => setAllowDupOverride(e.target.checked)}
                  />
                  Confirm creation of a separate enquiry record
                </label>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setEditorOpen(false)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={saveEnquiryMut.isPending}
                onClick={() => saveEnquiryMut.mutate()}
              >
                {editingEnquiry ? "Save Changes" : "Create Enquiry"}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {/* CONVERT TO STUDENT MODAL */}
      {convertTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Convert Enquiry to Student"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConvertTarget(null);
          }}
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-[color:var(--emerald)]" />
                <div>
                  <h3 className="text-base font-semibold">Convert Enquiry to Student</h3>
                  <p className="text-xs text-[color:var(--ink-soft)]">
                    {convertTarget.enquiry_no} · {convertTarget.student_name} (
                    {convertTarget.applying_grade})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Target Class & Section" required>
                <Select value={convertClassId} onChange={(e) => setConvertClassId(e.target.value)}>
                  {convertClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.studentCount} active)
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Admission No (Auto if blank)">
                <TextInput
                  value={convertAdmNo}
                  onChange={(e) => setConvertAdmNo(e.target.value)}
                  placeholder="Auto-generated"
                />
              </Field>
              <Field label="Date of Birth">
                <TextInput
                  type="date"
                  value={convertDob}
                  onChange={(e) => setConvertDob(e.target.value)}
                />
              </Field>
              <Field label="Gender">
                <Select value={convertGender} onChange={(e) => setConvertGender(e.target.value)}>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </Select>
              </Field>
              <Field label="House">
                <Select value={convertHouse} onChange={(e) => setConvertHouse(e.target.value)}>
                  <option value="Challengers">Challengers</option>
                  <option value="Warriors">Warriors</option>
                  <option value="Gladiators">Gladiators</option>
                  <option value="Knights">Knights</option>
                </Select>
              </Field>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <GhostButton type="button" onClick={() => setConvertTarget(null)}>
                Cancel
              </GhostButton>
              <PrimaryButton
                type="button"
                loading={convertMut.isPending}
                onClick={() => convertMut.mutate()}
              >
                Confirm Admission
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
