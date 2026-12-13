import { Hono } from 'hono';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  adminUsers,
  customers,
  gameProducts,
  games,
  membershipPlans,
  orderEvents,
  orders,
  payments,
  refunds,
  subscriptionGameSelections,
  subscriptions,
  supplierTransactions,
  auditLogs,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { decryptSecret, encryptSecret, verifyPassword } from '../lib/crypto';
import { generateTotpSecret, otpauthUrl, verifyTotp } from '../lib/totp';
import { pageArgs, paginated } from '../lib/pagination';
import { parseJson, parseQuery } from '../lib/validate';
import { currentAdmin, rateLimit, requireAdmin } from '../middleware/app';
import { audit } from '../services/audit.service';
import { createSupplierClient, isSupplierError } from '../integrations/s2u';
import { syncCatalog } from '../services/catalog.service';
import { reconcileSupplierOrder, submitOrderDelivery } from '../services/delivery.service';
import { confirmAndApply, rejectPayment, recordRefund } from '../services/payments.service';
import { getDashboard, profitSeries, revenueSeries } from '../services/reporting.service';
import { loadEffectiveConfig, listSettings, saveSetting } from '../services/settings.service';
import { matchEventManually, listPaymentEvents } from '../services/sms-ingest.service';
import { loadEntitlement } from '../services/subscriptions.service';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();
routes.use('*', requireAdmin);
routes.use('*', rateLimit({ name: 'admin', limit: 600, windowSeconds: 60 }));

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().trim().max(120).optional(),
});

const daysSchema = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

function uuid(value: string, name = 'id'): string {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', `${name} must be a UUID`);
  return parsed.data;
}

function adminMeta(c: { req: { header: (name: string) => string | undefined } }, requestId: string) {
  return {
    actorType: 'ADMIN' as const,
    actorId: undefined,
    ip: c.req.header('cf-connecting-ip') ?? null,
    requestId,
  };
}

routes.get('/me', (c) => c.json({ admin: currentAdmin(c) }));

/* ───────────────────────── two-factor ───────────────────────── */

routes.post('/totp/setup', async (c) => {
  const admin = currentAdmin(c);
  const config = c.get('config');
  if (!config.authEncryptionKey) throw new AppError('INTERNAL_ERROR', 'AUTH_ENCRYPTION_KEY is not configured');
  const secret = generateTotpSecret();
  await c
    .get('db')
    .update(adminUsers)
    .set({ totpSecret: await encryptSecret(secret, config.authEncryptionKey), totpConfirmedAt: null, updatedAt: new Date() })
    .where(eq(adminUsers.id, admin.id));
  return c.json({
    secret,
    otpauthUrl: otpauthUrl({ secret, account: admin.email, issuer: 'GasyTopup' }),
    next: 'POST /v1/admin/totp/enable with a code from the authenticator app',
  });
});

routes.post('/totp/enable', async (c) => {
  const admin = currentAdmin(c);
  const config = c.get('config');
  if (!config.authEncryptionKey) throw new AppError('INTERNAL_ERROR', 'AUTH_ENCRYPTION_KEY is not configured');
  const body = await parseJson(c.req.raw, z.object({ code: z.string().trim().length(6) }));
  const [row] = await c.get('db').select().from(adminUsers).where(eq(adminUsers.id, admin.id)).limit(1);
  if (!row?.totpSecret) throw new AppError('CONFLICT', 'Start the setup first');
  const secret = await decryptSecret(row.totpSecret, config.authEncryptionKey);
  if (!(await verifyTotp(secret, body.code))) throw new AppError('UNAUTHENTICATED', 'Invalid code');
  await c
    .get('db')
    .update(adminUsers)
    .set({ totpConfirmedAt: new Date(), updatedAt: new Date() })
    .where(eq(adminUsers.id, admin.id));
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'admin.totp_enabled',
    targetType: 'admin',
    targetId: admin.id,
  });
  return c.json({ status: 'enabled' });
});

