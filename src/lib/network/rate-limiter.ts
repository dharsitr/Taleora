/**
 * RFC-Compliant HTTP Rate Limiter for Taleora REST API routes.
 * Implements sliding-window counter per IP/User with standard headers:
 * - RateLimit-Limit
 * - RateLimit-Remaining
 * - RateLimit-Reset
 * - Retry-After (on HTTP 429 Too Many Requests)
 */

import { NextRequest, NextResponse } from "next/server";

interface RateLimitRecord {
  count: number;
  resetTime: number;
}

class SlidingWindowRateLimiter {
  private store = new Map<string, RateLimitRecord>();

  constructor() {
    // Periodic cleanup of expired rate limit windows
    if (typeof setInterval !== "undefined") {
      const timer = setInterval(() => {
        const now = Date.now();
        for (const [key, record] of this.store.entries()) {
          if (now > record.resetTime) {
            this.store.delete(key);
          }
        }
      }, 60 * 1000);
      if (timer.unref) timer.unref();
    }
  }

  public check(
    key: string,
    limit: number,
    windowMs = 60 * 1000
  ): {
    success: boolean;
    limit: number;
    remaining: number;
    resetSeconds: number;
    resetTimestamp: number;
  } {
    const now = Date.now();
    const record = this.store.get(key);

    if (!record || now > record.resetTime) {
      const resetTime = now + windowMs;
      this.store.set(key, { count: 1, resetTime });
      return {
        success: true,
        limit,
        remaining: limit - 1,
        resetSeconds: Math.ceil(windowMs / 1000),
        resetTimestamp: Math.ceil(resetTime / 1000),
      };
    }

    if (record.count >= limit) {
      const resetSeconds = Math.max(1, Math.ceil((record.resetTime - now) / 1000));
      return {
        success: false,
        limit,
        remaining: 0,
        resetSeconds,
        resetTimestamp: Math.ceil(record.resetTime / 1000),
      };
    }

    record.count += 1;
    const resetSeconds = Math.max(1, Math.ceil((record.resetTime - now) / 1000));
    return {
      success: true,
      limit,
      remaining: Math.max(0, limit - record.count),
      resetSeconds,
      resetTimestamp: Math.ceil(record.resetTime / 1000),
    };
  }

  public reset(key: string) {
    this.store.delete(key);
  }
}

const globalForLimiter = globalThis as unknown as {
  taleoraRateLimiter?: SlidingWindowRateLimiter;
};

export const apiRateLimiter =
  globalForLimiter.taleoraRateLimiter ||
  (globalForLimiter.taleoraRateLimiter = new SlidingWindowRateLimiter());

export function getClientIdentifier(req: NextRequest, userId?: string | null): string {
  if (userId) return `user:${userId}`;
  const forwarded = req.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0].trim() : "127.0.0.1";
  return `ip:${ip}`;
}

/**
 * Enforce rate limit on an API request.
 * Returns null if allowed, or a 429 NextResponse if rate limit exceeded.
 */
export function enforceRateLimit(
  req: NextRequest,
  tier: "publicRead" | "storyPublish" | "admin" = "publicRead",
  userId?: string | null
): { allowed: true; headers: Record<string, string> } | { allowed: false; response: NextResponse } {
  const clientId = getClientIdentifier(req, userId);

  let limit = 60;
  const windowMs = 60 * 1000;

  if (tier === "storyPublish") {
    limit = 20; // 20 story/chapter submissions per minute
  } else if (tier === "admin") {
    limit = 120; // Admin telemetry & actions
  } else {
    limit = 80; // Public reading/listing
  }

  const result = apiRateLimiter.check(`${tier}:${clientId}`, limit, windowMs);

  const rateLimitHeaders: Record<string, string> = {
    "RateLimit-Limit": String(result.limit),
    "RateLimit-Remaining": String(result.remaining),
    "RateLimit-Reset": String(result.resetTimestamp),
  };

  if (!result.success) {
    rateLimitHeaders["Retry-After"] = String(result.resetSeconds);
    const response = NextResponse.json(
      {
        error: "Rate limit exceeded",
        message: `Too many requests. Please try again in ${result.resetSeconds} seconds.`,
        retryAfter: result.resetSeconds,
      },
      {
        status: 429,
        headers: rateLimitHeaders,
      }
    );
    return { allowed: false, response };
  }

  return { allowed: true, headers: rateLimitHeaders };
}

