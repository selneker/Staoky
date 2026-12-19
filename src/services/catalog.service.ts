import { and, asc, desc, eq, ilike, notInArray, isNotNull, sql } from 'drizzle-orm';
import { games, gameProducts } from '../db/schema';
import { AppError } from '../lib/errors';
import { numberOf, recordOf } from '../lib/http';
import { priceWithMargin } from '../lib/money';
import { createSupplierClient, type SupplierClient, type SupplierRequirement } from '../integrations/s2u';
import { GENRES, allowedGame, filterSupplierCatalog, genreLabel, type GenreId } from '../catalog/allowed';
import { PRODUCT_KINDS, classifyKind, type ProductKind } from '../catalog/kind';
import { regionLabel } from '../catalog/region';
import type { ServiceContext } from './context';
import { deleteSetting, getSetting, loadEffectiveConfig, saveSetting } from './settings.service';

export interface GameSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  regionNote: string | null;
  /** The supplier parent is the canonical game; the row itself is one edition. */
  bigCategoryId: number | null;
  bigCategoryName: string | null;
  /** Staoky's genre id and its label, or null for a game the sweep could not place. */
  genre: string | null;
  genreName: string | null;
  /** Canonical slug from the allowlist: artwork and grouping key off it. */
  canonicalSlug: string | null;
  productCount: number;
  minPriceMga: number | null;
}

export interface GameFilters {
  genre?: string;
  /** Case-insensitive match on the game name. */
  q?: string;
  /** One canonical game only, by supplier parent id. */
  big?: number;
}

/** The shop's games: one row per regional edition, filtered to what is on sale. */
export async function listGames(ctx: ServiceContext, filters: GameFilters = {}): Promise<GameSummary[]> {
  const where = [eq(games.isActive, true)];
  if (filters.genre) where.push(eq(games.genre, filters.genre));
  if (filters.q) where.push(ilike(games.name, `%${filters.q.trim()}%`));
  if (filters.big !== undefined) where.push(eq(games.bigCategoryId, filters.big));

  const rows = await ctx.db
    .select({
      id: games.id,
      code: games.code,
      name: games.name,
      description: games.description,
      imageUrl: games.imageUrl,
      regionNote: games.regionNote,
      bigCategoryId: games.bigCategoryId,
      bigCategoryName: games.bigCategoryName,
      genre: games.genre,
      productCount: sql<number>`count(${gameProducts.id})::int`,
      minPriceMga: sql<number | null>`min(${gameProducts.priceMga})::int`,
    })
    .from(games)
    .leftJoin(gameProducts, and(eq(gameProducts.gameId, games.id), eq(gameProducts.isActive, true)))
    .where(and(...where))
    .groupBy(
      games.id,
      games.code,
      games.name,
      games.description,
      games.imageUrl,
      games.regionNote,
      games.bigCategoryId,
      games.bigCategoryName,
      games.genre,
    )
    .orderBy(asc(games.sortOrder), asc(games.name));

  return rows.map((row) => {
    const canonical = allowedGame(row.bigCategoryId);
    return {
      ...row,
      genreName: row.genre ? genreLabel(row.genre as GenreId) : null,
      canonicalSlug: canonical?.slug ?? null,
    };
  });
}

/** One canonical game as the site needs it: how to link it, how many packs, which editions. */
export interface GenreGame {
  slug: string;
  name: string;
  /** The edition a card links to: the one carrying the most packs. */
  code: string;
  productCount: number;
  editionCount: number;
}

export interface GenreSummary {
  id: string;
  name: string;
  /** Distinct canonical games, never editions: what the homepage threshold counts. */
  gameCount: number;
  productCount: number;
  meetsThreshold: boolean;
  games: GenreGame[];
}

/**
 * The eleven-slot marquee needs eight distinct games to scroll without repeating
 * one. A genre below that stays out of the homepage; its games stay on /games,
 * where no threshold applies.
 */
export const HOMEPAGE_MIN_GAMES = 8;

