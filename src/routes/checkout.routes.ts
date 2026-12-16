import { Hono } from 'hono';
import { z } from 'zod';
import { AppError } from '../lib/errors';
import { paymentInstructions } from '../lib/payment-instructions';
import { parseJson } from '../lib/validate';
import { rateLimit, setSessionCookie } from '../middleware/app';
import { requestChallenge, verifyOtp } from '../services/auth.service';
import { createOrder } from '../services/orders.service';
import { loadEffectiveConfig } from '../services/settings.service';
import { loadEntitlement } from '../services/subscriptions.service';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();

const emailSchema = z.email().max(254);
const requestSchema = z.object({ email: emailSchema });
const requirementsSchema = z.record(z.string().max(40), z.string().max(200)).optional();

const completeSchema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'The code is six digits'),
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
 * Checkout asks for the email only here, after the game, package and player ID
 * are chosen. It sends the same OTP as `/v1/auth/request`; no account exists yet.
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
 * Verifies the emailed code (creating the account and a session on the first
 * success), then confirms the order and returns the Orange Money instructions.
 *
 * No cookie is read here: the code in the body is the proof, so a cross-site
 * request cannot drive this endpoint even if the browser holds a session.
 */
routes.post('/complete', rateLimit({ name: 'checkout.complete', limit: 20, windowSeconds: 600 }), async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const body = await parseJson(c.req.raw, completeSchema);

  const auth = await verifyOtp(
    ctx,
    { email: body.email, code: body.code, purpose: 'CUSTOMER' },
    meta(c, c.get('requestId')),
  );
  if (auth.subjectType !== 'CUSTOMER') throw new AppError('UNAUTHENTICATED', 'This is not a customer sign-in');
  // Set the cookie before the order is attempted: the account is proven, and the
  // customer keeps the session even when the next step (membership) is missing.
  setSessionCookie(c, 'CUSTOMER', auth.session.token, auth.session.expiresAt);

  const entitlement = await loadEntitlement(ctx.db, auth.customer.id);
  if (!entitlement?.active) {
    return c.json({
      status: 'membership_required' as const,
      customer: auth.customer,
      session: { expiresAt: auth.session.expiresAt },
      membership: { active: false, status: entitlement?.status ?? null },
    });
  }

  const result = await createOrder(ctx, auth.customer.id, {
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
      customer: auth.customer,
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
        ? paymentInstructions(ctx.config, {
            number: effective.orangeMoneyNumber,
            name: effective.orangeMoneyName,
            amountMga: payment.expectedAmountMga,
            reference: payment.reference,
            expiresAt: payment.expiresAt,
          })
        : null,
      reused: result.reused,
    },
    result.reused ? 200 : 201,
  );
});

export default routes;