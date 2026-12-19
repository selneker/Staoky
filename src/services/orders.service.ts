import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { games, orderEvents, orders, payments } from '../db/schema';
import type { Order, Payment } from '../db/schema';
import { AppError } from '../lib/errors';
import { paymentInstructionsSnapshot } from '../lib/payment-instructions';
import { orderNumber, paymentReference } from '../lib/ids';
import { usdToMga } from '../lib/money';
import { pageArgs, paginated, type Page, type PageQuery } from '../lib/pagination';
import type { ServiceContext } from './context';
import { findActiveProduct } from './catalog.service';
import { buildRequirements, ensureVerifiedPlayer } from './player-verification.service';
import { loadEffectiveConfig } from './settings.service';
import { assertGameAllowed, assertTopupQuota, requireActiveEntitlement } from './subscriptions.service';
import { isUniqueViolation } from './auth.service';

export interface CreateOrderInput {
  productId: string;
  playerId: string;
  requirements?: Record<string, string>;
  idempotencyKey?: string;
  /**
   * The regional edition the customer picked. Two editions of one game sell
   * different packs, so the edition is validated against the pack, never trusted
   * from the label the browser showed.
   */
  gameId?: string;
}

export interface OrderWithPayment {
  order: Order;
  payment: Payment | null;
}

