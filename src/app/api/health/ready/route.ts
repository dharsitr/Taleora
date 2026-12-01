import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { circuitBreakerRegistry } from "@/lib/infra/circuit-breaker";
import { withTimeout } from "@/lib/infra/resilience";
import { serviceDiscovery } from "@/lib/infra/service-discovery";

export const dynamic = "force-dynamic";

/**
 * Readiness Probe: GET /api/health/ready
 * Verifies external managed Supabase connectivity and circuit breaker states.
 * Returns 200 when ready to serve traffic, 503 when dependencies are unavailable.
 */
export async function GET() {
  const start = performance.now();
  const breakers = circuitBreakerRegistry.getAllSnapshots();
  const openBreakers = breakers.filter((b) => b.state === "OPEN");

  let supabaseHealthy = false;
  let supabaseError: string | undefined;

  if (openBreakers.some((b) => b.name === "supabase-db")) {
    supabaseError = "supabase-db circuit breaker is OPEN";
  } else {
    try {
      const supabase = await createClient();
      const { error } = await withTimeout(
        async () => await supabase.from("genres").select("id").limit(1),
        3500,
        "supabase-readiness-probe"
      );

      if (error) {
        supabaseError = error.message;
        serviceDiscovery.updateStatus("supabase-db", "unhealthy");
      } else {
        supabaseHealthy = true;
        serviceDiscovery.updateStatus("supabase-db", "healthy");
      }
    } catch (err) {
      supabaseError = err instanceof Error ? err.message : "Supabase probe failed";
      serviceDiscovery.updateStatus("supabase-db", "unhealthy");
    }
  }

  const ready = supabaseHealthy && openBreakers.length === 0;
  serviceDiscovery.updateStatus("taleora-web", ready ? "healthy" : "degraded");

  const latencyMs = Math.round(performance.now() - start);

  return NextResponse.json(
    {
      status: ready ? "ready" : "not_ready",
      service: "taleora-web",
      latencyMs,
      dependencies: {
        supabase: {
          healthy: supabaseHealthy,
          error: supabaseError,
        },
      },
      circuitBreakers: breakers.map((b) => ({
        name: b.name,
        state: b.state,
        failureCount: b.failureCount,
      })),
      timestamp: new Date().toISOString(),
    },
    {
      status: ready ? 200 : 503,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
