let faceWarmPromise: Promise<boolean> | null = null;
let palmWarmPromise: Promise<boolean> | null = null;
let swPrecacheSent = false;
let idleScheduled = false;

function isConstrainedConnection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
  if (!conn) return false;
  const eff = String(conn.effectiveType || '').toLowerCase();
  return Boolean(conn.saveData || eff === 'slow-2g' || eff === '2g' || eff === '3g');
}

export async function triggerSwModelPrecache(force = false): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (swPrecacheSent && !force) return;
  swPrecacheSent = true;
  try {
    const post = (worker: ServiceWorker | null | undefined) => {
      if (worker) {
        worker.postMessage({ type: 'PRECACHE_AI_MODELS' });
      }
    };
    if (navigator.serviceWorker.controller) {
      post(navigator.serviceWorker.controller);
      return;
    }
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    post(reg?.active || reg?.waiting || reg?.installing);
  } catch {
    swPrecacheSent = false;
  }
}

export function prefetchFaceModels(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (!force && isConstrainedConnection()) {
    return Promise.resolve(false);
  }
  if (!faceWarmPromise) {
    faceWarmPromise = import('./faceBiometrics')
      .then((m) => m.ensureFaceModelsLoaded())
      .then(() => true)
      .catch(() => {
        faceWarmPromise = null;
        return false;
      });
  }
  return faceWarmPromise;
}

export function prefetchPalmModels(force = false): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (!force && isConstrainedConnection()) {
    return Promise.resolve(false);
  }
  if (!palmWarmPromise) {
    palmWarmPromise = import('./palmBiometrics')
      .then((m) => m.ensurePalmModelsLoaded())
      .then(() => true)
      .catch(() => {
        palmWarmPromise = null;
        return false;
      });
  }
  return palmWarmPromise;
}

export async function prefetchAllBiometricModels(options?: {
  includePalm?: boolean;
  force?: boolean;
}): Promise<void> {
  const force = Boolean(options?.force);
  const includePalm = options?.includePalm ?? true;
  void triggerSwModelPrecache(force);
  const tasks: Promise<unknown>[] = [prefetchFaceModels(force)];
  if (includePalm) {
    tasks.push(prefetchPalmModels(force));
  }
  await Promise.allSettled(tasks);
}

export function scheduleIdleBiometricPrefetch(options?: { includePalm?: boolean }): void {
  if (typeof window === 'undefined' || idleScheduled) return;
  idleScheduled = true;

  const run = () => {
    void triggerSwModelPrecache(false);
    if (!isConstrainedConnection()) {
      void prefetchAllBiometricModels({
        includePalm: options?.includePalm ?? false,
        force: false,
      });
    }
  };

  if (typeof (window as any).requestIdleCallback === 'function') {
    (window as any).requestIdleCallback(run, { timeout: 2200 });
  } else {
    setTimeout(run, 1200);
  }
}
