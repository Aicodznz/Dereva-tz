import crypto from 'crypto';

export const DEFAULT_NEXTSMS_BASE_URL = 'https://messaging-service.co.tz';
export const DEFAULT_NEXTSMS_SENDER_ID = 'PAPOHAPO';

const ALLOWED_NEXTSMS_HOSTS = new Set([
  'messaging-service.co.tz',
  'www.messaging-service.co.tz',
  'nextsms.co.tz',
  'www.nextsms.co.tz',
  'api.nextsms.co.tz',
]);

export interface NextSmsConfigStatus {
  configured: boolean;
  authMode: 'bearer' | 'basic' | 'unconfigured';
  baseUrl: string;
  senderId: string;
  hasToken: boolean;
  hasBasicCredentials: boolean;
}

export interface NextSmsSendResult {
  ok: boolean;
  status: number;
  messageId?: string;
  recipientCount: number;
  recipients: string[];
  senderId: string;
  segments: number;
  providerStatus?: string;
  error?: string;
  rawSummary?: {
    groupName?: string;
    statuses?: Array<{ to: string; status?: string; description?: string; messageId?: string }>;
  };
}

export interface NextSmsBalanceResult {
  ok: boolean;
  smsBalance?: number;
  rawBalance?: string | number | null;
  error?: string;
}

function resolveSafeBaseUrl(): string {
  const raw = String(process.env.NEXTSMS_BASE_URL || DEFAULT_NEXTSMS_BASE_URL).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return DEFAULT_NEXTSMS_BASE_URL;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_NEXTSMS_HOSTS.has(host)) return DEFAULT_NEXTSMS_BASE_URL;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return DEFAULT_NEXTSMS_BASE_URL;
  }
}

export function sanitizeSenderId(raw?: string): string {
  const candidate = String(raw || process.env.NEXTSMS_SENDER_ID || DEFAULT_NEXTSMS_SENDER_ID)
    .trim()
    .replace(/[^A-Za-z0-9 .-]/g, '')
    .slice(0, 11)
    .trim();
  return candidate || DEFAULT_NEXTSMS_SENDER_ID;
}

export function normalizeTzSmsPhone(raw?: string): string | null {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('255') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `255${digits.slice(1)}`;
  if (digits.length === 9 && /^[67]/.test(digits)) return `255${digits}`;
  return null;
}

export function estimateSmsSegments(text: string): number {
  const len = text.length;
  if (len <= 160) return 1;
  return Math.ceil(len / 153);
}

export function maskPhoneForLog(phone: string): string {
  if (phone.length < 7) return '***';
  return `${phone.slice(0, 5)}****${phone.slice(-3)}`;
}

export function getNextSmsConfigStatus(): NextSmsConfigStatus {
  const token = String(process.env.NEXTSMS_API_TOKEN || '').trim();
  const username = String(process.env.NEXTSMS_USERNAME || '').trim();
  const password = String(process.env.NEXTSMS_PASSWORD || '').trim();
  const hasToken = token.length > 0;
  const hasBasicCredentials = username.length > 0 && password.length > 0;

  return {
    configured: hasToken || hasBasicCredentials,
    authMode: hasToken ? 'bearer' : hasBasicCredentials ? 'basic' : 'unconfigured',
    baseUrl: resolveSafeBaseUrl(),
    senderId: sanitizeSenderId(),
    hasToken,
    hasBasicCredentials,
  };
}

function buildAuthHeader(): string | null {
  const token = String(process.env.NEXTSMS_API_TOKEN || '').trim();
  if (token) return `Bearer ${token}`;
  const username = String(process.env.NEXTSMS_USERNAME || '').trim();
  const password = String(process.env.NEXTSMS_PASSWORD || '').trim();
  if (username && password) {
    const encoded = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
    return `Basic ${encoded}`;
  }
  return null;
}

