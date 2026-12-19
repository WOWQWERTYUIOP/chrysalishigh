const DANGEROUS_ELEMENTS = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "meta",
  "link",
  "base",
  "noscript",
  "template",
  "frame",
  "frameset",
  "applet",
]);

const ALLOWED_ELEMENTS = new Set([
  "p",
  "br",
  "div",
  "span",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "strike",
  "del",
  "sub",
  "sup",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "pre",
  "code",
  "hr",
  "a",
  "img",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "font",
]);

const ALLOWED_STYLE_PROPS = new Set([
  "color",
  "background-color",
  "text-align",
  "font-weight",
  "font-style",
  "text-decoration",
  "font-size",
]);

const SAFE_RASTER_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i;

function stripControlAndZeroWidth(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || (code >= 0x200b && code <= 0x200d) || code === 0xfeff) {
      continue;
    }
    out += value[i];
  }
  return out;
}

export function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeSafeUrl(
  raw: string | null | undefined,
  kind: "link" | "image" = "link",
): string | null {
  if (!raw) return null;
  const cleaned = stripControlAndZeroWidth(String(raw)).trim();
  if (!cleaned) return null;
  if (/[<>"]/.test(cleaned)) return null;

  // Allow safe relative paths (reject protocol-relative //evil.com)
  if (
    (cleaned.startsWith("/") && !cleaned.startsWith("//")) ||
    cleaned.startsWith("./") ||
    cleaned.startsWith("../") ||
    (kind === "link" && cleaned.startsWith("#"))
  ) {
    return cleaned;
  }

  if (kind === "image" && /^data:/i.test(cleaned)) {
    const compact = cleaned.replace(/\s+/g, "");
    return SAFE_RASTER_DATA_URL_RE.test(compact) ? compact : null;
  }

  try {
    const parsed = new URL(cleaned);
    const proto = parsed.protocol.toLowerCase();
    if (kind === "image") {
      return proto === "http:" || proto === "https:" ? parsed.toString() : null;
    }
    return proto === "http:" || proto === "https:" || proto === "mailto:" || proto === "tel:"
      ? parsed.toString()
      : null;
  } catch {
    // Allow relative path without explicit leading slash only if it has no colon scheme
    if (!cleaned.includes(":") && !cleaned.startsWith("//")) {
      return cleaned;
    }
    return null;
  }
}

function sanitizeStyleAttribute(styleValue: string): string {
  const safeDeclarations: string[] = [];
  for (const decl of styleValue.split(";")) {
    const colonIdx = decl.indexOf(":");
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!ALLOWED_STYLE_PROPS.has(prop)) continue;
    const lowerVal = stripControlAndZeroWidth(val).toLowerCase();
    if (
      !val ||
      lowerVal.includes("expression") ||
      lowerVal.includes("url(") ||
      lowerVal.includes("javascript:") ||
      lowerVal.includes("vbscript:") ||
      lowerVal.includes("behavior") ||
      lowerVal.includes("-moz-binding") ||
      lowerVal.includes("@import")
    ) {
      continue;
    }
    if (/^[#(),.%a-zA-Z0-9\s-]+$/.test(val)) {
      safeDeclarations.push(`${prop}: ${val}`);
    }
  }
  return safeDeclarations.join("; ");
}

function fallbackStripHtml(html: string): string {
  let out = String(html ?? "");
  for (const tag of DANGEROUS_ELEMENTS) {
    const blockRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi");
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    out = out.replace(blockRe, "").replace(selfRe, "");
  }
  out = out.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(/javascript\s*:/gi, "blocked:");
  out = out.replace(/vbscript\s*:/gi, "blocked:");
  return out;
}

function sanitizeElementTree(parent: Element, doc: Document): void {
  const children = Array.from(parent.childNodes);
  for (const node of children) {
    if (node.nodeType === 8 /* Comment */) {
      parent.removeChild(node);
      continue;
    }
    if (node.nodeType !== 1 /* Element */) {
      continue;
    }

    const el = node as Element;
    const tag = el.tagName.toLowerCase();

    if (DANGEROUS_ELEMENTS.has(tag)) {
      parent.removeChild(el);
      continue;
    }

    if (!ALLOWED_ELEMENTS.has(tag)) {
      sanitizeElementTree(el, doc);
      while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
      }
      parent.removeChild(el);
      continue;
    }

    // Strip disallowed attributes first
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc" || name === "formaction") {
        el.removeAttribute(attr.name);
        continue;
      }

      if (name === "style") {
        const safeStyle = sanitizeStyleAttribute(attr.value);
        if (safeStyle) el.setAttribute("style", safeStyle);
        else el.removeAttribute("style");
        continue;
      }

      if (name === "class") {
        const cleanClass = attr.value.trim();
        if (/^[a-zA-Z0-9 _-]+$/.test(cleanClass)) {
          el.setAttribute("class", cleanClass);
        } else {
          el.removeAttribute("class");
        }
        continue;
      }

      if (tag === "a" && name === "href") {
        const safeHref = sanitizeSafeUrl(attr.value, "link");
        if (safeHref) {
          el.setAttribute("href", safeHref);
        } else {
          el.removeAttribute("href");
        }
        continue;
      }

      if (tag === "a" && (name === "target" || name === "rel")) {
        continue;
      }

      if (tag === "img" && name === "src") {
        const safeSrc = sanitizeSafeUrl(attr.value, "image");
        if (!safeSrc) {
          parent.removeChild(el);
          break;
        }
        el.setAttribute("src", safeSrc);
        continue;
      }

      if (tag === "img" && (name === "alt" || name === "width" || name === "height")) {
        if (
          (name === "width" || name === "height") &&
          !/^\d{1,4}(px|%)?$/.test(attr.value.trim())
        ) {
          el.removeAttribute(attr.name);
        }
        continue;
      }

      if ((tag === "td" || tag === "th") && (name === "colspan" || name === "rowspan")) {
        if (!/^\d{1,2}$/.test(attr.value.trim())) {
          el.removeAttribute(attr.name);
        }
        continue;
      }

      if (tag === "font" && (name === "color" || name === "size")) {
        continue;
      }

      if (name === "title" || name === "dir" || name === "lang") {
        continue;
      }

      el.removeAttribute(attr.name);
    }

    if (!el.parentNode) continue;

    if (tag === "a") {
      const href = el.getAttribute("href");
      if (href && /^https?:/i.test(href)) {
        el.setAttribute("target", "_blank");
        el.setAttribute("rel", "noopener noreferrer");
      } else {
        el.removeAttribute("target");
      }
    }

    if (tag === "img" && !el.getAttribute("src")) {
      parent.removeChild(el);
      continue;
    }

    sanitizeElementTree(el, doc);
  }
}

export function sanitizeRichTextHtml(html: string | null | undefined): string {
  const input = String(html ?? "");
  if (!input.trim()) return "";

  if (typeof DOMParser === "undefined") {
    return fallbackStripHtml(input);
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(input, "text/html");
  sanitizeElementTree(doc.body, doc);
  return doc.body.innerHTML;
}

export function stripHtmlSafe(html: string | null | undefined): string {
  const sanitized = sanitizeRichTextHtml(html);
  if (!sanitized) return "";
  if (typeof DOMParser === "undefined") {
    return sanitized
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitized, "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}
