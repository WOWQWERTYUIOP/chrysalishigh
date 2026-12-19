import { useEffect, useRef, useState } from "react";
import { Download, FileText, Printer, X } from "lucide-react";
import { GhostButton, useEscapeKey } from "@/components/portal/ui-kit";
import { fileVault } from "@/lib/storage/file-vault";
import type { StoredAttachmentMeta } from "@/lib/storage/types";

export function PdfPreviewModal({
  open,
  title,
  subtitle,
  attachment,
  onDownload,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  attachment: StoredAttachmentMeta | null;
  onDownload?: () => void;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [missingBinary, setMissingBinary] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEscapeKey(open, onClose);

  useEffect(() => {
    let active = true;
    let revokeFn: (() => void) | null = null;
    if (!open || !attachment) {
      setBlobUrl(null);
      setMissingBinary(false);
      return;
    }
    setLoading(true);
    setMissingBinary(false);
    void fileVault.createPreviewUrl(attachment).then((res) => {
      if (!active) {
        res?.revoke();
        return;
      }
      revokeFn = res?.revoke ?? null;
      setBlobUrl(res?.url ?? null);
      setMissingBinary(!res?.url);
      setLoading(false);
    });
    return () => {
      active = false;
      revokeFn?.();
    };
  }, [open, attachment]);

  if (!open || !attachment) return null;

  function handlePrint() {
    try {
      iframeRef.current?.contentWindow?.focus();
      iframeRef.current?.contentWindow?.print();
    } catch {
      void fileVault.downloadFile(attachment!);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-[20px] border border-line bg-paper shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] bg-[color:var(--signal-soft)] text-[color:var(--signal)]">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold">{title}</h3>
              {subtitle && (
                <p className="truncate text-[11px] text-[color:var(--ink-soft)]">{subtitle}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {blobUrl && (
              <GhostButton type="button" onClick={handlePrint} className="h-8 px-3 text-xs">
                <Printer className="h-3.5 w-3.5" />
                Print
              </GhostButton>
            )}
            <GhostButton
              type="button"
              onClick={() => {
                if (onDownload) onDownload();
                else void fileVault.downloadFile(attachment);
              }}
              className="h-8 px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </GhostButton>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close PDF preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] border border-line text-[color:var(--ink-soft)] hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="relative flex-1 bg-paper-2/60">
          {loading ? (
            <div className="grid h-full place-items-center text-sm text-[color:var(--ink-soft)]">
              Loading PDF preview from local vault…
            </div>
          ) : missingBinary || !blobUrl ? (
            <div className="grid h-full place-items-center p-6 text-center">
              <div className="max-w-md space-y-2">
                <p className="text-sm font-semibold">
                  PDF binary unavailable in this browser session
                </p>
                <p className="text-xs text-[color:var(--ink-soft)]">
                  Files are currently stored in this browser’s IndexedDB vault (`{attachment.name}
                  `). In production, this viewer streams from object storage via signed URLs or
                  `/api/documents` with `Content-Type: application/pdf` and `Content-Disposition:
                  inline`.
                </p>
              </div>
            </div>
          ) : (
            <iframe
              ref={iframeRef}
              title={title}
              src={blobUrl}
              className="h-full w-full border-0 bg-white"
            />
          )}
        </div>
      </div>
    </div>
  );
}