/** Genres with their canonical games, richest first. */
export async function listGenres(ctx: ServiceContext): Promise<GenreSummary[]> {
  const rows = await ctx.db
    .select({
      code: games.code,
      name: games.name,
      bigCategoryId: games.bigCategoryId,
      bigCategoryName: games.bigCategoryName,
      genre: games.genre,
      sortOrder: games.sortOrder,
      productCount: sql<number>`count(${gameProducts.id})::int`,
      minPriceMga: sql<number | null>`min(${gameProducts.priceMga})::int`,
    })
    .from(games)
    .leftJoin(gameProducts, and(eq(gameProducts.gameId, games.id), eq(gameProducts.isActive, true)))
    .where(and(eq(games.isActive, true), isNotNull(games.genre)))
    .groupBy(
      games.code,
      games.name,
      games.bigCategoryId,
      games.bigCategoryName,
      games.genre,
      games.sortOrder,
    )
    .orderBy(asc(games.sortOrder), asc(games.name));

  const byGenre = new Map<GenreId, Map<number, GenreGame & { sortOrder: number }>>();
  for (const row of rows) {
    const canonical = allowedGame(row.bigCategoryId);
    if (!canonical || row.bigCategoryId === null || !row.genre) continue;
    const gamesOfGenre = byGenre.get(canonical.genre) ?? new Map();
    const current = gamesOfGenre.get(row.bigCategoryId);
    if (!current) {
      gamesOfGenre.set(row.bigCategoryId, {
        slug: canonical.slug,
        name: canonical.name,
        code: row.code,
        productCount: row.productCount,
        editionCount: 1,
        sortOrder: row.sortOrder,
      });
    } else {
      current.productCount += row.productCount;
      current.editionCount += 1;
      // The edition with the most packs is the one a card links to.
      if (row.productCount > current.productCount - row.productCount) current.code = row.code;
    }
    byGenre.set(canonical.genre, gamesOfGenre);
  }

  return [...byGenre.entries()]
    .map(([id, gamesOfGenre]) => {
      const list = [...gamesOfGenre.values()].sort(
        (a, b) => b.productCount - a.productCount || a.sortOrder - b.sortOrder,
      );
      return {
        id,
        name: genreLabel(id),
        gameCount: list.length,
        productCount: list.reduce((total, game) => total + game.productCount, 0),
        meetsThreshold: list.length >= HOMEPAGE_MIN_GAMES,
        games: list.map(({ sortOrder: _sortOrder, ...game }) => game),
      };
    })
    .sort((a, b) => b.gameCount - a.gameCount || a.name.localeCompare(b.name));
}

/** The genre list itself, so a client can render chips without inventing ids. */
export function knownGenres(): Array<{ id: string; name: string }> {
  return GENRES.map((genre) => ({ id: genre.id, name: genre.label }));
}

/** A section card: the edition row plus its parent, without the genre extras. */
export interface CatalogueGame {
  id: string;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  regionNote: string | null;
  bigCategoryId: number | null;
  bigCategoryName: string | null;
  productCount: number;
  minPriceMga: number | null;
}

export interface CatalogueSection {
  bigCategoryId: number | null;
  bigCategoryName: string | null;
  /** Every game of the section, even when `games` is capped. */
  gameCount: number;
  games: CatalogueGame[];
}

/** One section per parent category, games capped: what the shop shows before "Voir plus". */
export function groupSections(rows: CatalogueGame[], limitPerSection: number): CatalogueSection[] {
  const sections = new Map<number | null, CatalogueSection>();
  for (const row of rows) {
    const section =
      sections.get(row.bigCategoryId) ??
      ({ bigCategoryId: row.bigCategoryId, bigCategoryName: row.bigCategoryName, gameCount: 0, games: [] } satisfies CatalogueSection);
    section.gameCount += 1;
    if (section.games.length < limitPerSection) section.games.push(row);
    sections.set(row.bigCategoryId, section);
  }
  return [...sections.values()];
}

/**
 * The catalogue sectioned by parent category, or the games of one section only.
 * `popular` orders by pack count — a proxy until orders say otherwise.
 */
