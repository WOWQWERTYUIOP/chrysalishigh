import { hasRolePermission } from "@/lib/permissions";
import { fileVault } from "@/lib/storage/file-vault";
import { erpRepo } from "@/lib/storage/repository";
import type {
  AppRole,
  SchoolDocumentAccessLog,
  SchoolDocumentCategory,
  SchoolDocumentRecord,
  SchoolDocumentStatus,
  SchoolDocumentVisibility,
  StoredAttachmentMeta,
} from "@/lib/storage/types";

export const SCHOOL_DOCUMENT_CATEGORIES: SchoolDocumentCategory[] = [
  "Examination Portions",
  "Timetables",
  "Academic Calendars",
  "Circulars",
  "Holiday Lists",
  "School Notices",
  "Admission Information",
  "Policies",
  "General Publications",
];

export interface SchoolDocActorContext {
  userId?: string | null;
  roles?: AppRole[];
}

function makeUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function makeEtag(docId: string, version: number): string {
  return `W/"${docId.slice(0, 8)}-v${version}-${Date.now().toString(36)}"`;
}

function resolveDocActor(
  actor: SchoolDocActorContext | undefined,
  permission:
    | "doc_upload"
    | "doc_edit_metadata"
    | "doc_publish_public"
    | "doc_manage_versions"
    | "doc_unpublish"
    | "doc_view_restricted",
  branchIds: string[],
) {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) throw new Error("Authentication required for School Documents management.");
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  if (!hasRolePermission(roles, permission)) {
    throw new Error(`Forbidden: missing permission '${permission}'.`);
  }
  const hasAllBranchScope = roles.includes("system_admin") || roles.includes("ceo");
  if (branchIds.length > 0 && !hasAllBranchScope) {
    for (const branchId of branchIds) {
      if (!erpRepo.canAccessBranch(userId, branchId)) {
        throw new Error(`Forbidden: cannot manage documents for campus '${branchId}'.`);
      }
    }
  }
  const profile = erpRepo.getDatabase().tables.profiles.find((p) => p.id === userId);
  return {
    userId,
    roles,
    primaryRole: roles[0] ?? "campus_admin",
    actorName: profile?.full_name ?? "Staff Member",
  };
}

export function toDocumentSlug(raw: string): string {
  const normalized = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 72);
  return normalized || `school-doc-${Date.now().toString(36)}`;
}

