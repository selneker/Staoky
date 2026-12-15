import { and, desc, eq, sql } from 'drizzle-orm';
import { customers, games, orders, reviews } from '../db/schema';
import { AppError } from '../lib/errors';
import { pageArgs, paginated, type Page, type PageQuery } from '../lib/pagination';
import type { Db } from '../db/client';
import type { ServiceContext } from './context';
import { isUniqueViolation } from './auth.service';
import { getSetting } from './settings.service';

/** Invitation threshold (an admin setting) and how long "later" lasts. */
export const REVIEW_MIN_ORDERS_DEFAULT = 3;
export const REVIEW_DISMISS_DAYS = 30;
export const REVIEW_COMMENT_MAX = 1000;

export interface ReviewableGame {
  id: string;
  code: string;
  name: string;
  imageUrl: string | null;
}

export interface ReviewInvite {
  eligible: boolean;
  deliveredOrders: number;
  minOrders: number;
  dismissedAt: string | null;
  /** The games left to review, empty unless the invitation is due. */
  games: ReviewableGame[];
}

/** Only a genuine delivery counts, once per game, and a dismissal silences the ask for 30 days. */
export function isInviteDue(input: {
  deliveredOrders: number;
  minOrders: number;
  games: number;
  dismissedAt: Date | null;
  now?: Date;
}): boolean {
  if (input.games === 0 || input.deliveredOrders < input.minOrders) return false;
  const now = input.now ?? new Date();
  if (input.dismissedAt && now.getTime() - input.dismissedAt.getTime() < REVIEW_DISMISS_DAYS * 86_400_000) return false;
  return true;
}

export function averageRating(ratings: number[]): number | null {
  if (ratings.length === 0) return null;
  return Math.round((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) * 10) / 10;
}

/** The threshold lives in `app_settings` so the administrator changes it without a deploy. */
export async function minOrdersForInvite(db: Db): Promise<number> {
  const stored = await getSetting(db, 'reviews_min_orders');
  const parsed = typeof stored === 'number' ? stored : typeof stored === 'string' ? Number(stored) : Number.NaN;
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : REVIEW_MIN_ORDERS_DEFAULT;
}

/** Distinct games the customer actually received, minus the ones already reviewed. */
export async function reviewableGames(ctx: ServiceContext, customerId: string): Promise<ReviewableGame[]> {
  const [received, written] = await Promise.all([
    ctx.db
      .selectDistinct({ id: games.id, code: games.code, name: games.name, imageUrl: games.imageUrl })
      .from(orders)
      .innerJoin(games, eq(games.id, orders.gameId))
      .where(and(eq(orders.customerId, customerId), eq(orders.status, 'DELIVERED')))
      .orderBy(games.name),
    ctx.db.select({ gameId: reviews.gameId }).from(reviews).where(eq(reviews.customerId, customerId)),
  ]);
  const reviewed = new Set(written.map((row) => row.gameId));
  return received.filter((game) => !reviewed.has(game.id));
}

export async function deliveredOrderCount(ctx: ServiceContext, customerId: string): Promise<number> {
  const [row] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(orders)
    .where(and(eq(orders.customerId, customerId), eq(orders.status, 'DELIVERED')));
  return row?.count ?? 0;
}

export async function reviewInvite(ctx: ServiceContext, customerId: string): Promise<ReviewInvite> {
  const [customer] = await ctx.db
    .select({ dismissedAt: customers.reviewInviteDismissedAt })
    .from(customers)
    .where(eq(customers.id, customerId))
    .limit(1);
  if (!customer) throw AppError.notFound('Customer', customerId);

  const [deliveredOrders, minOrders, reviewable] = await Promise.all([
    deliveredOrderCount(ctx, customerId),
    minOrdersForInvite(ctx.db),
    reviewableGames(ctx, customerId),
  ]);
  const eligible = isInviteDue({
    deliveredOrders,
    minOrders,
    games: reviewable.length,
    dismissedAt: customer.dismissedAt,
  });

  return {
    eligible,
    deliveredOrders,
    minOrders,
    dismissedAt: customer.dismissedAt ? customer.dismissedAt.toISOString() : null,
    games: eligible ? reviewable : [],
  };
}

