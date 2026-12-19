import { useMemo, useState } from "react";
import {
  Award,
  BookOpen,
  Bus,
  CalendarCheck,
  FileText,
  GraduationCap,
  HeartHandshake,
  History,
  Lock,
  ShieldAlert,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { getStudent360Profile } from "@/lib/stage1-api";
import { StatusPill } from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

type TabId =
  "overview" | "academics" | "fees" | "services" | "development" | "wellbeing" | "documents";

export function Student360Drawer({
  studentId,
  onClose,
  onEditMaster,
  canEditMaster = false,
}: {
  studentId: string;
  onClose: () => void;
  onEditMaster?: () => void;
  canEditMaster?: boolean;
}) {
  const { user, roles, profile } = useAuth();
  const [tab, setTab] = useState<TabId>("overview");

  const data = useMemo(
    () =>
      getStudent360Profile(studentId, {
        userId: user?.id,
        actorName: profile?.full_name ?? "Staff",
        roles,
        branchId: profile?.campus_id,
      }),
    [studentId, user?.id, profile?.full_name, profile?.campus_id, roles],
  );

  const tabs: { id: TabId; label: string; icon: typeof Users }[] = [
    { id: "overview", label: "Identity & History", icon: Users },
    { id: "academics", label: "Attendance & Exams", icon: GraduationCap },
    { id: "fees", label: "Fees & Dues", icon: Wallet },
    { id: "services", label: "Transport & Library", icon: Bus },
    { id: "development", label: "Development", icon: Award },
    { id: "wellbeing", label: "Behaviour & Support", icon: ShieldAlert },
    { id: "documents", label: "Documents", icon: FileText },
  ];

  const statusTone = (st: string) =>
    st === "active" || st === "published" || st === "verified" || st === "resolved"
      ? "approved"
      : st === "withdrawn" || st === "high" || st === "major_infraction" || st === "suspension"
        ? "absent"
        : "pending";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] border border-line bg-paper shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line bg-paper-2/50 px-5 py-4">
          <div className="min-w-0">
            <div className="mono text-[11px] text-[color:var(--ink-soft)]">
              Student 360° · {data.student.admission_no} · {data.campusName}
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight">{data.student.full_name}</h2>
              <StatusPill status={statusTone(data.student.status ?? "active")}>
                {data.student.status ?? "active"}
              </StatusPill>
            </div>
            <div className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
              {data.classLabel} · Roll #{data.student.roll_no}
              {data.student.academic_year ? ` · AY ${data.student.academic_year}` : ""}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {canEditMaster && onEditMaster && (
              <button
                type="button"
                onClick={onEditMaster}
                className="rounded-[10px] border border-line bg-paper px-3 py-1.5 text-xs font-semibold hover:bg-paper-2"
              >
                Edit / Transfer
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Student 360"
              className="grid h-8 w-8 place-items-center rounded-[10px] border border-line bg-paper text-[color:var(--ink-soft)] hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 gap-2 border-b border-line bg-paper px-5 py-3 sm:grid-cols-4">
          <div className="rounded-[12px] border border-line bg-paper-2/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Attendance
            </div>
            <div className="mt-0.5 text-base font-semibold">
              {data.attendance.pct !== null ? `${data.attendance.pct}%` : "—"}
            </div>
          </div>
          <div className="rounded-[12px] border border-line bg-paper-2/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Assessment Avg
            </div>
            <div className="mt-0.5 text-base font-semibold">
              {data.academics.averagePct !== null ? `${data.academics.averagePct}%` : "—"}
            </div>
          </div>
          <div className="rounded-[12px] border border-line bg-paper-2/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Fee Balance
            </div>
            <div className="mt-0.5 text-base font-semibold">
              ₹{data.fees.outstandingBalance.toLocaleString("en-IN")}
            </div>
          </div>
          <div className="rounded-[12px] border border-line bg-paper-2/40 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-[color:var(--ink-soft)]">
              Library Loans
            </div>
            <div className="mt-0.5 text-base font-semibold">
              {data.library.activeLoans}
              {data.library.overdueLoans > 0 ? ` (${data.library.overdueLoans} overdue)` : ""}
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-line px-4 py-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold transition",
                  tab === t.id
                    ? "bg-[color:var(--signal)] text-white"
                    : "text-[color:var(--ink-soft)] hover:bg-paper-2 hover:text-foreground",
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 text-sm">
          {tab === "overview" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <div className="text-xs text-[color:var(--ink-soft)]">Date of Birth</div>
                  <div className="font-medium">{data.student.dob ?? "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-[color:var(--ink-soft)]">Gender</div>
                  <div className="font-medium">{data.student.gender ?? "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-[color:var(--ink-soft)]">Blood Group</div>
                  <div className="font-medium">{data.student.blood_group ?? "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-[color:var(--ink-soft)]">House</div>
                  <div className="font-medium">{data.student.house ?? "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-[color:var(--ink-soft)]">Admission Origin</div>
                  <div className="font-medium">
                    {data.admissionOrigin
                      ? `${data.admissionOrigin.applicationNo ?? "Enquiry"} (${data.admissionOrigin.stage ?? "—"})`
                      : "Direct / Legacy"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[color:var(--ink-soft)]">Address</div>
                  <div className="truncate font-medium">{data.student.address ?? "—"}</div>
                </div>
              </div>

              <div className="rounded-[14px] border border-line bg-paper-2/40 p-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  Linked Guardians ({data.guardians.length})
                </div>
                {data.guardians.length === 0 ? (
                  <div className="text-xs text-[color:var(--ink-soft)]">
                    Father: {data.student.father_name ?? "—"} ({data.student.father_phone ?? "—"}) ·
                    Mother: {data.student.mother_name ?? "—"} ({data.student.mother_phone ?? "—"})
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {data.guardians.map(({ guardian, link }) => (
                      <div
                        key={link.id}
                        className="rounded-[10px] border border-line bg-paper p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{guardian.full_name}</span>
                          <StatusPill status={link.status === "active" ? "approved" : "absent"}>
                            {link.status}
                          </StatusPill>
                        </div>
                        <div className="mt-0.5 text-[color:var(--ink-soft)]">
                          {link.relationship} · {guardian.phone} · {guardian.email}
                        </div>
                        <div className="mt-1 text-[10px] text-[color:var(--ink-soft)]">
                          {link.is_primary_guardian ? "Primary Guardian" : "Co-guardian"}
                          {link.is_fee_payer ? " · Fee payer" : ""}
                          {link.can_pickup ? " · Pickup OK" : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <History className="h-3.5 w-3.5" /> Lifecycle History (
                  {data.lifecycleHistory.length})
                </div>
                {data.lifecycleHistory.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-line p-4 text-xs text-[color:var(--ink-soft)]">
                    No promotion, transfer, or withdrawal events recorded yet.
                  </div>
                ) : (
                  <ul className="space-y-2">
                    {data.lifecycleHistory.map((ev) => (
                      <li
                        key={ev.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold capitalize">
                            {ev.event_type.replace(/_/g, " ")}
                          </span>{" "}
                          · {ev.from_class_label ?? "—"} → {ev.to_class_label ?? "—"}
                          {ev.reason ? (
                            <span className="text-[color:var(--ink-soft)]"> · {ev.reason}</span>
                          ) : null}
                        </div>
                        <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                          {ev.effective_date} · {ev.actor_name}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {tab === "academics" && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-[14px] border border-line p-4">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[color:var(--ink-soft)]">
                    <CalendarCheck className="h-4 w-4" /> Attendance Summary
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-[8px] bg-emerald-500/10 p-2">
                      <div className="text-lg font-bold text-emerald-700">
                        {data.attendance.present}
                      </div>
                      <div>Present</div>
                    </div>
                    <div className="rounded-[8px] bg-amber-500/10 p-2">
                      <div className="text-lg font-bold text-amber-700">{data.attendance.late}</div>
                      <div>Late</div>
                    </div>
                    <div className="rounded-[8px] bg-red-500/10 p-2">
                      <div className="text-lg font-bold text-red-700">{data.attendance.absent}</div>
                      <div>Absent</div>
                    </div>
                  </div>
                </div>
                <div className="rounded-[14px] border border-line p-4">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[color:var(--ink-soft)]">
                    <GraduationCap className="h-4 w-4" /> Assessment & Examination Snapshot
                  </div>
                  <dl className="space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <dt className="text-[color:var(--ink-soft)]">Graded Assessments</dt>
                      <dd className="font-semibold">{data.academics.assessmentCount}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[color:var(--ink-soft)]">Exam Marks Entries</dt>
                      <dd className="font-semibold">{data.academics.examMarksCount}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[color:var(--ink-soft)]">Published Report Cards</dt>
                      <dd className="font-semibold">{data.academics.reportCardsPublished}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          )}

          {tab === "fees" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[14px] border border-line p-4">
                <div className="text-xs text-[color:var(--ink-soft)]">Total Billed Obligations</div>
                <div className="mt-1 text-xl font-bold">
                  ₹{data.fees.totalBilled.toLocaleString("en-IN")}
                </div>
              </div>
              <div className="rounded-[14px] border border-line p-4">
                <div className="text-xs text-[color:var(--ink-soft)]">Total Collected</div>
                <div className="mt-1 text-xl font-bold text-emerald-700">
                  ₹{data.fees.totalPaid.toLocaleString("en-IN")}
                </div>
                <div className="mt-0.5 text-[11px] text-[color:var(--ink-soft)]">
                  {data.fees.receiptCount} active receipt(s)
                </div>
              </div>
              <div className="rounded-[14px] border border-line p-4">
                <div className="text-xs text-[color:var(--ink-soft)]">Outstanding Balance</div>
                <div className="mt-1 text-xl font-bold text-amber-700">
                  ₹{data.fees.outstandingBalance.toLocaleString("en-IN")}
                </div>
              </div>
            </div>
          )}

          {tab === "services" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-[14px] border border-line p-4">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[color:var(--ink-soft)]">
                  <Bus className="h-4 w-4" /> Transport Allocation
                </div>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[color:var(--ink-soft)]">Route</dt>
                    <dd className="font-semibold">{data.transport.routeName ?? "None"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[color:var(--ink-soft)]">Stop</dt>
                    <dd className="font-semibold">{data.transport.stopName ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[color:var(--ink-soft)]">Mode / Status</dt>
                    <dd className="font-semibold">
                      {data.transport.mode ?? "—"} · {data.transport.status ?? "inactive"}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="rounded-[14px] border border-line p-4">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[color:var(--ink-soft)]">
                  <BookOpen className="h-4 w-4" /> Library Account
                </div>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-[color:var(--ink-soft)]">Member ID</dt>
                    <dd className="mono font-semibold">
                      {data.library.membershipId ?? "Not enrolled"}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[color:var(--ink-soft)]">Active Loans</dt>
                    <dd className="font-semibold">{data.library.activeLoans}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[color:var(--ink-soft)]">Unpaid Fines</dt>
                    <dd className="font-semibold">
                      ₹{data.library.outstandingFinesInr.toLocaleString("en-IN")}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}

          {tab === "development" && (
            <div className="space-y-2.5">
              {data.developmentRecords.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-line p-6 text-center text-xs text-[color:var(--ink-soft)]">
                  No achievements, awards, clubs, or competition entries recorded yet.
                </div>
              ) : (
                data.developmentRecords.map((rec) => (
                  <div key={rec.id} className="rounded-[12px] border border-line p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold">{rec.title}</div>
                      <StatusPill status="published">
                        {rec.category} · {rec.level.replace(/_/g, " ")}
                      </StatusPill>
                    </div>
                    {rec.description && (
                      <div className="mt-1 text-[color:var(--ink-soft)]">{rec.description}</div>
                    )}
                    <div className="mt-1.5 text-[11px] text-[color:var(--ink-soft)]">
                      {rec.event_date}
                      {rec.position_or_grade ? ` · ${rec.position_or_grade}` : ""}
                      {rec.certificate_no ? ` · Cert #${rec.certificate_no}` : ""}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "wellbeing" && (
            <div className="space-y-4">
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <ShieldAlert className="h-3.5 w-3.5" /> Behaviour & Discipline
                </div>
                {data.behaviorRecords === null ? (
                  <div className="flex items-center gap-2 rounded-[12px] border border-line bg-paper-2 p-4 text-xs text-[color:var(--ink-soft)]">
                    <Lock className="h-4 w-4" /> Your role does not have permission to view
                    behaviour records.
                  </div>
                ) : data.behaviorRecords.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-line p-4 text-xs text-[color:var(--ink-soft)]">
                    No commendations or disciplinary records on file.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {data.behaviorRecords.map((b) => (
                      <div key={b.id} className="rounded-[12px] border border-line p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold capitalize">
                            {b.incident_type.replace(/_/g, " ")} · {b.category}
                          </span>
                          <StatusPill status={statusTone(b.status)}>{b.status}</StatusPill>
                        </div>
                        <div className="mt-1 text-[color:var(--ink-soft)]">{b.description}</div>
                        <div className="mt-1 text-[11px] text-[color:var(--ink-soft)]">
                          {b.incident_date} · Severity: {b.severity}
                          {b.action_taken ? ` · Action: ${b.action_taken}` : ""}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-soft)]">
                  <HeartHandshake className="h-3.5 w-3.5" /> Counselling Appointments
                </div>
                {data.counsellingAppointments === null ? (
                  <div className="flex items-center gap-2 rounded-[12px] border border-line bg-paper-2 p-4 text-xs text-[color:var(--ink-soft)]">
                    <Lock className="h-4 w-4" /> Restricted record.
                  </div>
                ) : data.counsellingAppointments.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-line p-4 text-xs text-[color:var(--ink-soft)]">
                    No counselling appointments scheduled.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {data.counsellingAppointments.map((c) => (
                      <div key={c.id} className="rounded-[12px] border border-line p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">
                            {c.topic_category} · {c.counsellor_name}
                          </span>
                          <StatusPill status={c.status === "completed" ? "approved" : "pending"}>
                            {c.status}
                          </StatusPill>
                        </div>
                        <div className="mt-1 text-[color:var(--ink-soft)]">
                          {c.scheduled_date} at {c.scheduled_time}
                        </div>
                        {c.shared_summary && <div className="mt-1">{c.shared_summary}</div>}
                        {c.confidential_notes ? (
                          <div className="mt-1 rounded-[8px] border border-amber-500/30 bg-amber-500/10 p-2 text-[11px]">
                            <strong>Confidential Notes:</strong> {c.confidential_notes}
                          </div>
                        ) : (
                          <div className="mt-1 flex items-center gap-1 text-[10px] text-[color:var(--ink-soft)]">
                            <Lock className="h-3 w-3" /> Confidential notes restricted to authorized
                            counsellors.
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "documents" && (
            <div className="space-y-2">
              {data.documents.length === 0 ? (
                <div className="rounded-[12px] border border-dashed border-line p-6 text-center text-xs text-[color:var(--ink-soft)]">
                  No linked admission documents or published report cards yet.
                </div>
              ) : (
                data.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold">{doc.title}</div>
                      <div className="text-[11px] text-[color:var(--ink-soft)]">
                        {doc.source} · {doc.date}
                      </div>
                    </div>
                    <StatusPill status={statusTone(doc.status)}>{doc.status}</StatusPill>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