routes.post('/totp/disable', async (c) => {
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, z.object({ password: z.string().min(1).max(200) }));
  const [row] = await c.get('db').select().from(adminUsers).where(eq(adminUsers.id, admin.id)).limit(1);
  if (!row) throw AppError.notFound('Admin', admin.id);
  if (!(await verifyPassword(body.password, row.passwordHash))) {
    throw new AppError('UNAUTHENTICATED', 'Invalid password');
  }
  await c
    .get('db')
    .update(adminUsers)
    .set({ totpSecret: null, totpConfirmedAt: null, updatedAt: new Date() })
    .where(eq(adminUsers.id, admin.id));
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'admin.totp_disabled',
    targetType: 'admin',
    targetId: admin.id,
  });
  return c.json({ status: 'disabled' });
});


routes.get('/overview', async (c) => {
  const dashboard = await getDashboard({ db: c.get('db'), config: c.get('config') });
  let supplier: { email?: string; wallet?: string } | null = null;
  let supplierError: string | null = null;
  try {
    supplier = await createSupplierClient(c.get('config')).getAccount();
  } catch (error) {
    supplierError = isSupplierError(error) ? error.code : 'UNAVAILABLE';
  }
  return c.json({ ...dashboard, supplier: { account: supplier, error: supplierError } });
});

routes.get('/reports/revenue', async (c) => {
  const query = parseQuery(new URL(c.req.url), daysSchema);
  const series = await revenueSeries({ db: c.get('db'), config: c.get('config') }, query.days);
  return c.json({ days: query.days, series });
});

routes.get('/reports/profit', async (c) => {
  const query = parseQuery(new URL(c.req.url), daysSchema);
  const series = await profitSeries({ db: c.get('db'), config: c.get('config') }, query.days);
  return c.json({ days: query.days, series });
});

/* ───────────────────────── customers ───────────────────────── */

const customerQuerySchema = pageSchema.extend({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']).optional(),
});

routes.get('/customers', async (c) => {
  const query = parseQuery(new URL(c.req.url), customerQuerySchema);
  const { limit, offset, page, pageSize } = pageArgs(query);
  const filters = [
    query.status ? eq(customers.status, query.status) : undefined,
    query.search
      ? or(
          ilike(customers.email, `%${query.search}%`),
          ilike(customers.fullName, `%${query.search}%`),
          ilike(customers.phone, `%${query.search}%`),
        )
      : undefined,
  ].filter((value): value is NonNullable<typeof value> => value !== undefined);
  const where = filters.length === 0 ? undefined : filters.length === 1 ? filters[0] : and(...filters);

  const [rows, total] = await Promise.all([
    c
      .get('db')
      .select({
        id: customers.id,
        email: customers.email,
        phone: customers.phone,
        fullName: customers.fullName,
        status: customers.status,
        trialUsedAt: customers.trialUsedAt,
        createdAt: customers.createdAt,
        lastLoginAt: customers.lastLoginAt,
      })
      .from(customers)
      .where(where)
      .orderBy(desc(customers.createdAt))
      .limit(limit)
      .offset(offset),
    c.get('db').select({ count: sql<number>`count(*)::int` }).from(customers).where(where),
  ]);
  return c.json(paginated(rows, total[0]?.count ?? 0, page, pageSize));
});

routes.get('/customers/:id', async (c) => {
  const id = uuid(c.req.param('id'));
  const db = c.get('db');
  const [customer] = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
  if (!customer) throw AppError.notFound('Customer', id);

  const [customerOrders, customerPayments, entitlement] = await Promise.all([
    db.select().from(orders).where(eq(orders.customerId, id)).orderBy(desc(orders.createdAt)).limit(10),
    db.select().from(payments).where(eq(payments.customerId, id)).orderBy(desc(payments.createdAt)).limit(10),
    loadEntitlement(db, id),
  ]);
  const selections = entitlement?.gameIds ?? [];

  return c.json({
    customer: {
      id: customer.id,
      email: customer.email,
      phone: customer.phone,
      fullName: customer.fullName,
      status: customer.status,
      emailVerifiedAt: customer.emailVerifiedAt,
      trialUsedAt: customer.trialUsedAt,
      lastLoginAt: customer.lastLoginAt,
      createdAt: customer.createdAt,
    },
    membership: entitlement,
    selectedGameIds: selections,
    orders: customerOrders,
    payments: customerPayments,
  });
});

const customerUpdateSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']) });

routes.patch('/customers/:id', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, customerUpdateSchema);
  const [updated] = await c
    .get('db')
    .update(customers)
    .set({ status: body.status, updatedAt: new Date() })
    .where(eq(customers.id, id))
    .returning({ id: customers.id, status: customers.status });
  if (!updated) throw AppError.notFound('Customer', id);

  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'customer.status_changed',
    targetType: 'customer',
    targetId: id,
    metadata: { status: body.status },
  });
  return c.json({ customer: updated });
});

/* ───────────────────────── orders ───────────────────────── */

const orderQuerySchema = pageSchema.extend({
  status: z
    .enum([
      'AWAITING_PAYMENT',
      'PAYMENT_REVIEW',
      'PAID',
      'SUBMITTING',
      'SUBMITTED',
      'DELIVERED',
      'DELIVERY_FAILED',
      'REVIEW_REQUIRED',
      'REFUNDED',
      'CANCELED',
      'EXPIRED',
    ])
    .optional(),
});

routes.get('/orders', async (c) => {
  const query = parseQuery(new URL(c.req.url), orderQuerySchema);
  const { limit, offset, page, pageSize } = pageArgs(query);
  const filters = [
    query.status ? eq(orders.status, query.status) : undefined,
    query.search
      ? or(
          ilike(orders.orderNumber, `%${query.search}%`),
          ilike(orders.playerId, `%${query.search}%`),
          ilike(orders.playerName, `%${query.search}%`),
        )
      : undefined,
  ].filter((value): value is NonNullable<typeof value> => value !== undefined);
  const where = filters.length === 0 ? undefined : filters.length === 1 ? filters[0] : and(...filters);

  const [rows, total] = await Promise.all([
    c
      .get('db')
      .select({
        id: orders.id,
        orderNumber: orders.orderNumber,
        status: orders.status,
        playerId: orders.playerId,
        playerName: orders.playerName,
        totalMga: orders.totalMga,
        marginMga: orders.marginMga,
        supplierStatus: orders.supplierStatus,
        failureCode: orders.failureCode,
        createdAt: orders.createdAt,
        paidAt: orders.paidAt,
        deliveredAt: orders.deliveredAt,
        customerEmail: customers.email,
        gameName: games.name,
        productName: gameProducts.name,
      })
      .from(orders)
      .innerJoin(customers, eq(orders.customerId, customers.id))
      .innerJoin(games, eq(orders.gameId, games.id))
      .innerJoin(gameProducts, eq(orders.productId, gameProducts.id))
      .where(where)
      .orderBy(desc(orders.createdAt))
      .limit(limit)
      .offset(offset),
    c.get('db').select({ count: sql<number>`count(*)::int` }).from(orders).where(where),
  ]);
  return c.json(paginated(rows, total[0]?.count ?? 0, page, pageSize));
});

routes.get('/orders/:id', async (c) => {
  const id = uuid(c.req.param('id'));
  const db = c.get('db');
  const [row] = await db
    .select({ order: orders, customer: customers, game: games, product: gameProducts })
    .from(orders)
    .innerJoin(customers, eq(orders.customerId, customers.id))
    .innerJoin(games, eq(orders.gameId, games.id))
    .innerJoin(gameProducts, eq(orders.productId, gameProducts.id))
    .where(eq(orders.id, id))
    .limit(1);
  if (!row) throw AppError.notFound('Order', id);

  const [payment, tx, events, refundRows] = await Promise.all([
    db.select().from(payments).where(eq(payments.orderId, id)).limit(1),
    db.select().from(supplierTransactions).where(eq(supplierTransactions.orderId, id)).limit(1),
    db.select().from(orderEvents).where(eq(orderEvents.orderId, id)).orderBy(desc(orderEvents.createdAt)).limit(50),
    db.select().from(refunds).where(eq(refunds.orderId, id)).limit(1),
  ]);

  return c.json({
    order: row.order,
    customer: {
      id: row.customer.id,
      email: row.customer.email,
      phone: row.customer.phone,
      fullName: row.customer.fullName,
      status: row.customer.status,
    },
    game: { id: row.game.id, code: row.game.code, name: row.game.name },
    product: { id: row.product.id, name: row.product.name, supplierProductId: row.product.supplierProductId },
    payment: payment[0] ?? null,
    supplierTransaction: tx[0] ?? null,
    refund: refundRows[0] ?? null,
    timeline: events,
  });
});

