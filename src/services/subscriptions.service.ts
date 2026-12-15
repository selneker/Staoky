import { and, asc, desc, eq, gte, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  customers,
  games,
  membershipPlans,
  orders,
  payments,
  subscriptionGameSelections,
  subscriptions,
} from '../db/schema';
import type { SubscriptionStatus } from '../db/schema';
import { AppError } from '../lib/errors';
import { paymentReference } from '../lib/ids';
import type { ServiceContext } from './context';
import { isUniqueViolation } from './auth.service';

export interface Entitlement {
  subscriptionId: string;
  planCode: string;
  planName: string;
  status: SubscriptionStatus;
  gameLimit: number | null;
  topupLimit: number | null;
  topupPeriodDays: number;
  currentPeriodStart: Date | null;
  currentPeriodEnd: Date | null;
  trialEndsAt: Date | null;
  selectionChangedAt: Date | null;
  selectionPeriodStart: Date | null;
  cancelAtPeriodEnd: boolean;
  gameIds: string[];
  active: boolean;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function isSubscriptionActive(
  row: { status: SubscriptionStatus; currentPeriodEnd: Date | null; trialEndsAt: Date | null },
  now = new Date(),
): boolean {
  // A paid period has an end; the free plan is open-ended (currentPeriodEnd is null).
  if (row.status === 'ACTIVE') return row.currentPeriodEnd === null || row.currentPeriodEnd > now;
  if (row.status === 'TRIALING') return row.trialEndsAt !== null && row.trialEndsAt > now;
  return false;
}

export async function listPlans(ctx: ServiceContext) {
  return ctx.db
    .select({
      code: membershipPlans.code,
      name: membershipPlans.name,
      priceMga: membershipPlans.priceMga,
      gameLimit: membershipPlans.gameLimit,
      topupLimit: membershipPlans.topupLimit,
      topupPeriodDays: membershipPlans.topupPeriodDays,
      trialDays: membershipPlans.trialDays,
    })
    .from(membershipPlans)
    .where(eq(membershipPlans.isActive, true))
    .orderBy(asc(membershipPlans.priceMga));
}

export async function loadEntitlement(db: Db, customerId: string, now = new Date()): Promise<Entitlement | null> {
  const [row] = await db
    .select({ subscription: subscriptions, plan: membershipPlans })
    .from(subscriptions)
    .innerJoin(membershipPlans, eq(membershipPlans.id, subscriptions.planId))
    .where(
      and(
        eq(subscriptions.customerId, customerId),
        inArray(subscriptions.status, ['PENDING_PAYMENT', 'TRIALING', 'ACTIVE', 'PAST_DUE']),
      ),
    )
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  if (!row) return null;
  const selection = await db
    .select({ gameId: subscriptionGameSelections.gameId })
    .from(subscriptionGameSelections)
    .where(eq(subscriptionGameSelections.subscriptionId, row.subscription.id));

  return {
    subscriptionId: row.subscription.id,
    planCode: row.plan.code,
    planName: row.plan.name,
    status: row.subscription.status,
    gameLimit: row.plan.gameLimit,
    topupLimit: row.plan.topupLimit,
    topupPeriodDays: row.plan.topupPeriodDays,
    currentPeriodStart: row.subscription.currentPeriodStart,
    currentPeriodEnd: row.subscription.currentPeriodEnd,
    trialEndsAt: row.subscription.trialEndsAt,
    selectionChangedAt: row.subscription.selectionChangedAt,
    selectionPeriodStart: row.subscription.selectionPeriodStart,
    cancelAtPeriodEnd: row.subscription.cancelAtPeriodEnd,
    gameIds: selection.map((item) => item.gameId),
    active: isSubscriptionActive(row.subscription, now),
  };
}

export async function requireActiveEntitlement(ctx: ServiceContext, customerId: string): Promise<Entitlement> {
  const entitlement = await loadEntitlement(ctx.db, customerId);
  if (!entitlement?.active) {
    throw new AppError('MEMBERSHIP_REQUIRED', 'An active membership is required for this action');
  }
  return entitlement;
}

export async function assertGameAllowed(ctx: ServiceContext, entitlement: Entitlement, gameId: string): Promise<void> {
  if (entitlement.gameLimit === null) return;
  if (!entitlement.gameIds.includes(gameId)) {
    throw new AppError('GAME_NOT_ALLOWED', 'This game is not part of your current selection');
  }
}

/** Enforces the plan's rolling top-up allowance (e.g. Free: 4 every 7 days). */
export async function assertTopupQuota(
  ctx: ServiceContext,
  customerId: string,
  entitlement: Entitlement,
): Promise<void> {
  if (entitlement.topupLimit === null) return;
  const since = new Date(Date.now() - entitlement.topupPeriodDays * 86_400_000);
  const [row] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(orders)
    .where(
      and(
        eq(orders.customerId, customerId),
        gte(orders.createdAt, since),
        notInArray(orders.status, ['CANCELED', 'EXPIRED']),
      ),
    );
  if ((row?.count ?? 0) >= entitlement.topupLimit) {
    throw new AppError(
      'CONFLICT',
      `Your plan allows ${entitlement.topupLimit} top-ups every ${entitlement.topupPeriodDays} days`,
    );
  }
}

export async function getMembership(ctx: ServiceContext, customerId: string) {
  const [customer] = await ctx.db
    .select({ trialUsedAt: customers.trialUsedAt })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!customer) throw AppError.notFound('Customer', customerId);

