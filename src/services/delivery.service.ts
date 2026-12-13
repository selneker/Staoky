import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { gameProducts, orderEvents, orders, payments, refunds, supplierTransactions } from '../db/schema';
import type { Order, SupplierTransaction } from '../db/schema';
import { createSupplierClient, isSupplierError, type SupplierOrder } from '../integrations/s2u';
import { logger } from '../lib/logger';
import type { ServiceContext } from './context';

const DELIVERY_TIMEOUT_MINUTES = 10;
const POLL_INTERVAL_SECONDS = 60;

const TERMINAL_SUPPLIER_CODES = new Set([
  'INSUFFICIENT_BALANCE',
  'OUT_OF_STOCK',
  'PRODUCT_UNAVAILABLE',
  'PRICE_INCREASED',
  'PLAYER_NOT_FOUND',
  'REGION_MISMATCH',
  'INVALID_PLAYER_ID',
  'INVALID_REQUIREMENTS',
  'VALIDATION_ERROR',
]);

export type DeliveryOutcome = 'DELIVERED' | 'PENDING' | 'RETRYABLE' | 'REVIEW' | 'SKIPPED';

export interface DeliveryResult {
  outcome: DeliveryOutcome;
  orderStatus: Order['status'] | null;
  supplierStatus?: string;
}

/**
 * Sends a paid order to Shop2Topup. Delivery is the only place that talks to the
 * supplier for a purchase, and it refuses to run without a confirmed payment.
 * The `supplier_reference` UUID is persisted at order creation and reused for
 * every attempt, so a retry can never create a second supplier order.
 */
