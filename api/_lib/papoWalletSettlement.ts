import {
  cleanUndefined,
  firestoreRestGetDoc,
  firestoreRestRunQuery,
  firestoreRestSetDoc,
  flushPersistentLedgerStoreNow,
  isFirebaseAdminSdkReady,
  syncInMemoryFirestoreDoc,
} from './getFirestoreDb.js';
import { lookupPinInVault } from './pinVault.js';

export function buildSettlementPhoneVariants(rawPhone?: string): {
  digits: string;
  phoneVariants: string[];
} {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits || digits.length < 7) {
    return { digits: '', phoneVariants: [] };
  }
  const last9 = digits.length >= 9 ? digits.slice(-9) : digits;
  const phoneVariants = Array.from(
    new Set([
      String(rawPhone || '').trim(),
      digits,
      `+${digits}`,
      `0${last9}`,
      `255${last9}`,
      `+255${last9}`,
      last9,
    ].filter(Boolean))
  );
  return { digits, phoneVariants };
}

function toTimestampMs(val: any): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof val?.toMillis === 'function') {
    const t = Number(val.toMillis());
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof val?.toDate === 'function') {
    const t = val.toDate()?.getTime?.();
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof val === 'object') {
    const sec = Number(val.seconds ?? val._seconds);
    if (Number.isFinite(sec)) {
      const nano = Number(val.nanoseconds ?? val._nanoseconds ?? 0);
      return Math.round(sec * 1000 + (Number.isFinite(nano) ? nano / 1_000_000 : 0));
    }
  }
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : 0;
}

function getRecordUpdatedAtMs(rec: Record<string, any> | undefined): number {
  if (!rec) return 0;
  return Math.max(
    toTimestampMs(rec.updatedAtMs),
    toTimestampMs(rec.updatedAt),
    toTimestampMs(rec.lastTxAt)
  );
}

function isGenericCustomerName(raw: any): boolean {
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

function pickBestCustomerName(...candidates: any[]): string | undefined {
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s && !isGenericCustomerName(s)) return s;
  }
  for (const c of candidates) {
    const s = String(c || '').trim();
    if (s) return s;
  }
  return undefined;
}

const AUTHORITATIVE_BALANCE_FIELDS = [
  'walletBalance',
  'reservedBalance',
  'points',
  'wakalaFloatBalance',
  'wakalaCommissionBalance',
  'commissionEarned',
  'wakalaTotalCommissionEarned',
  'merchantUnsettledBalance',
  'merchantSalesTotal',
  'activationDepositedTotalTzs',
  'walletActivated',
  'walletActivatedAt',
  'bioDailySpentDate',
  'bioDailySpentTzs',
] as const;

function mergeUserDocRecords(
  existing: Record<string, any> | undefined,
  incoming: Record<string, any> | undefined,
  options?: { preferExistingOnTie?: boolean }
): Record<string, any> {
  if (!existing) return { ...(incoming || {}) };
  if (!incoming) return { ...existing };

  const updA = getRecordUpdatedAtMs(existing);
  const updB = getRecordUpdatedAtMs(incoming);
  const preferIncoming = options?.preferExistingOnTie ? updB > updA : updB >= updA;

  const primary = preferIncoming ? incoming : existing;
  const secondary = preferIncoming ? existing : incoming;
  const merged: Record<string, any> = { ...secondary, ...primary };

  // Never use Math.max() on wallet balances/points/reserves — debits reduce balances legitimately.
  for (const field of AUTHORITATIVE_BALANCE_FIELDS) {
    const hasPrimary = primary[field] !== undefined && primary[field] !== null;
    const hasSecondary = secondary[field] !== undefined && secondary[field] !== null;
    if (hasPrimary) {
      merged[field] = primary[field];
    } else if (hasSecondary) {
      merged[field] = secondary[field];
    }
  }

  // Never let a REST/client snapshot without PIN fields wipe an existing server-side PIN hash
  for (const pinField of ['walletPinHash', 'walletPinSalt', 'pinUpdatedAt', 'pinFailedAttempts', 'pinLockedUntilMs'] as const) {
    const hasPrimary = primary[pinField] !== undefined && primary[pinField] !== null && primary[pinField] !== '';
    const hasSecondary = secondary[pinField] !== undefined && secondary[pinField] !== null && secondary[pinField] !== '';
    if (!hasPrimary && hasSecondary) {
      merged[pinField] = secondary[pinField];
    }
  }

  // Always preserve real non-generic names over placeholders like "Mteja wa PapoPay"
  const bestDisplay = pickBestCustomerName(
    primary.displayName,
    secondary.displayName,
    primary.fullName,
    secondary.fullName
  );
  if (bestDisplay) {
    merged.displayName = bestDisplay;
  }
  const bestFull = pickBestCustomerName(
    primary.fullName,
    secondary.fullName,
    primary.displayName,
    secondary.displayName
  );
  if (bestFull) {
    merged.fullName = bestFull;
  }

  // Keep the latest valid timestamp
  const bestMs = Math.max(updA, updB);
  if (bestMs > 0) {
    merged.updatedAtMs = bestMs;
    if (preferIncoming && primary.updatedAt !== undefined) {
      merged.updatedAt = primary.updatedAt;
    } else if (secondary.updatedAt !== undefined) {
      merged.updatedAt = secondary.updatedAt;
    }
  }

  return merged;
}

export async function findAllLinkedWalletUsers(
  dbAdmin: any,
  opts: { uid?: string; phone?: string; callerIdToken?: string }
): Promise<{
  primaryUid: string;
  primaryData: any;
  linkedUids: string[];
  candidates: Map<string, any>;
  totalWalletBalance: number;
  totalReservedBalance: number;
  totalPoints: number;
  latestUpdatedAtMs: number;
  discoveredPhone: string;
} | null> {
  if (!dbAdmin && !opts.callerIdToken) return null;

  const candidates = new Map<string, any>();
  const rawUid = String(opts.uid || '').trim();

  if (rawUid) {
    if (dbAdmin) {
      try {
        const snap = await dbAdmin.collection('users').doc(rawUid).get();
        if (snap?.exists) {
          candidates.set(snap.id, snap.data() || {});
        }
      } catch {}
    }
    if (opts.callerIdToken) {
      const restDoc = await firestoreRestGetDoc('users', rawUid, opts.callerIdToken).catch(() => null);
      if (restDoc) {
        const existing = candidates.get(rawUid);
        const merged = mergeUserDocRecords(existing, restDoc, {
          preferExistingOnTie: true,
        });
        candidates.set(rawUid, merged);
        // Only sync into memory if memory didn't exist or REST is strictly newer
        // so stale Firestore snapshots never overwrite newer server-side debits.
        const existingMs = getRecordUpdatedAtMs(existing);
        const restMs = getRecordUpdatedAtMs(restDoc);
        if (!existing || restMs > existingMs) {
          syncInMemoryFirestoreDoc('users', rawUid, merged, true);
        }
      }
    }
  }

  const uidData = rawUid ? candidates.get(rawUid) : undefined;
  const discoveredPhone = String(
    opts.phone ||
      uidData?.phoneNumber ||
      uidData?.phone ||
      uidData?.normalizedPhone ||
      ''
  ).trim();

  const { digits, phoneVariants } = buildSettlementPhoneVariants(discoveredPhone);
  if (phoneVariants.length > 0 && dbAdmin) {
    for (const field of ['phone', 'phoneNumber', 'normalizedPhone']) {
      try {
        const qSnap = await dbAdmin
          .collection('users')
          .where(field, 'in', phoneVariants.slice(0, 10))
          .limit(8)
          .get();
        for (const docSnap of qSnap.docs || []) {
          const existing = candidates.get(docSnap.id);
          candidates.set(
            docSnap.id,
            mergeUserDocRecords(existing, docSnap.data() || {}, {
              preferExistingOnTie: true,
            })
          );
        }
      } catch {}
    }

    const last9 = digits.length >= 9 ? digits.slice(-9) : digits;
    const deterministicIds = Array.from(
      new Set(
        [
          `meta-whatsapp-${digits}`,
          last9 ? `meta-whatsapp-255${last9}` : '',
          last9 ? `meta-whatsapp-0${last9}` : '',
          last9 ? `web-255${last9}` : '',
          last9 ? `web-0${last9}` : '',
          last9 ? `face_0${last9}` : '',
          last9 ? `face_255${last9}` : '',
          digits ? `face_${digits}` : '',
        ].filter(Boolean)
      )
    );
    for (const linkedDocId of deterministicIds) {
      if (candidates.has(linkedDocId)) continue;
      try {
        const linkedSnap = await dbAdmin.collection('users').doc(linkedDocId).get();
        if (linkedSnap?.exists) {
          candidates.set(linkedSnap.id, linkedSnap.data() || {});
        }
      } catch {}
    }
  }

  if (candidates.size === 0) return null;

  const ranked = Array.from(candidates.entries()).sort((a, b) => {
    const [idA, dataA] = a;
    const [idB, dataB] = b;
    const balA = Number(dataA?.walletBalance || 0);
    const balB = Number(dataB?.walletBalance || 0);
    if (balA !== balB) return balB - balA;
    const isStubA =
      idA.startsWith('meta-whatsapp-') || idA.startsWith('web-') || idA.startsWith('face_');
    const isStubB =
      idB.startsWith('meta-whatsapp-') || idB.startsWith('web-') || idB.startsWith('face_');
    if (isStubA !== isStubB) return isStubA ? 1 : -1;
    const ptsA = Number(dataA?.points || 0);
    const ptsB = Number(dataB?.points || 0);
    return ptsB - ptsA;
  });

  let totalWalletBalance = 0;
  let totalReservedBalance = 0;
  let totalPoints = 0;
  let latestUpdatedAtMs = 0;
  for (const [, data] of candidates.entries()) {
    totalWalletBalance += Math.max(0, Number(data?.walletBalance || 0));
    totalReservedBalance += Math.max(0, Number(data?.reservedBalance || 0));
    totalPoints += Math.max(0, Number(data?.points || 0));
    latestUpdatedAtMs = Math.max(latestUpdatedAtMs, getRecordUpdatedAtMs(data));
  }

  return {
    primaryUid: ranked[0][0],
    primaryData: ranked[0][1],
    linkedUids: Array.from(candidates.keys()),
    candidates,
    totalWalletBalance,
    totalReservedBalance,
    totalPoints,
    latestUpdatedAtMs,
    discoveredPhone,
  };
}

