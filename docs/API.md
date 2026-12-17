# API guide

The machine-readable contract is [`openapi.json`](./openapi.json) (OpenAPI 3.1),
generated from `src/openapi.ts` with `npm run openapi:export` and served by the
Worker:

- `GET /openapi.json` — the document (disabled in production by default)
- `GET /docs` — Swagger UI

Base URL: `https://api.staoky.fondeo.store` (local: `http://localhost:8787`).
All request and response bodies are JSON. Money is always an integer number of
Ariary (`amountMga`, `priceMga`, `totalMga`). IDs are UUIDs. Timestamps are
ISO 8601 UTC strings.

## Error format

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "playerId is required",
    "details": null,
    "requestId": "a1b2c3"
  }
}
```

| HTTP | `code` | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Zod validation failed |
| 401 | `UNAUTHENTICATED` | Missing/invalid/expired session or webhook secret |
| 402 | `MEMBERSHIP_REQUIRED` | No active membership / plan does not allow the game |
| 403 | `FORBIDDEN` / `GAME_NOT_ALLOWED` | Disabled account, foreign origin, or game outside the selection |
| 404 | `NOT_FOUND` | Resource does not exist (or is not yours) |
| 409 | `CONFLICT` | State prevents the action (already paid, selection used…) |
| 422 | `PLAYER_NOT_FOUND` | Supplier rejected the player ID |
| 429 | `RATE_LIMITED` | Slow down; `Retry-After` header |
| 502 | `UPSTREAM_ERROR` | Supplier unavailable; safe to retry later |

Every response carries `X-Request-Id`; quote it in support requests.

## Typical customer journey

```http
POST /v1/auth/request
{ "email": "a@b.mg", "method": "OTP" }
→ 202 { status: "accepted", method: "OTP", expiresAt }

# The customer reads the 6-digit code in their inbox:
POST /v1/auth/verify
{ "email": "a@b.mg", "code": "123456" }
→ 200 { customer, session: { expiresAt } }
   Set-Cookie: staoky_session=…; HttpOnly; Secure; SameSite=Lax

POST /v1/me/membership/trial          # 5-day trial of any plan, once; body { "planCode": "CLASSIC" } (default PREMIUM)

POST /v1/player/verify
{ "productId": "<uuid>", "playerId": "123456789", "requirements": {} }
→ 200 { player: { playerName, region, cached } }

POST /v1/orders
{ "productId": "<uuid>", "playerId": "123456789", "idempotencyKey": "<uuid>" }
→ 201 {
    order: { id, orderNumber, status: "AWAITING_PAYMENT", totalMga, expiresAt },
    payment: { reference: "ST-7K4M2Q", amountMga, expiresAt },
    instructions: { number, accountName, reference, steps }
  }
```

The customer transfers the exact amount with the reference, the backend
confirms and delivers on its own. Poll `GET /v1/orders/{id}` for status and
timeline.

### Checkout journey (email requested at checkout only)

Browsing, choosing a game and a package, and verifying the player ID all work
signed out. The email is asked for only when the customer confirms the order:

```http
GET  /v1/games
GET  /v1/games/{code}                       # packages and requirement fields

POST /v1/player/verify                      # no session needed
{ "productId": "<uuid>", "playerId": "123456789" }
→ 200 { player: { playerName, region, cached } }

POST /v1/checkout/start                     # the email is captured here
{ "email": "a@b.mg" }
→ 202 { status: "accepted", method: "OTP", expiresAt }

POST /v1/checkout/complete
{ "email": "a@b.mg", "code": "123456",
  "productId": "<uuid>", "playerId": "123456789",
  "idempotencyKey": "<uuid>" }
→ 201 { status: "order_created", customer, order, payment, instructions }
   Set-Cookie: staoky_session=…; HttpOnly; Secure; SameSite=Lax
```

A first successful verification creates the account and the session, so there is
no separate sign-up step. If the customer has no active membership the answer is
`200 { status: "membership_required", customer, session, membership }` and no
order is created; the session cookie is still set, so the customer can run
`POST /v1/me/membership/checkout` without signing in again. The code is
single-use, and a new `/v1/checkout/start` replaces the previous one.

Authentication: the browser sends the `HttpOnly` cookie automatically (use
`credentials: "include"`). Non-browser clients may send the same session value
as `Authorization: Bearer <token>`. `POST /v1/auth/session/rotate` rotates the
cookie, `POST /v1/auth/logout` revokes it. Cookie-authenticated writes must
carry an allowed `Origin`; requests without one are refused.

### Google OAuth 2.0 (optional)

Google sign-in uses the authorization-code flow. Start it from a browser
navigation (not `fetch`):

```http
GET /v1/auth/google/start?returnTo=/account
→ 302 Location: https://accounts.google.com/o/oauth2/v2/auth?…
   Set-Cookie: staoky_oauth_state=…; HttpOnly; SameSite=Lax; Path=/v1/auth/google

GET /v1/auth/google/callback?code=…&state=…
→ 302 Location: https://staoky.fondeo.store/account
   Set-Cookie: staoky_session=…; HttpOnly; Secure; SameSite=Lax
