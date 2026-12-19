import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  AlertTriangle,
  Award,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  FilePlus2,
  GraduationCap,
  Lock,
  Plus,
  Send,
  ShieldAlert,
  Sliders,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { PdfPreviewModal } from "@/components/portal/examinations/PdfPreviewModal";
import { TemplateFieldMapperModal } from "@/components/portal/examinations/TemplateFieldMapperModal";
import {
  EmptyState,
  Field,
  GhostButton,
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
import {
  amendApprovedStudentMark,
  archiveExamination,
  deleteExamScheduleEntry,
  deleteExamSubject,
  getExaminationDetail,
  getMarksEntrySheet,
  listExaminations,
  listExamTypes,
  listGradingConfigs,
  publishExamTimetable,
  saveExamination,
  saveExamScheduleEntry,
  saveExamSubject,
  saveExamType,
  saveGradingConfig,
  transitionMarksSubmission,
} from "@/lib/exam-api";
import {
  checkExamReportCardReadiness,
  downloadConfidentialReportCard,
  generateReportCardsBatch,
  listReportCardRecords,
  listReportCardTemplates,
  publishReportCards,
  replaceReportCardTemplateVersion,
  reviewOrApproveReportCard,
  uploadReportCardTemplate,
} from "@/lib/report-card-api";
import { guardStaffRoute } from "@/lib/route-guards";
import { erpRepo } from "@/lib/storage/repository";
import type {
  ExamGradeBand,
  ReportCardRecord,
  ReportCardTemplate,
  StoredAttachmentMeta,
  StudentMarkAttendanceStatus,
} from "@/lib/storage/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/staff-portal/examinations")({
  beforeLoad: guardStaffRoute(["exam_view", "exam_create", "rc_generate", "rc_manage_templates"]),
  component: StaffExaminationsPage,
});

type ExamTab = "exams" | "timetable" | "moderation" | "grading" | "templates" | "report_cards";

const TABS: Array<{ id: ExamTab; label: string }> = [
  { id: "exams", label: "Examinations & Subjects" },
  { id: "timetable", label: "Exam Timetable" },
  { id: "moderation", label: "Marks Moderation" },
  { id: "grading", label: "Grading Rules" },
  { id: "templates", label: "PDF Templates" },
  { id: "report_cards", label: "Report Cards" },
];

