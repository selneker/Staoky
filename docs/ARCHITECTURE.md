# Architecture

## 1. Context

Staoky sells in-game currency in Madagascar. The original project (Fondeo)
targets resellers; this one sells directly to players, so the model is:

1. The customer chooses a membership (Free, Classic or Premium). Free activates
   without payment; Classic and Premium are monthly.
2. The membership unlocks games (Free: 1 chosen game, Classic: 5 chosen games,
   Premium: all games) and top-ups (Free: 4 per rolling week, Classic: unlimited,
   Premium: unlimited). A 5-day trial of any plan is available once per customer.
3. For each top-up the customer picks a game → product → enters the player ID →
   we verify it against the supplier → confirms the order. Browsing and player
   verification need no account. Choosing any membership (including Free) and
   ordering require a signed-in customer (email OTP/magic link or optional
   Google OAuth): the legacy guest checkout is closed — `POST /v1/checkout/start`
   only emails an OTP and `POST /v1/checkout/complete` requires a customer
   session and bootstraps no account or session.
4. The customer pays by Orange Money transfer to the shop number, writing our
   payment reference in the transfer message. The amount, reference and
   recipient instructions are frozen on the payment when it is issued.
5. The phone forwards the Orange Money SMS to the backend through MacroDroid.
6. The backend matches the SMS to the pending payment, confirms it, and submits
   the order to Shop2Topup exactly once.
7. The supplier delivers; the backend tracks the status until delivered.

There is **no internal wallet and no customer balance**: money moves customer →
shop Orange Money account, and a membership/top-up is paid per purchase.

Constraints that shaped the design:

- Backend only. The frontend is a separate Cloudflare Pages project.
- No VPS. Everything runs on Cloudflare Workers + Neon.
- Low-end development machine, so the test suite is split into a fast unit
  part and a slower networked integration part.
- Correctness over cleverness: a lost payment or a duplicate delivery is much
  more expensive than an extra database write.

## 2. Runtime topology

```
Browser / admin UI (staoky.fondeo.store)
      │ HTTPS + HttpOnly session cookie
      ▼
Cloudflare (DNS, CDN, WAF, rate limiting)
      │
      ▼
Cloudflare Worker  ── HTTP ──► Shop2Topup reseller API v1 (supplier)
  Hono app          ◄─ webhook (HMAC-SHA256)
      │
      ├── Neon Postgres (HTTP driver, pooled)
      ├── Mailrelay (transactional email: OTP and magic links)
      └── Cron Triggers:
            */5 * * * *  maintenance
            0 3 * * *    catalogue refresh

Android phone (MacroDroid) ── POST + shared secret ──► /v1/webhooks/macrodroid
```

No Redis, no queues, no R2, no VPS. The database is the queue: every
asynchronous step has a persisted state and is retried by the cron job.

## 3. Module map

| Layer | Files | Responsibility |
| --- | --- | --- |
| Entry | `src/worker.ts`, `src/app.ts` | `fetch` + `scheduled`, middleware, route mounting |
| Config | `src/env.ts` | Zod-validated env; production refuses weak/missing secrets |
| HTTP | `src/middleware/app.ts` | request id, DB/config injection, auth guards, rate limit, error envelope |
| Auth | `src/lib/crypto.ts`, `services/auth.service.ts` | Email OTP and magic links (hashed at rest), opaque cookie sessions (hashed, rotated, revocable), single-address admin |
| Catalogue | `services/catalog.service.ts`, `integrations/s2u/*` | supplier sync, `price = max(price, cost + margin)` |
| Membership | `services/subscriptions.service.ts` | trial, checkout, activation, selection rules, expiry |
| Orders | `services/orders.service.ts` | membership/selection checks, price guard, idempotency, cancellation |
| Payments | `services/payments.service.ts` | CAS confirm, effect application, expiry, refunds |
| SMS | `integrations/sms/parser.ts`, `services/sms-ingest.service.ts` | parse, dedupe, match, manual match, retention |
| Delivery | `services/delivery.service.ts` | submit once, classify supplier errors, reconcile terminal status |
| Supplier webhook | `services/shop2topup-webhook.service.ts` | signature check, idempotent event application |
| Reporting | `services/reporting.service.ts` | dashboard, revenue, profit series |
| Cron | `services/reconcile.service.ts` | maintenance steps + daily catalogue sync |
| Admin | `routes/admin.routes.ts` | private back-office API |

