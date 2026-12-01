/**
 * Circuit Breaker Pattern for Taleora Distributed Resilience.
 * States:
 * - CLOSED: Normal operation; failures increment counter.
 * - OPEN: Short-circuits immediately with CircuitOpenError until recoveryTimeoutMs elapses.
 * - HALF_OPEN: Allows limited probe requests; consecutive successes close the circuit,
 *              while any failure re-opens it.
 */

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerConfig {
  name: string;
  failureThreshold?: number;
  recoveryTimeoutMs?: number;
  halfOpenMaxProbes?: number;
  successThreshold?: number;
}

export interface CircuitBreakerSnapshot {
  name: string;
  state: CircuitState;
  failureCount: number;
  successCount: number;
  failureThreshold: number;
  recoveryTimeoutMs: number;
  lastFailureAt: string | null;
  lastStateChangeAt: string;
  totalRejected: number;
}

export class CircuitOpenError extends Error {
  public readonly serviceName: string;
  public readonly retryAfterMs: number;

  constructor(serviceName: string, retryAfterMs: number) {
    super(`Circuit breaker OPEN for service "${serviceName}". Retry after ${retryAfterMs}ms.`);
    this.name = "CircuitOpenError";
    this.serviceName = serviceName;
    this.retryAfterMs = retryAfterMs;
  }
}

export class CircuitBreaker {
  public readonly name: string;
  private readonly failureThreshold: number;
  private readonly recoveryTimeoutMs: number;
  private readonly halfOpenMaxProbes: number;
  private readonly successThreshold: number;

  private state: CircuitState = "CLOSED";
  private failureCount = 0;
  private successCount = 0;
  private halfOpenProbesInFlight = 0;
  private openedAt = 0;
  private lastFailureAt: number | null = null;
  private lastStateChangeAt: number = Date.now();
  private totalRejected = 0;

  constructor(config: CircuitBreakerConfig) {
    this.name = config.name;
    this.failureThreshold = config.failureThreshold ?? 5;
    this.recoveryTimeoutMs = config.recoveryTimeoutMs ?? 30_000;
    this.halfOpenMaxProbes = config.halfOpenMaxProbes ?? 2;
    this.successThreshold = config.successThreshold ?? 2;
  }

  public getState(): CircuitState {
    if (this.state === "OPEN") {
      if (Date.now() - this.openedAt >= this.recoveryTimeoutMs) {
        this.transitionTo("HALF_OPEN");
      }
    }
    return this.state;
  }

  private transitionTo(next: CircuitState) {
    if (this.state === next) return;
    this.state = next;
    this.lastStateChangeAt = Date.now();
    if (next === "CLOSED") {
      this.failureCount = 0;
      this.successCount = 0;
      this.halfOpenProbesInFlight = 0;
    } else if (next === "OPEN") {
      this.openedAt = Date.now();
      this.successCount = 0;
      this.halfOpenProbesInFlight = 0;
    } else if (next === "HALF_OPEN") {
      this.successCount = 0;
      this.halfOpenProbesInFlight = 0;
    }
  }

  public async execute<T>(fn: () => Promise<T>): Promise<T> {
    const currentState = this.getState();

    if (currentState === "OPEN") {
      this.totalRejected += 1;
      const retryAfterMs = Math.max(0, this.recoveryTimeoutMs - (Date.now() - this.openedAt));
      throw new CircuitOpenError(this.name, retryAfterMs);
    }

    if (currentState === "HALF_OPEN") {
      if (this.halfOpenProbesInFlight >= this.halfOpenMaxProbes) {
        this.totalRejected += 1;
        throw new CircuitOpenError(this.name, 1000);
      }
      this.halfOpenProbesInFlight += 1;
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (err) {
      this.onFailure();
      throw err;
    } finally {
      if (currentState === "HALF_OPEN") {
        this.halfOpenProbesInFlight = Math.max(0, this.halfOpenProbesInFlight - 1);
      }
    }
  }

  public onSuccess(): void {
    if (this.state === "HALF_OPEN") {
      this.successCount += 1;
      if (this.successCount >= this.successThreshold) {
        this.transitionTo("CLOSED");
      }
    } else if (this.state === "CLOSED") {
      this.failureCount = 0;
    }
  }

  public onFailure(): void {
    this.lastFailureAt = Date.now();
    if (this.state === "HALF_OPEN") {
      this.transitionTo("OPEN");
      return;
    }

    this.failureCount += 1;
    if (this.failureCount >= this.failureThreshold) {
      this.transitionTo("OPEN");
    }
  }

  public reset(): void {
    this.totalRejected = 0;
    this.lastFailureAt = null;
    this.transitionTo("CLOSED");
  }

  public getSnapshot(): CircuitBreakerSnapshot {
    return {
      name: this.name,
      state: this.getState(),
      failureCount: this.failureCount,
      successCount: this.successCount,
      failureThreshold: this.failureThreshold,
      recoveryTimeoutMs: this.recoveryTimeoutMs,
      lastFailureAt: this.lastFailureAt ? new Date(this.lastFailureAt).toISOString() : null,
      lastStateChangeAt: new Date(this.lastStateChangeAt).toISOString(),
      totalRejected: this.totalRejected,
    };
  }
}

class CircuitBreakerRegistry {
  private breakers = new Map<string, CircuitBreaker>();

  public getOrCreate(config: CircuitBreakerConfig): CircuitBreaker {
    let breaker = this.breakers.get(config.name);
    if (!breaker) {
      breaker = new CircuitBreaker(config);
      this.breakers.set(config.name, breaker);
    }
    return breaker;
  }

  public getAllSnapshots(): CircuitBreakerSnapshot[] {
    return Array.from(this.breakers.values()).map((b) => b.getSnapshot());
  }

  public resetAll(): void {
    for (const breaker of this.breakers.values()) {
      breaker.reset();
    }
  }
}

const globalForBreakers = globalThis as unknown as {
  taleoraCircuitRegistry?: CircuitBreakerRegistry;
};

export const circuitBreakerRegistry =
  globalForBreakers.taleoraCircuitRegistry ||
  (globalForBreakers.taleoraCircuitRegistry = new CircuitBreakerRegistry());

// Pre-register core platform circuit breakers
circuitBreakerRegistry.getOrCreate({
  name: "supabase-db",
  failureThreshold: 5,
  recoveryTimeoutMs: 30_000,
});
circuitBreakerRegistry.getOrCreate({
  name: "supabase-auth",
  failureThreshold: 5,
  recoveryTimeoutMs: 30_000,
});
circuitBreakerRegistry.getOrCreate({
  name: "supabase-storage",
  failureThreshold: 4,
  recoveryTimeoutMs: 45_000,
});
