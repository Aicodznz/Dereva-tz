export interface FetchRetryOptions {
  retries?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
  retryUnsafe?: boolean;
  onRetry?: (attempt: number, errorOrStatus: unknown) => void;
}

const RETRYABLE_STATUS_CODES = new Set([408, 425, 429, 500, 502, 503, 504]);

export function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof TypeError) return true;
  const msg = String((err as any)?.message || err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econnreset')
  );
}

export function formatNetworkErrorSw(
  err: unknown,
  fallback = 'Mtandao uko dhaifu au umekatika. Tafadhali jaribu tena.'
): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Huna mtandao wa intaneti kwa sasa. Washa data/Wi-Fi kisha jaribu tena.';
  }
  if (err instanceof DOMException && err.name === 'AbortError') {
    return 'Ombi limechelewa kutokana na mtandao kuwa polepole. Jaribu tena.';
  }
  if (isTransientNetworkError(err)) {
    return 'Mtandao umeyumba katikati ya muamala. Tafadhali jaribu tena.';
  }
  const raw = String((err as any)?.message || '').trim();
  return raw || fallback;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForOnlineBriefly(maxWaitMs = 900): Promise<boolean> {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (online: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('online', onOnline);
      resolve(online);
    };
    const onOnline = () => finish(true);
    window.addEventListener('online', onOnline, { once: true });
    setTimeout(() => finish(navigator.onLine !== false), maxWaitMs);
  });
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  options: FetchRetryOptions = {}
): Promise<Response> {
  const method = String(init?.method || 'GET').toUpperCase();
  const isSafeMethod = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
  const maxRetries = options.retries ?? (isSafeMethod || options.retryUnsafe ? 2 : 0);
  const timeoutMs = options.timeoutMs ?? 14000;
  const baseDelayMs = options.retryDelayMs ?? 550;

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (attempt > 0) {
      const jitter = Math.floor(Math.random() * 180);
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      await waitMs(delay);
      await waitForOnlineBriefly();
    }

    const externalSignal = init?.signal;
    if (externalSignal?.aborted) {
      throw externalSignal.reason ?? new DOMException('Aborted', 'AbortError');
    }

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const response = await fetch(input, {
        ...init,
        signal: controller.signal,
      });

      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }

      if (RETRYABLE_STATUS_CODES.has(response.status) && attempt < maxRetries) {
        options.onRetry?.(attempt + 1, response.status);
        continue;
      }

      return response;
    } catch (err) {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }

      if (externalSignal?.aborted && !timedOut) {
        throw err;
      }

      lastError = timedOut ? new DOMException('Request timed out', 'AbortError') : err;
      if (attempt < maxRetries && (timedOut || isTransientNetworkError(err))) {
        options.onRetry?.(attempt + 1, lastError);
        continue;
      }
      throw lastError;
    }
  }

  throw lastError ?? new Error('Network request failed');
}
