import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { gameProducts, orders, paymentEvents, payments } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import type { Env } from '../../src/env';
import { app, registerCustomer } from '../helpers/api';
import { resetDatabase, seedFixtures, testDb } from '../helpers/db';

/*
 * VULN-001 replay forensics. These tests pin down what the webhook actually
 * guarantees: `external_id` dedupe + the payment CAS prevent double-spend, but
 * the freshness window does NOT stop a modified body or a reused timestamp for a
 * different payment. Run against the disposable `.env.test` branch only.
 */

const db = testDb();
const SECRET = 'replay-review-secret';
const REF_A = 'ST-AAA111';
const REF_B = 'ST-BBB222';

let paymentA: string;
let paymentB: string;

function env(overrides: Record<string, unknown> = {}): Env {
  return { ...(process.env as unknown as Env), MACRODROID_WEBHOOK_SECRET: SECRET, ...overrides } as unknown as Env;
}

/** A message the Orange Money parser accepts: amount, payer number, Trans Id and reference. */
function orangeSms(reference: string, transId: string, amount = 5000): string {
  return `Vous avez recu un transfert de ${amount}Ar venant du 0341234567. Trans Id: ${transId}. Ref ${reference}`;
}

function nowSeconds(): string {
  return String(Math.floor(Date.now() / 1000));
}

async function post(body: unknown, headers: Record<string, string>, overrides: Record<string, unknown> = {}) {
  const response = await app.request(
    '/v1/webhooks/macrodroid',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-sms-gateway-secret': SECRET, ...headers },
      body: JSON.stringify(body),
    },
    env(overrides),
  );
  return { status: response.status, body: (await response.json()) as { status: string; reason?: string } };
}

async function paymentStatus(id: string): Promise<string> {
  const [row] = await db.select({ status: payments.status }).from(payments).where(eq(payments.id, id));
  return row!.status;
}

async function events() {
  return db.select({ externalId: paymentEvents.externalId, status: paymentEvents.status }).from(paymentEvents);
}

async function createOrder(customerId: string, productId: string, gameId: string, n: number): Promise<string> {
  const [order] = await db
    .insert(orders)
    .values({
      orderNumber: `ORD-REPLAY-${n}-${Date.now()}`,
      customerId,
      gameId,
      productId,
      playerId: `player-${n}`,
      quantity: 1,
      unitPriceMga: 5000,
      totalMga: 5000,
      costUsd: '0.950000',
      costMga: 4275,
      marginMga: 500,
      fxUsdMga: '4500.00',
      expiresAt: new Date(Date.now() + 3_600_000),
    })
    .returning({ id: orders.id });
  return order!.id;
}

beforeEach(async () => {
  resetRateLimits();
  await resetDatabase(db);
  const fixtures = await seedFixtures(db);
  const session = await registerCustomer();

  const [product] = await db
    .select({ gameId: gameProducts.gameId })
    .from(gameProducts)
    .where(eq(gameProducts.id, fixtures.freeFireProductId))
    .limit(1);

  const orderA = await createOrder(session.customerId, fixtures.freeFireProductId, product!.gameId, 1);
  const orderB = await createOrder(session.customerId, fixtures.freeFireProductId, product!.gameId, 2);

  const insertPayment = async (reference: string, orderId: string) => {
    const [payment] = await db
      .insert(payments)
      .values({
        reference,
        kind: 'TOPUP',
        method: 'ORANGE_MONEY',
        operator: 'ORANGE_MONEY',
        status: 'PENDING',
        amountMga: 5000,
        expectedAmountMga: 5000,
        customerId: session.customerId,
        orderId,
        expiresAt: new Date(Date.now() + 3_600_000),
      })
      .returning({ id: payments.id });
    return payment!.id;
  };

  paymentA = await insertPayment(REF_A, orderA);
  paymentB = await insertPayment(REF_B, orderB);
});

