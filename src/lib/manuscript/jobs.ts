/**
 * Asynchronous & Synchronous Manuscript Processing Job Manager.
 * Tracks status, retries, cancellation, ownership isolation, and TTL cleanup.
 */

import { randomUUID } from "crypto";
import { withTimeout } from "@/lib/infra/resilience";
import { logger } from "@/lib/infra/logger";
import { extractDocument } from "./extractors";
import { convertExtractionToBookModel } from "./converter";
import type {
  BookContentModel,
  ManuscriptJobState,
  ReadingRenderMode,
  SupportedManuscriptFormat,
} from "./types";

interface InternalJobRecord {
  state: ManuscriptJobState;
  controller: AbortController;
  expiresAtMs: number;
}

const JOB_TTL_MS = 30 * 60 * 1000;
const EXTRACTION_TIMEOUT_MS = 45_000;

const globalStore = globalThis as unknown as {
  __taleoraManuscriptJobs?: Map<string, InternalJobRecord>;
};

function getJobMap(): Map<string, InternalJobRecord> {
  if (!globalStore.__taleoraManuscriptJobs) {
    globalStore.__taleoraManuscriptJobs = new Map<string, InternalJobRecord>();
  }
  return globalStore.__taleoraManuscriptJobs;
}

export function pruneExpiredManuscriptJobs(): void {
  const now = Date.now();
  const map = getJobMap();
  for (const [id, rec] of map.entries()) {
    if (rec.expiresAtMs <= now) {
      map.delete(id);
    }
  }
}

export interface CreateJobInput {
  userId: string;
  fileName: string;
  format: SupportedManuscriptFormat;
  mode: ReadingRenderMode;
  sourceHash: string;
  duplicateOfBookId?: string | null;
  privateStoragePath?: string | null;
}

export function createManuscriptJob(input: CreateJobInput): ManuscriptJobState {
  pruneExpiredManuscriptJobs();
  const nowIso = new Date().toISOString();
  const jobId = randomUUID();
  const controller = new AbortController();

  const state: ManuscriptJobState = {
    jobId,
    userId: input.userId,
    status: "queued",
    progressPercent: 10,
    stageMessage: "Queued for manuscript extraction...",
    sourceHash: input.sourceHash,
    fileName: input.fileName,
    format: input.format,
    mode: input.mode,
    duplicateOfBookId: input.duplicateOfBookId ?? null,
    privateStoragePath: input.privateStoragePath ?? null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  getJobMap().set(jobId, {
    state,
    controller,
    expiresAtMs: Date.now() + JOB_TTL_MS,
  });

  return { ...state };
}

export function getManuscriptJob(jobId: string, userId: string): ManuscriptJobState | null {
  pruneExpiredManuscriptJobs();
  const rec = getJobMap().get(jobId);
  if (!rec || rec.state.userId !== userId) {
    return null;
  }
  return { ...rec.state };
}

export function cancelManuscriptJob(jobId: string, userId: string): ManuscriptJobState | null {
  const rec = getJobMap().get(jobId);
  if (!rec || rec.state.userId !== userId) {
    return null;
  }

  if (
    rec.state.status === "queued" ||
    rec.state.status === "extracting" ||
    rec.state.status === "converting"
  ) {
    rec.controller.abort();
    rec.state.status = "cancelled";
    rec.state.stageMessage = "Processing cancelled by author.";
    rec.state.updatedAt = new Date().toISOString();
  }

  return { ...rec.state };
}

function updateJob(jobId: string, patch: Partial<ManuscriptJobState>): void {
  const rec = getJobMap().get(jobId);
  if (!rec) return;
  Object.assign(rec.state, patch, { updatedAt: new Date().toISOString() });
  rec.expiresAtMs = Date.now() + JOB_TTL_MS;
}

export async function runManuscriptPipeline(
  bytes: Uint8Array,
  input: CreateJobInput,
  signal?: AbortSignal
): Promise<BookContentModel> {
  if (signal?.aborted) {
    throw new Error("Manuscript processing was cancelled.");
  }

  const raw = await withTimeout(
    () =>
      extractDocument(input.format, bytes, input.fileName, input.mode),
    EXTRACTION_TIMEOUT_MS,
    `Manuscript extraction (${input.format.toUpperCase()})`
  );

  if (signal?.aborted) {
    throw new Error("Manuscript processing was cancelled.");
  }

  return convertExtractionToBookModel(raw, {
    format: input.format,
    fileName: input.fileName,
    fileHash: input.sourceHash,
    byteLength: bytes.byteLength,
    mode: input.mode,
  });
}

export function startManuscriptJobProcessing(
  jobId: string,
  bytes: Uint8Array,
  input: CreateJobInput
): void {
  const rec = getJobMap().get(jobId);
  if (!rec) return;

  const signal = rec.controller.signal;

  void (async () => {
    try {
      updateJob(jobId, {
        status: "extracting",
        progressPercent: 35,
        stageMessage: `Extracting ${input.format.toUpperCase()} structure, chapters, and media...`,
      });

      let lastErr: unknown;
      let model: BookContentModel | null = null;
      const maxAttempts = 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (signal.aborted) {
          throw new Error("Manuscript processing was cancelled.");
        }
        try {
          const raw = await withTimeout(
            () =>
              extractDocument(input.format, bytes, input.fileName, input.mode),
            EXTRACTION_TIMEOUT_MS,
            `Manuscript extraction (${input.format.toUpperCase()})`
          );

          if (signal.aborted) {
            throw new Error("Manuscript processing was cancelled.");
          }

          updateJob(jobId, {
            status: "converting",
            progressPercent: 75,
            stageMessage: "Normalizing chapters, deterministic IDs, and reader layout...",
          });

          model = convertExtractionToBookModel(raw, {
            format: input.format,
            fileName: input.fileName,
            fileHash: input.sourceHash,
            byteLength: bytes.byteLength,
            mode: input.mode,
          });
          break;
        } catch (err) {
          lastErr = err;
          if (signal.aborted || attempt >= maxAttempts) {
            throw err;
          }
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }

      if (!model) {
        throw lastErr instanceof Error ? lastErr : new Error("Failed to process manuscript.");
      }

      updateJob(jobId, {
        status: "completed",
        progressPercent: 100,
        stageMessage: `Extracted ${model.chapters.length} chapter(s) successfully.`,
        result: model,
      });
    } catch (err) {
      const current = getJobMap().get(jobId);
      if (current?.state.status === "cancelled" || signal.aborted) {
        return;
      }
      const message =
        err instanceof Error ? err.message : "Unexpected manuscript processing failure.";
      logger.error("Manuscript job failed", { jobId, format: input.format, error: message });
      updateJob(jobId, {
        status: "failed",
        progressPercent: 100,
        stageMessage: "Manuscript processing failed.",
        error: message,
      });
    }
  })();
}
