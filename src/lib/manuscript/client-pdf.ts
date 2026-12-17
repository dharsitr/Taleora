"use client";

import type { BookContentModel, ReadingRenderMode } from "./types";

const MAX_RENDERED_PAGES = 120;
const PAGES_PER_CHAPTER = 25;

function cleanTitleFromFilename(filename: string): string {
  return (
    filename
      .replace(/\.pdf$/i, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "Untitled PDF"
  );
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || "chapter"
  );
}

async function renderPageToDataUrl(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  page: any,
  maxWidth = 1100
): Promise<string> {
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.8, Math.max(1, maxWidth / Math.max(1, baseViewport.width)));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas for PDF rendering.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;

  // Prefer WebP for compact IndexedDB storage; fallback to JPEG
  const webp = canvas.toDataURL("image/webp", 0.84);
  if (webp.startsWith("data:image/webp")) {
    return webp;
  }
  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function processPdfInBrowser(
  file: File,
  requestedMode: ReadingRenderMode,
  onProgress?: (percent: number) => void
): Promise<BookContentModel> {
  const pdfjsLib = await import("pdfjs-dist");
  pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  onProgress?.(10);
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const totalPages = pdf.numPages;
  const fallbackTitle = cleanTitleFromFilename(file.name);
  const warnings: string[] = [];

  // Extract text layer first when reflowable mode is requested
  const pageTexts: string[] = [];
  if (requestedMode === "reflowable") {
    for (let i = 1; i <= totalPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const strings = (textContent.items as Array<{ str?: string; hasEOL?: boolean }>)
        .map((item) => (item.str || "") + (item.hasEOL ? "\n" : " "))
        .join("");
      pageTexts.push(strings.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim());
      onProgress?.(10 + Math.round((i / totalPages) * 35));
    }
  }

  const totalChars = pageTexts.reduce((sum, t) => sum + t.length, 0);
  const hasUsableText =
    requestedMode === "reflowable" && totalChars / Math.max(1, totalPages) >= 40;

  if (hasUsableText) {
    // Group extracted pages into readable chapters (~12 pages or ~2500 words per chapter)
    const chapters: BookContentModel["chapters"] = [];
    const pagesPerGroup = totalPages <= 15 ? totalPages : 10;

    for (let start = 0; start < pageTexts.length; start += pagesPerGroup) {
      const slice = pageTexts.slice(start, start + pagesPerGroup).filter(Boolean);
      const prose = slice.join("\n\n");
      if (!prose.trim()) continue;

      const idx = chapters.length + 1;
      const wordCount = prose.split(/\s+/).filter(Boolean).length;
      const chTitle =
        totalPages <= pagesPerGroup
          ? fallbackTitle
          : `Part ${idx} (Pages ${start + 1}–${Math.min(totalPages, start + pagesPerGroup)})`;

      chapters.push({
        contentId: `ch-${idx}-${slugify(chTitle)}`,
        chapterNumber: idx,
        title: chTitle,
        slug: `${slugify(chTitle)}-${idx}`,
        proseContent: prose,
        wordCount,
        estimatedReadMinutes: Math.max(1, Math.ceil(wordCount / 220)),
        blocks: [],
      });
    }

    onProgress?.(95);
    const totalWords = chapters.reduce((s, c) => s + c.wordCount, 0);
    const totalEstimatedMinutes = Math.max(1, Math.ceil(totalWords / 220));

    return {
      version: "1.0",
      mode: "reflowable",
      metadata: {
        title: fallbackTitle,
        subtitle: "",
        authorName: "Personal Upload",
        description: `Uploaded PDF (${totalPages} pages).`,
        language: "en",
        sourceFormat: "pdf",
        sourceFileName: file.name,
        sourceHash: `${file.size}-${file.lastModified}`,
        sourceByteLength: file.size,
        pageCount: totalPages,
        isScannedPdf: false,
        ocrStatus: "not_needed",
        warnings,
      },
      extractedImages: [],
      chapters,
      totalWords,
      totalEstimatedMinutes,
    };
  }

  // Original Layout mode OR image-only/illustrated PDF fallback: render pages to images
  if (requestedMode === "reflowable") {
    warnings.push(
      "This PDF appears to be illustrated or scanned without a text layer; rendered as Original Layout pages."
    );
  }

  const renderCount = Math.min(totalPages, MAX_RENDERED_PAGES);
  if (totalPages > MAX_RENDERED_PAGES) {
    warnings.push(
      `PDF has ${totalPages} pages; rendered the first ${MAX_RENDERED_PAGES} pages for browser storage.`
    );
  }

  const pageMarkers: { pageNum: number; marker: string }[] = [];
  for (let pageNum = 1; pageNum <= renderCount; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const dataUrl = await renderPageToDataUrl(page);
    pageMarkers.push({
      pageNum,
      marker: `[[ORIGINAL_PAGE:${dataUrl}|${pageNum}]]`,
    });
    onProgress?.(20 + Math.round((pageNum / renderCount) * 72));
  }

  const chapters: BookContentModel["chapters"] = [];
  for (let i = 0; i < pageMarkers.length; i += PAGES_PER_CHAPTER) {
    const slice = pageMarkers.slice(i, i + PAGES_PER_CHAPTER);
    const startP = slice[0].pageNum;
    const endP = slice[slice.length - 1].pageNum;
    const idx = chapters.length + 1;
    const chTitle =
      pageMarkers.length <= PAGES_PER_CHAPTER
        ? `${fallbackTitle} (Pages 1–${endP})`
        : `Pages ${startP}–${endP}`;

    chapters.push({
      contentId: `ch-${idx}-${slugify(chTitle)}`,
      chapterNumber: idx,
      title: chTitle,
      slug: `${slugify(chTitle)}-${idx}`,
      proseContent: slice.map((p) => p.marker).join("\n\n"),
      wordCount: slice.length * 180,
      estimatedReadMinutes: Math.max(1, slice.length),
      blocks: [],
    });
  }

  onProgress?.(96);
  const totalWords = chapters.reduce((s, c) => s + c.wordCount, 0);
  const coverMatch = pageMarkers[0]?.marker.match(/^\[\[ORIGINAL_PAGE:(.*?)\|/);
  const coverDataUrl = coverMatch?.[1] ?? null;

  return {
    version: "1.0",
    mode: "original_layout",
    metadata: {
      title: fallbackTitle,
      subtitle: "",
      authorName: "Personal Upload",
      description: `Original layout PDF (${totalPages} pages).`,
      language: "en",
      sourceFormat: "pdf",
      sourceFileName: file.name,
      sourceHash: `${file.size}-${file.lastModified}`,
      sourceByteLength: file.size,
      pageCount: totalPages,
      isScannedPdf: requestedMode === "reflowable",
      coverDataUrl,
      ocrStatus: "not_needed",
      warnings,
    },
    extractedImages: [],
    chapters,
    totalWords,
    totalEstimatedMinutes: Math.max(1, renderCount),
  };
}
