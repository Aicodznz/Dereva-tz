import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase';
import {
  extractFaceBiometrics,
  normalizeTzPhone,
  AntiSpoofAnalysis,
  FaceMatchResult,
  FaceQualityMetrics,
  FaceTemplateEntry
} from './faceBiometrics';
export { normalizeTzPhone };
import {
  extractPalmBiometrics,
  PALM_DESCRIPTOR_LENGTH,
  PALM_MODEL_VERSION,
  PalmMatchResult,
  PalmQualityMetrics,
  PalmTemplateEntry
} from './palmBiometrics';
import { KIZINGITI_KIGANJA, KIZINGITI_USO } from './registrationValidation';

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
  faceTemplateCount?: number;
  palmTemplateCount?: number;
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
  dailySpentToday?: number;
  remainingDailyLimit?: number;
  enrolledAt?: string;
  biometricBlocked?: boolean;
  biometricBlockedAt?: string;
  biometricBlockedReason?: string;
  enrolledByWakalaUid?: string;
  enrolledByWakalaName?: string;
  enrolledAtStationId?: string;
  biometricAssertionToken?: string;
  needsRehydration?: boolean;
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
  enrolledByWakalaUid?: string;
  enrolledByWakalaName?: string;
  enrolledAtStationId?: string;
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
  enrolledByWakalaUid?: string;
  enrolledByWakalaName?: string;
  enrolledAtStationId?: string;
}

const LOCAL_FACES_KEY = 'papopay_registered_faces';
const LOCAL_REGISTRY_KEY = 'papopay_customers_registry';
const LOCAL_PRIMARY_FACE_KEY = 'papopay_registered_face';
const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

let cachedCustomersPool: RegisteredFaceCustomer[] = [];
const inTabListeners = new Set<(customers: RegisteredFaceCustomer[]) => void>();

export const BIOMETRIC_UPDATED_EVENT = 'papopay:biometric-updated';

export function hasProfileFaceEnrolled(profile: any): boolean {
  if (!profile || profile.biometricDeleted === true) return false;
  const embId = String(profile.faceEmbeddingId || '').trim();
  return Boolean(
    profile.hasFaceEnrolled ||
      profile.encryptedFaceBundle ||
      profile.faceRegisteredAt ||
      (embId && embId !== 'NOT_ENROLLED')
  );
}

export function hasProfilePalmEnrolled(profile: any): boolean {
  if (!profile || profile.biometricDeleted === true) return false;
  const embId = String(profile.palmEmbeddingId || '').trim();
  return Boolean(
    profile.hasPalmEnrolled ||
      profile.encryptedPalmBundle ||
      profile.palmRegisteredAt ||
      (embId && embId !== 'NOT_ENROLLED')
  );
}

function notifyBiometricUpdated(detail: { uid?: string; hasFaceEnrolled?: boolean; hasPalmEnrolled?: boolean }) {
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(BIOMETRIC_UPDATED_EVENT, { detail }));
    }
  } catch {}
}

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

export async function getBiometricRequestHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extra,
  };
  try {
    const authReady = (auth as any).authStateReady;
    if (typeof authReady === 'function') {
      await withTimeout(authReady.call(auth), 1800, undefined);
    }
    const token = await auth.currentUser?.getIdToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {}
  return headers;
}

export function getWaTokenFromLocation(): string {
  try {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return String(params.get('wt') || params.get('waToken') || '').trim();
  } catch {
    return '';
  }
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

const INVALID_PLACEHOLDER_NAMES = new Set([
  'kiganja hakijasajiliwa',
  'mteja mpya (hajasajiliwa)',
  'sura haijatambuliwa',
  'sura haijasajiliwa',
  'unregistered',
  'not_enrolled'
]);

export function isInvalidPlaceholderName(raw?: string | null): boolean {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) return true;
  return INVALID_PLACEHOLDER_NAMES.has(clean);
}

/**
 * Strip sensitive financial fields, PIN secrets, AND raw biometric vectors so
 * descriptors/templates are NEVER persisted into localStorage or leaked in UI state.
 */
function scrubPrivateCustomerKeys(obj: any): any {
  if (!obj || typeof obj !== 'object') return obj;
  const {
    walletBalance: _wb,
    balanceAfter: _ba,
    pin: _pin,
    walletPin: _wp,
    walletPinHash: _wph,
    walletPinSalt: _wps,
    adminOnlyWalletBalance: _awb,
    faceDescriptor: _fd,
    faceTemplates: _ft,
    palmDescriptor: _pd,
    palmTemplates: _pt,
    encryptedFaceBundle: _efb,
    encryptedPalmBundle: _epb,
    ...rest
  } = obj;
  return rest;
}

/**
 * Legacy export kept for backwards compatibility; server owns encrypted descriptor hydration.
 */
export async function hydrateMissingDescriptors(
  list: RegisteredFaceCustomer[],
  _persistToServer = false
): Promise<RegisteredFaceCustomer[]> {
  return list;
}

