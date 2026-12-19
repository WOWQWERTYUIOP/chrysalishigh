import { escapeHtml, sanitizeRichTextHtml, stripHtmlSafe } from "@/lib/html-sanitizer";
import { hasRolePermission } from "@/lib/permissions";
import { erpRepo } from "@/lib/storage/repository";
import { makeUuid } from "@/lib/storage/seed";
import type {
  AppRole,
  NoticeEditLog,
  NoticeStatus,
  NoticeTemplate,
  NoticeType,
  StoredAttachmentMeta,
} from "@/lib/storage/types";

export interface NoticeActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

function resolveNoticeActor(actor?: NoticeActorContext, fallbackAuthorId?: string | null) {
  const userId = actor?.userId ?? fallbackAuthorId ?? erpRepo.getCurrentUser()?.id ?? null;
  if (!userId) {
    throw new Error("Authentication required for notice operations.");
  }
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  return { userId, roles };
}

export const ACADEMIC_GROUP_CATALOG = [
  "Admission Carry Forward (2021-2022)",
  "Admission Carry Forward (2023-24)",
  "Alumni-CurrentYear",
  "Promotion in Process (2026-27)",
  "Promotion in Process (22-23)",
  "Promotion in process (2021-22)",
  "Inter School Branch Transfer",
] as const;

export const INSTITUTION_GROUP_CATALOG = [
  "Institute",
  "Institute-2027",
  "Institute-2028",
  "General",
  "Demo class",
  "Oasis Student Group",
] as const;

export const STAFF_GROUP_CATALOG = [
  { id: "staff_group:Teachers", label: "Teachers" },
  { id: "staff_group:Staff", label: "Staff" },
  { id: "staff_group:Principals", label: "Principals" },
  { id: "staff_group:School Admins", label: "School Admins" },
  { id: "staff_group:Self", label: "Self" },
] as const;

export const ACTIVITY_GROUP_CATALOG = [
  "Basketball",
  "Cricket",
  "Chess",
  "Skating",
  "Swimming",
  "Yoga",
  "Dance",
  "Music",
  "Theatre",
  "Martial Arts",
] as const;

export const TRANSPORT_ROUTE_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export type RecipientCategoryKey =
  "classes" | "academic" | "institution" | "staff" | "activities" | "transport";

export interface RecipientChildNode {
  id: string; // e.g. "class:<id>" or "student:<id>"
  label: string;
  studentCount?: number;
  students?: { id: string; fullName: string; rollNo: number; classId: string }[];
}

export interface RecipientNode {
  id: string; // e.g. "grade_group:Class I", "academic:...", "activity:Cricket", "transport:R-4:PICK-UP"
  category: RecipientCategoryKey;
  label: string;
  classIds: string[];
  studentIds: string[];
  staffIds: string[];
  children?: RecipientChildNode[];
}

export interface RecipientDirectory {
  allNodes: RecipientNode[];
  byCategory: Record<RecipientCategoryKey, RecipientNode[]>;
  studentMap: Map<string, { id: string; full_name: string; class_id: string; roll_no: number }>;
  classMap: Map<string, { id: string; grade: string; section: string }>;
  staffMap: Map<string, { id: string; full_name: string; role: string }>;
}

/**
 * Dynamically builds the multi-category recipient directory from the live database,
 * organizing Class I–X + Academic Year variants, Academic/Institution/Staff/Activity/Transport groups
 * cleanly without duplicates or typos while keeping real expandable sections & students.
 */
