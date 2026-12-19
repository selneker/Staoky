import { eq, sql } from 'drizzle-orm';
import { customers } from '../db/schema';
import { base64UrlDecode, base64UrlEncode, hmacSha256Hex, timingSafeEqual, utf8 } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { fetchJson, recordOf, stringOf } from '../lib/http';
import { logger } from '../lib/logger';
import { isUniqueViolation, openCustomerSession, type AuthSession, type CustomerRow, type RequestMeta } from './auth.service';
import type { ServiceContext } from './context';
import type { CustomerIdentity } from '../types';

export const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
export const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

export const OAUTH_STATE_COOKIE = 'staoky_oauth_state';
export const OAUTH_STATE_PATH = '/v1/auth/google';
export const OAUTH_STATE_TTL_SECONDS = 600;

export interface GoogleIdentity {
  sub: string;
  email: string;
  name?: string;
}

interface GoogleJwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
}

interface JwksCache {
  url: string;
  fetchedAt: number;
  keys: Map<string, GoogleJwk>;
}

const JWKS_TTL_MS = 60 * 60 * 1000;
let jwksCache: JwksCache | null = null;

/** Tests only: forget the cached Google signing keys. */
export function resetGoogleJwksCache(): void {
  jwksCache = null;
}

/** Only same-site relative paths are allowed as a post-login destination. */
export function safeReturnTo(value: string | null | undefined): string {
  if (!value || value.length > 512) return '/account';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/account';
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/account';
  return value;
}

export function buildGoogleAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  authorizeUrl?: string;
}): string {
  const url = new URL(input.authorizeUrl ?? GOOGLE_AUTHORIZE_URL);
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', input.state);
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

/**
 * Signed, browser-bound OAuth state: the cookie carries the random state, the
 * validated return path and an expiry; HMAC with AUTH_PEPPER stops tampering.
 */
export async function createOAuthStateCookie(
  pepper: string,
  state: string,
  returnTo: string,
  now = Date.now(),
): Promise<string> {
  const payload = base64UrlEncode(
    utf8(JSON.stringify({ s: state, r: safeReturnTo(returnTo), e: now + OAUTH_STATE_TTL_SECONDS * 1000 })),
  );
  const signature = await hmacSha256Hex(pepper, payload);
  return `${payload}.${signature}`;
}

/** Returns the return path when the cookie is authentic, unexpired and matches `state`; null otherwise. */
export async function verifyOAuthStateCookie(
  pepper: string,
  cookieValue: string,
  state: string,
  now = Date.now(),
): Promise<string | null> {
  const dot = cookieValue.lastIndexOf('.');
  if (dot <= 0) return null;
  const payload = cookieValue.slice(0, dot);
  const signature = cookieValue.slice(dot + 1);
  const expected = await hmacSha256Hex(pepper, payload);
  if (!(await timingSafeEqual(signature, expected))) return null;

  let parsed: { s?: unknown; r?: unknown; e?: unknown };
  try {
    parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload))) as typeof parsed;
  } catch {
    return null;
  }
  if (typeof parsed.s !== 'string' || typeof parsed.r !== 'string' || typeof parsed.e !== 'number') return null;
  if (parsed.e <= now) return null;
  if (!(await timingSafeEqual(parsed.s, state))) return null;
  return safeReturnTo(parsed.r);
}

async function fetchGoogleKeys(jwksUrl: string, forceRefresh = false): Promise<Map<string, GoogleJwk>> {
  const now = Date.now();
  if (!forceRefresh && jwksCache && jwksCache.url === jwksUrl && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }

  let response: Awaited<ReturnType<typeof fetchJson>>;
  try {
    response = await fetchJson(jwksUrl, { timeoutMs: 5_000 });
  } catch {
    throw new AppError('UPSTREAM_ERROR', 'Google sign-in is temporarily unavailable');
  }
  const body = recordOf(response.body);
  const rawKeys = body && Array.isArray(body.keys) ? body.keys : [];
  const keys = new Map<string, GoogleJwk>();
  for (const entry of rawKeys) {
    const key = recordOf(entry);
    const kid = stringOf(key, 'kid');
    const kty = stringOf(key, 'kty');
    const n = stringOf(key, 'n');
    const e = stringOf(key, 'e');
    if (kid && kty === 'RSA' && n && e) keys.set(kid, { kid, kty, n, e });
  }
  if (response.status < 200 || response.status >= 300 || keys.size === 0) {
    throw new AppError('UPSTREAM_ERROR', 'Google sign-in is temporarily unavailable');
  }
  jwksCache = { url: jwksUrl, fetchedAt: now, keys };
  return keys;
}

function decodeJsonPart<T>(part: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlDecode(part))) as T;
}

