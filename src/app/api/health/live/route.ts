import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Liveness Probe: GET /api/health/live
 * Confirms the Node.js / Next.js process is alive and responsive.
 */
export async function GET() {
  return NextResponse.json(
    {
      status: "alive",
      service: "taleora-web",
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
