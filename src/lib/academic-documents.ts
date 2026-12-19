import {
  ACADEMIC_YEAR,
  SUBJECTS,
  getTeacherHomeworkScope,
  type Attachment,
  type HomeworkItem,
} from "@/lib/school-api";
import { hasRolePermission } from "@/lib/permissions";
import { fileVault, formatFileSize, getFileBadge } from "@/lib/storage/file-vault";
import { erpRepo } from "@/lib/storage/repository";
import type { AppRole } from "@/lib/storage/types";

export const ACADEMIC_MATERIAL_TYPES = [
  "Worksheets",
  "Project Guidelines",
  "Revision Materials",
  "Notes",
  "Study Materials",
  "Other",
] as const;

export type AcademicMaterialType = (typeof ACADEMIC_MATERIAL_TYPES)[number];

export type AcademicDocumentRecord = {
  /** Canonical deduplication key: `${homeworkId}::${attachmentKey}` */
  id: string;
  homeworkId: string;
  classId: string;
  classLabel: string;
  campusId: string;
  subject: string;
  homeworkTitle: string;
  chapter: string | null;
  teacherName: string;
  datePublished: string;
  dueDate: string | null;
  academicYear: string;
  materialType: AcademicMaterialType;
  attachment: Attachment;
  fileTypeLabel: string;
  fileSizeBytes: number;
  fileSizeLabel: string;
  extractedText: string;
};

export type AcademicDocumentsResult = {
  items: AcademicDocumentRecord[];
  subjects: string[];
  academicYears: string[];
  isStudentScope: boolean;
  classLabel: string | null;
};

const NON_SUBJECT_TIMETABLE_LABELS = new Set([
  "break",
  "lunch",
  "homeroom",
  "orientation",
  "recess",
]);

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getAttachmentCanonicalKey(att: Attachment): string {
  if (att.storageKey) return att.storageKey;
  if (att.id) return att.id;
  if (att.url?.startsWith("idb://")) return att.url.slice(6);
  return `${att.name}__${att.size ?? 0}`;
}

/**
 * Classifies an academic attachment using existing homework assignment metadata
 * (filename, topic, chapter, instructions, and extension) without inventing fields.
 */
export function classifyAcademicMaterialType(
  hw: Pick<HomeworkItem, "topic" | "chapter" | "description">,
  att: Pick<Attachment, "name" | "extension">,
): AcademicMaterialType {
  const normalizeWords = (s: string) => s.replace(/[_-]+/g, " ").toLowerCase();
  const primaryCorpus = normalizeWords([att.name, hw.topic, hw.chapter].filter(Boolean).join(" "));
  const fallbackCorpus = normalizeWords(hw.description || "");
  const ext = (att.extension || att.name.split(".").pop() || "").toLowerCase();

  const matchCorpus = (corpus: string): AcademicMaterialType | null => {
    if (
      /\b(worksheets?|practice\s*sheet|question\s*sheet|exercises?|problem\s*set|drill)\b/.test(
        corpus,
      )
    ) {
      return "Worksheets";
    }
    if (
      /\b(projects?|guidelines?|rubrics?|lab\s*reports?|practicals?|experiments?|manual)\b/.test(
        corpus,
      )
    ) {
      return "Project Guidelines";
    }
    if (
      /\b(revision|revise|sample\s*papers?|mock\s*tests?|question\s*bank|pyq|past\s*papers?|answer\s*key|solutions?)\b/.test(
        corpus,
      )
    ) {
      return "Revision Materials";
    }
    if (
      /\b(notes?|summary|summaries|handouts?|lectures?|slides?|key\s*points?|mind\s*map)\b/.test(
        corpus,
      )
    ) {
      return "Notes";
    }
    if (
      /\b(study|references?|guides?|diagrams?|charts?|readings?|passages?|chapters?|syllabus|textbook|atlas|formulae?)\b/.test(
        corpus,
      )
    ) {
      return "Study Materials";
    }
    return null;
  };

  const primaryMatch = matchCorpus(primaryCorpus);
  if (primaryMatch) return primaryMatch;
  if (ext === "ppt" || ext === "pptx" || ext === "odp") return "Notes";
  return matchCorpus(fallbackCorpus) ?? "Other";
}

