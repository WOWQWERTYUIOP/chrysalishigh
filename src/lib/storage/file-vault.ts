import type { HomeworkAttachment, StoredAttachmentMeta } from "./types";

const IDB_NAME = "chrysalis-erp-files-v1";
const IDB_VERSION = 1;
const IDB_STORE = "attachments";

export const MAX_HOMEWORK_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB per file in IndexedDB

export const ALLOWED_HOMEWORK_EXTENSIONS = [
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "csv",
  "ppt",
  "pptx",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "txt",
  "md",
  "rtf",
  "odt",
  "ods",
  "odp",
] as const;

export const REJECTED_DANGEROUS_EXTENSIONS = new Set([
  "exe",
  "bat",
  "cmd",
  "com",
  "msi",
  "msp",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "psm1",
  "vbs",
  "vbe",
  "js",
  "jse",
  "mjs",
  "cjs",
  "wsf",
  "wsh",
  "hta",
  "scr",
  "cpl",
  "dll",
  "sys",
  "drv",
  "pif",
  "jar",
  "app",
  "dmg",
  "pkg",
  "deb",
  "rpm",
  "apk",
  "ipa",
  "svg",
  "html",
  "htm",
  "xhtml",
  "php",
  "py",
  "rb",
  "pl",
]);

export const HOMEWORK_FILE_ACCEPT = ALLOWED_HOMEWORK_EXTENSIONS.map((e) => `.${e}`).join(",");

const ALLOWED_SET = new Set<string>(ALLOWED_HOMEWORK_EXTENSIONS);

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  txt: "text/plain",
  md: "text/markdown",
  rtf: "application/rtf",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
};

const MAX_EXTRACTED_TEXT_CHARS = 20_000;
const MAX_EXTRACT_SOURCE_BYTES = 8 * 1024 * 1024; // 8 MB safety cap for client-side indexing

interface VaultRecord {
  id: string;
  name: string;
  mimeType: string;
  extension: string;
  size: number;
  uploadedAt: string;
  blob: Blob;
  extractedText?: string;
}

const memoryFallback = new Map<string, VaultRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error("Failed to open IndexedDB attachment vault."));
  });
}

export function extractExtension(filename: string): string {
  const clean = filename.trim();
  const dot = clean.lastIndexOf(".");
  if (dot <= 0 || dot === clean.length - 1) return "";
  return clean.slice(dot + 1).toLowerCase();
}

function makeAttachmentId(folder: string, filename: string): string {
  const safeName = filename.replace(/[^\w.-]+/g, "_").slice(0, 60);
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(36).slice(2, 10);
  return `${folder}/${Date.now()}-${rand}-${safeName}`;
}

function hasExecutableSignature(bytes: Uint8Array): string | null {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) {
    return "Windows PE/MZ executable signature detected.";
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x7f &&
    bytes[1] === 0x45 &&
    bytes[2] === 0x4c &&
    bytes[3] === 0x46
  ) {
    return "ELF binary executable signature detected.";
  }
  if (
    bytes.length >= 4 &&
    ((bytes[0] === 0xfe &&
      bytes[1] === 0xed &&
      bytes[2] === 0xfa &&
      (bytes[3] === 0xce || bytes[3] === 0xcf)) ||
      ((bytes[0] === 0xcf || bytes[0] === 0xce) &&
        bytes[1] === 0xfa &&
        bytes[2] === 0xed &&
        bytes[3] === 0xfe))
  ) {
    return "Mach-O executable signature detected.";
  }
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) {
    return "Executable shell script (#!) signature detected.";
  }
  return null;
}

