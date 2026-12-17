import { and, desc, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import { adminUsers, authChallenges, customers, sessions } from '../db/schema';
import { hmacSha256Hex, randomDigits, randomToken, sha256Hex, timingSafeEqual } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import { logger } from '../lib/logger';
import { audit } from './audit.service';
import { sendMail } from './mail.service';
import type { ServiceContext } from './context';
import type { AdminIdentity, CustomerIdentity } from '../types';

export type AuthPurpose = 'CUSTOMER' | 'ADMIN';
export type AuthMethod = 'OTP' | 'MAGIC_LINK';

export interface RequestMeta {
  userAgent?: string | null;
  ip?: string | null;
  requestId?: string | null;
}

export interface AuthSession {
  token: string;
  expiresAt: Date;
  subjectType: AuthPurpose;
}

export type AuthResult =
  | { subjectType: 'CUSTOMER'; session: AuthSession; customer: CustomerIdentity }
  | { subjectType: 'ADMIN'; session: AuthSession; admin: AdminIdentity };

export interface ChallengeResult {
  accepted: true;
  method: AuthMethod;
  expiresAt: Date;
}

const OTP_LENGTH = 6;
const CHALLENGE_RETENTION_DAYS = 7;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function maskEmail(value: string): string {
  const [local, domain] = value.split('@');
  if (!local || !domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current === 'object' && current !== null) {
      const code = (current as { code?: unknown }).code;
      if (code === '23505') return true;
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  return false;
}

/** Keyed hash: the OTP is bound to its challenge so hashes are not reusable. */
function otpHash(pepper: string, challengeId: string, code: string): Promise<string> {
  return hmacSha256Hex(pepper, `${challengeId}:${code}`);
}

/**
 * Creates an OTP or magic-link challenge and mails it. The answer never varies
 * with the existence of an account, so it cannot be used to enumerate customers.
 */
export async function requestChallenge(
  ctx: ServiceContext,
  input: { email: string; method: AuthMethod; purpose: AuthPurpose },
  meta: RequestMeta,
): Promise<ChallengeResult> {
  const email = normalizeEmail(input.email);
  const { auth } = ctx.config;
  const ttlSeconds = input.method === 'OTP' ? auth.otpTtlSeconds : auth.magicLinkTtlSeconds;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1_000);
  const result: ChallengeResult = { accepted: true, method: input.method, expiresAt };
  const now = new Date();

  // The administrator is a single, explicitly configured address.
  if (input.purpose === 'ADMIN' && email !== auth.adminEmail) {
    logger.warn('auth.admin_request_refused', { email: maskEmail(email) });
    await audit(ctx.db, {
      actorType: 'SYSTEM',
      action: 'auth.admin_request_refused',
      targetType: 'admin',
      metadata: { email: maskEmail(email) },
      ip: meta.ip ?? null,
      requestId: meta.requestId ?? null,
    });
    return result;
  }

  // Per-email cap: an attacker cannot use us to mail-bomb an address.
  const windowStart = new Date(now.getTime() - auth.challengeWindowMinutes * 60_000);
  const [recent] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(authChallenges)
    .where(and(eq(authChallenges.email, email), gt(authChallenges.createdAt, windowStart)));
  if ((recent?.count ?? 0) >= auth.challengeLimit) {
    logger.warn('auth.challenge_throttled', { purpose: input.purpose });
    return result;
  }

  if (input.purpose === 'CUSTOMER') {
    const [existing] = await ctx.db
      .select({ status: customers.status })
      .from(customers)
      .where(sql`lower(${customers.email}) = ${email}`)
      .limit(1);
    if (existing && existing.status !== 'ACTIVE') return result;
  }

  // Only the newest challenge of a kind stays usable.
  await ctx.db
    .update(authChallenges)
    .set({ consumedAt: now })
    .where(
      and(
        eq(authChallenges.email, email),
        eq(authChallenges.purpose, input.purpose),
        eq(authChallenges.method, input.method),
        isNull(authChallenges.consumedAt),
      ),
    );

  const id = newId();
  const code = input.method === 'OTP' ? randomDigits(OTP_LENGTH) : null;
  const token = input.method === 'MAGIC_LINK' ? randomToken(32) : null;

  await ctx.db.insert(authChallenges).values({
    id,
    email,
    purpose: input.purpose,
    method: input.method,
    codeHash: code ? await otpHash(auth.pepper, id, code) : null,
    tokenHash: token ? await sha256Hex(token) : null,
    maxAttempts: auth.otpMaxAttempts,
    expiresAt,
    requestedIp: meta.ip ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });

  const minutes = Math.round(ttlSeconds / 60);
  try {
    await sendMail(ctx.config, {
      to: email,
      subject: input.method === 'OTP' ? 'Your Staoky sign-in code' : 'Your Staoky sign-in link',
      text:
        input.method === 'OTP'
          ? `Your Staoky sign-in code is ${code}.\n\nIt expires in ${minutes} minutes and can be used once.\nIf you did not ask for it, ignore this message.`
          : `Open this link to sign in to Staoky:\n\n${ctx.config.appBaseUrl}/auth/magic?token=${token}\n\nIt expires in ${minutes} minutes and can be used once.\nIf you did not ask for it, ignore this message.`,
    });
  } catch (error) {
    // Email is never on the critical path; the challenge simply stays unused.
    logger.error('auth.mail_failed', {
      purpose: input.purpose,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  await audit(ctx.db, {
    actorType: 'SYSTEM',
    action: 'auth.challenge_requested',
    targetType: input.purpose === 'ADMIN' ? 'admin' : 'customer',
    targetId: id,
    metadata: { method: input.method, purpose: input.purpose },
    ip: meta.ip ?? null,
    requestId: meta.requestId ?? null,
  });

  return result;
}

export async function verifyOtp(
  ctx: ServiceContext,
  input: { email: string; code: string; purpose: AuthPurpose },
  meta: RequestMeta,
): Promise<AuthResult> {
  const email = normalizeEmail(input.email);
  const now = new Date();
  const [challenge] = await ctx.db
    .select()
    .from(authChallenges)
    .where(
      and(
        eq(authChallenges.email, email),
        eq(authChallenges.purpose, input.purpose),
        eq(authChallenges.method, 'OTP'),
        isNull(authChallenges.consumedAt),
        gt(authChallenges.expiresAt, now),
      ),
    )
    .orderBy(desc(authChallenges.createdAt))
    .limit(1);

  const invalid = new AppError('UNAUTHENTICATED', 'This code is invalid or has expired');
  if (!challenge || challenge.attempts >= challenge.maxAttempts) {
    if (challenge) await closeChallenge(ctx, challenge.id);
    throw invalid;
  }

  const expected = await otpHash(ctx.config.auth.pepper, challenge.id, input.code);
  if (!challenge.codeHash || !(await timingSafeEqual(expected, challenge.codeHash))) {
    const exhausted = challenge.attempts + 1 >= challenge.maxAttempts;
    await ctx.db
      .update(authChallenges)
      .set({ attempts: sql`${authChallenges.attempts} + 1`, ...(exhausted ? { consumedAt: now } : {}) })
      .where(eq(authChallenges.id, challenge.id));
    await audit(ctx.db, {
      actorType: 'SYSTEM',
      action: 'auth.otp_failed',
      targetType: 'customer',
      targetId: challenge.id,
      metadata: { purpose: input.purpose, attempts: challenge.attempts + 1, exhausted },
      ip: meta.ip ?? null,
      requestId: meta.requestId ?? null,
    });
    throw invalid;
  }

  if (!(await consumeChallenge(ctx, challenge.id))) throw invalid;
  return completeAuth(ctx, { email, purpose: input.purpose }, meta, 'OTP');
}

export async function verifyMagicLink(
  ctx: ServiceContext,
  input: { token: string; purpose: AuthPurpose },
  meta: RequestMeta,
): Promise<AuthResult> {
  const now = new Date();
  const [challenge] = await ctx.db
    .select()
    .from(authChallenges)
    .where(
      and(
        eq(authChallenges.tokenHash, await sha256Hex(input.token)),
        eq(authChallenges.method, 'MAGIC_LINK'),
        eq(authChallenges.purpose, input.purpose),
        isNull(authChallenges.consumedAt),
        gt(authChallenges.expiresAt, now),
      ),
    )
    .limit(1);
  if (!challenge) throw new AppError('UNAUTHENTICATED', 'This link is invalid or has expired');
  if (!(await consumeChallenge(ctx, challenge.id))) {
    throw new AppError('UNAUTHENTICATED', 'This link was already used');
  }
  return completeAuth(ctx, { email: challenge.email, purpose: challenge.purpose }, meta, 'MAGIC_LINK');
}

async function closeChallenge(ctx: ServiceContext, id: string): Promise<void> {
  await ctx.db.update(authChallenges).set({ consumedAt: new Date() }).where(eq(authChallenges.id, id));
}

/** Single-use guarantee: only the first caller flips `consumed_at`. */
async function consumeChallenge(ctx: ServiceContext, id: string): Promise<boolean> {
  const consumed = await ctx.db
    .update(authChallenges)
    .set({ consumedAt: new Date() })
    .where(and(eq(authChallenges.id, id), isNull(authChallenges.consumedAt)))
    .returning({ id: authChallenges.id });
  return consumed.length > 0;
}

async function completeAuth(
  ctx: ServiceContext,
  input: { email: string; purpose: AuthPurpose },
  meta: RequestMeta,
  method: AuthMethod,
): Promise<AuthResult> {
  const now = new Date();

  if (input.purpose === 'ADMIN') {
    if (input.email !== ctx.config.auth.adminEmail) {
      throw new AppError('FORBIDDEN', 'This address is not the administrator account');
    }
    let [admin] = await ctx.db
      .select()
      .from(adminUsers)
      .where(sql`lower(${adminUsers.email}) = ${input.email}`)
      .limit(1);
    if (!admin) {
      try {
        [admin] = await ctx.db.insert(adminUsers).values({ email: input.email }).returning();
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        [admin] = await ctx.db
          .select()
          .from(adminUsers)
          .where(sql`lower(${adminUsers.email}) = ${input.email}`)
          .limit(1);
      }
    }
    if (!admin) throw new AppError('INTERNAL_ERROR', 'Could not load the administrator account');
    if (admin.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This administrator account is disabled');

    await ctx.db.update(adminUsers).set({ lastLoginAt: now, updatedAt: now }).where(eq(adminUsers.id, admin.id));
    const session = await createSession(ctx, 'ADMIN', admin.id, meta);
    await audit(ctx.db, {
      actorType: 'ADMIN',
      actorId: admin.id,
      action: 'auth.session_created',
      targetType: 'admin',
      targetId: admin.id,
      metadata: { method },
      ip: meta.ip ?? null,
      requestId: meta.requestId ?? null,
    });
    return { subjectType: 'ADMIN', session, admin: { id: admin.id, email: admin.email } };
  }

  let [customer] = await ctx.db
    .select()
    .from(customers)
    .where(sql`lower(${customers.email}) = ${input.email}`)
    .limit(1);
  if (customer && customer.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');
  if (!customer) {
    try {
      // First verified sign-in creates the account: the email is proven by the challenge.
      [customer] = await ctx.db
        .insert(customers)
        .values({ email: input.email, emailVerifiedAt: now, lastLoginAt: now })
        .returning();
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      [customer] = await ctx.db
        .select()
        .from(customers)
        .where(sql`lower(${customers.email}) = ${input.email}`)
        .limit(1);
    }
  } else {
    await ctx.db
      .update(customers)
      .set({ emailVerifiedAt: customer.emailVerifiedAt ?? now, lastLoginAt: now, updatedAt: now })
      .where(eq(customers.id, customer.id));
  }
  if (!customer) throw new AppError('INTERNAL_ERROR', 'Could not load the account');

  const opened = await openCustomerSession(ctx, customer, meta, method);
  return { subjectType: 'CUSTOMER', ...opened };
}

export type CustomerRow = typeof customers.$inferSelect;

/** Opens an audited customer session; shared by email verification and Google sign-in. */
export async function openCustomerSession(
  ctx: ServiceContext,
  customer: CustomerRow,
  meta: RequestMeta,
  method: AuthMethod | 'GOOGLE',
): Promise<{ session: AuthSession; customer: CustomerIdentity }> {
  const session = await createSession(ctx, 'CUSTOMER', customer.id, meta);
  await audit(ctx.db, {
    actorType: 'CUSTOMER',
    actorId: customer.id,
    action: 'auth.session_created',
    targetType: 'customer',
    targetId: customer.id,
    metadata: { method },
    ip: meta.ip ?? null,
    requestId: meta.requestId ?? null,
  });
  return {
    session,
    customer: {
      id: customer.id,
      email: customer.email,
      phone: customer.phone,
      fullName: customer.fullName,
      status: customer.status,
    },
  };
}

async function createSession(
  ctx: ServiceContext,
  subjectType: AuthPurpose,
  subjectId: string,
  meta: RequestMeta,
): Promise<AuthSession> {
  const token = randomToken(32);
  const ttlDays =
    subjectType === 'ADMIN' ? ctx.config.auth.adminSessionTtlDays : ctx.config.auth.customerSessionTtlDays;
  const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
  await ctx.db.insert(sessions).values({
    subjectType,
    subjectId,
    tokenHash: await sha256Hex(token),
    expiresAt,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
    ip: meta.ip ?? null,
    lastUsedAt: new Date(),
  });
  return { token, expiresAt, subjectType };
}

async function sessionRow(ctx: ServiceContext, token: string, subjectType: AuthPurpose) {
  const [row] = await ctx.db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, await sha256Hex(token)), eq(sessions.subjectType, subjectType)))
    .limit(1);
  if (!row || row.revokedAt || row.expiresAt <= new Date()) {
    throw new AppError('UNAUTHENTICATED', 'Your session has expired, please sign in again');
  }
  return row;
}

export async function authenticateCustomer(ctx: ServiceContext, token: string): Promise<CustomerIdentity> {
  const row = await sessionRow(ctx, token, 'CUSTOMER');
  const [customer] = await ctx.db
    .select({
      id: customers.id,
      email: customers.email,
      phone: customers.phone,
      fullName: customers.fullName,
      status: customers.status,
    })
    .from(customers)
    .where(eq(customers.id, row.subjectId))
    .limit(1);
  if (!customer) throw new AppError('UNAUTHENTICATED', 'Account not found');
  if (customer.status !== 'ACTIVE') throw new AppError('FORBIDDEN', 'This account is not active');
  return customer;
}

export async function authenticateAdmin(ctx: ServiceContext, token: string): Promise<AdminIdentity> {
  const row = await sessionRow(ctx, token, 'ADMIN');
  const [admin] = await ctx.db
    .select({ id: adminUsers.id, email: adminUsers.email, status: adminUsers.status })
    .from(adminUsers)
    .where(eq(adminUsers.id, row.subjectId))
    .limit(1);
  if (!admin || admin.status !== 'ACTIVE') throw new AppError('UNAUTHENTICATED', 'Administrator not found or disabled');
  // A session is only good while its address is the configured administrator:
  // rotating ADMIN_EMAIL cuts the previous identity off on its next request.
  if (admin.email.trim().toLowerCase() !== ctx.config.auth.adminEmail) {
    throw new AppError('UNAUTHENTICATED', 'Administrator not found or disabled');
  }
  return { id: admin.id, email: admin.email };
}

/** Issues a fresh cookie value for the same session: rotation without re-login. */
export async function rotateSession(
  ctx: ServiceContext,
  token: string,
  subjectType: AuthPurpose,
): Promise<AuthSession> {
  const row = await sessionRow(ctx, token, subjectType);
  const next = randomToken(32);
  const ttlDays =
    subjectType === 'ADMIN' ? ctx.config.auth.adminSessionTtlDays : ctx.config.auth.customerSessionTtlDays;
  const expiresAt = new Date(Date.now() + ttlDays * 86_400_000);
  const updated = await ctx.db
    .update(sessions)
    .set({ tokenHash: await sha256Hex(next), expiresAt, lastUsedAt: new Date() })
    .where(and(eq(sessions.id, row.id), eq(sessions.tokenHash, await sha256Hex(token))))
    .returning({ id: sessions.id });
  if (updated.length === 0) throw new AppError('UNAUTHENTICATED', 'Your session has expired, please sign in again');
  return { token: next, expiresAt, subjectType };
}

/** Revokes at most one session; unknown tokens are silently ignored (logout is idempotent). */
export async function revokeSession(ctx: ServiceContext, token: string): Promise<boolean> {
  const revoked = await ctx.db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.tokenHash, await sha256Hex(token)), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return revoked.length > 0;
}

export async function revokeAllSessions(
  ctx: ServiceContext,
  subjectType: AuthPurpose,
  subjectId: string,
): Promise<void> {
  await ctx.db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.subjectType, subjectType), eq(sessions.subjectId, subjectId), isNull(sessions.revokedAt)));
}

/** Cron: drops expired challenges and long-dead sessions. */
export async function cleanupAuthArtifacts(ctx: ServiceContext): Promise<{ challenges: number; sessions: number }> {
  const now = Date.now();
  const staleChallenges = await ctx.db
    .delete(authChallenges)
    .where(lt(authChallenges.expiresAt, new Date(now - CHALLENGE_RETENTION_DAYS * 86_400_000)))
    .returning({ id: authChallenges.id });
  const staleSessions = await ctx.db
    .delete(sessions)
    .where(lt(sessions.expiresAt, new Date(now - 30 * 86_400_000)))
    .returning({ id: sessions.id });
  return { challenges: staleChallenges.length, sessions: staleSessions.length };
}
