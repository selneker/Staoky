const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function utf8(value: string): Uint8Array {
  return encoder.encode(value);
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function base64Decode(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

export function base64Encode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const data = typeof value === 'string' ? utf8(value) : value;
  return toHex(await crypto.subtle.digest('SHA-256', data as BufferSource));
}

export async function hmacSha256Hex(secret: string, value: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8(secret) as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const data = typeof value === 'string' ? utf8(value) : value;
  return toHex(await crypto.subtle.sign('HMAC', key, data as BufferSource));
}

/** Length-independent comparison of two already-derived strings. */
export async function timingSafeEqual(left: string, right: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256Hex(left), sha256Hex(right)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

export function randomToken(length = 32): string {
  return base64UrlEncode(randomBytes(length));
}

/**
 * Cryptographically uniform digits, e.g. for a 6-digit OTP. Rejection sampling
 * keeps every digit equally likely (modulo bias would favour 0-5).
 */
export function randomDigits(length: number): string {
  const max = Math.floor(4294967296 / 10) * 10;
  let output = '';
  while (output.length < length) {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    const value = buffer[0]!;
    if (value >= max) continue;
    output += String(value % 10);
  }
  return output;
}