export function readLocalRegisteredCustomers(): RegisteredFaceCustomer[] {
  const map = new Map<string, RegisteredFaceCustomer>();

  const upsert = (raw: any, fallbackSource: 'local' = 'local') => {
    if (!raw || typeof raw !== 'object') return;
    if (raw.biometricDeleted === true) return;
    const norm = normalizeTzPhone(raw.normalizedPhone || raw.phone || raw.phoneNumber);
    const key = norm || raw.uid || raw.id;
    if (!key) return;

    const isEnrolled = Boolean(raw.isEnrolled ?? raw.hasFaceEnrolled ?? raw.isRegistered);
    const hasPalm = Boolean(raw.hasPalmEnrolled);
    const prev = map.get(key);

    const candidate: RegisteredFaceCustomer = {
      id: raw.uid || raw.id || `face_${key}`,
      uid: raw.uid,
      name: raw.name || raw.fullName || raw.displayName || 'Mteja wa PapoPay',
      phone: raw.phone || raw.phoneNumber || norm,
      normalizedPhone: norm,
      faceEmbeddingId: isEnrolled ? (raw.embeddingId || raw.faceEmbeddingId || `EMB-TZ-${key.slice(-4)}`) : 'NOT_ENROLLED',
      faceTemplateCount: Number(raw.faceTemplateCount || prev?.faceTemplateCount || (isEnrolled ? 1 : 0)),
      palmTemplateCount: Number(raw.palmTemplateCount || prev?.palmTemplateCount || (hasPalm ? 1 : 0)),
      hasFaceEnrolled: isEnrolled || prev?.hasFaceEnrolled,
      hasPalmEnrolled: hasPalm || prev?.hasPalmEnrolled,
      palmEmbeddingId: raw.palmEmbeddingId || prev?.palmEmbeddingId,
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
      biometricBlocked: Boolean(raw.biometricBlocked ?? prev?.biometricBlocked),
      biometricBlockedAt: raw.biometricBlockedAt || prev?.biometricBlockedAt,
      biometricBlockedReason: raw.biometricBlockedReason || prev?.biometricBlockedReason,
      enrolledByWakalaUid: raw.enrolledByWakalaUid || prev?.enrolledByWakalaUid,
      enrolledByWakalaName: raw.enrolledByWakalaName || prev?.enrolledByWakalaName,
      enrolledAtStationId: raw.enrolledAtStationId || prev?.enrolledAtStationId,
      source: fallbackSource
    };

    if (!prev || (candidate.hasPalmEnrolled && !prev.hasPalmEnrolled) || (candidate.isRegistered && !prev.isRegistered)) {
      map.set(key, candidate);
    }
  };

  try {
    safeParseArray(localStorage.getItem(LOCAL_FACES_KEY)).forEach((r) => upsert(scrubPrivateCustomerKeys(r)));
    safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY)).forEach((r) => upsert(scrubPrivateCustomerKeys(r)));
    const primary = localStorage.getItem(LOCAL_PRIMARY_FACE_KEY);
    if (primary) {
      upsert(scrubPrivateCustomerKeys(JSON.parse(primary)));
    }
  } catch {}

  return Array.from(map.values());
}

/**
 * Fetch the authenticated user's own biometric enrollment summary from server.
 */
export async function getMyBiometricStatus(): Promise<{
  ok: boolean;
  hasFaceEnrolled: boolean;
  hasPalmEnrolled: boolean;
  faceEmbeddingId?: string;
  palmEmbeddingId?: string;
  palmHandedness?: 'Left' | 'Right' | 'Any';
  dailyLimit: number;
  hasPinSet: boolean;
  faceRegisteredAt?: string;
  palmRegisteredAt?: string;
}> {
  try {
    const headers = await getBiometricRequestHeaders();
    if (!headers.Authorization) {
      return { ok: false, hasFaceEnrolled: false, hasPalmEnrolled: false, dailyLimit: 500000, hasPinSet: false };
    }
    const res = await fetch('/api/biometrics/me', {
      method: 'GET',
      headers,
      cache: 'no-store'
    });
    if (!res.ok) {
      return { ok: false, hasFaceEnrolled: false, hasPalmEnrolled: false, dailyLimit: 500000, hasPinSet: false };
    }
    const json = await res.json();
    return json;
  } catch {
    return { ok: false, hasFaceEnrolled: false, hasPalmEnrolled: false, dailyLimit: 500000, hasPinSet: false };
  }
}

