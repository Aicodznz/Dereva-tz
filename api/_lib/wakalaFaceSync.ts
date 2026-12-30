import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  cleanUndefined,
  firestoreRestSetDoc,
  flushPersistentLedgerStoreNow,
  isFirebaseAdminSdkReady,
  syncInMemoryFirestoreDoc,
} from './getFirestoreDb.js';
import { lookupPinInVault, savePinToVault } from './pinVault.js';
import {
  hashTransactionPin,
  validatePinFormat,
} from './userAuth.js';
import {
  ACTIVATION_MIN_DEPOSIT_TZS,
  assertWalletOnboardingUnlocked,
  isUserWalletActivated,
  normalizeNidaDigits,
  verifyAndConsumePinAttempt,
} from './walletEngine.js';
import { emitInAppNotification } from './portalFinance.js';
import { findAllLinkedWalletUsers } from './papoWalletSettlement.js';
import { getPapoPayTreasurySettings } from './payoutProviders.js';
import {
  computeWakalaCashInBreakdown,
  computeWakalaCashOutBreakdown,
} from '../../src/lib/papopayFees.js';
import {
  FACE_DESCRIPTOR_LENGTH,
  PALM_DESCRIPTOR_LENGTH,
  KIZINGITI_USO,
  KIZINGITI_KIGANJA,
  trySafishaSimu,
  getPhoneLookupVariants,
  trySafishaNida,
  getNidaLookupVariants,
  isValidDescriptorVector,
} from '../../src/lib/registrationValidation.js';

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
  hasNidaSet?: boolean;
  walletActivated?: boolean;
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
  needsRehydration?: boolean;
  source: 'firestore';
}

interface InternalBiometricRecord {
  dto: WakalaFaceCustomerDTO;
  faceDescriptor?: number[];
  faceTemplates?: Array<{ label: string; descriptor: number[] }>;
  palmDescriptor?: number[];
  palmTemplates?: Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }>;
  palmHandedness?: 'Left' | 'Right' | 'Any';
  encryptedFaceBundle?: string;
  encryptedPalmBundle?: string;
  hasUndecryptableFace?: boolean;
  hasUndecryptablePalm?: boolean;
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
const BIO_SECRETS_FILE = path.join(process.cwd(), '.papopay-bio-secrets.json');
const BIO_VAULT_FILE = path.join(process.cwd(), '.papopay-bio-vault.json');

let cachedPersistentSecrets: { aesKeyHex: string; assertionSecretHex: string } | null = null;

function loadOrCreatePersistentBioSecrets(): { aesKeyHex: string; assertionSecretHex: string } {
  if (cachedPersistentSecrets) return cachedPersistentSecrets;
  try {
    if (fs.existsSync(BIO_SECRETS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(BIO_SECRETS_FILE, 'utf8'));
      if (
        parsed &&
        typeof parsed.aesKeyHex === 'string' &&
        parsed.aesKeyHex.length === 64 &&
        typeof parsed.assertionSecretHex === 'string' &&
        parsed.assertionSecretHex.length >= 32
      ) {
        cachedPersistentSecrets = {
          aesKeyHex: parsed.aesKeyHex,
          assertionSecretHex: parsed.assertionSecretHex,
        };
        return cachedPersistentSecrets;
      }
    }
  } catch {}

  const generated = {
    aesKeyHex: crypto.randomBytes(32).toString('hex'),
    assertionSecretHex: crypto.randomBytes(32).toString('hex'),
  };
  cachedPersistentSecrets = generated;
  try {
    fs.writeFileSync(BIO_SECRETS_FILE, JSON.stringify(generated, null, 2), { mode: 0o600 });
  } catch {}
  return generated;
}

let cachedFirebaseRestTarget: { projectId: string; databaseId: string } | null = null;
function getFirebaseRestTarget(): { projectId: string; databaseId: string } | null {
  if (cachedFirebaseRestTarget) return cachedFirebaseRestTarget;
  try {
    const cfgPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (cfg?.projectId) {
        cachedFirebaseRestTarget = {
          projectId: String(cfg.projectId),
          databaseId: String(cfg.firestoreDatabaseId || '(default)'),
        };
        return cachedFirebaseRestTarget;
      }
    }
  } catch {}
  return null;
}

function decodeFirestoreRestValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeFirestoreRestValue);
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreRestDoc(docObj: any): { id: string; data: Record<string, any> } | null {
  if (!docObj || typeof docObj !== 'object' || typeof docObj.name !== 'string') return null;
  const parts = docObj.name.split('/');
  const id = parts[parts.length - 1] || '';
  if (!id) return null;
  const rawFields = docObj.fields || {};
  const data: Record<string, any> = {};
  for (const [k, v] of Object.entries(rawFields)) {
    data[k] = decodeFirestoreRestValue(v);
  }
  return { id, data };
}

async function fetchFirestoreUserDocWithToken(
  docId: string,
  callerIdToken?: string
): Promise<{ id: string; data: Record<string, any> } | null> {
  const token = String(callerIdToken || '').trim();
  const target = getFirebaseRestTarget();
  if (!token || !docId || !target) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}/databases/${encodeURIComponent(target.databaseId)}/documents/users/${encodeURIComponent(docId)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    return decodeFirestoreRestDoc(json);
  } catch {
    return null;
  }
}

