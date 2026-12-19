import { useEffect, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { fileVault } from "@/lib/storage/file-vault";
import type { StoredAttachmentMeta } from "@/lib/storage/types";
import { cn } from "@/lib/utils";

/**
 * Renders StoredAttachmentMeta image items seamlessly whether backed by
 * IndexedDB (`idb://`) or external URLs (`https://` / `/`).
 */
export function GalleryMediaImage({
  item,
  alt,
  className,
}: {
  item: StoredAttachmentMeta | null | undefined;
  alt?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (!item?.url) return null;
    if (!item.url.startsWith("idb://")) return item.url;
    return null;
  });

  useEffect(() => {
    setFailed(false);
    if (!item?.url) {
      setResolvedUrl(null);
      return;
    }
    if (!item.url.startsWith("idb://")) {
      setResolvedUrl(item.url);
      return;
    }

    let cancelled = false;
    let revokeFn: (() => void) | null = null;
    setResolvedUrl(null);

    void fileVault
      .createPreviewUrl(item)
      .then((res) => {
        if (cancelled) {
          res?.revoke();
          return;
        }
        if (res) {
          revokeFn = res.revoke;
          setResolvedUrl(res.url);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      revokeFn?.();
    };
  }, [item]);

  if (!resolvedUrl || failed) {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-1.5 bg-paper-2 px-3 py-4 text-center text-[color:var(--ink-soft)]",
          className,
        )}
      >
        <ImageIcon className="h-6 w-6 opacity-50" />
        <span className="text-[11px] font-medium">
          {failed ? "Unavailable in this browser" : "No media"}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt ?? item?.name ?? "Gallery photo"}
      onError={() => setFailed(true)}
      className={className}
      loading="lazy"
    />
  );
}