async function fetchServerFaceCustomers(): Promise<{
  ok: boolean;
  customers: RegisteredFaceCustomer[];
}> {
  try {
    const headers = await getBiometricRequestHeaders();
    if (!headers.Authorization) return { ok: false, customers: [] };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch('/api/wakala/face-customers', {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return { ok: false, customers: [] };
    const data = await res.json();
    if (!data?.ok || !Array.isArray(data.customers)) return { ok: false, customers: [] };
    return {
      ok: true,
      customers: data.customers.map((c: any) => ({
        ...scrubPrivateCustomerKeys(c),
        source: 'firestore' as const
      }))
    };
  } catch {
    return { ok: false, customers: [] };
  }
}

/**
 * Load sanitized customer summaries for Wakala / POS / Kiosk UIs from the authenticated server API.
 * Strictly NEVER fetches or exposes biometric descriptors, walletBalance, or PIN secrets.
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
    const serverTrustsPalm = clean.source === 'firestore' && !clean.hasPalmEnrolled;
    byKey.set(key, {
      ...prev,
      ...clean,
      name:
        clean.name && clean.name !== 'Mteja wa PapoPay' && !isInvalidPlaceholderName(clean.name)
          ? clean.name
          : !isInvalidPlaceholderName(prev.name)
          ? prev.name
          : clean.name,
      hasFaceEnrolled: Boolean(clean.hasFaceEnrolled || clean.isRegistered || prev.hasFaceEnrolled || prev.isRegistered),
      faceTemplateCount: Math.max(Number(clean.faceTemplateCount || 0), Number(prev.faceTemplateCount || 0)),
      hasPalmEnrolled: serverTrustsPalm ? false : Boolean(clean.hasPalmEnrolled || prev.hasPalmEnrolled),
      palmTemplateCount: serverTrustsPalm
        ? 0
        : Math.max(Number(clean.palmTemplateCount || 0), Number(prev.palmTemplateCount || 0)),
      palmEmbeddingId: serverTrustsPalm ? undefined : clean.palmEmbeddingId || prev.palmEmbeddingId,
      palmPhotoUrl: serverTrustsPalm ? undefined : clean.palmPhotoUrl || prev.palmPhotoUrl,
      palmHandedness: serverTrustsPalm ? undefined : clean.palmHandedness || prev.palmHandedness,
      palmRegisteredAt: serverTrustsPalm ? undefined : clean.palmRegisteredAt || prev.palmRegisteredAt,
      biometricProfile: clean.biometricProfile || prev.biometricProfile,
      photoUrl: clean.photoUrl && clean.photoUrl !== DEFAULT_AVATAR ? clean.photoUrl : prev.photoUrl,
      hasPinSet: Boolean(clean.hasPinSet || prev.hasPinSet),
      biometricBlocked: clean.source === 'firestore' ? Boolean(clean.biometricBlocked) : Boolean(clean.biometricBlocked ?? prev.biometricBlocked),
      biometricBlockedAt: clean.biometricBlockedAt || prev.biometricBlockedAt,
      biometricBlockedReason: clean.biometricBlockedReason || prev.biometricBlockedReason,
      enrolledByWakalaUid: clean.enrolledByWakalaUid || prev.enrolledByWakalaUid,
      enrolledByWakalaName: clean.enrolledByWakalaName || prev.enrolledByWakalaName,
      enrolledAtStationId: clean.enrolledAtStationId || prev.enrolledAtStationId,
      source: clean.source === 'firestore' || prev.source === 'firestore' ? 'firestore' : clean.source,
      isRegistered: clean.isRegistered || prev.isRegistered,
      hasAccountButNoFace: !(clean.isRegistered || prev.isRegistered),
      needsRehydration: clean.source === 'firestore' ? Boolean(clean.needsRehydration) : Boolean(clean.needsRehydration ?? prev.needsRehydration),
    });
  };

  let serverRes: { ok: boolean; customers: RegisteredFaceCustomer[] } = { ok: false, customers: [] };
  try {
    serverRes = await fetchServerFaceCustomers();
  } catch (err) {
    console.warn('[FaceRegistry] Cloud sync warning:', err);
  }

  if (serverRes.ok) {
    for (const sc of serverRes.customers) {
      put(sc);
    }
    const serverList = Array.from(byKey.values());
    try {
      const sanitizedCache = serverList.map((c) => scrubPrivateCustomerKeys(c));
      localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(sanitizedCache));
      localStorage.setItem(LOCAL_REGISTRY_KEY, JSON.stringify(sanitizedCache));
      const primaryRaw = localStorage.getItem(LOCAL_PRIMARY_FACE_KEY);
      if (primaryRaw) {
        const primaryObj = JSON.parse(primaryRaw);
        const primaryNorm = normalizeTzPhone(primaryObj?.normalizedPhone || primaryObj?.phone || '');
        const matchingServer = serverList.find(
          (c) => (primaryNorm && c.normalizedPhone === primaryNorm) || (primaryObj?.uid && c.uid === primaryObj.uid)
        );
        if (!matchingServer || (!matchingServer.isRegistered && !matchingServer.hasFaceEnrolled && !matchingServer.hasPalmEnrolled)) {
          localStorage.removeItem(LOCAL_PRIMARY_FACE_KEY);
        } else {
          localStorage.setItem(LOCAL_PRIMARY_FACE_KEY, JSON.stringify(scrubPrivateCustomerKeys(matchingServer)));
        }
      }
    } catch {}
    cachedCustomersPool = serverList;
    void autoRehydrateUndecryptableCustomers(serverList);
    return serverList;
  }

  readLocalRegisteredCustomers().forEach(put);
  cachedCustomersPool.forEach(put);

  const resultList = Array.from(byKey.values());
  cachedCustomersPool = resultList;
  return resultList;
}

const rehydrationAttemptedIds = new Set<string>();

async function autoRehydrateUndecryptableCustomers(list: RegisteredFaceCustomer[]): Promise<void> {
  const candidates = list.filter(
    (c) =>
      c.needsRehydration &&
      c.photoUrl &&
      c.photoUrl !== DEFAULT_AVATAR &&
      c.photoUrl !== c.palmPhotoUrl &&
      !c.biometricBlocked &&
      !rehydrationAttemptedIds.has(c.id)
  );
  if (candidates.length === 0) return;

  let headers: Record<string, string> | null = null;
  try {
    headers = await getBiometricRequestHeaders();
    if (!headers.Authorization) return;
  } catch {
    return;
  }

  let updatedAny = false;
  for (const c of candidates) {
    rehydrationAttemptedIds.add(c.id);
    try {
      const extracted = await extractFaceBiometrics(c.photoUrl, {
        isReferencePortrait: true,
        mirrored: false,
        enforceQuality: true,
      });
      if (
        !extracted?.ok ||
        !extracted.descriptor ||
        extracted.quality.score < 55 ||
        extracted.quality.sharpness < 18
      ) {
        continue;
      }
      const resp = await fetch('/api/wakala/biometrics-rehydrate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          uid: c.uid || c.id,
          phone: c.phone || c.normalizedPhone,
          faceDescriptor: extracted.descriptor,
        }),
      });
      if (!resp.ok) continue;
      const json = await resp.json().catch(() => null);
      if (json?.ok && json?.customer) {
        updatedAny = true;
        cachedCustomersPool = cachedCustomersPool.map((item) =>
          item.id === c.id || (c.normalizedPhone && item.normalizedPhone === c.normalizedPhone)
            ? { ...item, ...scrubPrivateCustomerKeys(json.customer), needsRehydration: false, source: 'firestore' as const }
            : item
        );
      }
    } catch {
      // Non-fatal: customer can still re-scan manually if photo extraction fails
    }
  }

  if (updatedAny) {
    notifyInTabListeners(cachedCustomersPool);
  }
}

/**
 * Keep Wakala / POS terminals synced with authenticated server customer summaries.
 */
export function subscribeEnrolledFaceCustomers(
  onUpdate: (customers: RegisteredFaceCustomer[]) => void
): () => void {
  let active = true;

  const refresh = async () => {
    const merged = await loadRegisteredFaceCustomers();
    if (active) onUpdate(merged);
  };

  inTabListeners.add(onUpdate);
  refresh();

  const unsubAuth = onAuthStateChanged(auth, () => {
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
  }, 15000);

  return () => {
    active = false;
    inTabListeners.delete(onUpdate);
    unsubAuth();
    clearInterval(pollTimer);
    if (typeof window !== 'undefined') {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    }
  };
}

/**
 * Save sanitized non-vector enrollment metadata to localStorage cache (zero descriptors/PINs).
 */
function persistSanitizedLocalMeta(finalRecord: RegisteredFaceCustomer, setAsPrimary = false) {
  try {
    const normPhone = finalRecord.normalizedPhone || normalizeTzPhone(finalRecord.phone);
    const localMeta = scrubPrivateCustomerKeys({
      id: finalRecord.id,
      uid: finalRecord.uid || finalRecord.id,
      isEnrolled: Boolean(finalRecord.isRegistered || finalRecord.hasFaceEnrolled),
      hasFaceEnrolled: Boolean(finalRecord.isRegistered || finalRecord.hasFaceEnrolled),
      hasPalmEnrolled: Boolean(finalRecord.hasPalmEnrolled),
      name: finalRecord.name,
      phone: finalRecord.phone,
      normalizedPhone: normPhone,
      embeddingId: finalRecord.faceEmbeddingId,
      faceEmbeddingId: finalRecord.faceEmbeddingId,
      faceTemplateCount: finalRecord.faceTemplateCount,
      palmEmbeddingId: finalRecord.palmEmbeddingId,
      palmTemplateCount: finalRecord.palmTemplateCount,
      palmPhotoUrl: finalRecord.palmPhotoUrl,
      palmHandedness: finalRecord.palmHandedness,
      palmRegisteredAt: finalRecord.palmRegisteredAt,
      biometricProfile: finalRecord.biometricProfile,
      photoUrl: finalRecord.photoUrl,
      hasPinSet: Boolean(finalRecord.hasPinSet),
      dailyLimit: finalRecord.dailyLimit || 500000,
      nidaNumber: finalRecord.nidaNumber,
      enrolledAt: finalRecord.enrolledAt || new Date().toISOString(),
      biometricBlocked: Boolean(finalRecord.biometricBlocked),
      biometricBlockedAt: finalRecord.biometricBlockedAt,
      biometricBlockedReason: finalRecord.biometricBlockedReason,
      enrolledByWakalaUid: finalRecord.enrolledByWakalaUid,
      enrolledByWakalaName: finalRecord.enrolledByWakalaName,
      enrolledAtStationId: finalRecord.enrolledAtStationId
    });

    const matchExisting = (f: any) =>
      normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== finalRecord.id;

    const existingList = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY)).map(scrubPrivateCustomerKeys);
    const prevLocal = existingList.find((f: any) => !matchExisting(f)) || {};
    const mergedMeta = { ...prevLocal, ...localMeta };

    const filteredList = existingList.filter(matchExisting);
    filteredList.unshift(mergedMeta);
    localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(filteredList));

    const existingReg = safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY)).map(scrubPrivateCustomerKeys);
    const filteredReg = existingReg.filter(matchExisting);
    filteredReg.unshift(mergedMeta);
    localStorage.setItem(LOCAL_REGISTRY_KEY, JSON.stringify(filteredReg));

    if (setAsPrimary) {
      localStorage.setItem(LOCAL_PRIMARY_FACE_KEY, JSON.stringify(mergedMeta));
    }
  } catch {}
}