async function queryFirestoreUsersWithToken(
  callerIdToken: string | undefined,
  fieldPath: string,
  op: 'EQUAL',
  value: { booleanValue?: boolean; stringValue?: string },
  limitCount = 200
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  const token = String(callerIdToken || '').trim();
  const target = getFirebaseRestTarget();
  if (!token || !target) return [];
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}/databases/${encodeURIComponent(target.databaseId)}/documents:runQuery`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'users' }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op,
              value,
            },
          },
          limit: limitCount,
        },
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return [];
    const rows = await res.json().catch(() => []);
    if (!Array.isArray(rows)) return [];
    const out: Array<{ id: string; data: Record<string, any> }> = [];
    for (const row of rows) {
      if (row?.document) {
        const decoded = decodeFirestoreRestDoc(row.document);
        if (decoded) out.push(decoded);
      }
    }
    return out;
  } catch {
    return [];
  }
}

// Server-side in-memory biometric index backed by encrypted disk vault (vectors stay on server only)
const serverInternalRecords = new Map<string, InternalBiometricRecord>();
let vaultHydrated = false;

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
  if (!raw) {
    return Buffer.from(loadOrCreatePersistentBioSecrets().aesKeyHex, 'hex');
  }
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
  if (!raw) {
    return loadOrCreatePersistentBioSecrets().assertionSecretHex;
  }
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

function persistBioVaultSnapshot(): void {
  try {
    const records: Record<string, any> = {};
    for (const [key, rec] of serverInternalRecords.entries()) {
      const encFace =
        rec.encryptedFaceBundle ||
        (rec.faceDescriptor || rec.faceTemplates
          ? encryptBiometricPayload({ faceDescriptor: rec.faceDescriptor, faceTemplates: rec.faceTemplates })
          : undefined);
      const encPalm =
        rec.encryptedPalmBundle ||
        (rec.palmDescriptor || rec.palmTemplates
          ? encryptBiometricPayload({
              palmDescriptor: rec.palmDescriptor,
              palmTemplates: rec.palmTemplates,
              palmHandedness: rec.palmHandedness,
            })
          : undefined);
      records[key] = {
        dto: rec.dto,
        encryptedFaceBundle: encFace,
        encryptedPalmBundle: encPalm,
        palmHandedness: rec.palmHandedness,
        dailyLimit: rec.dailyLimit,
      };
    }
    fs.writeFileSync(BIO_VAULT_FILE, JSON.stringify({ version: 1, records }), { mode: 0o600 });
  } catch {}
}

function ensureBioVaultHydrated(): void {
  if (vaultHydrated) return;
  vaultHydrated = true;
  try {
    if (!fs.existsSync(BIO_VAULT_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(BIO_VAULT_FILE, 'utf8'));
    const recs = parsed?.records;
    if (!recs || typeof recs !== 'object') return;
    for (const [key, raw] of Object.entries<any>(recs)) {
      if (!raw || !raw.dto) continue;
      const decFace = decryptBiometricPayload<{
        faceDescriptor?: number[];
        faceTemplates?: Array<{ label: string; descriptor: number[] }>;
      }>(raw.encryptedFaceBundle);
      const decPalm = decryptBiometricPayload<{
        palmDescriptor?: number[];
        palmTemplates?: Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }>;
        palmHandedness?: 'Left' | 'Right' | 'Any';
      }>(raw.encryptedPalmBundle);
      const faceDescriptor = sanitizeDescriptorServer(decFace?.faceDescriptor);
      const faceTemplates = sanitizeTemplatesServer(decFace?.faceTemplates);
      const palmDescriptor = sanitizePalmDescriptorServer(decPalm?.palmDescriptor);
      const palmTemplates = sanitizePalmTemplatesServer(decPalm?.palmTemplates);
      const dtoHasFaceRef = Boolean(
        raw.dto.hasFaceEnrolled ||
          raw.dto.isRegistered ||
          raw.dto.enrolledAt ||
          (raw.dto.faceEmbeddingId && raw.dto.faceEmbeddingId !== 'NOT_ENROLLED') ||
          raw.encryptedFaceBundle
      );
      const dtoHasPalmRef = Boolean(
        raw.dto.hasPalmEnrolled ||
          raw.dto.palmRegisteredAt ||
          (raw.dto.palmEmbeddingId && raw.dto.palmEmbeddingId !== 'NOT_ENROLLED') ||
          raw.encryptedPalmBundle
      );
      const hasUndecryptableFace = Boolean(
        dtoHasFaceRef && !faceDescriptor && !(faceTemplates && faceTemplates.length > 0) && raw.encryptedFaceBundle
      );
      const hasUndecryptablePalm = Boolean(
        dtoHasPalmRef && !palmDescriptor && !(palmTemplates && palmTemplates.length > 0) && raw.encryptedPalmBundle
      );
      const hasPortraitPhoto = Boolean(
        raw.dto.photoUrl &&
          raw.dto.photoUrl !== DEFAULT_AVATAR &&
          raw.dto.photoUrl !== raw.dto.palmPhotoUrl
      );
      if (hasUndecryptableFace || hasUndecryptablePalm) {
        console.warn(
          `[BioVault] Undecryptable ${hasUndecryptableFace ? 'face' : ''}${hasUndecryptableFace && hasUndecryptablePalm ? '+' : ''}${hasUndecryptablePalm ? 'palm' : ''} bundle for ${String(raw.dto.id || key).slice(0, 8)}*** (portrait=${hasPortraitPhoto})`
        );
      }
      const hydratedDto: WakalaFaceCustomerDTO = {
        ...raw.dto,
        hasFaceEnrolled: Boolean(raw.dto.hasFaceEnrolled || faceDescriptor || (faceTemplates && faceTemplates.length > 0) || hasUndecryptableFace),
        hasPalmEnrolled: Boolean(raw.dto.hasPalmEnrolled || palmDescriptor || (palmTemplates && palmTemplates.length > 0) || hasUndecryptablePalm),
        isRegistered: Boolean(raw.dto.isRegistered || raw.dto.hasFaceEnrolled || faceDescriptor || (faceTemplates && faceTemplates.length > 0) || hasUndecryptableFace),
        hasAccountButNoFace: !Boolean(raw.dto.isRegistered || raw.dto.hasFaceEnrolled || faceDescriptor || (faceTemplates && faceTemplates.length > 0) || hasUndecryptableFace),
        needsRehydration: Boolean(hasUndecryptableFace && hasPortraitPhoto),
      };
      serverInternalRecords.set(key, {
        dto: hydratedDto,
        faceDescriptor,
        faceTemplates,
        palmDescriptor,
        palmTemplates,
        palmHandedness: decPalm?.palmHandedness || raw.palmHandedness || raw.dto.palmHandedness,
        encryptedFaceBundle: raw.encryptedFaceBundle,
        encryptedPalmBundle: raw.encryptedPalmBundle,
        hasUndecryptableFace,
        hasUndecryptablePalm,
        dailyLimit: Number(raw.dailyLimit || raw.dto.dailyLimit || 500000),
      });
    }
  } catch {}
}

const consumedAssertionTokens = new Map<string, number>();

function pruneConsumedAssertionTokens(now = Date.now()): void {
  if (consumedAssertionTokens.size < 200) return;
  for (const [key, exp] of consumedAssertionTokens.entries()) {
    if (exp <= now) consumedAssertionTokens.delete(key);
  }
}

export function consumeBiometricAssertionToken(token: string | undefined | null): void {
  const clean = String(token || '').trim();
  if (!clean) return;
  const parts = clean.split('.');
  if (parts.length !== 6) return;
  const [customerId, , , expStr, nonce] = parts;
  const exp = Number(expStr);
  if (!customerId || !nonce || !Number.isFinite(exp)) return;
  pruneConsumedAssertionTokens();
  consumedAssertionTokens.set(`${customerId}.${nonce}`, exp);
}

export function issueBiometricAssertionToken(params: {
  customerId: string;
  mode: 'face' | 'palm';
  confidencePct: number;
  ttlMs?: number;
}): string {
  const exp = Date.now() + Math.max(60_000, params.ttlMs || 2 * 60 * 1000);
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
  const usedExp = consumedAssertionTokens.get(`${customerId}.${nonce}`);
  if (usedExp && usedExp > Date.now()) {
    return { valid: false, reason: 'Uthibitisho huu wa uso/kiganja tayari umetumika. Tafadhali skani tena.' };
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
    .filter((t) => t && typeof t === 'object' && isValidDescriptorVector(t.descriptor, FACE_DESCRIPTOR_LENGTH))
    .map((t) => ({
      label: String(t.label || 'frontal'),
      descriptor: t.descriptor.map((v: any) => Number(v)),
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeDescriptorServer(raw: any): number[] | undefined {
  if (!isValidDescriptorVector(raw, FACE_DESCRIPTOR_LENGTH)) return undefined;
  return raw.map((v: any) => Number(v));
}

function sanitizePalmDescriptorServer(raw: any): number[] | undefined {
  if (!isValidDescriptorVector(raw, PALM_DESCRIPTOR_LENGTH)) return undefined;
  return raw.map((v: any) => Number(v));
}

function sanitizePalmTemplatesServer(
  raw: any
): Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter((t) => t && typeof t === 'object' && isValidDescriptorVector(t.descriptor, PALM_DESCRIPTOR_LENGTH))
    .map((t) => ({
      label: String(t.label || 'open_palm'),
      descriptor: t.descriptor.map((v: any) => Number(v)),
      ...(t.handedness === 'Left' || t.handedness === 'Right' || t.handedness === 'Any'
        ? { handedness: t.handedness as 'Left' | 'Right' | 'Any' }
        : {}),
    }));
  return cleaned.length > 0 ? cleaned : undefined;
}

function extractInternalBiometricRecord(docId: string, data: any): InternalBiometricRecord {
  const phone = String(data.phone || data.phoneNumber || '').trim();
  const norm = normalizeTzPhoneServer(data.normalizedPhone || phone);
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
  const docFaceEmbId = String(data.faceEmbeddingId || '').trim();
  const docPalmEmbId = String(data.palmEmbeddingId || '').trim();
  const hasFace = Boolean(
    data.hasFaceEnrolled ||
      faceDescriptor ||
      (faceTemplates && faceTemplates.length > 0) ||
      data.encryptedFaceBundle ||
      data.faceRegisteredAt ||
      (docFaceEmbId && docFaceEmbId !== 'NOT_ENROLLED')
  );
  const hasPalm = Boolean(
    data.hasPalmEnrolled ||
      palmDescriptor ||
      (palmTemplates && palmTemplates.length > 0) ||
      data.encryptedPalmBundle ||
      data.palmRegisteredAt ||
      (docPalmEmbId && docPalmEmbId !== 'NOT_ENROLLED')
  );
  const hasUndecryptableFace = Boolean(
    hasFace && !faceDescriptor && !(faceTemplates && faceTemplates.length > 0) && data.encryptedFaceBundle
  );
  const hasUndecryptablePalm = Boolean(
    hasPalm && !palmDescriptor && !(palmTemplates && palmTemplates.length > 0) && data.encryptedPalmBundle
  );
  const resolvedFacePhotoUrl = String(data.facePhotoUrl || data.photoURL || '').trim();
  const resolvedPhotoUrl = String(data.facePhotoUrl || data.palmPhotoUrl || data.photoURL || DEFAULT_AVATAR);
  const needsRehydration = Boolean(
    hasUndecryptableFace &&
      resolvedFacePhotoUrl &&
      resolvedFacePhotoUrl !== DEFAULT_AVATAR
  );
  const handedness =
    decPalm?.palmHandedness ||
    (data.palmHandedness === 'Left' || data.palmHandedness === 'Right' || data.palmHandedness === 'Any'
      ? data.palmHandedness
      : undefined);

  const dailyLimit = Number(data.faceDailyLimit || 500000);
  const todayKey = new Date().toISOString().slice(0, 10);
  const dailySpentToday =
    data.bioDailySpentDate === todayKey ? Math.max(0, Number(data.bioDailySpentTzs || 0)) : 0;
  const remainingDailyLimit = Math.max(0, dailyLimit - dailySpentToday);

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
    photoUrl: resolvedPhotoUrl,
    isRegistered: hasFace,
    hasAccountButNoFace: !hasFace,
    hasPinSet,
    nidaNumber: data.nidaNumber ? String(data.nidaNumber) : undefined,
    hasNidaSet: Boolean(data.nidaNumber && String(data.nidaNumber).replace(/\D/g, '').length >= 20),
    walletActivated: isUserWalletActivated(data),
    dailyLimit,
    dailySpentToday,
    remainingDailyLimit,
    enrolledAt: data.faceRegisteredAt
      ? String(data.faceRegisteredAt)
      : data.palmRegisteredAt
      ? String(data.palmRegisteredAt)
      : undefined,
    biometricBlocked: Boolean(data.biometricBlocked),
    biometricBlockedAt: data.biometricBlockedAt ? String(data.biometricBlockedAt) : undefined,
    biometricBlockedReason: data.biometricBlockedReason ? String(data.biometricBlockedReason) : undefined,
    enrolledByWakalaUid: data.enrolledByWakalaUid ? String(data.enrolledByWakalaUid) : undefined,
    enrolledByWakalaName: data.enrolledByWakalaName ? String(data.enrolledByWakalaName) : undefined,
    enrolledAtStationId: data.enrolledAtStationId ? String(data.enrolledAtStationId) : undefined,
    needsRehydration,
    source: 'firestore',
  };

  return {
    dto,
    faceDescriptor,
    faceTemplates,
    palmDescriptor,
    palmTemplates,
    palmHandedness: handedness,
    encryptedFaceBundle: typeof data.encryptedFaceBundle === 'string' ? data.encryptedFaceBundle : undefined,
    encryptedPalmBundle: typeof data.encryptedPalmBundle === 'string' ? data.encryptedPalmBundle : undefined,
    hasUndecryptableFace,
    hasUndecryptablePalm,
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
    biometricBlocked: Boolean(next.biometricBlocked ?? prev.biometricBlocked),
    biometricBlockedAt: next.biometricBlockedAt || prev.biometricBlockedAt,
    biometricBlockedReason: next.biometricBlockedReason || prev.biometricBlockedReason,
    enrolledByWakalaUid: next.enrolledByWakalaUid || prev.enrolledByWakalaUid,
    enrolledByWakalaName: next.enrolledByWakalaName || prev.enrolledByWakalaName,
    enrolledAtStationId: next.enrolledAtStationId || prev.enrolledAtStationId,
    needsRehydration: Boolean(next.needsRehydration || prev.needsRehydration),
  };
}

async function loadInternalBiometricRecords(
  dbAdmin: any,
  opts?: { callerUid?: string; callerIdToken?: string }
): Promise<InternalBiometricRecord[]> {
  ensureBioVaultHydrated();
  const byKey = new Map<string, InternalBiometricRecord>();

  const isLegacySyntheticUid = (id: string | undefined) =>
    !id || id.startsWith('face_') || id.startsWith('meta-whatsapp-') || id.startsWith('web-');

  const put = (rec: InternalBiometricRecord) => {
    if (!rec?.dto || DEMO_CLIENT_IDS.has(rec.dto.id)) return;
    let key = rec.dto.normalizedPhone || rec.dto.uid || rec.dto.id;
    if (!key) return;
    let prev = byKey.get(key);
    // Strictly isolate two distinct real Auth UIDs even if they share a phone number
    if (
      prev &&
      !isLegacySyntheticUid(prev.dto.uid) &&
      !isLegacySyntheticUid(rec.dto.uid) &&
      prev.dto.uid !== rec.dto.uid
    ) {
      key = rec.dto.uid || rec.dto.id;
      if (!key) return;
      prev = byKey.get(key);
    }
    if (!prev) {
      byKey.set(key, rec);
      return;
    }
    const faceDescriptor = rec.faceDescriptor || prev.faceDescriptor;
    const faceTemplates = rec.faceTemplates || prev.faceTemplates;
    const palmDescriptor = rec.palmDescriptor || prev.palmDescriptor;
    const palmTemplates = rec.palmTemplates || prev.palmTemplates;
    const hasDecryptedFace = Boolean(faceDescriptor || faceTemplates?.length);
    const hasDecryptedPalm = Boolean(palmDescriptor || palmTemplates?.length);
    const mergedDto = mergeDTO(prev.dto, rec.dto);
    if (hasDecryptedFace) {
      mergedDto.needsRehydration = false;
    }
    byKey.set(key, {
      dto: mergedDto,
      faceDescriptor,
      faceTemplates,
      palmDescriptor,
      palmTemplates,
      palmHandedness: rec.palmHandedness || prev.palmHandedness,
      encryptedFaceBundle: rec.encryptedFaceBundle || prev.encryptedFaceBundle,
      encryptedPalmBundle: rec.encryptedPalmBundle || prev.encryptedPalmBundle,
      hasUndecryptableFace: hasDecryptedFace
        ? false
        : Boolean(rec.hasUndecryptableFace || prev.hasUndecryptableFace),
      hasUndecryptablePalm: hasDecryptedPalm
        ? false
        : Boolean(rec.hasUndecryptablePalm || prev.hasUndecryptablePalm),
      dailyLimit: rec.dailyLimit || prev.dailyLimit,
    });
  };

  for (const cached of serverInternalRecords.values()) {
    put(cached);
  }

  let vaultDirty = false;
  const ingestRawDoc = (docId: string, data: Record<string, any>, requireBio = false) => {
    if (data?.biometricDeleted === true) {
      return;
    }
    const rec = extractInternalBiometricRecord(docId, data);
    if (
      requireBio &&
      !rec.dto.phone &&
      rec.dto.name === 'Mteja wa PapoPay' &&
      !rec.dto.isRegistered &&
      !rec.dto.hasPalmEnrolled
    ) {
      return;
    }
    if (rec.dto.phone || rec.dto.name !== 'Mteja wa PapoPay' || rec.dto.isRegistered || rec.dto.hasPalmEnrolled) {
      put(rec);
      const key = rec.dto.normalizedPhone || rec.dto.id;
      if (
        key &&
        (rec.faceDescriptor ||
          (rec.faceTemplates && rec.faceTemplates.length > 0) ||
          rec.palmDescriptor ||
          (rec.palmTemplates && rec.palmTemplates.length > 0))
      ) {
        const merged = byKey.get(key) || rec;
        serverInternalRecords.set(key, merged);
        vaultDirty = true;
      }
    }
  };

  if (dbAdmin && isFirebaseAdminSdkReady()) {
    try {
      const [faceSnap, palmSnap, custSnap] = await Promise.all([
        dbAdmin.collection('users').where('hasFaceEnrolled', '==', true).limit(250).get().catch(() => null),
        dbAdmin.collection('users').where('hasPalmEnrolled', '==', true).limit(250).get().catch(() => null),
        dbAdmin.collection('users').where('role', '==', 'customer').limit(150).get().catch(() => null),
      ]);

      const ingestSnap = (snap: any, requireBio = false) => {
        if (!snap || snap.empty) return;
        for (const d of snap.docs) {
          ingestRawDoc(d.id, d.data() || {}, requireBio);
        }
      };

      ingestSnap(faceSnap, false);
      ingestSnap(palmSnap, false);
      ingestSnap(custSnap, true);
    } catch (err) {
      console.warn('[WakalaFaceSync] loadInternalBiometricRecords warning:', err);
    }
  } else if (opts?.callerIdToken) {
    // When Admin SDK is absent, use the caller's verified Firebase ID Token over Firestore REST
    // (always reads caller's own /users/{callerUid} doc, and queries collections if role rules permit).
    try {
      const [selfDoc, faceDocs, palmDocs, custDocs] = await Promise.all([
        opts.callerUid ? fetchFirestoreUserDocWithToken(opts.callerUid, opts.callerIdToken) : Promise.resolve(null),
        queryFirestoreUsersWithToken(opts.callerIdToken, 'hasFaceEnrolled', 'EQUAL', { booleanValue: true }, 250),
        queryFirestoreUsersWithToken(opts.callerIdToken, 'hasPalmEnrolled', 'EQUAL', { booleanValue: true }, 250),
        queryFirestoreUsersWithToken(opts.callerIdToken, 'role', 'EQUAL', { stringValue: 'customer' }, 150),
      ]);
      if (selfDoc) ingestRawDoc(selfDoc.id, selfDoc.data, false);
      for (const d of faceDocs) ingestRawDoc(d.id, d.data, false);
      for (const d of palmDocs) ingestRawDoc(d.id, d.data, false);
      for (const d of custDocs) ingestRawDoc(d.id, d.data, true);
    } catch {}
  }

  if (vaultDirty) {
    persistBioVaultSnapshot();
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
  dbAdmin: any,
  opts?: { callerUid?: string; callerIdToken?: string }
): Promise<WakalaFaceCustomerDTO[]> {
  const internal = await loadInternalBiometricRecords(dbAdmin, opts);
  return internal.map((r) => r.dto);
}

export async function getMyBiometricStatus(
  dbAdmin: any,
  uid: string,
  callerIdToken?: string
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
  if (!uid) {
    return { ok: false, hasFaceEnrolled: false, hasPalmEnrolled: false, dailyLimit: 500000, hasPinSet: false };
  }
  ensureBioVaultHydrated();

  let data: Record<string, any> = {};
  if (dbAdmin && isFirebaseAdminSdkReady()) {
    const snap = await dbAdmin.collection('users').doc(uid).get().catch(() => null);
    if (snap?.exists) data = snap.data() || {};
  } else if (callerIdToken) {
    const restDoc = await fetchFirestoreUserDocWithToken(uid, callerIdToken);
    if (restDoc) {
      data = restDoc.data;
      // Hydrate server biometric vault from Firestore so duplicate checks & Wakala terminals recognize this user
      if (!data.biometricDeleted) {
        const extracted = extractInternalBiometricRecord(uid, data);
        const key = extracted.dto.normalizedPhone || extracted.dto.id;
        if (
          key &&
          (extracted.faceDescriptor ||
            (extracted.faceTemplates && extracted.faceTemplates.length > 0) ||
            extracted.palmDescriptor ||
            (extracted.palmTemplates && extracted.palmTemplates.length > 0))
        ) {
          serverInternalRecords.set(key, extracted);
          persistBioVaultSnapshot();
        }
      }
    }
  }

  const isDeleted = data.biometricDeleted === true;
  const docNormPhone = normalizeTzPhoneServer(data.normalizedPhone || data.phone || data.phoneNumber || '');

  // Also check phone-linked docs (face_*, meta-whatsapp-*, web-*) so PIN & biometrics are never hidden by split docs
  let linkedHasPin = false;
  let linkedHasFace = false;
  let linkedHasPalm = false;
  if (dbAdmin) {
    try {
      const linked = await findAllLinkedWalletUsers(dbAdmin, {
        uid,
        phone: docNormPhone || undefined,
        callerIdToken,
      });
      if (linked) {
        for (const cand of linked.candidates.values()) {
          if (cand?.walletPinHash || cand?.walletPin || cand?.pin) linkedHasPin = true;
          if (!isDeleted && cand?.biometricDeleted !== true) {
            if (cand?.hasFaceEnrolled || cand?.encryptedFaceBundle || cand?.faceRegisteredAt) linkedHasFace = true;
            if (cand?.hasPalmEnrolled || cand?.encryptedPalmBundle || cand?.palmRegisteredAt) linkedHasPalm = true;
          }
        }
      }
    } catch {}
  }

  // Merge with local encrypted server vault if present (match by uid OR normalized phone for Wakala-enrolled users)
  let vaultMatch: InternalBiometricRecord | undefined;
  if (!isDeleted) {
    for (const rec of serverInternalRecords.values()) {
      if (rec.dto.id === uid || rec.dto.uid === uid) {
        vaultMatch = rec;
        break;
      }
      if (docNormPhone && rec.dto.normalizedPhone && rec.dto.normalizedPhone === docNormPhone) {
        vaultMatch = rec;
      }
    }
  }

  const docFaceEmbId = data.faceEmbeddingId ? String(data.faceEmbeddingId) : '';
  const docPalmEmbId = data.palmEmbeddingId ? String(data.palmEmbeddingId) : '';
  const hasFaceFromDoc = !isDeleted && Boolean(
    data.hasFaceEnrolled ||
      sanitizeDescriptorServer(data.faceDescriptor) ||
      sanitizeTemplatesServer(data.faceTemplates) ||
      data.encryptedFaceBundle ||
      data.faceRegisteredAt ||
      (docFaceEmbId && docFaceEmbId !== 'NOT_ENROLLED') ||
      linkedHasFace
  );
  const hasPalmFromDoc = !isDeleted && Boolean(
    data.hasPalmEnrolled ||
      sanitizePalmDescriptorServer(data.palmDescriptor) ||
      sanitizePalmTemplatesServer(data.palmTemplates) ||
      data.encryptedPalmBundle ||
      data.palmRegisteredAt ||
      (docPalmEmbId && docPalmEmbId !== 'NOT_ENROLLED') ||
      linkedHasPalm
  );
  const serverHasFaceVectors = Boolean(
    vaultMatch?.faceDescriptor || (vaultMatch?.faceTemplates && vaultMatch.faceTemplates.length > 0)
  );
  const vaultFacePhotoUrl =
    vaultMatch?.dto?.photoUrl &&
    vaultMatch.dto.photoUrl !== DEFAULT_AVATAR &&
    vaultMatch.dto.photoUrl !== vaultMatch?.dto?.palmPhotoUrl
      ? String(vaultMatch.dto.photoUrl).trim()
      : '';
  const refPhotoUrl = String(data.facePhotoUrl || vaultFacePhotoUrl || '').trim();
  const needsVaultHydration = Boolean(
    ((hasFaceFromDoc || vaultMatch?.dto?.hasFaceEnrolled) && !serverHasFaceVectors && refPhotoUrl && refPhotoUrl !== DEFAULT_AVATAR) ||
      vaultMatch?.hasUndecryptableFace
  );

  return {
    ok: true,
    hasFaceEnrolled: !isDeleted && Boolean(hasFaceFromDoc || vaultMatch?.dto?.hasFaceEnrolled),
    hasPalmEnrolled: !isDeleted && Boolean(hasPalmFromDoc || vaultMatch?.dto?.hasPalmEnrolled),
    faceEmbeddingId: data.faceEmbeddingId
      ? String(data.faceEmbeddingId)
      : vaultMatch?.dto?.faceEmbeddingId !== 'NOT_ENROLLED'
      ? vaultMatch?.dto?.faceEmbeddingId
      : undefined,
    palmEmbeddingId: data.palmEmbeddingId ? String(data.palmEmbeddingId) : vaultMatch?.dto?.palmEmbeddingId,
    palmHandedness: data.palmHandedness || vaultMatch?.dto?.palmHandedness || undefined,
    dailyLimit: Number(data.faceDailyLimit || vaultMatch?.dailyLimit || 500000),
    hasPinSet: Boolean(data.walletPinHash || data.walletPin || data.pin || vaultMatch?.dto?.hasPinSet || linkedHasPin),
    faceRegisteredAt: data.faceRegisteredAt ? String(data.faceRegisteredAt) : vaultMatch?.dto?.enrolledAt,
    palmRegisteredAt: data.palmRegisteredAt ? String(data.palmRegisteredAt) : vaultMatch?.dto?.palmRegisteredAt,
    ...(needsVaultHydration
      ? {
          needsVaultHydration: true,
          ...(refPhotoUrl && refPhotoUrl !== DEFAULT_AVATAR ? { rehydrationPhotoUrl: refPhotoUrl } : {}),
        }
      : {}),
  };
}

export function checkPhoneOrNidaInBioVault(
  rawPhone: string,
  rawNida: string,
  excludeUid?: string
): { phoneExists: boolean; hasBiometric: boolean; nidaExists: boolean } {
  ensureBioVaultHydrated();
  const normPhone = normalizeTzPhoneServer(rawPhone);
  const canonicalPhone = trySafishaSimu(rawPhone);
  const cleanNida = normalizeNidaDigits(rawNida);
  const cleanExcludeUid = String(excludeUid || '').trim();
  let phoneExists = false;
  let hasBiometric = false;
  let nidaExists = false;

  for (const rec of serverInternalRecords.values()) {
    if (cleanExcludeUid && (rec.dto.id === cleanExcludeUid || rec.dto.uid === cleanExcludeUid)) {
      continue;
    }
    const recCanonical = trySafishaSimu(rec.dto.normalizedPhone || rec.dto.phone);
    const samePhone =
      (canonicalPhone && recCanonical && recCanonical === canonicalPhone) ||
      (normPhone && rec.dto.normalizedPhone === normPhone);
    if (samePhone) {
      phoneExists = true;
      if (rec.dto.hasFaceEnrolled || rec.dto.hasPalmEnrolled) {
        hasBiometric = true;
      }
    }
    if (cleanNida.length === 20 && rec.dto.nidaNumber && normalizeNidaDigits(rec.dto.nidaNumber) === cleanNida) {
      nidaExists = true;
    }
  }

  return { phoneExists, hasBiometric, nidaExists };
}

/**
 * Checks phone (canonical `255` + `[67]\d{8}` plus legacy variants) and 20-digit NIDA (ignoring hyphens)
 * across atomic lock docs (`simu/`, `nida/`), `users` collection, and the encrypted bio-vault.
 */
export async function checkPhoneAndNidaAvailableServer(
  dbAdmin: any,
  params: { phone?: string; nidaNumber?: string; excludeUid?: string }
): Promise<{
  ok: boolean;
  invalidReason?: string;
  canonicalPhone?: string;
  cleanNida?: string;
  phoneExists: boolean;
  nidaExists: boolean;
  hasBiometric: boolean;
  message: string;
}> {
  const rawPhone = String(params.phone || '').trim();
  const rawNida = String(params.nidaNumber || '').trim();
  const excludeUid = String(params.excludeUid || '').trim();

  const canonicalPhone = rawPhone ? trySafishaSimu(rawPhone) : null;
  if (rawPhone && !canonicalPhone) {
    return {
      ok: false,
      invalidReason: 'invalid_phone',
      phoneExists: false,
      nidaExists: false,
      hasBiometric: false,
      message: 'Namba ya simu si sahihi',
    };
  }

  const cleanNida = rawNida ? trySafishaNida(rawNida) : null;
  if (rawNida && !cleanNida) {
    return {
      ok: false,
      invalidReason: 'invalid_nida',
      canonicalPhone: canonicalPhone || undefined,
      phoneExists: false,
      nidaExists: false,
      hasBiometric: false,
      message: 'Namba ya NIDA lazima iwe na tarakimu 20',
    };
  }

  let phoneExists = false;
  let nidaExists = false;
  let hasBiometric = false;

  const isForeignDoc = (id: string, data?: any) => {
    if (!id) return false;
    if (excludeUid && (id === excludeUid || data?.uid === excludeUid)) return false;
    return true;
  };

  if (dbAdmin) {
    // 1. Check dedicated atomic lock docs first: simu/{255...} and nida/{20 digits}
    const [simuLockSnap, nidaLockSnap] = await Promise.all([
      canonicalPhone ? dbAdmin.collection('simu').doc(canonicalPhone).get().catch(() => null) : Promise.resolve(null),
      cleanNida ? dbAdmin.collection('nida').doc(cleanNida).get().catch(() => null) : Promise.resolve(null),
    ]);

    if (simuLockSnap?.exists) {
      const ownerId = String(simuLockSnap.data()?.id || '');
      if (!excludeUid || ownerId !== excludeUid) {
        phoneExists = true;
      }
    }
    if (nidaLockSnap?.exists) {
      const ownerId = String(nidaLockSnap.data()?.id || '');
      if (!excludeUid || ownerId !== excludeUid) {
        nidaExists = true;
      }
    }

    // 2. Backwards-compatible lookup across legacy users docs (07..., 2557..., +2557..., and dashed NIDA)
    if (canonicalPhone && !phoneExists) {
      const variants = getPhoneLookupVariants(canonicalPhone);
      const last9 = canonicalPhone.slice(3);
      const [qNorm, qPhone, qPhoneNum] = await Promise.all([
        dbAdmin.collection('users').where('normalizedPhone', 'in', [`0${last9}`, canonicalPhone]).limit(5).get().catch(() => null),
        dbAdmin.collection('users').where('phone', 'in', variants).limit(5).get().catch(() => null),
        dbAdmin.collection('users').where('phoneNumber', 'in', variants).limit(5).get().catch(() => null),
      ]);
      const matched = [...(qNorm?.docs || []), ...(qPhone?.docs || []), ...(qPhoneNum?.docs || [])].filter((d: any) =>
        isForeignDoc(d.id, d.data?.())
      );
      if (matched.length > 0) {
        phoneExists = true;
        hasBiometric = matched.some((d: any) => {
          const ud = d.data?.() || {};
          return Boolean(ud.hasFaceEnrolled || ud.hasPalmEnrolled || ud.encryptedFaceBundle || ud.encryptedPalmBundle);
        });
      }
    }

    if (cleanNida && !nidaExists) {
      const nidaVariants = getNidaLookupVariants(cleanNida);
      const qNida = await dbAdmin
        .collection('users')
        .where('nidaNumber', 'in', nidaVariants.length > 0 ? nidaVariants : [cleanNida])
        .limit(5)
        .get()
        .catch(() => null);
      const foreignNidaDocs = (qNida?.docs || []).filter((d: any) => isForeignDoc(d.id, d.data?.()));
      if (foreignNidaDocs.length > 0) {
        nidaExists = true;
      }
    }
  }

  // 3. Also check encrypted bio-vault fallback (in case Admin SDK is absent)
  if ((!phoneExists || !nidaExists) && (canonicalPhone || cleanNida)) {
    const vaultCheck = checkPhoneOrNidaInBioVault(canonicalPhone || rawPhone, cleanNida || rawNida, excludeUid);
    if (!phoneExists && vaultCheck.phoneExists) {
      phoneExists = true;
      hasBiometric = hasBiometric || vaultCheck.hasBiometric;
    }
    if (!nidaExists && vaultCheck.nidaExists) {
      nidaExists = true;
    }
  }

  const message =
    phoneExists && nidaExists
      ? 'Namba ya simu na namba ya NIDA zimeshasajiliwa'
      : phoneExists
      ? 'Namba ya simu imeshasajiliwa'
      : nidaExists
      ? 'Namba ya NIDA imeshasajiliwa'
      : '';

  return {
    ok: true,
    canonicalPhone: canonicalPhone || undefined,
    cleanNida: cleanNida || undefined,
    phoneExists,
    nidaExists,
    hasBiometric,
    message,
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
    alternateDescriptor?: any;
    customerId?: string;
    targetUid?: string;
    targetPhone?: string;
    excludeUid?: string;
    excludePhone?: string;
    terminalId?: string;
    purpose?: string;
    maxDistance?: number;
    callerUid?: string;
    callerIdToken?: string;
  }
): Promise<{
  ok: boolean;
  matched: boolean;
  unregistered?: boolean;
  checkedCount?: number;
  statusCode?: number;
  customer?: WakalaFaceCustomerDTO;
  confidencePct?: number;
  distance?: number;
  cosineSimilarity?: number;
  secondBestDistance?: number;
  reasonCode?: 'matched' | 'below_threshold' | 'ambiguous_match' | 'no_enrolled_vectors' | 'needs_reenroll' | 'biometric_blocked';
  biometricAssertionToken?: string;
  hasUndecryptableRecords?: boolean;
  reason?: string;
}> {
  const rawProbe = sanitizeDescriptorServer(params.descriptor);
  if (!rawProbe) {
    return { ok: false, matched: false, statusCode: 400, reason: 'Vipimo vya uso (128-d descriptor) si sahihi.' };
  }
  const probe = l2NormalizeServer(rawProbe);
  const rawAltProbe = sanitizeDescriptorServer(params.alternateDescriptor);
  const probeVectors = rawAltProbe ? [probe, l2NormalizeServer(rawAltProbe)] : [probe];

  const rlKey = `face:${String(params.terminalId || params.customerId || params.targetUid || params.callerUid || 'global')}`;
  if (!checkBioProbeRateLimit(rlKey, 30)) {
    return {
      ok: false,
      matched: false,
      statusCode: 429,
      reason: 'Majaribio mengi sana ya skani ya uso. Subiri dakika 1 kisha jaribu tena.',
    };
  }

  const allRecords = await loadInternalBiometricRecords(dbAdmin, {
    callerUid: params.callerUid,
    callerIdToken: params.callerIdToken,
  });
  const targetCustomerId = String(params.customerId || params.targetUid || '').trim();
  const targetNormPhone = normalizeTzPhoneServer(params.targetPhone);
  const excludeUid = String(params.excludeUid || '').trim();
  const excludeNormPhone = normalizeTzPhoneServer(params.excludePhone);
  const candidates = allRecords.filter((rec) => {
    if (!rec.dto.hasFaceEnrolled) return false;
    if (excludeUid && (rec.dto.id === excludeUid || rec.dto.uid === excludeUid)) return false;
    if (excludeNormPhone && rec.dto.normalizedPhone && rec.dto.normalizedPhone === excludeNormPhone) return false;
    if (targetCustomerId && rec.dto.id !== targetCustomerId && rec.dto.uid !== targetCustomerId) return false;
    if (targetNormPhone && rec.dto.normalizedPhone !== targetNormPhone) return false;
    return Boolean(rec.faceDescriptor || (rec.faceTemplates && rec.faceTemplates.length > 0));
  });

  if (candidates.length === 0) {
    const needsReenrollRec = allRecords.find((rec) => {
      if (!rec.hasUndecryptableFace) return false;
      if (excludeUid && (rec.dto.id === excludeUid || rec.dto.uid === excludeUid)) return false;
      if (excludeNormPhone && rec.dto.normalizedPhone && rec.dto.normalizedPhone === excludeNormPhone) return false;
      if (targetCustomerId && rec.dto.id !== targetCustomerId && rec.dto.uid !== targetCustomerId) return false;
      if (targetNormPhone && rec.dto.normalizedPhone !== targetNormPhone) return false;
      return true;
    });
    if (needsReenrollRec) {
      return {
        ok: true,
        matched: false,
        unregistered: false,
        checkedCount: 0,
        reasonCode: 'needs_reenroll',
        reason: 'Usajili wako wa uso ulihifadhiwa na ufunguo wa zamani. Tafadhali fanya usajili mpya wa uso mara moja kwenye Wasifu au Wakala.',
      };
    }
    return {
      ok: true,
      matched: false,
      unregistered: true,
      checkedCount: 0,
      reasonCode: 'no_enrolled_vectors',
      reason: 'Uso huu haujasajiliwa kwenye PapoPay.',
    };
  }

  const perCandidateBest: Array<{
    rec: InternalBiometricRecord;
    bestDist: number;
    bestCos: number;
    centroidDist: number;
  }> = [];
  for (const rec of candidates) {
    const vectors: number[][] = [];
    const normCentroid = rec.faceDescriptor ? l2NormalizeServer(rec.faceDescriptor) : null;
    if (normCentroid) vectors.push(normCentroid);
    if (rec.faceTemplates) {
      for (const t of rec.faceTemplates) vectors.push(l2NormalizeServer(t.descriptor));
    }
    let bestDist = Infinity;
    let bestCos = -1;
    let bestCentroidDist = Infinity;
    for (const p of probeVectors) {
      for (const v of vectors) {
        const dist = euclideanDistance(p, v);
        const cos = cosineSimilarity(p, v);
        if (dist < bestDist || (Math.abs(dist - bestDist) < 0.005 && cos > bestCos)) {
          bestDist = dist;
          bestCos = cos;
        }
      }
      if (normCentroid) {
        const cd = euclideanDistance(p, normCentroid);
        if (cd < bestCentroidDist) bestCentroidDist = cd;
      }
    }
    const centroidDist = normCentroid ? bestCentroidDist : bestDist;
    perCandidateBest.push({ rec, bestDist, bestCos, centroidDist });
  }

  perCandidateBest.sort((a, b) => a.bestDist - b.bestDist || b.bestCos - a.bestCos);
  const top = perCandidateBest[0];
  const second = perCandidateBest[1];

  const reqMax = Number(params.maxDistance);
  const isSignupDupCheck = params.purpose === 'signup_duplicate_check';
  const isTargetedOneToOne = Boolean(targetCustomerId || targetNormPhone);
  // Strict calibrated ResNet-34 boundary: smaller distance = closer match.
  // For 1:N identification (Wakala/POS/Kiosk/FacePay) AND signup duplicate checks,
  // strictly enforce KIZINGITI_USO (0.45) so different people never falsely collide.
  const MAX_FACE_DIST = isTargetedOneToOne
    ? Number.isFinite(reqMax)
      ? Math.min(0.48, Math.max(0.36, reqMax))
      : KIZINGITI_USO
    : Number.isFinite(reqMax)
    ? Math.min(KIZINGITI_USO, Math.max(0.36, reqMax))
    : KIZINGITI_USO;
  const minCosine = isTargetedOneToOne
    ? Math.max(0.885, 1 - (MAX_FACE_DIST * MAX_FACE_DIST) / 2)
    : Math.max(0.898, 1 - (MAX_FACE_DIST * MAX_FACE_DIST) / 2);
  const maxCentroidDist = isSignupDupCheck ? MAX_FACE_DIST + 0.02 : MAX_FACE_DIST + 0.035;
  const MIN_AMBIGUITY_GAP = 0.06;

  // Count distinct enrolled templates agreeing with probe (used for both duplicate guard & lighting rescue)
  let matchingTplCount = 0;
  let tplCount = 0;
  let rescueTplCount = 0;
  if (top) {
    const tplVectors = (top.rec.faceTemplates || [])
      .map((t) => sanitizeDescriptorServer(t?.descriptor))
      .filter((d): d is number[] => Boolean(d))
      .map(l2NormalizeServer);
    tplCount = tplVectors.length;
    for (const tv of tplVectors) {
      let bestTplDist = Infinity;
      let bestTplCos = -1;
      for (const pv of probeVectors) {
        const d = euclideanDistance(pv, tv);
        const c = cosineSimilarity(pv, tv);
        if (d < bestTplDist) {
          bestTplDist = d;
          bestTplCos = c;
        }
      }
      if (bestTplDist < MAX_FACE_DIST + 0.01 && bestTplCos >= minCosine - 0.01) {
        matchingTplCount += 1;
      }
      if (bestTplDist < 0.52 && bestTplCos >= 0.865) {
        rescueTplCount += 1;
      }
    }
  }

  console.log('Uso ulio karibu zaidi:', {
    id: top?.rec?.dto?.id ?? null,
    umbali: top ? Number(top.bestDist.toFixed(4)) : Infinity,
    centroidUmbali: top ? Number(top.centroidDist.toFixed(4)) : Infinity,
    cosine: top ? Number(top.bestCos.toFixed(4)) : 0,
    kizingiti: MAX_FACE_DIST,
    minCosine: Number(minCosine.toFixed(4)),
    tplCount,
    matchingTplCount,
    checkedCount: candidates.length,
    purpose: params.purpose || 'verify',
  });

  // Corroboration guard for ALL modes (1:N POS/Wakala AND signup duplicate checks):
  // - Multi-template records require centroid closeness (< MAX_FACE_DIST) OR >=2 agreeing templates.
  // - Single-template records require a stricter distance (< 0.425, cos >= 0.909) so another person
  //   in similar lighting can NEVER falsely match a single stored photo.
  let hasCorroboratedMatch = true;
  if (top) {
    const centroidStrong = top.centroidDist < MAX_FACE_DIST;
    if (tplCount >= 2) {
      hasCorroboratedMatch = centroidStrong || matchingTplCount >= 2;
    } else {
      hasCorroboratedMatch = top.bestDist < Math.min(0.425, MAX_FACE_DIST) && top.bestCos >= 0.909;
    }
  }

  // Targeted 1:1 lighting rescue window ONLY when the customer explicitly selected their own account
  // AND >=3 distinct enrolled templates corroborate. Strictly DISABLED for 1:N identification so
  // Wakala/POS/Kiosk NEVER pulls up a different person's account.
  const rescuedTargetedMatch =
    !isSignupDupCheck &&
    isTargetedOneToOne &&
    Boolean(top) &&
    top!.bestDist < 0.495 &&
    top!.bestCos >= 0.877 &&
    top!.centroidDist < 0.51 &&
    tplCount >= 3 &&
    rescueTplCount >= 3;

  const primaryMatched =
    Boolean(top) &&
    Number.isFinite(top!.bestDist) &&
    top!.bestDist < MAX_FACE_DIST &&
    top!.bestCos >= minCosine &&
    top!.centroidDist < maxCentroidDist &&
    hasCorroboratedMatch;

  if (!top || (!primaryMatched && !rescuedTargetedMatch)) {
    const hasUndecryptableRecords = allRecords.some((rec) => rec.hasUndecryptableFace);
    const isNearMiss = Boolean(top && Number.isFinite(top.bestDist) && top.bestDist <= 0.49);
    return {
      ok: true,
      matched: false,
      unregistered: true,
      checkedCount: candidates.length,
      hasUndecryptableRecords,
      reasonCode: 'below_threshold',
      distance: top ? Number(top.bestDist.toFixed(4)) : undefined,
      cosineSimilarity: top ? Number(top.bestCos.toFixed(4)) : 0,
      secondBestDistance: second ? Number(second.bestDist.toFixed(4)) : undefined,
      reason: isNearMiss
        ? 'Sura inakaribia kufanana lakini mwanga au pembe haijatosha. Sogea kwenye mwanga mzuri, tazama kamera moja kwa moja, na skani tena.'
        : hasUndecryptableRecords
        ? 'Uso haujatambuliwa. Kama tayari ulisajili uso awali, fungua Wasifu au Wakala usasishe skani mara moja.'
        : 'Uso uliopigwa haukulingana na mteja yeyote aliyesajiliwa.',
    };
  }

  if (
    second &&
    second.rec.dto.id !== top.rec.dto.id &&
    second.bestDist <= MAX_FACE_DIST + 0.05 &&
    top.bestDist > 0.34 &&
    second.bestDist - top.bestDist < MIN_AMBIGUITY_GAP
  ) {
    return {
      ok: true,
      matched: false,
      unregistered: false,
      checkedCount: candidates.length,
      reasonCode: 'ambiguous_match',
      distance: top.bestDist,
      cosineSimilarity: Number(top.bestCos.toFixed(4)),
      secondBestDistance: second.bestDist,
      reason: 'Uso umefanana na akaunti mbili kwa karibu. Sogeza uso kwenye mwanga mzuri na skani tena.',
    };
  }

  if (top.rec.dto.biometricBlocked) {
    return {
      ok: false,
      matched: false,
      checkedCount: candidates.length,
      statusCode: 403,
      reasonCode: 'biometric_blocked',
      reason: top.rec.dto.biometricBlockedReason
        ? `Akaunti hii ya uso imeblokwa na Admin: ${top.rec.dto.biometricBlockedReason}`
        : 'Akaunti hii ya uso imeblokwa na Admin. Tafadhali wasiliana na PapoPay Support.',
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
    checkedCount: candidates.length,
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
    excludeUid?: string;
    excludePhone?: string;
    terminalId?: string;
    purpose?: string;
    maxDistance?: number;
    callerUid?: string;
    callerIdToken?: string;
  }
): Promise<{
  ok: boolean;
  matched: boolean;
  unregistered?: boolean;
  checkedCount?: number;
  statusCode?: number;
  customer?: WakalaFaceCustomerDTO;
  confidencePct?: number;
  distance?: number;
  cosineSimilarity?: number;
  anatomicalCosine?: number;
  creaseCosine?: number;
  secondBestDistance?: number;
  reasonCode?: 'matched' | 'below_threshold' | 'ambiguous_match' | 'no_enrolled_vectors' | 'legacy_template' | 'needs_reenroll' | 'biometric_blocked';
  biometricAssertionToken?: string;
  reason?: string;
}> {
  const probe = sanitizePalmDescriptorServer(params.descriptor);
  if (!probe) {
    return { ok: false, matched: false, statusCode: 400, reason: 'Vipimo vya kiganja (96-d descriptor) si sahihi.' };
  }

  const rlKey = `palm:${String(params.terminalId || params.customerId || params.targetUid || params.callerUid || 'global')}`;
  if (!checkBioProbeRateLimit(rlKey, 30)) {
    return {
      ok: false,
      matched: false,
      statusCode: 429,
      reason: 'Majaribio mengi sana ya skani ya kiganja. Subiri dakika 1 kisha jaribu tena.',
    };
  }

  const allRecords = await loadInternalBiometricRecords(dbAdmin, {
    callerUid: params.callerUid,
    callerIdToken: params.callerIdToken,
  });
  const targetCustomerId = String(params.customerId || params.targetUid || '').trim();
  const targetNormPhone = normalizeTzPhoneServer(params.targetPhone);
  const excludeUid = String(params.excludeUid || '').trim();
  const excludeNormPhone = normalizeTzPhoneServer(params.excludePhone);
  const candidates = allRecords.filter((rec) => {
    if (!rec.dto.hasPalmEnrolled) return false;
    if (excludeUid && (rec.dto.id === excludeUid || rec.dto.uid === excludeUid)) return false;
    if (excludeNormPhone && rec.dto.normalizedPhone && rec.dto.normalizedPhone === excludeNormPhone) return false;
    if (targetCustomerId && rec.dto.id !== targetCustomerId && rec.dto.uid !== targetCustomerId) return false;
    if (targetNormPhone && rec.dto.normalizedPhone !== targetNormPhone) return false;
    return Boolean(rec.palmDescriptor || (rec.palmTemplates && rec.palmTemplates.length > 0));
  });

  if (candidates.length === 0) {
    const needsReenrollRec = allRecords.find((rec) => {
      if (!rec.hasUndecryptablePalm) return false;
      if (excludeUid && (rec.dto.id === excludeUid || rec.dto.uid === excludeUid)) return false;
      if (excludeNormPhone && rec.dto.normalizedPhone && rec.dto.normalizedPhone === excludeNormPhone) return false;
      if (targetCustomerId && rec.dto.id !== targetCustomerId && rec.dto.uid !== targetCustomerId) return false;
      if (targetNormPhone && rec.dto.normalizedPhone !== targetNormPhone) return false;
      return true;
    });
    if (needsReenrollRec) {
      return {
        ok: true,
        matched: false,
        unregistered: false,
        reasonCode: 'needs_reenroll',
        reason: 'Usajili wa kiganja ulihifadhiwa na ufunguo wa zamani. Tafadhali fanya usajili mpya wa kiganja mara moja.',
      };
    }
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
  const isTargetedPalm = Boolean(params.customerId || params.targetUid || params.targetPhone);
  const MAX_PALM_DIST = isTargetedPalm
    ? Number.isFinite(reqMaxPalm)
      ? Math.min(0.72, Math.max(0.45, reqMaxPalm))
      : KIZINGITI_KIGANJA
    : Number.isFinite(reqMaxPalm)
    ? Math.min(KIZINGITI_KIGANJA, Math.max(0.45, reqMaxPalm))
    : KIZINGITI_KIGANJA;
  const MIN_PALM_COSINE = 0.72;
  const MIN_ANAT_COSINE = 0.56;
  const MIN_CREASE_COSINE = 0.62;
  const MIN_PALM_GAP = 0.065;

  console.log('Kiganja kilicho karibu zaidi:', {
    id: top?.rec?.dto?.id ?? null,
    umbali: top ? Number(top.bestDist.toFixed(4)) : Infinity,
    kizingiti: MAX_PALM_DIST,
    cosine: top ? Number(top.bestCosine.toFixed(4)) : 0,
    anatCosine: top ? Number(top.bestAnat.toFixed(4)) : 0,
    creaseCosine: top ? Number(top.bestCrease.toFixed(4)) : 0,
    checkedCount: v2Candidates.length,
    purpose: params.purpose || 'verify',
  });

  if (
    second &&
    second.rec.dto.id !== top?.rec.dto.id &&
    top &&
    top.bestDist > 0.36 &&
    second.bestDist - top.bestDist < MIN_PALM_GAP
  ) {
    return {
      ok: true,
      matched: false,
      unregistered: false,
      checkedCount: v2Candidates.length,
      reasonCode: 'ambiguous_match',
      distance: Number(top.bestDist.toFixed(4)),
      cosineSimilarity: Number(top.bestCosine.toFixed(4)),
      anatomicalCosine: Number(top.bestAnat.toFixed(4)),
      creaseCosine: Number(top.bestCrease.toFixed(4)),
      secondBestDistance: Number(second.bestDist.toFixed(4)),
      reason: 'Kiganja kimefanana na akaunti mbili kwa karibu. Onyesha kiganja wazi kwenye mwanga mzuri na skani tena.',
    };
  }

  if (
    !top ||
    !Number.isFinite(top.bestDist) ||
    top.bestDist >= MAX_PALM_DIST ||
    top.bestCosine < MIN_PALM_COSINE ||
    top.bestAnat < MIN_ANAT_COSINE ||
    top.bestCrease < MIN_CREASE_COSINE
  ) {
    return {
      ok: true,
      matched: false,
      unregistered: true,
      checkedCount: v2Candidates.length,
      reasonCode: 'below_threshold',
      distance: top ? Number(top.bestDist.toFixed(4)) : undefined,
      cosineSimilarity: top ? Number(top.bestCosine.toFixed(4)) : 0,
      anatomicalCosine: top ? Number(top.bestAnat.toFixed(4)) : 0,
      creaseCosine: top ? Number(top.bestCrease.toFixed(4)) : 0,
      secondBestDistance: second ? Number(second.bestDist.toFixed(4)) : undefined,
      reason: 'Kiganja hiki hakijatambuliwa kuwa cha mteja aliyesajiliwa.',
    };
  }

  if (top.rec.dto.biometricBlocked) {
    return {
      ok: false,
      matched: false,
      statusCode: 403,
      reasonCode: 'biometric_blocked',
      reason: top.rec.dto.biometricBlockedReason
        ? `Akaunti hii ya kiganja imeblokwa na Admin: ${top.rec.dto.biometricBlockedReason}`
        : 'Akaunti hii ya kiganja imeblokwa na Admin. Tafadhali wasiliana na PapoPay Support.',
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

function encodeFirestoreRestValue(val: any): any | undefined {
  if (val === undefined) return undefined;
  if (val === null) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return undefined;
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    const encoded = val.map(encodeFirestoreRestValue).filter((v) => v !== undefined);
    return { arrayValue: { values: encoded } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      const enc = encodeFirestoreRestValue(v);
      if (enc !== undefined) fields[k] = enc;
    }
    return { mapValue: { fields } };
  }
  return undefined;
}

async function patchFirestoreUserOwnerSafeRest(
  docId: string,
  callerIdToken: string | undefined,
  fieldsObj: Record<string, any>
): Promise<void> {
  const token = String(callerIdToken || '').trim();
  const target = getFirebaseRestTarget();
  if (!token || !docId || !target) return;
  const fieldPaths: string[] = [];
  const encodedFields: Record<string, any> = {};
  for (const [k, v] of Object.entries(fieldsObj)) {
    const enc = encodeFirestoreRestValue(v);
    if (enc !== undefined) {
      encodedFields[k] = enc;
      fieldPaths.push(k);
    }
  }
  if (fieldPaths.length === 0) return;
  const query = fieldPaths.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}/databases/${encodeURIComponent(target.databaseId)}/documents/users/${encodeURIComponent(docId)}?${query}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const patchRes = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields: encodedFields }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!patchRes.ok) {
      console.warn(`[WakalaFaceSync] Owner REST patch failed (${patchRes.status}) for user ${docId}`);
    }
  } catch {}
}

export async function upsertWakalaFaceCustomer(
  dbAdmin: any,
  input: any,
  _opts?: { preserveExistingBalance?: boolean; callerUid?: string; callerIdToken?: string; isPrivilegedCaller?: boolean }
): Promise<{ ok: boolean; statusCode?: number; customer?: WakalaFaceCustomerDTO; error?: string }> {
  ensureBioVaultHydrated();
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

  const isPrivilegedCaller = Boolean(_opts?.isPrivilegedCaller);
  const callerUid = String(_opts?.callerUid || '').trim();

  // For non-privileged callers, strictly lock docId to callerUid so phone collisions
  // or legacy face_* records cannot trigger false cross-account rejections.
  let docId =
    !isPrivilegedCaller && callerUid
      ? callerUid
      : rawId && !rawId.startsWith('cust_')
      ? rawId
      : '';
  let existingData: any = null;

  if (dbAdmin && isFirebaseAdminSdkReady()) {
    try {
      if (docId) {
        const snap = await dbAdmin.collection('users').doc(docId).get().catch(() => null);
        if (snap?.exists) existingData = snap.data() || {};
      }
      if (!existingData && normPhone && (isPrivilegedCaller || !callerUid)) {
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
  } else if (docId) {
    if (_opts?.callerIdToken) {
      const restDoc = await fetchFirestoreUserDocWithToken(docId, _opts.callerIdToken);
      if (restDoc) {
        existingData = restDoc.data;
        syncInMemoryFirestoreDoc('users', docId, existingData, true);
      }
    }
    if (dbAdmin) {
      const memSnap = await dbAdmin.collection('users').doc(docId).get().catch(() => null);
      if (memSnap?.exists) {
        existingData = { ...(existingData || {}), ...(memSnap.data() || {}) };
      }
    }
  }

  if (!docId) {
    docId = normPhone ? `face_${normPhone}` : `face_${Date.now()}`;
  }

  // If non-privileged caller with UID, enforce docId === callerUid (users can only enroll themselves)
  if (_opts && !isPrivilegedCaller && callerUid && docId !== callerUid) {
    return { ok: false, error: 'Huruhusiwi kubadilisha uso au kiganja cha akaunti nyingine.' };
  }

  // Enforce unique phone & NIDA via shared checker (handles 07/2557/+2557, dashed NIDA, and simu/nida lock docs)
  const cleanNidaInput = normalizeNidaDigits(input.nidaNumber);
  if (input.nidaNumber && cleanNidaInput.length > 0 && cleanNidaInput.length !== 20) {
    return { ok: false, statusCode: 400, error: 'Namba ya NIDA lazima iwe na tarakimu 20 kamili.' };
  }
  const canonicalSimu = trySafishaSimu(cleanPhone || normPhone);
  if (dbAdmin && (canonicalSimu || cleanNidaInput.length === 20)) {
    const avail = await checkPhoneAndNidaAvailableServer(dbAdmin, {
      phone: canonicalSimu || undefined,
      nidaNumber: cleanNidaInput.length === 20 ? cleanNidaInput : undefined,
      excludeUid: docId,
    });
    if (!avail.ok) {
      return { ok: false, statusCode: 400, error: avail.message };
    }
    if (avail.phoneExists || avail.nidaExists) {
      return {
        ok: false,
        statusCode: 409,
        error: avail.message || 'Namba ya simu au NIDA tayari imesajiliwa.',
      };
    }
  }

  // Enforce authoritative server-side duplicate face check (excludes this account's own docId/phone so re-enrollment works cleanly)
  if (descriptor || templates?.[0]?.descriptor) {
    const probeVec = descriptor || templates?.[0]?.descriptor;
    const dupFaceCheck = await verifyFaceProbeServer(dbAdmin, {
      descriptor: probeVec,
      excludeUid: docId,
      excludePhone: normPhone || undefined,
      terminalId: `enroll_dup_face_${callerUid || docId}`,
      purpose: 'signup_duplicate_check',
      maxDistance: KIZINGITI_USO,
      callerUid,
      callerIdToken: _opts?.callerIdToken,
    });
    if (dupFaceCheck.reasonCode === 'biometric_blocked') {
      return {
        ok: false,
        statusCode: 403,
        error: dupFaceCheck.reason || 'Uso huu unahusishwa na akaunti iliyozuiwa na Admin. Wasiliana na PapoPay Support.',
      };
    }
    if (dupFaceCheck.matched && dupFaceCheck.customer) {
      const matchedId = String(dupFaceCheck.customer.id || dupFaceCheck.customer.uid || '');
      const matchedPhone = normalizeTzPhoneServer(dupFaceCheck.customer.normalizedPhone || dupFaceCheck.customer.phone);
      const isSameAccount =
        (matchedId && matchedId === docId) ||
        Boolean(normPhone && matchedPhone && matchedPhone === normPhone);
      if (!isSameAccount) {
        const rawOwnerName = String(dupFaceCheck.customer.name || '').trim();
        const maskedName = rawOwnerName
          ? `${rawOwnerName.slice(0, 1)}${'*'.repeat(Math.min(4, Math.max(2, rawOwnerName.length - 1)))}`
          : 'Mteja';
        const rawOwnerDigits = String(dupFaceCheck.customer.phone || matchedPhone || '').replace(/\D/g, '');
        const ownerDigits =
          rawOwnerDigits.startsWith('255') && rawOwnerDigits.length >= 12
            ? `0${rawOwnerDigits.slice(-9)}`
            : rawOwnerDigits.length === 9 && /^[67]/.test(rawOwnerDigits)
            ? `0${rawOwnerDigits}`
            : rawOwnerDigits;
        const maskedPhone =
          ownerDigits.length >= 6
            ? `${ownerDigits.slice(0, 4)}***${ownerDigits.slice(-2)}`
            : ownerDigits
            ? `***${ownerDigits.slice(-2)}`
            : '';
        const ownerHint = maskedPhone ? `${maskedName} (${maskedPhone})` : maskedName;
        return {
          ok: false,
          statusCode: 409,
          error: `Uso huu tayari umesajiliwa kwenye akaunti nyingine ya PapoPay (${ownerHint}). Tafadhali ingia (Login) au tumia namba ya awali.`,
        };
      }
    }
  }

  // Enforce authoritative server-side duplicate palm check as well
  if (palmDescriptor || palmTemplates?.[0]?.descriptor) {
    const palmProbeVec = palmDescriptor || palmTemplates?.[0]?.descriptor;
    const dupPalmCheck = await verifyPalmProbeServer(dbAdmin, {
      descriptor: palmProbeVec,
      handedness: input.palmHandedness,
      excludeUid: docId,
      excludePhone: normPhone || undefined,
      terminalId: `enroll_dup_palm_${callerUid || docId}`,
      purpose: 'signup_duplicate_check',
      maxDistance: KIZINGITI_KIGANJA,
      callerUid,
      callerIdToken: _opts?.callerIdToken,
    });
    if (dupPalmCheck.reasonCode === 'biometric_blocked') {
      return {
        ok: false,
        statusCode: 403,
        error: dupPalmCheck.reason || 'Kiganja hiki kinahusishwa na akaunti iliyozuiwa na Admin. Wasiliana na PapoPay Support.',
      };
    }
    if (dupPalmCheck.matched && dupPalmCheck.customer) {
      const matchedId = String(dupPalmCheck.customer.id || dupPalmCheck.customer.uid || '');
      const matchedPhone = normalizeTzPhoneServer(dupPalmCheck.customer.normalizedPhone || dupPalmCheck.customer.phone);
      const isSameAccount =
        (matchedId && matchedId === docId) ||
        Boolean(normPhone && matchedPhone && matchedPhone === normPhone);
      if (!isSameAccount) {
        const rawOwnerName = String(dupPalmCheck.customer.name || '').trim();
        const maskedName = rawOwnerName
          ? `${rawOwnerName.slice(0, 1)}${'*'.repeat(Math.min(4, Math.max(2, rawOwnerName.length - 1)))}`
          : 'Mteja';
        return {
          ok: false,
          statusCode: 409,
          error: `Kiganja hiki tayari kimesajiliwa kwenye akaunti nyingine ya PapoPay (${maskedName}). Tafadhali ingia (Login).`,
        };
      }
    }
  }

  // Preserve existing balance strictly on server; new accounts start at 0
  const preservedBalance = typeof existingData?.walletBalance === 'number' ? existingData.walletBalance : 0;

  // Store PIN safely as scrypt hash ONLY when an explicit valid PIN is provided (never default to '1234')
  let pinFields: { walletPinHash?: string; walletPinSalt?: string; pinUpdatedAt?: string; walletPin?: null; pin?: null } = {};
  const existingVaultPin = lookupPinInVault({
    uid: docId,
    phone: normPhone || cleanPhone || undefined,
  });
  const hasExistingPin = Boolean(
    existingData?.walletPinHash || existingData?.walletPin || existingData?.pin || existingVaultPin
  );
  if (!hasExistingPin && input.pin && validatePinFormat(String(input.pin || '')).valid) {
    const hashed = hashTransactionPin(String(input.pin).trim());
    pinFields = {
      walletPinHash: hashed.hash,
      walletPinSalt: hashed.salt,
      pinUpdatedAt: new Date().toISOString(),
      walletPin: null,
      pin: null,
    };
  }

  const nowIso = String(input.enrolledAt || new Date().toISOString());
  const willSetFace = Boolean(descriptor || templates || input.hasFaceEnrolled === true);
  const willSetPalm = Boolean(palmDescriptor || palmTemplates || input.hasPalmEnrolled === true);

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

  // Merge with previous vault entry ONLY if it belongs to this same UID or is a legacy placeholder doc
  const isLegacyDocId = (id: string) =>
    !id || id.startsWith('face_') || id.startsWith('meta-whatsapp-') || id.startsWith('web-');
  const prevVaultEntry = (() => {
    const byDocId = serverInternalRecords.get(docId);
    if (byDocId) return byDocId;
    const byPhone = normPhone ? serverInternalRecords.get(normPhone) : undefined;
    if (!byPhone) return undefined;
    const prevOwner = String(byPhone.dto?.uid || byPhone.dto?.id || '');
    return prevOwner === docId || isLegacyDocId(prevOwner) ? byPhone : undefined;
  })();

  if (existingData?.biometricBlocked || prevVaultEntry?.dto?.biometricBlocked) {
    return {
      ok: false,
      statusCode: 403,
      error:
        existingData?.biometricBlockedReason ||
        prevVaultEntry?.dto?.biometricBlockedReason ||
        'Akaunti hii imeblokwa na Admin na haiwezi kusajili uso au kiganja upya kwa sasa.',
    };
  }

  const prevFaceDec = decryptBiometricPayload<{
    faceDescriptor?: number[];
    faceTemplates?: Array<{ label: string; descriptor: number[] }>;
  }>(existingData?.encryptedFaceBundle || prevVaultEntry?.encryptedFaceBundle);
  const nextFaceDesc =
    descriptor ||
    prevFaceDec?.faceDescriptor ||
    prevVaultEntry?.faceDescriptor ||
    sanitizeDescriptorServer(existingData?.faceDescriptor);
  const nextFaceTemplates =
    templates ||
    prevFaceDec?.faceTemplates ||
    prevVaultEntry?.faceTemplates ||
    sanitizeTemplatesServer(existingData?.faceTemplates);
  const encryptedFaceBundle =
    nextFaceDesc || nextFaceTemplates
      ? encryptBiometricPayload({ faceDescriptor: nextFaceDesc, faceTemplates: nextFaceTemplates })
      : existingData?.encryptedFaceBundle || prevVaultEntry?.encryptedFaceBundle;

  const prevPalmDec = decryptBiometricPayload<{
    palmDescriptor?: number[];
    palmTemplates?: Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }>;
    palmHandedness?: 'Left' | 'Right' | 'Any';
  }>(existingData?.encryptedPalmBundle || prevVaultEntry?.encryptedPalmBundle);
  const nextPalmDesc =
    palmDescriptor ||
    prevPalmDec?.palmDescriptor ||
    prevVaultEntry?.palmDescriptor ||
    sanitizePalmDescriptorServer(existingData?.palmDescriptor);
  const nextPalmTemplates =
    palmTemplates ||
    prevPalmDec?.palmTemplates ||
    prevVaultEntry?.palmTemplates ||
    sanitizePalmTemplatesServer(existingData?.palmTemplates);
  const nextHandedness =
    input.palmHandedness ||
    prevPalmDec?.palmHandedness ||
    prevVaultEntry?.palmHandedness ||
    existingData?.palmHandedness;
  const encryptedPalmBundle =
    nextPalmDesc || nextPalmTemplates
      ? encryptBiometricPayload({
          palmDescriptor: nextPalmDesc,
          palmTemplates: nextPalmTemplates,
          palmHandedness: nextHandedness,
        })
      : existingData?.encryptedPalmBundle || prevVaultEntry?.encryptedPalmBundle;

  const finalHasFaceEnrolled = Boolean(hasFaceEnrolled || prevVaultEntry?.dto?.hasFaceEnrolled || nextFaceDesc || nextFaceTemplates?.length);
  const finalHasPalmEnrolled = Boolean(hasPalmEnrolled || prevVaultEntry?.dto?.hasPalmEnrolled || nextPalmDesc || nextPalmTemplates?.length);

  const enrolledByWakalaUid = String(
    input.enrolledByWakalaUid || existingData?.enrolledByWakalaUid || prevVaultEntry?.dto?.enrolledByWakalaUid || (_opts?.isPrivilegedCaller ? callerUid : '') || ''
  ).trim() || undefined;
  const enrolledByWakalaName = String(
    input.enrolledByWakalaName || existingData?.enrolledByWakalaName || prevVaultEntry?.dto?.enrolledByWakalaName || ''
  ).trim() || undefined;
  const enrolledAtStationId = String(
    input.enrolledAtStationId || existingData?.enrolledAtStationId || prevVaultEntry?.dto?.enrolledAtStationId || ''
  ).trim() || undefined;

  const firestorePayload: any = cleanUndefined({
    uid: docId,
    fullName: resolvedName,
    displayName: resolvedName,
    phone: cleanPhone || existingData?.phone || prevVaultEntry?.dto?.phone || normPhone,
    phoneNumber: cleanPhone || existingData?.phoneNumber || prevVaultEntry?.dto?.phone || normPhone,
    normalizedPhone: normPhone || existingData?.normalizedPhone || prevVaultEntry?.dto?.normalizedPhone,
    hasFaceEnrolled: finalHasFaceEnrolled,
    facePhotoUrl: safePhotoUrl,
    faceEmbeddingId: finalHasFaceEnrolled ? (embeddingId || prevVaultEntry?.dto?.faceEmbeddingId) : undefined,
    encryptedFaceBundle,
    // Purge plaintext vectors when encrypted bundle exists
    ...(encryptedFaceBundle ? { faceDescriptor: null, faceTemplates: null } : {}),
    hasPalmEnrolled: finalHasPalmEnrolled,
    palmEmbeddingId: finalHasPalmEnrolled ? (palmEmbeddingId || prevVaultEntry?.dto?.palmEmbeddingId) : undefined,
    encryptedPalmBundle,
    ...(encryptedPalmBundle ? { palmDescriptor: null, palmTemplates: null } : {}),
    palmPhotoUrl: safePalmPhotoUrl || prevVaultEntry?.dto?.palmPhotoUrl,
    palmHandedness: nextHandedness,
    palmRegisteredAt: finalHasPalmEnrolled
      ? existingData?.palmRegisteredAt || prevVaultEntry?.dto?.palmRegisteredAt || String(input.palmRegisteredAt || nowIso)
      : existingData?.palmRegisteredAt,
    biometricProfile: resolvedBiometricProfile || prevVaultEntry?.dto?.biometricProfile,
    faceDailyLimit: Number(input.dailyLimit || existingData?.faceDailyLimit || prevVaultEntry?.dailyLimit || 500000),
    faceRegisteredAt: finalHasFaceEnrolled
      ? existingData?.faceRegisteredAt || prevVaultEntry?.dto?.enrolledAt || nowIso
      : existingData?.faceRegisteredAt,
    enrolledByWakalaUid,
    enrolledByWakalaName,
    enrolledAtStationId,
    biometricDeleted: false,
    ...pinFields,
    nidaNumber: cleanNidaInput || existingData?.nidaNumber || prevVaultEntry?.dto?.nidaNumber,
    email: String(input.email || existingData?.email || '').trim().toLowerCase() || undefined,
    gender: String(input.gender || existingData?.gender || '').trim() || undefined,
    walletBalance: preservedBalance,
    role:
      existingData?.role && existingData.role !== 'customer'
        ? existingData.role
        : existingData?.wakalaId ||
          existingData?.wakalaStationId ||
          existingData?.wakalaCode ||
          typeof existingData?.wakalaFloatBalance === 'number' ||
          String(existingData?.email || '').toLowerCase().endsWith('@wakala.papo.tz')
        ? 'wakala'
        : existingData?.posTerminalId ||
          existingData?.merchantStationId ||
          String(existingData?.email || '').toLowerCase().endsWith('@merchant.papo.tz')
        ? 'merchant_pos'
        : existingData?.role || 'customer',
    createdAt: existingData?.createdAt || new Date(),
    updatedAt: new Date(),
  });

  const finalSimuLockKey = canonicalSimu || trySafishaSimu(firestorePayload.normalizedPhone || firestorePayload.phone);
  const finalNidaLockKey = cleanNidaInput.length === 20 ? cleanNidaInput : trySafishaNida(firestorePayload.nidaNumber);

  if (dbAdmin && isFirebaseAdminSdkReady()) {
    try {
      await dbAdmin.runTransaction(async (t: any) => {
        const simuRef = finalSimuLockKey ? dbAdmin.collection('simu').doc(finalSimuLockKey) : null;
        const nidaRef = finalNidaLockKey ? dbAdmin.collection('nida').doc(finalNidaLockKey) : null;
        const userRef = dbAdmin.collection('users').doc(docId);

        const [simuSnap, nidaSnap] = await Promise.all([
          simuRef ? t.get(simuRef) : Promise.resolve(null),
          nidaRef ? t.get(nidaRef) : Promise.resolve(null),
        ]);

        const simuTakenByOther = simuSnap?.exists && String(simuSnap.data()?.id || '') !== docId;
        const nidaTakenByOther = nidaSnap?.exists && String(nidaSnap.data()?.id || '') !== docId;
        if (simuTakenByOther && nidaTakenByOther) {
          const err: any = new Error('Namba ya simu na namba ya NIDA zimeshasajiliwa');
          err.statusCode = 409;
          throw err;
        }
        if (simuTakenByOther) {
          const err: any = new Error('Namba ya simu imeshasajiliwa');
          err.statusCode = 409;
          throw err;
        }
        if (nidaTakenByOther) {
          const err: any = new Error('Namba ya NIDA imeshasajiliwa');
          err.statusCode = 409;
          throw err;
        }

        if (simuRef) t.set(simuRef, { id: docId, updatedAt: new Date() }, { merge: true });
        if (nidaRef) t.set(nidaRef, { id: docId, updatedAt: new Date() }, { merge: true });
        t.set(userRef, firestorePayload, { merge: true });
      });
    } catch (err: any) {
      if (err?.statusCode === 409) {
        return { ok: false, statusCode: 409, error: err.message };
      }
      console.error('[WakalaFaceSync] Atomic Firestore transaction failed:', err);
      return {
        ok: false,
        statusCode: 500,
        error: err?.message || 'Imeshindwa kuhifadhi usajili kwenye database (transaction error).',
      };
    }
  } else {
    // Also execute atomic lock checks in fallback dbAdmin (memory/disk ledger store)
    if (dbAdmin && typeof dbAdmin.runTransaction === 'function') {
      try {
        await dbAdmin.runTransaction(async (t: any) => {
          const simuRef = finalSimuLockKey ? dbAdmin.collection('simu').doc(finalSimuLockKey) : null;
          const nidaRef = finalNidaLockKey ? dbAdmin.collection('nida').doc(finalNidaLockKey) : null;
          const userRef = dbAdmin.collection('users').doc(docId);
          const [simuSnap, nidaSnap] = await Promise.all([
            simuRef ? t.get(simuRef) : Promise.resolve(null),
            nidaRef ? t.get(nidaRef) : Promise.resolve(null),
          ]);
          const simuTakenByOther = simuSnap?.exists && String(simuSnap.data()?.id || '') !== docId;
          const nidaTakenByOther = nidaSnap?.exists && String(nidaSnap.data()?.id || '') !== docId;
          if (simuTakenByOther) {
            const err: any = new Error('Namba ya simu imeshasajiliwa');
            err.statusCode = 409;
            throw err;
          }
          if (nidaTakenByOther) {
            const err: any = new Error('Namba ya NIDA imeshasajiliwa');
            err.statusCode = 409;
            throw err;
          }
          if (simuRef) t.set(simuRef, { id: docId, updatedAt: new Date() }, { merge: true });
          if (nidaRef) t.set(nidaRef, { id: docId, updatedAt: new Date() }, { merge: true });
          t.set(userRef, firestorePayload, { merge: true });
        });
        flushPersistentLedgerStoreNow();
      } catch (err: any) {
        if (err?.statusCode === 409) {
          return { ok: false, statusCode: 409, error: err.message };
        }
        console.warn('[WakalaFaceSync] Fallback transaction warning:', err);
      }
    }
    // Sync server memoryStore so subsequent in-process checks/transactions recognize this user immediately
    syncInMemoryFirestoreDoc('users', docId, firestorePayload, true);
    // When owner enrolls themselves without Admin SDK, persist ONLY owner-writable profile fields
    // to Firestore via their verified ID token (protected biometric fields are strictly kept server-side).
    if (_opts?.callerIdToken && callerUid && docId === callerUid) {
      await patchFirestoreUserOwnerSafeRest(docId, _opts.callerIdToken, cleanUndefined({
        fullName: resolvedName,
        displayName: resolvedName,
        phone: cleanPhone || existingData?.phone || normPhone,
        phoneNumber: cleanPhone || existingData?.phoneNumber || normPhone,
        normalizedPhone: normPhone || existingData?.normalizedPhone,
        email: firestorePayload.email,
        gender: firestorePayload.gender,
        facePhotoUrl: safePhotoUrl,
        palmPhotoUrl: safePalmPhotoUrl,
        ...(cleanNidaInput ? { nidaNumber: cleanNidaInput } : {}),
        updatedAt: new Date(),
      }));
    }
  }

  if (pinFields.walletPinHash && pinFields.walletPinSalt) {
    savePinToVault({
      uid: docId,
      phone: normPhone || cleanPhone || existingData?.normalizedPhone || existingData?.phoneNumber || existingData?.phone,
      hash: pinFields.walletPinHash,
      salt: pinFields.walletPinSalt,
      pinUpdatedAt: pinFields.pinUpdatedAt,
    });
    flushPersistentLedgerStoreNow();
  }

  const internalRec = extractInternalBiometricRecord(docId, {
    ...existingData,
    ...firestorePayload,
    hasPinSet: Boolean(
      existingData?.walletPinHash ||
        existingData?.walletPin ||
        existingData?.pin ||
        pinFields.walletPinHash ||
        existingVaultPin ||
        prevVaultEntry?.dto?.hasPinSet
    ),
  });
  if (pinFields.walletPinHash || existingVaultPin || prevVaultEntry?.dto?.hasPinSet) {
    internalRec.dto.hasPinSet = true;
  }
  const preferredKey = internalRec.dto.normalizedPhone || internalRec.dto.id;
  const existingAtPreferred = preferredKey ? serverInternalRecords.get(preferredKey) : undefined;
  const existingAtPreferredUid = String(existingAtPreferred?.dto?.uid || existingAtPreferred?.dto?.id || '');
  const conflictsWithOtherRealUid = Boolean(
    existingAtPreferred &&
      !isLegacyDocId(existingAtPreferredUid) &&
      !isLegacyDocId(docId) &&
      existingAtPreferredUid !== docId
  );
  const mirrorKey = conflictsWithOtherRealUid ? docId : preferredKey;
  if (mirrorKey) {
    serverInternalRecords.set(mirrorKey, internalRec);
    persistBioVaultSnapshot();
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

/**
 * Safely rehydrate an undecryptable face bundle from a verified reference portrait descriptor.
 * Strictly refuses to overwrite healthy decrypted templates.
 */
export async function rehydrateUndecryptableFaceRecord(
  dbAdmin: any,
  input: {
    targetUid?: string;
    targetPhone?: string;
    descriptor: any;
    callerUid?: string;
    isPrivilegedCaller?: boolean;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  customer?: WakalaFaceCustomerDTO;
}> {
  ensureBioVaultHydrated();
  const normalizedDesc = sanitizeDescriptorServer(input?.descriptor);
  if (!normalizedDesc) {
    return { ok: false, statusCode: 400, error: 'Descriptor ya uso si sahihi.' };
  }

  const cleanUid = String(input?.targetUid || '').trim();
  const normPhone = normalizeTzPhoneServer(input?.targetPhone);
  if (!cleanUid && !normPhone) {
    return { ok: false, statusCode: 400, error: 'Weka UID au namba ya simu ya mteja.' };
  }

  let matchedKey: string | null = null;
  let matchedRec: InternalBiometricRecord | null = null;
  for (const [k, rec] of serverInternalRecords.entries()) {
    const sameUid = Boolean(cleanUid && (rec.dto.uid === cleanUid || rec.dto.id === cleanUid));
    const samePhone = Boolean(normPhone && (k === normPhone || rec.dto.normalizedPhone === normPhone));
    if (sameUid || samePhone) {
      matchedKey = k;
      matchedRec = rec;
      break;
    }
  }

  if (!matchedRec || !matchedKey) {
    return { ok: false, statusCode: 404, error: 'Rekodi ya mteja haikupatikana.' };
  }

  const callerUid = String(input?.callerUid || '').trim();
  if (!input?.isPrivilegedCaller) {
    const isOwner = Boolean(callerUid && (callerUid === matchedRec.dto.id || callerUid === matchedRec.dto.uid));
    if (!isOwner) {
      return { ok: false, statusCode: 403, error: 'Huna ruhusa ya kurekebisha rekodi hii.' };
    }
  }

  if (matchedRec.dto.biometricBlocked) {
    return { ok: false, statusCode: 403, error: 'Biometric za mteja huyu zimezuiwa.' };
  }

  const hasHealthyTemplates = Boolean(
    matchedRec.faceDescriptor || (matchedRec.faceTemplates && matchedRec.faceTemplates.length > 0)
  );
  if (!matchedRec.hasUndecryptableFace || hasHealthyTemplates) {
    return {
      ok: false,
      statusCode: 409,
      error: 'Rekodi hii tayari ina data ya uso inayofanya kazi; haiwezi kuandikwa upya.',
    };
  }

  const faceTemplates = [{ label: 'rehydrated_portrait', descriptor: normalizedDesc }];
  const encryptedFaceBundle = encryptBiometricPayload({
    faceDescriptor: normalizedDesc,
    faceTemplates,
  });

  const updatedDto: WakalaFaceCustomerDTO = {
    ...matchedRec.dto,
    hasFaceEnrolled: true,
    isRegistered: true,
    hasAccountButNoFace: false,
    faceTemplateCount: Math.max(1, Number(matchedRec.dto.faceTemplateCount || 0), 1),
    needsRehydration: false,
  };

  const updatedRec: InternalBiometricRecord = {
    ...matchedRec,
    dto: updatedDto,
    faceDescriptor: normalizedDesc,
    faceTemplates,
    encryptedFaceBundle,
    hasUndecryptableFace: false,
  };

  serverInternalRecords.set(matchedKey, updatedRec);

  const docId = String(updatedDto.uid || updatedDto.id || '').trim();
  const patchPayload = {
    hasFaceEnrolled: true,
    faceEmbeddingId: updatedDto.faceEmbeddingId !== 'NOT_ENROLLED' ? updatedDto.faceEmbeddingId : `EMB-REHYD-${docId.slice(0, 6)}`,
    encryptedFaceBundle,
    biometricModelVersion: 'resnet34-68lm-v2',
    biometricUpdatedAt: new Date().toISOString(),
  };

  if (docId) {
    if (dbAdmin && typeof dbAdmin.collection === 'function') {
      try {
        await dbAdmin.collection('users').doc(docId).set(patchPayload, { merge: true });
      } catch (err) {
        console.warn('[BioVault] Rehydrate DB sync warning:', err);
      }
    }
    syncInMemoryFirestoreDoc('users', docId, patchPayload, true);
  }

  flushPersistentLedgerStoreNow();
  persistBioVaultSnapshot();

  return { ok: true, customer: updatedDto };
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
    callerIdToken?: string;
    isPrivilegedWakalaCaller?: boolean;
    wakalaId: string;
    wakalaUid?: string;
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
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  insufficientBalance?: boolean;
  error?: string;
  txId?: string;
  type?: string;
  amount?: number;
  fee?: number;
  netCredited?: number;
  totalCustomerDebit?: number;
  platformProfit?: number;
  commission?: number;
  merchantFee?: number;
  merchantNetCredited?: number;
  wakalaNewFloat?: number;
  wakalaNewCommission?: number;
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
    callerIdToken,
    isPrivilegedWakalaCaller,
    wakalaId,
    wakalaUid,
    wakalaName,
    terminalScope,
    securityMethod,
    faceConfidence,
    extraNote,
    cartItems,
  } = params;

  const amt = Math.round(Number(amount || 0));
  if (!Number.isFinite(amt) || amt <= 0 || amt > 100_000_000) {
    return { ok: false, statusCode: 400, error: 'Kiasi cha muamala si sahihi.' };
  }

  const cleanNorm = normalizeTzPhoneServer(normalizedPhone || customerPhone);
  const resolvedScope = terminalScope || (type === 'merchant_pos' ? 'merchant' : 'wakala');
  const resolvedWakalaUid = wakalaUid || authenticatedCallerUid || undefined;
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

  // Enforce Wakala / Merchant POS station active approval status
  if (resolvedWakalaUid) {
    const preTermSnap = await dbAdmin.collection('users').doc(resolvedWakalaUid).get().catch(() => null);
    if (preTermSnap?.exists) {
      const td = preTermSnap.data() || {};
      if (td.status === 'blocked' || td.approvalStatus === 'suspended' || td.biometricTerminalBlocked) {
        return {
          ok: false,
          statusCode: 403,
          error: 'Kituo chako (Wakala/POS) kimesimamishwa au kimefungwa na Admin. Wasiliana na msimamizi.',
        };
      }
    }
  }

  // Resolve canonical user doc across all phone-linked records so stub face_/meta-whatsapp-/web- docs
  // NEVER split balance, PIN, displayName, or transaction history away from the customer's main account.
  let resolvedDocId = customerId;
  let linkedCustomer: Awaited<ReturnType<typeof findAllLinkedWalletUsers>> = null;
  try {
    linkedCustomer = await findAllLinkedWalletUsers(dbAdmin, {
      uid: customerId,
      phone: cleanNorm || customerPhone || undefined,
    });
    if (linkedCustomer?.primaryUid) {
      resolvedDocId = linkedCustomer.primaryUid;
    } else {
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
    }
  } catch {}

  // Require either a valid server-issued Biometric Assertion Token, account owner caller, OR privileged Wakala Direct Phone Deposit
  const isOwnerCaller = Boolean(
    authenticatedCallerUid &&
      (authenticatedCallerUid === resolvedDocId ||
        (linkedCustomer && linkedCustomer.linkedUids.includes(authenticatedCallerUid)))
  );
  const isDirectPhoneDeposit = Boolean(
    type === 'deposit' && securityMethod === 'Direct Phone Deposit' && isPrivilegedWakalaCaller
  );
  const tokenCheck = verifyBiometricAssertionToken(biometricAssertionToken);
  const tokenMatchesCustomer =
    tokenCheck.valid &&
    (tokenCheck.customerId === resolvedDocId ||
      tokenCheck.customerId === customerId ||
      Boolean(linkedCustomer && linkedCustomer.linkedUids.includes(tokenCheck.customerId)));

  if (!tokenMatchesCustomer && !isOwnerCaller && !isDirectPhoneDeposit) {
    return {
      ok: false,
      statusCode: 403,
      error: tokenCheck.reason || 'Uthibitisho halisi wa uso au kiganja kutoka seva unahitajika.',
    };
  }

  // Read canonical user + any linked docs for biometric block & PIN lookup
  const preUserSnap = await dbAdmin.collection('users').doc(resolvedDocId).get().catch(() => null);
  const preUserData = preUserSnap?.exists ? preUserSnap.data() || {} : {};
  const vaultEntryPre = serverInternalRecords.get(cleanNorm || resolvedDocId) || serverInternalRecords.get(resolvedDocId);
  const anyLinkedBlocked = Boolean(
    preUserData.biometricBlocked ||
      vaultEntryPre?.dto?.biometricBlocked ||
      (linkedCustomer && Array.from(linkedCustomer.candidates.values()).some((c) => Boolean(c?.biometricBlocked)))
  );
  if (anyLinkedBlocked) {
    return {
      ok: false,
      statusCode: 403,
      error:
        preUserData.biometricBlockedReason ||
        vaultEntryPre?.dto?.biometricBlockedReason ||
        'Matumizi ya FacePay/PalmPay kwa mteja huyu yamezuiwa (Blocked) na Admin.',
    };
  }

  // Find whichever linked doc (or server PIN vault) actually stores the customer's Transaction PIN
  let pinHolderUid = resolvedDocId;
  let customerHasPin = Boolean(preUserData.walletPinHash || preUserData.walletPin || preUserData.pin);
  if (!customerHasPin && linkedCustomer) {
    for (const [candUid, candData] of linkedCustomer.candidates.entries()) {
      if (candData?.walletPinHash || candData?.walletPin || candData?.pin) {
        pinHolderUid = candUid;
        customerHasPin = true;
        break;
      }
    }
  }
  if (!customerHasPin) {
    const vaultPin = lookupPinInVault({
      uid: resolvedDocId,
      linkedUids: Array.from(new Set([resolvedDocId, customerId, ...(linkedCustomer?.linkedUids || [])].filter(Boolean))),
      phone: cleanNorm || customerPhone || preUserData.normalizedPhone || preUserData.phoneNumber || preUserData.phone,
    });
    if (vaultPin) {
      customerHasPin = true;
    }
  }

  // Enforce PIN strictly on ALL debits, and on biometric deposits whenever required or PIN exists/provided
  if (isDebit || Boolean(requirePin) || Boolean(customerPin) || (type === 'deposit' && customerHasPin && !isDirectPhoneDeposit)) {
    const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, pinHolderUid, String(customerPin || ''));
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
    // Self-heal PIN hash onto canonical doc if it was only stored on a linked stub doc
    if (pinHolderUid !== resolvedDocId) {
      const pinHolderData = linkedCustomer?.candidates.get(pinHolderUid);
      if (pinHolderData?.walletPinHash) {
        await dbAdmin
          .collection('users')
          .doc(resolvedDocId)
          .set(
            cleanUndefined({
              walletPinHash: pinHolderData.walletPinHash,
              walletPinSalt: pinHolderData.walletPinSalt,
              pinUpdatedAt: pinHolderData.pinUpdatedAt || new Date().toISOString(),
            }),
            { merge: true }
          )
          .catch(() => {});
      }
    }
  }

  let resolvedNotifyPhone = String(customerPhone || cleanNorm || '').trim();
  let resolvedNotifyName = String(customerName || 'Mteja wa PapoPay').trim();
  let computedNextBalance = 0;
  let finalCommAmt = Math.max(0, Math.round(Number(commission || 0)));
  let finalCustomerFee = 0;
  let finalNetCredited = amt;
  let finalTotalDebit = amt;
  let finalPlatformProfit = 0;
  let finalMerchantFee = 0;
  let finalMerchantNetCredited = 0;
  let finalWakalaNewFloat: number | undefined;
  let finalWakalaNewCommission: number | undefined;
  const todayKey = new Date().toISOString().slice(0, 10);
  const treasurySettings = await getPapoPayTreasurySettings(dbAdmin);

  const normalizedCartItems = Array.isArray(cartItems)
    ? cartItems
        .map((c) => ({
          productId: String(c?.productId || c?.id || '').trim(),
          name: String(c?.name || 'Bidhaa').trim().slice(0, 90),
          qty: Math.max(1, Math.min(1000, Math.round(Number(c?.qty || 1)))),
          price: Math.max(0, Math.round(Number(c?.price || 0))),
        }))
        .filter((c) => c.productId || c.name)
    : [];

  try {
    const txOutcome = await dbAdmin.runTransaction(async (tx: any) => {
      // ALL READS FIRST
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

      let terminalRef: any = null;
      let terminalSnap: any = null;
      let wakalaColRef: any = null;
      let wakalaColSnap: any = null;
      if (resolvedWakalaUid && resolvedWakalaUid !== resolvedDocId) {
        terminalRef = dbAdmin.collection('users').doc(resolvedWakalaUid);
        wakalaColRef = dbAdmin.collection('wakalas').doc(resolvedWakalaUid);
        [terminalSnap, wakalaColSnap] = await Promise.all([
          tx.get(terminalRef),
          tx.get(wakalaColRef),
        ]);
      }

      // Read merchant_products for stock validation & decrement
      const productSnaps: Array<{ ref: any; snap: any; qty: number; name: string }> = [];
      if (resolvedScope === 'merchant' && normalizedCartItems.length > 0) {
        for (const item of normalizedCartItems) {
          if (!item.productId) continue;
          const pRef = dbAdmin.collection('merchant_products').doc(item.productId);
          const pSnap = await tx.get(pRef);
          if (pSnap?.exists && pSnap.data()?.merchantUid === resolvedWakalaUid) {
            productSnaps.push({ ref: pRef, snap: pSnap, qty: item.qty, name: item.name });
          }
        }
      }

      // VALIDATIONS
      if (userData.biometricBlocked) {
        return {
          ok: false as const,
          statusCode: 403,
          error: userData.biometricBlockedReason
            ? `Akaunti ya bayometriki imezuiwa na Admin: ${userData.biometricBlockedReason}`
            : 'Matumizi ya FacePay/PalmPay kwa mteja huyu yamezuiwa na Admin.',
        };
      }

      if (userData.walletFrozen || userData.isCardFrozen || userData.status === 'blocked') {
        return {
          ok: false as const,
          statusCode: 403,
          error: 'Akaunti ya mteja imegandishwa kwa sasa. Mteja awasiliane na PapoPay Support.',
        };
      }

      if (isDebit) {
        const unlockCheck = assertWalletOnboardingUnlocked(userData);
        if (!unlockCheck.ok) {
          return {
            ok: false as const,
            statusCode: 403,
            error: unlockCheck.error || 'Pochi ya mteja bado haijawashwa (Weka kuanzia TZS 10,500+ na sajili Uso/Kiganja).',
          };
        }
      }

      const terminalUserRaw = terminalSnap?.exists ? terminalSnap.data() || {} : {};
      const wakalaColRaw = wakalaColSnap?.exists ? wakalaColSnap.data() || {} : {};
      const parseTsMs = (v: any): number => {
        if (typeof v === 'number' && Number.isFinite(v)) return v;
        if (typeof v?.toMillis === 'function') return Number(v.toMillis()) || 0;
        const p = Date.parse(String(v || ''));
        return Number.isFinite(p) ? p : 0;
      };
      const termUserMs = Math.max(parseTsMs(terminalUserRaw.updatedAtMs), parseTsMs(terminalUserRaw.updatedAt));
      const wkColMs = Math.max(parseTsMs(wakalaColRaw.updatedAtMs), parseTsMs(wakalaColRaw.updatedAt));
      const preferWkCol = wkColMs > termUserMs;
      const terminalData = terminalRef
        ? {
            ...wakalaColRaw,
            ...terminalUserRaw,
            ...(preferWkCol && typeof wakalaColRaw.wakalaFloatBalance === 'number'
              ? { wakalaFloatBalance: wakalaColRaw.wakalaFloatBalance }
              : {}),
            ...(preferWkCol && typeof wakalaColRaw.wakalaCommissionBalance === 'number'
              ? { wakalaCommissionBalance: wakalaColRaw.wakalaCommissionBalance }
              : {}),
            ...(preferWkCol && typeof wakalaColRaw.commissionEarned === 'number'
              ? { commissionEarned: wakalaColRaw.commissionEarned }
              : {}),
          }
        : null;
      if (terminalData && (terminalData.status === 'blocked' || terminalData.approvalStatus === 'suspended' || terminalData.biometricTerminalBlocked)) {
        return {
          ok: false as const,
          statusCode: 403,
          error: 'Kituo chako (Wakala/POS) kimesimamishwa na Admin.',
        };
      }

      for (const ps of productSnaps) {
        const curStock = Number(ps.snap.data()?.stock ?? 0);
        if (curStock < ps.qty) {
          return {
            ok: false as const,
            statusCode: 400,
            error: `Stoo ya "${ps.snap.data()?.name || ps.name}" haitoshi (imebaki ${curStock}).`,
          };
        }
      }

      // Compute zero-loss terminal commission / fee / PapoPay platform profit
      let computedComm = 0;
      let customerFee = 0;
      let netCredited = amt;
      let totalCustomerDebit = amt;
      let platformProfit = 0;
      let merchantFeeAmt = 0;
      let merchantNet = amt;
      let nextWakalaFloat: number | undefined;
      let nextWakalaComm: number | undefined;

      if (resolvedScope === 'wakala') {
        if (type === 'deposit') {
          const cashIn = computeWakalaCashInBreakdown(
            amt,
            treasurySettings,
            terminalData?.wakalaDepositCommissionRate ?? treasurySettings.wakalaDepositCommissionPercent
          );
          customerFee = cashIn.customerFee;
          netCredited = cashIn.netCreditedToCustomer;
          computedComm = cashIn.wakalaCommission;
          platformProfit = cashIn.platformProfit;

          if (terminalData) {
            const curFloat = Math.max(0, Math.round(Number(terminalData.wakalaFloatBalance ?? 0) || 0));
            if (curFloat < cashIn.wakalaFloatDebit) {
              return {
                ok: false as const,
                statusCode: 400,
                error: `Float ya Wakala haitoshi (Una TZS ${curFloat.toLocaleString()}). Tafadhali ongeza Float kwanza.`,
              };
            }
            nextWakalaFloat = Math.max(0, curFloat - cashIn.wakalaFloatDebit);
          }
        } else if (type === 'withdraw') {
          const cashOut = computeWakalaCashOutBreakdown(
            amt,
            treasurySettings,
            terminalData?.commissionRate
          );
          customerFee = cashOut.customerFee;
          totalCustomerDebit = cashOut.totalCustomerDebit;
          computedComm = cashOut.wakalaCommission;
          platformProfit = cashOut.platformProfit;

          if (terminalData) {
            const curFloat = Math.max(0, Math.round(Number(terminalData.wakalaFloatBalance ?? 0) || 0));
            nextWakalaFloat = curFloat + cashOut.wakalaFloatCredit;
          }
        } else {
          const ratePct = Math.max(
            0,
            Math.min(10, Number(terminalData?.commissionRate ?? treasurySettings.wakalaWithdrawCommissionPercent ?? 1.2))
          );
          computedComm = ratePct > 0 ? Math.max(50, Math.round((amt * ratePct) / 100)) : 0;
          totalCustomerDebit = amt;
          if (terminalData) {
            const curFloat = Math.max(0, Math.round(Number(terminalData.wakalaFloatBalance ?? 0) || 0));
            if (curFloat < amt) {
              return {
                ok: false as const,
                statusCode: 400,
                error: `Float ya Wakala haitoshi (Una TZS ${curFloat.toLocaleString()}). Tafadhali ongeza Float kwanza.`,
              };
            }
            nextWakalaFloat = Math.max(0, curFloat - amt);
          }
        }
        const curCommBal = Math.max(0, Math.round(Number(terminalData?.wakalaCommissionBalance ?? terminalData?.commissionEarned ?? 0) || 0));
        nextWakalaComm = curCommBal + computedComm;
      } else if (resolvedScope === 'merchant') {
        const rawMerchantRate = terminalData?.merchantFeeRate;
        const feePct = Math.max(
          0,
          Math.min(
            15,
            rawMerchantRate !== undefined && rawMerchantRate !== null && Number(rawMerchantRate) > 0
              ? Number(rawMerchantRate)
              : Number(treasurySettings.defaultMerchantFeePercent ?? 1.0)
          )
        );
        merchantFeeAmt = Math.round((amt * feePct) / 100);
        merchantNet = Math.max(0, amt - merchantFeeAmt);
        computedComm = merchantFeeAmt;
        platformProfit = merchantFeeAmt;
        customerFee = 0;
        totalCustomerDebit = amt;
      }

      // Enforce daily Face/Palm spend limit on debits
      const dailyLimit = Number(userData.faceDailyLimit || treasurySettings.facePayDefaultDailyLimit || 500000);
      const prevSpentToday =
        userData.bioDailySpentDate === todayKey ? Number(userData.bioDailySpentTzs || 0) : 0;
      if (isDebit && prevSpentToday + totalCustomerDebit > dailyLimit) {
        return {
          ok: false as const,
          statusCode: 403,
          error: `Kikomo cha matumizi ya Face/Palm kwa siku (TZS ${dailyLimit.toLocaleString()}) kimefikiwa.`,
        };
      }

      const currentBalance = Number(userData.walletBalance || 0);
      if (isDebit && currentBalance < totalCustomerDebit) {
        return {
          ok: false as const,
          statusCode: 402,
          insufficientBalance: true,
          error:
            customerFee > 0
              ? `Salio la mteja halitoshi kukamilisha TZS ${amt.toLocaleString()} + Ada TZS ${customerFee.toLocaleString()} (Jumla TZS ${totalCustomerDebit.toLocaleString()}). Salio lililopo: TZS ${currentBalance.toLocaleString()}.`
              : 'Salio la mteja halitoshi kukamilisha muamala huu. Mteja anaweza kuangalia salio lake kwenye PapoPay App au WhatsApp.',
        };
      }

      const nextBalance = type === 'deposit' ? currentBalance + netCredited : currentBalance - totalCustomerDebit;
      const prevActivatedTotal = Number(userData.activationDepositedTotalTzs || 0);
      const nextActivatedTotal = type === 'deposit' ? prevActivatedTotal + amt : prevActivatedTotal;
      const shouldActivateNow =
        type === 'deposit' &&
        (amt >= ACTIVATION_MIN_DEPOSIT_TZS ||
          nextActivatedTotal >= ACTIVATION_MIN_DEPOSIT_TZS ||
          userData.walletActivated === true);
      const now = new Date();
      const nowMs = Date.now();
      const walletTxType =
        type === 'deposit'
          ? 'WALLET_DEPOSIT'
          : type === 'withdraw'
          ? 'MOBILE_MONEY_WITHDRAWAL'
          : 'MONEY_SENT';
      const direction = type === 'deposit' ? 'credit' : 'debit';

      const isGenericName = (v: any) => {
        const s = String(v || '').trim().toLowerCase();
        return (
          !s ||
          s === 'mteja wa papopay' ||
          s === 'mteja' ||
          s === 'papopay' ||
          s === 'papopay wallet' ||
          s === 'customer' ||
          /^mteja\s*\(?\+?\d/.test(s)
        );
      };
      const bestCustomerFullName =
        [userData.fullName, userData.displayName, customerName].find((n) => !isGenericName(n)) ||
        userData.fullName ||
        userData.displayName ||
        customerName ||
        'Mteja wa PapoPay';
      const bestCustomerDisplayName =
        [userData.displayName, userData.fullName, customerName].find((n) => !isGenericName(n)) ||
        userData.displayName ||
        userData.fullName ||
        customerName ||
        'Mteja wa PapoPay';
      const nowIso = now.toISOString();

      // ALL WRITES
      tx.set(
        userRef,
        cleanUndefined({
          uid: resolvedDocId,
          fullName: bestCustomerFullName,
          displayName: bestCustomerDisplayName,
          phone: userData.phone || customerPhone || cleanNorm || undefined,
          phoneNumber: userData.phoneNumber || customerPhone || cleanNorm || undefined,
          normalizedPhone: userData.normalizedPhone || cleanNorm || undefined,
          walletBalance: nextBalance,
          ...(type === 'deposit' ? { activationDepositedTotalTzs: nextActivatedTotal } : {}),
          ...(shouldActivateNow
            ? {
                walletActivated: true,
                walletActivatedAt: userData.walletActivatedAt || nowIso,
                activationMethod: userData.activationMethod || 'wakala_cash_in',
              }
            : {}),
          ...(isDebit
            ? {
                bioDailySpentDate: todayKey,
                bioDailySpentTzs: prevSpentToday + totalCustomerDebit,
              }
            : {}),
          updatedAt: nowIso,
          updatedAtMs: nowMs,
        }),
        { merge: true }
      );

      // Update Merchant or Wakala server wallet/float/commission (always persist with merge:true even if doc was freshly created)
      if (terminalRef && terminalData) {
        if (resolvedScope === 'merchant') {
          const curMerchantWallet = Number(terminalData.walletBalance || 0);
          const curUnsettled = Number(terminalData.merchantUnsettledBalance ?? curMerchantWallet);
          const curSalesTotal = Number(terminalData.merchantSalesTotal || 0);
          tx.set(
            terminalRef,
            {
              walletBalance: curMerchantWallet + merchantNet,
              merchantUnsettledBalance: curUnsettled + merchantNet,
              merchantSalesTotal: curSalesTotal + amt,
              updatedAt: nowIso,
              updatedAtMs: nowMs,
            },
            { merge: true }
          );
        } else {
          const patch: Record<string, any> = {
            wakalaCommissionBalance: nextWakalaComm,
            commissionEarned: nextWakalaComm,
            wakalaTotalCommissionEarned: Number(terminalData.wakalaTotalCommissionEarned ?? 0) + computedComm,
            updatedAt: nowIso,
            updatedAtMs: nowMs,
          };
          if (typeof nextWakalaFloat === 'number') {
            patch.wakalaFloatBalance = nextWakalaFloat;
          }
          tx.set(terminalRef, patch, { merge: true });
          if (wakalaColRef) {
            tx.set(wakalaColRef, patch, { merge: true });
          }
        }
      }

      // Decrement Merchant Product stock
      for (const ps of productSnaps) {
        const curStock = Number(ps.snap.data()?.stock ?? 0);
        tx.set(
          ps.ref,
          {
            stock: Math.max(0, curStock - ps.qty),
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }

      tx.set(
        paymentRef,
        cleanUndefined({
          txId,
          uid: resolvedDocId,
          customerId: resolvedDocId,
          customerName: bestCustomerFullName,
          customerPhone: userData.phone || customerPhone || cleanNorm,
          normalizedPhone: userData.normalizedPhone || cleanNorm,
          operation: type,
          typeLabel,
          amount: amt,
          fee: resolvedScope === 'merchant' ? merchantFeeAmt : customerFee,
          netCredited: type === 'deposit' ? netCredited : undefined,
          totalDebit: isDebit ? totalCustomerDebit : undefined,
          commission: computedComm,
          platformProfit,
          merchantNetCredited: resolvedScope === 'merchant' ? merchantNet : undefined,
          items: normalizedCartItems.length > 0 ? normalizedCartItems : undefined,
          wakalaId,
          wakalaUid: resolvedWakalaUid,
          wakalaName,
          terminalScope: resolvedScope,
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
          customerPhone: userData.phone || customerPhone || cleanNorm || undefined,
          normalizedPhone: userData.normalizedPhone || cleanNorm || undefined,
          wakalaUid: resolvedWakalaUid,
          wakalaId,
          wakalaName,
          terminalScope: resolvedScope,
          transactionId: txId,
          refCode: txId,
          type: walletTxType,
          typeLabel,
          title: typeLabel,
          subtitle:
            customerFee > 0
              ? `${wakalaName} • ${securityMethod} • Ada TZS ${customerFee.toLocaleString()}`
              : `${wakalaName} • ${securityMethod}`,
          direction,
          amount: type === 'deposit' ? netCredited : amt,
          grossAmount: amt,
          fee: resolvedScope === 'merchant' ? merchantFeeAmt : customerFee,
          totalAmount: type === 'deposit' ? netCredited : totalCustomerDebit,
          platformProfit,
          balanceAfter: nextBalance,
          status: 'completed',
          paymentMethod:
            String(securityMethod || '').toLowerCase().includes('palm') ||
            String(securityMethod || '').toLowerCase().includes('kiganja')
              ? 'PapoPay PalmPay'
              : securityMethod === 'Direct Phone Deposit'
              ? 'Wakala Direct Deposit'
              : 'PapoPay FacePay',
          createdAt: now,
          createdAtMs: nowMs,
        }),
        { merge: true }
      );

      if (platformProfit > 0) {
        const revSource =
          resolvedScope === 'merchant'
            ? 'merchant_pos'
            : type === 'deposit'
            ? 'wakala_deposit'
            : 'wakala_withdraw';
        tx.set(
          dbAdmin.collection('platform_revenue').doc(`${txId}-REV`),
          cleanUndefined({
            id: `${txId}-REV`,
            refCode: txId,
            source: revSource,
            amount: platformProfit,
            grossFee: resolvedScope === 'merchant' ? merchantFeeAmt : customerFee,
            wakalaCommission: resolvedScope === 'wakala' ? computedComm : 0,
            principalAmount: amt,
            uid: resolvedDocId,
            wakalaUid: resolvedWakalaUid,
            wakalaName,
            createdAt: now.toISOString(),
            createdAtMs: nowMs,
          }),
          { merge: true }
        );
      }

      return {
        ok: true as const,
        nextBalance,
        phone: String(userData.phone || userData.phoneNumber || customerPhone || cleanNorm || '').trim(),
        name: String(userData.fullName || userData.displayName || customerName || 'Mteja wa PapoPay').trim(),
        computedComm,
        customerFee,
        netCredited,
        totalCustomerDebit,
        platformProfit,
        merchantFeeAmt,
        merchantNet,
        nextWakalaFloat,
        nextWakalaComm,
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
    finalCommAmt = txOutcome.computedComm;
    finalCustomerFee = txOutcome.customerFee;
    finalNetCredited = txOutcome.netCredited;
    finalTotalDebit = txOutcome.totalCustomerDebit;
    finalPlatformProfit = txOutcome.platformProfit;
    finalMerchantFee = txOutcome.merchantFeeAmt;
    finalMerchantNetCredited = resolvedScope === 'merchant' ? txOutcome.merchantNet : 0;
    finalWakalaNewFloat = txOutcome.nextWakalaFloat;
    finalWakalaNewCommission = txOutcome.nextWakalaComm;

    // Immediately flush ledger store to disk so Wakala float/commission & customer debit survive restarts
    flushPersistentLedgerStoreNow();

    // When running without Firebase Admin SDK, also mirror Wakala's own float/commission patch to Firestore REST
    if (
      resolvedScope === 'wakala' &&
      !isFirebaseAdminSdkReady() &&
      callerIdToken &&
      resolvedWakalaUid &&
      resolvedWakalaUid === authenticatedCallerUid
    ) {
      const restNowMs = Date.now();
      const restPatch = cleanUndefined({
        ...(typeof finalWakalaNewFloat === 'number' ? { wakalaFloatBalance: finalWakalaNewFloat } : {}),
        ...(typeof finalWakalaNewCommission === 'number'
          ? { wakalaCommissionBalance: finalWakalaNewCommission, commissionEarned: finalWakalaNewCommission }
          : {}),
        updatedAt: new Date(restNowMs).toISOString(),
        updatedAtMs: restNowMs,
      });
      await firestoreRestSetDoc('users', resolvedWakalaUid, restPatch, callerIdToken, true).catch(() => false);
    }

    // Emit instant in-app notifications for customer and terminal owner
    await Promise.allSettled([
      emitInAppNotification(dbAdmin, {
        userId: resolvedDocId,
        title: type === 'deposit' ? 'Pesa Imewekwa PapoWallet' : `Malipo ya ${typeLabel}`,
        body:
          type === 'deposit'
            ? `Umeweka TZS ${amt.toLocaleString()} kwa ${wakalaName}${
                finalCustomerFee > 0 ? ` (Ada TZS ${finalCustomerFee.toLocaleString()}, Imeingia +TZS ${finalNetCredited.toLocaleString()})` : ''
              }. Salio: TZS ${computedNextBalance.toLocaleString()}.`
            : `Umelipa TZS ${amt.toLocaleString()}${
                finalCustomerFee > 0 ? ` + Ada TZS ${finalCustomerFee.toLocaleString()}` : ''
              } kwa ${wakalaName} (${securityMethod}). Salio: TZS ${computedNextBalance.toLocaleString()}.`,
        type: resolvedScope === 'merchant' ? 'merchant_pos' : 'wakala',
        importance: 'important',
        actionUrl: `/verify-receipt/${txId}`,
      }),
      resolvedWakalaUid && resolvedWakalaUid !== resolvedDocId
        ? emitInAppNotification(dbAdmin, {
            userId: resolvedWakalaUid,
            title:
              resolvedScope === 'merchant'
                ? 'Malipo ya POS Yamepokelewa'
                : `Muamala wa Wakala (${typeLabel})`,
            body:
              resolvedScope === 'merchant'
                ? `${resolvedNotifyName} amelipa TZS ${amt.toLocaleString()} (Wavu: TZS ${finalMerchantNetCredited.toLocaleString()}). Rejea #${txId}.`
                : `${resolvedNotifyName} • TZS ${amt.toLocaleString()} • Kamisheni: +TZS ${finalCommAmt.toLocaleString()}.`,
            type: resolvedScope === 'merchant' ? 'merchant' : 'wakala',
            importance: 'normal',
            actionUrl: resolvedScope === 'merchant' ? '/merchant' : '/wakala',
          })
        : Promise.resolve(null),
    ]);
  } catch (err: any) {
    console.error('[WakalaFaceSync] recordWakalaFaceTxServer transaction error:', err);
    return {
      ok: false,
      statusCode: 500,
      error: err?.message || 'Imeshindikana kukamilisha muamala kwenye seva.',
    };
  }

  // Invalidate biometric assertion token immediately after successful commit so it cannot be replayed
  if (biometricAssertionToken && tokenMatchesCustomer) {
    consumeBiometricAssertionToken(biometricAssertionToken);
  }
  if (isDebit) {
    const mirrorEntry = serverInternalRecords.get(cleanNorm || resolvedDocId) || serverInternalRecords.get(resolvedDocId);
    if (mirrorEntry) {
      const nextSpent = Number(mirrorEntry.dto.dailySpentToday || 0) + finalTotalDebit;
      const limit = Number(mirrorEntry.dto.dailyLimit || mirrorEntry.dailyLimit || 500000);
      mirrorEntry.dto.dailySpentToday = nextSpent;
      mirrorEntry.dto.remainingDailyLimit = Math.max(0, limit - nextSpent);
    }
  }

  return {
    ok: true,
    txId,
    type,
    amount: amt,
    fee: resolvedScope === 'merchant' ? finalMerchantFee : finalCustomerFee,
    netCredited: type === 'deposit' ? finalNetCredited : undefined,
    totalCustomerDebit: isDebit ? finalTotalDebit : undefined,
    platformProfit: finalPlatformProfit,
    commission: finalCommAmt,
    merchantFee: finalMerchantFee,
    merchantNetCredited: finalMerchantNetCredited,
    wakalaNewFloat: finalWakalaNewFloat,
    wakalaNewCommission: finalWakalaNewCommission,
    privateCustomerNotify: {
      phone: resolvedNotifyPhone,
      name: resolvedNotifyName,
      newBalance: computedNextBalance,
    },
  };
}