routes.post('/orders/:id/reconcile', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const result = await reconcileSupplierOrder({ db: c.get('db'), config: c.get('config') }, id, true);
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'order.reconciled',
    targetType: 'order',
    targetId: id,
    metadata: { ...result },
  });
  return c.json(result);
});

routes.post('/orders/:id/retry', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const db = c.get('db');
  const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  if (!order) throw AppError.notFound('Order', id);
  if (!['DELIVERY_FAILED', 'PAID'].includes(order.status)) {
    throw new AppError('CONFLICT', 'Only a paid order with no supplier order can be retried');
  }
  const result = await submitOrderDelivery({ db, config: c.get('config') }, id);
  await audit(db, {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'order.delivery_retried',
    targetType: 'order',
    targetId: id,
    metadata: { ...result },
  });
  return c.json(result);
});

const latePaymentSchema = z.object({ reason: z.string().trim().min(3).max(300) });

/**
 * Pays an order whose payment arrived after the window closed. The payment is
 * already CONFIRMED (the money was received); this only decides to fulfil
 * instead of refunding. It never creates a payment and keeps the price snapshot
 * taken when the customer ordered, so the supplier price guard still applies.
 */
routes.post('/orders/:id/approve-late-payment', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, latePaymentSchema);
  const db = c.get('db');
  const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  if (!order) throw AppError.notFound('Order', id);
  if (order.status !== 'REVIEW_REQUIRED' || order.failureCode !== 'PAYMENT_AFTER_EXPIRY') {
    throw new AppError('CONFLICT', 'Only an order flagged PAYMENT_AFTER_EXPIRY can be approved');
  }
  const [paid] = await db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.orderId, id), eq(payments.status, 'CONFIRMED')))
    .limit(1);
  if (!paid) throw new AppError('CONFLICT', 'The order has no confirmed payment yet');

  const now = new Date();
  const [updated] = await db
    .update(orders)
    .set({ status: 'PAID', paidAt: order.paidAt ?? now, failureCode: null, failureMessage: null, updatedAt: now })
    .where(
      and(eq(orders.id, id), eq(orders.status, 'REVIEW_REQUIRED'), eq(orders.failureCode, 'PAYMENT_AFTER_EXPIRY')),
    )
    .returning({ id: orders.id });
  if (!updated) throw new AppError('CONFLICT', 'The order changed while it was being approved');

  await db.insert(orderEvents).values({
    orderId: id,
    type: 'PAYMENT_CONFIRMED',
    status: 'PAID',
    message: `Late payment approved for fulfilment: ${body.reason}`,
    metadata: { adminId: admin.id },
  });

  const result = await submitOrderDelivery({ db, config: c.get('config') }, id);
  await audit(db, {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'order.late_payment_approved',
    targetType: 'order',
    targetId: id,
    metadata: { reason: body.reason, ...result },
  });
  return c.json(result);
});

const refundSchema = z.object({ reason: z.string().trim().min(3).max(300), amountMga: z.number().int().positive().optional() });

routes.post('/orders/:id/refund', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, refundSchema);
  const db = c.get('db');
  const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
  if (!order) throw AppError.notFound('Order', id);
  if (!order.paidAt) throw new AppError('CONFLICT', 'This order was never paid');

  await recordRefund({ db, config: c.get('config') }, {
    orderId: id,
    amountMga: body.amountMga ?? order.totalMga,
    reason: body.reason,
    createdBy: admin.id,
  });
  await db.batch([
    db.update(orders).set({ status: 'REFUNDED', updatedAt: new Date() }).where(eq(orders.id, id)),
    db.insert(orderEvents).values({
      orderId: id,
      type: 'REFUND_RECORDED',
      status: 'REFUNDED',
      message: body.reason,
      metadata: { amountMga: body.amountMga ?? order.totalMga, adminId: admin.id },
    }),
  ]);
  await audit(db, {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'order.refund_recorded',
    targetType: 'order',
    targetId: id,
    metadata: { amountMga: body.amountMga ?? order.totalMga, reason: body.reason },
  });
  return c.json({ orderId: id, status: 'REFUNDED', amountMga: body.amountMga ?? order.totalMga });
});

