import { describe, it, expect } from "vitest";
import {
  computeBufferSha256,
  sanitizeFilename,
  sanitizeHtmlContent,
  validateManuscriptFile,
} from "@/lib/manuscript/security";
import { readSafeZip } from "@/lib/manuscript/zip";
import { extractDocument } from "@/lib/manuscript/extractors";
import { convertExtractionToBookModel } from "@/lib/manuscript/converter";
import {
  cancelManuscriptJob,
  createManuscriptJob,
  getManuscriptJob,
} from "@/lib/manuscript/jobs";
import {
  parseImageMarker,
  parseOriginalPageMarker,
} from "@/components/reader/usePagePaginator";

/**
 * Minimal uncompressed ZIP builder (STORE method 0) for unit-testing DOCX/EPUB/ODT & ZIP security.
 */
function buildTestZip(entries: Array<{ name: string; content: string | Uint8Array }>): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const dataBuf =
      typeof entry.content === "string"
        ? Buffer.from(entry.content, "utf8")
        : Buffer.from(entry.content);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return new Uint8Array(Buffer.concat([...localParts, centralBuf, eocd]));
}

describe("Manuscript Security & Validation", () => {
  it("sanitizes dangerous filenames and prevents path traversal", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("my<script>book.pdf")).not.toContain("<");
  });

  it("rejects empty files and oversized files", () => {
    const empty = validateManuscriptFile("empty.txt", "text/plain", new Uint8Array(0));
    expect(empty.valid).toBe(false);

    const oversized = validateManuscriptFile(
      "big.txt",
      "text/plain",
      new Uint8Array(10),
      5
    );
    expect(oversized.valid).toBe(false);
  });

  it("rejects executable PE/ELF binaries disguised with .pdf or .txt extensions", () => {
    const peHeader = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]); // MZ
    const res = validateManuscriptFile("malware.pdf", "application/pdf", peHeader);
    expect(res.valid).toBe(false);

    const elfHeader = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01]); // ELF
    const res2 = validateManuscriptFile("payload.txt", "text/plain", elfHeader);
    expect(res2.valid).toBe(false);
  });

  it("rejects malformed PDF and fake DOCX magic bytes", () => {
    const fakePdf = Buffer.from("NOT_A_PDF_HEADER_12345");
    expect(validateManuscriptFile("fake.pdf", "application/pdf", fakePdf).valid).toBe(false);

    const fakeDocx = Buffer.from("plain text pretending to be docx");
    expect(
      validateManuscriptFile(
        "fake.docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        fakeDocx
      ).valid
    ).toBe(false);
  });

  it("sanitizes malicious HTML scripts, event handlers, and javascript: URLs", () => {
    const dirty = `<h1>Title</h1><script>alert('xss')</script><p onclick="evil()">Hello <a href="javascript:steal()">link</a></p><iframe src="https://evil.com"></iframe>`;
    const clean = sanitizeHtmlContent(dirty);
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("javascript:");
    expect(clean).not.toContain("<iframe");
    expect(clean).toContain("<h1>Title</h1>");
  });

  it("rejects ZIP archives containing path traversal entries", () => {
    const maliciousZip = buildTestZip([
      { name: "../../../etc/cron.d/pwn", content: "evil" },
    ]);
    expect(() => readSafeZip(maliciousZip)).toThrow(/unsafe zip entry/i);
  });
});