export async function findOrEnsureWalletUser(
  dbAdmin: any,
  opts: { uid?: string; phone?: string; displayName?: string; createIfMissing?: boolean; callerIdToken?: string }
): Promise<{ uid: string; data: any } | null> {
  if (!dbAdmin) return null;

  const linked = await findAllLinkedWalletUsers(dbAdmin, {
    uid: opts.uid,
    phone: opts.phone,
    callerIdToken: opts.callerIdToken,
  });

  if (linked) {
    return { uid: linked.primaryUid, data: linked.primaryData };
  }

  const { digits, phoneVariants } = buildSettlementPhoneVariants(opts.phone);

  if (phoneVariants.length > 0 && opts.createIfMissing && digits.length >= 9) {
    const last9 = digits.slice(-9);
    const waDocId = `meta-whatsapp-${digits}`;
    const created = cleanUndefined({
      uid: waDocId,
      displayName: opts.displayName || `Mteja ${digits.slice(-4)}`,
      fullName: opts.displayName || `Mteja ${digits.slice(-4)}`,
      phone: `+255${last9}`,
      phoneNumber: `+255${last9}`,
      normalizedPhone: `255${last9}`,
      walletId: `PP${digits.slice(-7)}`,
      role: 'customer',
      status: 'active',
      walletBalance: 0,
      reservedBalance: 0,
      points: 0,
      source: 'whatsapp_papopay',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await Promise.allSettled([
      dbAdmin.collection('users').doc(waDocId).set(created, { merge: true }),
      dbAdmin.collection('wallet_ids').doc(`PP${digits.slice(-7)}`).set(
        { uid: waDocId, walletId: `PP${digits.slice(-7)}`, updatedAt: new Date().toISOString() },
        { merge: true }
      ),
    ]);
    return { uid: waDocId, data: created };
  }

  return null;
}

export interface ResolvedPayeeTarget {
  kind: 'vendor' | 'driver' | 'bill';
  targetUid: string | null;
  vendorId: string | null;
  displayName: string;
  phone: string;
  subtitle: string;
}

export async function resolvePayeeTarget(
  dbAdmin: any,
  rawQuery: string
): Promise<ResolvedPayeeTarget> {
  const raw = String(rawQuery || '').trim();
  const cleanLower = raw.toLowerCase();
  const { digits, phoneVariants } = buildSettlementPhoneVariants(raw);

  if (!dbAdmin || !raw) {
    return {
      kind: 'bill',
      targetUid: null,
      vendorId: null,
      displayName: raw || 'Bili / Malipo',
      phone: '',
      subtitle: 'Bili ya Huduma',
    };
  }

  // 1. Check matching vendor by phone or name/id
  try {
    const vendorsSnap = await dbAdmin.collection('vendors').limit(80).get();
    for (const d of vendorsSnap.docs || []) {
      const v = d.data() || {};
      const vPhones = [
        v.phoneNumber,
        v.socialLinks?.whatsapp,
        v.ownerInfo?.whatsapp,
        v.ownerInfo?.phone,
      ]
        .filter(Boolean)
        .map((p: any) => String(p).replace(/\D/g, '').slice(-9));

      const phoneMatch = digits.length >= 9 && vPhones.includes(digits.slice(-9));
      const idMatch = d.id.toLowerCase() === cleanLower;
      const nameMatch =
        cleanLower.length >= 3 &&
        String(v.businessName || '').toLowerCase().includes(cleanLower);

      if (phoneMatch || idMatch || nameMatch) {
        const contactPhone =
          v.socialLinks?.whatsapp ||
          v.ownerInfo?.whatsapp ||
          v.phoneNumber ||
          v.ownerInfo?.phone ||
          '';
        return {
          kind: 'vendor',
          targetUid: v.ownerUid || d.id,
          vendorId: d.id,
          displayName: v.businessName || 'Mgahawa / Duka',
          phone: contactPhone,
          subtitle: `Biashara (${v.category || 'mgahawa'})`,
        };
      }
    }
  } catch {}

  // 2. Check matching driver/rider or user by phone, licensePlate, or displayName
  try {
    if (phoneVariants.length > 0) {
      for (const field of ['phone', 'phoneNumber', 'normalizedPhone']) {
        try {
          const uSnap = await dbAdmin
            .collection('users')
            .where(field, 'in', phoneVariants.slice(0, 10))
            .limit(3)
            .get();
          if (!uSnap.empty) {
            const matchedDoc = uSnap.docs[0];
            const u = matchedDoc.data() || {};
            const isDriver = u.role === 'rider' || u.role === 'driver' || Boolean(u.driverType);
            return {
              kind: isDriver ? 'driver' : 'vendor',
              targetUid: matchedDoc.id,
              vendorId: null,
              displayName: u.displayName || u.fullName || u.businessName || raw,
              phone: u.phoneNumber || u.phone || raw,
              subtitle: isDriver
                ? `Dereva (${u.driverType || 'taxi'}${u.licensePlate ? ` • ${u.licensePlate}` : ''})`
                : `Akaunti ya PapoPay`,
            };
          }
        } catch {}
      }
    }

    const usersSnap = await dbAdmin.collection('users').limit(100).get();
    for (const d of usersSnap.docs || []) {
      const u = d.data() || {};
      const name = String(u.displayName || u.fullName || '').toLowerCase();
      const plate = String(u.licensePlate || '').toLowerCase();
      if (
        cleanLower.length >= 3 &&
        ((name && name.includes(cleanLower)) || (plate && plate === cleanLower))
      ) {
        const isDriver = u.role === 'rider' || u.role === 'driver' || Boolean(u.driverType);
        return {
          kind: isDriver ? 'driver' : 'vendor',
          targetUid: d.id,
          vendorId: null,
          displayName: u.displayName || u.fullName || raw,
          phone: u.phoneNumber || u.phone || '',
          subtitle: isDriver
            ? `Dereva (${u.driverType || 'taxi'}${u.licensePlate ? ` • ${u.licensePlate}` : ''})`
            : `Akaunti ya PapoPay`,
        };
      }
    }
  } catch {}

  return {
    kind: 'bill',
    targetUid: null,
    vendorId: null,
    displayName: raw,
    phone: digits.length >= 9 ? `+255${digits.slice(-9)}` : '',
    subtitle: 'Bili / Mpokeaji Nje ya Orodha',
  };
}

export interface SettlementOutcome {
  settled: boolean;
  alreadySettled?: boolean;
  purpose: string;
  amount: number;
  payerUid?: string;
  payerPhone?: string;
  newPayerBalance?: number;
  payeeUid?: string;
  payeeName?: string;
  payeePhone?: string;
  payeeKind?: string;
}

const inFlightSettlements = new Set<string>();

/**
 * Settles wallet balances idempotently once a Mongike order is confirmed paid.
 * Safe to invoke from webhook, simulated timer, or notification hook.
 */
export async function settlePaidMongikeOrder(
  dbAdmin: any,
  params: { targetId: string; targetType?: 'orders' | 'rides'; amount?: number; gatewayRef?: string; callerIdToken?: string }
): Promise<SettlementOutcome | null> {
  const { targetId, targetType = 'orders', amount, gatewayRef, callerIdToken } = params;
  if (!dbAdmin || !targetId) return null;

  const lockKey = `${targetType}:${targetId}`;
  if (inFlightSettlements.has(lockKey)) {
    return null;
  }
  inFlightSettlements.add(lockKey);

  try {
    let docSnap = await dbAdmin.collection(targetType).doc(String(targetId)).get().catch(() => null);
    let rec = docSnap?.exists ? docSnap.data() || {} : null;
    if (!rec && callerIdToken) {
      const restOrder = await firestoreRestGetDoc(targetType, String(targetId), callerIdToken).catch(() => null);
      if (restOrder) {
        rec = restOrder;
        syncInMemoryFirestoreDoc(targetType, String(targetId), restOrder, true);
      }
    }
    if (!rec) return null;

    const purpose = String(rec.paymentPurpose || rec.orderType || '');
    const paidAmount = Math.max(
      0,
      Math.round(Number(amount || rec.totalAmount || rec.total || rec.fare || 0))
    );

    if (rec.walletSettled === true) {
      return {
        settled: false,
        alreadySettled: true,
        purpose: purpose || 'standard',
        amount: paidAmount,
        payerUid: rec.payerUid || rec.uid,
        payerPhone: rec.customerPhone || rec.buyerPhone,
        newPayerBalance: rec.newWalletBalance,
        payeeUid: rec.payeeUid,
        payeeName: rec.payeeName,
        payeePhone: rec.payeePhone,
        payeeKind: rec.payeeKind,
      };
    }

    if (paidAmount <= 0) {
      return { settled: false, purpose: purpose || 'standard', amount: 0 };
    }

    // 1. WALLET TOP-UP (Deposit into PapoWallet via Mongike USSD or Lipa Namba 5656565)
    if (purpose === 'wallet_topup') {
      const userRec = await findOrEnsureWalletUser(dbAdmin, {
        uid: rec.payerUid || rec.uid || rec.customerId,
        phone: rec.customerPhone || rec.buyerPhone || rec.customerInfo?.phone,
        displayName: rec.customerName || rec.customerInfo?.name,
        createIfMissing: true,
        callerIdToken,
      });

      if (!userRec) {
        return { settled: false, purpose, amount: paidAmount };
      }

      const creditPrincipal = Math.max(
        0,
        Math.round(
          Number(
            rec.amount && rec.platformFee !== undefined && Number(rec.amount) > 0
              ? rec.amount
              : paidAmount
          )
        )
      );
      const currentBal = Number(userRec.data?.walletBalance || 0);
      const currentPts = Number(userRec.data?.points || 0);
      const earnedPts = Math.floor(creditPrincipal / 1000) * 5;
      const newBalance = currentBal + creditPrincipal;
      const prevActivatedTotal = Number(userRec.data?.activationDepositedTotalTzs || 0);
      const nextActivatedTotal = prevActivatedTotal + creditPrincipal;
      const shouldActivate =
        creditPrincipal >= 10500 ||
        paidAmount >= 10500 ||
        nextActivatedTotal >= 10500 ||
        userRec.data?.walletActivated === true;
      const nowIso = new Date().toISOString();

      const userUpdatePayload = cleanUndefined({
        walletBalance: newBalance,
        points: currentPts + earnedPts,
        activationDepositedTotalTzs: nextActivatedTotal,
        ...(shouldActivate
          ? {
              walletActivated: true,
              walletActivatedAt: userRec.data?.walletActivatedAt || nowIso,
              activationMethod: userRec.data?.activationMethod || String(rec.paymentMethod || 'lipanamba'),
            }
          : {}),
        updatedAt: nowIso,
      });
      await dbAdmin.collection('users').doc(userRec.uid).set(userUpdatePayload, { merge: true });
      if (callerIdToken && !isFirebaseAdminSdkReady()) {
        await firestoreRestSetDoc('users', userRec.uid, userUpdatePayload, callerIdToken, true).catch(() => false);
      }

      const depRef = gatewayRef || rec.bookingCode || rec.lipaNambaRef || targetId;
      const payDocId = `PAY-DEP-${targetId}`;
      const payPayload = cleanUndefined({
        uid: userRec.uid,
        phone: rec.customerPhone || rec.buyerPhone || userRec.data?.phone || '',
        title: `Weka Pesa PapoWallet (${String(rec.paymentMethod || 'Lipa Namba 5656565').toUpperCase()})`,
        subtitle: `${String(rec.paymentMethod || 'MONGIKE').toUpperCase()} • COMPLETED`,
        amount: creditPrincipal,
        type: 'credit',
        txType: 'WALLET_DEPOSIT',
        category: 'topup',
        status: 'completed',
        refCode: depRef,
        orderId: targetId,
        paymentMethod: String(rec.paymentMethod || 'Mobile Money Deposit').toUpperCase(),
        createdAt: new Date().toISOString(),
        createdAtMs: Date.now(),
      });
      await Promise.allSettled([
        dbAdmin.collection('payments').doc(payDocId).set(payPayload, { merge: true }),
        ...(callerIdToken && !isFirebaseAdminSdkReady()
          ? [firestoreRestSetDoc('payments', payDocId, payPayload, callerIdToken, true)]
          : []),
        dbAdmin.collection('wallet_transactions').doc(`DEP-${targetId}`).set(
          cleanUndefined({
            id: `DEP-${targetId}`,
            transactionId: depRef,
            refCode: depRef,
            ownerUid: userRec.uid,
            type: 'WALLET_DEPOSIT',
            typeLabel: 'Wallet Deposit',
            direction: 'credit',
            amount: paidAmount,
            fee: 0,
            totalAmount: paidAmount,
            status: 'completed',
            paymentMethod: String(rec.paymentMethod || 'Mobile Money Deposit').toUpperCase(),
            senderName: rec.customerPhone || 'Mobile Money Deposit',
            recipientUid: userRec.uid,
            recipientName: userRec.data?.displayName || 'PapoWallet',
            title: `Wallet Deposit (${String(rec.paymentMethod || 'Mongike').toUpperCase()})`,
            subtitle: `${depRef} • COMPLETED`,
            currency: 'TZS',
            createdAt: new Date().toISOString(),
            createdAtMs: Date.now(),
          }),
          { merge: true }
        ),
      ]);

      const settledOrderPayload = cleanUndefined({
        walletSettled: true,
        walletSettledAt: new Date().toISOString(),
        payerUid: userRec.uid,
        newWalletBalance: newBalance,
        status: 'completed',
        paymentStatus: 'paid',
        gatewayRef: gatewayRef || rec.gatewayRef || null,
      });
      await dbAdmin.collection(targetType).doc(String(targetId)).set(settledOrderPayload, { merge: true });
      if (callerIdToken && !isFirebaseAdminSdkReady()) {
        await firestoreRestSetDoc(targetType, String(targetId), settledOrderPayload, callerIdToken, true).catch(() => false);
      }

      return {
        settled: true,
        purpose,
        amount: paidAmount,
        payerUid: userRec.uid,
        payerPhone: rec.customerPhone || userRec.data?.phone || '',
        newPayerBalance: newBalance,
      };
    }

    // 2. PAPOPAY MERCHANT / DRIVER / BILL PAYMENT via Mongike
    if (purpose === 'pay_vendor' || purpose === 'pay_driver' || purpose === 'pay_bill') {
      const payeeUid = rec.payeeUid ? String(rec.payeeUid) : null;
      if (payeeUid) {
        const payeeSnap = await dbAdmin.collection('users').doc(payeeUid).get().catch(() => null);
        if (payeeSnap?.exists) {
          const payeeData = payeeSnap.data() || {};
          const payeeBal = Number(payeeData.walletBalance || 0);
          const nextPayeeBal = payeeBal + paidAmount;
          const prevEarnings = Number(payeeData.totalEarnings || 0);
          await dbAdmin.collection('users').doc(payeeUid).set(
            cleanUndefined({
              walletBalance: nextPayeeBal,
              ...(purpose === 'pay_driver' ? { totalEarnings: prevEarnings + paidAmount } : {}),
              updatedAt: new Date().toISOString(),
            }),
            { merge: true }
          );
        }

        await dbAdmin.collection('payments').add(
          cleanUndefined({
            uid: payeeUid,
            phone: rec.payeePhone || '',
            title: `Malipo Kutoka kwa ${rec.customerName || rec.customerPhone || 'Mteja'}`,
            subtitle: `PAPOPAY MONGIKE • COMPLETED`,
            amount: paidAmount,
            type: 'credit',
            category: purpose === 'pay_driver' ? 'service' : 'restaurant',
            status: 'completed',
            refCode: gatewayRef || rec.bookingCode || targetId,
            orderId: targetId,
            createdAt: new Date().toISOString(),
            createdAtMs: Date.now(),
          })
        );
      }

      if (rec.payerUid || rec.customerPhone) {
        const payerRec = await findOrEnsureWalletUser(dbAdmin, {
          uid: rec.payerUid,
          phone: rec.customerPhone,
          createIfMissing: false,
        });
        if (payerRec) {
          await dbAdmin.collection('payments').add(
            cleanUndefined({
              uid: payerRec.uid,
              phone: rec.customerPhone || '',
              title: `Malipo kwenda ${rec.payeeName || rec.deliveryAddress || 'PapoPay'}`,
              subtitle: `MONGIKE MOBILE MONEY • COMPLETED`,
              amount: paidAmount,
              type: 'debit',
              category: purpose === 'pay_driver' ? 'transit' : 'restaurant',
              status: 'completed',
              refCode: gatewayRef || rec.bookingCode || targetId,
              orderId: targetId,
              createdAt: new Date().toISOString(),
              createdAtMs: Date.now(),
            })
          );
        }
      }

      await dbAdmin.collection(targetType).doc(String(targetId)).set(
        cleanUndefined({
          walletSettled: true,
          walletSettledAt: new Date().toISOString(),
          status: 'completed',
          paymentStatus: 'paid',
          gatewayRef: gatewayRef || rec.gatewayRef || null,
        }),
        { merge: true }
      );

      return {
        settled: true,
        purpose,
        amount: paidAmount,
        payerUid: rec.payerUid,
        payerPhone: rec.customerPhone,
        payeeUid: payeeUid || undefined,
        payeeName: rec.payeeName || rec.deliveryAddress,
        payeePhone: rec.payeePhone,
        payeeKind: rec.payeeKind,
      };
    }

    return { settled: false, purpose: purpose || 'standard', amount: paidAmount };
  } catch (err) {
    console.warn('[PapoWallet Settlement] Error:', err);
    return null;
  } finally {
    inFlightSettlements.delete(lockKey);
  }
}

/**
 * Pays a driver, restaurant, or bill directly from payer's existing PapoWallet balance.
 */
export async function executeDirectPapoWalletPayment(
  dbAdmin: any,
  params: {
    payerUid: string;
    payerPhone: string;
    payerName: string;
    amount: number;
    payee: ResolvedPayeeTarget;
    bookingCode: string;
    orderId: string;
  }
): Promise<{
  ok: boolean;
  reason?: string;
  newPayerBalance?: number;
}> {
  const { payerUid, payerPhone, payerName, amount, payee, bookingCode, orderId } = params;
  if (!dbAdmin || !payerUid || amount <= 0) {
    return { ok: false, reason: 'Taarifa za muamala hazijakamilika.' };
  }

  const payerSnap = await dbAdmin.collection('users').doc(payerUid).get().catch(() => null);
  if (!payerSnap?.exists) {
    return { ok: false, reason: 'Akaunti ya PapoWallet haikupatikana.' };
  }
  const payerData = payerSnap.data() || {};
  const currentBal = Number(payerData.walletBalance || 0);
  if (currentBal < amount) {
    return {
      ok: false,
      reason: `Salio la PapoWallet halitoshi (Una TZS ${currentBal.toLocaleString()}, unahitaji TZS ${amount.toLocaleString()}).`,
    };
  }

  const nextPayerBal = currentBal - amount;
  await dbAdmin.collection('users').doc(payerUid).set(
    cleanUndefined({
      walletBalance: nextPayerBal,
      updatedAt: new Date().toISOString(),
    }),
    { merge: true }
  );

  // Credit payee if internal vendor/driver
  if (payee.targetUid && payee.targetUid !== payerUid) {
    const payeeSnap = await dbAdmin.collection('users').doc(payee.targetUid).get().catch(() => null);
    if (payeeSnap?.exists) {
      const pd = payeeSnap.data() || {};
      const nextPayeeBal = Number(pd.walletBalance || 0) + amount;
      await dbAdmin.collection('users').doc(payee.targetUid).set(
        cleanUndefined({
          walletBalance: nextPayeeBal,
          ...(payee.kind === 'driver' ? { totalEarnings: Number(pd.totalEarnings || 0) + amount } : {}),
          updatedAt: new Date().toISOString(),
        }),
        { merge: true }
      );
    }

    await dbAdmin.collection('payments').add(
      cleanUndefined({
        uid: payee.targetUid,
        phone: payee.phone || '',
        title: `Malipo ya PapoWallet kutoka ${payerName || payerPhone}`,
        subtitle: `PAPOWALLET INSTANT • COMPLETED`,
        amount,
        type: 'credit',
        category: payee.kind === 'driver' ? 'service' : 'restaurant',
        status: 'completed',
        refCode: bookingCode,
        orderId,
        createdAt: new Date().toISOString(),
        createdAtMs: Date.now(),
      })
    );
  }

  await dbAdmin.collection('payments').add(
    cleanUndefined({
      uid: payerUid,
      phone: payerPhone,
      title: `Malipo kwenda ${payee.displayName}`,
      subtitle: `PAPOWALLET INSTANT • COMPLETED`,
      amount,
      type: 'debit',
      category: payee.kind === 'driver' ? 'transit' : payee.kind === 'vendor' ? 'restaurant' : 'bill',
      status: 'completed',
      refCode: bookingCode,
      orderId,
      createdAt: new Date().toISOString(),
      createdAtMs: Date.now(),
    })
  );

  await dbAdmin.collection('orders').doc(orderId).set(
    cleanUndefined({
      paymentStatus: 'paid',
      paymentMethod: 'papowallet',
      paymentProvider: 'papowallet',
      walletSettled: true,
      walletSettledAt: new Date().toISOString(),
      status: 'completed',
      newWalletBalance: nextPayerBal,
      updatedAt: new Date().toISOString(),
    }),
    { merge: true }
  );

  return { ok: true, newPayerBalance: nextPayerBal };
}

/**
 * Resolves a P2P recipient by @username, PapoPay Wallet ID (e.g. PP4225358), or phone number.
 * Never fabricates phantom accounts for @username or Wallet ID queries, and validates exact phone match.
 */
export async function resolveP2PRecipient(
  dbAdmin: any,
  rawRecipient: string,
  options?: { allowAutoCreateForPhone?: boolean }
): Promise<{
  uid: string | null;
  displayName: string;
  phone: string;
  walletId?: string;
  username?: string | null;
  photoURL?: string | null;
  verified?: boolean;
}> {
  const clean = String(rawRecipient || '').trim();
  const compact = clean.replace(/\s+/g, '');
  const { digits, phoneVariants } = buildSettlementPhoneVariants(clean);
  const tzPrefixes = ['61', '62', '65', '67', '68', '69', '71', '73', '74', '75', '76', '77', '78', '79'];

  if (dbAdmin && clean) {
    const looksLikeWalletId = /^PP\d{6,}$/i.test(compact);
    const looksLikePhone = /^\+?\d[\d\s-]{7,}$/.test(clean) && !compact.startsWith('@');

    // 1. Try @username lookup first
    if (compact.startsWith('@') || (!looksLikeWalletId && !looksLikePhone && /^[a-zA-Z0-9_]{3,24}$/.test(compact))) {
      const unameLower = compact.replace(/^@+/, '').toLowerCase();
      try {
        const idxSnap = await dbAdmin.collection('usernames').doc(unameLower).get();
        if (idxSnap?.exists && idxSnap.data()?.uid) {
          const uSnap = await dbAdmin.collection('users').doc(String(idxSnap.data().uid)).get();
          if (uSnap?.exists) {
            const d = uSnap.data() || {};
            return {
              uid: uSnap.id,
              displayName: d.displayName || d.fullName || `@${unameLower}`,
              phone: d.phoneNumber || d.phone || '',
              walletId: d.walletId || undefined,
              username: `@${unameLower}`,
              photoURL: d.photoURL || null,
              verified: true,
            };
          }
        }
      } catch {}
      try {
        const uQuery = await dbAdmin.collection('users').where('usernameLower', '==', unameLower).limit(2).get();
        if (!uQuery.empty) {
          const docSnap = uQuery.docs[0];
          const d = docSnap.data() || {};
          return {
            uid: docSnap.id,
            displayName: d.displayName || d.fullName || `@${unameLower}`,
            phone: d.phoneNumber || d.phone || '',
            walletId: d.walletId || undefined,
            username: `@${unameLower}`,
            photoURL: d.photoURL || null,
            verified: true,
          };
        }
      } catch {}
      if (compact.startsWith('@') || /[a-zA-Z_]/.test(compact)) {
        return { uid: null, displayName: clean, phone: '' };
      }
    }

    // 2. Try matching by walletId (wallet_ids index + case-insensitive users query + PPxxxxxxx prefix suffix lookup)
    const upperWallet = compact.toUpperCase();
    if (looksLikeWalletId || (!looksLikePhone && /^[A-Z0-9]{6,16}$/i.test(compact))) {
      try {
        const widIdx = await dbAdmin.collection('wallet_ids').doc(upperWallet).get();
        if (widIdx?.exists && widIdx.data()?.uid) {
          const uSnap = await dbAdmin.collection('users').doc(String(widIdx.data().uid)).get();
          if (uSnap?.exists) {
            const d = uSnap.data() || {};
            return {
              uid: uSnap.id,
              displayName: d.displayName || d.fullName || d.name || `Wallet ${upperWallet}`,
              phone: d.phoneNumber || d.phone || '',
              walletId: upperWallet,
              username: d.username ? `@${String(d.username).replace(/^@+/, '')}` : null,
              photoURL: d.photoURL || null,
              verified: true,
            };
          }
        }
      } catch {}

      try {
        const wVariants = Array.from(new Set([upperWallet, compact, upperWallet.toLowerCase()]));
        const wSnap = await dbAdmin.collection('users').where('walletId', 'in', wVariants).limit(3).get();
        if (!wSnap.empty) {
          const docSnap = wSnap.docs[0];
          const d = docSnap.data() || {};
          return {
            uid: docSnap.id,
            displayName: d.displayName || d.fullName || d.name || `Wallet ${upperWallet}`,
            phone: d.phoneNumber || d.phone || '',
            walletId: upperWallet,
            username: d.username ? `@${String(d.username).replace(/^@+/, '')}` : null,
            photoURL: d.photoURL || null,
            verified: true,
          };
        }
      } catch {}

      const ppMatch = upperWallet.match(/^PP(\d{7})$/);
      if (ppMatch) {
        const last7 = ppMatch[1];
        const normPhones = tzPrefixes.map((p) => `255${p}${last7}`);
        const plusPhones = tzPrefixes.map((p) => `+255${p}${last7}`);
        const foundMap = new Map<string, any>();

        for (const [field, vals] of [
          ['normalizedPhone', normPhones.slice(0, 10)],
          ['normalizedPhone', normPhones.slice(10)],
          ['phoneNumber', plusPhones.slice(0, 10)],
          ['phoneNumber', plusPhones.slice(10)],
        ] as Array<[string, string[]]>) {
          if (vals.length === 0) continue;
          try {
            const snap = await dbAdmin.collection('users').where(field, 'in', vals).limit(5).get();
            for (const docItem of snap.docs || []) {
              if (!foundMap.has(docItem.id)) foundMap.set(docItem.id, docItem.data() || {});
            }
          } catch {}
        }

        if (foundMap.size === 0) {
          await Promise.all(
            tzPrefixes.flatMap((p) => [
              dbAdmin.collection('users').doc(`meta-whatsapp-255${p}${last7}`).get().then((s: any) => {
                if (s?.exists) foundMap.set(s.id, s.data() || {});
              }).catch(() => {}),
              dbAdmin.collection('users').doc(`meta-whatsapp-0${p}${last7}`).get().then((s: any) => {
                if (s?.exists) foundMap.set(s.id, s.data() || {});
              }).catch(() => {}),
            ])
          );
        }

        if (foundMap.size > 0) {
          const [uidFound, dFound] = Array.from(foundMap.entries()).sort(
            (a, b) => Number(b[1]?.walletBalance || 0) - Number(a[1]?.walletBalance || 0)
          )[0];
          await Promise.allSettled([
            dbAdmin.collection('users').doc(uidFound).set({ walletId: upperWallet }, { merge: true }),
            dbAdmin.collection('wallet_ids').doc(upperWallet).set(
              { uid: uidFound, walletId: upperWallet, updatedAt: new Date().toISOString() },
              { merge: true }
            ),
          ]);
          return {
            uid: uidFound,
            displayName: dFound.displayName || dFound.fullName || dFound.name || `Wallet ${upperWallet}`,
            phone: dFound.phoneNumber || dFound.phone || '',
            walletId: upperWallet,
            username: dFound.username ? `@${String(dFound.username).replace(/^@+/, '')}` : null,
            photoURL: dFound.photoURL || null,
            verified: true,
          };
        }
      }

      if (looksLikeWalletId) {
        return { uid: null, displayName: upperWallet, phone: '' };
      }
    }

    // 3. Strictly match existing user by exact primary phone (prevents returning wrong user phone!)
    const queryLast9 = digits.length >= 9 ? digits.slice(-9) : '';
    if (queryLast9 && phoneVariants.length > 0) {
      for (const field of ['phoneNumber', 'phone', 'normalizedPhone']) {
        try {
          const snap = await dbAdmin
            .collection('users')
            .where(field, 'in', phoneVariants.slice(0, 10))
            .limit(5)
            .get();
          if (!snap.empty) {
            const exactDoc = (snap.docs || []).find((docItem: any) => {
              const u = docItem.data() || {};
              const primaryLast9 = String(u.phoneNumber || u.phone || '').replace(/\D/g, '').slice(-9);
              const normLast9 = String(u.normalizedPhone || '').replace(/\D/g, '').slice(-9);
              return (primaryLast9 && primaryLast9 === queryLast9) || (!primaryLast9 && normLast9 === queryLast9);
            });
            if (exactDoc) {
              const d = exactDoc.data() || {};
              return {
                uid: exactDoc.id,
                displayName: d.displayName || d.fullName || d.name || clean,
                phone: d.phoneNumber || d.phone || `+255${queryLast9}`,
                walletId: d.walletId || `PP${digits.slice(-7)}`,
                username: d.username ? `@${String(d.username).replace(/^@+/, '')}` : null,
                photoURL: d.photoURL || null,
                verified: true,
              };
            }
          }
        } catch {}
      }

      if (options?.allowAutoCreateForPhone) {
        const ensured = await findOrEnsureWalletUser(dbAdmin, {
          phone: `+255${queryLast9}`,
          displayName: `Mteja ${digits.slice(-4)}`,
          createIfMissing: true,
        });
        if (ensured) {
          return {
            uid: ensured.uid,
            displayName: ensured.data?.displayName || `Mteja ${digits.slice(-4)}`,
            phone: ensured.data?.phone || `+255${queryLast9}`,
            walletId: ensured.data?.walletId,
            username: ensured.data?.username ? `@${ensured.data.username}` : null,
            verified: true,
          };
        }
      }
    }
  }

  return {
    uid: null,
    displayName: clean,
    phone: '',
  };
}

/**
 * Atomic P2P PapoWallet Transfer (0% fee). Debits sender and credits recipient.
 */
export async function executePapoWalletTransfer(
  dbAdmin: any,
  params: {
    payerUid?: string;
    payerPhone: string;
    payerName: string;
    recipientQuery: string;
    amount: number;
    note?: string;
  }
): Promise<{
  ok: boolean;
  reason?: string;
  refCode?: string;
  newPayerBalance?: number;
  recipient?: { uid: string | null; displayName: string; phone: string };
}> {
  const amt = Math.round(Number(params.amount || 0));
  if (!dbAdmin || !Number.isFinite(amt) || amt < 100) {
    return { ok: false, reason: 'Kiasi cha chini cha kutuma ni TZS 100.' };
  }

  const payer = await findOrEnsureWalletUser(dbAdmin, {
    uid: params.payerUid,
    phone: params.payerPhone,
    displayName: params.payerName,
    createIfMissing: false,
  });
  if (!payer) {
    return {
      ok: false,
      reason: 'Akaunti yako ya PapoWallet haijawekewa pesa bado. Weka pesa kwanza kupitia Mongike Push.',
    };
  }

  const recipient = await resolveP2PRecipient(dbAdmin, params.recipientQuery);
  if (!recipient.uid && !recipient.phone) {
    return {
      ok: false,
      reason: 'Hatukuweza kutambua namba ya simu au Wallet ID ya mpokeaji.',
    };
  }
  if (recipient.uid && recipient.uid === payer.uid) {
    return { ok: false, reason: 'Huwezi kujitumia pesa kwako mwenyewe.' };
  }

  const refCode = `PAPO-TRF-${Math.floor(100000 + Math.random() * 900000)}`;
  const nowIso = new Date().toISOString();
  const noteText = String(params.note || 'P2P PapoWallet').trim().slice(0, 120);

  let nextPayerBal = 0;
  try {
    if (typeof dbAdmin.runTransaction === 'function') {
      await dbAdmin.runTransaction(async (tx: any) => {
        const payerRef = dbAdmin.collection('users').doc(payer.uid);
        const recRef = recipient.uid ? dbAdmin.collection('users').doc(recipient.uid) : null;
        const pSnap = await tx.get(payerRef);
        const rSnap = recRef ? await tx.get(recRef) : null;
        const curBal = Number(pSnap.data()?.walletBalance || 0);
        if (curBal < amt) {
          throw new Error(`INSUFFICIENT:${curBal}`);
        }
        nextPayerBal = curBal - amt;
        tx.set(payerRef, { walletBalance: nextPayerBal, updatedAt: nowIso }, { merge: true });

        if (recRef && rSnap) {
          const recBal = Number(rSnap.exists ? rSnap.data()?.walletBalance || 0 : 0);
          tx.set(recRef, { walletBalance: recBal + amt, updatedAt: nowIso }, { merge: true });
        }
      });
    } else {
      const curBal = Number(payer.data?.walletBalance || 0);
      if (curBal < amt) {
        return {
          ok: false,
          reason: `Salio la PapoWallet halitoshi (Una TZS ${curBal.toLocaleString()}, unahitaji TZS ${amt.toLocaleString()}).`,
        };
      }
      nextPayerBal = curBal - amt;
      await dbAdmin.collection('users').doc(payer.uid).set(
        { walletBalance: nextPayerBal, updatedAt: nowIso },
        { merge: true }
      );
      if (recipient.uid) {
        const recSnap = await dbAdmin.collection('users').doc(recipient.uid).get().catch(() => null);
        const recBal = Number(recSnap?.exists ? recSnap.data()?.walletBalance || 0 : 0);
        await dbAdmin.collection('users').doc(recipient.uid).set(
          { walletBalance: recBal + amt, updatedAt: nowIso },
          { merge: true }
        );
      }
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('INSUFFICIENT:')) {
      const bal = Number(msg.split(':')[1] || 0);
      return {
        ok: false,
        reason: `Salio la PapoWallet halitoshi (Una TZS ${bal.toLocaleString()}, unahitaji TZS ${amt.toLocaleString()}).`,
      };
    }
    return { ok: false, reason: 'Hitilafu ya mfumo wakati wa kutuma pesa.' };
  }

  await dbAdmin.collection('payments').add(
    cleanUndefined({
      uid: payer.uid,
      phone: params.payerPhone,
      title: `Tuma Pesa kwa ${recipient.displayName}`,
      subtitle: `PAPO-TO-PAPO (0% ADA) • ${noteText}`,
      amount: amt,
      type: 'debit',
      category: 'transfer',
      status: 'completed',
      refCode,
      createdAt: nowIso,
      createdAtMs: Date.now(),
    })
  );

  if (recipient.uid) {
    await dbAdmin.collection('payments').add(
      cleanUndefined({
        uid: recipient.uid,
        phone: recipient.phone || '',
        title: `Umepokea Pesa kutoka ${params.payerName || params.payerPhone}`,
        subtitle: `PAPO-TO-PAPO (0% ADA) • ${noteText}`,
        amount: amt,
        type: 'credit',
        category: 'transfer',
        status: 'completed',
        refCode,
        createdAt: nowIso,
        createdAtMs: Date.now(),
      })
    );
  }

  return {
    ok: true,
    refCode,
    newPayerBalance: nextPayerBal,
    recipient: {
      uid: recipient.uid,
      displayName: recipient.displayName,
      phone: recipient.phone,
    },
  };
}

/**
 * Generates a Wakala cash-out code (0.2% fee) and atomically deducts from PapoWallet.
 */
export async function executePapoWalletWithdrawal(
  dbAdmin: any,
  params: {
    payerUid?: string;
    phone: string;
    displayName: string;
    amount: number;
    agentName?: string;
  }
): Promise<{
  ok: boolean;
  reason?: string;
  withdrawCode?: string;
  fee?: number;
  totalDebit?: number;
  newBalance?: number;
  refCode?: string;
}> {
  const amt = Math.round(Number(params.amount || 0));
  if (!dbAdmin || !Number.isFinite(amt) || amt < 1000) {
    return { ok: false, reason: 'Kiasi cha chini cha kutoa kwa Wakala ni TZS 1,000.' };
  }

  const userRec = await findOrEnsureWalletUser(dbAdmin, {
    uid: params.payerUid,
    phone: params.phone,
    displayName: params.displayName,
    createIfMissing: false,
  });
  if (!userRec) {
    return { ok: false, reason: 'Akaunti ya PapoWallet haikupatikana au haina salio.' };
  }

  const fee = Math.max(100, Math.round(amt * 0.002));
  const totalDebit = amt + fee;
  const withdrawCode = String(Math.floor(100000 + Math.random() * 900000));
  const refCode = `WTH-${withdrawCode}`;
  const nowIso = new Date().toISOString();
  let newBalance = 0;

  try {
    if (typeof dbAdmin.runTransaction === 'function') {
      await dbAdmin.runTransaction(async (tx: any) => {
        const ref = dbAdmin.collection('users').doc(userRec.uid);
        const snap = await tx.get(ref);
        const curBal = Number(snap.data()?.walletBalance || 0);
        if (curBal < totalDebit) {
          throw new Error(`INSUFFICIENT:${curBal}`);
        }
        newBalance = curBal - totalDebit;
        tx.set(ref, { walletBalance: newBalance, updatedAt: nowIso }, { merge: true });
      });
    } else {
      const curBal = Number(userRec.data?.walletBalance || 0);
      if (curBal < totalDebit) {
        return {
          ok: false,
          reason: `Salio halitoshi kutoa TZS ${amt.toLocaleString()} + Ada TZS ${fee.toLocaleString()} (Una TZS ${curBal.toLocaleString()}).`,
        };
      }
      newBalance = curBal - totalDebit;
      await dbAdmin.collection('users').doc(userRec.uid).set(
        { walletBalance: newBalance, updatedAt: nowIso },
        { merge: true }
      );
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('INSUFFICIENT:')) {
      const bal = Number(msg.split(':')[1] || 0);
      return {
        ok: false,
        reason: `Salio halitoshi kutoa TZS ${amt.toLocaleString()} + Ada TZS ${fee.toLocaleString()} (Una TZS ${bal.toLocaleString()}).`,
      };
    }
    return { ok: false, reason: 'Imeshindwa kuanzisha muamala wa kutoa pesa.' };
  }

  await dbAdmin.collection('payments').add(
    cleanUndefined({
      uid: userRec.uid,
      phone: params.phone,
      title: `Toa Pesa kwa Wakala (${params.agentName || 'PapoPay Wakala'})`,
      subtitle: `MSIMBO: ${withdrawCode} • Ada 0.2% (TZS ${fee.toLocaleString()})`,
      amount: totalDebit,
      type: 'debit',
      category: 'withdraw',
      status: 'completed',
      refCode,
      withdrawCode,
      createdAt: nowIso,
      createdAtMs: Date.now(),
    })
  );

  return { ok: true, withdrawCode, fee, totalDebit, newBalance, refCode };
}

/**
 * Fetches PapoWallet balance, PapoPoints, card state, and latest ledger transactions.
 */
export async function getPapoWalletSummaryAndStatement(
  dbAdmin: any,
  phone: string,
  uid?: string,
  callerIdToken?: string
): Promise<{
  found: boolean;
  uid?: string;
  walletId: string;
  walletBalance: number;
  reservedBalance: number;
  points: number;
  updatedAtMs?: number;
  isCardFrozen: boolean;
  displayName?: string;
  username?: string | null;
  hasPinSet?: boolean;
  verified?: boolean;
  hasFaceEnrolled?: boolean;
  hasPalmEnrolled?: boolean;
  hasNidaSet?: boolean;
  walletActivated?: boolean;
  activationDepositedTotalTzs?: number;
  minActivationDepositTzs?: number;
  phone?: string;
  transactions: Array<{
    id: string;
    title: string;
    subtitle: string;
    amount: number;
    fee?: number;
    type: 'credit' | 'debit';
    txType?: string;
    status?: string;
    paymentMethod?: string;
    sender?: string;
    recipient?: string;
    refCode: string;
    createdAtMs: number;
  }>;
}> {
  const digits = String(phone || '').replace(/\D/g, '');
  const linked =
    phone || uid
      ? await findAllLinkedWalletUsers(dbAdmin, { phone, uid, callerIdToken })
      : null;

  if (!linked || !dbAdmin) {
    return {
      found: false,
      walletId: digits.length >= 9 ? `PP${digits.slice(-7)}` : '',
      walletBalance: 0,
      reservedBalance: 0,
      points: 0,
      isCardFrozen: false,
      displayName: undefined,
      username: null,
      hasPinSet: false,
      verified: false,
      hasFaceEnrolled: false,
      hasPalmEnrolled: false,
      hasNidaSet: false,
      walletActivated: false,
      activationDepositedTotalTzs: 0,
      minActivationDepositTzs: 10500,
      phone: digits.length >= 9 ? `+255${digits.slice(-9)}` : undefined,
      transactions: [],
    };
  }

  const primaryUid = linked.primaryUid;
  const primaryData = linked.primaryData || {};
  const linkedUids = linked.linkedUids;
  const allProfiles = Array.from(linked.candidates.values());

  let txs: any[] = [];
  const seenRef = new Set<string>();
  const seenIds = new Set<string>();

  const pushWtDoc = (docId: string, w: any) => {
    if (seenIds.has(`wt:${docId}`)) return;
    seenIds.add(`wt:${docId}`);
    const ms = Number(w.createdAtMs || Date.parse(String(w.createdAt || '')) || 0);
    const refCode = String(w.transactionId || w.refCode || docId.slice(-8).toUpperCase());
    seenRef.add(refCode);
    txs.push({
      id: docId,
      title: String(w.title || w.typeLabel || 'PapoPay Transaction'),
      subtitle: String(w.subtitle || ''),
      amount: Number(w.amount || 0),
      fee: Number(w.fee || 0),
      type: (w.direction === 'credit' ? 'credit' : 'debit') as 'credit' | 'debit',
      txType: String(w.type || ''),
      status: String(w.status || 'completed'),
      paymentMethod: String(w.paymentMethod || 'PapoPay Wallet'),
      sender: String(w.senderName || w.senderUsername || ''),
      recipient: String(w.recipientName || w.recipientUsername || ''),
      refCode,
      createdAtMs: ms,
    });
  };

  const pushPayDoc = (docId: string, p: any) => {
    if (seenIds.has(`pay:${docId}`)) return;
    seenIds.add(`pay:${docId}`);
    const refCode = String(p.refCode || p.txId || docId.slice(-8).toUpperCase());
    if (seenRef.has(refCode)) return;
    seenRef.add(refCode);
    const ms =
      Number(p.createdAtMs || 0) ||
      (typeof p.createdAt?.toMillis === 'function'
        ? p.createdAt.toMillis()
        : Date.parse(String(p.createdAt || '')) || 0);
    const isCredit = p.type === 'credit' || p.operation === 'deposit';
    const derivedTxType =
      p.txType ||
      (p.operation === 'deposit' || p.category === 'topup'
        ? 'WALLET_DEPOSIT'
        : p.operation === 'withdraw' || p.category === 'withdraw'
        ? 'MOBILE_MONEY_WITHDRAWAL'
        : isCredit
        ? 'MONEY_RECEIVED'
        : 'MONEY_SENT');
    txs.push({
      id: docId,
      title: String(p.title || p.typeLabel || 'Muamala wa PapoPay'),
      subtitle: String(
        p.subtitle || (p.wakalaName ? `${p.wakalaName} • ${p.securityMethod || 'Wakala'}` : '')
      ),
      amount: Number(p.amount || 0),
      fee: Number(p.fee || 0),
      type: (isCredit ? 'credit' : 'debit') as 'credit' | 'debit',
      txType: String(derivedTxType),
      status: String(p.status || 'completed'),
      paymentMethod: String(p.paymentMethod || p.securityMethod || 'PapoPay Wallet'),
      sender: String(p.senderName || ''),
      recipient: String(p.recipientName || ''),
      refCode,
      createdAtMs: ms,
    });
  };

  for (const targetId of linkedUids) {
    try {
      const wtSnap = await dbAdmin
        .collection('wallet_transactions')
        .where('ownerUid', '==', targetId)
        .limit(30)
        .get();
      for (const d of wtSnap.docs || []) {
        pushWtDoc(d.id, d.data() || {});
      }
    } catch {}

    try {
      const pSnap = await dbAdmin
        .collection('payments')
        .where('uid', '==', targetId)
        .limit(30)
        .get();
      for (const d of pSnap.docs || []) {
        pushPayDoc(d.id, d.data() || {});
      }
    } catch {}
  }

  // Also include Wakala / POS payments matched strictly by customer's normalized phone (last 9 digits)
  const summaryPhoneDigits = String(linked.discoveredPhone || phone || '').replace(/\D/g, '');
  if (summaryPhoneDigits.length >= 9) {
    const last9 = summaryPhoneDigits.slice(-9);
    const normVariants = Array.from(new Set([`0${last9}`, `255${last9}`, `+255${last9}`]));
    try {
      const pPhoneSnap = await dbAdmin
        .collection('payments')
        .where('normalizedPhone', 'in', normVariants)
        .limit(30)
        .get();
      for (const d of pPhoneSnap.docs || []) {
        const pd = d.data() || {};
        const stored9 = String(pd.normalizedPhone || pd.customerPhone || '').replace(/\D/g, '').slice(-9);
        if (stored9 === last9) {
          pushPayDoc(d.id, pd);
        }
      }
    } catch {}
  }

  if (callerIdToken && uid) {
    try {
      const [restWt, restPay] = await Promise.all([
        firestoreRestRunQuery('wallet_transactions', 'ownerUid', 'EQUAL', uid, callerIdToken, 30),
        firestoreRestRunQuery('payments', 'uid', 'EQUAL', uid, callerIdToken, 30),
      ]);
      for (const row of restWt) pushWtDoc(row.id, row.data);
      for (const row of restPay) pushPayDoc(row.id, row.data);
    } catch {}
  }

  txs = txs.sort((a: any, b: any) => b.createdAtMs - a.createdAtMs).slice(0, 40);

  const resolvedPhone = String(
    primaryData?.phoneNumber ||
      primaryData?.phone ||
      linked.discoveredPhone ||
      allProfiles.find((p) => p?.phoneNumber || p?.phone)?.phoneNumber ||
      allProfiles.find((p) => p?.phone)?.phone ||
      phone ||
      ''
  ).trim();
  const userPhoneDigits = resolvedPhone.replace(/\D/g, '');
  const idSourceDigits = userPhoneDigits.length >= 9 ? userPhoneDigits : digits;
  const derivedWalletId = String(
    primaryData?.walletId ||
      allProfiles.find((p) => p?.walletId)?.walletId ||
      (idSourceDigits.length >= 9
        ? `PP${idSourceDigits.slice(-7)}`
        : `PP${primaryUid.slice(-7).toUpperCase()}`)
  ).toUpperCase();

  if (!primaryData?.walletId) {
    Promise.allSettled([
      dbAdmin.collection('users').doc(primaryUid).set({ walletId: derivedWalletId }, { merge: true }),
      dbAdmin.collection('wallet_ids').doc(derivedWalletId).set(
        { uid: primaryUid, walletId: derivedWalletId, updatedAt: new Date().toISOString() },
        { merge: true }
      ),
    ]).catch(() => {});
  }

  const mergedUsername =
    primaryData?.username || allProfiles.find((p) => p?.username)?.username || null;
  const mergedUsernameLower =
    primaryData?.usernameLower || allProfiles.find((p) => p?.usernameLower)?.usernameLower || null;
  const hasDocPin = allProfiles.some((p) =>
    Boolean(p?.walletPinHash || p?.walletPin || p?.pin)
  );
  const vaultPin = !hasDocPin
    ? lookupPinInVault({
        uid: primaryUid,
        linkedUids: linked.linkedUids,
        phone: resolvedPhone || linked.discoveredPhone || undefined,
      })
    : null;
  if (vaultPin) {
    dbAdmin
      .collection('users')
      .doc(primaryUid)
      .set(
        {
          walletPinHash: vaultPin.walletPinHash,
          walletPinSalt: vaultPin.walletPinSalt,
          pinUpdatedAt: vaultPin.pinUpdatedAt,
        },
        { merge: true }
      )
      .catch(() => {});
    flushPersistentLedgerStoreNow();
  }
  const mergedHasPin = Boolean(hasDocPin || vaultPin);
  const mergedVerified = allProfiles.some((p) =>
    Boolean(p?.kycVerified || p?.nidaNumber || p?.hasFaceEnrolled || p?.hasPalmEnrolled)
  );

  const mergedHasFace = allProfiles.some((p) =>
    Boolean(p?.hasFaceEnrolled || p?.encryptedFaceBundle || p?.faceDescriptor || (Array.isArray(p?.faceTemplates) && p.faceTemplates.length > 0))
  );
  const mergedHasPalm = allProfiles.some((p) =>
    Boolean(p?.hasPalmEnrolled || p?.encryptedPalmBundle || p?.palmDescriptor || (Array.isArray(p?.palmTemplates) && p.palmTemplates.length > 0))
  );
  const mergedHasNida = allProfiles.some((p) =>
    Boolean(p?.nidaNumber && String(p.nidaNumber).replace(/\D/g, '').length >= 20)
  );
  const mergedActivationTotal = allProfiles.reduce(
    (sum, p) => Math.max(sum, Number(p?.activationDepositedTotalTzs || 0)),
    0
  );
  const mergedWalletActivated =
    allProfiles.some((p) => p?.walletActivated === true || Number(p?.activationDepositedTotalTzs || 0) >= 10500) ||
    linked.totalWalletBalance >= 10500 ||
    linked.totalReservedBalance > 0;

  const nonStubProfiles = Array.from(linked.candidates.entries())
    .filter(([id]) => !id.startsWith('meta-whatsapp-') && !id.startsWith('web-') && !id.startsWith('face_'))
    .map(([, p]) => p);
  const resolvedDisplayName = pickBestCustomerName(
    ...nonStubProfiles.flatMap((p) => [p?.displayName, p?.fullName]),
    primaryData?.displayName,
    primaryData?.fullName,
    ...allProfiles.flatMap((p) => [p?.displayName, p?.fullName])
  );

  return {
    found: true,
    uid: primaryUid,
    walletId: derivedWalletId,
    walletBalance: linked.totalWalletBalance,
    reservedBalance: linked.totalReservedBalance,
    points: linked.totalPoints,
    updatedAtMs: linked.latestUpdatedAtMs || undefined,
    isCardFrozen: Boolean(primaryData?.virtualCardFrozen),
    displayName: resolvedDisplayName,
    username: mergedUsername
      ? `@${String(mergedUsername).replace(/^@+/, '')}`
      : mergedUsernameLower
      ? `@${mergedUsernameLower}`
      : null,
    hasPinSet: mergedHasPin,
    verified: mergedVerified,
    hasFaceEnrolled: mergedHasFace,
    hasPalmEnrolled: mergedHasPalm,
    hasNidaSet: mergedHasNida,
    walletActivated: mergedWalletActivated,
    activationDepositedTotalTzs: mergedActivationTotal,
    minActivationDepositTzs: 10500,
    phone:
      resolvedPhone ||
      (idSourceDigits.length >= 9 ? `+255${idSourceDigits.slice(-9)}` : undefined),
    transactions: txs,
  };
}

/**
 * Freezes or unfreezes user's PapoPay Virtual Mastercard.
 */
export async function toggleVirtualMastercardFreeze(
  dbAdmin: any,
  phone: string,
  freeze: boolean
): Promise<{ ok: boolean; isCardFrozen: boolean }> {
  const userRec = await findOrEnsureWalletUser(dbAdmin, { phone, createIfMissing: true });
  if (!userRec || !dbAdmin) return { ok: false, isCardFrozen: freeze };
  await dbAdmin.collection('users').doc(userRec.uid).set(
    { virtualCardFrozen: freeze, updatedAt: new Date().toISOString() },
    { merge: true }
  );
  return { ok: true, isCardFrozen: freeze };
}

/**
 * Tops up a Student NFC Card from parent's PapoWallet.
 */
export async function topUpStudentNfcCardFromWallet(
  dbAdmin: any,
  params: {
    phone: string;
    studentNameOrCard: string;
    amount: number;
  }
): Promise<{
  ok: boolean;
  reason?: string;
  studentName?: string;
  cardNumber?: string;
  newWalletBalance?: number;
  refCode?: string;
}> {
  const amt = Math.round(Number(params.amount || 0));
  if (!dbAdmin || !Number.isFinite(amt) || amt < 500) {
    return { ok: false, reason: 'Kiasi cha chini cha kuongeza kadi ya mwanafunzi ni TZS 500.' };
  }

  const userRec = await findOrEnsureWalletUser(dbAdmin, { phone: params.phone, createIfMissing: false });
  if (!userRec) {
    return { ok: false, reason: 'Akaunti ya PapoWallet haikupatikana. Weka salio kwanza.' };
  }

  const refCode = `STD-${Math.floor(100000 + Math.random() * 900000)}`;
  const nowIso = new Date().toISOString();
  let newWalletBalance = 0;

  try {
    if (typeof dbAdmin.runTransaction === 'function') {
      await dbAdmin.runTransaction(async (tx: any) => {
        const ref = dbAdmin.collection('users').doc(userRec.uid);
        const snap = await tx.get(ref);
        const curBal = Number(snap.data()?.walletBalance || 0);
        if (curBal < amt) {
          throw new Error(`INSUFFICIENT:${curBal}`);
        }
        newWalletBalance = curBal - amt;
        const existingCards: any[] = Array.isArray(snap.data()?.studentCards) ? snap.data().studentCards : [];
        const needle = params.studentNameOrCard.trim().toLowerCase();
        let matched = false;
        const updatedCards = existingCards.map((c: any) => {
          if (
            !matched &&
            (String(c.cardNumber || '').toLowerCase().includes(needle) ||
              String(c.studentName || '').toLowerCase().includes(needle))
          ) {
            matched = true;
            return { ...c, balance: Number(c.balance || 0) + amt };
          }
          return c;
        });
        if (!matched) {
          updatedCards.push({
            id: `std_${Date.now()}`,
            studentName: params.studentNameOrCard.trim(),
            cardNumber: /^TZ-STD-/i.test(params.studentNameOrCard.trim())
              ? params.studentNameOrCard.trim().toUpperCase()
              : `TZ-STD-${Math.floor(10000 + Math.random() * 89999)}`,
            balance: amt,
          });
        }
        tx.set(ref, { walletBalance: newWalletBalance, studentCards: updatedCards, updatedAt: nowIso }, { merge: true });
      });
    } else {
      const curBal = Number(userRec.data?.walletBalance || 0);
      if (curBal < amt) {
        return { ok: false, reason: `Salio la PapoWallet halitoshi (Una TZS ${curBal.toLocaleString()}).` };
      }
      newWalletBalance = curBal - amt;
      await dbAdmin.collection('users').doc(userRec.uid).set(
        { walletBalance: newWalletBalance, updatedAt: nowIso },
        { merge: true }
      );
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('INSUFFICIENT:')) {
      const bal = Number(msg.split(':')[1] || 0);
      return { ok: false, reason: `Salio la PapoWallet halitoshi (Una TZS ${bal.toLocaleString()}).` };
    }
    return { ok: false, reason: 'Hitilafu wakati wa kuongeza salio la kadi.' };
  }

  await dbAdmin.collection('payments').add(
    cleanUndefined({
      uid: userRec.uid,
      phone: params.phone,
      title: `Salio Kadi ya Mwanafunzi (${params.studentNameOrCard})`,
      subtitle: `STUDENT NFC CARD • COMPLETED`,
      amount: amt,
      type: 'debit',
      category: 'student',
      status: 'completed',
      refCode,
      createdAt: nowIso,
      createdAtMs: Date.now(),
    })
  );

  return {
    ok: true,
    studentName: params.studentNameOrCard.trim(),
    cardNumber: refCode,
    newWalletBalance,
    refCode,
  };
}

export interface BulkTransferItemInput {
  recipientQuery: string;
  amount: number;
  note?: string;
}

export interface BulkTransferResolvedItem {
  uid: string | null;
  displayName: string;
  phone: string;
  walletId?: string;
  amount: number;
}

/**
 * Atomic Multi-Recipient (Bulk) PapoWallet P2P Transfer (0% fee).
 * Validates all recipients, verifies full batch balance inside one transaction,
 * deducts total once from sender, and credits every recipient atomically.
 */
export async function executePapoWalletBulkTransfer(
  dbAdmin: any,
  params: {
    payerUid?: string;
    payerPhone: string;
    payerName: string;
    items: BulkTransferItemInput[];
    note?: string;
  }
): Promise<{
  ok: boolean;
  reason?: string;
  batchRefCode?: string;
  totalAmount?: number;
  newPayerBalance?: number;
  recipients?: BulkTransferResolvedItem[];
}> {
  const rawItems = Array.isArray(params.items) ? params.items : [];
  if (!dbAdmin || rawItems.length === 0) {
    return { ok: false, reason: 'Hakuna mpokeaji yeyote aliyechaguliwa.' };
  }
  if (rawItems.length > 20) {
    return { ok: false, reason: 'Kikomo cha kutuma kwa pamoja ni wapokeaji 20 kwa mkupuo mmoja.' };
  }

  const normalizedItems = rawItems.map((it) => ({
    recipientQuery: String(it.recipientQuery || '').trim(),
    amount: Math.round(Number(it.amount || 0)),
  }));

  for (const it of normalizedItems) {
    if (!it.recipientQuery) {
      return { ok: false, reason: 'Kuna namba ya mpokeaji isiyo sahihi.' };
    }
    if (!Number.isFinite(it.amount) || it.amount < 100) {
      return {
        ok: false,
        reason: `Kiasi cha chini kwa kila mpokeaji (${it.recipientQuery}) ni TZS 100.`,
      };
    }
  }

  const payer = await findOrEnsureWalletUser(dbAdmin, {
    uid: params.payerUid,
    phone: params.payerPhone,
    displayName: params.payerName,
    createIfMissing: false,
  });
  if (!payer) {
    return {
      ok: false,
      reason: 'Akaunti yako ya PapoWallet haijawekewa pesa bado. Weka pesa kwanza kupitia Mongike Push.',
    };
  }

  const resolved: BulkTransferResolvedItem[] = [];
  for (const it of normalizedItems) {
    const rec = await resolveP2PRecipient(dbAdmin, it.recipientQuery);
    if (!rec.uid && !rec.phone) {
      return {
        ok: false,
        reason: `Hatukuweza kutambua namba ya simu au Wallet ID: ${it.recipientQuery}`,
      };
    }
    if (rec.uid && rec.uid === payer.uid) {
      return {
        ok: false,
        reason: `Huwezi kujumuisha namba yako mwenyewe (${it.recipientQuery}) katika malipo ya wengi.`,
      };
    }
    resolved.push({
      uid: rec.uid,
      displayName: rec.displayName,
      phone: rec.phone,
      walletId: rec.walletId,
      amount: it.amount,
    });
  }

  const totalAmount = resolved.reduce((sum, r) => sum + r.amount, 0);
  const batchRefCode = `PAPO-BULK-${Math.floor(100000 + Math.random() * 900000)}`;
  const nowIso = new Date().toISOString();
  const noteText = String(params.note || 'Bulk P2P PapoWallet').trim().slice(0, 120);
  let nextPayerBal = 0;

  const creditByUid = new Map<string, number>();
  for (const r of resolved) {
    if (r.uid) {
      creditByUid.set(r.uid, (creditByUid.get(r.uid) || 0) + r.amount);
    }
  }

  try {
    if (typeof dbAdmin.runTransaction === 'function') {
      await dbAdmin.runTransaction(async (tx: any) => {
        const payerRef = dbAdmin.collection('users').doc(payer.uid);
        const pSnap = await tx.get(payerRef);
        const curBal = Number(pSnap.data()?.walletBalance || 0);
        if (curBal < totalAmount) {
          throw new Error(`INSUFFICIENT:${curBal}`);
        }

        // Perform all recipient reads before any writes (Firestore transaction requirement)
        const recEntries = Array.from(creditByUid.entries());
        const recSnaps = await Promise.all(
          recEntries.map(([uid]) => tx.get(dbAdmin.collection('users').doc(uid)))
        );

        nextPayerBal = curBal - totalAmount;
        tx.set(payerRef, { walletBalance: nextPayerBal, updatedAt: nowIso }, { merge: true });

        recEntries.forEach(([uid, addAmt], idx) => {
          const rSnap = recSnaps[idx];
          const recBal = Number(rSnap?.exists ? rSnap.data()?.walletBalance || 0 : 0);
          tx.set(
            dbAdmin.collection('users').doc(uid),
            { walletBalance: recBal + addAmt, updatedAt: nowIso },
            { merge: true }
          );
        });
      });
    } else {
      const curBal = Number(payer.data?.walletBalance || 0);
      if (curBal < totalAmount) {
        return {
          ok: false,
          reason: `Salio la PapoWallet halitoshi (Una TZS ${curBal.toLocaleString()}, jumla ya wote ni TZS ${totalAmount.toLocaleString()}).`,
        };
      }
      nextPayerBal = curBal - totalAmount;
      await dbAdmin.collection('users').doc(payer.uid).set(
        { walletBalance: nextPayerBal, updatedAt: nowIso },
        { merge: true }
      );
      for (const [uid, addAmt] of creditByUid.entries()) {
        const recSnap = await dbAdmin.collection('users').doc(uid).get().catch(() => null);
        const recBal = Number(recSnap?.exists ? recSnap.data()?.walletBalance || 0 : 0);
        await dbAdmin.collection('users').doc(uid).set(
          { walletBalance: recBal + addAmt, updatedAt: nowIso },
          { merge: true }
        );
      }
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('INSUFFICIENT:')) {
      const bal = Number(msg.split(':')[1] || 0);
      return {
        ok: false,
        reason: `Salio la PapoWallet halitoshi (Una TZS ${bal.toLocaleString()}, jumla inayohitajika ni TZS ${totalAmount.toLocaleString()}).`,
      };
    }
    return { ok: false, reason: 'Hitilafu ya mfumo wakati wa kutuma pesa kwa pamoja.' };
  }

  const nowMs = Date.now();
  await dbAdmin.collection('payments').add(
    cleanUndefined({
      uid: payer.uid,
      phone: params.payerPhone,
      title: `Tuma Pesa Kwa Namba ${resolved.length} Kwa Pamoja`,
      subtitle: `BULK PAPO-TO-PAPO (0% ADA) • ${noteText}`,
      amount: totalAmount,
      type: 'debit',
      category: 'transfer',
      status: 'completed',
      refCode: batchRefCode,
      recipientCount: resolved.length,
      createdAt: nowIso,
      createdAtMs: nowMs,
    })
  );

  await Promise.all(
    resolved.map((r, idx) =>
      r.uid
        ? dbAdmin.collection('payments').add(
            cleanUndefined({
              uid: r.uid,
              phone: r.phone || '',
              title: `Umepokea Pesa kutoka ${params.payerName || params.payerPhone}`,
              subtitle: `BULK PAPO-TO-PAPO (0% ADA) • ${noteText}`,
              amount: r.amount,
              type: 'credit',
              category: 'transfer',
              status: 'completed',
              refCode: `${batchRefCode}-${idx + 1}`,
              batchRefCode,
              createdAt: nowIso,
              createdAtMs: nowMs + idx,
            })
          )
        : Promise.resolve()
    )
  );

  return {
    ok: true,
    batchRefCode,
    totalAmount,
    newPayerBalance: nextPayerBal,
    recipients: resolved,
  };
}

export interface ParsedBulkTransferLine {
  recipientQuery: string;
  amount: number | null;
}

export interface ParsedBulkTransferResult {
  ok: boolean;
  mode?: 'shared_amount' | 'amounts_per_item';
  items?: ParsedBulkTransferLine[];
  errorCode?: 'EMPTY' | 'TOO_MANY' | 'MIXED_AMOUNTS' | 'AMOUNT_TOO_LOW' | 'INVALID_ENTRY';
  message?: string;
}

function isValidTargetToken(raw: string): boolean {
  const compact = String(raw || '').trim().replace(/[\s-]/g, '');
  if (!compact) return false;
  if (/^PP\d{6,}$/i.test(compact)) return true;
  const digits = compact.replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 13;
}

function cleanTargetToken(raw: string): string {
  const compact = String(raw || '').trim().replace(/[\s-]/g, '');
  if (/^PP\d+$/i.test(compact)) return compact.toUpperCase();
  if (compact.startsWith('+')) return `+${compact.slice(1).replace(/\D/g, '')}`;
  return compact.replace(/\D/g, '');
}

/**
 * Parses WhatsApp bulk-transfer text into structured recipient queries & optional per-recipient amounts.
 * Supports:
 *  - Shared amount list: "0712345678, 0755111222, 0688999000" or newline/space separated
 *  - Per-recipient amounts: "0712345678 10000\n0755111222: 15,000/=\n0688999000 - 5000"
 */
export function parseBulkTransferInput(rawText: string): ParsedBulkTransferResult {
  const text = String(rawText || '').trim();
  if (!text) {
    return { ok: false, errorCode: 'EMPTY', message: 'Andika angalau namba moja ya simu au Wallet ID.' };
  }

  // Split by newlines or semicolons first, then commas only when NOT inside a formatted number like 10,000
  const rawSegments = text
    .split(/[\n;]+/)
    .flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed) return [];
      // Split on commas separating recipients, while preserving thousands separators like 15,000 or 1,500,000
      return trimmed.split(/,(?=\s|\+|PP\d|\d{4,})|,(?!\d{3}\b)/i);
    })
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawSegments.length === 0) {
    return { ok: false, errorCode: 'EMPTY', message: 'Andika angalau namba moja ya simu au Wallet ID.' };
  }

  const parsedItems: ParsedBulkTransferLine[] = [];

  for (const seg of rawSegments) {
    // Strip trailing currency markers like TZS, Tsh, /=
    const cleanedSeg = seg.replace(/\s*(?:\/=|tzs|tsh)\s*$/i, '').trim();

    // Case A: Explicit separator (: or =) between recipient and amount
    const explicitSep = cleanedSeg.match(/^(.+?)\s*[:=]\s*(\d[\d,]*)$/);
    if (explicitSep) {
      const targetPart = explicitSep[1].trim();
      const amt = parseInt(explicitSep[2].replace(/,/g, ''), 10);
      if (!isValidTargetToken(targetPart)) {
        return {
          ok: false,
          errorCode: 'INVALID_ENTRY',
          message: `Namba "${targetPart}" si sahihi. Tumia mfano: 0712345678 10000`,
        };
      }
      if (!Number.isFinite(amt) || amt < 100) {
        return {
          ok: false,
          errorCode: 'AMOUNT_TOO_LOW',
          message: `Kiasi cha chini kwa "${targetPart}" ni TZS 100.`,
        };
      }
      parsedItems.push({ recipientQuery: cleanTargetToken(targetPart), amount: amt });
      continue;
    }

    // Case B: Whitespace or dash-separated tokens on one line
    const tokens = cleanedSeg.split(/\s+/).filter(Boolean);

    // Check if the segment is multiple standalone phone numbers separated by spaces:
    // e.g. "0712345678 0755111222 0688999000"
    if (
      tokens.length >= 2 &&
      tokens.every((t) => {
        const d = t.replace(/\D/g, '');
        return (/^(?:0\d{9}|255\d{9})$/.test(d) || /^PP\d{6,}$/i.test(t));
      })
    ) {
      for (const t of tokens) {
        parsedItems.push({ recipientQuery: cleanTargetToken(t), amount: null });
      }
      continue;
    }

    // Check if trailing token is an amount (with optional '-' separator right before it)
    const dashOrSpaceAmt = cleanedSeg.match(/^(\+?\d[\d\s-]{5,15}?|PP\d{6,})\s*(?:-\s*|\s+)(\d[\d,]*)$/i);
    if (dashOrSpaceAmt) {
      const targetPart = dashOrSpaceAmt[1].trim();
      const amtToken = dashOrSpaceAmt[2].replace(/,/g, '');
      const targetDigits = targetPart.replace(/\D/g, '');

      // Avoid mis-parsing a spaced phone number like "0712 345 678" where targetDigits is < 9
      const looksLikePhoneWithAmount =
        (/^PP\d{6,}$/i.test(targetPart.replace(/\s+/g, '')) ||
          (targetDigits.length >= 9 && targetDigits.length <= 12) ||
          (targetDigits.length >= 6 && cleanedSeg.includes(' - ')));

      if (looksLikePhoneWithAmount) {
        const amt = parseInt(amtToken, 10);
        if (!Number.isFinite(amt) || amt < 100) {
          return {
            ok: false,
            errorCode: 'AMOUNT_TOO_LOW',
            message: `Kiasi cha chini kwa "${targetPart}" ni TZS 100.`,
          };
        }
        parsedItems.push({ recipientQuery: cleanTargetToken(targetPart), amount: amt });
        continue;
      }
    }

    // Case C: Single target without amount (supports spaced phone numbers like "+255 712 345 678")
    if (isValidTargetToken(cleanedSeg)) {
      parsedItems.push({ recipientQuery: cleanTargetToken(cleanedSeg), amount: null });
      continue;
    }

    return {
      ok: false,
      errorCode: 'INVALID_ENTRY',
      message: `Hatukuweza kuelewa mstari: "${seg}". Tumia mfano: 0712345678, 0755111222 au 0712345678 10000`,
    };
  }

  if (parsedItems.length === 0) {
    return { ok: false, errorCode: 'EMPTY', message: 'Hakuna namba iliyopatikana.' };
  }

  const withAmount = parsedItems.filter((it) => it.amount !== null);
  const withoutAmount = parsedItems.filter((it) => it.amount === null);

  if (withAmount.length > 0 && withoutAmount.length > 0) {
    return {
      ok: false,
      errorCode: 'MIXED_AMOUNTS',
      message:
        'Baadhi ya namba zina kiasi na nyingine hazina. Weka kiasi kwenye kila mstari, au tuma namba pekee ili uingize kiasi sawa kwa wote.',
    };
  }

  // Deduplicate identical recipients in shared_amount mode to prevent accidental double-pay
  let finalItems = parsedItems;
  if (withoutAmount.length > 0) {
    const seen = new Set<string>();
    const canonKey = (q: string) => {
      const upper = q.trim().toUpperCase();
      if (/^PP\d+$/.test(upper)) return upper;
      const d = upper.replace(/\D/g, '');
      if (d.length >= 9 && (d.startsWith('0') || d.startsWith('255'))) {
        return `TZ:${d.slice(-9)}`;
      }
      return d || upper;
    };
    finalItems = parsedItems.filter((it) => {
      const k = canonKey(it.recipientQuery);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  if (finalItems.length > 20) {
    return {
      ok: false,
      errorCode: 'TOO_MANY',
      message: `Umeweka wapokeaji ${finalItems.length}. Kikomo ni wapokeaji 20 kwa mkupuo mmoja.`,
    };
  }

  return {
    ok: true,
    mode: withAmount.length > 0 ? 'amounts_per_item' : 'shared_amount',
    items: finalItems,
  };
}

export interface TanzaniaBankOption {
  id: string;
  name: string;
  shortCode: string;
  description: string;
}

export const TANZANIA_BANKS: TanzaniaBankOption[] = [
  { id: 'CRDB', name: 'CRDB Bank', shortCode: 'CRDB', description: 'Tuma kwenda akaunti ya CRDB' },
  { id: 'NMB', name: 'NMB Bank', shortCode: 'NMB', description: 'Tuma kwenda akaunti ya NMB' },
  { id: 'NBC', name: 'NBC Bank', shortCode: 'NBC', description: 'Tuma kwenda akaunti ya NBC' },
  { id: 'PBZ', name: 'PBZ Bank', shortCode: 'PBZ', description: 'People’s Bank of Zanzibar' },
  { id: 'STANBIC', name: 'Stanbic Bank', shortCode: 'STANBIC', description: 'Tuma kwenda Stanbic Bank' },
  { id: 'ABSA', name: 'ABSA Bank Tanzania', shortCode: 'ABSA', description: 'Tuma kwenda ABSA Bank' },
  { id: 'EXIM', name: 'Exim Bank Tanzania', shortCode: 'EXIM', description: 'Tuma kwenda Exim Bank' },
  { id: 'TCB', name: 'TCB (Postal Bank)', shortCode: 'TCB', description: 'Tanzania Commercial Bank' },
  { id: 'KCB', name: 'KCB / Equity / Azania', shortCode: 'KCB', description: 'KCB, Equity au Azania Bank' },
];

export async function executeQueuedExternalTransfer(
  dbAdmin: any,
  params: {
    payerUid?: string;
    payerPhone: string;
    payerName: string;
    destinationType: 'mobile_money' | 'bank';
    destinationName: string; // e.g. 'M-Pesa', 'Mixx by Yas', 'CRDB Bank'
    accountOrPhone: string;
    recipientName: string;
    amount: number;
    fee: number;
    note?: string;
  }
): Promise<{
  ok: boolean;
  reason?: string;
  insufficientBalance?: boolean;
  currentBalance?: number;
  refCode?: string;
  fee?: number;
  totalDebit?: number;
  newBalance?: number;
}> {
  const amt = Math.round(Number(params.amount || 0));
  const fee = Math.max(0, Math.round(Number(params.fee || 0)));
  const totalDebit = amt + fee;
  if (!dbAdmin || !Number.isFinite(amt) || amt < 1000) {
    return { ok: false, reason: 'Kiasi cha chini cha kutuma nje ya PapoWallet ni TZS 1,000.' };
  }

  const payer = await findOrEnsureWalletUser(dbAdmin, {
    uid: params.payerUid,
    phone: params.payerPhone,
    displayName: params.payerName,
    createIfMissing: false,
  });
  if (!payer) {
    return {
      ok: false,
      insufficientBalance: true,
      currentBalance: 0,
      reason: 'Akaunti yako ya PapoWallet haina salio. Weka pesa kwanza kupitia Mongike Push au Lipa Namba.',
    };
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const refCode = params.destinationType === 'bank' ? `BANK-${code}` : `MOMO-${code}`;
  const nowIso = new Date().toISOString();
  let newBalance = 0;

  try {
    if (typeof dbAdmin.runTransaction === 'function') {
      await dbAdmin.runTransaction(async (tx: any) => {
        const payerRef = dbAdmin.collection('users').doc(payer.uid);
        const snap = await tx.get(payerRef);
        const curBal = Number(snap.data()?.walletBalance || 0);
        if (curBal < totalDebit) {
          throw new Error(`INSUFFICIENT:${curBal}`);
        }
        newBalance = curBal - totalDebit;
        tx.set(payerRef, { walletBalance: newBalance, updatedAt: nowIso }, { merge: true });
      });
    } else {
      const curBal = Number(payer.data?.walletBalance || 0);
      if (curBal < totalDebit) {
        return {
          ok: false,
          insufficientBalance: true,
          currentBalance: curBal,
          reason: `Salio la PapoWallet halitoshi (Una TZS ${curBal.toLocaleString()}, unahitaji TZS ${totalDebit.toLocaleString()}).`,
        };
      }
      newBalance = curBal - totalDebit;
      await dbAdmin.collection('users').doc(payer.uid).set(
        { walletBalance: newBalance, updatedAt: nowIso },
        { merge: true }
      );
    }
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('INSUFFICIENT:')) {
      const bal = Number(msg.split(':')[1] || 0);
      return {
        ok: false,
        insufficientBalance: true,
        currentBalance: bal,
        reason: `Salio la PapoWallet halitoshi (Una TZS ${bal.toLocaleString()}, unahitaji TZS ${totalDebit.toLocaleString()}).`,
      };
    }
    return { ok: false, reason: 'Imeshindwa kuhakiki salio la PapoWallet.' };
  }

  await Promise.allSettled([
    dbAdmin.collection('disbursements').doc(refCode).set(
      cleanUndefined({
        reference: refCode,
        provider: params.destinationType === 'bank' ? 'bank_queue' : 'mobile_queue',
        channel: params.destinationType,
        network: params.destinationName,
        bankName: params.destinationType === 'bank' ? params.destinationName : undefined,
        accountNumber: params.destinationType === 'bank' ? params.accountOrPhone : undefined,
        recipientPhone: params.destinationType === 'mobile_money' ? params.accountOrPhone : undefined,
        recipientName: params.recipientName,
        payerUid: payer.uid,
        payerPhone: params.payerPhone,
        payerName: params.payerName,
        amount: amt,
        fee,
        totalDebit,
        note: params.note || undefined,
        refundedOnFailure: false,
        status: 'pending_admin',
        createdAt: nowIso,
        updatedAt: nowIso,
      }),
      { merge: true }
    ),
    dbAdmin.collection('payments').add(
      cleanUndefined({
        uid: payer.uid,
        phone: params.payerPhone,
        recipientAccount: params.accountOrPhone,
        recipientName: params.recipientName,
        title:
          params.destinationType === 'bank'
            ? `Tuma Benki: ${params.destinationName} (${params.accountOrPhone})`
            : `Tuma Simu: ${params.destinationName} (${params.accountOrPhone})`,
        subtitle: `${refCode} • ${params.recipientName} • Ada TZS ${fee.toLocaleString()}`,
        amount: totalDebit,
        type: 'debit',
        category: params.destinationType === 'bank' ? 'bank_transfer' : 'transfer',
        status: 'pending',
        refCode,
        createdAt: nowIso,
        createdAtMs: Date.now(),
      })
    ),
  ]);

  return {
    ok: true,
    refCode,
    fee,
    totalDebit,
    newBalance,
  };
}
