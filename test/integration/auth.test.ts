import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { authChallenges, customers, sessions } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { cleanupAuthArtifacts } from '../../src/services/auth.service';
import { clearMailbox, mailbox } from '../../src/services/mail.service';
import {
  adminSession,
  api,
  app,
  lastMagicLinkToken,
  lastOtpCode,
  registerCustomer,
  responseCookie,
} from '../helpers/api';
import type { Env } from '../../src/env';
import { resetDatabase, seedFixtures, testConfig, testDb } from '../helpers/db';

const db = testDb();
const config = testConfig();

beforeEach(async () => {
  resetRateLimits();
  clearMailbox();
  await resetDatabase(db);
  await seedFixtures(db, config);
});

describe('passwordless customer sign-in', () => {
  it('signs in with an email OTP and sets an HttpOnly session cookie', async () => {
    const requested = await api<{ status: string; method: string }>('/v1/auth/request', {
      body: { email: 'New.Customer@Example.test', method: 'OTP' },
    });
    expect(requested.status).toBe(202);
    expect(requested.body.method).toBe('OTP');

    const email = 'new.customer@example.test';
    // No account exists before the email is proven.
    expect(await db.select().from(customers).where(eq(customers.email, email))).toHaveLength(0);

    const code = lastOtpCode(email);
    expect(code).toMatch(/^\d{6}$/);

    const verified = await api<{ customer: { email: string; phone: string | null }; session: { expiresAt: string } }>(
      '/v1/auth/verify',
      { body: { email, code } },
    );
    expect(verified.status).toBe(200);
    expect(verified.body.customer.email).toBe(email);
    expect(verified.body.customer.phone).toBeNull();
    expect(JSON.stringify(verified.body)).not.toContain(code);
    expect(verified.headers.get('set-cookie')).toContain('HttpOnly');
    expect(verified.headers.get('set-cookie')).toContain('SameSite=Lax');

    const token = responseCookie(verified.headers, config.auth.customerCookieName);
    const me = await api<{ customer: { email: string } }>('/v1/me', { token });
    expect(me.status).toBe(200);
    expect(me.body.customer.email).toBe(email);
  });

  it('answers the same for a known and an unknown address', async () => {
    await registerCustomer();
    const known = await api('/v1/auth/request', { body: { email: 'customer1@example.test', method: 'OTP' } });
    const unknown = await api('/v1/auth/request', { body: { email: 'nobody@example.test', method: 'OTP' } });
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(Object.keys(known.body).sort()).toEqual(Object.keys(unknown.body).sort());
    expect((known.body as { status: string }).status).toBe('accepted');
    expect((unknown.body as { status: string }).status).toBe('accepted');
  });

  it('rejects a wrong code, then refuses the correct one after too many attempts', async () => {
    const email = 'attempts@example.test';
    await api('/v1/auth/request', { body: { email, method: 'OTP' } });
    const code = lastOtpCode(email);
    const wrong = code === '000000' ? '111111' : '000000';

    for (let attempt = 0; attempt < config.auth.otpMaxAttempts; attempt += 1) {
      const failed = await api('/v1/auth/verify', { body: { email, code: wrong } });
      expect(failed.status).toBe(401);
    }
    const exhausted = await api('/v1/auth/verify', { body: { email, code } });
    expect(exhausted.status).toBe(401);

    const [challenge] = await db.select().from(authChallenges).where(eq(authChallenges.email, email));
    expect(challenge?.attempts).toBe(config.auth.otpMaxAttempts);
    expect(challenge?.consumedAt).not.toBeNull();
  });

  it('rejects an expired OTP', async () => {
    const email = 'expired@example.test';
    await api('/v1/auth/request', { body: { email, method: 'OTP' } });
    const code = lastOtpCode(email);
    await db
      .update(authChallenges)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(authChallenges.email, email));

    const verified = await api('/v1/auth/verify', { body: { email, code } });
    expect(verified.status).toBe(401);
  });

  it('accepts a magic link exactly once', async () => {
    const email = 'link@example.test';
    await api('/v1/auth/request', { body: { email, method: 'MAGIC_LINK' } });
    expect(mailbox().filter((message) => message.to === email)).toHaveLength(1);

    const token = lastMagicLinkToken(email);
    const first = await api('/v1/auth/magic-link/verify', { body: { token } });
    expect(first.status).toBe(200);
    expect(responseCookie(first.headers, config.auth.customerCookieName)).toBeTruthy();

    const replay = await api('/v1/auth/magic-link/verify', { body: { token } });
    expect(replay.status).toBe(401);
  });

  it('rotates the session and revokes it on logout', async () => {
    const session = await registerCustomer();

    const rotated = await api('/v1/auth/session/rotate', { method: 'POST', token: session.token });
    expect(rotated.status).toBe(200);
    const nextToken = responseCookie(rotated.headers, config.auth.customerCookieName);
    expect(nextToken).not.toBe(session.token);

    // The rotated-away value stops working.
    expect((await api('/v1/me', { token: session.token })).status).toBe(401);
    expect((await api('/v1/me', { token: nextToken })).status).toBe(200);

    const loggedOut = await api('/v1/auth/logout', { method: 'POST', token: nextToken });
    expect(loggedOut.status).toBe(200);
    expect((await api('/v1/me', { token: nextToken })).status).toBe(401);
  });

  it('rejects an expired session row even with a valid cookie value', async () => {
    const session = await registerCustomer();
    await db.update(sessions).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(sessions.subjectType, 'CUSTOMER'));
    expect((await api('/v1/me', { token: session.token })).status).toBe(401);
  });
});