function clampBiometricPhotoDataUrl(raw?: string, maxLength = 220_000): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!trimmed.startsWith('data:')) return trimmed;
  return trimmed.length <= maxLength ? trimmed : undefined;
}

async function parseBiometricServerResponse(res: Response, fallbackMsg: string): Promise<any> {
  const rawText = await res.text().catch(() => '');
  let json: any = null;
  if (rawText) {
    try {
      json = JSON.parse(rawText);
    } catch {
      json = null;
    }
  }
  if (!res.ok || !json?.ok || !json?.customer) {
    const serverMsg = json?.error || json?.message;
    if (serverMsg) {
      throw new Error(String(serverMsg));
    }
    throw new Error(`${fallbackMsg} (HTTP ${res.status})`);
  }
  return json;
}

/**
 * Enroll or update customer Face biometrics securely via the authenticated server endpoint.
 * Server hashes any PIN with scrypt and encrypts 128-D descriptors with AES-256-GCM.
 */
export async function saveEnrolledFaceCustomer(
  input: SaveFaceCustomerInput
): Promise<RegisteredFaceCustomer> {
  const normPhone = normalizeTzPhone(input.phone);
  const cleanName = input.name.trim();
  const cleanPhone = input.phone.trim();
  const nowIso = new Date().toISOString();

  const docId = input.uid || (normPhone ? `face_${normPhone}` : `face_${Date.now()}`);
  const headers = await getBiometricRequestHeaders();
  const waToken = getWaTokenFromLocation();
  if (!headers.Authorization && !waToken) {
    throw new Error('Tafadhali ingia kwenye akaunti yako ya PapoPay kwanza ili kuhifadhi usajili wa uso.');
  }

  const serverRes = await fetch('/api/wakala/face-enroll', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      uid: docId,
      name: cleanName,
      phone: cleanPhone,
      normalizedPhone: normPhone,
      embeddingId: input.embeddingId,
      photoUrl: clampBiometricPhotoDataUrl(input.photoUrl) || DEFAULT_AVATAR,
      faceDescriptor: input.faceDescriptor,
      faceTemplates: input.faceTemplates,
      biometricProfile: input.biometricProfile,
      dailyLimit: input.dailyLimit || 500000,
      nidaNumber: input.nidaNumber,
      pin: input.pin,
      enrolledAt: nowIso,
      enrolledByWakalaUid: input.enrolledByWakalaUid,
      enrolledByWakalaName: input.enrolledByWakalaName,
      enrolledAtStationId: input.enrolledAtStationId,
      ...(waToken ? { waToken } : {})
    })
  });

  const json = await parseBiometricServerResponse(
    serverRes,
    'Imeshindwa kuhifadhi usajili wa uso kwenye seva.'
  );

  const finalRecord: RegisteredFaceCustomer = {
    ...scrubPrivateCustomerKeys(json.customer),
    biometricAssertionToken: json.biometricAssertionToken,
    source: 'firestore'
  };

  persistSanitizedLocalMeta(finalRecord, input.setAsCurrentDeviceProfile !== false);

  cachedCustomersPool = [
    finalRecord,
    ...cachedCustomersPool.filter(
      (c) => (normPhone ? c.normalizedPhone !== normPhone : true) && c.id !== finalRecord.id
    )
  ];
  notifyInTabListeners(cachedCustomersPool);
  notifyBiometricUpdated({
    uid: finalRecord.uid || finalRecord.id,
    hasFaceEnrolled: Boolean(finalRecord.hasFaceEnrolled ?? finalRecord.isRegistered ?? true),
    hasPalmEnrolled: Boolean(finalRecord.hasPalmEnrolled),
  });

  return finalRecord;
}

