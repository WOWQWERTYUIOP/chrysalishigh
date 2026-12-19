import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Eye, FileText, ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PortalPageHeader } from "@/components/portal/coming-soon";
import { PdfPreviewModal } from "@/components/portal/examinations/PdfPreviewModal";
import {
  EmptyState,
  ErrorState,
  GhostButton,
  LoadingRows,
  SectionCard,
  Select,
  StatusPill,
  TextInput,
} from "@/components/portal/ui-kit";
import { listParentSchoolDocuments, parentQk } from "@/lib/parent-api";
import {
  downloadSchoolDocument,
  recordSchoolDocumentAccess,
  SCHOOL_DOCUMENT_CATEGORIES,
} from "@/lib/school-documents-api";
import type { SchoolDocumentCategory, SchoolDocumentRecord } from "@/lib/storage/types";
import { useParentPortal } from "@/routes/parent-portal";

export const Route = createFileRoute("/parent-portal/documents")({
  component: ParentDocumentsPage,
});

function ParentDocumentsPage() {
  const { user, roles } = useAuth();
  const { childrenList, activeChild } = useParentPortal();
  const [scopeMode, setScopeMode] = useState<"all" | "active">("all");
  const [category, setCategory] = useState<SchoolDocumentCategory | "all">("all");
  const [search, setSearch] = useState("");
  const [previewDoc, setPreviewDoc] = useState<SchoolDocumentRecord | null>(null);

  const anyDocsAllowed = childrenList.some((c) => c.link.permissions.view_documents);
  const activeDocsAllowed =
    scopeMode === "all" ? anyDocsAllowed : Boolean(activeChild?.link.permissions.view_documents);

  const docsQ = useQuery({
    queryKey: parentQk.documents(
      user?.id,
      scopeMode === "active" ? activeChild?.student.id : null,
      category,
      search,
    ),
    enabled: Boolean(user?.id && activeDocsAllowed),
    queryFn: () =>
      listParentSchoolDocuments(
        {
          studentId: scopeMode === "active" ? activeChild?.student.id : null,
          category,
          search,
        },
        { userId: user?.id, roles },
      ),
  });

  function handlePreview(doc: SchoolDocumentRecord) {
    recordSchoolDocumentAccess(doc.id, "preview", { userId: user?.id, roles });
    setPreviewDoc(doc);
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <PortalPageHeader
        eyebrow="School Documents & Circulars"
        title="Publications, Timetables & Policies"
        description="Published PDF circulars, academic calendars, examination portions, and policies scoped across your children's campuses and grades."
      />

      {!activeDocsAllowed ? (
        <EmptyState
          icon={ShieldAlert}
          title="School document access restricted"
          description="Your guardian permissions do not currently include School Documents visibility for this selection."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={scopeMode}
              onChange={(e) => setScopeMode(e.target.value as "all" | "active")}
              className="w-auto min-w-[200px]"
              aria-label="Filter documents by child scope"
            >
              <option value="all">All Linked Children</option>
              {activeChild && (
                <option value="active">
                  {activeChild.student.full_name} ({activeChild.classLabel})
                </option>
              )}
            </Select>
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as SchoolDocumentCategory | "all")}
              className="w-auto min-w-[190px]"
              aria-label="Filter by document category"
            >
              <option value="all">All Categories</option>
              {SCHOOL_DOCUMENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, tag, or description..."
              className="max-w-xs flex-1"
            />
          </div>

          {docsQ.isLoading ? (
            <LoadingRows rows={4} height={80} />
          ) : docsQ.isError ? (
            <ErrorState
              message={docsQ.error instanceof Error ? docsQ.error.message : undefined}
              onRetry={() => void docsQ.refetch()}
            />
          ) : (docsQ.data ?? []).length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No matching school documents"
              description="Try switching to 'All Linked Children' or clearing the category/search filters."
            />
          ) : (
            <SectionCard title={`Authorized Documents (${docsQ.data!.length})`}>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 [&>*]:min-w-0">
                {docsQ.data!.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-col justify-between gap-3 rounded-[14px] border border-line bg-paper-2/50 p-4"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <StatusPill status="published">{doc.category}</StatusPill>
                        <span className="mono text-[11px] text-[color:var(--ink-soft)]">
                          v{doc.current_version}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-foreground">{doc.title}</div>
                      {doc.description && (
                        <p className="line-clamp-2 text-xs text-[color:var(--ink-soft)]">
                          {doc.description}
                        </p>
                      )}
                      <div className="mono text-[11px] text-[color:var(--ink-soft)]">
                        Published {doc.publication_date} · AY {doc.academic_year}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <GhostButton
                        type="button"
                        onClick={() => handlePreview(doc)}
                        className="h-9 flex-1 px-2.5 text-xs"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </GhostButton>
                      <GhostButton
                        type="button"
                        onClick={() =>
                          void downloadSchoolDocument(doc, { userId: user?.id, roles })
                        }
                        className="h-9 flex-1 px-2.5 text-xs"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </GhostButton>
                    </div>
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </>
      )}

      <PdfPreviewModal
        open={!!previewDoc}
        title={previewDoc?.title ?? "School Document"}
        subtitle={
          previewDoc
            ? `${previewDoc.category} · v${previewDoc.current_version} · ${previewDoc.academic_year}`
            : undefined
        }
        attachment={previewDoc?.current_attachment ?? null}
        onDownload={
          previewDoc
            ? () => void downloadSchoolDocument(previewDoc, { userId: user?.id, roles })
            : undefined
        }
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
}
