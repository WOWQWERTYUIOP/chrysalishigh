import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type {
  Branch,
  ClassRow,
  ExaminationRecord,
  ReportCardDetectedAcroField,
  ReportCardFieldMapping,
  ReportCardResultSnapshot,
  ReportCardTemplate,
  StudentRow,
} from "@/lib/storage/types";

export interface InspectedPdfTemplate {
  pageCount: number;
  pageDimensions: Array<{ width: number; height: number }>;
  detectedAcroFields: ReportCardDetectedAcroField[];
  suggestedMode: "fillable_acroform" | "overlay_static";
}

export async function inspectPdfTemplateBytes(bytes: Uint8Array): Promise<InspectedPdfTemplate> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pages = doc.getPages();
  const pageDimensions = pages.map((p) => {
    const size = p.getSize();
    return {
      width: Math.round(size.width * 100) / 100,
      height: Math.round(size.height * 100) / 100,
    };
  });

  const detectedAcroFields: ReportCardDetectedAcroField[] = [];
  try {
    const form = doc.getForm();
    const fields = form.getFields();
    for (const f of fields) {
      const ctorName = f.constructor?.name ?? "";
      let field_type: ReportCardDetectedAcroField["field_type"] = "unknown";
      if (ctorName.includes("Text")) field_type = "text";
      else if (ctorName.includes("CheckBox")) field_type = "checkbox";
      else if (ctorName.includes("Dropdown") || ctorName.includes("OptionList"))
        field_type = "dropdown";
      else if (ctorName.includes("Radio")) field_type = "radio";
      detectedAcroFields.push({
        name: f.getName(),
        field_type,
      });
    }
  } catch {
    // Non-fillable or form-less static PDF
  }

  return {
    pageCount: pages.length,
    pageDimensions,
    detectedAcroFields,
    suggestedMode: detectedAcroFields.length > 0 ? "fillable_acroform" : "overlay_static",
  };
}

export interface ReportCardRenderDataInput {
  student: StudentRow;
  cls: ClassRow | null;
  campus: Branch | null;
  exam: ExaminationRecord;
  snapshot: ReportCardResultSnapshot;
  reportNo: string;
  publishedDate: string;
  teacherRemarks: string;
  principalRemarks: string;
  template?: ReportCardTemplate | null;
  templateBytes?: Uint8Array | null;
  flattenForm?: boolean;
}

export function buildErpReportCardValueMap(input: ReportCardRenderDataInput): Map<string, string> {
  const {
    student,
    cls,
    campus,
    exam,
    snapshot,
    reportNo,
    publishedDate,
    teacherRemarks,
    principalRemarks,
  } = input;
  const map = new Map<string, string>();
  map.set("student.full_name", student.full_name);
  map.set("student.admission_no", student.admission_no);
  map.set("student.roll_no", String(student.roll_no ?? "—"));
  map.set("student.dob", student.dob ?? "—");
  map.set("student.class_section", cls ? `Grade ${cls.grade} - ${cls.section}` : "—");
  map.set("student.house", student.house ?? "—");
  map.set("student.father_name", student.father_name ?? "—");
  map.set("student.mother_name", student.mother_name ?? "—");
  map.set("campus.name", campus?.name ?? "—");
  map.set("exam.name", exam.name);
  map.set("exam.academic_year", exam.academic_year);
  map.set("result.total_obtained", String(snapshot.total_obtained));
  map.set("result.total_max", String(snapshot.total_max));
  map.set(
    "result.percentage",
    snapshot.percentage !== null ? `${snapshot.percentage.toFixed(1)}%` : "—",
  );
  map.set("result.overall_grade", snapshot.overall_grade ?? "—");
  map.set("result.overall_status", snapshot.pass_fail_label);
  map.set("attendance.present_days", String(snapshot.attendance_present_days));
  map.set("attendance.total_days", String(snapshot.attendance_total_days));
  map.set(
    "attendance.percentage",
    snapshot.attendance_pct !== null ? `${snapshot.attendance_pct.toFixed(1)}%` : "—",
  );
  map.set("remarks.teacher", teacherRemarks || "—");
  map.set("remarks.principal", principalRemarks || "—");
  map.set("meta.report_no", reportNo);
  map.set("meta.published_date", publishedDate);

  for (const subj of snapshot.subjects) {
    const slug = subj.subject.trim().toLowerCase().replace(/\s+/g, "_");
    const markVal =
      subj.status === "absent"
        ? "Absent"
        : subj.status === "exempted" || subj.status === "mid_year_exempt"
          ? "Exempt"
          : subj.marks_obtained !== null
            ? String(subj.marks_obtained)
            : "—";
    map.set(`subject.${slug}.marks`, markVal);
    map.set(`subject.${slug}.max`, String(subj.max_marks));
    map.set(`subject.${slug}.grade`, subj.grade ?? "—");
    map.set(`subject.${subj.subject}.marks`, markVal);
    map.set(`subject.${subj.subject}.max`, String(subj.max_marks));
    map.set(`subject.${subj.subject}.grade`, subj.grade ?? "—");
  }

  return map;
}

