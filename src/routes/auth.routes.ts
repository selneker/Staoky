import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import { randomToken } from '../lib/crypto';
import { AppError, isAppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { parseJson, parseQuery } from '../lib/validate';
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
import {
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_PATH,
  OAUTH_STATE_TTL_SECONDS,
  buildGoogleAuthorizeUrl,
  completeGoogleSignIn,
  createOAuthStateCookie,
  exchangeGoogleCode,
  safeReturnTo,
  verifyGoogleIdToken,
  verifyOAuthStateCookie,
} from '../services/google-auth.service';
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

const googleReturnSchema = z.object({ returnTo: z.string().max(512).optional() });

function clearOAuthStateCookie(c: Parameters<typeof deleteCookie>[0]) {
  const config = c.get('config');
  deleteCookie(c, OAUTH_STATE_COOKIE, {
    path: OAUTH_STATE_PATH,
    secure: config.auth.cookieSecure,
  });
}

/**
 * Starts the Google authorization-code flow. The random state is bound to the
 * browser through a short-lived HttpOnly cookie and checked again on callback.
 */
routes.get(
  '/google/start',
  rateLimit({ name: 'auth.google.start', limit: 30, windowSeconds: 600 }),
  async (c) => {
    const config = c.get('config');
    const { returnTo: requested } = parseQuery(new URL(c.req.url), googleReturnSchema);
    const google = config.google;
    if (!google.clientId || !google.clientSecret) {
      return c.redirect(`${config.appBaseUrl}/sign-in?error=google_unavailable`, 302);
    }
    const state = randomToken(32);
    const cookie = await createOAuthStateCookie(config.auth.pepper, state, safeReturnTo(requested));
    setCookie(c, OAUTH_STATE_COOKIE, cookie, {
      httpOnly: true,
      secure: config.auth.cookieSecure,
      sameSite: 'Lax',
      path: OAUTH_STATE_PATH,
      maxAge: OAUTH_STATE_TTL_SECONDS,
    });
    return c.redirect(
      buildGoogleAuthorizeUrl({
        clientId: google.clientId,
        redirectUri: google.redirectUri,
        state,
        authorizeUrl: google.authorizeUrl,
      }),
      302,
    );
  },
);

routes.get(
  '/google/callback',
  rateLimit({ name: 'auth.google.callback', limit: 30, windowSeconds: 600 }),
  async (c) => {
    const config = c.get('config');
    const url = new URL(c.req.url);
    const error = url.searchParams.get('error');
    const state = url.searchParams.get('state');
    const code = url.searchParams.get('code');
    const cookie = getCookie(c, OAUTH_STATE_COOKIE);
    clearOAuthStateCookie(c);

    const fail = (reason: string) =>
      c.redirect(`${config.appBaseUrl}/sign-in?error=${encodeURIComponent(reason)}`, 302);

    const google = config.google;
    if (!google.clientId || !google.clientSecret) return fail('google_unavailable');
    if (error) return fail(error === 'access_denied' ? 'google_cancelled' : 'google_failed');
    if (!state || !cookie) return fail('oauth_state');
    const returnTo = await verifyOAuthStateCookie(config.auth.pepper, cookie, state);
    if (returnTo === null) return fail('oauth_state');
    if (!code) return fail('google_failed');

    try {
      const idToken = await exchangeGoogleCode(
        {
          clientId: google.clientId,
          clientSecret: google.clientSecret,
          redirectUri: google.redirectUri,
          tokenUrl: google.tokenUrl,
        },
        code,
      );
      const identity = await verifyGoogleIdToken(idToken, google.clientId, { jwksUrl: google.jwksUrl });
      const result = await completeGoogleSignIn(
        { db: c.get('db'), config },
        identity,
        meta(c, c.get('requestId')),
      );
      setSessionCookie(c, 'CUSTOMER', result.session.token, result.session.expiresAt);
      return c.redirect(`${config.appBaseUrl}${returnTo}`, 302);
    } catch (caught) {
      const reason = isAppError(caught) ? caught.code : 'INTERNAL_ERROR';
      logger.warn('auth.google_failed', {
        reason,
        requestId: c.get('requestId'),
        error: caught instanceof Error ? caught.message : String(caught),
        ...(config.isProduction || !(caught instanceof Error) ? {} : { stack: caught.stack }),
      });
      if (isAppError(caught) && caught.code === 'FORBIDDEN') return fail('account_disabled');
      return fail('google_failed');
    }
  },
);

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
