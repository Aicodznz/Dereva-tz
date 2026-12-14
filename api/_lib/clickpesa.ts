import crypto from 'crypto';
import { cleanUndefined } from './getFirestoreDb.js';
import { normalizePhoneForDaliPay } from './dalipay.js';
import { computeClickPesaPayoutCost } from '../../src/lib/papopayFees.js';

export interface ClickPesaConfig {
  configured: boolean;
  clientId: string;
  apiKey: string;
  checksumKey: string;
  baseUrl: string;
}

export function getClickPesaConfig(): ClickPesaConfig {
  const clientId = String(process.env.CLICKPESA_CLIENT_ID || '').trim();
  const apiKey = String(process.env.CLICKPESA_API_KEY || '').trim();
  const checksumKey = String(process.env.CLICKPESA_CHECKSUM_KEY || '').trim();
  const baseUrl = String(process.env.CLICKPESA_BASE_URL || 'https://api.clickpesa.com').replace(/\/+$/, '');
  return {
    configured: Boolean(clientId && apiKey),
    clientId,
    apiKey,
    checksumKey,
    baseUrl,
  };
}

let cachedToken: { token: string; expiresAtMs: number } | null = null;

async function getClickPesaAuthToken(cfg: ClickPesaConfig): Promise<{ ok: boolean; token?: string; error?: string }> {
  if (!cfg.configured) {
    return { ok: false, error: 'ClickPesa API credentials (CLICKPESA_CLIENT_ID / CLICKPESA_API_KEY) hazijawekwa.' };
  }
  if (cachedToken && cachedToken.expiresAtMs > Date.now() + 60_000) {
    return { ok: true, token: cachedToken.token };
  }
  try {
    const resp = await fetch(`${cfg.baseUrl}/third-parties/generate-token`, {
      method: 'POST',
      headers: {
        'client-id': cfg.clientId,
        'api-key': cfg.apiKey,
      },
    });
    const data = (await resp.json().catch(() => ({}))) as any;
    const rawToken = String(data?.token || data?.access_token || '').trim();
    if (!resp.ok || !rawToken) {
      return {
        ok: false,
        error: String(data?.message || data?.error || `ClickPesa auth error (${resp.status})`),
      };
    }
    const bearer = rawToken.startsWith('Bearer ') ? rawToken : `Bearer ${rawToken}`;
    cachedToken = {
      token: bearer,
      expiresAtMs: Date.now() + 45 * 60 * 1000,
    };
    return { ok: true, token: bearer };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Imeshindikana kupata token ya ClickPesa.' };
  }
}

export function computeClickPesaChecksum(payload: Record<string, any>, checksumKey: string): string | undefined {
  if (!checksumKey) return undefined;
  const canonical = Object.keys(payload)
    .sort()
    .map((k) => `${k}:${payload[k] ?? ''}`)
    .join('|');
  return crypto.createHmac('sha256', checksumKey).update(canonical).digest('hex');
}

export async function initiateClickPesaUssdDeposit(params: {
  reference: string;
  amount: number;
  phoneNumber: string;
  currency?: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  status: 'pending' | 'failed';
  gatewayRef?: string;
  message: string;
  raw?: any;
}> {
  const cfg = getClickPesaConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      configured: false,
      status: 'failed',
      message: 'ClickPesa haijaunganishwa bado. Weka CLICKPESA_CLIENT_ID na CLICKPESA_API_KEY.',
    };
  }

  const auth = await getClickPesaAuthToken(cfg);
  if (!auth.ok || !auth.token) {
    return {
      ok: false,
      configured: true,
      status: 'failed',
      message: auth.error || 'ClickPesa authentication imeshindikana.',
    };
  }

  const msisdn = normalizePhoneForDaliPay(params.phoneNumber);
  const amountStr = String(Math.round(Number(params.amount || 0)));
  const currency = params.currency || 'TZS';
  const orderReference = params.reference.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);

  try {
    const bodyObj: Record<string, any> = {
      amount: amountStr,
      currency,
      orderReference,
      phoneNumber: msisdn,
    };
    const checksum = computeClickPesaChecksum(bodyObj, cfg.checksumKey);
    if (checksum) bodyObj.checksum = checksum;

    // Step 1: Preview USSD Push
    const prevResp = await fetch(`${cfg.baseUrl}/third-parties/payments/preview-ussd-push-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth.token,
      },
      body: JSON.stringify(bodyObj),
    });
    const prevJson = (await prevResp.json().catch(() => ({}))) as any;
    if (!prevResp.ok) {
      return {
        ok: false,
        configured: true,
        status: 'failed',
        message: String(prevJson?.message || prevJson?.error || `ClickPesa preview imekataa (${prevResp.status})`),
        raw: prevJson,
      };
    }

    // Step 2: Initiate USSD Push
    const initResp = await fetch(`${cfg.baseUrl}/third-parties/payments/initiate-ussd-push-request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth.token,
      },
      body: JSON.stringify(bodyObj),
    });
    const initJson = (await initResp.json().catch(() => ({}))) as any;
    if (!initResp.ok) {
      return {
        ok: false,
        configured: true,
        status: 'failed',
        message: String(initJson?.message || initJson?.error || `ClickPesa push imeshindikana (${initResp.status})`),
        raw: initJson,
      };
    }

    return {
      ok: true,
      configured: true,
      status: 'pending',
      gatewayRef: String(initJson?.id || initJson?.paymentReference || orderReference),
      message: 'USSD Push ya ClickPesa imetumwa kwenye simu yako! Ingiza PIN ya mtandao kuthibitisha.',
      raw: initJson,
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      status: 'failed',
      message: err?.message || 'Hitilafu ya mtandao kwenda ClickPesa.',
    };
  }
}