describe('replay scenario 1 — exact duplicate request', () => {
  it('is rejected by external_id dedupe and confirms the payment once', async () => {
    const body = { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-EXACT-1') };
    const timestamp = nowSeconds();

    const first = await post(body, { 'x-sms-timestamp': timestamp }, { MACRODROID_REQUIRE_FRESHNESS: 'true' });
    const replay = await post(body, { 'x-sms-timestamp': timestamp }, { MACRODROID_REQUIRE_FRESHNESS: 'true' });

    expect(first.status).toBe(200);
    expect(first.body.status).toBe('MATCHED');
    expect(replay.status).toBe(200);
    expect(replay.body.status).toBe('DUPLICATE');
    expect(await events()).toHaveLength(1);
    expect(await paymentStatus(paymentA)).toBe('CONFIRMED');
  });
});

describe('replay scenario 2 — same timestamp, modified body', () => {
  it('passes freshness with a new external_id but the CAS blocks a second confirmation', async () => {
    const timestamp = nowSeconds();

    const first = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-MOD-1') },
      { 'x-sms-timestamp': timestamp },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );
    // Same timestamp, different transaction id: freshness accepts it, external_id differs.
    const modified = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-MOD-2') },
      { 'x-sms-timestamp': timestamp },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );

    expect(first.body.status).toBe('MATCHED');
    expect(modified.status).toBe(200);
    expect(modified.body.status).toBe('UNMATCHED');
    const rows = await events();
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.status === 'MATCHED')).toHaveLength(1);
    expect(await paymentStatus(paymentA)).toBe('CONFIRMED');
  });
});

describe('replay scenario 3 — reused timestamp, different payment reference', () => {
  it('accepts the same timestamp for a second payment: freshness is not replay protection', async () => {
    const timestamp = nowSeconds();

    const first = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-REUSE-A') },
      { 'x-sms-timestamp': timestamp },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );
    const second = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_B, 'TX-REUSE-B') },
      { 'x-sms-timestamp': timestamp },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );

    expect(first.body.status).toBe('MATCHED');
    expect(second.body.status).toBe('MATCHED');
    expect(await paymentStatus(paymentA)).toBe('CONFIRMED');
    expect(await paymentStatus(paymentB)).toBe('CONFIRMED');
  });
});

describe('replay scenario 4 — different external_id for the same payment', () => {
  it('records two events but the payment CAS keeps a single confirmation', async () => {
    const first = await post({ sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-DIFF-1') }, {});
    const second = await post({ sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-DIFF-2') }, {});

    expect(first.body.status).toBe('MATCHED');
    expect(second.body.status).toBe('UNMATCHED');
    const rows = await events();
    expect(rows).toHaveLength(2);
    expect(rows.filter((row) => row.status === 'MATCHED')).toHaveLength(1);
    expect(rows[0]!.externalId).not.toBe(rows[1]!.externalId);
    expect(await paymentStatus(paymentA)).toBe('CONFIRMED');
  });
});

describe('webhook authentication and freshness negatives', () => {
  it('rejects a missing timestamp before any write when freshness is required', async () => {
    const response = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-NO-TS') },
      {},
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );
    expect(response.status).toBe(401);
    expect(await events()).toHaveLength(0);
    expect(await paymentStatus(paymentA)).toBe('PENDING');
  });

  it('rejects an expired timestamp before any write when freshness is required', async () => {
    const expired = String(Math.floor(Date.now() / 1000) - 3_600);
    const response = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-EXPIRED') },
      { 'x-sms-timestamp': expired },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );
    expect(response.status).toBe(401);
    expect(await events()).toHaveLength(0);
    expect(await paymentStatus(paymentA)).toBe('PENDING');
  });

  it('rejects a fresh request with an invalid secret', async () => {
    const response = await app.request(
      '/v1/webhooks/macrodroid',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-sms-gateway-secret': 'wrong-secret',
          'x-sms-timestamp': nowSeconds(),
        },
        body: JSON.stringify({ sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-BADSECRET') }),
      },
      env({ MACRODROID_REQUIRE_FRESHNESS: 'true' }),
    );
    expect(response.status).toBe(401);
    expect(await events()).toHaveLength(0);
    expect(await paymentStatus(paymentA)).toBe('PENDING');
  });

  it('accepts a fresh request with a valid secret', async () => {
    const response = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-FRESH-VALID') },
      { 'x-sms-timestamp': nowSeconds() },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('MATCHED');
    expect(await paymentStatus(paymentA)).toBe('CONFIRMED');
  });
});

describe('residual risk — forged SMS with the shared secret', () => {
  it('confirms a pending payment, so the secret alone is the forgery boundary', async () => {
    const forged = await post(
      { sender: 'OrangeMoney', message: orangeSms(REF_A, 'TX-FORGED-1') },
      { 'x-sms-timestamp': nowSeconds() },
      { MACRODROID_REQUIRE_FRESHNESS: 'true' },
    );
    expect(forged.body.status).toBe('MATCHED');
    expect(await paymentStatus(paymentA)).toBe('CONFIRMED');
  });
});