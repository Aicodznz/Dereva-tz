import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { firestoreRestGetDoc, getFirebaseAdminAuth, syncInMemoryFirestoreDoc } from './getFirestoreDb.js';

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  phoneNumber?: string;
}

export interface BearerAuthResult {
  ok: boolean;
  user?: VerifiedFirebaseUser;
  status?: number;
  error?: string;
}

export interface RoleAuthResult {
  ok: boolean;
  user?: VerifiedFirebaseUser;
  role?: string;
  userData?: Record<string, any>;
  status?: number;
  error?: string;
}

export interface WalletAuthResult {
  ok: boolean;
  via?: 'bearer' | 'admin' | 'wa_token';
  callerUid?: string;
  status?: number;
  error?: string;
}

function readFirebaseApiKey(): string {
  try {
    const envKey = String(process.env.FIREBASE_WEB_API_KEY || process.env.VITE_FIREBASE_API_KEY || '').trim();
    if (envKey) return envKey;
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      return String(cfg?.apiKey || '').trim();
    }
  } catch {}
  return '';
}

export async function verifyUserBearerToken(
  authHeader: string | string[] | undefined
): Promise<BearerAuthResult> {
  const rawHeader = Array.isArray(authHeader) ? authHeader[0] : String(authHeader || '');
  const match = rawHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim() || '';

  if (!idToken) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication token is missing.',
    };
  }

  // Prefer cryptographic JWT verification + revocation check via Firebase Admin Auth
  const adminAuth = getFirebaseAdminAuth();
  if (adminAuth) {
    try {
      const decoded = await adminAuth.verifyIdToken(idToken, true);
      if (decoded?.uid) {
        return {
          ok: true,
          user: {
            uid: String(decoded.uid),
            email: decoded.email ? String(decoded.email).toLowerCase() : undefined,
            phoneNumber: decoded.phone_number ? String(decoded.phone_number) : undefined,
          },
        };
      }
    } catch {
      return {
        ok: false,
        status: 401,
        error: 'Session expired. Please sign in again.',
      };
    }
  }

  const apiKey = readFirebaseApiKey();
  if (!apiKey) {
    return {
      ok: false,
      status: 500,
      error: 'Authentication service is not configured.',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let resp: Response;
    try {
      resp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
          signal: controller.signal,
        }
      );
    } finally {
      clearTimeout(timer);
    }

    if (!resp.ok) {
      return {
        ok: false,
        status: 401,
        error: 'Session expired. Please sign in again.',
      };
    }

    const data = (await resp.json().catch(() => ({}))) as any;
    const fbUser = Array.isArray(data?.users) ? data.users[0] : null;
    const uid = String(fbUser?.localId || '').trim();
    if (!uid) {
      return {
        ok: false,
        status: 401,
        error: 'Unable to identify authenticated account.',
      };
    }

    return {
      ok: true,
      user: {
        uid,
        email: fbUser?.email ? String(fbUser.email).toLowerCase() : undefined,
        phoneNumber: fbUser?.phoneNumber ? String(fbUser.phoneNumber) : undefined,
      },
    };
  } catch {
    return {
      ok: false,
      status: 500,
      error: 'Failed to verify authentication token.',
    };
  }
}

function getFirebaseRestTarget(): { projectId: string; databaseId: string } | null {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (cfg?.projectId) {
        return {
          projectId: String(cfg.projectId),
          databaseId: String(cfg.firestoreDatabaseId || '(default)'),
        };
      }
    }
  } catch {}
  return null;
}

function decodeRestValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return String(val.stringValue);
  if ('timestampValue' in val) return String(val.timestampValue);
  if ('arrayValue' in val) {
    const values = Array.isArray(val.arrayValue?.values) ? val.arrayValue.values : [];
    return values.map(decodeRestValue);
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeRestValue(v);
    }
    return out;
  }
  return undefined;
}

