/**
 * Hand-maintained OpenAPI 3.1 document. It is the contract the frontend, the
 * admin UI and the phone-side MacroDroid macro are built against, and it is
 * served at /openapi.json (Swagger UI at /docs).
 */

type Schema = Record<string, unknown>;
type Media = Record<string, { schema?: Schema }>;
type Response = { description: string; content?: Media };
type Operation = {
  tags: string[];
  summary: string;
  description?: string;
  security?: Array<Record<string, string[]>>;
  parameters?: Array<Record<string, unknown>>;
  requestBody?: { required?: boolean; content: Media };
  responses: Record<string, Response>;
};

const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const jsonBody = (schema: Schema, required = true): { required: boolean; content: Media } => ({
  required,
  content: { 'application/json': { schema } },
});
const ok = (description = 'OK', schema?: Schema): Response =>
  schema ? { description, content: { 'application/json': { schema } } } : { description };
const errorResponse = (description: string): Response => ({
  description,
  content: { 'application/json': { schema: ref('Error') } },
});
const bearer = [{ bearerAuth: [] }];
const pageParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
  { name: 'pageSize', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
];
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } };
const errorCodes = ['VALIDATION_ERROR', 'UNAUTHENTICATED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'RATE_LIMITED', 'UPSTREAM_ERROR', 'INTERNAL_ERROR', 'MEMBERSHIP_REQUIRED', 'GAME_NOT_ALLOWED', 'PLAYER_NOT_FOUND', 'PAYMENT_REQUIRED', 'IDEMPOTENCY_MISMATCH'];

const paymentInstructions: Schema = {
  type: 'object',
  properties: {
    method: { type: 'string', const: 'ORANGE_MONEY' },
    number: { type: ['string', 'null'] },
    accountName: { type: 'string' },
    amountMga: { type: 'integer' },
    reference: { type: 'string', example: 'GT-7K4M2Q' },
    expiresAt: { type: 'string', format: 'date-time' },
    steps: { type: 'array', items: { type: 'string' } },
  },
};

const schemas: Record<string, Schema> = {
  Error: {
    type: 'object',
    required: ['error'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message'],
        properties: {
          code: { type: 'string', enum: errorCodes },
          message: { type: 'string' },
          details: {},
          requestId: { type: 'string' },
        },
      },
    },
  },
  Tokens: {
    type: 'object',
    required: ['accessToken', 'refreshToken'],
    properties: {
      accessToken: { type: 'string' },
      refreshToken: { type: 'string' },
      accessTokenExpiresAt: { type: 'string', format: 'date-time' },
      refreshTokenExpiresAt: { type: 'string', format: 'date-time' },
    },
  },
  Customer: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      email: { type: 'string', format: 'email' },
      phone: { type: 'string', example: '0341234567' },
      fullName: { type: 'string' },
      status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED', 'DELETED'] },
    },
  },
  Player: {
    type: 'object',
    properties: {
      playerId: { type: 'string' },
      playerName: { type: 'string' },
      region: { type: 'string' },
      cached: { type: 'boolean' },
      provider: { type: 'string' },
    },
  },
  Game: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      code: { type: 'string', example: 'FREE_FIRE_12' },
      name: { type: 'string' },
      description: { type: ['string', 'null'] },
      imageUrl: { type: ['string', 'null'] },
      regionNote: { type: ['string', 'null'] },
      productCount: { type: 'integer' },
      minPriceMga: { type: ['integer', 'null'] },
    },
  },
  Product: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string' },
      description: { type: ['string', 'null'] },
      priceMga: { type: 'integer' },
      inStock: { type: 'boolean' },
      requirements: { type: 'array', items: { type: 'object' } },
    },
  },
  Plan: {
    type: 'object',
    properties: {
      code: { type: 'string', enum: ['CLASSIC', 'PREMIUM'] },
      name: { type: 'string' },
      priceMga: { type: 'integer' },
      gameLimit: { type: ['integer', 'null'], description: 'null = all games' },
      trialDays: { type: 'integer' },
    },
  },
  Membership: {
    type: 'object',
    properties: {
      planCode: { type: ['string', 'null'] },
      planName: { type: ['string', 'null'] },
      status: { type: ['string', 'null'] },
      active: { type: 'boolean' },
      gameLimit: { type: ['integer', 'null'] },
      gameIds: { type: 'array', items: { type: 'string' } },
      currentPeriodEnd: { type: ['string', 'null'], format: 'date-time' },
      trialEndsAt: { type: ['string', 'null'], format: 'date-time' },
      canChangeSelection: { type: 'boolean' },
      canStartTrial: { type: 'boolean' },
      plans: { type: 'array', items: ref('Plan') },
    },
  },
  Order: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      orderNumber: { type: 'string', example: 'GT-261213-8F3K2' },
      status: {
        type: 'string',
        enum: [
          'AWAITING_PAYMENT',
          'PAYMENT_REVIEW',
          'PAID',
          'SUBMITTING',
          'SUBMITTED',
          'DELIVERED',
          'DELIVERY_FAILED',
          'REVIEW_REQUIRED',
          'REFUNDED',
          'CANCELED',
          'EXPIRED',
        ],
      },
      playerId: { type: 'string' },
      playerName: { type: ['string', 'null'] },
      totalMga: { type: 'integer' },
      expiresAt: { type: 'string', format: 'date-time' },
      createdAt: { type: 'string', format: 'date-time' },
    },
  },
  Payment: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      reference: { type: 'string', example: 'GT-7K4M2Q' },
      status: { type: 'string', enum: ['PENDING', 'CONFIRMED', 'REJECTED', 'EXPIRED', 'REFUNDED'] },
      amountMga: { type: 'integer' },
      expiresAt: { type: 'string', format: 'date-time' },
      confirmedAt: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  PaymentInstructions: paymentInstructions,
};

