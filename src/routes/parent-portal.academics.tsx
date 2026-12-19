import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Download, Eye, FileText, GraduationCap, ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { AttachmentPreviewModal } from "@/components/portal/homework-attachments";
import { PdfPreviewModal } from "@/components/portal/examinations/PdfPreviewModal";
import {
  AttachmentList,
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  SectionCard,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  Th,
} from "@/components/portal/ui-kit";
import { getParentChildAcademicsSnapshot, parentQk } from "@/lib/parent-api";
import { downloadConfidentialReportCard } from "@/lib/report-card-api";
import type { ReportCardRecord, StoredAttachmentMeta } from "@/lib/storage/types";
import { useParentPortal } from "@/routes/parent-portal";

export const Route = createFileRoute("/parent-portal/academics")({
  component: ParentAcademicsPage,
});

function ParentAcademicsPage() {
  const { user, roles } = useAuth();
  const { activeChild } = useParentPortal();
  const [previewRc, setPreviewRc] = useState<ReportCardRecord | null>(null);
  const [previewAttachment, setPreviewAttachment] = useState<StoredAttachmentMeta | null>(null);

  const acadQ = useQuery({
    queryKey: parentQk.academics(user?.id, activeChild?.student.id),
    enabled: Boolean(user?.id && activeChild?.student.id),
    queryFn: () =>
      getParentChildAcademicsSnapshot(activeChild!.student.id, { userId: user?.id, roles }),
  });

  const data = acadQ.data;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Academics, Homework & Examinations"
        title={
          activeChild
            ? `Academics · ${activeChild.student.full_name}`
            : "Homework, Exams & Report Cards"
        }
        description="Published homework with attachments, approved examination timetables & marks, CCE assessment summary, and confidential published PDF report cards."
      />

      {!activeChild ? (
        <EmptyState
          icon={GraduationCap}
          title="No active child selected"
          description="Select a child above to inspect homework, exam schedules, and report cards."
        />
      ) : acadQ.isLoading ? (
        <LoadingRows rows={4} height={80} />
      ) : acadQ.isError ? (
        <ErrorState
          message={acadQ.error instanceof Error ? acadQ.error.message : undefined}
          onRetry={() => void acadQ.refetch()}
        />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
            <StatCard
              label="Published Homework"
              value={data.permissions.view_homework ? data.homework.length : "Restricted"}
              icon={BookOpen}
            />
            <StatCard
              label="Upcoming Exams"
              value={
                data.permissions.view_academics ? data.examView.upcomingExams.length : "Restricted"
              }
              icon={GraduationCap}
            />
            <StatCard
              label="Published Exam Results"
              value={
                data.permissions.view_academics
                  ? data.examView.publishedResults.length
                  : "Restricted"
              }
            />
            <StatCard
              label="Confidential Report Cards"
              value={data.permissions.view_report_cards ? data.reportCards.length : "Restricted"}
              icon={FileText}
            />
          </div>

          {/* 1. Confidential PDF Report Cards */}
          <SectionCard
            title="Confidential Report Cards"
            description="Only officially approved & parent-portal-published PDF report cards appear here."
          >
            {!data.permissions.view_report_cards ? (
              <EmptyState
                icon={ShieldAlert}
                title="Report card access disabled"
                description="Your current guardian link permissions restrict confidential report card access for this child."
              />
            ) : data.reportCards.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No report cards published yet"
                description="Published confidential PDF report cards will appear here after principal sign-off."
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
                {data.reportCards.map((rc) => (
                  <div
                    key={rc.id}
                    className="space-y-3 rounded-[14px] border border-line bg-paper-2/50 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">{rc.exam_name}</div>
                        <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                          {rc.report_no} · v{rc.version}
                        </div>
                      </div>
                      <StatusPill status="published">
                        {rc.result_snapshot.overall_grade ?? rc.result_snapshot.pass_fail_label}
                      </StatusPill>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-[color:var(--ink-soft)]">Overall Score</span>
                      <span className="mono text-xl font-semibold tabular-nums">
                        {rc.result_snapshot.percentage != null
                          ? `${rc.result_snapshot.percentage}%`
                          : "—"}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <GhostButton
                        type="button"
                        onClick={() => setPreviewRc(rc)}
                        className="h-9 flex-1 px-2.5 text-xs"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </GhostButton>
                      <GhostButton
                        type="button"
                        onClick={() =>
                          void downloadConfidentialReportCard(rc.id, { userId: user?.id })
                        }
                        className="h-9 flex-1 px-2.5 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </GhostButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {/* 2. Examination Schedules & Published Results */}
          <SectionCard
            title="Examinations & Published Marks"
            description="Official timetables and subject marks published for this student."
          >
            {!data.permissions.view_academics ? (
              <EmptyState
                icon={ShieldAlert}
                title="Examination view restricted"
                description="Academics & examinations permission is currently disabled for this guardian link."
              />
            ) : data.examView.upcomingExams.length === 0 &&
              data.examView.publishedResults.length === 0 &&
              data.cceScholastic.length === 0 ? (
              <EmptyState
                icon={GraduationCap}
                title="No examination records published yet"
                description="Published exam schedules and approved marks appear here automatically."
              />
            ) : (
              <div className="space-y-6">
                {data.examView.upcomingExams.map(({ exam, schedules }) => (
                  <div key={exam.id} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">{exam.name}</div>
                        <div className="text-xs text-[color:var(--ink-soft)]">
                          {exam.exam_type_name} · {exam.start_date} to {exam.end_date}
                        </div>
                      </div>
                      <StatusPill status="published">Published Timetable</StatusPill>
                    </div>
                    {schedules.length > 0 && (
                      <TableWrap>
                        <thead>
                          <tr>
                            <Th>Date</Th>
                            <Th>Time</Th>
                            <Th>Subject</Th>
                            <Th>Max Marks</Th>
                            <Th>Room</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {schedules.map((s) => (
                            <tr key={s.id}>
                              <Td className="mono text-xs">{s.exam_date}</Td>
                              <Td className="mono text-xs">
                                {s.start_time}–{s.end_time}
                              </Td>
                              <Td className="font-medium">{s.subject}</Td>
                              <Td className="mono text-xs">{s.max_marks}</Td>
                              <Td className="text-xs">{s.room_venue}</Td>
                            </tr>
                          ))}
                        </tbody>
                      </TableWrap>
                    )}
                  </div>
                ))}

                {data.examView.publishedResults.map(({ exam, evaluation }) => (
                  <div key={exam.id} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">{exam.name} · Official Result</div>
                        <div className="text-xs text-[color:var(--ink-soft)]">
                          Overall:{" "}
                          {evaluation.snapshot.percentage != null
                            ? `${evaluation.snapshot.percentage}%`
                            : "—"}{" "}
                          · Grade {evaluation.snapshot.overall_grade ?? "—"} ·{" "}
                          {evaluation.snapshot.pass_fail_label}
                        </div>
                      </div>
                      <StatusPill
                        status={
                          evaluation.snapshot.overall_passed === false ? "declined" : "published"
                        }
                      >
                        {evaluation.snapshot.pass_fail_label}
                      </StatusPill>
                    </div>
                    <TableWrap>
                      <thead>
                        <tr>
                          <Th>Subject</Th>
                          <Th>Marks</Th>
                          <Th>%</Th>
                          <Th>Grade</Th>
                          <Th>Remarks</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {evaluation.snapshot.subjects.map((sub) => (
                          <tr key={sub.subject}>
                            <Td className="font-medium">{sub.subject}</Td>
                            <Td className="mono text-xs font-semibold">
                              {sub.marks_obtained != null
                                ? `${sub.marks_obtained} / ${sub.max_marks}`
                                : sub.status}
                            </Td>
                            <Td className="mono text-xs">
                              {sub.percentage != null ? `${sub.percentage}%` : "—"}
                            </Td>
                            <Td className="font-semibold">{sub.grade ?? "—"}</Td>
                            <Td className="text-xs text-[color:var(--ink-soft)]">
                              {sub.teacher_remarks || "—"}
                            </Td>
                          </tr>
                        ))}
                      </tbody>
                    </TableWrap>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>

          {/* 3. Homework & Study Materials */}
          <SectionCard
            title="Homework & Attachments"
            description="Class homework assigned to your child's section along with completion status."
          >
            {!data.permissions.view_homework ? (
              <EmptyState
                icon={ShieldAlert}
                title="Homework access restricted"
                description="Homework visibility is currently disabled for this guardian relationship."
              />
            ) : data.homework.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title="No homework published yet"
                description="Published homework items and teacher study attachments appear here."
              />
            ) : (
              <div className="space-y-3">
                {data.homework.map(({ item, completionStatus }) => (
                  <div
                    key={item.id}
                    className="space-y-2 rounded-[14px] border border-line bg-paper-2/50 p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-foreground">{item.title}</div>
                        <div className="mt-0.5 text-[color:var(--ink-soft)]">
                          {item.subject} · Due {item.due_date ?? "Scheduled"}
                          {item.chapter ? ` · ${item.chapter}` : ""}
                        </div>
                      </div>
                      <StatusPill
                        status={completionStatus === "completed" ? "approved" : "pending"}
                      >
                        {completionStatus}
                      </StatusPill>
                    </div>
                    {item.description && (
                      <p className="text-[color:var(--ink-soft)]">{item.description}</p>
                    )}
                    {Array.isArray(item.attachments) && item.attachments.length > 0 && (
                      <AttachmentList items={item.attachments} />
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </>
      ) : null}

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
      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
