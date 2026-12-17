import { beforeEach, describe, expect, it } from 'vitest';
import { paymentEvents } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import type { Env } from '../../src/env';
import { app } from '../helpers/api';
import { resetDatabase, testDb } from '../helpers/db';

const db = testDb();
const SECRET = 'integration-webhook-secret-value';
const validBody = { sender: 'unknown', message: 'hello' };
const secretHeader = { 'x-sms-gateway-secret': SECRET };

function env(overrides: Record<string, unknown> = {}): Env {
  return { ...(process.env as unknown as Env), MACRODROID_WEBHOOK_SECRET: SECRET, ...overrides } as unknown as Env;
}

function post(body: unknown, headers: Record<string, string>, overrides: Record<string, unknown> = {}) {
  return app.request(
    '/v1/webhooks/macrodroid',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    },
    env(overrides),
  );
}

beforeEach(async () => {
  resetRateLimits();
  await resetDatabase(db);
});

describe('MacroDroid webhook authentication', () => {
  it('rejects a wrong secret without writing anything', async () => {
    const response = await post(validBody, { 'x-sms-gateway-secret': 'wrong' });
    expect(response.status).toBe(401);
    expect(await db.select().from(paymentEvents)).toHaveLength(0);
  });

  it('rejects a missing secret without writing anything', async () => {
    const response = await post(validBody, {});
    expect(response.status).toBe(401);
    expect(await db.select().from(paymentEvents)).toHaveLength(0);
  });

  it('accepts a valid secret and records the event', async () => {
    const response = await post(validBody, secretHeader);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { status: string }).status).toBe('IGNORED');
    expect(await db.select().from(paymentEvents)).toHaveLength(1);
  });

  it('deduplicates an exact replay', async () => {
    expect((await post(validBody, secretHeader)).status).toBe(200);
    const replay = await post(validBody, secretHeader);
    expect(replay.status).toBe(200);
    expect(((await replay.json()) as { status: string }).status).toBe('DUPLICATE');
    expect(await db.select().from(paymentEvents)).toHaveLength(1);
  });

  it('rejects a missing or stale timestamp when freshness is required, before any write', async () => {
    const overrides = { MACRODROID_REQUIRE_FRESHNESS: 'true' };
    expect((await post(validBody, secretHeader, overrides)).status).toBe(401);
    const stale = await post(validBody, { ...secretHeader, 'x-sms-timestamp': '1000000000' }, overrides);
    expect(stale.status).toBe(401);
    expect(await db.select().from(paymentEvents)).toHaveLength(0);
  });

  it('accepts a fresh timestamp when freshness is required', async () => {
    const now = Math.floor(Date.now() / 1000);
    const response = await post(
      validBody,
      { ...secretHeader, 'x-sms-timestamp': String(now) },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );
    expect(response.status).toBe(200);
    expect(await db.select().from(paymentEvents)).toHaveLength(1);
  });

  it('enforces the IP allowlist when configured', async () => {
    const overrides = { MACRODROID_IP_ALLOWLIST: '203.0.113.7' };
    const blocked = await post(validBody, { ...secretHeader, 'cf-connecting-ip': '198.51.100.9' }, overrides);
    expect(blocked.status).toBe(403);
    expect(await db.select().from(paymentEvents)).toHaveLength(0);

    const allowed = await post(validBody, { ...secretHeader, 'cf-connecting-ip': '203.0.113.7' }, overrides);
    expect(allowed.status).toBe(200);
    expect(await db.select().from(paymentEvents)).toHaveLength(1);
  });
});