export function clearWakalaFaceMirrorEntry(uidOrPhone: string): void {
  ensureBioVaultHydrated();
  const cleanId = String(uidOrPhone || '').trim();
  const cleanNorm = normalizeTzPhoneServer(cleanId);
  let removed = false;
  for (const [key, entry] of serverInternalRecords.entries()) {
    if (
      key === cleanId ||
      (cleanNorm && (key === cleanNorm || entry.dto.normalizedPhone === cleanNorm)) ||
      entry.dto.id === cleanId ||
      entry.dto.uid === cleanId
    ) {
      serverInternalRecords.delete(key);
      removed = true;
    }
  }
  if (removed) persistBioVaultSnapshot();
}

export function updateWakalaFaceMirrorLimit(uidOrPhone: string, dailyLimit: number): void {
  ensureBioVaultHydrated();
  const cleanId = String(uidOrPhone || '').trim();
  const cleanNorm = normalizeTzPhoneServer(cleanId);
  let updated = false;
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
      updated = true;
    }
  }
  if (updated) persistBioVaultSnapshot();
}

export function setWakalaFaceMirrorBlocked(
  uidOrPhone: string,
  blocked: boolean,
  reason?: string
): void {
  ensureBioVaultHydrated();
  const cleanId = String(uidOrPhone || '').trim();
  const cleanNorm = normalizeTzPhoneServer(cleanId);
  const nowIso = new Date().toISOString();
  let updated = false;
  for (const [key, entry] of serverInternalRecords.entries()) {
    if (
      key === cleanId ||
      (cleanNorm && (key === cleanNorm || entry.dto.normalizedPhone === cleanNorm)) ||
      entry.dto.id === cleanId ||
      entry.dto.uid === cleanId
    ) {
      serverInternalRecords.set(key, {
        ...entry,
        dto: {
          ...entry.dto,
          biometricBlocked: blocked,
          biometricBlockedAt: blocked ? nowIso : undefined,
          biometricBlockedReason: blocked ? reason || 'Imeblokwa na Admin' : undefined,
        },
      });
      updated = true;
    }
  }
  if (updated) persistBioVaultSnapshot();
}

