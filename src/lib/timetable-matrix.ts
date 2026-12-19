import { sortSlots, type TimetableSlot } from "@/lib/school-api";

export const BASE_WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;
export const ALL_WEEK_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export type TimetableColumn = {
  key: string;
  periodNo: number;
  startTime: string;
  endTime: string;
  isBreak: boolean;
  label: string;
};

export function columnKeyForSlot(
  slot: Pick<TimetableSlot, "period_no" | "start_time" | "end_time" | "is_break">,
): string {
  const kind = slot.is_break ? "break" : "period";
  return `${kind}__${slot.period_no}__${slot.start_time}__${slot.end_time}`;
}

export function buildTimetableMatrix(
  slots: TimetableSlot[],
  opts?: { day?: string; includeSaturday?: boolean },
): {
  columns: TimetableColumn[];
  days: string[];
  cellMap: Map<string, TimetableSlot>;
} {
  const ordered = sortSlots(slots);
  const colMap = new Map<string, TimetableColumn>();

  for (const s of ordered) {
    const key = columnKeyForSlot(s);
    if (!colMap.has(key)) {
      const isBreak = Boolean(s.is_break);
      colMap.set(key, {
        key,
        periodNo: s.period_no,
        startTime: s.start_time,
        endTime: s.end_time,
        isBreak,
        label: isBreak
          ? s.subject && s.subject !== "Break"
            ? s.subject
            : "Break"
          : `Period ${s.period_no}`,
      });
    }
  }

  const columns = Array.from(colMap.values()).sort(
    (a, b) =>
      a.startTime.localeCompare(b.startTime) ||
      a.periodNo - b.periodNo ||
      Number(a.isBreak) - Number(b.isBreak),
  );

  const hasSatSlot = ordered.some((s) => s.day === "Sat");
  const allDays = opts?.includeSaturday || hasSatSlot ? [...ALL_WEEK_DAYS] : [...BASE_WEEK_DAYS];
  const days = opts?.day && opts.day !== "all" ? [opts.day] : allDays;

  const cellMap = new Map<string, TimetableSlot>();
  for (const s of ordered) {
    const cKey = columnKeyForSlot(s);
    const cellKey = `${s.day}__${cKey}`;
    if (!cellMap.has(cellKey)) {
      cellMap.set(cellKey, s);
    }
  }

  return { columns, days, cellMap };
}
