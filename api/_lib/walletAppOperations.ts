import crypto from 'node:crypto';
import { cleanUndefined } from './getFirestoreDb.js';
import {
  hashSecretPassword,
  normalizeTz9Digits,
  verifySecretPassword,
} from './userAuth.js';
import { assertWalletOnboardingUnlocked, verifyAndConsumePinAttempt } from './walletEngine.js';

const EPHEMERAL_STAFF_SECRET = crypto.randomBytes(32).toString('hex');

function getStaffTokenSecret(): string {
  const s = String(
    process.env.SESSION_SECRET ||
      process.env.PAPOPAY_WA_TOKEN_SECRET ||
      process.env.META_APP_SECRET ||
      process.env.BIOMETRIC_ASSERTION_SECRET ||
      ''
  ).trim();
  return s ? crypto.createHash('sha256').update(`staff-precheck:${s}`).digest('hex') : EPHEMERAL_STAFF_SECRET;
}

function signStaffPrecheckToken(staffDocId: string, digits: string): string {
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = `${staffDocId}.${digits}.${exp}`;
  const sig = crypto.createHmac('sha256', getStaffTokenSecret()).update(payload).digest('hex').slice(0, 32);
  return `${payload}.${sig}`;
}

function verifyStaffPrecheckToken(token: string, expectedStaffDocId?: string): { valid: boolean; staffDocId?: string; digits?: string } {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 4) return { valid: false };
  const [staffDocId, digits, expStr, sigHex] = parts;
  if (!staffDocId || !digits) return { valid: false };
  if (expectedStaffDocId && staffDocId !== expectedStaffDocId) return { valid: false };
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return { valid: false };
  const expected = crypto
    .createHmac('sha256', getStaffTokenSecret())
    .update(`${staffDocId}.${digits}.${expStr}`)
    .digest('hex')
    .slice(0, 32);
  const a = Buffer.from(sigHex, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  return { valid: true, staffDocId, digits };
}

function sanitizeStaffDocForClient(docId: string, data: any) {
  const { password: _p, passwordHash: _ph, passwordSalt: _ps, ...safe } = data || {};
  return {
    id: docId,
    ...safe,
    hasPasswordSet: Boolean(data?.passwordHash || data?.password),
  };
}

function buildPhoneSearchVariants(rawPhone: string): string[] {
  const clean = String(rawPhone || '').trim();
  const digits = clean.replace(/\D/g, '');
  const last9 = normalizeTz9Digits(digits);
  return Array.from(
    new Set(
      [
        clean,
        digits,
        last9 ? `0${last9}` : '',
        last9 ? `255${last9}` : '',
        last9 ? `+255${last9}` : '',
      ].filter(Boolean)
    )
  );
}

async function findStaffDocByPhone(dbAdmin: any, phone: string): Promise<{ id: string; data: any } | null> {
  if (!dbAdmin) return null;
  const variants = buildPhoneSearchVariants(phone);
  if (variants.length === 0) return null;
  const qSnap = await dbAdmin
    .collection('staff')
    .where('phone', 'in', variants.slice(0, 10))
    .limit(5)
    .get()
    .catch(() => null);
  if (qSnap && !qSnap.empty) {
    const docSnap = qSnap.docs[0];
    return { id: docSnap.id, data: docSnap.data() || {} };
  }
  const qNorm = await dbAdmin
    .collection('staff')
    .where('normalizedPhone', '==', normalizeTz9Digits(phone))
    .limit(3)
    .get()
    .catch(() => null);
  if (qNorm && !qNorm.empty) {
    const docSnap = qNorm.docs[0];
    return { id: docSnap.id, data: docSnap.data() || {} };
  }
  return null;
}

export async function verifyStaffPrecheckServer(
  dbAdmin: any,
  params: { phone: string; password: string }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  staffDocId?: string;
  precheckToken?: string;
  staff?: any;
}> {
  if (!dbAdmin) return { ok: false, statusCode: 503, error: 'Database unavailable.' };
  const phone = String(params.phone || '').trim();
  const pass = String(params.password || '');
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 5 || !pass) {
    return { ok: false, statusCode: 400, error: 'Tafadhali weka namba sahihi ya simu na password.' };
  }

  const found = await findStaffDocByPhone(dbAdmin, phone);
  if (!found) {
    return { ok: false, statusCode: 401, error: 'Samahani, Namba ya simu au Password si sahihi.' };
  }

  const data = found.data;
  let valid = false;
  let needsUpgrade = false;
  if (data.passwordHash && data.passwordSalt) {
    valid = verifySecretPassword(pass, String(data.passwordHash), String(data.passwordSalt));
  } else if (data.password) {
    valid = String(data.password) === pass;
    needsUpgrade = valid;
  }

  if (!valid) {
    return { ok: false, statusCode: 401, error: 'Samahani, Namba ya simu au Password si sahihi.' };
  }

  if (needsUpgrade) {
    const hashed = hashSecretPassword(pass);
    await dbAdmin
      .collection('staff')
      .doc(found.id)
      .set(
        {
          passwordHash: hashed.hash,
          passwordSalt: hashed.salt,
          password: null,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      )
      .catch(() => {});
  }

  return {
    ok: true,
    staffDocId: found.id,
    precheckToken: signStaffPrecheckToken(found.id, digits),
    staff: sanitizeStaffDocForClient(found.id, data),
  };
}