export function deleteWakalaFaceMirrorUser(uidOrPhone: string): boolean {
  ensureBioVaultHydrated();
  const cleanId = String(uidOrPhone || '').trim();
  const cleanNorm = normalizeTzPhoneServer(cleanId);
  let removed = false;
  for (const [key, entry] of serverInternalRecords.entries()) {
    if (
      key === cleanId ||
      (cleanNorm && (key === cleanNorm || entry.dto.normalizedPhone === cleanNorm)) ||
      entry.dto.id === cleanId ||
      entry.dto.uid === cleanId
    ) {
      serverInternalRecords.delete(key);
      removed = true;
    }
  }
  if (removed) persistBioVaultSnapshot();
  return removed;
}

export async function adminPatchOrDeleteFirestoreUserRest(
  docId: string,
  callerIdToken: string | undefined,
  fieldsObj?: Record<string, any> | null,
  deleteDoc = false
): Promise<boolean> {
  const token = String(callerIdToken || '').trim();
  const target = getFirebaseRestTarget();
  if (!token || !docId || !target) return false;
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}/databases/${encodeURIComponent(target.databaseId)}/documents/users/${encodeURIComponent(docId)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    if (deleteDoc) {
      const res = await fetch(baseUrl, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      return res.ok;
    }
    if (!fieldsObj) return false;
    const fieldPaths: string[] = [];
    const encodedFields: Record<string, any> = {};
    for (const [k, v] of Object.entries(fieldsObj)) {
      const enc = encodeFirestoreRestValue(v);
      if (enc !== undefined) {
        encodedFields[k] = enc;
        fieldPaths.push(k);
      }
    }
    if (fieldPaths.length === 0) return false;
    const query = fieldPaths.map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`).join('&');
    const res = await fetch(`${baseUrl}?${query}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields: encodedFields }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    return res.ok;
  } catch {
    return false;
  }
}

