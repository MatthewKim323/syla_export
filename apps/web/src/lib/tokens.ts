import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/**
 * Device tokens and pairing codes.
 *
 * Only hashes are persisted. A database dump must not be enough to impersonate
 * a student's browser.
 */

/** Long-lived credential the extension stores and sends on every ingest call. */
export function generateDeviceToken(): string {
  return `syla_dev_${randomBytes(32).toString("hex")}`;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Compare two hex hashes without leaking timing. Both are hex digests of a
 * fixed length, so a length mismatch is already a mismatch.
 */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

// Crockford-ish: no I, L, O, U, so a student reading a code off the screen
// cannot confuse it with 1, 0, or produce an unfortunate word.
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Human-transcribable pairing code, formatted as XXXX-XXXX. */
export function generatePairingCode(): string {
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

/** Accept lowercase and missing dashes, since students will type it by hand. */
export function normalizePairingCode(input: string): string {
  const cleaned = input.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return cleaned.length === 8 ? `${cleaned.slice(0, 4)}-${cleaned.slice(4)}` : cleaned;
}

export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;
