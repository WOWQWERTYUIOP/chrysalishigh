import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { listEnquiriesFiltered } from "@/lib/admissions-api";
import {
  exportRowsToCsv,
  listAssessments,
  listCalendarEventsFiltered,
  listClasswork,
  listFeeData,
  listScopedClassesWithStats,
} from "@/lib/staff-teacher-api";
import { gradeFor, subjectPercentage, type CceScholastic } from "@/lib/school-api";
import { listExtendedNotices } from "@/lib/notice-api";
import { erpRepo } from "@/lib/storage/repository";
import {
  Field,
  GhostButton,
  SectionCard,
  Select,
  StatusPill,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

type ReportKind =
  | "attendance"
  | "student_performance"
  | "assessments"
  | "cce"
  | "class_summaries"
  | "academic_progress"
  | "classwork"
  | "notices"
  | "fees"
  | "enquiries"
  | "events";

const BASE_TABS: { key: ReportKind; label: string; perm?: "manage_fees" | "manage_enquiries" }[] = [
  { key: "attendance", label: "Attendance Reports" },
  { key: "student_performance", label: "Student Performance" },
  { key: "assessments", label: "Assessment Results" },
  { key: "cce", label: "CCE Performance" },
  { key: "class_summaries", label: "Class Summaries" },
  { key: "academic_progress", label: "Academic Progress" },
  { key: "classwork", label: "Classwork Records" },
  { key: "notices", label: "Notice History" },
  { key: "fees", label: "Fee Collection", perm: "manage_fees" },
  { key: "enquiries", label: "Admissions & Enquiries", perm: "manage_enquiries" },
  { key: "events", label: "Upcoming Events" },
];

export function ReportsModule() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const [tab, setTab] = useState<ReportKind>("attendance");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [academicYear, setAcademicYear] = useState<string>("2026-27");
  const [classFilter, setClassFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const visibleTabs = useMemo(
    () => BASE_TABS.filter((t) => !t.perm || hasRolePermission(roles, t.perm)),
    [roles],
  );

  const effectiveBranchId =
    accessibleBranches.length > 1
      ? branchFilter === "all"
        ? null
        : branchFilter
      : (profile?.campus_id ?? accessibleBranches[0]?.id ?? null);

  const classes = useMemo(
    () =>
      listScopedClassesWithStats({
        userId: user?.id,
        roles,
        branchId: effectiveBranchId,
      }).filter((c) => academicYear === "all" || c.academic_year === academicYear),
    [user?.id, roles, effectiveBranchId, academicYear],
  );
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const db = erpRepo.getDatabase();

  const scopedStudents = useMemo(
    () =>
      db.tables.students.filter((s) =>
        classFilter ? s.class_id === classFilter : classMap.has(s.class_id),
      ),
    [db.tables.students, classFilter, classMap],
  );

  useEffect(() => {
    setPage(1);
  }, [tab, branchFilter, academicYear, classFilter, pageSize]);

  useEffect(() => {
    if (classFilter && !classMap.has(classFilter)) {
      setClassFilter("");
    }
  }, [classFilter, classMap]);

  const attendanceRows = useMemo(() => {
    return scopedStudents.map((s) => {
      const recs = db.tables.attendance_records.filter(
        (r) => r.student_id === s.id || (s.user_id && r.student_id === s.user_id),
      );
      const present = recs.filter((r) => r.status === "present").length;
      const late = recs.filter((r) => r.status === "late").length;
      const absent = recs.filter((r) => r.status === "absent").length;
      const pct = recs.length ? Math.round(((present + late) / recs.length) * 100) : 100;
      return {
        student: s.full_name,
        classLabel: classMap.get(s.class_id)?.label ?? "—",
        present,
        late,
        absent,
        total: recs.length,
        pct,
      };
    });
  }, [scopedStudents, db.tables.attendance_records, classMap]);

  const assessmentRows = useMemo(() => {
    const asms = listAssessments(classFilter || undefined).filter(
      (a) =>
        classMap.has(a.class_id) && (academicYear === "all" || a.academic_year === academicYear),
    );
    return asms.map((a) => {
      const res = db.tables.assessment_results.filter(
        (r) => r.assessment_id === a.id && r.marks_obtained != null,
      );
      const avg = res.length
        ? Math.round((res.reduce((s, r) => s + (r.marks_obtained ?? 0), 0) / res.length) * 10) / 10
        : null;
      return {
        title: a.title,
        classLabel: classMap.get(a.class_id)?.label ?? "—",
        subject: a.subject,
        date: a.date,
        maxMarks: a.max_marks,
        gradedCount: res.length,
        avg,
      };
    });
  }, [classFilter, classMap, academicYear, db.tables.assessment_results]);

  const cceRows = useMemo(() => {
    const scholastic = db.tables.cce_scholastic as (CceScholastic & { academic_year?: string })[];
    const coScholastic = db.tables.cce_coscholastic as {
      student_id: string;
      term: string;
      academic_year?: string;
      discipline?: string | null;
      participation?: string | null;
    }[];

    return scopedStudents.map((s) => {
      const sRows = scholastic.filter(
        (r) =>
          r.student_id === s.id &&
          (academicYear === "all" || !r.academic_year || r.academic_year === academicYear),
      );
      const pcts = sRows.map(subjectPercentage).filter((v): v is number => v != null);
      const avgPct = pcts.length
        ? Math.round((pcts.reduce((sum, v) => sum + v, 0) / pcts.length) * 10) / 10
        : null;
      const g = gradeFor(avgPct);
      const co = coScholastic.find(
        (c) =>
          c.student_id === s.id &&
          (academicYear === "all" || !c.academic_year || c.academic_year === academicYear),
      );
      return {
        id: s.id,
        student: s.full_name,
        classLabel: classMap.get(s.class_id)?.label ?? "—",
        subjectsGraded: sRows.length,
        avgPct,
        grade: g.letter,
        discipline: co?.discipline ?? "—",
        participation: co?.participation ?? "—",
      };
    });
  }, [
    scopedStudents,
    db.tables.cce_scholastic,
    db.tables.cce_coscholastic,
    academicYear,
    classMap,
  ]);

  const academicProgressRows = useMemo(() => {
    return db.tables.lesson_plans
      .filter(
        (p) =>
          (classFilter ? p.class_id === classFilter : classMap.has(p.class_id)) &&
          (academicYear === "all" || p.academic_year === academicYear),
      )
      .map((p) => {
        const topics = db.tables.lesson_plan_topics.filter((t) => t.plan_id === p.id);
        const done = topics.filter((t) => t.completed).length;
        return {
          classLabel: classMap.get(p.class_id)?.label ?? "—",
          subject: p.subject,
          total: topics.length,
          done,
          pct: topics.length ? Math.round((done / topics.length) * 100) : 0,
        };
      });
  }, [db.tables.lesson_plans, db.tables.lesson_plan_topics, classFilter, classMap, academicYear]);

  const classworkRows = useMemo(
    () =>
      listClasswork(classFilter || undefined).filter(
        (c) =>
          classMap.has(c.class_id) && (academicYear === "all" || c.academic_year === academicYear),
      ),
    [classFilter, classMap, academicYear],
  );

  const noticeRows = useMemo(
    () => listExtendedNotices({ userId: user?.id, roles, branchId: effectiveBranchId }),
    [user?.id, roles, effectiveBranchId],
  );

  const feeRows = useMemo(() => {
    if (!hasRolePermission(roles, "manage_fees")) return [];
    try {
      const { transactions } = listFeeData({
        userId: user?.id,
        branchId: effectiveBranchId,
        roles,
      });
      const studentMap = new Map(db.tables.students.map((s) => [s.id, s]));
      return transactions
        .filter((t) => {
          if (academicYear !== "all" && t.academic_year !== academicYear) return false;
          if (classFilter) {
            const st = studentMap.get(t.student_id);
            if (st?.class_id !== classFilter) return false;
          }
          return true;
        })
        .map((t) => ({
          id: t.id,
          receiptNo: t.receipt_no,
          studentName: studentMap.get(t.student_id)?.full_name ?? "Student",
          headName: t.head_name,
          mode: t.mode,
          amount: t.amount_inr,
          status: t.status,
          verificationStatus: t.verification_status ?? "verified",
          paidOn: t.paid_on ?? "Pending",
        }));
    } catch {
      return [];
    }
  }, [roles, user?.id, effectiveBranchId, academicYear, classFilter, db.tables.students]);

  const enquiryRows = useMemo(() => {
    if (!hasRolePermission(roles, "manage_enquiries")) return [];
    try {
      return listEnquiriesFiltered({
        userId: user?.id,
        roles,
        branchId: effectiveBranchId,
        academicYear,
      });
    } catch {
      return [];
    }
  }, [roles, user?.id, effectiveBranchId, academicYear]);

  const eventRows = useMemo(() => {
    return listCalendarEventsFiltered({
      userId: user?.id,
      branchId: effectiveBranchId,
      window: "upcoming",
    }).filter((ev) => academicYear === "all" || ev.academic_year === academicYear);
  }, [user?.id, effectiveBranchId, academicYear]);

  const activeTotalRows = useMemo(() => {
    switch (tab) {
      case "attendance":
        return attendanceRows.length;
      case "student_performance":
        return scopedStudents.length;
      case "assessments":
        return assessmentRows.length;
      case "cce":
        return cceRows.length;
      case "class_summaries":
        return classes.length;
      case "academic_progress":
        return academicProgressRows.length;
      case "classwork":
        return classworkRows.length;
      case "notices":
        return noticeRows.length;
      case "fees":
        return feeRows.length;
      case "enquiries":
        return enquiryRows.length;
      case "events":
        return eventRows.length;
    }
  }, [
    tab,
    attendanceRows.length,
    scopedStudents.length,
    assessmentRows.length,
    cceRows.length,
    classes.length,
    academicProgressRows.length,
    classworkRows.length,
    noticeRows.length,
    feeRows.length,
    enquiryRows.length,
    eventRows.length,
  ]);

  const totalPages = Math.max(1, Math.ceil(activeTotalRows / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = startIdx + pageSize;

  const handleExport = () => {
    if (tab === "attendance") {
      exportRowsToCsv(
        "attendance-report.csv",
        ["Student", "Class", "Present", "Late", "Absent", "Total Sessions", "Attendance %"],
        attendanceRows.map((r) => [
          r.student,
          r.classLabel,
          r.present,
          r.late,
          r.absent,
          r.total,
          r.pct,
        ]),
      );
    } else if (tab === "assessments") {
      exportRowsToCsv(
        "assessment-results-report.csv",
        ["Title", "Class", "Subject", "Date", "Max Marks", "Graded", "Average"],
        assessmentRows.map((r) => [
          r.title,
          r.classLabel,
          r.subject,
          r.date,
          r.maxMarks,
          r.gradedCount,
          r.avg ?? "—",
        ]),
      );
    } else if (tab === "cce") {
      exportRowsToCsv(
        "cce-performance-report.csv",
        [
          "Student",
          "Class",
          "Subjects Graded",
          "Overall %",
          "Grade",
          "Discipline",
          "Participation",
        ],
        cceRows.map((r) => [
          r.student,
          r.classLabel,
          r.subjectsGraded,
          r.avgPct ?? "—",
          r.grade,
          r.discipline,
          r.participation,
        ]),
      );
    } else if (tab === "class_summaries") {
      exportRowsToCsv(
        "class-summaries.csv",
        ["Class", "Subject", "Students", "Teachers", "Marked Today", "Present Today"],
        classes.map((c) => [
          c.label,
          c.subject ?? "",
          c.studentCount,
          c.teacherCount,
          c.todayMarked,
          c.todayPresent,
        ]),
      );
    } else if (tab === "classwork") {
      exportRowsToCsv(
        "classwork-records.csv",
        ["Date", "Class", "Subject", "Topic", "Teacher"],
        classworkRows.map((c) => [
          c.date,
          classMap.get(c.class_id)?.label ?? "",
          c.subject,
          c.topic,
          c.teacher_name,
        ]),
      );
    } else if (tab === "notices") {
      exportRowsToCsv(
        "notice-history.csv",
        ["Title", "Type", "Status", "Author", "Published", "Recipients"],
        noticeRows.map((n) => [
          n.title,
          n.notice_type ?? "normal",
          n.status ?? "published",
          n.author_name ?? "",
          n.published_at ?? "",
          n.unique_recipient_count ?? 0,
        ]),
      );
    } else if (tab === "academic_progress") {
      exportRowsToCsv(
        "academic-progress.csv",
        ["Class", "Subject", "Completed Topics", "Total Topics", "Progress %"],
        academicProgressRows.map((r) => [r.classLabel, r.subject, r.done, r.total, r.pct]),
      );
    } else if (tab === "fees") {
      exportRowsToCsv(
        "fee-collection-report.csv",
        [
          "Receipt #",
          "Student",
          "Fee Head",
          "Mode",
          "Amount (INR)",
          "Status",
          "Verification",
          "Paid On",
        ],
        feeRows.map((r) => [
          r.receiptNo,
          r.studentName,
          r.headName,
          r.mode,
          r.amount,
          r.status,
          r.verificationStatus,
          r.paidOn,
        ]),
      );
    } else if (tab === "enquiries") {
      exportRowsToCsv(
        "admissions-enquiries-report.csv",
        ["Enquiry #", "Student", "Grade", "Parent", "Status", "Next Follow-up", "Source"],
        enquiryRows.map((e) => [
          e.enquiry_no,
          e.student_name,
          e.applying_grade,
          e.parent_name,
          e.status,
          e.next_followup_date ?? "",
          e.source,
        ]),
      );
    } else if (tab === "events") {
      exportRowsToCsv(
        "upcoming-events-report.csv",
        ["Start Date", "End Date", "Title", "Type", "Audience", "Location"],
        eventRows.map((e) => [
          e.start_date,
          e.end_date,
          e.title,
          e.event_type,
          e.audience,
          e.location ?? "",
        ]),
      );
    } else {
      exportRowsToCsv(
        "student-performance.csv",
        ["Student", "Class", "House", "Attendance %"],
        attendanceRows.map((r) => [r.student, r.classLabel, "", `${r.pct}%`]),
      );
    }
    toast.success("CSV report downloaded");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {visibleTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                tab === t.key
                  ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                  : "border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          {accessibleBranches.length > 1 && (
            <Field label="Campus Branch" className="w-44">
              <Select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
                <option value="all">All Accessible</option>
                {accessibleBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Academic Year" className="w-36">
            <Select value={academicYear} onChange={(e) => setAcademicYear(e.target.value)}>
              <option value="2026-27">2026-27</option>
              <option value="2025-26">2025-26</option>
              <option value="2027-28">2027-28</option>
              <option value="all">All Years</option>
            </Select>
          </Field>
          <Field label="Class Filter" className="w-48">
            <Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
              <option value="">All Scoped Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <GhostButton type="button" onClick={handleExport}>
            <Download className="h-4 w-4" /> Export CSV
          </GhostButton>
        </div>
      </div>

      <SectionCard
        title={visibleTabs.find((t) => t.key === tab)?.label}
        description={`${activeTotalRows} record(s) matching current filters`}
      >
        <div className="overflow-x-auto rounded-[14px] border border-line">
          {tab === "attendance" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Class</Th>
                  <Th className="text-right">Present</Th>
                  <Th className="text-right">Late</Th>
                  <Th className="text-right">Absent</Th>
                  <Th className="text-right">Rate</Th>
                </tr>
              </thead>
              <tbody>
                {attendanceRows.slice(startIdx, endIdx).map((r, i) => (
                  <tr key={i}>
                    <Td className="font-medium">{r.student}</Td>
                    <Td>{r.classLabel}</Td>
                    <Td className="text-right">{r.present}</Td>
                    <Td className="text-right">{r.late}</Td>
                    <Td className="text-right">{r.absent}</Td>
                    <Td className="text-right font-semibold">{r.pct}%</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "student_performance" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Class</Th>
                  <Th>House</Th>
                  <Th className="text-right">Attendance %</Th>
                  <Th className="text-right">Status</Th>
                </tr>
              </thead>
              <tbody>
                {scopedStudents.slice(startIdx, endIdx).map((s) => {
                  const att = attendanceRows.find((a) => a.student === s.full_name);
                  return (
                    <tr key={s.id}>
                      <Td className="font-medium">{s.full_name}</Td>
                      <Td>{classMap.get(s.class_id)?.label ?? "—"}</Td>
                      <Td>{s.house ?? "—"}</Td>
                      <Td className="text-right font-semibold">{att?.pct ?? 100}%</Td>
                      <Td className="text-right">
                        <StatusPill status={(att?.pct ?? 100) >= 85 ? "published" : "late"}>
                          {(att?.pct ?? 100) >= 85 ? "On Track" : "Monitor"}
                        </StatusPill>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === "assessments" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Assessment</Th>
                  <Th>Class</Th>
                  <Th>Subject</Th>
                  <Th>Date</Th>
                  <Th className="text-right">Graded</Th>
                  <Th className="text-right">Average</Th>
                </tr>
              </thead>
              <tbody>
                {assessmentRows.slice(startIdx, endIdx).map((a, i) => (
                  <tr key={i}>
                    <Td className="font-medium">{a.title}</Td>
                    <Td>{a.classLabel}</Td>
                    <Td>{a.subject}</Td>
                    <Td className="mono text-xs">{a.date}</Td>
                    <Td className="text-right">{a.gradedCount}</Td>
                    <Td className="text-right font-semibold">
                      {a.avg != null ? `${a.avg}/${a.maxMarks}` : "—"}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "cce" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Student</Th>
                  <Th>Class</Th>
                  <Th className="text-right">Subjects</Th>
                  <Th className="text-right">Overall %</Th>
                  <Th className="text-center">Grade</Th>
                  <Th>Discipline</Th>
                  <Th>Participation</Th>
                </tr>
              </thead>
              <tbody>
                {cceRows.slice(startIdx, endIdx).map((r) => (
                  <tr key={r.id}>
                    <Td className="font-medium">{r.student}</Td>
                    <Td>{r.classLabel}</Td>
                    <Td className="text-right">{r.subjectsGraded}</Td>
                    <Td className="text-right font-semibold">
                      {r.avgPct != null ? `${r.avgPct}%` : "—"}
                    </Td>
                    <Td className="text-center">
                      <StatusPill status={r.grade === "—" ? "draft" : "published"}>
                        {r.grade}
                      </StatusPill>
                    </Td>
                    <Td>{r.discipline}</Td>
                    <Td>{r.participation}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "class_summaries" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Class</Th>
                  <Th>Subject Focus</Th>
                  <Th className="text-right">Students</Th>
                  <Th className="text-right">Teachers</Th>
                  <Th className="text-right">Marked Today</Th>
                </tr>
              </thead>
              <tbody>
                {classes.slice(startIdx, endIdx).map((c) => (
                  <tr key={c.id}>
                    <Td className="font-medium">{c.label}</Td>
                    <Td>{c.subject ?? "Homeroom"}</Td>
                    <Td className="text-right font-semibold">{c.studentCount}</Td>
                    <Td className="text-right">{c.teacherCount}</Td>
                    <Td className="text-right">{c.todayMarked}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "academic_progress" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Class</Th>
                  <Th>Subject</Th>
                  <Th className="text-right">Completed</Th>
                  <Th className="text-right">Total Topics</Th>
                  <Th className="text-right">Coverage %</Th>
                </tr>
              </thead>
              <tbody>
                {academicProgressRows.slice(startIdx, endIdx).map((r, i) => (
                  <tr key={i}>
                    <Td className="font-medium">{r.classLabel}</Td>
                    <Td>{r.subject}</Td>
                    <Td className="text-right">{r.done}</Td>
                    <Td className="text-right">{r.total}</Td>
                    <Td className="text-right font-semibold">{r.pct}%</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "classwork" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Class</Th>
                  <Th>Subject</Th>
                  <Th>Topic</Th>
                  <Th>Teacher</Th>
                </tr>
              </thead>
              <tbody>
                {classworkRows.slice(startIdx, endIdx).map((c) => (
                  <tr key={c.id}>
                    <Td className="mono text-xs">{c.date}</Td>
                    <Td>{classMap.get(c.class_id)?.label ?? "—"}</Td>
                    <Td>{c.subject}</Td>
                    <Td className="font-medium">{c.topic}</Td>
                    <Td>{c.teacher_name}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "notices" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Notice Summary</Th>
                  <Th>Type</Th>
                  <Th>Status</Th>
                  <Th>Author</Th>
                  <Th className="text-right">Reach</Th>
                </tr>
              </thead>
              <tbody>
                {noticeRows.slice(startIdx, endIdx).map((n) => (
                  <tr key={n.id}>
                    <Td className="font-medium">{n.title}</Td>
                    <Td className="mono text-xs uppercase">{n.notice_type ?? "normal"}</Td>
                    <Td>
                      <StatusPill
                        status={
                          n.status === "withdrawn"
                            ? "declined"
                            : n.status === "draft"
                              ? "draft"
                              : "published"
                        }
                      >
                        {n.status ?? "published"}
                      </StatusPill>
                    </Td>
                    <Td>{n.author_name ?? "Office"}</Td>
                    <Td className="text-right">
                      {n.unique_recipient_count ?? n.student_ids.length}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "fees" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-line bg-paper-2/50 px-3.5 py-2.5 text-xs">
                <span className="text-[color:var(--ink-soft)]">
                  Looking for Daily Collection, Overdue Installments, Concessions, Refunds,
                  Transport, or Branch Comparison reports?
                </span>
                <Link
                  to="/staff-portal/fee-collection"
                  className="font-semibold text-[color:var(--signal)] underline"
                >
                  Open 12 Finance Reports Center →
                </Link>
              </div>
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Receipt #</Th>
                    <Th>Student</Th>
                    <Th>Fee Head</Th>
                    <Th>Mode</Th>
                    <Th className="text-right">Amount</Th>
                    <Th>Verification</Th>
                    <Th>Date</Th>
                  </tr>
                </thead>
                <tbody>
                  {feeRows.slice(startIdx, endIdx).map((f) => (
                    <tr key={f.id}>
                      <Td className="mono text-xs">{f.receiptNo}</Td>
                      <Td className="font-medium">{f.studentName}</Td>
                      <Td>{f.headName}</Td>
                      <Td>{f.mode}</Td>
                      <Td className="text-right font-semibold">
                        ₹{f.amount.toLocaleString("en-IN")}
                      </Td>
                      <Td>
                        <StatusPill
                          status={
                            f.status === "reversed" || f.verificationStatus === "rejected"
                              ? "declined"
                              : f.verificationStatus === "pending_verification"
                                ? "pending"
                                : "approved"
                          }
                        >
                          {f.status === "reversed"
                            ? "reversed"
                            : f.verificationStatus.replace(/_/g, " ")}
                        </StatusPill>
                      </Td>
                      <Td className="mono text-xs">{f.paidOn}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === "enquiries" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Enquiry #</Th>
                  <Th>Student</Th>
                  <Th>Grade</Th>
                  <Th>Parent</Th>
                  <Th>Status</Th>
                  <Th>Next Follow-up</Th>
                  <Th>Source</Th>
                </tr>
              </thead>
              <tbody>
                {enquiryRows.slice(startIdx, endIdx).map((e) => (
                  <tr key={e.id}>
                    <Td className="mono text-xs">{e.enquiry_no}</Td>
                    <Td className="font-medium">{e.student_name}</Td>
                    <Td>{e.applying_grade}</Td>
                    <Td>{e.parent_name}</Td>
                    <Td>
                      <StatusPill
                        status={e.status === "Admission Confirmed" ? "published" : "pending"}
                      >
                        {e.status}
                      </StatusPill>
                    </Td>
                    <Td className="mono text-xs">{e.next_followup_date ?? "—"}</Td>
                    <Td>{e.source}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {tab === "events" && (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr>
                  <Th>Start Date</Th>
                  <Th>Title</Th>
                  <Th>Type</Th>
                  <Th>Audience</Th>
                  <Th>Organizer</Th>
                  <Th>Location</Th>
                </tr>
              </thead>
              <tbody>
                {eventRows.slice(startIdx, endIdx).map((ev) => (
                  <tr key={ev.id}>
                    <Td className="mono text-xs">{ev.start_date}</Td>
                    <Td className="font-medium">{ev.title}</Td>
                    <Td>
                      <StatusPill status={ev.event_type === "PTM" ? "late" : "published"}>
                        {ev.event_type}
                      </StatusPill>
                    </Td>
                    <Td className="text-xs text-[color:var(--ink-soft)]">{ev.audience}</Td>
                    <Td className="text-xs">{ev.organizer}</Td>
                    <Td className="text-xs text-[color:var(--ink-soft)]">{ev.location ?? "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[color:var(--ink-soft)]">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-xs text-foreground"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
            </select>
            <span>
              Showing {activeTotalRows === 0 ? 0 : startIdx + 1}–{Math.min(endIdx, activeTotalRows)}{" "}
              of {activeTotalRows}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-line px-2.5 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <span className="mono px-2">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-line px-2.5 disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