function canonicalRequirements(map: Record<string, string> | null | undefined): string {
  return JSON.stringify(
    Object.entries(map ?? {})
      .filter(([, value]) => typeof value === 'string')
      .map(([key, value]) => [key, value.trim()] as const)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
}

/**
 * An idempotency key belongs to one purchase intent. Retrying with a different
 * product, edition, player or requirement set is refused instead of silently
 * returning the earlier order. All compared fields already live on `orders`.
 */
async function assertSameOrderIntent(
  ctx: ServiceContext,
  existing: Order,
  input: CreateOrderInput,
): Promise<void> {
  const mismatch = () =>
    new AppError('IDEMPOTENCY_MISMATCH', 'This idempotency key was already used for a different order');
  if (existing.productId !== input.productId) throw mismatch();
  if (existing.playerId !== input.playerId.trim()) throw mismatch();

  let normalized: Record<string, string> | null = null;
  try {
    const { product, game } = await findActiveProduct(ctx, input.productId);
    normalized = buildRequirements(product.requirements, input.requirements);
    if (game.bigCategoryId !== null) {
      if (!input.gameId || input.gameId !== game.id || existing.gameId !== input.gameId) throw mismatch();
    } else if (input.gameId !== undefined && input.gameId !== existing.gameId) {
      throw mismatch();
    }
  } catch (error) {
    if (error instanceof AppError && error.code === 'IDEMPOTENCY_MISMATCH') throw error;
    // Catalogue unavailable or the provided requirement map is invalid: fall
    // back to comparing the exact stored requirement map, and still require the
    // edition id when the stored game has editions (fail closed if unknown).
    if (input.gameId !== undefined && input.gameId !== existing.gameId) throw mismatch();
    if (existing.gameId !== null) {
      const [storedGame] = await ctx.db
        .select({ bigCategoryId: games.bigCategoryId })
        .from(games)
        .where(eq(games.id, existing.gameId))
        .limit(1);
      if ((!storedGame || storedGame.bigCategoryId !== null) && input.gameId !== existing.gameId) {
        throw mismatch();
      }
    }
    normalized = Object.fromEntries(
      Object.entries(input.requirements ?? {})
        .map(([key, value]) => [key, value.trim()] as const)
        .filter(([, value]) => value !== ''),
    );
  }
  if (canonicalRequirements(existing.requirements) !== canonicalRequirements(normalized)) throw mismatch();
}

export async function createOrder(
  ctx: ServiceContext,
  customerId: string,
  input: CreateOrderInput,
): Promise<OrderWithPayment & { reused: boolean }> {
  const key = input.idempotencyKey?.trim() || null;

  if (key) {
    const [existing] = await ctx.db
      .select()
      .from(orders)
      .where(and(eq(orders.customerId, customerId), eq(orders.idempotencyKey, key)))
      .limit(1);
    if (existing) {
      await assertSameOrderIntent(ctx, existing, input);
      const [payment] = await ctx.db.select().from(payments).where(eq(payments.orderId, existing.id)).limit(1);
      return { order: existing, payment: payment ?? null, reused: true };
    }
  }

  const { product, game } = await findActiveProduct(ctx, input.productId);
  // An order always ships to the supplier category of the pack it names. When the
  // catalogue lists editions for that game, the client must name the one it showed:
  // a request that picks a region and a pack from another one is refused here.
  if (game.bigCategoryId !== null) {
    if (!input.gameId) {
      throw new AppError('VALIDATION_ERROR', 'A regional edition must be selected before ordering');
    }
    if (input.gameId !== game.id) {
      throw new AppError('CONFLICT', 'The selected regional edition does not match this product');
    }
  }
  if (!product.inStock) throw new AppError('CONFLICT', 'This product is out of stock');

  const entitlement = await requireActiveEntitlement(ctx, customerId);
  await assertGameAllowed(ctx, entitlement, game.id);
  await assertTopupQuota(ctx, customerId, entitlement);

  const player = await ensureVerifiedPlayer(ctx, customerId, {
    productId: product.id,
    playerId: input.playerId,
    requirements: input.requirements,
  });
  const requirements = buildRequirements(product.requirements, input.requirements);

  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });
  const fxUsdMga = effective.fxUsdMga;
  const costUsd = product.costUsd;
  const costMga = usdToMga(costUsd, fxUsdMga);
  const marginMga = effective.topupMarginMga;
  // Never sell below cost + margin, even if the supplier price moved before a sync.
  const unitPriceMga = Math.max(product.priceMga, costMga + marginMga);

  const now = new Date();
  const expiresAt = new Date(now.getTime() + ctx.config.paymentTtlMinutes * 60_000);
  const orderId = crypto.randomUUID();
  const paymentId = crypto.randomUUID();
  const supplierReference = crypto.randomUUID();
  const number = orderNumber(now);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const reference = paymentReference();
    try {
      await ctx.db.batch([
        ctx.db.insert(orders).values({
          id: orderId,
          orderNumber: number,
          customerId,
          gameId: game.id,
          productId: product.id,
          playerId: player.playerId,
          playerServer: requirements.server ?? null,
          playerName: player.playerName,
          requirements,
          quantity: 1,
          unitPriceMga,
          totalMga: unitPriceMga,
          costUsd,
          costMga,
          marginMga,
          fxUsdMga: String(fxUsdMga),
          status: 'AWAITING_PAYMENT',
          idempotencyKey: key,
          supplierReference,
          expiresAt,
        }),
        ctx.db.insert(payments).values({
          id: paymentId,
          reference,
          kind: 'TOPUP',
          method: 'ORANGE_MONEY',
          operator: 'ORANGE_MONEY',
          amountMga: unitPriceMga,
          expectedAmountMga: unitPriceMga,
          customerId,
          orderId,
          payerNumber: null,
          expiresAt,
          metadata: {
            instructions: paymentInstructionsSnapshot({
              number: effective.orangeMoneyNumber,
              name: effective.orangeMoneyName,
            }),
          },
        }),
        ctx.db.insert(orderEvents).values({
          orderId,
          type: 'ORDER_CREATED',
          status: 'AWAITING_PAYMENT',
          message: 'Order created, awaiting Orange Money payment',
          metadata: { productId: product.id, gameCode: game.code },
        }),
        ctx.db.insert(orderEvents).values({
          orderId,
          type: 'PAYMENT_PENDING',
          status: 'AWAITING_PAYMENT',
          message: `Payment reference ${reference}`,
        }),
      ]);

      const [order] = await ctx.db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      const [payment] = await ctx.db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
      if (!order || !payment) throw new AppError('INTERNAL_ERROR', 'Order creation failed');
      return { order, payment, reused: false };
    } catch (error) {
      if (isUniqueViolation(error) && key) {
        // A concurrent request with the same idempotency key won: return its order.
        const [existing] = await ctx.db
          .select()
          .from(orders)
          .where(and(eq(orders.customerId, customerId), eq(orders.idempotencyKey, key)))
          .limit(1);
        if (existing) {
          await assertSameOrderIntent(ctx, existing, input);
          const [payment] = await ctx.db.select().from(payments).where(eq(payments.orderId, existing.id)).limit(1);
          return { order: existing, payment: payment ?? null, reused: true };
        }
      }
      if (isUniqueViolation(error) && attempt < 2) continue;
      if (isUniqueViolation(error)) {
        throw new AppError('CONFLICT', 'Could not allocate a payment reference, please retry');
      }
      throw error;
    }
  }
  throw new AppError('INTERNAL_ERROR', 'Order creation failed');
}

