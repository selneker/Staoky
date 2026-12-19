import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { gameProducts, orders, refunds, webhookEvents } from '../../src/db/schema';
import { hmacSha256Hex } from '../../src/lib/crypto';
import { resetRateLimits } from '../../src/lib/rate-limit';
import type { Env } from '../../src/env';
import { app, registerCustomer } from '../helpers/api';
import { resetDatabase, seedFixtures, testDb } from '../helpers/db';

const db = testDb();
const SECRET = 'integration-shop2topup-secret';
let orderId: string;
let supplierReference: string;

function env(overrides: Record<string, unknown> = {}): Env {
  return { ...(process.env as unknown as Env), S2U_WEBHOOK_SECRET: SECRET, ...overrides } as unknown as Env;
}

async function send(payload: unknown, options: { secret?: string | null; event?: string } = {}) {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'x-shop2topup-event': options.event ?? 'order.completed',
  };
  if (options.secret !== null) {
    headers['x-shop2topup-signature'] = `sha256=${await hmacSha256Hex(options.secret ?? SECRET, body)}`;
  }
  const response = await app.request(
    '/v1/webhooks/shop2topup',
    { method: 'POST', headers, body },
    env(),
  );
  return { status: response.status, body: (await response.json()) as { status: string } };
}

async function orderStatus(): Promise<string> {
  const [row] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
  return row!.status;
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

  const [order] = await db
    .insert(orders)
    .values({
      orderNumber: `ORD-S2U-${Date.now()}`,
      customerId: session.customerId,
      gameId: product!.gameId,
      productId: fixtures.freeFireProductId,
      playerId: 'player-1',
      quantity: 1,
      unitPriceMga: 5000,
      totalMga: 5000,
      costUsd: '0.950000',
      costMga: 4275,
      marginMga: 500,
      fxUsdMga: '4500.00',
      status: 'SUBMITTED',
      submittedAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
    })
    .returning({ id: orders.id, supplierReference: orders.supplierReference });

  orderId = order!.id;
  supplierReference = order!.supplierReference;
});

const completed = () => ({ data: { order_id: supplierReference, status: 'completed' } });

describe('Shop2Topup webhook integrity', () => {
  it('rejects a bad signature without touching the order', async () => {
    const result = await send(completed(), { secret: 'not-the-secret' });
    expect(result.status).toBe(401);
    expect(await orderStatus()).toBe('SUBMITTED');
    expect(await db.select().from(webhookEvents)).toHaveLength(0);
  });

  it('answers the unsigned URL probe without changing anything', async () => {
    const result = await send(completed(), { secret: null });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe('ok');
    expect(await orderStatus()).toBe('SUBMITTED');
    expect(await db.select().from(webhookEvents)).toHaveLength(0);
  });

  it('applies a valid, signed completion', async () => {
    const result = await send(completed());
    expect(result.status).toBe(200);
    expect(result.body.status).toBe('APPLIED');
    expect(await orderStatus()).toBe('DELIVERED');
  });

  it('deduplicates a replayed signed body', async () => {
    expect((await send(completed())).body.status).toBe('APPLIED');
    expect((await send(completed())).body.status).toBe('DUPLICATE');
    expect(await orderStatus()).toBe('DELIVERED');
    expect(await db.select().from(webhookEvents)).toHaveLength(1);
  });

  it('does not change anything for an unknown order', async () => {
    const result = await send({ data: { order_id: '00000000-0000-0000-0000-000000000000', status: 'completed' } });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe('ORDER_NOT_FOUND');
    expect(await orderStatus()).toBe('SUBMITTED');
  });

  it('records a signed refund and moves the order to refunded', async () => {
    const result = await send({ data: { order_id: supplierReference, status: 'refunded' } }, { event: 'order.refunded' });
    expect(result.status).toBe(200);
    expect(await orderStatus()).toBe('REFUNDED');
    expect(await db.select().from(refunds).where(eq(refunds.orderId, orderId))).toHaveLength(1);
  });
});