export async function validateAttachmentFile(
  file: File,
): Promise<{ extension: string; mimeType: string }> {
  const ext = extractExtension(file.name);
  if (!ext) {
    throw new Error(`"${file.name}" has no file extension and cannot be uploaded.`);
  }
  if (REJECTED_DANGEROUS_EXTENSIONS.has(ext)) {
    throw new Error(`Blocked "${file.name}": .${ext} files are not allowed for security reasons.`);
  }
  if (!ALLOWED_SET.has(ext)) {
    throw new Error(
      `Unsupported file format ".${ext}" for "${file.name}". Allowed: PDF, Word, Excel, CSV, PowerPoint, OpenDocument, Images, TXT, MD, RTF.`,
    );
  }
  if (file.size > MAX_HOMEWORK_ATTACHMENT_BYTES) {
    throw new Error(
      `"${file.name}" (${formatFileSize(file.size)}) exceeds the 25 MB per-file limit.`,
    );
  }

  const headSlice = file.slice(0, 16);
  const buf = await headSlice.arrayBuffer();
  const bytes = new Uint8Array(buf);

  const execHit = hasExecutableSignature(bytes);
  if (execHit) {
    throw new Error(`Rejected "${file.name}": ${execHit}`);
  }

  if (bytes.length > 0) {
    if (ext === "pdf") {
      const ascii = String.fromCharCode(...bytes);
      if (!ascii.includes("%PDF-")) {
        throw new Error(`Rejected "${file.name}": file header is not a valid PDF document.`);
      }
    } else if (ext === "png") {
      if (
        bytes.length < 8 ||
        bytes[0] !== 0x89 ||
        bytes[1] !== 0x50 ||
        bytes[2] !== 0x4e ||
        bytes[3] !== 0x47
      ) {
        throw new Error(`Rejected "${file.name}": file header is not a valid PNG image.`);
      }
    } else if (ext === "jpg" || ext === "jpeg") {
      if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
        throw new Error(`Rejected "${file.name}": file header is not a valid JPEG image.`);
      }
    } else if (ext === "gif") {
      const ascii = String.fromCharCode(...bytes.slice(0, 4));
      if (ascii !== "GIF8") {
        throw new Error(`Rejected "${file.name}": file header is not a valid GIF image.`);
      }
    } else if (ext === "webp") {
      const riff = String.fromCharCode(...bytes.slice(0, 4));
      const webp = String.fromCharCode(...bytes.slice(8, 12));
      if (riff !== "RIFF" || webp !== "WEBP") {
        throw new Error(`Rejected "${file.name}": file header is not a valid WEBP image.`);
      }
    } else if (ext === "txt" || ext === "csv" || ext === "md") {
      if (bytes.some((b) => b === 0)) {
        throw new Error(`Rejected "${file.name}": binary data detected inside plain text file.`);
      }
    }
  }

  const resolvedMime = file.type || MIME_BY_EXT[ext] || "application/octet-stream";
  return { extension: ext, mimeType: resolvedMime };
}

export function isSafeAttachmentUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("data:text/html") ||
    lower.startsWith("data:image/svg+xml")
  ) {
    return false;
  }
  return (
    lower.startsWith("idb://") ||
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("blob:") ||
    lower.startsWith("data:image/") ||
    lower.startsWith("data:application/pdf") ||
    lower.startsWith("/") ||
    lower.startsWith("#")
  );
}

export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

export function resolveAttachmentMeta(att: StoredAttachmentMeta): {
  id: string;
  name: string;
  extension: string;
  mimeType: string;
  storageKey: string | null;
  storageBackend: "indexeddb" | "external";
} {
  const ext = (att.extension || extractExtension(att.name) || "").toLowerCase();
  const storageKey =
    att.storageKey || (att.url?.startsWith("idb://") ? att.url.slice("idb://".length) : null);
  const storageBackend: "indexeddb" | "external" =
    att.storageBackend === "indexeddb" || Boolean(storageKey) ? "indexeddb" : "external";
  return {
    id: att.id || storageKey || att.url || att.name,
    name: att.name,
    extension: ext,
    mimeType: att.mimeType || att.type || MIME_BY_EXT[ext] || "application/octet-stream",
    storageKey,
    storageBackend,
  };
}

export function getPreviewKind(att: StoredAttachmentMeta): "image" | "pdf" | "text" | null {
  const { extension, mimeType } = resolveAttachmentMeta(att);
  if (
    ["png", "jpg", "jpeg", "webp", "gif"].includes(extension) ||
    (mimeType.startsWith("image/") && !mimeType.includes("svg"))
  ) {
    return "image";
  }
  if (extension === "pdf" || mimeType === "application/pdf") {
    return "pdf";
  }
  if (
    ["txt", "csv", "md"].includes(extension) ||
    mimeType.startsWith("text/plain") ||
    mimeType === "text/csv" ||
    mimeType === "text/markdown"
  ) {
    return "text";
  }
  return null;
}