describe('administrator sign-in', () => {
  it('only lets the configured owner address sign in', async () => {
    const other = 'intruder@example.test';
    const refused = await api('/v1/auth/admin/request', { body: { email: other, method: 'OTP' } });
    expect(refused.status).toBe(202);
    expect(mailbox().filter((message) => message.to === other)).toHaveLength(0);

    const forged = await api('/v1/auth/admin/verify', { body: { email: other, code: '123456' } });
    expect(forged.status).toBe(401);

    const admin = await adminSession();
    const me = await api<{ admin: { email: string } }>('/v1/admin/me', { token: admin });
    expect(me.status).toBe(200);
    expect(me.body.admin.email).toBe(config.auth.adminEmail);
  });

  it('never upgrades a customer session to an administrator', async () => {
    const customer = await registerCustomer();
    const dashboard = await api('/v1/admin/overview', { token: customer.token });
    expect(dashboard.status).toBe(401);
  });

  it('keeps customer and administrator links in separate scopes', async () => {
    // A customer link cannot open an admin session.
    const customerEmail = 'shopper@example.test';
    await api('/v1/auth/request', { body: { email: customerEmail, method: 'MAGIC_LINK' } });
    const customerToken = lastMagicLinkToken(customerEmail);
    expect((await api('/v1/auth/admin/magic-link/verify', { body: { token: customerToken } })).status).toBe(401);
    expect((await api('/v1/auth/magic-link/verify', { body: { token: customerToken } })).status).toBe(200);

    // An admin link cannot open a customer session.
    await api('/v1/auth/admin/request', { body: { email: config.auth.adminEmail, method: 'MAGIC_LINK' } });
    const adminToken = lastMagicLinkToken(config.auth.adminEmail);
    expect((await api('/v1/auth/magic-link/verify', { body: { token: adminToken } })).status).toBe(401);
    expect((await api('/v1/auth/admin/magic-link/verify', { body: { token: adminToken } })).status).toBe(200);
  });
});

