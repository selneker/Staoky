import { describe, expect, it } from 'vitest';
import { isTimestampFresh } from '../../src/lib/request-freshness';

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0); // fixed clock: 1765972800000 ms
const NOW_SECONDS = NOW / 1000;

describe('webhook timestamp freshness', () => {
  it('accepts a timestamp inside the tolerance window', () => {
    expect(isTimestampFresh(String(NOW_SECONDS), 300, NOW)).toBe(true);
    expect(isTimestampFresh(String(NOW_SECONDS - 299), 300, NOW)).toBe(true);
    expect(isTimestampFresh(String(NOW_SECONDS + 299), 300, NOW)).toBe(true);
  });

  it('rejects a timestamp outside the window in either direction', () => {
    expect(isTimestampFresh(String(NOW_SECONDS - 301), 300, NOW)).toBe(false);
    // A far-future timestamp must not extend a captured request.
    expect(isTimestampFresh(String(NOW_SECONDS + 301), 300, NOW)).toBe(false);
    expect(isTimestampFresh(String(NOW_SECONDS + 86_400), 300, NOW)).toBe(false);
  });

  it('rejects missing, empty and non-numeric values', () => {
    expect(isTimestampFresh(undefined, 300, NOW)).toBe(false);
    expect(isTimestampFresh(null, 300, NOW)).toBe(false);
    expect(isTimestampFresh('', 300, NOW)).toBe(false);
    expect(isTimestampFresh('   ', 300, NOW)).toBe(false);
    expect(isTimestampFresh('not-a-number', 300, NOW)).toBe(false);
    expect(isTimestampFresh('NaN', 300, NOW)).toBe(false);
    expect(isTimestampFresh('0', 300, NOW)).toBe(false);
    expect(isTimestampFresh('-5', 300, NOW)).toBe(false);
  });

  it('tolerates surrounding whitespace', () => {
    expect(isTimestampFresh(`  ${NOW_SECONDS}  `, 300, NOW)).toBe(true);
  });
});
