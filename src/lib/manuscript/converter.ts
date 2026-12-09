/**
 * Normalized Taleora Book Content Model Converter.
 * Converts RawExtractionResult into deterministic chapters, blocks, and reader-compatible prose.
 */

import { createHash } from "crypto";
import { slugifyText } from "@/lib/books/epub-parser";
import type { RawExtractionResult } from "./extractors";
import type {
  BookContentModel,
  ManuscriptBlock,
  NormalizedChapter,
  ReadingRenderMode,
  SupportedManuscriptFormat,
} from "./types";

export interface ConvertBookOptions {
  format: SupportedManuscriptFormat;
  fileName: string;
  fileHash: string;
  byteLength: number;
  mode: ReadingRenderMode;
}

function deterministicHash(seed: string, prefix: string): string {
  const hex = createHash("sha256").update(seed).digest("hex").slice(0, 12);
  return `${prefix}_${hex}`;
}

function countWordsInBlocks(blocks: Omit<ManuscriptBlock, "blockId">[]): number {
  let total = 0;
  for (const b of blocks) {
    if (b.text) {
      total += b.text.trim().split(/\s+/).filter(Boolean).length;
    }
    if (b.items && b.items.length > 0) {
      for (const item of b.items) {
        total += item.trim().split(/\s+/).filter(Boolean).length;
      }
    }
  }
  return total;
}

function serializeBlocksToProse(blocks: ManuscriptBlock[], mode: ReadingRenderMode): string {
  const chunks: string[] = [];

  for (const block of blocks) {
    if (block.type === "original_page" && block.imageUrl) {
      const pageNum = block.originalPageNumber ?? 1;
      chunks.push(`[[ORIGINAL_PAGE:${block.imageUrl}|${pageNum}]]`);
      continue;
    }

    if (block.type === "image" && block.imageUrl) {
      const caption = (block.caption || block.alt || "").replace(/\|/g, " ");
      chunks.push(`[[IMAGE:${block.imageUrl}|${caption}]]`);
      continue;
    }

    if (block.type === "heading" && block.text) {
      if (mode === "reflowable") {
        chunks.push(block.text.trim());
      }
      continue;
    }

    if (block.type === "paragraph" && block.text) {
      chunks.push(block.text.trim());
      continue;
    }

    if (block.type === "blockquote" && block.text) {
      chunks.push(`“${block.text.trim()}”`);
      continue;
    }

    if (block.type === "list" && block.items && block.items.length > 0) {
      const formatted = block.items
        .map((item, idx) => (block.ordered ? `${idx + 1}. ${item.trim()}` : `• ${item.trim()}`))
        .join("\n");
      chunks.push(formatted);
      continue;
    }

    if (block.type === "page_break") {
      chunks.push("• • •");
    }
  }

  return chunks.filter(Boolean).join("\n\n");
}

function isChapterHeading(block: Omit<ManuscriptBlock, "blockId">): boolean {
  if (block.type !== "heading" || !block.text) return false;
  const text = block.text.trim();
  if (!text) return false;
  if ((block.level ?? 2) <= 1) return true;
  if (/^(chapter|part|prologue|epilogue|preface|introduction|act|book|section)\b/i.test(text)) {
    return true;
  }
  return (block.level ?? 3) === 2 && text.length <= 90;
}

function splitStreamIntoSections(
  blocks: Omit<ManuscriptBlock, "blockId">[],
  fallbackTitle: string,
  mode: ReadingRenderMode
): { title: string; blocks: Omit<ManuscriptBlock, "blockId">[] }[] {
  if (blocks.length === 0) {
    return [{ title: fallbackTitle || "Chapter 1", blocks: [] }];
  }

  // Original layout: group rendered PDF pages into clean parts (up to 25 pages per chapter)
  const originalPages = blocks.filter((b) => b.type === "original_page");
  if (mode === "original_layout" && originalPages.length > 0) {
    const pagesPerPart = 25;
    if (originalPages.length <= pagesPerPart) {
      return [{ title: `${fallbackTitle || "Manuscript"} (Pages 1–${originalPages.length})`, blocks: originalPages }];
    }
    const parts: { title: string; blocks: Omit<ManuscriptBlock, "blockId">[] }[] = [];
    for (let i = 0; i < originalPages.length; i += pagesPerPart) {
      const slice = originalPages.slice(i, i + pagesPerPart);
      const startP = slice[0]?.originalPageNumber ?? i + 1;
      const endP = slice[slice.length - 1]?.originalPageNumber ?? i + slice.length;
      parts.push({
        title: `Pages ${startP}–${endP}`,
        blocks: slice,
      });
    }
    return parts;
  }

  // Reflowable mode: split on chapter headings
  const sections: { title: string; blocks: Omit<ManuscriptBlock, "blockId">[] }[] = [];
  let currentTitle = "";
  let currentBlocks: Omit<ManuscriptBlock, "blockId">[] = [];

  for (const block of blocks) {
    if (isChapterHeading(block)) {
      if (currentBlocks.length > 0) {
        sections.push({
          title: currentTitle || (sections.length === 0 ? "Opening" : `Chapter ${sections.length + 1}`),
          blocks: currentBlocks,
        });
      }
      currentTitle = block.text?.trim() || `Chapter ${sections.length + 1}`;
      currentBlocks = [block];
    } else {
      currentBlocks.push(block);
    }
  }

  if (currentBlocks.length > 0) {
    sections.push({
      title: currentTitle || (sections.length === 0 ? fallbackTitle || "Chapter 1" : `Chapter ${sections.length + 1}`),
      blocks: currentBlocks,
    });
  }

  // If no chapter headings were found and the document is long, auto-segment at ~2500 words
  if (sections.length === 1 && countWordsInBlocks(sections[0].blocks) > 3500) {
    const allBlocks = sections[0].blocks;
    const chunked: { title: string; blocks: Omit<ManuscriptBlock, "blockId">[] }[] = [];
    let acc: Omit<ManuscriptBlock, "blockId">[] = [];
    let accWords = 0;
    const targetWords = 2500;

    for (const b of allBlocks) {
      acc.push(b);
      accWords += countWordsInBlocks([b]);
      if (accWords >= targetWords) {
        chunked.push({
          title: `Part ${chunked.length + 1}`,
          blocks: acc,
        });
        acc = [];
        accWords = 0;
      }
    }
    if (acc.length > 0) {
      chunked.push({
        title: `Part ${chunked.length + 1}`,
        blocks: acc,
      });
    }
    return chunked;
  }

  return sections;
}

