import fs from 'fs';
import path from 'path';

export interface StoredPinVaultEntry {
  walletPinHash: string;
  walletPinSalt: string;
  pinUpdatedAt: string;
  pinUpdatedAtMs: number;
  uid?: string;
  linkedUids?: string[];
  normalizedPhone?: string;
}

const PIN_VAULT_PATH = path.join(process.cwd(), '.papopay-pin-vault.json');

let vaultLoaded = false;
const pinVaultMap = new Map<string, StoredPinVaultEntry>();

function normalizeDigitsLast9(raw?: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 9) return '';
  return digits.slice(-9);
}

function normalizePhoneKey(raw?: string): string {
  const last9 = normalizeDigitsLast9(raw);
  return last9 ? `phone:255${last9}` : '';
}

function uidKey(raw?: string): string {
  const clean = String(raw || '').trim();
  return clean ? `uid:${clean}` : '';
}

function ensurePinVaultHydrated(): void {
  if (vaultLoaded || process.env.TEST_FORCE_MEMORY_DB === '1') return;
  vaultLoaded = true;
  try {
    if (!fs.existsSync(PIN_VAULT_PATH)) return;
    const raw = fs.readFileSync(PIN_VAULT_PATH, 'utf8');
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed as Record<string, any>)) {
      if (!k || !v || typeof v !== 'object') continue;
      if (!v.walletPinHash || !v.walletPinSalt) continue;
      pinVaultMap.set(k, {
        walletPinHash: String(v.walletPinHash),
        walletPinSalt: String(v.walletPinSalt),
        pinUpdatedAt: String(v.pinUpdatedAt || new Date(Number(v.pinUpdatedAtMs || Date.now())).toISOString()),
        pinUpdatedAtMs: Number(v.pinUpdatedAtMs || Date.parse(String(v.pinUpdatedAt || '')) || 0),
        uid: v.uid ? String(v.uid) : undefined,
        linkedUids: Array.isArray(v.linkedUids) ? v.linkedUids.map(String).filter(Boolean) : undefined,
        normalizedPhone: v.normalizedPhone ? String(v.normalizedPhone) : undefined,
      });
    }
  } catch (err: any) {
    console.warn('[pinVault] Hydration skipped:', err?.message || err);
  }
}

function flushPinVaultNow(): void {
  if (process.env.TEST_FORCE_MEMORY_DB === '1') return;
  try {
    const out: Record<string, StoredPinVaultEntry> = {};
    for (const [k, v] of pinVaultMap.entries()) {
      out[k] = v;
    }
    const tmp = `${PIN_VAULT_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, PIN_VAULT_PATH);
  } catch (err: any) {
    console.warn('[pinVault] Persist warning:', err?.message || err);
  }
}

/**
 * Persist a server-side scrypt PIN hash & salt across all linked identifiers
 * so a customer's Transaction PIN is never lost across restarts or stub merges.
 * Strictly server-only (mode 0600); never returned to clients.
 */
export function savePinToVault(params: {
  uid?: string;
  linkedUids?: string[];
  phone?: string;
  hash: string;
  salt: string;
  pinUpdatedAt?: string;
}): void {
  if (!params.hash || !params.salt) return;
  ensurePinVaultHydrated();

  const pinUpdatedAt = params.pinUpdatedAt || new Date().toISOString();
  const pinUpdatedAtMs = Date.parse(pinUpdatedAt) || Date.now();
  const last9 = normalizeDigitsLast9(params.phone);
  const normalizedPhone = last9 ? `255${last9}` : undefined;
  const allUids = Array.from(
    new Set([params.uid, ...(params.linkedUids || [])].map((u) => String(u || '').trim()).filter(Boolean))
  );

  const entry: StoredPinVaultEntry = {
    walletPinHash: String(params.hash).trim(),
    walletPinSalt: String(params.salt).trim(),
    pinUpdatedAt,
    pinUpdatedAtMs,
    uid: allUids[0],
    linkedUids: allUids,
    normalizedPhone,
  };

  let changed = false;
  for (const id of allUids) {
    const k = uidKey(id);
    if (k) {
      pinVaultMap.set(k, entry);
      changed = true;
    }
  }
  const pKey = normalizePhoneKey(params.phone);
  if (pKey) {
    pinVaultMap.set(pKey, entry);
    changed = true;
  }
  if (changed) {
    flushPinVaultNow();
  }
}

/**
 * Lookup the newest valid scrypt PIN entry across uid, linkedUids, and normalized phone.
 */
export function lookupPinInVault(params: {
  uid?: string;
  linkedUids?: string[];
  phone?: string;
}): StoredPinVaultEntry | null {
  ensurePinVaultHydrated();
  const candidates: StoredPinVaultEntry[] = [];

  const allUids = Array.from(
    new Set([params.uid, ...(params.linkedUids || [])].map((u) => String(u || '').trim()).filter(Boolean))
  );
  for (const id of allUids) {
    const k = uidKey(id);
    const hit = k ? pinVaultMap.get(k) : undefined;
    if (hit?.walletPinHash && hit?.walletPinSalt) {
      candidates.push(hit);
    }
  }
  const pKey = normalizePhoneKey(params.phone);
  if (pKey) {
    const hit = pinVaultMap.get(pKey);
    if (hit?.walletPinHash && hit?.walletPinSalt) {
      candidates.push(hit);
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => Number(b.pinUpdatedAtMs || 0) - Number(a.pinUpdatedAtMs || 0));
  return candidates[0];
}

/**
 * Clear a customer's PIN from the vault when explicitly reset by an Admin.
 */
export function clearPinFromVault(params: {
  uid?: string;
  linkedUids?: string[];
  phone?: string;
}): void {
  ensurePinVaultHydrated();
  let changed = false;
  const allUids = new Set(
    [params.uid, ...(params.linkedUids || [])].map((u) => String(u || '').trim()).filter(Boolean)
  );
  const pKey = normalizePhoneKey(params.phone);

  for (const id of allUids) {
    if (pinVaultMap.delete(uidKey(id))) changed = true;
  }
  if (pKey && pinVaultMap.delete(pKey)) changed = true;

  // Also clear any cross-linked entries pointing to the same uid or normalized phone
  const normPhone = pKey ? pKey.replace(/^phone:/, '') : '';
  for (const [k, v] of Array.from(pinVaultMap.entries())) {
    const matchesUid =
      (v.uid && allUids.has(v.uid)) ||
      (Array.isArray(v.linkedUids) && v.linkedUids.some((id) => allUids.has(id)));
    const matchesPhone = Boolean(normPhone && v.normalizedPhone === normPhone);
    if (matchesUid || matchesPhone) {
      pinVaultMap.delete(k);
      changed = true;
    }
  }

  if (changed) {
    flushPinVaultNow();
  }
}
