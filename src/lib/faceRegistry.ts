import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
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
  walletBalance: number;
  faceEmbeddingId: string;
  faceDescriptor?: number[];
  faceTemplates?: FaceTemplateEntry[];
  biometricProfile?: BiometricEnrollmentMeta;
  photoUrl: string;
  isRegistered: boolean;
  hasAccountButNoFace?: boolean;
  nidaNumber?: string;
  pin?: string;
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
  walletBalance?: number;
  setAsCurrentDeviceProfile?: boolean;
}

const LOCAL_FACES_KEY = 'papopay_registered_faces';
const LOCAL_REGISTRY_KEY = 'papopay_customers_registry';
const LOCAL_PRIMARY_FACE_KEY = 'papopay_registered_face';
const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

let cachedCustomersPool: RegisteredFaceCustomer[] = [];
let lastPoolFetchMs = 0;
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
        if (key) mergedMap.set(key, item);
      });
      newlyHydrated.forEach((h) => {
        const key = h.normalizedPhone || h.id;
        const prev = mergedMap.get(key) || {};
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
          photoUrl: h.photoUrl,
          walletBalance: h.walletBalance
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
              faceTemplates: h.faceTemplates,
              walletBalance: h.walletBalance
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
    const hasDesc = Array.isArray(raw.faceDescriptor) && raw.faceDescriptor.length === 128;
    const templates = sanitizeTemplates(raw.faceTemplates);
    const prev = map.get(key);

    const candidate: RegisteredFaceCustomer = {
      id: raw.uid || raw.id || `face_${key}`,
      uid: raw.uid,
      name: raw.name || raw.fullName || raw.displayName || 'Mteja wa PapoPay',
      phone: raw.phone || raw.phoneNumber || norm,
      normalizedPhone: norm,
      walletBalance: typeof raw.walletBalance === 'number' ? raw.walletBalance : prev?.walletBalance ?? 0,
      faceEmbeddingId: isEnrolled ? (raw.embeddingId || raw.faceEmbeddingId || `EMB-TZ-${key.slice(-4)}`) : 'NOT_ENROLLED',
      faceDescriptor: hasDesc ? raw.faceDescriptor : prev?.faceDescriptor,
      faceTemplates: templates || prev?.faceTemplates,
      biometricProfile: raw.biometricProfile || prev?.biometricProfile,
      photoUrl: raw.photoUrl || raw.facePhotoUrl || prev?.photoUrl || DEFAULT_AVATAR,
      isRegistered: isEnrolled,
      hasAccountButNoFace: !isEnrolled,
      nidaNumber: raw.nidaNumber || prev?.nidaNumber,
      pin: raw.pin || prev?.pin,
      dailyLimit: raw.dailyLimit || raw.faceDailyLimit || prev?.dailyLimit || 500000,
      enrolledAt: raw.enrolledAt || raw.faceRegisteredAt || prev?.enrolledAt,
      source: fallbackSource
    };

    if (!prev || (candidate.faceDescriptor && !prev.faceDescriptor) || (candidate.isRegistered && !prev.isRegistered)) {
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
      ...c,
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
    (c) => c.isRegistered && c.id && !c.id.startsWith('cust_') && (c.normalizedPhone || c.uid)
  );
  if (realLocal.length === 0) return null;

  const remoteByPhone = new Map<string, RegisteredFaceCustomer>();
  for (const r of remoteCustomers) {
    if (r.normalizedPhone) remoteByPhone.set(r.normalizedPhone, r);
    if (r.id) remoteByPhone.set(r.id, r);
  }

  const missingOrIncomplete = realLocal.filter((loc) => {
    const match = (loc.normalizedPhone && remoteByPhone.get(loc.normalizedPhone)) || remoteByPhone.get(loc.id);
    if (!match || !match.isRegistered) return true;
    const hasLocalDesc = Array.isArray(loc.faceDescriptor) && loc.faceDescriptor.length === 128;
    const hasRemoteDesc = Array.isArray(match.faceDescriptor) && match.faceDescriptor.length === 128;
    return hasLocalDesc && !hasRemoteDesc;
  });

  if (missingOrIncomplete.length === 0) return null;
  const sig = missingOrIncomplete.map((m) => `${m.normalizedPhone || m.id}:${Boolean(m.faceDescriptor)}`).join('|');
  if (sig === lastLocalSyncSignature) return null;
  lastLocalSyncSignature = sig;

  try {
    const res = await fetch('/api/wakala/face-sync-local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records: missingOrIncomplete })
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.ok && Array.isArray(json.customers)) {
      return json.customers.map((c: any) => ({ ...c, source: 'firestore' as const }));
    }
  } catch {}
  return null;
}

/**
 * Load all face-registered & account-holding customers from Server Admin API + Firestore `users` merged with localStorage.
 */
export async function loadRegisteredFaceCustomers(): Promise<RegisteredFaceCustomer[]> {
  const byKey = new Map<string, RegisteredFaceCustomer>();

  const put = (cust: RegisteredFaceCustomer) => {
    const key = cust.normalizedPhone || cust.uid || cust.id;
    if (!key) return;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, cust);
      return;
    }
    byKey.set(key, {
      ...prev,
      ...cust,
      name:
        cust.name && cust.name !== 'Mteja wa PapoPay'
          ? cust.name
          : prev.name,
      faceDescriptor:
        Array.isArray(cust.faceDescriptor) && cust.faceDescriptor.length === 128
          ? cust.faceDescriptor
          : prev.faceDescriptor,
      faceTemplates:
        Array.isArray(cust.faceTemplates) && cust.faceTemplates.length > 0
          ? cust.faceTemplates
          : prev.faceTemplates,
      biometricProfile: cust.biometricProfile || prev.biometricProfile,
      photoUrl: cust.photoUrl && cust.photoUrl !== DEFAULT_AVATAR ? cust.photoUrl : prev.photoUrl,
      pin: cust.pin || prev.pin,
      walletBalance:
        cust.source === 'firestore'
          ? cust.walletBalance
          : prev.source === 'firestore'
          ? prev.walletBalance
          : Math.max(prev.walletBalance, cust.walletBalance),
      source: cust.source === 'firestore' || prev.source === 'firestore' ? 'firestore' : cust.source,
      isRegistered: cust.isRegistered || prev.isRegistered,
      hasAccountButNoFace: !(cust.isRegistered || prev.isRegistered)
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
            getDocs(query(collection(db, 'users'), where('role', '==', 'customer'), limit(120))).catch(() => null)
          ]),
          2200,
          [null, null]
        )
      : Promise.resolve([null, null] as [any, any]);

    const [serverCustomers, [snap, custSnap]] = await Promise.all([serverPromise, clientFirestorePromise]);

    for (const sc of serverCustomers) {
      remoteAcc.push(sc);
      put(sc);
    }

    if (snap) {
      snap.forEach((d: any) => {
        const data = d.data() as any;
        const phone = data.phone || data.phoneNumber || '';
        const norm = normalizeTzPhone(data.normalizedPhone || phone);
        const entry: RegisteredFaceCustomer = {
          id: d.id,
          uid: d.id,
          name: data.fullName || data.displayName || 'Mteja wa PapoPay',
          phone,
          normalizedPhone: norm,
          walletBalance: typeof data.walletBalance === 'number' ? data.walletBalance : 0,
          faceEmbeddingId: data.faceEmbeddingId || `EMB-FS-${d.id.slice(0, 6)}`,
          faceDescriptor: Array.isArray(data.faceDescriptor) ? data.faceDescriptor : undefined,
          faceTemplates: sanitizeTemplates(data.faceTemplates),
          biometricProfile: data.biometricProfile,
          photoUrl: data.facePhotoUrl || data.photoURL || DEFAULT_AVATAR,
          isRegistered: Boolean(data.hasFaceEnrolled),
          hasAccountButNoFace: !data.hasFaceEnrolled,
          nidaNumber: data.nidaNumber,
          pin: data.pin,
          dailyLimit: data.faceDailyLimit || 500000,
          enrolledAt: data.faceRegisteredAt,
          source: 'firestore'
        };
        remoteAcc.push(entry);
        put(entry);
      });
    }

    if (custSnap) {
      custSnap.forEach((d: any) => {
        const data = d.data() as any;
        const phone = data.phone || data.phoneNumber || '';
        const norm = normalizeTzPhone(data.normalizedPhone || phone);
        if (!phone && !data.fullName && !data.displayName) return;
        const entry: RegisteredFaceCustomer = {
          id: d.id,
          uid: d.id,
          name: data.fullName || data.displayName || 'Mteja wa PapoPay',
          phone,
          normalizedPhone: norm,
          walletBalance: typeof data.walletBalance === 'number' ? data.walletBalance : 0,
          faceEmbeddingId: data.hasFaceEnrolled ? (data.faceEmbeddingId || `EMB-FS-${d.id.slice(0, 6)}`) : 'NOT_ENROLLED',
          faceDescriptor: Array.isArray(data.faceDescriptor) ? data.faceDescriptor : undefined,
          faceTemplates: sanitizeTemplates(data.faceTemplates),
          biometricProfile: data.biometricProfile,
          photoUrl: data.facePhotoUrl || data.photoURL || DEFAULT_AVATAR,
          isRegistered: Boolean(data.hasFaceEnrolled),
          hasAccountButNoFace: !data.hasFaceEnrolled,
          nidaNumber: data.nidaNumber,
          pin: data.pin,
          dailyLimit: data.faceDailyLimit || 500000,
          enrolledAt: data.faceRegisteredAt,
          source: 'firestore'
        };
        remoteAcc.push(entry);
        put(entry);
      });
    }

    // Automatically push any localStorage-only enrolled faces (from Phone/prior offline sessions) up to Firestore!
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
  lastPoolFetchMs = Date.now();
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

  // Keep Desktop/Mobile in sync every 12s even when logged in without Firebase Auth (Demo/PIN Wakala session)
  const pollTimer = setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      refresh();
    }
  }, 12000);

  return () => {
    active = false;
    inTabListeners.delete(onUpdate);
    if (unsubSnapshot) unsubSnapshot();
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
 * Stores multi-angle templates as Firestore-safe object entries [{ label, descriptor }] (never nested arrays).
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
  let existingBalance: number | undefined;
  let existingPin: string | undefined;

  try {
    if (!docId && normPhone) {
      const variations = Array.from(
        new Set([cleanPhone, normPhone, `+255${normPhone.slice(1)}`, `255${normPhone.slice(1)}`])
      );
      const qNorm = query(collection(db, 'users'), where('normalizedPhone', '==', normPhone), limit(1));
      const snapNorm = await getDocs(qNorm);
      if (!snapNorm.empty) {
        docId = snapNorm.docs[0].id;
        const d = snapNorm.docs[0].data() as any;
        if (typeof d.walletBalance === 'number') existingBalance = d.walletBalance;
        if (d.pin) existingPin = d.pin;
      } else {
        const qPhone = query(collection(db, 'users'), where('phone', 'in', variations), limit(1));
        const snapPhone = await getDocs(qPhone);
        if (!snapPhone.empty) {
          docId = snapPhone.docs[0].id;
          const d = snapPhone.docs[0].data() as any;
          if (typeof d.walletBalance === 'number') existingBalance = d.walletBalance;
          if (d.pin) existingPin = d.pin;
        }
      }
    }
  } catch (err) {
    console.warn('[FaceRegistry] Lookup existing user warning:', err);
  }

  if (!docId) {
    docId = normPhone ? `face_${normPhone}` : `face_${Date.now()}`;
  }

  const finalBalance =
    typeof input.walletBalance === 'number'
      ? input.walletBalance
      : typeof existingBalance === 'number'
      ? existingBalance
      : 0;

  const finalPin = input.pin || existingPin || '1234';

  const record: RegisteredFaceCustomer = {
    id: docId,
    uid: docId,
    name: cleanName,
    phone: cleanPhone,
    normalizedPhone: normPhone,
    walletBalance: finalBalance,
    faceEmbeddingId: input.embeddingId,
    faceDescriptor: input.faceDescriptor,
    faceTemplates: cleanTemplates,
    biometricProfile: input.biometricProfile,
    photoUrl: input.photoUrl,
    isRegistered: true,
    hasAccountButNoFace: false,
    nidaNumber: input.nidaNumber,
    pin: finalPin,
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
        walletBalance: finalBalance,
        pin: finalPin,
        enrolledAt: nowIso
      })
    });
    if (serverRes.ok) {
      const json = await serverRes.json();
      if (json?.ok && json.customer) {
        persistedCustomer = { ...json.customer, source: 'firestore' };
        docId = persistedCustomer.id || docId;
      }
    }
  } catch (err) {
    console.warn('[FaceRegistry] Server API enroll fallback:', err);
  }

  // Mirror direct Firestore write only when the current Firebase Auth user owns this docId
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

  const finalRecord: RegisteredFaceCustomer = persistedCustomer || record;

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
      walletBalance: finalRecord.walletBalance,
      dailyLimit: finalRecord.dailyLimit || 500000,
      nidaNumber: finalRecord.nidaNumber,
      pin: finalRecord.pin || finalPin,
      enrolledAt: finalRecord.enrolledAt || nowIso
    };

    const existingList = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY));
    const filteredList = existingList.filter(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== finalRecord.id
    );
    filteredList.unshift(localRecord);
    localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(filteredList));

    const existingReg = safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY));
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
 * Perform real 1:N biometric identification from a live video or image snapshot against ALL registered customers.
 * Supports GemsLabs quality checks, multi-template matching, and active liveness anti-spoof signals.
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

  // Passive Anti-Spoof check (texture, LCD glare, Moiré & 3D nasal protrusion)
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

  // Optional active liveness gate (blink OR smile detected either on frame or tracked in HUD)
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

  // Cross-camera mirror-invariance fallback:
  // Photos enrolled via WhatsApp, rear camera, or upload may have opposite horizontal orientation to front webcam.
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
 * Update a matched customer's real wallet balance in Firestore + localStorage and record audit log in `payments`.
 */
