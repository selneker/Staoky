import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { orderEvents, orders, payments, refunds, subscriptions } from '../db/schema';
import type { Payment } from '../db/schema';
import { logger } from '../lib/logger';
import type { ServiceContext } from './context';
import { isUniqueViolation } from './auth.service';
import { applySubscriptionPayment } from './subscriptions.service';

export interface ConfirmPaymentInput {
  paymentId: string;
  amountMga: number;
  payerNumber?: string | null;
  providerTxRef?: string | null;
  matchReason: string;
}

export interface ConfirmPaymentResult {
  payment: Payment | null;
  duplicatedTransaction: boolean;
}

/**
 * Commits a payment confirmation exactly once. The CAS on `status = 'PENDING'`
 * is the single source of truth: two SMS events for the same transfer can never
 * both win, and a replay after a crash is a no-op.
 */
export async function confirmPayment(
  ctx: ServiceContext,
  input: ConfirmPaymentInput,
  options: { allowExpired?: boolean } = {},
): Promise<ConfirmPaymentResult> {
  const now = new Date();
  const allowedStatuses = options.allowExpired ? (['PENDING', 'EXPIRED'] as const) : (['PENDING'] as const);
  try {
    const [payment] = await ctx.db
      .update(payments)
      .set({
        status: 'CONFIRMED',
        amountMga: input.amountMga,
        payerNumber: input.payerNumber ?? null,
        providerTxRef: input.providerTxRef ?? null,
        confirmedAt: now,
        updatedAt: now,
      })
      .where(and(eq(payments.id, input.paymentId), inArray(payments.status, [...allowedStatuses])))
      .returning();
    if (!payment) return { payment: null, duplicatedTransaction: false };
    logger.info('payment.confirmed', { paymentId: payment.id, kind: payment.kind, reason: input.matchReason });
    return { payment, duplicatedTransaction: false };
  } catch (error) {
    if (isUniqueViolation(error)) {
      // Same provider transaction already attached to another payment: never apply twice.
      logger.error('payment.duplicate_provider_tx', { paymentId: input.paymentId, ref: input.providerTxRef });
      return { payment: null, duplicatedTransaction: true };
    }
    throw error;
  }
}

export interface EffectResult {
  applied: boolean;
  orderId: string | null;
  subscriptionId: string | null;
  reviewRequired: boolean;
}

/**
 * Applies the business effect of a confirmed payment. Idempotent: `effectAppliedAt`
 * is set with a CAS and the order transition also uses a CAS, so the cron can
 * safely retry a payment whose effect crashed halfway.
 */
export async function applyPaymentEffect(ctx: ServiceContext, payment: Payment): Promise<EffectResult> {
  const result: EffectResult = {
    applied: true,
    orderId: payment.orderId,
    subscriptionId: payment.subscriptionId,
    reviewRequired: false,
  };
  if (payment.effectAppliedAt) return result;
  if (payment.metadata?.effectRefused) {
    // Already classified for manual review (e.g. an extra confirmed transfer
    // whose effect was refused): never hot-loop the cron or mark it applied.
    return { ...result, applied: false, reviewRequired: true };
  }
  if (payment.status !== 'CONFIRMED') return { ...result, applied: false };

  const now = new Date();

  if (payment.orderId) {
    const [order] = await ctx.db.select().from(orders).where(eq(orders.id, payment.orderId)).limit(1);
    if (!order) return { ...result, applied: false };

    if (order.status === 'CANCELED' || order.status === 'EXPIRED') {
      // Money arrived after the order closed: never deliver, flag for a manual refund.
      await ctx.db.batch([
        ctx.db
          .update(orders)
          .set({ status: 'REVIEW_REQUIRED', failureCode: 'PAYMENT_AFTER_EXPIRY', updatedAt: now })
          .where(eq(orders.id, order.id)),
        ctx.db.insert(orderEvents).values({
          orderId: order.id,
          type: 'REVIEW_REQUIRED',
          status: 'REVIEW_REQUIRED',
          message: 'Payment confirmed after the order expired: refund required',
          metadata: { paymentId: payment.id, amountMga: payment.amountMga },
        }),
      ]);
      result.reviewRequired = true;
    } else if (order.status === 'AWAITING_PAYMENT' || order.status === 'PAYMENT_REVIEW') {
      const [updated] = await ctx.db
        .update(orders)
        .set({ status: 'PAID', paidAt: now, updatedAt: now, failureCode: null, failureMessage: null })
        .where(and(eq(orders.id, order.id), eq(orders.status, order.status)))
        .returning({ id: orders.id });
      if (updated) {
        await ctx.db.insert(orderEvents).values({
          orderId: order.id,
          type: 'PAYMENT_CONFIRMED',
          status: 'PAID',
          message: 'Orange Money payment confirmed',
          metadata: { paymentId: payment.id, reference: payment.reference, amountMga: payment.amountMga },
        });
      }
    }
    // Any other status (PAID, SUBMITTED, DELIVERED, REFUNDED) already carries the effect.
  }

  if (payment.subscriptionId) {
    const [subscription] = await ctx.db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.id, payment.subscriptionId))
      .limit(1);
    if (!subscription) return { ...result, applied: false };
    const outcome = await applySubscriptionPayment(ctx, {
      id: payment.id,
      subscriptionId: payment.subscriptionId,
      amountMga: payment.amountMga,
      expectedAmountMga: payment.expectedAmountMga,
      metadata: payment.metadata,
    });
    if (outcome !== 'APPLIED' && outcome !== 'ALREADY_APPLIED') {
      // Leave effectAppliedAt NULL (the money is confirmed but the effect was
      // refused, never silently marked applied), record the deterministic
      // verdict once in metadata so cron stops retrying and an operator
      // reviews/refunds it.
      logger.error('payment.subscription_effect_refused', {
        paymentId: payment.id,
        subscriptionId: payment.subscriptionId,
        outcome,
      });
      await ctx.db
        .update(payments)
        .set({
          metadata: {
            ...(payment.metadata ?? {}),
            effectRefused: { outcome, at: now.toISOString() },
          },
          updatedAt: now,
        })
        .where(and(eq(payments.id, payment.id), isNull(payments.effectAppliedAt)));
      return { ...result, applied: false, reviewRequired: true };
    }
  }

  const marked = await ctx.db
    .update(payments)
    .set({ effectAppliedAt: now, updatedAt: now })
    .where(and(eq(payments.id, payment.id), isNull(payments.effectAppliedAt)))
    .returning({ id: payments.id });
  if (marked.length === 0) {
    // Another worker applied it first.
    return result;
  }
  return result;
}

