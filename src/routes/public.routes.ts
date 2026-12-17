import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { AppError } from '../lib/errors';
import { parseQuery } from '../lib/validate';
import type { AppBindings } from '../types';
import { GENRES, type GenreId } from '../catalog/allowed';
import { catalogueSections, getGameByCode, listGames, listGenres } from '../services/catalog.service';
import { artworkMap } from '../services/artwork.service';
import { listPlans } from '../services/subscriptions.service';
import { loadEffectiveConfig } from '../services/settings.service';

const routes = new Hono<AppBindings>();

/** Liveness and readiness. The deep probe touches the database once. */
routes.get('/health', async (c) => {
  const deep = c.req.query('deep') === '1' || c.req.query('deep') === 'true';
  if (deep) {
    try {
      await c.get('db').execute(sql`select 1`);
    } catch {
      throw new AppError('INTERNAL_ERROR', 'Database is unreachable');
    }
  }
  return c.json({
    status: 'ok',
    environment: c.get('config').environment,
    time: new Date().toISOString(),
  });
});

const genreIds = GENRES.map((genre) => genre.id) as [GenreId, ...GenreId[]];

/** Every edition on sale, filterable by genre, name or canonical game. */
routes.get('/games', async (c) => {
  const query = parseQuery(
    new URL(c.req.url),
    z.object({
      genre: z.enum(genreIds).optional(),
      q: z.string().trim().min(1).max(80).optional(),
      big: z.coerce.number().int().positive().optional(),
    }),
  );
  const games = await listGames({ db: c.get('db'), config: c.get('config') }, query);
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300');
  // Artwork travels beside the catalogue, keyed by canonical slug: one read, no JOIN.
  return c.json({ games, artwork: await artworkMap(c.get('db')) });
});

/** Genres with their canonical games: the homepage section reads this, counts included. */
routes.get('/genres', async (c) => {
  const ctx = { db: c.get('db'), config: c.get('config') };
  const [genres, artwork] = await Promise.all([listGenres(ctx), artworkMap(ctx.db)]);
  c.header('Cache-Control', 'public, max-age=120, s-maxage=600');
  return c.json({ genres, artwork });
});

routes.get('/games/:code', async (c) => {
  const game = await getGameByCode({ db: c.get('db'), config: c.get('config') }, c.req.param('code'));
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300');
  return c.json({ game, artwork: await artworkMap(c.get('db')) });
});

routes.get('/plans', async (c) => {
  const plans = await listPlans({ db: c.get('db'), config: c.get('config') });
  c.header('Cache-Control', 'public, max-age=300, s-maxage=600');
  return c.json({ plans });
});

/** The shop's catalogue, sectioned by the supplier's parent category (the game family). */
routes.get('/catalogue', async (c) => {
  const query = parseQuery(
    new URL(c.req.url),
    z.object({
      big: z.coerce.number().int().positive().optional(),
      limit: z.coerce.number().int().min(1).max(60).default(8),
      sort: z.enum(['name', 'popular']).default('name'),
    }),
  );
  const sections = await catalogueSections(
    { db: c.get('db'), config: c.get('config') },
    { bigCategoryId: query.big, limitPerSection: query.limit, sort: query.sort },
  );
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300');
  return c.json({ sections });
});

/** What the frontend needs to build the payment screen (no secrets). */
routes.get('/payment-details', async (c) => {
  const effective = await loadEffectiveConfig(c.get('db'), {
    fxUsdMga: c.get('config').fxUsdMga,
    topupMarginMga: c.get('config').topupMarginMga,
    orangeMoneyNumber: c.get('config').orangeMoney.number,
    orangeMoneyName: c.get('config').orangeMoney.name,
  });
  c.header('Cache-Control', 'public, max-age=60, s-maxage=120');
  return c.json({
    orangeMoney: { number: effective.orangeMoneyNumber ?? null, name: effective.orangeMoneyName },
    currency: 'MGA',
  });
});

export default routes;
