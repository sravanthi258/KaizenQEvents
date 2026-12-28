// Structured JSON logging & aggregate-only in-process monitoring metrics.
// Automatically redacts secrets, tokens, passwords, and PII-sensitive keys.

import { randomBytes } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';

export type LogLevel = 'info' | 'warn' | 'error';

const REDACTED_KEYS = new Set([
  'password',
  'confirmpassword',
  'token',
  'idtoken',
  'authorization',
  'secret',
  'privatekey',
  'signature',
  'cookie',
  'apikey',
  'clientsecret',
  'webhooksecret',
  'cronsecret',
  'email',
  'phone',
]);

function redactObject(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key.toLowerCase().replace(/[_-]/g, ''))) {
      out[key] = '[REDACTED]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = redactObject(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function attachRequestId(req: VercelRequest, res: VercelResponse): string {
  const header = req.headers['x-request-id'];
  const raw = Array.isArray(header) ? header[0] : header;
  const candidate =
    typeof raw === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(raw.trim())
      ? raw.trim()
      : `req_${randomBytes(8).toString('hex')}`;
  res.setHeader('X-Request-Id', candidate);
  return candidate;
}

export function logEvent(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {}
): void {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...redactObject(fields),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export type MetricCounter =
  | 'requests'
  | 'errors'
  | 'rateLimited'
  | 'botBlocked'
  | 'cacheHits'
  | 'cacheMisses'
  | 'queueEnqueued'
  | 'queueCompleted'
  | 'queueFailed'
  | 'queueDropped';

const counters: Record<MetricCounter, number> = {
  requests: 0,
  errors: 0,
  rateLimited: 0,
  botBlocked: 0,
  cacheHits: 0,
  cacheMisses: 0,
  queueEnqueued: 0,
  queueCompleted: 0,
  queueFailed: 0,
  queueDropped: 0,
};

let latencyCount = 0;
let latencySumMs = 0;
let latencyMaxMs = 0;

export function recordMetric(name: MetricCounter, delta = 1): void {
  counters[name] += delta;
}

export function recordLatencyMs(ms: number): void {
  if (!Number.isFinite(ms) || ms < 0) return;
  latencyCount++;
  latencySumMs += ms;
  if (ms > latencyMaxMs) latencyMaxMs = ms;
}

export function getMetricsSnapshot() {
  return {
    counters: { ...counters },
    latency: {
      samples: latencyCount,
      avgMs: latencyCount > 0 ? Number((latencySumMs / latencyCount).toFixed(2)) : 0,
      maxMs: Number(latencyMaxMs.toFixed(2)),
    },
  };
}