export async function confirmAndApply(
  ctx: ServiceContext,
  input: ConfirmPaymentInput,
  options: { allowExpired?: boolean } = {},
): Promise<{ payment: Payment | null; effect: EffectResult | null; duplicatedTransaction: boolean }> {
  const confirmed = await confirmPayment(ctx, input, options);
  if (!confirmed.payment) return { payment: null, effect: null, duplicatedTransaction: confirmed.duplicatedTransaction };
  const effect = await applyPaymentEffect(ctx, confirmed.payment);
  return { payment: confirmed.payment, effect, duplicatedTransaction: false };
}

export async function rejectPayment(ctx: ServiceContext, paymentId: string, reason: string): Promise<boolean> {
  const now = new Date();
  const [updated] = await ctx.db
    .update(payments)
    .set({ status: 'REJECTED', rejectedReason: reason, updatedAt: now })
    .where(and(eq(payments.id, paymentId), eq(payments.status, 'PENDING')))
    .returning({ id: payments.id, subscriptionId: payments.subscriptionId });
  if (!updated) return false;

  if (updated.subscriptionId) {
    // Rejecting a pending plan-change payment must never touch an existing
    // entitlement; only an empty PENDING_PAYMENT shell is closed.
    await ctx.db.execute(sql`
      update subscriptions
         set status = 'EXPIRED', updated_at = ${now}
       where id = ${updated.subscriptionId}
         and status = 'PENDING_PAYMENT'
         and not exists (
           select 1 from payments
            where payments.subscription_id = ${updated.subscriptionId}
              and payments.status = 'PENDING'
         )
    `);
  }
  return true;
}

/** Payments confirmed but whose order/subscription effect has not run yet (cron retry). */
export async function findPaymentsMissingEffect(ctx: ServiceContext, limit = 20) {
  return ctx.db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.status, 'CONFIRMED'),
        isNull(payments.effectAppliedAt),
        sql`(${payments.metadata} -> 'effectRefused') is null`,
      ),
    )
    .orderBy(payments.confirmedAt)
    .limit(limit);
}

/** Expires stale payment requests and closes their orders. */
export async function expireStalePayments(ctx: ServiceContext): Promise<number> {
  const now = new Date();
  const stale = await ctx.db
    .select({ id: payments.id, orderId: payments.orderId, subscriptionId: payments.subscriptionId })
    .from(payments)
    .where(and(eq(payments.status, 'PENDING'), sql`${payments.expiresAt} < ${now}`))
    .limit(200);
  if (stale.length === 0) return 0;

  let expired = 0;
  for (const payment of stale) {
    const [updated] = await ctx.db
      .update(payments)
      .set({ status: 'EXPIRED', rejectedReason: 'PAYMENT_WINDOW_CLOSED', updatedAt: now })
      .where(and(eq(payments.id, payment.id), eq(payments.status, 'PENDING')))
      .returning({ id: payments.id });
    if (!updated) continue;
    expired += 1;
    if (payment.orderId) {
      await ctx.db
        .update(orders)
        .set({ status: 'EXPIRED', updatedAt: now })
        .where(and(eq(orders.id, payment.orderId), eq(orders.status, 'AWAITING_PAYMENT')));
      await ctx.db.insert(orderEvents).values({
        orderId: payment.orderId,
        type: 'ORDER_EXPIRED',
        status: 'EXPIRED',
        message: 'The payment window closed before the transfer was received',
      });
    } else if (payment.subscriptionId) {
      // Close the checkout shell only if no replacement payment is pending.
      await ctx.db.execute(sql`
        update subscriptions
           set status = 'EXPIRED', updated_at = ${now}
         where id = ${payment.subscriptionId}
           and status = 'PENDING_PAYMENT'
           and not exists (
             select 1 from payments
              where payments.subscription_id = ${payment.subscriptionId}
                and payments.status = 'PENDING'
           )
      `);
    }
  }
  return expired;
}

export async function recordRefund(
  ctx: ServiceContext,
  input: { orderId: string; amountMga: number; reason: string; createdBy?: string | null },
) {
  await ctx.db
    .insert(refunds)
    .values({
      orderId: input.orderId,
      amountMga: input.amountMga,
      reason: input.reason,
      status: 'PENDING',
      createdBy: input.createdBy ?? null,
    })
    .onConflictDoNothing({ target: refunds.orderId });
}
