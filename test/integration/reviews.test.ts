import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { gameProducts, games, orders, reviews } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { adminSession, api, registerCustomer, type Session } from '../helpers/api';
import { resetDatabase, seedFixtures, testConfig, testDb, type Fixtures } from '../helpers/db';

let db = testDb();
let fixtures: Fixtures;
let session: Session;
let customerId: string;
let freeFireGameId: string;

beforeEach(async () => {
  resetRateLimits();
  db = testDb();
  await resetDatabase(db);
  fixtures = await seedFixtures(db, testConfig());

  session = await registerCustomer();
  const me = await api<{ customer: { id: string } }>('/v1/me', { token: session.token });
  customerId = me.body.customer.id;

  const [game] = await db.select({ id: games.id }).from(games).where(eq(games.code, 'GAME_1'));
  freeFireGameId = game!.id;
});

/** Only a delivered order makes a game reviewable; anything else must be ignored. */
async function deliver(gameId: string, status: 'DELIVERED' | 'PAID' = 'DELIVERED') {
  const [product] = await db.select({ id: gameProducts.id }).from(gameProducts).where(eq(gameProducts.gameId, gameId));
  await db.insert(orders).values({
    orderNumber: `ST-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    customerId,
    gameId,
    productId: product!.id,
    playerId: '884221007',
    quantity: 1,
    unitPriceMga: 5000,
    totalMga: 5000,
    costUsd: '0.950000',
    costMga: 4275,
    marginMga: 500,
    fxUsdMga: '4500',
    status,
    supplierReference: crypto.randomUUID(),
    expiresAt: new Date(Date.now() + 900_000),
  });
}

const gameIdOf = async (code: string) => {
  const [game] = await db.select({ id: games.id }).from(games).where(eq(games.code, code));
  return game!.id;
};

describe('review invitation', () => {
  it('needs a session', async () => {
    expect((await api('/v1/me/review-invite')).status).toBe(401);
  });

  it('waits for the third delivered order', async () => {
    await deliver(freeFireGameId);
    await deliver(freeFireGameId);

    const two = await api<{ eligible: boolean; deliveredOrders: number; games: unknown[] }>('/v1/me/review-invite', {
      token: session.token,
    });
    expect(two.body).toMatchObject({ eligible: false, deliveredOrders: 2 });
    expect(two.body.games).toHaveLength(0);

    await deliver(freeFireGameId);
    const three = await api<{ eligible: boolean; minOrders: number; games: { id: string }[] }>('/v1/me/review-invite', {
      token: session.token,
    });
    expect(three.body.eligible).toBe(true);
    expect(three.body.minOrders).toBe(3);
    expect(three.body.games.map((game) => game.id)).toEqual([freeFireGameId]);
  });

  it('never counts an order that was not delivered', async () => {
    await deliver(freeFireGameId, 'PAID');
    await deliver(freeFireGameId, 'PAID');
    await deliver(freeFireGameId, 'PAID');

    const invite = await api<{ eligible: boolean; deliveredOrders: number }>('/v1/me/review-invite', {
      token: session.token,
    });
    expect(invite.body).toMatchObject({ eligible: false, deliveredOrders: 0 });
  });
});

describe('submitting a review', () => {
  it('needs a session', async () => {
    expect((await api('/v1/me/reviews', { body: { gameId: freeFireGameId, rating: 5 } })).status).toBe(401);
  });

  it('stores a five-star review with a comment and serves it publicly', async () => {
    await deliver(freeFireGameId);

    const created = await api<{ review: { id: string; rating: number } }>('/v1/me/reviews', {
      token: session.token,
      body: { gameId: freeFireGameId, rating: 5, comment: 'Livraison en trente secondes, merci !' },
    });
    expect(created.status).toBe(201);

    const [row] = await db.select().from(reviews).where(eq(reviews.id, created.body.review.id));
    expect(row).toMatchObject({ rating: 5, customerId, gameId: freeFireGameId });

    const list = await api<{ summary: { average: number | null; count: number }; reviews: { author: string; game: { name: string } }[] }>(
      '/v1/reviews',
    );
    expect(list.status).toBe(200);
    expect(list.body.summary).toMatchObject({ average: 5, count: 1 });
    expect(list.body.reviews[0]?.game.name).toBe('Free Fire');
    // A public page never carries an email address.
    expect(JSON.stringify(list.body)).not.toContain('@');
  });

  it('keeps one review per customer and game, and refuses the second with 409', async () => {
    await deliver(freeFireGameId);
    const first = await api('/v1/me/reviews', { token: session.token, body: { gameId: freeFireGameId, rating: 4 } });
    expect(first.status).toBe(201);

    const again = await api('/v1/me/reviews', { token: session.token, body: { gameId: freeFireGameId, rating: 5 } });
    expect(again.status).toBe(409);

    const rows = await db.select().from(reviews);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.rating).toBe(4);
  });

  it('refuses a rating outside one to five stars', async () => {
    await deliver(freeFireGameId);
    for (const rating of [0, 6, 2.5]) {
      const response = await api('/v1/me/reviews', { token: session.token, body: { gameId: freeFireGameId, rating } });
      expect(response.status).toBe(400);
    }
    expect(await db.select().from(reviews)).toHaveLength(0);
  });

  it('refuses a game the customer never received', async () => {
    await deliver(freeFireGameId);
    const other = await gameIdOf('GAME_2');
    const response = await api('/v1/me/reviews', { token: session.token, body: { gameId: other, rating: 5 } });
    expect(response.status).toBe(403);
    expect(await db.select().from(reviews)).toHaveLength(0);
  });
});

describe('dismissal and threshold', () => {
  it('silences the invitation after a dismissal', async () => {
    await deliver(freeFireGameId);
    await deliver(freeFireGameId);
    await deliver(freeFireGameId);

    const dismissed = await api('/v1/me/review-invite/dismiss', { method: 'POST', token: session.token });
    expect(dismissed.status).toBe(200);

    const invite = await api<{ eligible: boolean; dismissedAt: string | null }>('/v1/me/review-invite', {
      token: session.token,
    });
    expect(invite.body.eligible).toBe(false);
    expect(invite.body.dismissedAt).not.toBeNull();
  });

  it('lets the administrator change the threshold', async () => {
    await deliver(freeFireGameId);
    const admin = await adminSession();

    const updated = await api('/v1/admin/settings', { method: 'PUT', token: admin, body: { reviewsMinOrders: 1 } });
    expect(updated.status).toBe(200);

    const invite = await api<{ eligible: boolean; minOrders: number }>('/v1/me/review-invite', { token: session.token });
    expect(invite.body).toMatchObject({ eligible: true, minOrders: 1 });

    await api('/v1/me/reviews', { token: session.token, body: { gameId: freeFireGameId, rating: 3 } });
    const afterReview = await api<{ eligible: boolean; games: unknown[] }>('/v1/me/review-invite', { token: session.token });
    expect(afterReview.body).toMatchObject({ eligible: false });
    expect(afterReview.body.games).toHaveLength(0);

    const list = await api<{ data: unknown[]; meta: { total: number } }>('/v1/admin/reviews', { token: admin });
    expect(list.status).toBe(200);
    expect(list.body.meta.total).toBe(1);
  });
});
