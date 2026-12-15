import { sql } from 'drizzle-orm';
import { createDb, type Db } from '../../src/db/client';
import { gameProducts, games, membershipPlans, appSettings } from '../../src/db/schema';
import { loadConfig, type AppConfig, type Env } from '../../src/env';
import { priceWithMargin } from '../../src/lib/money';

export function testEnv(): Env {
  return process.env as unknown as Env;
}

export function testConfig(): AppConfig {
  return loadConfig(testEnv());
}

export function testDb(): Db {
  return createDb(testConfig().databaseUrl);
}

const TABLES = [
  'reviews',
  'refunds',
  'order_events',
  'supplier_transactions',
  'webhook_events',
  'payment_events',
  'payments',
  'orders',
  'player_checks',
  'subscription_game_selections',
  'subscriptions',
  'auth_challenges',
  'sessions',
  'audit_logs',
  'customers',
  'admin_users',
  'game_products',
  'games',
  'membership_plans',
  'app_settings',
];

export async function resetDatabase(db: Db = testDb()): Promise<void> {
  await db.execute(sql.raw(`truncate table ${TABLES.join(', ')} restart identity cascade`));
}

export interface Fixtures {
  planFreeId: string;
  planClassicId: string;
  planPremiumId: string;
  freeFireProductId: string;
  gameCodes: string[];
}

/** Minimal catalogue: 6 games so the 5-game classic selection can be exercised. */
export async function seedFixtures(db: Db = testDb(), config: AppConfig = testConfig()): Promise<Fixtures> {
  const now = new Date();
  const plans = await db
    .insert(membershipPlans)
    .values([
      {
        code: 'FREE',
        name: 'Free',
        priceMga: 0,
        priceUsd: '0.00',
        gameLimit: 1,
        topupLimit: 4,
        topupPeriodDays: 7,
        trialDays: 5,
      },
      {
        code: 'CLASSIC',
        name: 'Classic',
        priceMga: config.membership.classicMga,
        priceUsd: '4.99',
        gameLimit: 5,
        topupLimit: null,
        topupPeriodDays: 30,
        trialDays: 5,
      },
      {
        code: 'PREMIUM',
        name: 'Premium',
        priceMga: config.membership.premiumMga,
        priceUsd: '9.99',
        gameLimit: null,
        topupLimit: null,
        topupPeriodDays: 30,
        trialDays: 5,
      },
    ])
    .returning({ id: membershipPlans.id, code: membershipPlans.code });

  const free = plans.find((plan) => plan.code === 'FREE')!;
  const classic = plans.find((plan) => plan.code === 'CLASSIC')!;
  const premium = plans.find((plan) => plan.code === 'PREMIUM')!;

  const names = ['Free Fire', 'Mobile Legends', 'PUBG', 'Call of Duty', 'Clash of Clans', 'Brawl Stars'];
  const insertedGames = await db
    .insert(games)
    .values(names.map((name, index) => ({ code: `GAME_${index + 1}`, name, sortOrder: index })))
    .returning({ id: games.id, code: games.code, name: games.name });

  const freeFire = insertedGames[0]!;
  const products = await db
    .insert(gameProducts)
    .values(
      insertedGames.map((game, index) => ({
        gameId: game.id,
        supplierProductId: String(1000 + index),
        name: `${game.name} 100 credits`,
        priceMga: priceWithMargin('0.950000', config.fxUsdMga, config.topupMarginMga),
        costUsd: '0.950000',
        marginMga: config.topupMarginMga,
        sortOrder: index,
        lastSyncedAt: now,
      })),
    )
    .returning({ id: gameProducts.id, gameId: gameProducts.gameId });

  const freeFireProduct = products.find((product) => product.gameId === freeFire.id)!;

  await db.insert(appSettings).values([
    { key: 'fx_usd_mga', value: config.fxUsdMga },
    { key: 'topup_margin_mga', value: config.topupMarginMga },
  ]);

  return {
    planFreeId: free.id,
    planClassicId: classic.id,
    planPremiumId: premium.id,
    freeFireProductId: freeFireProduct.id,
    gameCodes: insertedGames.map((game) => game.code),
  };
}
