import crypto from 'node:crypto';
import { cleanUndefined } from './getFirestoreDb.js';
import { normalizePhoneForDaliPay } from './dalipay.js';

export interface SnippeConfig {
  configured: boolean;
  apiKey: string;
  webhookSecret: string;
  baseUrl: string;
}

export function getSnippeConfig(): SnippeConfig {
  const apiKey = String(process.env.SNIPPE_API_KEY || '').trim();
  const webhookSecret = String(process.env.SNIPPE_WEBHOOK_SECRET || '').trim();
  const baseUrl = String(process.env.SNIPPE_BASE_URL || 'https://api.snippe.sh').replace(/\/+$/, '');
  return {
    configured: Boolean(apiKey),
    apiKey,
    webhookSecret,
    baseUrl,
  };
}

function splitCustomerName(fullName?: string): { firstname: string; lastname: string } {
  const parts = String(fullName || 'Mteja PapoPay')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return { firstname: 'Mteja', lastname: 'PapoPay' };
  if (parts.length === 1) return { firstname: parts[0], lastname: 'PapoPay' };
  return { firstname: parts[0], lastname: parts.slice(1).join(' ') };
}

function normalizeWebhookReference(rawRef: string): string {
  const clean = String(rawRef || '').trim();
  // Strip retry suffix (-R1, -R2, etc.) back to the canonical disbursement document ID
  return clean.replace(/-R\d+$/i, '');
}