/* ───────────────────────── payments ───────────────────────── */

const paymentQuerySchema = pageSchema.extend({
  status: z.enum(['PENDING', 'CONFIRMED', 'REJECTED', 'EXPIRED', 'REFUNDED']).optional(),
  kind: z.enum(['TOPUP', 'SUBSCRIPTION']).optional(),
});

routes.get('/payments', async (c) => {
  const query = parseQuery(new URL(c.req.url), paymentQuerySchema);
  const { limit, offset, page, pageSize } = pageArgs(query);
  const filters = [
    query.status ? eq(payments.status, query.status) : undefined,
    query.kind ? eq(payments.kind, query.kind) : undefined,
    query.search ? or(ilike(payments.reference, `%${query.search}%`), ilike(payments.providerTxRef, `%${query.search}%`)) : undefined,
  ].filter((value): value is NonNullable<typeof value> => value !== undefined);
  const where = filters.length === 0 ? undefined : filters.length === 1 ? filters[0] : and(...filters);

  const [rows, total] = await Promise.all([
    c
      .get('db')
      .select({
        id: payments.id,
        reference: payments.reference,
        kind: payments.kind,
        status: payments.status,
        amountMga: payments.amountMga,
        expectedAmountMga: payments.expectedAmountMga,
        providerTxRef: payments.providerTxRef,
        payerNumber: payments.payerNumber,
        orderId: payments.orderId,
        subscriptionId: payments.subscriptionId,
        createdAt: payments.createdAt,
        confirmedAt: payments.confirmedAt,
        expiresAt: payments.expiresAt,
        customerEmail: customers.email,
      })
      .from(payments)
      .innerJoin(customers, eq(payments.customerId, customers.id))
      .where(where)
      .orderBy(desc(payments.createdAt))
      .limit(limit)
      .offset(offset),
    c.get('db').select({ count: sql<number>`count(*)::int` }).from(payments).where(where),
  ]);
  return c.json(paginated(rows, total[0]?.count ?? 0, page, pageSize));
});

const confirmSchema = z.object({
  amountMga: z.number().int().positive().optional(),
  payerNumber: z.string().trim().max(20).optional(),
  providerTxRef: z.string().trim().max(80).optional(),
  reason: z.string().trim().min(3).max(200),
});

routes.post('/payments/:id/confirm', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, confirmSchema);
  const db = c.get('db');
  const [payment] = await db.select().from(payments).where(eq(payments.id, id)).limit(1);
  if (!payment) throw AppError.notFound('Payment', id);
  // An expired payment can still be confirmed when the money is proven to have
  // arrived (bank statement). The effect then decides: order in review, plan
  // activated, never a silent delivery of an expired order.
  const late = payment.status === 'EXPIRED';
  if (payment.status !== 'PENDING' && !late) {
    throw new AppError('CONFLICT', 'This payment is not pending');
  }

  const confirmed = await confirmAndApply(
    { db, config: c.get('config') },
    {
      paymentId: id,
      amountMga: body.amountMga ?? payment.expectedAmountMga,
      payerNumber: body.payerNumber ?? null,
      providerTxRef: body.providerTxRef ?? null,
      matchReason: `MANUAL_ADMIN${late ? ':LATE' : ''}: ${body.reason}`,
    },
    { allowExpired: late },
  );
  if (!confirmed.payment) throw new AppError('CONFLICT', 'This payment could not be confirmed');

  let delivery: string | undefined;
  if (payment.orderId && confirmed.effect && !confirmed.effect.reviewRequired) {
    delivery = (await submitOrderDelivery({ db, config: c.get('config') }, payment.orderId)).outcome;
  }
  await audit(db, {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'payment.confirmed_manually',
    targetType: 'payment',
    targetId: id,
    metadata: { reason: body.reason, delivery },
  });
  return c.json({ payment: confirmed.payment, effect: confirmed.effect, delivery });
});

