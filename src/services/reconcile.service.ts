import { and, eq, lt } from 'drizzle-orm';
import { webhookEvents } from '../db/schema';
import { logger } from '../lib/logger';
import type { ServiceContext } from './context';
import { createSupplierClient } from '../integrations/s2u';
import { progressCatalogSync, syncCatalog } from './catalog.service';
import { resolveArtworkBatch } from './artwork.service';
import { reconcileDeliveries, submitOrderDelivery } from './delivery.service';
import { cleanupAuthArtifacts } from './auth.service';
import { applyPaymentEffect, expireStalePayments, findPaymentsMissingEffect } from './payments.service';
import { redactOldPaymentEvents } from './sms-ingest.service';
import { expireSubscriptions } from './subscriptions.service';

export interface JobReport {
  expiredPayments: number;
  effectsRetried: number;
  deliveriesSubmitted: number;
  deliveriesPolled: number;
  subscriptionsExpired: number;
  eventsRedacted: number;
  webhooksPruned: number;
  authChallengesPruned: number;
  sessionsPruned: number;
  /** Products written by a catalogue sweep the daily job started. */
  catalogSynced: number;
  /** Games whose artwork the maintenance run resolved. */
  artworkResolved: number;
}

/**
 * Every five minutes. Each step is idempotent and bounded: the Worker has a CPU
 * budget, and a failure in one step must not stop the others.
 */
export async function runMaintenance(ctx: ServiceContext): Promise<JobReport> {
  const report: JobReport = {
    expiredPayments: 0,
    effectsRetried: 0,
    deliveriesSubmitted: 0,
    deliveriesPolled: 0,
    subscriptionsExpired: 0,
    eventsRedacted: 0,
    webhooksPruned: 0,
    authChallengesPruned: 0,
    sessionsPruned: 0,
    catalogSynced: 0,
    artworkResolved: 0,
  };

  await step('expire_payments', async () => {
    report.expiredPayments = await expireStalePayments(ctx);
  });

  await step('retry_effects', async () => {
    for (const payment of await findPaymentsMissingEffect(ctx)) {
      const effect = await applyPaymentEffect(ctx, payment);
      report.effectsRetried += 1;
      if (effect.orderId && effect.applied && !effect.reviewRequired) {
        await submitOrderDelivery(ctx, effect.orderId);
      }
    }
  });

  await step('deliveries', async () => {
    const result = await reconcileDeliveries(ctx);
    report.deliveriesSubmitted = result.submitted;
    report.deliveriesPolled = result.polled;
  });

  await step('subscriptions', async () => {
    report.subscriptionsExpired = await expireSubscriptions(ctx);
  });

  await step('retention', async () => {
    report.eventsRedacted = await redactOldPaymentEvents(ctx);
    const cutoff = new Date(Date.now() - 30 * 86_400_000);
    const pruned = await ctx.db
      .delete(webhookEvents)
      .where(and(lt(webhookEvents.createdAt, cutoff), eq(webhookEvents.status, 'APPLIED')))
      .returning({ id: webhookEvents.id });
    report.webhooksPruned = pruned.length;
  });

  await step('auth_cleanup', async () => {
    const removed = await cleanupAuthArtifacts(ctx);
    report.authChallengesPruned = removed.challenges;
    report.sessionsPruned = removed.sessions;
  });

  // A catalogue bigger than one Worker invocation is written across runs (see syncCatalog).
  await step('catalog_sweep', async () => {
    const progressed = await progressCatalogSync(ctx);
    if (progressed) report.catalogSynced = progressed.products;
  });

  // Three games per run at most: fills the artwork registry without spending the budget.
  await step('artwork', async () => {
    report.artworkResolved = (await resolveArtworkBatch(ctx)).processed;
  });

  logger.info('cron.maintenance', report as unknown as Record<string, unknown>);
  return report;
}

/** Daily catalog refresh, triggered by the `0 3 * * *` cron. */
export async function runCatalogSync(ctx: ServiceContext) {
  const result = await syncCatalog(ctx, createSupplierClient(ctx.config));
  logger.info('cron.catalog_sync', { games: result.games, products: result.products });
  return result;
}

async function step(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    // The cause carries the driver's own message; without it the log only says "Failed query".
    const cause = error instanceof Error && error.cause instanceof Error ? ` (cause: ${error.cause.message})` : '';
    logger.error('cron.step_failed', { step: name, error: `${error instanceof Error ? error.message : String(error)}${cause}` });
  }
}