  const entitlement = await loadEntitlement(ctx.db, customerId);
  const plans = await listPlans(ctx);
  if (!entitlement) {
    return {
      planCode: null,
      planName: null,
      status: null,
      active: false,
      gameLimit: null,
      gameIds: [],
      games: [],
      currentPeriodEnd: null,
      trialEndsAt: null,
      selectionChangedAt: null,
      canChangeSelection: false,
      canStartTrial: customer.trialUsedAt === null,
      trialUsedAt: customer.trialUsedAt,
      plans,
    };
  }

  const selectedGames = entitlement.gameIds.length
    ? await ctx.db
        .select({ id: games.id, code: games.code, name: games.name })
        .from(games)
        .where(inArray(games.id, entitlement.gameIds))
        .orderBy(asc(games.name))
    : [];

  const changedThisPeriod =
    entitlement.selectionChangedAt !== null &&
    (entitlement.selectionPeriodStart === null || entitlement.selectionChangedAt >= entitlement.selectionPeriodStart);

  return {
    planCode: entitlement.planCode,
    planName: entitlement.planName,
    status: entitlement.status,
    active: entitlement.active,
    gameLimit: entitlement.gameLimit,
    gameIds: entitlement.gameIds,
    games: selectedGames,
    currentPeriodEnd: entitlement.currentPeriodEnd,
    trialEndsAt: entitlement.trialEndsAt,
    selectionChangedAt: entitlement.selectionChangedAt,
    canChangeSelection: entitlement.active && entitlement.gameLimit !== null && !changedThisPeriod,
    canStartTrial:
      customer.trialUsedAt === null && entitlement.status !== 'TRIALING' && entitlement.status !== 'ACTIVE',
    trialUsedAt: customer.trialUsedAt,
    plans,
  };
}

/**
 * Starts the one-time trial of a plan. The CAS on `trial_used_at` makes concurrent
 * requests settle on a single winner; a losing insert (already subscribed) rolls
 * the flag back so the customer does not lose their trial.
 */
export async function startTrial(ctx: ServiceContext, customerId: string, planCode = 'PREMIUM') {
  const now = new Date();
  const [plan] = await ctx.db
    .select()
    .from(membershipPlans)
    .where(
      and(eq(membershipPlans.code, planCode.trim().toUpperCase()), eq(membershipPlans.isActive, true)),
    )
    .limit(1);
  if (!plan) throw new AppError('NOT_FOUND', 'This plan is not available');

  const trialDays = plan.trialDays || (plan.code === 'PREMIUM' ? ctx.config.membership.premiumTrialDays : 0);
  if (trialDays <= 0) throw new AppError('CONFLICT', 'The free trial is not available');

  const [claimed] = await ctx.db
    .update(customers)
    .set({ trialUsedAt: now, updatedAt: now })
    .where(and(eq(customers.id, customerId), isNull(customers.trialUsedAt)))
    .returning({ trialUsedAt: customers.trialUsedAt });
  if (!claimed) throw new AppError('CONFLICT', 'The free trial was already used');

  const trialEndsAt = addDays(now, trialDays);
  const subscriptionId = crypto.randomUUID();
  try {
    await ctx.db.insert(subscriptions).values({
      id: subscriptionId,
      customerId,
      planId: plan.id,
      status: 'TRIALING',
      currentPeriodStart: now,
      currentPeriodEnd: trialEndsAt,
      trialEndsAt,
      selectionPeriodStart: now,
    });
  } catch (error) {
    await ctx.db
      .update(customers)
      .set({ trialUsedAt: null, updatedAt: new Date() })
      .where(and(eq(customers.id, customerId), eq(customers.trialUsedAt, claimed.trialUsedAt!)));
    if (isUniqueViolation(error)) {
      throw new AppError('CONFLICT', 'A membership is already active or pending for this account');
    }
    throw error;
  }
  return { subscriptionId, trialEndsAt, planCode: plan.code };
}

