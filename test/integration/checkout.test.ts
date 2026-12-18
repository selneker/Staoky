import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { customers, gameProducts, orders, payments, playerChecks, sessions } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { clearMailbox } from '../../src/services/mail.service';
import { api, lastOtpCode, registerCustomer, startPremiumTrial } from '../helpers/api';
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

describe('checkout start is an OTP alias only', () => {
  it('sends a sign-in code and creates no account, session or order', async () => {
    const email = 'otp-only@example.test';
    const started = await api<{ status: string; method: string }>('/v1/checkout/start', {
      body: { email },
    });
    expect(started.status).toBe(202);
    expect(started.body.status).toBe('accepted');
    expect(started.body.method).toBe('OTP');

    expect(await db.select().from(customers)).toHaveLength(0);
    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(await db.select().from(orders)).toHaveLength(0);
    expect(started.headers.get('set-cookie')).toBeNull();

    // The normal auth OTP flow still creates the account and session.
    const code = lastOtpCode(email);
    const verified = await api<{ customer: { id: string; email: string } }>('/v1/auth/verify', {
      body: { email, code },
    });
    expect(verified.status).toBe(200);
    expect(verified.body.customer.email).toBe(email);
    expect(verified.headers.get('set-cookie')).toContain('HttpOnly');
    expect(await db.select().from(customers).where(eq(customers.email, email))).toHaveLength(1);
    expect(await db.select().from(sessions)).toHaveLength(1);
  });

  it('still refuses a wrong code without creating an account', async () => {
    const email = 'wrong-code@example.test';
    await api('/v1/checkout/start', { body: { email } });
    const code = lastOtpCode(email);
    const wrong = code === '000000' ? '111111' : '000000';

    const failed = await api('/v1/auth/verify', { body: { email, code: wrong } });
    expect(failed.status).toBe(401);
    expect(await db.select().from(customers).where(eq(customers.email, email))).toHaveLength(0);
    expect(await db.select().from(sessions)).toHaveLength(0);
  });
});