export function getFileBadge(att: StoredAttachmentMeta): string {
  const { extension } = resolveAttachmentMeta(att);
  if (extension) return extension.toUpperCase();
  return "FILE";
}

function normalizeExtractedText(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_EXTRACTED_TEXT_CHARS);
}

function decodeXmlEntities(xmlText: string): string {
  return xmlText
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : " ";
    });
}

async function decompressBytes(
  bytes: Uint8Array,
  format: "deflate" | "deflate-raw",
): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;
  try {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    void writer
      .write(copy)
      .then(() => writer.close())
      .catch(() => {});
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

function extractPdfOperatorsText(rawLatin1: string): string {
  const chunks: string[] = [];
  // Match parenthesized PDF string literals used in Tj / TJ text operators
  const regex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawLatin1)) !== null) {
    const cleaned = match[1]
      .replace(/\\n/g, " ")
      .replace(/\\r/g, " ")
      .replace(/\\t/g, " ")
      .replace(/\\\(/g, "(")
      .replace(/\\\)/g, ")")
      .replace(/\\\\/g, "\\");
    // Filter out control-heavy binary artifacts
    const printableCount = (cleaned.match(/[A-Za-z0-9\s.,:;!?'"()\-_/]/g) ?? []).length;
    if (cleaned.trim().length >= 2 && printableCount / cleaned.length >= 0.7) {
      chunks.push(cleaned);
    }
    if (chunks.join(" ").length > MAX_EXTRACTED_TEXT_CHARS) break;
  }
  return chunks.join(" ");
}

async function extractPdfText(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const latin1 = new TextDecoder("latin1").decode(buf);
  const parts: string[] = [];

  // 1. Direct uncompressed text operators in PDF
  const direct = extractPdfOperatorsText(latin1);
  if (direct) parts.push(direct);

  // 2. Attempt native deflate decompression on PDF streams
  let searchPos = 0;
  let totalChars = parts.join(" ").length;
  while (totalChars < MAX_EXTRACTED_TEXT_CHARS) {
    const streamIdx = latin1.indexOf("stream", searchPos);
    if (streamIdx === -1) break;
    let dataStart = streamIdx + 6;
    if (latin1[dataStart] === "\r" && latin1[dataStart + 1] === "\n") dataStart += 2;
    else if (latin1[dataStart] === "\n" || latin1[dataStart] === "\r") dataStart += 1;

    const endIdx = latin1.indexOf("endstream", dataStart);
    if (endIdx === -1) break;
    searchPos = endIdx + 9;

    const slice = buf.slice(dataStart, endIdx);
    // Trim trailing CR/LF before endstream
    let trimmedEnd = slice.length;
    while (trimmedEnd > 0 && (slice[trimmedEnd - 1] === 0x0a || slice[trimmedEnd - 1] === 0x0d)) {
      trimmedEnd -= 1;
    }
    const streamBytes = slice.subarray(0, trimmedEnd);
    if (streamBytes.length > 4 && streamBytes.length < 2 * 1024 * 1024) {
      const inflated = await decompressBytes(streamBytes, "deflate");
      if (inflated) {
        const inflatedText = new TextDecoder("latin1").decode(inflated);
        const extracted = extractPdfOperatorsText(inflatedText);
        if (extracted) {
          parts.push(extracted);
          totalChars += extracted.length;
        }
      }
    }
  }

  return normalizeExtractedText(parts.join(" "));
}

function isSearchableXmlZipEntry(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === "word/document.xml" ||
    lower === "word/header1.xml" ||
    lower === "word/footer1.xml" ||
    lower === "xl/sharedstrings.xml" ||
    /^xl\/worksheets\/sheet\d+\.xml$/.test(lower) ||
    /^ppt\/slides\/slide\d+\.xml$/.test(lower) ||
    /^ppt\/notes\/notes[a-z0-9]*\.xml$/.test(lower) ||
    lower === "content.xml"
  );
}

async function extractZipXmlText(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const parts: string[] = [];

  // Locate End of Central Directory (PK\x05\x06) near end of file for accurate compressed sizes (handles data descriptors)
  let eocdOffset = -1;
  const minSearch = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= minSearch; i -= 1) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocdOffset = i;
      break;
    }
  }

  const readEntry = async (
    name: string,
    method: number,
    compSize: number,
    localHeaderOffset: number,
  ) => {
    if (!isSearchableXmlZipEntry(name) || compSize <= 0 || localHeaderOffset + 30 > buf.length)
      return;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) return;
    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.length) return;

    const compBytes = buf.subarray(dataStart, dataEnd);
    let rawBytes: Uint8Array | null = null;
    if (method === 0) {
      rawBytes = compBytes;
    } else if (method === 8) {
      rawBytes = await decompressBytes(compBytes, "deflate-raw");
    }
    if (!rawBytes) return;

    const xml = new TextDecoder("utf-8", { fatal: false }).decode(rawBytes);
    const plain = decodeXmlEntities(xml.replace(/<[^>]+>/g, " "));
    if (plain.trim()) parts.push(plain);
  };

  if (eocdOffset !== -1) {
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    let ptr = cdOffset;
    const cdEnd = Math.min(buf.length, cdOffset + cdSize);
    while (ptr + 46 <= cdEnd && view.getUint32(ptr, true) === 0x02014b50) {
      const method = view.getUint16(ptr + 10, true);
      const compSize = view.getUint32(ptr + 20, true);
      const nameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localOffset = view.getUint32(ptr + 42, true);
      const nameBytes = buf.subarray(ptr + 46, ptr + 46 + nameLen);
      const name = new TextDecoder("utf-8").decode(nameBytes);
      await readEntry(name, method, compSize, localOffset);
      ptr += 46 + nameLen + extraLen + commentLen;
      if (parts.join(" ").length >= MAX_EXTRACTED_TEXT_CHARS) break;
    }
  } else {
    // Fallback: scan local file headers sequentially when compressed size is inline
    let ptr = 0;
    while (ptr + 30 <= buf.length && view.getUint32(ptr, true) === 0x04034b50) {
      const flags = view.getUint16(ptr + 6, true);
      const method = view.getUint16(ptr + 8, true);
      const compSize = view.getUint32(ptr + 18, true);
      const nameLen = view.getUint16(ptr + 26, true);
      const extraLen = view.getUint16(ptr + 28, true);
      const name = new TextDecoder("utf-8").decode(buf.subarray(ptr + 30, ptr + 30 + nameLen));
      if ((flags & 0x08) !== 0 || compSize === 0) break;
      await readEntry(name, method, compSize, ptr);
      ptr += 30 + nameLen + extraLen + compSize;
      if (parts.join(" ").length >= MAX_EXTRACTED_TEXT_CHARS) break;
    }
  }

  return normalizeExtractedText(parts.join(" "));
}