export async function linkStaffUidServer(
  dbAdmin: any,
  params: {
    callerUid: string;
    callerEmail?: string;
    staffDocId?: string;
    precheckToken?: string;
    phone?: string;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; staff?: any }> {
  if (!dbAdmin || !params.callerUid) {
    return { ok: false, statusCode: 400, error: 'Invalid link request.' };
  }

  let targetDocId = '';
  let targetData: any = null;

  if (params.precheckToken) {
    const verified = verifyStaffPrecheckToken(params.precheckToken, params.staffDocId);
    if (!verified.valid || !verified.staffDocId) {
      return { ok: false, statusCode: 403, error: 'Uthibitisho wa Staff umebatilishwa au umeisha muda.' };
    }
    const snap = await dbAdmin.collection('staff').doc(verified.staffDocId).get().catch(() => null);
    if (!snap?.exists) {
      return { ok: false, statusCode: 404, error: 'Staff record not found.' };
    }
    targetDocId = snap.id;
    targetData = snap.data() || {};
    if (targetData.uid && targetData.uid !== params.callerUid) {
      return { ok: false, statusCode: 403, error: 'Akaunti hii tayari imeunganishwa na mtumiaji mwingine.' };
    }
  } else if (params.phone) {
    const cleanPhone = String(params.phone || '').trim();
    const digits = cleanPhone.replace(/\D/g, '');
    const emailLower = String(params.callerEmail || '').toLowerCase();
    // Require Auth email matches staff_${digits}@mabasi.com or same 9 digits so one user can't hijack another staff doc
    const emailDigitsMatch = emailLower === `staff_${digits}@mabasi.com`;
    if (!emailDigitsMatch) {
      return { ok: false, statusCode: 403, error: 'Utambulisho wa Staff haujalingana.' };
    }
    const found = await findStaffDocByPhone(dbAdmin, cleanPhone);
    if (!found) {
      return { ok: false, statusCode: 404, error: 'Hujasajiliwa kama staff wa duka hili.' };
    }
    if (found.data.uid && found.data.uid !== params.callerUid) {
      return { ok: false, statusCode: 403, error: 'Akaunti hii ya staff tayari ina mmiliki mwingine.' };
    }
    targetDocId = found.id;
    targetData = found.data;
  } else {
    return { ok: false, statusCode: 400, error: 'Missing staff link credentials.' };
  }

  await dbAdmin
    .collection('staff')
    .doc(targetDocId)
    .set({ uid: params.callerUid, updatedAt: new Date().toISOString() }, { merge: true });

  return {
    ok: true,
    staff: sanitizeStaffDocForClient(targetDocId, { ...targetData, uid: params.callerUid }),
  };
}

export async function createVendorStaffServer(
  dbAdmin: any,
  params: {
    callerUid: string;
    callerRole: string;
    vendorId: string;
    name: string;
    role: string;
    phone: string;
    branchId?: string;
    password: string;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; staff?: any }> {
  if (!dbAdmin) return { ok: false, statusCode: 503, error: 'Database unavailable.' };
  const vendorId = String(params.vendorId || '').trim();
  const name = String(params.name || '').trim().slice(0, 80);
  const role = String(params.role || 'waiter').trim().slice(0, 40);
  const phone = String(params.phone || '').trim();
  const pass = String(params.password || '');

  if (!vendorId || !name || phone.replace(/\D/g, '').length < 6 || pass.length < 4) {
    return { ok: false, statusCode: 400, error: 'Weka jina, namba ya simu halali, na password ya angalau herufi 4.' };
  }

  const vendorSnap = await dbAdmin.collection('vendors').doc(vendorId).get().catch(() => null);
  if (!vendorSnap?.exists) {
    return { ok: false, statusCode: 404, error: 'Biashara (vendor) haikupatikana.' };
  }
  const vData = vendorSnap.data() || {};
  if (params.callerRole !== 'admin' && vData.ownerUid !== params.callerUid) {
    return { ok: false, statusCode: 403, error: 'Huna ruhusa ya kuongeza mfanyakazi kwenye biashara hii.' };
  }

  const hashed = hashSecretPassword(pass);
  const norm9 = normalizeTz9Digits(phone);
  const payload = cleanUndefined({
    vendorId,
    name,
    role,
    phone,
    normalizedPhone: norm9 || undefined,
    branchId: params.branchId ? String(params.branchId).trim() : null,
    passwordHash: hashed.hash,
    passwordSalt: hashed.salt,
    password: null,
    createdByUid: params.callerUid,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const docRef = await dbAdmin.collection('staff').add(payload);
  return { ok: true, staff: sanitizeStaffDocForClient(docRef.id, payload) };
}

export async function updateVendorStaffPasswordServer(
  dbAdmin: any,
  params: {
    callerUid: string;
    callerRole: string;
    staffId: string;
    newPassword: string;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  if (!dbAdmin) return { ok: false, statusCode: 503, error: 'Database unavailable.' };
  const staffId = String(params.staffId || '').trim();
  const newPass = String(params.newPassword || '');
  if (!staffId || newPass.length < 4) {
    return { ok: false, statusCode: 400, error: 'Password mpya lazima iwe na angalau herufi 4.' };
  }

  const staffSnap = await dbAdmin.collection('staff').doc(staffId).get().catch(() => null);
  if (!staffSnap?.exists) {
    return { ok: false, statusCode: 404, error: 'Mfanyakazi hakupatikana.' };
  }
  const sData = staffSnap.data() || {};
  if (params.callerRole !== 'admin') {
    const vendorSnap = await dbAdmin.collection('vendors').doc(String(sData.vendorId || '')).get().catch(() => null);
    if (!vendorSnap?.exists || vendorSnap.data()?.ownerUid !== params.callerUid) {
      return { ok: false, statusCode: 403, error: 'Huna ruhusa ya kubadili password ya mfanyakazi huyu.' };
    }
  }

  const hashed = hashSecretPassword(newPass);
  await dbAdmin
    .collection('staff')
    .doc(staffId)
    .set(
      {
        passwordHash: hashed.hash,
        passwordSalt: hashed.salt,
        password: null,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

  return { ok: true };
}

export async function executePapoPassSubscription(
  dbAdmin: any,
  params: {
    uid: string;
    planType: 'daily' | 'weekly' | 'monthly';
    paymentMethod?: 'wallet' | 'mobile_money';
    phoneNumber?: string;
    pin?: string;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  orderId?: string;
  requiresPush?: boolean;
  amount?: number;
  newBalance?: number;
  subscription?: { planId: string; planName: string; expiresAt: string; status: 'active' };
}> {
  if (!dbAdmin || !params.uid) return { ok: false, statusCode: 400, error: 'Invalid subscription request.' };

  const plan = params.planType === 'daily' ? 'daily' : params.planType === 'monthly' ? 'monthly' : 'weekly';
  const planMeta =
    plan === 'daily'
      ? { fee: 2000, days: 1, name: 'Kifurushi cha Siku (1 Day Pass)' }
      : plan === 'monthly'
      ? { fee: 32000, days: 30, name: 'Kifurushi cha Mwezi (30 Days Pass)' }
      : { fee: 10000, days: 7, name: 'Kifurushi cha Wiki (7 Days Pass)' };
  const fee = planMeta.fee;
  const days = planMeta.days;
  const method = params.paymentMethod === 'mobile_money' ? 'mobile_money' : 'wallet';

  const now = new Date();
  const expiry = new Date(now.getTime() + days * 86_400_000).toISOString();
  const subscriptionObj = {
    planId: plan,
    planName: planMeta.name,
    expiresAt: expiry,
    status: 'active' as const,
  };

  if (method === 'mobile_money') {
    const orderRef = dbAdmin.collection('orders').doc();
    await orderRef.set(
      cleanUndefined({
        orderId: orderRef.id,
        bookingCode: `PASS-${Math.floor(100000 + Math.random() * 899999)}`,
        payerUid: params.uid,
        customerId: params.uid,
        customerPhone: params.phoneNumber || '',
        totalAmount: fee,
        total: fee,
        paymentPurpose: 'papopass_sub',
        planType: plan,
        planDays: days,
        paymentStatus: 'pending',
        status: 'pending',
        createdAt: now.toISOString(),
        createdAtMs: Date.now(),
      })
    );
    return { ok: true, orderId: orderRef.id, requiresPush: true, amount: fee };
  }

  // Wallet path: enforce PIN if user has PIN set (or always require valid PIN)
  const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, params.uid, String(params.pin || ''));
  if (!pinCheck.ok && pinCheck.code !== 'PIN_NOT_SET') {
    return {
      ok: false,
      statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
      error: pinCheck.error || 'PIN si sahihi.',
    };
  }

  let newBalance = 0;
  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const userRef = dbAdmin.collection('users').doc(params.uid);
      const snap = await tx.get(userRef);
      if (!snap?.exists) throw new Error('USER_NOT_FOUND');
      const data = snap.data() || {};
      const curBal = Number(data.walletBalance || 0);
      if (curBal < fee) throw new Error(`INSUFFICIENT:${curBal}`);
      newBalance = curBal - fee;

      tx.set(
        userRef,
        {
          walletBalance: newBalance,
          papoPassActive: true,
          papoPassPlan: plan,
          papoPassExpiry: expiry,
          subscription: subscriptionObj,
          updatedAt: now.toISOString(),
        },
        { merge: true }
      );
      tx.set(
        dbAdmin.collection('drivers').doc(params.uid),
        {
          papoPassActive: true,
          papoPassPlan: plan,
          papoPassExpiry: expiry,
          subscription: subscriptionObj,
          updatedAt: now.toISOString(),
        },
        { merge: true }
      );

      const txId = `PASS-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      tx.set(dbAdmin.collection('wallet_transactions').doc(txId), {
        id: txId,
        transactionId: txId,
        refCode: txId,
        ownerUid: params.uid,
        type: 'MONEY_SENT',
        typeLabel: 'PapoPass Subscription',
        direction: 'debit',
        amount: fee,
        fee: 0,
        totalAmount: fee,
        status: 'completed',
        title: `PapoPass (${plan === 'weekly' ? 'Wiki' : 'Mwezi'})`,
        subtitle: `Zero-Commission Pass • Hadi ${expiry.slice(0, 10)}`,
        createdAt: now.toISOString(),
        createdAtMs: Date.now(),
      });
    });
      return { ok: true, amount: fee, newBalance, subscription: subscriptionObj };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('INSUFFICIENT:')) {
      return {
        ok: false,
        statusCode: 402,
        error: `Salio halitoshi kulipia PapoPass (Unahitaji TZS ${fee.toLocaleString()}).`,
      };
    }
    return { ok: false, statusCode: 500, error: 'Imeshindikana kukamilisha malipo ya PapoPass.' };
  }
}

export async function executeSaccoJoinServer(
  dbAdmin: any,
  uid: string,
  saccoCode?: string
): Promise<{ ok: boolean; statusCode?: number; error?: string; saccoGroup?: any }> {
  if (!dbAdmin || !uid) return { ok: false, statusCode: 400, error: 'Invalid request.' };
  const cleanCode = String(saccoCode || 'POSTA-884').trim().toUpperCase().slice(0, 32) || 'POSTA-884';
  const groupName = cleanCode.includes('SINZA')
    ? 'Sinza & Mwenge Bajaji Chama'
    : cleanCode.includes('ILALA')
    ? 'Ilala Boda Boda Solidarity'
    : 'Umoja wa Madereva wa Kijiwe';
  const saccoGroup = {
    groupId: `sacco-${cleanCode.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
    groupName,
    branchName: 'Tawi Kuu',
    role: 'member',
    membersCount: 8,
    poolBalance: 65000,
    guaranteeLimit: 25000,
    joinedAt: new Date().toISOString().split('T')[0],
    code: cleanCode,
  };
  const nowIso = new Date().toISOString();
  await Promise.all([
    dbAdmin.collection('users').doc(uid).set(
      {
        saccoMember: true,
        saccoJoinedAt: nowIso,
        saccoGroup,
        updatedAt: nowIso,
      },
      { merge: true }
    ),
    dbAdmin.collection('drivers').doc(uid).set(
      {
        saccoMember: true,
        saccoJoinedAt: nowIso,
        saccoGroup,
        updatedAt: nowIso,
      },
      { merge: true }
    ),
  ]);
  return { ok: true, saccoGroup };
}

export async function executeSaccoContribution(
  dbAdmin: any,
  params: { uid: string; amount: number; pin?: string }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  newBalance?: number;
  newSaccoBalance?: number;
  newLoanLimit?: number;
  saccoGroup?: any;
}> {
  if (!dbAdmin || !params.uid) return { ok: false, statusCode: 400, error: 'Invalid request.' };
  const amt = Math.round(Number(params.amount || 0));
  if (!Number.isFinite(amt) || amt < 1000 || amt > 50_000_000) {
    return { ok: false, statusCode: 400, error: 'Kiasi cha mchango ni kuanzia TZS 1,000.' };
  }

  const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, params.uid, String(params.pin || ''));
  if (!pinCheck.ok && pinCheck.code !== 'PIN_NOT_SET') {
    return {
      ok: false,
      statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
      error: pinCheck.error || 'PIN si sahihi.',
    };
  }

  let newBalance = 0;
  let newSaccoBalance = 0;
  let newLoanLimit = 0;
  let updatedGroup: any = null;

  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const userRef = dbAdmin.collection('users').doc(params.uid);
      const snap = await tx.get(userRef);
      if (!snap?.exists) throw new Error('USER_NOT_FOUND');
      const data = snap.data() || {};
      const curBal = Number(data.walletBalance || 0);
      if (curBal < amt) throw new Error(`INSUFFICIENT:${curBal}`);

      newBalance = curBal - amt;
      newSaccoBalance = Number(data.saccoBalance || 0) + amt;
      newLoanLimit = Math.max(Number(data.saccoLoanLimit || 500000), newSaccoBalance * 3);
      const existingGroup = data.saccoGroup || {
        groupId: 'sacco-posta-1',
        groupName: 'Umoja wa Boda Posta & Kariakoo',
        branchName: 'Kituo cha Mnazi Mmoja',
        role: 'member',
        membersCount: 8,
        poolBalance: 85000,
        guaranteeLimit: 20000,
        joinedAt: new Date().toISOString().split('T')[0],
        code: 'POSTA-884',
      };
      updatedGroup = {
        ...existingGroup,
        poolBalance: Number(existingGroup.poolBalance || 0) + amt,
      };

      tx.set(
        userRef,
        {
          walletBalance: newBalance,
          saccoMember: true,
          saccoBalance: newSaccoBalance,
          saccoLoanLimit: newLoanLimit,
          saccoGroup: updatedGroup,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      tx.set(
        dbAdmin.collection('drivers').doc(params.uid),
        {
          saccoMember: true,
          saccoBalance: newSaccoBalance,
          saccoLoanLimit: newLoanLimit,
          saccoGroup: updatedGroup,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      const txId = `SACCO-${Date.now()}`;
      tx.set(dbAdmin.collection('wallet_transactions').doc(txId), {
        id: txId,
        transactionId: txId,
        refCode: txId,
        ownerUid: params.uid,
        type: 'MONEY_SENT',
        typeLabel: 'Akiba ya Papo SACCO',
        direction: 'debit',
        amount: amt,
        fee: 0,
        totalAmount: amt,
        status: 'completed',
        title: 'Mchango wa Papo SACCO',
        subtitle: `Akiba Mpya: TZS ${newSaccoBalance.toLocaleString()}`,
        createdAt: new Date().toISOString(),
        createdAtMs: Date.now(),
      });
    });

    return { ok: true, newBalance, newSaccoBalance, newLoanLimit, saccoGroup: updatedGroup };
  } catch (err: any) {
    if (String(err?.message || '').startsWith('INSUFFICIENT:')) {
      return { ok: false, statusCode: 402, error: 'Salio lako la Wallet halitoshi kufanya mchango huu.' };
    }
    return { ok: false, statusCode: 500, error: 'Imeshindikana kufanya muamala wa SACCO.' };
  }
}

export async function executeAiOverdraftToggleServer(
  dbAdmin: any,
  uid: string
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  aiOverdraftActive?: boolean;
  aiCreditScore?: any;
  overdraftLimit?: number;
}> {
  if (!dbAdmin || !uid) return { ok: false, statusCode: 400, error: 'Invalid request.' };
  let aiOverdraftActive = false;
  let updatedScore: any = null;
  let overdraftLimit = 30000;

  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const userRef = dbAdmin.collection('users').doc(uid);
      const snap = await tx.get(userRef);
      if (!snap?.exists) throw new Error('USER_NOT_FOUND');
      const data = snap.data() || {};
      const existingScore = data.aiCreditScore || {
        score: 88,
        tier: 'Gold Champion',
        overdraftLimit: 30000,
        usedOverdraft: Number(data.walletBalance || 0) < 0 ? Math.abs(Number(data.walletBalance || 0)) : 0,
        completedTrips: Number(data.totalCompletedTrips || 0),
        acceptanceRate: 98,
        customerRating: Number(data.rating || 4.8),
        repaymentRate: 100,
        enabled: true,
      };
      const curActive = typeof existingScore.enabled === 'boolean' ? existingScore.enabled : Boolean(data.aiOverdraftActive);
      const curBal = Number(data.walletBalance || 0);
      if (curActive && curBal < 0) {
        throw new Error('NEGATIVE_BALANCE_ACTIVE');
      }
      aiOverdraftActive = !curActive;
      overdraftLimit = Math.min(50000, Number(existingScore.overdraftLimit || 30000));
      updatedScore = {
        ...existingScore,
        overdraftLimit,
        enabled: aiOverdraftActive,
      };
      tx.set(
        userRef,
        {
          aiOverdraftActive,
          aiCreditScore: updatedScore,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    });
    return { ok: true, aiOverdraftActive, aiCreditScore: updatedScore, overdraftLimit };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'NEGATIVE_BALANCE_ACTIVE') {
      return { ok: false, statusCode: 400, error: 'Kamilisha salio hasi la overdraft kwanza kabla ya kuizima.' };
    }
    return { ok: false, statusCode: 500, error: 'Imeshindikana kusasisha AI Overdraft.' };
  }
}

export async function executeIncentiveClaimServer(
  dbAdmin: any,
  params: { uid: string; questId: string }
): Promise<{ ok: boolean; statusCode?: number; error?: string; reward?: number; newBalance?: number; newPoints?: number }> {
  if (!dbAdmin || !params.uid || !params.questId) {
    return { ok: false, statusCode: 400, error: 'Invalid quest claim.' };
  }

  const questId = String(params.questId).trim();
  const QUEST_RULES: Record<string, { reward: number; requiredTrips: number; label: string; pointsBonus: number }> = {
    q1: { reward: 5000, requiredTrips: 3, label: 'Safari za Asubuhi', pointsBonus: 50 },
    q2: { reward: 10000, requiredTrips: 10, label: 'Safari 10 za Siku', pointsBonus: 50 },
    q3: { reward: 20000, requiredTrips: 20, label: 'Bingwa wa Wiki', pointsBonus: 50 },
    'quest-morning': { reward: 5000, requiredTrips: 3, label: 'Kikosi cha Asubuhi', pointsBonus: 50 },
    'quest-daily-10': { reward: 20000, requiredTrips: 10, label: 'Bingwa wa Safari 10', pointsBonus: 50 },
    'quest-surge-peak': { reward: 8000, requiredTrips: 4, label: 'Mvua ya Oda (Peak Hour)', pointsBonus: 50 },
    'quest-weekly-champ': { reward: 60000, requiredTrips: 40, label: 'Uaminifu wa Wiki', pointsBonus: 50 },
  };
  const rule = QUEST_RULES[questId];
  if (!rule) {
    return { ok: false, statusCode: 400, error: 'Quest haijulikani kwenye mfumo.' };
  }

  const dayKey = new Date().toISOString().slice(0, 10);
  const claimId = `${params.uid}_${questId}_${dayKey}`;
  let newBalance = 0;
  let newPoints = 0;

  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const claimRef = dbAdmin.collection('incentive_claims').doc(claimId);
      const claimSnap = await tx.get(claimRef);
      if (claimSnap?.exists) {
        throw new Error('ALREADY_CLAIMED');
      }

      const driverRef = dbAdmin.collection('drivers').doc(params.uid);
      const userRef = dbAdmin.collection('users').doc(params.uid);
      const [driverSnap, userSnap] = await Promise.all([tx.get(driverRef), tx.get(userRef)]);
      if (!userSnap?.exists) throw new Error('USER_NOT_FOUND');

      const dData = driverSnap?.exists ? driverSnap.data() || {} : {};
      const uData = userSnap.data() || {};
      const tripsCompleted = Number(
        questId === 'quest-weekly-champ' || questId === 'q3'
          ? Math.max(Number(dData.weeklyTrips || 0), Number(uData.weeklyTrips || 0), Number(dData.todayTrips || 0), Number(uData.todayTrips || 0))
          : Math.max(Number(dData.todayTrips || 0), Number(uData.todayTrips || 0))
      );
      if (tripsCompleted < rule.requiredTrips) {
        throw new Error(`NOT_ELIGIBLE:${tripsCompleted}:${rule.requiredTrips}`);
      }

      const curBal = Number(uData.walletBalance || 0);
      newBalance = curBal + rule.reward;
      newPoints = Number(uData.points || 0) + rule.pointsBonus;

      tx.set(claimRef, {
        uid: params.uid,
        questId,
        dayKey,
        reward: rule.reward,
        createdAt: new Date().toISOString(),
      });
      tx.set(
        userRef,
        {
          walletBalance: newBalance,
          points: newPoints,
          claimedQuests: Array.from(new Set([...(Array.isArray(uData.claimedQuests) ? uData.claimedQuests : []), `${questId}:${dayKey}`])),
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      tx.set(
        dbAdmin.collection('wallet_transactions').doc(`BONUS-${claimId}`),
        {
          id: `BONUS-${claimId}`,
          transactionId: `BONUS-${claimId}`,
          ownerUid: params.uid,
          type: 'MONEY_RECEIVED',
          typeLabel: 'Driver Incentive Bonus',
          direction: 'credit',
          amount: rule.reward,
          fee: 0,
          totalAmount: rule.reward,
          status: 'completed',
          title: `Bonasi: ${rule.label}`,
          subtitle: `Papo Incentives • ${dayKey}`,
          createdAt: new Date().toISOString(),
          createdAtMs: Date.now(),
        }
      );
    });
    return { ok: true, reward: rule.reward, newBalance, newPoints };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'ALREADY_CLAIMED') {
      return { ok: false, statusCode: 409, error: 'Tayari umedai bonasi hii leo.' };
    }
    if (msg.startsWith('NOT_ELIGIBLE:')) {
      return { ok: false, statusCode: 400, error: `Bado hujatimiza idadi ya safari zilizorekodiwa (${rule.requiredTrips}) kudai bonasi hii.` };
    }
    return { ok: false, statusCode: 500, error: 'Imeshindikana kudai bonasi.' };
  }
}

export async function executeDriverRidePaymentServer(
  dbAdmin: any,
  params: {
    callerUid: string;
    rideId: string;
    pin?: string;
    tipAmount?: number;
    tipOnly?: boolean;
    collectionName?: 'rides' | 'stand_pooling_routes';
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; totalPaid?: number; newBalance?: number }> {
  if (!dbAdmin || !params.callerUid || !params.rideId) {
    return { ok: false, statusCode: 400, error: 'Invalid ride payment request.' };
  }
  const tip = Math.max(0, Math.min(200_000, Math.round(Number(params.tipAmount || 0))));
  const tipOnly = Boolean(params.tipOnly);
  if (tipOnly && tip < 100) {
    return { ok: false, statusCode: 400, error: 'Kiasi cha bakshishi hakikubaliki.' };
  }

  const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, params.callerUid, String(params.pin || ''));
  if (!pinCheck.ok && pinCheck.code !== 'PIN_NOT_SET') {
    return {
      ok: false,
      statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
      error: pinCheck.error || 'PIN si sahihi.',
    };
  }

  let totalPaid = 0;
  let newBalance = 0;
  const targetCol = params.collectionName === 'stand_pooling_routes' ? 'stand_pooling_routes' : 'rides';

  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const rideRef = dbAdmin.collection(targetCol).doc(params.rideId);
      const rideSnap = await tx.get(rideRef);
      if (!rideSnap?.exists) throw new Error('RIDE_NOT_FOUND');
      const ride = rideSnap.data() || {};

      if (targetCol === 'rides' && ride.customerUid && ride.customerUid !== params.callerUid && ride.customerId && ride.customerId !== params.callerUid && ride.payerUid !== params.callerUid) {
        throw new Error('NOT_OWNER');
      }
      if (!tipOnly && ride.paymentStatus === 'paid' && ride.walletSettled === true) {
        throw new Error('ALREADY_PAID');
      }

      const fare = tipOnly ? 0 : Math.max(0, Math.round(Number(ride.totalAmount || ride.fare || ride.estimatedFare || 0)));
      if (!tipOnly && fare <= 0) throw new Error('INVALID_FARE');
      totalPaid = fare + tip;

      const payerRef = dbAdmin.collection('users').doc(params.callerUid);
      const payerSnap = await tx.get(payerRef);
      if (!payerSnap?.exists) throw new Error('USER_NOT_FOUND');
      const payerData = payerSnap.data() || {};
      const curBal = Number(payerData.walletBalance || 0);
      if (curBal < totalPaid) throw new Error(`INSUFFICIENT:${curBal}`);

      const driverUid = String(ride.driverUid || ride.driverId || '').trim();
      const driverRef = driverUid ? dbAdmin.collection('users').doc(driverUid) : null;
      const driverSnap = driverRef ? await tx.get(driverRef) : null;

      newBalance = curBal - totalPaid;
      const nowIso = new Date().toISOString();
      const refCode = `${tipOnly ? 'TIP' : 'RIDE-PAY'}-${params.rideId.slice(-8).toUpperCase()}-${Date.now().toString().slice(-4)}`;

      tx.set(payerRef, { walletBalance: newBalance, updatedAt: nowIso }, { merge: true });

      if (driverRef && driverSnap?.exists && driverUid !== params.callerUid) {
        const dData = driverSnap.data() || {};
        const dBal = Number(dData.walletBalance || 0);
        tx.set(
          driverRef,
          {
            walletBalance: dBal + totalPaid,
            totalEarnings: Number(dData.totalEarnings || 0) + totalPaid,
            ...(tip > 0 ? { totalTips: Number(dData.totalTips || 0) + tip } : {}),
            updatedAt: nowIso,
          },
          { merge: true }
        );
        tx.set(dbAdmin.collection('wallet_transactions').doc(`${refCode}-DRV`), {
          id: `${refCode}-DRV`,
          transactionId: refCode,
          ownerUid: driverUid,
          type: 'MONEY_RECEIVED',
          typeLabel: tipOnly ? 'Driver Tip' : 'Ride Payment',
          direction: 'credit',
          amount: totalPaid,
          fee: 0,
          totalAmount: totalPaid,
          status: 'completed',
          title: tipOnly ? `Bakshishi ya Safari #${params.rideId.slice(-6).toUpperCase()}` : `Malipo ya Safari #${params.rideId.slice(-6).toUpperCase()}`,
          subtitle: tipOnly ? 'Bakshishi kutoka kwa abiria' : tip > 0 ? `Nauli TZS ${fare.toLocaleString()} + Tip TZS ${tip.toLocaleString()}` : 'Nauli ya Safari',
          createdAt: nowIso,
          createdAtMs: Date.now(),
        });
      }

      if (!tipOnly) {
        tx.set(
          rideRef,
          {
            paymentStatus: 'paid',
            paymentMethod: 'papowallet',
            walletSettled: true,
            paidAmount: totalPaid,
            tipAmount: tip,
            paidAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }

      tx.set(dbAdmin.collection('wallet_transactions').doc(`${refCode}-USR`), {
        id: `${refCode}-USR`,
        transactionId: refCode,
        ownerUid: params.callerUid,
        type: 'MONEY_SENT',
        typeLabel: tipOnly ? 'Driver Tip' : 'Ride Payment',
        direction: 'debit',
        amount: totalPaid,
        fee: 0,
        totalAmount: totalPaid,
        status: 'completed',
        title: tipOnly ? `Bakshishi kwenda ${ride.driverName || 'Dereva'}` : `Malipo ya Safari kwenda ${ride.driverName || 'Dereva'}`,
        subtitle: tipOnly ? 'Asante kwa dereva' : `${ride.pickupAddress || 'Safari'} -> ${ride.destinationAddress || ''}`,
        createdAt: nowIso,
        createdAtMs: Date.now(),
      });
    });

    return { ok: true, totalPaid, newBalance };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg === 'RIDE_NOT_FOUND') return { ok: false, statusCode: 404, error: 'Safari haikupatikana.' };
    if (msg === 'NOT_OWNER') return { ok: false, statusCode: 403, error: 'Hii si safari yako.' };
    if (msg === 'ALREADY_PAID') return { ok: false, statusCode: 409, error: 'Safari hii tayari imelipiwa.' };
    if (msg.startsWith('INSUFFICIENT:')) return { ok: false, statusCode: 402, error: 'Salio lako la PapoWallet halitoshi.' };
    return { ok: false, statusCode: 500, error: 'Imeshindikana kulipa nauli ya safari.' };
  }
}

export async function executePoiFeePaymentServer(
  dbAdmin: any,
  params: { uid: string; poiName: string; paymentMethod: 'wallet' | 'mobile_money'; phone?: string; pin?: string }
): Promise<{ ok: boolean; statusCode?: number; error?: string; orderId?: string; newBalance?: number }> {
  if (!dbAdmin || !params.uid) return { ok: false, statusCode: 400, error: 'Invalid request.' };
  const POI_FEE = 10000;

  if (params.paymentMethod === 'mobile_money') {
    const ref = dbAdmin.collection('orders').doc();
    await ref.set({
      orderId: ref.id,
      bookingCode: `POI-${Math.floor(100000 + Math.random() * 899999)}`,
      payerUid: params.uid,
      customerPhone: params.phone || '',
      totalAmount: POI_FEE,
      total: POI_FEE,
      paymentPurpose: 'poi_listing',
      poiName: String(params.poiName || 'Business Location').slice(0, 100),
      paymentStatus: 'pending',
      status: 'pending',
      createdAt: new Date().toISOString(),
      createdAtMs: Date.now(),
    });
    return { ok: true, orderId: ref.id };
  }

  const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, params.uid, String(params.pin || ''));
  if (!pinCheck.ok && pinCheck.code !== 'PIN_NOT_SET') {
    return {
      ok: false,
      statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
      error: pinCheck.error || 'PIN si sahihi.',
    };
  }

  let newBalance = 0;
  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const userRef = dbAdmin.collection('users').doc(params.uid);
      const snap = await tx.get(userRef);
      if (!snap?.exists) throw new Error('USER_NOT_FOUND');
      const curBal = Number(snap.data()?.walletBalance || 0);
      if (curBal < POI_FEE) throw new Error(`INSUFFICIENT:${curBal}`);
      newBalance = curBal - POI_FEE;
      tx.set(userRef, { walletBalance: newBalance, updatedAt: new Date().toISOString() }, { merge: true });
      const txId = `POI-${Date.now()}`;
      tx.set(dbAdmin.collection('wallet_transactions').doc(txId), {
        id: txId,
        transactionId: txId,
        ownerUid: params.uid,
        type: 'MONEY_SENT',
        typeLabel: 'Business Location Pin Fee',
        direction: 'debit',
        amount: POI_FEE,
        fee: 0,
        totalAmount: POI_FEE,
        status: 'completed',
        title: `Usajili wa Mahali: ${String(params.poiName || 'Biashara').slice(0, 60)}`,
        subtitle: 'Papo Maps Business Pin',
        createdAt: new Date().toISOString(),
        createdAtMs: Date.now(),
      });
    });
    return { ok: true, newBalance };
  } catch (err: any) {
    if (String(err?.message || '').startsWith('INSUFFICIENT:')) {
      return { ok: false, statusCode: 402, error: 'Salio lako la Wallet halitoshi (TZS 10,000).' };
    }
    return { ok: false, statusCode: 500, error: 'Imeshindikana kulipia ada ya mahali.' };
  }
}

