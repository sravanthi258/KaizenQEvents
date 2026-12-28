// Shared exponential-backoff + full-jitter retry helper for idempotent outbound calls.
// Never wrap non-idempotent POST operations (such as payment order creation) unless an
// idempotency key is supported by the upstream service.

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (err: unknown, attempt: number) => boolean;
}

export function isRetryableHttpStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export function isLikelyTransientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: string; code?: string; status?: number; message?: string };
  if (typeof rec.status === 'number') {
    return isRetryableHttpStatus(rec.status);
  }
  if (rec.name === 'AbortError') return true;
  if (rec.code && ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND'].includes(rec.code)) {
    return true;
  }
  const msg = String(rec.message || '');
  return /HTTP (429|500|502|503|504)\b/.test(msg) || /fetch failed|timeout|abort/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const baseDelayMs = Math.max(10, options.baseDelayMs ?? 200);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? 2000);
  const shouldRetry = options.shouldRetry ?? isLikelyTransientError;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries || !shouldRetry(err, attempt)) {
        throw err;
      }
      const cap = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const jitterMs = Math.floor(Math.random() * cap);
      await sleep(jitterMs);
    }
  }

  throw lastError;
}