describe('administrator identity binding', () => {
  it('rejects an existing admin session once ADMIN_EMAIL has changed', async () => {
    const admin = await adminSession();
    expect((await api('/v1/admin/me', { token: admin })).status).toBe(200);

    const rotated = {
      ...(process.env as unknown as Env),
      ADMIN_EMAIL: 'new-owner@example.test',
    } as unknown as Env;
    const stale = await app.request('/v1/admin/me', { headers: { authorization: `Bearer ${admin}` } }, rotated);
    expect(stale.status).toBe(401);
  });

  it('lets the new administrator in and keeps the previous identity out', async () => {
    const oldAdmin = await adminSession();
    const previousEmail = config.auth.adminEmail;
    const newEmail = 'new-owner@example.test';
    const rotated = { ...(process.env as unknown as Env), ADMIN_EMAIL: newEmail } as unknown as Env;

    // The rotated-away address gets the same 202 and no email.
    clearMailbox();
    const refused = await app.request(
      '/v1/auth/admin/request',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: previousEmail, method: 'OTP' }),
      },
      rotated,
    );
    expect(refused.status).toBe(202);
    expect(mailbox().filter((message) => message.to === previousEmail)).toHaveLength(0);

    const requested = await app.request(
      '/v1/auth/admin/request',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: newEmail, method: 'OTP' }),
      },
      rotated,
    );
    expect(requested.status).toBe(202);

    const verified = await app.request(
      '/v1/auth/admin/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: newEmail, code: lastOtpCode(newEmail) }),
      },
      rotated,
    );
    expect(verified.status).toBe(200);
    const newCookie = responseCookie(verified.headers, config.auth.adminCookieName);

    const me = await app.request(
      '/v1/admin/me',
      { headers: { cookie: `${config.auth.adminCookieName}=${newCookie}` } },
      rotated,
    );
    expect(me.status).toBe(200);

    const old = await app.request('/v1/admin/me', { headers: { authorization: `Bearer ${oldAdmin}` } }, rotated);
    expect(old.status).toBe(401);
  });
});

describe('CSRF and cookie handling', () => {
  it('refuses a cookie-authenticated write from a foreign origin', async () => {
    const session = await registerCustomer();
    const cookie = `${config.auth.customerCookieName}=${session.token}`;

    const blocked = await api('/v1/me/membership/trial', {
      method: 'POST',
      cookie,
      headers: { origin: 'https://evil.example' },
      body: {},
    });
    expect(blocked.status).toBe(403);

    const allowed = await api('/v1/me/membership/trial', {
      method: 'POST',
      cookie,
      headers: { origin: config.corsOrigins[0]! },
      body: {},
    });
    expect(allowed.status).toBe(201);
  });

  it('refuses a cookie-authenticated write with no Origin at all', async () => {
    const session = await registerCustomer();
    const cookie = `${config.auth.customerCookieName}=${session.token}`;
    const blocked = await api('/v1/me/membership/trial', { method: 'POST', cookie, body: {} });
    expect(blocked.status).toBe(403);
  });

  it('does not expose the session cookie to JavaScript', async () => {
    const email = 'cookie@example.test';
    await api('/v1/auth/request', { body: { email, method: 'OTP' } });
    const verified = await api('/v1/auth/verify', { body: { email, code: lastOtpCode(email) } });
    const cookie = verified.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Path=/');
  });

  it('rejects a bearer header that is not a session instead of falling back to the cookie', async () => {
    const session = await registerCustomer();
    const response = await api('/v1/me', {
      headers: { authorization: 'Bearer not-a-session', cookie: `${config.auth.customerCookieName}=${session.token}` },
    });
    expect(response.status).toBe(401);
  });

  it('cleans up long-expired challenges and sessions with the maintenance job', async () => {
    const email = 'cleanup@example.test';
    await api('/v1/auth/request', { body: { email, method: 'OTP' } });
    await db
      .update(authChallenges)
      .set({ expiresAt: new Date(Date.now() - 40 * 86_400_000) })
      .where(eq(authChallenges.email, email));

    const session = await registerCustomer();
    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 40 * 86_400_000) })
      .where(eq(sessions.tokenHash, await (await import('../../src/lib/crypto')).sha256Hex(session.token)));

    const removed = await cleanupAuthArtifacts({ db, config });
    expect(removed.challenges).toBe(1);
    expect(removed.sessions).toBe(1);
  });
});