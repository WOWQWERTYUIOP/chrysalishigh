import * as XLSX from "xlsx";
import type { TimetableSlot } from "@/lib/school-api";
import { buildTimetableMatrix } from "@/lib/timetable-matrix";

export type TimetableExportInput = {
  classLabel: string;
  academicYear: string;
  slots: TimetableSlot[];
  dayFilter?: string;
  lastUpdatedText?: string;
  generatedDateText?: string;
};

function sanitizeFilenamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "Class";
}

function triggerBlobDownload(blob: Blob, filename: string) {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Exports the displayed timetable matrix as a formatted Excel (.xlsx) workbook. */
export function buildTimetableExcelBytes(input: TimetableExportInput): Uint8Array {
  const { columns, days, cellMap } = buildTimetableMatrix(input.slots, {
    day: input.dayFilter,
  });

  const generated = input.generatedDateText || new Date().toLocaleDateString();
  const updated = input.lastUpdatedText || "—";

  const titleRow = [`Timetable — ${input.classLabel} (${input.academicYear})`];
  const metaRow = [`Last updated: ${updated}`, `Timetable generated on ${generated}`];
  const headerRow = [
    "Day",
    ...columns.map((col) => `${col.label}\n${col.startTime} - ${col.endTime}`),
  ];

  const dataRows = days.map((d) => [
    d,
    ...columns.map((col) => {
      if (col.isBreak) return "BREAK";
      const slot = cellMap.get(`${d}__${col.key}`);
      if (!slot) return "—";
      const subj = slot.subject?.trim();
      const teacher = slot.teacher?.trim();
      const room = slot.room?.trim();
      if (!subj && !teacher) return "Teacher not assigned";
      return [subj || "—", teacher || "Teacher not assigned", room ? `Room: ${room}` : ""]
        .filter(Boolean)
        .join("\n");
    }),
  ]);

  const footerRow = [`Timetable generated on ${generated}`];
  const aoa = [titleRow, metaRow, [], headerRow, ...dataRows, [], footerRow];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [{ wch: 10 }, ...columns.map((col) => ({ wch: col.isBreak ? 14 : 22 }))];
  ws["!rows"] = [
    { hpt: 24 },
    { hpt: 18 },
    { hpt: 10 },
    { hpt: 32 },
    ...dataRows.map(() => ({ hpt: 44 })),
    { hpt: 10 },
    { hpt: 18 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Timetable");
  const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function downloadTimetableExcel(input: TimetableExportInput) {
  const bytes = buildTimetableExcelBytes(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const safeClass = sanitizeFilenamePart(input.classLabel);
  triggerBlobDownload(blob, `Timetable_${safeClass}.xlsx`);
}

function toAsciiPdfText(raw: string): string {
  return raw
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00b7/g, "|")
    .replace(/[^\x20-\x7E]/g, " ");
}

function escapePdfString(raw: string): string {
  return toAsciiPdfText(raw).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function clipText(raw: string, maxChars: number): string {
  const clean = toAsciiPdfText(raw).trim();
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 2) return clean.slice(0, maxChars);
  return `${clean.slice(0, maxChars - 1)}.`;
}

/** Generates a valid vector PDF 1.4 document in landscape A4 layout matching the matrix table. */
export function buildTimetablePdfBytes(input: TimetableExportInput): Uint8Array {
  const { columns, days, cellMap } = buildTimetableMatrix(input.slots, {
    day: input.dayFilter,
  });

  const pageW = 841.89;
  const pageH = 595.28;
  const margin = 32;
  const tableX = margin;
  const tableW = pageW - margin * 2;

  const generated = input.generatedDateText || new Date().toLocaleDateString();
  const updated = input.lastUpdatedText || "-";

  const cmds: string[] = [];

  // Title & header metadata
  cmds.push("0.086 0.137 0.290 rg");
  cmds.push("BT /F2 20 Tf 32 548 Td (Timetable) Tj ET");

  cmds.push("0.353 0.392 0.514 rg");
  cmds.push(
    `BT /F1 10 Tf 32 531 Td (${escapePdfString(
      `Class ${input.classLabel} | Academic Year ${input.academicYear}`,
    )}) Tj ET`,
  );
  const metaRight = `LAST UPDATED: ${updated}`;
  cmds.push(
    `BT /F1 8.5 Tf ${Math.max(320, pageW - margin - metaRight.length * 4.7).toFixed(2)} 531 Td (${escapePdfString(
      metaRight,
    )}) Tj ET`,
  );

  // Table geometry
  const headerH = 38;
  const dayColW = 54;
  const effectiveCols = columns.length > 0 ? columns : [];
  const totalUnits = effectiveCols.reduce((acc, c) => acc + (c.isBreak ? 0.65 : 1), 0) || 1;
  const remainingW = tableW - dayColW;
  const colWidths = effectiveCols.map((c) => (remainingW * (c.isBreak ? 0.65 : 1)) / totalUnits);

  const maxTableH = 420;
  const rowCount = Math.max(days.length, 1);
  const rowH = Math.min(68, Math.max(46, (maxTableH - headerH) / rowCount));
  const tableTopY = 508;
  const tableTotalH = headerH + rowH * rowCount;
  const tableBottomY = tableTopY - tableTotalH;

  // Table outer background & header shading
  cmds.push("0.970 0.976 0.992 rg");
  cmds.push(
    `${tableX.toFixed(2)} ${(tableTopY - headerH).toFixed(2)} ${tableW.toFixed(2)} ${headerH.toFixed(2)} re f`,
  );

  // Outer border
  cmds.push("0.88 0.90 0.95 RG 0.8 w");
  cmds.push(
    `${tableX.toFixed(2)} ${tableBottomY.toFixed(2)} ${tableW.toFixed(2)} ${tableTotalH.toFixed(2)} re S`,
  );

  // Horizontal grid lines
  cmds.push(
    `${tableX.toFixed(2)} ${(tableTopY - headerH).toFixed(2)} m ${(tableX + tableW).toFixed(2)} ${(tableTopY - headerH).toFixed(2)} l S`,
  );

  // Vertical dividers & break column tracking
  let cursorX = tableX + dayColW;
  cmds.push(
    `${cursorX.toFixed(2)} ${tableBottomY.toFixed(2)} m ${cursorX.toFixed(2)} ${tableTopY.toFixed(2)} l S`,
  );

  const colXs: number[] = [];
  for (let i = 0; i < effectiveCols.length; i++) {
    colXs.push(cursorX);
    cursorX += colWidths[i]!;
    if (i < effectiveCols.length - 1) {
      cmds.push(
        `${cursorX.toFixed(2)} ${tableBottomY.toFixed(2)} m ${cursorX.toFixed(2)} ${tableTopY.toFixed(2)} l S`,
      );
    }
  }

  for (let r = 1; r < rowCount; r++) {
    const y = tableTopY - headerH - r * rowH;
    // Draw row divider skipping break columns so Break stays visually spanned
    let segStart = tableX;
    for (let c = 0; c < effectiveCols.length; c++) {
      const colX = colXs[c]!;
      if (effectiveCols[c]!.isBreak) {
        if (colX > segStart) {
          cmds.push(
            `${segStart.toFixed(2)} ${y.toFixed(2)} m ${colX.toFixed(2)} ${y.toFixed(2)} l S`,
          );
        }
        segStart = colX + colWidths[c]!;
      }
    }
    if (tableX + tableW > segStart) {
      cmds.push(
        `${segStart.toFixed(2)} ${y.toFixed(2)} m ${(tableX + tableW).toFixed(2)} ${y.toFixed(2)} l S`,
      );
    }
  }

  // Header labels
  cmds.push("0.184 0.373 0.890 rg");
  cmds.push(
    `BT /F2 10 Tf ${(tableX + 17).toFixed(2)} ${(tableTopY - 22).toFixed(2)} Td (Day) Tj ET`,
  );

  for (let c = 0; c < effectiveCols.length; c++) {
    const col = effectiveCols[c]!;
    const cw = colWidths[c]!;
    const cx = colXs[c]! + cw / 2;
    const topLabel = clipText(col.label, Math.max(6, Math.floor(cw / 6.2)));
    const timeLabel = `${col.startTime} - ${col.endTime}`;

    cmds.push("0.086 0.137 0.290 rg");
    const topX = Math.max(colXs[c]! + 3, cx - topLabel.length * 2.75);
    cmds.push(
      `BT /F2 9 Tf ${topX.toFixed(2)} ${(tableTopY - 16).toFixed(2)} Td (${escapePdfString(topLabel)}) Tj ET`,
    );

    cmds.push("0.353 0.392 0.514 rg");
    const timeX = Math.max(colXs[c]! + 2, cx - timeLabel.length * 1.95);
    cmds.push(
      `BT /F1 7.2 Tf ${timeX.toFixed(2)} ${(tableTopY - 28).toFixed(2)} Td (${escapePdfString(timeLabel)}) Tj ET`,
    );
  }

  // Break column centered vertical text
  for (let c = 0; c < effectiveCols.length; c++) {
    const col = effectiveCols[c]!;
    if (!col.isBreak) continue;
    const cw = colWidths[c]!;
    const midX = colXs[c]! + cw / 2 + 3;
    const midY = tableBottomY + (rowCount * rowH) / 2 - 14;
    cmds.push("0.42 0.46 0.57 rg");
    cmds.push(
      `q 0 1 -1 0 ${midX.toFixed(2)} ${midY.toFixed(2)} cm BT /F2 8.5 Tf 0 0 Td (BREAK) Tj ET Q`,
    );
  }

  // Day rows and period cells
  for (let r = 0; r < days.length; r++) {
    const d = days[r]!;
    const rowTopY = tableTopY - headerH - r * rowH;
    const rowMidY = rowTopY - rowH / 2 - 3;

    cmds.push("0.086 0.137 0.290 rg");
    cmds.push(
      `BT /F2 10 Tf ${(tableX + 17).toFixed(2)} ${rowMidY.toFixed(2)} Td (${escapePdfString(d)}) Tj ET`,
    );

    for (let c = 0; c < effectiveCols.length; c++) {
      const col = effectiveCols[c]!;
      if (col.isBreak) continue;
      const cw = colWidths[c]!;
      const cx = colXs[c]! + cw / 2;
      const maxChars = Math.max(8, Math.floor((cw - 8) / 4.7));
      const slot = cellMap.get(`${d}__${col.key}`);

      if (!slot) {
        cmds.push("0.353 0.392 0.514 rg");
        cmds.push(`BT /F1 10 Tf ${(cx - 3).toFixed(2)} ${rowMidY.toFixed(2)} Td (-) Tj ET`);
        continue;
      }

      const subj = slot.subject?.trim();
      const teacher = slot.teacher?.trim();

      if (!subj && !teacher) {
        cmds.push("0.086 0.137 0.290 rg");
        cmds.push(
          `BT /F2 10 Tf ${(cx - 3).toFixed(2)} ${(rowTopY - rowH / 2 + 3).toFixed(2)} Td (-) Tj ET`,
        );
        cmds.push("0.42 0.46 0.57 rg");
        const naText = clipText("Teacher not assigned", maxChars);
        cmds.push(
          `BT /F1 7.2 Tf ${Math.max(colXs[c]! + 3, cx - naText.length * 1.8).toFixed(2)} ${(
            rowTopY -
            rowH / 2 -
            10
          ).toFixed(2)} Td (${escapePdfString(naText)}) Tj ET`,
        );
        continue;
      }

      const line1 = clipText(subj || "-", maxChars);
      const line2 = clipText(teacher || "Teacher not assigned", maxChars + 2);

      cmds.push("0.086 0.137 0.290 rg");
      cmds.push(
        `BT /F2 8.5 Tf ${Math.max(colXs[c]! + 3, cx - line1.length * 2.3).toFixed(2)} ${(
          rowTopY -
          rowH / 2 +
          3
        ).toFixed(2)} Td (${escapePdfString(line1)}) Tj ET`,
      );

      cmds.push("0.353 0.392 0.514 rg");
      cmds.push(
        `BT /F1 7.3 Tf ${Math.max(colXs[c]! + 3, cx - line2.length * 1.85).toFixed(2)} ${(
          rowTopY -
          rowH / 2 -
          10
        ).toFixed(2)} Td (${escapePdfString(line2)}) Tj ET`,
      );
    }
  }

  // Footer
  cmds.push("0.353 0.392 0.514 rg");
  cmds.push(
    `BT /F1 9 Tf ${tableX.toFixed(2)} ${(tableBottomY - 22).toFixed(2)} Td (${escapePdfString(
      `Timetable generated on ${generated}`,
    )}) Tj ET`,
  );

  const streamContent = cmds.join("\n");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}

export function downloadTimetablePdf(input: TimetableExportInput) {
  const bytes = buildTimetablePdfBytes(input);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: "application/pdf" });
  const safeClass = sanitizeFilenamePart(input.classLabel);
  triggerBlobDownload(blob, `Timetable_${safeClass}.pdf`);
}