export function buildOpenApiDocument(publicBaseUrl = 'https://api.gasytopup.mg') {
  const paths: Record<string, Record<string, Operation>> = {
    '/v1/health': {
      get: { tags: ['Public'], summary: 'Liveness probe', responses: { '200': ok('Service is up') } },
    },
    '/v1/games': {
      get: {
        tags: ['Public'],
        summary: 'Catalogue of active games',
        responses: { '200': ok('Games with product counts and starting price', { type: 'object', properties: { games: { type: 'array', items: ref('Game') } } }) },
      },
    },
    '/v1/games/{code}': {
      get: {
        tags: ['Public'],
        summary: 'One game with its purchasable products and requirement fields',
        parameters: [{ name: 'code', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': ok('Game detail', {
            type: 'object',
            properties: {
              game: {
                allOf: [
                  ref('Game'),
                  { type: 'object', properties: { products: { type: 'array', items: ref('Product') } } },
                ],
              },
            },
          }),
          '404': errorResponse('Game not found'),
        },
      },
    },
    '/v1/plans': {
      get: { tags: ['Public'], summary: 'Membership plans', responses: { '200': ok('Plans', { type: 'object', properties: { plans: { type: 'array', items: ref('Plan') } } }) } },
    },
    '/v1/payment-details': {
      get: {
        tags: ['Public'],
        summary: 'Orange Money number shown on the payment screen',
        responses: { '200': ok('Public payment details') },
      },
    },
    '/v1/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Create a customer account',
        requestBody: jsonBody({
          type: 'object',
          required: ['email', 'password', 'fullName', 'phone'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 8 },
            fullName: { type: 'string' },
            phone: { type: 'string', example: '0341234567' },
          },
        }),
        responses: {
          '201': ok('Account created', { allOf: [ref('Tokens'), { type: 'object', properties: { customer: ref('Customer') } }] }),
          '409': errorResponse('Email or phone already used'),
        },
      },
    },
    '/v1/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Customer login',
        requestBody: jsonBody({ type: 'object', required: ['email', 'password'], properties: { email: { type: 'string' }, password: { type: 'string' } } }),
        responses: {
          '200': ok('Logged in', { allOf: [ref('Tokens'), { type: 'object', properties: { customer: ref('Customer') } }] }),
          '401': errorResponse('Invalid credentials'),
        },
      },
    },
    '/v1/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate a refresh token',
        requestBody: jsonBody({ type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } }),
        responses: { '200': ok('New token pair', ref('Tokens')), '401': errorResponse('Invalid refresh token') },
      },
    },
    '/v1/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke a refresh token',
        requestBody: jsonBody({ type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } }),
        responses: { '200': ok('Revoked') },
      },
    },
    '/v1/auth/password/forgot': {
      post: {
        tags: ['Auth'],
        summary: 'Request a reset link (always 200)',
        requestBody: jsonBody({ type: 'object', required: ['email'], properties: { email: { type: 'string' } } }),
        responses: { '200': ok('Accepted') },
      },
    },
    '/v1/auth/password/reset': {
      post: {
        tags: ['Auth'],
        summary: 'Reset a password with a one-hour token',
        requestBody: jsonBody({ type: 'object', required: ['token', 'password'], properties: { token: { type: 'string' }, password: { type: 'string' } } }),
        responses: { '200': ok('Password changed'), '400': errorResponse('Invalid or expired token') },
      },
    },
    '/v1/auth/verify-email': {
      post: {
        tags: ['Auth'],
        summary: 'Confirm an email address',
        requestBody: jsonBody({ type: 'object', required: ['token'], properties: { token: { type: 'string' } } }),
        responses: { '200': ok('Email verified') },
      },
    },
    '/v1/auth/admin/login': {
      post: {
        tags: ['Admin auth'],
        summary: 'Administrator login (TOTP required when enabled)',
        requestBody: jsonBody({
          type: 'object',
          required: ['email', 'password'],
          properties: { email: { type: 'string' }, password: { type: 'string' }, totpCode: { type: 'string', minLength: 6, maxLength: 6 } },
        }),
        responses: { '200': ok('Logged in', { allOf: [ref('Tokens'), { type: 'object', properties: { admin: { type: 'object' } } }] }) },
      },
    },
    '/v1/me': {
      get: { tags: ['Customer'], summary: 'Profile and membership', security: bearer, responses: { '200': ok('Current customer', { type: 'object', properties: { customer: ref('Customer'), membership: ref('Membership') } }) } },
      patch: {
        tags: ['Customer'],
        summary: 'Update name or phone',
        security: bearer,
        requestBody: jsonBody({ type: 'object', properties: { fullName: { type: 'string' }, phone: { type: 'string' } } }),
        responses: { '200': ok('Updated') },
      },
    },
    '/v1/me/membership': {
      get: { tags: ['Customer'], summary: 'Membership state and available plans', security: bearer, responses: { '200': ok('Membership', { type: 'object', properties: { membership: ref('Membership') } }) } },
    },
    '/v1/me/membership/trial': {
      post: { tags: ['Customer'], summary: 'Start the once-per-customer premium trial', security: bearer, responses: { '201': ok('Trial started'), '409': errorResponse('Trial already used or membership active') } },
    },
    '/v1/me/membership/checkout': {
      post: {
        tags: ['Customer'],
        summary: 'Create the Orange Money payment for a plan',
        security: bearer,
        requestBody: jsonBody({ type: 'object', required: ['planCode'], properties: { planCode: { type: 'string', enum: ['CLASSIC', 'PREMIUM'] } } }),
        responses: {
          '201': ok('Payment requested', { type: 'object', properties: { plan: ref('Plan'), payment: ref('Payment'), instructions: ref('PaymentInstructions') } }),
        },
      },
    },
    '/v1/me/membership/selection': {
      put: {
        tags: ['Customer'],
        summary: 'Set the classic plan game selection (once per period)',
        security: bearer,
        requestBody: jsonBody({ type: 'object', required: ['games'], properties: { games: { type: 'array', items: { type: 'string' } } } }),
        responses: { '200': ok('Selection saved'), '409': errorResponse('Already changed this period') },
      },
    },
    '/v1/me/membership/cancel': {
      post: { tags: ['Customer'], summary: 'Cancel at period end (or end a trial immediately)', security: bearer, responses: { '200': ok('Cancellation recorded') } },
    },
    '/v1/me/player-checks': {
      get: { tags: ['Customer'], summary: 'Recent player verifications', security: bearer, responses: { '200': ok('Checks') } },
    },
    '/v1/player/verify': {
      post: {
        tags: ['Orders'],
        summary: 'Verify a player ID against the game (supplier call, cached)',
        security: bearer,
        requestBody: jsonBody({
          type: 'object',
          required: ['productId', 'playerId'],
          properties: {
            productId: { type: 'string', format: 'uuid' },
            playerId: { type: 'string' },
            requirements: { type: 'object', additionalProperties: { type: 'string' } },
          },
        }),
        responses: {
          '200': ok('Player found', { type: 'object', properties: { player: ref('Player') } }),
          '422': errorResponse('Player not found'),
          '502': errorResponse('Verification unavailable'),
        },
      },
    },
    '/v1/orders': {
      post: {
        tags: ['Orders'],
        summary: 'Create a top-up order and its payment request',
        description: 'Never delivers: the order waits for a confirmed Orange Money transfer. Send an idempotencyKey to make retries safe.',
        security: bearer,
        requestBody: jsonBody({
          type: 'object',
          required: ['productId', 'playerId'],
          properties: {
            productId: { type: 'string', format: 'uuid' },
            playerId: { type: 'string' },
            requirements: { type: 'object', additionalProperties: { type: 'string' } },
            idempotencyKey: { type: 'string', minLength: 8, maxLength: 128 },
          },
        }),
        responses: {
          '201': ok('Order created', { type: 'object', properties: { order: ref('Order'), payment: ref('Payment'), instructions: ref('PaymentInstructions'), reused: { type: 'boolean' } } }),
          '402': errorResponse('Membership required'),
          '403': errorResponse('Game not in the current selection'),
        },
      },
      get: {
        tags: ['Orders'],
        summary: 'List my orders',
        security: bearer,
        parameters: pageParams,
        responses: { '200': ok('Paginated orders') },
      },
    },
    '/v1/orders/{id}': {
      get: {
        tags: ['Orders'],
        summary: 'Order detail with payment and timeline',
        security: bearer,
        parameters: [idParam],
        responses: { '200': ok('Order detail'), '404': errorResponse('Order not found') },
      },
    },
    '/v1/orders/{id}/cancel': {
      post: {
        tags: ['Orders'],
        summary: 'Cancel an unpaid order',
        security: bearer,
        parameters: [idParam],
        responses: { '200': ok('Cancelled'), '409': errorResponse('Order already paid or closed') },
      },
    },
    '/v1/webhooks/macrodroid': {
      post: {
        tags: ['Webhooks'],
        summary: 'MacroDroid SMS forwarder (Orange Money / MVola)',
        description:
          'Requires the X-Sms-Gateway-Secret header. Confirmed transfers are matched to the pending payment by reference code, else by payer phone + amount. Always answers 200 for duplicates so the phone stops retrying.',
        parameters: [{ name: 'X-Sms-Gateway-Secret', in: 'header', required: true, schema: { type: 'string' } }],
        requestBody: jsonBody({
          type: 'object',
          required: ['sender', 'message'],
          properties: {
            sender: { type: 'string', example: 'OrangeMoney' },
            message: { type: 'string' },
            receivedAt: { type: 'string', format: 'date-time' },
            provider: { type: 'string' },
          },
        }),
        responses: {
          '200': ok('Ingested', { type: 'object', properties: { status: { type: 'string' }, eventId: { type: 'string' }, paymentId: { type: 'string' }, delivery: { type: 'string' } } }),
          '401': errorResponse('Bad gateway secret'),
        },
      },
    },
    '/v1/webhooks/shop2topup': {
      post: {
        tags: ['Webhooks'],
        summary: 'Shop2Topup order status webhook (HMAC-SHA256)',
        description: 'Signature is checked over the raw body with X-Shop2Topup-Signature: sha256=<hex>.',
        parameters: [
          { name: 'X-Shop2Topup-Signature', in: 'header', required: true, schema: { type: 'string' } },
          { name: 'X-Shop2Topup-Event', in: 'header', required: true, schema: { type: 'string', enum: ['order.completed', 'order.refunded', 'webhook.test'] } },
        ],
        requestBody: jsonBody({ type: 'object' }),
        responses: { '200': ok('Processed'), '401': errorResponse('Invalid signature') },
      },
    },
  };

  const admin = (summary: string, extra: Partial<Operation> = {}): Operation => ({
    tags: ['Admin'],
    summary,
    security: bearer,
    responses: { '200': ok('OK'), '401': errorResponse('Unauthenticated'), '403': errorResponse('Forbidden') },
    ...extra,
  });

  paths['/v1/admin/overview'] = {
    get: admin('Dashboard: revenue, profit, alerts and supplier wallet'),
  };
  paths['/v1/admin/reports/revenue'] = {
    get: admin('Daily revenue by payment kind', {
      parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }],
    }),
  };
  paths['/v1/admin/reports/profit'] = {
    get: admin('Daily revenue, cost and margin', {
      parameters: [{ name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }],
    }),
  };
  paths['/v1/admin/customers'] = {
    get: admin('List customers', { parameters: [...pageParams, { name: 'search', in: 'query', schema: { type: 'string' } }, { name: 'status', in: 'query', schema: { type: 'string' } }] }),
  };
  paths['/v1/admin/customers/{id}'] = {
    get: admin('Customer profile, membership and recent activity', { parameters: [idParam] }),
    patch: admin('Suspend or reactivate a customer', {
      parameters: [idParam],
      requestBody: jsonBody({ type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] } } }),
    }),
  };
  paths['/v1/admin/orders'] = {
    get: admin('List orders with filters', { parameters: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string' } }, { name: 'search', in: 'query', schema: { type: 'string' } }] }),
  };
  paths['/v1/admin/orders/{id}'] = {
    get: admin('Order detail with supplier transaction and timeline', { parameters: [idParam] }),
  };
  paths['/v1/admin/orders/{id}/reconcile'] = {
    post: admin('Force a supplier status poll (safe: never re-creates the order)', { parameters: [idParam] }),
  };
  paths['/v1/admin/orders/{id}/retry'] = {
    post: admin('Retry delivery with the same supplier idempotency key', { parameters: [idParam] }),
  };
  paths['/v1/admin/orders/{id}/approve-late-payment'] = {
    post: admin('Fulfil an order whose payment arrived after expiry (money already confirmed)', {
      parameters: [idParam],
      requestBody: jsonBody({ type: 'object', required: ['reason'], properties: { reason: { type: 'string' } } }),
    }),
  };
  paths['/v1/admin/orders/{id}/refund'] = {
    post: admin('Record a refund (money returned outside the system)', {
      parameters: [idParam],
      requestBody: jsonBody({ type: 'object', required: ['reason'], properties: { reason: { type: 'string' }, amountMga: { type: 'integer' } } }),
    }),
  };
  paths['/v1/admin/payments'] = {
    get: admin('List payments', { parameters: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string' } }, { name: 'kind', in: 'query', schema: { type: 'string' } }] }),
  };
  paths['/v1/admin/payments/{id}/confirm'] = {
    post: admin('Manually confirm a pending or expired payment (e.g. SMS lost); the effect decides between delivery, review and activation', {
      parameters: [idParam],
      requestBody: jsonBody({ type: 'object', required: ['reason'], properties: { reason: { type: 'string' }, amountMga: { type: 'integer' }, payerNumber: { type: 'string' }, providerTxRef: { type: 'string' } } }),
    }),
  };
  paths['/v1/admin/payments/{id}/reject'] = {
    post: admin('Reject a pending payment', {
      parameters: [idParam],
      requestBody: jsonBody({ type: 'object', required: ['reason'], properties: { reason: { type: 'string' } } }),
    }),
  };
  paths['/v1/admin/payment-events'] = {
    get: admin('SMS payment events, including unmatched ones', { parameters: [{ name: 'status', in: 'query', schema: { type: 'string' } }, { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } }] }),
  };
  paths['/v1/admin/payment-events/{id}/match'] = {
    post: admin('Attach an unmatched SMS event to a pending (or expired, late) payment', {
      parameters: [idParam],
      requestBody: jsonBody({ type: 'object', required: ['paymentId'], properties: { paymentId: { type: 'string', format: 'uuid' } } }),
    }),
  };
  paths['/v1/admin/supplier/account'] = { get: admin('Shop2Topup wallet balance') };
  paths['/v1/admin/catalog/sync'] = { post: admin('Import the Shop2Topup catalogue and recompute prices') };
  paths['/v1/admin/supplier-transactions'] = {
    get: admin('Supplier transactions', { parameters: [...pageParams, { name: 'status', in: 'query', schema: { type: 'string' } }] }),
  };
  paths['/v1/admin/games'] = {
    get: admin('All games including inactive ones'),
    post: admin('Create a game', { requestBody: jsonBody({ type: 'object', required: ['code', 'name'], properties: { code: { type: 'string' }, name: { type: 'string' }, supplierCategoryId: { type: 'integer' } } }) }),
  };
  paths['/v1/admin/games/{id}'] = {
    patch: admin('Update a game', { parameters: [idParam], requestBody: jsonBody({ type: 'object' }) }),
  };
  paths['/v1/admin/products'] = {
    get: admin('Products, optionally filtered by game', { parameters: [{ name: 'gameId', in: 'query', schema: { type: 'string', format: 'uuid' } }] }),
  };
  paths['/v1/admin/products/{id}'] = {
    patch: admin('Update price, margin, stock or visibility', { parameters: [idParam], requestBody: jsonBody({ type: 'object' }) }),
  };
  paths['/v1/admin/plans'] = { get: admin('Membership plans') };
  paths['/v1/admin/plans/{id}'] = {
    patch: admin('Update a membership plan', { parameters: [idParam], requestBody: jsonBody({ type: 'object' }) }),
  };
  paths['/v1/admin/settings'] = {
    get: admin('Database-backed settings and their effective values'),
    put: admin('Update FX rate, margin or Orange Money details', { requestBody: jsonBody({ type: 'object' }) }),
  };
  paths['/v1/admin/subscriptions'] = { get: admin('List subscriptions', { parameters: pageParams }) };
  paths['/v1/admin/subscriptions/{id}/selections'] = {
    get: admin('Games selected for a subscription', { parameters: [idParam] }),
  };
  paths['/v1/admin/audit-logs'] = { get: admin('Audit trail', { parameters: pageParams }) };
  paths['/v1/admin/me'] = { get: admin('Current administrator') };

  return {
    openapi: '3.1.0',
    info: {
      title: 'GasyTopup API',
      version: '1.0.0',
      description:
        'Backend for a gaming top-up shop in Madagascar: memberships, player verification, Orange Money payments received by SMS, automatic Shop2Topup delivery, and a private admin API.',
      contact: { name: 'GasyTopup', url: publicBaseUrl },
    },
    servers: [{ url: publicBaseUrl }],
    tags: [
      { name: 'Public', description: 'Catalogue and payment details' },
      { name: 'Auth', description: 'Customer and admin authentication' },
      { name: 'Customer', description: 'Profile and membership' },
      { name: 'Orders', description: 'Player verification and top-up orders' },
      { name: 'Webhooks', description: 'Machine-to-machine callbacks' },
      { name: 'Admin', description: 'Private back-office (bearer token)' },
    ],
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas,
    },
    paths,
  };
}
