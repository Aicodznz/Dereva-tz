const REDACTED_KEYS = new Set([
  'password',
  'pin',
  'pinHash',
  'pinSalt',
  'walletPinHash',
  'walletPinSalt',
  'faceDescriptor',
  'faceEmbedding',
  'palmDescriptor',
  'palmEmbedding',
  'biometricDescriptor',
  'secret',
  'apiKey',
  'privateKey',
  'accessToken',
  'refreshToken',
]);

function toIsoString(val: any): string | null {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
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
  const iso = toIsoString(val);
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? 0 : t;
}

export function sanitizeParticipantRecord(raw: Record<string, any> | null | undefined): Record<string, any> | null {
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (REDACTED_KEYS.has(k)) continue;
    if (k === 'createdAt' || k === 'updatedAt' || k === 'lastLoginAt' || k === 'lastActiveAt' || k === 'enrolledAt' || k === 'palmRegisteredAt' || k === 'walletActivatedAt' || k === 'walletPinLockedUntil' || k === 'walletPinUpdatedAt') {
      out[k] = toIsoString(v) ?? v ?? null;
    } else {
      out[k] = v;
    }
  }
  // Safe boolean indicators for credentials without ever returning hashes
  out.walletPinSet = Boolean(raw.walletPinSet || raw.walletPinHash || raw.pinHash);
  out.hasFaceEnrolled = Boolean(raw.hasFaceEnrolled || raw.faceEmbeddingId || (Array.isArray(raw.faceDescriptor) && raw.faceDescriptor.length > 0));
  out.hasPalmEnrolled = Boolean(raw.hasPalmEnrolled || raw.palmEmbeddingId || raw.palmPhotoUrl);
  return out;
}

async function safeQueryByField(
  dbAdmin: any,
  collectionName: string,
  field: string,
  value: string,
  limitCount = 60
): Promise<Array<{ id: string; data: Record<string, any> }>> {
  if (!value) return [];
  try {
    const snap = await dbAdmin
      .collection(collectionName)
      .where(field, '==', value)
      .limit(limitCount)
      .get();
    return (snap?.docs || []).map((d: any) => ({
      id: d.id,
      data: typeof d.data === 'function' ? d.data() || {} : d.data || {},
    }));
  } catch {
    return [];
  }
}

function mergeById(
  lists: Array<Array<{ id: string; data: Record<string, any> }>>,
  maxItems = 80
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
          createdAtIso: toIsoString(item.data.createdAt) || toIsoString(item.data.timestamp) || null,
          sortMs: toEpochMs(item.data.updatedAt || item.data.createdAt || item.data.timestamp),
        });
      }
    }
  }
  return Array.from(map.values())
    .sort((a, b) => (b.sortMs || 0) - (a.sortMs || 0))
    .slice(0, maxItems);
}

export interface ParticipantDossierRequest {
  uid?: string;
  vendorId?: string;
  orderId?: string;
  phone?: string;
}

