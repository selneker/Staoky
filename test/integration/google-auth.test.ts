import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { customers } from '../../src/db/schema';
import type { Env } from '../../src/env';
import { base64UrlEncode, utf8 } from '../../src/lib/crypto';
import { resetRateLimits } from '../../src/lib/rate-limit';
import {
  OAUTH_STATE_COOKIE,
  resetGoogleJwksCache,
} from '../../src/services/google-auth.service';
import { clearMailbox } from '../../src/services/mail.service';
import { api, app, lastOtpCode, responseCookie } from '../helpers/api';
import { resetDatabase, seedFixtures, testConfig, testDb } from '../helpers/db';

const db = testDb();
const config = testConfig();
const CLIENT_ID = 'staoky-test.apps.googleusercontent.com';
const CLIENT_SECRET = 'google-test-secret';
const REDIRECT_URI = 'http://localhost:8787/v1/auth/google/callback';

interface SigningKey {
  kid: string;
  privateKey: CryptoKey;
  publicJwk: JsonWebKey;
}

let key: SigningKey;

function base64UrlJson(value: unknown): string {
  return base64UrlEncode(utf8(JSON.stringify(value)));
}

function keysBody() {
  return { keys: [{ ...key.publicJwk, kid: key.kid, alg: 'RS256', use: 'sig' }] };
}

async function signIdToken(payload: Record<string, unknown>): Promise<string> {
  const header = base64UrlJson({ alg: 'RS256', kid: key.kid, typ: 'JWT' });
  const body = base64UrlJson(payload);
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key.privateKey,
    utf8(`${header}.${body}`) as BufferSource,
  );
  return `${header}.${body}.${base64UrlEncode(new Uint8Array(signature))}`;
}

function identityPayload(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'google-sub-new',
    email: 'google.player@example.test',
    email_verified: true,
    name: 'Google Player',
    iat: now - 10,
    exp: now + 3600,
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function googleEnv(configured = true): Env {
  return {
    ...(process.env as unknown as Env),
    ...(configured
      ? {
          GOOGLE_CLIENT_ID: CLIENT_ID,
          GOOGLE_CLIENT_SECRET: CLIENT_SECRET,
          GOOGLE_REDIRECT_URI: REDIRECT_URI,
        }
      : { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET: undefined, GOOGLE_REDIRECT_URI: undefined }),
  } as unknown as Env;
}

const originalFetch = globalThis.fetch.bind(globalThis);

function stubGoogle(idTokenFor: () => string | null, options: { tokenStatus?: number } = {}) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'https://oauth2.googleapis.com/token') {
      const idToken = idTokenFor();
      if (options.tokenStatus && options.tokenStatus >= 400) {
        return json({ error: 'invalid_grant' }, options.tokenStatus);
      }
      if (!idToken) return json({ error: 'invalid_grant' }, 400);
      return json({ id_token: idToken });
    }
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return json(keysBody());
    return originalFetch(input, init);
  });
}

async function startGoogle(env: Env, returnTo?: string) {
  const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
  const response = await app.request(`/v1/auth/google/start${query}`, { method: 'GET' }, env);
  const location = response.headers.get('location') ?? '';
  const stateCookie = responseCookie(response.headers, OAUTH_STATE_COOKIE);
  const state = new URL(location).searchParams.get('state') ?? '';
  return { response, location, stateCookie, state };
}

async function callback(env: Env, input: { code?: string; state?: string; cookie?: string; error?: string }) {
  const params = new URLSearchParams();
  if (input.code) params.set('code', input.code);
  if (input.state) params.set('state', input.state);
  if (input.error) params.set('error', input.error);
  const headers: Record<string, string> = {};
  if (input.cookie) headers.cookie = `${OAUTH_STATE_COOKIE}=${input.cookie}`;
  return app.request(`/v1/auth/google/callback?${params.toString()}`, { method: 'GET', headers }, env);
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  key = {
    kid: 'google-key-1',
    privateKey: pair.privateKey,
    publicJwk: await crypto.subtle.exportKey('jwk', pair.publicKey),
  };
});

beforeEach(async () => {
  resetRateLimits();
  resetGoogleJwksCache();
  clearMailbox();
  await resetDatabase(db);
  await seedFixtures(db, config);
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetGoogleJwksCache();
});

