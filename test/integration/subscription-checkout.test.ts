import { beforeEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { membershipPlans, orders, payments, subscriptions } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { expireStalePayments, findPaymentsMissingEffect } from '../../src/services/payments.service';
import { adminSession, api, registerCustomer, startPremiumTrial, type Session } from '../helpers/api';
import { resetDatabase, seedFixtures, testConfig, testDb, type Fixtures } from '../helpers/db';

const db = testDb();
const config = testConfig();
let fixtures: Fixtures;

beforeEach(async () => {
  resetRateLimits();
  await resetDatabase(db);
  fixtures = await seedFixtures(db, config);
});

const ctx = () => ({ db, config: testConfig() });

async function checkoutPlan(session: Session, planCode: string) {
  return api<{
    plan: { code: string; priceMga: number };
    payment: { id: string; reference: string; status: string; amountMga: number; expiresAt: string } | null;
    instructions: { number: string | null; accountName: string; amountMga: number; steps: string[]; reference?: string } | null;
  }>('/v1/me/membership/checkout', {
    token: session.token,
    body: { planCode },
  });
}

async function confirmAsAdmin(adminToken: string, paymentId: string, extra: Record<string, unknown> = {}) {
  return api<{
    payment: { status: string };
    effect: { applied: boolean; reviewRequired: boolean; orderId: string | null; subscriptionId: string | null };
  }>(`/v1/admin/payments/${paymentId}/confirm`, {
    token: adminToken,
    body: { reason: 'Orange Money statement check', ...extra },
  });
}

async function membership(session: Session) {
  const response = await api<{
    membership: {
      planCode: string | null;
      planName: string | null;
      status: string | null;
      active: boolean;
      currentPeriodEnd: string | null;
      trialEndsAt: string | null;
    };
  }>('/v1/me/membership', { token: session.token });
  expect(response.status).toBe(200);
  return response.body.membership;
}

describe('subscription checkout staging and activation', () => {
  it('keeps FREE active until the paid plan payment is confirmed, then applies the target plan', async () => {
    const session = await registerCustomer();
    const adminToken = await adminSession();

    const free = await checkoutPlan(session, 'FREE');
    expect(free.status).toBe(201);
    expect(free.body.payment).toBeNull();
    expect((await membership(session)).planCode).toBe('FREE');

    const classic = await checkoutPlan(session, 'CLASSIC');
    expect(classic.status).toBe(201);
    expect(classic.body.payment?.amountMga).toBe(config.membership.classicMga);

    // The checkout only staged a payment: the FREE entitlement is untouched.
    const staged = await membership(session);
    expect(staged).toMatchObject({ planCode: 'FREE', status: 'ACTIVE', active: true, currentPeriodEnd: null });

    const pending = await api<{
      pendingPayment: {
        id: string;
        reference: string;
        status: string;
        amountMga: number;
        targetPlan: { code: string };
        instructions: { number: string | null; accountName: string };
      } | null;
    }>('/v1/me/membership/pending-payment', { token: session.token });
    expect(pending.status).toBe(200);
    expect(pending.headers.get('cache-control')).toContain('private');
    expect(pending.headers.get('cache-control')).toContain('no-store');
    expect(pending.body.pendingPayment?.id).toBe(classic.body.payment!.id);
    expect(pending.body.pendingPayment?.targetPlan.code).toBe('CLASSIC');

    const confirmed = await confirmAsAdmin(adminToken, classic.body.payment!.id);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.effect.applied).toBe(true);

    const active = await membership(session);
    expect(active.planCode).toBe('CLASSIC');
    expect(active.status).toBe('ACTIVE');
    expect(active.active).toBe(true);
    const days = (Date.parse(active.currentPeriodEnd!) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(config.membership.periodDays - 0.1);
    expect(days).toBeLessThanOrEqual(config.membership.periodDays + 0.1);

    const [row] = await db.select().from(payments).where(eq(payments.id, classic.body.payment!.id));
    expect(row?.effectAppliedAt).not.toBeNull();
    expect((row?.metadata as { targetPlanCode?: string; mode?: string } | null)?.targetPlanCode).toBe('CLASSIC');
    expect((row?.metadata as { mode?: string } | null)?.mode).toBe('CHANGE');

    const after = await api<{ pendingPayment: unknown }>('/v1/me/membership/pending-payment', {
      token: session.token,
    });
    expect(after.body.pendingPayment).toBeNull();
  });

  it('renews a trial from the trial end and applies it exactly once', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const adminToken = await adminSession();
    const before = await membership(session);
    const trialEnd = Date.parse(before.trialEndsAt!);

    const premium = await checkoutPlan(session, 'PREMIUM');
    expect(premium.status).toBe(201);
    expect((await membership(session)).status).toBe('TRIALING');

    const confirmed = await confirmAsAdmin(adminToken, premium.body.payment!.id);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.effect.applied).toBe(true);

    const active = await membership(session);
    expect(active.planCode).toBe('PREMIUM');
    expect(active.status).toBe('ACTIVE');
    expect(active.active).toBe(true);
    expect(active.trialEndsAt).toBeNull();
    const expectedEnd = trialEnd + config.membership.periodDays * 86_400_000;
    expect(Math.abs(Date.parse(active.currentPeriodEnd!) - expectedEnd)).toBeLessThan(2_000);

    const [row] = await db.select().from(payments).where(eq(payments.id, premium.body.payment!.id));
    expect((row?.metadata as { mode?: string } | null)?.mode).toBe('RENEW');

    // A repeated manual confirm cannot extend the plan twice.
    const replay = await confirmAsAdmin(adminToken, premium.body.payment!.id);
    expect(replay.status).toBe(409);
    expect((await membership(session)).currentPeriodEnd).toBe(active.currentPeriodEnd);
  });

  it('refuses another paid plan while a paid period is active, and refuses FREE / paid downgrades during a trial or paid period', async () => {
    const trialSession = await registerCustomer();
    await startPremiumTrial(trialSession.token);
    const freeDuringTrial = await checkoutPlan(trialSession, 'FREE');
    expect(freeDuringTrial.status).toBe(409);
    expect((freeDuringTrial.body as unknown as { error: { code: string } }).error.code).toBe('CONFLICT');
    expect((await membership(trialSession)).status).toBe('TRIALING');

    const adminToken = await adminSession();
    const premium = await checkoutPlan(trialSession, 'PREMIUM');
    expect(premium.status).toBe(201);
    expect((await confirmAsAdmin(adminToken, premium.body.payment!.id)).status).toBe(200);
    expect((await membership(trialSession)).status).toBe('ACTIVE');

    for (const code of ['CLASSIC', 'PREMIUM', 'FREE']) {
      const refused = await checkoutPlan(trialSession, code);
      expect(refused.status).toBe(409);
      expect((refused.body as unknown as { error: { code: string } }).error.code).toBe('CONFLICT');
    }
    expect((await membership(trialSession)).planCode).toBe('PREMIUM');
    expect((await membership(trialSession)).active).toBe(true);
  });

  it('retires an expired paid membership and lets a new paid checkout apply after FREE cleared lastPaymentId', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const adminToken = await adminSession();
    const classic = await checkoutPlan(session, 'CLASSIC');
    expect((await confirmAsAdmin(adminToken, classic.body.payment!.id)).status).toBe(200);

    // The paid period ended but the row is still ACTIVE until the cron runs.
    await db
      .update(subscriptions)
      .set({ currentPeriodEnd: new Date(Date.now() - 60_000) })
      .where(eq(subscriptions.customerId, session.customerId));
    expect((await membership(session)).active).toBe(false);

    const free = await checkoutPlan(session, 'FREE');
    expect(free.status).toBe(201);
    expect((await membership(session)).planCode).toBe('FREE');

    const [freeRow] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.customerId, session.customerId));
    expect(freeRow?.lastPaymentId).toBeNull();
    expect(freeRow?.status).toBe('ACTIVE');

    // Reusing the old row must not be blocked by its previous lastPaymentId.
    const again = await checkoutPlan(session, 'CLASSIC');
    expect(again.status).toBe(201);
    expect(again.body.payment?.id).not.toBe(classic.body.payment!.id);
    const confirmed = await confirmAsAdmin(adminToken, again.body.payment!.id);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.effect.applied).toBe(true);
    const active = await membership(session);
    expect(active).toMatchObject({ planCode: 'CLASSIC', status: 'ACTIVE', active: true });
  });
});