async function fetchFirestoreDocRestWithToken(
  collectionName: string,
  docId: string,
  idToken: string
): Promise<Record<string, any> | null> {
  const token = String(idToken || '').trim();
  const target = getFirebaseRestTarget();
  if (!token || !docId || !target) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(target.projectId)}/databases/${encodeURIComponent(target.databaseId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as any;
    if (!json || typeof json !== 'object' || !json.fields) return null;
    const data: Record<string, any> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      data[k] = decodeRestValue(v);
    }
    return data;
  } catch {
    return null;
  }
}

export async function authorizePortalRole(
  authHeader: string | string[] | undefined,
  dbAdmin: any,
  allowedRoles: string[]
): Promise<RoleAuthResult> {
  const authRes = await verifyUserBearerToken(authHeader);
  if (!authRes.ok || !authRes.user) {
    return {
      ok: false,
      status: authRes.status || 401,
      error: authRes.error || 'Uthibitisho wa akaunti unahitajika.',
    };
  }

  const rawHeader = Array.isArray(authHeader) ? authHeader[0] : String(authHeader || '');
  const idToken = rawHeader.replace(/^Bearer\s+/i, '').trim();
  const caller = authRes.user;
  const emailLower = String(caller.email || '').toLowerCase();
  if (emailLower === DEFAULT_PRIMARY_ADMIN_EMAIL) {
    let adminUserData: Record<string, any> = {};
    try {
      const snap = dbAdmin ? await dbAdmin.collection('users').doc(caller.uid).get().catch(() => null) : null;
      if (snap?.exists) {
        adminUserData = snap.data() || {};
      } else if (idToken) {
        const restUser = await fetchFirestoreDocRestWithToken('users', caller.uid, idToken);
        if (restUser) adminUserData = restUser;
      }
    } catch {}
    return {
      ok: true,
      user: caller,
      role: 'admin',
      userData: { ...adminUserData, role: 'admin', email: emailLower },
    };
  }

  if (!dbAdmin && !idToken) {
    return { ok: false, status: 503, error: 'Huduma ya uthibitisho wa ruhusa haipatikani.' };
  }

  try {
    const [adminSnap, userSnap] = await Promise.all([
      dbAdmin ? dbAdmin.collection('admins').doc(caller.uid).get().catch(() => null) : Promise.resolve(null),
      dbAdmin ? dbAdmin.collection('users').doc(caller.uid).get().catch(() => null) : Promise.resolve(null),
    ]);

    let isAdminDoc = Boolean(adminSnap?.exists);
    let userData: Record<string, any> = userSnap?.exists ? userSnap.data() || {} : {};

    // When Firebase Admin SDK is unavailable, client dbAdmin cannot bypass Firestore rules;
    // read the caller's own /admins/{uid} & /users/{uid} via Firestore REST with their verified token.
    if ((!isAdminDoc || !userSnap?.exists) && idToken) {
      const [restAdmin, restUser] = await Promise.all([
        !isAdminDoc ? fetchFirestoreDocRestWithToken('admins', caller.uid, idToken) : Promise.resolve(null),
        !userSnap?.exists ? fetchFirestoreDocRestWithToken('users', caller.uid, idToken) : Promise.resolve(null),
      ]);
      if (restAdmin) {
        isAdminDoc = true;
        syncInMemoryFirestoreDoc('admins', caller.uid, restAdmin, true);
      }
      if (restUser) {
        userData = { ...restUser, ...userData };
        syncInMemoryFirestoreDoc('users', caller.uid, userData, true);
      }
    }

    if (isAdminDoc) {
      return { ok: true, user: caller, role: 'admin', userData: userData && Object.keys(userData).length > 0 ? userData : { role: 'admin' } };
    }

    let userRole = String(userData.role || 'customer').toLowerCase();
    if (userRole === 'customer' || !userRole) {
      if (
        emailLower.endsWith('@wakala.papo.tz') ||
        Boolean(userData.wakalaId || userData.wakalaStationId || userData.wakalaCode || userData.agentName) ||
        typeof userData.wakalaFloatBalance === 'number' ||
        typeof userData.wakalaCommissionBalance === 'number'
      ) {
        userRole = 'wakala';
        userData = { ...userData, role: 'wakala' };
        if (dbAdmin) {
          syncInMemoryFirestoreDoc('users', caller.uid, { role: 'wakala' }, true);
        }
      } else if (
        emailLower.endsWith('@merchant.papo.tz') ||
        Boolean(userData.posTerminalId || userData.merchantStationId || userData.merchantStoreName) ||
        typeof userData.merchantUnsettledBalance === 'number' ||
        typeof userData.merchantSalesTotal === 'number'
      ) {
        userRole = 'merchant_pos';
        userData = { ...userData, role: 'merchant_pos' };
        if (dbAdmin) {
          syncInMemoryFirestoreDoc('users', caller.uid, { role: 'merchant_pos' }, true);
        }
      }
    }
    const normalizedAllowed = new Set(allowedRoles.map((r) => String(r).toLowerCase()));

    if (userRole === 'admin' || normalizedAllowed.has(userRole)) {
      return { ok: true, user: caller, role: userRole, userData };
    }

    // Support vendor staff accounts linked in staff collection
    if (normalizedAllowed.has('vendor') && dbAdmin) {
      const staffQuery = await dbAdmin
        .collection('staff')
        .where('uid', '==', caller.uid)
        .limit(1)
        .get()
        .catch(() => null);
      if (staffQuery && !staffQuery.empty) {
        return { ok: true, user: caller, role: 'staff', userData };
      }
    }

    // Support approved wakalas/agents/merchants/POS terminals
    if (
      normalizedAllowed.has('wakala') &&
      (userRole === 'agent' ||
        userRole === 'merchant' ||
        userRole === 'merchant_pos' ||
        userRole === 'vendor' ||
        typeof userData.wakalaFloatBalance === 'number')
    ) {
      return { ok: true, user: caller, role: userRole, userData };
    }

    // Check /wakalas/{uid} or existing float_requests ownership doc as fallback when role field is unset
    if (normalizedAllowed.has('wakala')) {
      const wakalaSnap = dbAdmin
        ? await dbAdmin.collection('wakalas').doc(caller.uid).get().catch(() => null)
        : null;
      const wakalaData =
        wakalaSnap?.exists
          ? wakalaSnap.data()
          : idToken
          ? await fetchFirestoreDocRestWithToken('wakalas', caller.uid, idToken)
          : null;
      if (wakalaData) {
        const merged = { ...userData, ...wakalaData, role: 'wakala' };
        syncInMemoryFirestoreDoc('users', caller.uid, merged, true);
        return { ok: true, user: caller, role: 'wakala', userData: merged };
      }
      if (dbAdmin) {
        const floatReqSnap = await dbAdmin
          .collection('float_requests')
          .where('wakalaUid', '==', caller.uid)
          .limit(1)
          .get()
          .catch(() => null);
        if (floatReqSnap && !floatReqSnap.empty) {
          const reqRow = floatReqSnap.docs[0]?.data() || {};
          const recovered = {
            ...userData,
            role: 'wakala',
            businessName: userData.businessName || reqRow.wakalaName,
            phone: userData.phone || reqRow.wakalaPhone,
          };
          syncInMemoryFirestoreDoc('users', caller.uid, recovered, true);
          return { ok: true, user: caller, role: 'wakala', userData: recovered };
        }
      }
    }

    return {
      ok: false,
      status: 403,
      error: 'Huna ruhusa ya kufanya kitendo hiki kwenye mfumo.',
    };
  } catch {
    return {
      ok: false,
      status: 500,
      error: 'Imeshindikana kuhakiki ruhusa ya akaunti.',
    };
  }
}

