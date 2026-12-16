import { beforeEach, describe, expect, it } from 'vitest';
import { gameProducts, games } from '../../src/db/schema';
import { api } from '../helpers/api';
import { resetDatabase, testConfig, testDb } from '../helpers/db';

/**
 * The public catalogue on a real database: one row per regional edition, the
 * genre from Staoky's allowlist, the kind of every product, and the homepage
 * threshold counted on canonical games only.
 *
 * Supplier parents used here are real ones: 2 Free Fire, 264 Mobile Legends,
 * 3/193/194/195/272/273/274/275 the gacha-RPG family.
 */
const db = testDb();

const GACHA_PARENTS = [3, 193, 194, 195, 272, 273, 274, 275];

interface SeedGame {
  code: string;
  name: string;
  parentId: number | null;
  genre: string | null;
  active?: boolean;
  products: Array<{ supplierId: string; name: string; kind: string; price?: number; active?: boolean }>;
}

const CATALOGUE: SeedGame[] = [
  {
    code: 'FREE_FIRE_2',
    name: 'Free Fire',
    parentId: 2,
    genre: 'battle-royale',
    products: [
      { supplierId: '1', name: '100 Diamonds', kind: 'currency' },
      { supplierId: '2', name: '520 Diamonds', kind: 'currency', price: 24000 },
      { supplierId: '3', name: 'Weekly Membership', kind: 'subscription' },
    ],
  },
  {
    code: 'DIRECT_TOPUP_BRAZIL_473',
    name: 'Direct Topup Brazil',
    parentId: 2,
    genre: 'battle-royale',
    products: [{ supplierId: '4', name: 'Diamond Pass', kind: 'pass', price: 9000 }],
  },
  {
    code: 'MOBILE_LEGENDS_14',
    name: 'Mobile Legends: Bang Bang',
    parentId: 264,
    genre: 'moba',
    products: [
      { supplierId: '5', name: '86 Diamonds', kind: 'currency' },
      { supplierId: '6', name: 'Starter Bundle', kind: 'bundle' },
      { supplierId: '7', name: 'Promo code', kind: 'other' },
      { supplierId: '8', name: 'Retired pack', kind: 'currency', active: false },
    ],
  },
  {
    code: 'RETIRED_GAME_999',
    name: 'Retired Game',
    parentId: 2,
    genre: 'battle-royale',
    active: false,
    products: [{ supplierId: '9', name: '100 Diamonds', kind: 'currency' }],
  },
  ...GACHA_PARENTS.map((parentId, index) => ({
    code: `GACHA_${parentId}`,
    name: `Gacha ${parentId}`,
    parentId,
    genre: 'gacha-rpg',
    products: [{ supplierId: `1${index}`, name: '300 Crystals', kind: 'currency' }],
  })),
];

async function seed(): Promise<void> {
  for (const entry of CATALOGUE) {
    const [row] = await db
      .insert(games)
      .values({
        code: entry.code,
        name: entry.name,
        bigCategoryId: entry.parentId,
        bigCategoryName: entry.parentId === null ? null : `parent-${entry.parentId}`,
        genre: entry.genre,
        sortOrder: entry.parentId ?? 0,
        isActive: entry.active ?? true,
      })
      .returning({ id: games.id });

    await db.insert(gameProducts).values(
      entry.products.map((product) => ({
        gameId: row!.id,
        supplierProductId: product.supplierId,
        name: product.name,
        kind: product.kind,
        priceMga: product.price ?? 5000,
        costUsd: '1.000000',
        isActive: product.active ?? true,
      })),
    );
  }
}

beforeEach(async () => {
  await resetDatabase(db);
  await seed();
});

interface GameRow {
  code: string;
  genre: string | null;
  genreName: string | null;
  canonicalSlug: string | null;
  bigCategoryId: number | null;
  productCount: number;
}

describe('GET /v1/games', () => {
  it('serves every active edition with its genre and canonical slug', async () => {
    const response = await api<{ games: GameRow[] }>('/v1/games');
    expect(response.status).toBe(200);
    const freeFire = response.body.games.find((game) => game.code === 'FREE_FIRE_2')!;
    expect(freeFire).toMatchObject({
      genre: 'battle-royale',
      genreName: 'Battle royale',
      canonicalSlug: 'free-fire',
      bigCategoryId: 2,
      productCount: 3,
    });
    // A retired game and its packs never reach the shop.
    expect(response.body.games.map((game) => game.code)).not.toContain('RETIRED_GAME_999');
  });

  it('filters by genre without losing the small ones', async () => {
    const moba = await api<{ games: GameRow[] }>('/v1/games?genre=moba');
    expect(moba.body.games.map((game) => game.code)).toEqual(['MOBILE_LEGENDS_14']);
  });

  it('searches on the name, case-insensitively', async () => {
    const response = await api<{ games: GameRow[] }>('/v1/games?q=brazil');
    expect(response.body.games.map((game) => game.code)).toEqual(['DIRECT_TOPUP_BRAZIL_473']);
  });

  it('filters one canonical game by supplier parent', async () => {
    const response = await api<{ games: GameRow[] }>('/v1/games?big=2');
    expect(response.body.games.map((game) => game.code).sort()).toEqual(['DIRECT_TOPUP_BRAZIL_473', 'FREE_FIRE_2']);
  });

  it('rejects an unknown genre instead of answering an empty shop', async () => {
    const response = await api('/v1/games?genre=not-a-genre');
    expect(response.status).toBe(400);
  });
});

