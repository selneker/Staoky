import { Hono } from 'hono';
import { z } from 'zod';
import { AppError } from '../lib/errors';
import { parseJson } from '../lib/validate';
import {
  clearSessionCookie,
  rateLimit,
  readSession,
  setSessionCookie,
} from '../middleware/app';
import {
  authenticateAdmin,
  authenticateCustomer,
  requestChallenge,
  revokeSession,
  rotateSession,
  verifyMagicLink,
  verifyOtp,
} from '../services/auth.service';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();

const emailSchema = z.email().max(254);
const methodSchema = z.enum(['OTP', 'MAGIC_LINK']);
const codeSchema = z.string().trim().regex(/^\d{6}$/, 'The code is six digits');
const tokenSchema = z.string().trim().min(20).max(200);

const requestSchema = z.object({ email: emailSchema, method: methodSchema.default('OTP') });
const otpSchema = z.object({ email: emailSchema, code: codeSchema });
const magicSchema = z.object({ token: tokenSchema });

function meta(c: { req: { header: (name: string) => string | undefined } }, requestId: string) {
  return {
    userAgent: c.req.header('user-agent') ?? null,
    ip: c.req.header('cf-connecting-ip') ?? null,
    requestId,
  };
}

const requestLimit = rateLimit({ name: 'auth.request', limit: 10, windowSeconds: 600 });
const verifyLimit = rateLimit({ name: 'auth.verify', limit: 20, windowSeconds: 600 });

/* ───────────────────────── customers ───────────────────────── */

/**
 * Starts a sign-in: always the same answer, whether or not the address has an
 * account, so the endpoint cannot be used to enumerate customers.
 */
routes.post('/request', requestLimit, async (c) => {
  const body = await parseJson(c.req.raw, requestSchema);
  const result = await requestChallenge(
    { db: c.get('db'), config: c.get('config') },
    { email: body.email, method: body.method, purpose: 'CUSTOMER' },
    meta(c, c.get('requestId')),
  );
  return c.json({ status: 'accepted', ...result }, 202);
});

routes.post('/verify', verifyLimit, async (c) => {
  const body = await parseJson(c.req.raw, otpSchema);
  const result = await verifyOtp(
    { db: c.get('db'), config: c.get('config') },
    { email: body.email, code: body.code, purpose: 'CUSTOMER' },
    meta(c, c.get('requestId')),
  );
  if (result.subjectType !== 'CUSTOMER') throw new Error('Unexpected subject for a customer challenge');
  setSessionCookie(c, 'CUSTOMER', result.session.token, result.session.expiresAt);
  return c.json({ customer: result.customer, session: { expiresAt: result.session.expiresAt } });
});

routes.post('/magic-link/verify', verifyLimit, async (c) => {
  const body = await parseJson(c.req.raw, magicSchema);
  const result = await verifyMagicLink(
    { db: c.get('db'), config: c.get('config') },
    { token: body.token, purpose: 'CUSTOMER' },
    meta(c, c.get('requestId')),
  );
  if (result.subjectType !== 'CUSTOMER') throw new AppError('UNAUTHENTICATED', 'This link is not a customer link');
  setSessionCookie(c, 'CUSTOMER', result.session.token, result.session.expiresAt);
  return c.json({ customer: result.customer, session: { expiresAt: result.session.expiresAt } });
});

/** Current identity, so the frontend can bootstrap without a 401 on first load. */
routes.get('/session', async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  try {
    const { token } = readSession(c, 'CUSTOMER');
    const customer = await authenticateCustomer(ctx, token);
    return c.json({ authenticated: true, subjectType: 'CUSTOMER', customer });
  } catch {
    /* fall through to the admin cookie */
  }
  try {
    const { token } = readSession(c, 'ADMIN');
    const admin = await authenticateAdmin(ctx, token);
    return c.json({ authenticated: true, subjectType: 'ADMIN', admin });
  } catch {
    return c.json({ authenticated: false });
  }
});

/** Rotates the cookie value without asking the customer to sign in again. */
routes.post('/session/rotate', rateLimit({ name: 'auth.rotate', limit: 30, windowSeconds: 600 }), async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const { token } = readSession(c, 'CUSTOMER');
  const session = await rotateSession(ctx, token, 'CUSTOMER');
  setSessionCookie(c, 'CUSTOMER', session.token, session.expiresAt);
  return c.json({ session: { expiresAt: session.expiresAt } });
});

/** Revokes whichever sessions the browser presents and clears both cookies. */
routes.post('/logout', async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  for (const scope of ['CUSTOMER', 'ADMIN'] as const) {
    try {
      const { token } = readSession(c, scope);
      await revokeSession(ctx, token);
    } catch {
      /* no session of this kind: nothing to revoke */
    }
    clearSessionCookie(c, scope);
  }
  return c.json({ status: 'ok' });
});

/* ───────────────────────── administrator ───────────────────────── */

routes.post('/admin/request', rateLimit({ name: 'auth.admin_request', limit: 5, windowSeconds: 900 }), async (c) => {
  const body = await parseJson(c.req.raw, requestSchema);
  const result = await requestChallenge(
    { db: c.get('db'), config: c.get('config') },
    { email: body.email, method: body.method, purpose: 'ADMIN' },
    meta(c, c.get('requestId')),
  );
  return c.json({ status: 'accepted', ...result }, 202);
});

routes.post('/admin/verify', verifyLimit, async (c) => {
  const body = await parseJson(c.req.raw, otpSchema);
  const result = await verifyOtp(
    { db: c.get('db'), config: c.get('config') },
    { email: body.email, code: body.code, purpose: 'ADMIN' },
    meta(c, c.get('requestId')),
  );
  if (result.subjectType !== 'ADMIN') throw new Error('Unexpected subject for an admin challenge');
  setSessionCookie(c, 'ADMIN', result.session.token, result.session.expiresAt);
  return c.json({ admin: result.admin, session: { expiresAt: result.session.expiresAt } });
});

routes.post('/admin/magic-link/verify', verifyLimit, async (c) => {
  const body = await parseJson(c.req.raw, magicSchema);
  const result = await verifyMagicLink(
    { db: c.get('db'), config: c.get('config') },
    { token: body.token, purpose: 'ADMIN' },
    meta(c, c.get('requestId')),
  );
  if (result.subjectType !== 'ADMIN') throw new AppError('UNAUTHENTICATED', 'This link is not an administrator link');
  setSessionCookie(c, 'ADMIN', result.session.token, result.session.expiresAt);
  return c.json({ admin: result.admin, session: { expiresAt: result.session.expiresAt } });
});

routes.post('/admin/session/rotate', rateLimit({ name: 'auth.admin_rotate', limit: 30, windowSeconds: 600 }), async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const { token } = readSession(c, 'ADMIN');
  const session = await rotateSession(ctx, token, 'ADMIN');
  setSessionCookie(c, 'ADMIN', session.token, session.expiresAt);
  return c.json({ session: { expiresAt: session.expiresAt } });
});

export default routes;
