import { cleanUndefined } from './getFirestoreDb.js';
import {
  hashTransactionPin,
  validatePinFormat,
  verifyTransactionPinRecord,
} from './userAuth.js';

export interface WakalaFaceCustomerDTO {
  id: string;
  uid?: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  faceEmbeddingId: string;
  faceDescriptor?: number[];
  faceTemplates?: Array<{ label: string; descriptor: number[] }>;
  hasFaceEnrolled?: boolean;
  hasPalmEnrolled?: boolean;
  palmEmbeddingId?: string;
  palmDescriptor?: number[];
  palmTemplates?: Array<{ label: string; descriptor: number[]; handedness?: 'Left' | 'Right' | 'Any' }>;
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
  // Strictly internal for Admin Overview; never returned by Wakala/POS/Kiosk API routes
  adminOnlyWalletBalance?: number;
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

// Server-side in-memory mirror (NEVER stores walletBalance or PIN)
const serverFaceMirror = new Map<string, WakalaFaceCustomerDTO>();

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

const PALM_DESCRIPTOR_LEN = 96;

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

function stripPrivateFields(dto: WakalaFaceCustomerDTO, includeAdminBalance?: boolean): WakalaFaceCustomerDTO {
  if (includeAdminBalance) return dto;
  const { adminOnlyWalletBalance: _omitted, ...safe } = dto;
  return safe;
}

function mapUserDocToDTO(
  docId: string,
  data: any,
  opts?: { includeAdminBalance?: boolean }
): WakalaFaceCustomerDTO {
  const phone = String(data.phone || data.phoneNumber || '').trim();
  const norm = normalizeTzPhoneServer(data.normalizedPhone || phone);
  const hasFace = Boolean(data.hasFaceEnrolled);
  const hasPalm = Boolean(data.hasPalmEnrolled);
  const hasPinSet = Boolean(data.walletPinHash || data.walletPin || data.pin);

  const dto: WakalaFaceCustomerDTO = {
    id: docId,
    uid: docId,
    name: String(data.fullName || data.displayName || data.name || 'Mteja wa PapoPay').trim(),
    phone: phone || norm,
    normalizedPhone: norm,
    faceEmbeddingId: hasFace
      ? String(data.faceEmbeddingId || `EMB-FS-${docId.slice(0, 6)}`)
      : 'NOT_ENROLLED',
    faceDescriptor: sanitizeDescriptorServer(data.faceDescriptor),
    faceTemplates: sanitizeTemplatesServer(data.faceTemplates),
    hasFaceEnrolled: hasFace,
    hasPalmEnrolled: hasPalm,
    palmEmbeddingId: hasPalm
      ? String(data.palmEmbeddingId || `PALM-FS-${docId.slice(0, 6)}`)
      : undefined,
    palmDescriptor: sanitizePalmDescriptorServer(data.palmDescriptor),
    palmTemplates: sanitizePalmTemplatesServer(data.palmTemplates),
    palmPhotoUrl: data.palmPhotoUrl ? String(data.palmPhotoUrl) : undefined,
    palmHandedness:
      data.palmHandedness === 'Left' || data.palmHandedness === 'Right' || data.palmHandedness === 'Any'
        ? data.palmHandedness
        : undefined,
    palmRegisteredAt: data.palmRegisteredAt ? String(data.palmRegisteredAt) : undefined,
    biometricProfile: data.biometricProfile,
    photoUrl: String(data.facePhotoUrl || data.palmPhotoUrl || data.photoURL || DEFAULT_AVATAR),
    isRegistered: hasFace,
    hasAccountButNoFace: !hasFace,
    hasPinSet,
    nidaNumber: data.nidaNumber ? String(data.nidaNumber) : undefined,
    dailyLimit: Number(data.faceDailyLimit || 500000),
    enrolledAt: data.faceRegisteredAt ? String(data.faceRegisteredAt) : (data.palmRegisteredAt ? String(data.palmRegisteredAt) : undefined),
    source: 'firestore',
  };

  if (opts?.includeAdminBalance) {
    dto.adminOnlyWalletBalance = typeof data.walletBalance === 'number' ? data.walletBalance : 0;
  }

  return dto;
}

function mergeDTO(
  prev: WakalaFaceCustomerDTO | undefined,
  next: WakalaFaceCustomerDTO
): WakalaFaceCustomerDTO {
  if (!prev) return next;
  const hasFace = Boolean(next.hasFaceEnrolled || next.isRegistered || prev.hasFaceEnrolled || prev.isRegistered);
  const hasPalm = Boolean(next.hasPalmEnrolled || prev.hasPalmEnrolled);
  return {
    ...prev,
    ...next,
    name:
      next.name && next.name !== 'Mteja wa PapoPay'
        ? next.name
        : prev.name,
    faceDescriptor: next.faceDescriptor || prev.faceDescriptor,
    faceTemplates: next.faceTemplates || prev.faceTemplates,
    hasFaceEnrolled: hasFace,
    hasPalmEnrolled: hasPalm,
    palmEmbeddingId: next.palmEmbeddingId || prev.palmEmbeddingId,
    palmDescriptor: next.palmDescriptor || prev.palmDescriptor,
    palmTemplates: next.palmTemplates || prev.palmTemplates,
    palmPhotoUrl: next.palmPhotoUrl || prev.palmPhotoUrl,
    palmHandedness: next.palmHandedness || prev.palmHandedness,
    palmRegisteredAt: next.palmRegisteredAt || prev.palmRegisteredAt,
    biometricProfile: next.biometricProfile || prev.biometricProfile,
    photoUrl:
      next.photoUrl && next.photoUrl !== DEFAULT_AVATAR ? next.photoUrl : prev.photoUrl,
    hasPinSet: Boolean(next.hasPinSet || prev.hasPinSet),
    isRegistered: hasFace,
    hasAccountButNoFace: !hasFace,
    ...(typeof next.adminOnlyWalletBalance === 'number'
      ? { adminOnlyWalletBalance: next.adminOnlyWalletBalance }
      : typeof prev.adminOnlyWalletBalance === 'number'
      ? { adminOnlyWalletBalance: prev.adminOnlyWalletBalance }
      : {}),
  };
}

export async function listWakalaFaceCustomers(
  dbAdmin: any,
  opts?: { includeAdminBalance?: boolean }
): Promise<WakalaFaceCustomerDTO[]> {
  const includeAdminBalance = Boolean(opts?.includeAdminBalance);
  const byKey = new Map<string, WakalaFaceCustomerDTO>();

  const put = (dto: WakalaFaceCustomerDTO) => {
    if (!dto || DEMO_CLIENT_IDS.has(dto.id)) return;
    const key = dto.normalizedPhone || dto.uid || dto.id;
    if (!key) return;
    byKey.set(key, mergeDTO(byKey.get(key), dto));
  };

  for (const cached of serverFaceMirror.values()) {
    put(stripPrivateFields(cached, false));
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
          const dto = mapUserDocToDTO(d.id, data, { includeAdminBalance });
          if (requireBio && !dto.phone && dto.name === 'Mteja wa PapoPay' && !dto.isRegistered && !dto.hasPalmEnrolled) {
            continue;
          }
          if (dto.phone || dto.name !== 'Mteja wa PapoPay' || dto.isRegistered || dto.hasPalmEnrolled) {
            put(dto);
            const key = dto.normalizedPhone || dto.id;
            if (key && (dto.isRegistered || dto.hasPalmEnrolled)) {
              serverFaceMirror.set(
                key,
                stripPrivateFields(byKey.get(key) || dto, false)
              );
            }
          }
        }
      };