function clipTextToWidth(text: string, font: PDFFont, fontSize: number, maxWidth: number): string {
  const safe = text.replace(/[\r\n]+/g, " ").trim();
  if (maxWidth <= 10) return safe;
  if (font.widthOfTextAtSize(safe, fontSize) <= maxWidth) return safe;
  let end = safe.length;
  while (end > 1 && font.widthOfTextAtSize(`${safe.slice(0, end)}…`, fontSize) > maxWidth) {
    end -= 1;
  }
  return `${safe.slice(0, end)}…`;
}

function drawAlignedText(opts: {
  page: ReturnType<PDFDocument["getPage"]>;
  text: string;
  font: PDFFont;
  fontSize: number;
  xLeft: number;
  yPdf: number;
  widthPts: number;
  align: ReportCardFieldMapping["align"];
  color?: ReturnType<typeof rgb>;
}) {
  const { page, text, font, fontSize, xLeft, yPdf, widthPts, align, color } = opts;
  const clipped = clipTextToWidth(text, font, fontSize, widthPts);
  const w = font.widthOfTextAtSize(clipped, fontSize);
  let x = xLeft;
  if (align === "center") x = xLeft + Math.max(0, (widthPts - w) / 2);
  else if (align === "right") x = xLeft + Math.max(0, widthPts - w);
  page.drawText(clipped, {
    x,
    y: yPdf,
    size: fontSize,
    font,
    color: color ?? rgb(0.08, 0.1, 0.14),
  });
}

