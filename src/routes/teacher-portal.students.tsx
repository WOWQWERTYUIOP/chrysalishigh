import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Pencil, Search, Users, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { hasRolePermission } from "@/lib/permissions";
import {
  getStudentsInClasses,
  listAllBranchClasses,
  listScopedClassesWithStats,
  updateStudentMasterRecord,
} from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
import type { StudentRow } from "@/lib/storage/types";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import {
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatusPill,
  Td,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";

export const Route = createFileRoute("/teacher-portal/students")({
  validateSearch: (search: Record<string, unknown>): { classId?: string; studentId?: string } => ({
    classId: typeof search.classId === "string" ? search.classId : undefined,
    studentId: typeof search.studentId === "string" ? search.studentId : undefined,
  }),
  component: TeacherStudents,
});

function TeacherStudents() {
  const { classId, studentId } = Route.useSearch();
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();
  const [classFilter, setClassFilter] = useState(classId ?? "");
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [refreshTick, setRefreshTick] = useState(0);
  const [selected, setSelected] = useState<StudentRow | null>(null);
  const [editing, setEditing] = useState(false);

  const [editFullName, setEditFullName] = useState("");
  const [editClassId, setEditClassId] = useState("");
  const [editRollNo, setEditRollNo] = useState("");
  const [editStatus, setEditStatus] = useState<NonNullable<StudentRow["status"]>>("active");
  const [editHouse, setEditHouse] = useState("");

  useEffect(() => {
    if (classId !== undefined) setClassFilter(classId);
  }, [classId]);

  const canManageStudentsMaster = hasRolePermission(roles, "manage_students_master");
  const scopedClasses = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
    [user?.id, roles, profile?.campus_id, refreshTick],
  );
  const branchClasses = useMemo(
    () => listAllBranchClasses({ userId: user?.id, branchId: profile?.campus_id }),
    [user?.id, profile?.campus_id, refreshTick],
  );

  const classMap = useMemo(() => new Map(scopedClasses.map((c) => [c.id, c])), [scopedClasses]);

  const allScopedStudents = useMemo(
    () => getStudentsInClasses(scopedClasses.map((c) => c.id)),
    [scopedClasses, refreshTick],
  );

  useEffect(() => {
    if (!studentId) return;
    const match = allScopedStudents.find((s) => s.id === studentId);
    if (match) setSelected(match);
  }, [studentId, allScopedStudents]);

  const students = useMemo(() => {
    const classIds = classFilter ? [classFilter] : scopedClasses.map((c) => c.id);
    const q = search.trim().toLowerCase();
    return getStudentsInClasses(classIds)
      .filter((s) => {
        const effStatus = s.status ?? "active";
        if (statusFilter !== "all" && effStatus !== statusFilter) return false;
        if (!q) return true;
        return (
          s.full_name.toLowerCase().includes(q) ||
          s.admission_no.toLowerCase().includes(q) ||
          String(s.roll_no).includes(q)
        );
      })
      .sort((a, b) => a.roll_no - b.roll_no);
  }, [classFilter, scopedClasses, search, statusFilter, refreshTick]);

  useEffect(() => {
    setPage(1);
  }, [classFilter, statusFilter, search, pageSize]);

  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedStudents = students.slice((safePage - 1) * pageSize, safePage * pageSize);

  const db = erpRepo.getDatabase();

  const attendancePctFor = (student: StudentRow) => {
    const recs = db.tables.attendance_records.filter(
      (r) => r.student_id === student.id || (student.user_id && r.student_id === student.user_id),
    );
    if (!recs.length) return "—";
    const present = recs.filter((r) => r.status === "present" || r.status === "late").length;
    return `${Math.round((present / recs.length) * 100)}%`;
  };

  const statusTone = (status: string) =>
    status === "active"
      ? "published"
      : status === "withdrawn"
        ? "absent"
        : status === "alumni"
          ? "approved"
          : "pending";

  const openEdit = (s: StudentRow) => {
    setEditFullName(s.full_name);
    setEditClassId(s.class_id);
    setEditRollNo(String(s.roll_no));
    setEditStatus(s.status ?? "active");
    setEditHouse(s.house ?? "");
    setEditing(true);
  };

  const handleSaveMaster = () => {
    if (!selected) return;
    const parsedRoll = Number(editRollNo);
    if (!editFullName.trim() || !Number.isFinite(parsedRoll) || parsedRoll <= 0) {
      toast.error("Provide a valid name and positive roll number");
      return;
    }
    try {
      const updated = updateStudentMasterRecord(
        selected.id,
        {
          full_name: editFullName.trim(),
          class_id: editClassId,
          roll_no: parsedRoll,
          status: editStatus,
          house: editHouse.trim() || null,
        },
        { userId: user?.id, roles },
      );
      setSelected(updated);
      setEditing(false);
      setRefreshTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["st"] });
      toast.success(`Updated ${updated.full_name}`);
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="Teacher Portal · Roster"
        title="Assigned Class Students"
        description="View student profiles, enrollment status, attendance consistency, houses, and co-curricular memberships for your classes."
      />

      <SectionCard
        title={`Students (${students.length})`}
        description={`${scopedClasses.length} class section(s) in your scope`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-36 py-1.5 text-xs"
            >
              <option value="active">Active Only</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="inactive">Inactive</option>
              <option value="alumni">Alumni</option>
              <option value="all">All Statuses</option>
            </Select>
            <Select
              aria-label="Filter by class"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="w-48 py-1.5 text-xs"
            >
              <option value="">All Assigned Classes</option>
              {scopedClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label} ({c.studentCount})
                </option>
              ))}
            </Select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, roll or admission #"
                className="h-9 w-52 rounded-[10px] border border-line bg-paper-2 pl-8 pr-3 text-xs outline-none focus:border-[color:var(--signal)]"
              />
            </div>
          </div>
        }
      >
        {students.length === 0 ? (
          <div className="py-12 text-center text-sm text-[color:var(--ink-soft)]">
            <Users className="mx-auto mb-2 h-6 w-6 opacity-60" />
            No students match your current filter.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto rounded-[14px] border border-line">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Roll</Th>
                    <Th>Student Name</Th>
                    <Th>Class</Th>
                    <Th>Admission #</Th>
                    <Th>Status</Th>
                    <Th>House</Th>
                    <Th>Transport</Th>
                    <Th className="text-right">Attendance</Th>
                  </tr>
                </thead>
                <tbody>
                  {pagedStudents.map((s) => {
                    const cls = classMap.get(s.class_id);
                    const st = s.status ?? "active";
                    return (
                      <tr
                        key={s.id}
                        onClick={() => {
                          setSelected(s);
                          setEditing(false);
                        }}
                        className="cursor-pointer hover:bg-paper-2/60"
                      >
                        <Td className="mono text-xs text-[color:var(--ink-soft)]">#{s.roll_no}</Td>
                        <Td className="font-semibold text-[color:var(--signal)]">
                          <div>{s.full_name}</div>
                          {accessibleBranches.length > 1 && cls?.branchName && (
                            <span className="mt-0.5 inline-block rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--ink-soft)]">
                              {cls.branchName}
                            </span>
                          )}
                        </Td>
                        <Td>{cls?.label ?? "—"}</Td>
                        <Td className="mono text-xs">{s.admission_no}</Td>
                        <Td>
                          <StatusPill status={statusTone(st)}>{st}</StatusPill>
                        </Td>
                        <Td>{s.house ?? "—"}</Td>
                        <Td className="text-xs text-[color:var(--ink-soft)]">
                          {s.transport_route
                            ? `${s.transport_route} (${s.transport_mode ?? "Both"})`
                            : "Private"}
                        </Td>
                        <Td className="text-right font-semibold">{attendancePctFor(s)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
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
                  Showing {(safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, students.length)} of {students.length}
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
          </>
        )}
      </SectionCard>

      {selected && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-start justify-between border-b border-line pb-3">
              <div>
                <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                  {selected.admission_no}
                </div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold">{selected.full_name}</h3>
                  <StatusPill status={statusTone(selected.status ?? "active")}>
                    {selected.status ?? "active"}
                  </StatusPill>
                </div>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  {classMap.get(selected.class_id)?.label ?? "Class"} · Roll #{selected.roll_no}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {canManageStudentsMaster && !editing && (
                  <GhostButton
                    type="button"
                    onClick={() => openEdit(selected)}
                    className="px-2.5 py-1.5 text-xs"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </GhostButton>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                    setEditing(false);
                  }}
                  className="rounded-full p-1 hover:bg-paper-2"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {editing ? (
              <div className="space-y-3">
                <Field label="Full Name" required>
                  <TextInput
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Class">
                    <Select value={editClassId} onChange={(e) => setEditClassId(e.target.value)}>
                      {branchClasses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Roll Number" required>
                    <TextInput
                      type="number"
                      min={1}
                      value={editRollNo}
                      onChange={(e) => setEditRollNo(e.target.value)}
                    />
                  </Field>
                  <Field label="Status">
                    <Select
                      value={editStatus}
                      onChange={(e) =>
                        setEditStatus(e.target.value as NonNullable<StudentRow["status"]>)
                      }
                    >
                      <option value="active">Active</option>
                      <option value="withdrawn">Withdrawn</option>
                      <option value="inactive">Inactive</option>
                      <option value="alumni">Alumni</option>
                    </Select>
                  </Field>
                  <Field label="House">
                    <TextInput value={editHouse} onChange={(e) => setEditHouse(e.target.value)} />
                  </Field>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <GhostButton type="button" onClick={() => setEditing(false)}>
                    Cancel
                  </GhostButton>
                  <PrimaryButton type="button" onClick={handleSaveMaster}>
                    Save Changes
                  </PrimaryButton>
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">Date of Birth</div>
                    <div className="font-medium">{selected.dob ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">House</div>
                    <div className="font-medium">{selected.house ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">Blood Group</div>
                    <div className="font-medium">{selected.blood_group ?? "—"}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[color:var(--ink-soft)]">Transport</div>
                    <div className="font-medium">
                      {selected.transport_route
                        ? `${selected.transport_route} · ${selected.transport_mode}`
                        : "Self / None"}
                    </div>
                  </div>
                </div>

                {(selected.activities ?? []).length > 0 && (
                  <div className="mt-4">
                    <div className="mb-1.5 text-xs text-[color:var(--ink-soft)]">Activities</div>
                    <div className="flex flex-wrap gap-1.5">
                      {selected.activities!.map((a) => (
                        <StatusPill key={a} status="published">
                          {a}
                        </StatusPill>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-4 rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs">
                  <div className="font-semibold">Guardian Info</div>
                  <div className="mt-1 text-[color:var(--ink-soft)]">
                    Parents: {selected.father_name ?? "—"} / {selected.mother_name ?? "—"}
                  </div>
                  {canManageStudentsMaster ? (
                    <div className="mt-1">
                      Contact: {selected.father_phone ?? selected.mother_phone ?? "—"} ·{" "}
                      {selected.father_email ?? "—"}
                    </div>
                  ) : (
                    <div className="mt-1 text-[color:var(--ink-soft)]">
                      Phone/email masked per role privacy settings (visible to School Admins).
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
