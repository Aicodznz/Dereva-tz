import {
  firestoreRestGetDoc,
  firestoreRestRunQuery,
} from './getFirestoreDb.js';
import {
  buildSettlementPhoneVariants,
  findAllLinkedWalletUsers,
} from './papoWalletSettlement.js';

const REDACTED_KEYS = new Set([
  'password',
  'pin',
  'walletPin',
  'pinHash',
  'pinSalt',
  'walletPinHash',
  'walletPinSalt',
  'faceDescriptor',
  'faceEmbedding',
  'faceTemplates',
  'encryptedFaceBundle',
  'palmDescriptor',
  'palmEmbedding',
  'palmTemplates',
  'encryptedPalmBundle',
  'biometricDescriptor',
  'secret',
  'apiKey',
  'privateKey',
  'accessToken',
  'refreshToken',
  'fcmToken',
  'fcmTokens',
  'webPushToken',
  'webPushSubscriptions',
  'otp',
  'otpHash',
  'verificationToken',
]);

function toIsoString(val: any): string | null {
  if (!val) return null;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? val : new Date(parsed).toISOString();
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val.toMillis === 'function') {
    try {
      const ms = Number(val.toMillis());
      return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
    } catch {
      return null;
    }
  }
  if (typeof val.toDate === 'function') {
    try {
      return val.toDate().toISOString();
    } catch {
      return null;
    }
  }
  if (typeof val.seconds === 'number') {
    return new Date(val.seconds * 1000).toISOString();
  }
  if (typeof val._seconds === 'number') {
    return new Date(val._seconds * 1000).toISOString();
  }
  return null;
}

function toEpochMs(val: any): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const iso = toIsoString(val);
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

function isGenericName(raw: any): boolean {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return true;
  return (
    s === 'mteja wa papopay' ||
    s === 'mteja' ||
    s === 'papopay' ||
    s === 'papopay wallet' ||
    s === 'papopay user' ||
    s === 'customer' ||
    /^mteja\s*\(?\+?\d/.test(s)
  );
}

function pickBestName(...candidates: any[]): string | null {
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s && !isGenericName(s)) return s;
  }
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s) return s;
  }
  return null;
}

function last9Digits(phone?: any): string {
  const d = String(phone || '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : '';
}

function humanizeTxType(rawType?: string, isCredit?: boolean): string {
  const t = String(rawType || '').toUpperCase();
  if (t.includes('WALLET_DEPOSIT') || t === 'DEPOSIT' || t.includes('TOPUP') || t.includes('CASH_IN')) {
    return 'Kuweka Pesa (Cash-In)';
  }
  if (t.includes('MOBILE_MONEY_WITHDRAWAL') || t === 'WITHDRAW' || t.includes('CASH_OUT')) {
    return 'Kutoa Pesa (Cash-Out)';
  }
  if (t.includes('P2P_SEND') || t === 'MONEY_SENT') return 'Kutuma Pesa (P2P)';
  if (t.includes('P2P_RECEIVE') || t === 'MONEY_RECEIVED') return 'Kupokea Pesa (P2P)';
  if (t.includes('MERCHANT') || t.includes('POS')) return 'Malipo ya Duka (POS)';
  if (t.includes('BILL') || t.includes('LUKU') || t.includes('AIRTIME')) return 'Malipo ya Bili / Vocha';
  if (t.includes('ESCROW')) return isCredit ? 'Malipo ya Escrow (Yameingia)' : 'Escrow (Yamehifadhiwa)';
  if (t.includes('REFUND')) return 'Marejesho (Refund)';
  return isCredit ? 'Fedha Zimeingia' : 'Fedha Zimetoka';
}

export function sanitizeParticipantRecord(raw: Record<string, any> | null | undefined): Record<string, any> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (REDACTED_KEYS.has(k)) continue;
    if (
      k === 'createdAt' ||
      k === 'updatedAt' ||
      k === 'lastLoginAt' ||
      k === 'lastActiveAt' ||
      k === 'enrolledAt' ||
      k === 'palmRegisteredAt' ||
      k === 'walletActivatedAt' ||
      k === 'walletPinLockedUntil' ||
      k === 'walletPinUpdatedAt' ||
      k === 'pinUpdatedAt'
    ) {
      out[k] = toIsoString(v) ?? v ?? null;
    } else {
      out[k] = v;
    }
  }
  // Safe boolean indicators for credentials without ever returning hashes/biometrics
  out.walletPinSet = Boolean(
    raw.walletPinSet ||
      raw.walletPinHash ||
      raw.pinHash ||
      raw.walletPin ||
      raw.pin ||
      raw.hasPinSet ||
      raw.pinUpdatedAt ||
      raw.walletPinUpdatedAt
  );
  out.hasFaceEnrolled = Boolean(
    raw.hasFaceEnrolled ||
      raw.encryptedFaceBundle ||
      raw.faceEmbeddingId ||
      (Array.isArray(raw.faceDescriptor) && raw.faceDescriptor.length > 0) ||
      (Array.isArray(raw.faceTemplates) && raw.faceTemplates.length > 0) ||
      raw.faceImageUrl
  );
  out.hasPalmEnrolled = Boolean(
    raw.hasPalmEnrolled ||
      raw.encryptedPalmBundle ||
      raw.palmEmbeddingId ||
      (Array.isArray(raw.palmDescriptor) && raw.palmDescriptor.length > 0) ||
      (Array.isArray(raw.palmTemplates) && raw.palmTemplates.length > 0) ||
      raw.palmPhotoUrl
  );
  return out;
}

