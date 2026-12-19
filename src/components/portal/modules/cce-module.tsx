import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Info, Save, Sliders } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import {
  gradeFor,
  listCce,
  qk,
  saveCoScholastic,
  saveScholastic,
  subjectPercentage,
  SUBJECTS,
  TERMS,
} from "@/lib/school-api";
import {
  getCceConfigRule,
  getStudentsInClasses,
  listScopedClassesWithStats,
  saveCceConfigRule,
  stQk,
} from "@/lib/staff-teacher-api";
import { erpRepo } from "@/lib/storage/repository";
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

const CO_GRADES = ["A+", "A", "B+", "B", "C"];

export function CceModule() {
  const { user, roles, profile, accessibleBranches } = useAuth();
  const qc = useQueryClient();

  const classes = useMemo(
    () => listScopedClassesWithStats({ userId: user?.id, roles, branchId: profile?.campus_id }),
    [user?.id, roles, profile?.campus_id],
  );
  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  const [classId, setClassId] = useState(
    () => (classes.find((c) => c.studentCount > 0) ?? classes[0])?.id ?? "",
  );
  const activeClassId = classes.some((c) => c.id === classId)
    ? classId
    : ((classes.find((c) => c.studentCount > 0) ?? classes[0])?.id ?? "");
  const [term, setTerm] = useState<string>(TERMS[0]);
  const [studentId, setStudentId] = useState("");
  const [configOpen, setConfigOpen] = useState(false);

  const branchId =
    profile?.campus_id ?? classMap.get(activeClassId)?.campus_id ?? accessibleBranches[0]?.id ?? "";

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["school", "cce"] });
      void qc.invalidateQueries({ queryKey: ["st", "cce-rules"] });
    });
  }, [qc]);

  const students = useMemo(
    () =>
      activeClassId
        ? getStudentsInClasses([activeClassId], { userId: user?.id, roles, activeOnly: true }).sort(
            (a, b) => a.roll_no - b.roll_no,
          )
        : [],
    [activeClassId, user?.id, roles],
  );
  const activeStudent = students.find((s) => s.id === studentId) ?? students[0] ?? null;

  const cceQ = useQuery({
    queryKey: qk.cce(activeStudent?.id),
    enabled: !!activeStudent,
    queryFn: () => listCce(activeStudent!.id),
  });

  const ruleQ = useQuery({
    queryKey: stQk.cceRules(branchId),
    enabled: !!branchId,
    queryFn: () => getCceConfigRule(branchId),
  });

  const rule = ruleQ.data ?? (branchId ? getCceConfigRule(branchId) : null);

  const [faMax, setFaMax] = useState(() => String(rule?.fa_max ?? 20));
  const [saMax, setSaMax] = useState(() => String(rule?.sa_max ?? 100));
  const [saWeight, setSaWeight] = useState(() => String(rule?.sa_weight_pct ?? 60));
  const [competenciesInput, setCompetenciesInput] = useState(() =>
    (
      rule?.competencies ?? [
        "Conceptual Understanding",
        "Problem Solving",
        "Communication",
        "Practical Application",
      ]
    ).join(", "),
  );
  const [schoolApproved, setSchoolApproved] = useState(() => Boolean(rule?.school_approved));

  useEffect(() => {
    if (!rule) return;
    setFaMax(String(rule.fa_max));
    setSaMax(String(rule.sa_max));
    setSaWeight(String(rule.sa_weight_pct));
    setCompetenciesInput((rule.competencies ?? []).join(", "));
    setSchoolApproved(Boolean(rule.school_approved));
  }, [rule]);

  const [schEdits, setSchEdits] = useState<Record<string, { f1: string; f2: string; sa: string }>>(
    {},
  );
  const [coEdits, setCoEdits] = useState<Record<string, string>>({});

  const termScholastic = useMemo(
    () => (cceQ.data?.scholastic ?? []).filter((r) => r.term === term),
    [cceQ.data, term],
  );
  const termCo = useMemo(
    () => (cceQ.data?.coScholastic ?? []).find((r) => r.term === term) ?? null,
    [cceQ.data, term],
  );

  const coreSubjects = SUBJECTS.slice(0, 6);

  const saveAllMut = useMutation({
    mutationFn: async () => {
      if (!activeStudent) throw new Error("Select a student first.");
      const isT1 = term === "Term 1";
      for (const subj of coreSubjects) {
        const existing = termScholastic.find((r) => r.subject === subj);
        const edit = schEdits[`${activeStudent.id}:${term}:${subj}`];
        const v1Str = edit ? edit.f1 : ((isT1 ? existing?.fa1 : existing?.fa3)?.toString() ?? "");
        const v2Str = edit ? edit.f2 : ((isT1 ? existing?.fa2 : existing?.fa4)?.toString() ?? "");
        const saStr = edit ? edit.sa : ((isT1 ? existing?.sa1 : existing?.sa2)?.toString() ?? "");

        if (!v1Str && !v2Str && !saStr) continue;
        const n1 = v1Str === "" ? null : Number(v1Str);
        const n2 = v2Str === "" ? null : Number(v2Str);
        const nSa = saStr === "" ? null : Number(saStr);

        await saveScholastic(
          {
            student_id: activeStudent.id,
            subject: subj,
            term,
            ...(isT1 ? { fa1: n1, fa2: n2, sa1: nSa } : { fa3: n1, fa4: n2, sa2: nSa }),
          },
          { userId: user?.id, roles },
        );
      }

      await saveCoScholastic(
        {
          student_id: activeStudent.id,
          term,
          discipline: coEdits.discipline ?? termCo?.discipline ?? "A",
          art_education: coEdits.art_education ?? termCo?.art_education ?? "A",
          work_education: coEdits.work_education ?? termCo?.work_education ?? "A",
          health_pe: coEdits.health_pe ?? termCo?.health_pe ?? "A",
          life_skills: coEdits.life_skills ?? termCo?.life_skills ?? "A",
          values_grade: coEdits.values_grade ?? termCo?.values_grade ?? "A",
          participation: coEdits.participation ?? termCo?.participation ?? "A",
        },
        { userId: user?.id, roles },
      );
    },
    onSuccess: () => {
      toast.success("CCE scholastic & co-scholastic grades saved");
      void qc.invalidateQueries({ queryKey: qk.cce(activeStudent?.id) });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleSaveRule = () => {
    if (!rule || !branchId) {
      toast.error("No authorized branch resolved for CCE rules.");
      return;
    }
    const competencies = competenciesInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      saveCceConfigRule(
        {
          ...rule,
          fa_max: Number(faMax) || 20,
          sa_max: Number(saMax) || 100,
          sa_weight_pct: Number(saWeight) || 60,
          competencies,
          school_approved: schoolApproved,
          approval_note: schoolApproved
            ? "Approved by school academic board"
            : "Sample CCE rule · awaiting school policy confirmation",
          updated_by: profile?.full_name ?? "Admin",
        },
        { userId: user?.id, roles },
      );
      toast.success("CCE grading rules updated");
      setConfigOpen(false);
      void qc.invalidateQueries({ queryKey: stQk.cceRules(branchId) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save CCE rules.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-xs text-sky-900 dark:text-sky-200">
        <div className="flex items-start gap-2">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <strong>CCE Term Grading vs Unit Assessments:</strong> This module records official
            term-wise Formative (FA) &amp; Summative (SA) scholastic scores and Co-Scholastic
            competencies. Use the <em>Assessment</em> module for unit tests, quizzes, and lab
            practicals.
          </div>
        </div>
        <StatusPill status={rule?.school_approved ? "approved" : "pending"}>
          {rule?.school_approved ? "School Approved" : "Sample Policy · Pending Sign-off"}
        </StatusPill>
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Class & Section">
            <Select
              value={activeClassId}
              onChange={(e) => {
                setClassId(e.target.value);
                setStudentId("");
              }}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Student">
            <Select value={activeStudent?.id ?? ""} onChange={(e) => setStudentId(e.target.value)}>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  #{s.roll_no} {s.full_name}
                </option>
              ))}
            </Select>
          </Field>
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

        <div className="flex gap-2">
          <GhostButton type="button" onClick={() => setConfigOpen((v) => !v)}>
            <Sliders className="h-4 w-4" /> CCE Rules
          </GhostButton>
          <PrimaryButton
            type="button"
            loading={saveAllMut.isPending}
            disabled={!activeStudent}
            onClick={() => saveAllMut.mutate()}
          >
            <Save className="h-4 w-4" /> Save CCE Entry
          </PrimaryButton>
        </div>
      </div>

      {configOpen && (
        <SectionCard
          title="Configurable CCE Rules & Grading Framework"
          description={rule?.approval_note ?? rule?.name ?? "Configurable CCE Rules"}
          actions={
            <PrimaryButton type="button" onClick={handleSaveRule}>
              Apply Rules
            </PrimaryButton>
          }
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Formative Assessment Max (each)">
              <TextInput type="number" value={faMax} onChange={(e) => setFaMax(e.target.value)} />
            </Field>
            <Field label="Summative Assessment Max">
              <TextInput type="number" value={saMax} onChange={(e) => setSaMax(e.target.value)} />
            </Field>
            <Field label="SA Weightage (%)">
              <TextInput
                type="number"
                value={saWeight}
                onChange={(e) => setSaWeight(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-4">
            <Field
              label="Competency Dimensions (comma-separated)"
              hint="Tracked alongside scholastic FA/SA and co-scholastic domains."
            >
              <TextInput
                value={competenciesInput}
                onChange={(e) => setCompetenciesInput(e.target.value)}
                placeholder="Conceptual Understanding, Problem Solving, Communication"
              />
            </Field>
          </div>
          <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={schoolApproved}
              onChange={(e) => setSchoolApproved(e.target.checked)}
              className="h-4 w-4 accent-[color:var(--signal)]"
            />
            Mark CCE framework as School Approved (uncheck while awaiting school confirmation)
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            {(rule?.grade_bands ?? []).map((b) => (
              <span
                key={b.letter}
                className="rounded-full border border-line bg-paper-2 px-3 py-1 text-xs"
              >
                <strong>{b.letter}</strong> ({b.min_pct}%+ · {b.points} pts · {b.descriptor})
              </span>
            ))}
          </div>
        </SectionCard>
      )}

      {!activeStudent ? (
        <SectionCard>
          <div className="py-10 text-center text-sm text-[color:var(--ink-soft)]">
            No students enrolled in the selected class section.
          </div>
        </SectionCard>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <SectionCard
            className="lg:col-span-2"
            title={`Scholastic Assessment · ${activeStudent.full_name}`}
            description={`${term} · FA max ${rule?.fa_max ?? 20} each · SA max ${rule?.sa_max ?? 100} · SA weight ${rule?.sa_weight_pct ?? 60}%`}
          >
            <div className="overflow-x-auto rounded-[14px] border border-line">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    <Th>Subject</Th>
                    <Th>{term === "Term 1" ? "FA 1" : "FA 3"}</Th>
                    <Th>{term === "Term 1" ? "FA 2" : "FA 4"}</Th>
                    <Th>{term === "Term 1" ? "SA 1" : "SA 2"}</Th>
                    <Th className="text-right">Score %</Th>
                    <Th className="text-right">Grade</Th>
                  </tr>
                </thead>
                <tbody>
                  {coreSubjects.map((subj) => {
                    const row = termScholastic.find((r) => r.subject === subj);
                    const key = `${activeStudent.id}:${term}:${subj}`;
                    const isT1 = term === "Term 1";
                    const edit = schEdits[key];
                    const f1 = edit ? edit.f1 : ((isT1 ? row?.fa1 : row?.fa3)?.toString() ?? "");
                    const f2 = edit ? edit.f2 : ((isT1 ? row?.fa2 : row?.fa4)?.toString() ?? "");
                    const sa = edit ? edit.sa : ((isT1 ? row?.sa1 : row?.sa2)?.toString() ?? "");
                    const pct = row ? subjectPercentage(row) : null;
                    const g = gradeFor(pct);

                    return (
                      <tr key={subj}>
                        <Td className="font-medium">{subj}</Td>
                        <Td>
                          <input
                            type="number"
                            min={0}
                            max={rule?.fa_max ?? 20}
                            value={f1}
                            onChange={(e) =>
                              setSchEdits((p) => ({ ...p, [key]: { f1: e.target.value, f2, sa } }))
                            }
                            className="w-16 rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-sm"
                          />
                        </Td>
                        <Td>
                          <input
                            type="number"
                            min={0}
                            max={rule?.fa_max ?? 20}
                            value={f2}
                            onChange={(e) =>
                              setSchEdits((p) => ({ ...p, [key]: { f1, f2: e.target.value, sa } }))
                            }
                            className="w-16 rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-sm"
                          />
                        </Td>
                        <Td>
                          <input
                            type="number"
                            min={0}
                            max={rule?.sa_max ?? 100}
                            value={sa}
                            onChange={(e) =>
                              setSchEdits((p) => ({ ...p, [key]: { f1, f2, sa: e.target.value } }))
                            }
                            className="w-20 rounded-[8px] border border-line bg-paper-2 px-2 py-1 text-sm"
                          />
                        </Td>
                        <Td className="text-right font-semibold">
                          {pct != null ? `${pct}%` : "—"}
                        </Td>
                        <Td className="text-right">
                          <StatusPill status={pct != null && pct >= 70 ? "published" : "pending"}>
                            {g.letter}
                          </StatusPill>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {(rule?.competencies ?? []).length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-[color:var(--ink-soft)]">
                  Active Competencies:
                </span>
                {rule!.competencies!.map((c) => (
                  <span
                    key={c}
                    className="rounded-full border border-line bg-paper-2 px-2.5 py-0.5 text-[11px]"
                  >
                    {c}
                  </span>
                ))}
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Co-Scholastic Areas"
            description="Behavioural & holistic skill grading"
          >
            <div className="space-y-3">
              {(
                [
                  ["discipline", "Discipline"],
                  ["art_education", "Art Education"],
                  ["work_education", "Work Education"],
                  ["health_pe", "Health & PE"],
                  ["life_skills", "Life Skills"],
                  ["values_grade", "Values"],
                  ["participation", "Participation"],
                ] as const
              ).map(([field, label]) => (
                <div key={field} className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">{label}</span>
                  <select
                    aria-label={label}
                    value={coEdits[field] ?? termCo?.[field] ?? "A"}
                    onChange={(e) => setCoEdits((p) => ({ ...p, [field]: e.target.value }))}
                    className="rounded-[10px] border border-line bg-paper-2 px-3 py-1.5 text-xs font-semibold"
                  >
                    {CO_GRADES.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
