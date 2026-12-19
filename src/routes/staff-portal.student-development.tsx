import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { Award, Download, HeartHandshake, Lock, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import { guardStaffRoute } from "@/lib/route-guards";
import {
  deleteStudentDevelopmentRecord,
  listCounsellingAppointments,
  listStudentBehaviorRecords,
  listStudentDevelopmentRecords,
  saveCounsellingAppointment,
  saveStudentBehaviorRecord,
  saveStudentDevelopmentRecord,
} from "@/lib/stage1-api";
import { exportRowsToCsv } from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type {
  AchievementLevel,
  StudentBehaviorSeverity,
  StudentBehaviorType,
  StudentDevelopmentCategory,
} from "@/lib/storage/types";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/staff-portal/student-development")({
  beforeLoad: guardStaffRoute([
    "manage_student_development",
    "view_student_behavior",
    "manage_student_behavior",
    "manage_counselling",
  ]),
  head: () => ({
    meta: [{ title: "Student Development & Wellbeing — Chrysalis Staff Portal" }],
  }),
  component: StudentDevelopmentPage,
});

function StudentDevelopmentPage() {
  const { user, roles, profile } = useAuth();
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<"achievements" | "behavior" | "counselling">("achievements");

  const actor = useMemo(
    () => ({
      userId: user?.id,
      actorName: profile?.full_name ?? "Staff",
      roles,
      branchId: profile?.campus_id,
    }),
    [user?.id, profile?.full_name, profile?.campus_id, roles],
  );

  const canManageDev = hasRolePermission(roles, "manage_student_development");
  const canViewBehavior = hasRolePermission(roles, "view_student_behavior");
  const canManageBehavior = hasRolePermission(roles, "manage_student_behavior");
  const canManageCounselling = hasRolePermission(roles, "manage_counselling");

  const db = erpRepo.getDatabase();
  const students = db.tables.students;
  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const devRows = useMemo(() => {
    void tick;
    return listStudentDevelopmentRecords({ campusId: profile?.campus_id ?? null });
  }, [tick, profile?.campus_id]);

  const behRows = useMemo(() => {
    void tick;
    if (!canViewBehavior) return [];
    return listStudentBehaviorRecords({ campusId: profile?.campus_id ?? null }, actor);
  }, [tick, canViewBehavior, profile?.campus_id, actor]);

  const counRows = useMemo(() => {
    void tick;
    return listCounsellingAppointments({ campusId: profile?.campus_id ?? null }, actor);
  }, [tick, profile?.campus_id, actor]);

  // Forms
  const [devStudentId, setDevStudentId] = useState(students[0]?.id ?? "");
  const [devCategory, setDevCategory] = useState<StudentDevelopmentCategory>("achievement");
  const [devTitle, setDevTitle] = useState("");
  const [devLevel, setDevLevel] = useState<AchievementLevel>("school");
  const [devPosition, setDevPosition] = useState("");
  const [devDate, setDevDate] = useState(new Date().toISOString().slice(0, 10));

  const [behStudentId, setBehStudentId] = useState(students[0]?.id ?? "");
  const [behType, setBehType] = useState<StudentBehaviorType>("commendation");
  const [behSeverity, setBehSeverity] = useState<StudentBehaviorSeverity>("low");
  const [behCategory, setBehCategory] = useState("Conduct");
  const [behDesc, setBehDesc] = useState("");
  const [behAction, setBehAction] = useState("");

  const [counStudentId, setCounStudentId] = useState(students[0]?.id ?? "");
  const [counDate, setCounDate] = useState(new Date().toISOString().slice(0, 10));
  const [counTime, setCounTime] = useState("10:30");
  const [counTopic, setCounTopic] = useState("Academic Guidance");
  const [counCounsellor, setCounCounsellor] = useState(profile?.full_name ?? "School Counsellor");
  const [counNotes, setCounNotes] = useState("");

  const handleSaveDev = () => {
    try {
      saveStudentDevelopmentRecord(
        {
          student_id: devStudentId,
          academic_year: db.organisation?.academic_year ?? "2026-27",
          category: devCategory,
          title: devTitle,
          event_date: devDate,
          level: devLevel,
          position_or_grade: devPosition || null,
          visible_to_parent: true,
        },
        actor,
      );
      setDevTitle("");
      setDevPosition("");
      setTick((t) => t + 1);
      toast.success("Development record saved");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to save record");
    }
  };

  const handleSaveBehavior = () => {
    try {
      saveStudentBehaviorRecord(
        {
          student_id: behStudentId,
          academic_year: db.organisation?.academic_year ?? "2026-27",
          incident_date: new Date().toISOString().slice(0, 10),
          incident_type: behType,
          category: behCategory,
          description: behDesc,
          action_taken: behAction || null,
          severity: behSeverity,
          status: behType === "commendation" ? "resolved" : "open",
          parent_notified: false,
          share_with_parent: behType === "commendation",
        },
        actor,
      );
      setBehDesc("");
      setBehAction("");
      setTick((t) => t + 1);
      toast.success("Behaviour record saved");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to save behaviour record");
    }
  };

  const handleSaveCounselling = () => {
    try {
      saveCounsellingAppointment(
        {
          student_id: counStudentId,
          academic_year: db.organisation?.academic_year ?? "2026-27",
          scheduled_date: counDate,
          scheduled_time: counTime,
          counsellor_name: counCounsellor,
          topic_category: counTopic,
          status: "scheduled",
          confidential_notes: counNotes || null,
        },
        actor,
      );
      setCounNotes("");
      setTick((t) => t + 1);
      toast.success("Counselling appointment scheduled");
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : "Failed to schedule appointment");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Student Services"
        title="Student Development, Behaviour & Counselling"
        description="Track achievements, awards, competitions, and clubs alongside role-restricted behaviour and confidential counselling records."
        actions={
          <GhostButton
            type="button"
            onClick={() =>
              exportRowsToCsv(
                "student_development_records.csv",
                ["Date", "Student", "Category", "Title", "Level", "Position"],
                devRows.map((r) => [
                  r.event_date,
                  studentMap.get(r.student_id)?.full_name ?? r.student_id,
                  r.category,
                  r.title,
                  r.level,
                  r.position_or_grade ?? "",
                ]),
              )
            }
          >
            <Download className="h-4 w-4" /> Export CSV
          </GhostButton>
        }
      />

      <div className="flex gap-1 overflow-x-auto rounded-[12px] border border-line bg-paper-2/60 p-1 text-xs">
        <button
          type="button"
          onClick={() => setTab("achievements")}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-[9px] px-3 py-1.5 font-semibold",
            tab === "achievements" ? "bg-paper shadow-xs" : "text-[color:var(--ink-soft)]",
          )}
        >
          <Award className="h-3.5 w-3.5" /> Achievements & Clubs ({devRows.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("behavior")}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-[9px] px-3 py-1.5 font-semibold",
            tab === "behavior" ? "bg-paper shadow-xs" : "text-[color:var(--ink-soft)]",
          )}
        >
          <ShieldAlert className="h-3.5 w-3.5" /> Behaviour & Discipline ({behRows.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("counselling")}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-[9px] px-3 py-1.5 font-semibold",
            tab === "counselling" ? "bg-paper shadow-xs" : "text-[color:var(--ink-soft)]",
          )}
        >
          <HeartHandshake className="h-3.5 w-3.5" /> Counselling ({counRows.length})
        </button>
      </div>

      {tab === "achievements" && (
        <div className="space-y-6">
          {canManageDev && (
            <SectionCard title="Record Achievement / Activity">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Student">
                  <Select value={devStudentId} onChange={(e) => setDevStudentId(e.target.value)}>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.admission_no})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Category">
                  <Select
                    value={devCategory}
                    onChange={(e) => setDevCategory(e.target.value as StudentDevelopmentCategory)}
                  >
                    <option value="achievement">Achievement</option>
                    <option value="award">Award</option>
                    <option value="club">Club & Society</option>
                    <option value="sports">Sports</option>
                    <option value="competition">Competition</option>
                    <option value="certificate">Certificate</option>
                  </Select>
                </Field>
                <Field label="Level">
                  <Select
                    value={devLevel}
                    onChange={(e) => setDevLevel(e.target.value as AchievementLevel)}
                  >
                    <option value="school">School</option>
                    <option value="inter_school">Inter-School</option>
                    <option value="district">District</option>
                    <option value="state">State</option>
                    <option value="national">National</option>
                    <option value="international">International</option>
                  </Select>
                </Field>
                <Field label="Title">
                  <TextInput value={devTitle} onChange={(e) => setDevTitle(e.target.value)} />
                </Field>
                <Field label="Position / Grade">
                  <TextInput
                    placeholder="1st Place / Gold Medal"
                    value={devPosition}
                    onChange={(e) => setDevPosition(e.target.value)}
                  />
                </Field>
                <Field label="Event Date">
                  <TextInput
                    type="date"
                    value={devDate}
                    onChange={(e) => setDevDate(e.target.value)}
                  />
                </Field>
              </div>
              <div className="mt-4">
                <PrimaryButton type="button" onClick={handleSaveDev}>
                  <Plus className="h-4 w-4" /> Save Record
                </PrimaryButton>
              </div>
            </SectionCard>
          )}
          <SectionCard title="Student Development Register">
            <div className="overflow-x-auto rounded-[14px] border border-line">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Date</Th>
                    <Th>Student</Th>
                    <Th>Title</Th>
                    <Th>Category</Th>
                    <Th>Level</Th>
                    <Th className="text-right">Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {devRows.map((r) => (
                    <tr key={r.id}>
                      <Td className="mono text-xs">{r.event_date}</Td>
                      <Td className="font-semibold">
                        {studentMap.get(r.student_id)?.full_name ?? r.student_id}
                      </Td>
                      <Td>
                        {r.title}
                        {r.position_or_grade ? (
                          <div className="text-[11px] text-[color:var(--ink-soft)]">
                            {r.position_or_grade}
                          </div>
                        ) : null}
                      </Td>
                      <Td>
                        <StatusPill status="published">{r.category}</StatusPill>
                      </Td>
                      <Td className="text-xs capitalize">{r.level.replace(/_/g, " ")}</Td>
                      <Td className="text-right">
                        {canManageDev && (
                          <button
                            type="button"
                            onClick={() => {
                              deleteStudentDevelopmentRecord(r.id, actor);
                              setTick((t) => t + 1);
                              toast.success("Record deleted");
                            }}
                            className="rounded-[8px] border border-line p-1.5 text-[color:var(--ink-soft)] hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === "behavior" && (
        <div className="space-y-6">
          {!canViewBehavior ? (
            <SectionCard title="Restricted">
              <div className="flex items-center gap-2 text-xs text-[color:var(--ink-soft)]">
                <Lock className="h-4 w-4" /> Your role does not have permission to view behaviour
                records.
              </div>
            </SectionCard>
          ) : (
            <>
              {canManageBehavior && (
                <SectionCard title="Log Behaviour or Commendation">
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field label="Student">
                      <Select
                        value={behStudentId}
                        onChange={(e) => setBehStudentId(e.target.value)}
                      >
                        {students.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.full_name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Type">
                      <Select
                        value={behType}
                        onChange={(e) => setBehType(e.target.value as StudentBehaviorType)}
                      >
                        <option value="commendation">Commendation</option>
                        <option value="warning">Warning</option>
                        <option value="minor_infraction">Minor Infraction</option>
                        <option value="major_infraction">Major Infraction</option>
                        <option value="suspension">Suspension</option>
                      </Select>
                    </Field>
                    <Field label="Severity">
                      <Select
                        value={behSeverity}
                        onChange={(e) => setBehSeverity(e.target.value as StudentBehaviorSeverity)}
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </Select>
                    </Field>
                    <Field label="Category">
                      <TextInput
                        value={behCategory}
                        onChange={(e) => setBehCategory(e.target.value)}
                      />
                    </Field>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field label="Description">
                      <TextArea value={behDesc} onChange={(e) => setBehDesc(e.target.value)} />
                    </Field>
                    <Field label="Action Taken">
                      <TextArea value={behAction} onChange={(e) => setBehAction(e.target.value)} />
                    </Field>
                  </div>
                  <div className="mt-4">
                    <PrimaryButton type="button" onClick={handleSaveBehavior}>
                      Save Behaviour Entry
                    </PrimaryButton>
                  </div>
                </SectionCard>
              )}
              <SectionCard title="Behaviour Log">
                <div className="space-y-2">
                  {behRows.map((b) => (
                    <div key={b.id} className="rounded-[12px] border border-line p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          {studentMap.get(b.student_id)?.full_name ?? b.student_id} —{" "}
                          {b.incident_type.replace(/_/g, " ")}
                        </span>
                        <StatusPill status={b.status === "resolved" ? "approved" : "pending"}>
                          {b.status}
                        </StatusPill>
                      </div>
                      <div className="mt-1 text-[color:var(--ink-soft)]">{b.description}</div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            </>
          )}
        </div>
      )}

      {tab === "counselling" && (
        <div className="space-y-6">
          {canManageCounselling && (
            <SectionCard
              title="Schedule Counselling Appointment"
              description="Confidential notes are hidden from all roles without the manage_counselling permission."
            >
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Student">
                  <Select value={counStudentId} onChange={(e) => setCounStudentId(e.target.value)}>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date">
                  <TextInput
                    type="date"
                    value={counDate}
                    onChange={(e) => setCounDate(e.target.value)}
                  />
                </Field>
                <Field label="Time">
                  <TextInput
                    type="time"
                    value={counTime}
                    onChange={(e) => setCounTime(e.target.value)}
                  />
                </Field>
                <Field label="Counsellor">
                  <TextInput
                    value={counCounsellor}
                    onChange={(e) => setCounCounsellor(e.target.value)}
                  />
                </Field>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Topic Category">
                  <TextInput value={counTopic} onChange={(e) => setCounTopic(e.target.value)} />
                </Field>
                <Field label="Confidential Notes (Restricted)">
                  <TextArea value={counNotes} onChange={(e) => setCounNotes(e.target.value)} />
                </Field>
              </div>
              <div className="mt-4">
                <PrimaryButton type="button" onClick={handleSaveCounselling}>
                  Schedule Appointment
                </PrimaryButton>
              </div>
            </SectionCard>
          )}
          <SectionCard title="Counselling Appointments">
            {counRows.length === 0 ? (
              <div className="text-xs text-[color:var(--ink-soft)]">
                No counselling appointments scheduled.
              </div>
            ) : (
              <div className="space-y-2">
                {counRows.map((c) => (
                  <div key={c.id} className="rounded-[12px] border border-line p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {studentMap.get(c.student_id)?.full_name ?? c.student_id} ·{" "}
                        {c.topic_category}
                      </span>
                      <StatusPill status={c.status === "completed" ? "approved" : "pending"}>
                        {c.status}
                      </StatusPill>
                    </div>
                    <div className="mt-1 text-[color:var(--ink-soft)]">
                      {c.scheduled_date} {c.scheduled_time} · {c.counsellor_name}
                    </div>
                    {c.confidential_notes ? (
                      <div className="mt-1.5 rounded-[8px] border border-amber-500/30 bg-amber-500/10 p-2 text-[11px]">
                        {c.confidential_notes}
                      </div>
                    ) : (
                      <div className="mt-1 flex items-center gap-1 text-[10px] text-[color:var(--ink-soft)]">
                        <Lock className="h-3 w-3" /> Confidential notes restricted.
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