export async function getAdminParticipantDossier(
  dbAdmin: any,
  opts: ParticipantDossierRequest
): Promise<{
  ok: boolean;
  error?: string;
  mode: 'participant' | 'order';
  generatedAt: string;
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
  walletSummary: {
    walletBalance: number;
    reservedBalance: number;
    availableBalance: number;
    activationDepositedTotalTzs: number;
    walletActivated: boolean;
    papoPoints: number;
    wakalaFloatBalance: number;
    wakalaCommissionBalance: number;
    merchantUnsettledBalance: number;
    merchantSalesTotal: number;
    driverBalance: number;
    driverTotalEarnings: number;
    totalDepositsTzs: number;
    totalWithdrawalsTzs: number;
    totalP2PSentTzs: number;
    totalP2PReceivedTzs: number;
    totalOrdersCount: number;
    totalOrdersValueTzs: number;
    totalRidesCount: number;
    totalParcelsCount: number;
  };
  walletTransactions: Array<Record<string, any>>;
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

  // 1. If inspecting an Order, load the Order + all involved parties
  if (targetOrderId) {
    const orderSnap = await dbAdmin.collection('orders').doc(targetOrderId).get().catch(() => null);
    if (!orderSnap || !orderSnap.exists) {
      return {
        ok: false,
        error: 'Oda haikupatikana kwenye mfumo.',
        mode: 'order',
        generatedAt,
        participant: null,
        vendors: [],
        wakalaProfile: null,
        faceProfile: null,
        order: null,
        walletSummary: {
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
          totalP2PSentTzs: 0,
          totalP2PReceivedTzs: 0,
          totalOrdersCount: 0,
          totalOrdersValueTzs: 0,
          totalRidesCount: 0,
          totalParcelsCount: 0,
        },
        walletTransactions: [],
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

    const rawOrder = orderSnap.data() || {};
    orderDoc = {
      id: orderSnap.id,
      ...(sanitizeParticipantRecord(rawOrder) || {}),
      createdAtIso: toIsoString(rawOrder.createdAt) || null,
    };

    const customerUid = String(rawOrder.customerId || rawOrder.userId || '').trim();
    const orderVendorId = String(rawOrder.vendorId || '').trim();
    const orderDriverId = String(rawOrder.driverId || '').trim();

    const [custSnap, vendSnap, drvSnap] = await Promise.all([
      customerUid ? dbAdmin.collection('users').doc(customerUid).get().catch(() => null) : null,
      orderVendorId ? dbAdmin.collection('vendors').doc(orderVendorId).get().catch(() => null) : null,
      orderDriverId ? dbAdmin.collection('users').doc(orderDriverId).get().catch(() => null) : null,
    ]);

    const vendData: Record<string, any> | null = vendSnap?.exists
      ? { id: vendSnap.id, ...(sanitizeParticipantRecord(vendSnap.data()) || {}) }
      : null;
    if (vendData) primaryVendorDoc = vendData;

    const ownerUid = String(vendData?.ownerUid || '').trim();
    const ownerSnap = ownerUid
      ? await dbAdmin.collection('users').doc(ownerUid).get().catch(() => null)
      : null;

    orderParties = {
      customer: custSnap?.exists ? { uid: custSnap.id, id: custSnap.id, ...(sanitizeParticipantRecord(custSnap.data()) || {}) } : null,
      vendor: vendData,
      vendorOwner: ownerSnap?.exists ? { uid: ownerSnap.id, id: ownerSnap.id, ...(sanitizeParticipantRecord(ownerSnap.data()) || {}) } : null,
      driver: drvSnap?.exists ? { uid: drvSnap.id, id: drvSnap.id, ...(sanitizeParticipantRecord(drvSnap.data()) || {}) } : null,
    };

    if (!targetUid) {
      targetUid = customerUid || ownerUid || orderDriverId;
    }
  }

  // 2. If inspecting a Vendor directly, resolve its ownerUid
  if (targetVendorId && !primaryVendorDoc) {
    const vSnap = await dbAdmin.collection('vendors').doc(targetVendorId).get().catch(() => null);
    if (vSnap?.exists) {
      primaryVendorDoc = {
        id: vSnap.id,
        ...(sanitizeParticipantRecord(vSnap.data()) || {}),
        createdAtIso: toIsoString(vSnap.data()?.createdAt) || null,
      };
      if (!targetUid && primaryVendorDoc.ownerUid) {
        targetUid = String(primaryVendorDoc.ownerUid).trim();
      }
    }
  }

  // 3. If searching by phone without uid, look up user by phone variants
  if (!targetUid && targetPhone) {
    const digits = targetPhone.replace(/\D/g, '');
    const norm = digits.length >= 9 ? `255${digits.slice(-9)}` : targetPhone;
    const [byPhone, byNorm] = await Promise.all([
      safeQueryByField(dbAdmin, 'users', 'phone', targetPhone, 5),
      norm && norm !== targetPhone ? safeQueryByField(dbAdmin, 'users', 'phone', norm, 5) : Promise.resolve([]),
    ]);
    const match = byPhone[0] || byNorm[0];
    if (match) targetUid = match.id;
  }

  // 4. Fetch primary user profile
  let participant: Record<string, any> | null = null;
  if (targetUid) {
    const userSnap = await dbAdmin.collection('users').doc(targetUid).get().catch(() => null);
    if (userSnap?.exists) {
      const raw = userSnap.data() || {};
      participant = {
        uid: userSnap.id,
        id: userSnap.id,
        ...(sanitizeParticipantRecord(raw) || {}),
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
      participant: null,
      vendors: [],
      wakalaProfile: null,
      faceProfile: null,
      order: null,
      walletSummary: {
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
        totalP2PSentTzs: 0,
        totalP2PReceivedTzs: 0,
        totalOrdersCount: 0,
        totalOrdersValueTzs: 0,
        totalRidesCount: 0,
        totalParcelsCount: 0,
      },
      walletTransactions: [],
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

  const uidForQueries = participant?.uid || targetUid || '';

  // 5. Fetch all related documents in parallel
  const [
    vendorsByOwner,
    wakalaDocSnap,
    wakalaByUid,
    faceDocSnap,
    faceByUid,
    txByUid,
    txByFrom,
    txByTo,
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
    uidForQueries ? safeQueryByField(dbAdmin, 'vendors', 'ownerUid', uidForQueries, 20) : Promise.resolve([]),
    uidForQueries ? dbAdmin.collection('wakalas').doc(uidForQueries).get().catch(() => null) : null,
    uidForQueries ? safeQueryByField(dbAdmin, 'wakalas', 'uid', uidForQueries, 5) : Promise.resolve([]),
    uidForQueries ? dbAdmin.collection('wakala_face_customers').doc(uidForQueries).get().catch(() => null) : null,
    uidForQueries ? safeQueryByField(dbAdmin, 'wakala_face_customers', 'uid', uidForQueries, 5) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'wallet_transactions', 'uid', uidForQueries, 60) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'wallet_transactions', 'fromUid', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'wallet_transactions', 'toUid', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'wallet_deposits', 'uid', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'disbursements', 'uid', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'orders', 'customerId', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'orders', 'userId', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'orders', 'driverId', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'rides', 'customerId', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'rides', 'driverId', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'parcels', 'customerId', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'parcels', 'driverId', uidForQueries, 40) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'float_requests', 'uid', uidForQueries, 30) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'float_requests', 'wakalaUid', uidForQueries, 30) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'settlement_requests', 'uid', uidForQueries, 30) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'settlement_requests', 'merchantUid', uidForQueries, 30) : Promise.resolve([]),
    uidForQueries ? safeQueryByField(dbAdmin, 'user_activity_logs', 'uid', uidForQueries, 50) : Promise.resolve([]),
  ]);

  const vendors = mergeById(
    [
      primaryVendorDoc ? [{ id: primaryVendorDoc.id, data: primaryVendorDoc }] : [],
      vendorsByOwner,
    ],
    20
  );

  // If participant owns stores, also gather orders for those stores
  const storeOrderLists = await Promise.all(
    vendors.slice(0, 5).map((v) => safeQueryByField(dbAdmin, 'orders', 'vendorId', v.id, 40))
  );

  const wakalaRaw = wakalaDocSnap?.exists
    ? { id: wakalaDocSnap.id, ...(wakalaDocSnap.data() || {}) }
    : wakalaByUid[0]
      ? { id: wakalaByUid[0].id, ...wakalaByUid[0].data }
      : null;
  const wakalaProfile = wakalaRaw ? sanitizeParticipantRecord(wakalaRaw) : null;

  const faceRaw = faceDocSnap?.exists
    ? { id: faceDocSnap.id, ...(faceDocSnap.data() || {}) }
    : faceByUid[0]
      ? { id: faceByUid[0].id, ...faceByUid[0].data }
      : null;
  const faceProfile = faceRaw ? sanitizeParticipantRecord(faceRaw) : null;

  const walletTransactions = mergeById([txByUid, txByFrom, txByTo], 80);
  const deposits = mergeById([depositsByUid], 50);
  const disbursements = mergeById([disbByUid], 50);
  const orders = mergeById([ordersByCustomer, ordersByUser, ordersByDriver, ...storeOrderLists], 60);
  const rides = mergeById([ridesByCustomer, ridesByDriver], 50);
  const parcels = mergeById([parcelsByCustomer, parcelsByDriver], 50);
  const floatRequests = mergeById([floatByUid, floatByWakala], 40);
  const settlementRequests = mergeById([settleByUid, settleByMerchant], 40);
  const activityLogs = mergeById([logsByUid], 60);

  // 6. Compute financial totals cleanly
  const walletBalance = Number(participant?.walletBalance || 0);
  const reservedBalance = Number(participant?.reservedBalance || 0);
  const totalDepositsTzs = deposits
    .filter((d) => ['completed', 'paid', 'success', 'credited'].includes(String(d.status || '').toLowerCase()))
    .reduce((sum, d) => sum + Number(d.amount || 0), 0);
  const totalWithdrawalsTzs = disbursements
    .filter((d) => ['completed', 'paid', 'success', 'approved'].includes(String(d.status || '').toLowerCase()))
    .reduce((sum, d) => sum + Number(d.amount || 0), 0);

  let totalP2PSentTzs = 0;
  let totalP2PReceivedTzs = 0;
  for (const tx of walletTransactions) {
    const type = String(tx.type || '').toLowerCase();
    const status = String(tx.status || 'completed').toLowerCase();
    if (status === 'failed' || status === 'cancelled' || status === 'reversed') continue;
    if (type.includes('p2p_send') || (type === 'p2p' && tx.direction === 'debit')) {
      totalP2PSentTzs += Number(tx.amount || 0);
    } else if (type.includes('p2p_receive') || (type === 'p2p' && tx.direction === 'credit')) {
      totalP2PReceivedTzs += Number(tx.amount || 0);
    }
  }

  const totalOrdersValueTzs = orders.reduce((sum, o) => sum + Number(o.totalAmount || o.amount || 0), 0);

  return {
    ok: true,
    mode: targetOrderId ? 'order' : 'participant',
    generatedAt,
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
      walletActivated: Boolean(participant?.walletActivated || Number(participant?.activationDepositedTotalTzs || 0) >= 10500),
      papoPoints: Number(participant?.papoPoints || 0),
      wakalaFloatBalance: Number(wakalaProfile?.wakalaFloatBalance ?? participant?.wakalaFloatBalance ?? 0),
      wakalaCommissionBalance: Number(wakalaProfile?.wakalaCommissionBalance ?? participant?.wakalaCommissionBalance ?? 0),
      merchantUnsettledBalance: Number(participant?.merchantUnsettledBalance || 0),
      merchantSalesTotal: Number(participant?.merchantSalesTotal || 0),
      driverBalance: Number(participant?.balance || 0),
      driverTotalEarnings: Number(participant?.totalEarnings || 0),
      totalDepositsTzs,
      totalWithdrawalsTzs,
      totalP2PSentTzs,
      totalP2PReceivedTzs,
      totalOrdersCount: orders.length,
      totalOrdersValueTzs,
      totalRidesCount: rides.length,
      totalParcelsCount: parcels.length,
    },
    walletTransactions,
    deposits,
    disbursements,
    orders,
    rides,
    parcels,
    floatRequests,
    settlementRequests,
    activityLogs,
  };
}
