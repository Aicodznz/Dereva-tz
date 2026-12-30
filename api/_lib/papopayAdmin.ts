import crypto from 'node:crypto';
import {
  cleanUndefined,
  deleteInMemoryFirestoreDoc,
  firestoreRestGetDoc,
  firestoreRestListCollection,
  firestoreRestRunQuery,
  firestoreRestSetDoc,
  isFirebaseAdminSdkReady,
  syncInMemoryFirestoreDoc,
} from './getFirestoreDb.js';
import { getPapoPayTreasurySettings } from './payoutProviders.js';
import { getClickPesaConfig } from './clickpesa.js';
import { getSnippeConfig } from './snippe.js';
import { deriveCanonicalWalletId } from './walletEngine.js';
import { findOrEnsureWalletUser } from './papoWalletSettlement.js';
import { normalizeUsername } from './userAuth.js';
import {
  adminPatchOrDeleteFirestoreUserRest,
  clearWakalaFaceMirrorEntry,
  deleteWakalaFaceMirrorUser,
  listWakalaFaceCustomers,
  normalizeTzPhoneServer,
  setWakalaFaceMirrorBlocked,
  updateWakalaFaceMirrorLimit,
} from './wakalaFaceSync.js';
import { createEnhancedPaymentLink, markEnhancedPaymentLinkPaid } from './whatsappFlows.js';
import { emitInAppNotification } from './portalFinance.js';
import { clearPinFromVault, lookupPinInVault } from './pinVault.js';

function toEpochMs(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val?.toMillis === 'function') {
    try {
      return Number(val.toMillis()) || 0;
    } catch {
      return 0;
    }
  }
  if (typeof val?._seconds === 'number') {
    return val._seconds * 1000;
  }
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}

function makeAdminRef(prefix: string): string {
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  const tail = String(Date.now()).slice(-6);
  return `${prefix}-${tail}-${rand}`;
}

