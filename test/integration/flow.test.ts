import { beforeEach, describe, expect, it } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { orders, payments, subscriptions, webhookEvents } from '../../src/db/schema';
import { reconcileSupplierOrder } from '../../src/services/delivery.service';
import { expireStalePayments } from '../../src/services/payments.service';
import { adminSession, api, registerCustomer, startPremiumTrial, type Session } from '../helpers/api';
import { resetDatabase, seedFixtures, testConfig, testDb, type Fixtures } from '../helpers/db';

let fixtures: Fixtures;
let db = testDb();

beforeEach(async () => {
  resetRateLimits();
  db = testDb();
  await resetDatabase(db);
  fixtures = await seedFixtures(db, testConfig());
});

async function createVerifiedOrder(session: Session, idempotencyKey?: string) {
  const verification = await api<{ player: { playerName: string } }>('/v1/player/verify', {
    token: session.token,
    body: { productId: fixtures.freeFireProductId, playerId: '123456789' },
  });
  expect(verification.status).toBe(200);
  expect(verification.body.player.playerName).toBe('ProGamer99');

  const response = await api<{
    order: { id: string; orderNumber: string; status: string; totalMga: number };
    payment: { reference: string; amountMga: number };
    reused: boolean;
  }>('/v1/orders', {
    token: session.token,
    body: {
      productId: fixtures.freeFireProductId,
      playerId: '123456789',
      ...(idempotencyKey ? { idempotencyKey } : {}),
    },
  });
  expect(response.status).toBe(201);
  return response.body;
}

function orangeSms(input: { amount: number; phone?: string; reference?: string; transId?: string }): string {
  const parts = [
    `Vous avez recu un transfert de ${input.amount}Ar venant du ${input.phone ?? '0341234567'}.`,
    'Nouveau Solde: 120000 Ar.',
    `Trans Id: ${input.transId ?? 'PP261213.1010.1234'}.`,
  ];
  if (input.reference) parts.push(`Raison: ${input.reference}`);
  return parts.join(' ');
}

async function sendSms(message: string) {
  return api<{ status: string; paymentId?: string; delivery?: string; reason?: string }>(
    '/v1/webhooks/macrodroid',
    {
      body: { sender: 'OrangeMoney', message },
      headers: { 'x-sms-gateway-secret': testConfig().macrodroid.secret! },
    },
  );
}