```

The state is random, signed with `AUTH_PEPPER` and bound to the browser by the
short-lived `staoky_oauth_state` cookie; `returnTo` is restricted to same-site
relative paths (default `/account`). The callback exchanges the code
server-side, verifies the ID token signature against Google's JWKS and checks
issuer, audience, expiry and `email_verified`. A verified Google account links
to an existing customer with the same e-mail address (never re-linking an
account already bound to another Google id) or creates a new customer. Failures
redirect to `${APP_BASE_URL}/sign-in?error=google_unavailable|google_cancelled|google_failed|oauth_state|account_disabled`
without setting a session cookie. When `GOOGLE_CLIENT_ID` and
`GOOGLE_CLIENT_SECRET` are unset, `/google/start` redirects with
`error=google_unavailable`; no account is created and nothing is faked.

The administrator signs in through `/v1/auth/admin/request` +
`/v1/auth/admin/verify` (or the magic-link variant) with the single
`ADMIN_EMAIL`; the `staoky_admin_session` cookie is separate from the customer
one.

## Route groups

| Prefix | Auth | Purpose |
| --- | --- | --- |
| `GET /v1/health` | none | Liveness (`?deep=1` also checks the database) |
| `GET /v1/games`, `/v1/games/{code}`, `/v1/plans`, `/v1/payment-details` | none | Catalogue and payment screen data |
| `POST /v1/auth/request|verify|magic-link/verify` | none | Passwordless customer sign-in |
| `GET /v1/auth/google/start|callback` | state cookie | Google OAuth 2.0 authorization-code flow (optional) |
| `GET /v1/auth/session`, `POST /v1/auth/session/rotate|logout` | cookie/bearer | Session state, rotation, revocation |
| `POST /v1/auth/admin/request|verify|magic-link/verify` | none | Administrator sign-in (owner address only) |
| `/v1/me*` | customer | Profile, membership, trial, checkout, selection, cancel |
| `POST /v1/player/verify` | none | Supplier player-ID check (cached; recorded when a session is present) |
| `POST /v1/checkout/start`, `/v1/checkout/complete` | none | Email at checkout: send the code, then create the account, session and order |
| `/v1/orders*` | customer | Create, list, detail, cancel |
| `POST /v1/webhooks/macrodroid` | shared secret | Orange Money / MVola SMS |
| `POST /v1/webhooks/shop2topup` | HMAC signature | Supplier status events |
| `/v1/admin/*` | admin | Back-office (see `docs/OPERATIONS.md`) |

## Admin endpoints (summary)

| Endpoint | Use |
| --- | --- |
| `GET /v1/admin/overview` | Dashboard, alerts, supplier wallet |
| `GET /v1/admin/reports/revenue`, `/profit` | Daily series (`?days=30`) |
| `GET/PATCH /v1/admin/customers/:id` | Profile, suspend/reactivate |
| `GET /v1/admin/orders`, `/:id` | Orders with supplier transaction + timeline |
| `POST /v1/admin/orders/:id/reconcile` | Poll the supplier now |
| `POST /v1/admin/orders/:id/retry` | Retry delivery (same supplier UUID) |
| `POST /v1/admin/orders/:id/approve-late-payment` | Fulfil an order paid after expiry |
| `POST /v1/admin/orders/:id/refund` | Record a refund |
| `GET /v1/admin/payments` | Payments with filters |
| `POST /v1/admin/payments/:id/confirm` | Manual confirmation (SMS lost, or late) |
| `POST /v1/admin/payments/:id/reject` | Refuse a pending payment |
| `GET /v1/admin/payment-events` | SMS events incl. unmatched |
| `POST /v1/admin/payment-events/:id/match` | Attach an SMS to a payment |
| `GET /v1/admin/supplier-transactions` | Supplier state |
| `GET /v1/admin/supplier/account` | Wallet balance |
| `POST /v1/admin/catalog/sync` | Import catalogue, recompute prices |
| `GET/PATCH /v1/admin/games`, `/products`, `/plans` | Catalogue and pricing |
| `GET/PUT /v1/admin/settings` | FX rate, margin, Orange Money number |
| `GET /v1/admin/subscriptions`, `/:id/selections` | Memberships |
| `GET /v1/admin/audit-logs` | Audit trail (including every auth event) |

## Status enums

- Order: `AWAITING_PAYMENT`, `PAYMENT_REVIEW`, `PAID`, `SUBMITTING`,
  `SUBMITTED`, `DELIVERED`, `DELIVERY_FAILED`, `REVIEW_REQUIRED`, `REFUNDED`,
  `CANCELED`, `EXPIRED`
- Payment: `PENDING`, `CONFIRMED`, `REJECTED`, `EXPIRED`, `REFUNDED`
- Payment event: `MATCHED`, `UNMATCHED`, `AMBIGUOUS`, `AMOUNT_MISMATCH`,
  `IGNORED`
- Supplier transaction: `CREATING`, `PENDING`, `COMPLETED`, `REFUNDED`,
  `PARTIAL`, `FAILED`, `UNCERTAIN`, `REVIEW_REQUIRED`

## Idempotency

- `POST /v1/orders` accepts an optional `idempotencyKey`; repeating it returns
  the same order with `reused: true` and HTTP 200.
- Webhooks return 200 for duplicates by design.
- Admin actions that change state are guarded by compare-and-set; repeating a
  confirm/retry is safe.
