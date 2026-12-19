import { useEffect, useRef, useState } from "react";
import {
  Calendar,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Printer,
} from "lucide-react";
import type { TimetableSlot } from "@/lib/school-api";
import { buildTimetableMatrix, type TimetableColumn } from "@/lib/timetable-matrix";
import { downloadTimetableExcel, downloadTimetablePdf } from "@/lib/timetable-export";
import { cn } from "@/lib/utils";

/** Shared Download (PDF / Excel) + Print action buttons matching the reference header controls. */
export function TimetableActionsToolbar({
  classLabel,
  academicYear,
  slots,
  dayFilter,
  lastUpdatedText,
  generatedDateText,
  disabled,
}: {
  classLabel: string;
  academicYear: string;
  slots: TimetableSlot[];
  dayFilter?: string;
  lastUpdatedText?: string;
  generatedDateText?: string;
  disabled?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  const exportPayload = {
    classLabel,
    academicYear,
    slots,
    dayFilter,
    lastUpdatedText,
    generatedDateText,
  };

  return (
    <div className="print:hidden flex flex-wrap items-center gap-2">
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          disabled={disabled || slots.length === 0}
          onClick={() => setMenuOpen((o) => !o)}
          className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-line bg-paper px-3.5 text-sm font-medium text-foreground shadow-2xs transition hover:bg-paper-2 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download className="h-4 w-4 text-[color:var(--ink-soft)]" />
          <span>Download</span>
          <ChevronDown className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 z-30 mt-2 w-48 overflow-hidden rounded-[12px] border border-line bg-paper p-1.5 shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                downloadTimetablePdf(exportPayload);
              }}
              className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-xs font-medium text-foreground transition hover:bg-paper-2"
            >
              <FileText className="h-4 w-4 text-[color:var(--signal)]" />
              <span>Download PDF (.pdf)</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                downloadTimetableExcel(exportPayload);
              }}
              className="flex w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-xs font-medium text-foreground transition hover:bg-paper-2"
            >
              <FileSpreadsheet className="h-4 w-4 text-[color:var(--emerald)]" />
              <span>Download Excel (.xlsx)</span>
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={disabled || slots.length === 0}
        onClick={() => window.print()}
        className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-[color:var(--signal)] px-4 text-sm font-medium text-white shadow-2xs transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Printer className="h-4 w-4" />
        <span>Print</span>
      </button>
    </div>
  );
}