/**
 * Enroll or attach 96-D Palm Biometrics securely via the authenticated server endpoint.
 * Server encrypts palm descriptors with AES-256-GCM and hashes any PIN with scrypt.
 */
export async function saveEnrolledPalmCustomer(
  input: SavePalmCustomerInput
): Promise<RegisteredFaceCustomer> {
  const normPhone = normalizeTzPhone(input.phone);
  const rawCleanName = input.name.trim();
  if (isInvalidPlaceholderName(rawCleanName)) {
    throw new Error('Tafadhali weka jina halisi la mteja (sio ujumbe wa mfumo).');
  }
  const cleanName = rawCleanName;
  const cleanPhone = input.phone.trim();
  const nowIso = new Date().toISOString();

  let docId = input.uid || '';
  if (!docId && normPhone) {
    const cachedMatch = getCachedRegisteredCustomers().find(
      (c) => (c.normalizedPhone || normalizeTzPhone(c.phone)) === normPhone
    );
    if (cachedMatch?.id && !cachedMatch.id.startsWith('cust_')) {
      docId = cachedMatch.id;
    }
  }
  if (!docId) {
    docId = normPhone ? `face_${normPhone}` : `palm_${Date.now()}`;
  }

  const headers = await getBiometricRequestHeaders();
  const waToken = getWaTokenFromLocation();
  if (!headers.Authorization && !waToken) {
    throw new Error('Tafadhali ingia kwenye akaunti yako ya PapoPay kwanza ili kuhifadhi usajili wa kiganja.');
  }

  const serverRes = await fetch('/api/wakala/palm-enroll', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      uid: docId,
      name: cleanName,
      phone: cleanPhone,
      normalizedPhone: normPhone,
      enrollMode: 'palm',
      palmEmbeddingId: input.palmEmbeddingId,
      palmPhotoUrl: clampBiometricPhotoDataUrl(input.palmPhotoUrl),
      palmDescriptor: input.palmDescriptor,
      palmTemplates: input.palmTemplates,
      palmHandedness: input.palmHandedness || 'Any',
      biometricProfile: input.biometricProfile || {
        qualityScore: 88,
        livenessVerified: true,
        capturedStages: input.palmTemplates?.map((t) => t.label) || ['open_center'],
        modelVersion: PALM_MODEL_VERSION
      },
      dailyLimit: input.dailyLimit || 500000,
      nidaNumber: input.nidaNumber,
      pin: input.pin,
      palmRegisteredAt: nowIso,
      enrolledAt: nowIso,
      enrolledByWakalaUid: input.enrolledByWakalaUid,
      enrolledByWakalaName: input.enrolledByWakalaName,
      enrolledAtStationId: input.enrolledAtStationId,
      ...(waToken ? { waToken } : {})
    })
  });

  const json = await parseBiometricServerResponse(
    serverRes,
    'Imeshindwa kuhifadhi usajili wa kiganja kwenye seva.'
  );

  const finalRecord: RegisteredFaceCustomer = {
    ...scrubPrivateCustomerKeys(json.customer),
    biometricAssertionToken: json.biometricAssertionToken,
    source: 'firestore'
  };

  persistSanitizedLocalMeta(finalRecord, input.setAsCurrentDeviceProfile !== false);

  cachedCustomersPool = [
    finalRecord,
    ...cachedCustomersPool.filter(
      (c) => (normPhone ? c.normalizedPhone !== normPhone : true) && c.id !== finalRecord.id
    )
  ];
  notifyInTabListeners(cachedCustomersPool);
  notifyBiometricUpdated({
    uid: finalRecord.uid || finalRecord.id,
    hasFaceEnrolled: Boolean(finalRecord.hasFaceEnrolled ?? finalRecord.isRegistered),
    hasPalmEnrolled: Boolean(finalRecord.hasPalmEnrolled ?? true),
  });

  return finalRecord;
}

/**
 * Check via server API whether a newly captured face or palm already belongs to another PapoPay account.
 */
export async function checkDuplicateBiometricServer(
  mode: 'face' | 'palm',
  descriptor: number[],
  opts?: {
    handedness?: 'Left' | 'Right' | 'Any';
    ownUid?: string;
    ownPhone?: string;
    maxDistance?: number;
  }
): Promise<{ duplicate: boolean; existingCustomer?: RegisteredFaceCustomer; maskedHint?: string }> {
  try {
    const endpoint = mode === 'face' ? '/api/biometrics/verify-face' : '/api/biometrics/verify-palm';
    const headers = await getBiometricRequestHeaders();
    const normOwn = normalizeTzPhone(opts?.ownPhone || '');
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        descriptor,
        handedness: opts?.handedness,
        purpose: 'duplicate_check',
        ...(opts?.ownUid ? { excludeUid: opts.ownUid } : {}),
        ...(normOwn ? { excludePhone: normOwn } : {}),
        maxDistance: opts?.maxDistance ?? (mode === 'face' ? KIZINGITI_USO : KIZINGITI_KIGANJA),
      })
    });
    if (!res.ok) return { duplicate: false };
    const json = await res.json().catch(() => ({}));
    if (!json?.matched) return { duplicate: false };

    if (!json.customer) {
      return {
        duplicate: true,
        maskedHint: typeof json.maskedHint === 'string' ? json.maskedHint : undefined,
      };
    }

    const matchedCust = scrubPrivateCustomerKeys(json.customer) as RegisteredFaceCustomer;
    const isSameOwner =
      (opts?.ownUid && (matchedCust.id === opts.ownUid || matchedCust.uid === opts.ownUid)) ||
      (normOwn && matchedCust.normalizedPhone === normOwn);

    if (isSameOwner) return { duplicate: false };
    return {
      duplicate: true,
      existingCustomer: matchedCust,
      maskedHint: typeof json.maskedHint === 'string' ? json.maskedHint : undefined,
    };
  } catch {
    return { duplicate: false };
  }
}