export async function executeDailyCoinsClaimServer(
  dbAdmin: any,
  uid: string
): Promise<{ ok: boolean; statusCode?: number; error?: string; coinsAwarded?: number; newPoints?: number }> {
  if (!dbAdmin || !uid) return { ok: false, statusCode: 400, error: 'Invalid request.' };
  const DAILY_COINS = 25;
  const todayKey = new Date().toISOString().slice(0, 10);
  let newPoints = 0;

  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const userRef = dbAdmin.collection('users').doc(uid);
      const snap = await tx.get(userRef);
      if (!snap?.exists) throw new Error('USER_NOT_FOUND');
      const data = snap.data() || {};
      const lastClaimDate = String(data.lastCoinClaimDate || '');
      if (lastClaimDate === todayKey) {
        throw new Error('ALREADY_CLAIMED');
      }
      newPoints = Number(data.points || 0) + DAILY_COINS;
      tx.set(
        userRef,
        {
          points: newPoints,
          lastCoinClaimDate: todayKey,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
    });
    return { ok: true, coinsAwarded: DAILY_COINS, newPoints };
  } catch (err: any) {
    if (String(err?.message || '') === 'ALREADY_CLAIMED') {
      return { ok: false, statusCode: 409, error: 'Tayari umepokea PapoCoins za leo! Rudi tena kesho.' };
    }
    return { ok: false, statusCode: 500, error: 'Imeshindikana kudai PapoCoins.' };
  }
}