export async function catalogueSections(
  ctx: ServiceContext,
  options: { bigCategoryId?: number; limitPerSection: number; sort?: 'name' | 'popular' },
): Promise<CatalogueSection[]> {
  const rows = await ctx.db
    .select({
      id: games.id,
      code: games.code,
      name: games.name,
      description: games.description,
      imageUrl: games.imageUrl,
      regionNote: games.regionNote,
      bigCategoryId: games.bigCategoryId,
      bigCategoryName: games.bigCategoryName,
      productCount: sql<number>`count(${gameProducts.id})::int`,
      minPriceMga: sql<number | null>`min(${gameProducts.priceMga})::int`,
    })
    .from(games)
    .leftJoin(gameProducts, and(eq(gameProducts.gameId, games.id), eq(gameProducts.isActive, true)))
    .where(
      options.bigCategoryId === undefined
        ? eq(games.isActive, true)
        : and(eq(games.isActive, true), eq(games.bigCategoryId, options.bigCategoryId)),
    )
    .groupBy(
      games.id,
      games.code,
      games.name,
      games.description,
      games.imageUrl,
      games.regionNote,
      games.bigCategoryId,
      games.bigCategoryName,
    )
    .orderBy(options.sort === 'popular' ? desc(sql`count(${gameProducts.id})`) : asc(games.name));

  const sections = groupSections(rows, options.limitPerSection);
  if (options.sort === 'popular') return sections.sort((a, b) => b.gameCount - a.gameCount);
  // Games the supplier gives no parent category keep their own section, and it goes last.
  return sections.sort((a, b) => {
    const left = a.bigCategoryName ?? '';
    const right = b.bigCategoryName ?? '';
    if (left === right) return 0;
    if (left === '') return 1;
    if (right === '') return -1;
    return left.localeCompare(right);
  });
}

/** What a pack shows in a grid: no supplier internals, only what the card prints. */
export interface EditionProduct {
  id: string;
  name: string;
  description: string | null;
  kind: ProductKind;
  priceMga: number;
  inStock: boolean;
  /** Supplier fields the pack needs (server, zone, …), normalized for the checkout form. */
  requirements: SupplierRequirement[];
}

/**
 * One regional edition of a canonical game, with the packs it sells. The detail
 * page owns the choice: everything it needs to switch region is already here, so
 * no request runs per selection.
 */
export interface GameEdition {
  /** The edition's `games.id`: what `createOrder` checks as `gameId`. */
  id: string;
  code: string;
  name: string;
  /** Display name: the region alone when the mapping is reliable, else the supplier label. */
  regionLabel: string;
  regionNote: string | null;
  kinds: Array<{ kind: ProductKind; count: number }>;
  products: EditionProduct[];
}

