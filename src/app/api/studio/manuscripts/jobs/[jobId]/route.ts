import { NextRequest, NextResponse } from "next/server";
import { withApiGateway } from "@/lib/infra/api-gateway";
import { cancelManuscriptJob, getManuscriptJob } from "@/lib/manuscript/jobs";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  return withApiGateway(
    req,
    {
      endpointName: "studio.manuscripts.jobs.status",
      rateLimitPolicy: "publicRead",
      requireAuth: true,
    },
    async (ctx) => {
      const { jobId } = await context.params;
      const job = getManuscriptJob(jobId, ctx.userId!);
      if (!job) {
        return NextResponse.json(
          { error: "Manuscript processing job not found." },
          { status: 404 }
        );
      }
      return NextResponse.json(job);
    }
  );
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  return withApiGateway(
    req,
    {
      endpointName: "studio.manuscripts.jobs.cancel",
      rateLimitPolicy: "ingest",
      requireAuth: true,
      requireJsonBody: false,
    },
    async (ctx) => {
      const { jobId } = await context.params;
      const job = cancelManuscriptJob(jobId, ctx.userId!);
      if (!job) {
        return NextResponse.json(
          { error: "Manuscript processing job not found." },
          { status: 404 }
        );
      }
      return NextResponse.json(job);
    }
  );
}
