import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { withApiGateway } from "@/lib/infra/api-gateway";
import { logger } from "@/lib/infra/logger";
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  computeBufferSha256,
  getMaxUploadBytes,
  sanitizeFilename,
  validateManuscriptFile,
} from "@/lib/manuscript/security";
import {
  createManuscriptJob,
  runManuscriptPipeline,
  startManuscriptJobProcessing,
} from "@/lib/manuscript/jobs";
import type { ReadingRenderMode } from "@/lib/manuscript/types";

const ASYNC_THRESHOLD_BYTES = 2 * 1024 * 1024; // 2 MB

export async function POST(req: NextRequest) {
  return withApiGateway(
    req,
    {
      endpointName: "studio.manuscripts.upload",
      rateLimitPolicy: "ingest",
      requireAuth: true,
      requireJsonBody: false,
      maxBodyBytes: DEFAULT_MAX_UPLOAD_BYTES + 1024 * 1024,
    },
    async (ctx) => {
      const userId = ctx.userId!;
      const formData = await req.formData();
      const uploaded = formData.get("file");

      if (!(uploaded instanceof File)) {
        return NextResponse.json(
          { error: "Missing manuscript file in form data." },
          { status: 400 }
        );
      }

      const rawMode = String(formData.get("mode") || "reflowable");
      const mode: ReadingRenderMode =
        rawMode === "original_layout" ? "original_layout" : "reflowable";
      const forceAsync = String(formData.get("async") || "false") === "true";

      const arrayBuf = await uploaded.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);

      const validation = validateManuscriptFile(
        uploaded.name,
        uploaded.type,
        bytes,
        getMaxUploadBytes()
      );
      if (!validation.valid || !validation.format) {
        return NextResponse.json(
          { error: validation.error || "Invalid manuscript file." },
          { status: 400 }
        );
      }

      if (mode === "original_layout" && validation.format !== "pdf") {
        return NextResponse.json(
          {
            error:
              "Original Layout mode is only supported for PDF manuscripts. Use Reflowable mode for other formats.",
          },
          { status: 400 }
        );
      }

      const sourceHash = computeBufferSha256(bytes);
      const safeName = sanitizeFilename(uploaded.name);
      const privateStoragePath = `manuscripts/${userId}/${sourceHash}/${safeName}`;

      const supabase = await createClient();

      // Duplicate upload detection scoped to this author's books
      let duplicateOfBookId: string | null = null;
      let duplicateBookTitle: string | null = null;
      const hashTag = `hash:${sourceHash.slice(0, 24)}`;
      const { data: existingDup } = await supabase
        .from("books")
        .select("id, title")
        .eq("user_id", userId)
        .contains("tags", [hashTag])
        .limit(1)
        .maybeSingle();

      if (existingDup) {
        duplicateOfBookId = existingDup.id;
        duplicateBookTitle = existingDup.title;
      }

      // Store private original manuscript in Supabase Storage (never public unless explicitly published)
      let storedPrivatePath: string | null = null;
      try {
        const { error: uploadErr } = await supabase.storage
          .from("manuscripts")
          .upload(privateStoragePath, Buffer.from(bytes), {
            contentType: uploaded.type || "application/octet-stream",
            upsert: true,
          });
        if (!uploadErr) {
          storedPrivatePath = privateStoragePath;
        } else {
          logger.warn("Private manuscript bucket upload skipped", {
            reason: uploadErr.message,
            userId,
          });
        }
      } catch {
        // Storage bucket may not be provisioned in local/dev environments; extraction still succeeds
      }

      const shouldRunAsync = forceAsync || bytes.byteLength > ASYNC_THRESHOLD_BYTES;

      if (shouldRunAsync) {
        const job = createManuscriptJob({
          userId,
          fileName: safeName,
          format: validation.format,
          mode,
          sourceHash,
          duplicateOfBookId,
          privateStoragePath: storedPrivatePath,
        });

        startManuscriptJobProcessing(job.jobId, bytes, {
          userId,
          fileName: safeName,
          format: validation.format,
          mode,
          sourceHash,
          duplicateOfBookId,
          privateStoragePath: storedPrivatePath,
        });

        return NextResponse.json(
          {
            jobId: job.jobId,
            status: job.status,
            progressPercent: job.progressPercent,
            stageMessage: job.stageMessage,
            duplicateOfBookId,
            duplicateBookTitle,
            privateStoragePath: storedPrivatePath,
          },
          { status: 202 }
        );
      }

      const model = await runManuscriptPipeline(bytes, {
        userId,
        fileName: safeName,
        format: validation.format,
        mode,
        sourceHash,
        duplicateOfBookId,
        privateStoragePath: storedPrivatePath,
      });

      return NextResponse.json({
        jobId: null,
        status: "completed",
        progressPercent: 100,
        duplicateOfBookId,
        duplicateBookTitle,
        privateStoragePath: storedPrivatePath,
        result: model,
      });
    }
  );
}
