import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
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
import { listGuardiansForStudent } from "@/lib/parent-api";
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
import { UserManager } from "@/components/portal/user-manager";
import { Student360Drawer } from "@/components/portal/student-360-drawer";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/staff-portal/students")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { classId?: string; studentId?: string; tab?: "accounts" } => ({
    classId: typeof search.classId === "string" ? search.classId : undefined,
    studentId: typeof search.studentId === "string" ? search.studentId : undefined,
    tab: search.tab === "accounts" ? ("accounts" as const) : undefined,
  }),
  component: StaffStudentsPage,
});

function StaffStudentsPage() {
  const { classId, studentId, tab } = Route.useSearch();
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<"roster" | "accounts">(
    tab === "accounts" && !classId && !studentId ? "accounts" : "roster",
  );
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [classFilter, setClassFilter] = useState(classId ?? "");
  const [statusFilter, setStatusFilter] = useState<string>("active");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [refreshTick, setRefreshTick] = useState(0);

  const [selected, setSelected] = useState<StudentRow | null>(null);
  const [editing, setEditing] = useState(false);
  const [student360Id, setStudent360Id] = useState<string | null>(null);

  // Edit / Transfer / Withdraw form state
  const [editFullName, setEditFullName] = useState("");
  const [editClassId, setEditClassId] = useState("");
  const [editRollNo, setEditRollNo] = useState("");
  const [editStatus, setEditStatus] = useState<NonNullable<StudentRow["status"]>>("active");
  const [editWithdrawalDate, setEditWithdrawalDate] = useState("");
  const [editWithdrawalReason, setEditWithdrawalReason] = useState("");
  const [editTcNo, setEditTcNo] = useState("");
  const [editFatherName, setEditFatherName] = useState("");
  const [editFatherPhone, setEditFatherPhone] = useState("");
  const [editMotherName, setEditMotherName] = useState("");
  const [editMotherPhone, setEditMotherPhone] = useState("");
  const [editHouse, setEditHouse] = useState("");
  const [editTransportRoute, setEditTransportRoute] = useState("");
  const [editTransportMode, setEditTransportMode] = useState<"" | "Pickup" | "Drop" | "Both">("");
  const [savingMaster, setSavingMaster] = useState(false);

  useEffect(() => {
    if (classId !== undefined) {
      setClassFilter(classId);
      setActiveTab("roster");
    }
  }, [classId]);

  const effectiveBranchId =
    accessibleBranches.length > 1
      ? branchFilter === "all"
        ? null
        : branchFilter
      : (profile?.campus_id ?? accessibleBranches[0]?.id ?? null);

  const canManageMaster = hasRolePermission(roles, "manage_students_master");

  const scopedClasses = useMemo(
    () =>
      listScopedClassesWithStats({
        userId: user?.id,
        roles,
        branchId: effectiveBranchId,
      }),
    [user?.id, roles, effectiveBranchId, refreshTick],
  );
  const allTransferClasses = useMemo(
    () => listAllBranchClasses({ userId: user?.id, branchId: effectiveBranchId }),
    [user?.id, effectiveBranchId, refreshTick],
  );
  const classMap = useMemo(() => new Map(scopedClasses.map((c) => [c.id, c])), [scopedClasses]);

  const allScopedStudents = useMemo(
    () => getStudentsInClasses(scopedClasses.map((c) => c.id)),
    [scopedClasses, refreshTick],
  );

  useEffect(() => {
    if (!studentId) return;
    const match = allScopedStudents.find((s) => s.id === studentId);
    if (match) {
      setActiveTab("roster");
      setSelected(match);
    }
  }, [studentId, allScopedStudents]);

  const students = useMemo(() => {
    const targetClassIds = classFilter ? [classFilter] : scopedClasses.map((c) => c.id);
    const q = search.trim().toLowerCase();
    return getStudentsInClasses(targetClassIds)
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
      .sort((a, b) => a.class_id.localeCompare(b.class_id) || a.roll_no - b.roll_no);
  }, [classFilter, scopedClasses, search, statusFilter, refreshTick]);

  useEffect(() => {
    setPage(1);
  }, [branchFilter, classFilter, statusFilter, search, pageSize]);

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

  const openEdit = (s: StudentRow) => {
    setEditFullName(s.full_name);
    setEditClassId(s.class_id);
    setEditRollNo(String(s.roll_no));
    setEditStatus(s.status ?? "active");
    setEditWithdrawalDate(s.withdrawal_date ?? "");
    setEditWithdrawalReason(s.withdrawal_reason ?? "");
    setEditTcNo(s.transfer_certificate_no ?? "");
    setEditFatherName(s.father_name ?? "");
    setEditFatherPhone(s.father_phone ?? "");
    setEditMotherName(s.mother_name ?? "");
    setEditMotherPhone(s.mother_phone ?? "");
    setEditHouse(s.house ?? "");
    setEditTransportRoute(s.transport_route ?? "");
    setEditTransportMode(s.transport_mode ?? "");
    setEditing(true);
  };

  const handleSaveMaster = () => {
    if (!selected || savingMaster) return;
    if (!editFullName.trim()) {
      toast.error("Student full name is required");
      return;
    }
    const parsedRoll = Number(editRollNo);
    if (!Number.isFinite(parsedRoll) || parsedRoll <= 0) {
      toast.error("Valid positive roll number is required");
      return;
    }
    setSavingMaster(true);
    try {
      const updated = updateStudentMasterRecord(
        selected.id,
        {
          full_name: editFullName.trim(),
          class_id: editClassId,
          roll_no: parsedRoll,
          status: editStatus,
          withdrawal_date:
            editStatus === "withdrawn"
              ? editWithdrawalDate || new Date().toISOString().slice(0, 10)
              : null,
          withdrawal_reason:
            editStatus === "withdrawn" ? editWithdrawalReason.trim() || null : null,
          transfer_certificate_no: editTcNo.trim() || null,
          father_name: editFatherName.trim() || null,
          father_phone: editFatherPhone.trim() || null,
          mother_name: editMotherName.trim() || null,
          mother_phone: editMotherPhone.trim() || null,
          house: editHouse.trim() || null,
          transport_route: editTransportRoute.trim() || null,
          transport_mode: editTransportRoute.trim() ? editTransportMode || "Both" : null,
        },
        { userId: user?.id, roles },
      );
      setSelected(updated);
      setEditing(false);
      setRefreshTick((t) => t + 1);
      void qc.invalidateQueries({ queryKey: ["st"] });
      toast.success(`Saved student master record for ${updated.full_name}`);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSavingMaster(false);
    }
  };

  const statusTone = (status: string) =>
    status === "active"
      ? "published"
      : status === "withdrawn"
        ? "absent"
        : status === "alumni"
          ? "approved"
          : "pending";

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-[12px] border border-line bg-paper-2/60 p-1 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab("roster")}
            className={cn(
              "rounded-[9px] px-3 py-1.5 font-semibold transition",
              activeTab === "roster"
                ? "bg-paper text-foreground shadow-xs"
                : "text-[color:var(--ink-soft)] hover:text-foreground",
            )}
          >
            Class Roster & Directory ({allScopedStudents.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("accounts")}
            className={cn(
              "rounded-[9px] px-3 py-1.5 font-semibold transition",
              activeTab === "accounts"
                ? "bg-paper text-foreground shadow-xs"
                : "text-[color:var(--ink-soft)] hover:text-foreground",
            )}
          >
            Portal User Accounts
          </button>
        </div>
      </div>

      {activeTab === "accounts" ? (
        <UserManager
          role="student"
          eyebrow="Campus Admin"
          title="Student Accounts"
          description="Create, search, and manage student login accounts for your campus."
        />
      ) : (
        <>
          <PortalPageHeader
            eyebrow="Campus Admin · Student Roster"
            title="Students & Class Rosters"
            description="Inspect class-wise student records, manage transfers & withdrawals, guardian contacts, and attendance consistency."
          />

          <SectionCard
            title={`Students (${students.length})`}
            description={`${scopedClasses.length} class section(s) in branch scope`}
            actions={
              <div className="flex flex-wrap gap-2">
                {accessibleBranches.length > 1 && (
                  <Select
                    aria-label="Filter by branch"
                    value={branchFilter}
                    onChange={(e) => {
                      setBranchFilter(e.target.value);
                      setClassFilter("");
                    }}
                    className="w-44 py-1.5 text-xs"
                  >
                    <option value="all">All Accessible Branches</option>
                    {accessibleBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                )}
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
                  <option value="">All Branch Classes</option>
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
                        <Th>Guardian</Th>
                        <Th className="text-right">Attendance</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedStudents.map((s) => {
                        const cls = classMap.get(s.class_id);
                        const isHighlighted = studentId === s.id;
                        const st = s.status ?? "active";
                        return (
                          <tr
                            key={s.id}
                            onClick={() => {
                              setSelected(s);
                              setEditing(false);
                            }}
                            className={cn(
                              "cursor-pointer hover:bg-paper-2/60",
                              isHighlighted && "bg-[color:var(--signal-soft)]/40",
                            )}
                          >
                            <Td className="mono text-xs text-[color:var(--ink-soft)]">
                              #{s.roll_no}
                            </Td>
                            <Td className="font-semibold text-[color:var(--signal)]">
                              <div>{s.full_name}</div>
                              <div className="mt-0.5 flex flex-wrap gap-1">
                                {accessibleBranches.length > 1 && cls?.branchName && (
                                  <span className="rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--ink-soft)]">
                                    {cls.branchName}
                                  </span>
                                )}
                                {s.converted_from_enquiry_id && (
                                  <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                                    Admitted
                                  </span>
                                )}
                              </div>
                            </Td>
                            <Td>{cls?.label ?? "—"}</Td>
                            <Td className="mono text-xs">{s.admission_no}</Td>
                            <Td>
                              <StatusPill status={statusTone(st)}>{st}</StatusPill>
                            </Td>
                            <Td className="text-xs text-[color:var(--ink-soft)]">
                              {s.father_name ?? s.mother_name ?? "—"}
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
            <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4">
              <div className="w-full max-w-xl rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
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
                    {!editing && (
                      <GhostButton
                        type="button"
                        onClick={() => {
                          setStudent360Id(selected.id);
                          setSelected(null);
                        }}
                        className="px-2.5 py-1.5 text-xs"
                      >
                        Student 360°
                      </GhostButton>
                    )}
                    {canManageMaster && !editing && (
                      <GhostButton
                        type="button"
                        onClick={() => openEdit(selected)}
                        className="px-2.5 py-1.5 text-xs"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit / Transfer
                      </GhostButton>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(null);
                        setEditing(false);
                      }}
                      className="rounded-full p-1 hover:bg-paper-2"
                      aria-label="Close student profile"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {editing ? (
                  <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Full Name" required className="sm:col-span-2">
                        <TextInput
                          value={editFullName}
                          onChange={(e) => setEditFullName(e.target.value)}
                        />
                      </Field>
                      <Field label="Class & Section (Transfer)">
                        <Select
                          value={editClassId}
                          onChange={(e) => setEditClassId(e.target.value)}
                        >
                          {allTransferClasses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label} ({c.branchName})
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
                      <Field label="Enrollment Status">
                        <Select
                          value={editStatus}
                          onChange={(e) =>
                            setEditStatus(e.target.value as NonNullable<StudentRow["status"]>)
                          }
                        >
                          <option value="active">Active</option>
                          <option value="withdrawn">Withdrawn (TC Issued)</option>
                          <option value="inactive">Inactive</option>
                          <option value="alumni">Alumni</option>
                        </Select>
                      </Field>
                      <Field label="House">
                        <TextInput
                          value={editHouse}
                          onChange={(e) => setEditHouse(e.target.value)}
                          placeholder="Challengers / Warriors"
                        />
                      </Field>
                    </div>

                    {editStatus === "withdrawn" && (
                      <div className="grid gap-3 rounded-[12px] border border-destructive/25 bg-destructive/5 p-3 sm:grid-cols-3">
                        <Field label="Withdrawal Date">
                          <TextInput
                            type="date"
                            value={editWithdrawalDate}
                            onChange={(e) => setEditWithdrawalDate(e.target.value)}
                          />
                        </Field>
                        <Field label="TC Number">
                          <TextInput
                            value={editTcNo}
                            onChange={(e) => setEditTcNo(e.target.value)}
                            placeholder="TC-2026-014"
                          />
                        </Field>
                        <Field label="Reason" className="sm:col-span-3">
                          <TextInput
                            value={editWithdrawalReason}
                            onChange={(e) => setEditWithdrawalReason(e.target.value)}
                            placeholder="Relocation / Parent request"
                          />
                        </Field>
                      </div>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Father Name">
                        <TextInput
                          value={editFatherName}
                          onChange={(e) => setEditFatherName(e.target.value)}
                        />
                      </Field>
                      <Field label="Father Phone">
                        <TextInput
                          value={editFatherPhone}
                          onChange={(e) => setEditFatherPhone(e.target.value)}
                        />
                      </Field>
                      <Field label="Mother Name">
                        <TextInput
                          value={editMotherName}
                          onChange={(e) => setEditMotherName(e.target.value)}
                        />
                      </Field>
                      <Field label="Mother Phone">
                        <TextInput
                          value={editMotherPhone}
                          onChange={(e) => setEditMotherPhone(e.target.value)}
                        />
                      </Field>
                      <Field label="Transport Route">
                        <TextInput
                          value={editTransportRoute}
                          onChange={(e) => setEditTransportRoute(e.target.value)}
                          placeholder="e.g. R-4 (blank = Self)"
                        />
                      </Field>
                      <Field label="Transport Mode">
                        <Select
                          value={editTransportMode}
                          onChange={(e) =>
                            setEditTransportMode(e.target.value as "" | "Pickup" | "Drop" | "Both")
                          }
                        >
                          <option value="">None / Self</option>
                          <option value="Both">Both</option>
                          <option value="Pickup">Pickup</option>
                          <option value="Drop">Drop</option>
                        </Select>
                      </Field>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <GhostButton
                        type="button"
                        disabled={savingMaster}
                        onClick={() => setEditing(false)}
                      >
                        Cancel
                      </GhostButton>
                      <PrimaryButton
                        type="button"
                        loading={savingMaster}
                        onClick={handleSaveMaster}
                      >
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
                            ? `${selected.transport_route} · ${selected.transport_mode ?? "Both"}`
                            : "Self / None"}
                        </div>
                      </div>
                    </div>

                    {selected.status === "withdrawn" && (
                      <div className="mt-4 rounded-[12px] border border-destructive/25 bg-destructive/5 p-3 text-xs">
                        <div className="font-semibold text-destructive">Withdrawal / TC Record</div>
                        <div className="mt-1 text-[color:var(--ink-soft)]">
                          Date: {selected.withdrawal_date ?? "—"} · TC #:{" "}
                          {selected.transfer_certificate_no ?? "—"}
                        </div>
                        {selected.withdrawal_reason && (
                          <div className="mt-1">Reason: {selected.withdrawal_reason}</div>
                        )}
                      </div>
                    )}

                    {(selected.activities ?? []).length > 0 && (
                      <div className="mt-4">
                        <div className="mb-1.5 text-xs text-[color:var(--ink-soft)]">
                          Activities
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {selected.activities!.map((a) => (
                            <StatusPill key={a} status="published">
                              {a}
                            </StatusPill>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 space-y-2 rounded-[12px] border border-line bg-paper-2/50 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold">Registered Guardians &amp; Parent Links</div>
                        <Link
                          to="/staff-portal/parents"
                          className="font-medium text-[color:var(--signal)] hover:underline"
                        >
                          Manage in Parents Console →
                        </Link>
                      </div>
                      {(() => {
                        const linkedGuardians = listGuardiansForStudent(selected.id);
                        if (linkedGuardians.length === 0) {
                          return (
                            <>
                              <div className="text-[color:var(--ink-soft)]">
                                Master Contacts: {selected.father_name ?? "—"} /{" "}
                                {selected.mother_name ?? "—"}
                              </div>
                              <div>
                                Contact: {selected.father_phone ?? selected.mother_phone ?? "—"} ·{" "}
                                {selected.father_email ?? selected.mother_email ?? "—"}
                              </div>
                            </>
                          );
                        }
                        return (
                          <div className="space-y-1.5">
                            {linkedGuardians.map(({ guardian, link }) => (
                              <div
                                key={link.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-line bg-paper px-2.5 py-2"
                              >
                                <div className="min-w-0">
                                  <div className="font-semibold text-foreground">
                                    {guardian.full_name}{" "}
                                    <span className="font-normal text-[color:var(--ink-soft)]">
                                      ({link.relationship})
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-[color:var(--ink-soft)]">
                                    {guardian.phone} · {guardian.email}
                                  </div>
                                  <div className="mt-0.5 text-[10px] text-[color:var(--ink-soft)]">
                                    {link.is_primary_guardian ? "Primary" : "Co-guardian"}
                                    {link.is_fee_payer ? " · Fee payer" : ""}
                                    {link.can_pickup ? " · Pickup authorised" : ""}
                                    {!link.permissions.view_fees ? " · Fees restricted" : ""}
                                  </div>
                                </div>
                                <StatusPill
                                  status={link.status === "active" ? "approved" : "declined"}
                                >
                                  {link.status}
                                </StatusPill>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          {student360Id && (
            <Student360Drawer
              studentId={student360Id}
              onClose={() => setStudent360Id(null)}
              canEditMaster={canManageMaster}
              onEditMaster={() => {
                const match = allScopedStudents.find((s) => s.id === student360Id);
                setStudent360Id(null);
                if (match) {
                  setSelected(match);
                  openEdit(match);
                }
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
