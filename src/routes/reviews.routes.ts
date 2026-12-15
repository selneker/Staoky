import { Hono } from 'hono';
import { z } from 'zod';
import { parseJson, parseQuery } from '../lib/validate';
import { currentCustomer, rateLimit } from '../middleware/app';
import { audit } from '../services/audit.service';
import { dismissReviewInvite, listReviews, reviewInvite, submitReview } from '../services/reviews.service';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();

const listSchema = z.object({
  gameId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

const reviewSchema = z.object({
  gameId: z.uuid(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});

/** Public: the average, the count and the latest reviews, all from stored rows. */
routes.get('/reviews', async (c) => {
  const query = parseQuery(new URL(c.req.url), listSchema);
  const result = await listReviews({ db: c.get('db'), config: c.get('config') }, { gameId: query.gameId, limit: query.limit });
  c.header('Cache-Control', 'public, max-age=60, s-maxage=300');
  return c.json(result);
});

/** The invitation state of the signed-in customer; nothing is shown beyond the threshold. */
routes.get('/me/review-invite', async (c) => {
  const invite = await reviewInvite({ db: c.get('db'), config: c.get('config') }, currentCustomer(c).id);
  c.header('Cache-Control', 'private, no-store');
  return c.json(invite);
});

routes.post('/me/review-invite/dismiss', rateLimit({ name: 'review.dismiss', limit: 10, windowSeconds: 600 }), async (c) => {
  const result = await dismissReviewInvite({ db: c.get('db'), config: c.get('config') }, currentCustomer(c).id);
  return c.json(result);
});

routes.post('/me/reviews', rateLimit({ name: 'review.submit', limit: 10, windowSeconds: 600 }), async (c) => {
  const customer = currentCustomer(c);
  const body = await parseJson(c.req.raw, reviewSchema);
  const review = await submitReview({ db: c.get('db'), config: c.get('config') }, customer.id, body);
  await audit(c.get('db'), {
    actorType: 'CUSTOMER',
    actorId: customer.id,
    action: 'review.submitted',
    targetType: 'game',
    targetId: body.gameId,
    metadata: { rating: review.rating, hasComment: review.comment !== null },
    requestId: c.get('requestId'),
  });
  return c.json({ review }, 201);
});

export default routes;