export async function initiateClickPesaMobilePayout(params: {
  reference: string;
  amount: number;
  recipientPhone: string;
  currency?: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  status: 'processing' | 'completed' | 'failed';
  gatewayRef?: string;
  gatewayFee?: number;
  message: string;
  raw?: any;
}> {
  const cfg = getClickPesaConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      configured: false,
      status: 'failed',
      message: 'ClickPesa credentials hazijawekwa.',
    };
  }

  const auth = await getClickPesaAuthToken(cfg);
  if (!auth.ok || !auth.token) {
    return {
      ok: false,
      configured: true,
      status: 'failed',
      message: auth.error || 'ClickPesa token error.',
    };
  }

  const msisdn = normalizePhoneForDaliPay(params.recipientPhone);
  const amountNum = Math.round(Number(params.amount || 0));
  const currency = params.currency || 'TZS';
  const orderReference = params.reference.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);

  try {
    const bodyObj: Record<string, any> = {
      amount: amountNum,
      phoneNumber: msisdn,
      currency,
      orderReference,
    };
    const checksum = computeClickPesaChecksum(bodyObj, cfg.checksumKey);
    if (checksum) bodyObj.checksum = checksum;

    // Step 1: Preview Payout
    const prevResp = await fetch(`${cfg.baseUrl}/third-parties/payouts/preview-mobile-money-payout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth.token,
      },
      body: JSON.stringify(bodyObj),
    });
    const prevJson = (await prevResp.json().catch(() => ({}))) as any;
    if (!prevResp.ok) {
      return {
        ok: false,
        configured: true,
        status: 'failed',
        message: String(prevJson?.message || prevJson?.error || `ClickPesa payout preview error (${prevResp.status})`),
        raw: prevJson,
      };
    }

    const gatewayFee = Number(prevJson?.fee ?? computeClickPesaPayoutCost(amountNum));

    // Step 2: Create Mobile Money Payout
    const createResp = await fetch(`${cfg.baseUrl}/third-parties/payouts/create-mobile-money-payout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: auth.token,
      },
      body: JSON.stringify(bodyObj),
    });
    const createJson = (await createResp.json().catch(() => ({}))) as any;
    if (!createResp.ok) {
      return {
        ok: false,
        configured: true,
        status: 'failed',
        gatewayFee,
        message: String(createJson?.message || createJson?.error || `ClickPesa payout error (${createResp.status})`),
        raw: createJson,
      };
    }

    const st = String(createJson?.status || '').toUpperCase();
    return {
      ok: true,
      configured: true,
      status: st === 'SUCCESS' || st === 'COMPLETED' ? 'completed' : 'processing',
      gatewayRef: String(createJson?.id || createJson?.orderReference || orderReference),
      gatewayFee,
      message: 'Malipo ya kutoa pesa yametumwa kupitia ClickPesa.',
      raw: createJson,
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      status: 'failed',
      message: err?.message || 'ClickPesa payout network error.',
    };
  }
}