describe('Google OAuth flow', () => {
  it('reports Google as unavailable when credentials are absent, and redirects to Google with a signed state cookie when present', async () => {
    const unavailable = await app.request('/v1/auth/google/start', { method: 'GET' }, googleEnv(false));
    expect(unavailable.status).toBe(302);
    expect(unavailable.headers.get('location')).toBe(`${config.appBaseUrl}/sign-in?error=google_unavailable`);

    const env = googleEnv();
    const started = await startGoogle(env, '/orders/ST-4821');
    expect(started.response.status).toBe(302);
    const location = new URL(started.location);
    expect(location.origin + location.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(location.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(location.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(location.searchParams.get('response_type')).toBe('code');
    expect(location.searchParams.get('scope')).toBe('openid email profile');
    expect(location.searchParams.get('state')).toBe(started.state);
    expect(started.location).not.toContain(CLIENT_SECRET);

    const setCookie = started.response.headers.getSetCookie().find((value) => value.startsWith(`${OAUTH_STATE_COOKIE}=`));
    expect(setCookie).toBeTruthy();
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/v1/auth/google');
  });

  it('creates a new customer from a verified ID token, follows returnTo and opens a working session', async () => {
    const env = googleEnv();
    const idToken = await signIdToken(identityPayload());
    const fetchMock = stubGoogle(() => idToken);
    vi.stubGlobal('fetch', fetchMock);

    const started = await startGoogle(env, '/orders/ST-4821');
    const response = await callback(env, {
      code: 'valid-code',
      state: started.state,
      cookie: started.stateCookie,
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(`${config.appBaseUrl}/orders/ST-4821`);
    const token = responseCookie(response.headers, config.auth.customerCookieName);
    expect(response.headers.getSetCookie().some((value) => value.startsWith('staoky_session=Max-Age=0'))).toBe(false);

    const me = await api<{ customer: { email: string; fullName: string | null } }>('/v1/me', { token });
    expect(me.status).toBe(200);
    expect(me.body.customer.email).toBe('google.player@example.test');
    expect(me.body.customer.fullName).toBe('Google Player');

    const [row] = await db
      .select()
      .from(customers)
      .where(eq(customers.email, 'google.player@example.test'));
    expect(row?.googleSub).toBe('google-sub-new');
    expect(row?.emailVerifiedAt).not.toBeNull();

    const tokenRequest = fetchMock.mock.calls.find(([url]) => String(url) === 'https://oauth2.googleapis.com/token');
    const params = new URLSearchParams(String(tokenRequest?.[1]?.body));
    expect(params.get('code')).toBe('valid-code');
    expect(params.get('client_secret')).toBe(CLIENT_SECRET);
  });

  it('links an existing email customer once, refuses a conflicting Google link and blocks a suspended account', async () => {
    const env = googleEnv();
    const email = 'existing@example.test';
    await api('/v1/auth/request', { body: { email, method: 'OTP' } });
    const verified = await api<{ customer: { id: string } }>('/v1/auth/verify', {
      body: { email, code: lastOtpCode(email) },
    });
    const existingId = verified.body.customer.id;

    let idToken = await signIdToken(identityPayload({ sub: 'google-sub-link', email }));
    const fetchMock = stubGoogle(() => idToken);
    vi.stubGlobal('fetch', fetchMock);

    const first = await startGoogle(env);
    const linked = await callback(env, { code: 'c1', state: first.state, cookie: first.stateCookie });
    expect(linked.status).toBe(302);
    expect(linked.headers.get('location')).toBe(`${config.appBaseUrl}/account`);
    expect(responseCookie(linked.headers, config.auth.customerCookieName)).toBeTruthy();

    const rows = await db.select().from(customers).where(sql`lower(${customers.email}) = ${email}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(existingId);
    expect(rows[0]?.googleSub).toBe('google-sub-link');

    // Signing in again through the same Google account reuses the same row.
    const second = await startGoogle(env);
    await callback(env, { code: 'c2', state: second.state, cookie: second.stateCookie });
    const afterSecond = await db.select().from(customers).where(sql`lower(${customers.email}) = ${email}`);
    expect(afterSecond).toHaveLength(1);
    expect(afterSecond[0]?.id).toBe(existingId);

    // Another Google account presenting the same email is refused without overwriting the link.
    await db.insert(customers).values({
      email: 'taken@example.test',
      googleSub: 'google-sub-taken',
    });
    idToken = await signIdToken(identityPayload({ sub: 'google-sub-attacker', email: 'taken@example.test' }));
    const conflict = await startGoogle(env);
    const refused = await callback(env, { code: 'c3', state: conflict.state, cookie: conflict.stateCookie });
    expect(refused.status).toBe(302);
    expect(refused.headers.get('location')).toBe(`${config.appBaseUrl}/sign-in?error=google_failed`);
    expect(refused.headers.getSetCookie().some((value) => value.startsWith(`${config.auth.customerCookieName}=`))).toBe(
      false,
    );
    const [taken] = await db.select().from(customers).where(eq(customers.email, 'taken@example.test'));
    expect(taken?.googleSub).toBe('google-sub-taken');

    // A suspended customer cannot sign back in through Google.
    await db.update(customers).set({ status: 'SUSPENDED' }).where(eq(customers.id, existingId));
    idToken = await signIdToken(identityPayload({ sub: 'google-sub-link', email }));
    const suspended = await startGoogle(env);
    const blocked = await callback(env, { code: 'c4', state: suspended.state, cookie: suspended.stateCookie });
    expect(blocked.status).toBe(302);
    expect(blocked.headers.get('location')).toBe(`${config.appBaseUrl}/sign-in?error=account_disabled`);
    expect(blocked.headers.getSetCookie().some((value) => value.startsWith(`${config.auth.customerCookieName}=`))).toBe(
      false,
    );
  });

  it('handles cancellation, missing or mismatched state, and a refused code', async () => {
    const env = googleEnv();

    const cancelled = await callback(env, { error: 'access_denied', state: 'any', cookie: 'any' });
    expect(cancelled.status).toBe(302);
    expect(cancelled.headers.get('location')).toBe(`${config.appBaseUrl}/sign-in?error=google_cancelled`);

    const noCookie = await callback(env, { code: 'c', state: 'state' });
    expect(noCookie.headers.get('location')).toBe(`${config.appBaseUrl}/sign-in?error=oauth_state`);

    const started = await startGoogle(env);
    const mismatch = await callback(env, {
      code: 'c',
      state: 'another-state',
      cookie: started.stateCookie,
    });
    expect(mismatch.headers.get('location')).toBe(`${config.appBaseUrl}/sign-in?error=oauth_state`);

    vi.stubGlobal('fetch', stubGoogle(() => null, { tokenStatus: 400 }));
    const fresh = await startGoogle(env);
    const failed = await callback(env, { code: 'bad-code', state: fresh.state, cookie: fresh.stateCookie });
    expect(failed.status).toBe(302);
    expect(failed.headers.get('location')).toBe(`${config.appBaseUrl}/sign-in?error=google_failed`);
    expect(failed.headers.getSetCookie().some((value) => value.startsWith(`${config.auth.customerCookieName}=`))).toBe(
      false,
    );
  });
});