/**
 * Perform real 1:N biometric identification:
 * 1) Extracts 128-D face probe + anti-spoof + liveness checks locally on frame.
 * 2) Sends ONLY the probe descriptor to `/api/biometrics/verify-face` on the server.
 * 3) Server compares against AES-256-GCM decrypted templates and returns matched customer + HMAC assertion token.
 */
export async function identifyCustomerFromCamera(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  _candidates: RegisteredFaceCustomer[],
  options?: {
    mirrored?: boolean;
    maxDistance?: number;
    enforceQuality?: boolean;
    enforceAntiSpoof?: boolean;
    requireLiveness?: boolean;
    livenessSignals?: { blinkCount?: number; isSmiling?: boolean; smileObserved?: boolean };
    targetUid?: string;
    targetPhone?: string;
    waToken?: string;
    purpose?: string;
  }
): Promise<{
  status: 'matched' | 'unregistered' | 'no_face' | 'low_quality' | 'spoof_suspected' | 'auth_error';
  customer?: RegisteredFaceCustomer;
  match?: FaceMatchResult<RegisteredFaceCustomer>;
  biometricAssertionToken?: string;
  probePhotoUrl?: string;
  probeDescriptor?: number[];
  quality?: FaceQualityMetrics;
  antiSpoof?: AntiSpoofAnalysis;
  lowLightEnhanced?: boolean;
  cosineSimilarity?: number;
  livenessPassed?: boolean;
  reasonCode?: string;
  message?: string;
}> {
  const probe = await extractFaceBiometrics(source, {
    mirrored: options?.mirrored ?? true,
    enforceQuality: options?.enforceQuality ?? true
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

  const isTargetedOneToOne = Boolean(options?.targetUid || options?.targetPhone);
  const maxDist = isTargetedOneToOne
    ? Math.min(0.48, options?.maxDistance ?? KIZINGITI_USO)
    : Math.min(KIZINGITI_USO, options?.maxDistance ?? KIZINGITI_USO);
  const waToken = options?.waToken || getWaTokenFromLocation();
  const headers = await getBiometricRequestHeaders();

  const callServerVerify = async (descriptor: number[], alternateDescriptor?: number[]) => {
    const res = await fetch('/api/biometrics/verify-face', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        descriptor,
        ...(alternateDescriptor ? { alternateDescriptor } : {}),
        maxDistance: maxDist,
        targetUid: options?.targetUid,
        targetPhone: options?.targetPhone,
        purpose: options?.purpose || 'pos_verify',
        ...(waToken ? { waToken } : {})
      })
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  let { status: httpStatus, json } = await callServerVerify(probe.descriptor);

  // Mirror-safe retry ONLY for explicit 1:1 targeted verification (never for 1:N identification,
  // where double-probing mirrored frames multiplies false-positive collisions across other accounts).
  if (isTargetedOneToOne && httpStatus === 200 && !json?.matched && json?.reasonCode === 'below_threshold') {
    try {
      const flippedProbe = await extractFaceBiometrics(source, {
        mirrored: !(options?.mirrored ?? true),
        enforceQuality: false,
      });
      if (flippedProbe.ok) {
        const retryRes = await callServerVerify(probe.descriptor, flippedProbe.descriptor);
        if (retryRes.status === 200 && (retryRes.json?.matched || Number(retryRes.json?.distance ?? 999) < Number(json?.distance ?? 999))) {
          httpStatus = retryRes.status;
          json = retryRes.json;
        }
      }
    } catch {}
  }

  if (httpStatus === 401 || httpStatus === 403 || httpStatus === 429) {
    return {
      status: 'auth_error',
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      quality: probe.quality,
      antiSpoof: probe.antiSpoof,
      lowLightEnhanced: probe.lowLightEnhanced,
      livenessPassed: liveExpressionOk,
      reasonCode:
        httpStatus === 429
          ? 'rate_limited'
          : json?.reasonCode === 'biometric_blocked'
          ? 'biometric_blocked'
          : 'unauthorized',
      message: String(json?.error || json?.reason || 'Tafadhali ingia kwenye akaunti yako kuthibitisha uso.')
    };
  }

  if (json?.matched && json?.customer) {
    const cleanCustomer: RegisteredFaceCustomer = {
      ...scrubPrivateCustomerKeys(json.customer),
      biometricAssertionToken: json.biometricAssertionToken,
      source: 'firestore'
    };
    const match: FaceMatchResult<RegisteredFaceCustomer> = {
      matched: true,
      candidate: cleanCustomer,
      distance: Number(json.distance ?? 0.3),
      cosineSimilarity: Number(json.cosineSimilarity ?? 0.92),
      confidencePct: Number(json.confidencePct ?? 95),
      secondBestDistance: typeof json.secondBestDistance === 'number' ? json.secondBestDistance : undefined,
      reason: 'matched'
    };

    return {
      status: 'matched',
      customer: cleanCustomer,
      match,
      biometricAssertionToken: json.biometricAssertionToken,
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      quality: probe.quality,
      antiSpoof: probe.antiSpoof,
      lowLightEnhanced: probe.lowLightEnhanced,
      cosineSimilarity: match.cosineSimilarity,
      livenessPassed: liveExpressionOk
    };
  }

  const dist = Number(json?.distance ?? 999);
  const rawReasonCode = String(json?.reasonCode || 'below_threshold');
  const reasonCode = rawReasonCode as FaceMatchResult<RegisteredFaceCustomer>['reason'];
  const match: FaceMatchResult<RegisteredFaceCustomer> = {
    matched: false,
    distance: dist,
    cosineSimilarity: Number(json?.cosineSimilarity ?? 0),
    confidencePct: 0,
    secondBestDistance: typeof json?.secondBestDistance === 'number' ? json.secondBestDistance : undefined,
    reason: reasonCode
  };

  return {
    status: 'unregistered',
    match,
    reasonCode: rawReasonCode,
    probePhotoUrl: probe.photoUrl,
    probeDescriptor: probe.descriptor,
    quality: probe.quality,
    antiSpoof: probe.antiSpoof,
    lowLightEnhanced: probe.lowLightEnhanced,
    cosineSimilarity: match.cosineSimilarity,
    livenessPassed: liveExpressionOk,
    message:
      json?.reason ||
      (rawReasonCode === 'needs_reenroll'
        ? 'Usajili wako wa uso unahitaji kusasishwa mara moja kwenye Wasifu au Wakala.'
        : rawReasonCode === 'ambiguous_match'
        ? 'Utambuzi haujawa wazi kabisa. Sogea karibu kwenye mwanga mzuri na skani tena.'
        : dist <= maxDist + 0.06
        ? 'Sura inakaribia kufanana lakini mwanga au pembe haijatosha. Sogea karibu kwenye mwanga mzuri na skani tena.'
        : 'Sura hii haijasajiliwa kwenye mfumo wa PapoPay.')
  };
}

/**
 * Perform real 1:N Palm biometric identification via server-side verification:
 * Strictly rejects dorsal/back-of-hand poses locally, extracts 96-D descriptor, and verifies on server.
 */
export async function identifyCustomerByPalm(
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | string,
  _candidates: RegisteredFaceCustomer[],
  options?: {
    mirrored?: boolean;
    sourceAlreadyMirrored?: boolean;
    maxDistance?: number;
    enforceQuality?: boolean;
    requireLiveness?: boolean;
    livenessSignals?: { pinchCount?: number; livenessObserved?: boolean };
    targetUid?: string;
    targetPhone?: string;
    waToken?: string;
    purpose?: string;
  }
): Promise<{
  status: 'matched' | 'unregistered' | 'no_hand' | 'low_quality' | 'spoof_suspected' | 'auth_error';
  customer?: RegisteredFaceCustomer;
  match?: PalmMatchResult<RegisteredFaceCustomer>;
  biometricAssertionToken?: string;
  probePhotoUrl?: string;
  probeDescriptor?: number[];
  handedness?: 'Left' | 'Right';
  quality?: PalmQualityMetrics;
  cosineSimilarity?: number;
  livenessPassed?: boolean;
  reasonCode?: string;
  message?: string;
}> {
  const probe = await extractPalmBiometrics(source, {
    mirrored: options?.mirrored ?? true,
    sourceAlreadyMirrored: options?.sourceAlreadyMirrored,
    enforceQuality: options?.enforceQuality ?? false,
    strictOpen: false
  });

  if (!probe.ok) {
    const reason = 'reason' in probe ? probe.reason : 'no_hand';
    const message = 'message' in probe ? probe.message : 'Kiganja hakijapatikana wazi.';
    return {
      status:
        reason === 'low_quality' ||
        reason === 'not_open_palm' ||
        reason === 'back_of_hand'
          ? 'low_quality'
          : 'no_hand',
      quality: probe.quality,
      message
    };
  }

  const sig = options?.livenessSignals;
  const livenessOk =
    probe.opennessScore >= 58 ||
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

  const isTargetedPalm = Boolean(options?.targetUid || options?.targetPhone);
  const maxDist = isTargetedPalm
    ? Math.min(0.72, options?.maxDistance ?? KIZINGITI_KIGANJA)
    : Math.min(KIZINGITI_KIGANJA, options?.maxDistance ?? KIZINGITI_KIGANJA);
  const waToken = options?.waToken || getWaTokenFromLocation();
  const headers = await getBiometricRequestHeaders();

  const res = await fetch('/api/biometrics/verify-palm', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      descriptor: probe.descriptor,
      handedness: probe.handedness,
      maxDistance: maxDist,
      targetUid: options?.targetUid,
      targetPhone: options?.targetPhone,
      purpose: options?.purpose || 'pos_verify',
      ...(waToken ? { waToken } : {})
    })
  });
  const json = await res.json().catch(() => ({}));

  if (res.status === 401 || res.status === 403 || res.status === 429) {
    return {
      status: 'auth_error',
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      handedness: probe.handedness,
      quality: probe.quality,
      livenessPassed: livenessOk,
      reasonCode:
        res.status === 429
          ? 'rate_limited'
          : json?.reasonCode === 'biometric_blocked'
          ? 'biometric_blocked'
          : 'unauthorized',
      message: String(json?.error || json?.reason || 'Tafadhali ingia kwenye akaunti yako kuthibitisha kiganja.')
    };
  }

  if (json?.matched && json?.customer) {
    const cleanCustomer: RegisteredFaceCustomer = {
      ...scrubPrivateCustomerKeys(json.customer),
      biometricAssertionToken: json.biometricAssertionToken,
      source: 'firestore'
    };
    const match: PalmMatchResult<RegisteredFaceCustomer> = {
      matched: true,
      candidate: cleanCustomer,
      distance: Number(json.distance ?? 0.35),
      cosineSimilarity: Number(json.cosineSimilarity ?? 0.88),
      anatomicalCosine: Number(json.anatomicalCosine ?? 0.85),
      creaseCosine: Number(json.creaseCosine ?? 0.85),
      confidencePct: Number(json.confidencePct ?? 94),
      secondBestDistance: Number(json.secondBestDistance ?? 999),
      reason: 'matched'
    };

    return {
      status: 'matched',
      customer: cleanCustomer,
      match,
      biometricAssertionToken: json.biometricAssertionToken,
      probePhotoUrl: probe.photoUrl,
      probeDescriptor: probe.descriptor,
      handedness: probe.handedness,
      quality: probe.quality,
      cosineSimilarity: match.cosineSimilarity,
      livenessPassed: livenessOk
    };
  }

  const rawReasonCode = String(json?.reasonCode || 'below_threshold');
  const reasonCode = rawReasonCode as PalmMatchResult<RegisteredFaceCustomer>['reason'];
  const match: PalmMatchResult<RegisteredFaceCustomer> = {
    matched: false,
    candidate: null,
    distance: Number(json?.distance ?? 999),
    cosineSimilarity: Number(json?.cosineSimilarity ?? 0),
    anatomicalCosine: typeof json?.anatomicalCosine === 'number' ? json.anatomicalCosine : undefined,
    creaseCosine: typeof json?.creaseCosine === 'number' ? json.creaseCosine : undefined,
    confidencePct: 0,
    secondBestDistance: Number(json?.secondBestDistance ?? 999),
    reason: reasonCode
  };

  return {
    status: 'unregistered',
    match,
    reasonCode: rawReasonCode,
    probePhotoUrl: probe.photoUrl,
    probeDescriptor: probe.descriptor,
    handedness: probe.handedness,
    quality: probe.quality,
    cosineSimilarity: match.cosineSimilarity,
    livenessPassed: livenessOk,
    message:
      rawReasonCode === 'needs_reenroll'
        ? json?.reason || 'Usajili wa kiganja unahitaji kusasishwa mara moja.'
        : rawReasonCode === 'legacy_template'
        ? 'Kiganja kilichopo kilisajiliwa na toleo la zamani. Tafadhali sasisha usajili wa kiganja chako mara moja.'
        : rawReasonCode === 'ambiguous_match'
        ? 'Kiganja hakijatofautishwa wazi. Fumbua vidole vyote kwenye mwanga mzuri na skani tena.'
        : rawReasonCode === 'no_enrolled_vectors'
        ? 'Hakuna kiganja kilichosajiliwa bado. Tafadhali sajili kiganja kwanza.'
        : json?.reason || 'Kiganja hiki hakijasajiliwa kwenye PapoPay Palm Pay.'
  };
}

