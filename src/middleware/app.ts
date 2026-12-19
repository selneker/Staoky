import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createDb } from '../db/client';
import { loadConfig, type AppConfig, type Env } from '../env';
import { AppError, isAppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { checkRateLimit, checkRateLimitKv, type RateLimitResult } from '../lib/rate-limit';
import { authenticateAdmin, authenticateCustomer, isUniqueViolation } from '../services/auth.service';
import type { AdminIdentity, AppBindings, CustomerIdentity, SessionScope } from '../types';

const configCache = new WeakMap<object, AppConfig>();

export function resolveConfig(env: Env): AppConfig {
  const cached = configCache.get(env);
  if (cached) return cached;
  const config = loadConfig(env);
  configCache.set(env, config);
  return config;
}

/** Injects config, database, request id, CORS and security headers. */
export const contextMiddleware: MiddlewareHandler<AppBindings> = async (c, next) => {
  const config = resolveConfig(c.env);
  const requestId = c.req.header('cf-ray') ?? crypto.randomUUID();
  c.set('requestId', requestId);
  c.set('config', config);
  c.set('db', createDb(config.databaseUrl));

  c.header('X-Request-Id', requestId);
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  if (config.isProduction) {
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  await next();
};

export function handleError(error: unknown, c: Context<AppBindings>): Response {
  const requestId = c.get('requestId');
  const config = c.get('config');

  if (isAppError(error)) {
    if (error.status >= 500) logger.error('request.app_error', { requestId, code: error.code, message: error.message });
    return c.json(
      { error: { code: error.code, message: error.message, details: error.details ?? undefined, requestId } },
      error.status as 400,
    );
  }

  if (isUniqueViolation(error)) {
    return c.json({ error: { code: 'CONFLICT', message: 'This record already exists', requestId } }, 409);
  }

  if (error instanceof HTTPException) {
    return c.json(
      { error: { code: error.status === 404 ? 'NOT_FOUND' : 'HTTP_ERROR', message: error.message, requestId } },
      error.status,
    );
  }

  logger.error('request.unhandled', {
    requestId,
    message: error instanceof Error ? error.message : String(error),
    stack: config?.isProduction ? undefined : error instanceof Error ? error.stack : undefined,
  });
  return c.json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred', requestId } }, 500);
}

export const notFoundHandler = (c: Context<AppBindings>) =>
  c.json({ error: { code: 'NOT_FOUND', message: 'Route not found', requestId: c.get('requestId') } }, 404);

/* ───────────────────────── session cookies ───────────────────────── */

export function sessionCookieName(config: AppConfig, scope: SessionScope): string {
  return scope === 'ADMIN' ? config.auth.adminCookieName : config.auth.customerCookieName;
}

export function setSessionCookie(c: Context<AppBindings>, scope: SessionScope, token: string, expiresAt: Date): void {
  const config = c.get('config');
  setCookie(c, sessionCookieName(config, scope), token, {
    httpOnly: true,
    secure: config.auth.cookieSecure,
    sameSite: 'Lax',
    path: '/',
    expires: expiresAt,
    ...(config.auth.cookieDomain ? { domain: config.auth.cookieDomain } : {}),
  });
}

export function clearSessionCookie(c: Context<AppBindings>, scope: SessionScope): void {
  const config = c.get('config');
  deleteCookie(c, sessionCookieName(config, scope), {
    path: '/',
    secure: config.auth.cookieSecure,
    ...(config.auth.cookieDomain ? { domain: config.auth.cookieDomain } : {}),
  });
}

/**
 * A session comes from the cookie (browser) or an `Authorization: Bearer` header
 * (API clients and tests). A cookie-authenticated write must come from an allowed
 * origin: SameSite=Lax plus this check is the CSRF defence (no tokens, no cookies
 * from foreign origins).
 */
export function readSession(c: Context<AppBindings>, scope: SessionScope): { token: string; fromCookie: boolean } {
  const header = c.req.header('Authorization');
  if (header !== undefined) {
    if (!header.startsWith('Bearer ')) throw new AppError('UNAUTHENTICATED', 'Missing bearer token');
    const token = header.slice(7).trim();
    if (!token) throw new AppError('UNAUTHENTICATED', 'Missing bearer token');
    return { token, fromCookie: false };
  }
  const token = getCookie(c, sessionCookieName(c.get('config'), scope));
  if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in to continue');
  return { token, fromCookie: true };
}

function assertSafeOrigin(c: Context<AppBindings>): void {
  const method = c.req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
  const origin = c.req.header('Origin') ?? c.req.header('Referer');
  if (!origin) throw new AppError('FORBIDDEN', 'Missing Origin header on a cookie-authenticated request');
  const allowed = c.get('config').corsOrigins;
  if (!allowed.some((entry) => origin === entry || origin.startsWith(`${entry}/`))) {
    throw new AppError('FORBIDDEN', 'This origin is not allowed to make authenticated requests');
  }
}

export const requireCustomer: MiddlewareHandler<AppBindings> = async (c, next) => {
  const { token, fromCookie } = readSession(c, 'CUSTOMER');
  if (fromCookie) assertSafeOrigin(c);
  const customer = await authenticateCustomer({ db: c.get('db'), config: c.get('config') }, token);
  c.set('customer', customer);
  c.set('customerSessionToken', token);
  c.header('Cache-Control', 'private, no-store');
  await next();
};

export const requireAdmin: MiddlewareHandler<AppBindings> = async (c, next) => {
  const { token, fromCookie } = readSession(c, 'ADMIN');
  if (fromCookie) assertSafeOrigin(c);
  const admin = await authenticateAdmin({ db: c.get('db'), config: c.get('config') }, token);
  c.set('admin', admin);
  c.set('adminSessionToken', token);
  c.header('Cache-Control', 'private, no-store');
  await next();
};

export function currentCustomer(c: Context<AppBindings>): CustomerIdentity {
  const customer = c.get('customer');
  if (!customer) throw new AppError('UNAUTHENTICATED', 'Authentication required');
  return customer;
}

export function currentAdmin(c: Context<AppBindings>): AdminIdentity {
  const admin = c.get('admin');
  if (!admin) throw new AppError('UNAUTHENTICATED', 'Authentication required');
  return admin;
}

/**
 * The customer session if the caller presents a valid one, null otherwise.
 * Public endpoints that only enrich their answer when signed in use this;
 * it never strands an anonymous visitor with a 401.
 */
export async function optionalCustomer(c: Context<AppBindings>): Promise<CustomerIdentity | null> {
  try {
    const { token } = readSession(c, 'CUSTOMER');
    return await authenticateCustomer({ db: c.get('db'), config: c.get('config') }, token);
  } catch {
    return null;
  }
}

export function rateLimit(input: {
  name: string;
  limit: number;
  windowSeconds: number;
  key?: (c: Context<AppBindings>) => string;
}): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'unknown';
    const key = `${input.name}:${input.key?.(c) ?? ip}`;
    let result: RateLimitResult = checkRateLimit(key, input.limit, input.windowSeconds);
    const kv = c.env.RATE_LIMIT_KV;
    if (kv) {
      try {
        const distributed = await checkRateLimitKv(kv, key, input.limit, input.windowSeconds);
        // Either layer can refuse; both must allow.
        if (!distributed.allowed) result = distributed;
      } catch (error) {
        // A KV outage must not take the API down: the in-memory layer still applies.
        logger.warn('rate_limit.kv_failed', {
          name: input.name,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    c.header('X-RateLimit-Limit', String(input.limit));
    c.header('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfterSeconds));
      throw new AppError('RATE_LIMITED', 'Too many requests, please slow down');
    }
    await next();
  };
}
