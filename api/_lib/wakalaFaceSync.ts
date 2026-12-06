import crypto from 'node:crypto';
import { cleanUndefined } from './getFirestoreDb.js';
import {
  hashTransactionPin,
  validatePinFormat,
} from './userAuth.js';
import { verifyAndConsumePinAttempt } from './walletEngine.js';

export interface WakalaFaceCustomerDTO {
  id: string;
  uid?: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  faceEmbeddingId: string;
  faceTemplateCount?: number;
  palmTemplateCount?: number;
  hasFaceEnrolled?: boolean;
  hasPalmEnrolled?: boolean;
  palmEmbeddingId?: string;
  palmPhotoUrl?: string;
  palmHandedness?: 'Left' | 'Right' | 'Any';
  palmRegisteredAt?: string;
  biometricProfile?: {
    qualityScore: number;
    livenessVerified: boolean;
    capturedStages: string[];
    modelVersion: string;
  };
  photoUrl: string;
  isRegistered: boolean;
  hasAccountButNoFace?: boolean;
  hasPinSet?: boolean;
  nidaNumber?: string;
  dailyLimit?: number;
  enrolledAt?: string;
  source: 'firestore';
}

interface InternalBiometricRecord {
  dto: WakalaFaceCustomerDTO;
  faceDescriptor?: number[];
  faceTemplates?: Array<{ label: string; descriptor: number[] }>;
  palmDescriptor?: number[];
  palmTemplates?: Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }>;
  palmHandedness?: 'Left' | 'Right' | 'Any';
  dailyLimit: number;
}

const DEFAULT_AVATAR =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80';

const DEMO_CLIENT_IDS = new Set([
  'cust_baraka',
  'cust_zawadi',
  'cust_kelvin',
  'cust_no_face',
  'cust_unregistered',
]);

const PALM_DESCRIPTOR_LEN = 96;
const EPHEMERAL_BIO_ENC_KEY = crypto.randomBytes(32);
const EPHEMERAL_BIO_ASSERTION_SECRET = crypto.randomBytes(32).toString('hex');

// Server-side in-memory biometric index (NEVER returned directly to clients; vectors stay in server RAM only)
const serverInternalRecords = new Map<string, InternalBiometricRecord>();

// Simple sliding-window rate limiter for biometric probes
const bioProbeAttempts = new Map<string, number[]>();

function checkBioProbeRateLimit(key: string, maxPerMinute = 25): boolean {
  const now = Date.now();
  const windowStart = now - 60_000;
  const prev = (bioProbeAttempts.get(key) || []).filter((ts) => ts >= windowStart);
  if (prev.length >= maxPerMinute) {
    bioProbeAttempts.set(key, prev);
    return false;
  }
  prev.push(now);
  bioProbeAttempts.set(key, prev);
  return true;
}

function getBiometricAesKey(): Buffer {
  const raw = String(
    process.env.BIOMETRIC_ENCRYPTION_KEY ||
      process.env.SESSION_SECRET ||
      process.env.DALIPAY_SECRET_KEY ||
      process.env.META_APP_SECRET ||
      ''
  ).trim();
  if (!raw) return EPHEMERAL_BIO_ENC_KEY;
  return crypto.createHash('sha256').update(`papopay-bio-aes-v1:${raw}`).digest();
}

function getBiometricAssertionSecret(): string {
  const raw = String(
    process.env.BIOMETRIC_ASSERTION_SECRET ||
      process.env.SESSION_SECRET ||
      process.env.PAPOPAY_WA_TOKEN_SECRET ||
      process.env.META_APP_SECRET ||
      ''
  ).trim();
  if (!raw) return EPHEMERAL_BIO_ASSERTION_SECRET;
  return crypto.createHash('sha256').update(`papopay-bio-assert-v1:${raw}`).digest('hex');
}

export function encryptBiometricPayload(payload: any): string {
  const key = getBiometricAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptBiometricPayload<T = any>(blob: any): T | null {
  if (!blob || typeof blob !== 'string' || !blob.startsWith('v1:')) return null;
  const parts = blob.split(':');
  if (parts.length !== 4) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const encrypted = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getBiometricAesKey(), iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

export function issueBiometricAssertionToken(params: {
  customerId: string;
  mode: 'face' | 'palm';
  confidencePct: number;
  ttlMs?: number;
}): string {
  const exp = Date.now() + Math.max(60_000, params.ttlMs || 5 * 60 * 1000);
  const nonce = crypto.randomBytes(8).toString('hex');
  const conf = Math.max(0, Math.min(100, Math.round(params.confidencePct)));
  const payload = `${params.customerId}.${params.mode}.${conf}.${exp}.${nonce}`;
  const sig = crypto
    .createHmac('sha256', getBiometricAssertionSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  return `${payload}.${sig}`;
}

export function verifyBiometricAssertionToken(
  token: string | undefined | null,
  expectedCustomerId?: string
): { valid: boolean; customerId?: string; mode?: 'face' | 'palm'; confidencePct?: number; reason?: string } {
  const clean = String(token || '').trim();
  if (!clean) return { valid: false, reason: 'Missing biometric assertion token.' };
  const parts = clean.split('.');
  if (parts.length !== 6) return { valid: false, reason: 'Malformed biometric assertion token.' };
  const [customerId, mode, confStr, expStr, nonce, sigHex] = parts;
  if (!customerId || (mode !== 'face' && mode !== 'palm')) {
    return { valid: false, reason: 'Invalid biometric assertion metadata.' };
  }
  if (expectedCustomerId && customerId !== expectedCustomerId) {
    return { valid: false, reason: 'Biometric assertion does not match customer.' };
  }
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) {
    return { valid: false, reason: 'Uthibitisho wa uso/kiganja umeisha muda wake. Tafadhali skani tena.' };
  }
  const payload = `${customerId}.${mode}.${confStr}.${expStr}.${nonce}`;
  const expectedSig = crypto
    .createHmac('sha256', getBiometricAssertionSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  const a = Buffer.from(sigHex, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Sahihi ya uthibitisho wa uso/kiganja si sahihi.' };
  }
  return {
    valid: true,
    customerId,
    mode,
    confidencePct: Number(confStr) || 95,
  };
}

const INVALID_PLACEHOLDER_NAMES = new Set([
  'kiganja hakijasajiliwa',
  'sura haipo kwenye mfumo',
  'uso haujasajiliwa',
  'mteja mpya (hajasajiliwa)',
  'mgeni hajajisajili (unregistered)',
  'mtu asiyesajiliwa (mgeni mpya)',
  'not_enrolled',
  'unregistered',
]);

function isInvalidPlaceholderNameServer(name: any): boolean {
  const s = String(name || '').trim().toLowerCase();
  if (!s) return true;
  if (INVALID_PLACEHOLDER_NAMES.has(s)) return true;
  if (s.includes('hakijasajiliwa') || s.includes('haujasajiliwa') || s.includes('hajasajiliwa')) return true;
  return false;
}

function pickValidCustomerName(candidates: any[], fallback = 'Mteja wa PapoPay'): string {
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s && !isInvalidPlaceholderNameServer(s)) return s;
  }
  return fallback;
}

export function normalizeTzPhoneServer(raw: any): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('255') && digits.length >= 12) return `0${digits.slice(-9)}`;
  if (digits.startsWith('0') && digits.length >= 10) return digits.slice(0, 10);
  if (digits.length === 9 && (digits.startsWith('6') || digits.startsWith('7'))) return `0${digits}`;
  return digits.length >= 9 ? `0${digits.slice(-9)}` : digits;
}

