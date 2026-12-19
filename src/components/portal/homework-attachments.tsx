import { useEffect, useState } from "react";
import {
  Download,
  Eye,
  File,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Presentation,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { StoredAttachmentMeta } from "@/lib/storage/types";
import {
  fileVault,
  formatFileSize,
  getFileBadge,
  getPreviewKind,
  resolveAttachmentMeta,
} from "@/lib/storage/file-vault";

function AttachmentIcon({ item }: { item: StoredAttachmentMeta }) {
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

export function AttachmentPreviewModal({
  attachment,
  onClose,
}: {
  attachment: StoredAttachmentMeta | null;
  onClose: () => void;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const kind = attachment ? getPreviewKind(attachment) : null;

  useEffect(() => {
    if (!attachment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [attachment, onClose]);

  useEffect(() => {
    if (!attachment) {
      setObjectUrl(null);
      setTextContent(null);
      setError(null);
      return;
    }

    let cancelled = false;
    let revokeFn: (() => void) | null = null;
    setLoading(true);
    setError(null);
    setObjectUrl(null);
    setTextContent(null);

    (async () => {
      try {
        if (kind === "text") {
          const text = await fileVault.readTextContent(attachment);
          if (cancelled) return;
          if (text === null) {
            setError("Preview unavailable on this browser session. Try downloading instead.");
          } else {
            setTextContent(text);
          }
        } else if (kind === "image" || kind === "pdf") {
          const res = await fileVault.createPreviewUrl(attachment);
          if (cancelled) {
            res?.revoke();
            return;
          }
          if (!res) {
            setError("File data could not be loaded from local storage on this browser.");
          } else {
            revokeFn = res.revoke;
            setObjectUrl(res.url);
          }
        } else {
          setError(
            "Inline preview is not supported for this file format. Use Download to open it.",
          );
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load file preview.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      revokeFn?.();
    };
  }, [attachment, kind]);

  if (!attachment) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${attachment.name}`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-[20px] border border-line bg-paper shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <AttachmentIcon item={attachment} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{attachment.name}</p>
              <p className="text-[11px] text-[color:var(--ink-soft)]">
                {getFileBadge(attachment)}
                {attachment.size ? ` · ${formatFileSize(attachment.size)}` : ""}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const ok = await fileVault.downloadFile(attachment);
                if (!ok) toast.error("Could not find file bytes in this browser.");
              }}
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-line bg-paper-2 px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-[color:var(--signal)]/50"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="grid h-8 w-8 place-items-center rounded-[10px] border border-line bg-paper-2 text-[color:var(--ink-soft)] transition hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 sm:p-5">
          {loading ? (
            <div className="flex h-64 items-center justify-center text-sm text-[color:var(--ink-soft)]">
              Loading preview…
            </div>
          ) : error ? (
            <div className="rounded-[14px] border border-dashed border-line bg-paper-2/60 p-8 text-center">
              <p className="text-sm font-medium text-foreground">{error}</p>
            </div>
          ) : kind === "image" && objectUrl ? (
            <div className="flex justify-center">
              <img
                src={objectUrl}
                alt={attachment.name}
                className="max-h-[70vh] max-w-full rounded-[12px] border border-line object-contain"
              />
            </div>
          ) : kind === "pdf" && objectUrl ? (
            <iframe
              src={objectUrl}
              title={attachment.name}
              className="h-[72vh] w-full rounded-[12px] border border-line bg-white"
            />
          ) : kind === "text" && textContent !== null ? (
            <pre className="max-h-[70vh] overflow-auto whitespace-pre-wrap break-words rounded-[12px] border border-line bg-paper-2 p-4 font-mono text-xs leading-relaxed text-foreground">
              {textContent}
            </pre>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function HomeworkAttachmentList({
  items,
  onRemove,
  variant = "default",
}: {
  items: StoredAttachmentMeta[];
  onRemove?: (index: number) => void;
  variant?: "default" | "inline";
}) {
  const [previewItem, setPreviewItem] = useState<StoredAttachmentMeta | null>(null);

  if (!items.length) return null;

  async function handleDownload(item: StoredAttachmentMeta) {
    const ok = await fileVault.downloadFile(item);
    if (!ok) {
      toast.error(`"${item.name}" is unavailable in this browser's local file vault.`);
    }
  }

  if (variant === "inline") {
    return (
      <>
        <div className="mt-3 flex flex-wrap items-start gap-2 text-xs">
          <span className="pt-1 font-semibold text-foreground">Attachments:</span>
          <ul className="flex flex-1 flex-wrap items-center gap-2">
            {items.map((item, i) => {
              const previewable = getPreviewKind(item) !== null;
              const badge = getFileBadge(item);
              const sizeLabel = formatFileSize(item.size);
              return (
                <li
                  key={`${item.id ?? item.url}-${i}`}
                  className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-[8px] border border-line bg-paper px-2.5 py-1 text-xs"
                >
                  <AttachmentIcon item={item} />
                  <button
                    type="button"
                    onClick={() => {
                      if (previewable) {
                        setPreviewItem(item);
                      } else {
                        void handleDownload(item);
                      }
                    }}
                    className="max-w-[220px] truncate text-left font-medium text-[color:var(--signal)] underline-offset-2 hover:underline"
                    title={item.name}
                  >
                    {item.name}
                  </button>
                  <span className="font-mono text-[10px] uppercase text-[color:var(--ink-soft)]">
                    {badge}
                    {sizeLabel !== "—" ? ` · ${sizeLabel}` : ""}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {previewable && (
                      <button
                        type="button"
                        onClick={() => setPreviewItem(item)}
                        className="inline-flex items-center gap-1 rounded border border-line bg-paper-2 px-1.5 py-0.5 text-[10px] font-medium text-foreground transition hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                      >
                        <Eye className="h-3 w-3" />
                        Preview
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDownload(item)}
                      className="inline-flex items-center gap-1 rounded border border-line bg-paper-2 px-1.5 py-0.5 text-[10px] font-medium text-foreground transition hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                    >
                      <Download className="h-3 w-3" />
                      Download
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <AttachmentPreviewModal attachment={previewItem} onClose={() => setPreviewItem(null)} />
      </>
    );
  }

  return (
    <>
      <ul className="mt-3 space-y-2">
        {items.map((item, i) => {
          const previewable = getPreviewKind(item) !== null;
          const badge = getFileBadge(item);
          const sizeLabel = formatFileSize(item.size);
          return (
            <li
              key={`${item.id ?? item.url}-${i}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-line bg-paper-2/70 px-3 py-2 text-xs"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <AttachmentIcon item={item} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-foreground" title={item.name}>
                    {item.name}
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[color:var(--ink-soft)]">
                    <span className="rounded bg-paper px-1.5 py-0.5 font-mono font-semibold uppercase tracking-wider">
                      {badge}
                    </span>
                    {sizeLabel !== "—" && <span>{sizeLabel}</span>}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {previewable && (
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="inline-flex items-center gap-1 rounded-[8px] border border-line bg-paper px-2.5 py-1 text-[11px] font-medium text-foreground transition hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDownload(item)}
                  className="inline-flex items-center gap-1 rounded-[8px] border border-line bg-paper px-2.5 py-1 text-[11px] font-medium text-foreground transition hover:border-[color:var(--signal)]/50 hover:text-[color:var(--signal)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                {onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(i)}
                    aria-label={`Remove ${item.name}`}
                    className="grid h-7 w-7 place-items-center rounded-[8px] border border-line bg-paper text-[color:var(--ink-soft)] transition hover:border-destructive/40 hover:text-destructive"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <AttachmentPreviewModal attachment={previewItem} onClose={() => setPreviewItem(null)} />
    </>
  );
}
