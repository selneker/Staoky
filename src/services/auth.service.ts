import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { adminUsers, authTokens, customers, sessions } from '../db/schema';
import { decryptSecret, hashPassword, randomToken, sha256Hex, verifyPassword } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { signAccessToken, verifyAccessToken } from '../lib/jwt';
import { isMalagasyMobile, normalizeMsisdn } from '../lib/phone';
import { verifyTotp } from '../lib/totp';
import type { ServiceContext } from './context';
import type { AdminIdentity, CustomerIdentity } from '../types';

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: Date;
  refreshTokenExpiresAt: Date;
}

export interface RequestMeta {
  userAgent?: string | null;
  ip?: string | null;
}

const ADMIN_AUDIENCE = 'admin' as const;
const CUSTOMER_AUDIENCE = 'customer' as const;

export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current === 'object' && current !== null) {
      const code = (current as { code?: unknown }).code;
      if (code === '23505' || code === '23505'.toString()) return true;
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  return false;
}

export async function registerCustomer(
  ctx: ServiceContext,
  input: { email: string; password: string; fullName: string; phone: string },
  meta: RequestMeta,
): Promise<{ customer: CustomerIdentity; tokens: SessionTokens }> {
  const email = input.email.trim().toLowerCase();
  const phone = normalizeMsisdn(input.phone);
  if (!phone || !isMalagasyMobile(phone)) {
    throw new AppError('VALIDATION_ERROR', 'A valid Malagasy mobile number is required');
  }
  assertPasswordPolicy(ctx, input.password);

  const [existing] = await ctx.db
    .select({ id: customers.id, email: customers.email, phone: customers.phone })
    .from(customers)
    .where(sql`lower(${customers.email}) = ${email} or ${customers.phone} = ${phone}`)
    .limit(1);
  if (existing) {
    throw new AppError('CONFLICT', 'An account already exists with this email or phone number');
  }

  const passwordHash = await hashPassword(input.password);
  let created;
  try {
    [created] = await ctx.db
      .insert(customers)
      .values({ email, phone, fullName: input.fullName.trim(), passwordHash })
      .returning();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError('CONFLICT', 'An account already exists with this email or phone number');
    }
    throw error;
  }
  if (!created) throw new AppError('INTERNAL_ERROR', 'Could not create the account');

  const tokens = await issueSession(ctx, 'CUSTOMER', created.id, meta);
  return {
    customer: { id: created.id, email: created.email, phone: created.phone, fullName: created.fullName, status: created.status },
    tokens,
  };
}

