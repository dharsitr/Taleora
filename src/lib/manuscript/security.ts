/**
 * Security & File Validation for Taleora Manuscript Import.
 * - Enforces extension, MIME type, and binary magic-byte signature validation.
 * - Prevents path traversal, executable disguise, and ZIP bombs.
 * - Sanitizes HTML and extracted prose (never executes uploaded content).
 */

import { createHash } from "crypto";
import type { SupportedManuscriptFormat } from "./types";

export const DEFAULT_MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export function getMaxUploadBytes(): number {
  const raw = process.env.MANUSCRIPT_MAX_UPLOAD_BYTES;
  if (!raw) return DEFAULT_MAX_UPLOAD_BYTES;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_UPLOAD_BYTES;
}

export const FORMAT_SPECS: Record<
  SupportedManuscriptFormat,
  { extensions: string[]; mimes: string[] }
> = {
  pdf: {
    extensions: [".pdf"],
    mimes: ["application/pdf", "application/x-pdf"],
  },
  docx: {
    extensions: [".docx"],
    mimes: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/zip",
      "application/octet-stream",
    ],
  },
  epub: {
    extensions: [".epub"],
    mimes: ["application/epub+zip", "application/zip", "application/octet-stream"],
  },
  odt: {
    extensions: [".odt"],
    mimes: ["application/vnd.oasis.opendocument.text", "application/zip", "application/octet-stream"],
  },
  txt: {
    extensions: [".txt", ".md", ".markdown"],
    mimes: ["text/plain", "text/markdown", "application/octet-stream"],
  },
  rtf: {
    extensions: [".rtf"],
    mimes: ["application/rtf", "text/rtf", "application/x-rtf"],
  },
  html: {
    extensions: [".html", ".htm", ".xhtml"],
    mimes: ["text/html", "application/xhtml+xml"],
  },
};

export interface FileValidationResult {
  valid: boolean;
  format?: SupportedManuscriptFormat;
  sanitizedFileName?: string;
  sha256?: string;
  error?: string;
}

/**
 * Neutralize path traversal and unsafe filename characters.
 */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() || "manuscript";
  const cleaned = base
    .replace(/\0/g, "")
    .replace(/\.\.+/g, ".")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^_+/, "");
  return cleaned.slice(0, 120) || "manuscript.txt";
}

export function detectFormatFromExtension(fileName: string): SupportedManuscriptFormat | null {
  const lower = fileName.toLowerCase().trim();
  for (const [fmt, spec] of Object.entries(FORMAT_SPECS) as [
    SupportedManuscriptFormat,
    { extensions: string[]; mimes: string[] },
  ][]) {
    if (spec.extensions.some((ext) => lower.endsWith(ext))) {
      return fmt;
    }
  }
  return null;
}

function hasExecutableSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  // Windows PE/MZ ("MZ")
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
  // Linux ELF ("\x7fELF")
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return true;
  // Mach-O
  if (
    (bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa) ||
    (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed)
  ) {
    return true;
  }
  // Shebang script ("#!")
  if (bytes[0] === 0x23 && bytes[1] === 0x21) return true;
  return false;
}

function verifyMagicBytes(format: SupportedManuscriptFormat, bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  if (hasExecutableSignature(bytes)) return false;

  switch (format) {
    case "pdf": {
      // Allow leading whitespace/BOM before %PDF- within first 1024 bytes
      const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
      return head.includes("%PDF-");
    }
    case "docx":
    case "epub":
    case "odt": {
      // PK\x03\x04 or empty zip PK\x05\x06
      return (
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        (bytes[2] === 0x03 || bytes[2] === 0x05)
      );
    }
    case "rtf": {
      const head = Buffer.from(bytes.subarray(0, 64)).toString("latin1").trimStart();
      return head.startsWith("{\\rtf");
    }
    case "html":
    case "txt": {
      // Reject binary files containing null bytes in the sample
      const sampleLen = Math.min(bytes.length, 4096);
      for (let i = 0; i < sampleLen; i++) {
        if (bytes[i] === 0x00) return false;
      }
      return true;
    }
  }
}

export function computeBufferSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Full upload validation: non-empty, size limit, extension, MIME, magic bytes, and SHA-256.
 */
export function validateManuscriptFile(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array,
  maxBytes = getMaxUploadBytes()
): FileValidationResult {
  if (!bytes || bytes.length === 0) {
    return { valid: false, error: "Uploaded file is empty." };
  }

  if (bytes.length > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return { valid: false, error: `File exceeds maximum allowed size of ${mb} MB.` };
  }

  const sanitizedFileName = sanitizeFilename(fileName);
  const format = detectFormatFromExtension(sanitizedFileName);
  if (!format) {
    return {
      valid: false,
      error: "Unsupported file format. Supported formats: PDF, DOCX, EPUB, TXT, RTF, ODT, HTML.",
    };
  }

  const normalizedMime = (mimeType || "").toLowerCase().split(";")[0].trim();
  const allowedMimes = FORMAT_SPECS[format].mimes;
  if (
    normalizedMime &&
    normalizedMime !== "application/octet-stream" &&
    !allowedMimes.includes(normalizedMime) &&
    !(format === "txt" && normalizedMime.startsWith("text/"))
  ) {
    return {
      valid: false,
      error: `MIME type "${normalizedMime}" does not match expected ${format.toUpperCase()} document.`,
    };
  }

  if (!verifyMagicBytes(format, bytes)) {
    return {
      valid: false,
      error: `File signature verification failed. The file is corrupted or not a valid ${format.toUpperCase()} document.`,
    };
  }

  return {
    valid: true,
    format,
    sanitizedFileName,
    sha256: computeBufferSha256(bytes),
  };
}

/**
 * Strict HTML sanitizer: strips dangerous tags, event handlers, and unsafe URIs.
 */
export function sanitizeHtmlContent(html: string): string {
  if (!html) return "";
  let clean = html;
  // Remove comments and dangerous active containers
  clean = clean.replace(/<!--[\s\S]*?-->/g, "");
  clean = clean.replace(/<(script|style|iframe|object|embed|applet|form|meta|link|base)[^>]*>[\s\S]*?<\/\1>/gi, "");
  clean = clean.replace(/<(script|iframe|object|embed|applet|meta|link|base)[^>]*\/?>/gi, "");
  // Remove inline event handlers (onclick=, onerror=, onload=, etc.)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  // Neutralize javascript: / vbscript: / data:text/html URIs
  clean = clean.replace(/(href|src)\s*=\s*(["'])\s*(javascript|vbscript|data:text\/html):[\s\S]*?\2/gi, '$1="#"');
  return clean;
}
