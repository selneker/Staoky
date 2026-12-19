import { beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { gameProducts, games } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { api, registerCustomer } from '../helpers/api';
import { resetDatabase, seedFixtures, testConfig, testDb, type Fixtures } from '../helpers/db';

const db = testDb();
let fixtures: Fixtures;

beforeEach(async () => {
  resetRateLimits();
  await resetDatabase(db);
  fixtures = await seedFixtures(db, testConfig());
});

describe('checkout catalogue contract', () => {
  it('exposes each edition id and its packs requirements', async () => {
    const requirement = {
      fieldName: 'server',
      dataType: 'text',
      placeholder: 'Europe',
      required: true,
      minLength: 2,
      maxLength: 40,
    };
    await db
      .update(gameProducts)
      .set({ requirements: [requirement] })
      .where(eq(gameProducts.id, fixtures.freeFireProductId));

    const response = await api<{
      game: {
        id: string;
        editions: Array<{ id: string; code: string; products: Array<{ id: string; requirements: unknown[] }> }>;
      };
    }>(`/v1/games/${fixtures.gameCodes[0]}`);

    expect(response.status).toBe(200);
    const edition = response.body.game.editions.find((item) => item.code === fixtures.gameCodes[0]);
    expect(edition).toBeTruthy();
    // The edition id is the `games.id` the order API checks as `gameId`.
    expect(edition!.id).toBe(response.body.game.id);

    const product = edition!.products.find((item) => item.id === fixtures.freeFireProductId);
    expect(product).toBeTruthy();
    expect(product!.requirements).toEqual([requirement]);
  });
});

describe('checkout continuation after membership_required', () => {
  it('activates FREE, selects the game, then orders with the edition gameId', async () => {
    const [editionGame] = await db
      .select({ id: games.id, code: games.code })
      .from(games)
      .where(eq(games.code, fixtures.gameCodes[0]!))
      .limit(1);
    // Two editions of one canonical game: the order now needs `gameId`.
    await db.update(games).set({ bigCategoryId: 100 }).where(eq(games.code, fixtures.gameCodes[0]!));
    await db.update(games).set({ bigCategoryId: 100 }).where(eq(games.code, fixtures.gameCodes[1]!));

    const session = await registerCustomer();
    const activation = await api<{ plan: { code: string } }>('/v1/me/membership/checkout', {
      token: session.token,
      body: { planCode: 'FREE' },
    });
    expect(activation.status).toBe(201);
    expect(activation.body.plan.code).toBe('FREE');

    const selection = await api<{ gameIds: string[] }>('/v1/me/membership/selection', {
      method: 'PUT',
      token: session.token,
      body: { games: [fixtures.gameCodes[0]] },
    });
    expect(selection.status).toBe(200);
    expect(selection.body.gameIds).toEqual([editionGame!.id]);

    // Without gameId the regional order is refused; the UI sends editions[].id.
    const missing = await api('/v1/orders', {
      token: session.token,
      body: { productId: fixtures.freeFireProductId, playerId: '123456789' },
    });
    expect(missing.status).toBe(400);

    const created = await api<{
      order: { id: string; status: string };
      payment: { reference: string; amountMga: number };
      instructions: { amountMga: number };
    }>('/v1/orders', {
      token: session.token,
      body: {
        productId: fixtures.freeFireProductId,
        playerId: '123456789',
        gameId: editionGame!.id,
        idempotencyKey: 'ui-free-1',
      },
    });
    expect(created.status).toBe(201);
    expect(created.body.order.status).toBe('AWAITING_PAYMENT');
    expect(created.body.payment.reference).toMatch(/^ST-/);
    // The payable amount is the server amount, repeated in the instructions.
    expect(created.body.instructions.amountMga).toBe(created.body.payment.amountMga);
  });
});