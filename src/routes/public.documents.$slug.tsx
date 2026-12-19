import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, Check, Copy, Download, FileText, Printer, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { GhostButton, PrimaryButton, StatusPill } from "@/components/portal/ui-kit";
import {
  buildPublicDocumentPath,
  downloadSchoolDocument,
  getSchoolDocumentBlobUrl,
  recordSchoolDocumentAccess,
  resolvePublicDocumentBySlug,
} from "@/lib/school-documents-api";

export const Route = createFileRoute("/public/documents/$slug")({
  ssr: false,
  component: PublicDocumentViewerPage,
});

function PublicDocumentViewerPage() {
  const { slug } = Route.useParams();
  const resolution = resolvePublicDocumentBySlug(slug);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(true);
  const [copied, setCopied] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const loggedViewRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    if (resolution.status !== "available") {
      setLoadingPdf(false);
      setBlobUrl(null);
      return;
    }

    if (loggedViewRef.current !== resolution.doc.id) {
      loggedViewRef.current = resolution.doc.id;
      recordSchoolDocumentAccess(resolution.doc.id, "public_view", null);
    }

    setLoadingPdf(true);
    void getSchoolDocumentBlobUrl(resolution.doc.current_attachment).then((url) => {
      if (!active) {
        if (url && url.startsWith("blob:")) URL.revokeObjectURL(url);
        return;
      }
      createdUrl = url;
      setBlobUrl(url);
      setLoadingPdf(false);
    });

    return () => {
      active = false;
      if (createdUrl && createdUrl.startsWith("blob:")) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [slug, resolution.status === "available" ? resolution.doc.id : "none"]);

  function handleCopy() {
    if (resolution.status !== "available") return;
    const path = buildPublicDocumentPath(resolution.doc.slug);
    const full = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    void navigator.clipboard?.writeText(full);
    setCopied(true);
    toast.success("Public document link copied.");
    setTimeout(() => setCopied(false), 1800);
  }

  function handlePrint() {
    if (resolution.status !== "available") return;
    try {
      iframeRef.current?.contentWindow?.focus();
      iframeRef.current?.contentWindow?.print();
    } catch {
      void downloadSchoolDocument(resolution.doc, null);
    }
  }

  if (resolution.status !== "available") {
    const message =
      resolution.status === "expired"
        ? "This publication has passed its scheduled expiry date."
        : resolution.status === "unpublished"
          ? "This document is currently unpublished."
          : resolution.status === "restricted"
            ? "This document is restricted to authorized campus members. Please sign in to the portal to access internal documents."
            : "No active public document matched this link.";

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-paper-2 px-4 py-12">
        <div className="w-full max-w-md rounded-[22px] border border-line bg-paper p-7 text-center shadow-sm">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-amber-500/15 text-amber-600">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-semibold">Document Unavailable</h1>
          <p className="mt-2 text-xs leading-relaxed text-[color:var(--ink-soft)]">{message}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link to="/">
              <GhostButton as="span">Return Home</GhostButton>
            </Link>
            <Link to="/auth">
              <PrimaryButton>Sign In to Portal</PrimaryButton>
            </Link>
          </div>
        </div>
        <footer className="mt-8 text-[11px] text-[color:var(--ink-soft)]">
          Chrysalis Connect · School Publications by SCHOLISA
        </footer>
      </div>
    );
  }

  const { doc } = resolution;

  return (
    <div className="flex min-h-screen flex-col bg-paper-2">
      <header className="border-b border-line bg-paper px-4 py-3.5 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-[color:var(--signal-soft)] text-[color:var(--signal)]">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-base font-semibold">{doc.title}</h1>
                <StatusPill status="published">v{doc.current_version}</StatusPill>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[color:var(--ink-soft)]">
                <span>{doc.category}</span>
                <span>·</span>
                <span>AY {doc.academic_year}</span>
                <span>·</span>
                <span>Published {doc.publication_date}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <GhostButton type="button" onClick={handleCopy} className="h-9 px-3 text-xs">
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Copy Link
            </GhostButton>
            {blobUrl && (
              <GhostButton type="button" onClick={handlePrint} className="h-9 px-3 text-xs">
                <Printer className="h-3.5 w-3.5" />
                Print
              </GhostButton>
            )}
            <PrimaryButton
              type="button"
              onClick={() => void downloadSchoolDocument(doc, null)}
              className="h-9 px-3.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </PrimaryButton>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-3 p-4 sm:p-6">
        {doc.description && (
          <p className="rounded-[14px] border border-line bg-paper px-4 py-3 text-xs text-[color:var(--ink-soft)]">
            {doc.description}
          </p>
        )}

        <div className="flex-1 overflow-hidden rounded-[16px] border border-line bg-paper shadow-xs">
          {loadingPdf ? (
            <div className="grid h-[74vh] place-items-center text-sm text-[color:var(--ink-soft)]">
              Loading official PDF…
            </div>
          ) : blobUrl ? (
            <iframe
              ref={iframeRef}
              title={doc.title}
              src={blobUrl}
              className="h-[78vh] w-full border-0 bg-white"
            />
          ) : (
            <div className="grid h-[65vh] place-items-center p-6 text-center">
              <div className="max-w-md space-y-2">
                <ShieldCheck className="mx-auto h-8 w-8 text-[color:var(--signal)]" />
                <p className="text-sm font-semibold">PDF binary unavailable in this browser</p>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  This local-first environment stores PDF binaries in browser IndexedDB
                  (`fileVault`). In production deployment, `/public/documents/{doc.slug}` streams
                  via object storage with `Content-Type: application/pdf`, `Content-Disposition:
                  inline`, Range support, and cache headers (`{doc.cache_etag}`).
                </p>
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="border-t border-line bg-paper px-6 py-3 text-center text-[11px] text-[color:var(--ink-soft)]">
        Chrysalis High · Official Public Document Viewer · ETag {doc.cache_etag} · Powered by
        SCHOLISA
      </footer>
    </div>
  );
}
