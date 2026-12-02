import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase';
import {
  ensureFaceModelsLoaded,
  extractFaceBiometrics,
  matchFaceDescriptor,
  normalizeTzPhone,
  AntiSpoofAnalysis,
  FaceMatchResult,
  FaceQualityMetrics,
  FaceTemplateEntry
} from './faceBiometrics';
import {
  extractPalmBiometrics,
  matchPalmDescriptor,
  PALM_DESCRIPTOR_LENGTH,
  PalmMatchResult,
  PalmQualityMetrics,
  PalmTemplateEntry
} from './palmBiometrics';

export interface BiometricEnrollmentMeta {
  qualityScore: number;
  livenessVerified: boolean;
  capturedStages: string[];
  modelVersion: string;
}

export interface RegisteredFaceCustomer {
  id: string;
  uid?: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  faceEmbeddingId: string;
  faceDescriptor?: number[];
  faceTemplates?: FaceTemplateEntry[];
  hasFaceEnrolled?: boolean;
  hasPalmEnrolled?: boolean;
  palmEmbeddingId?: string;
  palmDescriptor?: number[];
  palmTemplates?: PalmTemplateEntry[];
  palmPhotoUrl?: string;
  palmHandedness?: 'Left' | 'Right' | 'Any';
  palmRegisteredAt?: string;
  biometricProfile?: BiometricEnrollmentMeta;
  photoUrl: string;
  isRegistered: boolean;
  hasAccountButNoFace?: boolean;
  hasPinSet?: boolean;
  nidaNumber?: string;
  dailyLimit?: number;
  enrolledAt?: string;
  source?: 'firestore' | 'local' | 'demo';
}

export interface SaveFaceCustomerInput {
  uid?: string;
  name: string;
  phone: string;
  embeddingId: string;
  photoUrl: string;
  faceDescriptor: number[];
  faceTemplates?: FaceTemplateEntry[];
  biometricProfile?: BiometricEnrollmentMeta;
  dailyLimit?: number;
  nidaNumber?: string;
  pin?: string;
  setAsCurrentDeviceProfile?: boolean;
}

export interface SavePalmCustomerInput {
  uid?: string;
  name: string;
  phone: string;
  palmEmbeddingId: string;
  palmPhotoUrl?: string;
  palmDescriptor: number[];
  palmTemplates?: PalmTemplateEntry[];
  palmHandedness?: 'Left' | 'Right' | 'Any';
  biometricProfile?: BiometricEnrollmentMeta;
  dailyLimit?: number;
  nidaNumber?: string;
  pin?: string;
  setAsCurrentDeviceProfile?: boolean;
}

const LOCAL_FACES_KEY = 'papopay_registered_faces';
const LOCAL_REGISTRY_KEY = 'papopay_customers_registry';
const LOCAL_PRIMARY_FACE_KEY = 'papopay_registered_face';
const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

let cachedCustomersPool: RegisteredFaceCustomer[] = [];
let lastLocalSyncSignature = '';
const inTabListeners = new Set<(customers: RegisteredFaceCustomer[]) => void>();

function notifyInTabListeners(list: RegisteredFaceCustomer[]) {
  inTabListeners.forEach((cb) => {
    try {
      cb(list);
    } catch {}
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))
  ]);
}

export function getCachedRegisteredCustomers(): RegisteredFaceCustomer[] {
  return cachedCustomersPool.length > 0 ? cachedCustomersPool : readLocalRegisteredCustomers();
}

