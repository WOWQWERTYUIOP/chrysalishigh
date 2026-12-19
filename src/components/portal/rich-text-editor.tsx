import { useEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  Highlighter,
  Image as ImageIcon,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Outdent,
  Underline,
} from "lucide-react";
import { toast } from "sonner";
import { escapeHtml, sanitizeRichTextHtml, sanitizeSafeUrl } from "@/lib/html-sanitizer";
import { cn } from "@/lib/utils";

/**
 * Dependency-free Rich Text WYSIWYG Editor for Notice Board Details.
 * Supports formatting, alignment, lists, indentation, font sizes, text/highlight colors, links, and inline images.
 */
export function RichTextEditor({
  value,
  onChange,
  placeholder = "Write detailed notice announcement...",
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("https://");
  const [linkLabel, setLinkLabel] = useState("");
  const [imageOpen, setImageOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [textColor, setTextColor] = useState("#1e293b");
  const [bgColor, setBgColor] = useState("#fef08a");

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const safeValue = sanitizeRichTextHtml(value || "");
    if (el.innerHTML !== safeValue && document.activeElement !== el) {
      el.innerHTML = safeValue;
    }
  }, [value]);

  const exec = (cmd: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, arg);
    if (editorRef.current) onChange(sanitizeRichTextHtml(editorRef.current.innerHTML));
  };

  const applyLink = () => {
    if (!linkUrl.trim()) return;
    const safeUrl = sanitizeSafeUrl(linkUrl, "link");
    if (!safeUrl) {
      toast.error("Please enter a valid http(s), mailto, tel, or relative URL.");
      return;
    }
    const label = escapeHtml(linkLabel.trim() || safeUrl);
    exec(
      "insertHTML",
      `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;color:#2563eb;">${label}</a>`,
    );
    setLinkOpen(false);
    setLinkUrl("https://");
    setLinkLabel("");
  };

  const applyImage = () => {
    if (!imageUrl.trim()) return;
    const safeSrc = sanitizeSafeUrl(imageUrl, "image");
    if (!safeSrc) {
      toast.error("Please enter a valid http(s) image URL or raster PNG/JPEG/GIF/WebP data URL.");
      return;
    }
    exec("insertHTML", `<img src="${escapeHtml(safeSrc)}" alt="Notice attachment" />`);
    setImageOpen(false);
    setImageUrl("");
  };

  const ToolBtn = ({
    onClick,
    title,
    children,
  }: {
    onClick: () => void;
    title: string;
    children: React.ReactNode;
  }) => (
    <button
      type="button"
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
      title={title}
      aria-label={title}
      className="grid h-7 w-7 place-items-center rounded-[7px] text-[color:var(--ink-soft)] transition hover:bg-paper hover:text-foreground"
    >
      {children}
    </button>
  );

  return (
    <div className="overflow-hidden rounded-[14px] border border-line bg-paper-2">
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-paper-2 px-2.5 py-2">
        <ToolBtn onClick={() => exec("bold")} title="Bold">
          <Bold className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("italic")} title="Italic">
          <Italic className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("underline")} title="Underline">
          <Underline className="h-3.5 w-3.5" />
        </ToolBtn>

        <span className="mx-1 h-4 w-px bg-line" />

        <ToolBtn onClick={() => exec("justifyLeft")} title="Align Left">
          <AlignLeft className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("justifyCenter")} title="Align Center">
          <AlignCenter className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("justifyRight")} title="Align Right">
          <AlignRight className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("justifyFull")} title="Justify">
          <AlignJustify className="h-3.5 w-3.5" />
        </ToolBtn>

        <span className="mx-1 h-4 w-px bg-line" />

        <ToolBtn onClick={() => exec("insertUnorderedList")} title="Bulleted List">
          <List className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("insertOrderedList")} title="Numbered List">
          <ListOrdered className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("indent")} title="Indent">
          <Indent className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("outdent")} title="Outdent">
          <Outdent className="h-3.5 w-3.5" />
        </ToolBtn>

        <span className="mx-1 h-4 w-px bg-line" />

        <select
          aria-label="Font Size"
          defaultValue="3"
          onChange={(e) => exec("fontSize", e.target.value)}
          className="h-7 rounded-[7px] border border-line bg-paper px-2 text-xs text-foreground outline-none"
        >
          <option value="2">Small</option>
          <option value="3">Font Size</option>
          <option value="4">Large</option>
          <option value="5">Heading</option>
        </select>

        <label
          className="flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-1.5 hover:bg-paper"
          title="Text color"
        >
          <span className="text-xs font-bold" style={{ color: textColor }}>
            A
          </span>
          <input
            type="color"
            aria-label="Text Color"
            value={textColor}
            onChange={(e) => {
              setTextColor(e.target.value);
              exec("foreColor", e.target.value);
            }}
            className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>

        <label
          className="flex h-7 cursor-pointer items-center gap-1 rounded-[7px] px-1.5 hover:bg-paper"
          title="Highlight color"
        >
          <Highlighter className="h-3.5 w-3.5 text-[color:var(--ink-soft)]" />
          <input
            type="color"
            aria-label="Highlight Color"
            value={bgColor}
            onChange={(e) => {
              setBgColor(e.target.value);
              exec("hiliteColor", e.target.value);
            }}
            className="h-3.5 w-3.5 cursor-pointer border-0 bg-transparent p-0"
          />
        </label>

        <span className="mx-1 h-4 w-px bg-line" />

        <ToolBtn onClick={() => setLinkOpen((v) => !v)} title="Insert Link">
          <Link2 className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => setImageOpen((v) => !v)} title="Insert Image URL">
          <ImageIcon className="h-3.5 w-3.5" />
        </ToolBtn>
        <ToolBtn onClick={() => exec("removeFormat")} title="Clear Formatting">
          <Eraser className="h-3.5 w-3.5" />
        </ToolBtn>
      </div>

      {linkOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-paper px-3 py-2 text-xs">
          <input
            value={linkLabel}
            onChange={(e) => setLinkLabel(e.target.value)}
            placeholder="Link text (optional)"
            className="rounded-[8px] border border-line bg-paper-2 px-2.5 py-1 text-xs outline-none"
          />
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://..."
            className="min-w-[180px] flex-1 rounded-[8px] border border-line bg-paper-2 px-2.5 py-1 text-xs outline-none"
          />
          <button
            type="button"
            onClick={applyLink}
            className="rounded-[8px] bg-[color:var(--signal)] px-2.5 py-1 font-semibold text-white"
          >
            Insert Link
          </button>
        </div>
      )}

      {imageOpen && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-paper px-3 py-2 text-xs">
          <input
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="Paste image URL (https://... or data URL)"
            className="min-w-[200px] flex-1 rounded-[8px] border border-line bg-paper-2 px-2.5 py-1 text-xs outline-none"
          />
          <button
            type="button"
            onClick={applyImage}
            className="rounded-[8px] bg-[color:var(--signal)] px-2.5 py-1 font-semibold text-white"
          >
            Insert Image
          </button>
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onPaste={(e) => {
          const html = e.clipboardData?.getData("text/html");
          if (html) {
            e.preventDefault();
            const cleanHtml = sanitizeRichTextHtml(html);
            document.execCommand("insertHTML", false, cleanHtml);
            onChange(sanitizeRichTextHtml((e.currentTarget as HTMLDivElement).innerHTML));
          }
        }}
        onInput={(e) =>
          onChange(sanitizeRichTextHtml((e.currentTarget as HTMLDivElement).innerHTML))
        }
        className={cn(
          "min-h-[190px] max-h-[380px] overflow-y-auto bg-paper p-4 text-sm leading-relaxed text-foreground outline-none",
          "empty:before:pointer-events-none empty:before:text-[color:var(--ink-soft)] empty:before:content-[attr(data-placeholder)]",
          "[&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:underline",
        )}
      />
    </div>
  );
}