export async function fetchNextSmsBalance(): Promise<NextSmsBalanceResult> {
  const authHeader = buildAuthHeader();
  if (!authHeader) {
    return {
      ok: false,
      error: 'NextSMS bado haijaunganishwa (weka NEXTSMS_API_TOKEN au NEXTSMS_USERNAME/NEXTSMS_PASSWORD kwenye Secrets za seva).',
    };
  }

  const baseUrl = resolveSafeBaseUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(`${baseUrl}/api/sms/v1/balance`, {
      method: 'GET',
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    const data = (await resp.json().catch(() => ({}))) as any;
    if (!resp.ok) {
      return {
        ok: false,
        error: String(data?.message || data?.error || `Imeshindikana kusoma salio la NextSMS (HTTP ${resp.status}).`),
      };
    }

    const rawBal = data?.sms_balance ?? data?.balance ?? data?.data?.sms_balance ?? null;
    const numericBal = rawBal !== null && Number.isFinite(Number(rawBal)) ? Number(rawBal) : undefined;
    return {
      ok: true,
      smsBalance: numericBal,
      rawBalance: rawBal,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.name === 'AbortError'
        ? 'Muda wa kuwasiliana na NextSMS umeisha.'
        : 'Hitilafu ya mtandao wakati wa kusoma salio la NextSMS.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendNextSms(params: {
  to: string | string[];
  text: string;
  from?: string;
  reference?: string;
}): Promise<NextSmsSendResult> {
  const rawList = Array.isArray(params.to)
    ? params.to
    : String(params.to || '').split(/[,\s;]+/);
  const recipients = Array.from(
    new Set(
      rawList
        .map((entry) => normalizeTzSmsPhone(entry))
        .filter((v): v is string => Boolean(v))
    )
  ).slice(0, 50);

  const senderId = sanitizeSenderId(params.from);
  const text = String(params.text || '').trim();

  if (recipients.length === 0) {
    return {
      ok: false,
      status: 400,
      recipientCount: 0,
      recipients: [],
      senderId,
      segments: 0,
      error: 'Weka namba sahihi ya simu ya Tanzania (mf. 0687225353 au 255687225353).',
    };
  }

  if (!text || text.length > 918) {
    return {
      ok: false,
      status: 400,
      recipientCount: recipients.length,
      recipients,
      senderId,
      segments: 0,
      error: 'Ujumbe lazima uwe na herufi kati ya 1 na 918.',
    };
  }

  const segments = estimateSmsSegments(text);
  const authHeader = buildAuthHeader();
  if (!authHeader) {
    return {
      ok: false,
      status: 503,
      recipientCount: recipients.length,
      recipients,
      senderId,
      segments,
      error: 'NextSMS bado haijasanidiwa kwenye seva (weka NEXTSMS_API_TOKEN au NEXTSMS_USERNAME na NEXTSMS_PASSWORD kwenye Secrets).',
    };
  }

  const baseUrl = resolveSafeBaseUrl();
  const isSingle = recipients.length === 1;
  const endpoint = isSingle ? '/api/sms/v1/text/single' : '/api/sms/v1/text/multi';
  const ref = String(params.reference || `papo-${crypto.randomBytes(6).toString('hex')}`)
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 64);

  const payload = isSingle
    ? {
        from: senderId,
        to: recipients[0],
        text,
        reference: ref,
      }
    : {
        messages: recipients.map((to) => ({
          from: senderId,
          to,
          text,
        })),
        reference: ref,
      };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await resp.json().catch(() => ({}))) as any;
    const msgs = Array.isArray(data?.messages) ? data.messages : [];
    const statuses = msgs.map((m: any) => ({
      to: maskPhoneForLog(String(m?.to || '')),
      status: String(m?.status?.name || m?.status || ''),
      description: String(m?.status?.description || ''),
      messageId: String(m?.messageId || m?.id || ''),
    }));
    const firstMsg = msgs[0];
    const providerStatus = String(firstMsg?.status?.groupName || firstMsg?.status?.name || data?.status || '');
    const rejected =
      !resp.ok ||
      /REJECTED|FAILED|ERROR|UNAUTHORIZED/i.test(providerStatus) ||
      Boolean(data?.error);

    if (rejected) {
      return {
        ok: false,
        status: resp.ok ? 502 : resp.status,
        recipientCount: recipients.length,
        recipients: recipients.map(maskPhoneForLog),
        senderId,
        segments,
        providerStatus: providerStatus || undefined,
        error: String(
          firstMsg?.status?.description ||
            data?.message ||
            data?.error ||
            `NextSMS imekataa ombi (HTTP ${resp.status}).`
        ),
        rawSummary: {
          groupName: String(firstMsg?.status?.groupName || ''),
          statuses,
        },
      };
    }

    return {
      ok: true,
      status: 200,
      messageId: String(firstMsg?.messageId || firstMsg?.id || ref),
      recipientCount: recipients.length,
      recipients: recipients.map(maskPhoneForLog),
      senderId,
      segments,
      providerStatus: providerStatus || 'PENDING',
      rawSummary: {
        groupName: String(firstMsg?.status?.groupName || ''),
        statuses,
      },
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 504,
      recipientCount: recipients.length,
      recipients: recipients.map(maskPhoneForLog),
      senderId,
      segments,
      error:
        err?.name === 'AbortError'
          ? 'Muda wa kutuma SMS kupitia NextSMS umeisha.'
          : 'Imeshindikana kuwasiliana na seva ya NextSMS.',
    };
  } finally {
    clearTimeout(timer);
  }
}
