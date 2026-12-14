import { and, asc, eq, notInArray, isNotNull, sql } from 'drizzle-orm';
import { games, gameProducts } from '../db/schema';
import { AppError } from '../lib/errors';
import { numberOf, recordOf } from '../lib/http';
import { priceWithMargin } from '../lib/money';
import { createSupplierClient, type SupplierClient, type SupplierRequirement } from '../integrations/s2u';
import type { ServiceContext } from './context';
import { deleteSetting, getSetting, loadEffectiveConfig, saveSetting } from './settings.service';

export interface GameSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  regionNote: string | null;
  productCount: number;
  minPriceMga: number | null;
}

export async function listGames(ctx: ServiceContext): Promise<GameSummary[]> {
  return ctx.db
    .select({
      id: games.id,
      code: games.code,
      name: games.name,
      description: games.description,
      imageUrl: games.imageUrl,
      regionNote: games.regionNote,
      productCount: sql<number>`count(${gameProducts.id})::int`,
      minPriceMga: sql<number | null>`min(${gameProducts.priceMga})::int`,
    })
    .from(games)
    .leftJoin(gameProducts, and(eq(gameProducts.gameId, games.id), eq(gameProducts.isActive, true)))
    .where(eq(games.isActive, true))
    .groupBy(games.id, games.code, games.name, games.description, games.imageUrl, games.regionNote)
    .orderBy(asc(games.sortOrder), asc(games.name));
}

export async function getGameByCode(ctx: ServiceContext, code: string) {
  const [game] = await ctx.db
    .select()
    .from(games)
    .where(and(eq(games.code, code.toUpperCase()), eq(games.isActive, true)))
    .limit(1);
  if (!game) throw AppError.notFound('Game', code);

  const products = await ctx.db
    .select({
      id: gameProducts.id,
      name: gameProducts.name,
      description: gameProducts.description,
      priceMga: gameProducts.priceMga,
      inStock: gameProducts.inStock,
      requirements: gameProducts.requirements,
      sortOrder: gameProducts.sortOrder,
    })
    .from(gameProducts)
    .where(and(eq(gameProducts.gameId, game.id), eq(gameProducts.isActive, true)))
    .orderBy(asc(gameProducts.sortOrder), asc(gameProducts.priceMga));

  return {
    id: game.id,
    code: game.code,
    name: game.name,
    description: game.description,
    imageUrl: game.imageUrl,
    regionNote: game.regionNote,
    products,
  };
}

/** Resolves an active product with its game in one round-trip. */
export async function findActiveProduct(ctx: ServiceContext, productId: string) {
  const [row] = await ctx.db
    .select({ product: gameProducts, game: games })
    .from(gameProducts)
    .innerJoin(games, eq(gameProducts.gameId, games.id))
    .where(and(eq(gameProducts.id, productId), eq(gameProducts.isActive, true), eq(games.isActive, true)))
    .limit(1);
  if (!row) throw AppError.notFound('Product', productId);
  return row;
}

export function requirementsOf(value: unknown): SupplierRequirement[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    if (typeof raw !== 'object' || raw === null) return [];
    const field = raw as Record<string, unknown>;
    if (typeof field.fieldName !== 'string') return [];
    return [
      {
        fieldName: field.fieldName,
        dataType: typeof field.dataType === 'string' ? field.dataType : 'text',
        placeholder: typeof field.placeholder === 'string' ? field.placeholder : undefined,
        selectOptions: Array.isArray(field.selectOptions)
          ? field.selectOptions.filter((option): option is string => typeof option === 'string')
          : undefined,
        required: field.required !== false,
        minLength: typeof field.minLength === 'number' ? field.minLength : undefined,
        maxLength: typeof field.maxLength === 'number' ? field.maxLength : undefined,
      },
    ];
  });
}

/**
 * A Worker invocation may open 50 subrequests, and each category costs one of them
 * for its requirements: a whole catalogue does not fit in a single run.
 */
const DEFAULT_BATCH = 30;

export interface CatalogSyncReport {
  games: number;
  products: number;
  /** Categories written in this run, and how many still wait for the next one. */
  categories: number;
  remaining: number;
  done: boolean;
  syncedAt: Date;
}

/** Categories still to write, in ascending order, at most `batchSize` of them. */
export function nextBatch(categoryIds: number[], afterCategoryId: number, batchSize: number): number[] {
  return [...new Set(categoryIds)]
    .filter((id) => id > afterCategoryId)
    .sort((a, b) => a - b)
    .slice(0, Math.max(1, batchSize));
}

/** `app_settings.catalog_sync` marks the last category written; -1 starts a sweep. */
function cursorAfter(value: unknown): number {
  const after = numberOf(recordOf(value), 'afterCategoryId');
  return after === undefined ? -1 : after;
}

/**
 * Pulls the supplier catalog into our tables, one batch of categories at a time.
 * Games already linked by `supplier_category_id` are updated, unknown ones are
 * inserted with a stable code, and sale prices are recomputed with the current FX
 * rate and fixed margin.
 *
 * The sweep walks the categories in ascending id order and `app_settings.catalog_sync`
 * remembers where it stopped, so a catalogue bigger than one run finishes across the
 * maintenance cron. Products and games are deactivated only on the closing run: a
 * partial pass must not hide the categories it has not reached yet.
 */