export function buildRecipientDirectory(opts: {
  branchId?: string | null;
  userId?: string | null;
  lockedClassIds?: string[];
}): RecipientDirectory {
  const db = erpRepo.getDatabase();
  const actorId = opts.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  const branchScope = actorId ? erpRepo.getAuthorizedBranchIds(actorId) : [];
  const branchFilter = opts.branchId && opts.branchId !== "all" ? opts.branchId : null;

  const allBranchClasses = db.tables.classes.filter((c) => {
    if (branchFilter && c.campus_id !== branchFilter) return false;
    if (branchScope !== null && !branchScope.includes(c.campus_id)) return false;
    if (opts.lockedClassIds?.length && !opts.lockedClassIds.includes(c.id)) return false;
    return true;
  });

  const classMap = new Map(
    allBranchClasses.map((c) => [c.id, { id: c.id, grade: c.grade, section: c.section }]),
  );

  const students = db.tables.students.filter((s) => {
    if (s.status && s.status !== "active") return false;
    if (opts.lockedClassIds?.length && !opts.lockedClassIds.includes(s.class_id)) return false;
    const sBranch =
      s.campus_id ?? db.tables.classes.find((c) => c.id === s.class_id)?.campus_id ?? null;
    if (branchFilter && sBranch !== branchFilter) return false;
    if (branchScope !== null && sBranch && !branchScope.includes(sBranch)) return false;
    return true;
  });

  const studentMap = new Map(
    students.map((s) => [
      s.id,
      { id: s.id, full_name: s.full_name, class_id: s.class_id, roll_no: s.roll_no },
    ]),
  );

  const staff = db.tables.staff_members.filter((m) => {
    if (m.status === "inactive") return false;
    if (branchFilter && m.campus_id !== branchFilter) return false;
    if (branchScope !== null && !branchScope.includes(m.campus_id)) return false;
    return true;
  });
  const staffMap = new Map(
    staff.map((m) => [m.id, { id: m.id, full_name: m.full_name, role: m.role }]),
  );

  const nodes: RecipientNode[] = [];

  // 1. Classes (Roman I..X + Demo class + Future academic-year planning variants)
  const gradeOrder = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "Demo class"];
  const presentGrades = Array.from(
    new Set([...gradeOrder, ...allBranchClasses.map((c) => c.grade)]),
  );

  for (const grade of presentGrades) {
    const sections = allBranchClasses
      .filter((c) => c.grade === grade)
      .sort((a, b) => a.section.localeCompare(b.section));
    if (opts.lockedClassIds?.length && sections.length === 0) continue;

    const gradeStudents = students.filter((s) => sections.some((c) => c.id === s.class_id));
    const displayLabel = grade === "Demo class" ? "Demo class" : `Class ${grade}`;

    nodes.push({
      id: `grade:${grade}`,
      category: "classes",
      label: displayLabel,
      classIds: sections.map((c) => c.id),
      studentIds: gradeStudents.map((s) => s.id),
      staffIds: [],
      children: sections.map((sec) => {
        const secStudents = students
          .filter((s) => s.class_id === sec.id)
          .sort((a, b) => a.roll_no - b.roll_no);
        return {
          id: `class:${sec.id}`,
          label:
            grade === "Demo class"
              ? `Demo class-${sec.section}`
              : `Class ${sec.grade}-${sec.section}`,
          studentCount: secStudents.length,
          students: secStudents.map((s) => ({
            id: s.id,
            fullName: s.full_name,
            rollNo: s.roll_no,
            classId: s.class_id,
          })),
        };
      }),
    });

    if (!opts.lockedClassIds?.length && grade !== "Demo class") {
      nodes.push({
        id: `grade_future:${grade}:2027-28`,
        category: "classes",
        label: `Class ${grade} (2027-28)`,
        classIds: [],
        studentIds: [],
        staffIds: [],
      });
    }
  }

  if (!opts.lockedClassIds?.length) {
    nodes.push({
      id: "grade_variant:Class X-2026",
      category: "classes",
      label: "Class X-2026",
      classIds: allBranchClasses.filter((c) => c.grade === "X").map((c) => c.id),
      studentIds: students
        .filter((s) => allBranchClasses.some((c) => c.id === s.class_id && c.grade === "X"))
        .map((s) => s.id),
      staffIds: [],
    });

    // 2. Academic Groups
    for (const grp of ACADEMIC_GROUP_CATALOG) {
      const matched = students.filter(
        (s) => (s.academic_group ?? "").toLowerCase() === grp.toLowerCase(),
      );
      nodes.push({
        id: `academic:${grp}`,
        category: "academic",
        label: grp,
        classIds: [],
        studentIds: matched.map((s) => s.id),
        staffIds: [],
      });
    }

    // 3. Institution Groups
    for (const grp of INSTITUTION_GROUP_CATALOG) {
      const matched =
        grp === "Institute"
          ? students
          : students.filter((s) => (s.academic_group ?? "").toLowerCase() === grp.toLowerCase());
      nodes.push({
        id: `institution:${grp}`,
        category: "institution",
        label: grp,
        classIds: grp === "Institute" ? allBranchClasses.map((c) => c.id) : [],
        studentIds: matched.map((s) => s.id),
        staffIds: grp === "Institute" ? staff.map((m) => m.id) : [],
      });
    }

    // 4. Staff Groups (no duplicate Self!)
    for (const sg of STAFF_GROUP_CATALOG) {
      let matchedStaff = staff;
      if (sg.id === "staff_group:Teachers") {
        matchedStaff = staff.filter((m) => m.role === "teacher");
      } else if (sg.id === "staff_group:School Admins" || sg.id === "staff_group:Principals") {
        matchedStaff = staff.filter((m) => m.role === "campus_admin" || m.role === "system_admin");
      } else if (sg.id === "staff_group:Self") {
        matchedStaff = staff.filter((m) => m.user_id === opts.userId);
      }
      nodes.push({
        id: sg.id,
        category: "staff",
        label: sg.label,
        classIds: [],
        studentIds: [],
        staffIds: matchedStaff.map((m) => m.id),
      });
    }

    // 5. Activities
    for (const act of ACTIVITY_GROUP_CATALOG) {
      const matched = students.filter((s) => (s.activities ?? []).includes(act));
      nodes.push({
        id: `activity:${act}`,
        category: "activities",
        label: act,
        classIds: [],
        studentIds: matched.map((s) => s.id),
        staffIds: [],
      });
    }

    // 6. Transport Groups (Cleanly normalized R-1 to R-12 Drop & Pick-Up without duplicates/typos)
    for (const num of TRANSPORT_ROUTE_NUMBERS) {
      const routeCode = `R-${num}`;
      const dropStudents = students.filter(
        (s) =>
          s.transport_route === routeCode &&
          (s.transport_mode === "Drop" || s.transport_mode === "Both"),
      );
      const pickupStudents = students.filter(
        (s) =>
          s.transport_route === routeCode &&
          (s.transport_mode === "Pickup" || s.transport_mode === "Both"),
      );
      nodes.push({
        id: `transport:${routeCode}:DROP`,
        category: "transport",
        label: `${routeCode} DROP`,
        classIds: [],
        studentIds: dropStudents.map((s) => s.id),
        staffIds: [],
      });
      nodes.push({
        id: `transport:${routeCode}:PICK-UP`,
        category: "transport",
        label: `${routeCode} PICK-UP`,
        classIds: [],
        studentIds: pickupStudents.map((s) => s.id),
        staffIds: [],
      });
    }
  }

  return {
    allNodes: nodes,
    byCategory: {
      classes: nodes.filter((n) => n.category === "classes"),
      academic: nodes.filter((n) => n.category === "academic"),
      institution: nodes.filter((n) => n.category === "institution"),
      staff: nodes.filter((n) => n.category === "staff"),
      activities: nodes.filter((n) => n.category === "activities"),
      transport: nodes.filter((n) => n.category === "transport"),
    },
    studentMap,
    classMap,
    staffMap,
  };
}