export function convertExtractionToBookModel(
  raw: RawExtractionResult,
  opts: ConvertBookOptions
): BookContentModel {
  const rawSections =
    raw.sections.length > 1
      ? raw.sections.map((s, idx) => ({
          title: s.title?.trim() || `Chapter ${idx + 1}`,
          blocks: s.blocks,
        }))
      : splitStreamIntoSections(raw.sections[0]?.blocks ?? [], raw.title, opts.mode);

  const normalizedChapters: NormalizedChapter[] = [];
  const usedSlugs = new Set<string>();

  for (let i = 0; i < rawSections.length; i++) {
    const sec = rawSections[i];
    const chapterNumber = i + 1;
    const title = sec.title || `Chapter ${chapterNumber}`;
    let baseSlug = slugifyText(title) || `chapter-${chapterNumber}`;
    if (usedSlugs.has(baseSlug)) {
      baseSlug = `${baseSlug}-${chapterNumber}`;
    }
    usedSlugs.add(baseSlug);

    const blocksWithIds: ManuscriptBlock[] = sec.blocks.map((b, blockIdx) => {
      const sig = `${opts.fileHash}:${chapterNumber}:${blockIdx}:${b.type}:${(b.text || b.imageUrl || "").slice(0, 64)}`;
      return {
        ...b,
        blockId: deterministicHash(sig, "blk"),
      };
    });

    const proseContent = serializeBlocksToProse(blocksWithIds, opts.mode);
    const wordCount =
      opts.mode === "original_layout"
        ? Math.max(blocksWithIds.length * 180, countWordsInBlocks(blocksWithIds))
        : countWordsInBlocks(blocksWithIds);

    const estimatedReadMinutes =
      opts.mode === "original_layout"
        ? Math.max(1, blocksWithIds.filter((b) => b.type === "original_page").length * 2)
        : Math.max(1, Math.ceil(wordCount / 220));

    const pageNumbers = blocksWithIds
      .map((b) => b.originalPageNumber)
      .filter((n): n is number => typeof n === "number" && n > 0);

    const contentId = deterministicHash(`${opts.fileHash}:chapter:${chapterNumber}:${baseSlug}`, "ch");

    normalizedChapters.push({
      contentId,
      chapterNumber,
      title,
      slug: baseSlug,
      blocks: blocksWithIds,
      proseContent,
      wordCount,
      estimatedReadMinutes,
      startPage: pageNumbers.length > 0 ? Math.min(...pageNumbers) : undefined,
      endPage: pageNumbers.length > 0 ? Math.max(...pageNumbers) : undefined,
    });
  }

  const totalWords = normalizedChapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const totalEstimatedMinutes = normalizedChapters.reduce(
    (sum, ch) => sum + ch.estimatedReadMinutes,
    0
  );

  return {
    version: "1.0",
    mode: opts.mode,
    metadata: {
      title: raw.title || opts.fileName.replace(/\.[^.]+$/, ""),
      subtitle: raw.subtitle || "",
      authorName: raw.authorName || "Author",
      description: raw.description || "",
      language: raw.language || "en",
      sourceFormat: opts.format,
      sourceFileName: opts.fileName,
      sourceHash: opts.fileHash,
      sourceByteLength: opts.byteLength,
      pageCount: raw.pageCount,
      isScannedPdf: raw.isScannedPdf,
      ocrStatus: raw.ocrStatus,
      warnings: raw.warnings,
      coverDataUrl: raw.coverDataUrl ?? null,
    },
    chapters: normalizedChapters,
    extractedImages: raw.images,
    totalWords,
    totalEstimatedMinutes,
  };
}
