import crypto from 'node:crypto';
import {
  cleanUndefined,
  firestoreRestSetDoc,
  flushPersistentLedgerStoreNow,
  isFirebaseAdminSdkReady,
} from './getFirestoreDb.js';
import { findOrEnsureWalletUser } from './papoWalletSettlement.js';
import {
  assertWalletOnboardingUnlocked,
  lookupP2PRecipientVerified,
  verifyAndConsumePinAttempt,
} from './walletEngine.js';
import { getPapoPayTreasurySettings } from './payoutProviders.js';
import { computeWakalaCashOutBreakdown } from '../../src/lib/papopayFees.js';

function makePortalRef(prefix: string): string {
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  const tail = String(Date.now()).slice(-6);
  return `${prefix}-${tail}-${rand}`;
}

export function normalizePhoneDigits(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 10) {
    return `255${digits.slice(1)}`;
  }
  if (digits.length === 9 && /^[67]\d{8}$/.test(digits)) {
    return `255${digits}`;
  }
  return digits;
}

export async function emitInAppNotification(
  dbAdmin: any,
  params: {
    userId: string;
    title: string;
    body: string;
    type?: string;
    category?: string;
    importance?: 'critical' | 'important' | 'normal' | 'silent';
    actionUrl?: string;
    meta?: Record<string, any>;
  }
): Promise<string | null> {
  if (!dbAdmin || !params.userId) return null;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const id = `NTF-${nowMs}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  try {
    await dbAdmin
      .collection('notifications')
      .doc(id)
      .set(
        cleanUndefined({
          id,
          userId: params.userId,
          uid: params.userId,
          recipientUid: params.userId,
          title: String(params.title || '').slice(0, 120),
          body: String(params.body || '').slice(0, 400),
          type: params.type || 'wallet',
          category: params.category || 'papopay',
          importance: params.importance || 'important',
          isRead: false,
          actionUrl: params.actionUrl || '/papopay',
          meta: params.meta || undefined,
          createdAt: nowIso,
          createdAtMs: nowMs,
        })
      );
    return id;
  } catch (err) {
    console.warn('[PortalFinance] emitInAppNotification warning:', err);
    return null;
  }
}

export async function listCustomerNotifications(
  dbAdmin: any,
  uid: string,
  limitNum = 40
): Promise<any[]> {
  if (!dbAdmin || !uid) return [];
  try {
    const snap = await dbAdmin
      .collection('notifications')
      .where('userId', '==', uid)
      .limit(Math.min(100, Math.max(10, limitNum)))
      .get()
      .catch(() => null);
    if (!snap || snap.empty) return [];
    return (snap.docs || [])
      .map((d: any) => {
        const data = d.data() || {};
        return {
          id: d.id,
          ...data,
          createdAtMs: Number(data.createdAtMs || Date.parse(String(data.createdAt || '')) || 0),
        };
      })
      .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);
  } catch {
    return [];
  }
}

export async function markCustomerNotificationsRead(
  dbAdmin: any,
  uid: string,
  notificationIds?: string[]
): Promise<{ ok: boolean; updated: number }> {
  if (!dbAdmin || !uid) return { ok: false, updated: 0 };
  const targetIds = Array.isArray(notificationIds) ? notificationIds.filter(Boolean) : [];
  let updated = 0;
  try {
    if (targetIds.length > 0) {
      for (const id of targetIds.slice(0, 50)) {
        const ref = dbAdmin.collection('notifications').doc(id);
        const snap = await ref.get().catch(() => null);
        if (snap?.exists && (snap.data()?.userId === uid || snap.data()?.uid === uid)) {
          await ref.set({ isRead: true, readAt: new Date().toISOString() }, { merge: true });
          updated += 1;
        }
      }
    } else {
      const snap = await dbAdmin
        .collection('notifications')
        .where('userId', '==', uid)
        .limit(80)
        .get()
        .catch(() => null);
      for (const doc of snap?.docs || []) {
        if (!doc.data()?.isRead) {
          await doc.ref.set({ isRead: true, readAt: new Date().toISOString() }, { merge: true });
          updated += 1;
        }
      }
    }
    return { ok: true, updated };
  } catch {
    return { ok: false, updated };
  }
}

// -----------------------------------------------------------------------------
// MERCHANT PRODUCT CATALOG CRUD + STOCK TRACKING
// -----------------------------------------------------------------------------
export interface MerchantProductDTO {
  id: string;
  merchantUid: string;
  name: string;
  price: number;
  stock: number;
  category: string;
  sku?: string;
  active: boolean;
  updatedAt: string;
}

const STARTER_MERCHANT_PRODUCTS: Array<Omit<MerchantProductDTO, 'id' | 'merchantUid' | 'updatedAt'>> = [
  { name: 'Mchele Super (1 Kg)', price: 3200, stock: 45, category: 'Vyakula', sku: 'MCH-001', active: true },
  { name: 'Mafuta ya Kula (1 Lita)', price: 5500, stock: 30, category: 'Vyakula', sku: 'MAF-002', active: true },
  { name: 'Sukari Nyeupe (1 Kg)', price: 3500, stock: 36, category: 'Vyakula', sku: 'SUK-003', active: true },
  { name: 'Chai & Andazi Combo', price: 2500, stock: 50, category: 'Mgahawa', sku: 'CHA-004', active: true },
  { name: 'Biryani ya Kuku (Plate)', price: 8500, stock: 18, category: 'Mgahawa', sku: 'BIR-005', active: true },
  { name: 'Kinywaji Baridi (Soda/Maji)', price: 1500, stock: 80, category: 'Vinywaji', sku: 'KIN-006', active: true },
];

export async function listMerchantCatalog(
  dbAdmin: any,
  merchantUid: string
): Promise<MerchantProductDTO[]> {
  if (!dbAdmin || !merchantUid) return [];
  const snap = await dbAdmin
    .collection('merchant_products')
    .where('merchantUid', '==', merchantUid)
    .limit(200)
    .get()
    .catch(() => null);

  let docs = (snap?.docs || []).map((d: any) => ({ id: d.id, ...(d.data() || {}) }));

  // Check if starter catalog was already provisioned for this merchant
  if (docs.length === 0) {
    const userRef = dbAdmin.collection('users').doc(merchantUid);
    const userSnap = await userRef.get().catch(() => null);
    const alreadySeeded = Boolean(userSnap?.data()?.merchantCatalogInitialized);
    if (!alreadySeeded) {
      const nowIso = new Date().toISOString();
      const seeded: MerchantProductDTO[] = [];
      for (const item of STARTER_MERCHANT_PRODUCTS) {
        const id = `prd_${merchantUid.slice(0, 6)}_${crypto.randomBytes(3).toString('hex')}`;
        const row: MerchantProductDTO = {
          id,
          merchantUid,
          name: item.name,
          price: item.price,
          stock: item.stock,
          category: item.category,
          sku: item.sku,
          active: true,
          updatedAt: nowIso,
        };
        await dbAdmin.collection('merchant_products').doc(id).set(cleanUndefined(row));
        seeded.push(row);
      }
      await userRef.set({ merchantCatalogInitialized: true }, { merge: true }).catch(() => {});
      return seeded;
    }
  }

  return docs
    .filter((d: any) => d.active !== false)
    .map((d: any) => ({
      id: String(d.id),
      merchantUid: String(d.merchantUid || merchantUid),
      name: String(d.name || 'Bidhaa'),
      price: Math.max(0, Math.round(Number(d.price || 0))),
      stock: Math.max(0, Math.round(Number(d.stock ?? 0))),
      category: String(d.category || 'Bidhaa'),
      sku: d.sku ? String(d.sku) : undefined,
      active: d.active !== false,
      updatedAt: String(d.updatedAt || new Date().toISOString()),
    }))
    .sort((a: MerchantProductDTO, b: MerchantProductDTO) => a.name.localeCompare(b.name));
}

export async function saveMerchantProduct(
  dbAdmin: any,
  merchantUid: string,
  payload: {
    id?: string;
    name: string;
    price: number;
    stock: number;
    category?: string;
    sku?: string;
  }
): Promise<{ ok: boolean; product?: MerchantProductDTO; error?: string }> {
  if (!dbAdmin || !merchantUid) return { ok: false, error: 'Database haipatikani.' };
  const name = String(payload.name || '').trim().slice(0, 90);
  const price = Math.round(Number(payload.price || 0));
  const stock = Math.max(0, Math.round(Number(payload.stock ?? 0)));
  const category = String(payload.category || 'Bidhaa').trim().slice(0, 40) || 'Bidhaa';
  const sku = payload.sku ? String(payload.sku).trim().slice(0, 24) : undefined;

  if (!name || name.length < 2) {
    return { ok: false, error: 'Weka jina sahihi la bidhaa (angalau herufi 2).' };
  }
  if (!Number.isFinite(price) || price < 50 || price > 50_000_000) {
    return { ok: false, error: 'Bei ya bidhaa lazima iwe kati ya TZS 50 na TZS 50,000,000.' };
  }
  if (!Number.isFinite(stock) || stock < 0 || stock > 1_000_000) {
    return { ok: false, error: 'Idadi ya stoo si sahihi.' };
  }

  let docId = String(payload.id || '').trim();
  if (docId) {
    const existingSnap = await dbAdmin.collection('merchant_products').doc(docId).get().catch(() => null);
    if (existingSnap?.exists && existingSnap.data()?.merchantUid !== merchantUid) {
      return { ok: false, error: 'Huna ruhusa ya kuhariri bidhaa ya mfanyabiashara mwingine.' };
    }
  } else {
    docId = `prd_${merchantUid.slice(0, 6)}_${crypto.randomBytes(3).toString('hex')}`;
  }

  const nowIso = new Date().toISOString();
  const product: MerchantProductDTO = {
    id: docId,
    merchantUid,
    name,
    price,
    stock,
    category,
    sku,
    active: true,
    updatedAt: nowIso,
  };

  await dbAdmin.collection('merchant_products').doc(docId).set(cleanUndefined(product), { merge: true });
  await dbAdmin.collection('users').doc(merchantUid).set({ merchantCatalogInitialized: true }, { merge: true }).catch(() => {});
  return { ok: true, product };
}

export async function deleteMerchantProduct(
  dbAdmin: any,
  merchantUid: string,
  productId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!dbAdmin || !merchantUid || !productId) {
    return { ok: false, error: 'Bidhaa haijatajwa.' };
  }
  const ref = dbAdmin.collection('merchant_products').doc(productId);
  const snap = await ref.get().catch(() => null);
  if (!snap?.exists) return { ok: false, error: 'Bidhaa haikupatikana.' };
  if (snap.data()?.merchantUid !== merchantUid) {
    return { ok: false, error: 'Huna ruhusa ya kufuta bidhaa hii.' };
  }
  await ref.delete();
  return { ok: true };
}

// -----------------------------------------------------------------------------
// WAKALA & MERCHANT PORTAL FINANCE (FLOAT, COMMISSION, SETTLEMENT)
// -----------------------------------------------------------------------------
function toTimestampMs(v: any): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v instanceof Date) return v.getTime() || 0;
  if (typeof v?.toMillis === 'function') return Number(v.toMillis()) || 0;
  if (typeof v === 'object' && v !== null) {
    const sec = Number(v.seconds ?? v._seconds);
    if (Number.isFinite(sec)) return Math.round(sec * 1000);
  }
  const parsed = Date.parse(String(v || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function getEatDayKey(val: any): string {
  const ms = toTimestampMs(val);
  if (!ms) return '';
  // Tanzania is Africa/Dar_es_Salaam (UTC+3, no DST)
  return new Date(ms + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function getWakalaPortalProfile(
  dbAdmin: any,
  uid: string,
  seedUserData?: Record<string, any>
) {
  if (!dbAdmin || !uid) return null;
  const userRef = dbAdmin.collection('users').doc(uid);
  const wakalaRef = dbAdmin.collection('wakalas').doc(uid);
  const [snap, wakalaSnap] = await Promise.all([
    userRef.get().catch(() => null),
    wakalaRef.get().catch(() => null),
  ]);
  const dbData = snap?.exists ? snap.data() || {} : {};
  const wkData = wakalaSnap?.exists ? wakalaSnap.data() || {} : {};
  const seedData = seedUserData || {};

  // Pick the newest authoritative financial snapshot instead of letting a stale doc overwrite a newer transaction
  const dbMs = Math.max(toTimestampMs(dbData.updatedAtMs), toTimestampMs(dbData.updatedAt));
  const wkMs = Math.max(toTimestampMs(wkData.updatedAtMs), toTimestampMs(wkData.updatedAt));
  const seedMs = Math.max(toTimestampMs(seedData.updatedAtMs), toTimestampMs(seedData.updatedAt));
  const latestUpdatedAtMs = Math.max(dbMs, wkMs, seedMs);

  const orderedSources = [
    { data: wkData, ms: wkMs },
    { data: seedData, ms: seedMs },
    { data: dbData, ms: dbMs },
  ].sort((a, b) => a.ms - b.ms);
  const data = Object.assign({}, ...orderedSources.map((s) => s.data));

  const pickNewestNumber = (keys: string[]): number => {
    for (let i = orderedSources.length - 1; i >= 0; i--) {
      const src = orderedSources[i].data;
      for (const k of keys) {
        if (typeof src?.[k] === 'number' && Number.isFinite(src[k])) {
          return Number(src[k]);
        }
      }
    }
    return 0;
  };

  // Ensure canonical station defaults exist once on server without wiping real values
  const floatBal = Math.max(0, pickNewestNumber(['wakalaFloatBalance', 'floatBalance']));
  const commEarned = Math.max(0, pickNewestNumber(['wakalaCommissionBalance', 'commissionEarned']));

  const canonicalWakalaId = String(
    data.wakalaStationId ||
      data.wakalaId ||
      data.wakalaCode ||
      `TZ-WKL-${uid.slice(-5).toUpperCase()}`
  ).trim();
  const businessName = String(
    data.businessName ||
      data.wakalaBusinessName ||
      data.agentName ||
      data.displayName ||
      'Wakala wa PapoPay'
  );
  const location = typeof data.location === 'string' && data.location.trim() ? data.location : 'Tanzania';
  const phone = String(data.phone || data.phoneNumber || data.normalizedPhone || '');

  const [reqSnap, payByUidSnap, payByStationSnap] = await Promise.all([
    dbAdmin.collection('float_requests').where('wakalaUid', '==', uid).limit(40).get().catch(() => null),
    dbAdmin.collection('payments').where('wakalaUid', '==', uid).limit(120).get().catch(() => null),
    canonicalWakalaId
      ? dbAdmin.collection('payments').where('wakalaId', '==', canonicalWakalaId).limit(120).get().catch(() => null)
      : Promise.resolve(null),
  ]);
  const floatRequests = (reqSnap?.docs || [])
    .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
    .sort((a: any, b: any) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));

  // Compute today's real commission & transaction count from server ledger in EAT (UTC+3)
  const todayEatKey = getEatDayKey(Date.now());
  const seenPayIds = new Set<string>();
  let todayCommission = 0;
  let todayTxCount = 0;
  for (const snapObj of [payByUidSnap, payByStationSnap]) {
    for (const d of snapObj?.docs || []) {
      const pd = d.data() || {};
      const dedupeKey = String(pd.transactionId || pd.refCode || pd.id || d.id);
      if (seenPayIds.has(dedupeKey)) continue;
      seenPayIds.add(dedupeKey);
      const st = String(pd.status || 'completed').toLowerCase();
      if (st === 'failed' || st === 'cancelled' || st === 'reversed') continue;
      const scope = String(pd.terminalScope || 'wakala').toLowerCase();
      if (scope === 'merchant') continue;
      const txDay = getEatDayKey(pd.createdAtMs || pd.createdAt);
      if (txDay === todayEatKey) {
        todayTxCount += 1;
        todayCommission += Math.max(0, Math.round(Number(pd.commission || pd.wakalaCommission || 0)));
      }
    }
  }

  // Self-heal server users/{uid} & wakalas/{uid} docs so role and balances are never lost
  const preservedRole = String(data.role || '').toLowerCase() === 'admin' ? 'admin' : 'wakala';
  const needsHeal =
    !snap?.exists ||
    String(dbData.role || '').toLowerCase() !== preservedRole ||
    !wakalaSnap?.exists ||
    typeof wakalaSnap?.data?.()?.wakalaFloatBalance !== 'number';
  if (needsHeal) {
    const nowIso = new Date().toISOString();
    const healMs = latestUpdatedAtMs || Date.now();
    await Promise.allSettled([
      userRef.set(
        cleanUndefined({
          uid,
          role: preservedRole,
          wakalaId: canonicalWakalaId,
          wakalaStationId: canonicalWakalaId,
          businessName,
          location,
          phone: phone || undefined,
          phoneNumber: phone || undefined,
          email: data.email || undefined,
          wakalaFloatBalance: floatBal,
          wakalaCommissionBalance: commEarned,
          commissionEarned: commEarned,
          updatedAt: nowIso,
          updatedAtMs: healMs,
        }),
        { merge: true }
      ),
      wakalaRef.set(
        cleanUndefined({
          uid,
          ownerUid: uid,
          role: 'wakala',
          wakalaId: canonicalWakalaId,
          wakalaStationId: canonicalWakalaId,
          businessName,
          location,
          phone: phone || undefined,
          email: data.email || undefined,
          wakalaFloatBalance: floatBal,
          wakalaCommissionBalance: commEarned,
          commissionEarned: commEarned,
          updatedAt: nowIso,
          updatedAtMs: healMs,
        }),
        { merge: true }
      ),
    ]);
    flushPersistentLedgerStoreNow();
  }

  return {
    uid,
    wakalaId: canonicalWakalaId,
    businessName,
    location,
    phone,
    floatBalance: floatBal,
    commissionBalance: commEarned,
    todayCommission,
    todayTxCount,
    updatedAtMs: latestUpdatedAtMs,
    totalCommissionEarned: Math.max(Number(data.wakalaTotalCommissionEarned ?? 0), commEarned, todayCommission),
    commissionRate: Number(data.commissionRate ?? 1.2),
    approvalStatus: String(data.approvalStatus || 'approved'),
    status: String(data.status || 'active'),
    blocked: data.status === 'blocked' || data.approvalStatus === 'suspended' || Boolean(data.biometricTerminalBlocked),
    floatRequests,
  };
}

export async function syncWakalaRegistrationServer(
  dbAdmin: any,
  uid: string,
  payload: {
    wakalaId?: string;
    businessName?: string;
    agentName?: string;
    fullName?: string;
    phone?: string;
    email?: string;
    location?: string;
    nidaNumber?: string;
  }
): Promise<{ ok: boolean; wakalaId: string }> {
  const nowIso = new Date().toISOString();
  const userRef = dbAdmin.collection('users').doc(uid);
  const existingSnap = await userRef.get().catch(() => null);
  const existing = existingSnap?.exists ? existingSnap.data() || {} : {};
  const wakalaId = String(
    payload.wakalaId || existing.wakalaId || existing.wakalaStationId || `TZ-WKL-${uid.slice(-5).toUpperCase()}`
  ).trim();
  const businessName = String(payload.businessName || existing.businessName || 'Wakala wa PapoPay').trim();
  const fullName = String(payload.fullName || payload.agentName || existing.fullName || businessName).trim();
  const phone = String(payload.phone || existing.phone || existing.phoneNumber || '').trim();
  const location =
    typeof payload.location === 'string' && payload.location.trim()
      ? payload.location.trim()
      : typeof existing.location === 'string' && existing.location.trim()
      ? existing.location
      : 'Tanzania';

  await Promise.allSettled([
    userRef.set(
      cleanUndefined({
        uid,
        ownerUid: uid,
        role: String(existing.role || '').toLowerCase() === 'admin' ? 'admin' : 'wakala',
        wakalaId,
        wakalaStationId: wakalaId,
        businessName,
        agentName: payload.agentName || fullName,
        fullName,
        displayName: fullName,
        phone: phone || undefined,
        phoneNumber: phone || undefined,
        email: payload.email || existing.email || undefined,
        location,
        nidaNumber: payload.nidaNumber || existing.nidaNumber || undefined,
        wakalaFloatBalance: typeof existing.wakalaFloatBalance === 'number' ? existing.wakalaFloatBalance : 0,
        wakalaCommissionBalance:
          typeof existing.wakalaCommissionBalance === 'number' ? existing.wakalaCommissionBalance : 0,
        status: existing.status || 'active',
        approvalStatus: existing.approvalStatus || 'pending',
        updatedAt: nowIso,
      }),
      { merge: true }
    ),
    dbAdmin.collection('wakalas').doc(uid).set(
      cleanUndefined({
        uid,
        ownerUid: uid,
        role: 'wakala',
        wakalaId,
        wakalaStationId: wakalaId,
        businessName,
        agentName: payload.agentName || fullName,
        phone: phone || undefined,
        email: payload.email || existing.email || undefined,
        location,
        nidaNumber: payload.nidaNumber || existing.nidaNumber || undefined,
        updatedAt: nowIso,
      }),
      { merge: true }
    ),
  ]);

  return { ok: true, wakalaId };
}

export async function submitWakalaFloatTopUp(
  dbAdmin: any,
  uid: string,
  params: {
    amount: number;
    method: 'mpesa' | 'tigo' | 'tigopesa' | 'airtel' | 'halotel' | 'bank' | 'lipanamba' | 'cash' | 'admin_request';
    reference?: string;
    senderPhone?: string;
    payerName?: string;
    officeBranch?: string;
    note?: string;
  },
  seedUserData?: Record<string, any>
): Promise<{
  ok: boolean;
  status?: 'pending' | 'completed';
  requestId?: string;
  newFloatBalance?: number;
  message?: string;
  error?: string;
}> {
  if (!dbAdmin || !uid) return { ok: false, error: 'Database haipatikani.' };
  const amt = Math.round(Number(params.amount || 0));
  if (!Number.isFinite(amt) || amt < 5000 || amt > 200_000_000) {
    return { ok: false, error: 'Kiwango cha kuongeza Float lazima kiwe kati ya TZS 5,000 na TZS 200,000,000.' };
  }

  const userRef = dbAdmin.collection('users').doc(uid);
  const userSnap = await userRef.get().catch(() => null);
  const uData = { ...(seedUserData || {}), ...(userSnap?.exists ? userSnap.data() || {} : {}) };
  if (uData.status === 'blocked' || uData.approvalStatus === 'suspended') {
    return { ok: false, error: 'Kituo chako kimesimamishwa kwa muda. Wasiliana na Admin.' };
  }

  const reqId = makePortalRef('FLT-REQ');
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const ref = String(params.reference || '').trim().slice(0, 80);
  const methodLabel =
    params.method === 'mpesa'
      ? 'M-Pesa (Vodacom)'
      : params.method === 'tigo' || params.method === 'tigopesa'
      ? 'Tigo Pesa / Mixx by Yas'
      : params.method === 'airtel'
      ? 'Airtel Money'
      : params.method === 'halotel'
      ? 'HaloPesa (Halotel)'
      : params.method === 'bank'
      ? 'Benki (CRDB / NMB / NBC)'
      : params.method === 'lipanamba'
      ? 'Lipa Namba (Till / Paybill)'
      : params.method === 'cash'
      ? 'Keshi Ofisini (PapoPay Office)'
      : 'Ombi la Float kwa Admin';

  // Ensure server user & wakalas records always preserve 'wakala' role before Admin approves float
  await Promise.allSettled([
    userRef.set(
      cleanUndefined({
        uid,
        role: String(uData.role || '').toLowerCase() === 'admin' ? 'admin' : 'wakala',
        businessName: uData.businessName || uData.displayName || undefined,
        wakalaId: uData.wakalaId || uData.wakalaStationId || undefined,
        wakalaStationId: uData.wakalaStationId || uData.wakalaId || undefined,
        phone: uData.phone || uData.phoneNumber || undefined,
        email: uData.email || undefined,
        updatedAt: nowIso,
      }),
      { merge: true }
    ),
    dbAdmin.collection('wakalas').doc(uid).set(
      cleanUndefined({
        uid,
        ownerUid: uid,
        role: 'wakala',
        businessName: uData.businessName || uData.displayName || undefined,
        wakalaId: uData.wakalaId || uData.wakalaStationId || undefined,
        phone: uData.phone || uData.phoneNumber || undefined,
        updatedAt: nowIso,
      }),
      { merge: true }
    ),
  ]);

  // Store persistent request for Admin audit & confirmation (status pending until Admin approves, OR instant if wallet transfer)
  const cleanSenderPhone = String(params.senderPhone || '').trim().slice(0, 40);
  const cleanPayerName = String(params.payerName || '').trim().slice(0, 80);
  const cleanOfficeBranch = String(params.officeBranch || '').trim().slice(0, 100);
  const record = {
    id: reqId,
    wakalaUid: uid,
    wakalaName: String(uData.businessName || uData.displayName || uid),
    wakalaPhone: String(uData.phone || uData.phoneNumber || ''),
    amount: amt,
    method: params.method,
    methodLabel,
    reference: ref || reqId,
    senderPhone: cleanSenderPhone || undefined,
    payerName: cleanPayerName || undefined,
    officeBranch: cleanOfficeBranch || undefined,
    note: String(params.note || '').trim().slice(0, 200) || undefined,
    status: 'pending',
    createdAt: nowIso,
    createdAtMs: nowMs,
  };

  await dbAdmin.collection('float_requests').doc(reqId).set(cleanUndefined(record));
  await emitInAppNotification(dbAdmin, {
    userId: uid,
    title: 'Ombi la Float Limetumwa',
    body: `Ombi #${reqId} la TZS ${amt.toLocaleString()} kupitia ${methodLabel} limepokelewa kwa uthibitisho wa Admin.`,
    type: 'wakala',
    importance: 'normal',
    actionUrl: '/wakala',
  });

  return {
    ok: true,
    status: 'pending',
    requestId: reqId,
    newFloatBalance: Number(uData.wakalaFloatBalance || 0),
    message: `Ombi la kuongeza Float (TZS ${amt.toLocaleString()}) limetumwa kwa Hazina ya Admin (#${reqId}).`,
  };
}