export interface DeduplicatedRecipientResolution {
  uniqueStudentIds: string[];
  uniqueClassIds: string[];
  uniqueStaffIds: string[];
  selectedLabels: { id: string; label: string }[];
  totalUniquePeople: number;
  scope: "school" | "class" | "students";
}

/**
 * Resolves any combination of selected group IDs, class IDs, and individual student IDs
 * into a deduplicated set of recipients so overlapping picks never double-count.
 */
export function resolveDeduplicatedRecipients(
  dir: RecipientDirectory,
  selection: {
    groupNodeIds: string[];
    classIds: string[];
    studentIds: string[];
  },
): DeduplicatedRecipientResolution {
  const uniqueStudents = new Set<string>(selection.studentIds);
  const uniqueClasses = new Set<string>(selection.classIds);
  const uniqueStaff = new Set<string>();
  const labels: { id: string; label: string }[] = [];

  for (const nodeId of selection.groupNodeIds) {
    const node = dir.allNodes.find((n) => n.id === nodeId);
    if (!node) continue;
    labels.push({ id: nodeId, label: node.label });
    for (const cid of node.classIds) uniqueClasses.add(cid);
    for (const sid of node.studentIds) uniqueStudents.add(sid);
    for (const stid of node.staffIds) uniqueStaff.add(stid);
  }

  for (const cid of selection.classIds) {
    const cls = dir.classMap.get(cid);
    if (cls) {
      labels.push({
        id: `class:${cid}`,
        label:
          cls.grade === "Demo class"
            ? `Demo class-${cls.section}`
            : `Class ${cls.grade}-${cls.section}`,
      });
    }
    for (const s of dir.studentMap.values()) {
      if (s.class_id === cid) uniqueStudents.add(s.id);
    }
  }

  for (const sid of selection.studentIds) {
    const st = dir.studentMap.get(sid);
    if (st) {
      labels.push({ id: `student:${sid}`, label: st.full_name });
    }
  }

  const isWholeSchool =
    selection.groupNodeIds.includes("institution:Institute") ||
    selection.groupNodeIds.includes("institution:General");

  const scope: "school" | "class" | "students" = isWholeSchool
    ? "school"
    : uniqueClasses.size > 0
      ? "class"
      : "students";

  return {
    uniqueStudentIds: Array.from(uniqueStudents),
    uniqueClassIds: Array.from(uniqueClasses),
    uniqueStaffIds: Array.from(uniqueStaff),
    selectedLabels: labels,
    totalUniquePeople: uniqueStudents.size + uniqueStaff.size,
    scope,
  };
}

