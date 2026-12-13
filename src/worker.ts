import { createApp } from './app';
import { createDb } from './db/client';
import { loadConfig, type Env } from './env';
import { logger } from './lib/logger';
import { runCatalogSync, runMaintenance } from './services/reconcile.service';

const app = createApp();

export default {
  fetch: app.fetch,

  /**
   * every 5 minutes → payments, delivery and membership maintenance.
   * daily at 03:00 → catalogue refresh (prices move with the USD/MGA rate).
   */
  async scheduled(controller, env: Env, executionCtx) {
    const config = loadConfig(env);
    const ctx = { db: createDb(config.databaseUrl), config };
    const job = controller.cron === '0 3 * * *' ? runCatalogSync : runMaintenance;
    executionCtx.waitUntil(
      job(ctx)
        .then((result) => logger.info('cron.done', { cron: controller.cron, result: result as unknown as Record<string, unknown> }))
        .catch((error) => logger.error('cron.failed', { cron: controller.cron, error: error instanceof Error ? error.message : String(error) })),
    );
  },
} satisfies ExportedHandler<Env>;