export async function withdrawWakalaCommission(
  dbAdmin: any,
  uid: string,
  params: {
    amount?: number;
    destination: 'float' | 'wallet' | 'mpesa';
    phone?: string;
    callerIdToken?: string;
  }
): Promise<{
  ok: boolean;
  withdrawnAmount?: number;
  newCommissionBalance?: number;
  newFloatBalance?: number;
  newWalletBalance?: number;
  refCode?: string;
  message?: string;
  error?: string;
}> {
  if (!dbAdmin || !uid) return { ok: false, error: 'Database haipatikani.' };
  const userRef = dbAdmin.collection('users').doc(uid);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const refCode = makePortalRef('WKL-COM');

  const outcome = await dbAdmin.runTransaction(async (tx: any) => {
    const snap = await tx.get(userRef);
    const d = snap.data() || {};
    if (d.status === 'blocked' || d.approvalStatus === 'suspended') {
      throw new Error('Kituo chako kimesimamishwa kwa muda.');
    }
    const availableComm = Math.max(
      0,
      Math.round(Number(d.wakalaCommissionBalance ?? d.commissionEarned ?? 0))
    );
    if (availableComm < 500) {
      throw new Error(`Kamisheni inayopatikana ni TZS ${availableComm.toLocaleString()} (Kima cha chini TZS 500).`);
    }
    const reqAmt =
      params.amount && Number(params.amount) > 0
        ? Math.min(availableComm, Math.round(Number(params.amount)))
        : availableComm;

    const nextComm = Math.max(0, availableComm - reqAmt);
    const curFloat = Number(d.wakalaFloatBalance || 0);
    const curWallet = Number(d.walletBalance || 0);

    const patch: Record<string, any> = {
      wakalaCommissionBalance: nextComm,
      commissionEarned: nextComm,
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    };

    let nextFloat = curFloat;
    let nextWallet = curWallet;
    if (params.destination === 'float') {
      nextFloat = curFloat + reqAmt;
      patch.wakalaFloatBalance = nextFloat;
    } else if (params.destination === 'wallet') {
      nextWallet = curWallet + reqAmt;
      patch.walletBalance = nextWallet;
    } else {
      // Request mobile money payout -> held in disbursement ledger
      patch.reservedBalance = Number(d.reservedBalance || 0) + reqAmt;
    }

    tx.set(userRef, patch, { merge: true });
    tx.set(
      dbAdmin.collection('wakalas').doc(uid),
      {
        wakalaCommissionBalance: nextComm,
        commissionEarned: nextComm,
        ...(params.destination === 'float' ? { wakalaFloatBalance: nextFloat } : {}),
        updatedAt: nowIso,
        updatedAtMs: nowMs,
      },
      { merge: true }
    );
    return { reqAmt, nextComm, nextFloat, nextWallet, d };
  }).catch((e: any) => ({ error: e?.message || 'Imeshindikana kutoa kamisheni.' }));

  if ('error' in outcome) {
    return { ok: false, error: outcome.error };
  }

  flushPersistentLedgerStoreNow();
  if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
    const restPatch = cleanUndefined({
      wakalaCommissionBalance: outcome.nextComm,
      commissionEarned: outcome.nextComm,
      ...(params.destination === 'float' ? { wakalaFloatBalance: outcome.nextFloat } : {}),
      updatedAt: nowIso,
      updatedAtMs: nowMs,
    });
    await firestoreRestSetDoc('users', uid, restPatch, params.callerIdToken, true).catch(() => false);
  }

  const destLabel =
    params.destination === 'float'
      ? 'Float ya Wakala'
      : params.destination === 'wallet'
      ? 'PapoWallet Kuu'
      : `Simu (${params.phone || outcome.d.phone || 'Mobile Money'})`;

  await dbAdmin.collection('wallet_transactions').doc(refCode).set(
    cleanUndefined({
      id: refCode,
      transactionId: refCode,
      refCode,
      ownerUid: uid,
      type: 'WAKALA_COMMISSION_PAYOUT',
      typeLabel: `Kamisheni kwenda ${destLabel}`,
      direction: params.destination === 'wallet' ? 'credit' : 'debit',
      amount: outcome.reqAmt,
      fee: 0,
      status: params.destination === 'mpesa' ? 'pending_admin_settlement' : 'completed',
      paymentMethod: 'Wakala Commission',
      title: `Uhamisho wa Kamisheni (${destLabel})`,
      subtitle: `Rejea #${refCode}`,
      createdAt: nowIso,
      createdAtMs: nowMs,
    })
  );

  if (params.destination === 'mpesa') {
    await dbAdmin.collection('disbursements').doc(refCode).set(
      cleanUndefined({
        id: refCode,
        refCode,
        senderUid: uid,
        recipientPhone: params.phone || outcome.d.phone || '',
        network: 'mpesa',
        networkLabel: 'M-Pesa / Simu (Wakala Commission)',
        amount: outcome.reqAmt,
        fee: 0,
        totalDebit: outcome.reqAmt,
        status: 'pending_admin_settlement',
        createdAt: nowIso,
        createdAtMs: nowMs,
      })
    );
  }

  await emitInAppNotification(dbAdmin, {
    userId: uid,
    title: 'Kamisheni Imehamishwa',
    body: `TZS ${outcome.reqAmt.toLocaleString()} za kamisheni zimehamishwa kwenda ${destLabel}.`,
    type: 'wakala',
    importance: 'important',
    actionUrl: '/wakala',
  });

  return {
    ok: true,
    withdrawnAmount: outcome.reqAmt,
    newCommissionBalance: outcome.nextComm,
    newFloatBalance: outcome.nextFloat,
    newWalletBalance: outcome.nextWallet,
    refCode,
    message: `TZS ${outcome.reqAmt.toLocaleString()} za kamisheni zimehamishwa kwenda ${destLabel}!`,
  };
}