export function verifyClickPesaWebhookSignature(rawBody: string, headerSig?: string): boolean {
  const cfg = getClickPesaConfig();
  if (!cfg.checksumKey) return true; // If user hasn't configured webhook checksum secret yet, do not crash
  if (!headerSig) return false;
  const expected = crypto.createHmac('sha256', cfg.checksumKey).update(rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(headerSig).trim()));
  } catch {
    return false;
  }
}

export async function processClickPesaWebhookEvent(
  dbAdmin: any,
  payload: any
): Promise<{
  ok: boolean;
  kind: 'collection' | 'payout' | 'ignored';
  reference?: string;
  status?: string;
  creditedUid?: string;
  amount?: number;
}> {
  if (!dbAdmin || !payload) return { ok: false, kind: 'ignored' };
  const eventType = String(payload.event || payload.type || '').toUpperCase();
  const data = payload.data || payload;
  const reference = String(data.orderReference || data.reference || payload.orderReference || '').trim();
  const status = String(data.status || payload.status || '').toUpperCase();
  const isSuccess = ['SUCCESS', 'SUCCESSFUL', 'SETTLED', 'COMPLETED', 'PAID'].includes(status);
  const isFailed = ['FAILED', 'REVERSED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(status);

  if (!reference) return { ok: false, kind: 'ignored' };

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  // Check if this is a wallet deposit order
  if (eventType.includes('PAYMENT') || reference.startsWith('CPDEP') || reference.startsWith('WT-')) {
    const depRef = dbAdmin.collection('wallet_deposits').doc(reference);
    const depSnap = await depRef.get().catch(() => null);
    if (depSnap?.exists) {
      const depData = depSnap.data() || {};
      if (depData.status === 'completed') {
        return { ok: true, kind: 'collection', reference, status: 'completed' };
      }
      if (isSuccess) {
        const creditAmt = Math.round(Number(depData.principalAmount ?? depData.amount ?? 0));
        const uid = String(depData.uid || '');
        if (uid && creditAmt > 0) {
          await dbAdmin.runTransaction(async (tx: any) => {
            const freshDep = await tx.get(depRef);
            if (freshDep.data()?.status === 'completed') return;
            const userRef = dbAdmin.collection('users').doc(uid);
            const uSnap = await tx.get(userRef);
            const uData = uSnap.data() || {};
            const nextBal = Number(uData.walletBalance || 0) + creditAmt;
            const prevActivatedTotal = Number(uData.activationDepositedTotalTzs || 0);
            const nextActivatedTotal = prevActivatedTotal + creditAmt;
            const shouldActivate =
              creditAmt >= 10500 || nextActivatedTotal >= 10500 || uData.walletActivated === true;

            tx.set(
              userRef,
              cleanUndefined({
                walletBalance: nextBal,
                activationDepositedTotalTzs: nextActivatedTotal,
                ...(shouldActivate
                  ? {
                      walletActivated: true,
                      walletActivatedAt: uData.walletActivatedAt || nowIso,
                      activationMethod: uData.activationMethod || 'clickpesa_ussd',
                    }
                  : {}),
                updatedAt: nowIso,
              }),
              { merge: true }
            );
            tx.set(
              depRef,
              {
                status: 'completed',
                gatewayRef: String(data.id || data.paymentReference || reference),
                settledAt: nowIso,
                updatedAt: nowIso,
              },
              { merge: true }
            );
            tx.set(
              dbAdmin.collection('wallet_transactions').doc(`${reference}-DEP`),
              cleanUndefined({
                id: `${reference}-DEP`,
                transactionId: reference,
                refCode: reference,
                ownerUid: uid,
                type: 'WALLET_DEPOSIT',
                typeLabel: 'Weka Pesa (ClickPesa)',
                title: 'Weka Pesa Kwenye PapoPay',
                subtitle: `ClickPesa USSD Push • #${reference}`,
                direction: 'credit',
                amount: creditAmt,
                fee: Number(depData.platformFee || 0),
                balanceAfter: nextBal,
                status: 'completed',
                paymentMethod: 'ClickPesa Mobile Money',
                createdAt: nowIso,
                createdAtMs: nowMs,
              }),
              { merge: true }
            );
            if (Number(depData.platformFee || 0) > 0) {
              tx.set(
                dbAdmin.collection('platform_revenue').doc(`${reference}-REV`),
                {
                  id: `${reference}-REV`,
                  refCode: reference,
                  source: 'deposit_fee',
                  amount: Number(depData.platformFee || 0),
                  principalAmount: creditAmt,
                  uid,
                  createdAt: nowIso,
                  createdAtMs: nowMs,
                },
                { merge: true }
              );
            }
          });
          return { ok: true, kind: 'collection', reference, status: 'completed', creditedUid: uid, amount: creditAmt };
        }
      } else if (isFailed) {
        await depRef.set({ status: 'failed', failureReason: String(data.message || status), updatedAt: nowIso }, { merge: true });
        return { ok: true, kind: 'collection', reference, status: 'failed' };
      }
    }
  }

  // Otherwise check disbursements collection for automated payout webhooks
  const disbRef = dbAdmin.collection('disbursements').doc(reference);
  const disbSnap = await disbRef.get().catch(() => null);
  if (disbSnap?.exists) {
    const disb = disbSnap.data() || {};
    if (isSuccess && disb.status !== 'completed') {
      await dbAdmin.runTransaction(async (tx: any) => {
        const fresh = await tx.get(disbRef);
        const fd = fresh.data() || {};
        if (fd.status === 'completed' || fd.settledOnCompletion) return;
        const uid = String(fd.payerUid || '');
        const holdAmt = Number(fd.holdAmount ?? fd.totalDebit ?? 0);
        if (uid && holdAmt > 0) {
          const uRef = dbAdmin.collection('users').doc(uid);
          const uSnap = await tx.get(uRef);
          const curRes = Number(uSnap.data()?.reservedBalance || 0);
          tx.set(uRef, { reservedBalance: Math.max(0, curRes - holdAmt), updatedAt: nowIso }, { merge: true });
        }
        tx.set(
          disbRef,
          {
            status: 'completed',
            settledOnCompletion: true,
            gatewayRef: String(data.id || fd.gatewayRef || reference),
            completedAt: nowIso,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        tx.set(
          dbAdmin.collection('wallet_transactions').doc(`${reference}-PND`),
          {
            status: 'completed',
            type: 'MOBILE_MONEY_WITHDRAWAL',
            typeLabel: 'Mobile Money Withdrawal',
            updatedAt: nowIso,
          },
          { merge: true }
        );
        const profit = Number(fd.platformProfit || 0);
        if (profit > 0) {
          tx.set(
            dbAdmin.collection('platform_revenue').doc(`${reference}-REV`),
            {
              id: `${reference}-REV`,
              refCode: reference,
              source: 'mobile_withdrawal',
              amount: profit,
              gatewayCost: Number(fd.gatewayCost || 0),
              grossFee: Number(fd.fee || 0),
              principalAmount: Number(fd.amount || 0),
              uid,
              createdAt: nowIso,
              createdAtMs: nowMs,
            },
            { merge: true }
          );
        }
      });
      return { ok: true, kind: 'payout', reference, status: 'completed' };
    }
    if (isFailed && disb.status !== 'failed' && !disb.refundedOnFailure) {
      await dbAdmin.runTransaction(async (tx: any) => {
        const fresh = await tx.get(disbRef);
        const fd = fresh.data() || {};
        if (fd.status === 'failed' || fd.refundedOnFailure) return;
        const uid = String(fd.payerUid || '');
        const holdAmt = Number(fd.holdAmount ?? fd.totalDebit ?? 0);
        if (uid && holdAmt > 0) {
          const uRef = dbAdmin.collection('users').doc(uid);
          const uSnap = await tx.get(uRef);
          const ud = uSnap.data() || {};
          tx.set(
            uRef,
            {
              walletBalance: Number(ud.walletBalance || 0) + holdAmt,
              reservedBalance: Math.max(0, Number(ud.reservedBalance || 0) - holdAmt),
              updatedAt: nowIso,
            },
            { merge: true }
          );
        }
        tx.set(
          disbRef,
          {
            status: 'failed',
            refundedOnFailure: true,
            failureReason: String(data.message || status || 'ClickPesa payout failed'),
            updatedAt: nowIso,
          },
          { merge: true }
        );
        tx.set(
          dbAdmin.collection('wallet_transactions').doc(`${reference}-PND`),
          {
            status: 'failed',
            updatedAt: nowIso,
          },
          { merge: true }
        );
      });
      return { ok: true, kind: 'payout', reference, status: 'failed' };
    }
  }

  return { ok: true, kind: 'ignored', reference, status };
}