describe('GET /v1/genres', () => {
  it('counts canonical games, not editions, and flags the homepage threshold', async () => {
    const response = await api<{
      genres: Array<{ id: string; name: string; gameCount: number; productCount: number; meetsThreshold: boolean; games: Array<{ slug: string; code: string }> }>;
    }>('/v1/genres');
    expect(response.status).toBe(200);

    const byId = new Map(response.body.genres.map((genre) => [genre.id, genre]));
    expect(byId.has('sports')).toBe(false);

    // Two editions of Free Fire stay one canonical game.
    const battleRoyale = byId.get('battle-royale')!;
    expect(battleRoyale.gameCount).toBe(1);
    expect(battleRoyale.productCount).toBe(4);
    expect(battleRoyale.meetsThreshold).toBe(false);
    expect(battleRoyale.games[0]).toMatchObject({ slug: 'free-fire', code: 'FREE_FIRE_2' });

    // Eight distinct gacha games clear the threshold; the retired ninth does not count.
    const gacha = byId.get('gacha-rpg')!;
    expect(gacha.gameCount).toBe(8);
    expect(gacha.meetsThreshold).toBe(true);
  });
});

describe('GET /v1/games/:code', () => {
  it('returns only the product kinds the game sells, with counts', async () => {
    const response = await api<{
      game: {
        genre: string;
        genreName: string;
        canonical: { slug: string; genre: string };
        kinds: Array<{ kind: string; count: number }>;
        products: Array<{ name: string; kind: string }>;
        variants: Array<{ code: string }>;
      };
    }>('/v1/games/MOBILE_LEGENDS_14');

    expect(response.status).toBe(200);
    expect(response.body.game.genre).toBe('moba');
    expect(response.body.game.canonical).toMatchObject({ slug: 'mobile-legends-bang-bang', genre: 'moba' });
    // currency, bundle and other, never the empty pass or the inactive pack.
    expect(response.body.game.kinds).toEqual([
      { kind: 'currency', count: 1 },
      { kind: 'bundle', count: 1 },
      { kind: 'other', count: 1 },
    ]);
    expect(response.body.game.products.map((product) => product.name)).not.toContain('Retired pack');
  });

  it('keeps every regional edition of the game reachable from the detail', async () => {
    const response = await api<{ game: { code: string; variants: Array<{ code: string; name: string }> } }>(
      '/v1/games/FREE_FIRE_2',
    );
    expect(response.body.game.variants.map((variant) => variant.code).sort()).toEqual([
      'DIRECT_TOPUP_BRAZIL_473',
      'FREE_FIRE_2',
    ]);
  });

  it('carries every edition with its own packs and counts, and a readable region name', async () => {
    const response = await api<{
      game: {
        editions: Array<{
          code: string;
          regionLabel: string;
          products: Array<{ name: string }>;
          kinds: Array<{ kind: string; count: number }>;
        }>;
      };
    }>('/v1/games/FREE_FIRE_2');

    expect(response.status).toBe(200);
    const byCode = new Map(response.body.game.editions.map((edition) => [edition.code, edition]));
    // The retired edition of the same parent stays out.
    expect([...byCode.keys()].sort()).toEqual(['DIRECT_TOPUP_BRAZIL_473', 'FREE_FIRE_2']);

    const brazil = byCode.get('DIRECT_TOPUP_BRAZIL_473')!;
    expect(brazil.regionLabel).toBe('Brazil');
    expect(brazil.products.map((product) => product.name)).toEqual(['Diamond Pass']);
    expect(brazil.kinds).toEqual([{ kind: 'pass', count: 1 }]);

    // A name the mapping does not know keeps the supplier's own label.
    const home = byCode.get('FREE_FIRE_2')!;
    expect(home.regionLabel).toBe('Free Fire');
    expect(home.products.map((product) => product.name).sort()).toEqual([
      '100 Diamonds',
      '520 Diamonds',
      'Weekly Membership',
    ]);
    expect(home.kinds).toEqual([
      { kind: 'currency', count: 2 },
      { kind: 'subscription', count: 1 },
    ]);
  });
});