export function applyCorsHeaders(req: any, res: any): boolean {
  const origin = String(req?.headers?.origin || '').trim();
  const host = String(req?.headers?.host || '').trim().toLowerCase();
  const envOrigins = String(process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean);

  for (const extra of [process.env.APP_URL, process.env.APP_PUBLIC_URL]) {
    const clean = String(extra || '').trim().replace(/\/+$/, '').toLowerCase();
    if (clean && /^https?:\/\//.test(clean)) {
      envOrigins.push(clean);
    }
  }

  let allowedOrigin = '';
  if (origin) {
    const cleanOrigin = origin.replace(/\/+$/, '').toLowerCase();
    try {
      const parsed = new URL(cleanOrigin);
      const originHost = parsed.host.toLowerCase();
      if (
        (host && originHost === host) ||
        envOrigins.includes(cleanOrigin) ||
        originHost.startsWith('localhost:') ||
        originHost === 'localhost' ||
        originHost.startsWith('127.0.0.1:') ||
        originHost.endsWith('.aistudio.google.com') ||
        originHost.endsWith('.run.app')
      ) {
        allowedOrigin = origin;
      }
    } catch {}
  }

  res.setHeader('Vary', 'Origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req?.path?.startsWith('/api/')) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  } else {
    res.removeHeader?.('X-Frame-Options');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-Ops-Key');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req?.method === 'OPTIONS') {
    if (origin && !allowedOrigin) {
      res.status(403).json({ ok: false, error: 'Origin not allowed by CORS policy' });
      return true;
    }
    res.status(204).end();
    return true;
  }

  return false;
}