export interface PortalTransactionDTO {
  id: string;
  txId: string;
  type: string;
  typeLabel: string;
  amount: number;
  commission: number;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  wakalaUid?: string;
  wakalaId?: string;
  wakalaName?: string;
  terminalScope: 'wakala' | 'merchant' | 'customer';
  securityMethod: string;
  faceConfidence?: number;
  extraNote?: string;
  status: string;
  createdAt: string;
}

export async function loadPortalTransactions(
  scope: 'wakala' | 'merchant' | 'all',
  stationId?: string
): Promise<PortalTransactionDTO[]> {
  try {
    const headers = await getBiometricRequestHeaders();
    if (!headers.Authorization) return [];
    const qs = new URLSearchParams({ scope });
    if (stationId) qs.set('wakalaId', stationId);
    const res = await fetch(`/api/wakala/my-transactions?${qs.toString()}`, {
      method: 'GET',
      headers,
      cache: 'no-store'
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => ({}));
    return Array.isArray(data?.transactions) ? data.transactions : [];
  } catch {
    return [];
  }
}

/**
 * Execute an atomic server-authoritative Wakala / POS / Kiosk transaction.
 * Server verifies Bearer role, Biometric HMAC assertion token, customer balance & scrypt PIN atomically,
 * sends private WhatsApp receipt WITH new balance to customer, and NEVER returns balance to terminal UI.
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
  biometricAssertionToken?: string;
  wakalaId: string;
  wakalaName: string;
  terminalScope?: 'wakala' | 'merchant' | 'customer';
  securityMethod: string;
  faceConfidence?: number;
  extraNote?: string;
  cartItems?: Array<{
    productId?: string;
    id?: string;
    name?: string;
    qty: number;
    price?: number;
  }>;
}): Promise<{
  ok: boolean;
  txId: string;
  fee?: number;
  netCredited?: number;
  totalCustomerDebit?: number;
  commission?: number;
  merchantFee?: number;
  merchantNetCredited?: number;
  wakalaNewFloat?: number;
  wakalaNewCommission?: number;
}> {
  const {
    customer,
    txId,
    type,
    typeLabel,
    amount,
    commission,
    customerPin,
    requirePin,
    biometricAssertionToken,
    wakalaId,
    wakalaName,
    terminalScope,
    securityMethod,
    faceConfidence,
    extraNote,
    cartItems,
  } = params;
  const normPhone = customer.normalizedPhone || normalizeTzPhone(customer.phone);

  // Demo cards stay strictly client-simulated (never touch server/Firestore)
  if (customer.source === 'demo') {
    if ((type === 'withdraw' || requirePin) && (!customerPin || customerPin.trim().length !== 4)) {
      throw new Error('Weka PIN ya majaribio yenye tarakimu 4.');
    }
    return { ok: true, txId };
  }

  const headers = await getBiometricRequestHeaders();
  const txRes = await fetch('/api/wakala/face-tx', {
    method: 'POST',
    headers,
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
      biometricAssertionToken: biometricAssertionToken || customer.biometricAssertionToken,
      wakalaId,
      wakalaName,
      terminalScope: terminalScope || (type === 'merchant_pos' ? 'merchant' : 'wakala'),
      securityMethod,
      faceConfidence,
      extraNote,
      cartItems,
    })
  });

  const json = await txRes.json().catch(() => ({}));
  if (!txRes.ok || !json?.ok) {
    throw new Error(
      String(json?.error || 'Imeshindwa kukamilisha muamala. Mteja anaweza kuhakiki salio lake kwenye PapoPay App au WhatsApp.')
    );
  }

  return {
    ok: true,
    txId,
    fee: typeof json.fee === 'number' ? json.fee : undefined,
    netCredited: typeof json.netCredited === 'number' ? json.netCredited : undefined,
    totalCustomerDebit: typeof json.totalCustomerDebit === 'number' ? json.totalCustomerDebit : undefined,
    commission: typeof json.commission === 'number' ? json.commission : undefined,
    merchantFee: typeof json.merchantFee === 'number' ? json.merchantFee : undefined,
    merchantNetCredited: typeof json.merchantNetCredited === 'number' ? json.merchantNetCredited : undefined,
    wakalaNewFloat: typeof json.wakalaNewFloat === 'number' ? json.wakalaNewFloat : undefined,
    wakalaNewCommission: typeof json.wakalaNewCommission === 'number' ? json.wakalaNewCommission : undefined,
  };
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
  const headers = await getBiometricRequestHeaders();
  const res = await fetch('/api/wakala/send-balance-whatsapp', {
    method: 'POST',
    headers,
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