/* ---------------- Enhanced Notice CRUD, Drafts, Templates & History ---------------- */

export interface ExtendedNotice {
  id: string;
  campus_id?: string;
  title: string;
  body: string | null;
  details_html?: string | null;
  notice_type?: NoticeType;
  status?: NoticeStatus;
  scope: "school" | "class" | "students";
  class_ids: string[];
  student_ids: string[];
  recipient_groups?: string[];
  recipient_labels?: string[];
  unique_recipient_count?: number;
  attachments: StoredAttachmentMeta[];
  author_name: string | null;
  author_role: string;
  author_id?: string | null;
  scheduled_for: string | null;
  published_at: string | null;
  expires_at?: string | null;
  pinned: boolean;
  edit_history?: NoticeEditLog[];
  acknowledged_by?: string[];
  created_at: string;
  updated_at?: string;
}

export function listExtendedNotices(opts?: {
  userId?: string | null;
  roles?: AppRole[];
  branchId?: string | null;
}): ExtendedNotice[] {
  const db = erpRepo.getDatabase();
  const actorId = opts?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  const branchScope = actorId ? erpRepo.getAuthorizedBranchIds(actorId) : null;
  const branchFilter = opts?.branchId && opts.branchId !== "all" ? opts.branchId : null;

  return (db.tables.notice_items as ExtendedNotice[])
    .filter((n) => {
      if (branchFilter && n.campus_id && n.campus_id !== branchFilter) return false;
      if (actorId && branchScope !== null && n.campus_id && !branchScope.includes(n.campus_id)) {
        return false;
      }
      return true;
    })
    .map((n) => ({
      ...n,
      details_html: n.details_html ? sanitizeRichTextHtml(n.details_html) : n.details_html,
      notice_type: n.notice_type ?? "normal",
      status: n.status ?? "published",
      recipient_groups: n.recipient_groups ?? [],
      recipient_labels: n.recipient_labels ?? [],
      edit_history: n.edit_history ?? [],
      acknowledged_by: n.acknowledged_by ?? [],
    }));
}