routes.post('/payments/:id/reject', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, z.object({ reason: z.string().trim().min(3).max(200) }));
  const ok = await rejectPayment({ db: c.get('db'), config: c.get('config') }, id, body.reason);
  if (!ok) throw new AppError('CONFLICT', 'This payment is not pending');
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'payment.rejected',
    targetType: 'payment',
    targetId: id,
    metadata: { reason: body.reason },
  });
  return c.json({ paymentId: id, status: 'REJECTED' });
});

routes.get('/payment-events', async (c) => {
  const query = parseQuery(
    new URL(c.req.url),
    z.object({
      status: z
        .enum(['MATCHED', 'UNMATCHED', 'AMBIGUOUS', 'AMOUNT_MISMATCH', 'IGNORED'])
        .optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
    }),
  );
  const events = await listPaymentEvents({ db: c.get('db'), config: c.get('config') }, query.status, query.limit);
  return c.json({ events });
});

routes.post('/payment-events/:id/match', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, z.object({ paymentId: z.uuid() }));
  const result = await matchEventManually(
    { db: c.get('db'), config: c.get('config') },
    id,
    body.paymentId,
    admin.id,
    c.get('requestId'),
  );
  return c.json(result);
});

/* ───────────────────────── supplier ───────────────────────── */

routes.get('/supplier/account', async (c) => {
  try {
    const account = await createSupplierClient(c.get('config')).getAccount();
    return c.json({ account });
  } catch (error) {
    if (isSupplierError(error)) {
      return c.json({ account: null, error: { code: error.code, message: error.message } }, 502);
    }
    throw error;
  }
});

routes.post('/catalog/sync', async (c) => {
  const admin = currentAdmin(c);
  const result = await syncCatalog({ db: c.get('db'), config: c.get('config') }, createSupplierClient(c.get('config')));
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'catalog.synced',
    metadata: { games: result.games, products: result.products },
  });
  return c.json(result);
});

const supplierTxQuery = pageSchema.extend({
  status: z
    .enum(['CREATING', 'PENDING', 'COMPLETED', 'REFUNDED', 'PARTIAL', 'FAILED', 'UNCERTAIN', 'REVIEW_REQUIRED'])
    .optional(),
});

routes.get('/supplier-transactions', async (c) => {
  const query = parseQuery(new URL(c.req.url), supplierTxQuery);
  const { limit, offset, page, pageSize } = pageArgs(query);
  const where = query.status ? eq(supplierTransactions.status, query.status) : undefined;
  const [rows, total] = await Promise.all([
    c
      .get('db')
      .select()
      .from(supplierTransactions)
      .where(where)
      .orderBy(desc(supplierTransactions.createdAt))
      .limit(limit)
      .offset(offset),
    c.get('db').select({ count: sql<number>`count(*)::int` }).from(supplierTransactions).where(where),
  ]);
  return c.json(paginated(rows, total[0]?.count ?? 0, page, pageSize));
});

/* ───────────────────────── catalog ───────────────────────── */

routes.get('/games', async (c) => {
  const rows = await c.get('db').select().from(games).orderBy(games.sortOrder, games.name);
  return c.json({ games: rows });
});

const gameSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_]+$/),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional(),
  imageUrl: z.url().max(500).optional(),
  regionNote: z.string().trim().max(300).optional(),
  supplierCategoryId: z.number().int().positive().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

routes.post('/games', async (c) => {
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, gameSchema);
  const [game] = await c
    .get('db')
    .insert(games)
    .values({
      code: body.code,
      name: body.name,
      description: body.description ?? null,
      imageUrl: body.imageUrl ?? null,
      regionNote: body.regionNote ?? null,
      supplierCategoryId: body.supplierCategoryId ?? null,
      isActive: body.isActive ?? true,
      sortOrder: body.sortOrder ?? 0,
    })
    .returning();
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'game.created',
    targetType: 'game',
    targetId: game!.id,
  });
  return c.json({ game }, 201);
});

