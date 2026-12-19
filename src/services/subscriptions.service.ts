import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, notInArray, sql } from 'drizzle-orm';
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
import type { Payment, SubscriptionStatus } from '../db/schema';
import { AppError } from '../lib/errors';
import { paymentReference } from '../lib/ids';
import { paymentInstructionsSnapshot } from '../lib/payment-instructions';
import type { ServiceContext } from './context';
import { isUniqueViolation } from './auth.service';
import { loadEffectiveConfig } from './settings.service';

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

export type PendingPaymentMode = 'NEW' | 'CHANGE' | 'RENEW';

export interface SubscriptionPaymentMetadata extends Record<string, unknown> {
  targetPlanId: string;
  targetPlanCode: string;
  mode: PendingPaymentMode;
  instructions?: { number: string | null; accountName: string };
}

function metadataTargetPlanId(metadata: Record<string, unknown> | null | undefined): string | null {
  const value = metadata?.targetPlanId;
  return typeof value === 'string' && value.length > 0 ? value : null;
}

type StagedTarget =
  | { kind: 'LEGACY' }
  | { kind: 'INVALID' }
  | { kind: 'TARGET'; planId: string; planCode: string };

/** New payments carry both target fields; old payments carry neither. */
function stagedTarget(metadata: Record<string, unknown> | null | undefined): StagedTarget {
  // Legacy payments were issued with no metadata (or an empty object). Any
  // other JSON shape or a partial target pair is malformed: fail closed.
  if (metadata === null || metadata === undefined) return { kind: 'LEGACY' };
  if (typeof metadata !== 'object' || Array.isArray(metadata)) return { kind: 'INVALID' };
  const hasId = Object.prototype.hasOwnProperty.call(metadata, 'targetPlanId');
  const hasCode = Object.prototype.hasOwnProperty.call(metadata, 'targetPlanCode');
  if (!hasId && !hasCode) return { kind: 'LEGACY' };
  const planId = metadataTargetPlanId(metadata);
  const planCode = metadata.targetPlanCode;
  if (planId === null || typeof planCode !== 'string' || planCode.length === 0) return { kind: 'INVALID' };
  return { kind: 'TARGET', planId, planCode };
}