/**
 * Verifies a Google ID token locally: RS256 signature against Google's published
 * JWKS, issuer, audience (= our client id), expiration and a verified email claim.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string,
  options: { now?: number; jwksUrl?: string } = {},
): Promise<GoogleIdentity> {
  const now = options.now ?? Date.now();
  const jwksUrl = options.jwksUrl ?? GOOGLE_JWKS_URL;
  const invalid = () => new AppError('UNAUTHENTICATED', 'Google sign-in failed');
  const parts = idToken.split('.');
  if (parts.length !== 3) throw invalid();
  const [headerPart, payloadPart, signaturePart] = parts as [string, string, string];

  let header: { alg?: unknown; kid?: unknown };
  try {
    header = decodeJsonPart(headerPart);
  } catch {
    throw invalid();
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw invalid();

  let keys = await fetchGoogleKeys(jwksUrl);
  let jwk = keys.get(header.kid);
  if (!jwk) {
    keys = await fetchGoogleKeys(jwksUrl, true);
    jwk = keys.get(header.kid);
  }
  if (!jwk) throw invalid();

  let verified = false;
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256' },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      base64UrlDecode(signaturePart) as BufferSource,
      utf8(`${headerPart}.${payloadPart}`) as BufferSource,
    );
  } catch {
    verified = false;
  }
  if (!verified) throw invalid();

  let payload: Record<string, unknown>;
  try {
    payload = decodeJsonPart<Record<string, unknown>>(payloadPart);
  } catch {
    throw invalid();
  }

  const issuer = payload.iss;
  if (typeof issuer !== 'string' || !GOOGLE_ISSUERS.includes(issuer)) throw invalid();

  const audience = payload.aud;
  const audienceOk =
    audience === clientId || (Array.isArray(audience) && audience.some((entry) => entry === clientId));
  if (!audienceOk) throw invalid();

  const exp = payload.exp;
  if (typeof exp !== 'number' || exp * 1000 <= now) throw invalid();
  const iat = payload.iat;
  if (typeof iat === 'number' && iat * 1000 > now + 5 * 60 * 1000) throw invalid();

  if (payload.email_verified !== true) throw invalid();
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!email || !sub) throw invalid();

  return { sub, email, name: typeof payload.name === 'string' ? payload.name.slice(0, 200) : undefined };
}

/** Exchanges the authorization code for an ID token using the client secret. */
export async function exchangeGoogleCode(
  google: { clientId: string; clientSecret: string; redirectUri: string; tokenUrl?: string },
  code: string,
): Promise<string> {
  let response: Awaited<ReturnType<typeof fetchJson>>;
  try {
    response = await fetchJson(google.tokenUrl ?? GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: google.clientId,
        client_secret: google.clientSecret,
        redirect_uri: google.redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
      timeoutMs: 10_000,
    });
  } catch {
    throw new AppError('UPSTREAM_ERROR', 'Google sign-in is temporarily unavailable');
  }
  const body = recordOf(response.body);
  const idToken = stringOf(body, 'id_token');
  if (response.status < 200 || response.status >= 300 || !idToken) {
    logger.warn('auth.google_token_exchange_failed', {
      status: response.status,
      error: stringOf(body, 'error') ?? 'unknown',
    });
    throw new AppError('UNAUTHENTICATED', 'Google sign-in failed');
  }
  return idToken;
}

/**
 * Links or creates the customer for a verified Google identity and opens a session.
 *
 * - Existing `google_sub` wins: the Google account's own identity.
 * - Otherwise the verified email is matched to an existing customer and linked;
 *   an account already linked to another Google id is never re-linked.
 * - No customer with that email: a new verified account is created.
 */
export async function completeGoogleSignIn(
  ctx: ServiceContext,
  identity: GoogleIdentity,
  meta: RequestMeta,
): Promise<{ session: AuthSession; customer: CustomerIdentity }> {
  const now = new Date();
  const email = identity.email.trim().toLowerCase();

  const [bySub] = await ctx.db.select().from(customers).where(eq(customers.googleSub, identity.sub)).limit(1);
  let customer: CustomerRow | undefined = bySub;

  if (customer) {
    if (customer.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');
    [customer] = await ctx.db
      .update(customers)
      .set({ emailVerifiedAt: customer.emailVerifiedAt ?? now, lastLoginAt: now, updatedAt: now })
      .where(eq(customers.id, customer.id))
      .returning();
  } else {
    const [byEmail] = await ctx.db
      .select()
      .from(customers)
      .where(sql`lower(${customers.email}) = ${email}`)
      .limit(1);
    if (byEmail) {
      if (byEmail.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');
      if (byEmail.googleSub && byEmail.googleSub !== identity.sub) {
        throw new AppError('CONFLICT', 'This email is already linked to another Google account');
      }
      [customer] = await ctx.db
        .update(customers)
        .set({
          googleSub: identity.sub,
          emailVerifiedAt: byEmail.emailVerifiedAt ?? now,
          lastLoginAt: now,
          updatedAt: now,
        })
        .where(eq(customers.id, byEmail.id))
        .returning();
    } else {
      try {
        [customer] = await ctx.db
          .insert(customers)
          .values({
            email,
            googleSub: identity.sub,
            fullName: identity.name ?? null,
            emailVerifiedAt: now,
            lastLoginAt: now,
          })
          .returning();
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        // A concurrent sign-in created or linked the row first: resolve it once.
        const [racedBySub] = await ctx.db
          .select()
          .from(customers)
          .where(eq(customers.googleSub, identity.sub))
          .limit(1);
        const [racedByEmail] = racedBySub
          ? [undefined]
          : await ctx.db
              .select()
              .from(customers)
              .where(sql`lower(${customers.email}) = ${email}`)
              .limit(1);
        if (racedBySub) {
          customer = racedBySub;
        } else if (racedByEmail) {
          if (racedByEmail.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');
          if (racedByEmail.googleSub && racedByEmail.googleSub !== identity.sub) {
            throw new AppError('CONFLICT', 'This email is already linked to another Google account');
          }
          [customer] = await ctx.db
            .update(customers)
            .set({ googleSub: identity.sub, emailVerifiedAt: racedByEmail.emailVerifiedAt ?? now, lastLoginAt: now, updatedAt: now })
            .where(eq(customers.id, racedByEmail.id))
            .returning();
        }
      }
    }
  }

  if (!customer) throw new AppError('INTERNAL_ERROR', 'Could not load the account');
  if (customer.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');
  return openCustomerSession(ctx, customer, meta, 'GOOGLE');
}