function safeParseArray(raw: string | null): any[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function sanitizeTemplates(raw: any): FaceTemplateEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((t) => t && typeof t === 'object' && Array.isArray(t.descriptor) && t.descriptor.length === 128)
    .map((t) => ({
      label: String(t.label || 'frontal'),
      descriptor: t.descriptor.map((v: any) => Number(v) || 0)
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizePalmTemplates(raw: any): PalmTemplateEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((t) => t && typeof t === 'object' && Array.isArray(t.descriptor) && t.descriptor.length === PALM_DESCRIPTOR_LENGTH)
    .map((t) => ({
      label: String(t.label || 'open_palm'),
      descriptor: t.descriptor.map((v: any) => Number(v) || 0),
      ...(t.handedness === 'Left' || t.handedness === 'Right' || t.handedness === 'Any'
        ? { handedness: t.handedness as 'Left' | 'Right' | 'Any' }
        : {})
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

function scrubPrivateCustomerKeys(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  const { walletBalance: _wb, balanceAfter: _ba, pin: _pin, walletPin: _wp, walletPinHash: _wph, walletPinSalt: _wps, adminOnlyWalletBalance: _awb, ...rest } = obj;
  return rest;
}

const failedHydrationRetryAt = new Map<string, number>();

/**
 * Hydrate any enrolled record that has a real portrait (WhatsApp / mobile / data URI)
 * but lacks a 128-D descriptor yet. Extracts both normal & horizontally-mirrored templates
 * and persists them back to Firestore + localStorage so all devices match immediately.
 */
export async function hydrateMissingDescriptors(
  list: RegisteredFaceCustomer[],
  persistToServer = true
): Promise<RegisteredFaceCustomer[]> {
  const now = Date.now();
  const candidatesToHydrate = list.filter((cust) => {
    if (!cust.isRegistered) return false;
    if (Array.isArray(cust.faceDescriptor) && cust.faceDescriptor.length === 128) return false;
    if (!cust.photoUrl || cust.photoUrl === DEFAULT_AVATAR || cust.photoUrl.includes('images.unsplash.com')) {
      return false;
    }
    if (!cust.photoUrl.startsWith('data:image/') && !cust.photoUrl.startsWith('https://')) {
      return false;
    }
    const failKey = cust.normalizedPhone || cust.id;
    const retryAfter = failedHydrationRetryAt.get(failKey) || 0;
    return now >= retryAfter;
  });

  if (candidatesToHydrate.length === 0) return list;

  const modelsReady = await withTimeout(
    ensureFaceModelsLoaded()
      .then(() => true)
      .catch(() => false),
    8000,
    false
  );
  if (!modelsReady) return list;

  const updated = [...list];
  const newlyHydrated: RegisteredFaceCustomer[] = [];

  for (let i = 0; i < updated.length; i++) {
    const cust = updated[i];
    if (!candidatesToHydrate.some((c) => c.id === cust.id && c.normalizedPhone === cust.normalizedPhone)) {
      continue;
    }

    const res = await withTimeout(
      extractFaceBiometrics(cust.photoUrl, {
        mirrored: false,
        requireSingleFace: false,
        allowAngledPose: true,
        enforceQuality: false,
        isReferencePortrait: true
      }),
      3500,
      null as any
    );

    if (res && res.ok) {
      const mirroredRes = await withTimeout(
        extractFaceBiometrics(cust.photoUrl, {
          mirrored: true,
          requireSingleFace: false,
          allowAngledPose: true,
          enforceQuality: false,
          isReferencePortrait: true
        }),
        2500,
        null as any
      );

      const templates: FaceTemplateEntry[] = [
        ...(Array.isArray(cust.faceTemplates) ? cust.faceTemplates : []),
        { label: 'portrait', descriptor: res.descriptor }
      ];
      if (mirroredRes && mirroredRes.ok) {
        templates.push({ label: 'portrait_mirrored', descriptor: mirroredRes.descriptor });
      }

      const enriched: RegisteredFaceCustomer = {
        ...cust,
        faceDescriptor: res.descriptor,
        faceTemplates: templates
      };
      updated[i] = enriched;
      newlyHydrated.push(enriched);
    } else {
      const failKey = cust.normalizedPhone || cust.id;
      failedHydrationRetryAt.set(failKey, Date.now() + 60_000);
    }
  }

  if (newlyHydrated.length > 0) {
    try {
      const existingLocal = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY));
      const mergedMap = new Map<string, any>();
      existingLocal.forEach((item: any) => {
        const key = normalizeTzPhone(item.phone || item.normalizedPhone) || item.uid || item.id;
        if (key) mergedMap.set(key, scrubPrivateCustomerKeys(item));
      });
      newlyHydrated.forEach((h) => {
        const key = h.normalizedPhone || h.id;
        const prev = scrubPrivateCustomerKeys(mergedMap.get(key) || {});
        mergedMap.set(key, {
          ...prev,
          id: h.id,
          uid: h.uid || h.id,
          isEnrolled: true,
          name: h.name,
          phone: h.phone,
          normalizedPhone: h.normalizedPhone,
          embeddingId: h.faceEmbeddingId,
          faceDescriptor: h.faceDescriptor,
          faceTemplates: h.faceTemplates,
          photoUrl: h.photoUrl
        });
      });
      localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(Array.from(mergedMap.values())));
    } catch {}

    cachedCustomersPool = updated;
    notifyInTabListeners(updated);

    if (persistToServer) {
      Promise.allSettled(
        newlyHydrated.map((h) =>
          fetch('/api/wakala/face-enroll', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uid: h.uid || h.id,
              name: h.name,
              phone: h.phone,
              embeddingId: h.faceEmbeddingId,
              faceDescriptor: h.faceDescriptor,
              faceTemplates: h.faceTemplates
            })
          })
        )
      ).catch(() => {});
    }
  }

  return updated;
}

export function readLocalRegisteredCustomers(): RegisteredFaceCustomer[] {
  const map = new Map<string, RegisteredFaceCustomer>();

  const upsert = (raw: any, fallbackSource: 'local' = 'local') => {
    if (!raw || typeof raw !== 'object') return;
    const norm = normalizeTzPhone(raw.normalizedPhone || raw.phone || raw.phoneNumber);
    const key = norm || raw.uid || raw.id;
    if (!key) return;

    const isEnrolled = Boolean(raw.isEnrolled ?? raw.hasFaceEnrolled ?? raw.isRegistered);
    const hasPalm = Boolean(raw.hasPalmEnrolled);
    const hasDesc = Array.isArray(raw.faceDescriptor) && raw.faceDescriptor.length === 128;
    const hasPalmDesc = Array.isArray(raw.palmDescriptor) && raw.palmDescriptor.length === PALM_DESCRIPTOR_LENGTH;
    const templates = sanitizeTemplates(raw.faceTemplates);
    const palmTmpls = sanitizePalmTemplates(raw.palmTemplates);
    const prev = map.get(key);

    const candidate: RegisteredFaceCustomer = {
      id: raw.uid || raw.id || `face_${key}`,
      uid: raw.uid,
      name: raw.name || raw.fullName || raw.displayName || 'Mteja wa PapoPay',
      phone: raw.phone || raw.phoneNumber || norm,
      normalizedPhone: norm,
      faceEmbeddingId: isEnrolled ? (raw.embeddingId || raw.faceEmbeddingId || `EMB-TZ-${key.slice(-4)}`) : 'NOT_ENROLLED',
      faceDescriptor: hasDesc ? raw.faceDescriptor : prev?.faceDescriptor,
      faceTemplates: templates || prev?.faceTemplates,
      hasFaceEnrolled: isEnrolled || prev?.hasFaceEnrolled,
      hasPalmEnrolled: hasPalm || hasPalmDesc || prev?.hasPalmEnrolled,
      palmEmbeddingId: raw.palmEmbeddingId || prev?.palmEmbeddingId,
      palmDescriptor: hasPalmDesc ? raw.palmDescriptor : prev?.palmDescriptor,
      palmTemplates: palmTmpls || prev?.palmTemplates,
      palmPhotoUrl: raw.palmPhotoUrl || prev?.palmPhotoUrl,
      palmHandedness: raw.palmHandedness || prev?.palmHandedness,
      palmRegisteredAt: raw.palmRegisteredAt || prev?.palmRegisteredAt,
      biometricProfile: raw.biometricProfile || prev?.biometricProfile,
      photoUrl: raw.photoUrl || raw.facePhotoUrl || raw.palmPhotoUrl || prev?.photoUrl || DEFAULT_AVATAR,
      isRegistered: isEnrolled || Boolean(prev?.isRegistered),
      hasAccountButNoFace: !(isEnrolled || prev?.isRegistered),
      hasPinSet: Boolean(raw.hasPinSet || prev?.hasPinSet),
      nidaNumber: raw.nidaNumber || prev?.nidaNumber,
      dailyLimit: raw.dailyLimit || raw.faceDailyLimit || prev?.dailyLimit || 500000,
      enrolledAt: raw.enrolledAt || raw.faceRegisteredAt || raw.palmRegisteredAt || prev?.enrolledAt,
      source: fallbackSource
    };

    if (
      !prev ||
      (candidate.faceDescriptor && !prev.faceDescriptor) ||
      (candidate.palmDescriptor && !prev.palmDescriptor) ||
      (candidate.hasPalmEnrolled && !prev.hasPalmEnrolled) ||
      (candidate.isRegistered && !prev.isRegistered)
    ) {
      map.set(key, candidate);
    }
  };

  try {
    safeParseArray(localStorage.getItem(LOCAL_FACES_KEY)).forEach((r) => upsert(r));
    safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY)).forEach((r) => upsert(r));
    const primary = localStorage.getItem(LOCAL_PRIMARY_FACE_KEY);
    if (primary) {
      upsert(JSON.parse(primary));
    }
  } catch {}

  return Array.from(map.values());
}

