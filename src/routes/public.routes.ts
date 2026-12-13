import { Hono } from 'hono';
import { sql } from 'drizzle-orm';
import { AppError } from '../lib/errors';
import type { AppBindings } from '../types';
import { getGameByCode, listGames } from '../services/catalog.service';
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

routes.get('/games', async (c) => {
  const games = await listGames({ db: c.get('db'), config: c.get('config') });
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300');
  return c.json({ games });
});

routes.get('/games/:code', async (c) => {
  const game = await getGameByCode({ db: c.get('db'), config: c.get('config') }, c.req.param('code'));
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300');
  return c.json({ game });
});

routes.get('/plans', async (c) => {
  const plans = await listPlans({ db: c.get('db'), config: c.get('config') });
  c.header('Cache-Control', 'public, max-age=300, s-maxage=600');
  return c.json({ plans });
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
