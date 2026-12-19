import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Minus, Plus, Search, Users, X } from "lucide-react";
import {
  resolveDeduplicatedRecipients,
  type RecipientCategoryKey,
  type RecipientDirectory,
} from "@/lib/notice-api";
import { GhostButton, PrimaryButton, Select } from "./ui-kit";
import { cn } from "@/lib/utils";

const CATEGORY_TABS: { key: "all" | RecipientCategoryKey; label: string }[] = [
  { key: "all", label: "All Groups" },
  { key: "classes", label: "Classes" },
  { key: "academic", label: "Academic Groups" },
  { key: "institution", label: "Institution" },
  { key: "staff", label: "Staff" },
  { key: "activities", label: "Activities" },
  { key: "transport", label: "Transport" },
];

export interface RecipientSelectionState {
  groupNodeIds: string[];
  classIds: string[];
  studentIds: string[];
}

export function RecipientSelector({
  directory,
  value,
  onChange,
}: {
  directory: RecipientDirectory;
  value: RecipientSelectionState;
  onChange: (next: RecipientSelectionState) => void;
}) {
  const [tab, setTab] = useState<"all" | RecipientCategoryKey>("all");
  const [search, setSearch] = useState("");
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({});
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [modalClassFilter, setModalClassFilter] = useState("");
  const [modalSearch, setModalSearch] = useState("");

  const resolved = useMemo(
    () => resolveDeduplicatedRecipients(directory, value),
    [directory, value],
  );

  const visibleNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tab === "all" ? directory.allNodes : directory.byCategory[tab];
    return list.filter((n) => {
      if (!q) return true;
      if (n.label.toLowerCase().includes(q)) return true;
      return Boolean(
        n.children?.some(
          (ch) =>
            ch.label.toLowerCase().includes(q) ||
            ch.students?.some((s) => s.fullName.toLowerCase().includes(q)),
        ),
      );
    });
  }, [directory, tab, search]);

  const toggleGroupNode = (id: string) => {
    const exists = value.groupNodeIds.includes(id);
    onChange({
      ...value,
      groupNodeIds: exists
        ? value.groupNodeIds.filter((x) => x !== id)
        : [...value.groupNodeIds, id],
    });
  };

  const toggleClassId = (classId: string) => {
    const exists = value.classIds.includes(classId);
    onChange({
      ...value,
      classIds: exists ? value.classIds.filter((x) => x !== classId) : [...value.classIds, classId],
    });
  };

  const toggleStudentId = (studentId: string) => {
    const exists = value.studentIds.includes(studentId);
    onChange({
      ...value,
      studentIds: exists
        ? value.studentIds.filter((x) => x !== studentId)
        : [...value.studentIds, studentId],
    });
  };

  const removeChip = (chipId: string) => {
    if (chipId.startsWith("class:")) {
      const cid = chipId.slice(6);
      onChange({ ...value, classIds: value.classIds.filter((x) => x !== cid) });
    } else if (chipId.startsWith("student:")) {
      const sid = chipId.slice(8);
      onChange({ ...value, studentIds: value.studentIds.filter((x) => x !== sid) });
    } else {
      onChange({ ...value, groupNodeIds: value.groupNodeIds.filter((x) => x !== chipId) });
    }
  };

  const allStudentsList = useMemo(
    () =>
      Array.from(directory.studentMap.values())
        .filter((s) => (!modalClassFilter ? true : s.class_id === modalClassFilter))
        .filter((s) => {
          const q = modalSearch.trim().toLowerCase();
          return !q || s.full_name.toLowerCase().includes(q) || String(s.roll_no).includes(q);
        })
        .sort((a, b) => a.roll_no - b.roll_no),
    [directory.studentMap, modalClassFilter, modalSearch],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <GhostButton type="button" onClick={() => setStudentModalOpen(true)}>
            <Users className="h-4 w-4" /> Select Students
          </GhostButton>
          {(value.groupNodeIds.length > 0 ||
            value.classIds.length > 0 ||
            value.studentIds.length > 0) && (
            <GhostButton
              type="button"
              onClick={() => onChange({ groupNodeIds: [], classIds: [], studentIds: [] })}
              className="text-xs"
            >
              Clear selection
            </GhostButton>
          )}
        </div>

        <div className="rounded-full border border-line bg-paper-2 px-3 py-1.5 text-xs font-medium">
          Deduplicated reach:{" "}
          <span className="font-bold text-[color:var(--signal)]">
            {resolved.uniqueStudentIds.length}
          </span>{" "}
          students ·{" "}
          <span className="font-bold text-[color:var(--signal)]">
            {resolved.uniqueStaffIds.length}
          </span>{" "}
          staff
          {resolved.selectedLabels.length > 0 && (
            <span className="text-[color:var(--ink-soft)]">
              {" "}
              ({resolved.selectedLabels.length} groups/targets)
            </span>
          )}
        </div>
      </div>

      {resolved.selectedLabels.length > 0 && (
        <div className="flex flex-wrap gap-1.5 rounded-[14px] border border-line bg-paper-2/50 p-3">
          {resolved.selectedLabels.map((chip) => (
            <span
              key={chip.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--signal)]/30 bg-[color-mix(in_srgb,var(--signal)_12%,transparent)] px-2.5 py-1 text-xs font-medium text-[color:var(--signal)]"
            >
              {chip.label}
              <button
                type="button"
                onClick={() => removeChip(chip.id)}
                aria-label={`Remove ${chip.label}`}
                className="hover:text-destructive"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="rounded-[16px] border border-line bg-paper p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold">Groups Posted To</div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter classes, routes, activities..."
              className="h-8 w-64 rounded-[10px] border border-line bg-paper-2 pl-8 pr-3 text-xs outline-none focus:border-[color:var(--signal)]"
            />
          </div>
        </div>

        <div className="mb-4 flex flex-wrap gap-1.5">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition",
                tab === t.key
                  ? "border-[color:var(--signal)] bg-[color:var(--signal)] text-white"
                  : "border-line bg-paper-2 text-[color:var(--ink-soft)] hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {visibleNodes.length === 0 ? (
          <div className="py-8 text-center text-xs text-[color:var(--ink-soft)]">
            No matching recipient groups found.
          </div>
        ) : (
          <div className="grid max-h-[380px] grid-cols-1 gap-x-6 gap-y-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {visibleNodes.map((node) => {
              const hasChildren = Boolean(node.children && node.children.length > 0);
              const isExpanded = Boolean(expandedParents[node.id]);
              const checked = value.groupNodeIds.includes(node.id);
              const countBadge =
                node.category === "staff" ? node.staffIds.length : node.studentIds.length;

              return (
                <div key={node.id} className="space-y-1">
                  <div className="flex items-center gap-1.5 py-0.5 text-sm">
                    {hasChildren ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedParents((prev) => ({ ...prev, [node.id]: !isExpanded }))
                        }
                        aria-label={`Expand ${node.label}`}
                        className="grid h-4 w-4 shrink-0 place-items-center rounded border border-line bg-paper-2 text-[10px] font-bold text-[color:var(--ink-soft)] hover:text-foreground"
                      >
                        {isExpanded ? (
                          <Minus className="h-2.5 w-2.5" />
                        ) : (
                          <Plus className="h-2.5 w-2.5" />
                        )}
                      </button>
                    ) : (
                      <span className="inline-block w-4 shrink-0" />
                    )}

                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleGroupNode(node.id)}
                        className="h-3.5 w-3.5 rounded accent-[color:var(--signal)]"
                      />
                      <span className="truncate font-medium text-foreground">{node.label}</span>
                      {countBadge > 0 && (
                        <span className="mono text-[10px] text-[color:var(--ink-soft)]">
                          ({countBadge})
                        </span>
                      )}
                    </label>
                  </div>

                  {hasChildren && isExpanded && (
                    <div className="ml-5 space-y-1 border-l border-line pl-3">
                      {node.children!.map((sec) => {
                        const rawClassId = sec.id.replace("class:", "");
                        const secChecked = value.classIds.includes(rawClassId);
                        const secOpen = Boolean(expandedSections[sec.id]);
                        const hasStudents = Boolean(sec.students && sec.students.length > 0);

                        return (
                          <div key={sec.id} className="space-y-1">
                            <div className="flex items-center gap-1.5">
                              {hasStudents ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSections((p) => ({ ...p, [sec.id]: !secOpen }))
                                  }
                                  className="text-[color:var(--ink-soft)] hover:text-foreground"
                                  aria-label={`Toggle students in ${sec.label}`}
                                >
                                  {secOpen ? (
                                    <ChevronDown className="h-3 w-3" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3" />
                                  )}
                                </button>
                              ) : (
                                <span className="w-3" />
                              )}
                              <label className="flex cursor-pointer items-center gap-1.5 text-xs">
                                <input
                                  type="checkbox"
                                  checked={secChecked}
                                  onChange={() => toggleClassId(rawClassId)}
                                  className="h-3.5 w-3.5 rounded accent-[color:var(--signal)]"
                                />
                                <span>{sec.label}</span>
                                <span className="mono text-[10px] text-[color:var(--ink-soft)]">
                                  ({sec.studentCount ?? 0})
                                </span>
                              </label>
                            </div>

                            {hasStudents && secOpen && (
                              <div className="ml-5 space-y-0.5 border-l border-line pl-2.5">
                                {sec.students!.map((st) => (
                                  <label
                                    key={st.id}
                                    className="flex cursor-pointer items-center gap-1.5 py-0.5 text-[11px]"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={value.studentIds.includes(st.id)}
                                      onChange={() => toggleStudentId(st.id)}
                                      className="h-3 w-3 rounded accent-[color:var(--signal)]"
                                    />
                                    <span className="mono text-[10px] text-[color:var(--ink-soft)]">
                                      #{st.rollNo}
                                    </span>
                                    <span className="truncate">{st.fullName}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {studentModalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-[20px] border border-line bg-paper p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold">Select Individual Students</h3>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  Target specific students alongside or independent of class groups.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStudentModalOpen(false)}
                className="rounded-full p-1 hover:bg-paper-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Select
                value={modalClassFilter}
                onChange={(e) => setModalClassFilter(e.target.value)}
              >
                <option value="">All Classes</option>
                {Array.from(directory.classMap.values())
                  .sort(
                    (a, b) => a.grade.localeCompare(b.grade) || a.section.localeCompare(b.section),
                  )
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.grade === "Demo class"
                        ? `Demo class-${c.section}`
                        : `Class ${c.grade}-${c.section}`}
                    </option>
                  ))}
              </Select>
              <input
                value={modalSearch}
                onChange={(e) => setModalSearch(e.target.value)}
                placeholder="Search student name or roll..."
                className="rounded-[12px] border border-line bg-paper-2 px-3 py-2 text-sm outline-none focus:border-[color:var(--signal)]"
              />
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <GhostButton
                type="button"
                className="text-xs"
                onClick={() =>
                  onChange({
                    ...value,
                    studentIds: Array.from(
                      new Set([...value.studentIds, ...allStudentsList.map((s) => s.id)]),
                    ),
                  })
                }
              >
                Select all shown ({allStudentsList.length})
              </GhostButton>
              <GhostButton
                type="button"
                className="text-xs"
                onClick={() =>
                  onChange({
                    ...value,
                    studentIds: value.studentIds.filter(
                      (id) => !allStudentsList.some((s) => s.id === id),
                    ),
                  })
                }
              >
                Clear shown
              </GhostButton>
            </div>

            <div className="mt-3 max-h-64 overflow-y-auto rounded-[12px] border border-line bg-paper-2/40">
              {allStudentsList.length === 0 ? (
                <div className="p-6 text-center text-xs text-[color:var(--ink-soft)]">
                  No matching students.
                </div>
              ) : (
                allStudentsList.map((s) => {
                  const cls = directory.classMap.get(s.class_id);
                  const on = value.studentIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className="flex cursor-pointer items-center justify-between border-b border-line px-3.5 py-2 text-sm last:border-0 hover:bg-paper"
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggleStudentId(s.id)}
                          className="h-4 w-4 accent-[color:var(--signal)]"
                        />
                        <span className="mono text-xs text-[color:var(--ink-soft)]">
                          #{s.roll_no}
                        </span>
                        <span className="font-medium">{s.full_name}</span>
                      </span>
                      <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                        {cls ? `${cls.grade}-${cls.section}` : ""}
                      </span>
                    </label>
                  );
                })
              )}
            </div>

            <div className="mt-4 flex items-center justify-between">
              <span className="text-xs text-[color:var(--ink-soft)]">
                {value.studentIds.length} individual student
                {value.studentIds.length === 1 ? "" : "s"} selected
              </span>
              <PrimaryButton type="button" onClick={() => setStudentModalOpen(false)}>
                Done
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