routes.patch('/games/:id', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, gameSchema.partial());
  const [game] = await c
    .get('db')
    .update(games)
    .set({
      ...(body.code === undefined ? {} : { code: body.code }),
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.description === undefined ? {} : { description: body.description }),
      ...(body.imageUrl === undefined ? {} : { imageUrl: body.imageUrl }),
      ...(body.regionNote === undefined ? {} : { regionNote: body.regionNote }),
      ...(body.supplierCategoryId === undefined ? {} : { supplierCategoryId: body.supplierCategoryId }),
      ...(body.isActive === undefined ? {} : { isActive: body.isActive }),
      ...(body.sortOrder === undefined ? {} : { sortOrder: body.sortOrder }),
      updatedAt: new Date(),
    })
    .where(eq(games.id, id))
    .returning();
  if (!game) throw AppError.notFound('Game', id);
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'game.updated',
    targetType: 'game',
    targetId: id,
    metadata: { fields: Object.keys(body) },
  });
  return c.json({ game });
});

routes.get('/products', async (c) => {
  const query = parseQuery(new URL(c.req.url), z.object({ gameId: z.uuid().optional() }));
  const rows = await c
    .get('db')
    .select()
    .from(gameProducts)
    .where(query.gameId ? eq(gameProducts.gameId, query.gameId) : undefined)
    .orderBy(gameProducts.gameId, gameProducts.sortOrder, gameProducts.priceMga);
  return c.json({ products: rows });
});

const productSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  priceMga: z.number().int().min(0).max(100_000_000).optional(),
  costUsd: z.string().regex(/^\d+(\.\d+)?$/).optional(),
  marginMga: z.number().int().min(0).max(1_000_000).optional(),
  isActive: z.boolean().optional(),
  inStock: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

routes.patch('/products/:id', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(c.req.raw, productSchema);
  if (Object.keys(body).length === 0) throw new AppError('VALIDATION_ERROR', 'Nothing to update');
  const [product] = await c
    .get('db')
    .update(gameProducts)
    .set({
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.priceMga === undefined ? {} : { priceMga: body.priceMga }),
      ...(body.costUsd === undefined ? {} : { costUsd: body.costUsd }),
      ...(body.marginMga === undefined ? {} : { marginMga: body.marginMga }),
      ...(body.isActive === undefined ? {} : { isActive: body.isActive }),
      ...(body.inStock === undefined ? {} : { inStock: body.inStock }),
      ...(body.sortOrder === undefined ? {} : { sortOrder: body.sortOrder }),
      updatedAt: new Date(),
    })
    .where(eq(gameProducts.id, id))
    .returning();
  if (!product) throw AppError.notFound('Product', id);
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'product.updated',
    targetType: 'product',
    targetId: id,
    metadata: { fields: Object.keys(body) },
  });
  return c.json({ product });
});

routes.get('/plans', async (c) => {
  const plans = await c.get('db').select().from(membershipPlans).orderBy(membershipPlans.priceMga);
  return c.json({ plans });
});

routes.patch('/plans/:id', async (c) => {
  const id = uuid(c.req.param('id'));
  const admin = currentAdmin(c);
  const body = await parseJson(
    c.req.raw,
    z.object({
      name: z.string().trim().min(2).max(80).optional(),
      priceMga: z.number().int().positive().max(10_000_000).optional(),
      priceUsd: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
      gameLimit: z.number().int().positive().max(100).nullable().optional(),
      trialDays: z.number().int().min(0).max(90).optional(),
      isActive: z.boolean().optional(),
    }),
  );
  const [plan] = await c
    .get('db')
    .update(membershipPlans)
    .set({
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.priceMga === undefined ? {} : { priceMga: body.priceMga }),
      ...(body.priceUsd === undefined ? {} : { priceUsd: body.priceUsd }),
      ...(body.gameLimit === undefined ? {} : { gameLimit: body.gameLimit }),
      ...(body.trialDays === undefined ? {} : { trialDays: body.trialDays }),
      ...(body.isActive === undefined ? {} : { isActive: body.isActive }),
      updatedAt: new Date(),
    })
    .where(eq(membershipPlans.id, id))
    .returning();
  if (!plan) throw AppError.notFound('Membership plan', id);
  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'plan.updated',
    targetType: 'membership_plan',
    targetId: id,
    metadata: { fields: Object.keys(body) },
  });
  return c.json({ plan });
});