export interface RateLimitPolicy {
  endpointKey: string;
  ipLimit: number;
  userLimit: number;
  windowMs: number;
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function getRateLimitPolicies(): Record<string, RateLimitPolicy> {
  return {
    publicRead: {
      endpointKey: "publicRead",
      ipLimit: envInt("RATE_LIMIT_PUBLIC_IP", 80),
      userLimit: envInt("RATE_LIMIT_PUBLIC_USER", 120),
      windowMs: 60_000,
    },
    storyPublish: {
      endpointKey: "storyPublish",
      ipLimit: envInt("RATE_LIMIT_PUBLISH_IP", 30),
      userLimit: envInt("RATE_LIMIT_PUBLISH_USER", 20),
      windowMs: 60_000,
    },
    ingest: {
      endpointKey: "ingest",
      ipLimit: envInt("RATE_LIMIT_INGEST_IP", 15),
      userLimit: envInt("RATE_LIMIT_INGEST_USER", 10),
      windowMs: 60_000,
    },
    admin: {
      endpointKey: "admin",
      ipLimit: envInt("RATE_LIMIT_ADMIN_IP", 120),
      userLimit: envInt("RATE_LIMIT_ADMIN_USER", 120),
      windowMs: 60_000,
    },
    health: {
      endpointKey: "health",
      ipLimit: envInt("RATE_LIMIT_HEALTH_IP", 300),
      userLimit: envInt("RATE_LIMIT_HEALTH_USER", 300),
      windowMs: 60_000,
    },
  };
}

/**
 * Multi-dimensional rate limit enforcement:
 * Enforces BOTH IP-based and User-based limits scoped to the endpoint policy.
 */
export function enforcePolicyRateLimit(
  req: NextRequest,
  policyName: string,
  userId?: string | null,
  endpointOverride?: string
): { allowed: true; headers: Record<string, string> } | { allowed: false; response: NextResponse } {
  const policies = getRateLimitPolicies();
  const policy = policies[policyName] || policies.publicRead;
  const endpoint = endpointOverride || policy.endpointKey;

  const forwarded = req.headers.get("x-forwarded-for");
  const realIp = req.headers.get("x-real-ip");
  const ip = forwarded ? forwarded.split(",")[0].trim() : realIp || "127.0.0.1";

  const ipRes = apiRateLimiter.check(`ep:${endpoint}:ip:${ip}`, policy.ipLimit, policy.windowMs);
  if (!ipRes.success) {
    const headers: Record<string, string> = {
      "RateLimit-Limit": String(ipRes.limit),
      "RateLimit-Remaining": "0",
      "RateLimit-Reset": String(ipRes.resetTimestamp),
      "RateLimit-Policy": `${policy.ipLimit};w=${Math.ceil(policy.windowMs / 1000)};scope=ip`,
      "Retry-After": String(ipRes.resetSeconds),
    };
    return {
      allowed: false,
      response: NextResponse.json(
        {
          error: "Rate limit exceeded",
          scope: "ip",
          endpoint,
          retryAfter: ipRes.resetSeconds,
        },
        { status: 429, headers }
      ),
    };
  }

  if (userId) {
    const userRes = apiRateLimiter.check(
      `ep:${endpoint}:user:${userId}`,
      policy.userLimit,
      policy.windowMs
    );
    if (!userRes.success) {
      const headers: Record<string, string> = {
        "RateLimit-Limit": String(userRes.limit),
        "RateLimit-Remaining": "0",
        "RateLimit-Reset": String(userRes.resetTimestamp),
        "RateLimit-Policy": `${policy.userLimit};w=${Math.ceil(policy.windowMs / 1000)};scope=user`,
        "Retry-After": String(userRes.resetSeconds),
      };
      return {
        allowed: false,
        response: NextResponse.json(
          {
            error: "Rate limit exceeded",
            scope: "user",
            endpoint,
            retryAfter: userRes.resetSeconds,
          },
          { status: 429, headers }
        ),
      };
    }

    return {
      allowed: true,
      headers: {
        "RateLimit-Limit": String(userRes.limit),
        "RateLimit-Remaining": String(userRes.remaining),
        "RateLimit-Reset": String(userRes.resetTimestamp),
        "RateLimit-Policy": `${policy.userLimit};w=${Math.ceil(policy.windowMs / 1000)};scope=user+ip`,
      },
    };
  }

  return {
    allowed: true,
    headers: {
      "RateLimit-Limit": String(ipRes.limit),
      "RateLimit-Remaining": String(ipRes.remaining),
      "RateLimit-Reset": String(ipRes.resetTimestamp),
      "RateLimit-Policy": `${policy.ipLimit};w=${Math.ceil(policy.windowMs / 1000)};scope=ip`,
    },
  };
}