async function writeAuditLog(
  dbAdmin: any,
  entry: {
    action: string;
    actorUid: string;
    actorEmail?: string;
    targetUid?: string;
    refCode?: string;
    amount?: number;
    details?: Record<string, any>;
  }
): Promise<void> {
  if (!dbAdmin) return;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const docId = `AUD-PP-${nowMs}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  await dbAdmin
    .collection('admin_audit_logs')
    .doc(docId)
    .set(
      cleanUndefined({
        id: docId,
        action: entry.action,
        actorUid: entry.actorUid,
        actorEmail: entry.actorEmail || null,
        targetUid: entry.targetUid || null,
        refCode: entry.refCode || null,
        amount: typeof entry.amount === 'number' ? entry.amount : undefined,
        details: entry.details || {},
        createdAt: nowIso,
        createdAtMs: nowMs,
      })
    )
    .catch(() => {});
}

export async function getPapoPayAdminOverview(
  dbAdmin: any,
  opts?: { callerUid?: string; callerIdToken?: string }
) {
  if (!dbAdmin) {
    throw new Error('Database unavailable');
  }

  if (!isFirebaseAdminSdkReady() && opts?.callerIdToken) {
    try {
      const [
        restUsersPage,
        restWakalaCol,
        restWakalas,
        restAgents,
        restMerchantsPos,
        restMerchants,
        restVendors,
        restFloatReqs,
        restSettlementReqs,
        restPlatformRev,
      ] = await Promise.all([
        firestoreRestListCollection('users', opts.callerIdToken, 180),
        firestoreRestListCollection('wakalas', opts.callerIdToken, 120),
        firestoreRestRunQuery('users', 'role', 'EQUAL', 'wakala', opts.callerIdToken, 120),
        firestoreRestRunQuery('users', 'role', 'EQUAL', 'agent', opts.callerIdToken, 60),
        firestoreRestRunQuery('users', 'role', 'EQUAL', 'merchant_pos', opts.callerIdToken, 120),
        firestoreRestRunQuery('users', 'role', 'EQUAL', 'merchant', opts.callerIdToken, 60),
        firestoreRestRunQuery('users', 'role', 'EQUAL', 'vendor', opts.callerIdToken, 60),
        firestoreRestListCollection('float_requests', opts.callerIdToken, 100),
        firestoreRestListCollection('settlement_requests', opts.callerIdToken, 100),
        firestoreRestListCollection('platform_revenue', opts.callerIdToken, 200),
      ]);

      const wakalaDocByUid = new Map<string, Record<string, any>>();
      for (const wd of restWakalaCol) {
        wakalaDocByUid.set(wd.id, wd.data);
        syncInMemoryFirestoreDoc('wakalas', wd.id, wd.data, true);
      }

      const combinedUserMap = new Map<string, Record<string, any>>();
      for (const ru of [...restUsersPage, ...restWakalas, ...restAgents, ...restMerchantsPos, ...restMerchants, ...restVendors]) {
        const prev = combinedUserMap.get(ru.id) || {};
        combinedUserMap.set(ru.id, { ...prev, ...ru.data });
      }
      for (const [wUid, wDoc] of wakalaDocByUid.entries()) {
        if (!combinedUserMap.has(wUid)) {
          combinedUserMap.set(wUid, { uid: wUid, role: 'wakala', ...wDoc });
        } else {
          const cur = combinedUserMap.get(wUid)!;
          combinedUserMap.set(wUid, {
            ...wDoc,
            ...cur,
            role: cur.role && cur.role !== 'customer' ? cur.role : 'wakala',
          });
        }
      }

      for (const [ruId, ruData] of combinedUserMap.entries()) {
        const memSnap = await dbAdmin.collection('users').doc(ruId).get().catch(() => null);
        const memData = memSnap?.exists ? memSnap.data() || {} : null;
        if (!memData) {
          syncInMemoryFirestoreDoc('users', ruId, ruData, true);
        } else {
          // Merge REST metadata without clobbering newer server-authoritative financial balances
          // or wiping non-empty profile fields with empty/null memory placeholders
          const merged: Record<string, any> = {
            ...ruData,
            ...memData,
            role:
              memData.role && memData.role !== 'customer'
                ? memData.role
                : ruData.role || memData.role || 'customer',
          };
          for (const keepKey of [
            'email',
            'fullName',
            'displayName',
            'phone',
            'phoneNumber',
            'normalizedPhone',
            'nidaNumber',
            'gender',
            'facePhotoUrl',
            'palmPhotoUrl',
            'photoURL',
          ]) {
            const memVal = memData[keepKey];
            const ruVal = ruData[keepKey];
            if ((memVal === undefined || memVal === null || memVal === '') && ruVal !== undefined && ruVal !== null && ruVal !== '') {
              merged[keepKey] = ruVal;
            }
          }
          if (typeof ruData.wakalaFloatBalance === 'number' && typeof memData.wakalaFloatBalance !== 'number') {
            merged.wakalaFloatBalance = ruData.wakalaFloatBalance;
          }
          if (typeof ruData.walletBalance === 'number' && typeof memData.walletBalance !== 'number') {
            merged.walletBalance = ruData.walletBalance;
          }
          if (typeof ruData.merchantUnsettledBalance === 'number' && typeof memData.merchantUnsettledBalance !== 'number') {
            merged.merchantUnsettledBalance = ruData.merchantUnsettledBalance;
          }
          syncInMemoryFirestoreDoc('users', ruId, merged, true);
        }
      }

      for (const fr of restFloatReqs) {
        const memSnap = await dbAdmin.collection('float_requests').doc(fr.id).get().catch(() => null);
        if (!memSnap?.exists) {
          syncInMemoryFirestoreDoc('float_requests', fr.id, fr.data, true);
        }
      }
      for (const sr of restSettlementReqs) {
        const memSnap = await dbAdmin.collection('settlement_requests').doc(sr.id).get().catch(() => null);
        if (!memSnap?.exists) {
          syncInMemoryFirestoreDoc('settlement_requests', sr.id, sr.data, true);
        }
      }
      for (const pr of restPlatformRev) {
        const memSnap = await dbAdmin.collection('platform_revenue').doc(pr.id).get().catch(() => null);
        if (!memSnap?.exists) {
          syncInMemoryFirestoreDoc('platform_revenue', pr.id, pr.data, true);
        }
      }
    } catch {}
  }

  const [
    settings,
    usersSnap,
    wakalasColSnap,
    disbSnap,
    linksSnap,
    txSnap,
    paymentsSnap,
    ordersSnap,
    auditSnap,
    faceCustomersList,
    floatReqSnap,
    settlementReqSnap,
    platformRevSnap,
  ] = await Promise.all([
    getPapoPayTreasurySettings(dbAdmin),
    dbAdmin.collection('users').limit(350).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('wakalas').limit(150).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('disbursements').limit(150).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('payment_links').limit(120).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('wallet_transactions').limit(200).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('payments').limit(250).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('orders').limit(120).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('admin_audit_logs').limit(100).get().catch(() => ({ docs: [] })),
    listWakalaFaceCustomers(dbAdmin, opts).catch(() => []),
    dbAdmin.collection('float_requests').limit(100).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('settlement_requests').limit(100).get().catch(() => ({ docs: [] })),
    dbAdmin.collection('platform_revenue').limit(250).get().catch(() => ({ docs: [] })),
  ]);

  const wallets: any[] = [];
  const wakalas: any[] = [];
  const merchants: any[] = [];
  const faceMap = new Map<string, any>();

  for (const fc of faceCustomersList || []) {
    const key = fc.uid || fc.id;
    faceMap.set(key, {
      uid: fc.uid || fc.id,
      walletId: `PP${String(fc.normalizedPhone || key).slice(-7)}`,
      displayName: fc.name,
      phone: fc.phone || fc.normalizedPhone || '',
      walletBalance: 0,
      faceEmbeddingId: fc.faceEmbeddingId || 'NOT_ENROLLED',
      hasFaceEnrolled: Boolean(fc.isRegistered || fc.hasFaceEnrolled),
      hasPalmEnrolled: Boolean(fc.hasPalmEnrolled),
      palmEmbeddingId: fc.palmEmbeddingId || null,
      palmTemplateCount: Number(fc.palmTemplateCount || 0),
      palmHandedness: fc.palmHandedness || null,
      hasDescriptor: Boolean(fc.hasFaceEnrolled || Number(fc.faceTemplateCount || 0) > 0),
      templateCount: Number(fc.faceTemplateCount || 0),
      dailyLimit: Number(fc.dailyLimit || settings.facePayDefaultDailyLimit || 500000),
      photoUrl: fc.photoUrl || null,
      enrolledAt: fc.enrolledAt || null,
      biometricBlocked: Boolean(fc.biometricBlocked),
      biometricBlockedAt: fc.biometricBlockedAt || null,
      biometricBlockedReason: fc.biometricBlockedReason || null,
      enrolledByWakalaUid: fc.enrolledByWakalaUid || null,
      enrolledByWakalaName: fc.enrolledByWakalaName || null,
      enrolledAtStationId: fc.enrolledAtStationId || null,
      hasPinSet: Boolean(fc.hasPinSet),
      nidaNumber: fc.nidaNumber || null,
    });
  }

  let totalAvailableFloat = 0;
  let totalReservedFloat = 0;
  let totalPoints = 0;
  let frozenWallets = 0;
  let totalWakalaFloat = 0;
  let activeWakalas = 0;

  for (const docSnap of usersSnap.docs || []) {
    const u = docSnap.data() || {};
    const uid = docSnap.id;
    const walletBalance = Number(u.walletBalance || 0);
    const reservedBalance = Number(u.reservedBalance || 0);
    const points = Number(u.points || 0);
    const walletFrozen = Boolean(u.walletFrozen || u.isCardFrozen || u.status === 'blocked');
    const walletId = deriveCanonicalWalletId(u, uid);
    const displayName = String(
      u.displayName || u.fullName || u.name || u.businessName || (u.username ? `@${u.username}` : `Mteja ${walletId}`)
    ).trim();
    const phone = String(u.phoneNumber || u.phone || u.normalizedPhone || '').trim();
    const faceEntry = faceMap.get(uid);
    const vaultPin = lookupPinInVault({ uid, phone: phone || undefined });
    const hasPinSet = Boolean(u.walletPinHash || u.walletPin || u.pin || vaultPin || faceEntry?.hasPinSet);
    const hasFaceEnrolled =
      u.biometricDeleted !== true &&
      Boolean(
        u.hasFaceEnrolled ||
          u.encryptedFaceBundle ||
          u.faceRegisteredAt ||
          (u.faceEmbeddingId && u.faceEmbeddingId !== 'NOT_ENROLLED') ||
          faceEntry?.hasFaceEnrolled
      );
    const hasPalmEnrolled =
      u.biometricDeleted !== true &&
      Boolean(
        u.hasPalmEnrolled ||
          u.encryptedPalmBundle ||
          u.palmRegisteredAt ||
          (u.palmEmbeddingId && u.palmEmbeddingId !== 'NOT_ENROLLED') ||
          faceEntry?.hasPalmEnrolled
      );
    const hasDescriptor = Boolean(
      (Array.isArray(u.faceDescriptor) && u.faceDescriptor.length === 128) ||
        u.encryptedFaceBundle ||
        faceEntry?.hasDescriptor
    );

    totalAvailableFloat += walletBalance;
    totalReservedFloat += reservedBalance;
    totalPoints += points;
    if (walletFrozen) frozenWallets += 1;

    const walletRow = {
      uid,
      walletId,
      displayName,
      username: u.username ? `@${String(u.username).replace(/^@+/, '')}` : null,
      phone,
      email: u.email || null,
      nidaNumber: u.nidaNumber || faceEntry?.nidaNumber || null,
      role: String(u.role || 'customer'),
      status: String(u.status || 'active'),
      approvalStatus: String(u.approvalStatus || (u.kycVerified ? 'approved' : 'pending')),
      kycVerified: Boolean(u.kycVerified || u.approvalStatus === 'approved'),
      walletBalance,
      reservedBalance,
      points,
      walletFrozen,
      hasPinSet,
      hasFaceEnrolled,
      faceEmbeddingId: hasFaceEnrolled ? String(u.faceEmbeddingId || faceEntry?.faceEmbeddingId || `EMB-${uid.slice(0, 6)}`) : null,
      hasPalmEnrolled,
      palmEmbeddingId: hasPalmEnrolled ? String(u.palmEmbeddingId || faceEntry?.palmEmbeddingId || `PALM-${uid.slice(0, 6)}`) : null,
      hasDescriptor,
      faceDailyLimit: Number(u.faceDailyLimit || faceEntry?.dailyLimit || settings.facePayDefaultDailyLimit || 500000),
      photoUrl: u.facePhotoUrl || u.palmPhotoUrl || u.photoURL || u.avatarUrl || faceEntry?.photoUrl || null,
      wakalaFloatBalance: typeof u.wakalaFloatBalance === 'number' ? u.wakalaFloatBalance : null,
      createdAt: u.createdAt ? new Date(toEpochMs(u.createdAt) || Date.now()).toISOString() : null,
      createdAtMs: toEpochMs(u.createdAt || u.updatedAt),
    };

    wallets.push(walletRow);

    const roleLower = String(u.role || '').toLowerCase();
    const emailLower = String(u.email || '').toLowerCase();
    const isWakalaAccount =
      roleLower === 'wakala' ||
      roleLower === 'agent' ||
      typeof u.wakalaFloatBalance === 'number' ||
      Boolean(u.wakalaId || u.wakalaStationId || u.wakalaCode) ||
      emailLower.endsWith('@wakala.papo.tz');

    if (isWakalaAccount) {
      const floatBal = Number(u.wakalaFloatBalance || 0);
      totalWakalaFloat += floatBal;
      if (u.status !== 'blocked' && u.approvalStatus !== 'suspended') {
        activeWakalas += 1;
      }
      wakalas.push({
        uid,
        walletId,
        displayName,
        businessName: String(u.businessName || u.wakalaBusinessName || displayName),
        stationId: String(u.wakalaStationId || u.wakalaId || u.wakalaCode || `TZ-WKL-${uid.slice(-5).toUpperCase()}`),
        location:
          typeof u.location === 'string' && u.location.trim()
            ? u.location.trim()
            : typeof u.address === 'string' && u.address.trim()
            ? u.address.trim()
            : typeof u.region === 'string' && u.region.trim()
            ? u.region.trim()
            : u.location && typeof u.location === 'object' && Number.isFinite(Number(u.location.lat)) && Number.isFinite(Number(u.location.lng))
            ? `${Number(u.location.lat).toFixed(4)}, ${Number(u.location.lng).toFixed(4)}`
            : 'Tanzania',
        phone,
        email: u.email || null,
        status: String(u.status || 'active'),
        approvalStatus: String(u.approvalStatus || 'pending'),
        wakalaFloatBalance: floatBal,
        commissionBalance: Number(u.wakalaCommissionBalance ?? u.commissionEarned ?? 0),
        walletBalance,
        commissionRate: Number(u.commissionRate ?? 1.2),
        nidaNumber: u.nidaNumber || null,
        tinNumber: u.tinNumber || null,
        hasPinSet,
        biometricTerminalBlocked: Boolean(u.biometricTerminalBlocked),
        createdAtMs: walletRow.createdAtMs,
      });
    }

    const isMerchantAccount =
      ['merchant', 'merchant_pos', 'vendor'].includes(roleLower) ||
      typeof u.merchantSalesTotal === 'number' ||
      typeof u.merchantUnsettledBalance === 'number' ||
      Boolean(u.posTerminalId || u.merchantStationId || u.merchantStoreName) ||
      emailLower.endsWith('@merchant.papo.tz');

    if (isMerchantAccount) {
      merchants.push({
        uid,
        walletId,
        displayName,
        businessName: String(u.businessName || u.merchantStoreName || u.merchantName || displayName),
        stationId: String(u.merchantStationId || u.posTerminalId || u.wakalaCode || `TZ-POS-${uid.slice(-5).toUpperCase()}`),
        location:
          typeof u.location === 'string' && u.location.trim()
            ? u.location.trim()
            : typeof u.address === 'string' && u.address.trim()
            ? u.address.trim()
            : 'Tanzania',
        phone,
        email: u.email || null,
        role: roleLower || 'merchant_pos',
        merchantCategory: u.merchantCategory || 'duka',
        settlementAccount: u.settlementAccount || '',
        status: String(u.status || 'active'),
        approvalStatus: String(u.approvalStatus || 'pending'),
        walletBalance,
        unsettledSalesBalance: Number(u.merchantUnsettledBalance ?? walletBalance),
        totalSalesVolume: Number(u.merchantSalesTotal || 0),
        feeRate: Number(
          u.merchantFeeRate !== undefined && u.merchantFeeRate !== null && Number(u.merchantFeeRate) > 0
            ? u.merchantFeeRate
            : settings.defaultMerchantFeePercent ?? 1.0
        ),
        hasPinSet,
        biometricTerminalBlocked: Boolean(u.biometricTerminalBlocked),
        createdAtMs: walletRow.createdAtMs,
      });
    }

    if (
      (hasFaceEnrolled ||
        u.faceEmbeddingId ||
        u.encryptedFaceBundle ||
        u.faceRegisteredAt ||
        hasPalmEnrolled ||
        u.palmEmbeddingId ||
        u.encryptedPalmBundle ||
        u.palmRegisteredAt) &&
      u.biometricDeleted !== true
    ) {
      const existingEntry = faceMap.get(uid);
      faceMap.set(uid, {
        uid,
        walletId,
        displayName,
        phone,
        walletBalance,
        faceEmbeddingId: String(u.faceEmbeddingId || existingEntry?.faceEmbeddingId || `EMB-FS-${uid.slice(0, 6)}`),
        hasFaceEnrolled: Boolean(hasFaceEnrolled || existingEntry?.hasFaceEnrolled),
        hasPalmEnrolled: Boolean(hasPalmEnrolled || existingEntry?.hasPalmEnrolled),
        palmEmbeddingId: u.palmEmbeddingId || existingEntry?.palmEmbeddingId || null,
        palmTemplateCount: Array.isArray(u.palmTemplates) ? u.palmTemplates.length : (existingEntry?.palmTemplateCount || 0),
        palmHandedness: u.palmHandedness || existingEntry?.palmHandedness || null,
        hasDescriptor: Boolean(hasDescriptor || existingEntry?.hasDescriptor || u.encryptedFaceBundle),
        templateCount: Array.isArray(u.faceTemplates) ? u.faceTemplates.length : (existingEntry?.templateCount || 0),
        dailyLimit: Number(u.faceDailyLimit || existingEntry?.dailyLimit || settings.facePayDefaultDailyLimit || 500000),
        photoUrl: u.facePhotoUrl || u.palmPhotoUrl || u.photoURL || existingEntry?.photoUrl || null,
        enrolledAt: u.faceRegisteredAt || u.palmRegisteredAt || existingEntry?.enrolledAt || walletRow.createdAt || null,
        biometricBlocked: Boolean(u.biometricBlocked ?? existingEntry?.biometricBlocked),
        biometricBlockedAt: u.biometricBlockedAt || existingEntry?.biometricBlockedAt || null,
        biometricBlockedReason: u.biometricBlockedReason || existingEntry?.biometricBlockedReason || null,
        enrolledByWakalaUid: u.enrolledByWakalaUid || existingEntry?.enrolledByWakalaUid || null,
        enrolledByWakalaName: u.enrolledByWakalaName || existingEntry?.enrolledByWakalaName || null,
        enrolledAtStationId: u.enrolledAtStationId || existingEntry?.enrolledAtStationId || null,
        hasPinSet: Boolean(hasPinSet || existingEntry?.hasPinSet),
        nidaNumber: u.nidaNumber || existingEntry?.nidaNumber || null,
      });
    }
  }

  // Also ensure any records from /wakalas collection not yet in users/wakalas array are represented
  const wakalaUidSet = new Set(wakalas.map((w) => w.uid));
  for (const wSnap of wakalasColSnap?.docs || []) {
    const w = wSnap.data() || {};
    const uid = String(w.uid || w.ownerUid || wSnap.id || '').trim();
    if (!uid || wakalaUidSet.has(uid)) continue;
    wakalaUidSet.add(uid);
    const floatBal = Number(w.wakalaFloatBalance || 0);
    totalWakalaFloat += floatBal;
    if (w.status !== 'blocked' && w.approvalStatus !== 'suspended') {
      activeWakalas += 1;
    }
    wakalas.push({
      uid,
      walletId: deriveCanonicalWalletId(w, uid),
      displayName: String(w.agentName || w.fullName || w.businessName || `Wakala ${uid.slice(-5)}`),
      businessName: String(w.businessName || w.agentName || 'Wakala wa PapoPay'),
      stationId: String(w.wakalaStationId || w.wakalaId || `TZ-WKL-${uid.slice(-5).toUpperCase()}`),
      location: typeof w.location === 'string' && w.location.trim() ? w.location.trim() : 'Tanzania',
      phone: String(w.phone || w.phoneNumber || ''),
      email: w.email || null,
      status: String(w.status || 'active'),
      approvalStatus: String(w.approvalStatus || 'pending'),
      wakalaFloatBalance: floatBal,
      commissionBalance: Number(w.wakalaCommissionBalance || 0),
      walletBalance: 0,
      commissionRate: Number(w.commissionRate ?? 1.2),
      nidaNumber: w.nidaNumber || null,
      tinNumber: w.tinNumber || null,
      hasPinSet: false,
      biometricTerminalBlocked: Boolean(w.biometricTerminalBlocked),
      createdAtMs: toEpochMs(w.createdAt || w.updatedAt),
    });
  }

  wallets.sort((a, b) => {
    const scoreA = a.walletBalance + a.reservedBalance;
    const scoreB = b.walletBalance + b.reservedBalance;
    if (scoreA !== scoreB) return scoreB - scoreA;
    return Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0);
  });

  wakalas.sort((a, b) => Number(b.wakalaFloatBalance || 0) - Number(a.wakalaFloatBalance || 0));

  const faceProfiles = Array.from(faceMap.values())
    .filter((f) => f.hasFaceEnrolled || f.hasPalmEnrolled)
    .sort((a, b) => toEpochMs(b.enrolledAt) - toEpochMs(a.enrolledAt));

  const disbursements = (disbSnap.docs || [])
    .map((d: any) => ({ id: d.id, ...(d.data() || {}), createdAtMs: toEpochMs(d.data()?.createdAtMs || d.data()?.createdAt) }))
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const nowMs = Date.now();
  const paymentLinks = (linksSnap.docs || [])
    .map((d: any) => {
      const data = d.data() || {};
      const status =
        data.status === 'pending' && data.expiresAtMs && nowMs > Number(data.expiresAtMs)
          ? 'expired'
          : String(data.status || 'pending');
      return {
        id: d.id,
        ...data,
        status,
        createdAtMs: toEpochMs(data.createdAtMs || data.createdAt),
      };
    })
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const transactions = (txSnap.docs || [])
    .map((d: any) => {
      const data = d.data() || {};
      return {
        id: d.id,
        ...data,
        createdAtMs: toEpochMs(data.createdAtMs || data.createdAt),
      };
    })
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const payments = (paymentsSnap.docs || [])
    .map((d: any) => {
      const data = d.data() || {};
      return {
        id: d.id,
        ...data,
        createdAtMs: toEpochMs(data.createdAtMs || data.createdAt),
      };
    })
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const papopayOrders = (ordersSnap.docs || [])
    .map((d: any) => {
      const data = d.data() || {};
      return {
        id: d.id,
        ...data,
        createdAtMs: toEpochMs(data.createdAtMs || data.createdAt),
      };
    })
    .filter(
      (o: any) =>
        o.paymentMethod === 'lipanamba' ||
        o.paymentMethod === 'papopay' ||
        o.channel === 'papopay' ||
        o.orderType === 'wallet_topup' ||
        Boolean(o.lipaNambaRef)
    )
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const auditLogs = (auditSnap.docs || [])
    .map((d: any) => {
      const data = d.data() || {};
      return {
        id: d.id,
        ...data,
        createdAtMs: toEpochMs(data.createdAtMs || data.createdAt),
      };
    })
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const pendingDisbursements = disbursements.filter(
    (d: any) =>
      !d.blockedByAdmin &&
      (d.status === 'pending' ||
        d.status === 'pending_admin_settlement' ||
        d.status === 'pending_provider_webhook' ||
        d.status === 'processing')
  );
  const stuckDisbursementsCount = disbursements.filter(
    (d: any) =>
      !d.blockedByAdmin &&
      (d.stuckOnProvider === true ||
        d.status === 'failed' ||
        (d.status === 'processing' && nowMs - Number(d.createdAtMs || 0) > 120_000))
  ).length;
  const pendingWithdrawalAmount = pendingDisbursements.reduce(
    (sum: number, d: any) => sum + Number(d.amount || 0),
    0
  );
  const collectedFees = transactions
    .filter((t: any) => t.type === 'TRANSACTION_FEE' || (t.type === 'MOBILE_MONEY_WITHDRAWAL' && t.status === 'completed'))
    .reduce((sum: number, t: any) => sum + Number(t.type === 'TRANSACTION_FEE' ? t.amount || 0 : t.fee || 0), 0);

  const activePaymentLinks = paymentLinks.filter((l: any) => l.status === 'pending');
  const paidPaymentLinks = paymentLinks.filter((l: any) => l.status === 'paid');
  const paidPaymentLinksVolume = paidPaymentLinks.reduce((sum: number, l: any) => sum + Number(l.amount || 0), 0);
  const pendingLipaNambaOrders = papopayOrders.filter(
    (o: any) => o.paymentStatus === 'pending' || o.status === 'awaiting_payment' || o.customerReportedPaid
  );

  const dayCutoffMs = nowMs - 24 * 60 * 60 * 1000;
  const weekCutoffMs = nowMs - 7 * 24 * 60 * 60 * 1000;
  const computeTerminalStats = (uid: string, stationId: string) => {
    let todayCount = 0;
    let todayVolume = 0;
    let weekCount = 0;
    let weekVolume = 0;
    for (const p of payments) {
      const matches = (p.wakalaUid && p.wakalaUid === uid) || (p.wakalaId && p.wakalaId === stationId);
      if (!matches) continue;
      const ms = Number(p.createdAtMs || 0);
      const amt = Number(p.amount || 0);
      if (ms >= dayCutoffMs) {
        todayCount += 1;
        todayVolume += amt;
      }
      if (ms >= weekCutoffMs) {
        weekCount += 1;
        weekVolume += amt;
      }
    }
    return { todayCount, todayVolume, weekCount, weekVolume };
  };

  for (const w of wakalas) {
    Object.assign(w, computeTerminalStats(w.uid, w.stationId));
  }
  for (const m of merchants) {
    Object.assign(m, computeTerminalStats(m.uid, m.stationId));
  }
  merchants.sort((a, b) => Number(b.totalSalesVolume || b.weekVolume || 0) - Number(a.totalSalesVolume || a.weekVolume || 0));

  const floatRequests = (floatReqSnap?.docs || [])
    .map((d: any) => ({ id: d.id, ...(d.data() || {}), createdAtMs: toEpochMs(d.data()?.createdAtMs || d.data()?.createdAt) }))
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const settlementRequests = (settlementReqSnap?.docs || [])
    .map((d: any) => ({ id: d.id, ...(d.data() || {}), createdAtMs: toEpochMs(d.data()?.createdAtMs || d.data()?.createdAt) }))
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const platformRevenueDocs = (platformRevSnap?.docs || [])
    .map((d: any) => ({ id: d.id, ...(d.data() || {}), createdAtMs: toEpochMs(d.data()?.createdAtMs || d.data()?.createdAt) }))
    .sort((a: any, b: any) => b.createdAtMs - a.createdAtMs);

  const profitBySource: Record<string, number> = {
    mobile_withdrawal: 0,
    wakala_withdraw: 0,
    wakala_deposit: 0,
    merchant_pos: 0,
    p2p_transfer: 0,
    deposit_fee: 0,
  };
  let totalPlatformProfit = 0;
  for (const rev of platformRevenueDocs) {
    const amt = Math.max(0, Number(rev.amount || 0));
    totalPlatformProfit += amt;
    const src = String(rev.source || 'other');
    profitBySource[src] = (profitBySource[src] || 0) + amt;
  }

  return {
    summary: {
      totalWallets: wallets.length,
      frozenWallets,
      totalAvailableFloat,
      totalReservedFloat,
      totalPoints,
      totalWakalas: wakalas.length,
      activeWakalas,
      totalWakalaFloat,
      totalMerchants: merchants.length,
      activeMerchants: merchants.filter((m) => m.status !== 'blocked' && m.approvalStatus !== 'suspended').length,
      pendingFloatRequestsCount: floatRequests.filter((f: any) => f.status === 'pending').length,
      pendingSettlementsCount: settlementRequests.filter((s: any) => s.status === 'pending').length,
      faceEnrolledCount: faceProfiles.length,
      faceDescriptorReadyCount: faceProfiles.filter((f) => f.hasDescriptor).length,
      pendingDisbursementsCount: pendingDisbursements.length,
      stuckDisbursementsCount,
      pendingWithdrawalAmount,
      collectedFees,
      totalPlatformProfit,
      profitBySource,
      clickpesaConfigured: getClickPesaConfig().configured,
      snippeConfigured: getSnippeConfig().configured,
      activePaymentLinksCount: activePaymentLinks.length,
      paidPaymentLinksCount: paidPaymentLinks.length,
      paidPaymentLinksVolume,
      pendingLipaNambaOrdersCount: pendingLipaNambaOrders.length,
    },
    settings,
    wallets,
    wakalas,
    merchants,
    floatRequests,
    settlementRequests,
    platformRevenue: platformRevenueDocs,
    faceProfiles,
    disbursements,
    paymentLinks,
    transactions,
    payments,
    papopayOrders,
    auditLogs,
  };
}

export type AdminWalletAction =
  | 'credit'
  | 'debit'
  | 'adjust_points'
  | 'release_reserved'
  | 'freeze_wallet'
  | 'unfreeze_wallet'
  | 'reset_pin'
  | 'approve_kyc'
  | 'revoke_kyc'
  | 'activate_wallet'
  | 'create_wallet'
  | 'delete_wallet';

export async function adminPerformWalletAction(
  dbAdmin: any,
  params: {
    action: AdminWalletAction;
    uid?: string;
    phone?: string;
    displayName?: string;
    username?: string;
    amount?: number;
    pointsDelta?: number;
    reason?: string;
    actorUid: string;
    actorEmail?: string;
  }
): Promise<{ ok: boolean; message?: string; error?: string; uid?: string; newBalance?: number; phone?: string }> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const reason = String(params.reason || '').trim().slice(0, 180);
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  if (params.action === 'create_wallet') {
    const rawPhone = String(params.phone || '').trim();
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 9) {
      return { ok: false, error: 'Weka namba sahihi ya simu ya Tanzania (angalau tarakimu 9).' };
    }
    const cleanName = String(params.displayName || '').trim() || `Mteja ${digits.slice(-4)}`;
    const ensured = await findOrEnsureWalletUser(dbAdmin, {
      phone: rawPhone,
      displayName: cleanName,
      createIfMissing: true,
    });
    if (!ensured) {
      return { ok: false, error: 'Imeshindikana kufungua pochi mpya.' };
    }

    const initialAmt = Math.max(0, Math.round(Number(params.amount || 0)));
    if (initialAmt > 500_000_000) {
      return { ok: false, error: 'Kiasi cha kuanzia hakipaswi kuzidi TZS 500,000,000.' };
    }

    const updates: Record<string, any> = {
      displayName: cleanName,
      fullName: cleanName,
      status: 'active',
      kycVerified: true,
      approvalStatus: 'approved',
      updatedAt: nowIso,
    };

    if (params.username && String(params.username).trim()) {
      const norm = normalizeUsername(String(params.username));
      if (!norm.valid) {
        return { ok: false, error: norm.reason || 'Username si sahihi.' };
      }
      const existingUname = await dbAdmin.collection('usernames').doc(norm.lower).get().catch(() => null);
      if (existingUname?.exists && existingUname.data()?.uid !== ensured.uid) {
        return { ok: false, error: `Username ${norm.handle} tayari inatumiwa na mtu mwingine.` };
      }
      updates.username = norm.lower;
      updates.usernameLower = norm.lower;
      await dbAdmin
        .collection('usernames')
        .doc(norm.lower)
        .set({ uid: ensured.uid, usernameLower: norm.lower, updatedAt: nowIso }, { merge: true });
    }

    const walletId = deriveCanonicalWalletId(ensured.data, ensured.uid);
    updates.walletId = walletId;
    await dbAdmin.collection('wallet_ids').doc(walletId).set({ uid: ensured.uid, walletId, updatedAt: nowIso }, { merge: true });
    await dbAdmin.collection('users').doc(ensured.uid).set(cleanUndefined(updates), { merge: true });

    let finalBalance = Number(ensured.data?.walletBalance || 0);
    if (initialAmt > 0) {
      const creditRes = await adminPerformWalletAction(dbAdmin, {
        action: 'credit',
        uid: ensured.uid,
        amount: initialAmt,
        reason: reason || 'Salio la kuanzia (Admin Provision)',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
      });
      if (creditRes.ok && typeof creditRes.newBalance === 'number') {
        finalBalance = creditRes.newBalance;
      }
    }

    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WALLET_CREATED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: ensured.uid,
      amount: initialAmt,
      details: { walletId, phone: ensured.data?.phone || rawPhone, displayName: cleanName },
    });

    return {
      ok: true,
      uid: ensured.uid,
      newBalance: finalBalance,
      phone: ensured.data?.phone || rawPhone,
      message: `PapoWallet ${walletId} imefunguliwa kwa ${cleanName}.`,
    };
  }

  const targetUid = String(params.uid || '').trim();
  if (!targetUid) return { ok: false, error: 'Chagua pochi ya mteja kwanza.' };

  const userRef = dbAdmin.collection('users').doc(targetUid);
  const preSnap = await userRef.get();
  if (!preSnap?.exists) return { ok: false, error: 'Akaunti ya PapoWallet haijapatikana.' };
  const preData = preSnap.data() || {};
  const userPhone = String(preData.phoneNumber || preData.phone || preData.normalizedPhone || '').trim();

  if (params.action === 'credit' || params.action === 'debit') {
    const cleanAmount = Math.round(Number(params.amount || 0));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > 500_000_000) {
      return { ok: false, error: 'Weka kiasi sahihi kati ya TZS 1 na TZS 500,000,000.' };
    }

    const refCode = makeAdminRef(params.action === 'credit' ? 'ADM-CR' : 'ADM-DB');
    let nextBal = 0;

    await dbAdmin.runTransaction(async (tx: any) => {
      const snap = await tx.get(userRef);
      if (!snap.exists) throw new Error('Akaunti haijapatikana.');
      const curData = snap.data() || {};
      const cur = Number(curData.walletBalance || 0);
      if (params.action === 'debit' && cur < cleanAmount) {
        throw new Error(`Salio halitoshi kukata (Ana TZS ${cur.toLocaleString()}).`);
      }
      nextBal = params.action === 'credit' ? cur + cleanAmount : Math.max(0, cur - cleanAmount);
      const prevAct = Number(curData.activationDepositedTotalTzs || 0);
      const nextAct = params.action === 'credit' ? prevAct + cleanAmount : prevAct;
      const shouldAct =
        params.action === 'credit' &&
        (cleanAmount >= 10500 || nextAct >= 10500 || curData.walletActivated === true);
      tx.set(
        userRef,
        cleanUndefined({
          walletBalance: nextBal,
          ...(params.action === 'credit' ? { activationDepositedTotalTzs: nextAct } : {}),
          ...(shouldAct
            ? {
                walletActivated: true,
                walletActivatedAt: curData.walletActivatedAt || nowIso,
                activationMethod: curData.activationMethod || 'admin_credit',
              }
            : {}),
          updatedAt: nowIso,
        }),
        { merge: true }
      );
    });

    const isCredit = params.action === 'credit';
    const txType = isCredit ? 'WALLET_DEPOSIT' : 'MONEY_SENT';
    const typeLabel = isCredit ? 'Wallet Deposit (Admin)' : 'Admin Debit Adjustment';

    await Promise.allSettled([
      dbAdmin.collection('wallet_transactions').doc(refCode).set(
        cleanUndefined({
          id: refCode,
          transactionId: refCode,
          refCode,
          ownerUid: targetUid,
          type: txType,
          typeLabel,
          direction: isCredit ? 'credit' : 'debit',
          senderUid: isCredit ? params.actorUid : targetUid,
          senderName: isCredit ? 'PapoPay Admin Treasury' : preData.displayName || preData.fullName || targetUid,
          recipientUid: isCredit ? targetUid : params.actorUid,
          recipientName: isCredit ? preData.displayName || preData.fullName || targetUid : 'PapoPay Admin Treasury',
          amount: cleanAmount,
          fee: 0,
          totalAmount: cleanAmount,
          status: 'completed',
          paymentMethod: 'PapoPay Admin',
          title: isCredit ? 'Salio limeongezwa na Admin' : 'Makato ya Admin Treasury',
          subtitle: reason || (isCredit ? 'Admin Wallet Credit' : 'Admin Wallet Debit'),
          createdAt: nowIso,
          createdAtMs: nowMs,
        })
      ),
      writeAuditLog(dbAdmin, {
        action: isCredit ? 'ADMIN_WALLET_CREDIT' : 'ADMIN_WALLET_DEBIT',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetUid,
        refCode,
        amount: cleanAmount,
        details: { newBalance: nextBal, reason },
      }),
    ]);

    return {
      ok: true,
      uid: targetUid,
      newBalance: nextBal,
      phone: userPhone,
      message: `${isCredit ? 'Imeongeza' : 'Imekata'} TZS ${cleanAmount.toLocaleString()}. Salio jipya: TZS ${nextBal.toLocaleString()}.`,
    };
  }

  if (params.action === 'adjust_points') {
    const delta = Math.round(Number(params.pointsDelta ?? params.amount ?? 0));
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 10_000_000) {
      return { ok: false, error: 'Weka idadi sahihi ya PapoPoints (mfano +500 au -200).' };
    }
    let nextPoints = 0;
    await dbAdmin.runTransaction(async (tx: any) => {
      const snap = await tx.get(userRef);
      const cur = Number(snap.data()?.points || 0);
      nextPoints = Math.max(0, cur + delta);
      tx.set(userRef, { points: nextPoints, updatedAt: nowIso }, { merge: true });
    });
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_POINTS_ADJUSTED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid,
      amount: delta,
      details: { nextPoints, reason },
    });
    return {
      ok: true,
      uid: targetUid,
      message: `PapoPoints zimesasishwa. Salio jipya la pointi: ${nextPoints.toLocaleString()} pts.`,
    };
  }

  if (params.action === 'release_reserved') {
    let released = 0;
    let nextBal = 0;
    const refCode = makeAdminRef('ADM-REL');
    await dbAdmin.runTransaction(async (tx: any) => {
      const snap = await tx.get(userRef);
      const d = snap.data() || {};
      const reserved = Math.max(0, Number(d.reservedBalance || 0));
      if (reserved <= 0) {
        throw new Error('Hakuna salio lililoshikiliwa (Escrow) kwenye pochi hii.');
      }
      const reqAmt = params.amount && Number(params.amount) > 0 ? Math.min(reserved, Math.round(Number(params.amount))) : reserved;
      released = reqAmt;
      nextBal = Number(d.walletBalance || 0) + released;
      tx.set(
        userRef,
        {
          walletBalance: nextBal,
          reservedBalance: Math.max(0, reserved - released),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    });

    await Promise.allSettled([
      dbAdmin.collection('wallet_transactions').doc(refCode).set(
        cleanUndefined({
          id: refCode,
          transactionId: refCode,
          refCode,
          ownerUid: targetUid,
          type: 'REVERSAL',
          typeLabel: 'Escrow Released by Admin',
          direction: 'credit',
          senderUid: params.actorUid,
          senderName: 'PapoPay Escrow Release',
          recipientUid: targetUid,
          recipientName: preData.displayName || preData.fullName || targetUid,
          amount: released,
          fee: 0,
          totalAmount: released,
          status: 'completed',
          paymentMethod: 'PapoPay Escrow',
          title: 'Escrow imeachiliwa kwenda salio kuu',
          subtitle: reason || 'Admin Escrow Release',
          createdAt: nowIso,
          createdAtMs: nowMs,
        })
      ),
      writeAuditLog(dbAdmin, {
        action: 'ADMIN_ESCROW_RELEASED',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetUid,
        refCode,
        amount: released,
        details: { newBalance: nextBal, reason },
      }),
    ]);

    return {
      ok: true,
      uid: targetUid,
      newBalance: nextBal,
      phone: userPhone,
      message: `TZS ${released.toLocaleString()} imeachiliwa kutoka Escrow kwenda Salio Kuu.`,
    };
  }

  if (params.action === 'freeze_wallet' || params.action === 'unfreeze_wallet') {
    const freeze = params.action === 'freeze_wallet';
    await userRef.set(
      {
        walletFrozen: freeze,
        isCardFrozen: freeze,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await writeAuditLog(dbAdmin, {
      action: freeze ? 'ADMIN_WALLET_FROZEN' : 'ADMIN_WALLET_UNFROZEN',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid,
      details: { reason },
    });
    return {
      ok: true,
      uid: targetUid,
      phone: userPhone,
      message: freeze ? 'Pochi imefungwa kwa muda (Frozen).' : 'Pochi imefunguliwa na iko active.',
    };
  }

  if (params.action === 'reset_pin') {
    await userRef.set(
      {
        walletPinHash: null,
        walletPinSalt: null,
        walletPin: null,
        pin: null,
        hasPinSet: false,
        pinResetAt: nowIso,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    clearPinFromVault({
      uid: targetUid,
      phone: userPhone,
    });
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WALLET_PIN_RESET',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid,
      details: { reason },
    });
    return {
      ok: true,
      uid: targetUid,
      phone: userPhone,
      message: 'PIN ya miamala imewekwa upya. Mteja anaweza kuweka PIN mpya kwenye PapoPay.',
    };
  }

  if (params.action === 'approve_kyc' || params.action === 'revoke_kyc') {
    const approve = params.action === 'approve_kyc';
    await userRef.set(
      {
        kycVerified: approve,
        approvalStatus: approve ? 'approved' : 'pending',
        status: approve ? 'active' : preData.status || 'pending',
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await writeAuditLog(dbAdmin, {
      action: approve ? 'ADMIN_WALLET_KYC_APPROVED' : 'ADMIN_WALLET_KYC_REVOKED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid,
      details: { reason },
    });
    return {
      ok: true,
      uid: targetUid,
      message: approve ? 'KYC imethibitishwa kikamilifu.' : 'Uthibitisho wa KYC umeondolewa.',
    };
  }

  if (params.action === 'activate_wallet') {
    const nextAct = Math.max(10500, Number(preData.activationDepositedTotalTzs || 0));
    await userRef.set(
      {
        walletActivated: true,
        walletActivatedAt: preData.walletActivatedAt || nowIso,
        activationMethod: preData.activationMethod || 'admin_manual_activation',
        activationDepositedTotalTzs: nextAct,
        updatedAt: nowIso,
      },
      { merge: true }
    );
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WALLET_ACTIVATED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid,
      details: { reason },
    });
    return {
      ok: true,
      uid: targetUid,
      phone: userPhone,
      message: 'Pochi imewashwa (Activated) kikamilifu.',
    };
  }

  if (params.action === 'delete_wallet') {
    return adminDeleteWallets(dbAdmin, {
      uids: [targetUid],
      reason,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
    });
  }

  return { ok: false, error: 'Hatua ya pochi haijatambuliwa.' };
}

export async function adminDeleteWallets(
  dbAdmin: any,
  params: {
    uids: string[];
    reason?: string;
    actorUid: string;
    actorEmail?: string;
    callerIdToken?: string;
  }
): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
  deletedCount?: number;
  skippedProtected?: number;
  failedCount?: number;
  deletedUids?: string[];
}> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const rawUids = Array.isArray(params.uids) ? params.uids : [];
  const uniqueUids = Array.from(
    new Set(
      rawUids
        .map((id) => String(id || '').trim())
        .filter((id) => id.length > 0 && id.length <= 160 && !id.includes('/'))
    )
  ).slice(0, 200);

  if (uniqueUids.length === 0) {
    return { ok: false, error: 'Hakuna pochi iliyochaguliwa ya kufuta.' };
  }

  const reason = String(params.reason || '').trim().slice(0, 180);
  const deletedUids: string[] = [];
  let skippedProtected = 0;
  let failedCount = 0;

  for (const uid of uniqueUids) {
    if (uid === params.actorUid) {
      skippedProtected += 1;
      continue;
    }

    try {
      const userRef = dbAdmin.collection('users').doc(uid);
      let snap = await userRef.get().catch(() => null);
      let docData: Record<string, any> = snap?.exists ? snap.data() || {} : {};

      if (!snap?.exists && !isFirebaseAdminSdkReady() && params.callerIdToken) {
        const restDoc = await firestoreRestGetDoc('users', uid, params.callerIdToken).catch(() => null);
        if (restDoc) {
          docData = restDoc;
        }
      }

      const roleLower = String(docData.role || '').trim().toLowerCase();
      if (roleLower === 'admin') {
        skippedProtected += 1;
        continue;
      }

      const unameLower = String(docData.usernameLower || docData.username || '')
        .trim()
        .replace(/^@/, '')
        .toLowerCase();
      const canonicalWalletId = String(docData.walletId || '').trim();
      const phone = String(docData.phone || docData.phoneNumber || '').trim();

      // Remove secondary lookup indexes cleanly (best effort)
      if (unameLower) {
        await dbAdmin.collection('usernames').doc(unameLower).delete().catch(() => {});
        deleteInMemoryFirestoreDoc('usernames', unameLower);
      }
      if (canonicalWalletId) {
        await dbAdmin.collection('wallet_ids').doc(canonicalWalletId).delete().catch(() => {});
        deleteInMemoryFirestoreDoc('wallet_ids', canonicalWalletId);
      }

      // Remove biometric mirror entry so deleted user does not block future face enrollment
      try {
        deleteWakalaFaceMirrorUser(uid);
        if (phone && phone !== uid) {
          deleteWakalaFaceMirrorUser(phone);
        }
      } catch {
        // Non-fatal
      }

      // Delete from Firestore via Admin SDK or REST fallback, plus local memory store
      let deletedRemote = false;
      try {
        await userRef.delete();
        deletedRemote = true;
      } catch {
        deletedRemote = false;
      }
      if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
        const restDeleted = await adminPatchOrDeleteFirestoreUserRest(
          uid,
          params.callerIdToken,
          null,
          true
        ).catch(() => false);
        deletedRemote = deletedRemote || restDeleted;
      }
      deleteInMemoryFirestoreDoc('users', uid);

      if (deletedRemote || !isFirebaseAdminSdkReady()) {
        deletedUids.push(uid);
      } else {
        failedCount += 1;
      }
    } catch {
      failedCount += 1;
    }
  }

  if (deletedUids.length === 0 && skippedProtected > 0 && failedCount === 0) {
    return {
      ok: false,
      error: 'Akaunti za Admin haziwezi kufutwa kwa usalama wa mfumo.',
      deletedCount: 0,
      skippedProtected,
      failedCount,
      deletedUids: [],
    };
  }

  if (deletedUids.length > 0) {
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WALLETS_DELETED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: deletedUids.length === 1 ? deletedUids[0] : undefined,
      details: {
        deletedCount: deletedUids.length,
        skippedProtected,
        failedCount,
        reason: reason || undefined,
        sampleUids: deletedUids.slice(0, 20),
      },
    });
  }

  const parts: string[] = [];
  if (deletedUids.length === 1) {
    parts.push('Pochi 1 imefutwa kikamilifu.');
  } else {
    parts.push(`Pochi ${deletedUids.length} zimefutwa kikamilifu.`);
  }
  if (skippedProtected > 0) {
    parts.push(`(${skippedProtected} ya Admin imelindwa)`);
  }
  if (failedCount > 0) {
    parts.push(`(${failedCount} zimeshindikana)`);
  }

  return {
    ok: deletedUids.length > 0,
    deletedCount: deletedUids.length,
    skippedProtected,
    failedCount,
    deletedUids,
    message: parts.join(' '),
    ...(deletedUids.length === 0 ? { error: 'Imeshindikana kufuta pochi zilizochaguliwa.' } : {}),
  };
}

async function resolveOrProvisionPartnerUser(
  dbAdmin: any,
  params: {
    uid?: string;
    phone?: string;
    email?: string;
    displayName?: string;
    callerIdToken?: string;
  }
): Promise<{ uid: string; data: Record<string, any> } | null> {
  const cleanUid = String(params.uid || '').trim();
  if (cleanUid) {
    const userRef = dbAdmin.collection('users').doc(cleanUid);
    let snap = await userRef.get().catch(() => null);
    if (!snap?.exists && !isFirebaseAdminSdkReady() && params.callerIdToken) {
      const restUser = await firestoreRestGetDoc('users', cleanUid, params.callerIdToken).catch(() => null);
      if (restUser) {
        syncInMemoryFirestoreDoc('users', cleanUid, restUser, true);
        snap = await userRef.get().catch(() => null);
      }
    }
    if (snap?.exists) return { uid: cleanUid, data: snap.data() || {} };
  }

  const cleanEmail = String(params.email || '').trim().toLowerCase();
  if (cleanEmail) {
    const byEmail = await dbAdmin.collection('users').where('email', '==', cleanEmail).limit(1).get().catch(() => null);
    if (byEmail && !byEmail.empty) {
      const docSnap = byEmail.docs[0];
      return { uid: docSnap.id, data: docSnap.data() || {} };
    }
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      const restMatches = await firestoreRestRunQuery('users', 'email', 'EQUAL', cleanEmail, params.callerIdToken, 1).catch(() => []);
      if (restMatches.length > 0) {
        syncInMemoryFirestoreDoc('users', restMatches[0].id, restMatches[0].data, true);
        return { uid: restMatches[0].id, data: restMatches[0].data };
      }
    }
  }

  const rawPhone = String(params.phone || '').trim();
  if (rawPhone && rawPhone.replace(/\D/g, '').length >= 9) {
    const ensured = await findOrEnsureWalletUser(dbAdmin, {
      phone: rawPhone,
      displayName: String(params.displayName || '').trim() || undefined,
      createIfMissing: true,
    });
    if (ensured) {
      return { uid: ensured.uid, data: ensured.data || {} };
    }
  }

  return null;
}

export async function adminManageWakala(
  dbAdmin: any,
  params: {
    uid?: string;
    action:
      | 'approve'
      | 'suspend'
      | 'topup_float'
      | 'deduct_float'
      | 'update_details'
      | 'reset_pin'
      | 'unblock_terminal'
      | 'create_or_promote'
      | 'demote';
    amount?: number;
    commissionRate?: number;
    businessName?: string;
    location?: string;
    phone?: string;
    email?: string;
    displayName?: string;
    stationId?: string;
    biometricTerminalBlocked?: boolean;
    reason?: string;
    actorUid: string;
    actorEmail?: string;
    callerIdToken?: string;
  }
): Promise<{ ok: boolean; message?: string; error?: string; newFloat?: number; uid?: string }> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const reason = String(params.reason || '').trim().slice(0, 180);

  if (params.action === 'create_or_promote') {
    const target = await resolveOrProvisionPartnerUser(dbAdmin, {
      uid: params.uid,
      phone: params.phone,
      email: params.email,
      displayName: params.displayName || params.businessName,
      callerIdToken: params.callerIdToken,
    });
    if (!target) {
      return { ok: false, error: 'Weka namba sahihi ya simu, barua pepe, au chagua mtumiaji aliyepo.' };
    }
    const uid = target.uid;
    const existingData = target.data || {};
    const stationId = String(
      params.stationId?.trim() ||
        existingData.wakalaStationId ||
        existingData.wakalaId ||
        `TZ-WKL-${uid.slice(-5).toUpperCase()}`
    ).trim();
    const businessName = String(
      params.businessName?.trim() ||
        existingData.businessName ||
        params.displayName?.trim() ||
        existingData.displayName ||
        'Wakala wa PapoPay'
    ).slice(0, 80);
    const location = String(params.location?.trim() || existingData.location || 'Tanzania').slice(0, 120);
    const phone = String(params.phone?.trim() || existingData.phone || existingData.phoneNumber || '').trim();
    const initialFloat = Math.max(0, Math.round(Number(params.amount || 0)));
    const nextFloat = Number(existingData.wakalaFloatBalance || 0) + initialFloat;
    const rate =
      typeof params.commissionRate === 'number' && Number.isFinite(params.commissionRate)
        ? Math.max(0, Math.min(25, Number(params.commissionRate)))
        : Number(existingData.commissionRate ?? 1.2);
    const preservedRole = String(existingData.role || '').toLowerCase() === 'admin' ? 'admin' : 'wakala';

    const userPatch = cleanUndefined({
      uid,
      ownerUid: uid,
      role: preservedRole,
      wakalaId: stationId,
      wakalaStationId: stationId,
      businessName,
      agentName: params.displayName?.trim() || existingData.displayName || businessName,
      displayName: existingData.displayName || params.displayName?.trim() || businessName,
      location,
      phone: phone || undefined,
      phoneNumber: phone || undefined,
      email: params.email?.trim() || existingData.email || undefined,
      commissionRate: rate,
      wakalaFloatBalance: nextFloat,
      status: 'active',
      approvalStatus: 'approved',
      kycVerified: true,
      biometricTerminalBlocked: false,
      updatedAt: nowIso,
    });

    const wakalaPatch = cleanUndefined({
      uid,
      ownerUid: uid,
      role: 'wakala',
      wakalaId: stationId,
      wakalaStationId: stationId,
      businessName,
      agentName: userPatch.agentName,
      location,
      phone: phone || undefined,
      email: userPatch.email,
      commissionRate: rate,
      wakalaFloatBalance: nextFloat,
      status: 'active',
      approvalStatus: 'approved',
      updatedAt: nowIso,
    });

    await Promise.allSettled([
      dbAdmin.collection('users').doc(uid).set(userPatch, { merge: true }),
      dbAdmin.collection('wakalas').doc(uid).set(wakalaPatch, { merge: true }),
    ]);
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await Promise.allSettled([
        adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, userPatch, false),
        firestoreRestSetDoc('wakalas', uid, wakalaPatch, params.callerIdToken, true),
      ]);
    }

    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WAKALA_PROVISIONED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      amount: initialFloat,
      details: { stationId, businessName, location, phone, commissionRate: rate },
    });

    return {
      ok: true,
      uid,
      newFloat: nextFloat,
      message: `Kituo cha Wakala ${businessName} (${stationId}) kimesajiliwa na kuidhinishwa!`,
    };
  }

  const uid = String(params.uid || '').trim();
  if (!uid) return { ok: false, error: 'Chagua Wakala kwanza.' };

  const userRef = dbAdmin.collection('users').doc(uid);
  let snap = await userRef.get();
  if (!snap?.exists && !isFirebaseAdminSdkReady() && params.callerIdToken) {
    const restUser = await firestoreRestGetDoc('users', uid, params.callerIdToken).catch(() => null);
    if (restUser) {
      syncInMemoryFirestoreDoc('users', uid, restUser, true);
      snap = await userRef.get();
    }
  }
  if (!snap?.exists) return { ok: false, error: 'Wakala hajapatikana.' };

  const existingData = snap.data() || {};
  const preservedRole = String(existingData.role || '').toLowerCase() === 'admin' ? 'admin' : 'wakala';

  if (params.action === 'approve' || params.action === 'suspend') {
    const approve = params.action === 'approve';
    const patch = {
      role: preservedRole,
      status: approve ? 'active' : 'blocked',
      approvalStatus: approve ? 'approved' : 'suspended',
      kycVerified: approve,
      biometricTerminalBlocked: !approve,
      updatedAt: nowIso,
    };
    await Promise.allSettled([
      userRef.set(patch, { merge: true }),
      dbAdmin.collection('wakalas').doc(uid).set(patch, { merge: true }),
    ]);
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await Promise.allSettled([
        adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false),
        firestoreRestSetDoc('wakalas', uid, patch, params.callerIdToken, true),
      ]);
    }
    await writeAuditLog(dbAdmin, {
      action: approve ? 'ADMIN_WAKALA_APPROVED' : 'ADMIN_WAKALA_SUSPENDED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason },
    });
    return {
      ok: true,
      message: approve ? 'Wakala ameidhinishwa rasmi.' : 'Wakala amesimamishwa kwa muda.',
    };
  }

  if (params.action === 'topup_float' || params.action === 'deduct_float') {
    const amt = Math.round(Number(params.amount || 0));
    if (!Number.isFinite(amt) || amt <= 0 || amt > 500_000_000) {
      return { ok: false, error: 'Weka kiasi sahihi cha Float (TZS 1 - 500,000,000).' };
    }
    let nextFloat = 0;
    await dbAdmin.runTransaction(async (tx: any) => {
      const s = await tx.get(userRef);
      const sd = s?.data() || {};
      const cur = Number(sd.wakalaFloatBalance || 0);
      if (params.action === 'deduct_float' && cur < amt) {
        throw new Error(`Float haitoshi kukata (Ana TZS ${cur.toLocaleString()}).`);
      }
      nextFloat = params.action === 'topup_float' ? cur + amt : Math.max(0, cur - amt);
      tx.set(
        userRef,
        {
          wakalaFloatBalance: nextFloat,
          role: String(sd.role || '').toLowerCase() === 'admin' ? 'admin' : 'wakala',
          updatedAt: nowIso,
        },
        { merge: true }
      );
    });

    await dbAdmin
      .collection('wakalas')
      .doc(uid)
      .set({ wakalaFloatBalance: nextFloat, updatedAt: nowIso }, { merge: true })
      .catch(() => {});

    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await Promise.allSettled([
        adminPatchOrDeleteFirestoreUserRest(
          uid,
          params.callerIdToken,
          { wakalaFloatBalance: nextFloat, role: preservedRole, updatedAt: nowIso },
          false
        ),
        firestoreRestSetDoc('wakalas', uid, { wakalaFloatBalance: nextFloat, updatedAt: nowIso }, params.callerIdToken, true),
      ]);
    }

    const refCode = makeAdminRef('WKL-FLT');
    await Promise.allSettled([
      dbAdmin.collection('wallet_transactions').doc(refCode).set(
        cleanUndefined({
          id: refCode,
          transactionId: refCode,
          refCode,
          ownerUid: uid,
          type: params.action === 'topup_float' ? 'WALLET_DEPOSIT' : 'MONEY_SENT',
          typeLabel: params.action === 'topup_float' ? 'Wakala Float Top-Up' : 'Wakala Float Deduction',
          direction: params.action === 'topup_float' ? 'credit' : 'debit',
          senderName: params.action === 'topup_float' ? 'PapoPay Admin Treasury' : snap.data()?.businessName || uid,
          recipientName: params.action === 'topup_float' ? snap.data()?.businessName || uid : 'PapoPay Admin Treasury',
          amount: amt,
          fee: 0,
          totalAmount: amt,
          status: 'completed',
          paymentMethod: 'Wakala Float',
          title: params.action === 'topup_float' ? 'Kuongezewa Float ya Wakala' : 'Makato ya Float ya Wakala',
          subtitle: reason || 'Wakala Float Settlement',
          createdAt: nowIso,
          createdAtMs: nowMs,
        })
      ),
      writeAuditLog(dbAdmin, {
        action: params.action === 'topup_float' ? 'ADMIN_WAKALA_FLOAT_TOPUP' : 'ADMIN_WAKALA_FLOAT_DEDUCT',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetUid: uid,
        refCode,
        amount: amt,
        details: { nextFloat, reason },
      }),
    ]);

    return {
      ok: true,
      newFloat: nextFloat,
      message: `Float ya Wakala imesasishwa. Float mpya: TZS ${nextFloat.toLocaleString()}.`,
    };
  }

  if (params.action === 'update_details') {
    const updates: Record<string, any> = { role: preservedRole, updatedAt: nowIso };
    if (typeof params.businessName === 'string' && params.businessName.trim()) {
      updates.businessName = params.businessName.trim().slice(0, 80);
    }
    if (typeof params.location === 'string' && params.location.trim()) {
      updates.location = params.location.trim().slice(0, 120);
    }
    if (typeof params.phone === 'string' && params.phone.trim()) {
      updates.phone = params.phone.trim().slice(0, 30);
      updates.phoneNumber = updates.phone;
    }
    if (typeof params.stationId === 'string' && params.stationId.trim()) {
      updates.wakalaId = params.stationId.trim().slice(0, 40);
      updates.wakalaStationId = updates.wakalaId;
    }
    if (typeof params.commissionRate === 'number' && Number.isFinite(params.commissionRate)) {
      updates.commissionRate = Math.max(0, Math.min(25, Number(params.commissionRate)));
    }
    if (typeof params.biometricTerminalBlocked === 'boolean') {
      updates.biometricTerminalBlocked = params.biometricTerminalBlocked;
    }
    await Promise.allSettled([
      userRef.set(updates, { merge: true }),
      dbAdmin.collection('wakalas').doc(uid).set(updates, { merge: true }),
    ]);
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await Promise.allSettled([
        adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, updates, false),
        firestoreRestSetDoc('wakalas', uid, updates, params.callerIdToken, true),
      ]);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WAKALA_UPDATED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: updates,
    });
    return { ok: true, message: 'Taarifa za Wakala zimehifadhiwa.' };
  }

  if (params.action === 'reset_pin') {
    const patch = {
      walletPinHash: null,
      walletPinSalt: null,
      walletPin: null,
      pin: null,
      hasPinSet: false,
      pinResetAt: nowIso,
      updatedAt: nowIso,
    };
    await userRef.set(patch, { merge: true });
    clearPinFromVault({
      uid,
      phone: String(existingData?.phoneNumber || existingData?.phone || existingData?.normalizedPhone || ''),
    });
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WAKALA_PIN_RESET',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason },
    });
    return { ok: true, message: 'PIN ya Wakala imewekwa upya.' };
  }

  if (params.action === 'unblock_terminal') {
    const patch = {
      status: 'active',
      approvalStatus: 'approved',
      biometricTerminalBlocked: false,
      biometricBlocked: false,
      updatedAt: nowIso,
    };
    await Promise.allSettled([
      userRef.set(patch, { merge: true }),
      dbAdmin.collection('wakalas').doc(uid).set(patch, { merge: true }),
    ]);
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await Promise.allSettled([
        adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false),
        firestoreRestSetDoc('wakalas', uid, patch, params.callerIdToken, true),
      ]);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WAKALA_TERMINAL_UNBLOCKED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason },
    });
    return { ok: true, message: 'Kituo cha Wakala kimefunguliwa na kiko active.' };
  }

  if (params.action === 'demote') {
    const patch = {
      role: 'customer',
      approvalStatus: 'suspended',
      wakalaId: null,
      wakalaStationId: null,
      wakalaCode: null,
      updatedAt: nowIso,
    };
    await Promise.allSettled([
      userRef.set(patch, { merge: true }),
      dbAdmin.collection('wakalas').doc(uid).delete().catch(() => {}),
    ]);
    deleteInMemoryFirestoreDoc('wakalas', uid);
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_WAKALA_DEMOTED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason },
    });
    return { ok: true, message: 'Hadhi ya Wakala imeondolewa kwenye akaunti hii.' };
  }

  return { ok: false, error: 'Hatua ya Wakala haijatambuliwa.' };
}

export async function adminManageFaceProfile(
  dbAdmin: any,
  params: {
    uid: string;
    action: 'update_daily_limit' | 'block_face' | 'unblock_face' | 'revoke_face' | 'delete_face';
    dailyLimit?: number;
    reason?: string;
    actorUid: string;
    actorEmail?: string;
    callerIdToken?: string;
  }
): Promise<{ ok: boolean; message?: string; error?: string }> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const uid = String(params.uid || '').trim();
  if (!uid) return { ok: false, error: 'Chagua wasifu wa uso kwanza.' };

  const userRef = dbAdmin.collection('users').doc(uid);
  const snap = await userRef.get().catch(() => null);
  const data = snap?.exists ? snap.data() || {} : {};
  const phoneKey = normalizeTzPhoneServer(data.normalizedPhone || data.phone || data.phoneNumber || uid);
  const nowIso = new Date().toISOString();
  const cleanReason = String(params.reason || '').trim().slice(0, 180);

  if (params.action === 'update_daily_limit') {
    const cleanLimit = Math.round(Number(params.dailyLimit || 0));
    if (!Number.isFinite(cleanLimit) || cleanLimit < 1000 || cleanLimit > 50_000_000) {
      return { ok: false, error: 'Kikomo cha siku lazima kiwe kati ya TZS 1,000 na TZS 50,000,000.' };
    }
    const patch = { faceDailyLimit: cleanLimit, updatedAt: nowIso };
    if (snap?.exists) {
      await userRef.set(patch, { merge: true }).catch(() => {});
    }
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    updateWakalaFaceMirrorLimit(uid, cleanLimit);
    if (phoneKey) updateWakalaFaceMirrorLimit(phoneKey, cleanLimit);

    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_FACE_LIMIT_UPDATED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      amount: cleanLimit,
      details: { reason: cleanReason },
    });
    return { ok: true, message: `Kikomo cha FacePay kwa siku kimewekwa TZS ${cleanLimit.toLocaleString()}.` };
  }

  if (params.action === 'block_face' || params.action === 'unblock_face') {
    const blocked = params.action === 'block_face';
    const patch = {
      biometricBlocked: blocked,
      biometricBlockedAt: blocked ? nowIso : null,
      biometricBlockedReason: blocked ? (cleanReason || 'Imeblokwa na Admin') : null,
      updatedAt: nowIso,
    };
    await userRef.set(patch, { merge: true }).catch(() => {});
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    setWakalaFaceMirrorBlocked(uid, blocked, cleanReason);
    if (phoneKey) setWakalaFaceMirrorBlocked(phoneKey, blocked, cleanReason);

    await writeAuditLog(dbAdmin, {
      action: blocked ? 'ADMIN_BIOMETRIC_BLOCKED' : 'ADMIN_BIOMETRIC_UNBLOCKED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason: cleanReason || (blocked ? 'Blocked by Admin' : 'Unblocked by Admin') },
    });
    return {
      ok: true,
      message: blocked
        ? 'Akaunti ya FacePay/PalmPay imeblokwa kwa usalama. Mteja hawezi kuitumia hadi afunguliwe.'
        : 'Akaunti ya FacePay/PalmPay imefunguliwa na inaweza kutumika tena.',
    };
  }

  if (params.action === 'revoke_face' || params.action === 'delete_face') {
    const isFullDelete = params.action === 'delete_face';
    const clearFields = {
      hasFaceEnrolled: false,
      faceDescriptor: null,
      faceTemplates: null,
      encryptedFaceBundle: null,
      faceEmbeddingId: null,
      hasPalmEnrolled: false,
      palmDescriptor: null,
      palmTemplates: null,
      encryptedPalmBundle: null,
      palmEmbeddingId: null,
      palmPhotoUrl: null,
      biometricProfile: null,
      biometricDeleted: isFullDelete,
      faceRevokedAt: nowIso,
      updatedAt: nowIso,
    };

    if (isFullDelete && uid.startsWith('face_')) {
      // Dedicated biometric-only record (not a core Firebase Auth user doc) -> delete completely
      await userRef.delete().catch(() => {});
      deleteInMemoryFirestoreDoc('users', uid);
      if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
        await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, null, true);
      }
    } else {
      await userRef.set(clearFields, { merge: true }).catch(() => {});
      if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
        await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, clearFields, false);
      }
    }

    deleteWakalaFaceMirrorUser(uid);
    if (phoneKey) deleteWakalaFaceMirrorUser(phoneKey);
    clearWakalaFaceMirrorEntry(uid);
    if (phoneKey) clearWakalaFaceMirrorEntry(phoneKey);

    await writeAuditLog(dbAdmin, {
      action: isFullDelete ? 'ADMIN_BIOMETRIC_DELETED' : 'ADMIN_FACE_BIOMETRIC_REVOKED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason: cleanReason || (isFullDelete ? 'Deleted by Admin' : 'Revoked by Admin') },
    });
    return {
      ok: true,
      message: isFullDelete
        ? 'Usajili wa uso na kiganja umefutwa kabisa kwenye mfumo.'
        : 'Usajili wa Uso & Kiganja umeondolewa. Mteja anaweza kusajiliwa upya.',
    };
  }

  return { ok: false, error: 'Hatua ya FacePay haijatambuliwa.' };
}

export async function adminManagePaymentLink(
  dbAdmin: any,
  params: {
    action: 'create' | 'mark_paid' | 'cancel';
    refCode?: string;
    title?: string;
    amountTZS?: number;
    customerPhone?: string;
    customerName?: string;
    transactionRef?: string;
    methodLabel?: string;
    expiresHours?: number;
    actorUid: string;
    actorEmail?: string;
  }
): Promise<{ ok: boolean; message?: string; error?: string; record?: any }> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };

  if (params.action === 'create') {
    const title = String(params.title || '').trim();
    const amount = Math.round(Number(params.amountTZS || 0));
    if (!title || !Number.isFinite(amount) || amount < 100) {
      return { ok: false, error: 'Weka kichwa cha malipo na kiasi (angalau TZS 100).' };
    }
    const record = await createEnhancedPaymentLink(dbAdmin, {
      title: title.slice(0, 80),
      amount,
      merchantName: params.customerName ? String(params.customerName).trim().slice(0, 60) : 'PapoPay Admin',
      merchantPhone: params.customerPhone ? String(params.customerPhone).trim() : undefined,
      purpose: 'admin_payment_link',
      expiresInHours: Number(params.expiresHours || 48),
    });

    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_PAYMENT_LINK_CREATED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      refCode: record.refCode,
      amount,
      details: { title, checkoutUrl: record.checkoutUrl },
    });

    return { ok: true, message: `Link #${record.refCode} imeundwa.`, record };
  }

  const refCode = String(params.refCode || '').trim();
  if (!refCode) return { ok: false, error: 'Taja RefCode ya Payment Link.' };
  const snap = await dbAdmin.collection('payment_links').doc(refCode).get();
  if (!snap?.exists) return { ok: false, error: `Link #${refCode} haipo.` };

  if (params.action === 'mark_paid') {
    await markEnhancedPaymentLinkPaid(dbAdmin, refCode, {
      status: 'paid',
      methodLabel: params.methodLabel || 'Admin Manual Settlement',
      transactionRef: params.transactionRef || makeAdminRef('ADM-LNK'),
    });
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_PAYMENT_LINK_MARKED_PAID',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      refCode,
      amount: Number(snap.data()?.amount || 0),
      details: { transactionRef: params.transactionRef },
    });
    return { ok: true, message: `Link #${refCode} imethibitishwa kama PAID.` };
  }

  if (params.action === 'cancel') {
    await dbAdmin.collection('payment_links').doc(refCode).set(
      {
        status: 'cancelled',
        cancelledAt: new Date().toISOString(),
        cancelledBy: params.actorEmail || params.actorUid,
      },
      { merge: true }
    );
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_PAYMENT_LINK_CANCELLED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      refCode,
    });
    return { ok: true, message: `Link #${refCode} imefutwa (Cancelled).` };
  }

    return { ok: false, error: 'Hatua ya Payment Link haijatambuliwa.' };
}

