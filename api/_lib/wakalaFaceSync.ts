import { cleanUndefined } from './getFirestoreDb.js';

export interface WakalaFaceCustomerDTO {
  id: string;
  uid?: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  walletBalance: number;
  faceEmbeddingId: string;
  faceDescriptor?: number[];
  faceTemplates?: Array<{ label: string; descriptor: number[] }>;
  biometricProfile?: {
    qualityScore: number;
    livenessVerified: boolean;
    capturedStages: string[];
    modelVersion: string;
  };
  photoUrl: string;
  isRegistered: boolean;
  hasAccountButNoFace?: boolean;
  nidaNumber?: string;
  pin?: string;
  dailyLimit?: number;
  enrolledAt?: string;
  source: 'firestore';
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

// Server-side in-memory mirror so cross-device sync works reliably even during brief Firestore hiccups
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

function mapUserDocToDTO(docId: string, data: any): WakalaFaceCustomerDTO {
  const phone = String(data.phone || data.phoneNumber || '').trim();
  const norm = normalizeTzPhoneServer(data.normalizedPhone || phone);
  const isEnrolled = Boolean(data.hasFaceEnrolled);
  return {
    id: docId,
    uid: docId,
    name: String(data.fullName || data.displayName || data.name || 'Mteja wa PapoPay').trim(),
    phone: phone || norm,
    normalizedPhone: norm,
    walletBalance: typeof data.walletBalance === 'number' ? data.walletBalance : 0,
    faceEmbeddingId: isEnrolled
      ? String(data.faceEmbeddingId || `EMB-FS-${docId.slice(0, 6)}`)
      : 'NOT_ENROLLED',
    faceDescriptor: sanitizeDescriptorServer(data.faceDescriptor),
    faceTemplates: sanitizeTemplatesServer(data.faceTemplates),
    biometricProfile: data.biometricProfile,
    photoUrl: String(data.facePhotoUrl || data.photoURL || DEFAULT_AVATAR),
    isRegistered: isEnrolled,
    hasAccountButNoFace: !isEnrolled,
    nidaNumber: data.nidaNumber ? String(data.nidaNumber) : undefined,
    pin: data.pin ? String(data.pin) : data.walletPin ? String(data.walletPin) : undefined,
    dailyLimit: Number(data.faceDailyLimit || 500000),
    enrolledAt: data.faceRegisteredAt ? String(data.faceRegisteredAt) : undefined,
    source: 'firestore',
  };
}

function mergeDTO(
  prev: WakalaFaceCustomerDTO | undefined,
  next: WakalaFaceCustomerDTO
): WakalaFaceCustomerDTO {
  if (!prev) return next;
  return {
    ...prev,
    ...next,
    name:
      next.name && next.name !== 'Mteja wa PapoPay'
        ? next.name
        : prev.name,
    faceDescriptor: next.faceDescriptor || prev.faceDescriptor,
    faceTemplates: next.faceTemplates || prev.faceTemplates,
    biometricProfile: next.biometricProfile || prev.biometricProfile,
    photoUrl:
      next.photoUrl && next.photoUrl !== DEFAULT_AVATAR ? next.photoUrl : prev.photoUrl,
    pin: next.pin || prev.pin,
    walletBalance:
      typeof next.walletBalance === 'number' ? next.walletBalance : prev.walletBalance,
    isRegistered: next.isRegistered || prev.isRegistered,
    hasAccountButNoFace: !(next.isRegistered || prev.isRegistered),
  };
}

export async function listWakalaFaceCustomers(dbAdmin: any): Promise<WakalaFaceCustomerDTO[]> {
  const byKey = new Map<string, WakalaFaceCustomerDTO>();

  const put = (dto: WakalaFaceCustomerDTO) => {
    if (!dto || DEMO_CLIENT_IDS.has(dto.id)) return;
    const key = dto.normalizedPhone || dto.uid || dto.id;
    if (!key) return;
    byKey.set(key, mergeDTO(byKey.get(key), dto));
  };

  for (const cached of serverFaceMirror.values()) {
    put(cached);
  }

  if (dbAdmin) {
    try {
      const [faceSnap, custSnap] = await Promise.all([
        dbAdmin.collection('users').where('hasFaceEnrolled', '==', true).limit(250).get().catch(() => null),
        dbAdmin.collection('users').where('role', '==', 'customer').limit(150).get().catch(() => null),
      ]);

      if (faceSnap && !faceSnap.empty) {
        for (const d of faceSnap.docs) {
          const data = d.data() || {};
          const dto = mapUserDocToDTO(d.id, data);
          if (dto.phone || dto.name !== 'Mteja wa PapoPay') {
            put(dto);
            const key = dto.normalizedPhone || dto.id;
            if (key) serverFaceMirror.set(key, byKey.get(key) || dto);
          }
        }
      }

      if (custSnap && !custSnap.empty) {
        for (const d of custSnap.docs) {
          const data = d.data() || {};
          const dto = mapUserDocToDTO(d.id, data);
          if (!dto.phone && dto.name === 'Mteja wa PapoPay' && !dto.isRegistered) continue;
          put(dto);
          const key = dto.normalizedPhone || dto.id;
          if (key && dto.isRegistered) serverFaceMirror.set(key, byKey.get(key) || dto);
        }
      }
    } catch (err) {
      console.warn('[WakalaFaceSync] listWakalaFaceCustomers warning:', err);
    }
  }

  // Enrolled faces first, newest enrolledAt first
  return Array.from(byKey.values()).sort((a, b) => {
    if (a.isRegistered !== b.isRegistered) return a.isRegistered ? -1 : 1;
    const ta = a.enrolledAt ? Date.parse(a.enrolledAt) || 0 : 0;
    const tb = b.enrolledAt ? Date.parse(b.enrolledAt) || 0 : 0;
    return tb - ta;
  });
}

export async function upsertWakalaFaceCustomer(
  dbAdmin: any,
  input: any,
  opts?: { preserveExistingBalance?: boolean }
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
  const rawPhotoUrl = String(input.photoUrl || input.facePhotoUrl || '').trim();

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

  const existingBalance =
    typeof existingData?.walletBalance === 'number' ? existingData.walletBalance : undefined;

  let finalBalance = 0;
  if (opts?.preserveExistingBalance && typeof existingBalance === 'number') {
    finalBalance = Math.max(
      existingBalance,
      typeof input.walletBalance === 'number' ? input.walletBalance : 0
    );
  } else if (typeof input.walletBalance === 'number') {
    finalBalance =
      typeof existingBalance === 'number' && input.walletBalance === 0
        ? existingBalance
        : input.walletBalance;
  } else if (typeof existingBalance === 'number') {
    finalBalance = existingBalance;
  }

  const finalPin =
    String(input.pin || existingData?.pin || '1234').trim() || '1234';
  const nowIso = String(input.enrolledAt || new Date().toISOString());
  const embeddingId = String(
    input.embeddingId ||
      input.faceEmbeddingId ||
      existingData?.faceEmbeddingId ||
      `EMB-TZ-${normPhone.slice(-4) || docId.slice(-4)}-${Math.floor(100 + Math.random() * 900)}`
  );

  const resolvedPhotoUrl =
    rawPhotoUrl && rawPhotoUrl !== DEFAULT_AVATAR
      ? rawPhotoUrl
      : String(existingData?.facePhotoUrl || existingData?.photoURL || DEFAULT_AVATAR);

  // Guard size of photoUrl so Firestore doc stays comfortably < 950KB
  const safePhotoUrl =
    resolvedPhotoUrl.startsWith('data:') && resolvedPhotoUrl.length > 520_000
      ? existingData?.facePhotoUrl || DEFAULT_AVATAR
      : resolvedPhotoUrl;

  const firestorePayload: any = cleanUndefined({
    uid: docId,
    fullName: cleanName,
    displayName: cleanName,
    phone: cleanPhone || existingData?.phone || normPhone,
    phoneNumber: cleanPhone || existingData?.phoneNumber || normPhone,
    normalizedPhone: normPhone || existingData?.normalizedPhone,
    hasFaceEnrolled: true,
    facePhotoUrl: safePhotoUrl,
    faceEmbeddingId: embeddingId,
    faceDescriptor: descriptor || existingData?.faceDescriptor,
    faceTemplates: templates || existingData?.faceTemplates,
    biometricProfile: input.biometricProfile || existingData?.biometricProfile,
    faceDailyLimit: Number(input.dailyLimit || existingData?.faceDailyLimit || 500000),
    faceRegisteredAt: existingData?.faceRegisteredAt || nowIso,
    pin: finalPin,
    nidaNumber: input.nidaNumber || existingData?.nidaNumber,
    walletBalance: finalBalance,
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

  const savedDto = mapUserDocToDTO(docId, firestorePayload);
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
    const isEnrolled = Boolean(rec.isEnrolled ?? rec.hasFaceEnrolled ?? rec.isRegistered);
    if (!isEnrolled) continue;

    const normPhone = normalizeTzPhoneServer(rec.normalizedPhone || rec.phone || rec.phoneNumber);
    if (!normPhone && !rawId) continue;

    const remoteMatch = (normPhone && existingByPhone.get(normPhone)) || (rawId && existingByPhone.get(rawId));
    const hasLocalDescriptor = Array.isArray(rec.faceDescriptor) && rec.faceDescriptor.length === 128;
    const remoteNeedsData =
      !remoteMatch ||
      !remoteMatch.isRegistered ||
      (hasLocalDescriptor && (!remoteMatch.faceDescriptor || remoteMatch.faceDescriptor.length !== 128));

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
    newBalance: number;
    wakalaId: string;
    wakalaName: string;
    securityMethod: string;
    faceConfidence?: number;
    extraNote?: string;
  }
): Promise<{ ok: boolean }> {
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
    newBalance,
    wakalaId,
    wakalaName,
    securityMethod,
    faceConfidence,
    extraNote,
  } = params;

  const cleanNorm = normalizeTzPhoneServer(normalizedPhone || customerPhone);
  const isRealCustomer = Boolean(
    customerId && !customerId.startsWith('cust_unreg_') && !DEMO_CLIENT_IDS.has(customerId)
  );

  if (dbAdmin) {
    try {
      if (isRealCustomer) {
        await dbAdmin
          .collection('users')
          .doc(customerId)
          .set(
            {
              walletBalance: Number(newBalance || 0),
              updatedAt: new Date(),
            },
            { merge: true }
          );
      }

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
            amount: Number(amount || 0),
            commission: Number(commission || 0),
            balanceAfter: Number(newBalance || 0),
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
    } catch (err) {
      console.warn('[WakalaFaceSync] recordWakalaFaceTxServer warning:', err);
    }
  }

  if (cleanNorm && serverFaceMirror.has(cleanNorm)) {
    const prev = serverFaceMirror.get(cleanNorm)!;
    serverFaceMirror.set(cleanNorm, { ...prev, walletBalance: Number(newBalance || 0) });
  }

  return { ok: true };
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