async function fetchServerFaceCustomers(): Promise<RegisteredFaceCustomer[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('/api/wakala/face-customers', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return [];
    const data = await res.json();
    if (!data?.ok || !Array.isArray(data.customers)) return [];
    return data.customers.map((c: any) => ({
      ...scrubPrivateCustomerKeys(c),
      source: 'firestore' as const
    }));
  } catch {
    return [];
  }
}

async function backfillUnsyncedLocalCustomers(
  localCustomers: RegisteredFaceCustomer[],
  remoteCustomers: RegisteredFaceCustomer[]
): Promise<RegisteredFaceCustomer[] | null> {
  const realLocal = localCustomers.filter(
    (c) => (c.isRegistered || c.hasPalmEnrolled) && c.id && !c.id.startsWith('cust_') && (c.normalizedPhone || c.uid)
  );
  if (realLocal.length === 0) return null;

  const remoteByPhone = new Map<string, RegisteredFaceCustomer>();
  for (const r of remoteCustomers) {
    if (r.normalizedPhone) remoteByPhone.set(r.normalizedPhone, r);
    if (r.id) remoteByPhone.set(r.id, r);
  }

  const missingOrIncomplete = realLocal.filter((loc) => {
    const match = (loc.normalizedPhone && remoteByPhone.get(loc.normalizedPhone)) || remoteByPhone.get(loc.id);
    if (!match) return true;
    const faceNeedsSync =
      loc.isRegistered &&
      (!match.isRegistered ||
        (Array.isArray(loc.faceDescriptor) &&
          loc.faceDescriptor.length === 128 &&
          (!match.faceDescriptor || match.faceDescriptor.length !== 128)));
    const palmNeedsSync =
      loc.hasPalmEnrolled &&
      (!match.hasPalmEnrolled ||
        (Array.isArray(loc.palmDescriptor) &&
          loc.palmDescriptor.length === PALM_DESCRIPTOR_LENGTH &&
          (!match.palmDescriptor || match.palmDescriptor.length !== PALM_DESCRIPTOR_LENGTH)));
    return Boolean(faceNeedsSync || palmNeedsSync);
  });

  if (missingOrIncomplete.length === 0) return null;
  const sig = missingOrIncomplete
    .map((m) => `${m.normalizedPhone || m.id}:${Boolean(m.faceDescriptor)}:${Boolean(m.palmDescriptor)}`)
    .join('|');
  if (sig === lastLocalSyncSignature) return null;
  lastLocalSyncSignature = sig;

  try {
    const res = await fetch('/api/wakala/face-sync-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: missingOrIncomplete.map(scrubPrivateCustomerKeys) })
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.ok && Array.isArray(json.customers)) {
      return json.customers.map((c: any) => ({ ...scrubPrivateCustomerKeys(c), source: 'firestore' as const }));
    }
  } catch {}
  return null;
}

/**
 * Load all face-registered & account-holding customers from Server Admin API + Firestore `users` merged with localStorage.
 * NEVER exposes walletBalance or PIN to Wakala / POS / Kiosk callers.
 */
