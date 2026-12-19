import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Clock, Download, Lock, ShieldQuestion, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { getSchoolTimezone, getTodayInTimeZone } from "@/lib/date-timezone";
import { erpRepo } from "@/lib/storage/repository";
import {
  canUserMarkClassAttendance,
  exportRowsToCsv,
  getClassRosterAndAttendance,
  listAllBranchClasses,
  markClassAttendanceBatch,
  stQk,
} from "@/lib/staff-teacher-api";
import { GhostButton, SectionCard, Select, StatusPill, Td, TextInput, Th } from "./ui-kit";
import { cn } from "@/lib/utils";

type AttStatus = "present" | "absent" | "late" | "excused";

const STATUSES: {
  key: AttStatus;
  label: string;
  full: string;
  icon: typeof Check;
  tone: string;
}[] = [
  {
    key: "present",
    label: "P",
    full: "Present",
    icon: Check,
    tone: "text-emerald-600 bg-emerald-500/15 border-emerald-500/40 dark:text-emerald-400",
  },
  {
    key: "absent",
    label: "A",
    full: "Absent",
    icon: X,
    tone: "text-rose-600 bg-rose-500/15 border-rose-500/40 dark:text-rose-400",
  },
  {
    key: "late",
    label: "L",
    full: "Late",
    icon: Clock,
    tone: "text-amber-600 bg-amber-500/15 border-amber-500/40 dark:text-amber-400",
  },
  {
    key: "excused",
    label: "E",
    full: "Excused",
    icon: ShieldQuestion,
    tone: "text-sky-600 bg-sky-500/15 border-sky-500/40 dark:text-sky-400",
  },
];