## 4. Data model

Twenty tables in `src/db/schema.ts`. The important ones:

| Table | Notes |
| --- | --- |
| `customers` | email (unique, case-insensitive), optional phone/name, `trial_used_at` (CAS guard) |
| `admin_users` | the single administrator row (email + status only) |
| `auth_challenges` | OTP / magic-link requests: keyed code hash, token hash, attempts, expiry, single-use marker |
| `sessions` | opaque session token **hash**, expiry, revocation, subject type customer/admin |
| `membership_plans` | `game_limit` null = all games, `trial_days` |
| `subscriptions` | one current subscription per customer (partial unique index), `last_payment_id` unique idempotency guard, `PENDING_PAYMENT` shell staged before payment |
| `subscription_game_selections` | chosen games for a subscription |
| `games`, `game_products` | supplier ids, cost USD, MGA price, margin, requirements JSON |
| `orders` | status machine, `supplier_reference` UUID (idempotency), price snapshot, `requirements` JSON |
| `payments` | `PENDING/CONFIRMED/REJECTED/EXPIRED/REFUNDED`, `kind`, `reference`, `effect_applied_at`, `metadata` JSONB (staged target plan/mode, recipient instructions snapshot, `effectRefused` marker) |
| `payment_events` | every SMS, with parser result, match status, raw payload (redacted later) |
| `supplier_transactions` | request/response payloads, status, attempts |
| `webhook_events` | supplier webhook deliveries, deduped by event id |
| `refunds`, `order_events`, `player_checks`, `audit_logs`, `app_settings` | audit, cache, configuration |

Key integrity rules are enforced by the database, not only by code:

- `payments`: partial unique index → at most **one PENDING payment per order**
  and one per subscription.
- `subscriptions`: partial unique index → at most one live subscription per
  customer; `last_payment_id` unique → one payment extends a plan once.
- `supplier_transactions.order_id` unique → one supplier transaction per order.
- `payment_events(provider, external_id)` unique → the same SMS is never
  processed twice.
- `orders.supplier_reference` is generated when the order is created and is the
  supplier idempotency key.

## 5. Order lifecycle

```
AWAITING_PAYMENT ──payment confirmed──► PAID ──submit──► SUBMITTING
       │                                                   │
       │ cancel / expire                                   ├─ pending ──► SUBMITTED ──poll──► DELIVERED
       ▼                                                   │                  │
   CANCELED / EXPIRED                                      │                  └─ refunded/partial ──► REFUNDED / REVIEW_REQUIRED
                                                           ├─ terminal rejection ──► REVIEW_REQUIRED
                                                           └─ retryable ──► DELIVERY_FAILED ──retry same UUID──► SUBMITTING
```

- `PAID` is set by `applyPaymentEffect` only after a `CONFIRMED` payment exists.
- `submitOrderDelivery` claims the order with `UPDATE … WHERE status IN ('PAID','DELIVERY_FAILED')`,
  so two concurrent workers cannot both submit.
- The supplier request is recorded in `supplier_transactions` **before** the
  network call; a crash after that point leaves an auditable row.
- `UNCERTAIN`/`SUBMITTED` is used whenever the supplier may have accepted the
  order (timeout, 5xx, unknown outcome). The cron reconciles with `GET /orders/:id`
  before any retry, and a retry always reuses the same `order_id`.
- `DUPLICATE_ORDER` from the supplier means the order already exists: the client
  fetches it and adopts the real status instead of creating another one.
- An order `idempotencyKey` belongs to one purchase intent. A retry with the
  same product, player ID, edition and normalized requirements returns the
  stored order; a different payload is refused with `409 IDEMPOTENCY_MISMATCH`
  (checked against the live order/catalogue fields, including the concurrent
  insert race). Binding the exact original request bytes would need a stored
  request-hash migration and is not implemented in Phase 0.

## 6. Payment lifecycle and matching

