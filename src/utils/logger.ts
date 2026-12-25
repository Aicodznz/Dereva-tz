/**
 * Logs diagnostic messages only during local development so production consoles stay clean.
 */
export function debugLog(...args: unknown[]): void {
  if (import.meta.env.DEV) {
    console.log(...args);
  }
}
