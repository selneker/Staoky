import { randomBytes } from './crypto';

/** Crockford base32 without I, L, O, U: unambiguous when read out loud. */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function randomCode(length: number): string {
  const bytes = randomBytes(length);
  let output = '';
  for (const byte of bytes) output += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return output;
}

/** Customer-facing payment reference, e.g. `ST-7K4M2Q`. */
export function paymentReference(): string {
  return `ST-${randomCode(6)}`;
}

/** Customer-facing order number, e.g. `ST-261213-8F3K2`. */
export function orderNumber(now = new Date()): string {
  const year = String(now.getUTCFullYear()).slice(-2);
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `ST-${year}${month}${day}-${randomCode(5)}`;
}

export function newId(): string {
  return crypto.randomUUID();
}
