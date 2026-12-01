/**
 * Structured JSON Logger for Taleora SRE & Observability.
 * - Outputs single-line JSON logs in production for log aggregators (Loki, Datadog, CloudWatch).
 * - Attaches correlation IDs (requestId, traceId, spanId).
 * - Redacts sensitive fields (tokens, secrets, cookies, passwords, service-role keys).
 */

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogContext {
  requestId?: string;
  traceId?: string;
  spanId?: string;
  service?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  userId?: string;
  clientHash?: string;
  [key: string]: unknown;
}

const SENSITIVE_KEY_PATTERN =
  /(authorization|cookie|set-cookie|token|secret|password|apikey|api_key|service_role|supabase_secret)/i;

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (value.startsWith("Bearer ") || value.startsWith("sb_secret_")) {
      return "[REDACTED]";
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function getMinLogLevel(): LogLevel {
  const configured = process.env.LOG_LEVEL?.toLowerCase() as LogLevel | undefined;
  if (configured && configured in LEVEL_PRIORITY) return configured;
  return process.env.NODE_ENV === "test" ? "error" : "info";
}

export function logStructured(
  level: LogLevel,
  message: string,
  context: LogContext = {}
): void {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[getMinLogLevel()]) {
    return;
  }

  const sanitizedContext = redactValue(context) as Record<string, unknown>;
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: context.service || "taleora-web",
    env: process.env.NODE_ENV || "development",
    message,
    ...sanitizedContext,
  };

  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  debug: (msg: string, ctx?: LogContext) => logStructured("debug", msg, ctx),
  info: (msg: string, ctx?: LogContext) => logStructured("info", msg, ctx),
  warn: (msg: string, ctx?: LogContext) => logStructured("warn", msg, ctx),
  error: (msg: string, ctx?: LogContext) => logStructured("error", msg, ctx),
};