/** "Ask me later" is not persisted: the invitation simply comes back on the next visit. */
export async function dismissReviewInvite(ctx: ServiceContext, customerId: string): Promise<{ dismissedAt: string }> {
  const now = new Date();
  const [updated] = await ctx.db
    .update(customers)
    .set({ reviewInviteDismissedAt: now, updatedAt: now })
    .where(eq(customers.id, customerId))
    .returning({ id: customers.id });
  if (!updated) throw AppError.notFound('Customer', customerId);
  return { dismissedAt: now.toISOString() };
}

export interface SubmittedReview {
  id: string;
  gameId: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

/**
 * A review is final: the unique index on (customer, game) is what turns a second
 * submission into a 409, and only a game this customer received can be reviewed.
 */
export async function submitReview(
  ctx: ServiceContext,
  customerId: string,
  input: { gameId: string; rating: number; comment?: string | null },
): Promise<SubmittedReview> {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new AppError('VALIDATION_ERROR', 'A rating from 1 to 5 stars is required');
  }
  const trimmed = input.comment?.trim() ?? '';
  const comment = trimmed.length === 0 ? null : trimmed.slice(0, REVIEW_COMMENT_MAX);

  const [delivered] = await ctx.db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.customerId, customerId), eq(orders.gameId, input.gameId), eq(orders.status, 'DELIVERED')))
    .limit(1);
  if (!delivered) throw new AppError('FORBIDDEN', 'Only a game you received can be reviewed');

  try {
    const [row] = await ctx.db
      .insert(reviews)
      .values({ customerId, gameId: input.gameId, rating: input.rating, comment })
      .returning();
    if (!row) throw new AppError('INTERNAL_ERROR', 'The review could not be saved');
    return {
      id: row.id,
      gameId: row.gameId,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt.toISOString(),
    };
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('CONFLICT', 'You have already reviewed this game');
    throw error;
  }
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  author: string;
  game: { code: string; name: string };
}

export interface ReviewSummary {
  average: number | null;
  count: number;
}

/** First name only: an email or a full identity is never exposed on a public page. */
function authorOf(fullName: string | null): string {
  const first = fullName?.trim().split(/\s+/)[0];
  return first && first.length > 0 ? first : 'Client Staoky';
}

export async function listReviews(
  ctx: ServiceContext,
  options: { gameId?: string; limit?: number } = {},
): Promise<{ summary: ReviewSummary; reviews: PublicReview[] }> {
  const where = options.gameId ? eq(reviews.gameId, options.gameId) : undefined;
  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
        fullName: customers.fullName,
        code: games.code,
        name: games.name,
      })
      .from(reviews)
      .innerJoin(customers, eq(customers.id, reviews.customerId))
      .innerJoin(games, eq(games.id, reviews.gameId))
      .where(where)
      .orderBy(desc(reviews.createdAt))
      .limit(options.limit ?? 12),
    ctx.db
      .select({ count: sql<number>`count(*)::int`, average: sql<string | null>`round(avg(${reviews.rating})::numeric, 1)` })
      .from(reviews)
      .where(where),
  ]);

  const average = totals[0]?.average;
  return {
    summary: { average: average === null || average === undefined ? null : Number(average), count: totals[0]?.count ?? 0 },
    reviews: rows.map((row) => ({
      id: row.id,
      rating: row.rating,
      comment: row.comment,
      createdAt: row.createdAt.toISOString(),
      author: authorOf(row.fullName),
      game: { code: row.code, name: row.name },
    })),
  };
}

/** Read-only back-office list. Removing a review is deliberately not exposed yet. */
export async function listReviewsForAdmin(ctx: ServiceContext, query: PageQuery): Promise<Page<PublicReview>> {
  const { limit, offset, page, pageSize } = pageArgs(query);
  const [rows, total] = await Promise.all([
    ctx.db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
        fullName: customers.fullName,
        code: games.code,
        name: games.name,
      })
      .from(reviews)
      .innerJoin(customers, eq(customers.id, reviews.customerId))
      .innerJoin(games, eq(games.id, reviews.gameId))
      .orderBy(desc(reviews.createdAt))
      .limit(limit)
      .offset(offset),
    ctx.db.select({ count: sql<number>`count(*)::int` }).from(reviews),
  ]);
  const mapped = rows.map((row) => ({
    id: row.id,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.createdAt.toISOString(),
    author: authorOf(row.fullName),
    game: { code: row.code, name: row.name },
  }));
  return paginated(mapped, total[0]?.count ?? 0, page, pageSize);
}
