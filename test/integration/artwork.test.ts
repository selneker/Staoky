import { beforeEach, describe, expect, it } from 'vitest';
import { games } from '../../src/db/schema';
import { saveSetting } from '../../src/services/settings.service';
import { adminSession, api } from '../helpers/api';
import { resetDatabase, testDb } from '../helpers/db';

/**
 * The artwork registry lives in `app_settings`; the storefront only ever sees the
 * entries a strict match confirmed. A `needs_review` entry must stay off the site.
 */
const db = testDb();

const CHECKED = '2026-12-16T10:00:00.000Z';

const REGISTRY = {
  updatedAt: CHECKED,
  entries: {
    'free-fire': {
      status: 'verified',
      igdbGameId: 1,
      matchedName: 'Free Fire',
      coverImage: 'https://images.igdb.com/igdb/image/upload/t_1080p/art1.jpg',
      iconImage: 'https://images.igdb.com/igdb/image/upload/t_cover_big/cov1.jpg',
      imageSource: 'igdb',
      companies: ['Garena'],
      candidates: [],
      checkedAt: CHECKED,
    },
    'mobile-legends-bang-bang': {
      status: 'needs_review',
      igdbGameId: null,
      matchedName: null,
      coverImage: null,
      iconImage: null,
      imageSource: null,
      companies: [],
      candidates: ['Mobile Legends: Bang Bang', 'Mobile Legends'],
      checkedAt: CHECKED,
    },
  },
};

beforeEach(async () => {
  await resetDatabase(db);
  await db.insert(games).values([
    {
      code: 'FREE_FIRE_2',
      name: 'Free Fire',
      bigCategoryId: 2,
      bigCategoryName: 'Free Fire',
      supplierCategoryId: 2,
      genre: 'battle-royale',
    },
    {
      code: 'MOBILE_LEGENDS_264',
      name: 'Mobile Legends',
      bigCategoryId: 264,
      bigCategoryName: 'Mobile Legends: Bang Bang',
      supplierCategoryId: 264,
      genre: 'moba',
    },
  ]);
  await saveSetting(db, 'game_artwork', REGISTRY);
});

describe('artwork in the public payloads', () => {
  it('publishes confirmed artwork and nothing else', async () => {
    const response = await api<{ artwork: Record<string, { coverImage: string; iconImage: string }> }>('/v1/games');

    expect(response.status).toBe(200);
    // The vendored asset is always published; the registry adds only what it verified.
    expect(Object.keys(response.body.artwork).sort()).toEqual(['age-of-magic', 'free-fire']);
    expect(response.body.artwork['mobile-legends-bang-bang' as keyof typeof response.body.artwork]).toBeUndefined();
    expect(response.body.artwork['free-fire']).toMatchObject({
      coverImage: REGISTRY.entries['free-fire'].coverImage,
      iconImage: REGISTRY.entries['free-fire'].iconImage,
      imageStatus: 'verified',
    });
  });

  it('travels with the homepage genres and the game detail', async () => {
    const genres = await api<{ artwork: Record<string, unknown> }>('/v1/genres');
    expect(genres.status).toBe(200);
    expect(Object.keys(genres.body.artwork)).toContain('free-fire');

    const detail = await api<{ artwork: Record<string, unknown>; game: { canonical: { slug: string } } }>(
      '/v1/games/FREE_FIRE_2',
    );
    expect(detail.status).toBe(200);
    expect(detail.body.game.canonical.slug).toBe('free-fire');
    expect(detail.body.artwork['free-fire']).toBeTruthy();
  });
});

describe('GET /v1/admin/artwork', () => {
  it('counts what is complete and what a human must review', async () => {
    const adminToken = await adminSession();
    const response = await api<{
      audit: {
        total: number;
        complete: number;
        incomplete: number;
        missing: number;
        needsReview: number;
        pending: number;
        rows: Array<{ slug: string; status: string; candidates: string[] }>;
      };
    }>('/v1/admin/artwork', { token: adminToken });

    expect(response.status).toBe(200);
    expect(response.body.audit).toMatchObject({
      total: 2,
      complete: 1,
      incomplete: 0,
      missing: 0,
      needsReview: 1,
      pending: 0,
    });
    const review = response.body.audit.rows.find((row) => row.slug === 'mobile-legends-bang-bang');
    expect(review?.status).toBe('needs_review');
    expect(review?.candidates).toHaveLength(2);
  });
});