describe("Multi-Format Document Extraction & Book Conversion", () => {
  it("extracts TXT/Markdown and detects chapters with deterministic IDs", async () => {
    const txt = Buffer.from(
      "# Chapter 1: The Dawn\n\nIt was a bright morning in Veridia.\n\n> A proverb from the elders.\n\n# Chapter 2: The Spire\n\n- First clue\n- Second clue\n"
    );
    const validation = validateManuscriptFile("story.txt", "text/plain", txt);
    expect(validation.valid).toBe(true);
    expect(validation.format).toBe("txt");

    const raw = await extractDocument("txt", txt, "story.txt", "reflowable");
    const hash = computeBufferSha256(txt);
    const model1 = convertExtractionToBookModel(raw, {
      format: "txt",
      fileName: "story.txt",
      fileHash: hash,
      byteLength: txt.byteLength,
      mode: "reflowable",
    });
    const model2 = convertExtractionToBookModel(raw, {
      format: "txt",
      fileName: "story.txt",
      fileHash: hash,
      byteLength: txt.byteLength,
      mode: "reflowable",
    });

    expect(model1.chapters.length).toBe(2);
    expect(model1.chapters[0].title).toContain("Chapter 1");
    expect(model1.chapters[0].contentId).toBe(model2.chapters[0].contentId);
    expect(model1.chapters[0].blocks[0].blockId).toBe(model2.chapters[0].blocks[0].blockId);
  });

  it("extracts HTML safely and converts headings, lists, and blockquotes", async () => {
    const html = Buffer.from(
      `<!doctype html><html><head><title>Glass Lantern</title><meta name="author" content="A. Writer"/></head><body><script>alert(1)</script><h1>Chapter 1: Smoke</h1><p>Fog rolled across the harbor.</p><blockquote>Never trust a silent bell.</blockquote></body></html>`
    );
    const validation = validateManuscriptFile("lantern.html", "text/html", html);
    expect(validation.valid).toBe(true);
    const raw = await extractDocument("html", html, "lantern.html", "reflowable");
    const model = convertExtractionToBookModel(raw, {
      format: "html",
      fileName: "lantern.html",
      fileHash: computeBufferSha256(html),
      byteLength: html.byteLength,
      mode: "reflowable",
    });
    expect(model.metadata.title).toBe("Glass Lantern");
    expect(model.chapters[0].proseContent).not.toContain("alert(1)");
    expect(model.chapters[0].proseContent).toContain("Fog rolled across the harbor.");
  });

  it("extracts RTF manuscripts cleanly", async () => {
    const rtf = Buffer.from(
      `{\\rtf1\\ansi{\\info{\\title Velvet Ink}{\\author M. Vance}}Chapter 1\\par The ink shimmered under candlelight.\\par}`
    );
    const validation = validateManuscriptFile("velvet.rtf", "application/rtf", rtf);
    expect(validation.valid).toBe(true);
    const raw = await extractDocument("rtf", rtf, "velvet.rtf", "reflowable");
    expect(raw.title).toBe("velvet");
    expect(raw.sections[0].blocks.some((b) => b.text?.includes("shimmered"))).toBe(true);
  });

  it("extracts DOCX archives (headings, paragraphs, metadata)", async () => {
    const docx = buildTestZip([
      {
        name: "word/document.xml",
        content: `<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Chapter 1: Arrival</w:t></w:r></w:p><w:p><w:r><w:t>Elena stepped off the midnight train.</w:t></w:r></w:p></w:body></w:document>`,
      },
      {
        name: "docProps/core.xml",
        content: `<cp:coreProperties><dc:title>Midnight Train</dc:title><dc:creator>L. Sterling</dc:creator></cp:coreProperties>`,
      },
    ]);
    const validation = validateManuscriptFile(
      "train.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      docx
    );
    expect(validation.valid).toBe(true);
    const raw = await extractDocument("docx", docx, "train.docx", "reflowable");
    const model = convertExtractionToBookModel(raw, {
      format: "docx",
      fileName: "train.docx",
      fileHash: computeBufferSha256(docx),
      byteLength: docx.byteLength,
      mode: "reflowable",
    });
    expect(model.metadata.title).toBe("Midnight Train");
    expect(model.metadata.authorName).toBe("L. Sterling");
    expect(model.chapters[0].proseContent).toContain("Elena stepped off the midnight train.");
  });

  it("extracts ODT archives cleanly", async () => {
    const odt = buildTestZip([
      {
        name: "content.xml",
        content: `<office:document-content><office:body><office:text><text:h text:outline-level="1">Prologue</text:h><text:p>Stars fell over the archive.</text:p></office:text></office:body></office:document-content>`,
      },
      {
        name: "meta.xml",
        content: `<office:document-meta><office:meta><dc:title>Star Archive</dc:title></office:meta></office:document-meta>`,
      },
    ]);
    const validation = validateManuscriptFile(
      "archive.odt",
      "application/vnd.oasis.opendocument.text",
      odt
    );
    expect(validation.valid).toBe(true);
    const raw = await extractDocument("odt", odt, "archive.odt", "reflowable");
    expect(raw.title).toBe("Star Archive");
    expect(raw.sections[0].blocks.some((b) => b.text?.includes("Stars fell"))).toBe(true);
  });

  it("extracts EPUB chapters and metadata", async () => {
    const epub = buildTestZip([
      { name: "mimetype", content: "application/epub+zip" },
      {
        name: "META-INF/container.xml",
        content: `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`,
      },
      {
        name: "OEBPS/content.opf",
        content: `<package><metadata><dc:title>Clockwork Sea</dc:title><dc:creator>N. Thorne</dc:creator></metadata><manifest><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>`,
      },
      {
        name: "OEBPS/ch1.xhtml",
        content: `<html><body><h1>The Brass Compass</h1><p>Waves crashed against the hull.</p></body></html>`,
      },
    ]);
    const validation = validateManuscriptFile("sea.epub", "application/epub+zip", epub);
    expect(validation.valid).toBe(true);
    const raw = await extractDocument("epub", epub, "sea.epub", "reflowable");
    expect(raw.title).toBe("Clockwork Sea");
    expect(raw.sections.length).toBe(1);
    expect(raw.sections[0].blocks.some((b) => b.text?.includes("Waves crashed"))).toBe(true);
  });

  it("extracts PDF text and handles scanned PDF detection", async () => {
    // Minimal valid PDF with literal text object
    const pdf = Buffer.from(
      `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n4 0 obj << /Length 44 >> stream\nBT /F1 12 Tf 72 720 Td (Hello Taleora PDF) Tj ET\nendstream\nendobj\n%%EOF`
    );
    const validation = validateManuscriptFile("sample.pdf", "application/pdf", pdf);
    expect(validation.valid).toBe(true);
    const raw = await extractDocument("pdf", pdf, "sample.pdf", "reflowable");
    expect(raw.pageCount).toBeGreaterThanOrEqual(1);
    expect(raw.sections[0].blocks.some((b) => b.text?.includes("Hello Taleora PDF"))).toBe(true);

    // Minimal PDF with zero extractable text -> flagged as scanned PDF
    const scannedPdf = Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF`);
    const scannedRaw = await extractDocument("pdf", scannedPdf, "scanned.pdf", "reflowable");
    expect(scannedRaw.isScannedPdf).toBe(true);
  });
});

describe("Reader Markers & Job Ownership", () => {
  it("parses Original Layout and Image markers for 2D/3D paginator", () => {
    expect(parseOriginalPageMarker("[[ORIGINAL_PAGE:data:image/png;base64,AAA|4]]")).toEqual({
      url: "data:image/png;base64,AAA",
      pageNumber: 4,
    });
    expect(parseImageMarker("[[IMAGE:https://example.com/map.png|Map of Veridia]]")).toEqual({
      url: "https://example.com/map.png",
      caption: "Map of Veridia",
    });
  });

  it("enforces job ownership and supports cancellation", () => {
    const job = createManuscriptJob({
      userId: "author-1",
      fileName: "draft.pdf",
      format: "pdf",
      mode: "reflowable",
      sourceHash: "abc123",
    });
    expect(getManuscriptJob(job.jobId, "author-1")?.status).toBe("queued");
    expect(getManuscriptJob(job.jobId, "attacker-2")).toBeNull();

    const cancelled = cancelManuscriptJob(job.jobId, "author-1");
    expect(cancelled?.status).toBe("cancelled");
  });
});
