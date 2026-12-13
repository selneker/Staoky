import { Hono } from 'hono';
import { swaggerUI } from '@hono/swagger-ui';
import { AppError } from '../lib/errors';
import { buildOpenApiDocument } from '../openapi';
import type { AppBindings } from '../types';

const routes = new Hono<AppBindings>();

routes.use('*', async (c, next) => {
  if (!c.get('config').docsEnabled) throw new AppError('NOT_FOUND', 'API documentation is disabled');
  await next();
});

routes.get('/', swaggerUI({ url: '/docs/spec', title: 'GasyTopup API' }));
routes.get('/spec', (c) => c.json(buildOpenApiDocument(c.get('config').publicBaseUrl)));

export default routes;
