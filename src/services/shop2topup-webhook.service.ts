import { and, eq, or } from 'drizzle-orm';
import { orders, supplierTransactions, webhookEvents } from '../db/schema';
import { hmacSha256Hex, sha256Hex, timingSafeEqual } from '../lib/crypto';
import { recordOf, stringOf } from '../lib/http';
import { logger } from '../lib/logger';
import type { SupplierOrder } from '../integrations/s2u';
import { mapStatus } from '../integrations/s2u/client';
import type { ServiceContext } from './context';
import { applySupplierOrder } from './delivery.service';

/** `X-Shop2Topup-Signature: sha256=<hex>` over the raw request bytes. */
export async function verifyShop2TopupSignature(rawBody: string, header: string | null, secret: string): Promise<boolean> {
  if (!header) return false;
  const value = header.trim().replace(/^sha256=/i, '');
  if (!/^[0-9a-f]{64}$/i.test(value)) return false;
  const expected = await hmacSha256Hex(secret, rawBody);
  return timingSafeEqual(value.toLowerCase(), expected);
}

export interface Shop2TopupWebhookInput {
  event: string;
  rawBody: string;
  payload: unknown;
  ip?: string | null;
}

export async function handleShop2TopupWebhook(ctx: ServiceContext, input: Shop2TopupWebhookInput) {
  const bodyHash = await sha256Hex(input.rawBody);
  const body = recordOf(input.payload);
  const data = recordOf(body?.data) ?? body ?? {};
  const supplierOrderId = stringOf(data, 'order_id') ?? null;

  const [record] = await ctx.db
    .insert(webhookEvents)
    .values({
      source: 'SHOP2TOPUP',
      event: input.event,
      bodyHash,
      orderId: null,
      status: 'RECEIVED',
      payload: input.payload as Record<string, unknown>,
    })
    .onConflictDoNothing({ target: [webhookEvents.source, webhookEvents.bodyHash] })
    .returning();
  if (!record) return { status: 'DUPLICATE' as const };

  if (input.event === 'webhook.test') {
    await ctx.db.update(webhookEvents).set({ status: 'OK' }).where(eq(webhookEvents.id, record.id));
    return { status: 'OK' as const };
  }

  if (!supplierOrderId) {
    await ctx.db.update(webhookEvents).set({ status: 'INVALID_PAYLOAD' }).where(eq(webhookEvents.id, record.id));
    logger.warn('s2u.webhook.missing_order_id', { event: input.event });
    return { status: 'INVALID_PAYLOAD' as const };
  }

  const [order] = await ctx.db
    .select()
    .from(orders)
    .where(or(eq(orders.supplierOrderId, supplierOrderId), eq(orders.supplierReference, supplierOrderId)))
    .limit(1);
  if (!order) {
    await ctx.db.update(webhookEvents).set({ status: 'ORDER_NOT_FOUND' }).where(eq(webhookEvents.id, record.id));
    logger.warn('s2u.webhook.unknown_order', { supplierOrderId, event: input.event });
    return { status: 'ORDER_NOT_FOUND' as const };
  }

  let [tx] = await ctx.db
    .select()
    .from(supplierTransactions)
    .where(eq(supplierTransactions.orderId, order.id))
    .limit(1);
  if (!tx) {
    [tx] = await ctx.db
      .insert(supplierTransactions)
      .values({
        orderId: order.id,
        supplier: 'SHOP2TOPUP',
        supplierReference: order.supplierReference,
        supplierOrderId,
        status: 'PENDING',
        responsePayload: input.payload as Record<string, unknown>,
      })
      .returning();
  }
  if (!tx) {
    await ctx.db.update(webhookEvents).set({ status: 'ERROR' }).where(eq(webhookEvents.id, record.id));
    return { status: 'ERROR' as const };
  }

  const supplierOrder: SupplierOrder = {
    orderId: supplierOrderId,
    status: mapStatus(stringOf(data, 'status')),
    playerId: stringOf(data, 'player_id'),
    playerName: stringOf(data, 'player_name') ?? null,
    productName: stringOf(data, 'subcategory_name'),
    chargedAmount: stringOf(data, 'charged_amount'),
    currency: stringOf(data, 'currency'),
    completedAt: stringOf(data, 'completed_at') ?? null,
    raw: input.payload,
  };

  await applySupplierOrder(ctx, order, tx, supplierOrder);
  await ctx.db
    .update(webhookEvents)
    .set({ status: 'APPLIED', orderId: order.id })
    .where(and(eq(webhookEvents.id, record.id), eq(webhookEvents.status, 'RECEIVED')));
  logger.info('s2u.webhook.applied', { event: input.event, orderId: order.id, status: supplierOrder.status });
  return { status: 'APPLIED' as const, orderId: order.id, supplierStatus: supplierOrder.status };
}
