import { beforeEach, describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  hmacSha256Hex,
  randomDigits,
  randomToken,
  sha256Hex,
  timingSafeEqual,
} from '../../src/lib/crypto';
import { normalizeEmail } from '../../src/services/auth.service';
import { checkRateLimit, resetRateLimits } from '../../src/lib/rate-limit';

describe('crypto primitives', () => {
  it('round-trips base64url', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255]);
    expect([...base64UrlDecode(base64UrlEncode(bytes))]).toEqual([...bytes]);
    expect(base64UrlEncode(bytes)).not.toMatch(/[+/=]/);
  });

  it('compares strings in constant time', async () => {
    expect(await timingSafeEqual('abc', 'abc')).toBe(true);
    expect(await timingSafeEqual('abc', 'abd')).toBe(false);
    expect(await timingSafeEqual('abc', 'abcd')).toBe(false);
  });

  it('matches the documented HMAC-SHA256 value', async () => {
    // echo -n "hello" | openssl dgst -sha256 -hmac "key"
    expect(await hmacSha256Hex('key', 'hello')).toBe('9307b3b915efb5171ff14d8cb55fbcc798c6c0ef1456d66ded1a6aa723a58b7b');
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('generates uniform OTP digits and high-entropy session tokens', () => {
    const code = randomDigits(6);
    expect(code).toMatch(/^\d{6}$/);

    // A biased generator would leave some digit missing over 6 000 draws.
    const digits = new Set(randomDigits(6_000));
    expect(digits.size).toBe(10);

    const token = randomToken(32);
    expect(token.length).toBeGreaterThanOrEqual(42);
    expect(randomToken(32)).not.toBe(token);
  });
});

describe('email handling', () => {
  it('normalizes case and whitespace so challenges are per address, not per spelling', () => {
    expect(normalizeEmail('  Customer@Example.MG ')).toBe('customer@example.mg');
  });
});

describe('rate limiting', () => {
  beforeEach(() => resetRateLimits());

  it('allows up to the limit then refuses with a retry delay', () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(checkRateLimit('unit:test', 3, 60).allowed).toBe(true);
    }
    const blocked = checkRateLimit('unit:test', 3, 60);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('isolates counters per key', () => {
    expect(checkRateLimit('unit:a', 1, 60).allowed).toBe(true);
    expect(checkRateLimit('unit:a', 1, 60).allowed).toBe(false);
    expect(checkRateLimit('unit:b', 1, 60).allowed).toBe(true);
  });
});