```
PENDING ──SMS matched + amount ok──► CONFIRMED ──effect applied──► (order PAID | subscription ACTIVE)
   │                                      │
   ├─ expires (payment TTL) ──► EXPIRED    └─ refund recorded ──► REFUNDED
   └─ admin rejects ──► REJECTED
```

Matching order of precedence (`sms-ingest.service.ts`):

1. **Reference code** `ST-XXXXXX` found in the SMS message → the payment with
   that reference, still pending or expired less than 24 h ago. Wrong amount →
   `AMOUNT_MISMATCH`, never confirm.
2. **Payer phone + exact expected amount + open within 24 h** and payment still
   `PENDING`. If exactly one candidate exists, match. If several →
   `AMBIGUOUS`; if none → `UNMATCHED`.
3. Late payment **with the reference** for an expired order → the payment is
   confirmed (the money is real) but the order is moved to `REVIEW_REQUIRED`
   (`PAYMENT_AFTER_EXPIRY`) for a refund decision; nothing is delivered.
4. Late payment **without** a reference lands in `UNMATCHED` and is resolved by
   an administrator from the Orange Money statement.

Nothing ambiguous is ever auto-delivered. The admin API exposes
`GET /v1/admin/payment-events?status=UNMATCHED` and
`POST /v1/admin/payment-events/:id/match` for manual resolution.

The confirmation step is a compare-and-set (`UPDATE … WHERE status='PENDING'`).
It refuses an amount below the expected amount on every entry point (SMS
matching, manual SMS match and admin manual confirm); an overpayment within the
tolerance is accepted. The side effect (order paid / subscription activated) is
recorded in `payments.effect_applied_at` and applied by an idempotent function;
if the process dies between confirmation and effect, the cron retries the
effect.

For a subscription payment, `applyPaymentEffect` reads the staged target plan,
mode and instructions from `payments.metadata`, validates that the target plan
is active and paid, checks the amount, and applies with CAS on
`subscriptions.last_payment_id`. A refused effect (malformed staged metadata,
conflict, underpayment) is never silently marked applied and never extends the
entitlement: its deterministic verdict is recorded once as
`metadata.effectRefused` and it is excluded from cron retries for manual
review/refund. The payment stays `CONFIRMED` with `effect_applied_at` NULL.
Payment instructions are rebuilt from the frozen snapshot in `metadata`, with
the current settings used only as a fallback for legacy payments that have no
snapshot; changing Orange Money settings never changes a live payment's
recipient details.

## 7. Subscription rules

- All membership operations require an authenticated customer. Checkout of a
  paid plan stages a `PENDING_PAYMENT` shell (empty, no entitlement) plus one
  `PENDING` subscription payment whose metadata records `targetPlanId`,
  `targetPlanCode`, `mode` (`NEW`, `CHANGE` or `RENEW`) and the recipient
  instruction snapshot. The client never supplies or edits that metadata.
- An existing entitlement stays valid until the new payment is confirmed and
  activated. Rejecting, expiring or switching a pending plan-change payment
  leaves the current plan and its period untouched; only an empty
  `PENDING_PAYMENT` shell is closed. Cancellation rejects every pending
  plan-change payment (`MEMBERSHIP_CANCELED`) so it can never activate later.
- Plan activation on payment confirmation reads the target plan/code from
  metadata, clears the trial, sets the paid period, resets the game selection
  only when the target plan's game limit would be exceeded, and grants the new
  entitlement. Legacy pending payments without any target metadata fall back
  explicitly to the plan written on the subscription shell; any partial or
  malformed target metadata fails closed (`INVALID_TARGET_PLAN`).
- While a paid period is active, another paid plan (including the same plan) is
  refused with `409 CONFLICT`: there is no proration or early upgrade. `FREE`
  cannot replace an active trial or paid plan (`409 CONFLICT`); an active FREE
  plan can be upgraded by checkout, with the entitlement preserved until
  confirmation. Switching plan rejects the incompatible pending payment
  (`PLAN_CHANGED`) and reissues one; refreshing the same pending plan reuses
  the original payment (its amount and instructions stay frozen).
- `GET /v1/me/membership/pending-payment` returns the caller's own live pending
  subscription payment (reference, status, amount, expiry, target plan and
  frozen instructions) or `null`, with `Cache-Control: private, no-store`.
