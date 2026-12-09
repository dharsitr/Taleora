import { NextRequest, NextResponse } from "next/server";
import { withApiGateway } from "@/lib/infra/api-gateway";
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  computeBufferSha256,
  getMaxUploadBytes,
  sanitizeFilename,
  validateManuscriptFile,
} from "@/lib/manuscript/security";
import { runManuscriptPipeline } from "@/lib/manuscript/jobs";
import type { ReadingRenderMode } from "@/lib/manuscript/types";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  return withApiGateway(
    req,
    {
      endpointName: "library.tempUpload",
      rateLimitPolicy: "ingest",
      requireAuth: true,
      requireJsonBody: false,
      maxBodyBytes: DEFAULT_MAX_UPLOAD_BYTES + 1024 * 1024,
    },
    async (ctx) => {
      const formData = await req.formData();
      const uploaded = formData.get("file");

      if (!(uploaded instanceof File)) {
        return NextResponse.json(
          { error: "Missing book file in form data." },
          { status: 400 }
        );
      }

      const rawMode = String(formData.get("mode") || "reflowable");
      const mode: ReadingRenderMode =
        rawMode === "original_layout" ? "original_layout" : "reflowable";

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
          { error: validation.error || "Invalid book file." },
          { status: 400 }
        );
      }

      if (mode === "original_layout" && validation.format !== "pdf") {
        return NextResponse.json(
          {
            error:
              "Original Layout mode is only supported for PDF files. Use Reflowable mode for other formats.",
          },
          { status: 400 }
        );
      }

      const sourceHash = computeBufferSha256(bytes);
      const safeName = sanitizeFilename(uploaded.name);

      const model = await runManuscriptPipeline(bytes, {
        userId: ctx.userId!,
        fileName: safeName,
        format: validation.format,
        mode,
        sourceHash,
      });

      const expiresAt = new Date(Date.now() + THIRTY_DAYS_MS).toISOString();

      return NextResponse.json({
        status: "completed",
        expiresAt,
        result: model,
      });
    }
  );
}
