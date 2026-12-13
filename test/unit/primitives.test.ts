import { describe, expect, it } from 'vitest';
import { decimalString, formatMga, priceWithMargin, usdToMga } from '../../src/lib/money';
import { isMalagasyMobile, maskMsisdn, normalizeMsisdn } from '../../src/lib/phone';
import { orderNumber, paymentReference } from '../../src/lib/ids';
import { checkRateLimit, resetRateLimits } from '../../src/lib/rate-limit';

describe('money', () => {
  it('rounds the USD conversion up so the shop never sells below cost', () => {
    expect(usdToMga('0.950000', 4500)).toBe(4275);
    expect(usdToMga('0.000001', 4500)).toBe(1);
    expect(usdToMga(1, 4500)).toBe(4500);
  });

  it('adds the fixed margin on top of the cost', () => {
    expect(priceWithMargin('0.95', 4500, 500)).toBe(4775);
    expect(priceWithMargin('0.95', 4500, -10)).toBe(4275);
  });

  it('rejects invalid USD amounts', () => {
    expect(() => usdToMga('abc', 4500)).toThrow();
    expect(() => usdToMga(-1, 4500)).toThrow();
  });

  it('formats Ariary for the UI', () => {
    expect(formatMga(42000)).toContain('Ar');
  });

  it('accepts decimal strings from the supplier and nothing else', () => {
    expect(decimalString('1.500000')).toBe('1.500000');
    expect(decimalString(1.5)).toBe('1.500000');
    expect(decimalString('1,5')).toBeNull();
    expect(decimalString(-2)).toBeNull();
  });
});

describe('phone', () => {
  it('normalises the international form to the local form', () => {
    expect(normalizeMsisdn('+261 34 123 4567')).toBe('0341234567');
    expect(normalizeMsisdn('0341234567')).toBe('0341234567');
    expect(normalizeMsisdn('123')).toBeNull();
  });

  it('recognises Malagasy mobile prefixes only', () => {
    expect(isMalagasyMobile('0341234567')).toBe(true);
    expect(isMalagasyMobile('+261331234567')).toBe(true);
    expect(isMalagasyMobile('0201234567')).toBe(false);
  });

  it('masks numbers in logs and emails', () => {
    expect(maskMsisdn('0341234567')).toBe('0341***67');
    expect(maskMsisdn(null)).toBe('***');
  });
});

describe('identifiers', () => {
  it('builds a readable payment reference', () => {
    expect(paymentReference()).toMatch(/^GT-[0-9A-HJKMNP-TV-Z]{6}$/);
  });

  it('stamps the order number with the UTC date', () => {
    const number = orderNumber(new Date('2026-12-13T23:59:00Z'));
    expect(number).toMatch(/^GT-261213-[0-9A-HJKMNP-TV-Z]{5}$/);
  });
});

describe('rate limiter', () => {
  it('allows requests up to the limit then refuses within the window', () => {
    resetRateLimits();
    const now = 1_000_000;
    expect(checkRateLimit('k', 2, 60, now).allowed).toBe(true);
    expect(checkRateLimit('k', 2, 60, now).allowed).toBe(true);
    const blocked = checkRateLimit('k', 2, 60, now);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(checkRateLimit('k', 2, 60, now + 61_000).allowed).toBe(true);
  });

  it('keeps buckets independent', () => {
    resetRateLimits();
    expect(checkRateLimit('a', 1, 60, 0).allowed).toBe(true);
    expect(checkRateLimit('a', 1, 60, 0).allowed).toBe(false);
    expect(checkRateLimit('b', 1, 60, 0).allowed).toBe(true);
  });
});