export async function loginCustomer(
  ctx: ServiceContext,
  input: { email: string; password: string },
  meta: RequestMeta,
): Promise<{ customer: CustomerIdentity; tokens: SessionTokens }> {
  const email = input.email.trim().toLowerCase();
  const [customer] = await ctx.db.select().from(customers).where(sql`lower(${customers.email}) = ${email}`).limit(1);

  // Always run a hash comparison so a missing account and a wrong password look alike.
  const stored = customer?.passwordHash ?? 'pbkdf2-sha256$310000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const valid = await verifyPassword(input.password, stored);
  if (!customer || !valid) throw new AppError('UNAUTHENTICATED', 'Invalid email or password');
  if (customer.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');

  await ctx.db.update(customers).set({ lastLoginAt: new Date() }).where(eq(customers.id, customer.id));
  const tokens = await issueSession(ctx, 'CUSTOMER', customer.id, meta);
  return {
    customer: { id: customer.id, email: customer.email, phone: customer.phone, fullName: customer.fullName, status: customer.status },
    tokens,
  };
}

export async function adminLogin(
  ctx: ServiceContext,
  input: { email: string; password: string; totpCode?: string },
  meta: RequestMeta,
): Promise<{ admin: AdminIdentity; tokens: SessionTokens }> {
  const email = input.email.trim().toLowerCase();
  const [admin] = await ctx.db.select().from(adminUsers).where(sql`lower(${adminUsers.email}) = ${email}`).limit(1);
  const valid = admin ? await verifyPassword(input.password, admin.passwordHash) : false;
  if (!admin || !valid) throw new AppError('UNAUTHENTICATED', 'Invalid email or password');
  if (admin.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This administrator account is disabled');

  if (admin.totpSecret && admin.totpConfirmedAt) {
    if (!input.totpCode) throw new AppError('UNAUTHENTICATED', 'A two-factor code is required');
    if (!ctx.config.authEncryptionKey) {
      throw new AppError('INTERNAL_ERROR', 'AUTH_ENCRYPTION_KEY is missing: cannot verify two-factor codes');
    }
    const secret = await decryptSecret(admin.totpSecret, ctx.config.authEncryptionKey);
    if (!(await verifyTotp(secret, input.totpCode))) {
      throw new AppError('UNAUTHENTICATED', 'Invalid two-factor code');
    }
  }

  await ctx.db.update(adminUsers).set({ lastLoginAt: new Date() }).where(eq(adminUsers.id, admin.id));
  const tokens = await issueSession(ctx, 'ADMIN', admin.id, meta);
  return { admin: { id: admin.id, email: admin.email }, tokens };
}

export async function issueSession(
  ctx: ServiceContext,
  subjectType: 'CUSTOMER' | 'ADMIN',
  subjectId: string,
  meta: RequestMeta,
): Promise<SessionTokens> {
  const now = Date.now();
  const ttlMinutes = subjectType === 'ADMIN' ? ctx.config.adminAccessTtlMinutes : ctx.config.customerAccessTtlMinutes;
  const refreshToken = randomToken(32);
  const refreshTokenExpiresAt = new Date(now + ctx.config.sessionTtlDays * 86_400_000);

  await ctx.db.insert(sessions).values({
    subjectType,
    subjectId,
    refreshHash: await sha256Hex(refreshToken),
    expiresAt: refreshTokenExpiresAt,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    ip: meta.ip ?? null,
    lastUsedAt: new Date(now),
  });

  const { token, expiresAt } = await signAccessToken({
    subject: subjectId,
    audience: subjectType === 'ADMIN' ? ADMIN_AUDIENCE : CUSTOMER_AUDIENCE,
    secret: ctx.config.jwtSecret,
    ttlSeconds: ttlMinutes * 60,
  });

  return { accessToken: token, refreshToken, accessTokenExpiresAt: expiresAt, refreshTokenExpiresAt };
}

export async function refreshSession(ctx: ServiceContext, refreshToken: string): Promise<SessionTokens> {
  const hash = await sha256Hex(refreshToken);
  const [row] = await ctx.db.select().from(sessions).where(eq(sessions.refreshHash, hash)).limit(1);
  if (!row || row.revokedAt || row.expiresAt <= new Date()) {
    throw new AppError('UNAUTHENTICATED', 'Refresh token is invalid or expired');
  }

  const nextRefresh = randomToken(32);
  const rotated = await ctx.db
    .update(sessions)
    .set({ refreshHash: await sha256Hex(nextRefresh), lastUsedAt: new Date() })
    .where(and(eq(sessions.id, row.id), eq(sessions.refreshHash, hash)))
    .returning({ id: sessions.id });
  if (rotated.length === 0) throw new AppError('UNAUTHENTICATED', 'Refresh token was already used');

  const ttlMinutes = row.subjectType === 'ADMIN' ? ctx.config.adminAccessTtlMinutes : ctx.config.customerAccessTtlMinutes;
  const { token, expiresAt } = await signAccessToken({
    subject: row.subjectId,
    audience: row.subjectType === 'ADMIN' ? ADMIN_AUDIENCE : CUSTOMER_AUDIENCE,
    secret: ctx.config.jwtSecret,
    ttlSeconds: ttlMinutes * 60,
  });

  return {
    accessToken: token,
    refreshToken: nextRefresh,
    accessTokenExpiresAt: expiresAt,
    refreshTokenExpiresAt: row.expiresAt,
  };
}

export async function revokeSession(ctx: ServiceContext, refreshToken: string): Promise<void> {
  const hash = await sha256Hex(refreshToken);
  await ctx.db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.refreshHash, hash));
}

