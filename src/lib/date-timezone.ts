import type { ErpDatabaseSchema } from "@/lib/storage/types";

export const DEFAULT_SCHOOL_TIMEZONE = "Asia/Kolkata";

export interface TimeZoneDateParts {
  iso: string;
  year: number;
  month: number;
  day: number;
  /** 1 = Monday ... 7 = Sunday */
  isoWeekday: number;
}

export interface BirthdayOccurrence {
  dobIso: string;
  birthYear: number;
  birthMonth: number;
  birthDay: number;
  nextBirthdayIso: string;
  daysUntil: number;
  isToday: boolean;
  inCurrentWeek: boolean;
  inCurrentMonth: boolean;
  isUpcoming: boolean;
  ageTurning: number | null;
  leapDayAdjusted: boolean;
}

export function getSchoolTimezone(db?: Pick<ErpDatabaseSchema, "organisation"> | null): string {
  return db?.organisation?.timezone || DEFAULT_SCHOOL_TIMEZONE;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function parseIsoDateParts(
  iso: string | null | undefined,
): { year: number; month: number; day: number } | null {
  if (!iso || typeof iso !== "string") return null;
  const trimmed = iso.trim().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function formatUtcDateIso(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function shiftIsoDay(iso: string, deltaDays: number): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return iso;
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return formatUtcDateIso(utc);
}

export function diffIsoDays(fromIso: string, toIso: string): number {
  const a = parseIsoDateParts(fromIso);
  const b = parseIsoDateParts(toIso);
  if (!a || !b) return 0;
  const ta = Date.UTC(a.year, a.month - 1, a.day);
  const tb = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((tb - ta) / 86_400_000);
}

export function getTodayInTimeZone(
  timeZone = DEFAULT_SCHOOL_TIMEZONE,
  now = new Date(),
): TimeZoneDateParts {
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    const parts = formatter.formatToParts(now);
    const year = Number(parts.find((p) => p.type === "year")?.value ?? now.getUTCFullYear());
    const month = Number(parts.find((p) => p.type === "month")?.value ?? now.getUTCMonth() + 1);
    const day = Number(parts.find((p) => p.type === "day")?.value ?? now.getUTCDate());
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const utcDay = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const isoWeekday = utcDay === 0 ? 7 : utcDay;
    return { iso, year, month, day, isoWeekday };
  } catch {
    const iso = now.toISOString().slice(0, 10);
    const parsed = parseIsoDateParts(iso)!;
    const utcDay = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
    return {
      iso,
      ...parsed,
      isoWeekday: utcDay === 0 ? 7 : utcDay,
    };
  }
}

/**
 * Monday–Sunday calendar week range anchored in the school timezone.
 */
export function getCalendarWeekRange(todayIso: string): {
  startIso: string;
  endIso: string;
} {
  const parsed = parseIsoDateParts(todayIso);
  if (!parsed) return { startIso: todayIso, endIso: todayIso };
  const utcDay = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
  const isoWeekday = utcDay === 0 ? 7 : utcDay;
  const startIso = shiftIsoDay(todayIso, -(isoWeekday - 1));
  const endIso = shiftIsoDay(startIso, 6);
  return { startIso, endIso };
}

function resolveBirthdayInYear(
  birthMonth: number,
  birthDay: number,
  targetYear: number,
): { iso: string; month: number; day: number; leapDayAdjusted: boolean } {
  if (birthMonth === 2 && birthDay === 29 && !isLeapYear(targetYear)) {
    return {
      iso: `${targetYear}-02-28`,
      month: 2,
      day: 28,
      leapDayAdjusted: true,
    };
  }
  return {
    iso: `${targetYear}-${String(birthMonth).padStart(2, "0")}-${String(birthDay).padStart(2, "0")}`,
    month: birthMonth,
    day: birthDay,
    leapDayAdjusted: false,
  };
}

export function computeBirthdayOccurrence(
  dobIso: string | null | undefined,
  todayParts: TimeZoneDateParts,
  upcomingWindowDays = 30,
): BirthdayOccurrence | null {
  const parsed = parseIsoDateParts(dobIso);
  if (!parsed) return null;

  const thisYearOcc = resolveBirthdayInYear(parsed.month, parsed.day, todayParts.year);
  let nextOcc = thisYearOcc;
  let occYear = todayParts.year;

  if (thisYearOcc.iso < todayParts.iso) {
    occYear = todayParts.year + 1;
    nextOcc = resolveBirthdayInYear(parsed.month, parsed.day, occYear);
  }

  const daysUntil = diffIsoDays(todayParts.iso, nextOcc.iso);
  const weekRange = getCalendarWeekRange(todayParts.iso);

  // Check if the birthday occurrence in this calendar week/month falls within week/month even if it was earlier this week/month
  const prevYearOcc = resolveBirthdayInYear(parsed.month, parsed.day, todayParts.year);
  const weekCandidate =
    thisYearOcc.iso >= weekRange.startIso && thisYearOcc.iso <= weekRange.endIso
      ? thisYearOcc
      : nextOcc.iso >= weekRange.startIso && nextOcc.iso <= weekRange.endIso
        ? nextOcc
        : null;

  const inCurrentWeek = Boolean(weekCandidate);
  const inCurrentMonth = prevYearOcc.month === todayParts.month;

  const rawAge = occYear - parsed.year;
  const ageTurning = rawAge > 0 && rawAge < 120 ? rawAge : null;

  return {
    dobIso: `${parsed.year}-${String(parsed.month).padStart(2, "0")}-${String(parsed.day).padStart(2, "0")}`,
    birthYear: parsed.year,
    birthMonth: parsed.month,
    birthDay: parsed.day,
    nextBirthdayIso: nextOcc.iso,
    daysUntil,
    isToday: nextOcc.iso === todayParts.iso,
    inCurrentWeek,
    inCurrentMonth,
    isUpcoming: daysUntil >= 0 && daysUntil <= upcomingWindowDays,
    ageTurning,
    leapDayAdjusted: nextOcc.leapDayAdjusted,
  };
}

export function formatShortDisplayDate(iso: string | null | undefined): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return "—";
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  });
}
