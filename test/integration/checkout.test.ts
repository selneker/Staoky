import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { customers, orders, playerChecks, subscriptions } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { clearMailbox } from '../../src/services/mail.service';
import { api, lastOtpCode, responseCookie } from '../helpers/api';
import { resetDatabase, seedFixtures, testConfig, testDb, type Fixtures } from '../helpers/db';

const db = testDb();
const config = testConfig();
let fixtures: Fixtures;

beforeEach(async () => {
  resetRateLimits();
  clearMailbox();
  await resetDatabase(db);
  fixtures = await seedFixtures(db, config);
});

const product = () => fixtures.freeFireProductId;

async function startCheckout(email: string): Promise<string> {
  const started = await api<{ status: string }>('/v1/checkout/start', { body: { email } });
  expect(started.status).toBe(202);
  expect(started.body.status).toBe('accepted');
  return lastOtpCode(email);
}

function complete(email: string, code: string, extra: Record<string, unknown> = {}) {
  return api<{
    status: string;
    customer: { id: string; email: string };
    session: { expiresAt: string };
    membership?: { active: boolean; status: string | null };
    order?: { id: string; status: string; totalMga: number };
    payment?: { reference: string; amountMga: number };
    instructions?: { number: string | null; steps: string[] };
    reused?: boolean;
  }>('/v1/checkout/complete', {
    body: { email, code, productId: product(), playerId: '123456789', ...extra },
  });
}

describe('anonymous browsing and player verification', () => {
  it('verifies a player ID without any session and stores no customer PII for it', async () => {
    const verified = await api<{ player: { playerName: string; cached: boolean } }>('/v1/player/verify', {
      body: { productId: product(), playerId: '123456789' },
    });
    expect(verified.status).toBe(200);
    expect(verified.body.player.playerName).toBe('ProGamer99');

    // An unauthenticated check has no customer to attach the cache row to.
    expect(await db.select().from(playerChecks)).toHaveLength(0);
  });

  it('keeps the catalogue readable without authentication', async () => {
    expect((await api('/v1/games')).status).toBe(200);
    expect((await api('/v1/plans')).status).toBe(200);
  });
});

describe('email-at-checkout', () => {
  it('refuses a wrong code and creates nothing', async () => {
    const email = 'wrong-code@example.test';
    const code = await startCheckout(email);
    const wrong = code === '000000' ? '111111' : '000000';

    const completed = await complete(email, wrong);
    expect(completed.status).toBe(401);
    expect(await db.select().from(customers).where(eq(customers.email, email))).toHaveLength(0);
    expect(await db.select().from(orders)).toHaveLength(0);
  });

  it('creates the account and a session on first verification, but asks for a membership first', async () => {
    const email = 'new-shopper@example.test';
    const code = await startCheckout(email);

    const completed = await complete(email, code);
    expect(completed.status).toBe(200);
    expect(completed.body.status).toBe('membership_required');
    expect(completed.body.customer.email).toBe(email);
    expect(completed.body.membership?.active).toBe(false);
    expect(completed.body.order).toBeUndefined();

    // The session is set even though no order was created, so the customer can
    // subscribe without a second sign-in.
    const token = responseCookie(completed.headers, config.auth.customerCookieName);
    const me = await api<{ customer: { email: string }; membership: { active: boolean } }>('/v1/me', { token });
    expect(me.status).toBe(200);
    expect(me.body.customer.email).toBe(email);
    expect(me.body.membership.active).toBe(false);

    // The code is single use.
    expect((await complete(email, code)).status).toBe(401);
    expect(await db.select().from(orders)).toHaveLength(0);
  });

  it('places the order and returns Orange Money instructions once the membership is active', async () => {
    const email = 'member-shopper@example.test';
    const first = await complete(email, await startCheckout(email));
    expect(first.status).toBe(200);
    const customerId = first.body.customer.id;

    const now = new Date();
    await db.insert(subscriptions).values({
      customerId,
      planId: fixtures.planPremiumId,
      status: 'ACTIVE',
      currentPeriodStart: new Date(now.getTime() - 86_400_000),
      currentPeriodEnd: new Date(now.getTime() + 29 * 86_400_000),
      selectionPeriodStart: new Date(now.getTime() - 86_400_000),
    });

    const completed = await complete(email, await startCheckout(email), { idempotencyKey: 'checkout-guest-1' });
    expect(completed.status).toBe(201);
    expect(completed.body.status).toBe('order_created');
    expect(completed.body.order?.status).toBe('AWAITING_PAYMENT');
    expect(completed.body.payment?.reference).toMatch(/^ST-/);
    expect(completed.body.instructions?.steps.length).toBeGreaterThan(2);

    // The signed customer can follow the order with the cookie set at checkout.
    const token = responseCookie(completed.headers, config.auth.customerCookieName);
    const detail = await api<{ order: { id: string; status: string } }>(`/v1/orders/${completed.body.order!.id}`, {
      token,
    });
    expect(detail.status).toBe(200);
    expect(detail.body.order.status).toBe('AWAITING_PAYMENT');

    // A customer who verified through checkout is cached like any other.
    expect(await db.select().from(playerChecks).where(eq(playerChecks.customerId, customerId))).toHaveLength(1);
  });

  it('is idempotent when the same checkout key is retried', async () => {
    const email = 'retry-shopper@example.test';
    const first = await complete(email, await startCheckout(email));
    const customerId = first.body.customer.id;
    const now = new Date();
    await db.insert(subscriptions).values({
      customerId,
      planId: fixtures.planPremiumId,
      status: 'ACTIVE',
      currentPeriodStart: new Date(now.getTime() - 86_400_000),
      currentPeriodEnd: new Date(now.getTime() + 29 * 86_400_000),
      selectionPeriodStart: new Date(now.getTime() - 86_400_000),
    });

    const one = await complete(email, await startCheckout(email), { idempotencyKey: 'retry-same-key' });
    expect(one.status).toBe(201);
    const two = await complete(email, await startCheckout(email), { idempotencyKey: 'retry-same-key' });
    expect(two.status).toBe(200);
    expect(two.body.reused).toBe(true);
    expect(two.body.order?.id).toBe(one.body.order?.id);

    expect(await db.select().from(orders).where(eq(orders.customerId, customerId))).toHaveLength(1);
  });
});