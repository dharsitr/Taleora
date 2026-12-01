/**
 * Centralized API Gateway for Taleora Next.js API Routes.
 * Responsibilities (distinct from Nginx edge reverse proxy):
 * - Distributed Tracing & Request ID correlation (X-Request-Id, traceparent / X-Trace-Id)
 * - Authentication & Admin role enforcement via Supabase
 * - Multi-dimensional Rate Limiting (IP + User + Endpoint policy)
 * - Request Payload Size & Content-Type Validation
 * - Idempotency Key enforcement for mutations
 * - Telemetry & Structured JSON Logging
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { enforcePolicyRateLimit } from "@/lib/network/rate-limiter";
import { withNetworkTelemetry } from "@/lib/network/telemetry";
import { withIdempotency } from "@/lib/security/idempotency";
import { logger } from "./logger";
import { CircuitOpenError } from "./circuit-breaker";
import { RequestTimeoutError } from "./resilience";

export interface ApiGatewayOptions {
  endpointName: string;
  rateLimitPolicy?: "publicRead" | "storyPublish" | "ingest" | "admin" | "health";
  requireAuth?: boolean;
  requireAdmin?: boolean;
  idempotent?: boolean;
  maxBodyBytes?: number;
  requireJsonBody?: boolean;
}

export interface ApiGatewayContext {
  requestId: string;
  traceId: string;
  userId: string | null;
  userRole: string | null;
}

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function extractTraceContext(req: NextRequest): { requestId: string; traceId: string } {
  const requestId = req.headers.get("x-request-id") || generateId("req");
  const traceparent = req.headers.get("traceparent");
  let traceId = req.headers.get("x-trace-id") || "";

  if (!traceId && traceparent) {
    const parts = traceparent.split("-");
    if (parts.length >= 2 && parts[1]) {
      traceId = parts[1];
    }
  }
  if (!traceId) {
    traceId = generateId("trc");
  }

  return { requestId, traceId };
}

export async function withApiGateway(
  req: NextRequest,
  options: ApiGatewayOptions,
  handler: (ctx: ApiGatewayContext) => Promise<NextResponse>
): Promise<NextResponse> {
  const { requestId, traceId } = extractTraceContext(req);
  const start = performance.now();
  const url = new URL(req.url);

  const attachTraceHeaders = (res: NextResponse, extraHeaders?: Record<string, string>) => {
    res.headers.set("X-Request-Id", requestId);
    res.headers.set("X-Trace-Id", traceId);
    res.headers.set("X-Content-Type-Options", "nosniff");
    if (extraHeaders) {
      for (const [k, v] of Object.entries(extraHeaders)) {
        res.headers.set(k, v);
      }
    }
    return res;
  };

  return withNetworkTelemetry(req, async () => {
    let userId: string | null = null;
    let userRole: string | null = null;

    try {
      // 1. Payload size & Content-Type guard for mutating requests
      if (req.method === "POST" || req.method === "PUT" || req.method === "PATCH") {
        const maxBytes = options.maxBodyBytes ?? 2 * 1024 * 1024; // 2MB default
        const contentLength = parseInt(req.headers.get("content-length") || "0", 10);
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
          return attachTraceHeaders(
            NextResponse.json(
              { error: "Payload Too Large", maxBodyBytes: maxBytes, requestId },
              { status: 413 }
            )
          );
        }

        if (options.requireJsonBody) {
          const ct = req.headers.get("content-type") || "";
          if (!ct.toLowerCase().includes("application/json")) {
            return attachTraceHeaders(
              NextResponse.json(
                { error: "Unsupported Media Type: expected application/json", requestId },
                { status: 415 }
              )
            );
          }
        }
      }

      // 2. Authentication & Role Enforcement
      if (options.requireAuth || options.requireAdmin) {
        const supabase = await createClient();
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          logger.warn("API Gateway rejected unauthenticated request", {
            requestId,
            traceId,
            method: req.method,
            path: url.pathname,
            status: 401,
          });
          return attachTraceHeaders(
            NextResponse.json(
              { error: "Unauthorized", message: "Authentication required.", requestId },
              { status: 401 }
            )
          );
        }

        userId = user.id;

        if (options.requireAdmin) {
          const { data: profile, error: profileErr } = await supabase
            .from("profiles")
            .select("role, is_suspended")
            .eq("id", user.id)
            .single();

          if (profileErr || !profile || profile.is_suspended || profile.role !== "admin") {
            logger.warn("API Gateway rejected unauthorized admin request", {
              requestId,
              traceId,
              userId,
              method: req.method,
              path: url.pathname,
              status: 403,
            });
            return attachTraceHeaders(
              NextResponse.json(
                { error: "Forbidden: administrator privileges required", requestId },
                { status: 403 }
              )
            );
          }
          userRole = profile.role;
        }
      }

      // 3. Multi-dimensional Rate Limiting (IP + User + Endpoint)
      const rateCheck = enforcePolicyRateLimit(
        req,
        options.rateLimitPolicy || "publicRead",
        userId,
        options.endpointName
      );

      if (!rateCheck.allowed) {
        logger.warn("API Gateway rate limit triggered", {
          requestId,
          traceId,
          userId: userId ?? undefined,
          method: req.method,
          path: url.pathname,
          status: 429,
        });
        return attachTraceHeaders(rateCheck.response);
      }

      // 4. Execute Handler (with optional Idempotency wrapper)
      const execute = () =>
        handler({
          requestId,
          traceId,
          userId,
          userRole,
        });

      const response = options.idempotent
        ? await withIdempotency(req, execute)
        : await execute();

      const durationMs = Math.round(performance.now() - start);
      logger.info("API request completed", {
        requestId,
        traceId,
        userId: userId ?? undefined,
        method: req.method,
        path: url.pathname,
        status: response.status,
        durationMs,
      });

      return attachTraceHeaders(response, rateCheck.headers);
    } catch (err) {
      const durationMs = Math.round(performance.now() - start);

      if (err instanceof CircuitOpenError) {
        logger.error("API Gateway circuit breaker open", {
          requestId,
          traceId,
          method: req.method,
          path: url.pathname,
          status: 503,
          durationMs,
          service: err.serviceName,
        });
        return attachTraceHeaders(
          NextResponse.json(
            {
              error: "Upstream service temporarily unavailable",
              service: err.serviceName,
              retryAfterMs: err.retryAfterMs,
              requestId,
            },
            { status: 503, headers: { "Retry-After": String(Math.ceil(err.retryAfterMs / 1000)) } }
          )
        );
      }

      if (err instanceof RequestTimeoutError) {
        logger.error("API Gateway upstream timeout", {
          requestId,
          traceId,
          method: req.method,
          path: url.pathname,
          status: 504,
          durationMs,
        });
        return attachTraceHeaders(
          NextResponse.json({ error: "Gateway Timeout", requestId }, { status: 504 })
        );
      }

      logger.error("API Gateway unhandled exception", {
        requestId,
        traceId,
        method: req.method,
        path: url.pathname,
        status: 500,
        durationMs,
        error: err instanceof Error ? err.message : String(err),
      });

      return attachTraceHeaders(
        NextResponse.json({ error: "Internal Server Error", requestId }, { status: 500 })
      );
    }
  });
}
