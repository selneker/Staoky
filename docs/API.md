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
| 409 | `IDEMPOTENCY_MISMATCH` | An idempotency key was reused for a different purchase intent |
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

### Authenticated checkout (guest checkout closed)

Browsing, choosing a game and a package, and verifying the player ID remain
available signed out. Ordering and every membership (including FREE) require a
customer session:

```http
POST /v1/auth/request                      # also what /v1/checkout/start aliases
{ "email": "a@b.mg", "method": "OTP" }
→ 202 { status: "accepted", method: "OTP", expiresAt }

POST /v1/auth/verify
{ "email": "a@b.mg", "code": "123456" }
→ 200 { customer, session }
   Set-Cookie: staoky_session=…; HttpOnly; Secure; SameSite=Lax

GET  /v1/me/membership
POST /v1/me/membership/checkout { "planCode": "FREE" | "CLASSIC" | "PREMIUM" }
→ 201/200 { plan, payment | null, instructions | null }

GET  /v1/me/membership/pending-payment
→ 200 { pendingPayment: { id, reference, status, amountMga, expiresAt, targetPlan, instructions } | null }
   Cache-Control: private, no-store

POST /v1/orders
{ "productId": "<uuid>", "playerId": "123456789",
  "requirements": {}, "gameId": "<uuid when regional>", "idempotencyKey": "<8-128 chars>" }
```

Legacy endpoint compatibility:

- `POST /v1/checkout/start` is only an alias of `POST /v1/auth/request`: it
  emails a sign-in code and creates no account, session, payment or order.
- `POST /v1/checkout/complete` now requires a customer session (cookie or
  bearer) and accepts `productId`, `playerId`, `requirements?`,
  `idempotencyKey?`, `gameId?` — never `email`/`code`. With no active
  membership it answers `200 { status: "membership_required", customer,
  membership }` and writes no order or session. Otherwise it creates/reuses the
  order like `POST /v1/orders`.

Membership checkout rules:

- Paid checkout stages a `PENDING` subscription payment whose metadata freezes
  the target plan (`targetPlanId`, `targetPlanCode`), the mode
  (`NEW`/`CHANGE`/`RENEW`) and the recipient instructions. The existing
  entitlement stays active untouched until the payment is confirmed; rejection,
  expiry or a plan switch never removes it. Only an empty `PENDING_PAYMENT`
  shell is closed.
- An active paid period refuses every paid plan with `409 CONFLICT` (no
  proration or early upgrade); FREE cannot replace an active trial or paid plan
  (`409 CONFLICT`). Cancellation rejects pending plan-change payments
  (`MEMBERSHIP_CANCELED`) so they can never activate later.
- `GET /v1/me/membership/pending-payment` is session-scoped (any customer id
  parameter is ignored), returns only the caller's own live pending
  subscription payment or `null`, and carries `Cache-Control: private,
  no-store`.
- Payment amount, reference and recipient instructions are immutable once
  issued. Recovery through `GET /v1/me/membership/pending-payment` or
  `GET /v1/orders/{id}` returns the frozen snapshot even after the Orange Money
  settings change; current config is only a fallback for legacy payments with
  no snapshot in metadata.
- An order idempotency key belongs to one purchase intent: reusing it with a
  different product, player ID, edition (`gameId`) or normalized requirements
  returns `409 IDEMPOTENCY_MISMATCH` instead of the earlier order. Exact
  original-request binding for arbitrary fields would need a stored request
  hash migration (not part of Phase 0).

`GET /v1/games/{code}` returns `editions[]`. Each edition carries `id` — the
`gameId` to send when ordering a regional game — and its `products[]`; each
product carries `requirements[]`, the supplier fields (server, zone, …) the
checkout form must collect. Both are additive fields; older clients ignore them.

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
| `/v1/me*` | customer | Profile, membership, trial, checkout, pending payment, selection, cancel |
| `POST /v1/player/verify` | none | Supplier player-ID check (cached; recorded when a session is present) |
| `POST /v1/checkout/start` | none | Deprecated alias of `/v1/auth/request`: email an OTP only |
| `POST /v1/checkout/complete` | customer | Authenticated order-creation alias; guest checkout is closed |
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

- `POST /v1/orders` and `/v1/checkout/complete` accept an optional
  `idempotencyKey` (8–128 chars). Repeating it with the same purchase intent
  returns the same order with `reused: true` and HTTP 200; reusing it with a
  different product, player ID, edition or normalized requirements returns
  `409 IDEMPOTENCY_MISMATCH`.
- Webhooks return 200 for duplicates by design.
- Admin actions that change state are guarded by compare-and-set; repeating a
  confirm/retry is safe.
- A pending subscription payment is reused only for the same target plan; a
  plan switch rejects the old payment (`PLAN_CHANGED`) and issues a new one.