describe('top-up flow', () => {
  it('delivers only after the matching Orange Money transfer is received', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const created = await createVerifiedOrder(session);

    // Nothing is delivered before the money is confirmed.
    const [beforePayment] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(beforePayment?.status).toBe('AWAITING_PAYMENT');

    const sms = orangeSms({ amount: created.order.totalMga, reference: created.payment.reference });
    const ingested = await sendSms(sms);

    expect(ingested.status).toBe(200);
    expect(ingested.body.status).toBe('MATCHED');
    expect(ingested.body.paymentId).toBeTruthy();

    const [payment] = await db.select().from(payments).where(eq(payments.id, ingested.body.paymentId!));
    expect(payment?.status).toBe('CONFIRMED');
    expect(payment?.effectAppliedAt).not.toBeNull();
    expect(payment?.providerTxRef).toBe('PP261213.1010.1234');

    const [afterPayment] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    // The fake supplier accepted the order and reported "pending".
    expect(afterPayment?.status).toBe('SUBMITTED');
    expect(afterPayment?.paidAt).not.toBeNull();

    const reconciled = await reconcileSupplierOrder({ db, config: testConfig() }, created.order.id, true);
    expect(reconciled.outcome).toBe('DELIVERED');

    const [delivered] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(delivered?.status).toBe('DELIVERED');
    expect(delivered?.deliveredAt).not.toBeNull();
  });

  it('never confirms a transfer that is lower than the expected amount', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const created = await createVerifiedOrder(session);

    const ingested = await sendSms(
      orangeSms({ amount: created.order.totalMga - 1000, reference: created.payment.reference }),
    );
    expect(ingested.body.status).toBe('AMOUNT_MISMATCH');

    const [payment] = await db.select().from(payments).where(eq(payments.reference, created.payment.reference));
    expect(payment?.status).toBe('PENDING');
    const [order] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('never manual-matches an SMS whose transfer is lower than the expected amount', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const created = await createVerifiedOrder(session);
    const adminToken = await adminSession();

    const ingested = await sendSms(
      orangeSms({
        amount: created.order.totalMga - 1000,
        reference: 'ST-NOPE01',
        transId: 'PP261213.1010.8888',
      }),
    );
    expect(ingested.body.status).toBe('UNMATCHED');

    const events = await api<{ events: Array<{ id: string; status: string; paymentId: string | null }> }>(
      '/v1/admin/payment-events?status=UNMATCHED',
      { token: adminToken },
    );
    expect(events.status).toBe(200);
    const event = events.body.events.find((row) => row.paymentId === null)!;
    expect(event).toBeTruthy();

    const [payment] = await db.select().from(payments).where(eq(payments.reference, created.payment.reference));
    const matched = await api<{ error: { code: string } }>(`/v1/admin/payment-events/${event.id}/match`, {
      token: adminToken,
      body: { paymentId: payment!.id },
    });
    expect(matched.status).toBe(409);
    expect(matched.body.error.code).toBe('CONFLICT');

    const [stillPending] = await db.select().from(payments).where(eq(payments.id, payment!.id));
    expect(stillPending?.status).toBe('PENDING');
    const [order] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(order?.status).toBe('AWAITING_PAYMENT');
  });

  it('matches by payer phone and exact amount when no reference code is written', async () => {
    const session = await registerCustomer('0341234567');
    await startPremiumTrial(session.token);
    const created = await createVerifiedOrder(session);

    const ingested = await sendSms(
      orangeSms({
        amount: created.order.totalMga,
        phone: '0341234567',
        transId: 'PP261213.1010.7777',
      }),
    );
    expect(ingested.body.status).toBe('MATCHED');

    const [payment] = await db.select().from(payments).where(eq(payments.reference, created.payment.reference));
    expect(payment?.status).toBe('CONFIRMED');
  });

  it('is idempotent for order creation and for SMS replays', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);

    const first = await createVerifiedOrder(session, 'checkout-abc-123');
    const second = await api<{ order: { id: string }; reused: boolean }>('/v1/orders', {
      token: session.token,
      body: {
        productId: fixtures.freeFireProductId,
        playerId: '123456789',
        idempotencyKey: 'checkout-abc-123',
      },
    });
    expect(second.status).toBe(200);
    expect(second.body.reused).toBe(true);
    expect(second.body.order.id).toBe(first.order.id);

    const sms = orangeSms({ amount: first.order.totalMga, reference: first.payment.reference });
    const accepted = await sendSms(sms);
    expect(accepted.body.status).toBe('MATCHED');
    const replayed = await sendSms(sms);
    expect(replayed.body.status).toBe('DUPLICATE');

    const confirmed = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, first.order.id))
      .then((rows) => rows.filter((row) => row.status === 'CONFIRMED'));
    expect(confirmed).toHaveLength(1);
  });

  it('refuses a paid order submission when the membership is inactive', async () => {
    const session = await registerCustomer();
    const response = await api('/v1/orders', {
      token: session.token,
      body: { productId: fixtures.freeFireProductId, playerId: '123456789' },
    });
    expect(response.status).toBe(402);
    expect((response.body as { error: { code: string } }).error.code).toBe('MEMBERSHIP_REQUIRED');
  });
});

