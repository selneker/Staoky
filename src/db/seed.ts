import { eq } from 'drizzle-orm';
import { loadDevVars } from '../../scripts/env';
import { createDb } from './client';
import { appSettings, gameProducts, games, membershipPlans } from './schema';
import { loadConfig, type Env } from '../env';
import { priceWithMargin } from '../lib/money';

loadDevVars();
const config = loadConfig(process.env as unknown as Env);
if (config.environment === 'production') {
  throw new Error('Refusing to seed a production database');
}

const db = createDb(config.databaseUrl);
const now = new Date();
const margin = config.topupMarginMga;
const fx = config.fxUsdMga;

const plans = [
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
];

for (const plan of plans) {
  await db
    .insert(membershipPlans)
    .values(plan)
    .onConflictDoUpdate({
      target: membershipPlans.code,
      set: {
        name: plan.name,
        priceMga: plan.priceMga,
        priceUsd: plan.priceUsd,
        gameLimit: plan.gameLimit,
        topupLimit: plan.topupLimit,
        topupPeriodDays: plan.topupPeriodDays,
        trialDays: plan.trialDays,
        isActive: true,
        updatedAt: now,
      },
    });
}

const catalog = [
  {
    code: 'FREE_FIRE_12',
    name: 'Free Fire',
    supplierCategoryId: 12,
    products: [
      { supplierProductId: '1001', name: '100 Diamonds', costUsd: '0.950000' },
      { supplierProductId: '1002', name: '310 Diamonds', costUsd: '2.800000' },
    ],
    requirements: null,
  },
  {
    code: 'MOBILE_LEGENDS_14',
    name: 'Mobile Legends',
    supplierCategoryId: 14,
    products: [{ supplierProductId: '1401', name: '86 Diamonds', costUsd: '1.900000' }],
    requirements: [
      {
        fieldName: 'server',
        dataType: 'text',
        placeholder: 'Server ID',
        required: true,
        maxLength: 10,
      },
    ],
  },
];

for (const [index, entry] of catalog.entries()) {
  const [game] = await db
    .insert(games)
    .values({
      code: entry.code,
      name: entry.name,
      supplierCategoryId: entry.supplierCategoryId,
      sortOrder: index,
    })
    .onConflictDoUpdate({
      target: games.code,
      set: { name: entry.name, supplierCategoryId: entry.supplierCategoryId, isActive: true, updatedAt: now },
    })
    .returning({ id: games.id });
  if (!game) continue;

  for (const [productIndex, product] of entry.products.entries()) {
    await db
      .insert(gameProducts)
      .values({
        gameId: game.id,
        supplierProductId: product.supplierProductId,
        name: product.name,
        priceMga: priceWithMargin(product.costUsd, fx, margin),
        costUsd: product.costUsd,
        marginMga: margin,
        requirements: entry.requirements,
        sortOrder: productIndex,
        lastSyncedAt: now,
      })
      .onConflictDoUpdate({
        target: [gameProducts.gameId, gameProducts.supplierProductId],
        set: {
          name: product.name,
          priceMga: priceWithMargin(product.costUsd, fx, margin),
          costUsd: product.costUsd,
          marginMga: margin,
          requirements: entry.requirements,
          isActive: true,
          updatedAt: now,
        },
      });
  }
}

for (const [key, value] of [
  ['fx_usd_mga', fx],
  ['topup_margin_mga', margin],
  ['orange_money_name', config.orangeMoney.name],
] as const) {
  await db
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: now } });
}

const storedPlans = await db.select().from(membershipPlans).where(eq(membershipPlans.isActive, true));
console.log(`Seed complete: ${storedPlans.length} plans, ${catalog.length} games.`);
process.exit(0);