export async function getMerchantPortalProfile(
  dbAdmin: any,
  uid: string,
  seedUserData?: Record<string, any>
) {
  if (!dbAdmin || !uid) return null;
  const userRef = dbAdmin.collection('users').doc(uid);
  const snap = await userRef.get().catch(() => null);
  const dbData = snap?.exists ? snap.data() || {} : {};
  const data = { ...(seedUserData || {}), ...dbData };

  const canonicalMerchantId = String(
    data.merchantStationId ||
      data.posTerminalId ||
      data.wakalaCode ||
      `TZ-POS-${uid.slice(-5).toUpperCase()}`
  ).trim();
  const businessName = String(
    data.businessName ||
      data.merchantStoreName ||
      data.merchantName ||
      data.displayName ||
      'Duka la Merchant POS'
  );
  const location = typeof data.location === 'string' && data.location.trim() ? data.location : 'Tanzania';
  const phone = String(data.phone || data.phoneNumber || data.normalizedPhone || '');
  const preservedRole =
    String(data.role || '').toLowerCase() === 'admin'
      ? 'admin'
      : String(data.role || '').toLowerCase() === 'vendor'
      ? 'vendor'
      : 'merchant_pos';

  // Self-heal server users/{uid} record so Merchant POS never disappears from Admin
  if (
    !snap?.exists ||
    !['merchant_pos', 'merchant', 'vendor', 'admin'].includes(String(dbData.role || '').toLowerCase()) ||
    !dbData.merchantStationId
  ) {
    const nowIso = new Date().toISOString();
    await userRef
      .set(
        cleanUndefined({
          uid,
          ownerUid: uid,
          role: preservedRole,
          merchantStationId: canonicalMerchantId,
          posTerminalId: canonicalMerchantId,
          businessName,
          merchantStoreName: businessName,
          merchantCategory: data.merchantCategory || undefined,
          location,
          phone: phone || undefined,
          phoneNumber: phone || undefined,
          email: data.email || undefined,
          settlementAccount: data.settlementAccount || undefined,
          merchantUnsettledBalance: Number(data.merchantUnsettledBalance ?? data.walletBalance ?? 0),
          merchantSalesTotal: Number(data.merchantSalesTotal || 0),
          merchantFeeRate: Number(data.merchantFeeRate ?? 0),
          status: data.status || 'active',
          approvalStatus: data.approvalStatus || 'pending',
          updatedAt: nowIso,
        }),
        { merge: true }
      )
      .catch(() => {});
  }

  const setSnap = await dbAdmin
    .collection('settlement_requests')
    .where('merchantUid', '==', uid)
    .limit(40)
    .get()
    .catch(() => null);
  const settlements = (setSnap?.docs || [])
    .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
    .sort((a: any, b: any) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));

  const settings = await getPapoPayTreasurySettings(dbAdmin);
  const rawMerchantFeeRate = Number(data.merchantFeeRate ?? 0);
  const effectiveFeeRate = Math.max(
    0,
    Math.min(
      15,
      rawMerchantFeeRate > 0 ? rawMerchantFeeRate : Number(settings.defaultMerchantFeePercent ?? 1.0)
    )
  );

  return {
    uid,
    merchantId: canonicalMerchantId,
    businessName,
    location,
    phone,
    walletBalance: Number(data.walletBalance || 0),
    unsettledSalesBalance: Number(data.merchantUnsettledBalance ?? data.walletBalance ?? 0),
    totalSalesVolume: Number(data.merchantSalesTotal || 0),
    feeRate: effectiveFeeRate,
    approvalStatus: String(data.approvalStatus || 'approved'),
    status: String(data.status || 'active'),
    blocked: data.status === 'blocked' || data.approvalStatus === 'suspended' || Boolean(data.biometricTerminalBlocked),
    settlements,
  };
}

export async function syncMerchantRegistrationServer(
  dbAdmin: any,
  uid: string,
  payload: {
    posTerminalId?: string;
    businessName?: string;
    merchantStoreName?: string;
    merchantCategory?: string;
    ownerName?: string;
    fullName?: string;
    phone?: string;
    email?: string;
    location?: string;
    settlementAccount?: string;
  }
): Promise<{ ok: boolean; merchantId: string }> {
  const nowIso = new Date().toISOString();
  const userRef = dbAdmin.collection('users').doc(uid);
  const existingSnap = await userRef.get().catch(() => null);
  const existing = existingSnap?.exists ? existingSnap.data() || {} : {};
  const merchantId = String(
    payload.posTerminalId || existing.merchantStationId || existing.posTerminalId || `TZ-POS-${uid.slice(-5).toUpperCase()}`
  ).trim();
  const businessName = String(
    payload.businessName || payload.merchantStoreName || existing.businessName || 'Duka la Merchant POS'
  ).trim();
  const fullName = String(payload.fullName || payload.ownerName || existing.fullName || businessName).trim();
  const phone = String(payload.phone || existing.phone || existing.phoneNumber || '').trim();
  const location =
    typeof payload.location === 'string' && payload.location.trim()
      ? payload.location.trim()
      : typeof existing.location === 'string' && existing.location.trim()
      ? existing.location
      : 'Tanzania';

  await userRef.set(
    cleanUndefined({
      uid,
      ownerUid: uid,
      role: String(existing.role || '').toLowerCase() === 'admin' ? 'admin' : 'merchant_pos',
      posTerminalId: merchantId,
      merchantStationId: merchantId,
      businessName,
      merchantStoreName: businessName,
      merchantCategory: payload.merchantCategory || existing.merchantCategory || 'duka',
      ownerName: payload.ownerName || fullName,
      fullName,
      displayName: fullName,
      phone: phone || undefined,
      phoneNumber: phone || undefined,
      email: payload.email || existing.email || undefined,
      location,
      settlementAccount: payload.settlementAccount || existing.settlementAccount || undefined,
      merchantUnsettledBalance:
        typeof existing.merchantUnsettledBalance === 'number' ? existing.merchantUnsettledBalance : 0,
      merchantSalesTotal: typeof existing.merchantSalesTotal === 'number' ? existing.merchantSalesTotal : 0,
      merchantFeeRate: typeof existing.merchantFeeRate === 'number' ? existing.merchantFeeRate : 0,
      status: existing.status || 'active',
      approvalStatus: existing.approvalStatus || 'pending',
      updatedAt: nowIso,
    }),
    { merge: true }
  );

  return { ok: true, merchantId };
}

