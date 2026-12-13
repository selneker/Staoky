import { describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  decryptSecret,
  encryptSecret,
  hashPassword,
  hmacSha256Hex,
  sha256Hex,
  timingSafeEqual,
  utf8,
  verifyPassword,
} from '../../src/lib/crypto';
import { signAccessToken, verifyAccessToken } from '../../src/lib/jwt';
import {
  decodeBase32,
  encodeBase32,
  generateTotp,
  generateTotpSecret,
  otpauthUrl,
  verifyTotp,
} from '../../src/lib/totp';

const SECRET = 'test-secret-with-at-least-32-characters';
const ENCRYPTION_KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

describe('crypto primitives', () => {
  it('round-trips base64url', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255]);
    expect([...base64UrlDecode(base64UrlEncode(bytes))]).toEqual([...bytes]);
    expect(base64UrlEncode(bytes)).not.toMatch(/[+/=]/);
  });

  it('hashes and verifies passwords', async () => {
    const stored = await hashPassword('CorrectHorse123');
    expect(stored.startsWith('pbkdf2-sha256$')).toBe(true);
    expect(await verifyPassword('CorrectHorse123', stored)).toBe(true);
    expect(await verifyPassword('wrong', stored)).toBe(false);
    expect(await verifyPassword('CorrectHorse123', 'garbage')).toBe(false);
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

  it('encrypts and decrypts the TOTP secret with AES-GCM', async () => {
    const envelope = await encryptSecret('JBSWY3DPEHPK3PXP', ENCRYPTION_KEY);
    expect(envelope).not.toContain('JBSWY3DPEHPK3PXP');
    expect(await decryptSecret(envelope, ENCRYPTION_KEY)).toBe('JBSWY3DPEHPK3PXP');
    await expect(decryptSecret(envelope, 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=')).rejects.toThrow();
  });
});

describe('access tokens', () => {
  it('signs and verifies a token', async () => {
    const { token, expiresAt } = await signAccessToken({
      subject: 'customer-1',
      audience: 'customer',
      secret: SECRET,
      ttlSeconds: 900,
    });
    const claims = await verifyAccessToken(token, SECRET, 'customer');
    expect(claims.sub).toBe('customer-1');
    expect(claims.aud).toBe('customer');
    expect(expiresAt.getTime()).toBe(claims.exp * 1000);
  });

  it('rejects a token signed with another secret', async () => {
    const { token } = await signAccessToken({
      subject: 'admin-1',
      audience: 'admin',
      secret: SECRET,
      ttlSeconds: 900,
    });
    await expect(verifyAccessToken(token, `${SECRET}x`, 'admin')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('rejects the wrong audience (a customer token cannot open the admin API)', async () => {
    const { token } = await signAccessToken({
      subject: 'customer-1',
      audience: 'customer',
      secret: SECRET,
      ttlSeconds: 900,
    });
    await expect(verifyAccessToken(token, SECRET, 'admin')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('rejects an expired token', async () => {
    const { token } = await signAccessToken({
      subject: 'customer-1',
      audience: 'customer',
      secret: SECRET,
      ttlSeconds: -10,
    });
    await expect(verifyAccessToken(token, SECRET, 'customer')).rejects.toMatchObject({ message: 'Token expired' });
  });

  it('rejects a tampered payload', async () => {
    const { token } = await signAccessToken({
      subject: 'customer-1',
      audience: 'customer',
      secret: SECRET,
      ttlSeconds: 900,
    });
    const [header, , signature] = token.split('.');
    const forged = base64UrlEncode(utf8(JSON.stringify({ sub: 'someone-else', aud: 'customer', typ: 'access', exp: 9e9 })));
    await expect(verifyAccessToken(`${header}.${forged}.${signature}`, SECRET, 'customer')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });
});

describe('TOTP', () => {
  it('round-trips base32', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect([...decodeBase32(encodeBase32(bytes))]).toEqual([...bytes]);
  });

  it('generates a verification code that is accepted in the current window', async () => {
    const secret = generateTotpSecret();
    const time = Date.parse('2026-12-13T10:00:00Z');
    const code = await generateTotp(secret, { time });
    expect(code).toMatch(/^\d{6}$/);
    expect(await verifyTotp(secret, code, { time })).toBe(true);
    expect(await verifyTotp(secret, code, { time: time + 90_000 })).toBe(false);
    expect(await verifyTotp(secret, 'abcdef', { time })).toBe(false);
  });

  it('matches a known RFC 6238 test vector (SHA-1, 8 digits truncated to 6)', async () => {
    // RFC 6238 appendix B, secret "12345678901234567890" as base32.
    const secret = encodeBase32(utf8('12345678901234567890'));
    const code = await generateTotp(secret, { time: 59_000, digits: 6 });
    // RFC value at T=59 is 94287082; six-digit TOTP is its last six digits.
    expect(code).toBe('287082');
  });

  it('builds an otpauth URL for authenticator apps', () => {
    const url = otpauthUrl({ secret: 'JBSWY3DPEHPK3PXP', account: 'admin@gasytopup.mg', issuer: 'GasyTopup' });
    expect(url).toContain('otpauth://totp/');
    expect(url).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(url).toContain('issuer=GasyTopup');
  });
});