describe('pending subscription payment and payment instructions', () => {
  it('returns only the caller own pending payment with no-store and freezes the original instructions across config changes', async () => {
    const owner = await registerCustomer();
    const other = await registerCustomer();
    const adminToken = await adminSession();

    const started = await checkoutPlan(owner, 'CLASSIC');
    expect(started.status).toBe(201);
    const originalNumber = started.body.instructions?.number ?? null;
    const originalName = started.body.instructions!.accountName;
    const originalReference = started.body.payment!.reference;

    const updated = await api('/v1/admin/settings', {
      method: 'PUT',
      token: adminToken,
      body: { orangeMoneyNumber: '0320000000', orangeMoneyName: 'Nouveau Compte' },
    });
    expect(updated.status).toBe(200);

    const pending = await api<{
      pendingPayment: {
        reference: string;
        status: string;
        amountMga: number;
        expiresAt: string;
        targetPlan: { code: string; name: string; priceMga: number };
        instructions: { number: string | null; accountName: string; reference: string; steps: string[] };
      } | null;
    }>('/v1/me/membership/pending-payment?customerId=' + encodeURIComponent(owner.customerId), {
      token: owner.token,
    });
    expect(pending.status).toBe(200);
    expect(pending.headers.get('cache-control')).toContain('no-store');
    expect(pending.body.pendingPayment).toBeTruthy();
    expect(pending.body.pendingPayment!.reference).toBe(originalReference);
    expect(pending.body.pendingPayment!.status).toBe('PENDING');
    expect(pending.body.pendingPayment!.targetPlan.code).toBe('CLASSIC');
    expect(pending.body.pendingPayment!.instructions.number).toBe(originalNumber);
    expect(pending.body.pendingPayment!.instructions.accountName).toBe(originalName);
    expect(pending.body.pendingPayment!.instructions.reference).toBe(originalReference);

    // Re-checkout while pending reuses the same payment and frozen instructions.
    const reused = await checkoutPlan(owner, 'CLASSIC');
    expect(reused.status).toBe(200);
    expect(reused.body.payment?.reference).toBe(originalReference);
    expect(reused.body.instructions?.number).toBe(originalNumber);
    expect(reused.body.instructions?.accountName).toBe(originalName);

    // Another customer cannot see it, even by naming the owner id.
    const foreign = await api<{ pendingPayment: unknown }>(
      '/v1/me/membership/pending-payment?customerId=' + encodeURIComponent(owner.customerId),
      { token: other.token },
    );
    expect(foreign.status).toBe(200);
    expect(foreign.body.pendingPayment).toBeNull();
  });

  it('keeps order payment instructions immutable after a settings change', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const adminToken = await adminSession();

    const created = await api<{
      order: { id: string };
      payment: { reference: string };
      instructions: { number: string | null; accountName: string };
    }>('/v1/orders', {
      token: session.token,
      body: { productId: fixtures.freeFireProductId, playerId: '123456789' },
    });
    expect(created.status).toBe(201);
    const originalNumber = created.body.instructions.number;
    const originalName = created.body.instructions.accountName;

    const updated = await api('/v1/admin/settings', {
      method: 'PUT',
      token: adminToken,
      body: { orangeMoneyNumber: '0320000001', orangeMoneyName: 'Autre Compte' },
    });
    expect(updated.status).toBe(200);

    const detail = await api<{
      payment: { reference: string; instructions: { number: string | null; accountName: string } };
    }>(`/v1/orders/${created.body.order.id}`, { token: session.token });
    expect(detail.status).toBe(200);
    expect(detail.body.payment.reference).toBe(created.body.payment.reference);
    expect(detail.body.payment.instructions.number).toBe(originalNumber);
    expect(detail.body.payment.instructions.accountName).toBe(originalName);
  });

  it('returns null with no-store when nothing is pending and rate-limits the endpoint', async () => {
    const session = await registerCustomer();
    const empty = await api<{ pendingPayment: unknown }>('/v1/me/membership/pending-payment', {
      token: session.token,
    });
    expect(empty.status).toBe(200);
    expect(empty.body.pendingPayment).toBeNull();
    expect(empty.headers.get('cache-control')).toContain('no-store');

    for (let index = 0; index < 59; index += 1) {
      const allowed = await api('/v1/me/membership/pending-payment', { token: session.token });
      expect(allowed.status).toBe(200);
    }
    const limited = await api<{ error: { code: string } }>('/v1/me/membership/pending-payment', {
      token: session.token,
    });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('entitlement preservation, rejection and cancellation', () => {
  it('keeps the active plan through pending payment rejection, expiry and plan switching', async () => {
    const session = await registerCustomer();
    const adminToken = await adminSession();
    expect((await checkoutPlan(session, 'FREE')).status).toBe(201);

    const rejectedAttempt = await checkoutPlan(session, 'CLASSIC');
    expect(rejectedAttempt.status).toBe(201);
    const rejected = await api(`/v1/admin/payments/${rejectedAttempt.body.payment!.id}/reject`, {
      token: adminToken,
      body: { reason: 'Customer asked to hold' },
    });
    expect(rejected.status).toBe(200);
    const [rejectedPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, rejectedAttempt.body.payment!.id));
    expect(rejectedPayment?.status).toBe('REJECTED');
    expect(await membership(session)).toMatchObject({
      planCode: 'FREE',
      status: 'ACTIVE',
      active: true,
      currentPeriodEnd: null,
    });

    const expiringAttempt = await checkoutPlan(session, 'CLASSIC');
    expect(expiringAttempt.status).toBe(201);
    await db
      .update(payments)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(payments.id, expiringAttempt.body.payment!.id));
    expect(await expireStalePayments(ctx())).toBeGreaterThanOrEqual(1);
    const [expiredPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, expiringAttempt.body.payment!.id));
    expect(expiredPayment?.status).toBe('EXPIRED');
    expect(await membership(session)).toMatchObject({ planCode: 'FREE', status: 'ACTIVE', active: true });

    const switchedAway = await checkoutPlan(session, 'CLASSIC');
    expect(switchedAway.status).toBe(201);
    const replacement = await checkoutPlan(session, 'PREMIUM');
    expect(replacement.status).toBe(201);
    const [switchedPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, switchedAway.body.payment!.id));
    expect(switchedPayment?.status).toBe('REJECTED');
    expect(switchedPayment?.rejectedReason).toBe('PLAN_CHANGED');
    expect(switchedPayment?.effectAppliedAt).toBeNull();
    expect(await membership(session)).toMatchObject({ planCode: 'FREE', status: 'ACTIVE', active: true });

    const pending = await api<{ pendingPayment: { id: string; targetPlan: { code: string } } | null }>(
      '/v1/me/membership/pending-payment',
      { token: session.token },
    );
    expect(pending.body.pendingPayment?.id).toBe(replacement.body.payment!.id);
    expect(pending.body.pendingPayment?.targetPlan.code).toBe('PREMIUM');
  });

  it('keeps an active trial through rejection and expiry of pending paid payments', async () => {
    const session = await registerCustomer();
    await startPremiumTrial(session.token);
    const adminToken = await adminSession();
    const before = await membership(session);
    expect(before).toMatchObject({ planCode: 'PREMIUM', status: 'TRIALING', active: true });

    const rejectedAttempt = await checkoutPlan(session, 'CLASSIC');
    expect(rejectedAttempt.status).toBe(201);
    const rejected = await api(`/v1/admin/payments/${rejectedAttempt.body.payment!.id}/reject`, {
      token: adminToken,
      body: { reason: 'Customer asked to wait' },
    });
    expect(rejected.status).toBe(200);
    const stillTrialing = await membership(session);
    expect(stillTrialing).toMatchObject({ planCode: 'PREMIUM', status: 'TRIALING', active: true });
    expect(stillTrialing.trialEndsAt).toBe(before.trialEndsAt);

    const expiringAttempt = await checkoutPlan(session, 'CLASSIC');
    expect(expiringAttempt.status).toBe(201);
    await db
      .update(payments)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(payments.id, expiringAttempt.body.payment!.id));
    expect(await expireStalePayments(ctx())).toBeGreaterThanOrEqual(1);
    const [expiredPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, expiringAttempt.body.payment!.id));
    expect(expiredPayment?.status).toBe('EXPIRED');
    const after = await membership(session);
    expect(after).toMatchObject({ planCode: 'PREMIUM', status: 'TRIALING', active: true });
    expect(after.trialEndsAt).toBe(before.trialEndsAt);
    const pending = await api<{ pendingPayment: unknown }>('/v1/me/membership/pending-payment', {
      token: session.token,
    });
    expect(pending.body.pendingPayment).toBeNull();
  });

  it('cancelling rejects pending plan-change payments and prevents later activation', async () => {
    const adminToken = await adminSession();

    const freeSession = await registerCustomer();
    expect((await checkoutPlan(freeSession, 'FREE')).status).toBe(201);
    const change = await checkoutPlan(freeSession, 'CLASSIC');
    expect(change.status).toBe(201);
    const cancelledFree = await api<{ status: string }>('/v1/me/membership/cancel', {
      token: freeSession.token,
      body: {},
    });
    expect(cancelledFree.status).toBe(200);
    expect(cancelledFree.body.status).toBe('EXPIRED');
    const [rejectedChange] = await db.select().from(payments).where(eq(payments.id, change.body.payment!.id));
    expect(rejectedChange?.status).toBe('REJECTED');
    expect(rejectedChange?.rejectedReason).toBe('MEMBERSHIP_CANCELED');
    expect((await membership(freeSession)).active).toBe(false);
    const lateConfirm = await confirmAsAdmin(adminToken, change.body.payment!.id);
    expect(lateConfirm.status).toBe(409);
    const pending = await api<{ pendingPayment: unknown }>('/v1/me/membership/pending-payment', {
      token: freeSession.token,
    });
    expect(pending.body.pendingPayment).toBeNull();
    const afterCancel = await membership(freeSession);
    expect(afterCancel.active).toBe(false);
    expect(afterCancel.planCode).not.toBe('CLASSIC');

    const trialSession = await registerCustomer();
    await startPremiumTrial(trialSession.token);
    const premiumAttempt = await checkoutPlan(trialSession, 'CLASSIC');
    expect(premiumAttempt.status).toBe(201);
    const cancelledTrial = await api<{ status: string }>('/v1/me/membership/cancel', {
      token: trialSession.token,
      body: {},
    });
    expect(cancelledTrial.status).toBe(200);
    expect(cancelledTrial.body.status).toBe('EXPIRED');
    const [rejectedTrialChange] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, premiumAttempt.body.payment!.id));
    expect(rejectedTrialChange?.status).toBe('REJECTED');
    expect(rejectedTrialChange?.rejectedReason).toBe('MEMBERSHIP_CANCELED');
    expect((await confirmAsAdmin(adminToken, premiumAttempt.body.payment!.id)).status).toBe(409);
    const afterTrial = await membership(trialSession);
    expect(afterTrial.active).toBe(false);
    expect(afterTrial.planCode).not.toBe('CLASSIC');
  });

  it('expires an empty pending checkout shell but allows a fresh checkout', async () => {
    const session = await registerCustomer();
    const first = await checkoutPlan(session, 'CLASSIC');
    expect(first.status).toBe(201);
    const [shellBefore] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.customerId, session.customerId));
    expect(shellBefore?.status).toBe('PENDING_PAYMENT');

    await db
      .update(payments)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(payments.id, first.body.payment!.id));
    expect(await expireStalePayments(ctx())).toBeGreaterThanOrEqual(1);

    const [shellAfter] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, shellBefore!.id));
    expect(shellAfter?.status).toBe('EXPIRED');
    const pending = await api<{ pendingPayment: unknown }>('/v1/me/membership/pending-payment', {
      token: session.token,
    });
    expect(pending.body.pendingPayment).toBeNull();

    const fresh = await checkoutPlan(session, 'CLASSIC');
    expect(fresh.status).toBe(201);
    expect(fresh.body.payment?.id).not.toBe(first.body.payment!.id);
    const rows = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.customerId, session.customerId));
    expect(rows.filter((row) => row.status === 'PENDING_PAYMENT')).toHaveLength(1);
  });
});