export async function submitOrderDelivery(ctx: ServiceContext, orderId: string): Promise<DeliveryResult> {
  const [order] = await ctx.db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { outcome: 'SKIPPED', orderStatus: null };
  if (order.status !== 'PAID' && order.status !== 'DELIVERY_FAILED') {
    return { outcome: 'SKIPPED', orderStatus: order.status };
  }

  const [paid] = await ctx.db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.orderId, order.id), eq(payments.status, 'CONFIRMED')))
    .limit(1);
  if (!paid) {
    logger.warn('delivery.blocked_unpaid', { orderId: order.id, status: order.status });
    return { outcome: 'SKIPPED', orderStatus: order.status };
  }

  const [claimed] = await ctx.db
    .update(orders)
    .set({ status: 'SUBMITTING', attempts: sql`${orders.attempts} + 1`, updatedAt: new Date() })
    .where(and(eq(orders.id, order.id), inArray(orders.status, ['PAID', 'DELIVERY_FAILED'])))
    .returning();
  if (!claimed) return { outcome: 'SKIPPED', orderStatus: order.status };

  const [product] = await ctx.db
    .select({ supplierProductId: gameProducts.supplierProductId })
    .from(gameProducts)
    .where(eq(gameProducts.id, claimed.productId))
    .limit(1);
  if (!product) {
    await markReview(ctx, claimed.id, 'PRODUCT_MISSING', 'The ordered product no longer exists');
    return { outcome: 'REVIEW', orderStatus: 'REVIEW_REQUIRED' };
  }

  const requestPayload = {
    order_id: claimed.supplierReference,
    sub_category_id: Number(product.supplierProductId),
    quantity: claimed.quantity,
    requirements: { player_id: claimed.playerId, ...(claimed.requirements ?? {}) },
    expected_unit_price: claimed.costUsd,
  };

  const [tx] = await ctx.db
    .insert(supplierTransactions)
    .values({
      orderId: claimed.id,
      supplier: 'SHOP2TOPUP',
      supplierReference: claimed.supplierReference,
      status: 'CREATING',
      attempts: 1,
      requestPayload,
    })
    .onConflictDoUpdate({
      target: supplierTransactions.orderId,
      set: {
        status: 'CREATING',
        attempts: sql`${supplierTransactions.attempts} + 1`,
        requestPayload,
        errorCode: null,
        errorMessage: null,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!tx) {
    await ctx.db.update(orders).set({ status: claimed.status }).where(eq(orders.id, claimed.id));
    return { outcome: 'RETRYABLE', orderStatus: claimed.status };
  }

  const client = createSupplierClient(ctx.config);
  try {
    const supplierOrder = await client.createOrder({
      reference: claimed.supplierReference,
      productId: requestPayload.sub_category_id,
      playerId: claimed.playerId,
      requirements: claimed.requirements ?? {},
      quantity: claimed.quantity,
      expectedUnitPrice: claimed.costUsd,
    });
    return applySupplierOrder(ctx, claimed, tx, supplierOrder);
  } catch (error) {
    if (!isSupplierError(error)) throw error;
    logger.warn('delivery.supplier_error', { orderId: claimed.id, code: error.code, ambiguous: error.ambiguous });
    return handleSupplierError(ctx, claimed, tx, error.code, error.message, error.ambiguous);
  }
}

async function handleSupplierError(
  ctx: ServiceContext,
  order: Order,
  tx: SupplierTransaction,
  code: string,
  message: string,
  ambiguous: boolean,
): Promise<DeliveryResult> {
  const now = new Date();

  if (code === 'DUPLICATE_ORDER') {
    // The supplier already has this order_id: adopt it instead of resending.
    try {
      const existing = await createSupplierClient(ctx.config).getOrder(order.supplierReference);
      return applySupplierOrder(ctx, order, tx, existing);
    } catch {
      await ctx.db
        .update(supplierTransactions)
        .set({ status: 'UNCERTAIN', errorCode: code, errorMessage: message, lastCheckedAt: now, updatedAt: now })
        .where(eq(supplierTransactions.id, tx.id));
      await ctx.db
        .update(orders)
        .set({ status: 'SUBMITTED', updatedAt: now })
        .where(and(eq(orders.id, order.id), eq(orders.status, 'SUBMITTING')));
      return { outcome: 'PENDING', orderStatus: 'SUBMITTED', supplierStatus: 'unknown' };
    }
  }

  if (ambiguous) {
    await ctx.db.batch([
      ctx.db
        .update(supplierTransactions)
        .set({ status: 'UNCERTAIN', errorCode: code, errorMessage: message, lastCheckedAt: now, updatedAt: now })
        .where(eq(supplierTransactions.id, tx.id)),
      ctx.db
        .update(orders)
        .set({ status: 'SUBMITTED', failureCode: code, failureMessage: message, updatedAt: now })
        .where(and(eq(orders.id, order.id), eq(orders.status, 'SUBMITTING'))),
      ctx.db.insert(orderEvents).values({
        orderId: order.id,
        type: 'DELIVERY_STATUS',
        status: 'SUBMITTED',
        message: `Supplier outcome unknown (${code}); will be reconciled before any retry`,
      }),
    ]);
    return { outcome: 'PENDING', orderStatus: 'SUBMITTED', supplierStatus: 'uncertain' };
  }

  if (TERMINAL_SUPPLIER_CODES.has(code)) {
    await markReview(ctx, order.id, code, message);
    await ctx.db
      .update(supplierTransactions)
      .set({ status: 'REVIEW_REQUIRED', errorCode: code, errorMessage: message, lastCheckedAt: now, updatedAt: now })
      .where(eq(supplierTransactions.id, tx.id));
    return { outcome: 'REVIEW', orderStatus: 'REVIEW_REQUIRED', supplierStatus: code };
  }

  // ORDER_NOT_FOUND and retryable failures: no supplier order exists, safe to retry later.
  await ctx.db.batch([
    ctx.db
      .update(supplierTransactions)
      .set({ status: 'FAILED', errorCode: code, errorMessage: message, lastCheckedAt: now, updatedAt: now })
      .where(eq(supplierTransactions.id, tx.id)),
    ctx.db
      .update(orders)
      .set({ status: 'DELIVERY_FAILED', failureCode: code, failureMessage: message, updatedAt: now })
      .where(and(eq(orders.id, order.id), eq(orders.status, 'SUBMITTING'))),
    ctx.db.insert(orderEvents).values({
      orderId: order.id,
      type: 'DELIVERY_FAILED',
      status: 'DELIVERY_FAILED',
      message: `Supplier rejected the order (${code}): ${message}`,
    }),
  ]);
  return { outcome: 'RETRYABLE', orderStatus: 'DELIVERY_FAILED', supplierStatus: code };
}

export async function applySupplierOrder(
  ctx: ServiceContext,
  order: Order,
  tx: SupplierTransaction,
  supplierOrder: SupplierOrder,
): Promise<DeliveryResult> {
  const now = new Date();
  const txStatus =
    supplierOrder.status === 'completed'
      ? 'COMPLETED'
      : supplierOrder.status === 'refunded'
        ? 'REFUNDED'
        : supplierOrder.status === 'partial'
          ? 'PARTIAL'
          : 'PENDING';

  const orderStatus: Order['status'] =
    supplierOrder.status === 'completed'
      ? 'DELIVERED'
      : supplierOrder.status === 'refunded'
        ? 'REFUNDED'
        : supplierOrder.status === 'partial'
          ? 'REVIEW_REQUIRED'
          : 'SUBMITTED';

  await ctx.db.batch([
    ctx.db
      .update(supplierTransactions)
      .set({
        status: txStatus,
        supplierOrderId: supplierOrder.orderId,
        responsePayload: supplierOrder.raw,
        errorCode: null,
        errorMessage: null,
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(eq(supplierTransactions.id, tx.id)),
    ctx.db
      .update(orders)
      .set({
        status: orderStatus,
        supplierOrderId: supplierOrder.orderId,
        supplierStatus: supplierOrder.status,
        submittedAt: order.submittedAt ?? now,
        deliveredAt: supplierOrder.status === 'completed' ? now : order.deliveredAt,
        failureCode: null,
        failureMessage: null,
        updatedAt: now,
      })
      .where(and(eq(orders.id, order.id), inArray(orders.status, ['SUBMITTING', 'SUBMITTED']))),
    ctx.db.insert(orderEvents).values({
      orderId: order.id,
      type: 'DELIVERY_STATUS',
      status: orderStatus,
      message: `Supplier order ${supplierOrder.orderId} is ${supplierOrder.status}`,
      metadata: { supplierStatus: supplierOrder.status, supplierOrderId: supplierOrder.orderId },
    }),
  ]);

  if (supplierOrder.status === 'refunded' || supplierOrder.status === 'partial') {
    await ctx.db
      .insert(refunds)
      .values({
        orderId: order.id,
        amountMga: order.totalMga,
        reason: `SUPPLIER_${supplierOrder.status.toUpperCase()}`,
        status: 'PENDING',
      })
      .onConflictDoNothing({ target: refunds.orderId });
  }

  return {
    outcome:
      supplierOrder.status === 'completed' ? 'DELIVERED' : supplierOrder.status === 'pending' ? 'PENDING' : 'REVIEW',
    orderStatus,
    supplierStatus: supplierOrder.status,
  };
}

async function markReview(ctx: ServiceContext, orderId: string, code: string, message: string): Promise<void> {
  await ctx.db.batch([
    ctx.db
      .update(orders)
      .set({ status: 'REVIEW_REQUIRED', failureCode: code, failureMessage: message, updatedAt: new Date() })
      .where(and(eq(orders.id, orderId), inArray(orders.status, ['SUBMITTING', 'SUBMITTED', 'PAID', 'DELIVERY_FAILED']))),
    ctx.db.insert(orderEvents).values({
      orderId,
      type: 'REVIEW_REQUIRED',
      status: 'REVIEW_REQUIRED',
      message: `${code}: ${message}`,
    }),
  ]);
}

/**
 * Polls Shop2Topup for an order already sent. Never re-creates anything: if the
 * supplier has no trace of the reference, the order becomes retryable, and the
 * retry reuses the same idempotency key.
 */
export async function reconcileSupplierOrder(ctx: ServiceContext, orderId: string, force = false): Promise<DeliveryResult> {
  const [order] = await ctx.db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return { outcome: 'SKIPPED', orderStatus: null };
  if (!['SUBMITTING', 'SUBMITTED'].includes(order.status)) {
    return { outcome: 'SKIPPED', orderStatus: order.status };
  }

  const [tx] = await ctx.db
    .select()
    .from(supplierTransactions)
    .where(eq(supplierTransactions.orderId, order.id))
    .limit(1);
  if (!tx) {
    if (order.status === 'SUBMITTING') {
      await ctx.db.update(orders).set({ status: 'PAID', updatedAt: new Date() }).where(eq(orders.id, order.id));
    }
    return { outcome: 'RETRYABLE', orderStatus: 'PAID' };
  }

  if (!force && tx.lastCheckedAt && Date.now() - tx.lastCheckedAt.getTime() < POLL_INTERVAL_SECONDS * 1000) {
    return { outcome: 'PENDING', orderStatus: order.status };
  }

  const now = new Date();
  try {
    const supplierOrder = await createSupplierClient(ctx.config).getOrder(order.supplierReference);
    return applySupplierOrder(ctx, order, tx, supplierOrder);
  } catch (error) {
    if (!isSupplierError(error)) throw error;
    if (error.code === 'ORDER_NOT_FOUND') {
      const staleSubmission = order.status === 'SUBMITTING' && now.getTime() - order.updatedAt.getTime() < DELIVERY_TIMEOUT_MINUTES * 60_000;
      if (staleSubmission && !force) {
        await ctx.db
          .update(supplierTransactions)
          .set({ lastCheckedAt: now, updatedAt: now })
          .where(eq(supplierTransactions.id, tx.id));
        return { outcome: 'PENDING', orderStatus: order.status };
      }
      await ctx.db.batch([
        ctx.db
          .update(supplierTransactions)
          .set({ status: 'FAILED', errorCode: 'ORDER_NOT_FOUND', lastCheckedAt: now, updatedAt: now })
          .where(eq(supplierTransactions.id, tx.id)),
        ctx.db
          .update(orders)
          .set({ status: 'DELIVERY_FAILED', failureCode: 'ORDER_NOT_FOUND', updatedAt: now })
          .where(and(eq(orders.id, order.id), inArray(orders.status, ['SUBMITTING', 'SUBMITTED']))),
        ctx.db.insert(orderEvents).values({
          orderId: order.id,
          type: 'DELIVERY_FAILED',
          status: 'DELIVERY_FAILED',
          message: 'Shop2Topup has no order for this reference; a safe retry with the same id is scheduled',
        }),
      ]);
      return { outcome: 'RETRYABLE', orderStatus: 'DELIVERY_FAILED' };
    }

    await ctx.db
      .update(supplierTransactions)
      .set({ lastCheckedAt: now, updatedAt: now })
      .where(eq(supplierTransactions.id, tx.id));
    return { outcome: 'PENDING', orderStatus: order.status, supplierStatus: error.code };
  }
}

/** Cron: retries paid orders, reconciles in-flight ones, and never touches terminal states. */
export async function reconcileDeliveries(ctx: ServiceContext): Promise<{ submitted: number; polled: number }> {
  const now = new Date();
  const stuck = await ctx.db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.status, 'SUBMITTING'),
        sql`${orders.updatedAt} < ${new Date(now.getTime() - DELIVERY_TIMEOUT_MINUTES * 60_000)}`,
      ),
    )
    .limit(20);

  for (const row of stuck) {
    // A crash mid-submit is ambiguous: poll the supplier before any retry.
    await ctx.db
      .update(orders)
      .set({ status: 'SUBMITTED', updatedAt: now })
      .where(and(eq(orders.id, row.id), eq(orders.status, 'SUBMITTING')));
  }

  const toSubmit = await ctx.db
    .select({ id: orders.id })
    .from(orders)
    .where(
      or(
        eq(orders.status, 'PAID'),
        and(
          eq(orders.status, 'DELIVERY_FAILED'),
          sql`${orders.updatedAt} < ${new Date(now.getTime() - 60_000)}`,
        ),
      ),
    )
    .limit(20);

  let submitted = 0;
  for (const row of toSubmit) {
    const result = await submitOrderDelivery(ctx, row.id);
    if (result.outcome !== 'SKIPPED') submitted += 1;
  }

  const toPoll = await ctx.db
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        inArray(orders.status, ['SUBMITTING', 'SUBMITTED']),
        sql`${orders.updatedAt} < ${new Date(now.getTime() - 30_000)}`,
      ),
    )
    .limit(20);

  let polled = 0;
  for (const row of toPoll) {
    const result = await reconcileSupplierOrder(ctx, row.id);
    if (result.outcome !== 'SKIPPED') polled += 1;
  }
  return { submitted, polled };
}