export async function loadRegisteredFaceCustomers(): Promise<RegisteredFaceCustomer[]> {
  const byKey = new Map<string, RegisteredFaceCustomer>();

  const put = (cust: RegisteredFaceCustomer) => {
    const clean = scrubPrivateCustomerKeys(cust) as RegisteredFaceCustomer;
    const key = clean.normalizedPhone || clean.uid || clean.id;
    if (!key) return;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, clean);
      return;
    }
    byKey.set(key, {
      ...prev,
      ...clean,
      name:
        clean.name && clean.name !== 'Mteja wa PapoPay'
          ? clean.name
          : prev.name,
      faceDescriptor:
        Array.isArray(clean.faceDescriptor) && clean.faceDescriptor.length === 128
          ? clean.faceDescriptor
          : prev.faceDescriptor,
      faceTemplates:
        Array.isArray(clean.faceTemplates) && clean.faceTemplates.length > 0
          ? clean.faceTemplates
          : prev.faceTemplates,
      hasFaceEnrolled: Boolean(clean.hasFaceEnrolled || clean.isRegistered || prev.hasFaceEnrolled || prev.isRegistered),
      hasPalmEnrolled: Boolean(clean.hasPalmEnrolled || prev.hasPalmEnrolled),
      palmEmbeddingId: clean.palmEmbeddingId || prev.palmEmbeddingId,
      palmDescriptor:
        Array.isArray(clean.palmDescriptor) && clean.palmDescriptor.length === PALM_DESCRIPTOR_LENGTH
          ? clean.palmDescriptor
          : prev.palmDescriptor,
      palmTemplates:
        Array.isArray(clean.palmTemplates) && clean.palmTemplates.length > 0
          ? clean.palmTemplates
          : prev.palmTemplates,
      palmPhotoUrl: clean.palmPhotoUrl || prev.palmPhotoUrl,
      palmHandedness: clean.palmHandedness || prev.palmHandedness,
      palmRegisteredAt: clean.palmRegisteredAt || prev.palmRegisteredAt,
      biometricProfile: clean.biometricProfile || prev.biometricProfile,
      photoUrl: clean.photoUrl && clean.photoUrl !== DEFAULT_AVATAR ? clean.photoUrl : prev.photoUrl,
      hasPinSet: Boolean(clean.hasPinSet || prev.hasPinSet),
      source: clean.source === 'firestore' || prev.source === 'firestore' ? 'firestore' : clean.source,
      isRegistered: clean.isRegistered || prev.isRegistered,
      hasAccountButNoFace: !(clean.isRegistered || prev.isRegistered)
    });
  };

  const localList = readLocalRegisteredCustomers();
  cachedCustomersPool.forEach(put);
  localList.forEach(put);

  const remoteAcc: RegisteredFaceCustomer[] = [];

  try {
    const serverPromise = fetchServerFaceCustomers();
    const clientFirestorePromise = auth.currentUser
      ? withTimeout(
          Promise.all([
            getDocs(query(collection(db, 'users'), where('hasFaceEnrolled', '==', true), limit(200))).catch(() => null),
            getDocs(query(collection(db, 'users'), where('hasPalmEnrolled', '==', true), limit(200))).catch(() => null),
            getDocs(query(collection(db, 'users'), where('role', '==', 'customer'), limit(120))).catch(() => null)
          ]),
          2200,
          [null, null, null]
        )
      : Promise.resolve([null, null, null] as [any, any, any]);

    const [serverCustomers, [snap, palmSnap, custSnap]] = await Promise.all([serverPromise, clientFirestorePromise]);

    for (const sc of serverCustomers) {
      remoteAcc.push(sc);
      put(sc);
    }

    const mapFirestoreUser = (d: any): RegisteredFaceCustomer => {
      const data = d.data() as any;
      const phone = data.phone || data.phoneNumber || '';
      const norm = normalizeTzPhone(data.normalizedPhone || phone);
      const hasFace = Boolean(data.hasFaceEnrolled);
      const hasPalm = Boolean(data.hasPalmEnrolled);
      return {
        id: d.id,
        uid: d.id,
        name: data.fullName || data.displayName || 'Mteja wa PapoPay',
        phone,
        normalizedPhone: norm,
        faceEmbeddingId: hasFace ? (data.faceEmbeddingId || `EMB-FS-${d.id.slice(0, 6)}`) : 'NOT_ENROLLED',
        faceDescriptor: Array.isArray(data.faceDescriptor) ? data.faceDescriptor : undefined,
        faceTemplates: sanitizeTemplates(data.faceTemplates),
        hasFaceEnrolled: hasFace,
        hasPalmEnrolled: hasPalm,
        palmEmbeddingId: hasPalm ? (data.palmEmbeddingId || `PALM-FS-${d.id.slice(0, 6)}`) : undefined,
        palmDescriptor: Array.isArray(data.palmDescriptor) ? data.palmDescriptor : undefined,
        palmTemplates: sanitizePalmTemplates(data.palmTemplates),
        palmPhotoUrl: data.palmPhotoUrl,
        palmHandedness: data.palmHandedness,
        palmRegisteredAt: data.palmRegisteredAt,
        biometricProfile: data.biometricProfile,
        photoUrl: data.facePhotoUrl || data.palmPhotoUrl || data.photoURL || DEFAULT_AVATAR,
        isRegistered: hasFace,
        hasAccountButNoFace: !hasFace,
        hasPinSet: Boolean(data.walletPinHash || data.walletPin || data.pin),
        nidaNumber: data.nidaNumber,
        dailyLimit: data.faceDailyLimit || 500000,
        enrolledAt: data.faceRegisteredAt || data.palmRegisteredAt,
        source: 'firestore'
      };
    };

    if (snap) {
      snap.forEach((d: any) => {
        const entry = mapFirestoreUser(d);
        remoteAcc.push(entry);
        put(entry);
      });
    }

    if (palmSnap) {
      palmSnap.forEach((d: any) => {
        const entry = mapFirestoreUser(d);
        remoteAcc.push(entry);
        put(entry);
      });
    }

    if (custSnap) {
      custSnap.forEach((d: any) => {
        const data = d.data() as any;
        const phone = data.phone || data.phoneNumber || '';
        if (!phone && !data.fullName && !data.displayName) return;
        const entry = mapFirestoreUser(d);
        remoteAcc.push(entry);
        put(entry);
      });
    }

    if (localList.length > 0) {
      const syncedRemote = await backfillUnsyncedLocalCustomers(localList, remoteAcc);
      if (syncedRemote) {
        syncedRemote.forEach(put);
      }
    }
  } catch (err) {
    console.warn('[FaceRegistry] Cloud sync warning (using local cache):', err);
  }

  const baseList = Array.from(byKey.values());
  const hasMissingDescriptors = baseList.some(
    (c) =>
      c.isRegistered &&
      (!Array.isArray(c.faceDescriptor) || c.faceDescriptor.length !== 128) &&
      c.photoUrl &&
      c.photoUrl.startsWith('data:image/')
  );
  const resultList = hasMissingDescriptors
    ? await withTimeout(hydrateMissingDescriptors(baseList, true), 6500, baseList)
    : baseList;
  cachedCustomersPool = resultList;
  return resultList;
}

/**
 * Subscribe in real time to Firestore + Cloud API enrolled users so Phone & Desktop Wakala terminals stay synced.
 */
export function subscribeEnrolledFaceCustomers(
  onUpdate: (customers: RegisteredFaceCustomer[]) => void
): () => void {
  let active = true;
  let unsubSnapshot: (() => void) | null = null;
  let unsubPalmSnapshot: (() => void) | null = null;

  const refresh = async () => {
    const merged = await loadRegisteredFaceCustomers();
    if (active) onUpdate(merged);
  };

  inTabListeners.add(onUpdate);
  refresh();

  const attachSnapshot = () => {
    if (unsubSnapshot) {
      unsubSnapshot();
      unsubSnapshot = null;
    }
    if (unsubPalmSnapshot) {
      unsubPalmSnapshot();
      unsubPalmSnapshot = null;
    }
    if (!auth.currentUser) return;
    const q = query(collection(db, 'users'), where('hasFaceEnrolled', '==', true), limit(200));
    unsubSnapshot = onSnapshot(
      q,
      () => {
        refresh();
      },
      (err) => {
        console.warn('[FaceRegistry] Live snapshot warning:', err);
      }
    );
    const qPalm = query(collection(db, 'users'), where('hasPalmEnrolled', '==', true), limit(200));
    unsubPalmSnapshot = onSnapshot(
      qPalm,
      () => {
        refresh();
      },
      (err) => {
        console.warn('[FaceRegistry] Live palm snapshot warning:', err);
      }
    );
  };

  const unsubAuth = onAuthStateChanged(auth, () => {
    attachSnapshot();
    refresh();
  });

  const handleFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    refresh();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
  }

  const pollTimer = setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      refresh();
    }
  }, 12000);

  return () => {
    active = false;
    inTabListeners.delete(onUpdate);
    if (unsubSnapshot) unsubSnapshot();
    if (unsubPalmSnapshot) unsubPalmSnapshot();
    unsubAuth();
    clearInterval(pollTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    }
  };
}

/**
 * Save a newly registered (or updated) face customer to BOTH Firestore `users` AND localStorage registry.
 * Never persists walletBalance or plaintext PIN in Wakala localStorage.
 */