function collectConfiguredSubjectsForClasses(
  classIds: Set<string>,
  academicYear?: string,
  extraSubjects: string[] = [],
): string[] {
  const db = erpRepo.getDatabase();
  const seen = new Map<string, string>();
  const yearFilter = academicYear && academicYear !== "all" ? academicYear : null;

  const addSubject = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const clean = raw.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (NON_SUBJECT_TIMETABLE_LABELS.has(lower)) return;
    if (!seen.has(lower)) seen.set(lower, clean);
  };

  for (const cls of db.tables.classes ?? []) {
    if (!classIds.has(cls.id)) continue;
    if (yearFilter && cls.academic_year && cls.academic_year !== yearFilter) continue;
    addSubject(cls.subject);
  }

  for (const ta of db.tables.teacher_assignments ?? []) {
    if (classIds.has(ta.class_id)) addSubject(ta.subject);
  }

  for (const tt of db.tables.timetables ?? []) {
    if (!classIds.has(tt.class_id)) continue;
    if (yearFilter && tt.academic_year && tt.academic_year !== yearFilter) continue;
    for (const slot of [...(tt.published_slots ?? []), ...(tt.draft_slots ?? [])]) {
      if (!slot?.is_break) addSubject(slot?.subject);
    }
  }

  for (const lp of db.tables.lesson_plans ?? []) {
    if (!classIds.has(lp.class_id)) continue;
    if (yearFilter && lp.academic_year && lp.academic_year !== yearFilter) continue;
    addSubject(lp.subject);
  }

  for (const asmt of db.tables.assessments ?? []) {
    if (classIds.has(asmt.class_id)) addSubject(asmt.subject);
  }

  for (const cw of db.tables.classwork ?? []) {
    if (classIds.has(cw.class_id)) addSubject(cw.subject);
  }

  for (const hw of db.tables.homework_items ?? []) {
    if (!classIds.has(hw.class_id)) continue;
    if (yearFilter && hw.academic_year && hw.academic_year !== yearFilter) continue;
    if (hw.status === "draft") continue;
    addSubject(hw.subject);
  }

  for (const s of extraSubjects) {
    addSubject(s);
  }

  if (seen.size === 0) {
    for (const fallback of SUBJECTS) addSubject(fallback);
  }

  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

function resolveTeacherName(
  hw: HomeworkItem,
  staffById: Map<string, string>,
  staffByUserId: Map<string, string>,
): string {
  if (hw.author_name && hw.author_name.trim()) return hw.author_name.trim();
  if (hw.staff_id && staffById.has(hw.staff_id)) return staffById.get(hw.staff_id)!;
  if (hw.author_user_id && staffByUserId.has(hw.author_user_id)) {
    return staffByUserId.get(hw.author_user_id)!;
  }
  return "Subject Teacher";
}

/**
 * Derives authorized academic documents directly from existing Homework records and
 * IndexedDB attachment metadata without duplicating files or repositories.
 */
