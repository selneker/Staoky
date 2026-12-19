import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { base64UrlEncode, utf8 } from '../../src/lib/crypto';
import {
  GOOGLE_AUTHORIZE_URL,
  buildGoogleAuthorizeUrl,
  createOAuthStateCookie,
  exchangeGoogleCode,
  resetGoogleJwksCache,
  safeReturnTo,
  verifyGoogleIdToken,
  verifyOAuthStateCookie,
} from '../../src/services/google-auth.service';

const PEPPER = 'x'.repeat(40);
const CLIENT_ID = 'client-id.apps.googleusercontent.com';

interface SigningKey {
  kid: string;
  privateKey: CryptoKey;
  publicJwk: JsonWebKey;
}

function base64UrlJson(value: unknown): string {
  return base64UrlEncode(utf8(JSON.stringify(value)));
}

async function makeKey(kid = 'key-1'): Promise<SigningKey> {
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
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return { kid, privateKey: pair.privateKey, publicJwk };
}

async function signJwt(key: SigningKey, payload: Record<string, unknown>, header: Record<string, unknown> = {}) {
  const head = base64UrlJson({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...header });
  const body = base64UrlJson(payload);
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key.privateKey,
    utf8(`${head}.${body}`) as BufferSource,
  );
  return `${head}.${body}.${base64UrlEncode(new Uint8Array(signature))}`;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function keysBody(...keys: SigningKey[]) {
  return { keys: keys.map((key) => ({ ...key.publicJwk, kid: key.kid, alg: 'RS256', use: 'sig' })) };
}

function validPayload(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'google-sub-1',
    email: 'Player@Example.test',
    email_verified: true,
    name: 'Player One',
    iat: now - 10,
    exp: now + 3600,
    ...overrides,
  };
}

beforeEach(() => {
  resetGoogleJwksCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetGoogleJwksCache();
});

describe('Google return paths', () => {
  it('keeps same-site relative paths and falls back to the account page', () => {
    expect(safeReturnTo('/account/orders')).toBe('/account/orders');
    expect(safeReturnTo('/games?page=2')).toBe('/games?page=2');
    expect(safeReturnTo(undefined)).toBe('/account');
    expect(safeReturnTo('')).toBe('/account');
    expect(safeReturnTo('https://evil.example/account')).toBe('/account');
    expect(safeReturnTo('//evil.example')).toBe('/account');
    expect(safeReturnTo('/\\evil.example')).toBe('/account');
    expect(safeReturnTo('/account\nSet-Cookie: x=1')).toBe('/account');
    expect(safeReturnTo(`/${'a'.repeat(600)}`)).toBe('/account');
  });
});

describe('OAuth state cookie', () => {
  it('round-trips an authentic, unexpired state and return path', async () => {
    const now = 1_700_000_000_000;
    const cookie = await createOAuthStateCookie(PEPPER, 'state-value', '/orders/1', now);
    await expect(verifyOAuthStateCookie(PEPPER, cookie, 'state-value', now + 1_000)).resolves.toBe('/orders/1');
  });

  it('rejects tampering, another state, an expired cookie and a different pepper', async () => {
    const now = 1_700_000_000_000;
    const cookie = await createOAuthStateCookie(PEPPER, 'state-value', 'https://evil.example', now);

    await expect(verifyOAuthStateCookie(PEPPER, cookie, 'other-state', now)).resolves.toBeNull();
    await expect(
      verifyOAuthStateCookie(PEPPER, cookie, 'state-value', now + 601_000),
    ).resolves.toBeNull();
    await expect(verifyOAuthStateCookie('y'.repeat(40), cookie, 'state-value', now)).resolves.toBeNull();

    const [payload, signature] = cookie.split('.');
    const forged = base64UrlJson({ s: 'state-value', r: '/admin', e: now + 600_000 });
    await expect(
      verifyOAuthStateCookie(PEPPER, `${forged}.${signature}`, 'state-value', now),
    ).resolves.toBeNull();
    expect(payload).toBeTruthy();

    // The unsafe return path was sanitized before signing.
    await expect(verifyOAuthStateCookie(PEPPER, cookie, 'state-value', now)).resolves.toBe('/account');
  });
});

