import { createApp } from './app';
import { createDb } from './db/client';
import { loadConfig, type Env } from './env';
import { logger } from './lib/logger';
import { syncExchangeRate } from './services/fx.service';
import { runCatalogSync, runMaintenance } from './services/reconcile.service';

const app = createApp();

/** One entry per cron declared in `wrangler.jsonc`; anything else keeps the shop running. */
const JOBS = {
  '*/5 * * * *': runMaintenance,
  '0 3 * * *': runCatalogSync,
  '0 */6 * * *': syncExchangeRate,
} as const;

export default {
  fetch: app.fetch,

  /**
   * every 5 minutes → payments, delivery and membership maintenance.
   * daily at 03:00 → catalogue refresh (prices move with the USD/MGA rate).
   * every 6 hours → exchange rate from P2P.army (4 calls a day, ~120 a month).
   */
  async scheduled(controller, env: Env, executionCtx) {
    const config = loadConfig(env);
    const ctx = { db: createDb(config.databaseUrl), config };
    const job = JOBS[controller.cron as keyof typeof JOBS] ?? runMaintenance;
    executionCtx.waitUntil(
      job(ctx)
        .then((result) => logger.info('cron.done', { cron: controller.cron, result: result as unknown as Record<string, unknown> }))
        .catch((error) => logger.error('cron.failed', { cron: controller.cron, error: error instanceof Error ? error.message : String(error) })),
    );
  },
} satisfies ExportedHandler<Env>;