export async function saveEnrolledFaceCustomer(
  input: SaveFaceCustomerInput
): Promise<RegisteredFaceCustomer> {
  const normPhone = normalizeTzPhone(input.phone);
  const cleanName = input.name.trim();
  const cleanPhone = input.phone.trim();
  const nowIso = new Date().toISOString();
  const cleanTemplates = sanitizeTemplates(input.faceTemplates);

  let docId = input.uid || '';

  try {
    if (!docId && normPhone) {
      const variations = Array.from(
        new Set([cleanPhone, normPhone, `+255${normPhone.slice(1)}`, `255${normPhone.slice(1)}`])
      );
      const qNorm = query(collection(db, 'users'), where('normalizedPhone', '==', normPhone), limit(1));
      const snapNorm = await getDocs(qNorm);
      if (!snapNorm.empty) {
        docId = snapNorm.docs[0].id;
      } else {
        const qPhone = query(collection(db, 'users'), where('phone', 'in', variations), limit(1));
        const snapPhone = await getDocs(qPhone);
        if (!snapPhone.empty) {
          docId = snapPhone.docs[0].id;
        }
      }
    }
  } catch (err) {
    console.warn('[FaceRegistry] Lookup existing user warning:', err);
  }

  if (!docId) {
    docId = normPhone ? `face_${normPhone}` : `face_${Date.now()}`;
  }

  const record: RegisteredFaceCustomer = {
    id: docId,
    uid: docId,
    name: cleanName,
    phone: cleanPhone,
    normalizedPhone: normPhone,
    faceEmbeddingId: input.embeddingId,
    faceDescriptor: input.faceDescriptor,
    faceTemplates: cleanTemplates,
    biometricProfile: input.biometricProfile,
    photoUrl: input.photoUrl,
    isRegistered: true,
    hasAccountButNoFace: false,
    hasPinSet: Boolean(input.pin),
    nidaNumber: input.nidaNumber,
    dailyLimit: input.dailyLimit || 500000,
    enrolledAt: nowIso,
    source: 'firestore'
  };

  let persistedCustomer: RegisteredFaceCustomer | null = null;
  try {
    const serverRes = await fetch('/api/wakala/face-enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...input,
        uid: docId,
        enrolledAt: nowIso
      })
    });
    if (serverRes.ok) {
      const json = await serverRes.json();
      if (json?.ok && json.customer) {
        persistedCustomer = { ...scrubPrivateCustomerKeys(json.customer), source: 'firestore' };
        docId = persistedCustomer.id || docId;
      }
    }
  } catch (err) {
    console.warn('[FaceRegistry] Server API enroll fallback:', err);
  }

  if (!persistedCustomer && auth.currentUser && auth.currentUser.uid === docId) {
    try {
      const userRef = doc(db, 'users', docId);
      const firestorePayload: any = {
        uid: docId,
        fullName: cleanName,
        displayName: cleanName,
        phone: cleanPhone,
        phoneNumber: cleanPhone,
        normalizedPhone: normPhone,
        hasFaceEnrolled: true,
        facePhotoUrl: input.photoUrl,
        faceEmbeddingId: input.embeddingId,
        faceDescriptor: input.faceDescriptor,
        faceDailyLimit: input.dailyLimit || 500000,
        faceRegisteredAt: nowIso,
        updatedAt: serverTimestamp()
      };
      if (cleanTemplates) firestorePayload.faceTemplates = cleanTemplates;
      if (input.biometricProfile) firestorePayload.biometricProfile = input.biometricProfile;
      if (input.nidaNumber) firestorePayload.nidaNumber = input.nidaNumber;
      await setDoc(userRef, firestorePayload, { merge: true });
    } catch (err) {
      console.warn('[FaceRegistry] Client Firestore mirror warning:', err);
    }
  }

  const finalRecord: RegisteredFaceCustomer = scrubPrivateCustomerKeys(persistedCustomer || record);

  try {
    const localRecord = {
      id: finalRecord.id,
      uid: finalRecord.uid || finalRecord.id,
      isEnrolled: true,
      name: finalRecord.name,
      phone: finalRecord.phone,
      normalizedPhone: finalRecord.normalizedPhone,
      embeddingId: finalRecord.faceEmbeddingId,
      faceDescriptor: finalRecord.faceDescriptor,
      faceTemplates: finalRecord.faceTemplates,
      biometricProfile: finalRecord.biometricProfile,
      photoUrl: finalRecord.photoUrl,
      hasPinSet: Boolean(finalRecord.hasPinSet || input.pin),
      dailyLimit: finalRecord.dailyLimit || 500000,
      nidaNumber: finalRecord.nidaNumber,
      enrolledAt: finalRecord.enrolledAt || nowIso
    };

    const existingList = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY)).map(scrubPrivateCustomerKeys);
    const filteredList = existingList.filter(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== finalRecord.id
    );
    filteredList.unshift(localRecord);
    localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(filteredList));

    const existingReg = safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY)).map(scrubPrivateCustomerKeys);
    const filteredReg = existingReg.filter(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== finalRecord.id
    );
    filteredReg.unshift(localRecord);
    localStorage.setItem(LOCAL_REGISTRY_KEY, JSON.stringify(filteredReg));

    if (input.setAsCurrentDeviceProfile !== false) {
      localStorage.setItem(LOCAL_PRIMARY_FACE_KEY, JSON.stringify(localRecord));
    }
  } catch {}

  cachedCustomersPool = [
    finalRecord,
    ...cachedCustomersPool.filter(
      (c) => (normPhone && c.normalizedPhone !== normPhone) && c.id !== finalRecord.id
    )
  ];
  notifyInTabListeners(cachedCustomersPool);

  return finalRecord;
}

/**
 * Save or attach 96-D Palm Biometrics to a PapoPay customer account across Server, Firestore & Local cache.
 * Never overwrites existing Face ID templates or walletBalance.
 */