async function safeQueryByField(
  dbAdmin: any,
  collectionName: string,
  field: string,
  value: string,
  limitCount = 60,
  callerIdToken?: string
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  if (!value) return [];
  const results = new Map<string, Record<string, any>>();
  if (dbAdmin) {
    try {
      const snap = await dbAdmin
        .collection(collectionName)
        .where(field, '==', value)
        .limit(limitCount)
        .get();
      for (const d of snap?.docs || []) {
        results.set(d.id, typeof d.data === 'function' ? d.data() || {} : d.data || {});
      }
    } catch {}
  }
  if (callerIdToken) {
    try {
      const restRows = await firestoreRestRunQuery(
        collectionName,
        field,
        'EQUAL',
        value,
        callerIdToken,
        limitCount
      );
      for (const row of restRows) {
        if (!results.has(row.id)) {
          results.set(row.id, row.data || {});
        }
      }
    } catch {}
  }
  return Array.from(results.entries()).map(([id, data]) => ({ id, data }));
}

function mergeById(
  lists: Array<Array<{ id: string; data: Record<string, any> }>>,
  maxItems = 100
): Array<Record<string, any>> {
  const map = new Map<string, Record<string, any>>();
  for (const list of lists) {
    for (const item of list) {
      if (!item?.id) continue;
      if (!map.has(item.id)) {
        const sanitized = sanitizeParticipantRecord(item.data) || {};
        map.set(item.id, {
          id: item.id,
          ...sanitized,
          createdAtIso:
            toIsoString(item.data.createdAtMs) ||
            toIsoString(item.data.createdAt) ||
            toIsoString(item.data.timestamp) ||
            null,
          sortMs: Math.max(
            toEpochMs(item.data.createdAtMs),
            toEpochMs(item.data.updatedAt),
            toEpochMs(item.data.createdAt),
            toEpochMs(item.data.timestamp)
          ),
        });
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => (b.sortMs || 0) - (a.sortMs || 0))
    .slice(0, maxItems);
}

export interface UnifiedLedgerRow {
  id: string;
  refCode: string;
  title: string;
  subtitle: string;
  type: string;
  direction: 'credit' | 'debit';
  amount: number;
  fee: number;
  commission: number;
  channel: string;
  status: string;
  counterparty: string;
  source: 'wallet_transactions' | 'payments' | 'wallet_deposits' | 'disbursements';
  createdAtIso: string | null;
  sortMs: number;
}

export interface ParticipantDossierRequest {
  uid?: string;
  vendorId?: string;
  orderId?: string;
  phone?: string;
  callerIdToken?: string;
}

export interface ParticipantCapabilities {
  isVendor: boolean;
  isWakala: boolean;
  isMerchant: boolean;
  isDriver: boolean;
  isCustomerOnly: boolean;
}

function emptyWalletSummary() {
  return {
    walletBalance: 0,
    reservedBalance: 0,
    availableBalance: 0,
    activationDepositedTotalTzs: 0,
    walletActivated: false,
    papoPoints: 0,
    wakalaFloatBalance: 0,
    wakalaCommissionBalance: 0,
    merchantUnsettledBalance: 0,
    merchantSalesTotal: 0,
    driverBalance: 0,
    driverTotalEarnings: 0,
    totalDepositsTzs: 0,
    totalWithdrawalsTzs: 0,
    totalFeesTzs: 0,
    totalP2PSentTzs: 0,
    totalP2PReceivedTzs: 0,
    totalMerchantSpentTzs: 0,
    totalOrdersCount: 0,
    totalOrdersValueTzs: 0,
    totalRidesCount: 0,
    totalParcelsCount: 0,
  };
}

export async function getAdminParticipantDossier(
  dbAdmin: any,
  opts: ParticipantDossierRequest
): Promise<{
  ok: boolean;
  error?: string;
  mode: 'participant' | 'order';
  generatedAt: string;
  linkedUids: string[];
  capabilities: ParticipantCapabilities;
  participant: Record<string, any> | null;
  vendors: Array<Record<string, any>>;
  wakalaProfile: Record<string, any> | null;
  faceProfile: Record<string, any> | null;
  order: Record<string, any> | null;
  orderParties?: {
    customer: Record<string, any> | null;
    vendor: Record<string, any> | null;
    vendorOwner: Record<string, any> | null;
    driver: Record<string, any> | null;
  };
  walletSummary: ReturnType<typeof emptyWalletSummary>;
  walletTransactions: Array<Record<string, any>>;
  unifiedLedger: UnifiedLedgerRow[];
  deposits: Array<Record<string, any>>;
  disbursements: Array<Record<string, any>>;
  orders: Array<Record<string, any>>;
  rides: Array<Record<string, any>>;
  parcels: Array<Record<string, any>>;
  floatRequests: Array<Record<string, any>>;
  settlementRequests: Array<Record<string, any>>;
  activityLogs: Array<Record<string, any>>;
}> {
  const generatedAt = new Date().toISOString();
  let targetUid = String(opts.uid || '').trim();
  const targetVendorId = String(opts.vendorId || '').trim();
  const targetOrderId = String(opts.orderId || '').trim();
  const targetPhone = String(opts.phone || '').trim();
  const callerIdToken = String(opts.callerIdToken || '').trim() || undefined;

  let orderDoc: Record<string, any> | null = null;
  let orderParties:
    | {
        customer: Record<string, any> | null;
        vendor: Record<string, any> | null;
        vendorOwner: Record<string, any> | null;
        driver: Record<string, any> | null;
      }
    | undefined;

  let primaryVendorDoc: Record<string, any> | null = null;
  const emptyCaps: ParticipantCapabilities = {
    isVendor: false,
    isWakala: false,
    isMerchant: false,
    isDriver: false,
    isCustomerOnly: true,
  };

  // Helper to read single doc with REST fallback when needed
  const getDocSafe = async (col: string, id: string): Promise<{ id: string; data: Record<string, any> } | null> => {
    if (!id) return null;
    if (dbAdmin) {
      try {
        const snap = await dbAdmin.collection(col).doc(id).get();
        if (snap?.exists) {
          return { id: snap.id, data: typeof snap.data === 'function' ? snap.data() || {} : snap.data || {} };
        }
      } catch {}
    }
    if (callerIdToken) {
      const rest = await firestoreRestGetDoc(col, id, callerIdToken).catch(() => null);
      if (rest) return { id, data: rest };
    }
    return null;
  };

  // 1. If inspecting an Order, load the Order + all involved parties
  if (targetOrderId) {
    const orderEntry = await getDocSafe('orders', targetOrderId);
    if (!orderEntry) {
      return {
        ok: false,
        error: 'Oda haikupatikana kwenye mfumo.',
        mode: 'order',
        generatedAt,
        linkedUids: [],
        capabilities: emptyCaps,
        participant: null,
        vendors: [],
        wakalaProfile: null,
        faceProfile: null,
        order: null,
        walletSummary: emptyWalletSummary(),
        walletTransactions: [],
        unifiedLedger: [],
        deposits: [],
        disbursements: [],
        orders: [],
        rides: [],
        parcels: [],
        floatRequests: [],
        settlementRequests: [],
        activityLogs: [],
      };
    }

    const rawOrder = orderEntry.data || {};
    orderDoc = {
      id: orderEntry.id,
      ...(sanitizeParticipantRecord(rawOrder) || {}),
      createdAtIso: toIsoString(rawOrder.createdAt) || null,
    };

    const customerUid = String(rawOrder.customerId || rawOrder.userId || '').trim();
    const orderVendorId = String(rawOrder.vendorId || '').trim();
    const orderDriverId = String(rawOrder.driverId || '').trim();

    const [custEntry, vendEntry, drvEntry] = await Promise.all([
      customerUid ? getDocSafe('users', customerUid) : null,
      orderVendorId ? getDocSafe('vendors', orderVendorId) : null,
      orderDriverId ? getDocSafe('users', orderDriverId) : null,
    ]);

    const vendData: Record<string, any> | null = vendEntry
      ? { id: vendEntry.id, ...(sanitizeParticipantRecord(vendEntry.data) || {}) }
      : null;
    if (vendData) primaryVendorDoc = vendData;

    const ownerUid = String(vendData?.ownerUid || '').trim();
    const ownerEntry = ownerUid ? await getDocSafe('users', ownerUid) : null;

    orderParties = {
      customer: custEntry ? { uid: custEntry.id, id: custEntry.id, ...(sanitizeParticipantRecord(custEntry.data) || {}) } : null,
      vendor: vendData,
      vendorOwner: ownerEntry ? { uid: ownerEntry.id, id: ownerEntry.id, ...(sanitizeParticipantRecord(ownerEntry.data) || {}) } : null,
      driver: drvEntry ? { uid: drvEntry.id, id: drvEntry.id, ...(sanitizeParticipantRecord(drvEntry.data) || {}) } : null,
    };

    if (!targetUid) {
      targetUid = customerUid || ownerUid || orderDriverId;
    }
  }

  // 2. If inspecting a Vendor directly, resolve its ownerUid
  if (targetVendorId && !primaryVendorDoc) {
    const vEntry = await getDocSafe('vendors', targetVendorId);
    if (vEntry) {
      primaryVendorDoc = {
        id: vEntry.id,
        ...(sanitizeParticipantRecord(vEntry.data) || {}),
        createdAtIso: toIsoString(vEntry.data?.createdAt) || null,
      };
      if (!targetUid && primaryVendorDoc.ownerUid) {
        targetUid = String(primaryVendorDoc.ownerUid).trim();
      }
    }
  }

  // 3. Reconcile ALL linked wallet/user accounts (same source of truth as PapoPay Customer App!)
  const linked =
    targetUid || targetPhone
      ? await findAllLinkedWalletUsers(dbAdmin, {
          uid: targetUid || undefined,
          phone: targetPhone || undefined,
          callerIdToken,
        }).catch(() => null)
      : null;

  let participant: Record<string, any> | null = null;
  let linkedUids: string[] = [];
  let allCandidateProfiles: Array<Record<string, any>> = [];
  let resolvedPhone = targetPhone;

  if (linked) {
    linkedUids = linked.linkedUids;
    const entries: Array<[string, any]> = Array.from(linked.candidates.entries()) as Array<[string, any]>;
    allCandidateProfiles = entries.map(([, d]) => d || {});
    // Prefer the non-stub authenticated account doc as base identity when available
    const nonStubEntry = entries.find(
      ([id]) =>
        id === targetUid ||
        (!id.startsWith('meta-whatsapp-') && !id.startsWith('web-') && !id.startsWith('face_'))
    );
    const identityBase = nonStubEntry ? nonStubEntry[1] : linked.primaryData || {};
    const identityUid = nonStubEntry ? nonStubEntry[0] : linked.primaryUid;

    const mergedRaw: Record<string, any> = {};
    for (const [, d] of entries) {
      if (!d) continue;
      for (const [k, v] of Object.entries(d)) {
        if (v !== undefined && v !== null && v !== '' && mergedRaw[k] === undefined) {
          mergedRaw[k] = v;
        }
      }
    }
    const baseMerged = { ...mergedRaw, ...identityBase };
    const sanitized = sanitizeParticipantRecord(baseMerged) || {};

    const nonStubProfiles = entries
      .filter(([id]) => !id.startsWith('meta-whatsapp-') && !id.startsWith('web-') && !id.startsWith('face_'))
      .map(([, d]) => d || {});

    const bestDisplayName = pickBestName(
      ...nonStubProfiles.flatMap((d) => [d.displayName, d.fullName, d.name]),
      linked.primaryData?.displayName,
      linked.primaryData?.fullName,
      ...allCandidateProfiles.flatMap((d) => [d.displayName, d.fullName, d.name])
    );

    resolvedPhone = String(
      identityBase?.phoneNumber ||
        identityBase?.phone ||
        linked.discoveredPhone ||
        allCandidateProfiles.find((d) => d.phoneNumber || d.phone)?.phoneNumber ||
        allCandidateProfiles.find((d) => d.phone)?.phone ||
        targetPhone ||
        ''
    ).trim();

    const phoneDigits = resolvedPhone.replace(/\D/g, '');
    const derivedWalletId = String(
      linked.primaryData?.walletId ||
        allCandidateProfiles.find((d) => d.walletId)?.walletId ||
        (phoneDigits.length >= 9
          ? `PP${phoneDigits.slice(-7)}`
          : `PP${linked.primaryUid.slice(-7).toUpperCase()}`)
    ).toUpperCase();

    const mergedHasPin = allCandidateProfiles.some((d) =>
      Boolean(
        d.walletPinSet ||
          d.walletPinHash ||
          d.pinHash ||
          d.walletPin ||
          d.pin ||
          d.hasPinSet ||
          d.pinUpdatedAt ||
          d.walletPinUpdatedAt
      )
    );
    const mergedHasFace = allCandidateProfiles.some((d) =>
      Boolean(
        d.hasFaceEnrolled ||
          d.encryptedFaceBundle ||
          d.faceEmbeddingId ||
          (Array.isArray(d.faceDescriptor) && d.faceDescriptor.length > 0) ||
          (Array.isArray(d.faceTemplates) && d.faceTemplates.length > 0) ||
          d.faceImageUrl
      )
    );
    const mergedHasPalm = allCandidateProfiles.some((d) =>
      Boolean(
        d.hasPalmEnrolled ||
          d.encryptedPalmBundle ||
          d.palmEmbeddingId ||
          (Array.isArray(d.palmDescriptor) && d.palmDescriptor.length > 0) ||
          (Array.isArray(d.palmTemplates) && d.palmTemplates.length > 0) ||
          d.palmPhotoUrl
      )
    );
    const mergedNida =
      allCandidateProfiles.find((d) => d.nidaNumber && String(d.nidaNumber).replace(/\D/g, '').length >= 12)?.nidaNumber ||
      sanitized.nidaNumber ||
      null;
    const mergedActivationTotal = allCandidateProfiles.reduce(
      (max, d) => Math.max(max, Number(d.activationDepositedTotalTzs || 0)),
      0
    );
    const mergedActivated =
      allCandidateProfiles.some((d) => d.walletActivated === true || Number(d.activationDepositedTotalTzs || 0) >= 10500) ||
      linked.totalWalletBalance >= 10500 ||
      linked.totalReservedBalance > 0;

    participant = {
      ...sanitized,
      uid: identityUid,
      id: identityUid,
      primaryWalletUid: linked.primaryUid,
      walletId: derivedWalletId,
      displayName: bestDisplayName || sanitized.displayName || null,
      fullName: bestDisplayName || sanitized.fullName || null,
      phone: resolvedPhone || sanitized.phone || null,
      phoneNumber: resolvedPhone || sanitized.phoneNumber || null,
      username:
        sanitized.username ||
        allCandidateProfiles.find((d) => d.username)?.username ||
        null,
      walletBalance: linked.totalWalletBalance,
      reservedBalance: linked.totalReservedBalance,
      points: linked.totalPoints,
      papoPoints: linked.totalPoints,
      walletPinSet: mergedHasPin,
      hasFaceEnrolled: mergedHasFace,
      hasPalmEnrolled: mergedHasPalm,
      nidaNumber: mergedNida,
      activationDepositedTotalTzs: mergedActivationTotal,
      walletActivated: mergedActivated,
      createdAtIso: toIsoString(identityBase.createdAt || mergedRaw.createdAt) || null,
      lastLoginAtIso: toIsoString(identityBase.lastLoginAt || mergedRaw.lastLoginAt) || null,
      lastActiveAtIso: toIsoString(identityBase.lastActiveAt || mergedRaw.lastActiveAt) || null,
      updatedAtIso: linked.latestUpdatedAtMs ? new Date(linked.latestUpdatedAtMs).toISOString() : toIsoString(identityBase.updatedAt) || null,
    };

    if (!targetUid) targetUid = identityUid;
  } else if (targetUid) {
    const userEntry = await getDocSafe('users', targetUid);
    if (userEntry) {
      const raw = userEntry.data || {};
      linkedUids = [userEntry.id];
      resolvedPhone = String(raw.phoneNumber || raw.phone || targetPhone || '').trim();
      participant = {
        ...(sanitizeParticipantRecord(raw) || {}),
        uid: userEntry.id,
        id: userEntry.id,
        phone: resolvedPhone || null,
        points: Number(raw.points ?? raw.papoPoints ?? 0),
        papoPoints: Number(raw.points ?? raw.papoPoints ?? 0),
        createdAtIso: toIsoString(raw.createdAt) || null,
        lastLoginAtIso: toIsoString(raw.lastLoginAt) || null,
        lastActiveAtIso: toIsoString(raw.lastActiveAt) || null,
      };
    }
  }

  if (!participant && !orderDoc && !primaryVendorDoc) {
    return {
      ok: false,
      error: 'Mhusika hakupatikana kwenye mfumo.',
      mode: targetOrderId ? 'order' : 'participant',
      generatedAt,
      linkedUids: [],
      capabilities: emptyCaps,
      participant: null,
      vendors: [],
      wakalaProfile: null,
      faceProfile: null,
      order: null,
      walletSummary: emptyWalletSummary(),
      walletTransactions: [],
      unifiedLedger: [],
      deposits: [],
      disbursements: [],
      orders: [],
      rides: [],
      parcels: [],
      floatRequests: [],
      settlementRequests: [],
      activityLogs: [],
    };
  }

  const uidSet = Array.from(new Set([participant?.uid, targetUid, ...linkedUids].filter(Boolean) as string[]));
  const { digits: phoneDigits } = buildSettlementPhoneVariants(resolvedPhone || participant?.phone || '');
  const custLast9 = last9Digits(resolvedPhone || participant?.phone || '');
  const normPhoneVariants = custLast9
    ? Array.from(new Set([`0${custLast9}`, `255${custLast9}`, `+255${custLast9}`]))
    : [];

  // 4. Query ALL related records across all linked UIDs AND verified phone variants
  const queryAcrossUids = async (
    col: string,
    field: string,
    limitPerUid = 40
  ): Promise<Array<{ id: string; data: Record<string, any> }>> => {
    const chunks = await Promise.all(
      uidSet.slice(0, 6).map((u) => safeQueryByField(dbAdmin, col, field, u, limitPerUid, callerIdToken))
    );
    return chunks.flat();
  };

  const primaryUidForDocs = participant?.uid || targetUid || '';

  const [
    vendorsByOwner,
    wakalaDocEntry,
    wakalaByUid,
    faceDocEntry,
    faceByUid,
    wtByOwnerUid,
    wtByUid,
    wtByFrom,
    wtByTo,
    payByUid,
    payByCustomerId,
    payByNormPhoneChunks,
    depositsByUid,
    disbByUid,
    ordersByCustomer,
    ordersByUser,
    ordersByDriver,
    ridesByCustomer,
    ridesByDriver,
    parcelsByCustomer,
    parcelsByDriver,
    floatByUid,
    floatByWakala,
    settleByUid,
    settleByMerchant,
    logsByUid,
  ] = await Promise.all([
    queryAcrossUids('vendors', 'ownerUid', 20),
    primaryUidForDocs ? getDocSafe('wakalas', primaryUidForDocs) : null,
    queryAcrossUids('wakalas', 'uid', 5),
    primaryUidForDocs ? getDocSafe('wakala_face_customers', primaryUidForDocs) : null,
    queryAcrossUids('wakala_face_customers', 'uid', 5),
    queryAcrossUids('wallet_transactions', 'ownerUid', 60),
    queryAcrossUids('wallet_transactions', 'uid', 40),
    queryAcrossUids('wallet_transactions', 'fromUid', 40),
    queryAcrossUids('wallet_transactions', 'toUid', 40),
    queryAcrossUids('payments', 'uid', 60),
    queryAcrossUids('payments', 'customerId', 60),
    Promise.all(
      normPhoneVariants.map((nv) => safeQueryByField(dbAdmin, 'payments', 'normalizedPhone', nv, 60, callerIdToken))
    ),
    queryAcrossUids('wallet_deposits', 'uid', 50),
    queryAcrossUids('disbursements', 'uid', 50),
    queryAcrossUids('orders', 'customerId', 40),
    queryAcrossUids('orders', 'userId', 40),
    queryAcrossUids('orders', 'driverId', 40),
    queryAcrossUids('rides', 'customerId', 40),
    queryAcrossUids('rides', 'driverId', 40),
    queryAcrossUids('parcels', 'customerId', 40),
    queryAcrossUids('parcels', 'driverId', 40),
    queryAcrossUids('float_requests', 'uid', 30),
    queryAcrossUids('float_requests', 'wakalaUid', 30),
    queryAcrossUids('settlement_requests', 'uid', 30),
    queryAcrossUids('settlement_requests', 'merchantUid', 30),
    queryAcrossUids('user_activity_logs', 'uid', 50),
  ]);

  // Filter phone-matched payments strictly by exact last 9 digits so another user's tx can never leak
  const strictPayByPhone = payByNormPhoneChunks.flat().filter((row) => {
    if (!custLast9) return false;
    const stored9 = last9Digits(row.data?.normalizedPhone || row.data?.customerPhone || row.data?.phone);
    return stored9 === custLast9;
  });

  // Also check face profile by phone if missing
  let faceRaw = faceDocEntry
    ? { id: faceDocEntry.id, ...faceDocEntry.data }
    : faceByUid[0]
      ? { id: faceByUid[0].id, ...faceByUid[0].data }
      : null;
  if (!faceRaw && custLast9) {
    const facePhoneChunks = await Promise.all(
      normPhoneVariants.map((nv) =>
        safeQueryByField(dbAdmin, 'wakala_face_customers', 'normalizedPhone', nv, 3, callerIdToken)
      )
    );
    const match = facePhoneChunks.flat().find((r) => last9Digits(r.data?.normalizedPhone || r.data?.phone) === custLast9);
    if (match) faceRaw = { id: match.id, ...match.data };
  }
  const faceProfile = faceRaw ? sanitizeParticipantRecord(faceRaw) : null;
  if (participant && faceProfile) {
    if (faceProfile.hasFaceEnrolled) participant.hasFaceEnrolled = true;
    if (faceProfile.hasPalmEnrolled) participant.hasPalmEnrolled = true;
    if (!participant.phone && faceProfile.phone) participant.phone = faceProfile.phone;
  }

  const vendors = mergeById(
    [
      primaryVendorDoc ? [{ id: primaryVendorDoc.id, data: primaryVendorDoc }] : [],
      vendorsByOwner,
    ],
    20
  );

  // If participant owns stores, also gather orders for those stores
  const storeOrderLists =
    vendors.length > 0
      ? await Promise.all(
          vendors.slice(0, 5).map((v) => safeQueryByField(dbAdmin, 'orders', 'vendorId', v.id, 40, callerIdToken))
        )
      : [];

  const wakalaRaw = wakalaDocEntry
    ? { id: wakalaDocEntry.id, ...wakalaDocEntry.data }
    : wakalaByUid[0]
      ? { id: wakalaByUid[0].id, ...wakalaByUid[0].data }
      : null;
  const wakalaProfile = wakalaRaw ? sanitizeParticipantRecord(wakalaRaw) : null;

  const rawWalletTxs = mergeById([wtByOwnerUid, wtByUid, wtByFrom, wtByTo], 100);
  const rawPayments = mergeById([payByUid, payByCustomerId, strictPayByPhone], 100);
  const deposits = mergeById([depositsByUid], 60);
  const disbursements = mergeById([disbByUid], 60);
  const orders = mergeById([ordersByCustomer, ordersByUser, ordersByDriver, ...storeOrderLists], 60);
  const rides = mergeById([ridesByCustomer, ridesByDriver], 50);
  const parcels = mergeById([parcelsByCustomer, parcelsByDriver], 50);
  const floatRequests = mergeById([floatByUid, floatByWakala], 40);
  const settlementRequests = mergeById([settleByUid, settleByMerchant], 40);
  const activityLogs = mergeById([logsByUid], 60);

  // 5. Build single deduplicated, chronological Unified Ledger (wallet_transactions + payments + deposits + disbursements)
  const unifiedLedger: UnifiedLedgerRow[] = [];
  const seenRefs = new Set<string>();
  const seenIds = new Set<string>();

  const pushLedger = (row: UnifiedLedgerRow) => {
    if (seenIds.has(`${row.source}:${row.id}`)) return;
    seenIds.add(`${row.source}:${row.id}`);
    const normRef = String(row.refCode || '').trim().toUpperCase();
    if (normRef && seenRefs.has(normRef)) return;
    if (normRef) seenRefs.add(normRef);
    unifiedLedger.push(row);
  };

  for (const w of rawWalletTxs) {
    const isCredit =
      String(w.direction || '').toLowerCase() === 'credit' ||
      String(w.type || '').toUpperCase().includes('DEPOSIT') ||
      String(w.type || '').toUpperCase().includes('RECEIVE') ||
      String(w.type || '').toUpperCase().includes('REFUND');
    const refCode = String(w.transactionId || w.refCode || w.id).trim();
    pushLedger({
      id: w.id,
      refCode,
      title: String(w.title || w.typeLabel || humanizeTxType(w.type, isCredit)),
      subtitle: String(w.subtitle || w.description || ''),
      type: String(w.type || (isCredit ? 'WALLET_DEPOSIT' : 'MONEY_SENT')),
      direction: isCredit ? 'credit' : 'debit',
      amount: Math.max(0, Number(w.amount || 0)),
      fee: Math.max(0, Number(w.fee || 0)),
      commission: Math.max(0, Number(w.commission || 0)),
      channel: String(w.paymentMethod || w.channel || 'PapoPay Wallet'),
      status: String(w.status || 'completed'),
      counterparty: String(
        isCredit
          ? w.senderName || w.senderUsername || w.wakalaName || ''
          : w.recipientName || w.recipientUsername || w.wakalaName || ''
      ),
      source: 'wallet_transactions',
      createdAtIso: w.createdAtIso || toIsoString(w.createdAt) || null,
      sortMs: w.sortMs || toEpochMs(w.createdAtMs || w.createdAt),
    });
  }

  for (const pay of rawPayments) {
    const op = String(pay.operation || pay.category || pay.txType || '').toLowerCase();
    const isCredit =
      String(pay.type || '').toLowerCase() === 'credit' ||
      op === 'deposit' ||
      op === 'topup' ||
      op === 'wallet_deposit';
    const refCode = String(pay.refCode || pay.txId || pay.id).trim();
    const derivedType =
      pay.txType ||
      (op === 'deposit' || op === 'topup'
        ? 'WALLET_DEPOSIT'
        : op === 'withdraw'
          ? 'MOBILE_MONEY_WITHDRAWAL'
          : op === 'merchant_pos'
            ? 'MERCHANT_PAYMENT'
            : op === 'bill'
              ? 'BILL_PAYMENT'
              : isCredit
                ? 'MONEY_RECEIVED'
                : 'MONEY_SENT');
    pushLedger({
      id: pay.id,
      refCode,
      title: String(pay.title || pay.typeLabel || humanizeTxType(derivedType, isCredit)),
      subtitle: String(
        pay.subtitle ||
          (pay.wakalaName ? `${pay.wakalaName}${pay.securityMethod ? ` • ${pay.securityMethod}` : ''}` : pay.extraNote || '')
      ),
      type: String(derivedType),
      direction: isCredit ? 'credit' : 'debit',
      amount: Math.max(0, Number(pay.amount || 0)),
      fee: Math.max(0, Number(pay.fee || 0)),
      commission: Math.max(0, Number(pay.commission || 0)),
      channel: String(pay.paymentMethod || pay.securityMethod || pay.channel || 'PapoPay Wallet'),
      status: String(pay.status || 'completed'),
      counterparty: String(pay.wakalaName || pay.merchantStoreName || pay.recipientName || pay.senderName || ''),
      source: 'payments',
      createdAtIso: pay.createdAtIso || toIsoString(pay.createdAt) || null,
      sortMs: pay.sortMs || toEpochMs(pay.createdAtMs || pay.createdAt),
    });
  }

  for (const dep of deposits) {
    const refCode = String(dep.refCode || dep.txId || dep.id).trim();
    pushLedger({
      id: dep.id,
      refCode,
      title: `Kuweka Pesa (${dep.channel || dep.method || 'PapoPay'})`,
      subtitle: String(dep.phone || dep.note || ''),
      type: 'WALLET_DEPOSIT',
      direction: 'credit',
      amount: Math.max(0, Number(dep.amount || 0)),
      fee: Math.max(0, Number(dep.fee || 0)),
      commission: 0,
      channel: String(dep.channel || dep.method || 'Mobile Money'),
      status: String(dep.status || 'completed'),
      counterparty: String(dep.senderName || dep.phone || ''),
      source: 'wallet_deposits',
      createdAtIso: dep.createdAtIso || toIsoString(dep.createdAt) || null,
      sortMs: dep.sortMs || toEpochMs(dep.createdAtMs || dep.createdAt),
    });
  }

  for (const dis of disbursements) {
    const refCode = String(dis.refCode || dis.txId || dis.id).trim();
    pushLedger({
      id: dis.id,
      refCode,
      title: `Kutoa Pesa (${dis.network || 'Mobile Money'})`,
      subtitle: String(dis.phone || ''),
      type: 'MOBILE_MONEY_WITHDRAWAL',
      direction: 'debit',
      amount: Math.max(0, Number(dis.amount || 0)),
      fee: Math.max(0, Number(dis.fee || 0)),
      commission: 0,
      channel: String(dis.network || 'Mobile Money'),
      status: String(dis.status || 'completed'),
      counterparty: String(dis.phone || ''),
      source: 'disbursements',
      createdAtIso: dis.createdAtIso || toIsoString(dis.createdAt) || null,
      sortMs: dis.sortMs || toEpochMs(dis.createdAtMs || dis.createdAt),
    });
  }

  unifiedLedger.sort((a, b) => (b.sortMs || 0) - (a.sortMs || 0));

  // 6. Compute honest, accurate financial totals from real reconciled state + unified ledger
  const walletBalance = Number(participant?.walletBalance || 0);
  const reservedBalance = Number(participant?.reservedBalance || 0);

  let totalDepositsTzs = 0;
  let totalWithdrawalsTzs = 0;
  let totalFeesTzs = 0;
  let totalP2PSentTzs = 0;
  let totalP2PReceivedTzs = 0;
  let totalMerchantSpentTzs = 0;

  for (const row of unifiedLedger) {
    const status = String(row.status || 'completed').toLowerCase();
    if (['failed', 'cancelled', 'reversed', 'rejected', 'expired'].includes(status)) continue;
    const t = String(row.type || '').toUpperCase();
    const isCompleted = ['completed', 'paid', 'success', 'credited', 'approved', ''].includes(status);
    if (!isCompleted) continue;

    if (row.direction === 'debit') {
      totalFeesTzs += Number(row.fee || 0);
    }
    if (t.includes('DEPOSIT') || t.includes('TOPUP') || t.includes('CASH_IN')) {
      totalDepositsTzs += Number(row.amount || 0);
    } else if (t.includes('WITHDRAW') || t.includes('CASH_OUT')) {
      totalWithdrawalsTzs += Number(row.amount || 0);
    } else if (t.includes('P2P_SEND') || t === 'MONEY_SENT' || (t === 'P2P' && row.direction === 'debit')) {
      totalP2PSentTzs += Number(row.amount || 0);
    } else if (t.includes('P2P_RECEIVE') || t === 'MONEY_RECEIVED' || (t === 'P2P' && row.direction === 'credit')) {
      totalP2PReceivedTzs += Number(row.amount || 0);
    } else if (t.includes('MERCHANT') || t.includes('POS') || t.includes('BILL')) {
      totalMerchantSpentTzs += Number(row.amount || 0);
    }
  }

  const totalOrdersValueTzs = orders.reduce((sum, o) => sum + Number(o.totalAmount || o.amount || 0), 0);

  // 7. Determine TRUE role capabilities so regular customers never see irrelevant Wakala/Merchant/Driver/Vendor panels
  const roleLower = String(participant?.role || 'customer').toLowerCase();
  const isVendor = vendors.length > 0 || roleLower === 'vendor';
  const isWakala = Boolean(
    wakalaProfile ||
      roleLower === 'wakala' ||
      roleLower === 'agent' ||
      participant?.wakalaStationId ||
      participant?.wakalaId ||
      Number(participant?.wakalaFloatBalance || 0) > 0 ||
      floatRequests.length > 0
  );
  const isMerchant = Boolean(
    roleLower === 'merchant' ||
      roleLower === 'merchant_pos' ||
      participant?.posTerminalId ||
      participant?.merchantStationId ||
      Number(participant?.merchantSalesTotal || 0) > 0 ||
      Number(participant?.merchantUnsettledBalance || 0) > 0 ||
      settlementRequests.length > 0
  );
  const isDriver = Boolean(
    roleLower === 'driver' ||
      roleLower === 'rider' ||
      participant?.licensePlate ||
      participant?.licenseNumber ||
      participant?.latraNumber ||
      Number(participant?.totalEarnings || 0) > 0
  );
  const capabilities: ParticipantCapabilities = {
    isVendor,
    isWakala,
    isMerchant,
    isDriver,
    isCustomerOnly: !isVendor && !isWakala && !isMerchant && !isDriver,
  };

  // Suppress irrelevant business requests for pure customers
  const effectiveFloatRequests = isWakala ? floatRequests : [];
  const effectiveSettlementRequests = isMerchant ? settlementRequests : [];

  return {
    ok: true,
    mode: targetOrderId ? 'order' : 'participant',
    generatedAt,
    linkedUids: uidSet,
    capabilities,
    participant,
    vendors,
    wakalaProfile,
    faceProfile,
    order: orderDoc,
    orderParties,
    walletSummary: {
      walletBalance,
      reservedBalance,
      availableBalance: Math.max(0, walletBalance - reservedBalance),
      activationDepositedTotalTzs: Number(participant?.activationDepositedTotalTzs || 0),
      walletActivated: Boolean(
        participant?.walletActivated ||
          Number(participant?.activationDepositedTotalTzs || 0) >= 10500 ||
          walletBalance >= 10500 ||
          reservedBalance > 0
      ),
      papoPoints: Number(participant?.points ?? participant?.papoPoints ?? 0),
      wakalaFloatBalance: isWakala
        ? Number(wakalaProfile?.wakalaFloatBalance ?? participant?.wakalaFloatBalance ?? 0)
        : 0,
      wakalaCommissionBalance: isWakala
        ? Number(wakalaProfile?.wakalaCommissionBalance ?? participant?.wakalaCommissionBalance ?? 0)
        : 0,
      merchantUnsettledBalance: isMerchant ? Number(participant?.merchantUnsettledBalance || 0) : 0,
      merchantSalesTotal: isMerchant ? Number(participant?.merchantSalesTotal || 0) : 0,
      driverBalance: isDriver ? Number(participant?.balance || 0) : 0,
      driverTotalEarnings: isDriver ? Number(participant?.totalEarnings || 0) : 0,
      totalDepositsTzs,
      totalWithdrawalsTzs,
      totalFeesTzs,
      totalP2PSentTzs,
      totalP2PReceivedTzs,
      totalMerchantSpentTzs,
      totalOrdersCount: orders.length,
      totalOrdersValueTzs,
      totalRidesCount: rides.length,
      totalParcelsCount: parcels.length,
    },
    walletTransactions: unifiedLedger.map((r) => ({
      ...r,
      description: r.subtitle ? `${r.title} — ${r.subtitle}` : r.title,
    })),
    unifiedLedger,
    deposits,
    disbursements,
    orders,
    rides,
    parcels,
    floatRequests: effectiveFloatRequests,
    settlementRequests: effectiveSettlementRequests,
    activityLogs,
  };
}