      ingestSnap(faceSnap, false);
      ingestSnap(palmSnap, false);
      ingestSnap(custSnap, true);
    } catch (err) {
      console.warn('[WakalaFaceSync] listWakalaFaceCustomers warning:', err);
    }
  }

  // Enrolled faces/palms first, newest enrolledAt first (strictly strip adminOnlyWalletBalance unless Admin requested)
  return Array.from(byKey.values())
    .map((dto) => stripPrivateFields(dto, includeAdminBalance))
    .sort((a, b) => {
      const aAny = a.isRegistered || Boolean(a.hasPalmEnrolled);
      const bAny = b.isRegistered || Boolean(b.hasPalmEnrolled);
      if (aAny !== bAny) return aAny ? -1 : 1;
      const ta = a.enrolledAt ? Date.parse(a.enrolledAt) || 0 : 0;
      const tb = b.enrolledAt ? Date.parse(b.enrolledAt) || 0 : 0;
      return tb - ta;
    });
}

export async function upsertWakalaFaceCustomer(
  dbAdmin: any,
  input: any,
  _opts?: { preserveExistingBalance?: boolean }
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

  // Preserve existing balance strictly on server; new accounts start at 0 (deposits go atomically via recordWakalaFaceTxServer)
  const preservedBalance =
    typeof existingData?.walletBalance === 'number' ? existingData.walletBalance : 0;

  // Store PIN safely as scrypt hash when creating or when explicit valid PIN provided and user lacks a hashed PIN
  let pinFields: { walletPinHash?: string; walletPinSalt?: string } = {};
  const hasExistingPin = Boolean(
    existingData?.walletPinHash || existingData?.walletPin || existingData?.pin
  );
  if (!hasExistingPin) {
    const candidatePin = validatePinFormat(String(input.pin || '')).valid
      ? String(input.pin).trim()
      : '1234';
    const hashed = hashTransactionPin(candidatePin);
    pinFields = {
      walletPinHash: hashed.hash,
      walletPinSalt: hashed.salt,
    };
  }

  const nowIso = String(input.enrolledAt || new Date().toISOString());
  const willSetFace = Boolean(
    descriptor ||
      templates ||
      input.hasFaceEnrolled === true ||
      (!isPalmMode && !palmDescriptor && !palmTemplates)
  );
  const willSetPalm = Boolean(
    palmDescriptor ||
      palmTemplates ||
      input.hasPalmEnrolled === true ||
      input.enrollMode === 'palm'
  );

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

  // Guard size of photoUrl so Firestore doc stays comfortably < 950KB
  const safePhotoUrl =
    resolvedPhotoUrl.startsWith('data:') && resolvedPhotoUrl.length > 520_000
      ? existingData?.facePhotoUrl || DEFAULT_AVATAR
      : resolvedPhotoUrl;

  const safePalmPhotoUrl =
    rawPalmPhotoUrl && !(rawPalmPhotoUrl.startsWith('data:') && rawPalmPhotoUrl.length > 350_000)
      ? rawPalmPhotoUrl
      : existingData?.palmPhotoUrl;

  const firestorePayload: any = cleanUndefined({
    uid: docId,
    fullName: cleanName,
    displayName: cleanName,
    phone: cleanPhone || existingData?.phone || normPhone,
    phoneNumber: cleanPhone || existingData?.phoneNumber || normPhone,
    normalizedPhone: normPhone || existingData?.normalizedPhone,
    hasFaceEnrolled,
    facePhotoUrl: safePhotoUrl,
    faceEmbeddingId: embeddingId,
    faceDescriptor: descriptor || existingData?.faceDescriptor,
    faceTemplates: templates || existingData?.faceTemplates,
    hasPalmEnrolled,
    palmEmbeddingId,
    palmDescriptor: palmDescriptor || existingData?.palmDescriptor,
    palmTemplates: palmTemplates || existingData?.palmTemplates,
    palmPhotoUrl: safePalmPhotoUrl,
    palmHandedness: input.palmHandedness || existingData?.palmHandedness,
    palmRegisteredAt: hasPalmEnrolled ? (existingData?.palmRegisteredAt || String(input.palmRegisteredAt || nowIso)) : existingData?.palmRegisteredAt,
    biometricProfile: input.biometricProfile || existingData?.biometricProfile,
    faceDailyLimit: Number(input.dailyLimit || existingData?.faceDailyLimit || 500000),
    faceRegisteredAt: hasFaceEnrolled ? (existingData?.faceRegisteredAt || nowIso) : existingData?.faceRegisteredAt,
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

  const savedDto = stripPrivateFields(mapUserDocToDTO(docId, { ...existingData, ...firestorePayload }), false);
  const mirrorKey = savedDto.normalizedPhone || savedDto.id;
  if (mirrorKey) {
    serverFaceMirror.set(mirrorKey, mergeDTO(serverFaceMirror.get(mirrorKey), savedDto));
  }

  return { ok: true, customer: savedDto };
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
      (hasLocalDescriptor && (!remoteMatch.faceDescriptor || remoteMatch.faceDescriptor.length !== 128)) ||
      (isPalmEnr && !remoteMatch.hasPalmEnrolled) ||
      (hasLocalPalm && (!remoteMatch.palmDescriptor || remoteMatch.palmDescriptor.length !== PALM_DESCRIPTOR_LEN));

    if (remoteNeedsData) {
      const res = await upsertWakalaFaceCustomer(dbAdmin, rec, { preserveExistingBalance: true });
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
    return {
      ok: true,
      txId,
      type,
      amount: amt,
      commission: commAmt,
    };
  }

  if (!isRealCustomer) {
    // Non-real/demo simulation: record audit event without mutating customer wallet or revealing balance
    try {
      await dbAdmin
        .collection('payments')
        .doc(txId)
        .set(
          cleanUndefined({
            txId,
            customerId,
            customerName: customerName || 'Mteja wa PapoPay',
            customerPhone: customerPhone || cleanNorm,
            normalizedPhone: cleanNorm,
            operation: type,
            typeLabel,
            amount: amt,
            commission: commAmt,
            wakalaId,
            wakalaName,
            securityMethod,
            faceConfidence: faceConfidence ?? null,
            extraNote: extraNote ?? null,
            status: 'completed',
            createdAt: new Date(),
          }),
          { merge: true }
        );
    } catch {}

    return {
      ok: true,
      txId,
      type,
      amount: amt,
      commission: commAmt,
    };
  }

  // Resolve canonical user doc outside/before transaction if customerId does not directly exist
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

  let resolvedNotifyPhone = String(customerPhone || cleanNorm || '').trim();
  let resolvedNotifyName = String(customerName || 'Mteja wa PapoPay').trim();
  let computedNextBalance = 0;

  try {
    const txOutcome = await dbAdmin.runTransaction(async (tx: any) => {
      const userRef = dbAdmin.collection('users').doc(resolvedDocId);
      const userSnap = await tx.get(userRef);
      const userData = userSnap?.exists ? userSnap.data() || {} : {};

      if (userData.walletFrozen || userData.isCardFrozen || userData.status === 'blocked') {
        return {
          ok: false as const,
          statusCode: 403,
          error: 'Akaunti ya mteja imegandishwa kwa sasa. Mteja awasiliane na PapoPay Support.',
        };
      }

      if (type === 'withdraw' || Boolean(requirePin) || Boolean(customerPin)) {
        const pinCheck = verifyTransactionPinRecord(userData, String(customerPin || ''));
        if (!pinCheck.ok) {
          if (pinCheck.code === 'PIN_NOT_SET') {
            return {
              ok: false as const,
              statusCode: 403,
              error: 'Mteja hajaweka PIN ya PapoPay. Mteja aweke PIN kwenye akaunti yake au WhatsApp kwanza.',
            };
          }
          return {
            ok: false as const,
            statusCode: pinCheck.code === 'LOCKED' ? 429 : 400,
            error: pinCheck.reason || 'PIN ya muamala si sahihi. Tafadhali jaribu tena.',
          };
        }
      }

      const currentBalance = Number(userData.walletBalance || 0);
      if (isDebit && currentBalance < amt) {
        return {
          ok: false as const,
          statusCode: 402,
          insufficientBalance: true,
          // NEVER reveal the customer's exact numeric balance to Wakala/POS/third parties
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
          updatedAt: now,
        }),
        { merge: true }
      );

      // Write Wakala/POS operational record WITHOUT exposing balanceAfter
      const paymentRef = dbAdmin.collection('payments').doc(txId);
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
          faceConfidence: faceConfidence ?? null,
          extraNote: extraNote ?? null,
          status: 'completed',
          createdAt: now,
          createdAtMs: nowMs,
        }),
        { merge: true }
      );

      // Write owner-private ledger record so customer sees it in their own PapoPay App & Admin Command Center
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
  for (const [key, entry] of serverFaceMirror.entries()) {
    if (
      key === cleanId ||
      (cleanNorm && (key === cleanNorm || entry.normalizedPhone === cleanNorm)) ||
      entry.id === cleanId ||
      entry.uid === cleanId
    ) {
      serverFaceMirror.delete(key);
    }
  }
}

export function updateWakalaFaceMirrorLimit(uidOrPhone: string, dailyLimit: number): void {
  const cleanId = String(uidOrPhone || '').trim();
  const cleanNorm = normalizeTzPhoneServer(cleanId);
  for (const [key, entry] of serverFaceMirror.entries()) {
    if (
      key === cleanId ||
      (cleanNorm && (key === cleanNorm || entry.normalizedPhone === cleanNorm)) ||
      entry.id === cleanId ||
      entry.uid === cleanId
    ) {
      serverFaceMirror.set(key, { ...entry, dailyLimit });
    }
  }
}