export async function saveEnrolledPalmCustomer(
  input: SavePalmCustomerInput
): Promise<RegisteredFaceCustomer> {
  const normPhone = normalizeTzPhone(input.phone);
  const cleanName = input.name.trim();
  const cleanPhone = input.phone.trim();
  const nowIso = new Date().toISOString();
  const cleanPalmTemplates = sanitizePalmTemplates(input.palmTemplates);

  let docId = input.uid || '';
  if (!docId && normPhone) {
    const cachedMatch = getCachedRegisteredCustomers().find(
      (c) => (c.normalizedPhone || normalizeTzPhone(c.phone)) === normPhone
    );
    if (cachedMatch?.id && !cachedMatch.id.startsWith('cust_')) {
      docId = cachedMatch.id;
    }
  }

  try {
    if (!docId && normPhone) {
      const variations = Array.from(
        new Set([cleanPhone, normPhone, `+255${normPhone.slice(1)}`, `255${normPhone.slice(1)}`])
      );
      const qNorm = query(collection(db, 'users'), where('normalizedPhone', '==', normPhone), limit(1));
      const snapNorm = await getDocs(qNorm);
      if (!snapNorm.empty) {
        docId = snapNorm.docs[0].id;
      } else {
        const qPhone = query(collection(db, 'users'), where('phone', 'in', variations), limit(1));
        const snapPhone = await getDocs(qPhone);
        if (!snapPhone.empty) {
          docId = snapPhone.docs[0].id;
        }
      }
    }
  } catch (err) {
    console.warn('[FaceRegistry] Lookup existing user for palm warning:', err);
  }

  if (!docId) {
    docId = normPhone ? `face_${normPhone}` : `palm_${Date.now()}`;
  }

  const existingCached = getCachedRegisteredCustomers().find(
    (c) => c.id === docId || (normPhone && (c.normalizedPhone || normalizeTzPhone(c.phone)) === normPhone)
  );

  const fallbackRecord: RegisteredFaceCustomer = {
    ...(existingCached || {
      id: docId,
      uid: docId,
      name: cleanName,
      phone: cleanPhone,
      normalizedPhone: normPhone,
      faceEmbeddingId: 'NOT_ENROLLED',
      photoUrl: input.palmPhotoUrl || DEFAULT_AVATAR,
      isRegistered: false,
      hasAccountButNoFace: true,
    }),
    id: docId,
    uid: docId,
    name: cleanName || existingCached?.name || 'Mteja wa PapoPay',
    phone: cleanPhone || existingCached?.phone || normPhone,
    normalizedPhone: normPhone || existingCached?.normalizedPhone || '',
    hasPalmEnrolled: true,
    palmEmbeddingId: input.palmEmbeddingId,
    palmDescriptor: input.palmDescriptor,
    palmTemplates: cleanPalmTemplates,
    palmPhotoUrl: input.palmPhotoUrl,
    palmHandedness: input.palmHandedness || 'Any',
    palmRegisteredAt: nowIso,
    biometricProfile: input.biometricProfile || existingCached?.biometricProfile,
    hasPinSet: Boolean(existingCached?.hasPinSet || input.pin),
    nidaNumber: input.nidaNumber || existingCached?.nidaNumber,
    dailyLimit: input.dailyLimit || existingCached?.dailyLimit || 500000,
    enrolledAt: existingCached?.enrolledAt || nowIso,
    source: 'firestore'
  };

  let persistedCustomer: RegisteredFaceCustomer | null = null;
  try {
    const serverRes = await fetch('/api/wakala/palm-enroll', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...input,
        uid: docId,
        enrollMode: 'palm',
        palmRegisteredAt: nowIso,
        enrolledAt: nowIso
      })
    });
    if (serverRes.ok) {
      const json = await serverRes.json();
      if (json?.ok && json.customer) {
        persistedCustomer = { ...scrubPrivateCustomerKeys(json.customer), source: 'firestore' };
        docId = persistedCustomer.id || docId;
      }
    }
  } catch (err) {
    console.warn('[FaceRegistry] Server API palm enroll fallback:', err);
  }

  if (!persistedCustomer && auth.currentUser && auth.currentUser.uid === docId) {
    try {
      const userRef = doc(db, 'users', docId);
      const firestorePayload: any = {
        uid: docId,
        fullName: cleanName,
        displayName: cleanName,
        phone: cleanPhone,
        phoneNumber: cleanPhone,
        normalizedPhone: normPhone,
        hasPalmEnrolled: true,
        palmEmbeddingId: input.palmEmbeddingId,
        palmDescriptor: input.palmDescriptor,
        palmHandedness: input.palmHandedness || 'Any',
        palmRegisteredAt: nowIso,
        updatedAt: serverTimestamp()
      };
      if (input.palmPhotoUrl) firestorePayload.palmPhotoUrl = input.palmPhotoUrl;
      if (cleanPalmTemplates) firestorePayload.palmTemplates = cleanPalmTemplates;
      if (input.dailyLimit) firestorePayload.faceDailyLimit = input.dailyLimit;
      await setDoc(userRef, firestorePayload, { merge: true });
    } catch (err) {
      console.warn('[FaceRegistry] Client Firestore palm mirror warning:', err);
    }
  }

  const finalRecord: RegisteredFaceCustomer = scrubPrivateCustomerKeys(persistedCustomer || fallbackRecord);

  try {
    const existingList = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY)).map(scrubPrivateCustomerKeys);
    const prevLocal = existingList.find(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) === normPhone || f.uid === finalRecord.id
    ) || {};
    const localRecord = {
      ...prevLocal,
      id: finalRecord.id,
      uid: finalRecord.uid || finalRecord.id,
      isEnrolled: Boolean(finalRecord.isRegistered || prevLocal.isEnrolled),
      hasFaceEnrolled: Boolean(finalRecord.hasFaceEnrolled || finalRecord.isRegistered || prevLocal.hasFaceEnrolled),
      hasPalmEnrolled: true,
      name: finalRecord.name,
      phone: finalRecord.phone,
      normalizedPhone: finalRecord.normalizedPhone,
      embeddingId: finalRecord.faceEmbeddingId || prevLocal.embeddingId || 'NOT_ENROLLED',
      faceDescriptor: finalRecord.faceDescriptor || prevLocal.faceDescriptor,
      faceTemplates: finalRecord.faceTemplates || prevLocal.faceTemplates,
      palmEmbeddingId: finalRecord.palmEmbeddingId,
      palmDescriptor: finalRecord.palmDescriptor,
      palmTemplates: finalRecord.palmTemplates,
      palmPhotoUrl: finalRecord.palmPhotoUrl,
      palmHandedness: finalRecord.palmHandedness,
      palmRegisteredAt: finalRecord.palmRegisteredAt || nowIso,
      photoUrl: finalRecord.photoUrl || prevLocal.photoUrl || input.palmPhotoUrl || DEFAULT_AVATAR,
      hasPinSet: Boolean(finalRecord.hasPinSet || input.pin || prevLocal.hasPinSet),
      dailyLimit: finalRecord.dailyLimit || 500000,
      enrolledAt: finalRecord.enrolledAt || nowIso
    };

    const filteredList = existingList.filter(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== finalRecord.id
    );
    filteredList.unshift(localRecord);
    localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(filteredList));

    const existingReg = safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY)).map(scrubPrivateCustomerKeys);
    const filteredReg = existingReg.filter(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== finalRecord.id
    );
    filteredReg.unshift(localRecord);
    localStorage.setItem(LOCAL_REGISTRY_KEY, JSON.stringify(filteredReg));

    if (input.setAsCurrentDeviceProfile !== false) {
      localStorage.setItem(LOCAL_PRIMARY_FACE_KEY, JSON.stringify(localRecord));
    }
  } catch {}

  cachedCustomersPool = [
    finalRecord,
    ...cachedCustomersPool.filter(
      (c) => (normPhone ? c.normalizedPhone !== normPhone : true) && c.id !== finalRecord.id
    )
  ];
  notifyInTabListeners(cachedCustomersPool);

  return finalRecord;
}