/**
 * Creates (or reuses) the Orange Money payment that starts a paid subscription.
 *
 * The subscription row is only a staging shell for a new paid plan. An existing
 * active entitlement (Free, a trial or a paid period) is never mutated here:
 * the target plan, mode and payment instructions are frozen on the payment in
 * `payments.metadata`, and only payment confirmation applies the change.
 */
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
  const existingActive = existing ? isSubscriptionActive(existing, now) : false;

  // A free plan activates immediately, with no payment and no end date.
  if (plan.priceMga === 0) {
    if (existingActive) {
      if (
        existing!.planId === plan.id &&
        existing!.status === 'ACTIVE' &&
        existing!.currentPeriodEnd === null
      ) {
        return { plan, payment: null, created: false };
      }
      throw new AppError(
        'CONFLICT',
        'The free plan cannot replace an active paid membership or trial; wait until it ends',
      );
    }
    if (existing) {
      // Only an inactive row (pending shell, expired trial or past-due) can be
      // replaced by the free plan; any pending payment for it is closed.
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
            // A reused row from an ended paid period must accept a future payment.
            lastPaymentId: null,
            selectionPeriodStart: now,
            selectionChangedAt: null,
            updatedAt: now,
          })
          .where(eq(subscriptions.id, existing.id)),
        ctx.db
          .update(payments)
          .set({ status: 'REJECTED', rejectedReason: 'PLAN_CHANGED', updatedAt: now })
          .where(and(eq(payments.subscriptionId, existing.id), eq(payments.status, 'PENDING'))),
        ctx.db
          .delete(subscriptionGameSelections)
          .where(eq(subscriptionGameSelections.subscriptionId, existing.id)),
      ]);
    } else {
      await ctx.db.insert(subscriptions).values({
        id: crypto.randomUUID(),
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

  // While a paid period is running, another paid plan cannot replace it and no
  // proration/early upgrade is offered. Free is open-ended, so it falls through
  // to the staged change below.
  if (
    existingActive &&
    existing?.status === 'ACTIVE' &&
    existing.currentPeriodEnd !== null &&
    existing.currentPeriodEnd > now
  ) {
    throw new AppError('CONFLICT', 'Your membership is already active for this period');
  }

  const legacyTargetPlanId = existing?.planId ?? null;
  let subscriptionId: string;
  let mode: PendingPaymentMode;

  if (existing && existingActive) {
    // Preserve the active entitlement untouched until the payment is confirmed.
    subscriptionId = existing.id;
    mode = existing.planId === plan.id ? 'RENEW' : 'CHANGE';
  } else if (existing && existing.status === 'PENDING_PAYMENT') {
    // An empty pending shell has no entitlement yet: it is retargeted below,
    // after any incompatible pending payment has been rejected (so a legacy
    // fallback confirmation can never observe the new plan before rejection).
    subscriptionId = existing.id;
    mode = 'NEW';
  } else {
    // A previous trial/paid row that has already ended is not an entitlement;
    // retire it (and any stale pending payment) before opening a fresh shell.
    if (existing) {
      await ctx.db.batch([
        ctx.db
          .update(subscriptions)
          .set({ status: existing.cancelAtPeriodEnd ? 'CANCELED' : 'EXPIRED', updatedAt: now })
          .where(eq(subscriptions.id, existing.id)),
        ctx.db
          .update(payments)
          .set({ status: 'REJECTED', rejectedReason: 'PLAN_CHANGED', updatedAt: now })
          .where(and(eq(payments.subscriptionId, existing.id), eq(payments.status, 'PENDING'))),
      ]);
    }
    subscriptionId = crypto.randomUUID();
    mode = 'NEW';
    await ctx.db.insert(subscriptions).values({
      id: subscriptionId,
      customerId,
      planId: plan.id,
      status: 'PENDING_PAYMENT',
      selectionPeriodStart: now,
    });
  }

  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });

  const [pending] = await ctx.db
    .select()
    .from(payments)
    .where(and(eq(payments.subscriptionId, subscriptionId), eq(payments.status, 'PENDING')))
    .limit(1);
  // Reuse only a live pending payment for the same target plan. A pending
  // payment's amount and instructions are frozen at issue time, so a later
  // price edit must not discard it; switching plan rejects it and reissues.
  const pendingTarget = pending ? stagedTarget(pending.metadata) : null;
  if (pending && pending.expiresAt > now) {
    const targetMatches =
      pendingTarget?.kind === 'TARGET'
        ? pendingTarget.planId === plan.id && pendingTarget.planCode === plan.code
        : pendingTarget?.kind === 'LEGACY' && legacyTargetPlanId === plan.id;
    if (targetMatches) return { payment: pending, plan, created: false };
  }
  if (pending) {
    const expired = pending.expiresAt <= now;
    await ctx.db
      .update(payments)
      .set(
        expired
          ? { status: 'EXPIRED', rejectedReason: 'PAYMENT_WINDOW_CLOSED', updatedAt: now }
          : { status: 'REJECTED', rejectedReason: 'PLAN_CHANGED', updatedAt: now },
      )
      .where(and(eq(payments.id, pending.id), eq(payments.status, 'PENDING')));
  }
  // Retarget/verify the staging shell only after its incompatible pending
  // payment is rejected. The CAS on PENDING_PAYMENT catches a concurrent close.
  if (existing?.status === 'PENDING_PAYMENT') {
    const [shell] = await ctx.db
      .update(subscriptions)
      .set({ planId: plan.id, updatedAt: now })
      .where(and(eq(subscriptions.id, subscriptionId), eq(subscriptions.status, 'PENDING_PAYMENT')))
      .returning({ id: subscriptions.id });
    if (!shell) throw new AppError('CONFLICT', 'The checkout state changed, please retry');
  }

  const expiresAt = new Date(now.getTime() + ctx.config.paymentTtlMinutes * 60_000);
  const metadata: SubscriptionPaymentMetadata = {
    targetPlanId: plan.id,
    targetPlanCode: plan.code,
    mode,
    instructions: paymentInstructionsSnapshot({
      number: effective.orangeMoneyNumber,
      name: effective.orangeMoneyName,
    }),
  };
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
        metadata,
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
      if (racing) {
        const racingTarget = stagedTarget(racing.metadata);
        const targetMatches =
          racingTarget.kind === 'TARGET'
            ? racingTarget.planId === plan.id && racingTarget.planCode === plan.code
            : racingTarget.kind === 'LEGACY' && legacyTargetPlanId === plan.id;
        if (targetMatches) return { payment: racing, plan, created: false };
      }
      throw new AppError('CONFLICT', 'Another checkout request changed the pending payment, please retry');
    }
    throw error;
  }
}