describe('checkout complete requires an authenticated customer', () => {
  it('refuses an anonymous guest request and writes nothing', async () => {
    const email = 'guest@example.test';
    await api('/v1/checkout/start', { body: { email } });
    const code = lastOtpCode(email);

    const completed = await api<{ error: { code: string } }>('/v1/checkout/complete', {
      body: { email, code, productId: product(), playerId: '123456789' },
    });
    expect(completed.status).toBe(401);
    expect(completed.body.error.code).toBe('UNAUTHENTICATED');

    expect(await db.select().from(customers)).toHaveLength(0);
    expect(await db.select().from(sessions)).toHaveLength(0);
    expect(await db.select().from(orders)).toHaveLength(0);
    expect(await db.select().from(payments)).toHaveLength(0);
  });

  it('returns membership_required to a signed-in customer with no active plan', async () => {
    const session = await registerCustomer();
    const sessionsBefore = (await db.select().from(sessions)).length;

    const completed = await api<{
      status: string;
      customer: { id: string };
      membership: { active: boolean; status: string | null };
      order?: unknown;
      reused?: boolean;
    }>('/v1/checkout/complete', {
      token: session.token,
      // Legacy email/code fields are ignored: identity comes from the session.
      body: { email: session.email, code: '000000', productId: product(), playerId: '123456789' },
    });
    expect(completed.status).toBe(200);
    expect(completed.body.status).toBe('membership_required');
    expect(completed.body.customer.id).toBe(session.customerId);
    expect(completed.body.membership).toEqual({ active: false, status: null });
    expect(completed.body.order).toBeUndefined();
    expect(completed.headers.get('set-cookie')).toBeNull();
    expect(await db.select().from(orders)).toHaveLength(0);
    expect(await db.select().from(sessions)).toHaveLength(sessionsBefore);
  });

  it('creates an order for an active member, is idempotent, and rejects a changed payload', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const sessionsBefore = (await db.select().from(sessions)).length;

    const created = await api<{
      status: string;
      customer: { id: string };
      order: { id: string; status: string; totalMga: number };
      payment: { reference: string; amountMga: number };
      instructions: { number: string | null; steps: string[] };
      reused: boolean;
    }>('/v1/checkout/complete', {
      token: session.token,
      body: {
        productId: product(),
        playerId: '123456789',
        idempotencyKey: 'checkout-auth-1',
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('order_created');
    expect(created.body.reused).toBe(false);
    expect(created.body.order.status).toBe('AWAITING_PAYMENT');
    expect(created.body.payment.reference).toMatch(/^ST-/);
    expect(created.body.instructions.steps.length).toBeGreaterThan(2);
    expect(created.headers.get('set-cookie')).toBeNull();
    expect(await db.select().from(sessions)).toHaveLength(sessionsBefore);

    // The immutable instruction snapshot is stored on the payment.
    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.reference, created.body.payment.reference));
    expect((payment?.metadata as { instructions?: { number?: string } } | null)?.instructions?.number).toBe(
      config.orangeMoney.number,
    );

    const again = await api<{
      status: string;
      order: { id: string };
      reused: boolean;
    }>('/v1/checkout/complete', {
      token: session.token,
      body: {
        productId: product(),
        playerId: '123456789',
        idempotencyKey: 'checkout-auth-1',
      },
    });
    expect(again.status).toBe(200);
    expect(again.body.reused).toBe(true);
    expect(again.body.order.id).toBe(created.body.order.id);
    expect(await db.select().from(orders)).toHaveLength(1);

    const mismatch = await api<{ error: { code: string } }>('/v1/checkout/complete', {
      token: session.token,
      body: {
        productId: product(),
        playerId: '987654321',
        idempotencyKey: 'checkout-auth-1',
      },
    });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_MISMATCH');
    expect(await db.select().from(orders)).toHaveLength(1);

    const detail = await api<{ order: { id: string }; payment: { status: string } }>(
      `/v1/orders/${created.body.order.id}`,
      { token: session.token },
    );
    expect(detail.status).toBe(200);
    expect(detail.body.order.id).toBe(created.body.order.id);
    expect(detail.body.payment.status).toBe('PENDING');
  });

  it('binds an order idempotency key to the product, player, edition and normalized requirements', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    await db
      .update(gameProducts)
      .set({ requirements: [{ fieldName: 'server', dataType: 'text', required: false }] })
      .where(eq(gameProducts.id, product()));
    const allProducts = await db.select({ id: gameProducts.id }).from(gameProducts);
    const otherProduct = allProducts.find((item) => item.id !== product())!;

    const created = await api<{ order: { id: string } }>('/v1/orders', {
      token: session.token,
      body: {
        productId: product(),
        playerId: '123456789',
        requirements: { server: '  EU  ' },
        idempotencyKey: 'intent-key-1',
      },
    });
    expect(created.status).toBe(201);

    const variants: Array<Record<string, unknown>> = [
      { productId: otherProduct.id },
      { playerId: '987654321' },
      { gameId: crypto.randomUUID() },
      { requirements: { server: 'US' } },
      { requirements: {} },
    ];
    for (const variant of variants) {
      const mismatch = await api<{ error: { code: string } }>('/v1/orders', {
        token: session.token,
        body: {
          productId: product(),
          playerId: '123456789',
          requirements: { server: 'EU' },
          idempotencyKey: 'intent-key-1',
          ...variant,
        },
      });
      expect(mismatch.status).toBe(409);
      expect(mismatch.body.error.code).toBe('IDEMPOTENCY_MISMATCH');
    }

    // Same intent with trimmed requirements is still the same order.
    const same = await api<{ reused: boolean; order: { id: string } }>('/v1/orders', {
      token: session.token,
      body: {
        productId: product(),
        playerId: ' 123456789 ',
        requirements: { server: 'EU' },
        idempotencyKey: 'intent-key-1',
      },
    });
    expect(same.status).toBe(200);
    expect(same.body.reused).toBe(true);
    expect(same.body.order.id).toBe(created.body.order.id);
    expect(await db.select().from(orders)).toHaveLength(1);
  });
});
