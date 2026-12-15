import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  contextMiddleware,
  handleError,
  notFoundHandler,
  requireCustomer,
  resolveConfig,
} from './middleware/app';
import { buildOpenApiDocument } from './openapi';
import publicRoutes from './routes/public.routes';
import authRoutes from './routes/auth.routes';
import customerRoutes from './routes/customer.routes';
import orderRoutes from './routes/orders.routes';
import reviewRoutes from './routes/reviews.routes';
import checkoutRoutes from './routes/checkout.routes';
import webhookRoutes from './routes/webhooks.routes';
import adminRoutes from './routes/admin.routes';
import docsRoutes from './routes/docs.routes';
import type { AppBindings } from './types';

export function createApp() {
  const app = new Hono<AppBindings>();

  app.use('*', contextMiddleware);
  app.use(
    '*',
    cors({
      // Exact origin echo: sessions travel in cookies, so `*` is never allowed.
      origin: (origin, c) => {
        const config = resolveConfig(c.env);
        if (config.corsOrigins.includes('*')) return origin;
        return config.corsOrigins.includes(origin) ? origin : null;
      },
      credentials: true,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type', 'X-Request-Id', 'X-Sms-Gateway-Secret'],
      exposeHeaders: ['X-Request-Id', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'Retry-After'],
      maxAge: 86400,
    }),
  );

  app.onError(handleError);
  app.notFound(notFoundHandler);

  app.get('/', (c) =>
    c.json({
      service: 'Staoky API',
      version: '1.0.0',
      docs: c.get('config').docsEnabled ? '/docs' : null,
      openapi: c.get('config').docsEnabled ? '/openapi.json' : null,
    }),
  );

  app.get('/openapi.json', (c) => {
    if (!c.get('config').docsEnabled) return c.notFound();
    return c.json(buildOpenApiDocument(c.get('config').publicBaseUrl));
  });

  app.route('/docs', docsRoutes);

  const v1 = new Hono<AppBindings>();
  v1.route('/', publicRoutes);
  v1.route('/auth', authRoutes);
  // Middleware is attached at the mount point: a `use('*')` inside a sub-app
  // mounted on '/' would leak onto every later route.
  v1.use('/me', requireCustomer);
  v1.use('/me/*', requireCustomer);
  // /v1/player/verify is deliberately public: it runs before the email is known.
  v1.use('/orders', requireCustomer);
  v1.use('/orders/*', requireCustomer);
  v1.route('/', customerRoutes);
  v1.route('/', orderRoutes);
  v1.route('/', reviewRoutes);
  v1.route('/checkout', checkoutRoutes);
  v1.route('/webhooks', webhookRoutes);
  v1.route('/admin', adminRoutes);
  app.route('/v1', v1);

  return app;
}

export type App = ReturnType<typeof createApp>;
