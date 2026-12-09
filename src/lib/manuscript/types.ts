/**
 * Normalized Taleora Book Content Model & Manuscript Import Types.
 */

export type SupportedManuscriptFormat =
  | "pdf"
  | "docx"
  | "epub"
  | "txt"
  | "rtf"
  | "odt"
  | "html";

export type ReadingRenderMode = "reflowable" | "original_layout";

export type OcrStatus = "not_needed" | "completed" | "partial" | "requires_ocr_engine";

export type ManuscriptBlockType =
  | "heading"
  | "paragraph"
  | "list"
  | "blockquote"
  | "image"
  | "page_break"
  | "original_page";

export interface ManuscriptBlock {
  blockId: string; // Deterministic hash for reliable bookmarks/highlights
  type: ManuscriptBlockType;
  level?: number; // 1..6 for headings
  ordered?: boolean; // For lists
  items?: string[]; // List items
  text?: string; // Paragraph, heading, or blockquote text
  imageUrl?: string; // Data URL or Storage URL
  caption?: string;
  alt?: string;
  originalPageNumber?: number;
  width?: number;
  height?: number;
}

export interface NormalizedChapter {
  contentId: string; // Deterministic chapter identifier
  chapterNumber: number;
  title: string;
  slug: string;
  blocks: ManuscriptBlock[];
  /**
   * Clean reflowable prose (or [[ORIGINAL_PAGE:url|pageNum]] markers in original_layout mode),
   * fully compatible with existing Taleora 2D/3D reader, highlights, TTS, and Android APIs.
   */
  proseContent: string;
  wordCount: number;
  estimatedReadMinutes: number;
  startPage?: number;
  endPage?: number;
}

export interface ExtractedImageAsset {
  assetId: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  byteLength: number;
}

export interface ManuscriptMetadata {
  title: string;
  subtitle: string;
  authorName: string;
  description: string;
  language: string;
  sourceFormat: SupportedManuscriptFormat;
  sourceFileName: string;
  sourceHash: string;
  sourceByteLength: number;
  pageCount: number;
  isScannedPdf: boolean;
  ocrStatus: OcrStatus;
  warnings: string[];
  coverDataUrl?: string | null;
}

export interface BookContentModel {
  version: "1.0";
  mode: ReadingRenderMode;
  metadata: ManuscriptMetadata;
  chapters: NormalizedChapter[];
  extractedImages: ExtractedImageAsset[];
  totalWords: number;
  totalEstimatedMinutes: number;
}

export type ManuscriptJobStatus =
  | "queued"
  | "extracting"
  | "converting"
  | "completed"
  | "failed"
  | "cancelled";

export interface ManuscriptJobState {
  jobId: string;
  userId: string;
  status: ManuscriptJobStatus;
  progressPercent: number;
  stageMessage: string;
  sourceHash: string;
  fileName: string;
  format: SupportedManuscriptFormat;
  mode: ReadingRenderMode;
  duplicateOfBookId?: string | null;
  privateStoragePath?: string | null;
  result?: BookContentModel;
  error?: string;
  createdAt: string;
  updatedAt: string;
}
