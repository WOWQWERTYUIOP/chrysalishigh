import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  Download,
  ExternalLink,
  Eye,
  File,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  Presentation,
} from "lucide-react";
import { toast } from "sonner";
import { AttachmentPreviewModal } from "@/components/portal/homework-attachments";
import { PdfPreviewModal } from "@/components/portal/examinations/PdfPreviewModal";
import { Page, PageHeader } from "@/components/portal/page";
import { SmoothSearchInput } from "@/components/ui/smooth-input";
import { useAuth } from "@/hooks/use-auth";
import {
  ACADEMIC_MATERIAL_TYPES,
  listAuthorizedAcademicDocuments,
  type AcademicDocumentRecord,
} from "@/lib/academic-documents";
import {
  buildPublicDocumentPath,
  downloadSchoolDocument,
  listAuthorizedSchoolDocuments,
  recordSchoolDocumentAccess,
  SCHOOL_DOCUMENT_CATEGORIES,
} from "@/lib/school-documents-api";
import { documents } from "@/lib/mock-data";
import { subscribeHomeworkUpdates } from "@/lib/school-api";
import { fileVault, getPreviewKind, resolveAttachmentMeta } from "@/lib/storage/file-vault";
import { erpRepo } from "@/lib/storage/repository";
import type {
  SchoolDocumentCategory,
  SchoolDocumentRecord,
  StoredAttachmentMeta,
} from "@/lib/storage/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_portal/documents")({
  head: () => ({
    meta: [
      { title: "Documents — Chrysalis Connect" },
      {
        name: "description",
        content:
          "Academic homework materials by subject alongside bonafide certificates, fee receipts, circulars and permission letters.",
      },
      { property: "og:title", content: "Documents — Chrysalis Connect" },
      {
        property: "og:description",
        content: "Access synced academic resources, receipts, circulars and school records.",
      },
    ],
  }),
  component: DocumentsPage,
});

type StaticCategory = keyof typeof documents;
type DocumentCategory = "School Publications" | "Academics" | StaticCategory;

const STATIC_CATEGORIES = Object.keys(documents) as StaticCategory[];
const CATEGORIES: DocumentCategory[] = ["School Publications", "Academics", ...STATIC_CATEGORIES];

function AcademicFileIcon({ item }: { item: StoredAttachmentMeta }) {
  const { extension } = resolveAttachmentMeta(item);
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(extension)) {
    return <ImageIcon className="h-4 w-4 shrink-0 text-[color:var(--signal)]" />;
  }
  if (["xls", "xlsx", "csv", "ods"].includes(extension)) {
    return <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />;
  }
  if (["ppt", "pptx", "odp"].includes(extension)) {
    return <Presentation className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />;
  }
  if (["pdf", "doc", "docx", "txt", "md", "rtf", "odt"].includes(extension)) {
    return <FileText className="h-4 w-4 shrink-0 text-[color:var(--signal)]" />;
  }
  return <File className="h-4 w-4 shrink-0 text-[color:var(--ink-soft)]" />;
}

function formatPublishedDate(iso: string): string {
  const safeIso = iso.length === 10 ? `${iso}T12:00:00` : iso;
  const dt = new Date(safeIso);
  if (Number.isNaN(dt.getTime())) return iso;
  return format(dt, "d MMM yyyy");
}

