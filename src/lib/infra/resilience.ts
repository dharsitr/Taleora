/**
 * Distributed Systems Resilience Primitives:
 * - Configurable Request Timeouts
 * - Controlled Retries with Exponential Backoff & Full Jitter
 * - Circuit Breaker Integration
 */

import { circuitBreakerRegistry, CircuitOpenError } from "./circuit-breaker";

export class RequestTimeoutError extends Error {
  public readonly timeoutMs: number;
  constructor(timeoutMs: number, label = "Operation") {
    super(`${label} timed out after ${timeoutMs}ms.`);
    this.name = "RequestTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitter?: boolean;
  shouldRetry?: (err: unknown, attempt: number) => boolean;
}

export interface ResilientOptions extends RetryOptions {
  timeoutMs?: number;
  failureThreshold?: number;
  recoveryTimeoutMs?: number;
}

export async function withTimeout<T>(
  promiseOrFn: Promise<T> | (() => Promise<T>),
  timeoutMs = 8000,
  label = "Upstream request"
): Promise<T> {
  const promise = typeof promiseOrFn === "function" ? promiseOrFn() : promiseOrFn;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RequestTimeoutError(timeoutMs, label)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function computeExponentialBackoff(
  attempt: number,
  baseDelayMs = 200,
  maxDelayMs = 5000,
  jitter = true
): number {
  const exponential = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt));
  if (!jitter) return exponential;
  // Equal jitter: half deterministic + half random to prevent thundering herd
  return Math.round(exponential * 0.5 + Math.random() * exponential * 0.5);
}

function defaultShouldRetry(err: unknown): boolean {
  if (err instanceof CircuitOpenError) return false;
  if (err instanceof RequestTimeoutError) return true;
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    // Do not retry client/validation/auth errors
    if (
      msg.includes("400") ||
      msg.includes("401") ||
      msg.includes("403") ||
      msg.includes("404") ||
      msg.includes("invalid")
    ) {
      return false;
    }
    return true;
  }
  return false;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const {
    maxRetries = 2,
    baseDelayMs = 200,
    maxDelayMs = 5000,
    jitter = true,
    shouldRetry = defaultShouldRetry,
  } = options;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries || !shouldRetry(err, attempt)) {
        throw err;
      }
      const delay = computeExponentialBackoff(attempt, baseDelayMs, maxDelayMs, jitter);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  throw lastError;
}

/**
 * Execute an asynchronous upstream call wrapped in:
 * 1. Circuit Breaker
 * 2. Controlled Retries with Exponential Backoff
 * 3. Per-attempt Timeout
 */
export async function executeResilient<T>(
  serviceName: string,
  fn: () => Promise<T>,
  options: ResilientOptions = {}
): Promise<T> {
  const {
    timeoutMs = 8000,
    maxRetries = 2,
    baseDelayMs = 200,
    maxDelayMs = 4000,
    jitter = true,
    failureThreshold = 5,
    recoveryTimeoutMs = 30_000,
    shouldRetry,
  } = options;

  const breaker = circuitBreakerRegistry.getOrCreate({
    name: serviceName,
    failureThreshold,
    recoveryTimeoutMs,
  });

  return breaker.execute(() =>
    withRetry(() => withTimeout(fn, timeoutMs, serviceName), {
      maxRetries,
      baseDelayMs,
      maxDelayMs,
      jitter,
      shouldRetry,
    })
  );
}