function sanitizeTemplatesServer(raw: any): Array<{ label: string; descriptor: number[] }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((t) => t && typeof t === 'object' && Array.isArray(t.descriptor) && t.descriptor.length === 128)
    .map((t) => ({
      label: String(t.label || 'frontal'),
      descriptor: t.descriptor.map((v: any) => Number(v) || 0),
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeDescriptorServer(raw: any): number[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 128) return undefined;
  return raw.map((v: any) => Number(v) || 0);
}

function sanitizePalmDescriptorServer(raw: any): number[] | undefined {
  if (!Array.isArray(raw) || raw.length !== PALM_DESCRIPTOR_LEN) return undefined;
  return raw.map((v: any) => Number(v) || 0);
}

function sanitizePalmTemplatesServer(
  raw: any
): Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((t) => t && typeof t === 'object' && Array.isArray(t.descriptor) && t.descriptor.length === PALM_DESCRIPTOR_LEN)
    .map((t) => ({
      label: String(t.label || 'open_palm'),
      descriptor: t.descriptor.map((v: any) => Number(v) || 0),
      ...(t.handedness === 'Left' || t.handedness === 'Right' || t.handedness === 'Any'
        ? { handedness: t.handedness as 'Left' | 'Right' | 'Any' }
        : {}),
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

function extractInternalBiometricRecord(docId: string, data: any): InternalBiometricRecord {
  const phone = String(data.phone || data.phoneNumber || '').trim();
  const norm = normalizeTzPhoneServer(data.normalizedPhone || phone);
  const hasFace = Boolean(data.hasFaceEnrolled);
  const hasPalm = Boolean(data.hasPalmEnrolled);
  const hasPinSet = Boolean(data.walletPinHash || data.walletPin || data.pin);

  const decFace = decryptBiometricPayload<{
    faceDescriptor?: number[];
    faceTemplates?: Array<{ label: string; descriptor: number[] }>;
  }>(data.encryptedFaceBundle);

  const decPalm = decryptBiometricPayload<{
    palmDescriptor?: number[];
    palmTemplates?: Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }>;
    palmHandedness?: 'Left' | 'Right' | 'Any';
  }>(data.encryptedPalmBundle);

  const faceDescriptor = sanitizeDescriptorServer(decFace?.faceDescriptor || data.faceDescriptor);
  const faceTemplates = sanitizeTemplatesServer(decFace?.faceTemplates || data.faceTemplates);
  const palmDescriptor = sanitizePalmDescriptorServer(decPalm?.palmDescriptor || data.palmDescriptor);
  const palmTemplates = sanitizePalmTemplatesServer(decPalm?.palmTemplates || data.palmTemplates);
  const handedness =
    decPalm?.palmHandedness ||
    (data.palmHandedness === 'Left' || data.palmHandedness === 'Right' || data.palmHandedness === 'Any'
      ? data.palmHandedness
      : undefined);

  const dailyLimit = Number(data.faceDailyLimit || 500000);

  const dto: WakalaFaceCustomerDTO = {
    id: docId,
    uid: docId,
    name: pickValidCustomerName([data.fullName, data.displayName, data.name], 'Mteja wa PapoPay'),
    phone: phone || norm,
    normalizedPhone: norm,
    faceEmbeddingId: hasFace ? String(data.faceEmbeddingId || `EMB-FS-${docId.slice(0, 6)}`) : 'NOT_ENROLLED',
    faceTemplateCount: faceTemplates?.length || (faceDescriptor ? 1 : 0),
    palmTemplateCount: palmTemplates?.length || (palmDescriptor ? 1 : 0),
    hasFaceEnrolled: hasFace,
    hasPalmEnrolled: hasPalm,
    palmEmbeddingId: hasPalm ? String(data.palmEmbeddingId || `PALM-FS-${docId.slice(0, 6)}`) : undefined,
    palmPhotoUrl: data.palmPhotoUrl ? String(data.palmPhotoUrl) : undefined,
    palmHandedness: handedness,
    palmRegisteredAt: data.palmRegisteredAt ? String(data.palmRegisteredAt) : undefined,
    biometricProfile: data.biometricProfile,
    photoUrl: String(data.facePhotoUrl || data.palmPhotoUrl || data.photoURL || DEFAULT_AVATAR),
    isRegistered: hasFace,
    hasAccountButNoFace: !hasFace,
    hasPinSet,
    nidaNumber: data.nidaNumber ? String(data.nidaNumber) : undefined,
    dailyLimit,
    enrolledAt: data.faceRegisteredAt
      ? String(data.faceRegisteredAt)
      : data.palmRegisteredAt
      ? String(data.palmRegisteredAt)
      : undefined,
    source: 'firestore',
  };

  return {
    dto,
    faceDescriptor,
    faceTemplates,
    palmDescriptor,
    palmTemplates,
    palmHandedness: handedness,
    dailyLimit,
  };
}

function mergeDTO(prev: WakalaFaceCustomerDTO | undefined, next: WakalaFaceCustomerDTO): WakalaFaceCustomerDTO {
  if (!prev) return next;
  const hasFace = Boolean(next.hasFaceEnrolled || next.isRegistered || prev.hasFaceEnrolled || prev.isRegistered);
  const hasPalm = Boolean(next.hasPalmEnrolled || prev.hasPalmEnrolled);
  return {
    ...prev,
    ...next,
    name:
      next.name && next.name !== 'Mteja wa PapoPay' && !isInvalidPlaceholderNameServer(next.name)
        ? next.name
        : !isInvalidPlaceholderNameServer(prev.name)
        ? prev.name
        : 'Mteja wa PapoPay',
    hasFaceEnrolled: hasFace,
    hasPalmEnrolled: hasPalm,
    faceTemplateCount: Math.max(Number(next.faceTemplateCount || 0), Number(prev.faceTemplateCount || 0)),
    palmTemplateCount: Math.max(Number(next.palmTemplateCount || 0), Number(prev.palmTemplateCount || 0)),
    palmEmbeddingId: next.palmEmbeddingId || prev.palmEmbeddingId,
    palmPhotoUrl: next.palmPhotoUrl || prev.palmPhotoUrl,
    palmHandedness: next.palmHandedness || prev.palmHandedness,
    palmRegisteredAt: next.palmRegisteredAt || prev.palmRegisteredAt,
    biometricProfile: next.biometricProfile || prev.biometricProfile,
    photoUrl: next.photoUrl && next.photoUrl !== DEFAULT_AVATAR ? next.photoUrl : prev.photoUrl,
    hasPinSet: Boolean(next.hasPinSet || prev.hasPinSet),
    isRegistered: hasFace,
    hasAccountButNoFace: !hasFace,
  };
}

async function loadInternalBiometricRecords(dbAdmin: any): Promise<InternalBiometricRecord[]> {
  const byKey = new Map<string, InternalBiometricRecord>();

  const put = (rec: InternalBiometricRecord) => {
    if (!rec?.dto || DEMO_CLIENT_IDS.has(rec.dto.id)) return;
    const key = rec.dto.normalizedPhone || rec.dto.uid || rec.dto.id;
    if (!key) return;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, rec);
      return;
    }
    byKey.set(key, {
      dto: mergeDTO(prev.dto, rec.dto),
      faceDescriptor: rec.faceDescriptor || prev.faceDescriptor,
      faceTemplates: rec.faceTemplates || prev.faceTemplates,
      palmDescriptor: rec.palmDescriptor || prev.palmDescriptor,
      palmTemplates: rec.palmTemplates || prev.palmTemplates,
      palmHandedness: rec.palmHandedness || prev.palmHandedness,
      dailyLimit: rec.dailyLimit || prev.dailyLimit,
    });
  };

  for (const cached of serverInternalRecords.values()) {
    put(cached);
  }

  if (dbAdmin) {
    try {
      const [faceSnap, palmSnap, custSnap] = await Promise.all([
        dbAdmin.collection('users').where('hasFaceEnrolled', '==', true).limit(250).get().catch(() => null),
        dbAdmin.collection('users').where('hasPalmEnrolled', '==', true).limit(250).get().catch(() => null),
        dbAdmin.collection('users').where('role', '==', 'customer').limit(150).get().catch(() => null),
      ]);

      const ingestSnap = (snap: any, requireBio = false) => {
        if (!snap || snap.empty) return;
        for (const d of snap.docs) {
          const data = d.data() || {};
          const rec = extractInternalBiometricRecord(d.id, data);
          if (
            requireBio &&
            !rec.dto.phone &&
            rec.dto.name === 'Mteja wa PapoPay' &&
            !rec.dto.isRegistered &&
            !rec.dto.hasPalmEnrolled
          ) {
            continue;
          }
          if (rec.dto.phone || rec.dto.name !== 'Mteja wa PapoPay' || rec.dto.isRegistered || rec.dto.hasPalmEnrolled) {
            put(rec);
            const key = rec.dto.normalizedPhone || rec.dto.id;
            if (key && (rec.dto.isRegistered || rec.dto.hasPalmEnrolled)) {
              const merged = byKey.get(key) || rec;
              serverInternalRecords.set(key, merged);
            }
          }
        }
      };

      ingestSnap(faceSnap, false);
      ingestSnap(palmSnap, false);
      ingestSnap(custSnap, true);
    } catch (err) {
      console.warn('[WakalaFaceSync] loadInternalBiometricRecords warning:', err);
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    const aAny = a.dto.isRegistered || Boolean(a.dto.hasPalmEnrolled);
    const bAny = b.dto.isRegistered || Boolean(b.dto.hasPalmEnrolled);
    if (aAny !== bAny) return aAny ? -1 : 1;
    const ta = a.dto.enrolledAt ? Date.parse(a.dto.enrolledAt) || 0 : 0;
    const tb = b.dto.enrolledAt ? Date.parse(b.dto.enrolledAt) || 0 : 0;
    return tb - ta;
  });
}

/**
 * Returns sanitized customer list for Wakala / POS / Kiosk UIs.
 * STRICTLY omits biometric descriptors/templates and customer wallet balances.
 */
export async function listWakalaFaceCustomers(
  dbAdmin: any
): Promise<WakalaFaceCustomerDTO[]> {
  const internal = await loadInternalBiometricRecords(dbAdmin);
  return internal.map((r) => r.dto);
}

export async function getMyBiometricStatus(
  dbAdmin: any,
  uid: string
): Promise<{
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
  if (!dbAdmin || !uid) {
    return { ok: false, hasFaceEnrolled: false, hasPalmEnrolled: false, dailyLimit: 500000, hasPinSet: false };
  }
  const snap = await dbAdmin.collection('users').doc(uid).get().catch(() => null);
  const data = snap?.exists ? snap.data() || {} : {};
  return {
    ok: true,
    hasFaceEnrolled: Boolean(data.hasFaceEnrolled),
    hasPalmEnrolled: Boolean(data.hasPalmEnrolled),
    faceEmbeddingId: data.faceEmbeddingId ? String(data.faceEmbeddingId) : undefined,
    palmEmbeddingId: data.palmEmbeddingId ? String(data.palmEmbeddingId) : undefined,
    palmHandedness: data.palmHandedness || undefined,
    dailyLimit: Number(data.faceDailyLimit || 500000),
    hasPinSet: Boolean(data.walletPinHash || data.walletPin || data.pin),
    faceRegisteredAt: data.faceRegisteredAt ? String(data.faceRegisteredAt) : undefined,
    palmRegisteredAt: data.palmRegisteredAt ? String(data.palmRegisteredAt) : undefined,
  };
}

function euclideanDistance(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return Infinity;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Number(a[i] || 0) - Number(b[i] || 0);
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function l2NormalizeServer(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    const v = Number(vec[i] || 0);
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm < 1e-8) return vec.map(() => 0);
  return vec.map((v) => Number(v || 0) / norm);
}

function cosineSimilarity(a: number[], b: number[], start = 0, end?: number): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return -1;
  const limit = Math.min(end ?? a.length, a.length);
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = start; i < limit; i++) {
    const x = Number(a[i] || 0);
    const y = Number(b[i] || 0);
    dot += x * y;
    magA += x * x;
    magB += y * y;
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 1e-8 ? dot / denom : -1;
}

/**
 * Server-side 1:N / 1:1 Face Descriptor Verification.
 * Never exposes enrolled descriptors to the caller and issues a short-lived HMAC assertion token on match.
 */
export async function verifyFaceProbeServer(
  dbAdmin: any,
  params: {
    descriptor: any;
    customerId?: string;
    targetUid?: string;
    targetPhone?: string;
    terminalId?: string;
    purpose?: string;
    maxDistance?: number;
  }
): Promise<{
  ok: boolean;
  matched: boolean;
  unregistered?: boolean;
  statusCode?: number;
  customer?: WakalaFaceCustomerDTO;
  confidencePct?: number;
  distance?: number;
  cosineSimilarity?: number;
  secondBestDistance?: number;
  reasonCode?: 'matched' | 'below_threshold' | 'ambiguous_match' | 'no_enrolled_vectors';
  biometricAssertionToken?: string;
  reason?: string;
}> {
  const rawProbe = sanitizeDescriptorServer(params.descriptor);
  if (!rawProbe) {
    return { ok: false, matched: false, statusCode: 400, reason: 'Vipimo vya uso (128-d descriptor) si sahihi.' };
  }
  const probe = l2NormalizeServer(rawProbe);

  const rlKey = `face:${String(params.terminalId || params.customerId || params.targetUid || 'global')}`;
  if (!checkBioProbeRateLimit(rlKey, 30)) {
    return {
      ok: false,
      matched: false,
      statusCode: 429,
      reason: 'Majaribio mengi sana ya skani ya uso. Subiri dakika 1 kisha jaribu tena.',
    };
  }

  const allRecords = await loadInternalBiometricRecords(dbAdmin);
  const targetCustomerId = String(params.customerId || params.targetUid || '').trim();
  const targetNormPhone = normalizeTzPhoneServer(params.targetPhone);
  const candidates = allRecords.filter((rec) => {
    if (!rec.dto.hasFaceEnrolled) return false;
    if (targetCustomerId && rec.dto.id !== targetCustomerId && rec.dto.uid !== targetCustomerId) return false;
    if (targetNormPhone && rec.dto.normalizedPhone !== targetNormPhone) return false;
    return Boolean(rec.faceDescriptor || (rec.faceTemplates && rec.faceTemplates.length > 0));
  });

  if (candidates.length === 0) {
    return {
      ok: true,
      matched: false,
      unregistered: true,
      reasonCode: 'no_enrolled_vectors',
      reason: 'Uso huu haujasajiliwa kwenye PapoPay.',
    };
  }

  const perCandidateBest: Array<{ rec: InternalBiometricRecord; bestDist: number; bestCos: number }> = [];
  for (const rec of candidates) {
    const vectors: number[][] = [];
    if (rec.faceDescriptor) vectors.push(l2NormalizeServer(rec.faceDescriptor));
    if (rec.faceTemplates) {
      for (const t of rec.faceTemplates) vectors.push(l2NormalizeServer(t.descriptor));
    }
    let bestDist = Infinity;
    let bestCos = -1;
    for (const v of vectors) {
      const dist = euclideanDistance(probe, v);
      const cos = cosineSimilarity(probe, v);
      if (dist < bestDist || (Math.abs(dist - bestDist) < 0.005 && cos > bestCos)) {
        bestDist = dist;
        bestCos = cos;
      }
    }
    perCandidateBest.push({ rec, bestDist, bestCos });
  }

  perCandidateBest.sort((a, b) => a.bestDist - b.bestDist);
  const top = perCandidateBest[0];
  const second = perCandidateBest[1];

  const reqMax = Number(params.maxDistance);
  const MAX_FACE_DIST = Number.isFinite(reqMax) ? Math.min(0.57, Math.max(0.38, reqMax)) : 0.55;
  const minCosine = 1 - (MAX_FACE_DIST * MAX_FACE_DIST) / 2;
  const MIN_AMBIGUITY_GAP = 0.025;

  if (!top || (top.bestDist > MAX_FACE_DIST && top.bestCos < minCosine)) {
    return {
      ok: true,
      matched: false,
      unregistered: true,
      reasonCode: 'below_threshold',
      distance: top?.bestDist,
      cosineSimilarity: top ? Number(top.bestCos.toFixed(4)) : 0,
      secondBestDistance: second?.bestDist,
      reason: 'Uso uliopigwa haukulingana na mteja yeyote aliyesajiliwa.',
    };
  }

  if (
    second &&
    second.rec.dto.id !== top.rec.dto.id &&
    second.bestDist <= MAX_FACE_DIST &&
    top.bestDist > 0.45 &&
    second.bestDist - top.bestDist < MIN_AMBIGUITY_GAP
  ) {
    return {
      ok: true,
      matched: false,
      unregistered: false,
      reasonCode: 'ambiguous_match',
      distance: top.bestDist,
      cosineSimilarity: Number(top.bestCos.toFixed(4)),
      secondBestDistance: second.bestDist,
      reason: 'Uso umefanana na akaunti mbili kwa karibu. Sogeza uso kwenye mwanga mzuri na skani tena.',
    };
  }

  const confidencePct = Math.max(75, Math.min(99.5, Number(((1 - top.bestDist) * 108).toFixed(1))));
  const biometricAssertionToken = issueBiometricAssertionToken({
    customerId: top.rec.dto.id,
    mode: 'face',
    confidencePct,
  });

  return {
    ok: true,
    matched: true,
    reasonCode: 'matched',
    customer: top.rec.dto,
    confidencePct,
    distance: Number(top.bestDist.toFixed(4)),
    cosineSimilarity: Number(top.bestCos.toFixed(4)),
    secondBestDistance: second?.bestDist,
    biometricAssertionToken,
  };
}

/**
 * Server-side 1:N / 1:1 Palm Descriptor Verification.
 * Enforces handedness compatibility, dual-subspace (anatomical bones + palmar creases) thresholds, and ambiguity gap check.
 */
export async function verifyPalmProbeServer(
  dbAdmin: any,
  params: {
    descriptor: any;
    handedness?: 'Left' | 'Right' | 'Any';
    customerId?: string;
    targetUid?: string;
    targetPhone?: string;
    terminalId?: string;
    purpose?: string;
    maxDistance?: number;
  }
): Promise<{
  ok: boolean;
  matched: boolean;
  unregistered?: boolean;
  statusCode?: number;
  customer?: WakalaFaceCustomerDTO;
  confidencePct?: number;
  distance?: number;
  cosineSimilarity?: number;
  anatomicalCosine?: number;
  creaseCosine?: number;
  secondBestDistance?: number;
  reasonCode?: 'matched' | 'below_threshold' | 'ambiguous_match' | 'no_enrolled_vectors' | 'legacy_template';
  biometricAssertionToken?: string;
  reason?: string;
}> {
  const probe = sanitizePalmDescriptorServer(params.descriptor);
  if (!probe) {
    return { ok: false, matched: false, statusCode: 400, reason: 'Vipimo vya kiganja (96-d descriptor) si sahihi.' };
  }

  const rlKey = `palm:${String(params.terminalId || params.customerId || params.targetUid || 'global')}`;
  if (!checkBioProbeRateLimit(rlKey, 30)) {
    return {
      ok: false,
      matched: false,
      statusCode: 429,
      reason: 'Majaribio mengi sana ya skani ya kiganja. Subiri dakika 1 kisha jaribu tena.',
    };
  }

  const allRecords = await loadInternalBiometricRecords(dbAdmin);
  const targetCustomerId = String(params.customerId || params.targetUid || '').trim();
  const targetNormPhone = normalizeTzPhoneServer(params.targetPhone);
  const candidates = allRecords.filter((rec) => {
    if (!rec.dto.hasPalmEnrolled) return false;
    if (targetCustomerId && rec.dto.id !== targetCustomerId && rec.dto.uid !== targetCustomerId) return false;
    if (targetNormPhone && rec.dto.normalizedPhone !== targetNormPhone) return false;
    return Boolean(rec.palmDescriptor || (rec.palmTemplates && rec.palmTemplates.length > 0));
  });

  if (candidates.length === 0) {
    return {
      ok: true,
      matched: false,
      unregistered: true,
      reasonCode: 'no_enrolled_vectors',
      reason: 'Kiganja hiki hakijasajiliwa kwenye PapoPay.',
    };
  }

  const v2Candidates = candidates.filter(
    (rec) => !rec.dto.biometricProfile?.modelVersion || rec.dto.biometricProfile.modelVersion === 'mediapipe-hand-96d-v2'
  );
  if (v2Candidates.length === 0) {
    return {
      ok: true,
      matched: false,
      unregistered: false,
      reasonCode: 'legacy_template',
      reason: 'Kiganja kilichopo kilisajiliwa na toleo la zamani. Tafadhali sasisha usajili wa kiganja chako mara moja.',
    };
  }

  const probeHand = params.handedness;
  const perCandidateBest: Array<{
    rec: InternalBiometricRecord;
    bestDist: number;
    bestCosine: number;
    bestAnat: number;
    bestCrease: number;
  }> = [];

  for (const rec of v2Candidates) {
    const vectors: Array<{ vec: number[]; handedness?: 'Left' | 'Right' | 'Any' }> = [];
    if (rec.palmTemplates && rec.palmTemplates.length > 0) {
      for (const t of rec.palmTemplates) {
        vectors.push({ vec: t.descriptor, handedness: t.handedness || rec.palmHandedness });
      }
    }
    if (rec.palmDescriptor) {
      vectors.push({ vec: rec.palmDescriptor, handedness: rec.palmHandedness });
    }

    let bestDist = Infinity;
    let bestCosine = -1;
    let bestAnat = -1;
    let bestCrease = -1;
    for (const item of vectors) {
      // Strictly reject Left vs Right mismatch when both handednesses are explicitly classified
      if (
        probeHand &&
        probeHand !== 'Any' &&
        item.handedness &&
        item.handedness !== 'Any' &&
        probeHand !== item.handedness
      ) {
        continue;
      }
      const d = euclideanDistance(probe, item.vec);
      const c = cosineSimilarity(probe, item.vec);
      const anatC = cosineSimilarity(probe, item.vec, 0, 24);
      const creaseC = cosineSimilarity(probe, item.vec, 24, 96);
      if (d < bestDist || (Math.abs(d - bestDist) < 0.01 && c > bestCosine)) {
        bestDist = d;
        bestCosine = c;
        bestAnat = anatC;
        bestCrease = creaseC;
      }
    }

    if (Number.isFinite(bestDist)) {
      perCandidateBest.push({ rec, bestDist, bestCosine, bestAnat, bestCrease });
    }
  }

  perCandidateBest.sort((a, b) => a.bestDist - b.bestDist || b.bestCosine - a.bestCosine);
  const top = perCandidateBest[0];
  const second = perCandidateBest[1];

  const reqMaxPalm = Number(params.maxDistance);
  const MAX_PALM_DIST = Number.isFinite(reqMaxPalm) ? Math.min(0.72, Math.max(0.45, reqMaxPalm)) : 0.70;
  const MIN_PALM_COSINE = 0.72;
  const MIN_ANAT_COSINE = 0.56;
  const MIN_CREASE_COSINE = 0.62;
  const MIN_PALM_GAP = 0.065;

  if (
    second &&
    second.rec.dto.id !== top?.rec.dto.id &&
    top &&
    top.bestDist > 0.42 &&
    second.bestDist - top.bestDist < MIN_PALM_GAP
  ) {
    return {
      ok: true,
      matched: false,
      unregistered: false,
      reasonCode: 'ambiguous_match',
      distance: top.bestDist,
      cosineSimilarity: Number(top.bestCosine.toFixed(4)),
      anatomicalCosine: Number(top.bestAnat.toFixed(4)),
      creaseCosine: Number(top.bestCrease.toFixed(4)),
      secondBestDistance: second.bestDist,
      reason: 'Kiganja kimefanana na akaunti mbili kwa karibu. Onyesha kiganja wazi kwenye mwanga mzuri na skani tena.',
    };
  }

  if (
    !top ||
    top.bestDist > MAX_PALM_DIST ||
    top.bestCosine < MIN_PALM_COSINE ||
    top.bestAnat < MIN_ANAT_COSINE ||
    top.bestCrease < MIN_CREASE_COSINE
  ) {
    return {
      ok: true,
      matched: false,
      unregistered: true,
      reasonCode: 'below_threshold',
      distance: top?.bestDist,
      cosineSimilarity: top ? Number(top.bestCosine.toFixed(4)) : 0,
      anatomicalCosine: top ? Number(top.bestAnat.toFixed(4)) : 0,
      creaseCosine: top ? Number(top.bestCrease.toFixed(4)) : 0,
      secondBestDistance: second?.bestDist,
      reason: 'Kiganja hiki hakijatambuliwa kuwa cha mteja aliyesajiliwa.',
    };
  }

  const confidencePct = Math.max(80, Math.min(99.6, Number((76 + top.bestCosine * 23.6).toFixed(1))));
  const biometricAssertionToken = issueBiometricAssertionToken({
    customerId: top.rec.dto.id,
    mode: 'palm',
    confidencePct,
  });

  return {
    ok: true,
    matched: true,
    reasonCode: 'matched',
    customer: top.rec.dto,
    confidencePct,
    distance: Number(top.bestDist.toFixed(4)),
    cosineSimilarity: Number(top.bestCosine.toFixed(4)),
    anatomicalCosine: Number(top.bestAnat.toFixed(4)),
    creaseCosine: Number(top.bestCrease.toFixed(4)),
    secondBestDistance: second?.bestDist,
    biometricAssertionToken,
  };
}

export async function upsertWakalaFaceCustomer(
  dbAdmin: any,
  input: any,
  _opts?: { preserveExistingBalance?: boolean; callerUid?: string; isPrivilegedCaller?: boolean }
): Promise<{ ok: boolean; customer?: WakalaFaceCustomerDTO; error?: string }> {
  if (!input || typeof input !== 'object') {
    return { ok: false, error: 'Taarifa za mteja zinahitajika.' };
  }
  const rawId = String(input.uid || input.id || '').trim();
  if (DEMO_CLIENT_IDS.has(rawId)) {
    return { ok: false, error: 'Demo profile haihifadhiwi kwenye kanzidata halisi.' };
  }

  const cleanName = String(input.name || input.fullName || input.displayName || '').trim();
  const cleanPhone = String(input.phone || input.phoneNumber || '').trim();
  const normPhone = normalizeTzPhoneServer(input.normalizedPhone || cleanPhone);

  if (!cleanName || (!normPhone && !rawId)) {
    return { ok: false, error: 'Jina na namba ya simu vinahitajika.' };
  }

  const descriptor = sanitizeDescriptorServer(input.faceDescriptor);
  const templates = sanitizeTemplatesServer(input.faceTemplates);
  const palmDescriptor = sanitizePalmDescriptorServer(input.palmDescriptor);
  const palmTemplates = sanitizePalmTemplatesServer(input.palmTemplates);
  const rawPhotoUrl = String(input.photoUrl || input.facePhotoUrl || '').trim();
  const rawPalmPhotoUrl = String(input.palmPhotoUrl || '').trim();
  const isPalmMode =
    input.enrollMode === 'palm' ||
    (Boolean(palmDescriptor || palmTemplates) && !descriptor && !templates);

  let docId = rawId && !rawId.startsWith('cust_') ? rawId : '';
  let existingData: any = null;

  if (dbAdmin) {
    try {
      if (docId) {
        const snap = await dbAdmin.collection('users').doc(docId).get().catch(() => null);
        if (snap?.exists) existingData = snap.data() || {};
      }
      if (!existingData && normPhone) {
        const variations = Array.from(
          new Set([cleanPhone, normPhone, `+255${normPhone.slice(1)}`, `255${normPhone.slice(1)}`].filter(Boolean))
        );
        const qNorm = await dbAdmin
          .collection('users')
          .where('normalizedPhone', '==', normPhone)
          .limit(1)
          .get()
          .catch(() => null);
        if (qNorm && !qNorm.empty) {
          docId = qNorm.docs[0].id;
          existingData = qNorm.docs[0].data() || {};
        } else if (variations.length > 0) {
          const qPhone = await dbAdmin
            .collection('users')
            .where('phone', 'in', variations.slice(0, 10))
            .limit(1)
            .get()
            .catch(() => null);
          if (qPhone && !qPhone.empty) {
            docId = qPhone.docs[0].id;
            existingData = qPhone.docs[0].data() || {};
          }
        }
      }
    } catch (err) {
      console.warn('[WakalaFaceSync] existing user lookup warning:', err);
    }
  }

  if (!docId) {
    docId = normPhone ? `face_${normPhone}` : `face_${Date.now()}`;
  }

  // If non-privileged caller, require docId === callerUid (users can only enroll themselves)
  if (_opts && !_opts.isPrivilegedCaller && _opts.callerUid && docId !== _opts.callerUid) {
    return { ok: false, error: 'Huruhusiwi kubadilisha uso au kiganja cha akaunti nyingine.' };
  }

  // Preserve existing balance strictly on server; new accounts start at 0
  const preservedBalance = typeof existingData?.walletBalance === 'number' ? existingData.walletBalance : 0;

  // Store PIN safely as scrypt hash ONLY when an explicit valid PIN is provided (never default to '1234')
  let pinFields: { walletPinHash?: string; walletPinSalt?: string; walletPin?: null; pin?: null } = {};
  const hasExistingPin = Boolean(
    existingData?.walletPinHash || existingData?.walletPin || existingData?.pin
  );
  if (!hasExistingPin && input.pin && validatePinFormat(String(input.pin || '')).valid) {
    const hashed = hashTransactionPin(String(input.pin).trim());
    pinFields = {
      walletPinHash: hashed.hash,
      walletPinSalt: hashed.salt,
      walletPin: null,
      pin: null,
    };
  }

  const nowIso = String(input.enrolledAt || new Date().toISOString());
  const willSetFace = Boolean(descriptor || templates || input.hasFaceEnrolled === true);
  const willSetPalm = Boolean(palmDescriptor || palmTemplates || input.hasPalmEnrolled === true || input.enrollMode === 'palm');

  const hasFaceEnrolled = Boolean(existingData?.hasFaceEnrolled || willSetFace);
  const hasPalmEnrolled = Boolean(existingData?.hasPalmEnrolled || willSetPalm);

  const embeddingId = hasFaceEnrolled
    ? String(
        input.embeddingId ||
          input.faceEmbeddingId ||
          existingData?.faceEmbeddingId ||
          `EMB-TZ-${normPhone.slice(-4) || docId.slice(-4)}-${Math.floor(100 + Math.random() * 900)}`
      )
    : existingData?.faceEmbeddingId;

  const palmEmbeddingId = hasPalmEnrolled
    ? String(
        input.palmEmbeddingId ||
          existingData?.palmEmbeddingId ||
          `PALM-TZ-${normPhone.slice(-4) || docId.slice(-4)}-${Math.floor(100 + Math.random() * 900)}`
      )
    : existingData?.palmEmbeddingId;

  const resolvedPhotoUrl =
    rawPhotoUrl && rawPhotoUrl !== DEFAULT_AVATAR
      ? rawPhotoUrl
      : String(existingData?.facePhotoUrl || existingData?.photoURL || DEFAULT_AVATAR);

  const safePhotoUrl =
    resolvedPhotoUrl.startsWith('data:') && resolvedPhotoUrl.length > 520_000
      ? existingData?.facePhotoUrl || DEFAULT_AVATAR
      : resolvedPhotoUrl;

  const safePalmPhotoUrl =
    rawPalmPhotoUrl && !(rawPalmPhotoUrl.startsWith('data:') && rawPalmPhotoUrl.length > 350_000)
      ? rawPalmPhotoUrl
      : existingData?.palmPhotoUrl;

  const existingValidName = existingData
    ? pickValidCustomerName([existingData.fullName, existingData.displayName, existingData.name], '')
    : '';
  const resolvedName = !isInvalidPlaceholderNameServer(cleanName) ? cleanName : existingValidName;
  if (!resolvedName) {
    return { ok: false, error: 'Tafadhali weka jina halisi la mteja.' };
  }

  const existingModelVer = String(existingData?.biometricProfile?.modelVersion || '');
  const resolvedBiometricProfile = isPalmMode
    ? input.biometricProfile || existingData?.biometricProfile
    : existingModelVer.startsWith('mediapipe-hand-')
    ? existingData?.biometricProfile
    : input.biometricProfile || existingData?.biometricProfile;

  // Encrypt face and palm descriptors with AES-256-GCM; merge with previously decrypted if updating one modality
  const prevFaceDec = decryptBiometricPayload<{
    faceDescriptor?: number[];
    faceTemplates?: Array<{ label: string; descriptor: number[] }>;
  }>(existingData?.encryptedFaceBundle);
  const nextFaceDesc = descriptor || prevFaceDec?.faceDescriptor || sanitizeDescriptorServer(existingData?.faceDescriptor);
  const nextFaceTemplates = templates || prevFaceDec?.faceTemplates || sanitizeTemplatesServer(existingData?.faceTemplates);
  const encryptedFaceBundle =
    nextFaceDesc || nextFaceTemplates
      ? encryptBiometricPayload({ faceDescriptor: nextFaceDesc, faceTemplates: nextFaceTemplates })
      : existingData?.encryptedFaceBundle;

  const prevPalmDec = decryptBiometricPayload<{
    palmDescriptor?: number[];
    palmTemplates?: Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }>;
    palmHandedness?: 'Left' | 'Right' | 'Any';
  }>(existingData?.encryptedPalmBundle);
  const nextPalmDesc = palmDescriptor || prevPalmDec?.palmDescriptor || sanitizePalmDescriptorServer(existingData?.palmDescriptor);
  const nextPalmTemplates =
    palmTemplates || prevPalmDec?.palmTemplates || sanitizePalmTemplatesServer(existingData?.palmTemplates);
  const nextHandedness =
    input.palmHandedness || prevPalmDec?.palmHandedness || existingData?.palmHandedness;
  const encryptedPalmBundle =
    nextPalmDesc || nextPalmTemplates
      ? encryptBiometricPayload({
          palmDescriptor: nextPalmDesc,
          palmTemplates: nextPalmTemplates,
          palmHandedness: nextHandedness,
        })
      : existingData?.encryptedPalmBundle;

  const firestorePayload: any = cleanUndefined({
    uid: docId,
    fullName: resolvedName,
    displayName: resolvedName,
    phone: cleanPhone || existingData?.phone || normPhone,
    phoneNumber: cleanPhone || existingData?.phoneNumber || normPhone,
    normalizedPhone: normPhone || existingData?.normalizedPhone,
    hasFaceEnrolled,
    facePhotoUrl: safePhotoUrl,
    faceEmbeddingId: embeddingId,
    encryptedFaceBundle,
    // Purge plaintext vectors when encrypted bundle exists
    ...(encryptedFaceBundle ? { faceDescriptor: null, faceTemplates: null } : {}),
    hasPalmEnrolled,
    palmEmbeddingId,
    encryptedPalmBundle,
    ...(encryptedPalmBundle ? { palmDescriptor: null, palmTemplates: null } : {}),
    palmPhotoUrl: safePalmPhotoUrl,
    palmHandedness: nextHandedness,
    palmRegisteredAt: hasPalmEnrolled
      ? existingData?.palmRegisteredAt || String(input.palmRegisteredAt || nowIso)
      : existingData?.palmRegisteredAt,
    biometricProfile: resolvedBiometricProfile,
    faceDailyLimit: Number(input.dailyLimit || existingData?.faceDailyLimit || 500000),
    faceRegisteredAt: hasFaceEnrolled ? existingData?.faceRegisteredAt || nowIso : existingData?.faceRegisteredAt,
    ...pinFields,
    nidaNumber: input.nidaNumber || existingData?.nidaNumber,
    walletBalance: preservedBalance,
    role: existingData?.role || 'customer',
    createdAt: existingData?.createdAt || new Date(),
    updatedAt: new Date(),
  });

  if (dbAdmin) {
    try {
      await dbAdmin.collection('users').doc(docId).set(firestorePayload, { merge: true });
    } catch (err) {
      console.error('[WakalaFaceSync] Firestore write warning:', err);
    }
  }

  const internalRec = extractInternalBiometricRecord(docId, { ...existingData, ...firestorePayload });
  const mirrorKey = internalRec.dto.normalizedPhone || internalRec.dto.id;
  if (mirrorKey) {
    serverInternalRecords.set(mirrorKey, internalRec);
  }

  const isBioEnrolledNow = Boolean(
    (willSetFace && (descriptor || templates)) || (willSetPalm && (palmDescriptor || palmTemplates))
  );
  const biometricAssertionToken = isBioEnrolledNow
    ? issueBiometricAssertionToken({
        customerId: internalRec.dto.id,
        mode: isPalmMode ? 'palm' : 'face',
        confidencePct: 98,
      })
    : undefined;

  return { ok: true, customer: internalRec.dto, ...(biometricAssertionToken ? { biometricAssertionToken } : {}) };
}

