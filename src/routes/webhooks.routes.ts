import { Hono } from 'hono';
import { z } from 'zod';
import { timingSafeEqual } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import { isTimestampFresh } from '../lib/request-freshness';
import { parse } from '../lib/validate';
import { rateLimit } from '../middleware/app';
import type { AppBindings } from '../types';
import { ingestSms } from '../services/sms-ingest.service';
import {
  handleShop2TopupWebhook,
  verifyShop2TopupSignature,
} from '../services/shop2topup-webhook.service';

const routes = new Hono<AppBindings>();

let weakAuthWarned = false;

/** One log line per isolate so a deployment with neither control enabled is visible. */
function warnWeakAuthOnce(): void {
  if (weakAuthWarned) return;
  weakAuthWarned = true;
  logger.warn('sms.webhook_weak_auth', {
    hint: 'Neither MACRODROID_IP_ALLOWLIST nor MACRODROID_REQUIRE_FRESHNESS limits this webhook',
  });
}

const smsSchema = z.object({
  sender: z.string().trim().min(1).max(80),
  message: z.string().min(1).max(2000),
  receivedAt: z.string().max(40).optional(),
  provider: z.string().max(40).optional(),
});

/**
 * MacroDroid posts every SMS from the Orange Money number here. Authentication is
 * a shared secret compared in constant time, optionally restricted to the
 * sender's IP (the phone's public address changes, so this is opt-in).
 * The endpoint returns 200 for a duplicate so the phone stops retrying.
 */
routes.post('/macrodroid', rateLimit({ name: 'webhook.macrodroid', limit: 120, windowSeconds: 60 }), async (c) => {
  const config = c.get('config');
  const secret = config.macrodroid.secret;
  if (!secret) {
    logger.error('sms.webhook_unconfigured', { requestId: c.get('requestId') });
    throw new AppError('INTERNAL_ERROR', 'The SMS gateway is not configured');
  }

  const ip = c.req.header('cf-connecting-ip') ?? null;
  if (config.macrodroid.ipAllowlist.length > 0 && (!ip || !config.macrodroid.ipAllowlist.includes(ip))) {
    throw new AppError('FORBIDDEN', 'This sender address is not allowed');
  }

  const provided = c.req.header('x-sms-gateway-secret');
  if (!provided || !(await timingSafeEqual(provided, secret))) {
    logger.warn('sms.webhook_bad_secret', { ip, requestId: c.get('requestId') });
    throw new AppError('UNAUTHENTICATED', 'Invalid gateway secret');
  }

  // Freshness guard (not replay protection): a stale timestamp is rejected before
  // the body is read. A modified body with a fresh timestamp is still accepted;
  // external_id dedupe + the payment CAS prevent a double confirmation.
  // Enabled per deployment (MACRODROID_REQUIRE_FRESHNESS).
  if (config.macrodroid.requireFreshness) {
    const timestamp = c.req.header('x-sms-timestamp');
    if (!isTimestampFresh(timestamp, config.macrodroid.freshnessToleranceSeconds)) {
      logger.warn('sms.webhook_stale', { ip, requestId: c.get('requestId'), hasTimestamp: Boolean(timestamp) });
      throw new AppError('UNAUTHENTICATED', 'Missing or stale request timestamp');
    }
  }

  if (!config.macrodroid.requireFreshness && config.macrodroid.ipAllowlist.length === 0) {
    warnWeakAuthOnce();
  }

  const rawBody = await c.req.text();
  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Body must be JSON');
  }
  const body = parse(json, smsSchema);

  const result = await ingestSms(
    { db: c.get('db'), config },
    {
      sender: body.sender,
      message: body.message,
      receivedAt: body.receivedAt,
      provider: body.provider,
      rawBody,
      ip,
      requestId: c.get('requestId'),
    },
  );
  // Always 200: a non-2xx makes the phone retry the same payment forever.
  return c.json(result);
});

routes.post('/shop2topup', rateLimit({ name: 'webhook.shop2topup', limit: 300, windowSeconds: 60 }), async (c) => {
  const config = c.get('config');
  const rawBody = await c.req.text();
  const signatureHeader = c.req.header('x-shop2topup-signature') ?? null;

  /*
   * Shop2Topup validates a webhook URL with an unsigned POST and only reveals the
   * signing secret once the URL is saved. Answer that probe 2xx and write nothing:
   * a request that claims an event still has to be signed.
   */
  if (signatureHeader === null) {
    logger.info('s2u.webhook.probe', {
      requestId: c.get('requestId'),
      event: c.req.header('x-shop2topup-event') ?? null,
      bytes: rawBody.length,
      ip: c.req.header('cf-connecting-ip') ?? null,
    });
    return c.json({ status: 'ok' });
  }

  if (!config.s2u.webhookSecret) {
    logger.error('s2u.webhook_unconfigured', { requestId: c.get('requestId') });
    throw new AppError('INTERNAL_ERROR', 'The supplier webhook is not configured');
  }

  if (!(await verifyShop2TopupSignature(rawBody, signatureHeader, config.s2u.webhookSecret))) {
    logger.warn('s2u.webhook_bad_signature', { requestId: c.get('requestId') });
    throw new AppError('UNAUTHENTICATED', 'Invalid webhook signature');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Body must be JSON');
  }

  const result = await handleShop2TopupWebhook(
    { db: c.get('db'), config },
    {
      event: c.req.header('x-shop2topup-event') ?? 'unknown',
      rawBody,
      payload,
      ip: c.req.header('cf-connecting-ip') ?? null,
    },
  );
  return c.json(result);
});

routes.get('/shop2topup', (c) => c.json({ status: 'ok', hint: 'POST signed webhooks here' }));

export default routes;
