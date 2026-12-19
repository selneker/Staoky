import { Hono } from 'hono';
import { z } from 'zod';
import { paymentInstructionsFor } from '../lib/payment-instructions';
import { parseJson } from '../lib/validate';
import { currentCustomer, rateLimit, requireCustomer } from '../middleware/app';
import { requestChallenge } from '../services/auth.service';
import { createOrder } from '../services/orders.service';
import { loadEffectiveConfig } from '../services/settings.service';
import { loadEntitlement } from '../services/subscriptions.service';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();

const emailSchema = z.email().max(254);
const requestSchema = z.object({ email: emailSchema });
const requirementsSchema = z.record(z.string().max(40), z.string().max(200)).optional();

const completeSchema = z.object({
  productId: z.uuid(),
  playerId: z.string().trim().min(1).max(64),
  requirements: requirementsSchema,
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  /** The regional edition the pack belongs to: checked again before the order is written. */
  gameId: z.uuid().optional(),
});

function meta(c: { req: { header: (name: string) => string | undefined } }, requestId: string) {
  return {
    userAgent: c.req.header('user-agent') ?? null,
    ip: c.req.header('cf-connecting-ip') ?? null,
    requestId,
  };
}

/**
 * Deprecated email-at-checkout helper, kept as an alias of `/v1/auth/request`.
 * It only sends an OTP; no account, session or order is created. New clients
 * sign in through `/v1/auth/request` + `/v1/auth/verify` and order through
 * `/v1/orders`.
 */
routes.post('/start', rateLimit({ name: 'checkout.start', limit: 10, windowSeconds: 600 }), async (c) => {
  const body = await parseJson(c.req.raw, requestSchema);
  const result = await requestChallenge(
    { db: c.get('db'), config: c.get('config') },
    { email: body.email, method: 'OTP', purpose: 'CUSTOMER' },
    meta(c, c.get('requestId')),
  );
  return c.json({ status: 'accepted', ...result }, 202);
});

/**
 * Authenticated order-creation alias for the old checkout completion step.
 *
 * The guest path is closed: no email/code is accepted, no account or session
 * is created, and the caller must already hold a customer session. Membership
 * and order checks are the same as `POST /v1/orders`, so the identity always
 * comes from the session cookie/bearer token, never from the body.
 */
routes.use('/complete', requireCustomer);
routes.post('/complete', rateLimit({ name: 'checkout.complete', limit: 20, windowSeconds: 600 }), async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const customer = currentCustomer(c);
  const body = await parseJson(c.req.raw, completeSchema);

  const entitlement = await loadEntitlement(ctx.db, customer.id);
  if (!entitlement?.active) {
    return c.json({
      status: 'membership_required' as const,
      customer,
      membership: { active: false, status: entitlement?.status ?? null },
    });
  }

  const result = await createOrder(ctx, customer.id, {
    productId: body.productId,
    playerId: body.playerId,
    requirements: body.requirements,
    idempotencyKey: body.idempotencyKey,
    gameId: body.gameId,
  });

  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });
  const payment = result.payment;

  return c.json(
    {
      status: 'order_created' as const,
      customer,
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

export default routes;