describe('Google authorize URL', () => {
  it('requests an authorization code with the configured client and redirect', () => {
    const url = new URL(
      buildGoogleAuthorizeUrl({
        clientId: CLIENT_ID,
        redirectUri: 'https://api.staoky.fondeo.store/v1/auth/google/callback',
        state: 'abc',
      }),
    );
    expect(url.origin + url.pathname).toBe(GOOGLE_AUTHORIZE_URL);
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://api.staoky.fondeo.store/v1/auth/google/callback',
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('openid email profile');
    expect(url.searchParams.get('state')).toBe('abc');
    expect(url.searchParams.get('prompt')).toBe('select_account');
  });
});

describe('Google ID token validation', () => {
  it('accepts a correctly signed token and normalizes the email', async () => {
    const key = await makeKey();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(keysBody(key))),
    );
    const idToken = await signJwt(key, validPayload());

    const identity = await verifyGoogleIdToken(idToken, CLIENT_ID);
    expect(identity).toEqual({
      sub: 'google-sub-1',
      email: 'player@example.test',
      name: 'Player One',
    });
    const calls = (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(String(calls[0]?.[0])).toBe('https://www.googleapis.com/oauth2/v3/certs');
  });

  it('rejects a bad signature, wrong audience, wrong issuer, expiry and unverified email', async () => {
    const key = await makeKey();
    const other = await makeKey('key-2');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(keysBody(key))),
    );

    const badSignature = await signJwt(other, validPayload());
    await expect(verifyGoogleIdToken(badSignature, CLIENT_ID)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });

    const wrongAudience = await signJwt(key, validPayload({ aud: 'someone-else' }));
    await expect(verifyGoogleIdToken(wrongAudience, CLIENT_ID)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });

    const wrongIssuer = await signJwt(key, validPayload({ iss: 'https://evil.example' }));
    await expect(verifyGoogleIdToken(wrongIssuer, CLIENT_ID)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });

    const expired = await signJwt(key, validPayload({ exp: Math.floor(Date.now() / 1000) - 1 }));
    await expect(verifyGoogleIdToken(expired, CLIENT_ID)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    const unverified = await signJwt(key, validPayload({ email_verified: false }));
    await expect(verifyGoogleIdToken(unverified, CLIENT_ID)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });

    const noEmail = await signJwt(key, validPayload({ email: '' }));
    await expect(verifyGoogleIdToken(noEmail, CLIENT_ID)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('refuses an unsigned or non-RS256 token before fetching keys', async () => {
    const fetchMock = vi.fn(async () => json({ keys: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const header = base64UrlJson({ alg: 'none', kid: 'key-1' });
    const body = base64UrlJson(validPayload());

    await expect(verifyGoogleIdToken(`${header}.${body}.`, CLIENT_ID)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a JWKS outage as an upstream error, not as invalid credentials', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'down' }, 503)),
    );
    const key = await makeKey();
    const idToken = await signJwt(key, validPayload());
    await expect(verifyGoogleIdToken(idToken, CLIENT_ID)).rejects.toMatchObject({ code: 'UPSTREAM_ERROR' });
  });
});

describe('Google code exchange', () => {
  it('sends the code and client secret only to the token endpoint and returns the id_token', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        return json({ id_token: 'header.payload.signature' });
      }),
    );

    const token = await exchangeGoogleCode(
      {
        clientId: CLIENT_ID,
        clientSecret: 'secret-value',
        redirectUri: 'http://localhost:8787/v1/auth/google/callback',
      },
      'auth-code',
    );
    expect(token).toBe('header.payload.signature');
    expect(calls[0]?.url).toBe('https://oauth2.googleapis.com/token');
    const params = new URLSearchParams(String(calls[0]?.init?.body));
    expect(params.get('code')).toBe('auth-code');
    expect(params.get('client_id')).toBe(CLIENT_ID);
    expect(params.get('client_secret')).toBe('secret-value');
    expect(params.get('grant_type')).toBe('authorization_code');
  });

  it('maps a rejected code to an authentication error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'invalid_grant' }, 400)),
    );
    await expect(
      exchangeGoogleCode({ clientId: CLIENT_ID, clientSecret: 's', redirectUri: 'http://localhost/cb' }, 'bad'),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