export async function revokeAllSessions(ctx: ServiceContext, subjectType: 'CUSTOMER' | 'ADMIN', subjectId: string): Promise<void> {
  await ctx.db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.subjectType, subjectType), eq(sessions.subjectId, subjectId), isNull(sessions.revokedAt)));
}

export async function authenticateCustomer(ctx: ServiceContext, accessToken: string): Promise<CustomerIdentity> {
  const claims = await verifyAccessToken(accessToken, ctx.config.jwtSecret, CUSTOMER_AUDIENCE);
  const [customer] = await ctx.db
    .select({
      id: customers.id,
      email: customers.email,
      phone: customers.phone,
      fullName: customers.fullName,
      status: customers.status,
    })
    .from(customers)
    .where(eq(customers.id, claims.sub))
    .limit(1);
  if (!customer) throw new AppError('UNAUTHENTICATED', 'Account not found');
  if (customer.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');
  return customer;
}

export async function authenticateAdmin(ctx: ServiceContext, accessToken: string): Promise<AdminIdentity> {
  const claims = await verifyAccessToken(accessToken, ctx.config.jwtSecret, ADMIN_AUDIENCE);
  const [admin] = await ctx.db
    .select({ id: adminUsers.id, email: adminUsers.email, status: adminUsers.status })
    .from(adminUsers)
    .where(eq(adminUsers.id, claims.sub))
    .limit(1);
  if (!admin || admin.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Administrator not found or disabled');
  return { id: admin.id, email: admin.email };
}

/** One-shot token for email verification and password reset. */
export async function createAuthToken(
  db: Db,
  customerId: string,
  kind: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
  ttlMinutes: number,
): Promise<string> {
  const token = randomToken(32);
  await db.insert(authTokens).values({
    customerId,
    kind,
    tokenHash: await sha256Hex(token),
    expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
  });
  return token;
}

export async function consumeAuthToken(
  db: Db,
  kind: 'EMAIL_VERIFY' | 'PASSWORD_RESET',
  token: string,
): Promise<string> {
  const hash = await sha256Hex(token);
  const [row] = await db
    .select()
    .from(authTokens)
    .where(and(eq(authTokens.tokenHash, hash), eq(authTokens.kind, kind), isNull(authTokens.usedAt), gt(authTokens.expiresAt, new Date())))
    .limit(1);
  if (!row) throw new AppError('VALIDATION_ERROR', 'This link is invalid or has expired');

  const used = await db
    .update(authTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(authTokens.id, row.id), isNull(authTokens.usedAt)))
    .returning({ id: authTokens.id });
  if (used.length === 0) throw new AppError('VALIDATION_ERROR', 'This link was already used');
  return row.customerId;
}

export async function resetPassword(ctx: ServiceContext, token: string, password: string): Promise<void> {
  assertPasswordPolicy(ctx, password);
  const customerId = await consumeAuthToken(ctx.db, 'PASSWORD_RESET', token);
  await ctx.db
    .update(customers)
    .set({ passwordHash: await hashPassword(password), updatedAt: new Date() })
    .where(eq(customers.id, customerId));
  await revokeAllSessions(ctx, 'CUSTOMER', customerId);
}

export async function verifyEmail(ctx: ServiceContext, token: string): Promise<void> {
  const customerId = await consumeAuthToken(ctx.db, 'EMAIL_VERIFY', token);
  await ctx.db
    .update(customers)
    .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(customers.id, customerId), isNull(customers.emailVerifiedAt)));
}

export function assertPasswordPolicy(ctx: ServiceContext, password: string): void {
  if (password.length < ctx.config.minPasswordLength) {
    throw new AppError('VALIDATION_ERROR', `Password must be at least ${ctx.config.minPasswordLength} characters`);
  }
  if (password.length > 200) throw new AppError('VALIDATION_ERROR', 'Password is too long');
}