/** Creates (or reuses) the Orange Money payment that starts a paid subscription. */
export async function checkout(ctx: ServiceContext, customerId: string, planCode: string) {
  const now = new Date();
  const [plan] = await ctx.db
    .select()
    .from(membershipPlans)
    .where(and(eq(membershipPlans.code, planCode.trim().toUpperCase()), eq(membershipPlans.isActive, true)))
    .limit(1);
  if (!plan) throw AppError.notFound('Membership plan', planCode);

  const [existing] = await ctx.db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.customerId, customerId),
        inArray(subscriptions.status, ['PENDING_PAYMENT', 'TRIALING', 'ACTIVE', 'PAST_DUE']),
      ),
    )
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);

  if (existing?.status === 'ACTIVE' && existing.currentPeriodEnd && existing.currentPeriodEnd > now) {
    throw new AppError('CONFLICT', 'Your membership is already active for this period');
  }

  const subscriptionId = existing?.id ?? crypto.randomUUID();

  // A free plan activates immediately, with no payment and no end date.
  if (plan.priceMga === 0) {
    if (existing?.status === 'ACTIVE' && existing.currentPeriodEnd === null && existing.planId === plan.id) {
      return { plan, payment: null, created: false };
    }
    if (existing) {
      await ctx.db.batch([
        ctx.db
          .update(subscriptions)
          .set({
            planId: plan.id,
            status: 'ACTIVE',
            currentPeriodStart: now,
            currentPeriodEnd: null,
            trialEndsAt: null,
            cancelAtPeriodEnd: false,
            canceledAt: null,
            selectionPeriodStart: now,
            selectionChangedAt: null,
            updatedAt: now,
          })
          .where(eq(subscriptions.id, subscriptionId)),
        ctx.db
          .update(payments)
          .set({ status: 'REJECTED', rejectedReason: 'PLAN_CHANGED', updatedAt: now })
          .where(and(eq(payments.subscriptionId, subscriptionId), eq(payments.status, 'PENDING'))),
        ctx.db
          .delete(subscriptionGameSelections)
          .where(eq(subscriptionGameSelections.subscriptionId, subscriptionId)),
      ]);
    } else {
      await ctx.db.insert(subscriptions).values({
        id: subscriptionId,
        customerId,
        planId: plan.id,
        status: 'ACTIVE',
        currentPeriodStart: now,
        currentPeriodEnd: null,
        selectionPeriodStart: now,
      });
    }
    return { plan, payment: null, created: true };
  }

  if (existing) {
    if (existing.planId !== plan.id) {
      if (existing.status === 'ACTIVE' && existing.currentPeriodEnd === null) {
        // Leaving the free plan: wait for payment before granting the paid one.
        await ctx.db.batch([
          ctx.db
            .update(subscriptions)
            .set({ planId: plan.id, status: 'PENDING_PAYMENT', updatedAt: now })
            .where(eq(subscriptions.id, subscriptionId)),
          ctx.db
            .delete(subscriptionGameSelections)
            .where(eq(subscriptionGameSelections.subscriptionId, subscriptionId)),
        ]);
      } else {
        await ctx.db.update(subscriptions).set({ planId: plan.id, updatedAt: now }).where(eq(subscriptions.id, subscriptionId));
      }
    }
  } else {
    await ctx.db.insert(subscriptions).values({
      id: subscriptionId,
      customerId,
      planId: plan.id,
      status: 'PENDING_PAYMENT',
      selectionPeriodStart: now,
    });
  }

  const [pending] = await ctx.db
    .select()
    .from(payments)
    .where(and(eq(payments.subscriptionId, subscriptionId), eq(payments.status, 'PENDING')))
    .limit(1);
  // Reuse only a payment for the same price: switching plan must not let a
  // customer pay the cheaper plan's amount for the dearer one.
  if (pending && pending.expiresAt > now && pending.expectedAmountMga === plan.priceMga) {
    return { payment: pending, plan, created: false };
  }
  if (pending) {
    await ctx.db
      .update(payments)
      .set({ status: 'REJECTED', rejectedReason: 'PLAN_CHANGED', updatedAt: now })
      .where(and(eq(payments.id, pending.id), eq(payments.status, 'PENDING')));
  }

  const expiresAt = new Date(now.getTime() + ctx.config.paymentTtlMinutes * 60_000);
  try {
    const [payment] = await ctx.db
      .insert(payments)
      .values({
        reference: paymentReference(),
        kind: 'SUBSCRIPTION',
        method: 'ORANGE_MONEY',
        operator: 'ORANGE_MONEY',
        amountMga: plan.priceMga,
        expectedAmountMga: plan.priceMga,
        customerId,
        subscriptionId,
        expiresAt,
      })
      .returning();
    return { payment: payment!, plan, created: true };
  } catch (error) {
    if (isUniqueViolation(error)) {
      const [racing] = await ctx.db
        .select()
        .from(payments)
        .where(and(eq(payments.subscriptionId, subscriptionId), eq(payments.status, 'PENDING')))
        .limit(1);
      if (racing && racing.expectedAmountMga === plan.priceMga) {
        return { payment: racing, plan, created: false };
      }
    }
    throw error;
  }
}

