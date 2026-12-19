import { useEffect, useState } from "react";
import { Eye, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import {
  Field,
  GhostButton,
  PrimaryButton,
  Select,
  StatusPill,
  TextInput,
  useEscapeKey,
} from "@/components/portal/ui-kit";
import { updateReportCardTemplateConfig } from "@/lib/report-card-api";
import { renderReportCardPdfBytes } from "@/lib/report-card-pdf";
import { fileVault } from "@/lib/storage/file-vault";
import type {
  ReportCardFieldMapping,
  ReportCardResultSnapshot,
  ReportCardTemplate,
  ReportCardTemplateMode,
} from "@/lib/storage/types";

const ERP_FIELD_OPTIONS: Array<{ key: string; label: string }> = [
  { key: "student.full_name", label: "Student Full Name" },
  { key: "student.admission_no", label: "Admission Number" },
  { key: "student.roll_no", label: "Roll Number" },
  { key: "student.dob", label: "Date of Birth" },
  { key: "student.class_section", label: "Class & Section" },
  { key: "student.house", label: "House" },
  { key: "student.father_name", label: "Father's Name" },
  { key: "student.mother_name", label: "Mother's Name" },
  { key: "campus.name", label: "Campus Name" },
  { key: "exam.name", label: "Examination Name" },
  { key: "exam.academic_year", label: "Academic Year" },
  { key: "result.subjects_table", label: "Subjects Marks Table (Auto)" },
  { key: "result.total_obtained", label: "Total Marks Obtained" },
  { key: "result.total_max", label: "Total Max Marks" },
  { key: "result.percentage", label: "Overall Percentage" },
  { key: "result.overall_grade", label: "Overall Grade" },
  { key: "result.overall_status", label: "Pass / Status Label" },
  { key: "attendance.present_days", label: "Attendance Present Days" },
  { key: "attendance.total_days", label: "Attendance Total Working Days" },
  { key: "attendance.percentage", label: "Attendance %" },
  { key: "remarks.teacher", label: "Teacher Remarks" },
  { key: "remarks.principal", label: "Principal Remarks" },
  { key: "meta.report_no", label: "Report Card Number" },
  { key: "meta.published_date", label: "Issue / Publish Date" },
];

export function TemplateFieldMapperModal({
  open,
  template,
  onSaved,
  onClose,
}: {
  open: boolean;
  template: ReportCardTemplate | null;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<ReportCardTemplateMode>("overlay_static");
  const [mappings, setMappings] = useState<ReportCardFieldMapping[]>([]);
  const [schoolApproved, setSchoolApproved] = useState(false);
  const [templatePdfUrl, setTemplatePdfUrl] = useState<string | null>(null);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [selectedPage, setSelectedPage] = useState(0);
  const [pendingKey, setPendingKey] = useState<string>("student.full_name");
  const [saving, setSaving] = useState(false);

  useEscapeKey(open, onClose);

  useEffect(() => {
    if (!open || !template) return;
    setMode(template.mode);
    setMappings([...template.field_mappings]);
    setSchoolApproved(template.school_approved);
    setSelectedPage(0);
    setPreviewPdfUrl(null);

    let active = true;
    let revokeFn: (() => void) | null = null;
    void fileVault.createPreviewUrl(template.attachment).then((res) => {
      if (!active) {
        res?.revoke();
        return;
      }
      revokeFn = res?.revoke ?? null;
      setTemplatePdfUrl(res?.url ?? null);
    });
    return () => {
      active = false;
      revokeFn?.();
    };
  }, [open, template]);

  useEffect(() => {
    return () => {
      if (previewPdfUrl && previewPdfUrl.startsWith("blob:")) {
        URL.revokeObjectURL(previewPdfUrl);
      }
    };
  }, [previewPdfUrl]);

  if (!open || !template) return null;

  const pageDims = template.page_dimensions[selectedPage] ?? { width: 595, height: 842 };
  const aspectRatio = `${pageDims.width} / ${pageDims.height}`;

  function handleAddFieldAt(xPct: number, yPct: number) {
    const opt = ERP_FIELD_OPTIONS.find((o) => o.key === pendingKey);
    setMappings((prev) => [
      ...prev,
      {
        id: `map-${Date.now()}-${prev.length + 1}`,
        erp_key: pendingKey,
        label: opt?.label ?? pendingKey,
        acro_field_name:
          mode === "fillable_acroform" ? (template?.detected_acro_fields[0]?.name ?? "") : null,
        page_index: selectedPage,
        x_pct: Math.round(xPct * 10) / 10,
        y_pct: Math.round(yPct * 10) / 10,
        width_pct: pendingKey === "result.subjects_table" ? 80 : 35,
        font_size: pendingKey === "result.subjects_table" ? 9 : 10,
        align: "left",
        bold: pendingKey.startsWith("student.") || pendingKey === "result.percentage",
      },
    ]);
  }

  function handleCanvasClick(e: React.MouseEvent<HTMLDivElement>) {
    if (mode !== "overlay_static") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(2, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(2, Math.min(96, ((e.clientY - rect.top) / rect.height) * 100));
    handleAddFieldAt(xPct, yPct);
  }

  async function handleTestPreview() {
    if (!template) return;
    try {
      const blob = await fileVault.getBlob(template.attachment);
      if (!blob) {
        toast.error("Template PDF binary is missing from IndexedDB. Please re-upload it.");
        return;
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const sampleSnapshot: ReportCardResultSnapshot = {
        total_obtained: 268,
        total_max: 300,
        percentage: 89.33,
        overall_grade: "A",
        grade_points_avg: 9,
        overall_passed: true,
        pass_fail_label: "PASS",
        attendance_present_days: 172,
        attendance_total_days: 185,
        attendance_pct: 93,
        subjects: [
          {
            subject: "Mathematics",
            max_marks: 100,
            passing_marks: 35,
            theory_marks: 72,
            practical_marks: null,
            internal_marks: 19,
            marks_obtained: 91,
            effective_max_marks: 100,
            effective_obtained: 91,
            percentage: 91,
            grade: "A1",
            grade_points: 10,
            status: "present",
            passed: true,
            teacher_remarks: "Consistent accuracy",
          },
          {
            subject: "Science",
            max_marks: 100,
            passing_marks: 35,
            theory_marks: 68,
            practical_marks: 20,
            internal_marks: null,
            marks_obtained: 88,
            effective_max_marks: 100,
            effective_obtained: 88,
            percentage: 88,
            grade: "A2",
            grade_points: 9,
            status: "present",
            passed: true,
            teacher_remarks: "Strong lab execution",
          },
          {
            subject: "English",
            max_marks: 100,
            passing_marks: 35,
            theory_marks: 89,
            practical_marks: null,
            internal_marks: null,
            marks_obtained: 89,
            effective_max_marks: 100,
            effective_obtained: 89,
            percentage: 89,
            grade: "A2",
            grade_points: 9,
            status: "present",
            passed: true,
            teacher_remarks: "Articulate writing",
          },
        ],
      };
      const nowIso = new Date().toISOString();
      const sampleBranchId = template.branch_id ?? "sample-branch";
      const rendered = await renderReportCardPdfBytes({
        template: { ...template, mode, field_mappings: mappings, school_approved: schoolApproved },
        templateBytes: bytes,
        reportNo: "TEST-SAMPLE-V1",
        publishedDate: nowIso.slice(0, 10),
        teacherRemarks: "Test render preview for template coordinate verification.",
        principalRemarks: "Template field alignment verification.",
        snapshot: sampleSnapshot,
        student: {
          id: "sample-student",
          class_id: "sample-class",
          campus_id: sampleBranchId,
          user_id: null,
          full_name: "Sample Student Preview",
          roll_no: 14,
          admission_no: "CHR-SAMPLE-001",
          dob: "2012-08-14",
          gender: "Female",
          blood_group: "O+",
          house: "Emerald",
          academic_year: template.academic_year,
          father_name: "Parent Guardian Name",
          father_phone: null,
          father_email: null,
          father_occupation: null,
          mother_name: "Mother Name",
          mother_phone: null,
          mother_email: null,
          mother_occupation: null,
          address: null,
          photo_url: null,
          is_portal_demo: false,
          created_at: nowIso,
          updated_at: nowIso,
        },
        cls: {
          id: "sample-class",
          campus_id: sampleBranchId,
          grade: "6",
          section: "A",
          subject: null,
          academic_year: template.academic_year,
          class_teacher_id: null,
          created_at: nowIso,
          updated_at: nowIso,
        },
        campus: {
          id: sampleBranchId,
          organisation_id: "sample-org",
          name: "Chrysalis High · Sample Campus",
          slug: "sample-campus",
          code: "SMP",
          city: "Bengaluru",
          zone: "South",
          principal_name: "Principal",
          capacity: 1000,
          enrolled_students: 800,
          staff_target: 60,
          attendance_rate: 94,
          academic_index: 90,
          monthly_fee_target: 0,
          monthly_fee_collected: 0,
          status: "active",
          created_at: nowIso,
        },
        exam: {
          id: "sample-exam",
          exam_code: "SAMPLE-TERM",
          name: "Sample Term Evaluation",
          exam_type_id: "sample-type",
          exam_type_name: "Term Exam",
          academic_year: template.academic_year,
          branch_id: sampleBranchId,
          grades: ["6"],
          class_ids: ["sample-class"],
          start_date: nowIso.slice(0, 10),
          end_date: nowIso.slice(0, 10),
          marks_entry_deadline: null,
          grading_config_id: null,
          instructions: null,
          status: "published",
          timetable_published: true,
          results_published: true,
          school_approved: false,
          archived: false,
          created_by_user_id: null,
          created_by_name: "Academic Coordinator",
          created_at: nowIso,
          updated_at: nowIso,
        },
      });
      const copy = new Uint8Array(rendered);
      const outBlob = new Blob([copy], { type: "application/pdf" });
      if (previewPdfUrl) URL.revokeObjectURL(previewPdfUrl);
      setPreviewPdfUrl(URL.createObjectURL(outBlob));
      toast.success("Generated test preview with your current field mapping.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to render test PDF.");
    }
  }

  function handleSave() {
    if (!template) return;
    setSaving(true);
    try {
      updateReportCardTemplateConfig({
        templateId: template.id,
        mode,
        field_mappings: mappings,
        school_approved: schoolApproved,
      });
      toast.success("Template field mapping & approval settings saved.");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save template configuration.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Configure Report Card Template"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-[20px] border border-line bg-paper shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold">{template.name}</h3>
              <StatusPill status={schoolApproved ? "approved" : "pending"}>
                {schoolApproved ? "School Approved" : "Awaiting Approval"}
              </StatusPill>
            </div>
            <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
              Mode:{" "}
              {mode === "fillable_acroform"
                ? "Fillable PDF AcroForm"
                : "Static PDF Coordinate Overlay"}{" "}
              · {template.page_dimensions.length} page(s) · {template.detected_acro_fields.length}{" "}
              AcroForm fields detected
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GhostButton
              type="button"
              onClick={() => void handleTestPreview()}
              className="h-9 px-3 text-xs"
            >
              <Eye className="h-3.5 w-3.5" />
              Test Render Preview
            </GhostButton>
            <PrimaryButton
              type="button"
              onClick={handleSave}
              loading={saving}
              className="h-9 px-3.5 text-xs"
            >
              <Save className="h-3.5 w-3.5" />
              Save Mapping
            </PrimaryButton>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close mapper"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-line text-[color:var(--ink-soft)] hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid flex-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[1.15fr_1fr] [&>*]:min-w-0">
          {/* Left: Visual PDF Placement / Rendered Test Preview */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold">
                {previewPdfUrl
                  ? "Rendered Sample PDF Preview"
                  : mode === "overlay_static"
                    ? "Click anywhere on the page frame below to place the selected ERP field"
                    : "Uploaded PDF Preview"}
              </div>
              <div className="flex items-center gap-2">
                {previewPdfUrl && (
                  <GhostButton
                    type="button"
                    onClick={() => setPreviewPdfUrl(null)}
                    className="h-7 px-2.5 text-[11px]"
                  >
                    Back to Placement Canvas
                  </GhostButton>
                )}
                {template.page_dimensions.length > 1 && (
                  <Select
                    value={String(selectedPage)}
                    onChange={(e) => setSelectedPage(Number(e.target.value))}
                    className="h-7 w-28 py-0 text-xs"
                  >
                    {template.page_dimensions.map((_, idx) => (
                      <option key={idx} value={idx}>
                        Page {idx + 1}
                      </option>
                    ))}
                  </Select>
                )}
              </div>
            </div>

            {previewPdfUrl ? (
              <iframe
                title="Test Rendered Report Card"
                src={previewPdfUrl}
                className="h-[540px] w-full rounded-[14px] border border-line bg-white"
              />
            ) : (
              <div
                onClick={handleCanvasClick}
                style={{ aspectRatio }}
                className="relative w-full overflow-hidden rounded-[14px] border border-line bg-white shadow-inner select-none"
              >
                {templatePdfUrl ? (
                  <iframe
                    title="Base Template PDF"
                    src={`${templatePdfUrl}#page=${selectedPage + 1}&toolbar=0&navpanes=0`}
                    className="pointer-events-none h-full w-full border-0"
                  />
                ) : (
                  <div className="grid h-full place-items-center text-xs text-slate-500">
                    Template preview unavailable
                  </div>
                )}

                {mode === "overlay_static" && (
                  <div className="absolute inset-0 cursor-crosshair bg-sky-500/[0.02]">
                    {mappings
                      .filter((m) => m.page_index === selectedPage)
                      .map((m) => (
                        <div
                          key={m.id}
                          style={{
                            left: `${m.x_pct}%`,
                            top: `${m.y_pct}%`,
                            maxWidth: `${m.width_pct}%`,
                          }}
                          className="absolute -translate-y-1/2 rounded border border-[color:var(--signal)] bg-[color:var(--signal)]/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow-sm"
                        >
                          {m.erp_key}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Controls & Mappings List */}
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Template Fill Mode">
                <Select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as ReportCardTemplateMode)}
                >
                  <option value="overlay_static">Static PDF Coordinate Overlay</option>
                  <option
                    value="fillable_acroform"
                    disabled={template.detected_acro_fields.length === 0}
                  >
                    Fillable AcroForm ({template.detected_acro_fields.length} fields)
                  </option>
                </Select>
              </Field>
              <Field label="School Approval Status">
                <Select
                  value={schoolApproved ? "approved" : "draft"}
                  onChange={(e) => setSchoolApproved(e.target.value === "approved")}
                >
                  <option value="draft">Pending School Approval</option>
                  <option value="approved">Approved Official Template</option>
                </Select>
              </Field>
            </div>

            <div className="flex flex-wrap items-end gap-2 rounded-[14px] border border-line bg-paper-2/50 p-3">
              <Field label="Add ERP Data Field" className="min-w-[200px] flex-1">
                <Select value={pendingKey} onChange={(e) => setPendingKey(e.target.value)}>
                  {ERP_FIELD_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label} ({opt.key})
                    </option>
                  ))}
                </Select>
              </Field>
              <GhostButton
                type="button"
                onClick={() => handleAddFieldAt(10, 20 + ((mappings.length * 5) % 65))}
                className="h-10 px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Mapping
              </GhostButton>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold">Mapped Fields ({mappings.length})</div>
              {mappings.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-line p-4 text-xs text-[color:var(--ink-soft)]">
                  No fields mapped yet. Select an ERP field above and click on the PDF page or press
                  "Add Mapping".
                </div>
              ) : (
                <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                  {mappings.map((m, idx) => (
                    <div
                      key={m.id}
                      className="space-y-2 rounded-[12px] border border-line bg-paper-2/40 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Select
                          value={m.erp_key}
                          onChange={(e) => {
                            const val = e.target.value;
                            setMappings((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, erp_key: val } : item)),
                            );
                          }}
                          className="h-8 flex-1 py-0 text-xs"
                        >
                          {ERP_FIELD_OPTIONS.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {opt.label} ({opt.key})
                            </option>
                          ))}
                        </Select>
                        <button
                          type="button"
                          onClick={() => setMappings((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove mapping"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-line text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {mode === "fillable_acroform" ? (
                        <Field label="Target PDF AcroForm Field Name">
                          <Select
                            value={m.acro_field_name ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setMappings((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, acro_field_name: val } : item,
                                ),
                              );
                            }}
                            className="h-8 py-0 text-xs"
                          >
                            <option value="">-- Select AcroForm Field --</option>
                            {template.detected_acro_fields.map((f) => (
                              <option key={f.name} value={f.name}>
                                {f.name} ({f.field_type})
                              </option>
                            ))}
                          </Select>
                        </Field>
                      ) : (
                        <div className="grid grid-cols-4 gap-2">
                          <Field label="X (%)">
                            <TextInput
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={m.x_pct}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setMappings((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, x_pct: val } : item,
                                  ),
                                );
                              }}
                              className="h-8 py-1 text-xs"
                            />
                          </Field>
                          <Field label="Y (%)">
                            <TextInput
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              value={m.y_pct}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setMappings((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, y_pct: val } : item,
                                  ),
                                );
                              }}
                              className="h-8 py-1 text-xs"
                            />
                          </Field>
                          <Field label="Size (pt)">
                            <TextInput
                              type="number"
                              min={6}
                              max={28}
                              value={m.font_size}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setMappings((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, font_size: val } : item,
                                  ),
                                );
                              }}
                              className="h-8 py-1 text-xs"
                            />
                          </Field>
                          <Field label="Align">
                            <Select
                              value={m.align}
                              onChange={(e) => {
                                const val = e.target.value as "left" | "center" | "right";
                                setMappings((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, align: val } : item,
                                  ),
                                );
                              }}
                              className="h-8 py-0 text-xs"
                            >
                              <option value="left">Left</option>
                              <option value="center">Center</option>
                              <option value="right">Right</option>
                            </Select>
                          </Field>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