export function saveExtendedNotice(input: {
  id?: string;
  campus_id?: string;
  title: string;
  body: string;
  details_html: string;
  notice_type: NoticeType;
  status: NoticeStatus;
  scope: "school" | "class" | "students";
  class_ids: string[];
  student_ids: string[];
  recipient_groups: string[];
  recipient_labels: string[];
  unique_recipient_count: number;
  attachments: StoredAttachmentMeta[];
  author_name: string;
  author_role: string;
  author_id?: string | null;
  expires_at?: string | null;
  pinned?: boolean;
  editNote?: string;
  actor?: NoticeActorContext;
}): ExtendedNotice {
  const actor = resolveNoticeActor(input.actor, input.author_id);
  if (!hasRolePermission(actor.roles, "create_notices")) {
    throw new Error(
      "Permission denied: creating or updating notices requires create_notices permission.",
    );
  }
  if (
    (input.scope === "school" || input.notice_type === "sms") &&
    !hasRolePermission(actor.roles, "publish_school_notices")
  ) {
    throw new Error(
      "Permission denied: institution-wide and SMS notices require publish_school_notices permission.",
    );
  }

  const dbSnapshot = erpRepo.getDatabase();
  const explicitBranch = input.campus_id && input.campus_id !== "all" ? input.campus_id : undefined;
  if (explicitBranch && !erpRepo.canAccessBranch(actor.userId, explicitBranch)) {
    throw new Error("Cross-branch notice creation denied.");
  }

  if (input.id) {
    const existingNotice = (dbSnapshot.tables.notice_items as ExtendedNotice[]).find(
      (n) => n.id === input.id,
    );
    if (
      existingNotice?.campus_id &&
      !erpRepo.canAccessBranch(actor.userId, existingNotice.campus_id)
    ) {
      throw new Error("Cross-branch notice modification denied.");
    }
  }

  const canAllBranchClasses = hasRolePermission(actor.roles, "view_all_branch_classes");
  const assignedClassIds = new Set(
    dbSnapshot.tables.teacher_assignments
      .filter((ta) => ta.teacher_id === actor.userId)
      .map((ta) => ta.class_id as string),
  );
  for (const cls of dbSnapshot.tables.classes) {
    if (cls.class_teacher_id === actor.userId) assignedClassIds.add(cls.id);
  }

  for (const cid of input.class_ids) {
    const cls = dbSnapshot.tables.classes.find((c) => c.id === cid);
    if (!cls) throw new Error("One or more target classes do not exist.");
    if (!erpRepo.canAccessBranch(actor.userId, cls.campus_id)) {
      throw new Error("Cross-branch class notice target denied.");
    }
    if (!canAllBranchClasses && !assignedClassIds.has(cid)) {
      throw new Error("Teachers without branch-wide access may only target assigned classes.");
    }
  }

  const accessible = erpRepo.getAccessibleBranches(actor.userId);
  const resolvedCampusId = explicitBranch ?? accessible[0]?.id;

  const cleanDetailsHtml =
    input.notice_type === "sms"
      ? `<p>${escapeHtml(input.body.trim())}</p>`
      : sanitizeRichTextHtml(input.details_html);
  const cleanBody = input.body.trim() || stripHtmlSafe(cleanDetailsHtml);

  const now = new Date().toISOString();
  let savedRow!: ExtendedNotice;

  erpRepo.updateDatabase((db) => {
    const list = db.tables.notice_items as ExtendedNotice[];
    const idx = input.id ? list.findIndex((n) => n.id === input.id) : -1;
    const prev = idx >= 0 ? list[idx] : null;
    const history: NoticeEditLog[] = [...(prev?.edit_history ?? [])];
    if (prev) {
      history.push({
        edited_at: now,
        edited_by: input.author_name,
        note:
          input.editNote ||
          (prev.status === "draft" && input.status === "published"
            ? "Published from Draft"
            : `Updated (${input.status})`),
      });
    }

    savedRow = {
      id: prev?.id ?? makeUuid(),
      campus_id: explicitBranch ?? prev?.campus_id ?? resolvedCampusId,
      title: input.title.trim(),
      body: cleanBody,
      details_html: cleanDetailsHtml,
      notice_type: input.notice_type,
      status: input.status,
      scope: input.scope,
      class_ids: input.class_ids,
      student_ids: input.student_ids,
      recipient_groups: input.recipient_groups,
      recipient_labels: input.recipient_labels,
      unique_recipient_count: input.unique_recipient_count,
      attachments: input.attachments,
      author_name: input.author_name,
      author_role: input.author_role,
      author_id: actor.userId,
      scheduled_for: null,
      published_at:
        input.status === "published" ? (prev?.published_at ?? now) : (prev?.published_at ?? null),
      expires_at: input.expires_at !== undefined ? input.expires_at : (prev?.expires_at ?? null),
      pinned: Boolean(input.pinned),
      edit_history: history,
      acknowledged_by: prev?.acknowledged_by ?? [],
      created_at: prev?.created_at ?? now,
      updated_at: now,
    };

    if (idx >= 0) list[idx] = savedRow;
    else list.unshift(savedRow);

    if (input.status === "published") {
      const hasStudentAudience =
        savedRow.scope === "school" ||
        savedRow.class_ids.length > 0 ||
        savedRow.student_ids.length > 0 ||
        !(savedRow.recipient_groups ?? []).every((g) => g.startsWith("staff_group:"));
      const targetRoles: AppRole[] = hasStudentAudience
        ? ["student", "parent", "teacher", "campus_admin", "system_admin"]
        : ["teacher", "campus_admin", "system_admin"];

      db.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: savedRow.campus_id ?? null,
        user_id: null,
        target_roles: targetRoles,
        category: "notice",
        title: `Notice Published: ${savedRow.title}`,
        message: `${savedRow.author_name} · ${savedRow.recipient_labels?.slice(0, 3).join(", ") || savedRow.scope}`,
        link_to: "/noticeboard",
        entity_id: savedRow.id,
        read_by: [],
        created_at: now,
      });
    }
  });

  return savedRow;
}

