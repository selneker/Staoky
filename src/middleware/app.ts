import type { Context, MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { createDb } from '../db/client';
import { loadConfig, type AppConfig, type Env } from '../env';
import { AppError, isAppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { checkRateLimit } from '../lib/rate-limit';
import { authenticateAdmin, authenticateCustomer, isUniqueViolation } from '../services/auth.service';
import type { AdminIdentity, AppBindings, CustomerIdentity } from '../types';

const configCache = new WeakMap<object, AppConfig>();

export function resolveConfig(env: Env): AppConfig {
  const cached = configCache.get(env);
  if (cached) return cached;
  const config = loadConfig(env);
  configCache.set(env, config);
  return config;
}

export interface RequestContextVars {
  requestId: string;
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
    return c.json(
      { error: { code: 'CONFLICT', message: 'This record already exists', requestId } },
      409,
    );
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

function bearerToken(header: string | undefined): string {
  if (!header?.startsWith('Bearer ')) throw new AppError('UNAUTHENTICATED', 'Missing bearer token');
  const token = header.slice(7).trim();
  if (!token) throw new AppError('UNAUTHENTICATED', 'Missing bearer token');
  return token;
}

export const requireCustomer: MiddlewareHandler<AppBindings> = async (c, next) => {
  const token = bearerToken(c.req.header('Authorization'));
  const customer = await authenticateCustomer({ db: c.get('db'), config: c.get('config') }, token);
  c.set('customer', customer);
  c.header('Cache-Control', 'private, no-store');
  await next();
};

export const requireAdmin: MiddlewareHandler<AppBindings> = async (c, next) => {
  const token = bearerToken(c.req.header('Authorization'));
  const admin = await authenticateAdmin({ db: c.get('db'), config: c.get('config') }, token);
  c.set('admin', admin);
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

export function rateLimit(input: {
  name: string;
  limit: number;
  windowSeconds: number;
  key?: (c: Context<AppBindings>) => string;
}): MiddlewareHandler<AppBindings> {
  return async (c, next) => {
    const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'unknown';
    const key = `${input.name}:${input.key?.(c) ?? ip}`;
    const result = checkRateLimit(key, input.limit, input.windowSeconds);
    c.header('X-RateLimit-Limit', String(input.limit));
    c.header('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      c.header('Retry-After', String(result.retryAfterSeconds));
      throw new AppError('RATE_LIMITED', 'Too many requests, please slow down');
    }
    await next();
  };
}