/** The kinds a set of packs actually sells, in the site's order. */
function countKinds(products: ReadonlyArray<{ kind: string }>): Array<{ kind: ProductKind; count: number }> {
  const counts = new Map<ProductKind, number>();
  for (const product of products) {
    const kind = product.kind as ProductKind;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return PRODUCT_KINDS.filter((kind) => counts.has(kind)).map((kind) => ({ kind, count: counts.get(kind) ?? 0 }));
}

/**
 * Every active edition of a game and its packs. `scope` is the parent when the row
 * has one, and the row itself otherwise: a catalogue entry the supplier never gave
 * a parent still gets a page.
 */
async function loadEditions(
  ctx: ServiceContext,
  scope: { bigCategoryId: number | null; gameId: string },
): Promise<GameEdition[]> {
  const rows = await ctx.db
    .select({
      gameId: games.id,
      code: games.code,
      name: games.name,
      regionNote: games.regionNote,
      productId: gameProducts.id,
      productName: gameProducts.name,
      description: gameProducts.description,
      kind: gameProducts.kind,
      priceMga: gameProducts.priceMga,
      inStock: gameProducts.inStock,
      requirements: gameProducts.requirements,
    })
    .from(games)
    .leftJoin(gameProducts, and(eq(gameProducts.gameId, games.id), eq(gameProducts.isActive, true)))
    .where(
      and(
        eq(games.isActive, true),
        scope.bigCategoryId === null ? eq(games.id, scope.gameId) : eq(games.bigCategoryId, scope.bigCategoryId),
      ),
    )
    .orderBy(asc(games.sortOrder), asc(games.name), asc(gameProducts.sortOrder), asc(gameProducts.priceMga));

  const byCode = new Map<string, GameEdition>();
  for (const row of rows) {
    const edition =
      byCode.get(row.code) ??
      ({
        id: row.gameId,
        code: row.code,
        name: row.name,
        regionLabel: regionLabel(row.name),
        regionNote: row.regionNote,
        kinds: [],
        products: [],
      } satisfies GameEdition);

    if (row.productId !== null && row.productName !== null && row.priceMga !== null && row.inStock !== null) {
      edition.products.push({
        id: row.productId,
        name: row.productName,
        description: row.description,
        kind: row.kind as ProductKind,
        priceMga: row.priceMga,
        inStock: row.inStock,
        requirements: requirementsOf(row.requirements),
      });
    }
    byCode.set(row.code, edition);
  }

  for (const edition of byCode.values()) edition.kinds = countKinds(edition.products);
  return [...byCode.values()];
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
      kind: gameProducts.kind,
      priceMga: gameProducts.priceMga,
      inStock: gameProducts.inStock,
      requirements: gameProducts.requirements,
      sortOrder: gameProducts.sortOrder,
    })
    .from(gameProducts)
    .where(and(eq(gameProducts.gameId, game.id), eq(gameProducts.isActive, true)))
    .orderBy(asc(gameProducts.sortOrder), asc(gameProducts.priceMga));

  // Only the kinds this game actually sells, so a tab never opens on nothing.
  const kinds = countKinds(products);

  // The sibling categories of the same game: the edition the player picks, each
  // with its own packs. One query, so the detail page switches region in place
  // instead of asking the Worker for a render per selection.
  const editions = await loadEditions(ctx, { bigCategoryId: game.bigCategoryId, gameId: game.id });

  // The light list older clients read: the same editions, without the packs.
  const variants = editions.map((edition) => ({
    code: edition.code,
    name: edition.name,
    regionNote: edition.regionNote,
    regionLabel: edition.regionLabel,
  }));

  const canonical = allowedGame(game.bigCategoryId);
  return {
    id: game.id,
    code: game.code,
    name: game.name,
    description: game.description,
    imageUrl: game.imageUrl,
    regionNote: game.regionNote,
    bigCategoryId: game.bigCategoryId,
    bigCategoryName: game.bigCategoryName,
    genre: game.genre,
    genreName: game.genre ? genreLabel(game.genre as GenreId) : null,
    /** The canonical game this edition belongs to (name, slug, primary genre). */
    canonical: canonical ?? null,
    kinds,
    products,
    variants,
    editions,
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
 * A Worker invocation may open 50 subrequests, and every database call, every
 * catalogue page and every category's requirements costs one of them. A batch of 10
 * spends about 20 (requirements + the batch insert) plus one deactivation statement
 * per category, which leaves room for the pages themselves.
 */
const DEFAULT_BATCH = 10;

export interface CatalogSyncReport {
  games: number;
  products: number;
  /** Categories written in this run, and how many still wait for the next one. */
  categories: number;
  remaining: number;
  /** Supplier parents left out by the allowlist, so a sweep says what it skipped. */
  excludedParents: number;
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
 * maintenance cron. A processed category deactivates its own dropped products right
 * away; games are deactivated on the closing run only, once the whole catalogue is known.
 */
export async function syncCatalog(
  ctx: ServiceContext,
  client: SupplierClient,
  batchSize = DEFAULT_BATCH,
): Promise<CatalogSyncReport> {
  const now = new Date();
  /*
   * Shop2Topup answers with its whole reseller catalogue: retail cards, streaming,
   * console stores, hardware. Staoky activates only the mobile games it has vetted,
   * so the policy filter runs before anything reaches the tables.
   */
  const full = await client.listCatalog();
  const catalog = filterSupplierCatalog(full.games, full.products);
  const effective = await loadEffectiveConfig(ctx.db, {
    fxUsdMga: ctx.config.fxUsdMga,
    topupMarginMga: ctx.config.topupMarginMga,
    orangeMoneyNumber: ctx.config.orangeMoney.number,
    orangeMoneyName: ctx.config.orangeMoney.name,
  });

  /*
   * Every database call is an HTTP request, and a Worker invocation may open 50 of
   * them, so the games go in one statement and the products of a batch in another:
   * one row per statement would spend the budget on the twenty-fifth game.
   */
  const existing = await ctx.db
    .select({ id: games.id, code: games.code, supplierCategoryId: games.supplierCategoryId })
    .from(games);
  const codeByCategory = new Map(catalog.games.map((category) => [category.categoryId, slugCode(category.name, category.categoryId)]));

  // A renamed category keeps its row and its orders: only its code moves.
  for (const game of existing) {
    if (game.supplierCategoryId === null) continue;
    const code = codeByCategory.get(game.supplierCategoryId);
    if (code === undefined || code === game.code) continue;
    await ctx.db.update(games).set({ code, updatedAt: now }).where(eq(games.id, game.id));
  }

  if (catalog.games.length > 0) {
    await ctx.db
      .insert(games)
      .values(
        catalog.games.map((category) => ({
          code: slugCode(category.name, category.categoryId),
          name: category.name,
          description: category.description ?? null,
          regionNote: category.regionNote ?? null,
          supplierCategoryId: category.categoryId,
          bigCategoryId: category.bigCategoryId ?? null,
          bigCategoryName: category.bigCategoryName ?? null,
          genre: allowedGame(category.bigCategoryId)?.genre ?? null,
          sortOrder: category.categoryId,
        })),
      )
      .onConflictDoUpdate({
        target: games.code,
        set: {
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          regionNote: sql`excluded.region_note`,
          supplierCategoryId: sql`excluded.supplier_category_id`,
          bigCategoryId: sql`excluded.big_category_id`,
          bigCategoryName: sql`excluded.big_category_name`,
          genre: sql`excluded.genre`,
          updatedAt: now,
        },
      });
  }

  const gameIdByCategory = new Map<number, string>();
  for (const game of await ctx.db.select({ id: games.id, supplierCategoryId: games.supplierCategoryId }).from(games)) {
    if (game.supplierCategoryId !== null) gameIdByCategory.set(game.supplierCategoryId, game.id);
  }

  const categoryIds = [...new Set(catalog.products.map((product) => product.categoryId))];
  const after = cursorAfter(await getSetting(ctx.db, 'catalog_sync'));
  const batch = nextBatch(categoryIds, after, batchSize);
  const last = batch.at(-1) ?? after;
  const remaining = categoryIds.filter((id) => id > last).length;

  const values: (typeof gameProducts.$inferInsert)[] = [];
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
      values.push({
        gameId,
        supplierProductId: String(product.itemId),
        name: product.name,
        description: product.description ?? null,
        kind: classifyKind(product.name, product.description),
        priceMga: priceWithMargin(product.price, effective.fxUsdMga, effective.topupMarginMga),
        costUsd: product.price,
        costCurrency: product.currency,
        marginMga: effective.topupMarginMga,
        isActive: true,
        inStock: product.inStock,
        requirements,
        lastSyncedAt: now,
      });
    }
  }

  if (values.length > 0) {
    await ctx.db
      .insert(gameProducts)
      .values(values)
      .onConflictDoUpdate({
        target: [gameProducts.gameId, gameProducts.supplierProductId],
        set: {
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          kind: sql`excluded.kind`,
          priceMga: sql`excluded.price_mga`,
          costUsd: sql`excluded.cost_usd`,
          costCurrency: sql`excluded.cost_currency`,
          marginMga: sql`excluded.margin_mga`,
          inStock: sql`excluded.in_stock`,
          requirements: sql`excluded.requirements`,
          lastSyncedAt: now,
          updatedAt: now,
          isActive: true,
        },
      });
  }
  const productsTouched = values.length;

  /*
   * Products a category no longer carries stay visible in past orders but stop being
   * buyable. One statement per processed category, run after the batch insert (which
   * re-activates what it wrote): bounded work, and safe during a partial sweep because
   * only the categories in this batch are touched.
   */
  for (const categoryId of batch) {
    const gameId = gameIdByCategory.get(categoryId);
    if (!gameId) continue;
    const supplierProductIds = catalog.products
      .filter((item) => item.categoryId === categoryId)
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

  const done = remaining === 0;
  const report = {
    games: gameIdByCategory.size,
    products: productsTouched,
    categories: batch.length,
    remaining,
    excludedParents: catalog.droppedParents,
    done,
    syncedAt: now,
  };
  if (!done) {
    await saveSetting(ctx.db, 'catalog_sync', { afterCategoryId: last });
    return report;
  }

  // Closing run, once per sweep: the whole catalogue is known, so the games it dropped
  // can be hidden in a single statement. One statement per game would blow the budget.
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