export async function executeOrderCheckoutServer(
  dbAdmin: any,
  params: {
    callerUid: string;
    mode: 'wallet' | 'credit';
    items: Array<{ productId?: string; id?: string; name?: string; price?: number; quantity: number; vendorId?: string }>;
    vendorId: string;
    vendorName?: string;
    deliveryAddress?: string;
    customerName?: string;
    customerPhone?: string;
    deliveryFee?: number;
    couponCode?: string;
    pin?: string;
    idempotencyKey?: string;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  orderId?: string;
  bookingCode?: string;
  totalAmount?: number;
  newBalance?: number;
  newCreditUsed?: number;
}> {
  if (!dbAdmin || !params.callerUid) {
    return { ok: false, statusCode: 400, error: 'Invalid checkout request.' };
  }
  const items = Array.isArray(params.items) ? params.items : [];
  if (items.length === 0 || items.length > 40) {
    return { ok: false, statusCode: 400, error: 'Kikapu hakina bidhaa au kimezidi ukomo.' };
  }

  // Recompute prices strictly from `products` collection when product IDs exist (prevents price tampering)
  let computedSubtotal = 0;
  const verifiedItems: any[] = [];
  for (const it of items) {
    const qty = Math.max(1, Math.min(99, Math.round(Number(it.quantity || 1))));
    const prodId = String(it.productId || it.id || '').trim();
    let unitPrice = Math.max(0, Math.round(Number(it.price || 0)));
    let itemName = String(it.name || 'Bidhaa').trim().slice(0, 80);

    if (prodId) {
      const pSnap = await dbAdmin.collection('products').doc(prodId).get().catch(() => null);
      if (pSnap?.exists) {
        const pData = pSnap.data() || {};
        unitPrice = Math.max(0, Math.round(Number(pData.discountPrice || pData.price || unitPrice)));
        if (pData.name) itemName = String(pData.name).slice(0, 80);
      }
    }
    if (unitPrice <= 0) {
      return { ok: false, statusCode: 400, error: `Bei ya "${itemName}" si sahihi.` };
    }
    computedSubtotal += unitPrice * qty;
    verifiedItems.push({ ...it, productId: prodId || undefined, name: itemName, price: unitPrice, quantity: qty });
  }

  const deliveryFee = Math.max(0, Math.min(100_000, Math.round(Number(params.deliveryFee || 0))));
  let discountAmount = 0;
  if (params.couponCode && params.vendorId) {
    const promoSnap = await dbAdmin
      .collection('promotions')
      .where('vendorId', '==', params.vendorId)
      .where('code', '==', String(params.couponCode).trim().toUpperCase())
      .limit(1)
      .get()
      .catch(() => null);
    if (promoSnap && !promoSnap.empty) {
      const promo = promoSnap.docs[0].data() || {};
      if (promo.active !== false) {
        if (promo.discountType === 'percent') {
          discountAmount = Math.round((computedSubtotal * Number(promo.discountValue || 0)) / 100);
        } else {
          discountAmount = Math.round(Number(promo.discountValue || 0));
        }
      }
    }
  }

  const totalAmount = Math.max(100, computedSubtotal + deliveryFee - Math.min(computedSubtotal, discountAmount));

  // Verify transaction PIN on wallet/credit orders if PIN is set
  const pinCheck = await verifyAndConsumePinAttempt(dbAdmin, params.callerUid, String(params.pin || ''));
  if (!pinCheck.ok && pinCheck.code !== 'PIN_NOT_SET') {
    return {
      ok: false,
      statusCode: pinCheck.code === 'LOCKED' ? 429 : 403,
      error: pinCheck.error || 'PIN si sahihi.',
    };
  }

  const orderId = `ORD-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const bookingCode = `PH-${Math.floor(100000 + Math.random() * 899999)}`;
  let newBalance = 0;
  let newCreditUsed = 0;

  try {
    await dbAdmin.runTransaction(async (tx: any) => {
      const userRef = dbAdmin.collection('users').doc(params.callerUid);
      const userSnap = await tx.get(userRef);
      if (!userSnap?.exists) throw new Error('USER_NOT_FOUND');
      const uData = userSnap.data() || {};
      const unlockCheck = assertWalletOnboardingUnlocked(uData);
      if (!unlockCheck.ok) {
        throw new Error(`WALLET_LOCKED:${unlockCheck.error}`);
      }
      const nowIso = new Date().toISOString();

      if (params.mode === 'wallet') {
        const curBal = Number(uData.walletBalance || 0);
        if (curBal < totalAmount) throw new Error(`INSUFFICIENT:${curBal}`);
        newBalance = curBal - totalAmount;
        const pointsEarned = Math.floor(totalAmount / 1000) * 10;
        tx.set(
          userRef,
          {
            walletBalance: newBalance,
            points: Number(uData.points || 0) + pointsEarned,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      } else {
        const creditLimit = Number(uData.creditLimit || 0);
        const curUsed = Number(uData.creditUsed || 0);
        if (creditLimit <= 0 || curUsed + totalAmount > creditLimit) {
          throw new Error('CREDIT_LIMIT_EXCEEDED');
        }
        newCreditUsed = curUsed + totalAmount;
        tx.set(
          userRef,
          {
            creditUsed: newCreditUsed,
            updatedAt: nowIso,
          },
          { merge: true }
        );
      }

      // Credit vendor wallet if vendor doc has ownerUid
      let vendorOwnerUid = '';
      if (params.vendorId && params.vendorId !== 'papopay-express') {
        const vSnap = await tx.get(dbAdmin.collection('vendors').doc(params.vendorId));
        if (vSnap?.exists) {
          vendorOwnerUid = String(vSnap.data()?.ownerUid || '');
          if (vendorOwnerUid && vendorOwnerUid !== params.callerUid) {
            const vUserRef = dbAdmin.collection('users').doc(vendorOwnerUid);
            const vUserSnap = await tx.get(vUserRef);
            if (vUserSnap?.exists) {
              const vBal = Number(vUserSnap.data()?.walletBalance || 0);
              tx.set(vUserRef, { walletBalance: vBal + totalAmount, updatedAt: nowIso }, { merge: true });
            }
          }
        }
      }

      tx.set(
        dbAdmin.collection('orders').doc(orderId),
        cleanUndefined({
          id: orderId,
          bookingCode,
          vendorId: params.vendorId,
          vendorName: params.vendorName || 'Duka la Papo Hapo',
          customerId: params.callerUid,
          customerUid: params.callerUid,
          customerName: params.customerName || uData.displayName || uData.fullName || 'Mteja',
          customerPhone: params.customerPhone || uData.phone || uData.phoneNumber || '',
          deliveryAddress: params.deliveryAddress || '',
          items: verifiedItems,
          subtotal: computedSubtotal,
          deliveryFee,
          discountAmount,
          totalAmount,
          total: totalAmount,
          paymentMethod: params.mode === 'wallet' ? 'papo_wallet' : 'papo_credit',
          paymentStatus: 'paid',
          walletSettled: true,
          status: 'pending',
          createdAt: nowIso,
          createdAtMs: Date.now(),
        })
      );

      const txId = `${bookingCode}-ORD`;
      tx.set(dbAdmin.collection('wallet_transactions').doc(txId), {
        id: txId,
        transactionId: bookingCode,
        refCode: bookingCode,
        ownerUid: params.callerUid,
        type: 'MONEY_SENT',
        typeLabel: params.mode === 'wallet' ? 'PapoWallet Order' : 'PapoCredit Order',
        direction: 'debit',
        amount: totalAmount,
        fee: 0,
        totalAmount,
        status: 'completed',
        title: `Oda #${bookingCode} (${params.vendorName || 'Papo Hapo'})`,
        subtitle: params.mode === 'wallet' ? 'PapoWallet' : 'PapoCredit (Lipa Baadaye)',
        createdAt: nowIso,
        createdAtMs: Date.now(),
      });
    });

    return { ok: true, orderId, bookingCode, totalAmount, newBalance, newCreditUsed };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.startsWith('WALLET_LOCKED:')) {
      return { ok: false, statusCode: 403, error: msg.slice('WALLET_LOCKED:'.length) };
    }
    if (msg.startsWith('INSUFFICIENT:')) {
      return { ok: false, statusCode: 402, error: 'Salio la PapoWallet halitoshi kukamilisha oda hii.' };
    }
    if (msg === 'CREDIT_LIMIT_EXCEEDED') {
      return { ok: false, statusCode: 402, error: 'Kiwango chako cha PapoCredit (Lipa Baadaye) hakitoshi.' };
    }
    return { ok: false, statusCode: 500, error: 'Imeshindikana kukamilisha malipo ya oda.' };
  }
}
