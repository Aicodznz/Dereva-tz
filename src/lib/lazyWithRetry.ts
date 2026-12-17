import React from 'react';

const RELOAD_STORAGE_KEY = 'papo_lazy_reload_ts';
const RELOAD_COOLDOWN_MS = 12_000;

export function isChunkOrModuleFetchError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  const name = String((err as any)?.name || '').toLowerCase();
  return (
    name === 'chunkloaderror' ||
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('loading chunk') ||
    msg.includes('loading css chunk') ||
    msg.includes('unable to preload css')
  );
}

/**
 * Resilient React.lazy wrapper that retries transient Vite dev/CDN module fetch failures
 * with short exponential backoff, and triggers a single guarded page reload if chunk hashes rotated.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
  retries = 3
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (!isChunkOrModuleFetchError(err) || attempt === retries) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
      }
    }

    if (typeof window !== 'undefined' && isChunkOrModuleFetchError(lastError)) {
      try {
        const lastReload = Number(window.sessionStorage.getItem(RELOAD_STORAGE_KEY) || '0');
        const now = Date.now();
        if (!lastReload || now - lastReload > RELOAD_COOLDOWN_MS) {
          window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
          window.location.reload();
          // Return a never-resolving promise while the browser navigates to the fresh page
          return await new Promise<{ default: T }>(() => {});
        }
      } catch {
        // Ignore sessionStorage restriction errors and let ErrorBoundary handle it
      }
    }

    throw lastError;
  });
}