function StaffExaminationsPage() {
  const { user } = useAuth();
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => setTick((t) => t + 1));
  }, []);

  const branches = useMemo(() => {
    void tick;
    return user ? erpRepo.getAccessibleBranches(user.id) : erpRepo.getDatabase().tables.campuses;
  }, [user, tick]);

  const [branchId, setBranchId] = useState<string>(() => branches[0]?.id ?? "all");
  const effectiveBranchId =
    branchId !== "all" && branches.some((b) => b.id === branchId)
      ? branchId
      : (branches[0]?.id ?? "all");

  const [activeTab, setActiveTab] = useState<ExamTab>("exams");

  const exams = useMemo(() => {
    void tick;
    return listExaminations({ branchId: effectiveBranchId, includeArchived: true });
  }, [effectiveBranchId, tick]);

  const activeExams = useMemo(() => exams.filter((e) => !e.archived), [exams]);
  const [selectedExamId, setSelectedExamId] = useState<string>("");
  const currentExamId = activeExams.some((e) => e.id === selectedExamId)
    ? selectedExamId
    : (activeExams[0]?.id ?? "");

  const examDetail = useMemo(() => {
    void tick;
    return currentExamId ? getExaminationDetail(currentExamId) : null;
  }, [currentExamId, tick]);

  const examTypes = useMemo(() => {
    void tick;
    return listExamTypes(true);
  }, [tick]);

  const gradingConfigs = useMemo(() => {
    void tick;
    return listGradingConfigs(effectiveBranchId);
  }, [effectiveBranchId, tick]);

  const templates = useMemo(() => {
    void tick;
    return listReportCardTemplates(effectiveBranchId);
  }, [effectiveBranchId, tick]);

  const reportCards = useMemo(() => {
    void tick;
    return listReportCardRecords({
      examId: currentExamId || null,
      branchId: effectiveBranchId,
      includeSuperseded: true,
    });
  }, [currentExamId, effectiveBranchId, tick]);

  const dbClasses = useMemo(() => {
    void tick;
    return erpRepo
      .getDatabase()
      .tables.classes.filter(
        (c) => effectiveBranchId === "all" || c.campus_id === effectiveBranchId,
      );
  }, [effectiveBranchId, tick]);

  const staffUsers = useMemo(() => {
    void tick;
    return erpRepo
      .getDatabase()
      .tables.staff_members.filter(
        (s) => (effectiveBranchId === "all" || s.campus_id === effectiveBranchId) && s.user_id,
      );
  }, [effectiveBranchId, tick]);

  /* -------- Preview / Mapper Modals -------- */
  const [previewPdf, setPreviewPdf] = useState<{
    title: string;
    subtitle?: string;
    attachment: StoredAttachmentMeta;
    rcId?: string;
  } | null>(null);
  const [mapperTemplate, setMapperTemplate] = useState<ReportCardTemplate | null>(null);

  /* -------- Tab 1: Exam & Type Form State -------- */
  const [examName, setExamName] = useState("");
  const [examTypeId, setExamTypeId] = useState(examTypes[0]?.id ?? "");
  const [academicYear, setAcademicYear] = useState("2026-27");
  const [examStartDate, setExamStartDate] = useState("2026-09-14");
  const [examEndDate, setExamEndDate] = useState("2026-09-25");
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [newTypeCode, setNewTypeCode] = useState("");
  const [newTypeName, setNewTypeName] = useState("");

  const [subjClassId, setSubjClassId] = useState("");
  const [subjName, setSubjName] = useState("");
  const [subjMax, setSubjMax] = useState("100");
  const [subjPass, setSubjPass] = useState("35");
  const [subjHasComponents, setSubjHasComponents] = useState(false);
  const [theoryMax, setTheoryMax] = useState("80");
  const [theoryWeight, setTheoryWeight] = useState("80");
  const [internalMax, setInternalMax] = useState("20");
  const [internalWeight, setInternalWeight] = useState("20");
  const [practicalMax, setPracticalMax] = useState("0");
  const [practicalWeight, setPracticalWeight] = useState("0");
  const [subjOptional, setSubjOptional] = useState(false);

  /* -------- Tab 2: Timetable Form State -------- */
  const [schedSubjectId, setSchedSubjectId] = useState("");
  const [schedDate, setSchedDate] = useState("2026-09-15");
  const [schedStart, setSchedStart] = useState("09:00");
  const [schedEnd, setSchedEnd] = useState("11:30");
  const [schedRoom, setSchedRoom] = useState("Hall A-101");
  const [schedInvigId, setSchedInvigId] = useState("");

  /* -------- Tab 3: Moderation & Amendment State -------- */
  const [inspectSubjId, setInspectSubjId] = useState<string>("");
  const [returnRemark, setReturnRemark] = useState<string>("");
  const [amendRow, setAmendRow] = useState<{
    studentId: string;
    studentName: string;
    marksObtained: string;
    status: StudentMarkAttendanceStatus;
    reason: string;
  } | null>(null);

  /* -------- Tab 4: Grading Rule Edit State -------- */
  const selectedGrading = gradingConfigs[0] ?? null;
  const [gradingName, setGradingName] = useState(selectedGrading?.name ?? "");
  const [gradingPassPct, setGradingPassPct] = useState(
    String(selectedGrading?.pass_threshold_pct ?? 35),
  );
  const [gradingRequireSubjPass, setGradingRequireSubjPass] = useState(
    selectedGrading?.require_subject_pass ?? true,
  );
  const [gradingAbsentCounts, setGradingAbsentCounts] = useState(
    selectedGrading?.absent_counts_in_denominator ?? true,
  );
  const [gradingSchoolApproved, setGradingSchoolApproved] = useState(
    selectedGrading?.school_approved ?? false,
  );
  const [gradingBands, setGradingBands] = useState<ExamGradeBand[]>(
    selectedGrading?.grade_bands ?? [],
  );

  useEffect(() => {
    if (!selectedGrading) return;
    setGradingName(selectedGrading.name);
    setGradingPassPct(String(selectedGrading.pass_threshold_pct));
    setGradingRequireSubjPass(selectedGrading.require_subject_pass);
    setGradingAbsentCounts(selectedGrading.absent_counts_in_denominator);
    setGradingSchoolApproved(selectedGrading.school_approved);
    setGradingBands(selectedGrading.grade_bands);
  }, [selectedGrading?.id]);

  /* -------- Tab 5: Template Upload State -------- */
  const [tplName, setTplName] = useState("");
  const [tplYear, setTplYear] = useState("2026-27");
  const [tplGrades, setTplGrades] = useState("");
  const [tplFile, setTplFile] = useState<File | null>(null);
  const [tplApproved, setTplApproved] = useState(false);

  /* -------- Tab 6: Report Card Generation State -------- */
  const [rcScope, setRcScope] = useState<"student" | "section" | "class">("section");
  const [rcClassId, setRcClassId] = useState("");
  const [rcStudentId, setRcStudentId] = useState("");
  const [rcGrade, setRcGrade] = useState("");
  const [rcTemplateId, setRcTemplateId] = useState<string>("");
  const [rcPrincipalRemarks, setRcPrincipalRemarks] = useState("");
  const [rcBlocked, setRcBlocked] = useState<Array<{ studentName: string; reasons: string[] }>>([]);
  const [rcGenerating, setRcGenerating] = useState(false);

  const inspectSheet = useMemo(() => {
    void tick;
    if (!currentExamId || !inspectSubjId) return null;
    try {
      return getMarksEntrySheet(currentExamId, inspectSubjId);
    } catch {
      return null;
    }
  }, [currentExamId, inspectSubjId, tick]);

  const readinessList = useMemo(() => {
    void tick;
    if (!currentExamId) return [];
    try {
      return checkExamReportCardReadiness(currentExamId);
    } catch {
      return [];
    }
  }, [currentExamId, tick]);

  const allStudentsForExam = useMemo(() => {
    void tick;
    if (!examDetail) return [];
    const set = new Set(examDetail.exam.class_ids);
    return erpRepo.getDatabase().tables.students.filter((s) => set.has(s.class_id));
  }, [examDetail, tick]);

  const approvedSubmissionsCount =
    examDetail?.submissions.filter((s) => s.stage === "approved" || s.stage === "published")
      .length ?? 0;

  function toggleClassId(id: string) {
    setSelectedClassIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  function handleCreateExam(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (effectiveBranchId === "all") {
        toast.error("Please choose a specific campus before creating an examination.");
        return;
      }
      const created = saveExamination({
        name: examName,
        exam_type_id: examTypeId || examTypes[0]?.id || "",
        academic_year: academicYear,
        branch_id: effectiveBranchId,
        class_ids: selectedClassIds,
        start_date: examStartDate,
        end_date: examEndDate,
        grading_config_id: selectedGrading?.id ?? null,
      });
      setSelectedExamId(created.id);
      setExamName("");
      toast.success(`Examination "${created.name}" created (${created.exam_code}).`);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create examination.");
    }
  }

  function handleCreateExamType(e: React.FormEvent) {
    e.preventDefault();
    try {
      const saved = saveExamType({
        code: newTypeCode,
        name: newTypeName,
        school_approved: true,
      });
      setNewTypeCode("");
      setNewTypeName("");
      setExamTypeId(saved.id);
      toast.success(`Added exam type "${saved.name}".`);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add exam type.");
    }
  }

  function handleAddSubject(e: React.FormEvent) {
    e.preventDefault();
    if (!examDetail) return;
    try {
      const targetClassId = subjClassId || examDetail.classes[0]?.id || "";
      saveExamSubject({
        exam_id: examDetail.exam.id,
        class_id: targetClassId,
        subject: subjName,
        max_marks: Number(subjMax),
        passing_marks: Number(subjPass),
        has_components: subjHasComponents,
        components: subjHasComponents
          ? {
              theory_max: Number(theoryMax),
              theory_pass: 0,
              theory_weight_pct: Number(theoryWeight),
              practical_max: Number(practicalMax),
              practical_pass: 0,
              practical_weight_pct: Number(practicalWeight),
              internal_max: Number(internalMax),
              internal_pass: 0,
              internal_weight_pct: Number(internalWeight),
            }
          : undefined,
        is_optional: subjOptional,
      });
      setSubjName("");
      toast.success("Exam subject added.");
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add exam subject.");
    }
  }

  function handleAddSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!examDetail) return;
    try {
      const targetSubjId = schedSubjectId || examDetail.subjects[0]?.id || "";
      saveExamScheduleEntry({
        exam_id: examDetail.exam.id,
        exam_subject_id: targetSubjId,
        exam_date: schedDate,
        start_time: schedStart,
        end_time: schedEnd,
        room_venue: schedRoom,
        invigilator_user_ids: schedInvigId ? [schedInvigId] : [],
      });
      toast.success("Timetable paper scheduled cleanly (no conflicts).");
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Timetable conflict or error.");
    }
  }

  async function handleUploadTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!tplFile) {
      toast.error("Please select a school report card PDF file.");
      return;
    }
    try {
      const created = await uploadReportCardTemplate({
        file: tplFile,
        name: tplName,
        branch_id: effectiveBranchId === "all" ? null : effectiveBranchId,
        academic_year: tplYear,
        grades: tplGrades
          .split(",")
          .map((g) => g.trim())
          .filter(Boolean),
        school_approved: tplApproved,
      });
      setTplName("");
      setTplFile(null);
      toast.success(
        `Uploaded "${created.name}" (${created.mode === "fillable_acroform" ? `${created.detected_acro_fields.length} AcroForm fields` : `${created.page_dimensions.length} static page(s)`}).`,
      );
      setMapperTemplate(created);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload PDF template.");
    }
  }

  async function handleReplaceTemplatePdf(template: ReportCardTemplate, file: File) {
    try {
      const updated = await replaceReportCardTemplateVersion({
        templateId: template.id,
        file,
        changeNote: "Staff replaced PDF template version",
      });
      toast.success(`Template updated to v${updated.current_version}.`);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to replace template PDF.");
    }
  }

  async function handleGenerateReportCards() {
    if (!examDetail) return;
    setRcGenerating(true);
    setRcBlocked([]);
    try {
      const res = await generateReportCardsBatch({
        examId: examDetail.exam.id,
        scope: rcScope,
        classId: rcClassId || examDetail.classes[0]?.id,
        studentId: rcStudentId || allStudentsForExam[0]?.id,
        grade: rcGrade || examDetail.exam.grades[0],
        templateId: rcTemplateId || null,
        principalRemarks: rcPrincipalRemarks,
      });
      setRcBlocked(res.blocked);
      if (res.generated.length > 0) {
        toast.success(`Generated ${res.generated.length} report card PDF(s).`);
      }
      if (res.blocked.length > 0) {
        toast.warning(`${res.blocked.length} student(s) blocked due to missing/unapproved marks.`);
      }
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Report card generation failed.");
    } finally {
      setRcGenerating(false);
    }
  }

  function handleSaveAmendment(e: React.FormEvent) {
    e.preventDefault();
    if (!examDetail || !inspectSheet || !amendRow) return;
    try {
      amendApprovedStudentMark({
        exam_id: examDetail.exam.id,
        exam_subject_id: inspectSheet.subjectConfig.id,
        student_id: amendRow.studentId,
        patch: {
          student_id: amendRow.studentId,
          marks_obtained: amendRow.status === "present" ? Number(amendRow.marksObtained) : null,
          status: amendRow.status,
        },
        reason: amendRow.reason,
      });
      toast.success(`Controlled mark amendment saved & audited for ${amendRow.studentName}.`);
      setAmendRow(null);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Amendment failed.");
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Academics"
        title="Examinations, Grading & Report Cards"
        description="Configure exam types, timetables, conflict detection, marks moderation, PDF templates, and confidential report card publishing."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Campus selector"
              value={effectiveBranchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="h-9 w-52 py-0 text-xs"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
            {activeExams.length > 0 && (
              <Select
                aria-label="Active examination selector"
                value={currentExamId}
                onChange={(e) => setSelectedExamId(e.target.value)}
                className="h-9 w-56 py-0 text-xs"
              >
                {activeExams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.name} ({ex.academic_year})
                  </option>
                ))}
              </Select>
            )}
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <StatCard
          label="Active Examinations"
          value={activeExams.length}
          hint="Selected campus"
          icon={GraduationCap}
        />
        <StatCard
          label="Configured Subjects"
          value={examDetail?.subjects.length ?? 0}
          hint={examDetail?.exam.name ?? "Select exam"}
          icon={ClipboardCheck}
          tone="muted"
        />
        <StatCard
          label="Approved Sheets"
          value={`${approvedSubmissionsCount} / ${examDetail?.submissions.length ?? 0}`}
          hint="Marks moderation"
          icon={CheckCircle2}
          tone="signal"
        />
        <StatCard
          label="Published Cards"
          value={reportCards.filter((r) => r.status === "published").length}
          hint={`${templates.length} PDF template(s)`}
          icon={FileCheck2}
          tone="ember"
        />
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Examinations workspace tabs"
        className="mb-6 flex flex-wrap gap-1.5 rounded-[14px] border border-line bg-paper-2/70 p-1.5"
      >
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              "rounded-[10px] px-3.5 py-2 text-xs font-semibold transition",
              activeTab === tab.id
                ? "bg-[color:var(--signal)] text-white shadow-2xs"
                : "text-[color:var(--ink-soft)] hover:bg-paper hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: EXAMINATIONS & SUBJECTS */}
      {activeTab === "exams" && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
            <SectionCard
              title="Create Examination"
              description="Define term, campus classes/sections, exam window, and grading scale."
            >
              <form onSubmit={handleCreateExam} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Examination Name" required>
                    <TextInput
                      placeholder="e.g. Half-Yearly Examination 2026"
                      value={examName}
                      onChange={(e) => setExamName(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Exam Type" required>
                    <Select
                      value={examTypeId || examTypes[0]?.id || ""}
                      onChange={(e) => setExamTypeId(e.target.value)}
                    >
                      {examTypes
                        .filter((t) => t.active)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.code})
                          </option>
                        ))}
                    </Select>
                  </Field>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Academic Year" required>
                    <TextInput
                      value={academicYear}
                      onChange={(e) => setAcademicYear(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Start Date" required>
                    <TextInput
                      type="date"
                      value={examStartDate}
                      onChange={(e) => setExamStartDate(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="End Date" required>
                    <TextInput
                      type="date"
                      value={examEndDate}
                      onChange={(e) => setExamEndDate(e.target.value)}
                      required
                    />
                  </Field>
                </div>

                <Field
                  label="Select Classes / Sections"
                  hint="Only students enrolled in selected sections appear in marks sheets."
                >
                  <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-[12px] border border-line bg-paper-2/50 p-2.5">
                    {dbClasses.map((cls) => {
                      const checked = selectedClassIds.includes(cls.id);
                      return (
                        <button
                          key={cls.id}
                          type="button"
                          onClick={() => toggleClassId(cls.id)}
                          className={cn(
                            "rounded-[8px] border px-2.5 py-1 text-xs font-medium transition",
                            checked
                              ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                              : "border-line bg-paper text-[color:var(--ink-soft)]",
                          )}
                        >
                          Grade {cls.grade}-{cls.section}
                        </button>
                      );
                    })}
                  </div>
                </Field>

                <PrimaryButton type="submit" className="w-full sm:w-auto">
                  <Plus className="h-4 w-4" />
                  Create Examination
                </PrimaryButton>
              </form>
            </SectionCard>

            <SectionCard
              title="Configurable Exam Types"
              description="System defaults start unapproved until confirmed by school administration; add custom assessment types anytime."
            >
              <form onSubmit={handleCreateExamType} className="mb-4 flex flex-wrap items-end gap-2">
                <Field label="Code" className="w-28">
                  <TextInput
                    placeholder="PREBOARD"
                    value={newTypeCode}
                    onChange={(e) => setNewTypeCode(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Exam Type Name" className="min-w-[180px] flex-1">
                  <TextInput
                    placeholder="Pre-Board Examination"
                    value={newTypeName}
                    onChange={(e) => setNewTypeName(e.target.value)}
                    required
                  />
                </Field>
                <GhostButton type="submit" className="h-10">
                  <Plus className="h-4 w-4" />
                  Add Type
                </GhostButton>
              </form>

              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {examTypes.map((et) => (
                  <div
                    key={et.id}
                    className="flex items-center justify-between gap-2 rounded-[10px] border border-line bg-paper-2/40 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold">{et.name}</span>{" "}
                      <span className="mono text-[10px] text-[color:var(--ink-soft)]">
                        ({et.code})
                      </span>
                    </div>
                    <StatusPill status={et.school_approved ? "approved" : "pending"}>
                      {et.school_approved ? "Approved" : "Default Draft"}
                    </StatusPill>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          {/* Examinations List & Selected Exam Subject Configuration */}
          {examDetail ? (
            <SectionCard
              title={`Subjects & Marks Scheme — ${examDetail.exam.name}`}
              description={`Exam Code: ${examDetail.exam.exam_code} · Grades: ${examDetail.exam.grades.join(", ")}`}
              actions={
                <GhostButton
                  type="button"
                  onClick={() => {
                    archiveExamination(examDetail.exam.id, !examDetail.exam.archived);
                    toast.success(
                      examDetail.exam.archived ? "Examination restored." : "Examination archived.",
                    );
                    refresh();
                  }}
                >
                  {examDetail.exam.archived ? "Restore" : "Archive Exam"}
                </GhostButton>
              }
            >
              <form
                onSubmit={handleAddSubject}
                className="mb-5 space-y-3 rounded-[14px] border border-line bg-paper-2/40 p-4"
              >
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="Class / Section" required>
                    <Select
                      value={subjClassId || examDetail.classes[0]?.id || ""}
                      onChange={(e) => setSubjClassId(e.target.value)}
                    >
                      {examDetail.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          Grade {c.grade}-{c.section}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Subject Name" required>
                    <TextInput
                      placeholder="Mathematics"
                      value={subjName}
                      onChange={(e) => setSubjName(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Max Marks" required>
                    <TextInput
                      type="number"
                      min={1}
                      value={subjMax}
                      onChange={(e) => setSubjMax(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Passing Marks" required>
                    <TextInput
                      type="number"
                      min={0}
                      value={subjPass}
                      onChange={(e) => setSubjPass(e.target.value)}
                      required
                    />
                  </Field>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={subjHasComponents}
                      onChange={(e) => setSubjHasComponents(e.target.checked)}
                    />
                    Enable Theory / Practical / Internal component breakdown
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      checked={subjOptional}
                      onChange={(e) => setSubjOptional(e.target.checked)}
                    />
                    Optional Subject
                  </label>
                </div>

                {subjHasComponents && (
                  <div className="grid gap-2.5 sm:grid-cols-6">
                    <Field label="Theory Max">
                      <TextInput
                        type="number"
                        min={0}
                        value={theoryMax}
                        onChange={(e) => setTheoryMax(e.target.value)}
                      />
                    </Field>
                    <Field label="Theory Wt %">
                      <TextInput
                        type="number"
                        min={0}
                        max={100}
                        value={theoryWeight}
                        onChange={(e) => setTheoryWeight(e.target.value)}
                      />
                    </Field>
                    <Field label="Practical Max">
                      <TextInput
                        type="number"
                        min={0}
                        value={practicalMax}
                        onChange={(e) => setPracticalMax(e.target.value)}
                      />
                    </Field>
                    <Field label="Practical Wt %">
                      <TextInput
                        type="number"
                        min={0}
                        max={100}
                        value={practicalWeight}
                        onChange={(e) => setPracticalWeight(e.target.value)}
                      />
                    </Field>
                    <Field label="Internal Max">
                      <TextInput
                        type="number"
                        min={0}
                        value={internalMax}
                        onChange={(e) => setInternalMax(e.target.value)}
                      />
                    </Field>
                    <Field label="Internal Wt %">
                      <TextInput
                        type="number"
                        min={0}
                        max={100}
                        value={internalWeight}
                        onChange={(e) => setInternalWeight(e.target.value)}
                      />
                    </Field>
                  </div>
                )}

                <PrimaryButton type="submit" className="h-9 px-3.5 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  Add Subject Paper
                </PrimaryButton>
              </form>

              {examDetail.subjects.length === 0 ? (
                <EmptyState
                  title="No subjects configured yet"
                  description="Add at least one subject paper above to enable timetable scheduling and teacher marks entry."
                />
              ) : (
                <TableWrap>
                  <thead>
                    <tr>
                      <Th>Class</Th>
                      <Th>Subject</Th>
                      <Th>Max / Pass</Th>
                      <Th>Components</Th>
                      <Th>Flags</Th>
                      <Th className="text-right">Action</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {examDetail.subjects.map((s) => {
                      const cls = examDetail.classes.find((c) => c.id === s.class_id);
                      return (
                        <tr key={s.id}>
                          <Td className="mono text-xs">
                            {cls ? `Grade ${cls.grade}-${cls.section}` : s.class_id}
                          </Td>
                          <Td className="font-semibold">{s.subject}</Td>
                          <Td className="mono text-xs">
                            {s.max_marks} / {s.passing_marks}
                          </Td>
                          <Td className="text-xs text-[color:var(--ink-soft)]">
                            {s.has_components
                              ? `T:${s.components.theory_max} P:${s.components.practical_max} I:${s.components.internal_max}`
                              : "Single paper"}
                          </Td>
                          <Td>
                            {s.is_optional ? (
                              <StatusPill status="pending">Optional</StatusPill>
                            ) : (
                              <StatusPill status="approved">Core</StatusPill>
                            )}
                          </Td>
                          <Td className="text-right">
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  deleteExamSubject(s.id);
                                  toast.success(`Removed ${s.subject}.`);
                                  refresh();
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error ? err.message : "Cannot remove subject.",
                                  );
                                }
                              }}
                              aria-label={`Delete ${s.subject}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-line text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </TableWrap>
              )}
            </SectionCard>
          ) : (
            <EmptyState
              title="Create your first examination"
              description="Once an examination is created, you can configure subjects, schedules, and report cards."
              icon={GraduationCap}
            />
          )}
        </div>
      )}

      {/* TAB 2: EXAM TIMETABLE & CONFLICTS */}
      {activeTab === "timetable" && (
        <div className="space-y-6">
          {!examDetail ? (
            <EmptyState title="Select or create an examination first" icon={CalendarClock} />
          ) : (
            <>
              {examDetail.conflicts.length > 0 && (
                <div className="rounded-[16px] border border-destructive/40 bg-destructive/10 p-4 text-xs">
                  <div className="mb-1.5 flex items-center gap-2 font-semibold text-destructive">
                    <AlertTriangle className="h-4 w-4" />
                    Timetable Conflicts Detected ({examDetail.conflicts.length})
                  </div>
                  <ul className="list-disc space-y-1 pl-5 text-foreground">
                    {examDetail.conflicts.map((c, idx) => (
                      <li key={idx}>{c.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              <SectionCard
                title={`Schedule Papers — ${examDetail.exam.name}`}
                description={`Window: ${examDetail.exam.start_date} to ${examDetail.exam.end_date}. Checks date window, class overlap, invigilator overlap, room clash, and duplicate papers.`}
                actions={
                  <PrimaryButton
                    type="button"
                    onClick={() => {
                      try {
                        const updated = publishExamTimetable(
                          examDetail.exam.id,
                          !examDetail.exam.timetable_published,
                        );
                        toast.success(
                          updated.timetable_published
                            ? "Exam timetable published to teachers and students."
                            : "Exam timetable unpublished.",
                        );
                        refresh();
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Failed to publish timetable.",
                        );
                      }
                    }}
                  >
                    <Send className="h-4 w-4" />
                    {examDetail.exam.timetable_published
                      ? "Unpublish Timetable"
                      : "Publish Timetable"}
                  </PrimaryButton>
                }
              >
                <form
                  onSubmit={handleAddSchedule}
                  className="mb-5 grid gap-3 rounded-[14px] border border-line bg-paper-2/40 p-4 sm:grid-cols-6"
                >
                  <Field label="Subject Paper" className="sm:col-span-2" required>
                    <Select
                      value={schedSubjectId || examDetail.subjects[0]?.id || ""}
                      onChange={(e) => setSchedSubjectId(e.target.value)}
                    >
                      {examDetail.subjects.map((s) => {
                        const cls = examDetail.classes.find((c) => c.id === s.class_id);
                        return (
                          <option key={s.id} value={s.id}>
                            {cls ? `${cls.grade}-${cls.section}` : ""} · {s.subject}
                          </option>
                        );
                      })}
                    </Select>
                  </Field>
                  <Field label="Date" required>
                    <TextInput
                      type="date"
                      value={schedDate}
                      onChange={(e) => setSchedDate(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Start Time" required>
                    <TextInput
                      type="time"
                      value={schedStart}
                      onChange={(e) => setSchedStart(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="End Time" required>
                    <TextInput
                      type="time"
                      value={schedEnd}
                      onChange={(e) => setSchedEnd(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Room / Venue" required>
                    <TextInput
                      value={schedRoom}
                      onChange={(e) => setSchedRoom(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Invigilator (Optional)" className="sm:col-span-3">
                    <Select value={schedInvigId} onChange={(e) => setSchedInvigId(e.target.value)}>
                      <option value="">-- Assign Invigilator --</option>
                      {staffUsers.map((st) => (
                        <option key={st.id} value={st.user_id ?? ""}>
                          {st.full_name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="flex items-end sm:col-span-3">
                    <PrimaryButton type="submit" disabled={examDetail.subjects.length === 0}>
                      <Plus className="h-4 w-4" />
                      Add to Timetable
                    </PrimaryButton>
                  </div>
                </form>

                {examDetail.schedules.length === 0 ? (
                  <EmptyState
                    title="No timetable entries scheduled"
                    description="Schedule papers above with date, timing, room, and invigilators."
                  />
                ) : (
                  <TableWrap>
                    <thead>
                      <tr>
                        <Th>Date & Time</Th>
                        <Th>Class</Th>
                        <Th>Subject</Th>
                        <Th>Venue</Th>
                        <Th>Invigilators</Th>
                        <Th>Status</Th>
                        <Th className="text-right">Remove</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {examDetail.schedules.map((row) => {
                        const cls = examDetail.classes.find((c) => c.id === row.class_id);
                        return (
                          <tr key={row.id}>
                            <Td className="mono text-xs">
                              {row.exam_date} · {row.start_time}–{row.end_time}
                            </Td>
                            <Td className="text-xs font-medium">
                              {cls ? `Grade ${cls.grade}-${cls.section}` : row.class_id}
                            </Td>
                            <Td className="font-semibold">{row.subject}</Td>
                            <Td className="text-xs">{row.room_venue}</Td>
                            <Td className="text-xs text-[color:var(--ink-soft)]">
                              {row.invigilator_names.join(", ") || "Unassigned"}
                            </Td>
                            <Td>
                              <StatusPill status={row.published ? "published" : "draft"}>
                                {row.published ? "Published" : "Draft"}
                              </StatusPill>
                            </Td>
                            <Td className="text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  deleteExamScheduleEntry(row.id);
                                  refresh();
                                }}
                                aria-label="Remove timetable row"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-line text-destructive hover:bg-destructive/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                )}
              </SectionCard>
            </>
          )}
        </div>
      )}

      {/* TAB 3: MARKS MODERATION & AMENDMENTS */}
      {activeTab === "moderation" && (
        <div className="space-y-6">
          {!examDetail ? (
            <EmptyState title="Select an examination to moderate marks" icon={ClipboardCheck} />
          ) : (
            <>
              <SectionCard
                title={`Subject Marks Moderation — ${examDetail.exam.name}`}
                description="Review teacher submissions, return for correction with remarks, approve (locking marks), publish to students, or apply audited amendments."
              >
                {examDetail.submissions.length === 0 ? (
                  <EmptyState
                    title="No subject marks sheets yet"
                    description="Add subjects under 'Examinations & Subjects' to initialize subject marks buckets."
                  />
                ) : (
                  <TableWrap>
                    <thead>
                      <tr>
                        <Th>Class</Th>
                        <Th>Subject</Th>
                        <Th>Stage</Th>
                        <Th>Submitted By</Th>
                        <Th>Reviewer Remarks</Th>
                        <Th className="text-right">Moderation Actions</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {examDetail.submissions.map((sub) => {
                        const cls = examDetail.classes.find((c) => c.id === sub.class_id);
                        return (
                          <tr key={sub.id}>
                            <Td className="mono text-xs">
                              {cls ? `Grade ${cls.grade}-${cls.section}` : sub.class_id}
                            </Td>
                            <Td className="font-semibold">{sub.subject}</Td>
                            <Td>
                              <StatusPill status={sub.stage}>{sub.stage}</StatusPill>
                            </Td>
                            <Td className="text-xs text-[color:var(--ink-soft)]">
                              {sub.submitted_by_name ?? sub.last_saved_by_name ?? "—"}
                            </Td>
                            <Td className="max-w-[200px] truncate text-xs text-[color:var(--ink-soft)]">
                              {sub.reviewer_remarks || "—"}
                            </Td>
                            <Td className="text-right">
                              <div className="flex flex-wrap justify-end gap-1.5">
                                <GhostButton
                                  type="button"
                                  className="h-8 px-2.5 text-xs"
                                  onClick={() => setInspectSubjId(sub.exam_subject_id)}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Inspect
                                </GhostButton>
                                {sub.stage === "submitted" && (
                                  <GhostButton
                                    type="button"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => {
                                      transitionMarksSubmission({
                                        exam_id: examDetail.exam.id,
                                        exam_subject_id: sub.exam_subject_id,
                                        action: "start_review",
                                      });
                                      toast.success("Moved to Under Review.");
                                      refresh();
                                    }}
                                  >
                                    Review
                                  </GhostButton>
                                )}
                                {(sub.stage === "submitted" ||
                                  sub.stage === "under_review" ||
                                  sub.stage === "draft") && (
                                  <PrimaryButton
                                    type="button"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => {
                                      try {
                                        transitionMarksSubmission({
                                          exam_id: examDetail.exam.id,
                                          exam_subject_id: sub.exam_subject_id,
                                          action: "approve",
                                        });
                                        toast.success(`Approved ${sub.subject} marks (locked).`);
                                        refresh();
                                      } catch (err) {
                                        toast.error(err instanceof Error ? err.message : "Failed.");
                                      }
                                    }}
                                  >
                                    <Lock className="h-3.5 w-3.5" />
                                    Approve
                                  </PrimaryButton>
                                )}
                                {sub.stage === "approved" && (
                                  <PrimaryButton
                                    type="button"
                                    className="h-8 px-2.5 text-xs"
                                    onClick={() => {
                                      transitionMarksSubmission({
                                        exam_id: examDetail.exam.id,
                                        exam_subject_id: sub.exam_subject_id,
                                        action: "publish",
                                      });
                                      toast.success(
                                        `Published ${sub.subject} results to students.`,
                                      );
                                      refresh();
                                    }}
                                  >
                                    <Send className="h-3.5 w-3.5" />
                                    Publish Results
                                  </PrimaryButton>
                                )}
                              </div>
                            </Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </TableWrap>
                )}
              </SectionCard>

              {inspectSheet && (
                <SectionCard
                  title={`Marks Sheet — ${inspectSheet.subjectConfig.subject} (Grade ${inspectSheet.cls.grade}-${inspectSheet.cls.section})`}
                  description={`Stage: ${inspectSheet.submission.stage} · Max ${inspectSheet.subjectConfig.max_marks} · Pass ${inspectSheet.subjectConfig.passing_marks}`}
                  actions={
                    (inspectSheet.submission.stage === "submitted" ||
                      inspectSheet.submission.stage === "under_review") && (
                      <div className="flex flex-wrap items-center gap-2">
                        <TextInput
                          placeholder="Correction remark for teacher…"
                          value={returnRemark}
                          onChange={(e) => setReturnRemark(e.target.value)}
                          className="h-8 w-56 py-1 text-xs"
                        />
                        <GhostButton
                          type="button"
                          className="h-8 px-3 text-xs text-destructive"
                          onClick={() => {
                            try {
                              transitionMarksSubmission({
                                exam_id: inspectSheet.exam.id,
                                exam_subject_id: inspectSheet.subjectConfig.id,
                                action: "return",
                                remarks: returnRemark,
                              });
                              setReturnRemark("");
                              toast.success("Marks sheet returned to teacher with remarks.");
                              refresh();
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Failed to return.");
                            }
                          }}
                        >
                          Return to Teacher
                        </GhostButton>
                      </div>
                    )
                  }
                >
                  <TableWrap>
                    <thead>
                      <tr>
                        <Th>Roll / Adm</Th>
                        <Th>Student</Th>
                        <Th>Status</Th>
                        <Th>Marks Obtained</Th>
                        <Th>Amendments</Th>
                        <Th className="text-right">Controlled Edit</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {inspectSheet.rows.map((row) => (
                        <tr key={row.student.id}>
                          <Td className="mono text-xs">
                            #{row.student.roll_no ?? "—"} · {row.student.admission_no}
                          </Td>
                          <Td className="font-medium">{row.student.full_name}</Td>
                          <Td>
                            <StatusPill status={row.mark?.status ?? "incomplete"}>
                              {row.mark?.status ?? "incomplete"}
                            </StatusPill>
                          </Td>
                          <Td className="mono font-semibold">
                            {row.computedObtained != null
                              ? `${row.computedObtained} / ${inspectSheet.subjectConfig.max_marks}`
                              : "—"}
                          </Td>
                          <Td className="text-xs text-[color:var(--ink-soft)]">
                            {row.mark?.amendment_history.length
                              ? `${row.mark.amendment_history.length} amendment(s) — last: "${row.mark.amendment_history[0]!.reason}"`
                              : "Original"}
                          </Td>
                          <Td className="text-right">
                            {(inspectSheet.submission.stage === "approved" ||
                              inspectSheet.submission.stage === "published") &&
                            row.mark ? (
                              <GhostButton
                                type="button"
                                className="h-8 px-2.5 text-xs"
                                onClick={() =>
                                  setAmendRow({
                                    studentId: row.student.id,
                                    studentName: row.student.full_name,
                                    marksObtained: String(row.computedObtained ?? 0),
                                    status: row.mark?.status ?? "present",
                                    reason: "",
                                  })
                                }
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Amend
                              </GhostButton>
                            ) : (
                              <span className="text-xs text-[color:var(--ink-soft)]">
                                Unapproved
                              </span>
                            )}
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>

                  {amendRow && (
                    <form
                      onSubmit={handleSaveAmendment}
                      className="mt-4 space-y-3 rounded-[14px] border border-[color:var(--signal)] bg-[color:var(--signal-soft)]/30 p-4"
                    >
                      <div className="text-xs font-semibold">
                        Controlled Post-Approval Amendment — {amendRow.studentName}
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Status">
                          <Select
                            value={amendRow.status}
                            onChange={(e) =>
                              setAmendRow({
                                ...amendRow,
                                status: e.target.value as StudentMarkAttendanceStatus,
                              })
                            }
                          >
                            <option value="present">Present</option>
                            <option value="absent">Absent</option>
                            <option value="exempted">Exempted</option>
                            <option value="mid_year_exempt">Mid-Year Exempt</option>
                          </Select>
                        </Field>
                        <Field label={`New Marks (Max ${inspectSheet.subjectConfig.max_marks})`}>
                          <TextInput
                            type="number"
                            min={0}
                            max={inspectSheet.subjectConfig.max_marks}
                            step="0.5"
                            disabled={amendRow.status !== "present"}
                            value={amendRow.marksObtained}
                            onChange={(e) =>
                              setAmendRow({ ...amendRow, marksObtained: e.target.value })
                            }
                            required={amendRow.status === "present"}
                          />
                        </Field>
                        <Field label="Mandatory Amendment Reason" required>
                          <TextInput
                            placeholder="Re-evaluation totaling correction"
                            value={amendRow.reason}
                            onChange={(e) => setAmendRow({ ...amendRow, reason: e.target.value })}
                            required
                          />
                        </Field>
                      </div>
                      <div className="flex gap-2">
                        <PrimaryButton type="submit" className="h-8 px-3 text-xs">
                          Record Audited Amendment
                        </PrimaryButton>
                        <GhostButton
                          type="button"
                          className="h-8 px-3 text-xs"
                          onClick={() => setAmendRow(null)}
                        >
                          Cancel
                        </GhostButton>
                      </div>
                    </form>
                  )}
                </SectionCard>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 4: GRADING RULES */}
      {activeTab === "grading" && selectedGrading && (
        <SectionCard
          title="Configurable Grading & Passing Rules"
          description="Editable template — school-specific passing rules and grade boundaries are never locked and require school administration confirmation."
          actions={
            <StatusPill status={gradingSchoolApproved ? "approved" : "pending"}>
              {gradingSchoolApproved ? "School Approved Policy" : "Configurable Draft Template"}
            </StatusPill>
          }
        >
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Rule Set Name">
                <TextInput value={gradingName} onChange={(e) => setGradingName(e.target.value)} />
              </Field>
              <Field label="Overall Pass Threshold (%)">
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  value={gradingPassPct}
                  onChange={(e) => setGradingPassPct(e.target.value)}
                />
              </Field>
              <Field label="School Approval Confirmation">
                <Select
                  value={gradingSchoolApproved ? "approved" : "draft"}
                  onChange={(e) => setGradingSchoolApproved(e.target.value === "approved")}
                >
                  <option value="draft">Draft / Pending Confirmation</option>
                  <option value="approved">Confirmed School Policy</option>
                </Select>
              </Field>
            </div>

            <div className="flex flex-wrap gap-5 text-xs">
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={gradingRequireSubjPass}
                  onChange={(e) => setGradingRequireSubjPass(e.target.checked)}
                />
                Require passing every core subject to pass overall
              </label>
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={gradingAbsentCounts}
                  onChange={(e) => setGradingAbsentCounts(e.target.checked)}
                />
                Count Absent papers in aggregate maximum denominator
              </label>
            </div>

            <TableWrap>
              <thead>
                <tr>
                  <Th>Grade</Th>
                  <Th>Min %</Th>
                  <Th>Max %</Th>
                  <Th>Grade Points</Th>
                  <Th>Descriptor</Th>
                  <Th>Pass Band</Th>
                </tr>
              </thead>
              <tbody>
                {gradingBands.map((band, idx) => (
                  <tr key={band.id}>
                    <Td>
                      <TextInput
                        value={band.grade}
                        onChange={(e) =>
                          setGradingBands((prev) =>
                            prev.map((b, i) => (i === idx ? { ...b, grade: e.target.value } : b)),
                          )
                        }
                        className="h-8 w-20 py-1 text-xs"
                      />
                    </Td>
                    <Td>
                      <TextInput
                        type="number"
                        value={band.min_pct}
                        onChange={(e) =>
                          setGradingBands((prev) =>
                            prev.map((b, i) =>
                              i === idx ? { ...b, min_pct: Number(e.target.value) } : b,
                            ),
                          )
                        }
                        className="h-8 w-20 py-1 text-xs"
                      />
                    </Td>
                    <Td>
                      <TextInput
                        type="number"
                        value={band.max_pct}
                        onChange={(e) =>
                          setGradingBands((prev) =>
                            prev.map((b, i) =>
                              i === idx ? { ...b, max_pct: Number(e.target.value) } : b,
                            ),
                          )
                        }
                        className="h-8 w-20 py-1 text-xs"
                      />
                    </Td>
                    <Td>
                      <TextInput
                        type="number"
                        value={band.grade_points ?? 0}
                        onChange={(e) =>
                          setGradingBands((prev) =>
                            prev.map((b, i) =>
                              i === idx ? { ...b, grade_points: Number(e.target.value) } : b,
                            ),
                          )
                        }
                        className="h-8 w-20 py-1 text-xs"
                      />
                    </Td>
                    <Td>
                      <TextInput
                        value={band.descriptor}
                        onChange={(e) =>
                          setGradingBands((prev) =>
                            prev.map((b, i) =>
                              i === idx ? { ...b, descriptor: e.target.value } : b,
                            ),
                          )
                        }
                        className="h-8 min-w-[140px] py-1 text-xs"
                      />
                    </Td>
                    <Td>
                      <input
                        type="checkbox"
                        checked={band.pass_grade}
                        onChange={(e) =>
                          setGradingBands((prev) =>
                            prev.map((b, i) =>
                              i === idx ? { ...b, pass_grade: e.target.checked } : b,
                            ),
                          )
                        }
                      />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>

            <PrimaryButton
              type="button"
              onClick={() => {
                try {
                  saveGradingConfig({
                    ...selectedGrading,
                    name: gradingName,
                    pass_threshold_pct: Number(gradingPassPct),
                    require_subject_pass: gradingRequireSubjPass,
                    absent_counts_in_denominator: gradingAbsentCounts,
                    school_approved: gradingSchoolApproved,
                    grade_bands: gradingBands,
                  });
                  toast.success("Grading configuration saved.");
                  refresh();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed to save rules.");
                }
              }}
            >
              <Sliders className="h-4 w-4" />
              Save Grading Configuration
            </PrimaryButton>
          </div>
        </SectionCard>
      )}

      {/* TAB 5: PDF TEMPLATES */}
      {activeTab === "templates" && (
        <div className="space-y-6">
          <SectionCard
            title="Upload School Report Card PDF Template"
            description="Upload your official fillable AcroForm PDF or static PDF layout. Field detection and interactive coordinate mapping open immediately after upload."
          >
            <form onSubmit={handleUploadTemplate} className="grid gap-3 sm:grid-cols-4">
              <Field label="Template Name" required>
                <TextInput
                  placeholder="Chrysalis Middle School Term Card"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  required
                />
              </Field>
              <Field label="Academic Year" required>
                <TextInput value={tplYear} onChange={(e) => setTplYear(e.target.value)} required />
              </Field>
              <Field label="Target Grades (comma-separated)">
                <TextInput
                  placeholder="6, 7, 8"
                  value={tplGrades}
                  onChange={(e) => setTplGrades(e.target.value)}
                />
              </Field>
              <Field label="Template PDF (.pdf)" required>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => setTplFile(e.target.files?.[0] ?? null)}
                  className="block w-full rounded-[12px] border border-line bg-paper-2 px-3 py-2 text-xs"
                  required
                />
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={tplApproved}
                    onChange={(e) => setTplApproved(e.target.checked)}
                  />
                  Mark as school-approved official template
                </label>
                <PrimaryButton type="submit">
                  <Upload className="h-4 w-4" />
                  Upload & Inspect PDF Template
                </PrimaryButton>
              </div>
            </form>
          </SectionCard>

          <SectionCard
            title="Configured Report Card Templates"
            description="Map AcroForm fields or click-to-place static overlay coordinates, test-render with sample data, or replace PDF versions."
          >
            {templates.length === 0 ? (
              <EmptyState
                title="No report card PDF templates uploaded"
                description="Upload a school PDF above. Without an approved school template, batch generation defaults to clearly watermarked 'SYSTEM DRAFT PREVIEW' sheets."
              />
            ) : (
              <div className="space-y-3">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/40 p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{tpl.name}</span>
                        <StatusPill status={tpl.school_approved ? "approved" : "pending"}>
                          {tpl.school_approved ? "Approved Template" : "Draft Template"}
                        </StatusPill>
                        <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                          v{tpl.current_version} · {tpl.mode} · {tpl.field_mappings.length} mapped
                          fields
                        </span>
                      </div>
                      <div className="text-xs text-[color:var(--ink-soft)]">
                        AY {tpl.academic_year} ·{" "}
                        {tpl.grades.length > 0 ? `Grades ${tpl.grades.join(", ")}` : "All grades"} ·{" "}
                        {tpl.page_dimensions.length} page(s) · {tpl.detected_acro_fields.length}{" "}
                        AcroForm fields
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <GhostButton
                        type="button"
                        className="h-8 px-3 text-xs"
                        onClick={() => setMapperTemplate(tpl)}
                      >
                        <Sliders className="h-3.5 w-3.5" />
                        Configure Mapping & Test
                      </GhostButton>
                      <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[12px] border border-line bg-paper px-3 text-xs font-medium text-[color:var(--ink-soft)] hover:text-foreground">
                        <Upload className="h-3.5 w-3.5" />
                        Replace PDF
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleReplaceTemplatePdf(tpl, f);
                          }}
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 6: REPORT CARDS & PUBLISHING */}
      {activeTab === "report_cards" && (
        <div className="space-y-6">
          {!examDetail ? (
            <EmptyState title="Select an examination to generate report cards" icon={Award} />
          ) : (
            <>
              <SectionCard
                title={`Generate Report Cards — ${examDetail.exam.name}`}
                description="Generates confidential PDFs strictly from approved marks. Incomplete or unapproved student records are blocked with explicit reasons."
              >
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field label="Generation Scope">
                      <Select
                        value={rcScope}
                        onChange={(e) =>
                          setRcScope(e.target.value as "student" | "section" | "class")
                        }
                      >
                        <option value="section">Class / Section</option>
                        <option value="class">Entire Grade</option>
                        <option value="student">Single Student</option>
                      </Select>
                    </Field>
                    {rcScope === "section" && (
                      <Field label="Target Section">
                        <Select
                          value={rcClassId || examDetail.classes[0]?.id || ""}
                          onChange={(e) => setRcClassId(e.target.value)}
                        >
                          {examDetail.classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              Grade {c.grade}-{c.section}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    )}
                    {rcScope === "class" && (
                      <Field label="Target Grade">
                        <Select
                          value={rcGrade || examDetail.exam.grades[0] || ""}
                          onChange={(e) => setRcGrade(e.target.value)}
                        >
                          {examDetail.exam.grades.map((g) => (
                            <option key={g} value={g}>
                              Grade {g}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    )}
                    {rcScope === "student" && (
                      <Field label="Target Student">
                        <Select
                          value={rcStudentId || allStudentsForExam[0]?.id || ""}
                          onChange={(e) => setRcStudentId(e.target.value)}
                        >
                          {allStudentsForExam.map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.full_name} ({st.admission_no})
                            </option>
                          ))}
                        </Select>
                      </Field>
                    )}
                    <Field label="PDF Template">
                      <Select
                        value={rcTemplateId}
                        onChange={(e) => setRcTemplateId(e.target.value)}
                      >
                        <option value="">System Draft Fallback (Watermarked Preview)</option>
                        {templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} ({t.school_approved ? "Approved" : "Draft"})
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Principal Remarks (Optional)">
                      <TextInput
                        placeholder="Commendable effort throughout term"
                        value={rcPrincipalRemarks}
                        onChange={(e) => setRcPrincipalRemarks(e.target.value)}
                      />
                    </Field>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-line bg-paper-2/50 px-4 py-3 text-xs">
                    <div>
                      Readiness Check:{" "}
                      <strong>{readinessList.filter((r) => r.ready).length}</strong> ready ·{" "}
                      <strong>{readinessList.filter((r) => !r.ready).length}</strong>{" "}
                      pending/blocked
                    </div>
                    <PrimaryButton
                      type="button"
                      loading={rcGenerating}
                      onClick={() => void handleGenerateReportCards()}
                    >
                      <FilePlus2 className="h-4 w-4" />
                      Generate Confidential Report Cards
                    </PrimaryButton>
                  </div>

                  {rcBlocked.length > 0 && (
                    <div className="rounded-[12px] border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                      <div className="mb-1 flex items-center gap-1.5 font-semibold text-amber-700 dark:text-amber-400">
                        <ShieldAlert className="h-4 w-4" />
                        Blocked Students (Missing or Unapproved Marks):
                      </div>
                      <ul className="list-disc space-y-1 pl-5">
                        {rcBlocked.map((b, i) => (
                          <li key={i}>
                            <strong>{b.studentName}:</strong> {b.reasons.join("; ")}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </SectionCard>

              <SectionCard
                title="Generated Report Cards & Publishing"
                description="Confidential: strictly scoped to the individual student/parent (once published) and authorized branch staff."
                actions={
                  reportCards.some(
                    (r) => r.status !== "published" && r.status !== "superseded",
                  ) && (
                    <PrimaryButton
                      type="button"
                      className="h-8 px-3 text-xs"
                      onClick={() => {
                        try {
                          const ids = reportCards
                            .filter((r) => r.status !== "published" && r.status !== "superseded")
                            .map((r) => r.id);
                          const res = publishReportCards(ids);
                          toast.success(`Published ${res.length} confidential report card(s).`);
                          refresh();
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : "Failed to publish.");
                        }
                      }}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Publish All Ready Cards
                    </PrimaryButton>
                  )
                }
              >
                {reportCards.length === 0 ? (
                  <EmptyState
                    title="No report cards generated for this exam"
                    description="Approve subject marks in Marks Moderation, then generate confidential PDFs above."
                  />
                ) : (
                  <TableWrap>
                    <thead>
                      <tr>
                        <Th>Report No</Th>
                        <Th>Student ID</Th>
                        <Th>Result</Th>
                        <Th>Version</Th>
                        <Th>Status</Th>
                        <Th className="text-right">Actions</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {reportCards.map((rc: ReportCardRecord) => (
                        <tr key={rc.id}>
                          <Td className="mono text-xs font-semibold">{rc.report_no}</Td>
                          <Td className="text-xs">
                            {allStudentsForExam.find((s) => s.id === rc.student_id)?.full_name ??
                              rc.student_id}
                          </Td>
                          <Td className="mono text-xs">
                            {rc.result_snapshot.percentage != null
                              ? `${rc.result_snapshot.percentage}% (${rc.result_snapshot.overall_grade ?? "—"})`
                              : rc.result_snapshot.pass_fail_label}
                          </Td>
                          <Td className="mono text-xs">
                            v{rc.version} ·{" "}
                            {rc.used_approved_template ? "Official" : "Draft Preview"}
                          </Td>
                          <Td>
                            <StatusPill status={rc.status}>{rc.status}</StatusPill>
                          </Td>
                          <Td className="text-right">
                            <div className="flex flex-wrap justify-end gap-1.5">
                              <GhostButton
                                type="button"
                                className="h-8 px-2.5 text-xs"
                                onClick={() =>
                                  setPreviewPdf({
                                    title: rc.filename,
                                    subtitle: `${rc.report_no} · v${rc.version}`,
                                    attachment: rc.attachment,
                                    rcId: rc.id,
                                  })
                                }
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Preview
                              </GhostButton>
                              <GhostButton
                                type="button"
                                className="h-8 px-2.5 text-xs"
                                onClick={() => void downloadConfidentialReportCard(rc.id)}
                              >
                                <Download className="h-3.5 w-3.5" />
                              </GhostButton>
                              {rc.status === "generated" && (
                                <GhostButton
                                  type="button"
                                  className="h-8 px-2.5 text-xs"
                                  onClick={() => {
                                    reviewOrApproveReportCard({
                                      reportCardId: rc.id,
                                      action: "approve",
                                    });
                                    toast.success(`${rc.report_no} approved.`);
                                    refresh();
                                  }}
                                >
                                  Approve
                                </GhostButton>
                              )}
                              {(rc.status === "generated" ||
                                rc.status === "reviewed" ||
                                rc.status === "approved") && (
                                <PrimaryButton
                                  type="button"
                                  className="h-8 px-2.5 text-xs"
                                  onClick={() => {
                                    publishReportCards([rc.id]);
                                    toast.success(`${rc.report_no} published to Student Portal.`);
                                    refresh();
                                  }}
                                >
                                  Publish
                                </PrimaryButton>
                              )}
                            </div>
                          </Td>
                        </tr>
                      ))}
                    </tbody>
                  </TableWrap>
                )}
              </SectionCard>
            </>
          )}
        </div>
      )}

      <PdfPreviewModal
        open={!!previewPdf}
        title={previewPdf?.title ?? "PDF Preview"}
        subtitle={previewPdf?.subtitle}
        attachment={previewPdf?.attachment ?? null}
        onDownload={
          previewPdf?.rcId ? () => void downloadConfidentialReportCard(previewPdf.rcId!) : undefined
        }
        onClose={() => setPreviewPdf(null)}
      />

      <TemplateFieldMapperModal
        open={!!mapperTemplate}
        template={mapperTemplate}
        onSaved={refresh}
        onClose={() => setMapperTemplate(null)}
      />
    </div>
  );
}