describe('membership rules', () => {
  it('limits the classic plan to five games and one change per period', async () => {
    const session = await registerCustomer();
    const now = new Date();
    await db.insert(subscriptions).values({
      customerId: session.customerId,
      planId: fixtures.planClassicId,
      status: 'ACTIVE',
      currentPeriodStart: new Date(now.getTime() - 86_400_000),
      currentPeriodEnd: new Date(now.getTime() + 29 * 86_400_000),
      selectionPeriodStart: new Date(now.getTime() - 86_400_000),
    });

    const tooFew = await api('/v1/me/membership/selection', {
      method: 'PUT',
      token: session.token,
      body: { games: fixtures.gameCodes.slice(0, 4) },
    });
    expect(tooFew.status).toBe(400);

    const first = await api<{ gameIds: string[]; changed: boolean }>('/v1/me/membership/selection', {
      method: 'PUT',
      token: session.token,
      body: { games: fixtures.gameCodes.slice(0, 5) },
    });
    expect(first.status).toBe(200);
    expect(first.body.gameIds).toHaveLength(5);
    expect(first.body.changed).toBe(false);

    const change = await api<{ changed: boolean }>('/v1/me/membership/selection', {
      method: 'PUT',
      token: session.token,
      body: { games: fixtures.gameCodes.slice(1, 6) },
    });
    expect(change.status).toBe(200);
    expect(change.body.changed).toBe(true);

    const secondChange = await api<{ error: { code: string } }>('/v1/me/membership/selection', {
      method: 'PUT',
      token: session.token,
      body: { games: fixtures.gameCodes.slice(0, 5) },
    });
    expect(secondChange.status).toBe(409);
    expect(secondChange.body.error.code).toBe('CONFLICT');
  });

  it('activates the free plan immediately with one game and four top-ups per week', async () => {
    const session = await registerCustomer();
    const activated = await api<{ plan: { code: string }; payment: unknown }>('/v1/me/membership/checkout', {
      token: session.token,
      body: { planCode: 'FREE' },
    });
    expect(activated.status).toBe(201);
    expect(activated.body.plan.code).toBe('FREE');
    expect(activated.body.payment).toBeNull();

    const twoGames = await api('/v1/me/membership/selection', {
      method: 'PUT',
      token: session.token,
      body: { games: fixtures.gameCodes.slice(0, 2) },
    });
    expect(twoGames.status).toBe(400);

    const oneGame = await api<{ gameIds: string[] }>('/v1/me/membership/selection', {
      method: 'PUT',
      token: session.token,
      body: { games: fixtures.gameCodes.slice(0, 1) },
    });
    expect(oneGame.status).toBe(200);
    expect(oneGame.body.gameIds).toHaveLength(1);

    for (let index = 0; index < 4; index += 1) await createVerifiedOrder(session);
    const fifth = await api('/v1/orders', {
      token: session.token,
      body: { productId: fixtures.freeFireProductId, playerId: '123456789' },
    });
    expect(fifth.status).toBe(409);
  });

  it('gives every plan a five-day trial, once per customer', async () => {
    const session = await registerCustomer();
    const trial = await api<{ trial: { planCode: string; trialEndsAt: string } }>('/v1/me/membership/trial', {
      method: 'POST',
      token: session.token,
      body: { planCode: 'CLASSIC' },
    });
    expect(trial.status).toBe(201);
    expect(trial.body.trial.planCode).toBe('CLASSIC');
    const days = (Date.parse(trial.body.trial.trialEndsAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(4.9);
    expect(days).toBeLessThanOrEqual(5);

    const again = await api('/v1/me/membership/trial', { method: 'POST', token: session.token, body: {} });
    expect(again.status).toBe(409);
  });

  it('creates a subscription payment with instructions and reuses it while pending', async () => {
    const session = await registerCustomer();
    const first = await api<{
      payment: { id: string; reference: string; amountMga: number };
      instructions: { number: string | null; steps: string[] };
    }>('/v1/me/membership/checkout', {
      token: session.token,
      body: { planCode: 'CLASSIC' },
    });
    expect(first.status).toBe(201);
    expect(first.body.payment.amountMga).toBe(testConfig().membership.classicMga);
    expect(first.body.instructions.steps.length).toBeGreaterThan(2);

    const second = await api<{ payment: { id: string } }>('/v1/me/membership/checkout', {
      token: session.token,
      body: { planCode: 'CLASSIC' },
    });
    expect(second.status).toBe(200);
    expect(second.body.payment.id).toBe(first.body.payment.id);
  });

  it('never reuses a cheaper pending payment when the customer switches plan', async () => {
    const session = await registerCustomer();
    const classic = await api<{ payment: { id: string; amountMga: number } }>('/v1/me/membership/checkout', {
      token: session.token,
      body: { planCode: 'CLASSIC' },
    });
    expect(classic.status).toBe(201);

    const premium = await api<{ payment: { id: string; amountMga: number } }>('/v1/me/membership/checkout', {
      token: session.token,
      body: { planCode: 'PREMIUM' },
    });
    expect(premium.status).toBe(201);
    expect(premium.body.payment.amountMga).toBe(testConfig().membership.premiumMga);
    expect(premium.body.payment.id).not.toBe(classic.body.payment.id);

    const [old] = await db.select().from(payments).where(eq(payments.id, classic.body.payment.id));
    expect(old?.status).toBe('REJECTED');
    expect(old?.rejectedReason).toBe('PLAN_CHANGED');
  });
});

describe('late and duplicate transfers', () => {
  it('records a late transfer with the reference but sends the order to review, not delivery', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const created = await createVerifiedOrder(session);

    await db
      .update(payments)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(payments.reference, created.payment.reference));
    await expireStalePayments({ db, config: testConfig() });

    const [expired] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(expired?.status).toBe('EXPIRED');

    const ingested = await sendSms(
      orangeSms({ amount: created.order.totalMga, reference: created.payment.reference }),
    );
    expect(ingested.status).toBe(200);
    expect(ingested.body.status).toBe('MATCHED');
    expect(ingested.body.delivery).toBeUndefined();

    const [payment] = await db.select().from(payments).where(eq(payments.reference, created.payment.reference));
    expect(payment?.status).toBe('CONFIRMED');
    expect(payment?.effectAppliedAt).not.toBeNull();

    const [review] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(review?.status).toBe('REVIEW_REQUIRED');
    expect(review?.failureCode).toBe('PAYMENT_AFTER_EXPIRY');
    expect(review?.deliveredAt).toBeNull();
  });

  it('lets an administrator confirm an expired payment and approve fulfilment explicitly', async () => {
    const adminToken = await adminSession();

    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const created = await createVerifiedOrder(session);

    await db
      .update(payments)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(payments.reference, created.payment.reference));
    await expireStalePayments({ db, config: testConfig() });
    const [payment] = await db.select().from(payments).where(eq(payments.reference, created.payment.reference));
    expect(payment?.status).toBe('EXPIRED');

    const confirmed = await api<{ effect: { reviewRequired: boolean } }>(
      `/v1/admin/payments/${payment!.id}/confirm`,
      { token: adminToken, body: { reason: 'Orange Money statement line 2026-12-13' } },
    );
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.effect.reviewRequired).toBe(true);

    const [review] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(review?.status).toBe('REVIEW_REQUIRED');
    expect(review?.failureCode).toBe('PAYMENT_AFTER_EXPIRY');

    const approved = await api<{ outcome: string }>(`/v1/admin/orders/${created.order.id}/approve-late-payment`, {
      token: adminToken,
      body: { reason: 'Customer paid late, goods still available' },
    });
    expect(approved.status).toBe(200);
    expect(approved.body.outcome).toBe('PENDING');

    const [submitted] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(submitted?.status).toBe('SUBMITTED');

    const reconciled = await reconcileSupplierOrder({ db, config: testConfig() }, created.order.id, true);
    expect(reconciled.outcome).toBe('DELIVERED');
  });
});