export type ApplySubscriptionOutcome =
  | 'APPLIED'
  | 'ALREADY_APPLIED'
  | 'CONFLICT'
  | 'NOT_FOUND'
  | 'INVALID_TARGET_PLAN'
  | 'UNDERPAID';

/**
 * Extends or changes a subscription for one confirmed payment. The unique
 * `lastPaymentId` guard, CAS on status/cancel flag and the target plan read
 * from `payments.metadata` keep replays harmless and stop a pending checkout
 * from changing the entitlement before confirmation.
 *
 * Legacy pending payments without metadata fall back explicitly to the plan on
 * the subscription shell (the old checkout had already written it there).
 */
export async function applySubscriptionPayment(
  ctx: ServiceContext,
  payment: {
    id: string;
    subscriptionId: string | null;
    amountMga: number;
    expectedAmountMga?: number;
    metadata?: Record<string, unknown> | null;
  },
): Promise<ApplySubscriptionOutcome> {
  if (!payment.subscriptionId) return 'NOT_FOUND';
  const [subscription] = await ctx.db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.id, payment.subscriptionId))
    .limit(1);
  if (!subscription) return 'NOT_FOUND';
  if (subscription.lastPaymentId === payment.id) return 'ALREADY_APPLIED';
  if (subscription.lastPaymentId !== null) return 'CONFLICT';
  if (subscription.cancelAtPeriodEnd) return 'CONFLICT';
  if (!['PENDING_PAYMENT', 'TRIALING', 'ACTIVE', 'PAST_DUE'].includes(subscription.status)) return 'CONFLICT';

  if (
    payment.expectedAmountMga !== undefined &&
    payment.amountMga + ctx.config.paymentOverpayToleranceMga < payment.expectedAmountMga
  ) {
    return 'UNDERPAID';
  }

  const targetMeta = stagedTarget(payment.metadata);
  // Fail closed on a malformed staged target; only legacy payments with no
  // target metadata fall back to the plan on the subscription shell.
  if (targetMeta.kind === 'INVALID') return 'INVALID_TARGET_PLAN';
  const targetPlanId = targetMeta.kind === 'TARGET' ? targetMeta.planId : subscription.planId;
  const [targetPlan] = await ctx.db
    .select()
    .from(membershipPlans)
    .where(eq(membershipPlans.id, targetPlanId))
    .limit(1);
  if (!targetPlan || !targetPlan.isActive || targetPlan.priceMga <= 0) return 'INVALID_TARGET_PLAN';
  if (targetMeta.kind === 'TARGET' && targetMeta.planCode !== targetPlan.code) {
    return 'INVALID_TARGET_PLAN';
  }

  const now = new Date();
  const start =
    subscription.status === 'TRIALING' && subscription.trialEndsAt && subscription.trialEndsAt > now
      ? subscription.trialEndsAt
      : subscription.status === 'ACTIVE' && subscription.currentPeriodEnd && subscription.currentPeriodEnd > now
        ? subscription.currentPeriodEnd
        : now;
  const end = addDays(start, ctx.config.membership.periodDays);

  // A catalog-limited target plan that would keep more games than it allows
  // needs a fresh selection; otherwise the current selection is preserved.
  const selection = await ctx.db
    .select({ gameId: subscriptionGameSelections.gameId })
    .from(subscriptionGameSelections)
    .where(eq(subscriptionGameSelections.subscriptionId, subscription.id));
  const selectionExceedsPlan = targetPlan.gameLimit !== null && selection.length > targetPlan.gameLimit;

  const [updated] = await ctx.db
    .update(subscriptions)
    .set({
      planId: targetPlan.id,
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
    .where(
      and(
        eq(subscriptions.id, subscription.id),
        isNull(subscriptions.lastPaymentId),
        eq(subscriptions.cancelAtPeriodEnd, false),
        inArray(subscriptions.status, ['PENDING_PAYMENT', 'TRIALING', 'ACTIVE', 'PAST_DUE']),
      ),
    )
    .returning({ id: subscriptions.id });
  if (updated) {
    if (selectionExceedsPlan) {
      await ctx.db
        .delete(subscriptionGameSelections)
        .where(eq(subscriptionGameSelections.subscriptionId, subscription.id));
    }
    return 'APPLIED';
  }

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
  if (!entitlement) throw new AppError('CONFLICT', 'No active membership to cancel');
  const now = new Date();

  if (!entitlement.active) {
    if (entitlement.status !== 'PENDING_PAYMENT') {
      throw new AppError('CONFLICT', 'No active membership to cancel');
    }
    // Closing an empty pending shell (no active entitlement to preserve).
    await ctx.db.batch([
      ctx.db
        .update(payments)
        .set({ status: 'REJECTED', rejectedReason: 'MEMBERSHIP_CANCELED', updatedAt: now })
        .where(and(eq(payments.subscriptionId, entitlement.subscriptionId), eq(payments.status, 'PENDING'))),
      ctx.db
        .update(subscriptions)
        .set({ status: 'EXPIRED', canceledAt: now, cancelAtPeriodEnd: false, updatedAt: now })
        .where(and(eq(subscriptions.id, entitlement.subscriptionId), eq(subscriptions.status, 'PENDING_PAYMENT'))),
    ]);
    return { status: 'EXPIRED' as const };
  }

  // Cancellation always rejects a pending plan-change payment so it cannot be
  // confirmed/activated later; the active entitlement itself follows the
  // existing rules (trial/free ends immediately, paid stays until period end).
  const rejectPending = ctx.db
    .update(payments)
    .set({ status: 'REJECTED' as const, rejectedReason: 'MEMBERSHIP_CANCELED', updatedAt: now })
    .where(and(eq(payments.subscriptionId, entitlement.subscriptionId), eq(payments.status, 'PENDING')));

  if (entitlement.status === 'TRIALING' || entitlement.currentPeriodEnd === null) {
    await ctx.db.batch([
      rejectPending,
      ctx.db
        .update(subscriptions)
        .set({ status: 'EXPIRED', canceledAt: now, cancelAtPeriodEnd: false, updatedAt: now })
        .where(eq(subscriptions.id, entitlement.subscriptionId)),
    ]);
    return { status: 'EXPIRED' as const };
  }

  await ctx.db.batch([
    rejectPending,
    ctx.db
      .update(subscriptions)
      .set({ cancelAtPeriodEnd: true, canceledAt: now, updatedAt: now })
      .where(eq(subscriptions.id, entitlement.subscriptionId)),
  ]);
  return { status: 'CANCELED_AT_PERIOD_END' as const, currentPeriodEnd: entitlement.currentPeriodEnd };
}

export interface PendingSubscriptionPayment {
  payment: Payment;
  targetPlan: { code: string; name: string; priceMga: number };
}

/**
 * Returns the caller's own live pending subscription payment (never by a
 * customer id from the request). Legacy payments without target metadata fall
 * back to the plan written on their subscription shell.
 */
export async function getPendingSubscriptionPayment(
  ctx: ServiceContext,
  customerId: string,
): Promise<PendingSubscriptionPayment | null> {
  const now = new Date();
  const [payment] = await ctx.db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.customerId, customerId),
        eq(payments.kind, 'SUBSCRIPTION'),
        eq(payments.status, 'PENDING'),
        gt(payments.expiresAt, now),
      ),
    )
    .orderBy(desc(payments.createdAt))
    .limit(1);
  if (!payment?.subscriptionId) return null;

  const targetMeta = stagedTarget(payment.metadata);
  if (targetMeta.kind === 'INVALID') return null;
  let targetPlanId = targetMeta.kind === 'TARGET' ? targetMeta.planId : null;
  if (targetPlanId === null) {
    const [subscription] = await ctx.db
      .select({ planId: subscriptions.planId })
      .from(subscriptions)
      .where(eq(subscriptions.id, payment.subscriptionId))
      .limit(1);
    targetPlanId = subscription?.planId ?? null;
  }
  if (targetPlanId === null) return null;

  const [targetPlan] = await ctx.db
    .select({ code: membershipPlans.code, name: membershipPlans.name, priceMga: membershipPlans.priceMga })
    .from(membershipPlans)
    .where(eq(membershipPlans.id, targetPlanId))
    .limit(1);
  if (!targetPlan || (targetMeta.kind === 'TARGET' && targetMeta.planCode !== targetPlan.code)) return null;

  return { payment, targetPlan };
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