export interface PortalTransactionDTO {
  id: string;
  txId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  type: string;
  typeLabel: string;
  amount: number;
  commission: number;
  wakalaId: string;
  wakalaUid?: string;
  wakalaName: string;
  terminalScope: 'wakala' | 'merchant' | 'customer';
  securityMethod: string;
  faceConfidence?: number;
  extraNote?: string;
  status: string;
  timestamp: string;
  createdAtMs: number;
}

export async function listPortalTransactions(
  dbAdmin: any,
  opts: {
    scope: 'wakala' | 'merchant' | 'all';
    wakalaUid?: string;
    wakalaId?: string;
    limit?: number;
  }
): Promise<PortalTransactionDTO[]> {
  if (!dbAdmin) return [];
  const maxLimit = Math.min(200, Math.max(10, Number(opts.limit || 80)));
  try {
    const snap = await dbAdmin.collection('payments').limit(250).get().catch(() => null);
    if (!snap || snap.empty) return [];

    const rows: PortalTransactionDTO[] = [];
    for (const d of snap.docs || []) {
      const p = d.data() || {};
      const op = String(p.operation || p.type || '');
      const inferredScope: 'wakala' | 'merchant' | 'customer' =
        p.terminalScope === 'merchant' || op === 'merchant_pos'
          ? 'merchant'
          : p.terminalScope === 'wakala' || ['deposit', 'withdraw', 'airtime', 'bill'].includes(op)
          ? 'wakala'
          : 'customer';

      if (opts.scope !== 'all' && inferredScope !== opts.scope) {
        continue;
      }

      // When non-admin caller requests their station ledger, scope to their wakalaUid OR station wakalaId
      if (opts.wakalaUid || opts.wakalaId) {
        const matchesUid = opts.wakalaUid && p.wakalaUid && p.wakalaUid === opts.wakalaUid;
        const matchesStation = opts.wakalaId && p.wakalaId && p.wakalaId === opts.wakalaId;
        if (opts.wakalaUid && p.wakalaUid && !matchesUid && !matchesStation) {
          continue;
        }
        if (!p.wakalaUid && opts.wakalaId && p.wakalaId && !matchesStation) {
          continue;
        }
      }

      const createdAtMs =
        typeof p.createdAtMs === 'number'
          ? p.createdAtMs
          : typeof p.createdAt?.toMillis === 'function'
          ? p.createdAt.toMillis()
          : p.createdAt
          ? Date.parse(String(p.createdAt)) || 0
          : 0;

      rows.push({
        id: String(p.txId || d.id),
        txId: String(p.txId || d.id),
        customerId: String(p.customerId || p.uid || ''),
        customerName: String(p.customerName || 'Mteja wa PapoPay'),
        customerPhone: String(p.customerPhone || p.normalizedPhone || ''),
        type: op || 'deposit',
        typeLabel: String(p.typeLabel || op || 'Muamala'),
        amount: Number(p.amount || 0),
        commission: Number(p.commission || 0),
        wakalaId: String(p.wakalaId || ''),
        wakalaUid: p.wakalaUid ? String(p.wakalaUid) : undefined,
        wakalaName: String(p.wakalaName || 'Kituo cha PapoPay'),
        terminalScope: inferredScope,
        securityMethod: String(p.securityMethod || 'FacePay'),
        faceConfidence: typeof p.faceConfidence === 'number' ? p.faceConfidence : undefined,
        extraNote: p.extraNote ? String(p.extraNote) : undefined,
        status: String(p.status || 'completed'),
        timestamp: createdAtMs ? new Date(createdAtMs).toISOString() : new Date().toISOString(),
        createdAtMs,
      });
    }

    rows.sort((a, b) => b.createdAtMs - a.createdAtMs);
    return rows.slice(0, maxLimit);
  } catch (err) {
    console.warn('[WakalaFaceSync] listPortalTransactions warning:', err);
    return [];
  }
}
