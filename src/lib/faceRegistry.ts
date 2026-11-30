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
import { db } from '../firebase';
import {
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

/**
 * Hydrate any enrolled record that has a real image (data URL or local asset) but lacks a 128-D descriptor yet.
 * Modifies records in-memory and writes back extracted descriptor cleanly.
 */
async function hydrateMissingDescriptors(list: RegisteredFaceCustomer[]): Promise<RegisteredFaceCustomer[]> {
  const updated = [...list];
  let changed = false;

  for (let i = 0; i < updated.length; i++) {
    const cust = updated[i];
    if (
      cust.isRegistered &&
      (!Array.isArray(cust.faceDescriptor) || cust.faceDescriptor.length !== 128) &&
      cust.photoUrl &&
      cust.photoUrl.startsWith('data:')
    ) {
      const res = await extractFaceBiometrics(cust.photoUrl);
      if (res.ok) {
        updated[i] = { ...cust, faceDescriptor: res.descriptor };
        changed = true;
      }
    }
  }

  if (changed) {
    try {
      const existingLocal = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY));
      if (existingLocal.length > 0) {
        const mergedLocal = existingLocal.map((item: any) => {
          const norm = normalizeTzPhone(item.phone || item.normalizedPhone);
          const match = updated.find((u) => u.normalizedPhone === norm && Array.isArray(u.faceDescriptor));
          return match ? { ...item, faceDescriptor: match.faceDescriptor } : item;
        });
        localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(mergedLocal));
      }
    } catch {}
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

/**
 * Load all face-registered & account-holding customers from Firestore `users` merged with localStorage.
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
          : Math.max(prev.walletBalance, cust.walletBalance),
      isRegistered: cust.isRegistered || prev.isRegistered,
      hasAccountButNoFace: !(cust.isRegistered || prev.isRegistered)
    });
  };

  cachedCustomersPool.forEach(put);
  readLocalRegisteredCustomers().forEach(put);

  try {
    const faceQ = query(collection(db, 'users'), where('hasFaceEnrolled', '==', true), limit(150));
    const custQ = query(collection(db, 'users'), where('role', '==', 'customer'), limit(100));

    const [snap, custSnap] = await withTimeout(
      Promise.all([getDocs(faceQ).catch(() => null), getDocs(custQ).catch(() => null)]),
      2200,
      [null, null]
    );

    if (snap) {
      snap.forEach((d) => {
        const data = d.data() as any;
        const phone = data.phone || data.phoneNumber || '';
        const norm = normalizeTzPhone(data.normalizedPhone || phone);
        put({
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
        });
      });
    }

    if (custSnap) {
      custSnap.forEach((d) => {
        const data = d.data() as any;
        const phone = data.phone || data.phoneNumber || '';
        const norm = normalizeTzPhone(data.normalizedPhone || phone);
        if (!phone && !data.fullName && !data.displayName) return;
        put({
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
        });
      });
    }
  } catch (err) {
    console.warn('[FaceRegistry] Firestore read warning (using local cache):', err);
  }

  const needsHydration = Date.now() - lastPoolFetchMs > 12000;
  const resultList = needsHydration
    ? await withTimeout(hydrateMissingDescriptors(Array.from(byKey.values())), 2000, Array.from(byKey.values()))
    : Array.from(byKey.values());
  cachedCustomersPool = resultList;
  lastPoolFetchMs = Date.now();
  return resultList;
}

/**
 * Subscribe in real time to Firestore enrolled users so Wakala terminals stay synced across tabs/devices.
 */
export function subscribeEnrolledFaceCustomers(
  onUpdate: (customers: RegisteredFaceCustomer[]) => void
): () => void {
  let active = true;
  loadRegisteredFaceCustomers().then((initial) => {
    if (active) onUpdate(initial);
  });

  const q = query(collection(db, 'users'), where('hasFaceEnrolled', '==', true), limit(150));
  const unsub = onSnapshot(
    q,
    async () => {
      const merged = await loadRegisteredFaceCustomers();
      if (active) onUpdate(merged);
    },
    (err) => {
      console.warn('[FaceRegistry] Live snapshot warning:', err);
    }
  );

  return () => {
    active = false;
    unsub();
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
      pin: finalPin,
      walletBalance: finalBalance,
      updatedAt: serverTimestamp()
    };
    if (cleanTemplates) firestorePayload.faceTemplates = cleanTemplates;
    if (input.biometricProfile) firestorePayload.biometricProfile = input.biometricProfile;
    if (input.nidaNumber) firestorePayload.nidaNumber = input.nidaNumber;
    if (!input.uid) {
      firestorePayload.role = 'customer';
      firestorePayload.createdAt = serverTimestamp();
    }
    await setDoc(userRef, firestorePayload, { merge: true });
  } catch (err) {
    console.error('[FaceRegistry] Failed persisting enrolled face to Firestore:', err);
  }

  try {
    const localRecord = {
      id: docId,
      uid: docId,
      isEnrolled: true,
      name: cleanName,
      phone: cleanPhone,
      normalizedPhone: normPhone,
      embeddingId: input.embeddingId,
      faceDescriptor: input.faceDescriptor,
      faceTemplates: cleanTemplates,
      biometricProfile: input.biometricProfile,
      photoUrl: input.photoUrl,
      walletBalance: finalBalance,
      dailyLimit: input.dailyLimit || 500000,
      nidaNumber: input.nidaNumber,
      pin: finalPin,
      enrolledAt: nowIso
    };

    const existingList = safeParseArray(localStorage.getItem(LOCAL_FACES_KEY));
    const filteredList = existingList.filter(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== docId
    );
    filteredList.unshift(localRecord);
    localStorage.setItem(LOCAL_FACES_KEY, JSON.stringify(filteredList));

    const existingReg = safeParseArray(localStorage.getItem(LOCAL_REGISTRY_KEY));
    const filteredReg = existingReg.filter(
      (f: any) => normalizeTzPhone(f.normalizedPhone || f.phone) !== normPhone && f.uid !== docId
    );
    filteredReg.unshift(localRecord);
    localStorage.setItem(LOCAL_REGISTRY_KEY, JSON.stringify(filteredReg));

    if (input.setAsCurrentDeviceProfile !== false) {
      localStorage.setItem(LOCAL_PRIMARY_FACE_KEY, JSON.stringify(localRecord));
    }
  } catch {}

  return record;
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

  const hydratedCandidates = await hydrateMissingDescriptors(candidates);
  const match = matchFaceDescriptor(probe.descriptor, hydratedCandidates, options?.maxDistance ?? 0.50);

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
