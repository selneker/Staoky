import { Hono } from 'hono';
import { z } from 'zod';
import { paymentInstructionsFor } from '../lib/payment-instructions';
import { parseJson, parseQuery } from '../lib/validate';
import { currentCustomer, optionalCustomer, rateLimit } from '../middleware/app';
import { verifyPlayer } from '../services/player-verification.service';
import { cancelOrder, createOrder, getCustomerOrder, listCustomerOrders } from '../services/orders.service';
import { loadEffectiveConfig } from '../services/settings.service';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();

const requirementsSchema = z.record(z.string().max(40), z.string().max(200)).optional();

const verifySchema = z.object({
  productId: z.uuid(),
  playerId: z.string().trim().min(1).max(64),
  requirements: requirementsSchema,
});

const createSchema = verifySchema.extend({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  /** The regional edition the pack belongs to: the API checks it, the UI cannot be trusted. */
  gameId: z.uuid().optional(),
});

const listSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

// Public on purpose: the journey verifies the player ID before asking for the
// email. A session, when present, is only used to record the check.
routes.post('/player/verify', rateLimit({ name: 'player.verify', limit: 30, windowSeconds: 300 }), async (c) => {
  const customer = await optionalCustomer(c);
  const body = await parseJson(c.req.raw, verifySchema);
  const player = await verifyPlayer(
    { db: c.get('db'), config: c.get('config') },
    customer?.id ?? null,
    body,
  );
  return c.json({ player });
});

routes.post('/orders', rateLimit({ name: 'orders.create', limit: 20, windowSeconds: 300 }), async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const customer = currentCustomer(c);
  const body = await parseJson(c.req.raw, createSchema);
  const result = await createOrder(ctx, customer.id, body);

  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });
  const payment = result.payment;

  return c.json(
    {
      order: {
        id: result.order.id,
        orderNumber: result.order.orderNumber,
        status: result.order.status,
        playerId: result.order.playerId,
        playerName: result.order.playerName,
        totalMga: result.order.totalMga,
        expiresAt: result.order.expiresAt,
        createdAt: result.order.createdAt,
      },
      payment: payment
        ? {
            id: payment.id,
            reference: payment.reference,
            status: payment.status,
            amountMga: payment.expectedAmountMga,
            expiresAt: payment.expiresAt,
          }
        : null,
      instructions: payment
        ? paymentInstructionsFor(ctx.config, payment, {
            number: effective.orangeMoneyNumber,
            name: effective.orangeMoneyName,
          })
        : null,
      reused: result.reused,
    },
    result.reused ? 200 : 201,
  );
});

routes.get('/orders', async (c) => {
  const query = parseQuery(new URL(c.req.url), listSchema);
  const page = await listCustomerOrders({ db: c.get('db'), config: c.get('config') }, currentCustomer(c).id, query);
  return c.json(page);
});

routes.get('/orders/:id', async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const order = await getCustomerOrder(ctx, currentCustomer(c).id, c.req.param('id'));
  const effective = order.payment
    ? await loadEffectiveConfig(ctx.db, {
        fxUsdMga: ctx.config.fxUsdMga,
        topupMarginMga: ctx.config.topupMarginMga,
        orangeMoneyNumber: ctx.config.orangeMoney.number,
        orangeMoneyName: ctx.config.orangeMoney.name,
      })
    : null;
  return c.json({
    order: order.order,
    payment: order.payment
      ? {
          id: order.payment.id,
          reference: order.payment.reference,
          status: order.payment.status,
          amountMga: order.payment.expectedAmountMga,
          expiresAt: order.payment.expiresAt,
          confirmedAt: order.payment.confirmedAt,
          instructions:
            effective !== null
              ? paymentInstructionsFor(ctx.config, order.payment, {
                  number: effective.orangeMoneyNumber,
                  name: effective.orangeMoneyName,
                })
              : null,
        }
      : null,
    timeline: order.events.map((event) => ({
      type: event.type,
      status: event.status,
      message: event.message,
      at: event.createdAt,
    })),
  });
});

routes.post('/orders/:id/cancel', rateLimit({ name: 'orders.cancel', limit: 20, windowSeconds: 300 }), async (c) => {
  const result = await cancelOrder(
    { db: c.get('db'), config: c.get('config') },
    currentCustomer(c).id,
    c.req.param('id'),
  );
  return c.json(result);
});

export default routes;