export async function extractSearchableText(blob: Blob, extension: string): Promise<string> {
  const ext = extension.toLowerCase();
  if (blob.size <= 0 || blob.size > MAX_EXTRACT_SOURCE_BYTES) return "";

  try {
    if (ext === "txt" || ext === "csv" || ext === "md") {
      return normalizeExtractedText(await blob.text());
    }
    if (ext === "rtf") {
      const raw = await blob.text();
      const stripped = raw
        .replace(/\\par[d]?/g, " ")
        .replace(/\\[a-z]+-?\d*\s?/gi, " ")
        .replace(/[{}]/g, " ");
      return normalizeExtractedText(stripped);
    }
    if (ext === "pdf") {
      return await extractPdfText(blob);
    }
    if (["docx", "xlsx", "pptx", "odt", "ods", "odp"].includes(ext)) {
      return await extractZipXmlText(blob);
    }
  } catch {
    return "";
  }
  return "";
}

export const fileVault = {
  async saveFile(file: File, folder = "homework"): Promise<HomeworkAttachment> {
    const { extension, mimeType } = await validateAttachmentFile(file);
    const id = makeAttachmentId(folder, file.name);
    const uploadedAt = new Date().toISOString();
    const extractedText = await extractSearchableText(file, extension);
    const record: VaultRecord = {
      id,
      name: file.name,
      mimeType,
      extension,
      size: file.size,
      uploadedAt,
      blob: file,
      extractedText,
    };

    if (hasIndexedDb()) {
      const db = await openVaultDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error("Could not store attachment in browser vault."));
      });
      db.close();
    } else {
      memoryFallback.set(id, record);
    }

    return {
      id,
      name: file.name,
      url: `idb://${id}`,
      type: mimeType,
      mimeType,
      extension,
      size: file.size,
      storageBackend: "indexeddb",
      storageKey: id,
      uploadedAt,
    };
  },

  async getSearchableTextMap(attachments: StoredAttachmentMeta[]): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const keysToFetch = new Map<string, StoredAttachmentMeta>();
    for (const att of attachments) {
      const meta = resolveAttachmentMeta(att);
      if (
        meta.storageBackend === "indexeddb" &&
        meta.storageKey &&
        !keysToFetch.has(meta.storageKey)
      ) {
        keysToFetch.set(meta.storageKey, att);
      }
    }
    if (keysToFetch.size === 0) return result;

    if (hasIndexedDb()) {
      try {
        const db = await openVaultDb();
        const records = await Promise.all(
          Array.from(keysToFetch.keys()).map(
            (key) =>
              new Promise<VaultRecord | undefined>((resolve) => {
                const tx = db.transaction(IDB_STORE, "readonly");
                const req = tx.objectStore(IDB_STORE).get(key);
                req.onsuccess = () => resolve(req.result as VaultRecord | undefined);
                req.onerror = () => resolve(undefined);
              }),
          ),
        );
        for (const rec of records) {
          if (!rec) continue;
          if (typeof rec.extractedText === "string") {
            if (rec.extractedText) result.set(rec.id, rec.extractedText);
          } else if (rec.blob) {
            const text = await extractSearchableText(rec.blob, rec.extension);
            if (text) result.set(rec.id, text);
            try {
              const tx = db.transaction(IDB_STORE, "readwrite");
              tx.objectStore(IDB_STORE).put({ ...rec, extractedText: text });
            } catch {
              // Ignore opportunistic backfill write error
            }
          }
        }
        db.close();
      } catch {
        // Fallback to memory map if IDB unavailable
      }
    }

    for (const key of keysToFetch.keys()) {
      if (result.has(key)) continue;
      const mem = memoryFallback.get(key);
      if (!mem) continue;
      if (typeof mem.extractedText === "string") {
        if (mem.extractedText) result.set(key, mem.extractedText);
      } else if (mem.blob) {
        const text = await extractSearchableText(mem.blob, mem.extension);
        mem.extractedText = text;
        if (text) result.set(key, text);
      }
    }

    return result;
  },

  async getBlob(att: StoredAttachmentMeta): Promise<Blob | null> {
    const meta = resolveAttachmentMeta(att);
    if (meta.storageBackend === "indexeddb" && meta.storageKey) {
      if (hasIndexedDb()) {
        const db = await openVaultDb();
        const rec = await new Promise<VaultRecord | undefined>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, "readonly");
          const req = tx.objectStore(IDB_STORE).get(meta.storageKey!);
          req.onsuccess = () => resolve(req.result as VaultRecord | undefined);
          req.onerror = () => reject(req.error ?? new Error("Failed to read attachment."));
        });
        db.close();
        if (rec?.blob) return rec.blob;
      }
      const mem = memoryFallback.get(meta.storageKey);
      if (mem?.blob) return mem.blob;
      return null;
    }

    if (att.url && att.url.startsWith("data:") && isSafeAttachmentUrl(att.url)) {
      const res = await fetch(att.url);
      return res.blob();
    }
    return null;
  },

  async createPreviewUrl(
    att: StoredAttachmentMeta,
  ): Promise<{ url: string; revoke: () => void } | null> {
    const blob = await this.getBlob(att);
    if (blob) {
      const objUrl = URL.createObjectURL(blob);
      return { url: objUrl, revoke: () => URL.revokeObjectURL(objUrl) };
    }
    if (isSafeAttachmentUrl(att.url) && !att.url.startsWith("idb://")) {
      return { url: att.url, revoke: () => {} };
    }
    return null;
  },

  async readTextContent(att: StoredAttachmentMeta): Promise<string | null> {
    const blob = await this.getBlob(att);
    if (!blob) return null;
    const text = await blob.text();
    // Cap preview at 250 KB of text for responsive rendering
    if (text.length > 250_000) {
      return `${text.slice(0, 250_000)}\n\n… (Truncated preview — download the file to read in full.)`;
    }
    return text;
  },

  async downloadFile(att: StoredAttachmentMeta): Promise<boolean> {
    const blob = await this.getBlob(att);
    if (blob && typeof document !== "undefined") {
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = att.name || "attachment";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
      return true;
    }
    if (
      isSafeAttachmentUrl(att.url) &&
      !att.url.startsWith("idb://") &&
      typeof document !== "undefined"
    ) {
      const a = document.createElement("a");
      a.href = att.url;
      a.download = att.name || "attachment";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return true;
    }
    return false;
  },

  async deleteFile(storageKey: string): Promise<void> {
    memoryFallback.delete(storageKey);
    if (!hasIndexedDb()) return;
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(storageKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  },

  async listAllRecords(): Promise<VaultRecord[]> {
    const byId = new Map<string, VaultRecord>();
    for (const [id, rec] of memoryFallback.entries()) {
      byId.set(id, rec);
    }
    if (hasIndexedDb()) {
      try {
        const db = await openVaultDb();
        const rows = await new Promise<VaultRecord[]>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, "readonly");
          const req = tx.objectStore(IDB_STORE).getAll();
          req.onsuccess = () => resolve((req.result as VaultRecord[]) ?? []);
          req.onerror = () => reject(req.error ?? new Error("Failed to list IndexedDB vault."));
        });
        db.close();
        for (const rec of rows) {
          byId.set(rec.id, rec);
        }
      } catch {
        // Return memory records if IDB is unavailable
      }
    }
    return Array.from(byId.values());
  },

  async getStats(): Promise<{
    count: number;
    totalBytes: number;
    backend: "indexeddb" | "memory";
  }> {
    const records = await this.listAllRecords();
    const totalBytes = records.reduce((sum, r) => sum + (r.size || r.blob?.size || 0), 0);
    return {
      count: records.length,
      totalBytes,
      backend: hasIndexedDb() ? "indexeddb" : "memory",
    };
  },

  async exportAllRecords(): Promise<
    Array<{
      id: string;
      name: string;
      mimeType: string;
      extension: string;
      size: number;
      uploadedAt: string;
      extractedText?: string;
      base64: string;
    }>
  > {
    const records = await this.listAllRecords();
    const out: Array<{
      id: string;
      name: string;
      mimeType: string;
      extension: string;
      size: number;
      uploadedAt: string;
      extractedText?: string;
      base64: string;
    }> = [];

    for (const rec of records) {
      const buf = new Uint8Array(await rec.blob.arrayBuffer());
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < buf.length; i += chunk) {
        binary += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      const base64 =
        typeof btoa === "function" ? btoa(binary) : Buffer.from(buf).toString("base64");
      out.push({
        id: rec.id,
        name: rec.name,
        mimeType: rec.mimeType,
        extension: rec.extension,
        size: rec.size,
        uploadedAt: rec.uploadedAt,
        extractedText: rec.extractedText,
        base64,
      });
    }
    return out;
  },

  async importRecords(
    items: Array<{
      id: string;
      name: string;
      mimeType: string;
      extension: string;
      size: number;
      uploadedAt: string;
      extractedText?: string;
      base64: string;
    }>,
    opts?: { overwriteExisting?: boolean },
  ): Promise<{ imported: number; skipped: number }> {
    const existingIds = new Set((await this.listAllRecords()).map((r) => r.id));
    let imported = 0;
    let skipped = 0;

    for (const item of items) {
      if (!item?.id || !item?.name || typeof item.base64 !== "string") {
        skipped += 1;
        continue;
      }
      if (existingIds.has(item.id) && !opts?.overwriteExisting) {
        skipped += 1;
        continue;
      }
      let bytes: Uint8Array;
      if (typeof atob === "function") {
        const binary = atob(item.base64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
      } else {
        bytes = new Uint8Array(Buffer.from(item.base64, "base64"));
      }
      const arrayBuf = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const blob = new Blob([arrayBuf], { type: item.mimeType || "application/octet-stream" });
      const record: VaultRecord = {
        id: item.id,
        name: item.name,
        mimeType: item.mimeType || "application/octet-stream",
        extension: item.extension || extractExtension(item.name),
        size: item.size || bytes.byteLength,
        uploadedAt: item.uploadedAt || new Date().toISOString(),
        blob,
        extractedText: item.extractedText,
      };
      if (hasIndexedDb()) {
        const db = await openVaultDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(record);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error("Failed to import attachment."));
        });
        db.close();
      } else {
        memoryFallback.set(record.id, record);
      }
      imported += 1;
    }
    return { imported, skipped };
  },
};