/* ───────────────────────── settings & audit ───────────────────────── */

routes.get('/settings', async (c) => {
  const config = c.get('config');
  const effective = await loadEffectiveConfig(c.get('db'), {
    fxUsdMga: config.fxUsdMga,
    topupMarginMga: config.topupMarginMga,
    orangeMoneyNumber: config.orangeMoney.number,
    orangeMoneyName: config.orangeMoney.name,
  });
  const stored = await listSettings(c.get('db'));
  return c.json({ effective, stored });
});

routes.put('/settings', async (c) => {
  const admin = currentAdmin(c);
  const body = await parseJson(
    c.req.raw,
    z.object({
      fxUsdMga: z.number().positive().max(1_000_000).optional(),
      topupMarginMga: z.number().int().min(0).max(1_000_000).optional(),
      orangeMoneyNumber: z.string().trim().max(20).optional(),
      orangeMoneyName: z.string().trim().max(80).optional(),
    }),
  );
  if (Object.keys(body).length === 0) throw new AppError('VALIDATION_ERROR', 'Nothing to update');
  if (body.fxUsdMga !== undefined) await saveSetting(c.get('db'), 'fx_usd_mga', body.fxUsdMga);
  if (body.topupMarginMga !== undefined) await saveSetting(c.get('db'), 'topup_margin_mga', body.topupMarginMga);
  if (body.orangeMoneyNumber !== undefined) await saveSetting(c.get('db'), 'orange_money_number', body.orangeMoneyNumber);
  if (body.orangeMoneyName !== undefined) await saveSetting(c.get('db'), 'orange_money_name', body.orangeMoneyName);

  await audit(c.get('db'), {
    ...adminMeta(c, c.get('requestId')),
    actorId: admin.id,
    action: 'settings.updated',
    metadata: body,
  });
  return c.json({ status: 'ok' });
});

routes.get('/audit-logs', async (c) => {
  const query = parseQuery(new URL(c.req.url), pageSchema);
  const { limit, offset, page, pageSize } = pageArgs(query);
  const where = query.search ? ilike(auditLogs.action, `%${query.search}%`) : undefined;
  const [rows, total] = await Promise.all([
    c
      .get('db')
      .select()
      .from(auditLogs)
      .where(where)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset),
    c.get('db').select({ count: sql<number>`count(*)::int` }).from(auditLogs).where(where),
  ]);
  return c.json(paginated(rows, total[0]?.count ?? 0, page, pageSize));
});

routes.get('/subscriptions', async (c) => {
  const query = parseQuery(new URL(c.req.url), pageSchema);
  const { limit, offset, page, pageSize } = pageArgs(query);
  const [rows, total] = await Promise.all([
    c
      .get('db')
      .select({
        subscription: subscriptions,
        customerEmail: customers.email,
        planCode: membershipPlans.code,
        planName: membershipPlans.name,
      })
      .from(subscriptions)
      .innerJoin(customers, eq(subscriptions.customerId, customers.id))
      .innerJoin(membershipPlans, eq(subscriptions.planId, membershipPlans.id))
      .orderBy(desc(subscriptions.createdAt))
      .limit(limit)
      .offset(offset),
    c.get('db').select({ count: sql<number>`count(*)::int` }).from(subscriptions),
  ]);
  return c.json(paginated(rows, total[0]?.count ?? 0, page, pageSize));
});

routes.get('/subscriptions/:id/selections', async (c) => {
  const id = uuid(c.req.param('id'));
  const rows = await c
    .get('db')
    .select({ gameId: subscriptionGameSelections.gameId, name: games.name })
    .from(subscriptionGameSelections)
    .innerJoin(games, eq(subscriptionGameSelections.gameId, games.id))
    .where(eq(subscriptionGameSelections.subscriptionId, id));
  return c.json({ selections: rows });
});

export default routes;
