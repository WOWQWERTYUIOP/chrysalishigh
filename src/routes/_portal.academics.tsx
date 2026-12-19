import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { erpRepo } from "@/lib/storage/repository";
import {
  BookMarked,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileText,
  GraduationCap,
} from "lucide-react";
import { PdfPreviewModal } from "@/components/portal/examinations/PdfPreviewModal";
import { Page, PageHeader } from "@/components/portal/page";
import { getStudentPortalExamView } from "@/lib/exam-api";
import {
  downloadConfidentialReportCard,
  listPublishedReportCardsForStudent,
} from "@/lib/report-card-api";
import type { ReportCardRecord } from "@/lib/storage/types";
import { useAuth } from "@/hooks/use-auth";
import {
  AttachmentList,
  EmptyState,
  ErrorState,
  Field,
  GhostButton,
  LoadingRows,
  ProgressBar,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import {
  ACADEMIC_YEAR,
  getMyIdentity,
  gradeFor,
  listCce,
  listPublishedCurriculumForStudent,
  listPupa,
  listReportCards,
  listStudentAssessments,
  overallPercentage,
  qk,
  subjectPercentage,
  TERMS,
} from "@/lib/school-api";

export const Route = createFileRoute("/_portal/academics")({
  head: () => ({
    meta: [
      { title: "Academics & Report Cards — Chrysalis Connect" },
      {
        name: "description",
        content:
          "CCE assessment marks, subject curriculum, unit assessments, co-scholastic ratings, published report cards and teacher progress notes.",
      },
      { property: "og:title", content: "Academics & Report Cards — Chrysalis Connect" },
      {
        property: "og:description",
        content:
          "Subject-wise CCE marks, grades, curriculum, report cards and teacher progress notes in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AcademicsPage,
});

const CO_FIELDS = [
  ["discipline", "Discipline"],
  ["art_education", "Art education"],
  ["work_education", "Work education"],
  ["health_pe", "Health & PE"],
  ["life_skills", "Life skills"],
  ["values_grade", "Values"],
  ["participation", "Participation"],
] as const;

const PUPA_FIELDS = [
  ["strengths", "Strengths"],
  ["improvements", "Areas to improve"],
  ["observations", "Classroom observations"],
  ["parent_support", "How parents can help"],
  ["remarks", "Teacher's remarks"],
] as const;

function AcademicsPage() {
  const { user } = useAuth();
  const [term, setTerm] = useState<string>(TERMS[0]);
  const [previewRc, setPreviewRc] = useState<ReportCardRecord | null>(null);
  const qc = useQueryClient();

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["school"] });
      void qc.invalidateQueries({ queryKey: ["exams"] });
      void qc.invalidateQueries({ queryKey: ["rc"] });
    });
  }, [qc]);

  const meQ = useQuery({ queryKey: qk.mine, queryFn: getMyIdentity, staleTime: 300_000 });
  const student = meQ.data?.student ?? null;

  const examViewQ = useQuery({
    queryKey: ["exams", "student-portal", user?.id ?? "anon"],
    queryFn: () => getStudentPortalExamView(user!.id),
    enabled: !!user,
  });

  const officialCardsQ = useQuery({
    queryKey: ["rc", "student-portal", user?.id ?? "anon"],
    queryFn: () => listPublishedReportCardsForStudent(user!.id),
    enabled: !!user,
  });

  const cceQ = useQuery({
    queryKey: qk.cce(student?.id),
    queryFn: () => listCce(student!.id),
    enabled: !!student,
  });

  const cardsQ = useQuery({
    queryKey: qk.reportCards(student?.id),
    queryFn: () => listReportCards(student!.id),
    enabled: !!student,
  });
  const pupaQ = useQuery({
    queryKey: qk.pupa(student?.id),
    queryFn: () => listPupa(student!.id),
    enabled: !!student,
  });
  const curriculumQ = useQuery({
    queryKey: ["school", "student-curriculum", student?.class_id],
    queryFn: () => listPublishedCurriculumForStudent(student!.class_id),
    enabled: !!student,
  });
  const assessmentsQ = useQuery({
    queryKey: ["school", "student-assessments", student?.id, student?.class_id],
    queryFn: () => listStudentAssessments(student!.id, student!.class_id),
    enabled: !!student,
  });

  const cards = cardsQ.data ?? [];
  const officialCards = officialCardsQ.data ?? [];
  const upcomingExams = examViewQ.data?.upcomingExams ?? [];
  const publishedExamResults = examViewQ.data?.publishedResults ?? [];
  /** Only final PUPA reports are visible to families; drafts stay with the teacher. */
  const pupa = useMemo(() => (pupaQ.data ?? []).filter((p) => p.status === "final"), [pupaQ.data]);
  const curriculum = curriculumQ.data ?? [];
  const assessments = assessmentsQ.data ?? [];

  const rows = useMemo(
    () => (cceQ.data?.scholastic ?? []).filter((r) => r.term === term),
    [cceQ.data, term],
  );
  const co = useMemo(
    () => (cceQ.data?.coScholastic ?? []).find((r) => r.term === term) ?? null,
    [cceQ.data, term],
  );

  const overall = overallPercentage(rows);
  const grade = gradeFor(overall);
  const isTerm1 = term === "Term 1";
  const loading = meQ.isLoading || cceQ.isLoading;

  return (
    <Page>
      <PageHeader
        title="Academics"
        subtitle={`Examinations, published results, confidential report cards, and CCE records for ${ACADEMIC_YEAR}.`}
        actions={
          <div className="w-40">
            <Field label="Term">
              <Select value={term} onChange={(e) => setTerm(e.target.value)}>
                {TERMS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <StatCard label="Upcoming Exams" value={upcomingExams.length} />
        <StatCard label="Published Exam Results" value={publishedExamResults.length} />
        <StatCard label="Report Cards" value={officialCards.length || cards.length} />
        <StatCard
          label="CCE Term Overall"
          value={overall != null ? `${overall}% (${grade.letter})` : "—"}
        />
      </div>

      {/* Upcoming Examination Timetables */}
      {upcomingExams.length > 0 && (
        <div className="mb-8 space-y-4">
          <h2 className="text-lg font-semibold tracking-tight">Upcoming Examination Timetables</h2>
          {upcomingExams.map(({ exam, schedules }) => (
            <SectionCard
              key={exam.id}
              title={exam.name}
              description={`${exam.exam_type_name} · ${exam.start_date} to ${exam.end_date}`}
              actions={
                <StatusPill status={exam.timetable_published ? "published" : "scheduled"}>
                  {exam.timetable_published ? "Published Timetable" : exam.status}
                </StatusPill>
              }
            >
              {schedules.length === 0 ? (
                <p className="text-xs text-[color:var(--ink-soft)]">
                  Paper schedule details will appear once published by your campus office.
                </p>
              ) : (
                <TableWrap>
                  <thead>
                    <tr>
                      <Th>Date</Th>
                      <Th>Time</Th>
                      <Th>Subject</Th>
                      <Th>Max Marks</Th>
                      <Th>Venue</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedules.map((s) => (
                      <tr key={s.id}>
                        <Td className="mono text-xs">{s.exam_date}</Td>
                        <Td className="mono text-xs">
                          {s.start_time}–{s.end_time}
                        </Td>
                        <Td className="font-semibold">{s.subject}</Td>
                        <Td className="mono text-xs">{s.max_marks}</Td>
                        <Td className="text-xs">{s.room_venue}</Td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              )}
            </SectionCard>
          ))}
        </div>
      )}

      {/* Published Examination Results (Strictly only published submissions) */}
      {publishedExamResults.length > 0 && (
        <div className="mb-8 space-y-4">
          <h2 className="text-lg font-semibold tracking-tight">Published Examination Results</h2>
          {publishedExamResults.map(({ exam, evaluation }) => (
            <SectionCard
              key={exam.id}
              title={`${exam.name} (${exam.academic_year})`}
              description={`Overall: ${evaluation.snapshot.percentage != null ? `${evaluation.snapshot.percentage}%` : "—"} · Grade: ${evaluation.snapshot.overall_grade ?? "—"} · ${evaluation.snapshot.pass_fail_label}`}
              actions={
                <StatusPill
                  status={evaluation.snapshot.overall_passed === false ? "declined" : "published"}
                >
                  {evaluation.snapshot.pass_fail_label}
                </StatusPill>
              }
            >
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Subject</Th>
                    <Th>Marks</Th>
                    <Th>Percentage</Th>
                    <Th>Grade</Th>
                    <Th>Status</Th>
                    <Th>Teacher Remarks</Th>
                  </tr>
                </thead>
                <tbody>
                  {evaluation.snapshot.subjects.map((subj) => (
                    <tr key={subj.subject}>
                      <Td className="font-medium">{subj.subject}</Td>
                      <Td className="mono text-xs font-semibold">
                        {subj.marks_obtained != null
                          ? `${subj.marks_obtained} / ${subj.max_marks}`
                          : subj.status}
                      </Td>
                      <Td className="mono text-xs">
                        {subj.percentage != null ? `${subj.percentage}%` : "—"}
                      </Td>
                      <Td className="font-semibold">{subj.grade ?? "—"}</Td>
                      <Td>
                        <StatusPill status={subj.passed === false ? "absent" : "approved"}>
                          {subj.status === "present"
                            ? subj.passed === false
                              ? "Needs Improvement"
                              : "Pass"
                            : subj.status}
                        </StatusPill>
                      </Td>
                      <Td className="text-xs text-[color:var(--ink-soft)]">
                        {subj.teacher_remarks || "—"}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </SectionCard>
          ))}
        </div>
      )}

      <SectionCard
        title={`Scholastic — ${term}`}
        description="Formative assessments are out of 20 each; the summative is out of 100 and scaled to 60."
      >
        {loading ? (
          <LoadingRows rows={6} />
        ) : cceQ.isError ? (
          <ErrorState
            message={(cceQ.error as Error)?.message}
            onRetry={() => void cceQ.refetch()}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={GraduationCap}
            title="No marks published yet"
            description="Your teachers will publish assessment marks for this term soon."
          />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Subject</Th>
                <Th>{isTerm1 ? "FA 1" : "FA 3"}</Th>
                <Th>{isTerm1 ? "FA 2" : "FA 4"}</Th>
                <Th>{isTerm1 ? "SA 1" : "SA 2"}</Th>
                <Th>Total</Th>
                <Th>Grade</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const pct = subjectPercentage(r);
                return (
                  <tr key={r.id}>
                    <Td className="font-medium">{r.subject}</Td>
                    <Td>{(isTerm1 ? r.fa1 : r.fa3) ?? "—"}</Td>
                    <Td>{(isTerm1 ? r.fa2 : r.fa4) ?? "—"}</Td>
                    <Td>{(isTerm1 ? r.sa1 : r.sa2) ?? "—"}</Td>
                    <Td>{pct != null ? `${pct}%` : "—"}</Td>
                    <Td>{gradeFor(pct).letter}</Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </SectionCard>

      {rows.length > 0 && (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          <SectionCard title="Subject performance" description="Term totals at a glance.">
            <div className="space-y-4">
              {rows.map((r) => (
                <ProgressBar key={r.id} value={subjectPercentage(r) ?? 0} label={r.subject} />
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title={`Co-scholastic — ${term}`}
            description="Grades awarded by your class teacher."
          >
            {co ? (
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {CO_FIELDS.map(([key, label]) => (
                  <div key={key} className="rounded-[14px] border border-line bg-paper-2/50 p-3">
                    <dt className="mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                      {label}
                    </dt>
                    <dd className="mt-1 text-lg font-semibold">{co[key] ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <EmptyState
                title="Not graded yet"
                description="Co-scholastic grades appear once your class teacher submits them."
              />
            )}
          </SectionCard>
        </div>
      )}

      {/* Published Subject Curriculum */}
      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold tracking-tight">Published Subject Curriculum</h2>
        {curriculumQ.isLoading ? (
          <LoadingRows rows={3} height={100} />
        ) : curriculum.length === 0 ? (
          <EmptyState
            icon={BookMarked}
            title="No curriculum published yet"
            description="Units, chapters, and study resources shared by your teachers will appear here."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {curriculum.map((plan) => {
              const done = plan.lesson_plan_topics.filter((t) => t.completed).length;
              const pct = plan.lesson_plan_topics.length
                ? Math.round((done / plan.lesson_plan_topics.length) * 100)
                : 0;
              return (
                <SectionCard
                  key={plan.id}
                  title={plan.subject}
                  description={`${done} of ${plan.lesson_plan_topics.length} topics completed`}
                  actions={
                    <StatusPill status={pct === 100 ? "published" : "pending"}>{pct}%</StatusPill>
                  }
                >
                  <div className="mb-3">
                    <ProgressBar value={pct} label="Syllabus progress" />
                  </div>
                  <div className="space-y-2.5">
                    {plan.lesson_plan_topics.map((t) => (
                      <div
                        key={t.id}
                        className="rounded-[12px] border border-line bg-paper-2/50 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-semibold">
                              {t.unit_name ? `${t.unit_name} · ` : ""}
                              {t.chapter}: {t.topic}
                            </div>
                            {(t.expected_date || t.completed_on) && (
                              <div className="mono mt-0.5 text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
                                {t.expected_date
                                  ? `Expected ${new Date(t.expected_date).toLocaleDateString()}`
                                  : ""}
                                {t.expected_date && t.completed_on ? " · " : ""}
                                {t.completed_on
                                  ? `Completed ${new Date(t.completed_on).toLocaleDateString()}`
                                  : ""}
                              </div>
                            )}
                            {t.learning_objectives && (
                              <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
                                {t.learning_objectives}
                              </p>
                            )}
                            {t.remarks && (
                              <p className="mt-1 text-[11px] italic text-[color:var(--ink-soft)]">
                                Note: {t.remarks}
                              </p>
                            )}
                          </div>
                          {t.completed && (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[color:var(--emerald)]" />
                          )}
                        </div>
                        {(t.attachments ?? []).length > 0 && (
                          <div className="mt-2">
                            <AttachmentList items={t.attachments!} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </SectionCard>
              );
            })}
          </div>
        )}
      </div>

      {/* Unit Assessments & Quizzes */}
      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold tracking-tight">Unit Assessments & Quizzes</h2>
        {assessmentsQ.isLoading ? (
          <LoadingRows rows={3} height={90} />
        ) : assessments.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="No unit assessments posted"
            description="Class tests, lab practicals, projects, and scores will appear here."
          />
        ) : (
          <SectionCard
            title="Assessment Scores"
            description="Published tests and your graded results."
          >
            <TableWrap>
              <thead>
                <tr>
                  <Th>Assessment</Th>
                  <Th>Type</Th>
                  <Th>Subject</Th>
                  <Th>Date</Th>
                  <Th>Score</Th>
                  <Th>Status</Th>
                  <Th>Remarks</Th>
                </tr>
              </thead>
              <tbody>
                {assessments.map(({ assessment, result }) => (
                  <tr key={assessment.id}>
                    <Td className="font-medium">{assessment.title}</Td>
                    <Td className="text-xs">{assessment.assessment_type}</Td>
                    <Td>{assessment.subject}</Td>
                    <Td className="mono text-xs">{assessment.date}</Td>
                    <Td className="mono font-semibold">
                      {result?.marks_obtained != null
                        ? `${result.marks_obtained} / ${assessment.max_marks}`
                        : `— / ${assessment.max_marks}`}
                    </Td>
                    <Td>
                      <StatusPill
                        status={
                          result?.submission_status === "graded"
                            ? "approved"
                            : result?.submission_status === "absent"
                              ? "absent"
                              : "pending"
                        }
                      >
                        {result?.submission_status ?? assessment.status}
                      </StatusPill>
                    </Td>
                    <Td className="text-xs text-[color:var(--ink-soft)]">
                      {result?.remarks || "—"}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </SectionCard>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold tracking-tight">Confidential Report Cards</h2>
        {cardsQ.isLoading || officialCardsQ.isLoading ? (
          <LoadingRows rows={3} height={120} />
        ) : officialCards.length === 0 && cards.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No report cards published yet"
            description="Official confidential PDF report cards appear here once approved and published by the school."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
            {officialCards.map((rc) => (
              <SectionCard
                key={rc.id}
                title={rc.exam_name}
                description={`${rc.report_no} · v${rc.version} · Published ${
                  rc.published_at ? new Date(rc.published_at).toLocaleDateString() : "Ready"
                }`}
                actions={
                  <StatusPill status="published">
                    {rc.result_snapshot.overall_grade ?? rc.result_snapshot.pass_fail_label}
                  </StatusPill>
                }
              >
                <div className="space-y-3">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="mono text-[10px] uppercase tracking-[0.16em] text-[color:var(--ink-soft)]">
                        Overall
                      </div>
                      <div className="text-3xl font-semibold tracking-tight">
                        {rc.result_snapshot.percentage != null
                          ? `${rc.result_snapshot.percentage}%`
                          : "—"}
                      </div>
                    </div>
                    <div className="text-right text-xs text-[color:var(--ink-soft)]">
                      {rc.used_approved_template ? "Official PDF" : "System Draft Preview"}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <GhostButton
                      type="button"
                      className="h-8 flex-1 px-2.5 text-xs"
                      onClick={() => setPreviewRc(rc)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview & Print
                    </GhostButton>
                    <GhostButton
                      type="button"
                      className="h-8 flex-1 px-2.5 text-xs"
                      onClick={() =>
                        void downloadConfidentialReportCard(rc.id, { userId: user?.id })
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </GhostButton>
                  </div>
                </div>
              </SectionCard>
            ))}

            {officialCards.length === 0 &&
              cards.map((c) => {
                const cardGrade = c.overall_grade ?? gradeFor(c.percentage).letter;
                return (
                  <SectionCard
                    key={c.id}
                    title={c.term}
                    description={
                      c.published_on
                        ? `Published ${new Date(c.published_on).toLocaleDateString(undefined, {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}`
                        : "Awaiting publication"
                    }
                    actions={
                      <StatusPill status={c.file_url ? "submitted" : "pending"}>
                        {cardGrade}
                      </StatusPill>
                    }
                  >
                    <div className="flex items-end justify-between gap-3">
                      <div>
                        <div className="mono text-[10px] uppercase tracking-[0.16em] text-[color:var(--ink-soft)]">
                          Overall
                        </div>
                        <div className="text-3xl font-semibold tracking-tight">
                          {c.percentage != null ? `${c.percentage}%` : "—"}
                        </div>
                      </div>
                      {c.file_url ? (
                        <a href={c.file_url} target="_blank" rel="noreferrer">
                          <GhostButton as="span">
                            <Download className="h-4 w-4" /> Download
                          </GhostButton>
                        </a>
                      ) : null}
                    </div>
                  </SectionCard>
                );
              })}
          </div>
        )}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-lg font-semibold tracking-tight">Progress notes (PUPA)</h2>
        {pupaQ.isLoading ? (
          <LoadingRows rows={2} height={110} />
        ) : pupa.length === 0 ? (
          <EmptyState
            title="No progress notes published"
            description="Your class teacher's observations appear here once finalised."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {pupa.map((p) => (
              <SectionCard key={p.id} title={p.term} description="Shared by your class teacher">
                <dl className="space-y-3">
                  {PUPA_FIELDS.filter(([key]) => p[key]).map(([key, label]) => (
                    <div key={key}>
                      <dt className="mono text-[10px] uppercase tracking-[0.14em] text-[color:var(--ink-soft)]">
                        {label}
                      </dt>
                      <dd className="mt-1 text-sm leading-relaxed">{p[key]}</dd>
                    </div>
                  ))}
                </dl>
              </SectionCard>
            ))}
          </div>
        )}
      </div>

      <PdfPreviewModal
        open={!!previewRc}
        title={previewRc?.filename ?? "Confidential Report Card"}
        subtitle={
          previewRc
            ? `${previewRc.exam_name} · ${previewRc.report_no} · v${previewRc.version}`
            : undefined
        }
        attachment={previewRc?.attachment ?? null}
        onDownload={
          previewRc
            ? () => void downloadConfidentialReportCard(previewRc.id, { userId: user?.id })
            : undefined
        }
        onClose={() => setPreviewRc(null)}
      />
    </Page>
  );
}
