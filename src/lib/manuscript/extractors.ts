/**
 * Multi-Format Document Extractors for Taleora Manuscript Pipeline.
 * Supports: PDF (with scanned PDF detection + OCR), DOCX, EPUB, ODT, RTF, HTML, TXT/MD.
 */

import { execFile } from "child_process";
import { promisify } from "util";
import { mkdtemp, writeFile, readFile, rm, readdir } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { inflateSync } from "zlib";
import { readSafeZip } from "./zip";
import { sanitizeHtmlContent } from "./security";
import type {
  ExtractedImageAsset,
  ManuscriptBlock,
  OcrStatus,
  ReadingRenderMode,
  SupportedManuscriptFormat,
} from "./types";

const execFileAsync = promisify(execFile);

export interface RawExtractionResult {
  title: string;
  subtitle: string;
  authorName: string;
  description: string;
  language: string;
  pageCount: number;
  isScannedPdf: boolean;
  ocrStatus: OcrStatus;
  warnings: string[];
  coverDataUrl?: string | null;
  images: ExtractedImageAsset[];
  /** Pre-split chapters if format natively defines chapters (e.g. EPUB), else single block stream */
  sections: {
    title?: string;
    blocks: Omit<ManuscriptBlock, "blockId">[];
  }[];
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&hellip;/g, "…")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function guessMimeFromExt(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "image/jpeg";
}

function toDataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;
}