describe('admin API', () => {
  const createAdmin = adminSession;

  it('returns the dashboard to an administrator and refuses customers', async () => {
    const customer = await registerCustomer();
    const adminToken = await createAdmin();

    const dashboard = await api<{
      payments: { revenueTodayMga: number };
      orders: Record<string, number>;
      supplier: { error: string | null };
    }>('/v1/admin/overview', { token: adminToken });
    expect(dashboard.status).toBe(200);
    expect(dashboard.body.payments.revenueTodayMga).toBe(0);
    expect(dashboard.body.supplier.error).toBeNull();

    const forbidden = await api('/v1/admin/overview', { token: customer.token });
    expect(forbidden.status).toBe(401);
  });

  it('lets an administrator confirm a payment manually and trigger delivery', async () => {
    const customer = await registerCustomer();
    await startPremiumTrial(customer.token);
    const created = await createVerifiedOrder(customer);
    const adminToken = await createAdmin();

    const [payment] = await db.select().from(payments).where(eq(payments.reference, created.payment.reference));
    const result = await api<{ delivery: string }>(`/v1/admin/payments/${payment!.id}/confirm`, {
      token: adminToken,
      body: { reason: 'Manual check of the phone screenshot' },
    });
    expect(result.status).toBe(200);
    expect(result.body.delivery).toBe('PENDING');

    const [order] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(order?.status).toBe('SUBMITTED');
  });

  it('lets an administrator attach an unmatched SMS to a pending payment', async () => {
    const customer = await registerCustomer();
    await startPremiumTrial(customer.token);
    const created = await createVerifiedOrder(customer);
    const adminToken = await createAdmin();

    // Unknown reference code: stored as UNMATCHED, never auto-delivered.
    const ingested = await sendSms(
      `Vous avez recu un transfert de ${created.order.totalMga}Ar venant du 0341234567. ` +
        'Trans Id: PP261213.1010.9999. Raison: GT-ZZZZZZ',
    );
    expect(ingested.body.status).toBe('UNMATCHED');

    const events = await api<{ events: Array<{ id: string; status: string; paymentId: string | null }> }>(
      '/v1/admin/payment-events?status=UNMATCHED',
      { token: adminToken },
    );
    expect(events.status).toBe(200);
    expect(events.body.events.every((event) => event.status === 'UNMATCHED')).toBe(true);
    const event = events.body.events.find((row) => row.paymentId === null)!;
    expect(event).toBeTruthy();

    const [payment] = await db.select().from(payments).where(eq(payments.reference, created.payment.reference));
    const matched = await api<{ delivery: string | undefined }>(`/v1/admin/payment-events/${event.id}/match`, {
      token: adminToken,
      body: { paymentId: payment!.id },
    });
    expect(matched.status).toBe(200);
    expect(matched.body.delivery).toBe('PENDING');

    const [confirmed] = await db.select().from(payments).where(eq(payments.id, payment!.id));
    expect(confirmed?.status).toBe('CONFIRMED');
    const [order] = await db.select().from(orders).where(eq(orders.id, created.order.id));
    expect(order?.status).toBe('SUBMITTED');

    // The event is resolved: it cannot be replayed onto another payment.
    const again = await api(`/v1/admin/payment-events/${event.id}/match`, {
      token: adminToken,
      body: { paymentId: payment!.id },
    });
    expect(again.status).toBe(409);
  });

  it('rejects SMS webhook calls with a wrong secret', async () => {
    const response = await api('/v1/webhooks/macrodroid', {
      body: { sender: 'OrangeMoney', message: 'anything' },
      headers: { 'x-sms-gateway-secret': 'wrong-secret' },
    });
    expect(response.status).toBe(401);
  });

  it('answers the unsigned probe Shop2Topup sends before saving a webhook URL', async () => {
    const [before] = await db.select({ count: sql<number>`count(*)::int` }).from(webhookEvents);
    const response = await api('/v1/webhooks/shop2topup', {
      body: { event: 'webhook.test', url: 'https://api.staoky.fondeo.store/v1/webhooks/shop2topup' },
    });

    expect(response.status).toBe(200);
    // No side effect: the signing secret is what authorises an event.
    const [after] = await db.select({ count: sql<number>`count(*)::int` }).from(webhookEvents);
    expect(after?.count).toBe(before?.count);
  });
});