export async function syncLocalFaceCustomersBatch(
  dbAdmin: any,
  records: any[]
): Promise<{ ok: boolean; syncedCount: number; customers: WakalaFaceCustomerDTO[] }> {
  const existing = await listWakalaFaceCustomers(dbAdmin);
  const existingByPhone = new Map<string, WakalaFaceCustomerDTO>();
  for (const c of existing) {
    if (c.normalizedPhone) existingByPhone.set(c.normalizedPhone, c);
    if (c.id) existingByPhone.set(c.id, c);
  }

  let syncedCount = 0;
  for (const rec of Array.isArray(records) ? records.slice(0, 50) : []) {
    if (!rec || typeof rec !== 'object') continue;
    const rawId = String(rec.uid || rec.id || '').trim();
    if (DEMO_CLIENT_IDS.has(rawId)) continue;
    const isFaceEnr = Boolean(rec.isEnrolled ?? rec.hasFaceEnrolled ?? rec.isRegistered);
    const isPalmEnr = Boolean(rec.hasPalmEnrolled);
    if (!isFaceEnr && !isPalmEnr) continue;

    const normPhone = normalizeTzPhoneServer(rec.normalizedPhone || rec.phone || rec.phoneNumber);
    if (!normPhone && !rawId) continue;

    const remoteMatch = (normPhone && existingByPhone.get(normPhone)) || (rawId && existingByPhone.get(rawId));
    const hasLocalDescriptor = Array.isArray(rec.faceDescriptor) && rec.faceDescriptor.length === 128;
    const hasLocalPalm = Array.isArray(rec.palmDescriptor) && rec.palmDescriptor.length === PALM_DESCRIPTOR_LEN;
    const remoteNeedsData =
      !remoteMatch ||
      (isFaceEnr && !remoteMatch.isRegistered) ||
      (hasLocalDescriptor && Number(remoteMatch.faceTemplateCount || 0) === 0) ||
      (isPalmEnr && !remoteMatch.hasPalmEnrolled) ||
      (hasLocalPalm && Number(remoteMatch.palmTemplateCount || 0) === 0);

    if (remoteNeedsData) {
      const res = await upsertWakalaFaceCustomer(dbAdmin, rec, { preserveExistingBalance: true, isPrivilegedCaller: true });
      if (res.ok && res.customer) {
        syncedCount++;
      }
    }
  }

  const updatedList = await listWakalaFaceCustomers(dbAdmin);
  return { ok: true, syncedCount, customers: updatedList };
}

