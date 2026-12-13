import { and, asc, eq, notInArray, isNotNull, sql } from 'drizzle-orm';
import { games, gameProducts } from '../db/schema';
import { AppError } from '../lib/errors';
import { priceWithMargin } from '../lib/money';
import type { SupplierClient, SupplierRequirement } from '../integrations/s2u';
import type { ServiceContext } from './context';
import { loadEffectiveConfig } from './settings.service';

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
 * Pulls the supplier catalog into our tables. Games already linked by
 * `supplier_category_id` are updated, unknown ones are inserted with a stable
 * code. Sale prices are recomputed with the current FX rate and fixed margin.
 */
export async function syncCatalog(ctx: ServiceContext, client: SupplierClient) {
  const now = new Date();
  const catalog = await client.listCatalog();
  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });

  const requirementsByCategory = new Map<number, unknown>();
  for (const category of catalog.games) {
    try {
      requirementsByCategory.set(category.categoryId, await client.getRequirements(category.categoryId));
    } catch {
      requirementsByCategory.set(category.categoryId, null);
    }
  }

  const existingGames = await ctx.db.select().from(games);
  const gameIdByCategory = new Map<number, string>();
  for (const game of existingGames) {
    if (game.supplierCategoryId !== null) gameIdByCategory.set(game.supplierCategoryId, game.id);
  }

  let productsTouched = 0;
  const syncedGameIds: string[] = [];

  for (const category of catalog.games) {
    const requirements = requirementsByCategory.get(category.categoryId) ?? null;
    let gameId = gameIdByCategory.get(category.categoryId);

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
    } else {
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
        gameId = inserted.id;
      } else {
        const [found] = await ctx.db.select({ id: games.id }).from(games).where(eq(games.code, code)).limit(1);
        if (!found) continue;
        gameId = found.id;
        await ctx.db.update(games).set({ supplierCategoryId: category.categoryId }).where(eq(games.id, gameId));
      }
      gameIdByCategory.set(category.categoryId, gameId);
    }

    syncedGameIds.push(gameId);
    const products = catalog.products.filter((product) => product.categoryId === category.categoryId);

    for (const product of products) {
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

    // Products the supplier no longer lists stay visible in past orders but can't be bought.
    const supplierProductIds = products.map((product) => String(product.itemId));
    if (supplierProductIds.length > 0) {
      await ctx.db
        .update(gameProducts)
        .set({ isActive: false, updatedAt: now })
        .where(and(eq(gameProducts.gameId, gameId), notInArray(gameProducts.supplierProductId, supplierProductIds)));
    } else {
      await ctx.db.update(gameProducts).set({ isActive: false, updatedAt: now }).where(eq(gameProducts.gameId, gameId));
    }
  }

  if (syncedGameIds.length > 0) {
    await ctx.db
      .update(games)
      .set({ isActive: false, updatedAt: now })
      .where(and(isNotNull(games.supplierCategoryId), notInArray(games.id, syncedGameIds)));
  }

  return { games: syncedGameIds.length, products: productsTouched, syncedAt: now };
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