- Free activation: `POST /v1/me/membership/checkout` with `FREE` creates an
  `ACTIVE` subscription with no end date and no payment (or converts an
  inactive shell/expired period, clearing `last_payment_id`); its game
  selection is exactly 1 game.
- Free top-up quota: at most 4 non-cancelled/non-expired orders per rolling
  7 days (`membership_plans.topup_limit`, `topup_period_days`); the 5th order →
  `409 CONFLICT`. Classic and Premium have no top-up limit.
- Classic selection: exactly 5 games, changed at most once per period
  (`selection_period_start` + `selection_changed_at`). Trying to change twice →
  `409 CONFLICT`.
- Trial: every active plan with `trial_days` (5 days in the seed), only if
  `customers.trial_used_at IS NULL`; claimed with a CAS so two concurrent
  requests cannot both win. The requested plan defaults to Premium when omitted.
  If the subscription insert fails, the CAS is compensated.
- Cancellation: for a paid plan sets `cancel_at_period_end`; a trial, free plan
  or empty pending shell expires immediately; in every case it rejects pending
  plan-change payments (`MEMBERSHIP_CANCELED`).
- Membership gate (approved product decision, frontend not implemented): a
  top-up without an eligible plan never triggers a silent FREE activation. The
  checkout shows a membership-required state and links to the plans page, the
  customer selects FREE, CLASSIC or PREMIUM explicitly after signing in, and
  returns to the same product/player context with the pack and player ID
  revalidated before the order. Subscription selection and top-up ordering stay
  separate purchase journeys. See `docs/checkout/PAYMENT_SCREEN.md` §7.1.

## 8. Request pipeline

```
contextMiddleware → CORS → route middleware (session, CSRF, rate limit) → handler
                                                         │
                              AppError / ZodError / HTTPException
                                                         ▼
                                   JSON error envelope {error:{code,message,requestId}}
```

`requireCustomer` / `requireAdmin` accept the session cookie or an
`Authorization: Bearer` token, resolve the SHA-256 of the token against
`sessions`, and reject revoked or expired rows. A cookie-authenticated write is
only accepted when `Origin`/`Referer` is one of `CORS_ORIGINS`, which together
with `SameSite=Lax` is the CSRF defence.

Responses carry `X-Request-Id` (Cloudflare `cf-ray` when present), security
headers, and private/no-store caching on authenticated routes. Errors never
include stack traces in production.

## 9. Decisions (ADRs)

### ADR-001 — Drizzle ORM instead of Prisma

**Status:** accepted (deviation from the original Prisma preference).

Prisma requires a generated client and, on Workers, either the Accelerate
proxy or a driver adapter bundle; the generated engine is large and the free
Workers plan has a 3 MB compressed bundle limit. Drizzle compiles to plain SQL
over `@neondatabase/serverless`'s HTTP driver, adds ~100 KB, and needs no code
generation at runtime. The schema stays in TypeScript, and migrations are plain
SQL files that can be reviewed and applied by CI (`drizzle-kit`).

Trade-off: no Prisma Studio-grade tooling and no `db.transaction()` over the
HTTP driver. Multi-statement atomicity uses `db.batch()` (one HTTP transaction)
plus compare-and-set updates and idempotent steps; this is documented in the
service code.

`src/db/schema.ts` is the schema of record for Staoky (the equivalent of the
`schema.prisma` file). It is independent from Fondeo: its own database, its own
migrations (`drizzle/`), its own credentials. Adding a model means editing that
file and generating a migration, as described in `docs/MIGRATIONS.md`.

### ADR-002 — Cloudflare Workers, no VPS

The workload is bursty and small: a few API calls per order, one SMS webhook,
a cron every five minutes. Workers gives global latency, automatic TLS, DDoS
protection and a free tier. There is no always-on process to maintain or
patch. Neon provides managed Postgres with branching for tests and previews.

Trade-off: CPU time and subrequest limits; long-running loops must be chunked.
The cron uses a fixed time budget (a handful of queries per step) and processes
a bounded number of rows per run.

### ADR-003 — No Redis

