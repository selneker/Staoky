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
/** Browser clients use the cookie; API clients send the same opaque session token. */
const sessionAuth: Array<Record<string, string[]>> = [{ sessionCookie: [] }, { bearerAuth: [] }];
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
    reference: { type: 'string', example: 'ST-7K4M2Q' },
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
  Session: {
    type: 'object',
    properties: {
      expiresAt: { type: 'string', format: 'date-time' },
    },
  },
  Customer: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      email: { type: 'string', format: 'email' },
      phone: { type: ['string', 'null'], example: '0341234567' },
      fullName: { type: ['string', 'null'] },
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
      bigCategoryId: { type: ['integer', 'null'], description: 'Supplier parent: the canonical game' },
      bigCategoryName: { type: ['string', 'null'] },
      genre: { type: ['string', 'null'], description: "Staoky's genre id" },
      genreName: { type: ['string', 'null'], description: 'Genre label the site shows' },
      canonicalSlug: { type: ['string', 'null'], description: 'Stable slug: artwork and grouping key off it' },
      productCount: { type: 'integer' },
      minPriceMga: { type: ['integer', 'null'] },
    },
  },
  Artwork: {
    type: 'object',
    description: 'Confirmed IGDB artwork for one canonical game, shared by all its editions',
    properties: {
      coverImage: { type: ['string', 'null'], description: 'Landscape image for cards and the detail hero' },
      iconImage: { type: ['string', 'null'], description: 'Square box art for compact icons' },
      imageStatus: { type: 'string', enum: ['verified'], description: 'Only verified artwork is published' },
    },
  },
  Product: {
    type: 'object',
    properties: {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string' },
      description: { type: ['string', 'null'] },
      kind: { type: 'string', enum: ['currency', 'subscription', 'pass', 'bundle', 'other'] },
      priceMga: { type: 'integer' },
      inStock: { type: 'boolean' },
      requirements: { type: 'array', items: { type: 'object' } },
    },
  },
  Plan: {
    type: 'object',
    properties: {
      code: { type: 'string', enum: ['FREE', 'CLASSIC', 'PREMIUM'] },
      name: { type: 'string' },
      priceMga: { type: 'integer' },
      gameLimit: { type: ['integer', 'null'], description: 'null = all games' },
      topupLimit: { type: ['integer', 'null'], description: 'null = unlimited top-ups' },
      topupPeriodDays: { type: 'integer' },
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
      orderNumber: { type: 'string', example: 'ST-261213-8F3K2' },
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
      reference: { type: 'string', example: 'ST-7K4M2Q' },
      status: { type: 'string', enum: ['PENDING', 'CONFIRMED', 'REJECTED', 'EXPIRED', 'REFUNDED'] },
      amountMga: { type: 'integer' },
      expiresAt: { type: 'string', format: 'date-time' },
      confirmedAt: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  PaymentInstructions: paymentInstructions,
};

export function buildOpenApiDocument(publicBaseUrl = 'https://api.staoky.fondeo.store') {
  const paths: Record<string, Record<string, Operation>> = {
    '/v1/health': {
      get: { tags: ['Public'], summary: 'Liveness probe', responses: { '200': ok('Service is up') } },
    },
    '/v1/games': {
      get: {
        tags: ['Public'],
        summary: 'Catalogue of active games, one row per regional edition',
        parameters: [
          { name: 'genre', in: 'query', schema: { type: 'string' }, description: 'Staoky genre id' },
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Case-insensitive match on the game name' },
          { name: 'big', in: 'query', schema: { type: 'integer' }, description: 'One canonical game, by supplier parent id' },
        ],
        responses: {
          '200': ok('Games with product counts and starting price', {
            type: 'object',
            properties: {
              games: { type: 'array', items: ref('Game') },
              artwork: { type: 'object', description: 'Confirmed artwork by canonical slug', additionalProperties: ref('Artwork') },
            },
          }),
        },
      },
    },
    '/v1/genres': {
      get: {
        tags: ['Public'],
        summary: 'Genres with their canonical games and the homepage threshold',
        responses: {
          '200': ok('Genre counts', {
            type: 'object',
            properties: {
              artwork: { type: 'object', description: 'Confirmed artwork by canonical slug', additionalProperties: ref('Artwork') },
              genres: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    gameCount: { type: 'integer', description: 'Distinct canonical games, never editions' },
                    productCount: { type: 'integer' },
                    meetsThreshold: { type: 'boolean', description: 'Enough games for the homepage section' },
                    games: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          slug: { type: 'string' },
                          name: { type: 'string' },
                          code: { type: 'string', description: 'Edition a card links to' },
                          productCount: { type: 'integer' },
                          editionCount: { type: 'integer' },
                        },
                      },
                    },
                  },
                },
              },
            },
          }),
        },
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
              artwork: { type: 'object', description: 'Confirmed artwork by canonical slug', additionalProperties: ref('Artwork') },
              game: {
                allOf: [
                  ref('Game'),
                  {
                    type: 'object',
                    properties: {
                      canonical: { type: ['object', 'null'], description: 'Canonical game of this edition' },
                      kinds: {
                        type: 'array',
                        description: 'Only the kinds this game sells',
                        items: {
                          type: 'object',
                          properties: {
                            kind: { type: 'string', enum: ['currency', 'subscription', 'pass', 'bundle', 'other'] },
                            count: { type: 'integer' },
                          },
                        },
                      },
                      products: { type: 'array', items: ref('Product') },
                      variants: { type: 'array', description: 'Regional editions of the same canonical game' },
                      editions: {
                        type: 'array',
                        description: 'Every edition of the game with its own packs, so a client switches region in place',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string', format: 'uuid', description: 'The edition `games.id`, sent as `gameId` when ordering' },
                            code: { type: 'string' },
                            name: { type: 'string' },
                            regionLabel: { type: 'string', description: 'Region name, or the supplier label when no mapping is reliable' },
                            regionNote: { type: ['string', 'null'] },
                            kinds: { type: 'array', items: { type: 'object' } },
                            products: { type: 'array', items: ref('Product') },
                          },
                        },
                      },
                    },
                  },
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
    '/v1/auth/request': {
      post: {
        tags: ['Auth'],
        summary: 'Start a passwordless customer sign-in (OTP or magic link)',
        description:
          'Always answers 202 with the same body, whether or not the address has an account. The code/link is delivered by email; nothing is returned in the response.',
        requestBody: jsonBody({
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string', format: 'email' },
            method: { type: 'string', enum: ['OTP', 'MAGIC_LINK'], default: 'OTP' },
          },
        }),
        responses: {
          '202': ok('Accepted', { type: 'object', properties: { status: { type: 'string', const: 'accepted' }, method: { type: 'string' }, expiresAt: { type: 'string', format: 'date-time' } } }),
          '429': errorResponse('Too many requests'),
        },
      },
    },
    '/v1/auth/verify': {
      post: {
        tags: ['Auth'],
        summary: 'Verify an email OTP and open a session',
        description: 'Sets the HttpOnly `staoky_session` cookie. A first verification creates the customer.',
        requestBody: jsonBody({
          type: 'object',
          required: ['email', 'code'],
          properties: { email: { type: 'string', format: 'email' }, code: { type: 'string', pattern: '^\\d{6}$' } },
        }),
        responses: {
          '200': ok('Signed in', { type: 'object', properties: { customer: ref('Customer'), session: ref('Session') } }),
          '401': errorResponse('Invalid, expired or already used code'),
          '403': errorResponse('Account suspended or disabled'),
        },
      },
    },
    '/v1/auth/google/start': {
      get: {
        tags: ['Auth'],
        summary: 'Start the Google OAuth 2.0 authorization-code flow',
        description:
          'Sets a short-lived HttpOnly state cookie bound to the browser and redirects to Google. Sends `error=google_unavailable` back to /sign-in when the Google client is not configured.',
        parameters: [
          { name: 'returnTo', in: 'query', schema: { type: 'string', default: '/account' }, description: 'Same-site relative path to open after sign-in' },
        ],
        responses: {
          '302': { description: 'Redirect to Google or back to /sign-in with an error code' },
          '429': errorResponse('Too many requests'),
        },
      },
    },
    '/v1/auth/google/callback': {
      get: {
        tags: ['Auth'],
        summary: 'Google OAuth 2.0 callback: verify state, exchange code, validate ID token, open session',
        description:
          'Validates the signed state cookie against `state`, exchanges `code` server-side, verifies the ID token signature, issuer, audience, expiry and verified email, then creates or links the customer and sets the HttpOnly session cookie. Redirects to /sign-in?error=google_cancelled|google_failed|oauth_state|account_disabled|google_unavailable on failure.',
        parameters: [
          { name: 'code', in: 'query', schema: { type: 'string' } },
          { name: 'state', in: 'query', schema: { type: 'string' } },
          { name: 'error', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          '302': { description: 'Redirect to the frontend with the session cookie set, or to /sign-in with an error code' },
          '429': errorResponse('Too many requests'),
        },
      },
    },
    '/v1/auth/magic-link/verify': {
      post: {
        tags: ['Auth'],
        summary: 'Verify a magic-link token and open a session',
        requestBody: jsonBody({ type: 'object', required: ['token'], properties: { token: { type: 'string' } } }),
        responses: {
          '200': ok('Signed in', { type: 'object', properties: { customer: ref('Customer'), session: ref('Session') } }),
          '401': errorResponse('Invalid, expired or already used link'),
        },
      },
    },
    '/v1/auth/session': {
      get: {
        tags: ['Auth'],
        summary: 'Current session (never 401 when signed out)',
        responses: { '200': ok('Session state', { type: 'object', properties: { authenticated: { type: 'boolean' }, subjectType: { type: 'string', enum: ['CUSTOMER', 'ADMIN'] } } }) },
      },
    },
    '/v1/auth/session/rotate': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate the session cookie',
        security: sessionAuth,
        responses: { '200': ok('Rotated', { type: 'object', properties: { session: ref('Session') } }), '401': errorResponse('No valid session') },
      },
    },
    '/v1/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke the presented sessions and clear the cookies',
        responses: { '200': ok('Signed out') },
      },
    },
    '/v1/auth/admin/request': {
      post: {
        tags: ['Admin auth'],
        summary: 'Start the administrator sign-in (only ADMIN_EMAIL receives a message)',
        description: 'Always answers 202; a non-owner address never triggers an email.',
        requestBody: jsonBody({
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string', format: 'email' },
            method: { type: 'string', enum: ['OTP', 'MAGIC_LINK'], default: 'OTP' },
          },
        }),
        responses: { '202': ok('Accepted'), '429': errorResponse('Too many requests') },
      },
    },
    '/v1/auth/admin/verify': {
      post: {
        tags: ['Admin auth'],
        summary: 'Verify the administrator OTP and open an admin session',
        requestBody: jsonBody({
          type: 'object',
          required: ['email', 'code'],
          properties: { email: { type: 'string', format: 'email' }, code: { type: 'string', pattern: '^\\d{6}$' } },
        }),
        responses: {
          '200': ok('Signed in', { type: 'object', properties: { admin: { type: 'object' }, session: ref('Session') } }),
          '401': errorResponse('Invalid, expired or already used code'),
          '403': errorResponse('Not the configured administrator'),
        },
      },
    },
    '/v1/auth/admin/magic-link/verify': {
      post: {
        tags: ['Admin auth'],
        summary: 'Verify the administrator magic link and open an admin session',
        requestBody: jsonBody({ type: 'object', required: ['token'], properties: { token: { type: 'string' } } }),
        responses: {
          '200': ok('Signed in', { type: 'object', properties: { admin: { type: 'object' }, session: ref('Session') } }),
          '401': errorResponse('Invalid, expired or already used link'),
        },
      },
    },
    '/v1/auth/admin/session/rotate': {
      post: {
        tags: ['Admin auth'],
        summary: 'Rotate the admin session cookie',
        security: sessionAuth,
        responses: { '200': ok('Rotated', { type: 'object', properties: { session: ref('Session') } }), '401': errorResponse('No valid session') },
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
      post: {
        tags: ['Customer'],
        summary: 'Start the once-per-customer 5-day trial of a plan (defaults to PREMIUM)',
        security: bearer,
        requestBody: jsonBody({ type: 'object', properties: { planCode: { type: 'string', enum: ['FREE', 'CLASSIC', 'PREMIUM'] } } }),
        responses: { '201': ok('Trial started'), '409': errorResponse('Trial already used or membership active') },
      },
    },
    '/v1/me/membership/checkout': {
      post: {
        tags: ['Customer'],
        summary: 'Subscribe to a plan (free plans activate immediately; paid plans return the Orange Money payment)',
        description:
          'A paid plan stages the purchase on the pending payment (target plan and recipient instructions frozen in metadata). An existing entitlement stays untouched until the payment is confirmed. An active paid period refuses any paid plan with 409 CONFLICT (no proration), and FREE cannot replace an active trial or paid plan.',
        security: bearer,
        requestBody: jsonBody({ type: 'object', required: ['planCode'], properties: { planCode: { type: 'string', enum: ['FREE', 'CLASSIC', 'PREMIUM'] } } }),
        responses: {
          '201': ok('Membership activated or payment requested', { type: 'object', properties: { plan: ref('Plan'), payment: { oneOf: [ref('Payment'), { type: 'null' }] }, instructions: { oneOf: [ref('PaymentInstructions'), { type: 'null' }] } } }),
          '409': errorResponse('Plan change conflicts with the current membership'),
        },
      },
    },
    '/v1/me/membership/pending-payment': {
      get: {
        tags: ['Customer'],
        summary: 'Read my live pending subscription payment and its frozen payment instructions',
        description:
          'Scoped to the authenticated customer; any customer identifier in the query/body is ignored. Answers `pendingPayment: null` when there is none. Response is `Cache-Control: private, no-store`.',
        security: sessionAuth,
        responses: {
          '200': ok('Pending subscription payment or null', {
            type: 'object',
            properties: {
              pendingPayment: {
                oneOf: [
                  {
                    type: 'object',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      reference: { type: 'string' },
                      status: { type: 'string', enum: ['PENDING'] },
                      amountMga: { type: 'integer' },
                      expiresAt: { type: 'string', format: 'date-time' },
                      targetPlan: {
                        type: 'object',
                        properties: { code: { type: 'string' }, name: { type: 'string' }, priceMga: { type: 'integer' } },
                      },
                      instructions: ref('PaymentInstructions'),
                    },
                  },
                  { type: 'null' },
                ],
              },
            },
          }),
          '401': errorResponse('Authentication required'),
          '429': errorResponse('Too many requests'),
        },
      },
    },
    '/v1/me/membership/selection': {
      put: {
        tags: ['Customer'],
        summary: 'Set the plan game selection (Free: 1 game, Classic: 5 games; changeable once per period)',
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
        summary: 'Verify a player ID against the game (public, cached)',
        description:
          'Works without a session: the journey verifies the player ID before the email is entered. When a session is present the check is recorded for that customer.',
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
    '/v1/checkout/start': {
      post: {
        tags: ['Checkout'],
        summary: 'Deprecated alias of /v1/auth/request: email a sign-in code',
        description:
          'Only requests an email OTP for sign-in, with the same 202 answer for a known and an unknown address. No account, session or order is created; verify with `POST /v1/auth/verify` and order through `POST /v1/orders`.',
        requestBody: jsonBody({
          type: 'object',
          required: ['email'],
          properties: { email: { type: 'string', format: 'email' } },
        }),
        responses: {
          '202': ok('Accepted', {
            type: 'object',
            properties: {
              status: { type: 'string', const: 'accepted' },
              method: { type: 'string', const: 'OTP' },
              expiresAt: { type: 'string', format: 'date-time' },
            },
          }),
          '429': errorResponse('Too many requests'),
        },
      },
    },
    '/v1/checkout/complete': {
      post: {
        tags: ['Checkout'],
        summary: 'Authenticated order-creation alias (guest checkout is closed)',
        description:
          'Requires an authenticated customer session (cookie or bearer); email/code are no longer accepted and no account or session is ever created here. If the membership is inactive it answers 200 `{ status: "membership_required", customer, membership }` with no order and no session cookie. Otherwise it behaves like `POST /v1/orders`: creates or reuses the order and returns the frozen Orange Money instructions. An idempotency key is bound to one purchase intent (product, player, edition and normalized requirements).',
        security: sessionAuth,
        requestBody: jsonBody({
          type: 'object',
          required: ['productId', 'playerId'],
          properties: {
            productId: { type: 'string', format: 'uuid' },
            playerId: { type: 'string' },
            requirements: { type: 'object', additionalProperties: { type: 'string' } },
            idempotencyKey: { type: 'string', minLength: 8, maxLength: 128 },
            gameId: { type: 'string', format: 'uuid', description: 'The edition the pack belongs to (required for a game with editions)' },
          },
        }),
        responses: {
          '200': ok('Order reused, or a membership is required', {
            type: 'object',
            properties: {
              status: { type: 'string', enum: ['order_created', 'membership_required'] },
              customer: ref('Customer'),
              membership: ref('Membership'),
              order: ref('Order'),
              payment: ref('Payment'),
              instructions: ref('PaymentInstructions'),
              reused: { type: 'boolean' },
            },
          }),
          '201': ok('Order created', {
            type: 'object',
            properties: {
              status: { type: 'string', const: 'order_created' },
              customer: ref('Customer'),
              order: ref('Order'),
              payment: ref('Payment'),
              instructions: ref('PaymentInstructions'),
              reused: { type: 'boolean' },
            },
          }),
          '401': errorResponse('Authentication required'),
          '403': errorResponse('Game not in the current selection'),
          '409': errorResponse('Idempotency key reused for a different purchase intent'),
          '422': errorResponse('Player not found'),
          '502': errorResponse('Player verification unavailable'),
        },
      },
    },
    '/v1/orders': {
      post: {
        tags: ['Orders'],
        summary: 'Create a top-up order and its payment request',
        description:
          'Never delivers: the order waits for a confirmed Orange Money transfer. Send an idempotencyKey to make retries safe. A pack from a game with regional editions requires `gameId`: the edition is checked against the pack before anything is written.',
        security: bearer,
        requestBody: jsonBody({
          type: 'object',
          required: ['productId', 'playerId'],
          properties: {
            productId: { type: 'string', format: 'uuid' },
            playerId: { type: 'string' },
            requirements: { type: 'object', additionalProperties: { type: 'string' } },
            idempotencyKey: { type: 'string', minLength: 8, maxLength: 128 },
            gameId: { type: 'string', format: 'uuid', description: 'The edition the pack belongs to (required for a game with editions)' },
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
    security: sessionAuth,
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
  paths['/v1/admin/artwork'] = {
    get: admin('Artwork registry audit: matched, incomplete, missing, needing review'),
  };
  paths['/v1/admin/artwork/resolve'] = {
    post: admin('Resolve one bounded batch of missing artwork from IGDB'),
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
      title: 'Staoky API',
      version: '1.0.0',
      description:
        'Backend for Staoky, a gaming top-up shop in Madagascar: passwordless accounts, memberships, player verification, Orange Money payments received by SMS, automatic Shop2Topup delivery, and a private admin API.',
      contact: { name: 'Staoky', url: publicBaseUrl },
    },
    servers: [{ url: publicBaseUrl }],
    tags: [
      { name: 'Public', description: 'Catalogue and payment details' },
      { name: 'Auth', description: 'Passwordless customer authentication (email OTP, magic link and Google OAuth)' },
      { name: 'Customer', description: 'Profile and membership' },
      { name: 'Checkout', description: 'Authenticated order-creation alias; guest checkout is closed (/start is an OTP alias only)' },
      { name: 'Orders', description: 'Player verification and top-up orders' },
      { name: 'Webhooks', description: 'Machine-to-machine callbacks' },
      { name: 'Admin', description: 'Private back-office (session cookie or bearer token)' },
    ],
    components: {
      securitySchemes: {
        sessionCookie: { type: 'apiKey', in: 'cookie', name: 'staoky_session', description: 'HttpOnly session cookie set by /v1/auth/verify. The admin back-office uses `staoky_admin_session`.' },
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'The same opaque session token, for API clients that cannot hold cookies.' },
      },
      schemas,
    },
    paths,
  };
}