export async function recordWakalaFaceTxServer(
  dbAdmin: any,
  params: {
    customerId: string;
    customerName?: string;
    customerPhone?: string;
    normalizedPhone?: string;
    txId: string;
    type: string;
    typeLabel: string;
    amount: number;
    commission: number;
    customerPin?: string;
    requirePin?: boolean;
    biometricAssertionToken?: string;
    authenticatedCallerUid?: string;
    isPrivilegedWakalaCaller?: boolean;
    wakalaId: string;
    wakalaName: string;
    securityMethod: string;
    faceConfidence?: number;
    extraNote?: string;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  insufficientBalance?: boolean;
  error?: string;
  txId?: string;
  type?: string;
  amount?: number;
  commission?: number;
  privateCustomerNotify?: {
    phone: string;
    name: string;
    newBalance: number;
  };
}> {
  const {
    customerId,
    customerName,
    customerPhone,
    normalizedPhone,
    txId,
    type,
    typeLabel,
    amount,
    commission,
    customerPin,
    requirePin,
    biometricAssertionToken,
    authenticatedCallerUid,
    isPrivilegedWakalaCaller,
    wakalaId,
    wakalaName,
    securityMethod,
    faceConfidence,
    extraNote,
  } = params;

  const amt = Math.round(Number(amount || 0));
  if (!Number.isFinite(amt) || amt <= 0 || amt > 100_000_000) {
    return { ok: false, statusCode: 400, error: 'Kiasi cha muamala si sahihi.' };
  }

  const cleanNorm = normalizeTzPhoneServer(normalizedPhone || customerPhone);
  const commAmt = Math.max(0, Math.round(Number(commission || 0)));
  const isRealCustomer = Boolean(
    customerId && !customerId.startsWith('cust_unreg_') && !DEMO_CLIENT_IDS.has(customerId)
  );
  const isDebit = ['withdraw', 'airtime', 'bill', 'merchant_pos'].includes(type);

  if (!dbAdmin) {
    return { ok: false, statusCode: 503, error: 'Kanzidata haipatikani kwa sasa.' };
  }

  if (!isRealCustomer) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Akaunti ya mteja haijasajiliwa kwenye PapoPay.',
    };
  }

  // Resolve canonical user doc
  let resolvedDocId = customerId;
  try {
    const directSnap = await dbAdmin.collection('users').doc(resolvedDocId).get().catch(() => null);
    if (!directSnap?.exists && cleanNorm) {
      const qNorm = await dbAdmin
        .collection('users')
        .where('normalizedPhone', '==', cleanNorm)
        .limit(1)
        .get()
        .catch(() => null);
      if (qNorm && !qNorm.empty) {
        resolvedDocId = qNorm.docs[0].id;
      }
    }
  } catch {}

  // Require either a valid server-issued Biometric Assertion Token, account owner caller, OR privileged Wakala Direct Phone Deposit
  const isOwnerCaller = Boolean(authenticatedCallerUid && authenticatedCallerUid === resolvedDocId);
  const isDirectPhoneDeposit = Boolean(
    type === 'deposit' && securityMethod === 'Direct Phone Deposit' && isPrivilegedWakalaCaller
  );
  const tokenCheck = verifyBiometricAssertionToken(biometricAssertionToken);
  const tokenMatchesCustomer =
    tokenCheck.valid &&
    (tokenCheck.customerId === resolvedDocId || tokenCheck.customerId === customerId);

  if (!tokenMatchesCustomer && !isOwnerCaller && !isDirectPhoneDeposit) {
    return {
      ok: false,
      statusCode: 403,
      error: tokenCheck.reason || 'Uthibitisho halisi wa uso au kiganja kutoka seva unahitajika.',
    };
  }

  // Read user first for PIN & lockout check (updates failed attempt counter atomically)
  const preUserSnap = await dbAdmin.collection('users').doc(resolvedDocId).get().catch(() => null);
  const preUserData = preUserSnap?.exists ? preUserSnap.data() || {} : {};
  const customerHasPin = Boolean(preUserData.walletPinHash || preUserData.walletPin || preUserData.pin);

  // Enforce PIN strictly on ALL debits, and on biometric deposits whenever required or PIN exists/provided
  if (isDebit || Boolean(requirePin) || Boolean(customerPin) || (type === 'deposit' && customerHasPin && !isDirectPhoneDeposit)) {
    const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, resolvedDocId, String(customerPin || ''));
    if (!pinCheck.ok) {
      if (pinCheck.code === 'PIN_NOT_SET') {
        return {
          ok: false,
          statusCode: 403,
          error: 'Mteja hajaweka PIN ya PapoPay. Mteja aweke PIN kwenye akaunti yake au WhatsApp kwanza.',
        };
      }
      return {
        ok: false,
        statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
        error: pinCheck.error || 'PIN ya muamala si sahihi. Tafadhali jaribu tena.',
      };
    }
  }

  let resolvedNotifyPhone = String(customerPhone || cleanNorm || '').trim();
  let resolvedNotifyName = String(customerName || 'Mteja wa PapoPay').trim();
  let computedNextBalance = 0;
  const todayKey = new Date().toISOString().slice(0, 10);

  try {
    const txOutcome = await dbAdmin.runTransaction(async (tx: any) => {
      const paymentRef = dbAdmin.collection('payments').doc(txId);
      const existingPayment = await tx.get(paymentRef);
      if (existingPayment?.exists && existingPayment.data()?.status === 'completed') {
        return { ok: false as const, statusCode: 409, error: 'Muamala huu tayari umekamilishwa.' };
      }

      const userRef = dbAdmin.collection('users').doc(resolvedDocId);
      const userSnap = await tx.get(userRef);
      if (!userSnap?.exists) {
        return { ok: false as const, statusCode: 404, error: 'Akaunti ya mteja haikupatikana.' };
      }
      const userData = userSnap.data() || {};

      if (userData.walletFrozen || userData.isCardFrozen || userData.status === 'blocked') {
        return {
          ok: false as const,
          statusCode: 403,
          error: 'Akaunti ya mteja imegandishwa kwa sasa. Mteja awasiliane na PapoPay Support.',
        };
      }

      // Enforce daily Face/Palm spend limit on debits
      const dailyLimit = Number(userData.faceDailyLimit || 500000);
      const prevSpentToday =
        userData.bioDailySpentDate === todayKey ? Number(userData.bioDailySpentTzs || 0) : 0;
      if (isDebit && prevSpentToday + amt > dailyLimit) {
        return {
          ok: false as const,
          statusCode: 403,
          error: `Kikomo cha matumizi ya Face/Palm kwa siku (TZS ${dailyLimit.toLocaleString()}) kimefikiwa.`,
        };
      }

      const currentBalance = Number(userData.walletBalance || 0);
      if (isDebit && currentBalance < amt) {
        return {
          ok: false as const,
          statusCode: 402,
          insufficientBalance: true,
          error:
            'Salio la mteja halitoshi kukamilisha muamala huu. Mteja anaweza kuangalia salio lake kwenye PapoPay App au WhatsApp.',
        };
      }

      const nextBalance = type === 'deposit' ? currentBalance + amt : currentBalance - amt;
      const now = new Date();
      const nowMs = Date.now();
      const walletTxType =
        type === 'deposit'
          ? 'WALLET_DEPOSIT'
          : type === 'withdraw'
          ? 'MOBILE_MONEY_WITHDRAWAL'
          : 'MONEY_SENT';
      const direction = type === 'deposit' ? 'credit' : 'debit';

      tx.set(
        userRef,
        cleanUndefined({
          uid: resolvedDocId,
          fullName: userData.fullName || customerName || 'Mteja wa PapoPay',
          displayName: userData.displayName || customerName || 'Mteja wa PapoPay',
          phone: userData.phone || customerPhone || cleanNorm || undefined,
          phoneNumber: userData.phoneNumber || customerPhone || cleanNorm || undefined,
          normalizedPhone: userData.normalizedPhone || cleanNorm || undefined,
          walletBalance: nextBalance,
          ...(isDebit
            ? {
                bioDailySpentDate: todayKey,
                bioDailySpentTzs: prevSpentToday + amt,
              }
            : {}),
          updatedAt: now,
        }),
        { merge: true }
      );

      tx.set(
        paymentRef,
        cleanUndefined({
          txId,
          uid: resolvedDocId,
          customerId: resolvedDocId,
          customerName: userData.fullName || userData.displayName || customerName || 'Mteja wa PapoPay',
          customerPhone: userData.phone || customerPhone || cleanNorm,
          normalizedPhone: userData.normalizedPhone || cleanNorm,
          operation: type,
          typeLabel,
          amount: amt,
          commission: commAmt,
          wakalaId,
          wakalaName,
          securityMethod,
          faceConfidence: faceConfidence ?? tokenCheck.confidencePct ?? null,
          extraNote: extraNote ?? null,
          status: 'completed',
          createdAt: now,
          createdAtMs: nowMs,
        }),
        { merge: true }
      );

      const ledgerRef = dbAdmin.collection('wallet_transactions').doc(txId);
      tx.set(
        ledgerRef,
        cleanUndefined({
          ownerUid: resolvedDocId,
          transactionId: txId,
          refCode: txId,
          type: walletTxType,
          typeLabel,
          title: typeLabel,
          subtitle: `${wakalaName} • ${securityMethod}`,
          direction,
          amount: amt,
          fee: 0,
          balanceAfter: nextBalance,
          status: 'completed',
          paymentMethod:
            String(securityMethod || '').toLowerCase().includes('palm') ||
            String(securityMethod || '').toLowerCase().includes('kiganja')
              ? 'PapoPay PalmPay'
              : 'PapoPay FacePay',
          createdAt: now,
          createdAtMs: nowMs,
        }),
        { merge: true }
      );

      return {
        ok: true as const,
        nextBalance,
        phone: String(userData.phone || userData.phoneNumber || customerPhone || cleanNorm || '').trim(),
        name: String(userData.fullName || userData.displayName || customerName || 'Mteja wa PapoPay').trim(),
      };
    });

    if (!txOutcome.ok) {
      return {
        ok: false,
        statusCode: txOutcome.statusCode,
        insufficientBalance: Boolean((txOutcome as any).insufficientBalance),
        error: txOutcome.error,
      };
    }

    computedNextBalance = txOutcome.nextBalance;
    resolvedNotifyPhone = txOutcome.phone;
    resolvedNotifyName = txOutcome.name;
  } catch (err: any) {
    console.error('[WakalaFaceSync] recordWakalaFaceTxServer transaction error:', err);
    return {
      ok: false,
      statusCode: 500,
      error: err?.message || 'Imeshindikana kukamilisha muamala kwenye seva.',
    };
  }

  return {
    ok: true,
    txId,
    type,
    amount: amt,
    commission: commAmt,
    privateCustomerNotify: {
      phone: resolvedNotifyPhone,
      name: resolvedNotifyName,
      newBalance: computedNextBalance,
    },
  };
}

export function clearWakalaFaceMirrorEntry(uidOrPhone: string): void {
  const cleanId = String(uidOrPhone || '').trim();
  const cleanNorm = normalizeTzPhoneServer(cleanId);
  for (const [key, entry] of serverInternalRecords.entries()) {
    if (
      key === cleanId ||
      (cleanNorm && (key === cleanNorm || entry.dto.normalizedPhone === cleanNorm)) ||
      entry.dto.id === cleanId ||
      entry.dto.uid === cleanId
    ) {
      serverInternalRecords.delete(key);
    }
  }
}

export function updateWakalaFaceMirrorLimit(uidOrPhone: string, dailyLimit: number): void {
  const cleanId = String(uidOrPhone || '').trim();
  const cleanNorm = normalizeTzPhoneServer(cleanId);
  for (const [key, entry] of serverInternalRecords.entries()) {
    if (
      key === cleanId ||
      (cleanNorm && (key === cleanNorm || entry.dto.normalizedPhone === cleanNorm)) ||
      entry.dto.id === cleanId ||
      entry.dto.uid === cleanId
    ) {
      serverInternalRecords.set(key, {
        ...entry,
        dailyLimit,
        dto: { ...entry.dto, dailyLimit },
      });
    }
  }
}