export function withdrawNotice(id: string, actorName: string, actorCtx?: NoticeActorContext) {
  const actor = resolveNoticeActor(actorCtx);
  if (!hasRolePermission(actor.roles, "create_notices")) {
    throw new Error("Permission denied: withdrawing notices requires create_notices permission.");
  }
  const now = new Date().toISOString();
  erpRepo.updateDatabase((db) => {
    const list = db.tables.notice_items as ExtendedNotice[];
    const n = list.find((x) => x.id === id);
    if (!n) throw new Error("Notice not found.");
    if (n.campus_id && !erpRepo.canAccessBranch(actor.userId, n.campus_id)) {
      throw new Error("Cross-branch notice withdrawal denied.");
    }
    n.status = "withdrawn";
    n.updated_at = now;
    n.edit_history = [
      ...(n.edit_history ?? []),
      { edited_at: now, edited_by: actorName, note: "Notice withdrawn from feed" },
    ];
  });
}

export function acknowledgeNotice(id: string, userId: string, actorCtx?: NoticeActorContext) {
  const actorId = actorCtx?.userId ?? erpRepo.getCurrentUser()?.id ?? null;
  if (!actorId) {
    throw new Error("Authentication required to acknowledge notices.");
  }
  if (
    actorId !== userId &&
    !hasRolePermission(actorCtx?.roles ?? erpRepo.getUserRoles(actorId), "create_notices")
  ) {
    throw new Error("Cannot acknowledge notices on behalf of another user.");
  }
  erpRepo.updateDatabase((db) => {
    const list = db.tables.notice_items as ExtendedNotice[];
    const n = list.find((x) => x.id === id);
    if (!n) return;
    if (n.campus_id && !erpRepo.canAccessBranch(actorId, n.campus_id)) {
      throw new Error("Cross-branch notice access denied.");
    }
    n.acknowledged_by = n.acknowledged_by ?? [];
    if (!n.acknowledged_by.includes(userId)) {
      n.acknowledged_by.push(userId);
    }
  });
}

export function listNoticeTemplates(): NoticeTemplate[] {
  const db = erpRepo.getDatabase();
  return (db.tables.notice_templates ?? []).map((t) => ({
    ...t,
    details_html: sanitizeRichTextHtml(t.details_html),
  }));
}

export function saveNoticeTemplate(input: {
  name: string;
  notice_type: NoticeType;
  summary: string;
  details_html: string;
  created_by: string;
  actor?: NoticeActorContext;
}): NoticeTemplate {
  const actor = resolveNoticeActor(input.actor);
  if (!hasRolePermission(actor.roles, "create_notices")) {
    throw new Error(
      "Permission denied: saving notice templates requires create_notices permission.",
    );
  }
  const tpl: NoticeTemplate = {
    id: makeUuid(),
    name: input.name.trim(),
    notice_type: input.notice_type,
    summary: input.summary.trim(),
    details_html: sanitizeRichTextHtml(input.details_html),
    created_by: input.created_by,
    created_at: new Date().toISOString(),
  };
  erpRepo.updateDatabase((db) => {
    db.tables.notice_templates.unshift(tpl);
  });
  return tpl;
}

export function stripHtml(html: string): string {
  return stripHtmlSafe(html);
}
