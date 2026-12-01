import { describe, it, expect, beforeAll } from "vitest";
import { NextRequest } from "next/server";
import { CircuitBreaker, CircuitOpenError } from "@/lib/infra/circuit-breaker";
import { withTimeout, withRetry, RequestTimeoutError } from "@/lib/infra/resilience";
import { enforcePolicyRateLimit, apiRateLimiter } from "@/lib/network/rate-limiter";
import { serviceDiscovery } from "@/lib/infra/service-discovery";

describe("Infrastructure & Distributed Systems Suite", () => {
  let extractTraceContext: (req: NextRequest) => { requestId: string; traceId: string };

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test_12345";
    const gw = await import("@/lib/infra/api-gateway");
    extractTraceContext = gw.extractTraceContext;
  });

  describe("CircuitBreaker", () => {
    it("opens after reaching failureThreshold and transitions to HALF_OPEN after recoveryTimeout", async () => {
      const cb = new CircuitBreaker({
        name: "test-service",
        failureThreshold: 2,
        recoveryTimeoutMs: 40,
        successThreshold: 1,
      });

      await expect(cb.execute(async () => { throw new Error("fail 1"); })).rejects.toThrow("fail 1");
      expect(cb.getState()).toBe("CLOSED");

      await expect(cb.execute(async () => { throw new Error("fail 2"); })).rejects.toThrow("fail 2");
      expect(cb.getState()).toBe("OPEN");

      await expect(cb.execute(async () => "ok")).rejects.toBeInstanceOf(CircuitOpenError);

      await new Promise((r) => setTimeout(r, 55));
      expect(cb.getState()).toBe("HALF_OPEN");

      const res = await cb.execute(async () => "recovered");
      expect(res).toBe("recovered");
      expect(cb.getState()).toBe("CLOSED");
    });
  });

  describe("Timeout & Retry Resilience", () => {
    it("rejects with RequestTimeoutError when operation exceeds timeoutMs", async () => {
      await expect(
        withTimeout(new Promise((r) => setTimeout(() => r("late"), 100)), 20, "slow-op")
      ).rejects.toBeInstanceOf(RequestTimeoutError);
    });

    it("retries transient failures and succeeds", async () => {
      let attempts = 0;
      const result = await withRetry(
        async () => {
          attempts += 1;
          if (attempts < 3) throw new Error("transient 503");
          return "ok";
        },
        { maxRetries: 2, baseDelayMs: 5, jitter: false }
      );
      expect(result).toBe("ok");
      expect(attempts).toBe(3);
    });

    it("does not retry 400 validation errors", async () => {
      let attempts = 0;
      await expect(
        withRetry(
          async () => {
            attempts += 1;
            throw new Error("400 invalid payload");
          },
          { maxRetries: 3, baseDelayMs: 5 }
        )
      ).rejects.toThrow("400 invalid payload");
      expect(attempts).toBe(1);
    });
  });

  describe("Multi-Dimensional Policy Rate Limiter", () => {
    it("enforces IP, User, and Endpoint scoped limits with RFC headers", () => {
      apiRateLimiter.reset("ep:test-ep:ip:10.0.0.1");
      apiRateLimiter.reset("ep:test-ep:user:usr-1");

      const req = new NextRequest("http://localhost:3000/api/stories", {
        headers: { "x-forwarded-for": "10.0.0.1" },
      });

      const res1 = enforcePolicyRateLimit(req, "ingest", "usr-1", "test-ep");
      expect(res1.allowed).toBe(true);
      if (res1.allowed) {
        expect(res1.headers["RateLimit-Limit"]).toBe("10");
        expect(res1.headers["RateLimit-Policy"]).toContain("scope=user+ip");
      }
    });
  });

  describe("API Gateway Trace Context & Service Discovery", () => {
    it("extracts existing requestId and traceparent traceId", () => {
      const req = new NextRequest("http://localhost:3000/api/stories", {
        headers: {
          "x-request-id": "req_custom_123",
          traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
        },
      });
      const ctx = extractTraceContext(req);
      expect(ctx.requestId).toBe("req_custom_123");
      expect(ctx.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
    });

    it("resolves taleora-web in serviceDiscovery", () => {
      const svc = serviceDiscovery.resolve("taleora-web");
      expect(svc).not.toBeNull();
      expect(svc?.healthPath).toBe("/api/health/ready");
    });
  });
});