export async function submitMerchantSettlement(
  dbAdmin: any,
  uid: string,
  params: {
    amount: number;
    method: 'mpesa' | 'bank';
    accountNumber: string;
    accountName?: string;
  }
): Promise<{
  ok: boolean;
  settlementId?: string;
  newBalance?: number;
  message?: string;
  error?: string;
}> {
  if (!dbAdmin || !uid) return { ok: false, error: 'Database haipatikani.' };
  const amt = Math.round(Number(params.amount || 0));
  const accountNumber = String(params.accountNumber || '').trim().slice(0, 60);
  if (!Number.isFinite(amt) || amt < 1000 || amt > 200_000_000) {
    return { ok: false, error: 'Kiasi cha kuhamisha lazima kiwe kati ya TZS 1,000 na TZS 200,000,000.' };
  }
  if (!accountNumber || accountNumber.length < 5) {
    return { ok: false, error: 'Weka namba sahihi ya Benki au Simu (M-Pesa/Tigo).' };
  }

  const userRef = dbAdmin.collection('users').doc(uid);
  const reqId = makePortalRef('POS-STL');
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const outcome = await dbAdmin.runTransaction(async (tx: any) => {
    const snap = await tx.get(userRef);
    const d = snap.data() || {};
    if (d.status === 'blocked' || d.approvalStatus === 'suspended') {
      throw new Error('Duka lako limesimamishwa kwa muda. Wasiliana na Admin.');
    }
    const available = Number(d.merchantUnsettledBalance ?? d.walletBalance ?? 0);
    if (available < amt) {
      throw new Error(`Salio la mauzo halitoshi (Una TZS ${available.toLocaleString()}).`);
    }
    const nextUnsettled = Math.max(0, Number(d.merchantUnsettledBalance ?? available) - amt);
    const curWallet = Number(d.walletBalance || 0);
    const nextWallet = curWallet >= amt ? curWallet - amt : curWallet;
    tx.set(
      userRef,
      {
        merchantUnsettledBalance: nextUnsettled,
        walletBalance: nextWallet,
        reservedBalance: Number(d.reservedBalance || 0) + amt,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    return { nextUnsettled, nextWallet, d };
  }).catch((e: any) => ({ error: e?.message || 'Imeshindikana kutuma ombi la settlement.' }));

  if ('error' in outcome) {
    return { ok: false, error: outcome.error };
  }

  const methodLabel = params.method === 'bank' ? 'Akaunti ya Benki' : 'M-Pesa / Simu';
  const record = {
    id: reqId,
    merchantUid: uid,
    merchantName: String(outcome.d.businessName || outcome.d.displayName || uid),
    merchantPhone: String(outcome.d.phone || outcome.d.phoneNumber || ''),
    amount: amt,
    method: params.method,
    methodLabel,
    accountNumber,
    accountName: String(params.accountName || outcome.d.businessName || '').trim().slice(0, 80) || undefined,
    status: 'pending',
    createdAt: nowIso,
    createdAtMs: nowMs,
  };

  await Promise.allSettled([
    dbAdmin.collection('settlement_requests').doc(reqId).set(cleanUndefined(record)),
    dbAdmin.collection('disbursements').doc(reqId).set(
      cleanUndefined({
        id: reqId,
        refCode: reqId,
        senderUid: uid,
        recipientPhone: accountNumber,
        network: params.method,
        networkLabel: `Merchant Settlement (${methodLabel})`,
        amount: amt,
        fee: 0,
        totalDebit: amt,
        status: 'pending_admin_settlement',
        createdAt: nowIso,
        createdAtMs: nowMs,
      })
    ),
    dbAdmin.collection('wallet_transactions').doc(reqId).set(
      cleanUndefined({
        id: reqId,
        transactionId: reqId,
        refCode: reqId,
        ownerUid: uid,
        type: 'MERCHANT_SETTLEMENT',
        typeLabel: `Settlement (${methodLabel})`,
        direction: 'debit',
        amount: amt,
        fee: 0,
        balanceAfter: outcome.nextUnsettled,
        status: 'pending',
        paymentMethod: methodLabel,
        title: `Uhamisho wa Mauzo kwenda ${methodLabel}`,
        subtitle: `${accountNumber} • Rejea #${reqId}`,
        createdAt: nowIso,
        createdAtMs: nowMs,
      })
    ),
    emitInAppNotification(dbAdmin, {
      userId: uid,
      title: 'Ombi la Kuhamisha Mauzo Limetumwa',
      body: `Ombi #${reqId} la TZS ${amt.toLocaleString()} kwenda ${accountNumber} linashughulikiwa na Hazina.`,
      type: 'merchant',
      importance: 'important',
      actionUrl: '/merchant',
    }),
  ]);

  return {
    ok: true,
    settlementId: reqId,
    newBalance: outcome.nextUnsettled,
    message: `Ombi la TZS ${amt.toLocaleString()} kwenda ${methodLabel} (${accountNumber}) limesajiliwa (#${reqId}).`,
  };
}

// -----------------------------------------------------------------------------
// CUSTOMER BILLS, NFC TAP, STATION PAY, STUDENT SMART CARDS & VIRTUAL CARD
// -----------------------------------------------------------------------------
export async function executeCustomerBillPayment(
  dbAdmin: any,
  params: {
    uid?: string;
    phone?: string;
    billType: 'luku' | 'dawasa' | 'tv' | 'vocha';
    provider: string;
    accountNumber: string;
    amount: number;
    pin?: string;
  }
): Promise<{
  ok: boolean;
  code?: string;
  txId?: string;
  newBalance?: number;
  newPoints?: number;
  pointsEarned?: number;
  lukuToken?: string;
  unitsKwh?: string;
  txRecord?: any;
  phone?: string;
  message?: string;
  error?: string;
}> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const amt = Math.round(Number(params.amount || 0));
  const minAmt = params.billType === 'luku' ? 2000 : params.billType === 'vocha' ? 500 : 1000;
  if (!Number.isFinite(amt) || amt < minAmt || amt > 10_000_000) {
    return { ok: false, error: `Kiwango cha chini cha malipo haya ni TZS ${minAmt.toLocaleString()}.` };
  }
  const acct = String(params.accountNumber || '').trim().slice(0, 60);
  if (!acct || acct.length < 4) {
    return { ok: false, error: 'Weka namba sahihi ya akaunti/mita/simu.' };
  }

  const userDoc = await findOrEnsureWalletUser(dbAdmin, {
    uid: params.uid,
    phone: params.phone,
    createIfMissing: false,
  });
  if (!userDoc) return { ok: false, error: 'Akaunti ya PapoWallet haijapatikana.' };

  const uData = userDoc.data || {};
  const unlockCheck = assertWalletOnboardingUnlocked(uData);
  if (!unlockCheck.ok) {
    return { ok: false, code: unlockCheck.code, error: unlockCheck.error };
  }
  const hasPin = Boolean(uData.walletPinHash || uData.walletPin || uData.pin);
  if (hasPin) {
    const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, userDoc.uid, String(params.pin || ''));
    if (!pinCheck.ok) {
      return { ok: false, code: pinCheck.code, error: pinCheck.error || 'PIN si sahihi.' };
    }
  }

  const txId = makePortalRef(params.billType.toUpperCase());
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const lukuToken =
    params.billType === 'luku'
      ? Array.from({ length: 5 }, () => String(crypto.randomInt(1000, 9999))).join('-')
      : undefined;
  const unitsKwh = params.billType === 'luku' ? (amt / 350).toFixed(1) : undefined;
  const pointsEarned =
    params.billType === 'vocha' ? Math.max(25, Math.round(amt * 0.05)) : Math.max(10, Math.round(amt * 0.01));

  const userRef = dbAdmin.collection('users').doc(userDoc.uid);
  const outcome = await dbAdmin.runTransaction(async (tx: any) => {
    const snap = await tx.get(userRef);
    const d = snap.data() || {};
    if (d.walletFrozen || d.isCardFrozen || d.status === 'blocked') {
      throw new Error('Pochi yako imefungwa kwa muda.');
    }
    const bal = Number(d.walletBalance || 0);
    if (bal < amt) {
      throw new Error(`Salio lako halitoshi (Una TZS ${bal.toLocaleString()}).`);
    }
    const nextBal = bal - amt;
    const nextPts = Number(d.points || 0) + pointsEarned;
    tx.set(
      userRef,
      {
        walletBalance: nextBal,
        points: nextPts,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    return { nextBal, nextPts, d };
  }).catch((e: any) => ({ error: e?.message || 'Malipo yameshindikana.' }));

  if ('error' in outcome) {
    return { ok: false, error: outcome.error };
  }

  const title =
    params.billType === 'luku'
      ? `LUKU Umeme (Mita: ${acct})`
      : params.billType === 'vocha'
      ? `Vocha ${params.provider} (${acct})`
      : `Bili ya ${params.provider} (${acct})`;
  const subtitle =
    params.billType === 'luku'
      ? `TOKEN: ${lukuToken} • Units: ${unitsKwh} kWh`
      : params.billType === 'vocha'
      ? `Kifurushi/Salio limetumwa • +${pointsEarned} PapoPoints`
      : `${params.provider} Imethibitishwa • +${pointsEarned} PapoPoints`;

  const txRecord = {
    id: txId,
    transactionId: txId,
    refCode: txId,
    ownerUid: userDoc.uid,
    type: 'BILL_PAYMENT',
    typeLabel: params.billType === 'luku' ? 'LUKU Umeme' : params.provider,
    category: 'bill',
    direction: 'debit',
    amount: amt,
    fee: 0,
    balanceAfter: outcome.nextBal,
    status: 'completed',
    paymentMethod: 'PapoWallet',
    title,
    subtitle,
    lukuToken,
    unitsKwh,
    provider: params.provider,
    accountNumber: acct,
    createdAt: nowIso,
    createdAtMs: nowMs,
  };

  await Promise.allSettled([
    dbAdmin.collection('wallet_transactions').doc(txId).set(cleanUndefined(txRecord)),
    emitInAppNotification(dbAdmin, {
      userId: userDoc.uid,
      title: `Malipo ya ${params.provider} Yamekamilika`,
      body: lukuToken
        ? `Token ya LUKU (Mita ${acct}): ${lukuToken} (${unitsKwh} kWh). Salio: TZS ${outcome.nextBal.toLocaleString()}.`
        : `${title} — TZS ${amt.toLocaleString()}. Salio: TZS ${outcome.nextBal.toLocaleString()}.`,
      type: 'bill',
      importance: 'important',
      actionUrl: '/papopay',
    }),
  ]);

  return {
    ok: true,
    txId,
    newBalance: outcome.nextBal,
    newPoints: outcome.nextPts,
    pointsEarned,
    lukuToken,
    unitsKwh,
    txRecord,
    phone: String(outcome.d.phone || outcome.d.phoneNumber || outcome.d.normalizedPhone || ''),
    message: lukuToken ? `Token ya LUKU: ${lukuToken}` : `Malipo ya ${params.provider} yamekamilika!`,
  };
}

export async function executeCustomerNfcPay(
  dbAdmin: any,
  params: {
    uid?: string;
    phone?: string;
    txId?: string;
    merchantName: string;
    description: string;
    category: 'restaurant' | 'transport' | 'retail';
    amount: number;
    pin?: string;
  }
): Promise<{
  ok: boolean;
  deduped?: boolean;
  code?: string;
  txId?: string;
  newBalance?: number;
  newPoints?: number;
  pointsEarned?: number;
  txRecord?: any;
  phone?: string;
  message?: string;
  error?: string;
}> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const amt = Math.round(Number(params.amount || 0));
  if (!Number.isFinite(amt) || amt < 100 || amt > 10_000_000) {
    return { ok: false, error: 'Kiasi cha malipo ya NFC si sahihi.' };
  }
  const userDoc = await findOrEnsureWalletUser(dbAdmin, {
    uid: params.uid,
    phone: params.phone,
    createIfMissing: false,
  });
  if (!userDoc) return { ok: false, error: 'Akaunti ya PapoWallet haijapatikana.' };

  const customTxId =
    typeof params.txId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(params.txId.trim())
      ? params.txId.trim()
      : null;
  const txId = customTxId || makePortalRef('PAPO-NFC');
  const txRef = dbAdmin.collection('wallet_transactions').doc(txId);

  if (customTxId) {
    const preSnap = await txRef.get().catch(() => null);
    if (preSnap?.exists && preSnap.data()?.status === 'completed') {
      const existingData = preSnap.data();
      if (existingData.ownerUid === userDoc.uid) {
        return {
          ok: true,
          deduped: true,
          txId,
          newBalance: Number(existingData.balanceAfter ?? userDoc.data?.walletBalance ?? 0),
          txRecord: existingData,
          phone: String(userDoc.data?.phone || userDoc.data?.phoneNumber || ''),
          message: `Malipo tayari yamekamilishwa (#${txId}).`,
        };
      }
      return { ok: false, error: 'Muamala huu tayari umekamilishwa.' };
    }
  }

  const uData = userDoc.data || {};
  const unlockCheck = assertWalletOnboardingUnlocked(uData);
  if (!unlockCheck.ok) {
    return { ok: false, code: unlockCheck.code, error: unlockCheck.error };
  }
  const hasPin = Boolean(uData.walletPinHash || uData.walletPin || uData.pin);
  if (hasPin && (amt >= 20_000 || params.pin)) {
    const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, userDoc.uid, String(params.pin || ''));
    if (!pinCheck.ok) {
      return { ok: false, code: pinCheck.code, error: pinCheck.error || 'PIN si sahihi.' };
    }
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const pointsEarned = Math.max(5, Math.floor(amt / 1000) * 8);
  const merchantLabel = String(params.merchantName || 'PapoPay NFC Terminal').trim().slice(0, 70);
  const desc = String(params.description || 'NFC Tap-to-Pay').trim().slice(0, 120);

  const userRef = dbAdmin.collection('users').doc(userDoc.uid);
  const outcome = await dbAdmin.runTransaction(async (tx: any) => {
    const existingSnap = await tx.get(txRef);
    if (existingSnap?.exists && existingSnap.data()?.status === 'completed') {
      const existingData = existingSnap.data();
      if (existingData.ownerUid === userDoc.uid) {
        return { deduped: true as const, existingData };
      }
      throw new Error('Muamala huu tayari umekamilishwa.');
    }

    const snap = await tx.get(userRef);
    const d = snap.data() || {};
    if (d.walletFrozen || d.isCardFrozen || d.status === 'blocked') {
      throw new Error('Pochi yako imefungwa kwa muda.');
    }
    const bal = Number(d.walletBalance || 0);
    if (bal < amt) {
      throw new Error(`Salio lako halitoshi (Una TZS ${bal.toLocaleString()}).`);
    }
    const nextBal = bal - amt;
    const nextPts = Number(d.points || 0) + pointsEarned;
    const record = {
      id: txId,
      transactionId: txId,
      refCode: txId,
      ownerUid: userDoc.uid,
      type: 'NFC_TAP_PAYMENT',
      typeLabel: `NFC Pay (${merchantLabel})`,
      category: params.category,
      direction: 'debit',
      amount: amt,
      fee: 0,
      balanceAfter: nextBal,
      status: 'completed',
      paymentMethod: 'PapoPay NFC Tap',
      title: `Malipo ya NFC (${merchantLabel})`,
      subtitle: `${desc} • +${pointsEarned} PapoPoints`,
      createdAt: nowIso,
      createdAtMs: nowMs,
    };
    tx.set(userRef, { walletBalance: nextBal, points: nextPts, updatedAt: nowIso }, { merge: true });
    tx.set(txRef, cleanUndefined(record), { merge: true });
    return { deduped: false as const, nextBal, nextPts, d, record };
  }).catch((e: any) => ({ error: e?.message || 'Malipo ya NFC yameshindikana.' }));

  if ('error' in outcome) {
    return { ok: false, error: outcome.error };
  }
  if (outcome.deduped) {
    return {
      ok: true,
      deduped: true,
      txId,
      newBalance: Number(outcome.existingData.balanceAfter ?? userDoc.data?.walletBalance ?? 0),
      txRecord: outcome.existingData,
      phone: String(userDoc.data?.phone || userDoc.data?.phoneNumber || ''),
      message: `Malipo tayari yamekamilishwa (#${txId}).`,
    };
  }

  const txRecord = outcome.record;

  await Promise.allSettled([
    emitInAppNotification(dbAdmin, {
      userId: userDoc.uid,
      title: `Malipo ya NFC (${merchantLabel})`,
      body: `Umelipa TZS ${amt.toLocaleString()} kupitia NFC. Salio: TZS ${outcome.nextBal.toLocaleString()}.`,
      type: 'nfc',
      importance: 'normal',
      actionUrl: '/papopay',
    }),
  ]);

  return {
    ok: true,
    txId,
    newBalance: outcome.nextBal,
    newPoints: outcome.nextPts,
    pointsEarned,
    txRecord,
    phone: String(outcome.d.phone || outcome.d.phoneNumber || outcome.d.normalizedPhone || ''),
    message: `Malipo ya TZS ${amt.toLocaleString()} kwenda ${merchantLabel} yamekamilika!`,
  };
}

export async function executeStationQrPayment(
  dbAdmin: any,
  params: {
    uid?: string;
    phone?: string;
    txId?: string;
    stationCode: string;
    operation: 'wakala_withdraw' | 'merchant_pay';
    amount: number;
    pin: string;
    note?: string;
  }
): Promise<{
  ok: boolean;
  deduped?: boolean;
  code?: string;
  txId?: string;
  stationName?: string;
  newBalance?: number;
  txRecord?: any;
  phone?: string;
  message?: string;
  error?: string;
}> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const amt = Math.round(Number(params.amount || 0));
  const stationCode = String(params.stationCode || '').trim().toUpperCase().slice(0, 48);
  if (!stationCode || stationCode.length < 3) {
    return { ok: false, error: 'Weka namba au QR code sahihi ya Wakala/Duka.' };
  }
  if (!Number.isFinite(amt) || amt < 500 || amt > 20_000_000) {
    return { ok: false, error: 'Kiasi lazima kiwe kati ya TZS 500 na TZS 20,000,000.' };
  }

  const userDoc = await findOrEnsureWalletUser(dbAdmin, {
    uid: params.uid,
    phone: params.phone,
    createIfMissing: false,
  });
  if (!userDoc) return { ok: false, error: 'Akaunti ya PapoWallet haijapatikana.' };

  const customTxId =
    typeof params.txId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(params.txId.trim())
      ? params.txId.trim()
      : null;
  const txId =
    customTxId || makePortalRef(params.operation === 'wakala_withdraw' ? 'WKL-QR' : 'POS-QR');
  const txRef = dbAdmin.collection('wallet_transactions').doc(txId);

  if (customTxId) {
    const preSnap = await txRef.get().catch(() => null);
    if (preSnap?.exists && preSnap.data()?.status === 'completed') {
      const existingData = preSnap.data();
      if (existingData.ownerUid === userDoc.uid) {
        return {
          ok: true,
          deduped: true,
          txId,
          stationName: String(existingData.wakalaName || `Kituo ${stationCode}`),
          newBalance: Number(existingData.balanceAfter ?? userDoc.data?.walletBalance ?? 0),
          txRecord: existingData,
          phone: String(userDoc.data?.phone || userDoc.data?.phoneNumber || ''),
          message: `Muamala tayari umekamilishwa (#${txId}).`,
        };
      }
      return { ok: false, error: 'Muamala huu tayari umekamilishwa.' };
    }
  }

  const unlockCheck = assertWalletOnboardingUnlocked(userDoc.data);
  if (!unlockCheck.ok) {
    return { ok: false, code: unlockCheck.code, error: unlockCheck.error };
  }

  const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, userDoc.uid, String(params.pin || ''));
  if (!pinCheck.ok) {
    return { ok: false, code: pinCheck.code, error: pinCheck.error || 'PIN ya muamala inahitajika.' };
  }

  // Locate terminal user by stationCode / wakalaCode / uid
  const usersSnap = await dbAdmin.collection('users').limit(350).get().catch(() => ({ docs: [] }));
  let terminalDoc: any = null;
  for (const d of usersSnap.docs || []) {
    const ud = d.data() || {};
    const candidates = [
      String(d.id || '').toUpperCase(),
      String(ud.wakalaStationId || '').toUpperCase(),
      String(ud.wakalaId || '').toUpperCase(),
      String(ud.merchantStationId || '').toUpperCase(),
      String(ud.posTerminalId || '').toUpperCase(),
      String(ud.wakalaCode || '').toUpperCase(),
      String(ud.walletId || '').toUpperCase(),
    ];
    if (candidates.includes(stationCode)) {
      terminalDoc = { uid: d.id, data: ud };
      break;
    }
  }

  if (terminalDoc && (terminalDoc.data.status === 'blocked' || terminalDoc.data.approvalStatus === 'suspended')) {
    return { ok: false, error: 'Kituo hiki kimesimamishwa kwa muda na Admin.' };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const stationName = terminalDoc
    ? String(terminalDoc.data.businessName || terminalDoc.data.displayName || stationCode)
    : `Kituo ${stationCode}`;

  const settings = await getPapoPayTreasurySettings(dbAdmin);
  const cashOutBreakdown =
    params.operation === 'wakala_withdraw'
      ? computeWakalaCashOutBreakdown(amt, settings, terminalDoc?.data?.commissionRate)
      : null;

  const rawMerchantRate = terminalDoc?.data?.merchantFeeRate;
  const merchantFeePct = Math.max(
    0,
    Math.min(
      15,
      rawMerchantRate !== undefined && rawMerchantRate !== null && Number(rawMerchantRate) > 0
        ? Number(rawMerchantRate)
        : Number(settings.defaultMerchantFeePercent ?? 1.0)
    )
  );
  const merchantFeeAmt = params.operation === 'merchant_pay' ? Math.round((amt * merchantFeePct) / 100) : 0;

  const customerFee = cashOutBreakdown ? cashOutBreakdown.customerFee : 0;
  const totalCustomerDebit = cashOutBreakdown ? cashOutBreakdown.totalCustomerDebit : amt;
  const commEarned = cashOutBreakdown ? cashOutBreakdown.wakalaCommission : merchantFeeAmt;
  const platformProfit = cashOutBreakdown ? cashOutBreakdown.platformProfit : merchantFeeAmt;

  const title =
    params.operation === 'wakala_withdraw'
      ? `Toa Pesa kwa Wakala (${stationName})`
      : `Lipa Duka / POS (${stationName})`;
  const subtitle =
    customerFee > 0
      ? `${stationCode} • QR & PIN • Ada TZS ${customerFee.toLocaleString()}`
      : `${stationCode} • Uthibitisho wa QR & PIN`;

  const userRef = dbAdmin.collection('users').doc(userDoc.uid);
  const outcome = await dbAdmin.runTransaction(async (tx: any) => {
    const existingSnap = await tx.get(txRef);
    if (existingSnap?.exists && existingSnap.data()?.status === 'completed') {
      const existingData = existingSnap.data();
      if (existingData.ownerUid === userDoc.uid) {
        return { deduped: true as const, existingData };
      }
      throw new Error('Muamala huu tayari umekamilishwa.');
    }

    const cSnap = await tx.get(userRef);
    const cData = cSnap.data() || {};
    if (cData.walletFrozen || cData.isCardFrozen || cData.status === 'blocked') {
      throw new Error('Pochi yako imefungwa kwa muda.');
    }
    const cBal = Number(cData.walletBalance || 0);
    if (cBal < totalCustomerDebit) {
      throw new Error(
        customerFee > 0
          ? `Salio lako halitoshi kutoa TZS ${amt.toLocaleString()} + Ada TZS ${customerFee.toLocaleString()} (Jumla TZS ${totalCustomerDebit.toLocaleString()}). Una TZS ${cBal.toLocaleString()}.`
          : `Salio lako halitoshi (Una TZS ${cBal.toLocaleString()}).`
      );
    }
    const nextCustBal = cBal - totalCustomerDebit;

    let tSnap: any = null;
    let tRef: any = null;
    if (terminalDoc?.uid && terminalDoc.uid !== userDoc.uid) {
      tRef = dbAdmin.collection('users').doc(terminalDoc.uid);
      tSnap = await tx.get(tRef);
    }

    const txRecord = {
      id: txId,
      transactionId: txId,
      refCode: txId,
      ownerUid: userDoc.uid,
      wakalaUid: terminalDoc?.uid,
      wakalaId: stationCode,
      wakalaName: stationName,
      type: params.operation === 'wakala_withdraw' ? 'MOBILE_MONEY_WITHDRAWAL' : 'MERCHANT_QR_PAYMENT',
      typeLabel: title,
      category: params.operation === 'wakala_withdraw' ? 'withdraw' : 'merchant',
      direction: 'debit',
      amount: amt,
      fee: customerFee || merchantFeeAmt,
      totalAmount: totalCustomerDebit,
      platformProfit,
      balanceAfter: nextCustBal,
      status: 'completed',
      paymentMethod: 'PapoPay Station QR + PIN',
      title,
      subtitle,
      createdAt: nowIso,
      createdAtMs: nowMs,
    };

    tx.set(userRef, { walletBalance: nextCustBal, updatedAt: nowIso }, { merge: true });
    tx.set(txRef, cleanUndefined(txRecord), { merge: true });

    if (tRef && tSnap?.exists) {
      const td = tSnap.data() || {};
      if (params.operation === 'wakala_withdraw') {
        tx.set(
          tRef,
          {
            wakalaFloatBalance: Number(td.wakalaFloatBalance || 0) + amt,
            wakalaCommissionBalance: Number(td.wakalaCommissionBalance ?? td.commissionEarned ?? 0) + commEarned,
            commissionEarned: Number(td.wakalaCommissionBalance ?? td.commissionEarned ?? 0) + commEarned,
            wakalaTotalCommissionEarned: Number(td.wakalaTotalCommissionEarned ?? 0) + commEarned,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } else {
        const netSale = Math.max(0, amt - merchantFeeAmt);
        tx.set(
          tRef,
          {
            walletBalance: Number(td.walletBalance || 0) + netSale,
            merchantUnsettledBalance: Number(td.merchantUnsettledBalance ?? td.walletBalance ?? 0) + netSale,
            merchantSalesTotal: Number(td.merchantSalesTotal || 0) + amt,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }
    }

    if (platformProfit > 0) {
      tx.set(
        dbAdmin.collection('platform_revenue').doc(`${txId}-REV`),
        cleanUndefined({
          id: `${txId}-REV`,
          refCode: txId,
          source: params.operation === 'wakala_withdraw' ? 'wakala_withdraw' : 'merchant_pos',
          amount: platformProfit,
          grossFee: customerFee || merchantFeeAmt,
          wakalaCommission: params.operation === 'wakala_withdraw' ? commEarned : 0,
          principalAmount: amt,
          uid: userDoc.uid,
          wakalaUid: terminalDoc?.uid,
          wakalaName: stationName,
          createdAt: nowIso,
          createdAtMs: nowMs,
        }),
        { merge: true }
      );
    }

    return { deduped: false as const, nextCustBal, cData, txRecord };
  }).catch((e: any) => ({ error: e?.message || 'Muamala umeshindikana.' }));

  if ('error' in outcome) {
    return { ok: false, error: outcome.error };
  }
  if (outcome.deduped) {
    return {
      ok: true,
      deduped: true,
      txId,
      stationName: String(outcome.existingData.wakalaName || stationName),
      newBalance: Number(outcome.existingData.balanceAfter ?? userDoc.data?.walletBalance ?? 0),
      txRecord: outcome.existingData,
      phone: String(userDoc.data?.phone || userDoc.data?.phoneNumber || ''),
      message: `Muamala tayari umekamilishwa (#${txId}).`,
    };
  }

  const txRecord = outcome.txRecord;

  await Promise.allSettled([
    dbAdmin.collection('payments').doc(txId).set(
      cleanUndefined({
        txId,
        uid: userDoc.uid,
        customerId: userDoc.uid,
        customerName: outcome.cData.displayName || outcome.cData.fullName || 'Mteja wa PapoPay',
        customerPhone: outcome.cData.phone || outcome.cData.phoneNumber || '',
        operation: params.operation === 'wakala_withdraw' ? 'withdraw' : 'merchant_pos',
        typeLabel: title,
        amount: amt,
        fee: customerFee || merchantFeeAmt,
        totalDebit: totalCustomerDebit,
        commission: commEarned,
        platformProfit,
        wakalaId: stationCode,
        wakalaUid: terminalDoc?.uid,
        wakalaName: stationName,
        terminalScope: params.operation === 'wakala_withdraw' ? 'wakala' : 'merchant',
        securityMethod: 'Station QR + PIN',
        status: 'completed',
        createdAt: nowIso,
        createdAtMs: nowMs,
      })
    ),
    emitInAppNotification(dbAdmin, {
      userId: userDoc.uid,
      title,
      body:
        customerFee > 0
          ? `Umeuidhinisha TZS ${amt.toLocaleString()} + Ada TZS ${customerFee.toLocaleString()} kwa ${stationName}. Salio: TZS ${outcome.nextCustBal.toLocaleString()}.`
          : `Umeuidhinisha TZS ${amt.toLocaleString()} kwa ${stationName}. Salio: TZS ${outcome.nextCustBal.toLocaleString()}.`,
      type: 'payment',
      importance: 'important',
      actionUrl: '/papopay',
    }),
    terminalDoc?.uid
      ? emitInAppNotification(dbAdmin, {
          userId: terminalDoc.uid,
          title: params.operation === 'wakala_withdraw' ? 'Mteja Amekutoa Pesa (QR+PIN)' : 'Umepokea Malipo ya Duka (QR+PIN)',
          body: `${outcome.cData.displayName || 'Mteja'} ameidhinisha TZS ${amt.toLocaleString()} (#${txId}).`,
          type: params.operation === 'wakala_withdraw' ? 'wakala' : 'merchant',
          importance: 'important',
          actionUrl: params.operation === 'wakala_withdraw' ? '/wakala' : '/merchant',
        })
      : Promise.resolve(null),
  ]);

  return {
    ok: true,
    txId,
    stationName,
    newBalance: outcome.nextCustBal,
    txRecord,
    phone: String(outcome.cData.phone || outcome.cData.phoneNumber || outcome.cData.normalizedPhone || ''),
    message:
      customerFee > 0
        ? `Umeuidhinisha TZS ${amt.toLocaleString()} (Ada TZS ${customerFee.toLocaleString()}) kwenye ${stationName} (#${txId})!`
        : `Umeuidhinisha TZS ${amt.toLocaleString()} kwenye ${stationName} (#${txId})!`,
  };
}

// -----------------------------------------------------------------------------
// STUDENT SMART CARDS (SERVER-PERSISTED)
// -----------------------------------------------------------------------------
export async function listCustomerStudentCards(dbAdmin: any, ownerUid: string) {
  if (!dbAdmin || !ownerUid) return [];
  const snap = await dbAdmin
    .collection('student_cards')
    .where('ownerUid', '==', ownerUid)
    .limit(30)
    .get()
    .catch(() => null);
  return (snap?.docs || [])
    .map((d: any) => ({ id: d.id, ...(d.data() || {}) }))
    .sort((a: any, b: any) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));
}

export async function saveCustomerStudentCard(
  dbAdmin: any,
  ownerUid: string,
  params: { studentName: string; schoolName: string; dailyLimit?: number }
) {
  if (!dbAdmin || !ownerUid) return { ok: false, error: 'Database haipatikani.' };
  const studentName = String(params.studentName || '').trim().slice(0, 70);
  const schoolName = String(params.schoolName || '').trim().slice(0, 90);
  const dailyLimit = Math.max(500, Math.min(100_000, Math.round(Number(params.dailyLimit || 2000))));
  if (!studentName || studentName.length < 2 || !schoolName || schoolName.length < 2) {
    return { ok: false, error: 'Weka jina la mwanafunzi na shule.' };
  }

  const cardId = `std_${ownerUid.slice(0, 6)}_${crypto.randomBytes(3).toString('hex')}`;
  const cardNumber = `PP-EDU-${crypto.randomInt(1000, 9999)}`;
  const colors = [
    'from-blue-600 to-indigo-700',
    'from-emerald-600 to-teal-700',
    'from-violet-600 to-purple-700',
    'from-amber-600 to-orange-700',
  ];
  const card = {
    id: cardId,
    ownerUid,
    studentName,
    schoolName,
    cardNumber,
    balance: 0,
    dailyLimit,
    isActive: true,
    avatarColor: colors[crypto.randomInt(0, colors.length)],
    createdAt: new Date().toISOString(),
    createdAtMs: Date.now(),
  };

  await dbAdmin.collection('student_cards').doc(cardId).set(cleanUndefined(card));
  return { ok: true, card };
}

export async function topUpCustomerStudentCard(
  dbAdmin: any,
  ownerUid: string,
  params: { cardId: string; amount: number; pin?: string }
) {
  if (!dbAdmin || !ownerUid) return { ok: false, error: 'Database haipatikani.' };
  const amt = Math.round(Number(params.amount || 0));
  if (!Number.isFinite(amt) || amt < 500 || amt > 500_000) {
    return { ok: false, error: 'Kiasi cha kujaza kadi ya mwanafunzi ni TZS 500 - 500,000.' };
  }
  const cardRef = dbAdmin.collection('student_cards').doc(params.cardId);
  const cardSnap = await cardRef.get().catch(() => null);
  if (!cardSnap?.exists || cardSnap.data()?.ownerUid !== ownerUid) {
    return { ok: false, error: 'Kadi ya mwanafunzi haikupatikana.' };
  }

  const userRef = dbAdmin.collection('users').doc(ownerUid);
  const userSnap = await userRef.get().catch(() => null);
  const uData = userSnap?.data() || {};
  const unlockCheck = assertWalletOnboardingUnlocked(uData);
  if (!unlockCheck.ok) {
    return { ok: false, code: unlockCheck.code, error: unlockCheck.error };
  }
  if (uData.walletPinHash || uData.walletPin || uData.pin) {
    if (params.pin) {
      const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, ownerUid, String(params.pin));
      if (!pinCheck.ok) return { ok: false, error: pinCheck.error || 'PIN si sahihi.' };
    }
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const txId = makePortalRef('EDU-TOP');

  const outcome = await dbAdmin.runTransaction(async (tx: any) => {
    const uS = await tx.get(userRef);
    const cS = await tx.get(cardRef);
    const bal = Number(uS.data()?.walletBalance || 0);
    if (bal < amt) throw new Error(`Salio lako halitoshi (Una TZS ${bal.toLocaleString()}).`);
    const nextWalletBal = bal - amt;
    const nextCardBal = Number(cS.data()?.balance || 0) + amt;
    tx.set(userRef, { walletBalance: nextWalletBal, updatedAt: nowIso }, { merge: true });
    tx.set(cardRef, { balance: nextCardBal, updatedAt: nowIso }, { merge: true });
    return { nextWalletBal, nextCardBal, studentName: String(cS.data()?.studentName || 'Mwanafunzi') };
  }).catch((e: any) => ({ error: e?.message || 'Imeshindikana kujaza kadi.' }));

  if ('error' in outcome) return { ok: false, error: outcome.error };

  const txRecord = {
    id: txId,
    transactionId: txId,
    refCode: txId,
    ownerUid,
    type: 'STUDENT_CARD_TOPUP',
    typeLabel: `Kadi ya Mwanafunzi (${outcome.studentName})`,
    category: 'student_card',
    direction: 'debit',
    amount: amt,
    fee: 0,
    balanceAfter: outcome.nextWalletBal,
    status: 'completed',
    paymentMethod: 'PapoWallet',
    title: `Kujaza Kadi ya ${outcome.studentName}`,
    subtitle: `Salio la kadi: TZS ${outcome.nextCardBal.toLocaleString()}`,
    createdAt: nowIso,
    createdAtMs: nowMs,
  };

  await Promise.allSettled([
    dbAdmin.collection('wallet_transactions').doc(txId).set(cleanUndefined(txRecord)),
    emitInAppNotification(dbAdmin, {
      userId: ownerUid,
      title: 'Kadi ya Mwanafunzi Imejazwa',
      body: `Umeweka TZS ${amt.toLocaleString()} kwenye kadi ya ${outcome.studentName}.`,
      type: 'student_card',
      importance: 'normal',
      actionUrl: '/papopay',
    }),
  ]);

  return {
    ok: true,
    newBalance: outcome.nextWalletBal,
    newCardBalance: outcome.nextCardBal,
    txRecord,
    message: `Kadi ya ${outcome.studentName} imeongezewa TZS ${amt.toLocaleString()}!`,
  };
}

// -----------------------------------------------------------------------------
// PER-USER VIRTUAL MASTERCARD (SERVER-PERSISTED, NO HARDCODED DEMO CARD)
// -----------------------------------------------------------------------------
export async function getOrInitCustomerVirtualCard(dbAdmin: any, uid: string, displayName?: string) {
  if (!dbAdmin || !uid) return null;
  const cardRef = dbAdmin.collection('virtual_cards').doc(uid);
  const snap = await cardRef.get().catch(() => null);
  if (snap?.exists) {
    const d = snap.data() || {};
    return {
      uid,
      last4: String(d.last4 || '0000'),
      maskedPan: String(d.maskedPan || `5399 •••• •••• ${d.last4 || '0000'}`),
      expiry: String(d.expiry || '12/29'),
      cvv: String(d.cvv || '000'),
      cardHolder: String(d.cardHolder || displayName || 'PAPOPAY USER'),
      isFrozen: Boolean(d.isFrozen),
      dailyLimit: Number(d.dailyLimit || 500000),
      status: Boolean(d.isFrozen) ? 'frozen' : 'active',
    };
  }

  // Deterministic non-hardcoded card metadata derived from user's server UID hash
  const digest = crypto.createHash('sha256').update(`papopay-vcard:${uid}`).digest();
  const last4 = String(1000 + ((digest[0] * 256 + digest[1]) % 9000));
  const cvv = String(100 + ((digest[2] * 256 + digest[3]) % 900));
  const expYear = (new Date().getFullYear() + 3) % 100;
  const expMonth = String(1 + (digest[4] % 12)).padStart(2, '0');
  const card = {
    uid,
    last4,
    maskedPan: `5399 •••• •••• ${last4}`,
    expiry: `${expMonth}/${expYear}`,
    cvv,
    cardHolder: String(displayName || 'PAPOPAY MEMBER').toUpperCase().slice(0, 32),
    isFrozen: false,
    dailyLimit: 500000,
    createdAt: new Date().toISOString(),
  };
  await cardRef.set(cleanUndefined(card));
  return {
    ...card,
    status: 'active',
  };
}

export async function updateCustomerVirtualCard(
  dbAdmin: any,
  uid: string,
  params: { isFrozen?: boolean; dailyLimit?: number; regenerateCvv?: boolean }
) {
  if (!dbAdmin || !uid) return { ok: false, error: 'Database haipatikani.' };
  const cardRef = dbAdmin.collection('virtual_cards').doc(uid);
  const existing = await getOrInitCustomerVirtualCard(dbAdmin, uid);
  if (!existing) return { ok: false, error: 'Kadi haikupatikana.' };

  const patch: Record<string, any> = { updatedAt: new Date().toISOString() };
  if (typeof params.isFrozen === 'boolean') patch.isFrozen = params.isFrozen;
  if (typeof params.dailyLimit === 'number' && Number.isFinite(params.dailyLimit)) {
    patch.dailyLimit = Math.max(10_000, Math.min(20_000_000, Math.round(params.dailyLimit)));
  }
  if (params.regenerateCvv) {
    patch.cvv = String(crypto.randomInt(100, 999));
  }
  await cardRef.set(cleanUndefined(patch), { merge: true });
  const updated = await getOrInitCustomerVirtualCard(dbAdmin, uid);
  return { ok: true, card: updated };
}

// -----------------------------------------------------------------------------
// PUBLIC RECEIPT VERIFICATION ACROSS ORDERS, PAYMENTS & WALLET LEDGER
// -----------------------------------------------------------------------------
export async function lookupPublicReceiptById(dbAdmin: any, id: string) {
  const cleanId = String(id || '').trim();
  if (!dbAdmin || !cleanId) return { ok: false, error: 'ID ya risiti haipo.' };

  // 1. Check `payments` (Merchant POS / Wakala / FacePay / PalmPay)
  let paySnap = await dbAdmin.collection('payments').doc(cleanId).get().catch(() => null);
  if (paySnap?.exists) {
    const p = paySnap.data() || {};
    const custName = String(p.customerName || 'Mteja wa PapoPay');
    return {
      ok: true,
      source: 'payment',
      receipt: {
        id: cleanId,
        txId: String(p.txId || cleanId),
        businessName: String(p.wakalaName || 'Kituo cha PapoPay'),
        businessLocation: String(p.terminalScope === 'merchant' ? 'Merchant POS Counter' : 'Wakala wa PapoPay'),
        customerName: custName,
        typeLabel: String(p.typeLabel || 'Malipo ya PapoPay'),
        amount: Number(p.amount || 0),
        fee: Number(p.fee || 0),
        status: String(p.status || 'completed'),
        securityMethod: String(p.securityMethod || 'PapoPay Verified'),
        items: Array.isArray(p.items) ? p.items : undefined,
        extraNote: p.extraNote ? String(p.extraNote) : undefined,
        createdAt: p.createdAtMs ? new Date(Number(p.createdAtMs)).toISOString() : p.createdAt || new Date().toISOString(),
      },
    };
  }

  // 2. Check `wallet_transactions` (Bills / LUKU / NFC / P2P / Settlements)
  let txSnap = await dbAdmin.collection('wallet_transactions').doc(cleanId).get().catch(() => null);
  if (txSnap?.exists) {
    const t = txSnap.data() || {};
    return {
      ok: true,
      source: 'wallet_transaction',
      receipt: {
        id: cleanId,
        txId: String(t.transactionId || t.refCode || cleanId),
        businessName: String(t.wakalaName || t.recipientName || 'PapoPay Financial'),
        businessLocation: 'PapoWallet Tanzania',
        customerName: String(t.senderName || 'Mteja wa PapoPay'),
        typeLabel: String(t.typeLabel || t.title || 'Muamala wa PapoWallet'),
        amount: Number(t.amount || 0),
        fee: Number(t.fee || 0),
        status: String(t.status || 'completed'),
        securityMethod: String(t.paymentMethod || 'PapoPay PIN'),
        extraNote: t.subtitle ? String(t.subtitle) : undefined,
        createdAt: t.createdAtMs ? new Date(Number(t.createdAtMs)).toISOString() : t.createdAt || new Date().toISOString(),
      },
    };
  }

  // 3. Check `orders`
  let ordSnap = await dbAdmin.collection('orders').doc(cleanId).get().catch(() => null);
  if (ordSnap?.exists) {
    const o = ordSnap.data() || {};
    let vendor: any = null;
    if (o.vendorId) {
      const vSnap = await dbAdmin.collection('vendors').doc(String(o.vendorId)).get().catch(() => null);
      if (vSnap?.exists) vendor = vSnap.data() || {};
    }
    return {
      ok: true,
      source: 'order',
      receipt: {
        id: cleanId,
        txId: cleanId,
        businessName: String(vendor?.businessName || vendor?.ownerName || o.vendorName || 'PapoPay Partner'),
        businessLocation: String(vendor?.businessAddress || vendor?.address || 'Tanzania'),
        customerName: String(o.customerName || 'Mteja'),
        typeLabel: 'Agizo & Risiti ya Duka',
        amount: Number(o.totalAmount || 0),
        fee: 0,
        status: String(o.paymentStatus || o.status || 'completed'),
        securityMethod: String(o.paymentMethod || 'PapoPay'),
        items: Array.isArray(o.items) ? o.items : undefined,
        createdAt: o.createdAt || new Date().toISOString(),
      },
    };
  }

  return { ok: false, error: 'Risiti hii haikupatikana kwenye mfumo rasmi wa PapoPay.' };
}

function safeStationLocationText(loc: any): string {
  if (!loc) return 'Tanzania';
  if (typeof loc === 'string') return loc.trim() || 'Tanzania';
  if (typeof loc === 'object') {
    const label = loc.address || loc.label || loc.city || loc.region || loc.ward;
    if (typeof label === 'string' && label.trim()) return label.trim();
    if (typeof loc.lat === 'number' && typeof loc.lng === 'number') {
      return `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`;
    }
  }
  return 'Tanzania';
}

export async function listPublicVerifiedStations(dbAdmin: any) {
  if (!dbAdmin) return [];
  const snap = await dbAdmin.collection('users').limit(300).get().catch(() => ({ docs: [] }));
  const stations: Array<{
    uid: string;
    stationCode: string;
    businessName: string;
    role: 'merchant' | 'wakala';
    location: string;
    category: string;
  }> = [];

  for (const d of snap.docs || []) {
    const ud = d.data() || {};
    const role = String(ud.role || '').toLowerCase();
    const isMerchant = role === 'merchant' || role === 'vendor' || role === 'merchant_pos' || Boolean(ud.merchantStationId || ud.posTerminalId);
    const isWakala = role === 'wakala' || role === 'agent' || Boolean(ud.wakalaStationId || ud.wakalaId || ud.wakalaCode);
    if (!isMerchant && !isWakala) continue;
    if (ud.status === 'blocked' || ud.approvalStatus === 'suspended' || ud.approvalStatus === 'rejected') {
      continue;
    }

    const stationCode = String(
      (isMerchant ? (ud.merchantStationId || ud.posTerminalId) : (ud.wakalaStationId || ud.wakalaId)) ||
        ud.wakalaCode ||
        ud.merchantStationId ||
        ud.posTerminalId ||
        ud.wakalaStationId ||
        ud.wakalaId ||
        d.id.slice(0, 8)
    )
      .trim()
      .toUpperCase();
    if (!stationCode) continue;

    const businessName = String(
      ud.businessName || ud.merchantStoreName || ud.shopName || ud.merchantName || ud.displayName || ud.name || stationCode
    ).trim();
    const loc = safeStationLocationText(ud.businessLocation || ud.location || ud.address || ud.city || ud.ward);
    stations.push({
      uid: d.id,
      stationCode,
      businessName,
      role: isMerchant ? 'merchant' : 'wakala',
      location: loc,
      category: String(ud.businessCategory || ud.merchantCategory || (isMerchant ? 'retail' : 'wakala')),
    });
  }

  return stations.sort((a, b) => a.businessName.localeCompare(b.businessName));
}

// -----------------------------------------------------------------------------
// MERCHANT POS NFCPay (TAP / QR / WALLET ID + CUSTOMER PIN)
// -----------------------------------------------------------------------------
function parseCustomerNfcIdentifier(rawInput: string): string {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';
  if (raw.toLowerCase().includes('papopay://') || raw.includes('wallet=') || raw.includes('uid=')) {
    try {
      const normalized = raw.replace(/^papopay:\/\//i, 'https://papopay.local/');
      const url = new URL(normalized);
      const w = url.searchParams.get('wallet') || url.searchParams.get('walletId') || url.searchParams.get('uid') || url.searchParams.get('phone');
      if (w) return w.trim();
    } catch {}
    const m = raw.match(/(?:wallet|walletId|uid|phone)=([^&\s]+)/i);
    if (m?.[1]) return decodeURIComponent(m[1]).trim();
  }
  return raw;
}

function maskPhoneForPos(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 6) return '***';
  return `${digits.slice(0, 4)}***${digits.slice(-3)}`;
}

async function resolveNfcCustomerAccount(dbAdmin: any, rawIdentifier: string): Promise<{
  ok: boolean;
  uid?: string;
  data?: any;
  error?: string;
}> {
  const cleanId = parseCustomerNfcIdentifier(rawIdentifier).slice(0, 140);
  if (!cleanId || cleanId.length < 3) {
    return { ok: false, error: 'Skani NFC, QR Pass, Wallet ID au namba ya simu ya mteja.' };
  }

  // 1. Direct user doc ID or nfcTagId match
  if (/^[A-Za-z0-9_-]{16,64}$/.test(cleanId)) {
    const directSnap = await dbAdmin.collection('users').doc(cleanId).get().catch(() => null);
    if (directSnap?.exists) {
      return { ok: true, uid: directSnap.id, data: directSnap.data() || {} };
    }
  }

  const nfcTagSnap = await dbAdmin
    .collection('users')
    .where('nfcTagId', '==', cleanId)
    .limit(1)
    .get()
    .catch(() => null);
  if (nfcTagSnap && !nfcTagSnap.empty) {
    const d = nfcTagSnap.docs[0];
    return { ok: true, uid: d.id, data: d.data() || {} };
  }

  // 2. Canonical lookup via walletId, @username, or phone
  const verified = await lookupP2PRecipientVerified(dbAdmin, cleanId);
  if (verified.found && verified.uid) {
    const snap = await dbAdmin.collection('users').doc(verified.uid).get().catch(() => null);
    if (snap?.exists) {
      return { ok: true, uid: snap.id, data: snap.data() || {} };
    }
  }

  return { ok: false, error: 'Akaunti ya PapoWallet ya mteja haikupatikana. Hakiki NFC Pass, Wallet ID au namba ya simu.' };
}

export async function lookupCustomerForMerchantNfc(
  dbAdmin: any,
  merchantUid: string,
  identifier: string
): Promise<{
  ok: boolean;
  customer?: {
    uid: string;
    name: string;
    maskedPhone: string;
    walletId: string;
    photoUrl?: string;
    hasPin: boolean;
    blocked: boolean;
  };
  error?: string;
}> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const resolved = await resolveNfcCustomerAccount(dbAdmin, identifier);
  if (!resolved.ok || !resolved.uid) {
    return { ok: false, error: resolved.error || 'Mteja hakupatikana.' };
  }
  if (resolved.uid === merchantUid) {
    return { ok: false, error: 'Huwezi kujilipa mwenyewe kwenye Merchant POS yako.' };
  }
  const d = resolved.data || {};
  const blocked = Boolean(d.walletFrozen || d.isCardFrozen || d.status === 'blocked');
  if (blocked) {
    return { ok: false, error: 'Akaunti ya PapoWallet ya mteja huyu imefungwa kwa muda.' };
  }
  const hasPin = Boolean(d.walletPinHash || d.walletPin || d.pin);
  return {
    ok: true,
    customer: {
      uid: resolved.uid,
      name: String(d.fullName || d.displayName || d.name || 'Mteja wa PapoPay'),
      maskedPhone: maskPhoneForPos(d.phone || d.phoneNumber || d.normalizedPhone),
      walletId: String(d.walletId || `PP-${resolved.uid.slice(0, 6).toUpperCase()}`),
      photoUrl: typeof d.photoURL === 'string' ? d.photoURL : typeof d.photoUrl === 'string' ? d.photoUrl : undefined,
      hasPin,
      blocked,
    },
  };
}

export async function executeMerchantNfcPosCheckout(
  dbAdmin: any,
  merchantUid: string,
  params: {
    txId?: string;
    identifier: string;
    amount: number;
    pin: string;
    merchantName?: string;
    posTerminalId?: string;
    nfcMedium?: 'phone_nfc' | 'nfc_card' | 'qr_wallet';
    cartItems?: Array<{ productId?: string; id?: string; name?: string; qty: number; price?: number }>;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  txId?: string;
  amount?: number;
  merchantFee?: number;
  merchantNetCredited?: number;
  customerName?: string;
  customerMaskedPhone?: string;
  newMerchantUnsettledBalance?: number;
  message?: string;
  error?: string;
}> {
  if (!dbAdmin || !merchantUid) {
    return { ok: false, statusCode: 503, error: 'Database haipatikani.' };
  }

  const amt = Math.round(Number(params.amount || 0));
  if (!Number.isFinite(amt) || amt < 500 || amt > 50_000_000) {
    return { ok: false, statusCode: 400, error: 'Kiasi cha malipo lazima kiwe kati ya TZS 500 na TZS 50,000,000.' };
  }

  const cleanPin = String(params.pin || '').trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    return { ok: false, statusCode: 400, error: 'Mteja aweke PIN sahihi ya tarakimu 4 hadi 6.' };
  }

  // Verify Merchant terminal is active
  const merchantRef = dbAdmin.collection('users').doc(merchantUid);
  const merchantPreSnap = await merchantRef.get().catch(() => null);
  const mPre = merchantPreSnap?.data() || {};
  if (mPre.status === 'blocked' || mPre.approvalStatus === 'suspended' || mPre.biometricTerminalBlocked) {
    return { ok: false, statusCode: 403, error: 'Kituo chako cha Merchant POS kimesimamishwa na Admin.' };
  }

  // Resolve Customer via NFC/QR/Wallet ID/Phone
  const resolved = await resolveNfcCustomerAccount(dbAdmin, params.identifier);
  if (!resolved.ok || !resolved.uid) {
    return { ok: false, statusCode: 404, error: resolved.error || 'Mteja hakupatikana.' };
  }
  const custUid = resolved.uid;
  if (custUid === merchantUid) {
    return { ok: false, statusCode: 400, error: 'Huwezi kulipa duka lako mwenyewe kwenye POS.' };
  }

  // Strictly verify Customer PIN on server (fails closed on PIN_NOT_SET or invalid PIN)
  const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, custUid, cleanPin);
  if (!pinCheck.ok) {
    if (pinCheck.code === 'PIN_NOT_SET') {
      return {
        ok: false,
        statusCode: 403,
        error: 'Mteja hajaweka PIN ya PapoPay. Mteja aweke PIN kwenye app yake kwanza.',
      };
    }
    return {
      ok: false,
      statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
      error: pinCheck.error || 'PIN ya mteja si sahihi.',
    };
  }

  const txId =
    typeof params.txId === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(params.txId.trim())
      ? params.txId.trim()
      : makePortalRef('POS-NFC');
  const now = new Date();
  const nowMs = Date.now();
  const nowIso = now.toISOString();

  const normalizedCartItems = Array.isArray(params.cartItems)
    ? params.cartItems
        .map((c) => ({
          productId: String(c?.productId || c?.id || '').trim(),
          name: String(c?.name || 'Bidhaa').trim().slice(0, 90),
          qty: Math.max(1, Math.min(1000, Math.round(Number(c?.qty || 1)))),
          price: Math.max(0, Math.round(Number(c?.price || 0))),
        }))
        .filter((c) => c.productId || c.name)
    : [];

  const treasurySettings = await getPapoPayTreasurySettings(dbAdmin);
  const custRef = dbAdmin.collection('users').doc(custUid);
  const paymentRef = dbAdmin.collection('payments').doc(txId);

  const outcome = await dbAdmin
    .runTransaction(async (tx: any) => {
      const existingPay = await tx.get(paymentRef);
      if (existingPay?.exists && existingPay.data()?.status === 'completed') {
        throw new Error('CONFLICT:Muamala huu tayari umekamilishwa.');
      }

      const cSnap = await tx.get(custRef);
      if (!cSnap?.exists) throw new Error('NOT_FOUND:Akaunti ya mteja haikupatikana.');
      const cData = cSnap.data() || {};

      const mSnap = await tx.get(merchantRef);
      const mData = mSnap?.exists ? mSnap.data() || {} : {};

      if (cData.walletFrozen || cData.isCardFrozen || cData.status === 'blocked') {
        throw new Error('FORBIDDEN:Pochi ya mteja imefungwa kwa muda.');
      }
      if (mData.status === 'blocked' || mData.approvalStatus === 'suspended' || mData.biometricTerminalBlocked) {
        throw new Error('FORBIDDEN:Kituo chako cha Merchant POS kimesimamishwa na Admin.');
      }

      // Check and collect catalog stock snaps
      const productSnaps: Array<{ ref: any; snap: any; qty: number; name: string }> = [];
      for (const item of normalizedCartItems) {
        if (!item.productId) continue;
        const pRef = dbAdmin.collection('merchant_products').doc(item.productId);
        const pSnap = await tx.get(pRef);
        if (pSnap?.exists && pSnap.data()?.merchantUid === merchantUid) {
          const curStock = Number(pSnap.data()?.stock ?? 0);
          if (curStock < item.qty) {
            throw new Error(`BAD_REQUEST:Stoo ya "${pSnap.data()?.name || item.name}" haitoshi (imebaki ${curStock}).`);
          }
          productSnaps.push({ ref: pRef, snap: pSnap, qty: item.qty, name: item.name });
        }
      }

      const cBal = Number(cData.walletBalance || 0);
      if (cBal < amt) {
        throw new Error('LOW_BAL:Salio la mteja halitoshi kukamilisha malipo haya.');
      }

      const rawMerchantRate = mData.merchantFeeRate;
      const feePct = Math.max(
        0,
        Math.min(
          15,
          rawMerchantRate !== undefined && rawMerchantRate !== null && Number(rawMerchantRate) > 0
            ? Number(rawMerchantRate)
            : Number(treasurySettings.defaultMerchantFeePercent ?? 1.0)
        )
      );
      const merchantFeeAmt = Math.round((amt * feePct) / 100);
      const merchantNet = Math.max(0, amt - merchantFeeAmt);

      const nextCustBal = cBal - amt;
      const curMerchantWallet = Number(mData.walletBalance || 0);
      const curUnsettled = Number(mData.merchantUnsettledBalance ?? curMerchantWallet);
      const nextUnsettled = curUnsettled + merchantNet;
      const nextSalesTotal = Number(mData.merchantSalesTotal || 0) + amt;

      tx.set(custRef, { walletBalance: nextCustBal, updatedAt: now }, { merge: true });
      tx.set(
        merchantRef,
        {
          walletBalance: curMerchantWallet + merchantNet,
          merchantUnsettledBalance: nextUnsettled,
          merchantSalesTotal: nextSalesTotal,
          updatedAt: now,
        },
        { merge: true }
      );

      for (const ps of productSnaps) {
        const curStock = Number(ps.snap.data()?.stock ?? 0);
        tx.set(ps.ref, { stock: Math.max(0, curStock - ps.qty), updatedAt: nowIso }, { merge: true });
      }

      const storeName = String(
        params.merchantName || mData.merchantStoreName || mData.businessName || mData.displayName || 'Merchant POS'
      ).slice(0, 80);
      const posTerminalId = String(
        params.posTerminalId || mData.merchantStationId || mData.posTerminalId || `TZ-POS-${merchantUid.slice(-5).toUpperCase()}`
      ).slice(0, 48);
      const custName = String(cData.fullName || cData.displayName || cData.name || 'Mteja wa PapoPay');
      const custPhone = String(cData.phone || cData.phoneNumber || cData.normalizedPhone || '');
      const nfcMethodLabel =
        params.nfcMedium === 'nfc_card'
          ? 'Merchant POS NFCPay (Kadi + PIN)'
          : params.nfcMedium === 'qr_wallet'
          ? 'Merchant POS NFCPay (QR/Wallet + PIN)'
          : 'Merchant POS NFCPay (Simu + PIN)';

      tx.set(
        paymentRef,
        cleanUndefined({
          txId,
          uid: custUid,
          customerId: custUid,
          customerName: custName,
          customerPhone: custPhone,
          normalizedPhone: cData.normalizedPhone || undefined,
          operation: 'merchant_pos',
          typeLabel: `POS NFCPay (${storeName})`,
          amount: amt,
          commission: merchantFeeAmt,
          fee: merchantFeeAmt,
          platformProfit: merchantFeeAmt,
          merchantNetCredited: merchantNet,
          items: normalizedCartItems.length > 0 ? normalizedCartItems : undefined,
          wakalaId: posTerminalId,
          wakalaUid: merchantUid,
          wakalaName: storeName,
          terminalScope: 'merchant',
          securityMethod: nfcMethodLabel,
          status: 'completed',
          createdAt: now,
          createdAtMs: nowMs,
        }),
        { merge: true }
      );

      tx.set(
        dbAdmin.collection('wallet_transactions').doc(txId),
        cleanUndefined({
          id: txId,
          transactionId: txId,
          refCode: txId,
          ownerUid: custUid,
          wakalaUid: merchantUid,
          wakalaId: posTerminalId,
          wakalaName: storeName,
          terminalScope: 'merchant',
          type: 'MONEY_SENT',
          typeLabel: `POS NFCPay (${storeName})`,
          title: `Malipo ya POS (${storeName})`,
          subtitle: `${storeName} • ${nfcMethodLabel}`,
          direction: 'debit',
          amount: amt,
          fee: 0,
          balanceAfter: nextCustBal,
          status: 'completed',
          paymentMethod: 'PapoPay NFCPay + PIN',
          createdAt: now,
          createdAtMs: nowMs,
        }),
        { merge: true }
      );

      return {
        nextCustBal,
        nextUnsettled,
        merchantFeeAmt,
        merchantNet,
        storeName,
        custName,
        custPhone,
      };
    })
    .catch((e: any) => ({ error: String(e?.message || 'Imeshindikana kukamilisha malipo ya NFCPay.') }));

  if ('error' in outcome) {
    const raw = outcome.error;
    const [prefix, ...rest] = raw.includes(':') ? raw.split(':') : ['BAD_REQUEST', raw];
    const msg = rest.join(':') || raw;
    const statusCode =
      prefix === 'CONFLICT'
        ? 409
        : prefix === 'NOT_FOUND'
        ? 404
        : prefix === 'FORBIDDEN'
        ? 403
        : prefix === 'LOW_BAL'
        ? 402
        : 400;
    return { ok: false, statusCode, error: msg };
  }

  await Promise.allSettled([
    emitInAppNotification(dbAdmin, {
      userId: custUid,
      title: `Malipo ya NFCPay (${outcome.storeName})`,
      body: `Umelipa TZS ${amt.toLocaleString()} kwa ${outcome.storeName} (#${txId}). Salio: TZS ${outcome.nextCustBal.toLocaleString()}.`,
      type: 'payment',
      importance: 'important',
      actionUrl: '/papopay',
    }),
    emitInAppNotification(dbAdmin, {
      userId: merchantUid,
      title: 'Umepokea Malipo ya NFCPay POS',
      body: `${outcome.custName} amelipa TZS ${amt.toLocaleString()} kupitia NFCPay + PIN (#${txId}).`,
      type: 'merchant',
      importance: 'important',
      actionUrl: '/merchant',
    }),
  ]);

  return {
    ok: true,
    txId,
    amount: amt,
    merchantFee: outcome.merchantFeeAmt,
    merchantNetCredited: outcome.merchantNet,
    customerName: outcome.custName,
    customerMaskedPhone: maskPhoneForPos(outcome.custPhone),
    newMerchantUnsettledBalance: outcome.nextUnsettled,
    message: `Malipo ya TZS ${amt.toLocaleString()} kupitia NFCPay + PIN yamekamilika!`,
  };
}