export async function listCustomerOrders(
  ctx: ServiceContext,
  customerId: string,
  query: PageQuery,
): Promise<Page<Order>> {
  const { limit, offset, page, pageSize } = pageArgs(query);
  const [rows, total] = await Promise.all([
    ctx.db
      .select()
      .from(orders)
      .where(eq(orders.customerId, customerId))
      .orderBy(desc(orders.createdAt))
      .limit(limit)
      .offset(offset),
    ctx.db.select({ count: sql<number>`count(*)::int` }).from(orders).where(eq(orders.customerId, customerId)),
  ]);
  return paginated(rows, total[0]?.count ?? 0, page, pageSize);
}

export async function getCustomerOrder(ctx: ServiceContext, customerId: string, orderId: string) {
  const [order] = await ctx.db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.customerId, customerId)))
    .limit(1);
  if (!order) throw AppError.notFound('Order', orderId);

  const [payment] = await ctx.db.select().from(payments).where(eq(payments.orderId, order.id)).limit(1);
  const events = await ctx.db
    .select()
    .from(orderEvents)
    .where(eq(orderEvents.orderId, order.id))
    .orderBy(desc(orderEvents.createdAt))
    .limit(30);
  return { order, payment: payment ?? null, events };
}

export async function cancelOrder(ctx: ServiceContext, customerId: string, orderId: string) {
  const now = new Date();
  const [order] = await ctx.db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.customerId, customerId)))
    .limit(1);
  if (!order) throw AppError.notFound('Order', orderId);
  if (order.status !== 'AWAITING_PAYMENT') {
    throw new AppError('CONFLICT', 'Only an unpaid order can be cancelled');
  }

  const cancelled = await ctx.db
    .update(orders)
    .set({ status: 'CANCELED', failureCode: 'CUSTOMER_CANCELED', updatedAt: now })
    .where(and(eq(orders.id, order.id), eq(orders.status, 'AWAITING_PAYMENT')))
    .returning({ id: orders.id });
  if (cancelled.length === 0) throw new AppError('CONFLICT', 'The order already changed state');

  await ctx.db.batch([
    ctx.db
      .update(payments)
      .set({ status: 'EXPIRED', rejectedReason: 'ORDER_CANCELED', updatedAt: now })
      .where(and(eq(payments.orderId, order.id), eq(payments.status, 'PENDING'))),
    ctx.db.insert(orderEvents).values({
      orderId: order.id,
      type: 'ORDER_CANCELED',
      status: 'CANCELED',
      message: 'Cancelled by the customer',
    }),
  ]);
  return { id: order.id, status: 'CANCELED' as const };
}

export async function addOrderEvent(
  ctx: ServiceContext,
  orderId: string,
  input: {
    type: (typeof orderEvents.$inferInsert)['type'];
    status?: string;
    message?: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await ctx.db.insert(orderEvents).values({
    orderId,
    type: input.type,
    status: input.status ?? null,
    message: input.message ?? null,
    metadata: input.metadata ?? null,
  });
}

export async function setOrderStatus(
  ctx: ServiceContext,
  orderId: string,
  from: Order['status'][],
  to: Order['status'],
  extra: Partial<typeof orders.$inferInsert> = {},
): Promise<Order | null> {
  const [updated] = await ctx.db
    .update(orders)
    .set({ status: to, updatedAt: new Date(), ...extra })
    .where(and(eq(orders.id, orderId), inArray(orders.status, from)))
    .returning();
  return updated ?? null;
}