export async function recordWakalaFaceTransaction(params: {
  customer: RegisteredFaceCustomer;
  txId: string;
  type: 'deposit' | 'withdraw' | 'airtime' | 'bill' | 'merchant_pos';
  typeLabel: string;
  amount: number;
  commission: number;
  newBalance: number;
  wakalaId: string;
  wakalaName: string;
  securityMethod: string;
  faceConfidence?: number;
  extraNote?: string;
}): Promise<void> {
  const { customer, txId, type, typeLabel, amount, commission, newBalance, wakalaId, wakalaName, securityMethod, faceConfidence, extraNote } =
    params;
  const normPhone = customer.normalizedPhone || normalizeTzPhone(customer.phone);

  let serverTxOk = false;
  try {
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
        newBalance,
        wakalaId,
        wakalaName,
        securityMethod,
        faceConfidence,
        extraNote
      })
    });
    serverTxOk = txRes.ok;
  } catch {}

  if (!serverTxOk && auth.currentUser) {
    try {
      if (customer.id && !customer.id.startsWith('cust_unreg_') && customer.source !== 'demo') {
        await updateDoc(doc(db, 'users', customer.id), {
          walletBalance: newBalance,
          updatedAt: serverTimestamp()
        });
      }
      await setDoc(doc(db, 'payments', txId), {
        txId,
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        normalizedPhone: normPhone,
        operation: type,
        typeLabel,
        amount,
        commission,
        balanceAfter: newBalance,
        wakalaId,
        wakalaName,
        securityMethod,
        faceConfidence: faceConfidence || null,
        extraNote: extraNote || null,
        status: 'completed',
        createdAt: serverTimestamp()
      });
    } catch (err) {
      console.warn('[FaceRegistry] Firestore transaction persistence warning:', err);
    }
  }

  try {
    const updateEntry = (f: any) => {
      const fNorm = normalizeTzPhone(f.normalizedPhone || f.phone);
      if ((normPhone && fNorm === normPhone) || f.uid === customer.id || f.id === customer.id) {
        return { ...f, walletBalance: newBalance };
      }
      return f;
    };

    const list1 = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY));
    if (list1.length > 0) localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(list1.map(updateEntry)));

    const list2 = safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY));
    if (list2.length > 0) localStorage.setItem(LOCAL_REGISTRY_KEY, JSON.stringify(list2.map(updateEntry)));

    const primary = localStorage.getItem(LOCAL_PRIMARY_FACE_KEY);
    if (primary) {
      const parsed = JSON.parse(primary);
      const pNorm = normalizeTzPhone(parsed.normalizedPhone || parsed.phone);
      if ((normPhone && pNorm === normPhone) || parsed.uid === customer.id) {
        parsed.walletBalance = newBalance;
        localStorage.setItem(LOCAL_PRIMARY_FACE_KEY, JSON.stringify(parsed));
        localStorage.setItem('papopay_wallet_balance', String(newBalance));
      }
    }
  } catch {}
}