/**
 * Perform real 1:N biometric identification from a live video or image snapshot against ALL registered customers.
 */
export async function identifyCustomerFromCamera(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  candidates: RegisteredFaceCustomer[],
  options?: {
    mirrored?: boolean;
    maxDistance?: number;
    enforceQuality?: boolean;
    enforceAntiSpoof?: boolean;
    requireLiveness?: boolean;
    livenessSignals?: { blinkCount?: number; isSmiling?: boolean; smileObserved?: boolean };
  }
): Promise<{
  status: 'matched' | 'unregistered' | 'no_face' | 'low_quality' | 'spoof_suspected';
  customer?: RegisteredFaceCustomer;
  match?: FaceMatchResult<RegisteredFaceCustomer>;
  probePhotoUrl?: string;
  probeDescriptor?: number[];
  quality?: FaceQualityMetrics;
  antiSpoof?: AntiSpoofAnalysis;
  lowLightEnhanced?: boolean;
  cosineSimilarity?: number;
  livenessPassed?: boolean;
  message?: string;
}> {
  const probe = await extractFaceBiometrics(source, {
    mirrored: options?.mirrored ?? true,
    enforceQuality: options?.enforceQuality ?? false
  });
  if (!probe.ok) {
    return {
      status: probe.reason === 'low_quality' ? 'low_quality' : 'no_face',
      quality: probe.quality,
      message: probe.message
    };
  }

  if (
    probe.antiSpoof &&
    !probe.antiSpoof.ok &&
    (options?.enforceAntiSpoof || options?.requireLiveness || probe.antiSpoof.antiSpoofScore < 38)
  ) {
    return {
      status: 'spoof_suspected',
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      quality: probe.quality,
      antiSpoof: probe.antiSpoof,
      lowLightEnhanced: probe.lowLightEnhanced,
      livenessPassed: false,
      message: `Ulinzi wa Anti-Spoof: ${probe.antiSpoof.hint}.`
    };
  }

  const sig = options?.livenessSignals;
  const liveExpressionOk =
    probe.smileScore >= 0.42 ||
    probe.ear < 0.22 ||
    Boolean(sig?.smileObserved) ||
    Boolean(sig?.isSmiling) ||
    Number(sig?.blinkCount || 0) > 0;

  if (options?.requireLiveness && !liveExpressionOk) {
    return {
      status: 'spoof_suspected',
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      quality: probe.quality,
      antiSpoof: probe.antiSpoof,
      lowLightEnhanced: probe.lowLightEnhanced,
      livenessPassed: false,
      message: 'Ulinzi wa Liveness: Tafadhali tabasamu kidogo au pepesa macho mbele ya kamera kuthibitisha uhai.'
    };
  }

  const maxDist = options?.maxDistance ?? 0.57;
  const hydratedCandidates = await hydrateMissingDescriptors(candidates, true);
  let match = matchFaceDescriptor(probe.descriptor, hydratedCandidates, maxDist);

  if ((!match.matched || match.distance > 0.46) && match.reason !== 'no_enrolled_vectors') {
    const flippedProbe = await extractFaceBiometrics(source, {
      mirrored: !(options?.mirrored ?? true),
      enforceQuality: false,
      allowAngledPose: true
    });
    if (flippedProbe.ok) {
      const flippedMatch = matchFaceDescriptor(flippedProbe.descriptor, hydratedCandidates, maxDist);
      if (
        (flippedMatch.matched && !match.matched) ||
        (flippedMatch.matched === match.matched && flippedMatch.distance < match.distance)
      ) {
        match = flippedMatch;
      }
    }
  }

  if (match.matched && match.candidate) {
    return {
      status: 'matched',
      customer: match.candidate,
      match,
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      quality: probe.quality,
      antiSpoof: probe.antiSpoof,
      lowLightEnhanced: probe.lowLightEnhanced,
      cosineSimilarity: match.cosineSimilarity,
      livenessPassed: liveExpressionOk
    };
  }

  return {
    status: 'unregistered',
    match,
    probePhotoUrl: probe.photoUrl,
    probeDescriptor: probe.descriptor,
    quality: probe.quality,
    antiSpoof: probe.antiSpoof,
    lowLightEnhanced: probe.lowLightEnhanced,
    cosineSimilarity: match.cosineSimilarity,
    livenessPassed: liveExpressionOk,
    message:
      match.reason === 'ambiguous_match'
        ? 'Utambuzi haujawa wazi kabisa. Sogea karibu kwenye mwanga mzuri na skani tena.'
        : match.distance <= maxDist + 0.06
        ? 'Sura inakaribia kufanana lakini mwanga au pembe haijatosha. Sogea karibu kwenye mwanga mzuri na skani tena.'
        : 'Sura hii haijasajiliwa kwenye mfumo wa PapoPay.'
  };
}

/**
 * Perform real 1:N Palm biometric identification from live camera or frozen snapshot against registered Palm users.
 */