describe('payment confirmation guards and legacy payments', () => {
  it('refuses an administrator manual confirmation below the expected amount, then accepts the exact amount', async () => {
    const session = await registerCustomer();
    const adminToken = await adminSession();
    const started = await checkoutPlan(session, 'CLASSIC');
    expect(started.status).toBe(201);
    const paymentId = started.body.payment!.id;
    const expected = started.body.payment!.amountMga;

    const underpaid = await confirmAsAdmin(adminToken, paymentId, { amountMga: expected - 1 });
    expect(underpaid.status).toBe(409);
    expect((underpaid.body as unknown as { error: { code: string } }).error.code).toBe('CONFLICT');

    const [stillPending] = await db.select().from(payments).where(eq(payments.id, paymentId));
    expect(stillPending?.status).toBe('PENDING');
    expect((await membership(session)).active).toBe(false);

    const exact = await confirmAsAdmin(adminToken, paymentId, { amountMga: expected });
    expect(exact.status).toBe(200);
    expect(exact.body.effect.applied).toBe(true);
    expect(await membership(session)).toMatchObject({ planCode: 'CLASSIC', status: 'ACTIVE', active: true });
  });

  it('applies a legacy pending payment without target metadata using the shell plan', async () => {
    const session = await registerCustomer();
    const adminToken = await adminSession();
    const subscriptionId = crypto.randomUUID();
    const now = new Date();
    await db.insert(subscriptions).values({
      id: subscriptionId,
      customerId: session.customerId,
      planId: fixtures.planClassicId,
      status: 'PENDING_PAYMENT',
      selectionPeriodStart: now,
    });
    const [legacy] = await db
      .insert(payments)
      .values({
        reference: 'ST-LEGACY',
        kind: 'SUBSCRIPTION',
        method: 'ORANGE_MONEY',
        operator: 'ORANGE_MONEY',
        amountMga: config.membership.classicMga,
        expectedAmountMga: config.membership.classicMga,
        customerId: session.customerId,
        subscriptionId,
        expiresAt: new Date(Date.now() + 10 * 60_000),
        metadata: null,
      })
      .returning({ id: payments.id });

    const pending = await api<{
      pendingPayment: {
        reference: string;
        targetPlan: { code: string };
        instructions: { number: string | null; accountName: string };
      } | null;
    }>('/v1/me/membership/pending-payment', { token: session.token });
    expect(pending.status).toBe(200);
    expect(pending.body.pendingPayment?.reference).toBe('ST-LEGACY');
    expect(pending.body.pendingPayment?.targetPlan.code).toBe('CLASSIC');
    expect(pending.body.pendingPayment?.instructions.number).toBe(config.orangeMoney.number ?? null);

    const confirmed = await confirmAsAdmin(adminToken, legacy!.id);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.effect.applied).toBe(true);
    expect(await membership(session)).toMatchObject({ planCode: 'CLASSIC', status: 'ACTIVE', active: true });
  });

  it('fails closed on malformed staged metadata and stops cron retry after the refusal is recorded', async () => {
    const session = await registerCustomer();
    const adminToken = await adminSession();
    const subscriptionId = crypto.randomUUID();
    await db.insert(subscriptions).values({
      id: subscriptionId,
      customerId: session.customerId,
      planId: fixtures.planClassicId,
      status: 'PENDING_PAYMENT',
      selectionPeriodStart: new Date(),
    });
    const [malformed] = await db
      .insert(payments)
      .values({
        reference: 'ST-MALFORMED',
        kind: 'SUBSCRIPTION',
        method: 'ORANGE_MONEY',
        operator: 'ORANGE_MONEY',
        amountMga: config.membership.classicMga,
        expectedAmountMga: config.membership.classicMga,
        customerId: session.customerId,
        subscriptionId,
        expiresAt: new Date(Date.now() + 10 * 60_000),
        metadata: { targetPlanCode: 'CLASSIC' },
      })
      .returning({ id: payments.id });

    const pending = await api<{ pendingPayment: unknown }>('/v1/me/membership/pending-payment', {
      token: session.token,
    });
    expect(pending.body.pendingPayment).toBeNull();

    const confirmed = await confirmAsAdmin(adminToken, malformed!.id);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.effect.applied).toBe(false);
    expect(confirmed.body.effect.reviewRequired).toBe(true);

    const [row] = await db.select().from(payments).where(eq(payments.id, malformed!.id));
    expect(row?.status).toBe('CONFIRMED');
    expect(row?.effectAppliedAt).toBeNull();
    expect((row?.metadata as { effectRefused?: { outcome?: string } } | null)?.effectRefused?.outcome).toBe(
      'INVALID_TARGET_PLAN',
    );
    const [shell] = await db.select().from(subscriptions).where(eq(subscriptions.id, subscriptionId));
    expect(shell?.status).toBe('PENDING_PAYMENT');

    // The refusal is terminal for the cron: it is not returned for retry and
    // effectAppliedAt stays null (never silently marked applied).
    expect(await findPaymentsMissingEffect(ctx())).toEqual([]);
    expect(await db.select().from(orders).where(and(eq(orders.customerId, session.customerId)))).toHaveLength(0);
  });
});