/**
 * Extends a subscription for one confirmed payment. The unique `lastPaymentId`
 * guard and the CAS make a replay harmless and stop one payment from paying for
 * two periods.
 */
export async function applySubscriptionPayment(
  ctx: ServiceContext,
  payment: { id: string; subscriptionId: string | null; amountMga: number },
): Promise<'APPLIED' | 'ALREADY_APPLIED' | 'CONFLICT' | 'NOT_FOUND'> {
  if (!payment.subscriptionId) return 'NOT_FOUND';
  const [subscription] = await ctx.db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.id, payment.subscriptionId))
    .limit(1);
  if (!subscription) return 'NOT_FOUND';
  if (subscription.lastPaymentId === payment.id) return 'ALREADY_APPLIED';
  if (subscription.lastPaymentId !== null) return 'CONFLICT';

  const now = new Date();
  const start =
    subscription.trialEndsAt && subscription.trialEndsAt > now
      ? subscription.trialEndsAt
      : subscription.currentPeriodEnd && subscription.currentPeriodEnd > now
        ? subscription.currentPeriodEnd
        : now;
  const end = addDays(start, ctx.config.membership.periodDays);

  const [updated] = await ctx.db
    .update(subscriptions)
    .set({
      status: 'ACTIVE',
      currentPeriodStart: start,
      currentPeriodEnd: end,
      trialEndsAt: null,
      lastPaymentId: payment.id,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      selectionPeriodStart: start,
      selectionChangedAt: null,
      updatedAt: now,
    })
    .where(and(eq(subscriptions.id, subscription.id), isNull(subscriptions.lastPaymentId)))
    .returning({ id: subscriptions.id });
  if (updated) return 'APPLIED';

  const [current] = await ctx.db
    .select({ lastPaymentId: subscriptions.lastPaymentId })
    .from(subscriptions)
    .where(eq(subscriptions.id, subscription.id))
    .limit(1);
  return current?.lastPaymentId === payment.id ? 'ALREADY_APPLIED' : 'CONFLICT';
}

