/**
 * Generates a collision-resistant transaction reference ID (e.g., POS-SALE-M4K9Z2-A1B2C3)
 * combining a monotonic base36 timestamp with random entropy to prevent duplicate IDs.
 */
export function createUniqueTxId(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()
      : Math.floor(100000 + Math.random() * 900000).toString(36).toUpperCase().padStart(4, '0');
  return `${prefix}-${ts}-${rand}`;
}
