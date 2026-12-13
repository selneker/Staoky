# Architecture

## 1. Context

GasyTopup sells in-game currency in Madagascar. The original project (Fondeo)
targets resellers; this one sells directly to players, so the model is:

1. The customer buys a monthly membership (Classic or Premium).
2. The membership unlocks a set of games (Classic: 5 chosen games, Premium: all
   games) and a 3-day Premium trial is available once per customer.
3. For each top-up the customer picks a game → product → enters the player ID →
   we verify it against the supplier → confirms the order.
4. The customer pays by Orange Money transfer to the shop number, writing our
   payment reference in the transfer message.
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
Browser / admin UI
      │ HTTPS
      ▼
Cloudflare (DNS, CDN, WAF, rate limiting)
      │
      ▼
Cloudflare Worker  ── HTTP ──► Shop2Topup reseller API v1 (supplier)
  Hono app          ◄─ webhook (HMAC-SHA256)
      │
      ├── Neon Postgres (HTTP driver, pooled)
      ├── Mailrelay (transactional mail, optional)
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
| Auth | `src/lib/{crypto,jwt,totp}.ts`, `services/auth.service.ts` | PBKDF2 passwords, HS256 access tokens, hashed+rotated refresh sessions, TOTP |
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
| `customers` | email (unique, case-insensitive), phone, `trial_used_at` (CAS guard) |
| `admin_users` | password hash, encrypted TOTP secret, status |
| `sessions` | refresh token **hash**, rotated on use, subject type customer/admin |
| `membership_plans` | `game_limit` null = all games, `trial_days` |
| `subscriptions` | one current subscription per customer (partial unique index), `last_payment_id` unique idempotency guard |
| `subscription_game_selections` | chosen games for a subscription |
| `games`, `game_products` | supplier ids, cost USD, MGA price, margin, requirements JSON |
| `orders` | status machine, `supplier_reference` UUID (idempotency), price snapshot, `requirements` JSON |
| `payments` | `PENDING/CONFIRMED/REJECTED/EXPIRED/REFUNDED`, `kind`, `reference`, `effect_applied_at` |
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

## 6. Payment lifecycle and matching

```
PENDING ──SMS matched + amount ok──► CONFIRMED ──effect applied──► (order PAID | subscription ACTIVE)
   │                                      │
   ├─ expires (payment TTL) ──► EXPIRED    └─ refund recorded ──► REFUNDED
   └─ admin rejects ──► REJECTED
```

Matching order of precedence (`sms-ingest.service.ts`):

1. **Reference code** `GT-XXXXXX` found in the SMS message → the payment with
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
The side effect (order paid / subscription activated) is recorded in
`payments.effect_applied_at` and applied by an idempotent function; if the
process dies between confirmation and effect, the cron retries the effect.

## 7. Subscription rules

- Checkout creates a `PENDING_PAYMENT` subscription plus one `PENDING` payment
  (reused while still pending).
- Plan activation on payment confirmation sets the period, `ACTIVE`, and grants
  entitlement.
- Classic selection: between 1 and 5 games, changed at most once per period
  (`selection_period_start` + `selection_changed_at`). Trying to change twice →
  `409 CONFLICT`.
- Trial: only Premium, only if `customers.trial_used_at IS NULL`; claimed with
  a CAS so two concurrent requests cannot both win. If the subscription insert
  fails, the CAS is compensated.
- Cancellation: `cancel_at_period_end` for a paid plan; a trial ends
  immediately.

## 8. Request pipeline

```
contextMiddleware → CORS → route middleware (auth, rate limit) → handler
                                                         │
                              AppError / ZodError / HTTPException
                                                         ▼
                                   JSON error envelope {error:{code,message,requestId}}
```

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