export function ensureUniqueDocumentSlug(rawSlug: string, excludeDocId?: string): string {
  const base = toDocumentSlug(rawSlug);
  const existing = new Set(
    (erpRepo.getDatabase().tables.school_documents ?? [])
      .filter((d) => d.id !== excludeDocId)
      .map((d) => d.slug.toLowerCase()),
  );
  if (!existing.has(base)) return base;
  let counter = 2;
  while (existing.has(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

export function buildPublicDocumentPath(slug: string): string {
  return `/public/documents/${encodeURIComponent(slug)}`;
}

export async function validatePdfFile(file: File): Promise<Uint8Array> {
  if (!file) throw new Error("Please select a PDF file to upload.");
  const lower = file.name.toLowerCase();
  if (!lower.endsWith(".pdf") && file.type !== "application/pdf") {
    throw new Error("Only PDF (.pdf) documents are supported for School Publications.");
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.byteLength < 8) {
    throw new Error("Uploaded PDF file appears empty or corrupted.");
  }
  // Verify %PDF- header within first 1024 bytes
  const headerProbe = new TextDecoder("ascii").decode(buf.slice(0, Math.min(1024, buf.byteLength)));
  if (!headerProbe.includes("%PDF-")) {
    throw new Error("File content does not match a valid PDF header (%PDF-).");
  }
  return buf;
}

export async function uploadSchoolDocument(
  input: {
    title: string;
    slug?: string;
    description?: string;
    category: SchoolDocumentCategory;
    academicYear: string;
    branchIds?: string[];
    grades?: string[];
    visibility: SchoolDocumentVisibility;
    restrictedRoles?: AppRole[];
    restrictedUserIds?: string[];
    tags?: string[];
    publicationDate?: string;
    expiryDate?: string | null;
    publishImmediately?: boolean;
    file: File;
    changeNote?: string;
  },
  actor?: SchoolDocActorContext,
): Promise<SchoolDocumentRecord> {
  const branchIds = (input.branchIds ?? []).filter(Boolean);
  const resolved = resolveDocActor(actor, "doc_upload", branchIds);
  if (input.publishImmediately && input.visibility === "public") {
    resolveDocActor(actor, "doc_publish_public", branchIds);
  }
  if (!input.title.trim()) throw new Error("Document title is required.");

  await validatePdfFile(input.file);
  const attachment = await fileVault.saveFile(input.file, "school-documents");

  const docId = makeUuid();
  const slug = ensureUniqueDocumentSlug(input.slug?.trim() || input.title);
  const now = new Date().toISOString();
  const status: SchoolDocumentStatus = input.publishImmediately ? "published" : "draft";

  const record: SchoolDocumentRecord = {
    id: docId,
    slug,
    title: input.title.trim(),
    description: input.description?.trim() ?? "",
    category: input.category,
    academic_year: input.academicYear.trim() || "2026-27",
    branch_ids: branchIds,
    grades: (input.grades ?? []).filter(Boolean),
    visibility: input.visibility,
    restricted_roles: input.visibility === "restricted" ? (input.restrictedRoles ?? []) : [],
    restricted_user_ids: input.visibility === "restricted" ? (input.restrictedUserIds ?? []) : [],
    tags: (input.tags ?? []).map((t) => t.trim()).filter(Boolean),
    publication_date: input.publicationDate?.trim() || now.slice(0, 10),
    expiry_date: input.expiryDate?.trim() || null,
    status,
    current_version: 1,
    current_attachment: attachment,
    version_history: [
      {
        version: 1,
        attachment,
        uploaded_by_user_id: resolved.userId,
        uploaded_by_name: resolved.actorName,
        uploaded_at: now,
        change_note: input.changeNote?.trim() || "Initial upload",
      },
    ],
    cache_etag: makeEtag(docId, 1),
    created_by_user_id: resolved.userId,
    created_by_name: resolved.actorName,
    published_at: status === "published" ? now : null,
    unpublished_at: null,
    created_at: now,
    updated_at: now,
  };

  erpRepo.updateDatabase((db) => {
    db.tables.school_documents.unshift(record);
    if (
      status === "published" &&
      (record.visibility === "public" || record.visibility === "school_community")
    ) {
      db.tables.notifications.unshift({
        id: makeUuid(),
        branch_id: record.branch_ids[0] ?? null,
        user_id: null,
        target_roles: ["student", "parent", "teacher", "campus_admin"],
        category: "document",
        title: `New School Document: ${record.title}`,
        message: `${record.category} (${record.academic_year}) has been published.`,
        link_to:
          record.visibility === "public" ? buildPublicDocumentPath(record.slug) : "/documents",
        entity_id: record.id,
        read_by: [],
        created_at: now,
      });
    }
  });

  erpRepo.recordAuditLog({
    branch_id: branchIds[0] ?? null,
    module: "school_documents",
    entity_type: "school_document",
    entity_id: record.id,
    action: status === "published" ? "document_uploaded_and_published" : "document_uploaded",
    summary: `Uploaded "${record.title}" (v1, ${record.visibility}, slug /${record.slug}).`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return record;
}

export function updateSchoolDocumentMetadata(
  docId: string,
  patch: {
    title?: string;
    slug?: string;
    description?: string;
    category?: SchoolDocumentCategory;
    academicYear?: string;
    branchIds?: string[];
    grades?: string[];
    visibility?: SchoolDocumentVisibility;
    restrictedRoles?: AppRole[];
    restrictedUserIds?: string[];
    tags?: string[];
    publicationDate?: string;
    expiryDate?: string | null;
  },
  actor?: SchoolDocActorContext,
): SchoolDocumentRecord {
  const existing = erpRepo.getDatabase().tables.school_documents.find((d) => d.id === docId);
  if (!existing) throw new Error("School document not found.");

  const nextBranches = patch.branchIds ?? existing.branch_ids;
  const resolved = resolveDocActor(actor, "doc_edit_metadata", nextBranches);
  if (patch.visibility === "public" && existing.status === "published") {
    resolveDocActor(actor, "doc_publish_public", nextBranches);
  }

  const nextSlug =
    patch.slug !== undefined && patch.slug.trim()
      ? ensureUniqueDocumentSlug(patch.slug, docId)
      : existing.slug;
  const now = new Date().toISOString();

  let updated!: SchoolDocumentRecord;
  erpRepo.updateDatabase((db) => {
    const target = db.tables.school_documents.find((d) => d.id === docId)!;
    if (patch.title !== undefined) {
      if (!patch.title.trim()) throw new Error("Document title cannot be empty.");
      target.title = patch.title.trim();
    }
    target.slug = nextSlug;
    if (patch.description !== undefined) target.description = patch.description.trim();
    if (patch.category !== undefined) target.category = patch.category;
    if (patch.academicYear !== undefined) target.academic_year = patch.academicYear.trim();
    if (patch.branchIds !== undefined) target.branch_ids = patch.branchIds.filter(Boolean);
    if (patch.grades !== undefined) target.grades = patch.grades.filter(Boolean);
    if (patch.visibility !== undefined) target.visibility = patch.visibility;
    if (patch.restrictedRoles !== undefined) target.restricted_roles = patch.restrictedRoles;
    if (patch.restrictedUserIds !== undefined) target.restricted_user_ids = patch.restrictedUserIds;
    if (patch.tags !== undefined) target.tags = patch.tags.map((t) => t.trim()).filter(Boolean);
    if (patch.publicationDate !== undefined) target.publication_date = patch.publicationDate;
    if (patch.expiryDate !== undefined) target.expiry_date = patch.expiryDate || null;
    target.updated_at = now;
    updated = { ...target };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_ids[0] ?? null,
    module: "school_documents",
    entity_type: "school_document",
    entity_id: updated.id,
    action: "document_metadata_updated",
    summary: `Updated metadata/visibility (${updated.visibility}) for "${updated.title}".`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return updated;
}

export async function replaceSchoolDocumentVersion(
  docId: string,
  input: {
    file: File;
    changeNote?: string;
    republish?: boolean;
  },
  actor?: SchoolDocActorContext,
): Promise<SchoolDocumentRecord> {
  const existing = erpRepo.getDatabase().tables.school_documents.find((d) => d.id === docId);
  if (!existing) throw new Error("School document not found.");

  const resolved = resolveDocActor(actor, "doc_manage_versions", existing.branch_ids);
  await validatePdfFile(input.file);
  const nextAttachment = await fileVault.saveFile(input.file, "school-documents");

  const nextVersion = existing.current_version + 1;
  const now = new Date().toISOString();
  let updated!: SchoolDocumentRecord;

  erpRepo.updateDatabase((db) => {
    const target = db.tables.school_documents.find((d) => d.id === docId)!;
    target.current_version = nextVersion;
    target.current_attachment = nextAttachment;
    target.version_history = [
      {
        version: nextVersion,
        attachment: nextAttachment,
        uploaded_by_user_id: resolved.userId,
        uploaded_by_name: resolved.actorName,
        uploaded_at: now,
        change_note: input.changeNote?.trim() || `Replaced with version ${nextVersion}`,
      },
      ...target.version_history,
    ];
    target.cache_etag = makeEtag(target.id, nextVersion);
    if (input.republish) {
      target.status = "published";
      target.published_at = now;
      target.unpublished_at = null;
    }
    target.updated_at = now;
    updated = { ...target };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_ids[0] ?? null,
    module: "school_documents",
    entity_type: "school_document",
    entity_id: updated.id,
    action: "document_version_replaced",
    summary: `Replaced PDF for "${updated.title}" -> v${updated.current_version} (slug /${updated.slug} preserved).`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return updated;
}

export function setSchoolDocumentStatus(
  docId: string,
  action: "publish" | "unpublish" | "archive" | "restore_draft",
  actor?: SchoolDocActorContext,
): SchoolDocumentRecord {
  const existing = erpRepo.getDatabase().tables.school_documents.find((d) => d.id === docId);
  if (!existing) throw new Error("School document not found.");

  const perm =
    action === "publish"
      ? existing.visibility === "public"
        ? "doc_publish_public"
        : "doc_edit_metadata"
      : "doc_unpublish";
  const resolved = resolveDocActor(actor, perm, existing.branch_ids);
  const now = new Date().toISOString();

  let updated!: SchoolDocumentRecord;
  erpRepo.updateDatabase((db) => {
    const target = db.tables.school_documents.find((d) => d.id === docId)!;
    if (action === "publish") {
      target.status = "published";
      target.published_at = now;
      target.unpublished_at = null;
      if (target.visibility === "public" || target.visibility === "school_community") {
        db.tables.notifications.unshift({
          id: makeUuid(),
          branch_id: target.branch_ids[0] ?? null,
          user_id: null,
          target_roles: ["student", "parent", "teacher", "campus_admin"],
          category: "document",
          title: `Document Published: ${target.title}`,
          message: `${target.category} (v${target.current_version}) is now available.`,
          link_to:
            target.visibility === "public" ? buildPublicDocumentPath(target.slug) : "/documents",
          entity_id: target.id,
          read_by: [],
          created_at: now,
        });
      }
    } else if (action === "unpublish") {
      target.status = "unpublished";
      target.unpublished_at = now;
    } else if (action === "archive") {
      target.status = "archived";
      target.unpublished_at = target.unpublished_at ?? now;
    } else {
      target.status = "draft";
    }
    target.updated_at = now;
    updated = { ...target };
  });

  erpRepo.recordAuditLog({
    branch_id: updated.branch_ids[0] ?? null,
    module: "school_documents",
    entity_type: "school_document",
    entity_id: updated.id,
    action: `document_${action}`,
    summary: `Document "${updated.title}" transitioned to '${updated.status}'.`,
    actor_user_id: resolved.userId,
    actor_role: resolved.primaryRole,
    actor_name: resolved.actorName,
  });

  return updated;
}

export function isDocumentExpired(
  doc: Pick<SchoolDocumentRecord, "expiry_date">,
  todayIso?: string,
): boolean {
  if (!doc.expiry_date) return false;
  const today = todayIso ?? new Date().toISOString().slice(0, 10);
  return doc.expiry_date < today;
}

const STAFF_PORTAL_ROLES: AppRole[] = [
  "system_admin",
  "ceo",
  "hr_admin",
  "campus_admin",
  "teacher",
  "security_staff",
  "admissions_admin",
  "admissions_staff",
  "transport_admin",
  "transport_staff",
];

export function canActorViewSchoolDocument(
  doc: SchoolDocumentRecord,
  actor?: SchoolDocActorContext | null,
): boolean {
  if (doc.status !== "published") return false;
  if (isDocumentExpired(doc)) return false;

  if (doc.visibility === "public") return true;

  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) return false;

  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  if (roles.includes("system_admin")) return true;

  if (doc.visibility === "staff_only") {
    return roles.some((r) => STAFF_PORTAL_ROLES.includes(r));
  }

  if (doc.visibility === "restricted") {
    if (doc.restricted_user_ids.includes(userId)) return true;
    return doc.restricted_roles.some((r) => roles.includes(r));
  }

  // school_community: check campus & grade targeting for student/parent
  const isFamilyOnly =
    roles.some((r) => r === "student" || r === "parent") &&
    !roles.some((r) => STAFF_PORTAL_ROLES.includes(r));

  if (isFamilyOnly) {
    const classes = erpRepo.getDatabase().tables.classes;
    const candidateStudents: ReturnType<typeof erpRepo.getLinkedStudentRecordsForParent> = [];
    if (roles.includes("parent")) {
      candidateStudents.push(...erpRepo.getLinkedStudentRecordsForParent(userId, "view_documents"));
    }
    if (roles.includes("student")) {
      const own = erpRepo.resolveStudentRecordForUser(userId);
      if (own && !candidateStudents.some((s) => s.id === own.id)) {
        candidateStudents.push(own);
      }
    }
    if (candidateStudents.length === 0) return false;
    return candidateStudents.some((student) => {
      if (
        doc.branch_ids.length > 0 &&
        (!student.campus_id || !doc.branch_ids.includes(student.campus_id))
      ) {
        return false;
      }
      if (doc.grades.length > 0) {
        const cls = classes.find((c) => c.id === student.class_id);
        if (!cls || !doc.grades.includes(cls.grade)) return false;
      }
      return true;
    });
  }

  // Staff member: match accessible campus if document specifies campuses
  if (doc.branch_ids.length > 0 && !roles.includes("ceo")) {
    return doc.branch_ids.some((b) => erpRepo.canAccessBranch(userId, b));
  }
  return true;
}

export function listAuthorizedSchoolDocuments(
  opts?: {
    category?: SchoolDocumentCategory | "all";
    search?: string;
    academicYear?: string;
  },
  actor?: SchoolDocActorContext | null,
): SchoolDocumentRecord[] {
  const docs = erpRepo.getDatabase().tables.school_documents ?? [];
  const q = opts?.search?.trim().toLowerCase() ?? "";
  return docs
    .filter((doc) => {
      if (!canActorViewSchoolDocument(doc, actor)) return false;
      if (opts?.category && opts.category !== "all" && doc.category !== opts.category) return false;
      if (
        opts?.academicYear &&
        opts.academicYear !== "all" &&
        doc.academic_year !== opts.academicYear
      ) {
        return false;
      }
      if (q) {
        const hay =
          `${doc.title} ${doc.description} ${doc.category} ${doc.tags.join(" ")} ${doc.slug}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.publication_date.localeCompare(a.publication_date));
}

export function listAllSchoolDocumentsForStaff(
  opts?: {
    category?: SchoolDocumentCategory | "all";
    status?: SchoolDocumentStatus | "all";
    visibility?: SchoolDocumentVisibility | "all";
    branchId?: string | null;
    search?: string;
  },
  actor?: SchoolDocActorContext,
): SchoolDocumentRecord[] {
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  if (!userId) throw new Error("Authentication required.");
  const roles = actor?.roles ?? erpRepo.getUserRoles(userId);
  const hasFull = roles.includes("system_admin") || roles.includes("ceo");
  const q = opts?.search?.trim().toLowerCase() ?? "";

  return (erpRepo.getDatabase().tables.school_documents ?? [])
    .filter((doc) => {
      if (!hasFull && doc.branch_ids.length > 0) {
        if (!doc.branch_ids.some((b) => erpRepo.canAccessBranch(userId, b))) return false;
      }
      if (opts?.category && opts.category !== "all" && doc.category !== opts.category) return false;
      if (opts?.status && opts.status !== "all" && doc.status !== opts.status) return false;
      if (opts?.visibility && opts.visibility !== "all" && doc.visibility !== opts.visibility) {
        return false;
      }
      if (opts?.branchId && opts.branchId !== "all") {
        if (doc.branch_ids.length > 0 && !doc.branch_ids.includes(opts.branchId)) return false;
      }
      if (q) {
        const hay = `${doc.title} ${doc.slug} ${doc.category} ${doc.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
}

export type PublicDocumentResolution =
  | { status: "available"; doc: SchoolDocumentRecord }
  | { status: "not_found" }
  | { status: "unpublished" }
  | { status: "expired" }
  | { status: "restricted" };

/**
 * Resolves a public share URL `/public/documents/<slug>`.
 * Strictly guarantees unpublished, expired, and non-public documents are NEVER exposed
 * or leaked with private metadata.
 */
export function resolvePublicDocumentBySlug(slug: string): PublicDocumentResolution {
  const clean = slug.trim().toLowerCase();
  if (!clean) return { status: "not_found" };

  const doc = (erpRepo.getDatabase().tables.school_documents ?? []).find(
    (d) => d.slug.toLowerCase() === clean,
  );
  if (!doc) return { status: "not_found" };

  if (doc.visibility !== "public") {
    return { status: "restricted" };
  }
  if (doc.status !== "published") {
    return { status: "unpublished" };
  }
  if (isDocumentExpired(doc)) {
    return { status: "expired" };
  }
  return { status: "available", doc };
}

export function recordSchoolDocumentAccess(
  docId: string,
  accessType: SchoolDocumentAccessLog["access_type"],
  actor?: SchoolDocActorContext | null,
): void {
  const doc = erpRepo.getDatabase().tables.school_documents.find((d) => d.id === docId);
  if (!doc) return;
  const userId =
    actor?.userId !== undefined ? actor.userId : (erpRepo.getCurrentUser()?.id ?? null);
  const roles = userId ? (actor?.roles ?? erpRepo.getUserRoles(userId)) : [];
  const profile = userId
    ? erpRepo.getDatabase().tables.profiles.find((p) => p.id === userId)
    : null;

  const entry: SchoolDocumentAccessLog = {
    id: makeUuid(),
    document_id: doc.id,
    slug: doc.slug,
    version: doc.current_version,
    actor_user_id: userId,
    actor_name: profile?.full_name ?? (userId ? "Authenticated User" : "Public Visitor"),
    actor_role: roles[0] ?? "anonymous_public",
    access_type: accessType,
    accessed_at: new Date().toISOString(),
  };

  erpRepo.updateDatabase((db) => {
    db.tables.school_document_access_logs.unshift(entry);
    if (db.tables.school_document_access_logs.length > 500) {
      db.tables.school_document_access_logs = db.tables.school_document_access_logs.slice(0, 500);
    }
  });
}

export function listSchoolDocumentAccessLogs(docId?: string): SchoolDocumentAccessLog[] {
  const logs = erpRepo.getDatabase().tables.school_document_access_logs ?? [];
  if (!docId) return logs;
  return logs.filter((l) => l.document_id === docId);
}

export async function getSchoolDocumentBlobUrl(
  attachment: StoredAttachmentMeta,
): Promise<string | null> {
  const res = await fileVault.createPreviewUrl(attachment);
  return res?.url ?? null;
}

export async function downloadSchoolDocument(
  doc: SchoolDocumentRecord,
  actor?: SchoolDocActorContext | null,
): Promise<boolean> {
  recordSchoolDocumentAccess(doc.id, "download", actor);
  return fileVault.downloadFile(doc.current_attachment);
}
