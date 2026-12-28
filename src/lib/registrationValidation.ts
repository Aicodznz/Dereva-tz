/**
 * Shared phone/NIDA normalization and biometric threshold constants.
 * Used as a single source of truth by both frontend registration flows and server endpoints.
 */

export const FACE_DESCRIPTOR_LENGTH = 128;
export const PALM_DESCRIPTOR_LENGTH = 96;

/**
 * Calibrated ResNet-34 face match threshold (Euclidean distance on normalized 128-D descriptors).
 * Smaller distance = more similar faces. Match ONLY when `distance < KIZINGITI_USO`.
 */
export const KIZINGITI_USO = 0.45;
export const KIZINGITI_KIGANJA = 0.68;

/**
 * Normalizes a Tanzanian phone number so `07...`, `2557...`, `+2557...` (and `06...`/`2556...`/`+2556...`)
 * all resolve to the exact same canonical format: `255` + `[67]\d{8}` (12 digits).
 * Throws a clear Kiswahili Error if the number is invalid.
 */
export function safishaSimu(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  const m = digits.match(/^(?:255|0)?([67]\d{8})$/);
  if (!m) {
    throw new Error('Namba ya simu si sahihi');
  }
  return `255${m[1]}`;
}

/**
 * Safe non-throwing variant of `safishaSimu`. Returns `null` if invalid.
 */
export function trySafishaSimu(raw: string | undefined | null): string | null {
  try {
    return safishaSimu(String(raw ?? ''));
  } catch {
    return null;
  }
}

/**
 * Returns all legacy/canonical string representations for backwards-compatible Firestore lookups.
 * E.g. for `0754123456` -> `["255754123456", "0754123456", "+255754123456"]`.
 */
export function getPhoneLookupVariants(raw: string | undefined | null): string[] {
  const canonical = trySafishaSimu(raw);
  if (!canonical) {
    const trimmed = String(raw ?? '').trim();
    return trimmed ? [trimmed] : [];
  }
  const last9 = canonical.slice(3);
  return Array.from(new Set([canonical, `0${last9}`, `+${canonical}`]));
}

/**
 * Normalizes a Tanzanian NIDA number by stripping hyphens/spaces/non-digits.
 * Throws a clear Kiswahili Error unless it contains exactly 20 digits.
 */
export function safishaNida(raw: string): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (d.length !== 20) {
    throw new Error('Namba ya NIDA lazima iwe na tarakimu 20');
  }
  return d;
}

/**
 * Safe non-throwing variant of `safishaNida`. Returns `null` if invalid.
 */
export function trySafishaNida(raw: string | undefined | null): string | null {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length === 20 ? d : null;
}

/**
 * Returns both stripped (20-digit) and hyphenated (`YYYYMMDD-XXXXX-XXXXX-XX`) NIDA variants
 * so legacy Firestore records stored with dashes are also detected during uniqueness checks.
 */
export function getNidaLookupVariants(raw: string | undefined | null): string[] {
  const clean = trySafishaNida(raw);
  if (!clean) return [];
  const dashed = `${clean.slice(0, 8)}-${clean.slice(8, 13)}-${clean.slice(13, 18)}-${clean.slice(18, 20)}`;
  return [clean, dashed];
}

/**
 * Strict validator for numeric biometric descriptor vectors.
 * Rejects empty, wrong-length, NaN/Infinity, or near-zero vectors.
 */
export function isValidDescriptorVector(vec: unknown, expectedLength: number): vec is number[] {
  if (!Array.isArray(vec) || vec.length !== expectedLength) return false;
  let sumSq = 0;
  for (let i = 0; i < expectedLength; i++) {
    const v = Number(vec[i]);
    if (!Number.isFinite(v)) return false;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq) >= 1e-4;
}
