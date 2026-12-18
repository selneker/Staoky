import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { customers } from '../db/schema';
import { AppError } from '../lib/errors';
import { isMalagasyMobile, normalizeMsisdn } from '../lib/phone';
import { paymentInstructionsFor } from '../lib/payment-instructions';
import { parseJson } from '../lib/validate';
import { currentCustomer, rateLimit } from '../middleware/app';
import { audit } from '../services/audit.service';
import { listPlayerChecks } from '../services/player-verification.service';
import { loadEffectiveConfig } from '../services/settings.service';
import {
  cancelMembership,
  checkout,
  getMembership,
  getPendingSubscriptionPayment,
  setGameSelection,
  startTrial,
} from '../services/subscriptions.service';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();

const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().min(9).max(20).optional(),
});
const checkoutSchema = z.object({ planCode: z.enum(['FREE', 'CLASSIC', 'PREMIUM']).or(z.string().trim().min(2).max(40)) });
const trialSchema = z.object({ planCode: z.string().trim().min(2).max(40).optional() });
const selectionSchema = z.object({ games: z.array(z.string().trim().min(1).max(40)).max(20) });

routes.get('/me', async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const customer = currentCustomer(c);
  const membership = await getMembership(ctx, customer.id);
  return c.json({ customer, membership });
});

routes.patch('/me', rateLimit({ name: 'me.update', limit: 10, windowSeconds: 300 }), async (c) => {
  const customer = currentCustomer(c);
  const body = await parseJson(c.req.raw, updateSchema);
  const patch: Partial<typeof customers.$inferInsert> = { updatedAt: new Date() };

  if (body.fullName) patch.fullName = body.fullName;
  if (body.phone) {
    const phone = normalizeMsisdn(body.phone);
    if (!phone || !isMalagasyMobile(phone)) {
      throw new AppError('VALIDATION_ERROR', 'A valid Malagasy mobile number is required');
    }
    patch.phone = phone;
  }
  if (Object.keys(patch).length === 1) throw new AppError('VALIDATION_ERROR', 'Nothing to update');

  const [updated] = await c
    .get('db')
    .update(customers)
    .set(patch)
    .where(eq(customers.id, customer.id))
    .returning({
      id: customers.id,
      email: customers.email,
      phone: customers.phone,
      fullName: customers.fullName,
      status: customers.status,
    });
  if (!updated) throw AppError.notFound('Customer', customer.id);

  await audit(c.get('db'), {
    actorType: 'CUSTOMER',
    actorId: customer.id,
    action: 'customer.updated',
    targetType: 'customer',
    targetId: customer.id,
    metadata: { fields: Object.keys(body) },
    requestId: c.get('requestId'),
  });
  return c.json({ customer: updated });
});

routes.get('/me/membership', async (c) => {
  const membership = await getMembership({ db: c.get('db'), config: c.get('config') }, currentCustomer(c).id);
  return c.json({ membership });
});

routes.post('/me/membership/trial', rateLimit({ name: 'membership.trial', limit: 3, windowSeconds: 3600 }), async (c) => {
  const customer = currentCustomer(c);
  const body = await parseJson(c.req.raw, trialSchema);
  const result = await startTrial({ db: c.get('db'), config: c.get('config') }, customer.id, body.planCode ?? 'PREMIUM');
  await audit(c.get('db'), {
    actorType: 'CUSTOMER',
    actorId: customer.id,
    action: 'membership.trial_started',
    targetType: 'subscription',
    targetId: result.subscriptionId,
    requestId: c.get('requestId'),
  });
  return c.json({ trial: result }, 201);
});

routes.post('/me/membership/checkout', rateLimit({ name: 'membership.checkout', limit: 10, windowSeconds: 600 }), async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const customer = currentCustomer(c);
  const body = await parseJson(c.req.raw, checkoutSchema);
  const result = await checkout(ctx, customer.id, body.planCode);
  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });
  return c.json(
    {
      plan: { code: result.plan.code, name: result.plan.name, priceMga: result.plan.priceMga },
      payment: result.payment
        ? {
            id: result.payment.id,
            reference: result.payment.reference,
            amountMga: result.payment.expectedAmountMga,
            status: result.payment.status,
            expiresAt: result.payment.expiresAt,
          }
        : null,
      instructions: result.payment
        ? paymentInstructionsFor(ctx.config, result.payment, {
            number: effective.orangeMoneyNumber,
            name: effective.orangeMoneyName,
          })
        : null,
    },
    result.created ? 201 : 200,
  );
});

routes.get(
  '/me/membership/pending-payment',
  rateLimit({ name: 'membership.pending_payment', limit: 60, windowSeconds: 300 }),
  async (c) => {
    const ctx = { db: c.get('db'), config: c.get('config') };
    const customer = currentCustomer(c);
    c.header('Cache-Control', 'private, no-store');
    const pending = await getPendingSubscriptionPayment(ctx, customer.id);
    if (!pending) return c.json({ pendingPayment: null });

    const effective = await loadEffectiveConfig(ctx.db, {
      fxUsdMga: ctx.config.fxUsdMga,
      topupMarginMga: ctx.config.topupMarginMga,
      orangeMoneyNumber: ctx.config.orangeMoney.number,
      orangeMoneyName: ctx.config.orangeMoney.name,
    });
    return c.json({
      pendingPayment: {
        id: pending.payment.id,
        reference: pending.payment.reference,
        status: pending.payment.status,
        amountMga: pending.payment.expectedAmountMga,
        expiresAt: pending.payment.expiresAt,
        targetPlan: pending.targetPlan,
        instructions: paymentInstructionsFor(ctx.config, pending.payment, {
          number: effective.orangeMoneyNumber,
          name: effective.orangeMoneyName,
        }),
      },
    });
  },
);

routes.put('/me/membership/selection', rateLimit({ name: 'membership.selection', limit: 10, windowSeconds: 600 }), async (c) => {
  const customer = currentCustomer(c);
  const body = await parseJson(c.req.raw, selectionSchema);
  const result = await setGameSelection({ db: c.get('db'), config: c.get('config') }, customer.id, body.games);
  await audit(c.get('db'), {
    actorType: 'CUSTOMER',
    actorId: customer.id,
    action: 'membership.selection_updated',
    targetType: 'customer',
    targetId: customer.id,
    metadata: { gameIds: result.gameIds },
    requestId: c.get('requestId'),
  });
  return c.json(result);
});

routes.post('/me/membership/cancel', rateLimit({ name: 'membership.cancel', limit: 5, windowSeconds: 600 }), async (c) => {
  const customer = currentCustomer(c);
  const result = await cancelMembership({ db: c.get('db'), config: c.get('config') }, customer.id);
  await audit(c.get('db'), {
    actorType: 'CUSTOMER',
    actorId: customer.id,
    action: 'membership.cancel_requested',
    targetType: 'customer',
    targetId: customer.id,
    metadata: result,
    requestId: c.get('requestId'),
  });
  return c.json(result);
});

routes.get('/me/player-checks', async (c) => {
  const checks = await listPlayerChecks({ db: c.get('db'), config: c.get('config') }, currentCustomer(c).id);
  return c.json({ checks });
});

export default routes;
