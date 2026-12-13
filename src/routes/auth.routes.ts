import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { customers } from '../db/schema';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { parseJson } from '../lib/validate';
import { rateLimit } from '../middleware/app';
import type { AppBindings } from '../types';
import {
  adminLogin,
  createAuthToken,
  loginCustomer,
  refreshSession,
  registerCustomer,
  resetPassword,
  revokeSession,
  verifyEmail,
} from '../services/auth.service';
import { sendMail } from '../services/mail.service';
import { audit } from '../services/audit.service';

const routes = new Hono<AppBindings>();

const emailSchema = z.email().max(254);
const passwordSchema = z.string().min(8).max(200);

const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(9).max(20),
});

const loginSchema = z.object({ email: emailSchema, password: z.string().min(1).max(200) });
const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200) });
const forgotSchema = z.object({ email: emailSchema });
const resetSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });
const verifySchema = z.object({ token: z.string().min(20).max(200) });
const adminLoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
  totpCode: z.string().trim().length(6).optional(),
});

function meta(c: { req: { header: (name: string) => string | undefined } }) {
  return { userAgent: c.req.header('user-agent') ?? null, ip: c.req.header('cf-connecting-ip') ?? null };
}

routes.post(
  '/register',
  rateLimit({ name: 'auth.register', limit: 5, windowSeconds: 600 }),
  async (c) => {
    const body = await parseJson(c.req.raw, registerSchema);
    const ctx = { db: c.get('db'), config: c.get('config') };
    const result = await registerCustomer(ctx, body, meta(c));

    try {
      const token = await createAuthToken(ctx.db, result.customer.id, 'EMAIL_VERIFY', 60 * 24);
      const link = `${ctx.config.publicBaseUrl}/v1/auth/verify-email?token=${encodeURIComponent(token)}`;
      await sendMail(ctx.config, {
        to: result.customer.email,
        subject: 'Confirm your GasyTopup account',
        text: `Welcome to GasyTopup, ${result.customer.fullName}.\n\nConfirm your email address: ${link}\n\nIf you did not create this account, ignore this message.`,
      });
    } catch (error) {
      logger.error('auth.verification_mail_failed', { error: error instanceof Error ? error.message : String(error) });
    }

    await audit(ctx.db, {
      actorType: 'CUSTOMER',
      actorId: result.customer.id,
      action: 'customer.registered',
      targetType: 'customer',
      targetId: result.customer.id,
      requestId: c.get('requestId'),
      ip: meta(c).ip,
    });
    return c.json({ customer: result.customer, ...result.tokens }, 201);
  },
);

routes.post('/login', rateLimit({ name: 'auth.login', limit: 10, windowSeconds: 300 }), async (c) => {
  const body = await parseJson(c.req.raw, loginSchema);
  const result = await loginCustomer({ db: c.get('db'), config: c.get('config') }, body, meta(c));
  return c.json({ customer: result.customer, ...result.tokens });
});

routes.post('/refresh', rateLimit({ name: 'auth.refresh', limit: 60, windowSeconds: 300 }), async (c) => {
  const body = await parseJson(c.req.raw, refreshSchema);
  const tokens = await refreshSession({ db: c.get('db'), config: c.get('config') }, body.refreshToken);
  return c.json(tokens);
});

routes.post('/logout', async (c) => {
  const body = await parseJson(c.req.raw, refreshSchema);
  await revokeSession({ db: c.get('db'), config: c.get('config') }, body.refreshToken);
  return c.json({ status: 'ok' });
});

routes.post('/password/forgot', rateLimit({ name: 'auth.forgot', limit: 5, windowSeconds: 900 }), async (c) => {
  const body = await parseJson(c.req.raw, forgotSchema);
  const ctx = { db: c.get('db'), config: c.get('config') };
  const [customer] = await ctx.db
    .select({ id: customers.id, email: customers.email, fullName: customers.fullName })
    .from(customers)
    .where(sql`lower(${customers.email}) = ${body.email.trim().toLowerCase()}`)
    .limit(1);

  if (customer) {
    const token = await createAuthToken(ctx.db, customer.id, 'PASSWORD_RESET', 60);
    const link = `${ctx.config.publicBaseUrl}/v1/auth/password/reset?token=${encodeURIComponent(token)}`;
    await sendMail(ctx.config, {
      to: customer.email,
      subject: 'Reset your GasyTopup password',
      text: `Hello ${customer.fullName},\n\nReset your password within one hour: ${link}\n\nIf you did not ask for this, ignore this message; your password is unchanged.`,
    });
  }
  // Same answer whether the address exists or not.
  return c.json({ status: 'accepted' });
});

routes.post('/password/reset', rateLimit({ name: 'auth.reset', limit: 10, windowSeconds: 900 }), async (c) => {
  const body = await parseJson(c.req.raw, resetSchema);
  await resetPassword({ db: c.get('db'), config: c.get('config') }, body.token, body.password);
  return c.json({ status: 'ok' });
});

routes.post('/verify-email', rateLimit({ name: 'auth.verify', limit: 10, windowSeconds: 900 }), async (c) => {
  const body = await parseJson(c.req.raw, verifySchema);
  await verifyEmail({ db: c.get('db'), config: c.get('config') }, body.token);
  return c.json({ status: 'ok' });
});

routes.get('/verify-email', rateLimit({ name: 'auth.verify.get', limit: 10, windowSeconds: 900 }), async (c) => {
  const token = c.req.query('token');
  if (!token) throw new AppError('VALIDATION_ERROR', 'Missing token');
  await verifyEmail({ db: c.get('db'), config: c.get('config') }, token);
  return c.json({ status: 'ok' });
});

/* ───────────────────────── admin ───────────────────────── */

routes.post('/admin/login', rateLimit({ name: 'auth.admin_login', limit: 10, windowSeconds: 300 }), async (c) => {
  const body = await parseJson(c.req.raw, adminLoginSchema);
  const result = await adminLogin({ db: c.get('db'), config: c.get('config') }, body, meta(c));
  await audit(c.get('db'), {
    actorType: 'ADMIN',
    actorId: result.admin.id,
    action: 'admin.login',
    requestId: c.get('requestId'),
    ip: meta(c).ip,
  });
  return c.json({ admin: result.admin, ...result.tokens });
});

routes.post('/admin/refresh', rateLimit({ name: 'auth.admin_refresh', limit: 60, windowSeconds: 300 }), async (c) => {
  const body = await parseJson(c.req.raw, refreshSchema);
  const tokens = await refreshSession({ db: c.get('db'), config: c.get('config') }, body.refreshToken);
  return c.json(tokens);
});


export default routes;