export async function setGameSelection(ctx: ServiceContext, customerId: string, gameCodes: string[]) {
  const entitlement = await requireActiveEntitlement(ctx, customerId);
  if (entitlement.gameLimit === null) {
    throw new AppError('CONFLICT', 'Your plan already includes every game');
  }
  const codes = [...new Set(gameCodes.map((code) => code.trim().toUpperCase()))];
  if (codes.length !== entitlement.gameLimit) {
    throw new AppError('VALIDATION_ERROR', `Select exactly ${entitlement.gameLimit} games`);
  }

  const rows = await ctx.db
    .select({ id: games.id })
    .from(games)
    .where(and(inArray(games.code, codes), eq(games.isActive, true)));
  if (rows.length !== codes.length) throw new AppError('VALIDATION_ERROR', 'One or more games are not available');
  const gameIds = rows.map((row) => row.id);

  const isChange = entitlement.gameIds.length > 0;
  if (isChange) {
    const changedThisPeriod =
      entitlement.selectionChangedAt !== null &&
      (entitlement.selectionPeriodStart === null || entitlement.selectionChangedAt >= entitlement.selectionPeriodStart);
    if (changedThisPeriod) {
      throw new AppError('CONFLICT', 'The game selection can only be changed once per subscription period');
    }
  }

  const now = new Date();
  const statements = [];
  if (isChange) {
    statements.push(
      ctx.db
        .delete(subscriptionGameSelections)
        .where(eq(subscriptionGameSelections.subscriptionId, entitlement.subscriptionId)),
    );
  }
  statements.push(
    ctx.db.insert(subscriptionGameSelections).values(
      gameIds.map((gameId) => ({
        subscriptionId: entitlement.subscriptionId,
        gameId,
        periodStart: entitlement.selectionPeriodStart ?? now,
      })),
    ),
  );
  if (isChange) {
    statements.push(
      ctx.db
        .update(subscriptions)
        .set({ selectionChangedAt: now, updatedAt: now })
        .where(eq(subscriptions.id, entitlement.subscriptionId)),
    );
  }
  await ctx.db.batch(statements as [(typeof statements)[number], ...(typeof statements)[number][]]);
  return { gameIds, changed: isChange };
}

export async function cancelMembership(ctx: ServiceContext, customerId: string) {
  const entitlement = await loadEntitlement(ctx.db, customerId);
  if (!entitlement?.active) throw new AppError('CONFLICT', 'No active membership to cancel');
  const now = new Date();

  if (entitlement.status === 'TRIALING' || entitlement.currentPeriodEnd === null) {
    await ctx.db.batch([
      ctx.db
        .update(subscriptions)
        .set({ status: 'EXPIRED', canceledAt: now, cancelAtPeriodEnd: false, updatedAt: now })
        .where(eq(subscriptions.id, entitlement.subscriptionId)),
      ctx.db
        .update(payments)
        .set({ status: 'REJECTED', rejectedReason: 'TRIAL_CANCELED', updatedAt: now })
        .where(and(eq(payments.subscriptionId, entitlement.subscriptionId), eq(payments.status, 'PENDING'))),
    ]);
    return { status: 'EXPIRED' as const };
  }

  await ctx.db
    .update(subscriptions)
    .set({ cancelAtPeriodEnd: true, canceledAt: now, updatedAt: now })
    .where(eq(subscriptions.id, entitlement.subscriptionId));
  return { status: 'CANCELED_AT_PERIOD_END' as const, currentPeriodEnd: entitlement.currentPeriodEnd };
}

/** Cron: closes memberships whose paid period or trial has ended. */
export async function expireSubscriptions(ctx: ServiceContext): Promise<number> {
  const now = new Date();
  const expiredTrials = await ctx.db
    .update(subscriptions)
    .set({ status: 'EXPIRED', updatedAt: now })
    .where(and(eq(subscriptions.status, 'TRIALING'), lt(subscriptions.trialEndsAt, now)))
    .returning({ id: subscriptions.id });

  const ended = await ctx.db
    .select({ id: subscriptions.id, cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd })
    .from(subscriptions)
    .where(and(eq(subscriptions.status, 'ACTIVE'), lt(subscriptions.currentPeriodEnd, now)))
    .limit(500);

  let count = expiredTrials.length;
  for (const row of ended) {
    await ctx.db
      .update(subscriptions)
      .set({
        status: row.cancelAtPeriodEnd ? 'CANCELED' : 'EXPIRED',
        updatedAt: now,
      })
      .where(eq(subscriptions.id, row.id));
    count += 1;
  }
  return count;
}