function extractXmlTag(xml: string, tagName: string): string {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}[^>]*>([\\s\\S]*?)<\\/(?:[a-zA-Z0-9_-]+:)?${tagName}>`, "i");
  const m = xml.match(re);
  return m ? decodeXmlEntities(m[1].replace(/<[^>]+>/g, "").trim()) : "";
}

// ============================================================================
// 1. TXT / MARKDOWN EXTRACTOR
// ============================================================================
export function extractTxt(bytes: Uint8Array, fallbackTitle: string): RawExtractionResult {
  const text = Buffer.from(bytes).toString("utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/);
  const blocks: Omit<ManuscriptBlock, "blockId">[] = [];
  let listBuffer: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (listBuffer && listBuffer.items.length > 0) {
      blocks.push({
        type: "list",
        ordered: listBuffer.ordered,
        items: listBuffer.items,
      });
      listBuffer = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    // Scene/page break
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      flushList();
      blocks.push({ type: "page_break" });
      continue;
    }

    // Markdown heading
    const mdHeading = line.match(/^(#{1,6})\s+(.+)$/);
    if (mdHeading) {
      flushList();
      blocks.push({
        type: "heading",
        level: mdHeading[1].length,
        text: mdHeading[2].trim(),
      });
      continue;
    }

    // Explicit Chapter / Part heading line
    if (/^(chapter|prologue|epilogue|part)\s+([0-9ivxlcdm]+|\w+)([\s:—-].*)?$/i.test(line) && line.length < 120) {
      flushList();
      blocks.push({
        type: "heading",
        level: 1,
        text: line,
      });
      continue;
    }

    // Blockquote
    if (line.startsWith(">")) {
      flushList();
      blocks.push({
        type: "blockquote",
        text: line.replace(/^>\s*/, "").trim(),
      });
      continue;
    }

    // Unordered list
    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (!listBuffer || listBuffer.ordered) {
        flushList();
        listBuffer = { ordered: false, items: [] };
      }
      listBuffer.items.push(ulMatch[1].trim());
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      if (!listBuffer || !listBuffer.ordered) {
        flushList();
        listBuffer = { ordered: true, items: [] };
      }
      listBuffer.items.push(olMatch[1].trim());
      continue;
    }

    flushList();
    blocks.push({ type: "paragraph", text: line });
  }
  flushList();

  return {
    title: fallbackTitle,
    subtitle: "",
    authorName: "",
    description: "",
    language: "en",
    pageCount: Math.max(1, Math.ceil(blocks.length / 18)),
    isScannedPdf: false,
    ocrStatus: "not_needed",
    warnings: [],
    images: [],
    sections: [{ blocks }],
  };
}

// ============================================================================
// 2. HTML EXTRACTOR (WITH SANITIZATION)
// ============================================================================
export function extractHtml(bytes: Uint8Array, fallbackTitle: string): RawExtractionResult {
  const raw = Buffer.from(bytes).toString("utf8");
  const clean = sanitizeHtmlContent(raw);

  const titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const authorMatch = clean.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i);
  const descMatch = clean.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i);

  const bodyMatch = clean.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyHtml = bodyMatch ? bodyMatch[1] : clean;

  const blocks: Omit<ManuscriptBlock, "blockId">[] = [];
  const tokenRe =
    /<(h[1-6]|p|blockquote|li|hr|img)\b([^>]*)>([\s\S]*?)<\/\1>|<(hr|img)\b([^>]*)\/?>/gi;

  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(bodyHtml)) !== null) {
    const tag = (m[1] || m[4] || "").toLowerCase();
    const attrs = m[2] || m[5] || "";
    const inner = decodeXmlEntities((m[3] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

    if (tag === "hr") {
      blocks.push({ type: "page_break" });
    } else if (tag === "img") {
      const srcM = attrs.match(/src=["']([^"']+)["']/i);
      const altM = attrs.match(/alt=["']([^"']*)["']/i);
      if (srcM && (srcM[1].startsWith("data:image/") || srcM[1].startsWith("https://"))) {
        blocks.push({
          type: "image",
          imageUrl: srcM[1],
          alt: altM ? decodeXmlEntities(altM[1]) : "",
          caption: altM ? decodeXmlEntities(altM[1]) : undefined,
        });
      }
    } else if (tag.startsWith("h") && inner) {
      blocks.push({
        type: "heading",
        level: Number(tag.slice(1)) || 2,
        text: inner,
      });
    } else if (tag === "blockquote" && inner) {
      blocks.push({ type: "blockquote", text: inner });
    } else if (tag === "li" && inner) {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "list") {
        prev.items = [...(prev.items || []), inner];
      } else {
        blocks.push({ type: "list", ordered: false, items: [inner] });
      }
    } else if (tag === "p" && inner) {
      blocks.push({ type: "paragraph", text: inner });
    }
  }

  // Fallback if HTML has plain text without block tags
  if (blocks.length === 0) {
    const stripped = decodeXmlEntities(bodyHtml.replace(/<[^>]+>/g, "\n")).trim();
    if (stripped) {
      return extractTxt(Buffer.from(stripped, "utf8"), titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : fallbackTitle);
    }
  }

  return {
    title: titleMatch ? decodeXmlEntities(titleMatch[1].trim()) || fallbackTitle : fallbackTitle,
    subtitle: "",
    authorName: authorMatch ? decodeXmlEntities(authorMatch[1].trim()) : "",
    description: descMatch ? decodeXmlEntities(descMatch[1].trim()) : "",
    language: "en",
    pageCount: Math.max(1, Math.ceil(blocks.length / 18)),
    isScannedPdf: false,
    ocrStatus: "not_needed",
    warnings: [],
    images: [],
    sections: [{ blocks }],
  };
}

// ============================================================================
// 3. RTF EXTRACTOR (STATE MACHINE)
// ============================================================================
export function extractRtf(bytes: Uint8Array, fallbackTitle: string): RawExtractionResult {
  const src = Buffer.from(bytes).toString("latin1");
  const SKIP_DESTS = new Set([
    "fonttbl",
    "colortbl",
    "stylesheet",
    "info",
    "pict",
    "object",
    "header",
    "footer",
    "headerl",
    "headerr",
    "headerf",
    "footerl",
    "footerr",
    "footerf",
    "footnote",
    "xe",
    "tc",
    "fldinst",
  ]);

  let i = 0;
  const len = src.length;
  const stack: { ucSkip: number; skipGroup: boolean }[] = [];
  let ucSkip = 1;
  let skipGroup = false;
  let out = "";

  while (i < len) {
    const ch = src[i];
    if (ch === "{") {
      stack.push({ ucSkip, skipGroup });
      i++;
      // Ignorable destination {\*\...}
      if (src.slice(i, i + 2) === "\\*") {
        skipGroup = true;
        i += 2;
      }
    } else if (ch === "}") {
      const prev = stack.pop();
      if (prev) {
        ucSkip = prev.ucSkip;
        skipGroup = prev.skipGroup;
      }
      i++;
    } else if (ch === "\\") {
      i++;
      if (i >= len) break;
      const next = src[i];
      if (next === "\\" || next === "{" || next === "}") {
        if (!skipGroup) out += next;
        i++;
      } else if (next === "~") {
        if (!skipGroup) out += " ";
        i++;
      } else if (next === "-") {
        i++;
      } else if (next === "'") {
        const hex = src.slice(i + 1, i + 3);
        const code = parseInt(hex, 16);
        if (!skipGroup && !Number.isNaN(code)) {
          out += String.fromCharCode(code);
        }
        i += 3;
      } else if (next === "\r" || next === "\n") {
        if (!skipGroup) out += "\n";
        i++;
      } else {
        // Control word
        let word = "";
        while (i < len && /[a-zA-Z]/.test(src[i])) {
          word += src[i++];
        }
        let paramStr = "";
        if (i < len && (src[i] === "-" || /[0-9]/.test(src[i]))) {
          paramStr += src[i++];
          while (i < len && /[0-9]/.test(src[i])) {
            paramStr += src[i++];
          }
        }
        if (i < len && src[i] === " ") i++;

        if (SKIP_DESTS.has(word)) {
          skipGroup = true;
        } else if (word === "uc" && paramStr) {
          ucSkip = Math.max(0, parseInt(paramStr, 10) || 1);
        } else if (!skipGroup) {
          if (word === "par" || word === "line") {
            out += "\n\n";
          } else if (word === "page") {
            out += "\n\n---\n\n";
          } else if (word === "tab") {
            out += " ";
          } else if (word === "emdash") {
            out += "—";
          } else if (word === "endash") {
            out += "–";
          } else if (word === "lquote" || word === "rquote") {
            out += "'";
          } else if (word === "ldblquote" || word === "rdblquote") {
            out += '"';
          } else if (word === "u" && paramStr) {
            let code = parseInt(paramStr, 10);
            if (code < 0) code += 65536;
            out += String.fromCharCode(code);
            // Skip replacement chars
            let skipped = 0;
            while (skipped < ucSkip && i < len && src[i] !== "\\" && src[i] !== "{" && src[i] !== "}") {
              i++;
              skipped++;
            }
          }
        }
      }
    } else if (ch === "\r" || ch === "\n") {
      i++;
    } else {
      if (!skipGroup) out += ch;
      i++;
    }
  }

  return extractTxt(Buffer.from(out, "utf8"), fallbackTitle);
}

// ============================================================================
// 4. DOCX EXTRACTOR (HEADINGS, PARAGRAPHS, LISTS, PAGE BREAKS, IMAGES)
// ============================================================================
export function extractDocx(bytes: Uint8Array, fallbackTitle: string): RawExtractionResult {
  const zip = readSafeZip(bytes);
  const docXml = zip.getText("word/document.xml");
  if (!docXml) {
    throw new Error("Invalid DOCX: missing word/document.xml.");
  }

  const coreXml = zip.getText("docProps/core.xml") || "";
  const relsXml = zip.getText("word/_rels/document.xml.rels") || "";

  const title = extractXmlTag(coreXml, "title") || fallbackTitle;
  const authorName = extractXmlTag(coreXml, "creator") || "";
  const description = extractXmlTag(coreXml, "description") || "";

  // Map relationship IDs to media assets
  const relMap = new Map<string, string>();
  const relRe = /<Relationship[^>]+Id=["']([^"']+)["'][^>]+Target=["']([^"']+)["']/gi;
  let rmMatch: RegExpExecArray | null;
  while ((rmMatch = relRe.exec(relsXml)) !== null) {
    relMap.set(rmMatch[1], rmMatch[2]);
  }

  const images: ExtractedImageAsset[] = [];
  const imageUrlByRelId = new Map<string, string>();

  for (const [rId, target] of relMap.entries()) {
    const cleanTarget = target.startsWith("/") ? target.slice(1) : `word/${target}`;
    const mediaBytes = zip.getBytes(cleanTarget);
    if (mediaBytes && /\.(png|jpe?g|webp|gif)$/i.test(cleanTarget)) {
      const mime = guessMimeFromExt(cleanTarget);
      const dataUrl = toDataUrl(mediaBytes, mime);
      imageUrlByRelId.set(rId, dataUrl);
      images.push({
        assetId: rId,
        fileName: cleanTarget.split("/").pop() || `${rId}.jpg`,
        mimeType: mime,
        dataUrl,
        byteLength: mediaBytes.length,
      });
    }
  }

  const blocks: Omit<ManuscriptBlock, "blockId">[] = [];
  const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/gi;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRe.exec(docXml)) !== null) {
    const pXml = pMatch[1];

    // Check explicit page break
    if (/<w:br\b[^>]*w:type=["']page["']/i.test(pXml) || /<w:pageBreakBefore\b/i.test(pXml)) {
      blocks.push({ type: "page_break" });
    }

    // Check embedded images
    const blipRe = /r:embed=["']([^"']+)["']/gi;
    let bMatch: RegExpExecArray | null;
    while ((bMatch = blipRe.exec(pXml)) !== null) {
      const imgUrl = imageUrlByRelId.get(bMatch[1]);
      if (imgUrl) {
        blocks.push({ type: "image", imageUrl: imgUrl, alt: "Embedded manuscript illustration" });
      }
    }

    // Extract text runs
    const textRuns: string[] = [];
    const tRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRe.exec(pXml)) !== null) {
      textRuns.push(decodeXmlEntities(tMatch[1]));
    }
    const text = textRuns.join("").trim();
    if (!text) continue;

    // Style detection
    const styleMatch = pXml.match(/<w:pStyle\b[^>]*w:val=["']([^"']+)["']/i);
    const styleVal = styleMatch ? styleMatch[1].toLowerCase() : "";

    if (styleVal === "title" || styleVal.startsWith("heading")) {
      const lvl = styleVal === "title" ? 1 : parseInt(styleVal.replace(/\D/g, ""), 10) || 1;
      blocks.push({ type: "heading", level: Math.min(6, Math.max(1, lvl)), text });
    } else if (styleVal.includes("quote")) {
      blocks.push({ type: "blockquote", text });
    } else if (/<w:numPr\b/i.test(pXml)) {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "list") {
        prev.items = [...(prev.items || []), text];
      } else {
        blocks.push({ type: "list", ordered: false, items: [text] });
      }
    } else {
      blocks.push({ type: "paragraph", text });
    }
  }

  return {
    title,
    subtitle: "",
    authorName,
    description,
    language: "en",
    pageCount: Math.max(1, Math.ceil(blocks.length / 18)),
    isScannedPdf: false,
    ocrStatus: "not_needed",
    warnings: [],
    coverDataUrl: images[0]?.dataUrl || null,
    images,
    sections: [{ blocks }],
  };
}

// ============================================================================
// 5. ODT EXTRACTOR
// ============================================================================
export function extractOdt(bytes: Uint8Array, fallbackTitle: string): RawExtractionResult {
  const zip = readSafeZip(bytes);
  const contentXml = zip.getText("content.xml");
  if (!contentXml) {
    throw new Error("Invalid ODT: missing content.xml.");
  }

  const metaXml = zip.getText("meta.xml") || "";
  const title = extractXmlTag(metaXml, "title") || fallbackTitle;
  const authorName = extractXmlTag(metaXml, "initial-creator") || extractXmlTag(metaXml, "creator") || "";
  const description = extractXmlTag(metaXml, "description") || "";

  const images: ExtractedImageAsset[] = [];
  const imageByPath = new Map<string, string>();
  for (const picPath of zip.findPaths("Pictures/")) {
    const picBytes = zip.getBytes(picPath);
    if (picBytes) {
      const mime = guessMimeFromExt(picPath);
      const dataUrl = toDataUrl(picBytes, mime);
      imageByPath.set(picPath, dataUrl);
      images.push({
        assetId: picPath,
        fileName: picPath.split("/").pop() || "image.jpg",
        mimeType: mime,
        dataUrl,
        byteLength: picBytes.length,
      });
    }
  }

  const blocks: Omit<ManuscriptBlock, "blockId">[] = [];
  const nodeRe =
    /<(text:h|text:p|text:list-item|draw:image)\b([^>]*)(?:\/>|>([\s\S]*?)<\/\1>)/gi;

  let m: RegExpExecArray | null;
  while ((m = nodeRe.exec(contentXml)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = m[2] || "";
    const inner = decodeXmlEntities((m[3] || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());

    if (tag === "draw:image") {
      const hrefM = attrs.match(/xlink:href=["']([^"']+)["']/i);
      if (hrefM) {
        const dataUrl = imageByPath.get(hrefM[1]);
        if (dataUrl) blocks.push({ type: "image", imageUrl: dataUrl });
      }
    } else if (tag === "text:h" && inner) {
      const lvlM = attrs.match(/text:outline-level=["'](\d+)["']/i);
      blocks.push({ type: "heading", level: lvlM ? Number(lvlM[1]) : 1, text: inner });
    } else if (tag === "text:list-item" && inner) {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "list") {
        prev.items = [...(prev.items || []), inner];
      } else {
        blocks.push({ type: "list", ordered: false, items: [inner] });
      }
    } else if (tag === "text:p" && inner) {
      blocks.push({ type: "paragraph", text: inner });
    }
  }

  return {
    title,
    subtitle: "",
    authorName,
    description,
    language: "en",
    pageCount: Math.max(1, Math.ceil(blocks.length / 18)),
    isScannedPdf: false,
    ocrStatus: "not_needed",
    warnings: [],
    coverDataUrl: images[0]?.dataUrl || null,
    images,
    sections: [{ blocks }],
  };
}

// ============================================================================
// 6. EPUB EXTRACTOR (REUSES SAFE ZIP + PRESERVES STRUCTURE & IMAGES)
// ============================================================================
export function extractEpub(bytes: Uint8Array, fallbackTitle: string): RawExtractionResult {
  const zip = readSafeZip(bytes);
  const containerXml = zip.getText("META-INF/container.xml") || "";
  const rootPathMatch = containerXml.match(/full-path=["']([^"']+)["']/i);
  const opfPath = rootPathMatch
    ? rootPathMatch[1]
    : zip.findPaths((p) => p.toLowerCase().endsWith(".opf"))[0];

  if (!opfPath) {
    throw new Error("Invalid EPUB: missing OPF package manifest.");
  }

  const opfXml = zip.getText(opfPath);
  if (!opfXml) {
    throw new Error("Invalid EPUB: unable to read OPF manifest.");
  }

  const opfDir = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const title = extractXmlTag(opfXml, "title") || fallbackTitle;
  const authorName = extractXmlTag(opfXml, "creator") || "";
  const description = extractXmlTag(opfXml, "description") || "";
  const language = extractXmlTag(opfXml, "language") || "en";

  // Manifest items
  const manifest = new Map<string, { href: string; mediaType: string; properties: string }>();
  const itemRe = /<item\s+([^>]+)\/?>/gi;
  let im: RegExpExecArray | null;
  while ((im = itemRe.exec(opfXml)) !== null) {
    const attrs = im[1];
    const idM = attrs.match(/id=["']([^"']+)["']/i);
    const hrefM = attrs.match(/href=["']([^"']+)["']/i);
    const mtM = attrs.match(/media-type=["']([^"']+)["']/i);
    const propM = attrs.match(/properties=["']([^"']+)["']/i);
    if (idM && hrefM) {
      manifest.set(idM[1], {
        href: decodeURIComponent(hrefM[1]),
        mediaType: mtM ? mtM[1] : "",
        properties: propM ? propM[1] : "",
      });
    }
  }

  // Extract cover
  let coverDataUrl: string | null = null;
  const images: ExtractedImageAsset[] = [];
  for (const [id, item] of manifest.entries()) {
    if (item.mediaType.startsWith("image/")) {
      const fullPath = opfDir + item.href;
      const imgBytes = zip.getBytes(fullPath);
      if (imgBytes) {
        const dataUrl = toDataUrl(imgBytes, item.mediaType);
        images.push({
          assetId: id,
          fileName: item.href.split("/").pop() || id,
          mimeType: item.mediaType,
          dataUrl,
          byteLength: imgBytes.length,
        });
        if (!coverDataUrl && (item.properties.includes("cover-image") || id.toLowerCase().includes("cover"))) {
          coverDataUrl = dataUrl;
        }
      }
    }
  }
  if (!coverDataUrl && images.length > 0) coverDataUrl = images[0].dataUrl;

  // Spine order
  const spineIds: string[] = [];
  const itemrefRe = /<itemref\s+[^>]*idref=["']([^"']+)["'][^>]*\/?>/gi;
  let ir: RegExpExecArray | null;
  while ((ir = itemrefRe.exec(opfXml)) !== null) {
    spineIds.push(ir[1]);
  }

  const sections: { title?: string; blocks: Omit<ManuscriptBlock, "blockId">[] }[] = [];
  for (const id of spineIds) {
    const item = manifest.get(id);
    if (!item || !item.mediaType.includes("html")) continue;
    const xhtml = zip.getText(opfDir + item.href);
    if (!xhtml) continue;

    const parsed = extractHtml(Buffer.from(xhtml, "utf8"), title);
    const blocks = parsed.sections[0]?.blocks || [];
    if (blocks.length === 0) continue;

    const firstHeading = blocks.find((b) => b.type === "heading")?.text;
    if (firstHeading && /^(cover|table of contents|contents|title page|copyright)$/i.test(firstHeading)) {
      continue;
    }

    sections.push({
      title: firstHeading || undefined,
      blocks,
    });
  }

  return {
    title,
    subtitle: "",
    authorName,
    description,
    language,
    pageCount: Math.max(1, sections.length * 4),
    isScannedPdf: false,
    ocrStatus: "not_needed",
    warnings: [],
    coverDataUrl,
    images,
    sections: sections.length > 0 ? sections : [{ blocks: [] }],
  };
}

// ============================================================================
// 7. PDF EXTRACTOR (POPPLER + PURE-TS FALLBACK + SCANNED PDF OCR DETECTION)
// ============================================================================
function extractPdfTextPureTs(bytes: Uint8Array): { text: string; pageCount: number } {
  const raw = Buffer.from(bytes).toString("latin1");
  const pageMatches = raw.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = pageMatches ? Math.max(1, pageMatches.length) : 1;

  const chunks: string[] = [];
  const streamRe = /stream[\r\n]+([\s\S]*?)[\r\n]*endstream/g;
  let sm: RegExpExecArray | null;

  while ((sm = streamRe.exec(raw)) !== null) {
    let streamText = sm[1];
    // Attempt FlateDecode inflation if binary compressed
    try {
      const inflated = inflateSync(Buffer.from(streamText, "latin1"));
      streamText = inflated.toString("latin1");
    } catch {
      // Uncompressed or non-Flate stream — parse directly
    }

    // Extract PDF text showing operators: (text) Tj or [(text)] TJ
    const tjRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj|\[((?:[^[\]]|\([^)]*\))*)\]\s*TJ/g;
    let tm: RegExpExecArray | null;
    while ((tm = tjRe.exec(streamText)) !== null) {
      if (tm[1]) {
        chunks.push(tm[1].replace(/\\([()\\])/g, "$1").replace(/\\n/g, "\n"));
      } else if (tm[2]) {
        const innerRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
        let im: RegExpExecArray | null;
        let line = "";
        while ((im = innerRe.exec(tm[2])) !== null) {
          line += im[1].replace(/\\([()\\])/g, "$1");
        }
        if (line) chunks.push(line);
      }
    }
  }

  return { text: chunks.join(" ").replace(/\s+/g, " ").trim(), pageCount };
}

export async function extractPdf(
  bytes: Uint8Array,
  fallbackTitle: string,
  mode: ReadingRenderMode
): Promise<RawExtractionResult> {
  const warnings: string[] = [];
  let workDir: string | null = null;
  let pageCount = 1;
  let extractedPagesText: string[] = [];
  let ocrStatus: OcrStatus = "not_needed";
  let isScannedPdf = false;
  const originalPageImages: ExtractedImageAsset[] = [];

  try {
    workDir = await mkdtemp(join(tmpdir(), "taleora-pdf-"));
    const pdfPath = join(workDir, "input.pdf");
    await writeFile(pdfPath, bytes);

    // 1. Try Poppler pdftotext, then serverless unpdf (PDF.js), then pure-TS stream fallback
    try {
      const { stdout } = await execFileAsync("pdftotext", ["-layout", pdfPath, "-"], {
        timeout: 25_000,
        maxBuffer: 25 * 1024 * 1024,
      });
      extractedPagesText = stdout.split("\f").map((p) => p.trim());
      if (extractedPagesText.length > 0 && extractedPagesText[extractedPagesText.length - 1] === "") {
        extractedPagesText.pop();
      }
      pageCount = Math.max(1, extractedPagesText.length);
    } catch {
      try {
        const { extractText } = await import("unpdf");
        // Pass a fresh Uint8Array copy since PDF.js may detach/transfer the buffer
        const pdfResult = await extractText(new Uint8Array(bytes), { mergePages: false });
        pageCount = Math.max(1, pdfResult.totalPages || pdfResult.text.length || 1);
        extractedPagesText = pdfResult.text.map((p) => p.trim());
      } catch {
        // Last-resort pure-TS stream extractor
        const pure = extractPdfTextPureTs(bytes);
        pageCount = pure.pageCount;
        extractedPagesText = pure.text ? [pure.text] : [];
        warnings.push("Used fallback PDF stream extractor; complex font encodings may be incomplete.");
      }
    }

    // 2. Check for scanned PDF (very low text density)
    const totalChars = extractedPagesText.reduce((sum, p) => sum + p.length, 0);
    if (totalChars / Math.max(1, pageCount) < 40) {
      isScannedPdf = true;
      ocrStatus = "requires_ocr_engine";
      warnings.push(
        "Low text density detected (likely a scanned PDF). Attempting OCR or Original Layout page rendering."
      );
    }

    // 3. Render PDF pages via pdftoppm when Original Layout mode OR Scanned PDF OCR is needed
    if (mode === "original_layout" || isScannedPdf) {
      try {
        const prefix = join(workDir, "page");
        // Render up to 120 pages at 130 DPI to prevent resource exhaustion
        await execFileAsync(
          "pdftoppm",
          ["-png", "-r", "130", "-f", "1", "-l", String(Math.min(pageCount, 120)), pdfPath, prefix],
          { timeout: 45_000 }
        );

        const files = (await readdir(workDir))
          .filter((f) => f.startsWith("page-") && f.endsWith(".png"))
          .sort();

        pageCount = Math.max(pageCount, files.length);

        for (let idx = 0; idx < files.length; idx++) {
          const imgPath = join(workDir, files[idx]);
          const imgBuf = await readFile(imgPath);
          const dataUrl = toDataUrl(imgBuf, "image/png");
          originalPageImages.push({
            assetId: `pdf-page-${idx + 1}`,
            fileName: files[idx],
            mimeType: "image/png",
            dataUrl,
            byteLength: imgBuf.length,
          });

          // If scanned PDF, attempt Tesseract OCR per page
          if (isScannedPdf) {
            try {
              const { stdout: ocrOut } = await execFileAsync("tesseract", [imgPath, "stdout", "--psm", "3"], {
                timeout: 15_000,
              });
              if (ocrOut.trim()) {
                extractedPagesText[idx] = ocrOut.trim();
                ocrStatus = "completed";
              }
            } catch {
              // Tesseract not installed — keep requires_ocr_engine status honestly
            }
          }
        }
      } catch {
        if (mode === "original_layout") {
          warnings.push("Page rasterizer (pdftoppm) unavailable on host; falling back to text blocks.");
        }
      }
    }
  } finally {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  // Build blocks depending on mode
  if (mode === "original_layout" && originalPageImages.length > 0) {
    const blocks: Omit<ManuscriptBlock, "blockId">[] = originalPageImages.map((img, i) => ({
      type: "original_page",
      originalPageNumber: i + 1,
      imageUrl: img.dataUrl,
      text: extractedPagesText[i] || `Page ${i + 1}`,
      width: 1024,
      height: 1440,
    }));

    return {
      title: fallbackTitle,
      subtitle: "",
      authorName: "",
      description: "",
      language: "en",
      pageCount,
      isScannedPdf,
      ocrStatus,
      warnings,
      coverDataUrl: originalPageImages[0]?.dataUrl || null,
      images: originalPageImages,
      sections: [{ blocks }],
    };
  }

  // Reflowable PDF mode
  const combinedText = extractedPagesText.join("\n\n---\n\n");
  const txtResult = extractTxt(Buffer.from(combinedText, "utf8"), fallbackTitle);
  txtResult.pageCount = pageCount;
  txtResult.isScannedPdf = isScannedPdf;
  txtResult.ocrStatus = ocrStatus;
  txtResult.warnings = warnings;
  txtResult.images = originalPageImages;
  return txtResult;
}

export async function extractDocument(
  format: SupportedManuscriptFormat,
  bytes: Uint8Array,
  fileName: string,
  mode: ReadingRenderMode
): Promise<RawExtractionResult> {
  const fallbackTitle = fileName.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim() || "Untitled Manuscript";

  switch (format) {
    case "txt":
      return extractTxt(bytes, fallbackTitle);
    case "html":
      return extractHtml(bytes, fallbackTitle);
    case "rtf":
      return extractRtf(bytes, fallbackTitle);
    case "docx":
      return extractDocx(bytes, fallbackTitle);
    case "odt":
      return extractOdt(bytes, fallbackTitle);
    case "epub":
      return extractEpub(bytes, fallbackTitle);
    case "pdf":
      return extractPdf(bytes, fallbackTitle, mode);
  }
}