export async function identifyCustomerByPalm(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  candidates: RegisteredFaceCustomer[],
  options?: {
    mirrored?: boolean;
    maxDistance?: number;
    enforceQuality?: boolean;
    requireLiveness?: boolean;
    livenessSignals?: { pinchCount?: number; livenessObserved?: boolean };
  }
): Promise<{
  status: 'matched' | 'unregistered' | 'no_hand' | 'low_quality' | 'spoof_suspected';
  customer?: RegisteredFaceCustomer;
  match?: PalmMatchResult<RegisteredFaceCustomer>;
  probePhotoUrl?: string;
  probeDescriptor?: number[];
  handedness?: 'Left' | 'Right';
  quality?: PalmQualityMetrics;
  cosineSimilarity?: number;
  livenessPassed?: boolean;
  message?: string;
}> {
  const probe = await extractPalmBiometrics(source, {
    mirrored: options?.mirrored ?? true,
    enforceQuality: options?.enforceQuality ?? false,
    strictOpen: false
  });

  if (!probe.ok) {
    return {
      status: probe.reason === 'low_quality' || probe.reason === 'not_open_palm' ? 'low_quality' : 'no_hand',
      quality: probe.quality,
      message: probe.message
    };
  }

  const sig = options?.livenessSignals;
  const livenessOk =
    probe.opennessScore >= 55 ||
    Boolean(sig?.livenessObserved) ||
    Number(sig?.pinchCount || 0) > 0;

  if (options?.requireLiveness && !sig?.livenessObserved && Number(sig?.pinchCount || 0) === 0) {
    return {
      status: 'spoof_suspected',
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      handedness: probe.handedness,
      quality: probe.quality,
      livenessPassed: false,
      message: 'Ulinzi wa Liveness: Fumbua kiganja kisha kunja vidole kidogo kuthibitisha uhai.'
    };
  }

  const palmCandidates = candidates.filter(
    (c) =>
      c.hasPalmEnrolled ||
      (Array.isArray(c.palmDescriptor) && c.palmDescriptor.length === PALM_DESCRIPTOR_LENGTH) ||
      (Array.isArray(c.palmTemplates) && c.palmTemplates.length > 0)
  );

  const maxDist = options?.maxDistance ?? 0.44;
  let match = matchPalmDescriptor(probe.descriptor, palmCandidates, maxDist, probe.handedness);

  // Also test horizontal flip invariance in case user enrolled with Selfie (front) and pays at Kaunta (back camera)
  if ((!match.matched || match.distance > 0.34) && match.reason !== 'no_enrolled_vectors') {
    const flipped = await extractPalmBiometrics(source, {
      mirrored: !(options?.mirrored ?? true),
      enforceQuality: false,
      strictOpen: false
    });
    if (flipped.ok) {
      const flippedMatch = matchPalmDescriptor(flipped.descriptor, palmCandidates, maxDist, flipped.handedness);
      if (
        (flippedMatch.matched && !match.matched) ||
        (flippedMatch.matched === match.matched && flippedMatch.distance < match.distance)
      ) {
        match = flippedMatch;
      }
    }
  }

  if (match.matched && match.candidate) {
    return {
      status: 'matched',
      customer: match.candidate,
      match,
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      handedness: probe.handedness,
      quality: probe.quality,
      cosineSimilarity: match.cosineSimilarity,
      livenessPassed: livenessOk
    };
  }

  return {
    status: 'unregistered',
    match,
    probePhotoUrl: probe.photoUrl,
    probeDescriptor: probe.descriptor,
    handedness: probe.handedness,
    quality: probe.quality,
    cosineSimilarity: match.cosineSimilarity,
    livenessPassed: livenessOk,
    message:
      match.reason === 'ambiguous_match'
        ? 'Kiganja hakijatofautishwa wazi. Fumbua vidole vyote kwenye mwanga mzuri na skani tena.'
        : match.reason === 'no_enrolled_vectors'
        ? 'Hakuna kiganja kilichosajiliwa bado. Tafadhali sajili kiganja kwanza.'
        : 'Kiganja hiki hakijasajiliwa kwenye PapoPay Palm Pay.'
  };
}

/**
 * Execute an atomic server-authoritative Wakala / POS / Kiosk transaction.
 * Server checks customer balance & PIN atomically, sends private WhatsApp receipt WITH new balance to customer,
 * and NEVER returns customer's walletBalance or balanceAfter to Wakala/POS/Kiosk UI.
 */
export async function recordWakalaFaceTransaction(params: {
  customer: RegisteredFaceCustomer;
  txId: string;
  type: 'deposit' | 'withdraw' | 'airtime' | 'bill' | 'merchant_pos';
  typeLabel: string;
  amount: number;
  commission: number;
  customerPin?: string;
  requirePin?: boolean;
  wakalaId: string;
  wakalaName: string;
  securityMethod: string;
  faceConfidence?: number;
  extraNote?: string;
}): Promise<{ ok: boolean; txId: string }> {
  const {
    customer,
    txId,
    type,
    typeLabel,
    amount,
    commission,
    customerPin,
    requirePin,
    wakalaId,
    wakalaName,
    securityMethod,
    faceConfidence,
    extraNote
  } = params;
  const normPhone = customer.normalizedPhone || normalizeTzPhone(customer.phone);

  // Demo cards stay strictly client-simulated
  if (customer.source === 'demo') {
    if ((type === 'withdraw' || requirePin) && (!customerPin || customerPin !== '1234')) {
      throw new Error('PIN ya muamala (Demo: 1234) si sahihi.');
    }
    return { ok: true, txId };
  }

  const txRes = await fetch('/api/wakala/face-tx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      normalizedPhone: normPhone,
      txId,
      type,
      typeLabel,
      amount,
      commission,
      customerPin,
      requirePin,
      wakalaId,
      wakalaName,
      securityMethod,
      faceConfidence,
      extraNote
    })
  });

  const json = await txRes.json().catch(() => ({}));
  if (!txRes.ok || !json?.ok) {
    throw new Error(
      String(json?.error || 'Imeshindwa kukamilisha muamala. Mteja anaweza kuhakiki salio lake kwenye PapoPay App au WhatsApp.')
    );
  }

  return { ok: true, txId };
}

/**
 * Trigger private WhatsApp delivery of a customer's real PapoWallet balance directly to the customer's WhatsApp
 * without displaying it on the Wakala / POS / Kiosk terminal.
 */
export async function sendCustomerBalanceToWhatsApp(params: {
  customerId?: string;
  customerName?: string;
  customerPhone: string;
  normalizedPhone?: string;
  wakalaName?: string;
}): Promise<{ ok: boolean; sent: boolean; message: string }> {
  const res = await fetch('/api/wakala/send-balance-whatsapp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json?.ok) {
    throw new Error(String(json?.error || 'Imeshindikana kutuma taarifa ya salio kwenye WhatsApp ya mteja.'));
  }
  return {
    ok: true,
    sent: Boolean(json.sent),
    message: String(json.message || 'Salio limetumwa kwa siri kwenye WhatsApp ya mteja.')
  };
}