export async function listAuthorizedAcademicDocuments(opts?: {
  userId?: string | null;
  roles?: AppRole[];
  academicYear?: string;
}): Promise<AcademicDocumentsResult> {
  const db = erpRepo.getDatabase();
  const currentUser = erpRepo.getCurrentUser();
  const userId = opts?.userId !== undefined ? opts.userId : (currentUser?.id ?? null);
  const roles = opts?.roles !== undefined ? opts.roles : userId ? erpRepo.getUserRoles(userId) : [];
  const todayIso = getTodayIsoLocal();

  const classMap = new Map<string, { campus_id: string; label: string }>();
  for (const cls of db.tables.classes ?? []) {
    const label =
      cls.grade === "Demo class"
        ? `Demo class-${cls.section}`
        : `Class ${cls.grade}-${cls.section}`;
    classMap.set(cls.id, { campus_id: cls.campus_id, label });
  }

  const staffById = new Map<string, string>();
  const staffByUserId = new Map<string, string>();
  for (const st of db.tables.staff_members ?? []) {
    if (st.id && st.full_name) staffById.set(st.id, st.full_name);
    if (st.user_id && st.full_name) staffByUserId.set(st.user_id, st.full_name);
  }

  const isAcademicStaff =
    hasRolePermission(roles, "manage_homework") ||
    hasRolePermission(roles, "view_all_branch_classes") ||
    roles.includes("campus_admin") ||
    roles.includes("ceo") ||
    roles.includes("system_admin");
  const isStudentOrParent = roles.includes("student") || roles.includes("parent");

  const normalizeHomeworkRow = (h: (typeof db.tables.homework_items)[number]): HomeworkItem => ({
    ...(h as unknown as HomeworkItem),
    assigned_date:
      h.assigned_date ||
      h.scheduled_for ||
      (typeof h.created_at === "string" && h.created_at.length >= 10
        ? h.created_at.slice(0, 10)
        : todayIso),
    academic_year: h.academic_year || ACADEMIC_YEAR,
    attachments: Array.isArray(h.attachments) ? (h.attachments as Attachment[]) : [],
  });

  let visibleHomework: HomeworkItem[] = [];
  const scopedClassIds = new Set<string>();
  let isStudentScope = true;
  let primaryClassLabel: string | null = null;

  if (!isStudentOrParent && userId && !isAcademicStaff) {
    // Non-academic roles (e.g. HR / Security) cannot view student academic materials.
    return {
      items: [],
      subjects: [],
      academicYears: [],
      isStudentScope: false,
      classLabel: null,
    };
  }

  if (!isStudentOrParent && isAcademicStaff) {
    isStudentScope = false;
    const scope = await getTeacherHomeworkScope({ userId, roles });
    const isBranchViewer =
      scope.isBranchAdmin ||
      hasRolePermission(roles, "view_all_branch_classes") ||
      roles.includes("ceo") ||
      roles.includes("system_admin");
    const branchScope = userId ? erpRepo.getAuthorizedBranchIds(userId) : [];

    for (const cls of db.tables.classes ?? []) {
      const inBranch = branchScope === null || branchScope.includes(cls.campus_id);
      if (!inBranch) continue;
      if (isBranchViewer || scope.authorizedClasses.some((ac) => ac.id === cls.id)) {
        scopedClassIds.add(cls.id);
      }
    }

    visibleHomework = (db.tables.homework_items ?? []).map(normalizeHomeworkRow).filter((h) => {
      if (!scopedClassIds.has(h.class_id)) return false;
      if (isBranchViewer) return true;
      const allowedSubjects = scope.getAuthorizedSubjectsForClass(h.class_id);
      return allowedSubjects.includes(h.subject) || Boolean(userId && h.author_user_id === userId);
    });
  } else {
    isStudentScope = true;
    const profile = userId ? erpRepo.getProfile(userId) : null;
    let student = userId
      ? ((db.tables.students ?? []).find(
          (s) =>
            s.user_id === userId || (profile?.student_id && s.admission_no === profile.student_id),
        ) ?? null)
      : null;

    if (!student && !userId) {
      student = (db.tables.students ?? []).find((s) => s.is_portal_demo) ?? null;
    }

    if (!student) {
      return {
        items: [],
        subjects: [],
        academicYears: [],
        isStudentScope: true,
        classLabel: null,
      };
    }

    const branchScope = userId ? erpRepo.getAuthorizedBranchIds(userId) : null;
    const studentClassInfo = classMap.get(student.class_id);
    if (
      userId &&
      branchScope !== null &&
      studentClassInfo &&
      !branchScope.includes(studentClassInfo.campus_id)
    ) {
      return {
        items: [],
        subjects: [],
        academicYears: [],
        isStudentScope: true,
        classLabel: null,
      };
    }

    scopedClassIds.add(student.class_id);
    primaryClassLabel = studentClassInfo?.label ?? null;

    const targetedIds = new Set(
      (db.tables.homework_targets ?? [])
        .filter((t) => t.student_id === student.id)
        .map((t) => t.homework_id),
    );

    visibleHomework = (db.tables.homework_items ?? []).map(normalizeHomeworkRow).filter((h) => {
      if (h.class_id !== student.class_id) return false;
      if (h.status === "draft") return false;
      if (h.status === "scheduled" && h.scheduled_for && h.scheduled_for > todayIso) return false;
      // Retain past-due and historical academic-year homework materials for the student's context.
      return h.assign_all || targetedIds.has(h.id);
    });
  }

  // Deduplicate homework rows by ID before expanding attachments
  const uniqueHomeworkMap = new Map<string, HomeworkItem>();
  for (const h of visibleHomework) {
    if (!uniqueHomeworkMap.has(h.id)) uniqueHomeworkMap.set(h.id, h);
  }
  const uniqueHomework = Array.from(uniqueHomeworkMap.values());

  const allAttachments = uniqueHomework.flatMap((h) => h.attachments ?? []);
  const textMap = allAttachments.length
    ? await fileVault.getSearchableTextMap(allAttachments)
    : new Map<string, string>();

  const yearSet = new Set<string>([ACADEMIC_YEAR]);
  const records: AcademicDocumentRecord[] = [];
  const seenRecordIds = new Set<string>();

  for (const hw of uniqueHomework) {
    const year = hw.academic_year || ACADEMIC_YEAR;
    yearSet.add(year);
    if (!hw.attachments.length) continue;

    const clsInfo = classMap.get(hw.class_id);
    const subject = hw.subject.trim();
    const homeworkTitle = hw.topic?.trim() || hw.chapter?.trim() || `${subject} Homework`;
    const teacherName = resolveTeacherName(hw, staffById, staffByUserId);
    const datePublished =
      hw.assigned_date ||
      hw.scheduled_for ||
      (typeof hw.created_at === "string" ? hw.created_at.slice(0, 10) : todayIso);

    for (const att of hw.attachments) {
      const attKey = getAttachmentCanonicalKey(att);
      const docId = `${hw.id}::${attKey}`;
      if (seenRecordIds.has(docId)) continue;
      seenRecordIds.add(docId);

      const lookupKey = att.storageKey || (att.url?.startsWith("idb://") ? att.url.slice(6) : "");
      const extractedText = lookupKey ? (textMap.get(lookupKey) ?? "") : "";

      records.push({
        id: docId,
        homeworkId: hw.id,
        classId: hw.class_id,
        classLabel: clsInfo?.label ?? "Class",
        campusId: clsInfo?.campus_id ?? "",
        subject,
        homeworkTitle,
        chapter: hw.chapter?.trim() || null,
        teacherName,
        datePublished,
        dueDate: hw.due_date ?? null,
        academicYear: year,
        materialType: classifyAcademicMaterialType(hw, att),
        attachment: att,
        fileTypeLabel: getFileBadge(att),
        fileSizeBytes: att.size ?? 0,
        fileSizeLabel: formatFileSize(att.size),
        extractedText,
      });
    }
  }

  records.sort(
    (a, b) =>
      b.datePublished.localeCompare(a.datePublished) ||
      a.subject.localeCompare(b.subject) ||
      a.attachment.name.localeCompare(b.attachment.name),
  );

  const selectedYear = opts?.academicYear;
  const yearFiltered =
    selectedYear && selectedYear !== "all"
      ? records.filter((r) => r.academicYear === selectedYear)
      : records;

  const subjects = collectConfiguredSubjectsForClasses(
    scopedClassIds,
    selectedYear,
    yearFiltered.map((r) => r.subject),
  );

  const academicYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  return {
    items: yearFiltered,
    subjects,
    academicYears,
    isStudentScope,
    classLabel: primaryClassLabel,
  };
}