The only candidate use was distributed rate limiting and short-lived caches.
Player verification is cached in Postgres (`player_checks`), rate limiting is a
best-effort in-memory layer backed by Cloudflare WAF rules, and all async work
is persisted in the database. Adding Redis would add a dependency, a bill and a
new failure mode for little gain at this scale.

### ADR-004 — No internal wallet / balance

The business explicitly separates subscription payments and top-up payments
and does not want stored customer balances. Each order has exactly one expected
payment with a reference; each subscription renewal is a new payment. This
removes a whole class of accounting and fraud problems.

### ADR-005 — Hand-written OpenAPI document

`@hono/zod-openapi` couples route definitions to schema generation and pulls in
extra runtime code for a small API. A hand-written OpenAPI 3.1 object in
`src/openapi.ts` is exported to `docs/openapi.json`, served at
`/openapi.json`, and rendered by Swagger UI at `/docs` (disabled in production
by default). Request validation still uses Zod at runtime.

### ADR-006 — Cloudflare Cron instead of Queues

Queues would be the right tool for very high volume. At this scale the
database already records every state transition, and a five-minute cron can
retry effects, poll supplier orders, expire payments and subscriptions. Fewer
moving parts, no extra product to configure, and the retry semantics are
explicit in code and testable.

### ADR-007 — Passwordless authentication (email OTP + magic link)

**Status:** accepted; replaces password authentication entirely.

Passwords bring hashing cost, reset flows, credential stuffing and a column we
should never have to protect. Proving control of an email address with a
single-use 6-digit code (10 min, 5 attempts) or a single-use magic link
(15 min) is enough for a consumer shop, and it removes the reset attack surface.
Only keyed OTP hashes and token hashes are stored; the code is never logged or
returned by the API. Accounts are created on the first successful verification,
so the request endpoint answers identically for known and unknown addresses and
cannot be used for enumeration. Per-address request caps (database) and per-IP
rate limits (edge) prevent mail bombing and brute force. The single
administrator is restricted to `ADMIN_EMAIL`: any other address gets the same
202 answer and no email.

Trade-off: sign-in depends on email delivery. Mailrelay is required in
production, and a delivery outage blocks new sessions (existing sessions keep
working). The owner's mailbox is a single point of failure for the back-office;
keep it secured and use a provider with strong account protection.

### ADR-008 — Opaque cookie sessions instead of JWTs

The session cookie holds 32 random bytes; the database stores only their
SHA-256. Every request is one indexed lookup, so a session can be revoked
immediately (logout, lost device, incident) — something a stateless JWT cannot
do without a denylist. The cookie is `HttpOnly`, `Secure` in production, and
`SameSite=Lax`; the value rotates on demand (`/v1/auth/session/rotate`) and has
a fixed expiry (30 days customer, 7 days admin). API clients can send the same
value as a bearer token. The cost is one database round trip per authenticated
request, which Neon's HTTP driver makes cheap and predictable.

## 10. Failure modes and invariants

| Failure | Behaviour |
| --- | --- |
| Worker dies after confirming a payment, before delivery | `effect_applied_at` is set and the cron submits the order |
| Worker dies after sending the order, before recording it | Next retry gets `DUPLICATE_ORDER`, fetches and adopts the order |
| Supplier timeout / 5xx | `UNCERTAIN` + reconcile before any retry; never a blind resubmit |
| Duplicate SMS (phone retries) | Unique `(provider, external_id)` → `DUPLICATE`, HTTP 200 so the phone stops |
| Two admins confirm the same payment | CAS on `PENDING` → only one succeeds |
| Two crons run at once | Every transition is CAS; the loser is a no-op |
| Customer pays after the order expired | Payment confirmed, order `REVIEW_REQUIRED`, admin refunds |
| Supplier product disappears | Order `REVIEW_REQUIRED` with `PRODUCT_MISSING` |
| Customer pays after the order expired | Payment confirmed, order `REVIEW_REQUIRED`; admin approves fulfilment or refunds |
| Email delivery is down | No new sessions; challenges expire unused, existing sessions still work |
| Session cookie stolen | Revocable server-side (`logout`, admin deletes the row); admin sessions are separate and shorter-lived |
| OTP guessed | 6 digits, 5 attempts per challenge, per-IP rate limit, keyed hash on the server |
