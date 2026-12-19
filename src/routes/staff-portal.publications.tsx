import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  Archive,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { PdfPreviewModal } from "@/components/portal/examinations/PdfPreviewModal";
import {
  EmptyState,
  Field,
  GhostButton,
  PrimaryButton,
  SectionCard,
  Select,
  StatCard,
  StatusPill,
  TableWrap,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/portal/ui-kit";
import { useAuth } from "@/hooks/use-auth";
import { guardStaffRoute } from "@/lib/route-guards";
import {
  buildPublicDocumentPath,
  downloadSchoolDocument,
  listAllSchoolDocumentsForStaff,
  listSchoolDocumentAccessLogs,
  recordSchoolDocumentAccess,
  replaceSchoolDocumentVersion,
  SCHOOL_DOCUMENT_CATEGORIES,
  setSchoolDocumentStatus,
  toDocumentSlug,
  updateSchoolDocumentMetadata,
  uploadSchoolDocument,
} from "@/lib/school-documents-api";
import { erpRepo } from "@/lib/storage/repository";
import type {
  AppRole,
  SchoolDocumentCategory,
  SchoolDocumentRecord,
  SchoolDocumentStatus,
  SchoolDocumentVisibility,
} from "@/lib/storage/types";

export const Route = createFileRoute("/staff-portal/publications")({
  beforeLoad: guardStaffRoute([
    "doc_upload",
    "doc_edit_metadata",
    "doc_publish_public",
    "doc_view_restricted",
  ]),
  component: StaffPublicationsPage,
});

const RESTRICTED_ROLE_OPTIONS: AppRole[] = [
  "teacher",
  "campus_admin",
  "hr_admin",
  "student",
  "parent",
  "security_staff",
];

function StaffPublicationsPage() {
  const { user } = useAuth();
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  useEffect(() => {
    return erpRepo.subscribeDatabase(() => setTick((t) => t + 1));
  }, []);

  const branches = useMemo(() => {
    void tick;
    return user ? erpRepo.getAccessibleBranches(user.id) : erpRepo.getDatabase().tables.campuses;
  }, [user, tick]);

  const [catFilter, setCatFilter] = useState<SchoolDocumentCategory | "all">("all");
  const [statusFilter, setStatusFilter] = useState<SchoolDocumentStatus | "all">("all");
  const [visFilter, setVisFilter] = useState<SchoolDocumentVisibility | "all">("all");
  const [search, setSearch] = useState("");

  const docs = useMemo(() => {
    void tick;
    return listAllSchoolDocumentsForStaff({
      category: catFilter,
      status: statusFilter,
      visibility: visFilter,
      search,
    });
  }, [catFilter, statusFilter, visFilter, search, tick]);

  const logs = useMemo(() => {
    void tick;
    return listSchoolDocumentAccessLogs().slice(0, 25);
  }, [tick]);

  /* Upload Form */
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<SchoolDocumentCategory>("Examination Portions");
  const [academicYear, setAcademicYear] = useState("2026-27");
  const [visibility, setVisibility] = useState<SchoolDocumentVisibility>("public");
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [gradesInput, setGradesInput] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [pubDate, setPubDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState("");
  const [restrictedRoles, setRestrictedRoles] = useState<AppRole[]>(["teacher", "campus_admin"]);
  const [publishNow, setPublishNow] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  /* Modals */
  const [previewDoc, setPreviewDoc] = useState<SchoolDocumentRecord | null>(null);
  const [editingDoc, setEditingDoc] = useState<SchoolDocumentRecord | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function handleTitleChange(val: string) {
    setTitle(val);
    if (!slugEdited) {
      setSlug(toDocumentSlug(val));
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      toast.error("Please select a valid PDF file.");
      return;
    }
    setUploading(true);
    try {
      const created = await uploadSchoolDocument({
        title,
        slug: slug || title,
        description,
        category,
        academicYear,
        branchIds: selectedBranchIds,
        grades: gradesInput
          .split(",")
          .map((g) => g.trim())
          .filter(Boolean),
        visibility,
        restrictedRoles: visibility === "restricted" ? restrictedRoles : [],
        tags: tagsInput
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        publicationDate: pubDate,
        expiryDate: expiryDate || null,
        publishImmediately: publishNow,
        file,
      });
      setTitle("");
      setSlug("");
      setSlugEdited(false);
      setDescription("");
      setTagsInput("");
      setFile(null);
      toast.success(
        `Uploaded "${created.title}" (${created.status}) at ${buildPublicDocumentPath(created.slug)}.`,
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to upload school PDF.");
    } finally {
      setUploading(false);
    }
  }

  async function handleReplacePdf(doc: SchoolDocumentRecord, nextFile: File) {
    try {
      const updated = await replaceSchoolDocumentVersion(doc.id, {
        file: nextFile,
        changeNote: `Replaced via Staff Publications (${new Date().toLocaleDateString()})`,
      });
      toast.success(
        `Replaced PDF -> v${updated.current_version} (public slug /${updated.slug} preserved).`,
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to replace PDF version.");
    }
  }

  function handleCopyPublicUrl(doc: SchoolDocumentRecord) {
    const path = buildPublicDocumentPath(doc.slug);
    const full = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    void navigator.clipboard?.writeText(full);
    setCopiedId(doc.id);
    toast.success(`Copied URL: ${full}`);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const publishedCount = docs.filter((d) => d.status === "published").length;
  const publicCount = docs.filter(
    (d) => d.status === "published" && d.visibility === "public",
  ).length;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <PortalPageHeader
        eyebrow="Campus Admin · Publications"
        title="School Documents & Official Publications"
        description="Upload circulars, exam portions, calendars, and timetables as PDFs with granular visibility controls and shareable public URLs. Completely separate from confidential student report cards."
      />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 [&>*]:min-w-0">
        <StatCard label="Total Documents" value={docs.length} icon={FileText} />
        <StatCard label="Published" value={publishedCount} icon={Send} tone="signal" />
        <StatCard
          label="Public Share Links"
          value={publicCount}
          hint="/public/documents/:slug"
          icon={Globe}
          tone="ember"
        />
        <StatCard label="Recent Views / Downloads" value={logs.length} icon={Eye} tone="muted" />
      </div>

      <div className="space-y-6">
        <SectionCard
          title="Upload School PDF Document"
          description="Only validated PDF documents are accepted. Public visibility generates an unauthenticated viewer link; internal documents stay restricted."
        >
          <form onSubmit={handleUpload} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Document Title" required>
                <TextInput
                  placeholder="Half-Yearly Exam Portions (Grades 6-8)"
                  value={title}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  required
                />
              </Field>
              <Field label="URL Slug (Shareable ID)" hint={`/public/documents/${slug || "..."}`}>
                <TextInput
                  placeholder="half-yearly-exam-portions"
                  value={slug}
                  onChange={(e) => {
                    setSlugEdited(true);
                    setSlug(e.target.value);
                  }}
                />
              </Field>
              <Field label="Category" required>
                <Select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SchoolDocumentCategory)}
                >
                  {SCHOOL_DOCUMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Visibility Control" required>
                <Select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as SchoolDocumentVisibility)}
                >
                  <option value="public">Public (Unauthenticated Link + Portals)</option>
                  <option value="school_community">School Community (Signed-in Users)</option>
                  <option value="staff_only">Staff & Teachers Only</option>
                  <option value="restricted">Restricted Roles / Users</option>
                </Select>
              </Field>
              <Field label="Academic Year" required>
                <TextInput
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  required
                />
              </Field>
              <Field label="Publication Date" required>
                <TextInput
                  type="date"
                  value={pubDate}
                  onChange={(e) => setPubDate(e.target.value)}
                  required
                />
              </Field>
              <Field label="Expiry Date (Optional)">
                <TextInput
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Target Campuses (Empty = All)">
                <Select
                  value={selectedBranchIds[0] ?? "all"}
                  onChange={(e) =>
                    setSelectedBranchIds(e.target.value === "all" ? [] : [e.target.value])
                  }
                >
                  <option value="all">All Campuses</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Target Grades (comma-separated, empty = all)">
                <TextInput
                  placeholder="6, 7, 8"
                  value={gradesInput}
                  onChange={(e) => setGradesInput(e.target.value)}
                />
              </Field>
              <Field label="Tags (comma-separated)">
                <TextInput
                  placeholder="exams, syllabus, term-1"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                />
              </Field>
            </div>

            {visibility === "restricted" && (
              <div className="rounded-[12px] border border-line bg-paper-2/40 p-3 text-xs">
                <div className="mb-2 font-semibold">Allowed Roles for Restricted Document:</div>
                <div className="flex flex-wrap gap-3">
                  {RESTRICTED_ROLE_OPTIONS.map((role) => (
                    <label key={role} className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={restrictedRoles.includes(role)}
                        onChange={(e) =>
                          setRestrictedRoles((prev) =>
                            e.target.checked ? [...prev, role] : prev.filter((r) => r !== role),
                          )
                        }
                      />
                      {role}
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Description / Summary">
                <TextArea
                  className="min-h-20"
                  placeholder="Summary notes shown alongside the PDF viewer…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </Field>
              <Field label="Select PDF File (.pdf only)" required>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="block w-full rounded-[12px] border border-line bg-paper-2 px-3 py-2.5 text-xs"
                  required
                />
                <label className="mt-3 inline-flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={publishNow}
                    onChange={(e) => setPublishNow(e.target.checked)}
                  />
                  Publish immediately upon upload
                </label>
              </Field>
            </div>

            <PrimaryButton type="submit" loading={uploading}>
              <Upload className="h-4 w-4" />
              Upload PDF Publication
            </PrimaryButton>
          </form>
        </SectionCard>

        <SectionCard
          title="Published & Draft Documents Repository"
          description="Replace files cleanly while preserving stable URLs, or unpublish immediately to block external links."
          actions={
            <div className="flex flex-wrap gap-2">
              <TextInput
                placeholder="Search title, slug, tag…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 w-44 py-1 text-xs"
              />
              <Select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value as SchoolDocumentCategory | "all")}
                className="h-8 w-40 py-0 text-xs"
              >
                <option value="all">All Categories</option>
                {SCHOOL_DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as SchoolDocumentStatus | "all")}
                className="h-8 w-32 py-0 text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="unpublished">Unpublished</option>
                <option value="archived">Archived</option>
              </Select>
              <Select
                value={visFilter}
                onChange={(e) => setVisFilter(e.target.value as SchoolDocumentVisibility | "all")}
                className="h-8 w-36 py-0 text-xs"
              >
                <option value="all">All Visibility</option>
                <option value="public">Public</option>
                <option value="school_community">School Community</option>
                <option value="staff_only">Staff Only</option>
                <option value="restricted">Restricted</option>
              </Select>
            </div>
          }
        >
          {docs.length === 0 ? (
            <EmptyState
              title="No school documents match your filters"
              description="Upload a PDF circular, timetable, or syllabus portion above to get started."
            />
          ) : (
            <div className="space-y-3">
              {docs.map((doc) => {
                const publicPath = buildPublicDocumentPath(doc.slug);
                return (
                  <div
                    key={doc.id}
                    className="flex flex-col gap-3 rounded-[16px] border border-line bg-paper-2/40 p-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{doc.title}</span>
                        <StatusPill status={doc.status}>{doc.status}</StatusPill>
                        <StatusPill status={doc.visibility === "public" ? "approved" : "pending"}>
                          {doc.visibility === "public" ? (
                            <span className="inline-flex items-center gap-1">
                              <Globe className="h-3 w-3" /> Public
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <Lock className="h-3 w-3" /> {doc.visibility.replace(/_/g, " ")}
                            </span>
                          )}
                        </StatusPill>
                        <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                          v{doc.current_version}
                        </span>
                      </div>
                      <div className="text-xs text-[color:var(--ink-soft)]">
                        {doc.category} · AY {doc.academic_year} · Published {doc.publication_date}
                        {doc.expiry_date ? ` · Expires ${doc.expiry_date}` : ""}
                      </div>
                      <div className="mono truncate text-[11px] text-[color:var(--signal)]">
                        {publicPath}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <GhostButton
                        type="button"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => {
                          recordSchoolDocumentAccess(doc.id, "preview");
                          setPreviewDoc(doc);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Preview
                      </GhostButton>

                      {doc.visibility === "public" && doc.status === "published" && (
                        <>
                          <GhostButton
                            type="button"
                            className="h-8 px-2.5 text-xs"
                            onClick={() => handleCopyPublicUrl(doc)}
                          >
                            {copiedId === doc.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            Copy URL
                          </GhostButton>
                          <a
                            href={publicPath}
                            className="inline-flex h-8 items-center gap-1 rounded-[12px] border border-line bg-paper px-2.5 text-xs font-medium text-[color:var(--signal)] hover:border-[color:var(--signal)]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            Open Public Page
                          </a>
                        </>
                      )}

                      <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-[12px] border border-line bg-paper px-2.5 text-xs font-medium text-[color:var(--ink-soft)] hover:text-foreground">
                        <RefreshCw className="h-3.5 w-3.5" />
                        Replace PDF
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleReplacePdf(doc, f);
                          }}
                        />
                      </label>

                      <GhostButton
                        type="button"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => setEditingDoc(doc)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </GhostButton>

                      {doc.status === "published" ? (
                        <GhostButton
                          type="button"
                          className="h-8 px-2.5 text-xs text-amber-600"
                          onClick={() => {
                            setSchoolDocumentStatus(doc.id, "unpublish");
                            toast.success("Document unpublished; public URL blocked immediately.");
                            refresh();
                          }}
                        >
                          Unpublish
                        </GhostButton>
                      ) : (
                        <PrimaryButton
                          type="button"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => {
                            setSchoolDocumentStatus(doc.id, "publish");
                            toast.success(`Published "${doc.title}".`);
                            refresh();
                          }}
                        >
                          Publish
                        </PrimaryButton>
                      )}

                      {doc.status !== "archived" && (
                        <GhostButton
                          type="button"
                          className="h-8 px-2.5 text-xs"
                          onClick={() => {
                            setSchoolDocumentStatus(doc.id, "archive");
                            toast.success("Document archived.");
                            refresh();
                          }}
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </GhostButton>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>

        {editingDoc && (
          <SectionCard
            title={`Edit Metadata & Visibility — ${editingDoc.title}`}
            actions={
              <GhostButton type="button" onClick={() => setEditingDoc(null)}>
                Close
              </GhostButton>
            }
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  updateSchoolDocumentMetadata(editingDoc.id, {
                    title: editingDoc.title,
                    slug: editingDoc.slug,
                    description: editingDoc.description,
                    visibility: editingDoc.visibility,
                    category: editingDoc.category,
                    expiryDate: editingDoc.expiry_date,
                  });
                  setEditingDoc(null);
                  toast.success("Updated publication metadata.");
                  refresh();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Failed to save changes.");
                }
              }}
              className="grid gap-3 sm:grid-cols-4"
            >
              <Field label="Title">
                <TextInput
                  value={editingDoc.title}
                  onChange={(e) => setEditingDoc({ ...editingDoc, title: e.target.value })}
                />
              </Field>
              <Field label="Slug">
                <TextInput
                  value={editingDoc.slug}
                  onChange={(e) => setEditingDoc({ ...editingDoc, slug: e.target.value })}
                />
              </Field>
              <Field label="Visibility">
                <Select
                  value={editingDoc.visibility}
                  onChange={(e) =>
                    setEditingDoc({
                      ...editingDoc,
                      visibility: e.target.value as SchoolDocumentVisibility,
                    })
                  }
                >
                  <option value="public">Public</option>
                  <option value="school_community">School Community</option>
                  <option value="staff_only">Staff Only</option>
                  <option value="restricted">Restricted</option>
                </Select>
              </Field>
              <Field label="Expiry Date">
                <TextInput
                  type="date"
                  value={editingDoc.expiry_date ?? ""}
                  onChange={(e) =>
                    setEditingDoc({ ...editingDoc, expiry_date: e.target.value || null })
                  }
                />
              </Field>
              <div className="sm:col-span-4">
                <PrimaryButton type="submit">
                  <Plus className="h-4 w-4" />
                  Save Metadata Changes
                </PrimaryButton>
              </div>
            </form>
          </SectionCard>
        )}

        {logs.length > 0 && (
          <SectionCard title="Recent Document Access Logs">
            <TableWrap>
              <thead>
                <tr>
                  <Th>Document Slug</Th>
                  <Th>Ver.</Th>
                  <Th>Visitor / User</Th>
                  <Th>Role</Th>
                  <Th>Action</Th>
                  <Th>Time</Th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <Td className="mono text-xs">/{l.slug}</Td>
                    <Td className="mono text-xs">v{l.version}</Td>
                    <Td className="text-xs font-medium">{l.actor_name}</Td>
                    <Td className="text-xs text-[color:var(--ink-soft)]">{l.actor_role}</Td>
                    <Td>
                      <StatusPill status="submitted">{l.access_type}</StatusPill>
                    </Td>
                    <Td className="mono text-xs text-[color:var(--ink-soft)]">
                      {new Date(l.accessed_at).toLocaleString()}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </SectionCard>
        )}
      </div>

      <PdfPreviewModal
        open={!!previewDoc}
        title={previewDoc?.title ?? "Document Preview"}
        subtitle={
          previewDoc ? `${previewDoc.category} · Version ${previewDoc.current_version}` : undefined
        }
        attachment={previewDoc?.current_attachment ?? null}
        onDownload={previewDoc ? () => void downloadSchoolDocument(previewDoc) : undefined}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
}
