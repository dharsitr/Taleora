import { NextResponse } from "next/server";
import { GET as getReady } from "./ready/route";
import { serviceDiscovery } from "@/lib/infra/service-discovery";

export const dynamic = "force-dynamic";

/**
 * Combined Health Endpoint: GET /api/health
 * Delegates readiness verification to /api/health/ready and attaches service discovery metadata.
 */
export async function GET() {
  const readyResponse = await getReady();
  const payload = await readyResponse.json();

  return NextResponse.json(
    {
      ...payload,
      uptimeSeconds: Math.floor(process.uptime()),
      discoveredServices: serviceDiscovery.listAll(),
    },
    {
      status: readyResponse.status,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