export async function renderReportCardPdfBytes(
  input: ReportCardRenderDataInput,
): Promise<Uint8Array> {
  const valueMap = buildErpReportCardValueMap(input);

  // Mode 1: Uploaded School PDF Template exists — preserve its exact layout & typography
  if (input.template && input.templateBytes && input.templateBytes.byteLength > 0) {
    const pdfDoc = await PDFDocument.load(input.templateBytes, { ignoreEncryption: true });
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const pages = pdfDoc.getPages();

    if (input.template.mode === "fillable_acroform") {
      try {
        const form = pdfDoc.getForm();
        for (const mapping of input.template.field_mappings) {
          const targetField = mapping.acro_field_name?.trim();
          if (!targetField) continue;
          const val = valueMap.get(mapping.erp_key) ?? "";
          try {
            const field = form.getField(targetField);
            const ctor = field.constructor?.name ?? "";
            if (ctor.includes("Text")) {
              form.getTextField(targetField).setText(val);
            } else if (ctor.includes("CheckBox")) {
              const truthy =
                val === "PASS" || val.toLowerCase() === "true" || val.toLowerCase() === "yes";
              if (truthy) form.getCheckBox(targetField).check();
              else form.getCheckBox(targetField).uncheck();
            } else if (ctor.includes("Dropdown")) {
              form.getDropdown(targetField).select(val);
            }
          } catch {
            // Skip unmatched AcroForm field safely while preserving document
          }
        }
        if (input.flattenForm ?? true) {
          form.flatten();
        }
      } catch {
        // Fallback to overlay if AcroForm mutation is blocked
      }
    }

    // Apply overlay coordinate mappings (either static overlay mode OR supplemental overlay mappings on AcroForm PDFs)
    for (const mapping of input.template.field_mappings) {
      if (input.template.mode === "fillable_acroform" && mapping.acro_field_name) continue;
      const page = pages[mapping.page_index] ?? pages[0];
      if (!page) continue;
      const { width, height } = page.getSize();
      const xLeft = (Math.max(0, Math.min(100, mapping.x_pct)) / 100) * width;
      const widthPts = (Math.max(5, Math.min(100, mapping.width_pct)) / 100) * width;
      const topY = (Math.max(0, Math.min(100, mapping.y_pct)) / 100) * height;
      const yPdf = Math.max(12, height - topY - mapping.font_size);

      if (mapping.erp_key === "result.subjects_table") {
        let cursorY = yPdf;
        const rowH = Math.max(14, mapping.font_size + 5);
        const colSubj = widthPts * 0.42;
        const colMax = widthPts * 0.16;
        const colObt = widthPts * 0.18;
        const colGrade = widthPts * 0.12;
        const colRes = widthPts * 0.12;

        drawAlignedText({
          page,
          text: "Subject",
          font: fontBold,
          fontSize: mapping.font_size,
          xLeft,
          yPdf: cursorY,
          widthPts: colSubj,
          align: "left",
        });
        drawAlignedText({
          page,
          text: "Max",
          font: fontBold,
          fontSize: mapping.font_size,
          xLeft: xLeft + colSubj,
          yPdf: cursorY,
          widthPts: colMax,
          align: "right",
        });
        drawAlignedText({
          page,
          text: "Obtained",
          font: fontBold,
          fontSize: mapping.font_size,
          xLeft: xLeft + colSubj + colMax,
          yPdf: cursorY,
          widthPts: colObt,
          align: "right",
        });
        drawAlignedText({
          page,
          text: "Grade",
          font: fontBold,
          fontSize: mapping.font_size,
          xLeft: xLeft + colSubj + colMax + colObt,
          yPdf: cursorY,
          widthPts: colGrade,
          align: "center",
        });
        drawAlignedText({
          page,
          text: "Status",
          font: fontBold,
          fontSize: mapping.font_size,
          xLeft: xLeft + colSubj + colMax + colObt + colGrade,
          yPdf: cursorY,
          widthPts: colRes,
          align: "right",
        });
        cursorY -= rowH;

        for (const s of input.snapshot.subjects) {
          if (cursorY < 24) break;
          const obtText =
            s.status === "absent"
              ? "AB"
              : s.status === "exempted" || s.status === "mid_year_exempt"
                ? "EX"
                : s.marks_obtained !== null
                  ? String(s.marks_obtained)
                  : "—";
          drawAlignedText({
            page,
            text: s.subject,
            font: fontRegular,
            fontSize: mapping.font_size,
            xLeft,
            yPdf: cursorY,
            widthPts: colSubj,
            align: "left",
          });
          drawAlignedText({
            page,
            text: String(s.max_marks),
            font: fontRegular,
            fontSize: mapping.font_size,
            xLeft: xLeft + colSubj,
            yPdf: cursorY,
            widthPts: colMax,
            align: "right",
          });
          drawAlignedText({
            page,
            text: obtText,
            font: fontBold,
            fontSize: mapping.font_size,
            xLeft: xLeft + colSubj + colMax,
            yPdf: cursorY,
            widthPts: colObt,
            align: "right",
          });
          drawAlignedText({
            page,
            text: s.grade ?? "—",
            font: fontRegular,
            fontSize: mapping.font_size,
            xLeft: xLeft + colSubj + colMax + colObt,
            yPdf: cursorY,
            widthPts: colGrade,
            align: "center",
          });
          drawAlignedText({
            page,
            text: s.passed === null ? "—" : s.passed ? "Pass" : "Fail",
            font: fontRegular,
            fontSize: mapping.font_size,
            xLeft: xLeft + colSubj + colMax + colObt + colGrade,
            yPdf: cursorY,
            widthPts: colRes,
            align: "right",
          });
          cursorY -= rowH;
        }
        continue;
      }

      const value = valueMap.get(mapping.erp_key) ?? "";
      drawAlignedText({
        page,
        text: value,
        font: mapping.bold ? fontBold : fontRegular,
        fontSize: mapping.font_size,
        xLeft,
        yPdf,
        widthPts,
        align: mapping.align,
      });
    }

    return pdfDoc.save();
  }

  // Mode 2: Draft Layout Preview ONLY when no approved school PDF template is uploaded
  // Clearly marked as unapproved draft preview — never impersonates official Chrysalis High stationary.
  const draftDoc = await PDFDocument.create();
  const page = draftDoc.addPage([595.28, 841.89]); // A4
  const fontRegular = await draftDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await draftDoc.embedFont(StandardFonts.HelveticaBold);

  const margin = 44;
  const contentW = 595.28 - margin * 2;
  let y = 795;

  page.drawRectangle({
    x: margin,
    y: y - 36,
    width: contentW,
    height: 44,
    color: rgb(0.96, 0.96, 0.98),
    borderColor: rgb(0.75, 0.77, 0.82),
    borderWidth: 1,
  });
  page.drawText("SYSTEM DRAFT PREVIEW — UPLOAD SCHOOL PDF TEMPLATE FOR OFFICIAL RELEASE", {
    x: margin + 12,
    y: y - 14,
    size: 9,
    font: fontBold,
    color: rgb(0.55, 0.25, 0.1),
  });
  page.drawText(
    `${input.campus?.name ?? "School Campus"} · ${input.exam.name} (${input.exam.academic_year})`,
    {
      x: margin + 12,
      y: y - 28,
      size: 11,
      font: fontBold,
      color: rgb(0.1, 0.13, 0.18),
    },
  );

  y -= 64;
  const infoLines: Array<[string, string]> = [
    ["Student Name", input.student.full_name],
    ["Admission No.", input.student.admission_no],
    ["Class & Section", input.cls ? `Grade ${input.cls.grade} - ${input.cls.section}` : "—"],
    ["Roll Number", String(input.student.roll_no ?? "—")],
    ["Report No.", input.reportNo],
    [
      "Attendance",
      input.snapshot.attendance_pct !== null
        ? `${input.snapshot.attendance_present_days}/${input.snapshot.attendance_total_days} (${input.snapshot.attendance_pct}%)`
        : "No attendance logs",
    ],
  ];

  for (const [k, v] of infoLines) {
    page.drawText(`${k}:`, { x: margin, y, size: 9.5, font: fontBold, color: rgb(0.3, 0.34, 0.4) });
    page.drawText(v, {
      x: margin + 125,
      y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.08, 0.1, 0.14),
    });
    y -= 16;
  }

  y -= 14;
  page.drawLine({
    start: { x: margin, y: y + 10 },
    end: { x: margin + contentW, y: y + 10 },
    thickness: 1,
    color: rgb(0.82, 0.84, 0.88),
  });

  const col1 = margin;
  const col2 = margin + 205;
  const col3 = margin + 265;
  const col4 = margin + 335;
  const col5 = margin + 395;
  const col6 = margin + 445;

  page.drawText("Subject", { x: col1, y, size: 9.5, font: fontBold });
  page.drawText("Max", { x: col2, y, size: 9.5, font: fontBold });
  page.drawText("Obtained", { x: col3, y, size: 9.5, font: fontBold });
  page.drawText("%", { x: col4, y, size: 9.5, font: fontBold });
  page.drawText("Grade", { x: col5, y, size: 9.5, font: fontBold });
  page.drawText("Status", { x: col6, y, size: 9.5, font: fontBold });
  y -= 18;

  for (const s of input.snapshot.subjects) {
    if (y < 140) break;
    const obt =
      s.status === "absent"
        ? "AB"
        : s.status === "exempted" || s.status === "mid_year_exempt"
          ? "EX"
          : s.marks_obtained !== null
            ? String(s.marks_obtained)
            : "—";
    page.drawText(clipTextToWidth(s.subject, fontRegular, 9.5, 195), {
      x: col1,
      y,
      size: 9.5,
      font: fontRegular,
    });
    page.drawText(String(s.max_marks), { x: col2, y, size: 9.5, font: fontRegular });
    page.drawText(obt, { x: col3, y, size: 9.5, font: fontBold });
    page.drawText(s.percentage !== null ? `${s.percentage}%` : "—", {
      x: col4,
      y,
      size: 9.5,
      font: fontRegular,
    });
    page.drawText(s.grade ?? "—", { x: col5, y, size: 9.5, font: fontRegular });
    page.drawText(s.passed === null ? "—" : s.passed ? "Pass" : "Fail", {
      x: col6,
      y,
      size: 9.5,
      font: fontRegular,
    });
    y -= 16;
  }

  y -= 12;
  page.drawLine({
    start: { x: margin, y: y + 10 },
    end: { x: margin + contentW, y: y + 10 },
    thickness: 1,
    color: rgb(0.82, 0.84, 0.88),
  });
  page.drawText(
    `Aggregate: ${input.snapshot.total_obtained} / ${input.snapshot.total_max}   |   Percentage: ${input.snapshot.percentage !== null ? `${input.snapshot.percentage}%` : "—"}   |   Grade: ${input.snapshot.overall_grade ?? "—"}   |   Result: ${input.snapshot.pass_fail_label}`,
    { x: margin, y: y - 6, size: 10, font: fontBold, color: rgb(0.08, 0.1, 0.14) },
  );

  y -= 34;
  if (input.teacherRemarks) {
    page.drawText(`Class Teacher Remarks: ${input.teacherRemarks}`, {
      x: margin,
      y,
      size: 9.5,
      font: fontRegular,
      maxWidth: contentW,
    });
    y -= 24;
  }
  if (input.principalRemarks) {
    page.drawText(`Principal Remarks: ${input.principalRemarks}`, {
      x: margin,
      y,
      size: 9.5,
      font: fontRegular,
      maxWidth: contentW,
    });
  }

  page.drawText(`Generated ${input.publishedDate} · Confidential Student Academic Record`, {
    x: margin,
    y: 36,
    size: 8,
    font: fontRegular,
    color: rgb(0.45, 0.48, 0.55),
  });

  return draftDoc.save();
}

export async function createBlankStarterPdfForTest(opts?: {
  withAcroFields?: boolean;
  title?: string;
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText(opts?.title ?? "Template Header", { x: 50, y: 780, size: 14, font });
  if (opts?.withAcroFields) {
    const form = doc.getForm();
    const f1 = form.createTextField("student_name");
    f1.addToPage(page, { x: 50, y: 700, width: 220, height: 22 });
    const f2 = form.createTextField("percentage");
    f2.addToPage(page, { x: 50, y: 660, width: 120, height: 22 });
    const f3 = form.createTextField("overall_grade");
    f3.addToPage(page, { x: 200, y: 660, width: 120, height: 22 });
  }
  return doc.save();
}