export function validatePinFormat(rawPin: string): { valid: boolean; clean: string; reason?: string } {
  const clean = String(rawPin || '').trim();
  if (!/^\d{4,6}$/.test(clean)) {
    return { valid: false, clean: '', reason: 'Transaction PIN must be 4 to 6 digits.' };
  }
  return { valid: true, clean };
}

export function hashTransactionPin(pin: string): { hash: string; salt: string } {
  const check = validatePinFormat(pin);
  if (!check.valid) {
    throw new Error(check.reason || 'Invalid PIN format');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(check.clean, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function hashSecretPassword(password: string): { hash: string; salt: string } {
  const clean = String(password || '');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifySecretPassword(password: string, hash: string, salt: string): boolean {
  if (!password || !hash || !salt) return false;
  try {
    const derivedHex = crypto.scryptSync(password, salt, 64).toString('hex');
    const a = Buffer.from(derivedHex, 'hex');
    const b = Buffer.from(hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function verifyTransactionPinRecord(
  userData: any,
  suppliedPin: string
): {
  ok: boolean;
  code: 'OK' | 'PIN_NOT_SET' | 'LOCKED' | 'INVALID_PIN' | 'INVALID_FORMAT';
  reason?: string;
  needsHashUpgrade?: boolean;
  lockedUntilMs?: number;
} {
  const nowMs = Date.now();
  const lockedUntilMs = Number(userData?.pinLockedUntilMs || 0);
  if (lockedUntilMs > nowMs) {
    const minsLeft = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 60000));
    return {
      ok: false,
      code: 'LOCKED',
      lockedUntilMs,
      reason: `PIN imefungwa kwa muda kutokana na majaribio mengi yasiyo sahihi. Jaribu tena baada ya dakika ${minsLeft}.`,
    };
  }

  const storedHash = String(userData?.walletPinHash || '').trim();
  const storedSalt = String(userData?.walletPinSalt || '').trim();
  const legacyPlainPin = String(userData?.walletPin || userData?.pin || '').trim();

  if (!storedHash && !legacyPlainPin) {
    return {
      ok: false,
      code: 'PIN_NOT_SET',
      reason: 'Hujasajili PIN ya miamala bado. Tafadhali weka PIN ya tarakimu 4 kwenye wasifu wa PapoPay.',
    };
  }

  const format = validatePinFormat(suppliedPin);
  if (!format.valid) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      reason: 'Weka PIN sahihi ya tarakimu 4 hadi 6.',
    };
  }

  if (storedHash && storedSalt) {
    const candidateHex = crypto.scryptSync(format.clean, storedSalt, 64).toString('hex');
    const a = Buffer.from(candidateHex, 'hex');
    const b = Buffer.from(storedHash, 'hex');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { ok: true, code: 'OK' };
    }
    return {
      ok: false,
      code: 'INVALID_PIN',
      reason: 'PIN ya muamala si sahihi. Tafadhali jaribu tena.',
    };
  }

  // Backward compatibility for legacy plaintext PIN records — triggers upgrade on success
  if (legacyPlainPin && legacyPlainPin === format.clean) {
    return { ok: true, code: 'OK', needsHashUpgrade: true };
  }

  return {
    ok: false,
    code: 'INVALID_PIN',
    reason: 'PIN ya muamala si sahihi. Tafadhali jaribu tena.',
  };
}

export function normalizeUsername(raw: string): {
  valid: boolean;
  lower: string;
  handle: string;
  reason?: string;
} {
  const stripped = String(raw || '').trim().replace(/^@+/, '');
  if (!stripped) {
    return { valid: false, lower: '', handle: '', reason: 'Username haiwezi kuwa tupu.' };
  }
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(stripped)) {
    return {
      valid: false,
      lower: '',
      handle: '',
      reason: 'Username lazima iwe na herufi, namba au "_" kati ya 3 na 24.',
    };
  }
  const lower = stripped.toLowerCase();
  const reserved = new Set(['admin', 'papopay', 'papohapo', 'support', 'system', 'root', 'wallet', 'dalipay']);
  if (reserved.has(lower)) {
    return {
      valid: false,
      lower: '',
      handle: '',
      reason: 'Username hii imehifadhiwa na mfumo. Chagua jina jingine.',
    };
  }
  return {
    valid: true,
    lower,
    handle: `@${lower}`,
  };
}

export function maskWalletId(walletId?: string | null): string {
  const clean = String(walletId || '').trim().toUpperCase();
  if (!clean) return 'PP***';
  if (clean.length <= 5) return `${clean.slice(0, 2)}***`;
  return `${clean.slice(0, 2)}***${clean.slice(-4)}`;
}

const DEFAULT_PRIMARY_ADMIN_EMAIL = 'aicodtznation@gmail.com';
const EPHEMERAL_FALLBACK_WA_SECRET = crypto.randomBytes(32).toString('hex');

export function normalizeTz9Digits(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 9) return '';
  return digits.slice(-9);
}