export function AttendanceWorkspace({
  initialClassId = "",
  initialDate = "",
}: {
  initialClassId?: string;
  initialDate?: string;
}) {
  const { user, roles, profile } = useAuth();
  const qc = useQueryClient();
  const defaultTodayIso = useMemo(
    () => getTodayInTimeZone(getSchoolTimezone(erpRepo.getDatabase())).iso,
    [],
  );

  const allClasses = useMemo(
    () => listAllBranchClasses({ userId: user?.id, branchId: profile?.campus_id }),
    [user?.id, profile?.campus_id],
  );

  const defaultClass =
    initialClassId || allClasses.find((c) => c.isAssigned)?.id || allClasses[0]?.id || "";

  const [classId, setClassId] = useState(defaultClass);
  const [date, setDate] = useState(() => initialDate || defaultTodayIso);
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialClassId) setClassId(initialClassId);
    else if (!classId && defaultClass) setClassId(defaultClass);
  }, [initialClassId, defaultClass, classId]);

  useEffect(() => {
    if (initialDate) setDate(initialDate);
  }, [initialDate]);

  const permission = useMemo(
    () =>
      classId
        ? canUserMarkClassAttendance({ userId: user?.id, roles, classId })
        : { allowed: true },
    [classId, user?.id, roles],
  );

  const rosterQ = useQuery({
    queryKey: stQk.attendanceMatrix(classId, date),
    enabled: !!classId && !!date,
    queryFn: () => getClassRosterAndAttendance(classId, date),
  });

  const markMut = useMutation({
    mutationFn: async (entries: { studentId: string; status: AttStatus; remarks?: string }[]) => {
      if (!user) throw new Error("Sign in required.");
      markClassAttendanceBatch({
        userId: user.id,
        roles,
        classId,
        date,
        entries,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: stQk.attendanceMatrix(classId, date) });
      void qc.invalidateQueries({ queryKey: stQk.dashboardClasses(user?.id, profile?.campus_id) });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const students = rosterQ.data?.students ?? [];
  const statusByStudentId = rosterQ.data?.statusByStudentId ?? {};
  const recentDates = rosterQ.data?.recentDates ?? [];
  const selectedClass = rosterQ.data?.cls;

  const summary = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    for (const s of students) {
      const st = statusByStudentId[s.id]?.status;
      if (st === "present") present++;
      else if (st === "absent") absent++;
      else if (st === "late") late++;
      else if (st === "excused") excused++;
    }
    return {
      present,
      absent,
      late,
      excused,
      unmarked: students.length - (present + absent + late + excused),
    };
  }, [students, statusByStudentId]);

  const bulkMark = (status: AttStatus) => {
    if (!students.length) return;
    markMut.mutate(
      students.map((s) => ({
        studentId: s.id,
        status,
        remarks: remarksMap[s.id] ?? statusByStudentId[s.id]?.remarks ?? undefined,
      })),
      {
        onSuccess: () => toast.success(`Marked all ${students.length} students as ${status}`),
      },
    );
  };

  const handleExport = () => {
    if (!selectedClass) return;
    exportRowsToCsv(
      `attendance-${selectedClass.grade}-${selectedClass.section}-${date}.csv`,
      ["Roll No", "Admission No", "Student Name", "Date", "Status", "Remarks"],
      students.map((s) => [
        s.roll_no,
        s.admission_no,
        s.full_name,
        date,
        statusByStudentId[s.id]?.status ?? "unmarked",
        remarksMap[s.id] ?? statusByStudentId[s.id]?.remarks ?? "",
      ]),
    );
    toast.success("Attendance CSV downloaded");
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Select
          aria-label="Select class"
          value={classId}
          onChange={(e) => setClassId(e.target.value)}
        >
          <option value="">Select a class…</option>
          {allClasses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} {c.isAssigned ? "(Assigned)" : ""} · {c.studentCount} students
            </option>
          ))}
        </Select>
        <TextInput
          type="date"
          aria-label="Attendance date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <div className="flex items-center justify-end gap-2">
          <GhostButton type="button" onClick={handleExport} disabled={!students.length}>
            <Download className="h-4 w-4" /> Export CSV
          </GhostButton>
        </div>
      </div>

      {classId && !permission.allowed && (
        <div className="flex items-start gap-3 rounded-[16px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">Read-only view — unassigned class</div>
            <p className="text-xs opacity-90">{permission.reason}</p>
          </div>
        </div>
      )}

      {classId && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-[14px] border border-line bg-paper p-3">
            <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">Present</div>
            <div className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">
              {summary.present}
            </div>
          </div>
          <div className="rounded-[14px] border border-line bg-paper p-3">
            <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">Absent</div>
            <div className="mt-1 text-xl font-bold text-rose-600 dark:text-rose-400">
              {summary.absent}
            </div>
          </div>
          <div className="rounded-[14px] border border-line bg-paper p-3">
            <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">Late</div>
            <div className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400">
              {summary.late}
            </div>
          </div>
          <div className="rounded-[14px] border border-line bg-paper p-3">
            <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">Excused</div>
            <div className="mt-1 text-xl font-bold text-sky-600 dark:text-sky-400">
              {summary.excused}
            </div>
          </div>
          <div className="rounded-[14px] border border-line bg-paper p-3">
            <div className="mono text-[10px] uppercase text-[color:var(--ink-soft)]">Unmarked</div>
            <div className="mt-1 text-xl font-bold">{summary.unmarked}</div>
          </div>
        </div>
      )}

      {classId && permission.allowed && students.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <GhostButton
            type="button"
            disabled={markMut.isPending}
            onClick={() => bulkMark("present")}
          >
            Mark all Present
          </GhostButton>
          <GhostButton
            type="button"
            disabled={markMut.isPending}
            onClick={() => bulkMark("absent")}
          >
            Mark all Absent
          </GhostButton>
        </div>
      )}

      {!classId ? (
        <div className="rounded-[20px] border border-dashed border-line bg-paper p-10 text-center text-sm text-[color:var(--ink-soft)]">
          Choose a class section to mark or inspect daily attendance.
        </div>
      ) : students.length === 0 ? (
        <div className="rounded-[20px] border border-dashed border-line bg-paper p-10 text-center text-sm text-[color:var(--ink-soft)]">
          No students enrolled in this class section yet.
        </div>
      ) : (
        <SectionCard
          title={
            selectedClass
              ? `Class ${selectedClass.grade}-${selectedClass.section} Roster`
              : "Class Roster"
          }
          description={`Marking sheet for ${date} · ${students.length} student${students.length === 1 ? "" : "s"}`}
        >
          <ul className="space-y-2.5">
            {students.map((s) => {
              const current = statusByStudentId[s.id]?.status as AttStatus | undefined;
              const currentRemarks = remarksMap[s.id] ?? statusByStudentId[s.id]?.remarks ?? "";
              return (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 px-4 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="mono text-xs text-[color:var(--ink-soft)]">
                        #{s.roll_no}
                      </span>
                      <span className="text-sm font-semibold">{s.full_name}</span>
                      {current && <StatusPill status={current}>{current}</StatusPill>}
                    </div>
                    <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                      {s.admission_no}
                    </div>
                  </div>

                  <input
                    type="text"
                    disabled={!permission.allowed}
                    value={currentRemarks}
                    onChange={(e) => setRemarksMap((prev) => ({ ...prev, [s.id]: e.target.value }))}
                    onBlur={() => {
                      if (
                        current &&
                        permission.allowed &&
                        currentRemarks !== (statusByStudentId[s.id]?.remarks ?? "")
                      ) {
                        markMut.mutate([
                          { studentId: s.id, status: current, remarks: currentRemarks },
                        ]);
                      }
                    }}
                    placeholder="Optional remark..."
                    className="w-44 rounded-[10px] border border-line bg-paper px-2.5 py-1.5 text-xs outline-none focus:border-[color:var(--signal)] disabled:opacity-60"
                  />

                  <div className="flex gap-1.5">
                    {STATUSES.map((st) => {
                      const active = current === st.key;
                      return (
                        <button
                          key={st.key}
                          type="button"
                          disabled={!permission.allowed || markMut.isPending}
                          onClick={() =>
                            markMut.mutate([
                              {
                                studentId: s.id,
                                status: st.key,
                                remarks: currentRemarks || undefined,
                              },
                            ])
                          }
                          className={cn(
                            "grid h-9 w-9 place-items-center rounded-full border text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50",
                            active
                              ? st.tone
                              : "border-line bg-paper text-[color:var(--ink-soft)] hover:bg-paper-2",
                          )}
                          title={st.full}
                          aria-label={`${s.full_name} — ${st.full}`}
                        >
                          {st.label}
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}

      {recentDates.length > 0 && (
        <SectionCard
          title="Recent Attendance History"
          description="Recorded sessions for this class section"
        >
          <div className="overflow-x-auto rounded-[14px] border border-line">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th className="text-right">Present</Th>
                  <Th className="text-right">Late</Th>
                  <Th className="text-right">Absent</Th>
                  <Th className="text-right">Excused</Th>
                  <Th className="text-right">Marked</Th>
                </tr>
              </thead>
              <tbody>
                {recentDates.map((d) => (
                  <tr
                    key={d.date}
                    onClick={() => setDate(d.date)}
                    className="cursor-pointer hover:bg-paper-2/60"
                  >
                    <Td className="font-medium text-[color:var(--signal)]">{d.date}</Td>
                    <Td className="text-right">{d.present}</Td>
                    <Td className="text-right">{d.late}</Td>
                    <Td className="text-right">{d.absent}</Td>
                    <Td className="text-right">{d.excused}</Td>
                    <Td className="text-right font-semibold">{d.total}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