export async function adminManageTerminalAndRequest(
  dbAdmin: any,
  params: {
    action:
      | 'approve_merchant'
      | 'suspend_merchant'
      | 'update_merchant_rates'
      | 'credit_merchant'
      | 'debit_merchant'
      | 'reset_merchant_pin'
      | 'unblock_merchant_terminal'
      | 'create_or_promote_merchant'
      | 'demote_merchant'
      | 'approve_float_request'
      | 'reject_float_request'
      | 'approve_settlement_request'
      | 'reject_settlement_request';
    uid?: string;
    requestId?: string;
    feeRate?: number;
    amount?: number;
    businessName?: string;
    location?: string;
    phone?: string;
    email?: string;
    displayName?: string;
    stationId?: string;
    settlementAccount?: string;
    merchantCategory?: string;
    biometricTerminalBlocked?: boolean;
    reason?: string;
    externalReference?: string;
    actorUid: string;
    actorEmail?: string;
    callerIdToken?: string;
  }
): Promise<{ ok: boolean; message?: string; error?: string; uid?: string }> {
  if (!dbAdmin) return { ok: false, error: 'Database haipatikani.' };
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const cleanReason = String(params.reason || '').trim().slice(0, 180);

  if (params.action === 'create_or_promote_merchant') {
    const target = await resolveOrProvisionPartnerUser(dbAdmin, {
      uid: params.uid,
      phone: params.phone,
      email: params.email,
      displayName: params.displayName || params.businessName,
      callerIdToken: params.callerIdToken,
    });
    if (!target) {
      return { ok: false, error: 'Weka namba sahihi ya simu, barua pepe, au chagua mtumiaji aliyepo.' };
    }
    const uid = target.uid;
    const existingData = target.data || {};
    const stationId = String(
      params.stationId?.trim() ||
        existingData.merchantStationId ||
        existingData.posTerminalId ||
        `TZ-POS-${uid.slice(-5).toUpperCase()}`
    ).trim();
    const businessName = String(
      params.businessName?.trim() ||
        existingData.businessName ||
        existingData.merchantStoreName ||
        params.displayName?.trim() ||
        'Duka la Merchant POS'
    ).slice(0, 80);
    const location = String(params.location?.trim() || existingData.location || 'Tanzania').slice(0, 120);
    const phone = String(params.phone?.trim() || existingData.phone || existingData.phoneNumber || '').trim();
    const feeRate =
      typeof params.feeRate === 'number' && Number.isFinite(params.feeRate)
        ? Math.max(0, Math.min(15, Number(params.feeRate)))
        : Number(existingData.merchantFeeRate ?? 0);
    const initialAmt = Math.max(0, Math.round(Number(params.amount || 0)));
    const nextUnsettled = Number(existingData.merchantUnsettledBalance ?? existingData.walletBalance ?? 0) + initialAmt;
    const preservedRole = String(existingData.role || '').toLowerCase() === 'admin' ? 'admin' : 'merchant_pos';

    const patch = cleanUndefined({
      uid,
      ownerUid: uid,
      role: preservedRole,
      posTerminalId: stationId,
      merchantStationId: stationId,
      businessName,
      merchantStoreName: businessName,
      merchantCategory: params.merchantCategory?.trim() || existingData.merchantCategory || 'duka',
      displayName: existingData.displayName || params.displayName?.trim() || businessName,
      location,
      phone: phone || undefined,
      phoneNumber: phone || undefined,
      email: params.email?.trim() || existingData.email || undefined,
      settlementAccount: params.settlementAccount?.trim() || existingData.settlementAccount || undefined,
      merchantFeeRate: feeRate,
      merchantUnsettledBalance: nextUnsettled,
      status: 'active',
      approvalStatus: 'approved',
      kycVerified: true,
      biometricTerminalBlocked: false,
      updatedAt: nowIso,
    });

    await dbAdmin.collection('users').doc(uid).set(patch, { merge: true });
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_MERCHANT_PROVISIONED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      amount: initialAmt,
      details: { stationId, businessName, location, phone, feeRate },
    });
    return {
      ok: true,
      uid,
      message: `Kituo cha Merchant POS ${businessName} (${stationId}) kimesajiliwa na kuidhinishwa!`,
    };
  }

  if (params.action === 'approve_merchant' || params.action === 'suspend_merchant' || params.action === 'unblock_merchant_terminal') {
    const uid = String(params.uid || '').trim();
    if (!uid) return { ok: false, error: 'Chagua kituo cha Merchant POS kwanza.' };
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      const restUser = await firestoreRestGetDoc('users', uid, params.callerIdToken).catch(() => null);
      if (restUser) syncInMemoryFirestoreDoc('users', uid, restUser, true);
    }
    const existingSnap = await dbAdmin.collection('users').doc(uid).get().catch(() => null);
    const existing = existingSnap?.data() || {};
    const approve = params.action === 'approve_merchant' || params.action === 'unblock_merchant_terminal';
    const patch = {
      role: String(existing.role || '').toLowerCase() === 'admin' ? 'admin' : 'merchant_pos',
      status: approve ? 'active' : 'blocked',
      approvalStatus: approve ? 'approved' : 'suspended',
      kycVerified: approve,
      biometricTerminalBlocked: !approve,
      ...(params.action === 'unblock_merchant_terminal' ? { biometricBlocked: false } : {}),
      updatedAt: nowIso,
    };
    await dbAdmin.collection('users').doc(uid).set(patch, { merge: true });
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    await writeAuditLog(dbAdmin, {
      action: approve ? 'ADMIN_MERCHANT_APPROVED' : 'ADMIN_MERCHANT_SUSPENDED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason: cleanReason },
    });
    await emitInAppNotification(dbAdmin, {
      userId: uid,
      title: approve ? 'Kituo cha Merchant POS Kimeidhinishwa' : 'Kituo cha Merchant POS Kimesimamishwa',
      body: approve
        ? 'Kituo chako cha Merchant POS sasa kimeidhinishwa na kiko hewani.'
        : `Kituo chako kimesimamishwa: ${cleanReason || 'Wasiliana na Admin.'}`,
      type: 'merchant',
      importance: 'critical',
      actionUrl: '/merchant',
    });
    return {
      ok: true,
      message: approve ? 'Merchant POS imeidhinishwa kikamilifu.' : 'Merchant POS imesimamishwa.',
    };
  }

  if (params.action === 'update_merchant_rates') {
    const uid = String(params.uid || '').trim();
    if (!uid) return { ok: false, error: 'Chagua kituo cha Merchant POS kwanza.' };
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      const restUser = await firestoreRestGetDoc('users', uid, params.callerIdToken).catch(() => null);
      if (restUser) syncInMemoryFirestoreDoc('users', uid, restUser, true);
    }
    const existingSnap = await dbAdmin.collection('users').doc(uid).get().catch(() => null);
    const existing = existingSnap?.data() || {};
    const updates: Record<string, any> = {
      role: String(existing.role || '').toLowerCase() === 'admin' ? 'admin' : 'merchant_pos',
      updatedAt: nowIso,
    };
    if (typeof params.feeRate === 'number' && Number.isFinite(params.feeRate)) {
      updates.merchantFeeRate = Math.max(0, Math.min(15, Number(params.feeRate)));
    }
    if (typeof params.businessName === 'string' && params.businessName.trim()) {
      updates.businessName = params.businessName.trim().slice(0, 80);
      updates.merchantStoreName = updates.businessName;
    }
    if (typeof params.location === 'string' && params.location.trim()) {
      updates.location = params.location.trim().slice(0, 120);
    }
    if (typeof params.phone === 'string' && params.phone.trim()) {
      updates.phone = params.phone.trim().slice(0, 30);
      updates.phoneNumber = updates.phone;
    }
    if (typeof params.stationId === 'string' && params.stationId.trim()) {
      updates.merchantStationId = params.stationId.trim().slice(0, 40);
      updates.posTerminalId = updates.merchantStationId;
    }
    if (typeof params.settlementAccount === 'string' && params.settlementAccount.trim()) {
      updates.settlementAccount = params.settlementAccount.trim().slice(0, 80);
    }
    if (typeof params.merchantCategory === 'string' && params.merchantCategory.trim()) {
      updates.merchantCategory = params.merchantCategory.trim().slice(0, 30);
    }
    if (typeof params.biometricTerminalBlocked === 'boolean') {
      updates.biometricTerminalBlocked = params.biometricTerminalBlocked;
    }
    await dbAdmin.collection('users').doc(uid).set(updates, { merge: true });
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, updates, false);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_MERCHANT_UPDATED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: updates,
    });
    return { ok: true, message: 'Viwango na taarifa za Merchant POS zimesasishwa.' };
  }

  if (params.action === 'credit_merchant' || params.action === 'debit_merchant') {
    const uid = String(params.uid || '').trim();
    if (!uid) return { ok: false, error: 'Chagua kituo cha Merchant POS kwanza.' };
    const amt = Math.round(Number(params.amount || 0));
    if (!Number.isFinite(amt) || amt <= 0 || amt > 500_000_000) {
      return { ok: false, error: 'Weka kiasi sahihi kati ya TZS 1 na TZS 500,000,000.' };
    }
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      const restUser = await firestoreRestGetDoc('users', uid, params.callerIdToken).catch(() => null);
      if (restUser) syncInMemoryFirestoreDoc('users', uid, restUser, true);
    }
    const mRef = dbAdmin.collection('users').doc(uid);
    let nextUnsettled = 0;
    let nextWallet = 0;
    let mPatch: Record<string, any> = {};
    const isCredit = params.action === 'credit_merchant';
    const outcome = await dbAdmin.runTransaction(async (tx: any) => {
      const snap = await tx.get(mRef);
      if (!snap?.exists) throw new Error('Merchant POS haijapatikana.');
      const md = snap.data() || {};
      const curUnsettled = Number(md.merchantUnsettledBalance ?? md.walletBalance ?? 0);
      const curWallet = Number(md.walletBalance ?? curUnsettled ?? 0);
      if (!isCredit && curUnsettled < amt) {
        throw new Error(`Salio la mauzo halitoshi kukata (Ana TZS ${curUnsettled.toLocaleString()}).`);
      }
      nextUnsettled = isCredit ? curUnsettled + amt : Math.max(0, curUnsettled - amt);
      nextWallet = isCredit ? curWallet + amt : Math.max(0, curWallet - amt);
      mPatch = {
        merchantUnsettledBalance: nextUnsettled,
        walletBalance: nextWallet,
        updatedAt: nowIso,
      };
      tx.set(mRef, mPatch, { merge: true });
      return { businessName: md.businessName || uid };
    }).catch((e: any) => ({ error: e?.message || 'Imeshindwa kusasisha salio la Merchant.' }));

    if ('error' in outcome) return { ok: false, error: outcome.error };
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, mPatch, false);
    }
    const refCode = makeAdminRef('POS-ADJ');
    await Promise.allSettled([
      dbAdmin.collection('wallet_transactions').doc(refCode).set(
        cleanUndefined({
          id: refCode,
          transactionId: refCode,
          refCode,
          ownerUid: uid,
          type: isCredit ? 'WALLET_DEPOSIT' : 'MONEY_SENT',
          typeLabel: isCredit ? 'Merchant Sales Credit (Admin)' : 'Merchant Sales Debit (Admin)',
          direction: isCredit ? 'credit' : 'debit',
          amount: amt,
          fee: 0,
          totalAmount: amt,
          status: 'completed',
          paymentMethod: 'Merchant POS',
          title: isCredit ? 'Salio la Mauzo limeongezwa na Admin' : 'Makato ya Salio la Mauzo',
          subtitle: cleanReason || 'Admin POS Adjustment',
          createdAt: nowIso,
          createdAtMs: nowMs,
        })
      ),
      writeAuditLog(dbAdmin, {
        action: isCredit ? 'ADMIN_MERCHANT_CREDIT' : 'ADMIN_MERCHANT_DEBIT',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetUid: uid,
        refCode,
        amount: amt,
        details: { nextUnsettled, reason: cleanReason },
      }),
    ]);
    return {
      ok: true,
      message: `Salio la Merchant POS limesasishwa. Salio jipya: TZS ${nextUnsettled.toLocaleString()}.`,
    };
  }

  if (params.action === 'reset_merchant_pin') {
    const uid = String(params.uid || '').trim();
    if (!uid) return { ok: false, error: 'Chagua kituo cha Merchant POS kwanza.' };
    const patch = {
      walletPinHash: null,
      walletPinSalt: null,
      walletPin: null,
      pin: null,
      hasPinSet: false,
      pinResetAt: nowIso,
      updatedAt: nowIso,
    };
    await dbAdmin.collection('users').doc(uid).set(patch, { merge: true });
    clearPinFromVault({ uid });
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_MERCHANT_PIN_RESET',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason: cleanReason },
    });
    return { ok: true, message: 'PIN ya Merchant POS imewekwa upya.' };
  }

  if (params.action === 'demote_merchant') {
    const uid = String(params.uid || '').trim();
    if (!uid) return { ok: false, error: 'Chagua kituo cha Merchant POS kwanza.' };
    const patch = {
      role: 'customer',
      approvalStatus: 'suspended',
      posTerminalId: null,
      merchantStationId: null,
      merchantStoreName: null,
      updatedAt: nowIso,
    };
    await dbAdmin.collection('users').doc(uid).set(patch, { merge: true });
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await adminPatchOrDeleteFirestoreUserRest(uid, params.callerIdToken, patch, false);
    }
    await writeAuditLog(dbAdmin, {
      action: 'ADMIN_MERCHANT_DEMOTED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: uid,
      details: { reason: cleanReason },
    });
    return { ok: true, message: 'Hadhi ya Merchant POS imeondolewa kwenye akaunti hii.' };
  }

  if (params.action === 'approve_float_request' || params.action === 'reject_float_request') {
    const reqId = String(params.requestId || '').trim();
    if (!reqId) return { ok: false, error: 'Taja ID ya ombi la Float.' };
    const reqRef = dbAdmin.collection('float_requests').doc(reqId);
    const approve = params.action === 'approve_float_request';

    // Pre-hydrate request & Wakala user doc from Cloud Firestore when Admin SDK is absent
    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      let preReqSnap = await reqRef.get().catch(() => null);
      if (!preReqSnap?.exists) {
        const restReq = await firestoreRestGetDoc('float_requests', reqId, params.callerIdToken).catch(() => null);
        if (restReq) {
          syncInMemoryFirestoreDoc('float_requests', reqId, restReq, true);
          preReqSnap = await reqRef.get().catch(() => null);
        }
      }
      const preWakalaUid = String(preReqSnap?.data()?.wakalaUid || '').trim();
      if (preWakalaUid) {
        const restUser = await firestoreRestGetDoc('users', preWakalaUid, params.callerIdToken).catch(() => null);
        if (restUser) {
          const memUserSnap = await dbAdmin.collection('users').doc(preWakalaUid).get().catch(() => null);
          const memUser = memUserSnap?.exists ? memUserSnap.data() || {} : {};
          syncInMemoryFirestoreDoc(
            'users',
            preWakalaUid,
            {
              ...restUser,
              ...memUser,
              role:
                String(memUser.role || restUser.role || '').toLowerCase() === 'admin'
                  ? 'admin'
                  : 'wakala',
              wakalaFloatBalance:
                typeof memUser.wakalaFloatBalance === 'number'
                  ? memUser.wakalaFloatBalance
                  : Number(restUser.wakalaFloatBalance || 0),
            },
            true
          );
        }
      }
    }

    let reqPatch: Record<string, any> = {};
    const outcome = await dbAdmin.runTransaction(async (tx: any) => {
      const rSnap = await tx.get(reqRef);
      if (!rSnap?.exists) throw new Error('Ombi la Float halikupatikana.');
      const r = rSnap.data() || {};
      if (r.status !== 'pending') throw new Error(`Ombi tayari lina hali ya "${r.status}".`);
      const wakalaUid = String(r.wakalaUid || '');
      const amt = Math.round(Number(r.amount || 0));
      let nextFloat = 0;
      let wakalaPatch: Record<string, any> | null = null;
      if (approve && wakalaUid) {
        const wRef = dbAdmin.collection('users').doc(wakalaUid);
        const wSnap = await tx.get(wRef);
        const wData = wSnap?.data() || {};
        const curFloat = Number(wData.wakalaFloatBalance || 0);
        nextFloat = curFloat + amt;
        const preservedRole = String(wData.role || '').toLowerCase() === 'admin' ? 'admin' : 'wakala';
        wakalaPatch = cleanUndefined({
          wakalaFloatBalance: nextFloat,
          role: preservedRole,
          approvalStatus: wData.approvalStatus === 'suspended' ? 'suspended' : 'approved',
          businessName: wData.businessName || (r.wakalaName ? String(r.wakalaName) : undefined),
          updatedAt: nowIso,
        });
        tx.set(wRef, wakalaPatch, { merge: true });
      }
      reqPatch = cleanUndefined({
        status: approve ? 'approved' : 'rejected',
        reviewedBy: params.actorEmail || params.actorUid,
        reviewedAt: nowIso,
        reviewNote: cleanReason || undefined,
      });
      tx.set(reqRef, reqPatch, { merge: true });
      return { wakalaUid, amt, nextFloat, wakalaPatch };
    }).catch((e: any) => ({ error: e?.message || 'Imeshindikana kushughulikia ombi la Float.' }));

    if ('error' in outcome) return { ok: false, error: outcome.error };

    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await firestoreRestSetDoc('float_requests', reqId, reqPatch, params.callerIdToken, true).catch(() => false);
    }

    if (approve && outcome.wakalaUid) {
      if (!isFirebaseAdminSdkReady() && params.callerIdToken && outcome.wakalaPatch) {
        await Promise.allSettled([
          adminPatchOrDeleteFirestoreUserRest(
            outcome.wakalaUid,
            params.callerIdToken,
            outcome.wakalaPatch,
            false
          ),
          firestoreRestSetDoc(
            'wakalas',
            outcome.wakalaUid,
            { wakalaFloatBalance: outcome.nextFloat, approvalStatus: outcome.wakalaPatch.approvalStatus, updatedAt: nowIso },
            params.callerIdToken,
            true
          ),
        ]);
      }
      await dbAdmin.collection('wallet_transactions').doc(reqId).set(
        cleanUndefined({
          id: reqId,
          transactionId: reqId,
          refCode: reqId,
          ownerUid: outcome.wakalaUid,
          type: 'WALLET_DEPOSIT',
          typeLabel: 'Wakala Float Approved',
          direction: 'credit',
          amount: outcome.amt,
          fee: 0,
          status: 'completed',
          paymentMethod: 'Wakala Float',
          title: 'Float Imeongezwa na Hazina',
          subtitle: `Ombi #${reqId} limeidhinishwa`,
          createdAt: nowIso,
          createdAtMs: nowMs,
        })
      );
    }
    if (outcome.wakalaUid) {
      await emitInAppNotification(dbAdmin, {
        userId: outcome.wakalaUid,
        title: approve ? 'Ombi la Float Limeidhinishwa' : 'Ombi la Float Limekataliwa',
        body: approve
          ? `Float yako imeongezwa +TZS ${outcome.amt.toLocaleString()}. Float mpya: TZS ${outcome.nextFloat.toLocaleString()}.`
          : `Ombi #${reqId} halikukubaliwa: ${cleanReason || 'Wasiliana na Admin.'}`,
        type: 'wakala',
        importance: 'important',
        actionUrl: '/wakala',
      });
    }
    await writeAuditLog(dbAdmin, {
      action: approve ? 'ADMIN_FLOAT_REQUEST_APPROVED' : 'ADMIN_FLOAT_REQUEST_REJECTED',
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      targetUid: outcome.wakalaUid,
      refCode: reqId,
      amount: outcome.amt,
      details: { reason: cleanReason },
    });
    return {
      ok: true,
      message: approve
        ? `Float ya TZS ${outcome.amt.toLocaleString()} imeidhinishwa na kuingizwa kwa Wakala.`
        : 'Ombi la Float limekataliwa.',
    };
  }

  if (params.action === 'approve_settlement_request' || params.action === 'reject_settlement_request') {
    const reqId = String(params.requestId || '').trim();
    if (!reqId) return { ok: false, error: 'Taja ID ya ombi la Settlement.' };
    const reqRef = dbAdmin.collection('settlement_requests').doc(reqId);
    const approve = params.action === 'approve_settlement_request';

    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      let preReqSnap = await reqRef.get().catch(() => null);
      if (!preReqSnap?.exists) {
        const restReq = await firestoreRestGetDoc('settlement_requests', reqId, params.callerIdToken).catch(() => null);
        if (restReq) {
          syncInMemoryFirestoreDoc('settlement_requests', reqId, restReq, true);
          preReqSnap = await reqRef.get().catch(() => null);
        }
      }
      const preMerchantUid = String(preReqSnap?.data()?.merchantUid || '').trim();
      if (preMerchantUid) {
        const restUser = await firestoreRestGetDoc('users', preMerchantUid, params.callerIdToken).catch(() => null);
        if (restUser) {
          const memSnap = await dbAdmin.collection('users').doc(preMerchantUid).get().catch(() => null);
          const memUser = memSnap?.exists ? memSnap.data() || {} : {};
          syncInMemoryFirestoreDoc('users', preMerchantUid, { ...restUser, ...memUser }, true);
        }
      }
    }

    let merchantPatch: Record<string, any> | null = null;
    let settlementPatch: Record<string, any> = {};

    const outcome = await dbAdmin.runTransaction(async (tx: any) => {
      const rSnap = await tx.get(reqRef);
      if (!rSnap?.exists) throw new Error('Ombi la Settlement halikupatikana.');
      const r = rSnap.data() || {};
      if (r.status !== 'pending') throw new Error(`Ombi tayari lina hali ya "${r.status}".`);
      const merchantUid = String(r.merchantUid || '');
      const amt = Math.round(Number(r.amount || 0));

      if (merchantUid) {
        const mRef = dbAdmin.collection('users').doc(merchantUid);
        const mSnap = await tx.get(mRef);
        const md = mSnap.data() || {};
        const curReserved = Number(md.reservedBalance || 0);
        const nextReserved = Math.max(0, curReserved - amt);
        if (approve) {
          merchantPatch = { reservedBalance: nextReserved, updatedAt: nowIso };
          tx.set(mRef, merchantPatch, { merge: true });
        } else {
          merchantPatch = {
            reservedBalance: nextReserved,
            walletBalance: Number(md.walletBalance || 0) + amt,
            merchantUnsettledBalance: Number(md.merchantUnsettledBalance || 0) + amt,
            updatedAt: nowIso,
          };
          tx.set(mRef, merchantPatch, { merge: true });
        }
      }

      settlementPatch = cleanUndefined({
        status: approve ? 'completed' : 'rejected',
        reviewedBy: params.actorEmail || params.actorUid,
        reviewedAt: nowIso,
        externalReference: params.externalReference || undefined,
        reviewNote: cleanReason || undefined,
      });
      tx.set(reqRef, settlementPatch, { merge: true });
      return { merchantUid, amt, accountNumber: r.accountNumber, methodLabel: r.methodLabel };
    }).catch((e: any) => ({ error: e?.message || 'Imeshindikana kushughulikia settlement.' }));

    if ('error' in outcome) return { ok: false, error: outcome.error };

    if (!isFirebaseAdminSdkReady() && params.callerIdToken) {
      await Promise.allSettled([
        firestoreRestSetDoc('settlement_requests', reqId, settlementPatch, params.callerIdToken, true),
        outcome.merchantUid && merchantPatch
          ? adminPatchOrDeleteFirestoreUserRest(outcome.merchantUid, params.callerIdToken, merchantPatch, false)
          : Promise.resolve(false),
      ]);
    }

    await Promise.allSettled([
      dbAdmin.collection('disbursements').doc(reqId).set(
        {
          status: approve ? 'completed' : 'failed',
          externalReference: params.externalReference || undefined,
          updatedAt: nowIso,
        },
        { merge: true }
      ),
      dbAdmin.collection('wallet_transactions').doc(reqId).set(
        {
          status: approve ? 'completed' : 'failed',
          updatedAt: nowIso,
        },
        { merge: true }
      ),
      outcome.merchantUid
        ? emitInAppNotification(dbAdmin, {
            userId: outcome.merchantUid,
            title: approve ? 'Malipo ya Mauzo (Settlement) Yametumwa' : 'Ombi la Settlement Limerudishwa',
            body: approve
              ? `TZS ${outcome.amt.toLocaleString()} zimetumwa kwenda ${outcome.methodLabel || ''} (${outcome.accountNumber || ''}).`
              : `TZS ${outcome.amt.toLocaleString()} zimerudishwa kwenye salio la duka: ${cleanReason || 'Imesitishwa'}.`,
            type: 'merchant',
            importance: 'important',
            actionUrl: '/merchant',
          })
        : Promise.resolve(null),
      writeAuditLog(dbAdmin, {
        action: approve ? 'ADMIN_SETTLEMENT_APPROVED' : 'ADMIN_SETTLEMENT_REJECTED',
        actorUid: params.actorUid,
        actorEmail: params.actorEmail,
        targetUid: outcome.merchantUid,
        refCode: reqId,
        amount: outcome.amt,
        details: { externalReference: params.externalReference, reason: cleanReason },
      }),
    ]);

    return {
      ok: true,
      message: approve
        ? `Settlement #${reqId} (TZS ${outcome.amt.toLocaleString()}) imekamilishwa.`
        : `Settlement #${reqId} imerudishwa kwenye salio la Merchant.`,
    };
  }

  return { ok: false, error: 'Hatua haijatambuliwa.' };
}