describe('immutable subscription payment price', () => {
  it('keeps the issued amount, reference and instructions valid after a plan price change', async () => {
    const session = await registerCustomer();
    const adminToken = await adminSession();

    const free = await checkoutPlan(session, 'FREE');
    expect(free.status).toBe(201);
    expect(free.body.payment).toBeNull();
    expect(await membership(session)).toMatchObject({ planCode: 'FREE', status: 'ACTIVE', active: true });

    const classic = await checkoutPlan(session, 'CLASSIC');
    expect(classic.status).toBe(201);
    const issued = classic.body.payment!;
    const issuedInstructions = classic.body.instructions!;
    expect(issued.amountMga).toBe(config.membership.classicMga);
    expect(issuedInstructions.amountMga).toBe(config.membership.classicMga);
    expect(issuedInstructions.reference).toBe(issued.reference);

    // The plan price moves in the catalogue after the payment was issued.
    const raised = config.membership.classicMga + 5_000;
    await db
      .update(membershipPlans)
      .set({ priceMga: raised, updatedAt: new Date() })
      .where(eq(membershipPlans.id, fixtures.planClassicId));
    const [planRow] = await db.select().from(membershipPlans).where(eq(membershipPlans.id, fixtures.planClassicId));
    expect(planRow?.priceMga).toBe(raised);

    // The price edit applies no effect: FREE is still the only entitlement.
    expect(await membership(session)).toMatchObject({ planCode: 'FREE', status: 'ACTIVE', active: true });

    const pending = await api<{
      pendingPayment: {
        reference: string;
        amountMga: number;
        instructions: { number: string | null; accountName: string; amountMga: number; reference: string };
      } | null;
    }>('/v1/me/membership/pending-payment', { token: session.token });
    expect(pending.status).toBe(200);
    expect(pending.body.pendingPayment?.amountMga).toBe(config.membership.classicMga);
    expect(pending.body.pendingPayment?.reference).toBe(issued.reference);
    expect(pending.body.pendingPayment?.instructions.number).toBe(issuedInstructions.number);
    expect(pending.body.pendingPayment?.instructions.accountName).toBe(issuedInstructions.accountName);
    expect(pending.body.pendingPayment?.instructions.amountMga).toBe(config.membership.classicMga);
    expect(pending.body.pendingPayment?.instructions.reference).toBe(issued.reference);

    // The customer is confirmed for the amount they were told to send.
    const confirmed = await confirmAsAdmin(adminToken, issued.id, { amountMga: config.membership.classicMga });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.effect.applied).toBe(true);
    expect(confirmed.body.effect.reviewRequired).toBe(false);

    const [row] = await db.select().from(payments).where(eq(payments.id, issued.id));
    expect(row?.status).toBe('CONFIRMED');
    expect(row?.amountMga).toBe(config.membership.classicMga);
    expect(row?.expectedAmountMga).toBe(config.membership.classicMga);
    expect(row?.reference).toBe(issued.reference);
    expect(row?.effectAppliedAt).not.toBeNull();
    const metadata = row?.metadata as
      | { targetPlanCode?: string; instructions?: { number: string | null; accountName: string } }
      | null;
    expect(metadata?.targetPlanCode).toBe('CLASSIC');
    expect(metadata?.instructions).toEqual({
      number: issuedInstructions.number,
      accountName: issuedInstructions.accountName,
    });

    const active = await membership(session);
    expect(active.planCode).toBe('CLASSIC');
    expect(active.status).toBe('ACTIVE');
    expect(active.active).toBe(true);
  });
});
