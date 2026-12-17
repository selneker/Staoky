import { describe, expect, it } from 'vitest';
import { checkRateLimitKv } from '../../src/lib/rate-limit';

function fakeKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
  } as unknown as KVNamespace;
}

const NOW = Date.UTC(2026, 11, 17, 12, 0, 0);

describe('KV-backed rate limiting', () => {
  it('allows up to the limit then refuses until the window rolls over', async () => {
    const kv = fakeKv();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await checkRateLimitKv(kv, 'kv:test', 3, 60, NOW)).allowed).toBe(true);
    }
    const blocked = await checkRateLimitKv(kv, 'kv:test', 3, 60, NOW + 1_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // The next fixed window starts clean.
    expect((await checkRateLimitKv(kv, 'kv:test', 3, 60, NOW + 60_000)).allowed).toBe(true);
  });

  it('isolates counters per key', async () => {
    const kv = fakeKv();
    expect((await checkRateLimitKv(kv, 'kv:a', 1, 60, NOW)).allowed).toBe(true);
    expect((await checkRateLimitKv(kv, 'kv:a', 1, 60, NOW)).allowed).toBe(false);
    expect((await checkRateLimitKv(kv, 'kv:b', 1, 60, NOW)).allowed).toBe(true);
  });

  it('treats a non-positive limit as unlimited', async () => {
    const kv = fakeKv();
    expect((await checkRateLimitKv(kv, 'kv:off', 0, 60, NOW)).allowed).toBe(true);
    expect((await checkRateLimitKv(kv, 'kv:off', 0, 60, NOW)).allowed).toBe(true);
  });
});