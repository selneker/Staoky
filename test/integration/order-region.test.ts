import { beforeEach, describe, expect, it } from 'vitest';
import { gameProducts, games } from '../../src/db/schema';
import { resetRateLimits } from '../../src/lib/rate-limit';
import { api, registerCustomer, startPremiumTrial } from '../helpers/api';
import { resetDatabase, seedFixtures, testConfig, testDb } from '../helpers/db';

const db = testDb();

/** Two editions under one supplier parent: the case where a region has to be chosen. */
async function seedEditions() {
  const [home] = await db
    .insert(games)
    .values({
      code: 'REGION_HOME',
      name: 'Free Fire',
      bigCategoryId: 2,
      bigCategoryName: 'Free Fire',
      supplierCategoryId: 10,
      genre: 'battle-royale',
      sortOrder: 2,
    })
    .returning({ id: games.id });
  const [brazil] = await db
    .insert(games)
    .values({
      code: 'REGION_BRAZIL',
      name: 'Direct Topup Brazil',
      bigCategoryId: 2,
      bigCategoryName: 'Free Fire',
      supplierCategoryId: 11,
      genre: 'battle-royale',
      sortOrder: 2,
    })
    .returning({ id: games.id });

  const packs = await db
    .insert(gameProducts)
    .values([
      { gameId: home!.id, supplierProductId: '9001', name: '100 Diamonds', kind: 'currency', priceMga: 5000, costUsd: '1.000000' },
      { gameId: brazil!.id, supplierProductId: '9002', name: '100 Diamonds', kind: 'currency', priceMga: 6000, costUsd: '1.000000' },
    ])
    .returning({ id: gameProducts.id, gameId: gameProducts.gameId });

  return {
    homeId: home!.id,
    brazilId: brazil!.id,
    homePack: packs.find((pack) => pack.gameId === home!.id)!.id,
  };
}

beforeEach(async () => {
  resetRateLimits();
  await resetDatabase(db);
  await seedFixtures(db, testConfig());
});

describe('POST /v1/orders with a regional edition', () => {
  it('refuses the order when the pack belongs to a game with editions and none is named', async () => {
    const { homePack } = await seedEditions();
    const session = await registerCustomer();
    await startPremiumTrial(session.token);

    const response = await api('/v1/orders', {
      token: session.token,
      body: { productId: homePack, playerId: '123456789' },
    });

    expect(response.status).toBe(400);
  });

  it('refuses a pack ordered under another edition of the same game', async () => {
    const { homePack, brazilId } = await seedEditions();
    const session = await registerCustomer();
    await startPremiumTrial(session.token);

    const response = await api('/v1/orders', {
      token: session.token,
      body: { productId: homePack, playerId: '123456789', gameId: brazilId },
    });

    expect(response.status).toBe(409);
  });

  it('writes the order when the named edition is the pack’s own', async () => {
    const { homePack, homeId } = await seedEditions();
    const session = await registerCustomer();
    await startPremiumTrial(session.token);

    const response = await api<{ order: { status: string } }>('/v1/orders', {
      token: session.token,
      body: { productId: homePack, playerId: '123456789', gameId: homeId },
    });

    expect(response.status).toBe(201);
    expect(response.body.order.status).toBe('AWAITING_PAYMENT');
  });
});