function getWhatsAppWalletTokenSecret(): string {
  const fromEnv = String(
    process.env.PAPOPAY_WA_TOKEN_SECRET ||
      process.env.SESSION_SECRET ||
      process.env.META_APP_SECRET ||
      process.env.DALIPAY_CALLBACK_SECRET ||
      process.env.GEMINI_API_KEY ||
      ''
  ).trim();
  if (fromEnv) {
    return crypto.createHash('sha256').update(`papopay-wa:${fromEnv}`).digest('hex');
  }
  return EPHEMERAL_FALLBACK_WA_SECRET;
}

export function signWhatsAppWalletToken(phone: string, ttlMs = 24 * 60 * 60 * 1000): string {
  const norm9 = normalizeTz9Digits(phone);
  if (!norm9) return '';
  const exp = Date.now() + Math.max(60_000, ttlMs);
  const payload = `${norm9}.${exp}`;
  const sig = crypto
    .createHmac('sha256', getWhatsAppWalletTokenSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  return `${payload}.${sig}`;
}

export function verifyWhatsAppWalletToken(token: string | undefined | null, phone: string | undefined | null): boolean {
  const cleanToken = String(token || '').trim();
  const target9 = normalizeTz9Digits(phone);
  if (!cleanToken || !target9) return false;
  const parts = cleanToken.split('.');
  if (parts.length !== 3) return false;
  const [tokPhone9, expStr, sigHex] = parts;
  if (tokPhone9 !== target9) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expected = crypto
    .createHmac('sha256', getWhatsAppWalletTokenSecret())
    .update(`${tokPhone9}.${expStr}`)
    .digest('hex')
    .slice(0, 32);
  const a = Buffer.from(sigHex, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function authorizeWalletOwnerOrAdmin(
  authHeader: string | string[] | undefined,
  dbAdmin: any,
  target: { uid?: string; phone?: string; waToken?: string }
): Promise<WalletAuthResult> {
  const targetUid = String(target.uid || '').trim();
  const targetPhone9 = normalizeTz9Digits(target.phone);

  // 1. Signed WhatsApp Wallet Token bound to the exact phone number
  if (target.waToken && targetPhone9 && verifyWhatsAppWalletToken(target.waToken, targetPhone9)) {
    return { ok: true, via: 'wa_token' };
  }

  // 2. Firebase Bearer Token (Account Owner OR Admin)
  const rawHeader = Array.isArray(authHeader) ? authHeader[0] : String(authHeader || '');
  if (!/^Bearer\s+.+$/i.test(rawHeader)) {
    return {
      ok: false,
      status: 401,
      error: 'Kwa faragha ya mteja, salio linapatikana kwa mmiliki mwenyewe kupitia akaunti yake ya PapoPay au WhatsApp.',
    };
  }

  const authRes = await verifyUserBearerToken(rawHeader);
  if (!authRes.ok || !authRes.user) {
    return { ok: false, status: authRes.status || 401, error: authRes.error || 'Authentication failed.' };
  }

  const caller = authRes.user;
  if (targetUid && caller.uid === targetUid) {
    return { ok: true, via: 'bearer', callerUid: caller.uid };
  }

  const tokenPhone9 = normalizeTz9Digits(caller.phoneNumber);
  if (targetPhone9 && tokenPhone9 && tokenPhone9 === targetPhone9) {
    return { ok: true, via: 'bearer', callerUid: caller.uid };
  }

  const idToken = rawHeader.replace(/^Bearer\s+/i, '').trim();

  if (dbAdmin || idToken) {
    try {
      const callerSnap = dbAdmin
        ? await dbAdmin.collection('users').doc(caller.uid).get().catch(() => null)
        : null;
      let callerData: Record<string, any> | null = callerSnap?.exists ? callerSnap.data() || {} : null;

      if (!callerData && idToken) {
        const restUser = await firestoreRestGetDoc('users', caller.uid, idToken);
        if (restUser) {
          callerData = restUser;
          syncInMemoryFirestoreDoc('users', caller.uid, restUser, true);
        }
      }

      if (targetPhone9 && callerData) {
        const callerPhones = [
          callerData.phone,
          callerData.phoneNumber,
          callerData.normalizedPhone,
        ]
          .map((p) => normalizeTz9Digits(String(p || '')))
          .filter(Boolean);
        if (callerPhones.includes(targetPhone9)) {
          return { ok: true, via: 'bearer', callerUid: caller.uid };
        }
      }

      const isPrimaryAdmin = String(caller.email || '').toLowerCase() === DEFAULT_PRIMARY_ADMIN_EMAIL;
      if (isPrimaryAdmin || String(callerData?.role || '').toLowerCase() === 'admin') {
        return { ok: true, via: 'admin', callerUid: caller.uid };
      }

      const adminSnap = dbAdmin
        ? await dbAdmin.collection('admins').doc(caller.uid).get().catch(() => null)
        : null;
      if (adminSnap?.exists) {
        return { ok: true, via: 'admin', callerUid: caller.uid };
      }

      if (idToken) {
        const restAdmin = await firestoreRestGetDoc('admins', caller.uid, idToken);
        if (restAdmin) {
          syncInMemoryFirestoreDoc('admins', caller.uid, restAdmin, true);
          return { ok: true, via: 'admin', callerUid: caller.uid };
        }
      }
    } catch {}
  }

  return {
    ok: false,
    status: 403,
    error: 'Huruhusiwi kuona salio au miamala ya mteja mwingine.',
  };
}
