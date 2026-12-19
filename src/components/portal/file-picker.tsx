import { useRef, useState } from "react";
import { Paperclip } from "lucide-react";
import { toast } from "sonner";
import { HOMEWORK_FILE_ACCEPT, fileVault } from "@/lib/storage/file-vault";
import type { StoredAttachmentMeta } from "@/lib/storage/types";
import { HomeworkAttachmentList } from "./homework-attachments";
import { GhostButton } from "./ui-kit";

export type ExtendedAttachment = StoredAttachmentMeta;

/**
 * Multi-file attachment picker backed by IndexedDB (`fileVault`).
 * Supports PDF, Word, Excel, CSV, PowerPoint, OpenDocument, Images, TXT, MD, and RTF
 * up to 25 MB/file without bloating browser localStorage.
 */
export function FilePicker({
  value,
  onChange,
  folder = "homework",
  accept = HOMEWORK_FILE_ACCEPT,
  label = "Attach files",
}: {
  value: ExtendedAttachment[];
  onChange: (next: ExtendedAttachment[]) => void;
  folder?: string;
  accept?: string;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const uploaded: ExtendedAttachment[] = [];
      for (const file of Array.from(files)) {
        try {
          const saved = await fileVault.saveFile(file, folder);
          uploaded.push(saved);
        } catch (fileErr) {
          toast.error(fileErr instanceof Error ? fileErr.message : `Could not attach ${file.name}`);
        }
      }
      if (uploaded.length) {
        onChange([...value, ...uploaded]);
        toast.success(`${uploaded.length} file${uploaded.length > 1 ? "s" : ""} attached`);
      }
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        className="sr-only"
        onChange={(e) => void handleFiles(e.target.files)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <GhostButton type="button" disabled={busy} onClick={() => inputRef.current?.click()}>
          <Paperclip className="h-4 w-4" />
          {busy ? "Attaching…" : label}
        </GhostButton>
        <span className="text-[11px] text-[color:var(--ink-soft)]">
          PDF, DOC/DOCX, XLS/XLSX, CSV, PPT/PPTX, ODT/ODS/ODP, Images, TXT, MD, RTF · Max 25 MB/file
        </span>
      </div>
      <HomeworkAttachmentList
        items={value}
        onRemove={(i) => onChange(value.filter((_, idx) => idx !== i))}
      />
    </div>
  );
}