function downloadStaticDocument(name: string, date: string, category: string) {
  if (typeof document === "undefined") return;
  const safeBase = name.replace(/\.[^.]+$/, "");
  const body = [
    "Chrysalis Connect — Student Document Copy",
    `Category: ${category}`,
    `Document: ${name}`,
    `Issue Date: ${formatPublishedDate(date)}`,
  ].join("\n");
  const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeBase}.txt`;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function DocumentsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { user, roles } = useAuth();

  const [open, setOpen] = useState<DocumentCategory | null>(CATEGORIES[0]!);
  const [q, setQ] = useState("");
  const [pubCategoryFilter, setPubCategoryFilter] = useState<SchoolDocumentCategory | "all">("all");
  const [subjectFilter, setSubjectFilter] = useState<string>("all");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [materialFilter, setMaterialFilter] = useState<string>("all");
  const [previewItem, setPreviewItem] = useState<StoredAttachmentMeta | null>(null);
  const [previewPubDoc, setPreviewPubDoc] = useState<SchoolDocumentRecord | null>(null);

  useEffect(() => {
    const u1 = subscribeHomeworkUpdates(() => {
      void qc.invalidateQueries({ queryKey: ["school", "academic-documents"] });
    });
    const u2 = erpRepo.subscribeDatabase(() => {
      void qc.invalidateQueries({ queryKey: ["school", "publications"] });
    });
    return () => {
      u1();
      u2();
    };
  }, [qc]);

  const pubQ = useQuery({
    queryKey: ["school", "publications", user?.id ?? "anon", roles.join(","), pubCategoryFilter, q],
    queryFn: () =>
      listAuthorizedSchoolDocuments(
        {
          category: pubCategoryFilter,
          search: q,
        },
        { userId: user?.id ?? null, roles },
      ),
  });

  const academicQ = useQuery({
    queryKey: ["school", "academic-documents", user?.id ?? "anon", roles.join(","), yearFilter],
    queryFn: () =>
      listAuthorizedAcademicDocuments({
        userId: user?.id ?? null,
        roles,
        academicYear: yearFilter,
      }),
  });

  const schoolPublications = useMemo(() => pubQ.data ?? [], [pubQ.data]);

  const academicDocs = useMemo(() => academicQ.data?.items ?? [], [academicQ.data]);
  const academicSubjects = useMemo(() => academicQ.data?.subjects ?? [], [academicQ.data]);
  const academicYears = useMemo(() => academicQ.data?.academicYears ?? [], [academicQ.data]);

  useEffect(() => {
    if (
      subjectFilter !== "all" &&
      academicSubjects.length > 0 &&
      !academicSubjects.some((s) => s.toLowerCase() === subjectFilter.toLowerCase())
    ) {
      setSubjectFilter("all");
    }
  }, [academicSubjects, subjectFilter]);

  const searchTokens = useMemo(() => q.trim().toLowerCase().split(/\s+/).filter(Boolean), [q]);

  const filteredAcademicDocs = useMemo(() => {
    return academicDocs.filter((doc) => {
      if (subjectFilter !== "all" && doc.subject.toLowerCase() !== subjectFilter.toLowerCase()) {
        return false;
      }
      if (materialFilter !== "all" && doc.materialType !== materialFilter) {
        return false;
      }
      if (searchTokens.length === 0) return true;

      const haystack = [
        doc.attachment.name,
        doc.subject,
        doc.homeworkTitle,
        doc.chapter,
        doc.teacherName,
        doc.materialType,
        doc.fileTypeLabel,
        doc.academicYear,
        doc.datePublished,
        formatPublishedDate(doc.datePublished),
        doc.extractedText,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return searchTokens.every((tok) => haystack.includes(tok));
    });
  }, [academicDocs, subjectFilter, materialFilter, searchTokens]);

  const subjectCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const doc of academicDocs) {
      const key = doc.subject.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [academicDocs]);

  const staticFiles = useMemo(() => {
    if (!open || open === "Academics" || open === "School Publications") return [];
    const list = documents[open] ?? [];
    if (searchTokens.length === 0) return list;
    return list.filter((f) => {
      const hay = `${f.name} ${f.date} ${formatPublishedDate(f.date)}`.toLowerCase();
      return searchTokens.every((tok) => hay.includes(tok));
    });
  }, [open, searchTokens]);

  const canOpenTeacherHomework =
    !roles.includes("student") &&
    !roles.includes("parent") &&
    (roles.includes("teacher") || roles.includes("campus_admin") || roles.includes("system_admin"));

  async function handleDownloadAcademic(doc: AcademicDocumentRecord) {
    const ok = await fileVault.downloadFile(doc.attachment);
    if (!ok) {
      toast.error(`"${doc.attachment.name}" is unavailable in this browser's file vault.`);
    }
  }

  function handleOpenHomework(homeworkId: string) {
    if (canOpenTeacherHomework) {
      void navigate({
        to: "/teacher-portal/homework",
        search: { homeworkId },
      });
      return;
    }
    void navigate({
      to: "/homework",
      search: { homeworkId },
    });
  }

  function categoryFileCount(cat: DocumentCategory): number {
    if (cat === "School Publications") return schoolPublications.length;
    if (cat === "Academics") return academicDocs.length;
    return documents[cat].length;
  }

  return (
    <Page>
      <PageHeader
        title="Documents"
        subtitle="Academic homework resources, circulars, receipts, permission letters and more."
      />

      <div className="mb-6">
        <SmoothSearchInput
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ("")}
          placeholder="Search files, subjects, topics, or teachers…"
          wrapperClassName="min-h-11 rounded-full"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <div className="space-y-2">
          {CATEGORIES.map((c) => {
            const active = open === c;
            const Icon = active ? FolderOpen : Folder;
            const count = categoryFileCount(c);
            return (
              <motion.button
                key={c}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => setOpen(active ? null : c)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-[14px] border p-4 text-left transition",
                  active
                    ? "border-[color:var(--signal)] bg-[color:var(--signal-soft)]"
                    : "border-line bg-paper card-hover",
                )}
              >
                <div
                  className={cn(
                    "grid h-10 w-10 shrink-0 place-items-center rounded-[10px]",
                    active
                      ? "bg-[color:var(--signal)] text-white"
                      : "bg-paper-2 text-[color:var(--signal)]",
                  )}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{c}</div>
                  <div className="mono tabular-nums text-[11px] text-[color:var(--ink-soft)]">
                    {c === "Academics" && academicQ.isLoading
                      ? "Syncing…"
                      : `${count} ${count === 1 ? "file" : "files"}`}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>

        <div className="card-surface min-h-[300px] p-5">
          <AnimatePresence mode="wait">
            <motion.div
              key={open ?? "empty"}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {!open && (
                <div className="grid h-[240px] place-items-center text-sm text-[color:var(--ink-soft)]">
                  Select a category to view files.
                </div>
              )}

              {open === "School Publications" && (
                <div>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
                        Official School Publications (PDF)
                      </div>
                      <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                        Exam portions, timetables, circulars, calendars, and policies published for
                        your campus and grade.
                      </p>
                    </div>
                    <div className="relative">
                      <select
                        aria-label="Filter publications by category"
                        value={pubCategoryFilter}
                        onChange={(e) =>
                          setPubCategoryFilter(e.target.value as SchoolDocumentCategory | "all")
                        }
                        className="h-9 appearance-none rounded-[10px] border border-line bg-paper-2 pl-3 pr-8 text-xs font-medium text-foreground outline-none transition focus:border-[color:var(--signal)]"
                      >
                        <option value="all">All Publication Categories</option>
                        {SCHOOL_DOCUMENT_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-soft)]" />
                    </div>
                  </div>

                  {schoolPublications.length === 0 ? (
                    <div className="rounded-[12px] border border-dashed border-line bg-paper-2/50 px-5 py-10 text-center">
                      <p className="text-sm font-medium text-foreground">
                        No school PDF publications match your filters.
                      </p>
                      <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
                        Circulars, exam timetables, and calendars published by your campus office
                        appear here.
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-2.5">
                      {schoolPublications.map((doc) => (
                        <article
                          key={doc.id}
                          className="flex flex-col gap-3 rounded-[12px] border border-line bg-paper-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {doc.title}
                              </span>
                              <span className="rounded-full bg-[color:var(--signal-soft)] px-2 py-0.5 text-[10px] font-semibold text-[color:var(--signal)]">
                                v{doc.current_version}
                              </span>
                            </div>
                            {doc.description && (
                              <p className="text-xs text-[color:var(--ink-soft)]">
                                {doc.description}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-[color:var(--ink-soft)]">
                              <span className="font-medium text-foreground/80">{doc.category}</span>
                              <span aria-hidden="true">·</span>
                              <span>AY {doc.academic_year}</span>
                              <span aria-hidden="true">·</span>
                              <span>Published {formatPublishedDate(doc.publication_date)}</span>
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                recordSchoolDocumentAccess(doc.id, "preview", {
                                  userId: user?.id ?? null,
                                  roles,
                                });
                                setPreviewPubDoc(doc);
                              }}
                              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-line bg-paper px-3 text-xs font-medium text-foreground hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void downloadSchoolDocument(doc, {
                                  userId: user?.id ?? null,
                                  roles,
                                })
                              }
                              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-line bg-paper px-3 text-xs font-medium text-foreground hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download
                            </button>
                            {doc.visibility === "public" && (
                              <a
                                href={buildPublicDocumentPath(doc.slug)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border border-line bg-paper px-3 text-xs font-medium text-[color:var(--signal)] hover:border-[color:var(--signal)]"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Public Link
                              </a>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {open === "Academics" && (
                <div>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
                        Academics
                      </div>
                      <p className="mt-0.5 text-xs text-[color:var(--ink-soft)]">
                        Automatically synced from published homework attachments
                        {academicQ.data?.classLabel ? ` · ${academicQ.data.classLabel}` : ""}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {academicYears.length > 0 && (
                        <div className="relative">
                          <select
                            aria-label="Filter by academic year"
                            value={yearFilter}
                            onChange={(e) => setYearFilter(e.target.value)}
                            className="h-9 appearance-none rounded-[10px] border border-line bg-paper-2 pl-3 pr-8 text-xs font-medium text-foreground outline-none transition focus:border-[color:var(--signal)]"
                          >
                            <option value="all">All Academic Years</option>
                            {academicYears.map((yr) => (
                              <option key={yr} value={yr}>
                                AY {yr}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-soft)]" />
                        </div>
                      )}

                      <div className="relative">
                        <select
                          aria-label="Filter by material type"
                          value={materialFilter}
                          onChange={(e) => setMaterialFilter(e.target.value)}
                          className="h-9 appearance-none rounded-[10px] border border-line bg-paper-2 pl-3 pr-8 text-xs font-medium text-foreground outline-none transition focus:border-[color:var(--signal)]"
                        >
                          <option value="all">All Material Types</option>
                          {ACADEMIC_MATERIAL_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-soft)]" />
                      </div>
                    </div>
                  </div>

                  {/* Subject-based filter tabs configured for the student's class */}
                  <div
                    role="tablist"
                    aria-label="Academic subjects"
                    className="mb-4 flex flex-wrap items-center gap-1.5 rounded-[12px] border border-line bg-paper-2/70 p-1.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={subjectFilter === "all"}
                      onClick={() => setSubjectFilter("all")}
                      className={cn(
                        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-1.5 text-xs font-medium transition",
                        subjectFilter === "all"
                          ? "bg-[color:var(--signal)] text-white shadow-2xs"
                          : "text-[color:var(--ink-soft)] hover:bg-paper hover:text-foreground",
                      )}
                    >
                      <span>All Subjects</span>
                      <span className="tabular-nums opacity-80">({academicDocs.length})</span>
                    </button>

                    {academicSubjects.map((subj) => {
                      const isActive = subjectFilter.toLowerCase() === subj.toLowerCase();
                      const count = subjectCounts.get(subj.toLowerCase()) ?? 0;
                      return (
                        <button
                          key={subj}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setSubjectFilter(subj)}
                          className={cn(
                            "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-1.5 text-xs font-medium transition",
                            isActive
                              ? "bg-[color:var(--signal)] text-white shadow-2xs"
                              : "text-[color:var(--ink-soft)] hover:bg-paper hover:text-foreground",
                          )}
                        >
                          <span>{subj}</span>
                          {count > 0 && <span className="tabular-nums opacity-80">({count})</span>}
                        </button>
                      );
                    })}
                  </div>

                  {academicQ.isLoading ? (
                    <div className="space-y-2.5">
                      {[1, 2, 3].map((idx) => (
                        <div
                          key={idx}
                          className="h-20 animate-pulse rounded-[12px] border border-line bg-paper-2"
                        />
                      ))}
                    </div>
                  ) : filteredAcademicDocs.length === 0 ? (
                    <div className="rounded-[12px] border border-dashed border-line bg-paper-2/50 px-5 py-10 text-center">
                      <p className="text-sm font-medium text-foreground">
                        {searchTokens.length > 0 || materialFilter !== "all"
                          ? "No academic materials match your filters."
                          : subjectFilter === "all"
                            ? "No academic homework attachments published yet."
                            : `No ${subjectFilter} materials shared yet.`}
                      </p>
                      <p className="mt-1 text-xs text-[color:var(--ink-soft)]">
                        {searchTokens.length > 0 ||
                        materialFilter !== "all" ||
                        subjectFilter !== "all"
                          ? "Try clearing your search or switching back to All Subjects."
                          : "Files attached by teachers in Homework appear here automatically."}
                      </p>
                    </div>
                  ) : (
                    <div className="grid gap-2.5">
                      {filteredAcademicDocs.map((doc) => {
                        const previewable = getPreviewKind(doc.attachment) !== null;
                        return (
                          <article
                            key={doc.id}
                            data-academic-doc-id={doc.id}
                            className="flex flex-col gap-3 rounded-[12px] border border-line bg-paper-2 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-3">
                              <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[8px] border border-line bg-paper">
                                <AcademicFileIcon item={doc.attachment} />
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                  {previewable ? (
                                    <button
                                      type="button"
                                      onClick={() => setPreviewItem(doc.attachment)}
                                      className="truncate text-left text-sm font-semibold text-foreground underline-offset-2 hover:text-[color:var(--signal)] hover:underline"
                                      title={doc.attachment.name}
                                    >
                                      {doc.attachment.name}
                                    </button>
                                  ) : (
                                    <span
                                      className="truncate text-sm font-semibold text-foreground"
                                      title={doc.attachment.name}
                                    >
                                      {doc.attachment.name}
                                    </span>
                                  )}
                                </div>

                                <div className="mt-0.5 truncate text-xs font-medium text-foreground/85">
                                  {doc.homeworkTitle}
                                  {doc.chapter && doc.chapter !== doc.homeworkTitle
                                    ? ` · ${doc.chapter}`
                                    : ""}
                                </div>

                                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-[color:var(--ink-soft)]">
                                  <span className="font-medium text-foreground/80">
                                    {doc.subject}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{doc.materialType}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{doc.teacherName}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>Published {formatPublishedDate(doc.datePublished)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>AY {doc.academicYear}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="mono uppercase">
                                    {doc.fileTypeLabel}
                                    {doc.fileSizeLabel !== "—" ? ` · ${doc.fileSizeLabel}` : ""}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
                              {previewable && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewItem(doc.attachment)}
                                  className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-line bg-paper px-3 text-xs font-medium text-foreground transition hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  Preview
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => void handleDownloadAcademic(doc)}
                                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-line bg-paper px-3 text-xs font-medium text-foreground transition hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Download
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenHomework(doc.homeworkId)}
                                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-line bg-paper px-3 text-xs font-medium text-[color:var(--signal)] transition hover:border-[color:var(--signal)] hover:bg-[color:var(--signal-soft)]"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Open Homework
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {open && open !== "Academics" && open !== "School Publications" && (
                <>
                  <div className="mb-3 text-[11px] font-medium uppercase tracking-wider text-[color:var(--ink-soft)]">
                    {open}
                  </div>
                  <div className="grid gap-2">
                    {staticFiles.map((f) => (
                      <div
                        key={f.id}
                        className="flex items-center gap-4 rounded-[12px] border border-line bg-paper-2 px-4 py-3"
                      >
                        <FileText className="h-4 w-4 text-[color:var(--signal)]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{f.name}</div>
                          <div className="mono tabular-nums text-[11px] text-[color:var(--ink-soft)]">
                            {formatPublishedDate(f.date)}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Download ${f.name}`}
                          onClick={() => downloadStaticDocument(f.name, f.date, open)}
                          className="inline-flex h-8 items-center justify-center rounded-[10px] border border-line px-3 text-xs text-[color:var(--ink-soft)] transition hover:border-[color:var(--signal)]/40 hover:text-[color:var(--ink)]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    {staticFiles.length === 0 && (
                      <div className="text-sm text-[color:var(--ink-soft)]">
                        No files match your search.
                      </div>
                    )}
                  </div>
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <AttachmentPreviewModal attachment={previewItem} onClose={() => setPreviewItem(null)} />
      <PdfPreviewModal
        open={!!previewPubDoc}
        title={previewPubDoc?.title ?? "School Publication"}
        subtitle={
          previewPubDoc
            ? `${previewPubDoc.category} · Version ${previewPubDoc.current_version}`
            : undefined
        }
        attachment={previewPubDoc?.current_attachment ?? null}
        onDownload={
          previewPubDoc
            ? () => void downloadSchoolDocument(previewPubDoc, { userId: user?.id ?? null, roles })
            : undefined
        }
        onClose={() => setPreviewPubDoc(null)}
      />
    </Page>
  );
}