export async function syncCatalog(
  ctx: ServiceContext,
  client: SupplierClient,
  batchSize = DEFAULT_BATCH,
): Promise<CatalogSyncReport> {
  const now = new Date();
  const catalog = await client.listCatalog();
  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });

  const existingGames = await ctx.db.select().from(games);
  const gameIdByCategory = new Map<number, string>();
  for (const game of existingGames) {
    if (game.supplierCategoryId !== null) gameIdByCategory.set(game.supplierCategoryId, game.id);
  }

  // Every game first: a sweep that stops half way still shows a browsable catalogue.
  for (const category of catalog.games) {
    const gameId = gameIdByCategory.get(category.categoryId);
    if (gameId) {
      await ctx.db
        .update(games)
        .set({
          name: category.name,
          description: category.description ?? null,
          regionNote: category.regionNote ?? null,
          updatedAt: now,
        })
        .where(eq(games.id, gameId));
      continue;
    }

    const code = slugCode(category.name, category.categoryId);
    const [inserted] = await ctx.db
      .insert(games)
      .values({
        code,
        name: category.name,
        description: category.description ?? null,
        regionNote: category.regionNote ?? null,
        supplierCategoryId: category.categoryId,
        sortOrder: category.categoryId,
      })
      .onConflictDoNothing({ target: games.code })
      .returning({ id: games.id });

    if (inserted) {
      gameIdByCategory.set(category.categoryId, inserted.id);
      continue;
    }
    const [found] = await ctx.db.select({ id: games.id }).from(games).where(eq(games.code, code)).limit(1);
    if (!found) continue;
    gameIdByCategory.set(category.categoryId, found.id);
    await ctx.db.update(games).set({ supplierCategoryId: category.categoryId }).where(eq(games.id, found.id));
  }

  const categoryIds = [...new Set(catalog.products.map((product) => product.categoryId))];
  const after = cursorAfter(await getSetting(ctx.db, 'catalog_sync'));
  const batch = nextBatch(categoryIds, after, batchSize);
  const last = batch.at(-1) ?? after;
  const remaining = categoryIds.filter((id) => id > last).length;

  let productsTouched = 0;
  for (const categoryId of batch) {
    const gameId = gameIdByCategory.get(categoryId);
    if (!gameId) continue; // a product whose category the catalogue did not list

    let requirements: unknown = null;
    try {
      requirements = await client.getRequirements(categoryId);
    } catch {
      requirements = null; // documented as "no requirements yet", not as a failure
    }

    for (const product of catalog.products.filter((item) => item.categoryId === categoryId)) {
      const priceMga = priceWithMargin(product.price, effective.fxUsdMga, effective.topupMarginMga);
      await ctx.db
        .insert(gameProducts)
        .values({
          gameId,
          supplierProductId: String(product.itemId),
          name: product.name,
          description: product.description ?? null,
          priceMga,
          costUsd: product.price,
          costCurrency: product.currency,
          marginMga: effective.topupMarginMga,
          isActive: true,
          inStock: product.inStock,
          requirements,
          lastSyncedAt: now,
        })
        .onConflictDoUpdate({
          target: [gameProducts.gameId, gameProducts.supplierProductId],
          set: {
            name: product.name,
            description: product.description ?? null,
            priceMga,
            costUsd: product.price,
            costCurrency: product.currency,
            marginMga: effective.topupMarginMga,
            inStock: product.inStock,
            requirements,
            lastSyncedAt: now,
            updatedAt: now,
            isActive: true,
          },
        });
      productsTouched += 1;
    }
  }

  const done = remaining === 0;
  const report = { games: gameIdByCategory.size, products: productsTouched, categories: batch.length, remaining, done, syncedAt: now };
  if (!done) {
    await saveSetting(ctx.db, 'catalog_sync', { afterCategoryId: last });
    return report;
  }

  // Closing run: the supplier's list is complete, so whatever it dropped can be hidden.
  // Products it no longer lists stay visible in past orders but can no longer be bought.
  for (const category of catalog.games) {
    const gameId = gameIdByCategory.get(category.categoryId);
    if (!gameId) continue;
    const supplierProductIds = catalog.products
      .filter((item) => item.categoryId === category.categoryId)
      .map((item) => String(item.itemId));
    if (supplierProductIds.length > 0) {
      await ctx.db
        .update(gameProducts)
        .set({ isActive: false, updatedAt: now })
        .where(and(eq(gameProducts.gameId, gameId), notInArray(gameProducts.supplierProductId, supplierProductIds)));
    } else {
      await ctx.db.update(gameProducts).set({ isActive: false, updatedAt: now }).where(eq(gameProducts.gameId, gameId));
    }
  }

  const syncedGameIds = [...gameIdByCategory.values()];
  if (syncedGameIds.length > 0) {
    await ctx.db
      .update(games)
      .set({ isActive: false, updatedAt: now })
      .where(and(isNotNull(games.supplierCategoryId), notInArray(games.id, syncedGameIds)));
  }
  await deleteSetting(ctx.db, 'catalog_sync');

  return report;
}

/** A sweep the daily job starts, or one started here when the catalogue has gone stale. */
const SYNC_MAX_AGE_MS = 12 * 3_600_000;

/**
 * Continues a sweep, and starts one when no product has been synced for 12 hours: the
 * maintenance cron then fills the catalogue without waiting for the daily job, and a
 * sweep that stopped on a supplier outage finishes on its own.
 */
export async function progressCatalogSync(ctx: ServiceContext): Promise<CatalogSyncReport | null> {
  const cursor = await getSetting(ctx.db, 'catalog_sync');
  if (recordOf(cursor) === null && (await catalogueIsFresh(ctx))) return null;
  return syncCatalog(ctx, createSupplierClient(ctx.config));
}

async function catalogueIsFresh(ctx: ServiceContext): Promise<boolean> {
  const [row] = await ctx.db.select({ last: sql<Date | null>`max(${gameProducts.lastSyncedAt})` }).from(gameProducts);
  const last = row?.last ? new Date(row.last).getTime() : 0;
  return Date.now() - last < SYNC_MAX_AGE_MS;
}

function slugCode(name: string, categoryId: number): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `${slug || 'GAME'}_${categoryId}`;
}