/** Matrix weekly timetable grid shared by Student, Teacher, and Admin portals. */
export function TimetableGrid({
  slots,
  highlightDay,
  day,
  includeSaturday = false,
  generatedDateText,
  editable = false,
  selectedCellKey,
  selectedColumnKey,
  onCellClick,
  onColumnClick,
}: {
  slots: TimetableSlot[];
  highlightDay?: string;
  /** When set (and not "all"), only this day row is rendered. */
  day?: string;
  includeSaturday?: boolean;
  generatedDateText?: string;
  editable?: boolean;
  selectedCellKey?: string | null;
  selectedColumnKey?: string | null;
  onCellClick?: (dayName: string, col: TimetableColumn, existingSlot?: TimetableSlot) => void;
  onColumnClick?: (col: TimetableColumn) => void;
}) {
  const { columns, days, cellMap } = buildTimetableMatrix(slots, {
    day,
    includeSaturday,
  });

  const generatedLabel = generatedDateText || new Date().toLocaleDateString();

  if (columns.length === 0) {
    return (
      <div className="rounded-[16px] border border-line bg-paper p-8 text-center text-sm text-[color:var(--ink-soft)]">
        No periods configured yet.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-[16px] border border-line bg-paper shadow-2xs">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] border-collapse text-center">
          <thead>
            <tr className="border-b border-line bg-paper-2/45">
              <th className="w-[82px] min-w-[76px] px-3 py-3.5 text-center text-sm font-semibold text-[color:var(--signal)]">
                Day
              </th>
              {columns.map((col) => {
                const isSelectedCol = editable && selectedColumnKey === col.key;
                return (
                  <th
                    key={col.key}
                    className={cn(
                      "border-l border-line px-2.5 py-3 text-center align-middle",
                      col.isBreak ? "w-[74px] min-w-[68px]" : "min-w-[116px]",
                      editable && "transition-colors hover:bg-paper-2",
                      isSelectedCol && "bg-[color:var(--signal-soft)]/50",
                    )}
                  >
                    {editable && onColumnClick ? (
                      <button
                        type="button"
                        onClick={() => onColumnClick(col)}
                        className="group flex w-full flex-col items-center gap-0.5 text-center"
                        title={`Edit ${col.label} timing`}
                      >
                        <span className="inline-flex items-center gap-1 text-[13px] font-semibold text-foreground whitespace-nowrap">
                          {col.label}
                          <Pencil className="h-3 w-3 text-[color:var(--signal)] opacity-0 transition group-hover:opacity-100" />
                        </span>
                        <span className="mono text-[10px] font-normal text-[color:var(--ink-soft)] whitespace-nowrap">
                          {col.startTime} - {col.endTime}
                        </span>
                      </button>
                    ) : (
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[13px] font-semibold text-foreground whitespace-nowrap">
                          {col.label}
                        </span>
                        <span className="mono text-[10px] font-normal text-[color:var(--ink-soft)] whitespace-nowrap">
                          {col.startTime} - {col.endTime}
                        </span>
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {days.map((d, rowIndex) => {
              const isToday = highlightDay === d;
              return (
                <tr key={d} className="border-b border-line last:border-b-0">
                  <td
                    className={cn(
                      "px-3 py-4 text-center text-sm font-semibold align-middle",
                      isToday ? "text-[color:var(--signal)]" : "text-foreground",
                    )}
                  >
                    {d}
                  </td>

                  {columns.map((col) => {
                    if (col.isBreak) {
                      if (rowIndex !== 0) return null;
                      return (
                        <td
                          key={col.key}
                          rowSpan={days.length}
                          className="border-l border-line bg-paper-2/25 px-2 py-4 text-center align-middle"
                        >
                          <div className="flex h-full items-center justify-center">
                            <span
                              className={cn(
                                "text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:var(--ink-soft)] select-none",
                                days.length > 1 && "[writing-mode:vertical-rl] rotate-180",
                              )}
                            >
                              {col.label.toUpperCase()}
                            </span>
                          </div>
                        </td>
                      );
                    }

                    const cellKey = `${d}__${col.key}`;
                    const slot = cellMap.get(cellKey);
                    const subject = slot?.subject?.trim() || "";
                    const teacher = slot?.teacher?.trim() || "";
                    const room = slot?.room?.trim() || "";
                    const isSelectedCell = editable && selectedCellKey === cellKey;

                    const cellContent = (
                      <div className="flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-2 py-2 text-center">
                        {slot ? (
                          subject ? (
                            <>
                              <span className="text-[13px] font-semibold leading-snug text-foreground">
                                {subject}
                              </span>
                              <span className="text-[11px] leading-snug text-[color:var(--ink-soft)]">
                                {teacher || "Teacher not assigned"}
                              </span>
                              {room && (
                                <span className="mono text-[10px] text-[color:var(--ink-soft)]/75">
                                  {room}
                                </span>
                              )}
                            </>
                          ) : (
                            <>
                              <span className="text-sm font-semibold text-foreground">—</span>
                              <span className="text-[11px] text-[color:var(--ink-soft)]">
                                Teacher not assigned
                              </span>
                            </>
                          )
                        ) : (
                          <span className="text-sm text-[color:var(--ink-soft)]">—</span>
                        )}
                      </div>
                    );

                    return (
                      <td
                        key={col.key}
                        className={cn(
                          "border-l border-line p-0 align-middle",
                          isSelectedCell &&
                            "bg-[color:var(--signal-soft)]/45 ring-2 ring-inset ring-[color:var(--signal)]",
                        )}
                      >
                        {editable && onCellClick ? (
                          <button
                            type="button"
                            onClick={() => onCellClick(d, col, slot)}
                            className="group relative flex h-full w-full items-center justify-center transition-colors hover:bg-[color:var(--signal-soft)]/30"
                            title={`Edit ${d} · ${col.label}`}
                          >
                            {cellContent}
                          </button>
                        ) : (
                          cellContent
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-paper px-4 py-2.5 text-xs text-[color:var(--ink-soft)]">
        <span className="inline-flex items-center gap-2">
          <Calendar className="h-3.5 w-3.5 text-[color:var(--signal)]" />
          Timetable generated on {generatedLabel}
        </span>
      </div>
    </div>
  );
}