export async function initiateSnippeMobileDeposit(params: {
  reference: string;
  amount: number;
  phoneNumber: string;
  customerName?: string;
  customerEmail?: string;
  webhookUrl?: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  status: 'pending' | 'failed';
  gatewayRef?: string;
  message: string;
  raw?: any;
}> {
  const cfg = getSnippeConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      configured: false,
      status: 'failed',
      message: 'Snippe haijaunganishwa bado. Weka SNIPPE_API_KEY kwenye Secrets za seva.',
    };
  }

  const msisdn = normalizePhoneForDaliPay(params.phoneNumber);
  const amountInt = Math.max(500, Math.round(Number(params.amount || 0)));
  const cleanRef = params.reference.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const { firstname, lastname } = splitCustomerName(params.customerName);

  const bodyPayload: Record<string, any> = {
    payment_type: 'mobile',
    details: {
      amount: amountInt,
      currency: 'TZS',
    },
    phone_number: msisdn,
    customer: cleanUndefined({
      firstname,
      lastname,
      ...(params.customerEmail ? { email: params.customerEmail } : {}),
    }),
    ...(params.webhookUrl ? { webhook_url: params.webhookUrl } : {}),
    metadata: {
      orderReference: cleanRef,
      reference: cleanRef,
      source: 'papopay_deposit',
    },
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let resp: Response;
    try {
      resp = await fetch(`${cfg.baseUrl}/v1/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
          'Idempotency-Key': cleanRef,
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const json = (await resp.json().catch(() => ({}))) as any;
    if (!resp.ok || json?.status === 'error' || json?.ok === false) {
      return {
        ok: false,
        configured: true,
        status: 'failed',
        message: String(json?.message || json?.error || `Snippe USSD push imeshindikana (${resp.status})`),
        raw: json,
      };
    }

    const dataObj = json?.data || json;
    return {
      ok: true,
      configured: true,
      status: 'pending',
      gatewayRef: String(dataObj?.reference || dataObj?.id || cleanRef),
      message: 'Ombi la Snippe USSD Push limetumwa kwenye simu yako! Ingiza PIN ya mtandao kuthibitisha.',
      raw: json,
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      status: 'failed',
      message: err?.name === 'AbortError' ? 'Muda wa kuwasiliana na Snippe umeisha. Jaribu tena.' : err?.message || 'Hitilafu ya mtandao kwenda Snippe.',
    };
  }
}

export async function initiateSnippeMobilePayout(params: {
  reference: string;
  attemptReference?: string;
  amount: number;
  recipientPhone: string;
  recipientName?: string;
  network?: string;
  narration?: string;
  webhookUrl?: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  status: 'processing' | 'completed' | 'failed';
  gatewayRef?: string;
  gatewayFee?: number;
  message: string;
  raw?: any;
}> {
  const cfg = getSnippeConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      configured: false,
      status: 'failed',
      message: 'Snippe API key (SNIPPE_API_KEY) haijawekwa bado.',
    };
  }

  const msisdn = normalizePhoneForDaliPay(params.recipientPhone);
  const amountInt = Math.round(Number(params.amount || 0));
  const canonicalRef = params.reference.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const idempotencyKey = (params.attemptReference || canonicalRef).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);

  const bodyPayload: Record<string, any> = {
    amount: amountInt,
    channel: 'mobile',
    recipient_phone: msisdn,
    recipient_name: String(params.recipientName || 'PapoPay Customer').trim().slice(0, 80),
    narration: String(params.narration || `PapoPay Withdrawal #${canonicalRef}`).trim().slice(0, 120),
    ...(params.webhookUrl ? { webhook_url: params.webhookUrl } : {}),
    metadata: {
      orderReference: canonicalRef,
      reference: canonicalRef,
      attemptReference: idempotencyKey,
      ...(params.network ? { network: params.network } : {}),
    },
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let resp: Response;
    try {
      resp = await fetch(`${cfg.baseUrl}/v1/payouts/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(bodyPayload),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const json = (await resp.json().catch(() => ({}))) as any;
    const dataObj = json?.data || json;
    const st = String(dataObj?.status || json?.status || '').toLowerCase();

    if (!resp.ok || st === 'error' || st === 'failed' || json?.ok === false) {
      return {
        ok: false,
        configured: true,
        status: 'failed',
        gatewayRef: dataObj?.reference ? String(dataObj.reference) : undefined,
        message: String(json?.message || dataObj?.message || json?.error || `Snippe payout imeshindikana (${resp.status})`),
        raw: json,
      };
    }

    const isCompleted = ['completed', 'success', 'successful', 'paid'].includes(st);
    const feeVal = Number(dataObj?.fee ?? json?.fee ?? 0);

    return {
      ok: true,
      configured: true,
      status: isCompleted ? 'completed' : 'processing',
      gatewayRef: String(dataObj?.reference || dataObj?.id || idempotencyKey),
      gatewayFee: Number.isFinite(feeVal) && feeVal > 0 ? feeVal : undefined,
      message: isCompleted
        ? `TZS ${amountInt.toLocaleString()} zimetumwa moja kwa moja kupitia Snippe!`
        : 'Malipo yanatumwa moja kwa moja kupitia Snippe. Utapokea uthibitisho ndani ya sekunde chache.',
      raw: json,
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      status: 'failed',
      message: err?.name === 'AbortError' ? 'Snippe imechelewa kujibu (timeout).' : err?.message || 'Snippe network error.',
    };
  }
}

export async function checkSnippePayoutStatus(gatewayRef: string): Promise<{
  ok: boolean;
  configured: boolean;
  status: 'completed' | 'processing' | 'failed' | 'unknown';
  gatewayRef: string;
  message?: string;
  raw?: any;
}> {
  const cfg = getSnippeConfig();
  const cleanRef = String(gatewayRef || '').trim();
  if (!cfg.configured) {
    return { ok: false, configured: false, status: 'unknown', gatewayRef: cleanRef, message: 'SNIPPE_API_KEY haijawekwa.' };
  }
  if (!cleanRef) {
    return { ok: false, configured: true, status: 'unknown', gatewayRef: '', message: 'Gateway reference haipo.' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let resp: Response;
    try {
      resp = await fetch(`${cfg.baseUrl}/v1/payouts/${encodeURIComponent(cleanRef)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    const json = (await resp.json().catch(() => ({}))) as any;
    const dataObj = json?.data || json;
    if (!resp.ok) {
      return {
        ok: false,
        configured: true,
        status: 'unknown',
        gatewayRef: cleanRef,
        message: String(json?.message || `Snippe status error (${resp.status})`),
        raw: json,
      };
    }

    const st = String(dataObj?.status || json?.status || '').toLowerCase();
    if (['completed', 'success', 'successful', 'paid'].includes(st)) {
      return { ok: true, configured: true, status: 'completed', gatewayRef: cleanRef, raw: json };
    }
    if (['failed', 'reversed', 'rejected', 'cancelled', 'expired'].includes(st)) {
      return {
        ok: true,
        configured: true,
        status: 'failed',
        gatewayRef: cleanRef,
        message: String(dataObj?.failure_reason || dataObj?.message || st),
        raw: json,
      };
    }
    return { ok: true, configured: true, status: 'processing', gatewayRef: cleanRef, raw: json };
  } catch (err: any) {
    return {
      ok: false,
      configured: true,
      status: 'unknown',
      gatewayRef: cleanRef,
      message: err?.message || 'Imeshindwa kuangalia hali ya Snippe.',
    };
  }
}

export function verifySnippeWebhookSignature(
  rawBody: string,
  headerSig?: string,
  timestampHeader?: string
): boolean {
  const cfg = getSnippeConfig();
  if (!cfg.webhookSecret) {
    // Fail closed so forged webhooks can never credit funds or alter payouts
    return false;
  }
  const cleanSig = String(headerSig || '')
    .trim()
    .replace(/^sha256=/i, '');
  if (!cleanSig) return false;

  if (timestampHeader) {
    const num = Number(timestampHeader);
    const tsMs = Number.isFinite(num)
      ? num < 1e12
        ? num * 1000
        : num
      : Date.parse(String(timestampHeader));
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return false;
    }
  }

  const expectedHex = crypto.createHmac('sha256', cfg.webhookSecret).update(rawBody).digest('hex');
  try {
    const a = Buffer.from(expectedHex.toLowerCase(), 'utf8');
    const b = Buffer.from(cleanSig.toLowerCase(), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function processSnippeWebhookEvent(
  dbAdmin: any,
  payload: any
): Promise<{
  ok: boolean;
  kind: 'collection' | 'payout' | 'ignored';
  reference?: string;
  status?: string;
  creditedUid?: string;
  refundedUid?: string;
  amount?: number;
  refundedAmount?: number;
}> {
  if (!dbAdmin || !payload) return { ok: false, kind: 'ignored' };

  const eventType = String(payload.event || payload.type || '').toLowerCase();
  const data = payload.data || payload;
  const rawRef = String(
    data?.metadata?.orderReference ||
      data?.metadata?.reference ||
      data?.order_reference ||
      data?.reference ||
      payload.reference ||
      ''
  ).trim();
  const reference = normalizeWebhookReference(rawRef);
  const statusRaw = String(data?.status || payload.status || '').toLowerCase();

  const isSuccess =
    eventType.endsWith('.completed') ||
    ['completed', 'success', 'successful', 'paid', 'settled'].includes(statusRaw);
  const isFailed =
    eventType.endsWith('.failed') ||
    eventType.endsWith('.reversed') ||
    eventType.endsWith('.voided') ||
    eventType.endsWith('.expired') ||
    ['failed', 'reversed', 'rejected', 'cancelled', 'voided', 'expired'].includes(statusRaw);

  if (!reference) return { ok: false, kind: 'ignored' };

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  // 1. Check Collection / Deposit first when event is payment.* or doc exists in wallet_deposits
  if (eventType.startsWith('payment.') || reference.startsWith('SNDEP') || reference.startsWith('CPDEP')) {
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
                      activationMethod: uData.activationMethod || 'snippe_ussd',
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
                provider: 'snippe_api',
                gatewayRef: String(data?.reference || data?.id || depData.gatewayRef || reference),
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
                typeLabel: 'Wallet Deposit (Snippe)',
                direction: 'credit',
                amount: creditAmt,
                fee: Number(depData.platformFee || 0),
                totalAmount: Number(depData.totalPayable || creditAmt),
                status: 'completed',
                paymentMethod: 'Snippe Mobile Money',
                title: `Weka Pesa PapoWallet (${reference})`,
                subtitle: 'Imekamilika moja kwa moja kupitia Snippe',
                createdAt: nowIso,
                createdAtMs: nowMs,
              }),
              { merge: true }
            );
          });
          return {
            ok: true,
            kind: 'collection',
            reference,
            status: 'completed',
            creditedUid: uid,
            amount: creditAmt,
          };
        }
      } else if (isFailed) {
        await depRef.set(
          {
            status: 'failed',
            failureReason: String(data?.failure_reason || data?.message || statusRaw || 'Snippe payment failed'),
            updatedAt: nowIso,
          },
          { merge: true }
        );
        return { ok: true, kind: 'collection', reference, status: 'failed' };
      }
    }
  }

  // 2. Check Disbursement / Payout events
  const disbRef = dbAdmin.collection('disbursements').doc(reference);
  const disbSnap = await disbRef.get().catch(() => null);
  if (disbSnap?.exists) {
    const disb = disbSnap.data() || {};
    if (isSuccess && disb.status !== 'completed' && !disb.blockedByAdmin) {
      await dbAdmin.runTransaction(async (tx: any) => {
        const fresh = await tx.get(disbRef);
        const fd = fresh.data() || {};
        if (fd.status === 'completed' || fd.settledOnCompletion || fd.blockedByAdmin) return;
        const uid = String(fd.payerUid || '');
        const holdAmt = Number(fd.holdAmount ?? fd.totalDebit ?? 0);
        if (uid && holdAmt > 0 && !fd.refundedOnFailure) {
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
            stuckOnProvider: false,
            gatewayRef: String(data?.reference || data?.id || fd.gatewayRef || reference),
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
            subtitle: `${reference} • Imelipwa kupitia Snippe`,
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
      return {
        ok: true,
        kind: 'payout',
        reference,
        status: 'completed',
        amount: Number(disb.amount || 0),
      };
    }

    if (isFailed && !disb.refundedOnFailure && disb.status !== 'completed') {
      let refundedUid = '';
      let refundedAmt = 0;
      const failReason = String(data?.failure_reason || data?.message || statusRaw || 'Mtandao wa simu/Snippe umekataa muamala');
      await dbAdmin.runTransaction(async (tx: any) => {
        const fresh = await tx.get(disbRef);
        const fd = fresh.data() || {};
        if (fd.refundedOnFailure || fd.status === 'completed') return;
        const uid = String(fd.payerUid || '');
        const holdAmt = Number(fd.holdAmount ?? fd.totalDebit ?? 0);
        refundedUid = uid;
        refundedAmt = holdAmt;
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
            refundedAmount: holdAmt,
            refundedAt: nowIso,
            stuckOnProvider: true,
            failureReason: failReason,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        tx.set(
          dbAdmin.collection('wallet_transactions').doc(`${reference}-PND`),
          {
            status: 'failed',
            type: 'FAILED_WITHDRAWAL',
            typeLabel: 'Failed Withdrawal (Auto-Refunded)',
            subtitle: `${reference} • Salio limerudishwa kiotomatiki`,
            updatedAt: nowIso,
          },
          { merge: true }
        );
        if (uid && holdAmt > 0) {
          tx.set(
            dbAdmin.collection('wallet_transactions').doc(`${reference}-REVSL`),
            cleanUndefined({
              id: `${reference}-REVSL`,
              transactionId: reference,
              refCode: reference,
              ownerUid: uid,
              type: 'REVERSAL',
              typeLabel: 'Auto-Refund (Failed Payout)',
              direction: 'credit',
              amount: holdAmt,
              fee: 0,
              totalAmount: holdAmt,
              status: 'completed',
              paymentMethod: fd.networkLabel || fd.network || 'Mobile Money',
              title: `Salio Limerudishwa (#${reference})`,
              subtitle: failReason,
              createdAt: nowIso,
              createdAtMs: nowMs,
            }),
            { merge: true }
          );
        }
      });
      return {
        ok: true,
        kind: 'payout',
        reference,
        status: 'failed',
        refundedUid,
        refundedAmount: refundedAmt,
      };
    }
  }

  return { ok: true, kind: 'ignored', reference, status: statusRaw };
}
