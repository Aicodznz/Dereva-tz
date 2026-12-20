/**
 * Resilient HTTP client for Meta Graph API calls with request timeout
 * (AbortController) and exponential backoff retry on transient failures
 * (network errors, HTTP 429 rate limits, and HTTP 5xx server errors).
 *
 * Non-retryable 4xx responses (such as invalid tokens or 24h messaging window
 * errors like 131047 / 131026) are returned immediately so callers can fall
 * back cleanly without wasting latency.
 */
export interface MetaGraphRetryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  label?: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue.trim());
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(3000, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    return Math.min(3000, Math.max(0, dateMs - Date.now()));
  }
  return null;
}

export async function fetchMetaGraphWithRetry(
  url: string,
  init: RequestInit,
  opts: MetaGraphRetryOptions = {}
): Promise<Response> {
  const timeoutMs = Math.max(1000, opts.timeoutMs ?? 10000);
  const maxRetries = Math.max(0, Math.min(3, opts.maxRetries ?? 2));
  const baseDelayMs = Math.max(100, opts.baseDelayMs ?? 450);
  const label = opts.label || 'Meta Graph';

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(url, {
        ...init,
        signal: controller.signal,
      });
      clearTimeout(timer);

      const shouldRetryStatus = resp.status === 429 || (resp.status >= 500 && resp.status < 600);
      if (shouldRetryStatus && attempt < maxRetries) {
        const retryAfterMs = parseRetryAfterMs(resp.headers?.get?.('retry-after') ?? null);
        const delayMs = retryAfterMs ?? Math.min(3000, baseDelayMs * Math.pow(2, attempt));
        console.warn(`[${label}] HTTP ${resp.status}, retrying in ${delayMs}ms (attempt ${attempt + 1}/${maxRetries})...`);
        await sleep(delayMs);
        continue;
      }

      return resp;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        const delayMs = Math.min(3000, baseDelayMs * Math.pow(2, attempt));
        console.warn(`[${label}] Transient request error, retrying in ${delayMs}ms (attempt ${attempt + 1}/${maxRetries})...`);
        await sleep(delayMs);
        continue;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(`[${label}] Request failed after ${maxRetries + 1} attempts`);
}
