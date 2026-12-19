# Internal Customer Wallet & Automated Refunds — Architecture Specification

- **Status:** Proposed architecture / documentation only — **no implementation authorized**.
- **Date:** 2026-12-17 (UTC).
- **Repository branch inspected:** `feat/artwork-registry`.
- **Scope:** future internal customer wallet, supplier-refund reconciliation, financial ledger, security, legal transparency, testing and controlled rollout.
- **Out of scope for this task:** any code, schema or migration change, UI work, authentication/OTP change, payment/order/refund behavior change, G2Bulk integration, deployment or production configuration. The unfinished Staoky front-end screens remain the active development priority; this proposal does not modify or block them.

Evidence labels used below:

- **OBSERVED** — verified in the current repository code/schema/docs on 2026-12-17.
- **DOCUMENTED** — stated by a supplier's public API docs/policy; not independently observed in live orders.
- **UNKNOWN** — no public contract or live measurement available; must not be assumed.

Companion investigations:

- [G2Bulk vs S2U catalogue/pricing benchmark](../benchmark-g2bulk-vs-s2u.md)
- [G2Bulk operational reliability benchmark](../benchmark-g2bulk-reliability.md)

---

## 1. Executive summary and decisions required

Staoky today has **no customer wallet or stored balance**. Its architecture explicitly records ADR-004 "No internal wallet / balance": every top-up order has one expected Orange Money payment, and a subscription renewal is a new payment. Refunds are recorded manually as `PENDING` rows; the actual money transfer happens outside the system.

The proposed design adds a **closed-loop MGA store-credit wallet**, accessible only from the authenticated customer profile, without deposits or cash withdrawals. A failed order is refunded to that wallet automatically **only after the supplier failure is confirmed and the supplier-side refund/credit is independently verified and recorded**. Customer-wallet credit, supplier-wallet credit, and Staoky's customer liability are three distinct accounting objects and must never be conflated.

Key decisions that remain open before implementation:

1. **Legal characterization** of closed-loop store credit under Malagasy consumer and payment regulations, including whether cash refunds can ever be excluded.
2. **Currency:** customer wallet in MGA (recommended, matching all customer payments) versus USD; integer Ariary is proposed because all customer prices/payments are integer MGA.
3. **Multi-unit / partial deliveries:** current top-up orders are `quantity = 1`, but S2U exposes `partial`; the wallet/refund model must define per-unit allocation before partial auto-credits.
4. **Refund policy scope:** wallet credit on confirmed supplier failure only, or also goodwill/manual refunds; whether wallet credit can be spent on both top-ups and memberships.
5. **Expiry / dormancy / escheatment:** whether store credits expire; default proposal is no automatic expiry pending legal review.
6. **Supplier strategy:** whether G2Bulk is added as a secondary provider; architecture must remain provider-agnostic and safe even if only S2U is live initially.

Non-negotiable invariants for any future implementation:

- The financial ledger is **append-only and immutable**. Corrections are compensating entries, never edits/deletes.
- All monetary values are **integer minor units** (MGA has zero decimal in current code; USD supplier amounts use decimal strings/numeric snapshots and are converted with an explicit stored rate).
- A customer wallet credit is written **exactly once** per verified refund obligation, keyed by a unique idempotency key, inside one atomic database transaction.
- **A supplier `FAILED` status alone never credits a customer wallet.** Supplier refund/credit must be independently verified from supplier status, transactions/wallet movements and reconciled records.
- **No automatic provider fallback for an ambiguous order.** A potentially accepted order is reconciled before any retry or provider switch.
- No customer cash deposits, no cash withdrawals, and no presentation of the wallet as a bank account or deposit service.

---

## 2. Current architecture findings (verified 2026-12-17)

The repository was re-inspected directly; findings below reflect the current branch, not only earlier benchmarks.

### 2.1 Runtime, storage and deployment

**OBSERVED:**

- Cloudflare Worker + Hono HTTP API (`src/app.ts`, `src/worker.ts`), Neon Postgres via `@neondatabase/serverless` and Drizzle ORM (`src/db/client.ts`, `src/db/schema.ts`).
- No Redis, no queue, no object storage, no VPS; the database is the queue. Cron triggers in `wrangler.jsonc`: every 5 minutes maintenance, daily catalogue sync, every 6 hours FX sync.
- `src/services/reconcile.service.ts` runs maintenance steps: expire payments, retry payment effects, submit/poll deliveries, expire subscriptions, redact old SMS, prune applied webhooks (30 days), clean auth artifacts, catalogue sweep, artwork resolution.
- Front-end projects exist under `web/` and `web-v3/`; this task does not inspect or modify screens beyond confirming no wallet screen/balance feature exists. No `wallet` or customer balance is present in current API/schema.
- The only supplier integration implemented is Shop2Topup (S2U). There is no G2Bulk client, config, environment variable or webhook source.

### 2.2 Authentication and session architecture

**OBSERVED:**

- Passwordless email OTP or magic link (`src/services/auth.service.ts`, `src/routes/auth.routes.ts`).
- **Email OTP:** 6 digits generated with rejection sampling (`randomDigits`), **hashed** with `HMAC-SHA256(AUTH_PEPPER, "{challengeId}:{code}")`; default TTL 10 minutes (`OTP_TTL_SECONDS`), max 5 attempts per challenge; only the newest challenge of a given kind stays usable; single-use enforced with `UPDATE ... WHERE consumed_at IS NULL` CAS.
- **Magic link:** 32 random bytes, SHA-256 token hash stored, default TTL 15 minutes, single-use CAS, scoped to `CUSTOMER` or `ADMIN`.
- Request endpoints answer identically (202 accepted) for known/unknown emails to prevent enumeration; first successful verification creates the customer account. Per-email challenge cap in Postgres (default 5 per 15 minutes) plus per-IP rate limiter.
- **Sessions:** 32 random bytes in cookie; server stores only SHA-256. Cookie names `staoky_session` (customer, default 30 days) and `staoky_admin_session` (admin, default 7 days). `HttpOnly`, `Secure` forced in production, `SameSite=Lax`; Origin/Referer check for cookie-authenticated writes; logout/revocation via `sessions.revoked_at`; session rotation endpoint.
- Exactly one administrator, restricted to `ADMIN_EMAIL`; admin session is rejected if its address no longer equals configured `ADMIN_EMAIL`.
- Rate limiting is in-memory fixed window per Worker isolate (`src/lib/rate-limit.ts`), explicitly documented as best-effort; Cloudflare WAF rules are the real control. Current limits include auth request 10/10 min, verify 20/10 min, checkout 10/10 and 20/10 min, order create 20/10 min, admin 600/min, SMS webhook 120/min, S2U webhook 300/min.
- Security headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, HSTS in production; CORS explicit allowlist with credentials (no wildcard in production).
- Secrets are Worker secrets / validated env; `.dev.vars` and `.env*` are ignored except examples. `AUTH_PEPPER` is one shared HMAC pepper (≥32 chars); no separate application-level encryption key or field-level encryption exists yet.

### 2.3 Catalogue, orders, payments and delivery

**OBSERVED:**

- `games` / `game_products`: S2U catalogue IDs (`supplier_product_id`), price `priceMga` integer, cost snapshot `costUsd` numeric(14,6), margin 500 MGA default, `requirements` JSON, stock flag.
- `orders`: integer `unitPriceMga`, `totalMga`, `costMga`, `marginMga`, USD/FX snapshots; `status` enum `AWAITING_PAYMENT`, `PAYMENT_REVIEW`, `PAID`, `SUBMITTING`, `SUBMITTED`, `DELIVERED`, `DELIVERY_FAILED`, `REVIEW_REQUIRED`, `REFUNDED`, `CANCELED`, `EXPIRED`; persisted `supplierReference` UUID (S2U order idempotency key); `supplierOrderId`, `supplierStatus`, `failureCode`, `failureMessage`, `attempts`, `paidAt`, `submittedAt`, `deliveredAt`, `expiresAt`, `idempotencyKey` unique per customer.
- Order creation validates active membership/entitlement, game selection, quota, player verification, stock and price floor; inserts order + one pending `payments` row + order events in a database batch. Only unpaid `AWAITING_PAYMENT` orders can be cancelled by the customer.
- `payments`: `PENDING`, `CONFIRMED`, `REJECTED`, `EXPIRED`, `REFUNDED`; method currently only `ORANGE_MONEY`; unique `reference`; unique `(method, providerTxRef)`; partial unique index ensures at most one `PENDING` payment per order/subscription; `effectAppliedAt` makes applying a confirmed payment idempotent; check constraint exactly one target (order or subscription).
- Payment confirmation is a CAS on `PENDING`; SMS ingestion matches reference/phone/amount with manual review for ambiguous/unmatched/mismatch; late payment after expiry confirms the money but sets order `REVIEW_REQUIRED` / `PAYMENT_AFTER_EXPIRY`; admin can approve late fulfilment.
- Delivery (`src/services/delivery.service.ts`) is S2U-only:
  - requires a confirmed payment, claims order with CAS to `SUBMITTING`, persists `supplier_transactions` row before network call;
  - sends `orders.supplierReference` as S2U `order_id`; ambiguous errors/timeouts become `UNCERTAIN`/`SUBMITTED` and are reconciled via `GET /orders/:id` before retry; `DUPLICATE_ORDER` adopts existing supplier order;
  - terminal supplier error codes move order to `REVIEW_REQUIRED`; retryable ones move to `DELIVERY_FAILED`, cron retries every 5 minutes reusing the same UUID;
  - `applySupplierOrder` maps S2U `completed` → `DELIVERED`, `refunded` → `REFUNDED`, `partial` → `REVIEW_REQUIRED`, `pending` → `SUBMITTED`; it stores raw response and `supplierOrderId`; for `refunded` **or `partial`** it inserts a `refunds` row with full `order.totalMga` amount and `PENDING` status (on conflict do nothing).
  - Current top-up orders are single-unit (`quantity = 1`); partial S2U delivery is recorded but its refund amount is not yet unit-aware.
- `supplier_transactions`: one row per order (`order_id` unique), `supplier` text default `SHOP2TOPUP`, `supplierReference` unique, `supplierOrderId`, status enum (`CREATING/PENDING/COMPLETED/REFUNDED/PARTIAL/FAILED/UNCERTAIN/REVIEW_REQUIRED`), attempts counter, raw request/response payloads, error fields, `lastCheckedAt`, timestamps. Attempts are overwritten/incremented, not an append-only attempt history.
- `webhookEvents`: `source` enum only `SHOP2TOPUP`; `event`, `bodyHash`, orderId, status, payload, createdAt; unique `(source, bodyHash)` dedupe; applied events pruned after 30 days. S2U signature verified before parsing with HMAC-SHA256 raw body; unsigned URL-validation probe returns 200 and writes nothing. No provider event ID column; no timestamp replay window; no G2Bulk Standard Webhooks handling.
- `orderEvents`: append-only timeline per order (`ORDER_CREATED`, `PAYMENT_PENDING`, `PAYMENT_CONFIRMED`, `PAYMENT_REVIEW`, `DELIVERY_SUBMITTED`, `DELIVERY_STATUS`, `DELIVERY_FAILED`, `REVIEW_REQUIRED`, `REFUND_RECORDED`, `ORDER_EXPIRED`, `ORDER_CANCELED`, `ADMIN_ACTION`).
- `refunds`: **one row per order** (unique `order_id`), fields `amountMga` integer, `reason`, `status` (`PENDING/DONE/REJECTED`), `processedAt`, `createdBy`, `createdAt`. `recordRefund` inserts `PENDING` only; admin `POST /v1/admin/orders/:id/refund` creates/keeps pending row, moves order to `REFUNDED`, writes order event and audit, but **does not execute or mark a payment/transfer**; money is returned manually outside the system per `docs/OPERATIONS.md`. There is no link to a supplier credit/refund transaction and no customer wallet.
- `audit_logs`: append-only-in-use audit table (`actorType`, `actorId`, `action`, `targetType`, `targetId`, `metadata`, `ip`, `requestId`, `createdAt`) used for auth, admin actions, payment/refund recording; no DB-level immutability trigger.
- `reporting.service.ts`: dashboard order counts, confirmed payment revenue, profit using `orders.marginMga` on `DELIVERED`/`SUBMITTED`/`PAID` (includes not-yet-delivered orders), alerts for failed deliveries/review/unmatched payments. No wallet liability, refund aging, delivery-latency or supplier-refund reconciliation metrics.

### 2.4 Supplier integration: S2U only (current)

**OBSERVED in code (`src/integrations/s2u/client.ts`, `types.ts`, `errors.ts`):**

- Base URL `S2U_BASE_URL` default `https://shop2topup.com/api/endpoints/v1`, `Authorization: Bearer ${S2U_API_KEY}`, timeout `S2U_TIMEOUT_MS` default 10s.
- Endpoints used: catalog categories/subcategories, category requirements, `/player/validate`, `/orders/create`, `/orders/:id`, `/account`.
- Error mapping: `SupplierError` carries `code`, `httpStatus`, `retryable`, `action`, `retryAfterSeconds`, `details`, `ambiguous`; network errors and HTTP 500/`INTERNAL_ERROR` are ambiguous; `DUPLICATE_ORDER` triggers fetch/adopt; `ORDER_NOT_FOUND` becomes retryable only after the stale-submission timeout; terminal codes listed in `delivery.service.ts`.
- Account wallet is displayed in admin overview as a decimal string (`/account` `wallet`); this is **supplier wallet balance**, not customer funds or a ledger.
- `webhooks.routes.ts` route `/v1/webhooks/shop2topup`: signature check (`X-Shop2Topup-Signature: sha256=<hex>` HMAC-SHA256 raw body), unsigned probe 200, JSON parse, calls handler; handler maps status via `mapStatus` (only pending/completed/refunded/partial).

### 2.5 Existing admin and operations surface

**OBSERVED:**

- `/v1/admin/*` fully behind `requireAdmin` + rate limit: overview (including supplier account/wallet), customers, orders list/detail, order reconcile/retry/approve-late-payment/refund, payments list/confirm/reject, payment events list/manual match, supplier account, catalogue sync, supplier transactions list, catalogue/admin settings endpoints, reviews.
- `POST /orders/:id/retry` only allows `PAID`/`DELIVERY_FAILED`; admin refund endpoint only checks `order.paidAt`, then records refund and sets `REFUNDED` (it does not check delivery status or supplier refund verification before doing so).
- `docs/OPERATIONS.md` explicitly states refunds are recorded and money returned outside the system; warns during supplier outage not to bulk refund without confirming non-delivery; documents S2U playbook but no G2Bulk runbook.
- No customer-facing wallet route, no wallet UI, no wallet/ledger tables, no customer notification system for refund events (mail service exists for OTP/magic links/reviews; not a general notification pipeline).
- `docs/ARCHITECTURE.md` ADR-003/ADR-004/ADR-006: no Redis, no internal wallet/balance, no queue; database-backed cron. Adding a wallet supersedes ADR-004 and should be recorded as a new ADR if accepted.

### 2.6 Current gaps relevant to wallet/refund automation

| Gap | Current state (OBSERVED) | Required for proposed wallet |
|---|---|---|
| Customer wallet/balance | None; ADR-004 forbids | New `wallets` + immutable `wallet_transactions` |
| Automatic customer credit | None; `refunds` is manual PENDING record | Verified-refund obligation → atomic wallet credit exactly once |
| Supplier refund verification | No reconciliation of S2U refund/credit transaction; no G2Bulk source/ledger | `supplier_refunds`/transactions reconciliation against order status + supplier wallet transactions; manual review on mismatch |
| Partial refunds | Full `order.totalMga` pending row for S2U `partial`; order single-unit | Per-line/unit refund allocation and validation |
| Refund status lifecycle | One `refunds` row per order; admin endpoint sets order REFUNDED immediately; no execution/DONE transition | Separate refund obligation states, wallet credit link, audit; reject double refund |
| Notification | No refund notification pipeline | Email/in-app notification event after wallet credit; template/i18n required |
| Provider model | S2U-only env/client/webhook enum | Provider discrminator/config; G2Bulk later; safe no-fallback rule |
| Webhook durability | S2U body-hash dedupe only; 30-day prune; no event ID | Provider event ID/timestamp/replay handling; retain needed audit records |
| Immutability/DB integrity | `audit_logs`/`order_events` in use, no triggers; `wallet` absent | Append-only ledger constraints/triggers, idempotency uniques, balance checks, atomic transactions |
| Encryption/key separation | TLS + Neon at rest; no field-level encryption/key rotation design | Client-side envelope encryption for designated sensitive fields, separate key management |
| Rate limiting | In-memory per-isolate + WAF documented | Repeated OTP/refund actions need WAF/distributed enforcement and per-customer limits |
| Tests | Existing unit/integration tests; no wallet tests | Wallet concurrency, duplicate webhook, reconciliation, mismatch/delay, security test suites |

---

## 3. Proposed customer wallet

### 3.1 Product behavior

- **Access:** only from the authenticated customer profile (`GET /v1/me` area, protected by `requireCustomer`). Wallet endpoints are scoped by the session's `customerId`, never by a customer ID supplied in the request body/query.
- **Visibility:** the homepage, storefront landing, checkout marketing and public pages must **not** display a wallet balance or promote wallet/recharge features. Wallet is a profile-level convenience for refunds/store credit.
- **Balance display:** available balance in MGA (integer, formatted with existing `formatMga`), clearly labelled as **Staoky store credit** (not cash, not a bank account/deposit).
- **History:** transaction history (credits, debits, reversals) and refund history (status, order, amount, reason/timeline) with pagination; immutable entries; customer-friendly labels in French, with raw references/IDs available for support.
- **Usage:** internal credit usable for eligible Staoky purchases, proposed to cover top-up orders and optionally membership checkout (decision open; must be explicit in policy and UI). Debit happens atomically at order/payment confirmation boundary; never allows negative balance (unless a clearly documented refund clawback policy exists — not in initial scope).
- **No deposits / no cash withdrawal in initial scope:** no top-up wallet by Orange Money/card/USDT, no transfer to another customer, no payout to bank/mobile money, no cash-out. Credits enter only through verified refunds/manual approved adjustments (and optionally future promotions, only if approved and recorded as distinct ledger entries).
- **Expiry:** initial proposal: no expiry; legal review required before final policy. If expiry is ever added, it must be disclosed, tracked in ledger, and legally reviewed.
- **Notifications:** email notification (and future in-app) after a wallet credit is posted: order number, credited amount, new balance, refund reason and policy link. Do not include sensitive tokens or full personal data in logs.

### 3.2 Proposed API surface (for future implementation, not implemented now)

Customer (all behind `requireCustomer`; cookie Origin check applies):

- `GET /v1/me/wallet` — balance, currency, status, summary of pending refunds.
- `GET /v1/me/wallet/transactions?page=&pageSize=` — immutable ledger entries, newest first.
- `GET /v1/me/refunds` / `GET /v1/me/refunds/:id` — refund obligation status and timeline (no internal payloads/secrets exposed).
- No customer endpoint to create/deposit/withdraw/transfer wallet funds.

Admin (behind `requireAdmin` + audit):

- `GET /v1/admin/wallets`, `GET /v1/admin/wallets/:customerId`, `GET /v1/admin/refund-obligations` (filters: pending verification, mismatch, delayed, review required, credited).
- `POST /v1/admin/refunds/:id/approve` / `reject` / `manual-credit` with reason, double-confirmation/step-up OTP for manual credit, and full audit.
- `GET /v1/admin/supplier-refunds` / reconciliation view showing supplier status, supplier transaction/credit evidence, FX snapshot, mismatch flags.

### 3.3 Access and abuse controls

- Require valid customer session; consider step-up/re-authentication (fresh email OTP, 6 digits) for viewing wallet export or any sensitive refund dispute action (requirement: OTP authentication — reuse existing challenge infrastructure with a dedicated purpose or re-verify; must not reuse consumed challenges).
- Never expose internal wallet IDs, provider payloads or another customer's data; enforce server-side ownership checks on every query.
- Rate-limit wallet history/export endpoints per session/IP; WAF rules in production.
- Prevent enumeration: errors do not reveal whether another customer/order exists.
- No client-side balance trust: UI displays server balance; all debits checked server-side at transaction time.

---

## 4. Refund lifecycle and accounting model

### 4.1 Four separate concepts (never conflate)

| Object | Meaning | Where stored | Owner | Notes |
|---|---|---|---|---|
| **Supplier wallet balance** | USD/Gold balance held at S2U or G2Bulk used to pay supplier orders | Supplier system; read via account API (S2U `/account` wallet; G2Bulk `/v1/getMe`/transactions) | Supplier account | Not customer money, not Staoky revenue, not a customer liability. Cache/snapshot only for reconciliation; never credit customer wallet from this alone. |
| **Supplier refund transaction** | Verified credit/refund movement by supplier for a specific failed/partial order (G2Bulk wallet transaction `add_balance` with amount/time/description; S2U order/webhook `refunded`/`partial` and Gold wallet) | New `supplier_refunds` linked to `supplier_transactions`/order, with evidence; plus supplier API references | Staoky business asset / supplier ledger | Must be independently verified. G2Bulk `FAILED` status alone does not prove wallet credit. S2U `refunded` webhook/status plus supplier record/wallet verification required; timing can be delayed and may depend on 2FA. |
| **Customer wallet balance** | MGA store credit owed/available to a customer inside Staoky | New `wallets` (balance cache) + `wallet_transactions` (immutable ledger) | Customer (restricted-purpose credit) | Stored in integer MGA. Only increases after a refund obligation is approved/verified. |
| **Staoky financial liability to customers** | Total outstanding customer wallet balances plus approved-but-not-yet-credited refund obligations (if any), and any other known customer refund liabilities | Derived from ledger: sum of active wallet balances; accounting report | Staoky | Must be reconcilable: sum(ledger credits − debits) per wallet == balance; aggregate report; disclosed in finance/ops. Distinct from supplier wallet balance; FX differences between supplier credit (USD/Gold) and customer credit (MGA) are Staoky's risk/revenue, not automatically a customer adjustment. |

### 4.2 End-to-end refund flow

1. **Customer order fails** (e.g., delivery terminal failure or order moved to `REVIEW_REQUIRED` with confirmed non-delivery).
2. **Supplier failure is confirmed** using authoritative supplier status/response and internal evidence, not only a webhook or a single status string. Record `order_events` and supplier transaction state. Delivered orders are not refunded through this flow (any goodwill case is manual, separately audited and policy-approved).
3. **Supplier refund is independently verified**:
   - poll/read supplier order status (`GET /v1/games/orders/{id}`/list for G2Bulk; `GET /orders/:id` for S2U);
   - inspect supplier refund/credit evidence (G2Bulk wallet `/v1/transactions` `add_balance` and balance before/after; S2U `order.refunded`/terminal `refunded`/`partial` and account/Gold ledger as documented);
   - match amount, currency, order reference, timestamp; handle delay by leaving a pending verification record and rechecking;
   - if evidence is missing, mismatched, partial, duplicated, or ambiguous → create/keep **manual review** case; do not auto-credit.
4. **Staoky records the supplier refund** in `supplier_refunds` (provider, supplier order ID(s), supplier transaction ID, gross/refund amount, currency, FX snapshot, verified timestamp, raw evidence hash/payload, status). Link to order and supplier transaction.
5. **Customer wallet is credited exactly once**:
   - compute customer refund obligation in MGA (initial proposal: amount actually paid by customer for the unfulfilled portion, capped at paid amount; partial uses delivered/refunded unit breakdown);
   - create/transition `refunds` obligation to `APPROVED`/`CREDITED` with unique idempotency key derived from refund obligation (e.g., `refund:{refundId}:wallet`);
   - atomic DB transaction: re-check obligation state and idempotency key, insert `wallet_transactions` credit row, update `wallets.balance_mga` with guard, mark obligation credited, insert `order_events` and audit, enqueue/send notification (outbox pattern or durable event rather than fire-and-forget);
   - replay/duplicate webhook/poll **cannot** credit twice due to unique constraint + state CAS.
6. **Customer receives notification** after commit (email/in-app), with amount, order number, reason, new balance, policy/support link. Notification failure does not roll back the credit; retry notification via queued/outbox durable record.
7. **Uncertain/mismatched refunds enter manual review**: status `REVIEW_REQUIRED` with reason codes; admin sees supplier evidence, order evidence, proposed amount; manual resolution requires reason, step-up OTP (requirement for sensitive admin action), and audit. Possible outcomes: verify and credit, request supplier support with ticket/evidence, reject with customer communication, adjust using approved policy.

### 4.3 Refund state machine (proposed)

```
(order failed / non-delivery confirmed)
        │
        ▼
SUPPLIER_REFUND_EXPECTED ──(status not failed/refund yet)──► keep polling / escalate support
        │ verified evidence matched
        ▼
SUPPLIER_REFUND_VERIFIED ──(amount/currency/ref mismatch)──► REVIEW_REQUIRED
        │
        ▼
CUSTOMER_CREDIT_PENDING ──(policy check; partial allocation)──► REVIEW_REQUIRED if exception
        │ atomic idempotent credit
        ▼
CUSTOMER_CREDITED (terminal) ──► notification (retryable)
```

Possible parallel terminal/admin paths: `REJECTED` (not eligible, reason + audit + customer notification), `MANUAL_REVIEW` (unresolved after timeout), `PARTIAL_CREDITED` only if explicitly designed per unit; do not silently treat partial as full.

Rules:

- **No credit before supplier confirmation and verification.** `WAITING` / `PENDING` are not success. Delayed supplier refund keeps customer-visible refund status "in progress" with clear expected window based on policy (not fabricated provider SLA); after threshold escalate to manual review/support.
- **Never auto fallback to another provider for an ambiguous order**; if fallback policy ever exists for confirmed pre-accept rejection, it must not occur before confirming first provider has no accepted order, and any duplicate risk goes to review.
- **Delivered order cannot be auto-refunded** by this flow; admin goodwill refund must be manual, bounded, reason-coded, audited, and recorded as customer liability/expense, not as verified supplier refund.
- **Partial delivery/refund:** map to sub-transactions/units; if current system has one order quantity 1, a `partial` S2U result is ambiguous for customer entitlement until sub-transaction detail is parsed; keep `REVIEW_REQUIRED` and manual review until per-unit data model exists. Do not insert full-order pending refund automatically as current delivery code does; proposed model must fix that before activation.
- **Double credit / double spend:** unique refund idempotency key, unique supplier refund evidence key, wallet transaction idempotency key, balance check with row-level locking/CAS, and ledger invariant checks. Debit also uses idempotency key for checkout idempotency.
- **Refund-to-original-payment-method** is outside initial scope; provider wallet credits are not cash. Any statutory/legal requirement to refund cash must be handled by manual process after legal review, with separate accounting.

### 4.4 Notification and customer communication

- New notification abstraction/outbox (not implemented now) with event types: `WALLET_CREDITED`, `REFUND_UNDER_REVIEW`, `REFUND_REJECTED`, `WALLET_DEBIT` (receipt), `REFUND_DELAYED`.
- French-first copy maintained in API/front i18n; avoid promising provider refund timelines; explain that wallet credit is store credit and where to use it.
- Include support contact path and order reference; never include provider credentials or internal payloads.
- Retry email independently of transaction; keep durable notification status; customer can view history in profile regardless of email delivery.

---

## 5. Supplier integration requirements: G2Bulk and S2U

This section records public API facts relevant to refund automation. It does not authorize integration or live calls. No live authenticated call was made in this task; `G2BULK_API_KEY`/`S2U_API_KEY` were not read or used.

### 5.1 G2Bulk (DOCUMENTED public docs/OpenAPI; live behaviour UNKNOWN)

**Authentication and base:** API base `https://api.g2bulk.com`; protected endpoints require `X-API-Key` header. API keys are created in the dashboard API Access section and can be restricted to server IPs. Public catalogue endpoints work without a key; authenticated endpoints returned 401 in read-only probes when no key was present. Wallet is in USD, funded by USDT (sender pays network fee; credited after network confirmation). `GET /v1/getMe` returns current user/profile and live wallet balance.

**Endpoints relevant to orders/refunds/reconciliation:**

| Purpose | Endpoint (DOCUMENTED) | Notes |
|---|---|---|
| Place game top-up | `POST /v1/games/{code}/order` | Validates player/balance before order creation; body requires `catalogue_name`, `player_id`, optional `callback_url`, `remark`, `server_id`, `charname`; returns `PENDING` + `GameOrderSummary`; optional `X-Idempotency-Key` 36-char UUID; same key within **30 minutes** returns original response; outside 30 min not guaranteed. |
| Order status (single) | `POST /v1/games/order/status` with `game` + `order_id`/`order_uid`; also `GET /v1/games/orders/{id}` accepts numeric id or `order_uid` (`ORD…`/`TOP…`) | Returns full `GameOrder` including `status` (`PENDING/PROCESSING/COMPLETED/FAILED`), `state`, `is_refunded`, `message`, `created_at`, `updated_at`, `completed_at`, `price`, `order_id`, `order_uid`. |
| Orders list | `GET /v1/games/orders` filters/search/status/from/to/tz/source/game/summary | Status filter also documents `cancelled (never charged)`; list response includes `orders`, `pagination`, `summary`, `success`; summary fields include `orders`, `completed`, `failed`, `in_progress`, `cancelled`, `refunded` (USD for failed orders), `spent`. |
| Orders CSV export | `GET /v1/games/orders/export.csv` | `from`/`to` required, max 92 days, up to 100,000 rows; columns include order_id, timestamps, game/item, player/server, price_usd, status, source, message, order_uid. |
| Wallet transactions | `GET /v1/transactions` | Every balance change incl. deposit/refund/top-up with `balance_before`, `balance_after`; types `add_balance` (`deposit or refund`) and `charge_balance` (`purchase or top-up`); fields include `amount`, `balance_after`, `balance_before`, `created_at`, `description`, `id`, `status`, `transaction_type`, `uid`, `user_id`, `user_uid`. No explicit per-order refund foreign key documented. |
| Webhook management | `GET/POST /v1/webhooks/secret`, `GET /v1/webhooks/deliveries`, `POST /v1/webhooks/deliveries/{id}/resend`, `POST /v1/webhooks/test` | Secret `whsec_...` shown once; rotation invalidates old secret immediately per docs; deliveries retained 30 days (90 days failed); resend same body/`event_id`. |

**Webhooks (DOCUMENTED):**

- Top-up events: `topup.completed` and `topup.failed` delivered to order `callback_url`; usually within seconds; waits 10s for 2xx; retries approximately 1m, 5m, 30m, 2h, 6h, 12h, then daily for about 3 days; retries use same `event_id`/`webhook-id`.
- Payload includes `event`, `event_id`, `order_id`, `order_uid`, `game_code`, `game_name`, `denom_id`, `player_id`, `player_name`, `server_id`, `price`, `remark`, `status`, `message`, `timestamp`.
- Headers: `webhook-id`, `webhook-timestamp`, optional `webhook-signature: v1,<base64 HMAC-SHA256 over "{id}.{timestamp}.{raw body}">`, `X-G2Bulk-Event`, `User-Agent`; Standard Webhooks format; base64-decode `whsec_` secret after prefix; reject timestamp older than 5 minutes per docs.
- **No dedicated refund/reversal webhook event is documented for top-ups.** Refund detection must come from order status/`is_refunded` and wallet transactions/balance reconciliation, plus manual review if unmatched.

**Limitations / UNKNOWN:**

- **No documented top-up cancellation endpoint.** List filter mentions cancelled/never charged (general order model also has `CANCELLED`/`REFUNDED` for gift-card/general orders), but game top-up object status enum is `PENDING/PROCESSING/COMPLETED/FAILED`; cancellation is not a documented top-up lifecycle action.
- **Supplier refund timing is not guaranteed.** Docs state failed/unfulfillable orders return full amount to G2Bulk wallet automatically; actual elapsed time between `FAILED` and wallet credit (and whether `is_refunded=true` always correlates) is UNKNOWN until controlled tests/vendor confirmation.
- **Never assume G2Bulk `FAILED` means wallet already credited.** Verify through status `is_refunded`, order fields, and `/v1/transactions` (`add_balance`, balance_before/after). If credit cannot be matched → manual review/support.
- **No automatic provider fallback for ambiguous orders.** Timeout/5xx/unknown after submission must be reconciled (status/list/transactions) before any retry; same `X-Idempotency-Key` only protects within 30 minutes. Reusing a new key after 30 minutes could duplicate a top-up.
- `FAILED`/refunded order can have `is_refunded` and `message`; partial top-up delivery is not documented for game top-ups (general `Delivery` schema has `refunded` boolean/`delivery_items`/`estimated_time`). Treat any partial/amount mismatch as manual review.
- ETA fields (`median_seconds`, `up_to_seconds`, `average_seconds`, `sample_size`, `scope`, `window`) are estimates shown while pending/processing, **not** actual delivery time.
- `topup.failed` may not be delivered (retry up to ~3 days); polling/order status and delivery logs are required. Signed webhook may be documented as optional header — production handler must enforce signature when present and define policy (prefer reject unsigned mutating events; allow safe ping/test handling separately).
- Rate limits: 1,000 requests/10s per IP and per key; player validation 120/min per IP; `429` with `Retry-After` / `X-RateLimit-*`.
- Vendor support: email `support@g2bulk.com`, Telegram `t.me/g2b_com`, dashboard ticket; response times/SLA UNKNOWN.
- Supported top-up refunds/credits stay in G2Bulk USD wallet (not original payment method); crypto/USDT funding final; terms updated 2026-12-11 (prices/fees may change without notice, discretionary cancellation, case-by-case refunds, no SLA).

### 5.2 S2U / Shop2Topup (DOCUMENTED public docs; live timing UNKNOWN)

**Authentication and base:** current code uses `S2U_BASE_URL` and Bearer API key; account endpoint `GET /account` returns email and USD wallet balance; keys can be IP-allowlisted and rotated. Rate limits documented: order status 3 req/60s per account+order; batch 50 IDs 2 req/60s; list 2 req/60s; account 60 req/60s.

**Endpoints / contract relevant to orders/refunds:**

- `POST /orders/create`: client-generated UUID `order_id` is idempotency key; wallet charged immediately; response `pending`. Replay same UUID returns `409 DUPLICATE_ORDER` (`CHECK_ORDER`) or earlier check error; never generate a new UUID for an existing order.
- `GET /orders/:id`: authoritative order status; statuses `pending`, `completed`, `refunded`, `partial`; `sub_transactions[].status` (`pending/completed/refunded`), `sub_transaction_summary`; `retry_count/max_retries` deprecated always 0; `pending` non-terminal, other three terminal.
- Order `refunded`/`partial` evidence: `partial` means some units delivered and rest refunded; current Staoky code maps `partial` to `REVIEW_REQUIRED` and inserts full-order pending refund (needs fix for unit-level accounting).
- Webhooks: `order.completed`, `order.refunded` (unit refunded to wallet), `webhook.test`; `X-Shop2Topup-Signature: sha256=<hex HMAC-SHA256 raw body>`; 10s timeout for 2xx; retries after 30s then 1min (two more attempts), each carrying current state; status endpoint is authoritative; handler keyed on `order_id` and replay-safe; secret rotation/test in panel; HTTPS required/private refused.
- Refund policy (DOCUMENTED, updated 2026-05-17): eligible failures are automatically credited as Gold store credit (`1 Gold = 1 USD`) to Gold wallet; paid order never delivered after retries exhausted auto-converted; duplicates/voucher issues per policy; no refund for delivered top-up, wrong player ID, revealed voucher, change of mind; with 2FA Gold credited automatically usually moments after failure confirmation; without 2FA refund may be held until 2FA enabled and Gold wallet unlocked. Gold is platform credit only, not returned to crypto/cash, not withdrawable. Support claims response within 24h and eligible refunds within 3-5 business days (vendor claims, UNOBSERVED). Terms: balance reloads non-refundable/no withdrawal; delivered digital products generally no refunds; crypto payments final.
- Integration code observations: current `delivery.service.ts` and `shop2topup-webhook.service.ts` handle S2U. Webhook dedupe is SHA-256(raw body) on `(source, bodyHash)`, no explicit event ID; unsigned URL validation probe returns 200 and writes nothing; applied webhooks pruned after 30 days.

### 5.3 Provider-agnostic refund verification requirements

Before crediting a customer wallet for any provider:

1. **Order linkage:** internal order ID, provider, provider order ID (`order_id` and `order_uid`/supplier order ID), unique idempotency key, submitted/accepted timestamps, raw response references.
2. **Status confirmation:** provider terminal failure/non-delivery confirmed from authoritative endpoint (not webhook alone); no pending/processing treated as failure; delivered never auto-refunded.
3. **Supplier refund/credit evidence:** verify provider-side refund record/amount/timestamp (G2Bulk `/v1/transactions` and status/list; S2U `refunded`/`partial` + supplier account/Gold evidence as available). Store immutable evidence payload/hash and provider transaction ID when available. If provider exposes only order status without a transaction link, record that limitation and require reconciliation totals/balance delta; do not fabricate a transaction ID.
4. **Amount/currency/FX:** compare provider refund amount/currency to order cost/refund entitlement; store FX snapshot/rate; never automatically convert USD supplier credit to more MGA than customer paid; policy defines rounding/partial allocation.
5. **Partial/duplicate/mismatch:** if provider refund is partial, duplicated, for wrong order, amount mismatch, or unrecognised credit → manual review, no auto-credit, no second automatic credit. Wallet ledger holds at most the approved customer obligation; surplus supplier credit is a business/accounting item, not extra customer balance.
6. **Reconciliation jobs:** periodic bounded cron polls non-terminal and failed-unverified orders, fetches provider status/transactions/list, updates `supplier_refunds`/obligation states. Use provider retry/rate limits; use same provider idempotency keys; never auto-fallback/retry ambiguous orders.
7. **No automatic provider fallback** as above; if future policy permits fallback only on confirmed pre-accept rejection, it must be deterministic, audited, and prevented when first provider may have accepted an order.
8. **Independent verification on manual admin action:** admin cannot mark a customer wallet credited without linked verified supplier evidence (except an explicit `MANUAL_GOODWILL` flow with reason/step-up OTP/audit and separate reporting).

### 5.4 Integration configuration/model constraints (future, not implemented)

- Add provider discriminator (`SHOP2TOPUP`/`G2BULK` enum or table) on orders/supplier transactions/supplier refunds/webhook events/product mappings; current `supplier` is text default `SHOP2TOPUP` on `supplier_transactions` but `orders`/`webhook_events` have no provider field/source enum only `SHOP2TOPUP`.
- Product mapping needs provider-specific identifiers (`game_code`, `catalogue_name`/`denom_id` for G2Bulk; `sub_category_id` for S2U) rather than single `supplier_product_id`.
- Separate secrets/config per provider (`S2U_*` existing; future `G2BULK_API_KEY`, webhook secret) managed via Worker secrets; never committed/printed.
- Webhook endpoint/provider verification: keep S2U signature verification; add G2Bulk Standard Webhooks HMAC timestamp/event-id/dedupe/delivery-log resend support in future implementation. Until then, no G2Bulk production route.
- Unknowns requiring controlled pilot before any production activation: G2Bulk real refund timing and transaction linkage, status correlation with `is_refunded`, webhook signature presence/retry behavior, rate-limit behavior under reconciliation, partial handling, support response time; S2U Gold credit timing/2FA behavior and partial sub-transaction accounting.

---

## 6. Database and financial integrity

This is a proposed data model only. **No migrations, schema edits or tables were created in this task.** Existing schema already uses Drizzle pg-core with UUIDs, timestamp with timezone, check constraints and unique indexes; proposals follow that style.

### 6.1 Proposed tables and changes

#### `wallets`

One wallet per customer, MGA store credit.

| Column | Type / constraint | Notes |
|---|---|---|
| `id` | uuid PK default random | Wallet identifier |
| `customer_id` | uuid NOT NULL UNIQUE REFERENCES `customers(id)` | One wallet per customer; NULL not allowed |
| `currency` | text NOT NULL DEFAULT 'MGA' CHECK (currency = 'MGA') | Initial scope MGA only |
| `balance_mga` | integer NOT NULL DEFAULT 0 CHECK (balance_mga >= 0) | Cached balance; must equal ledger sum; updated only inside credit/debit transaction |
| `status` | enum/text `ACTIVE`, `SUSPENDED` (default `ACTIVE`) | Suspension blocks spending/credit policy per legal/admin decision |
| `version` | integer NOT NULL DEFAULT 0 | Optimistic concurrency guard (optional if row lock used) |
| `created_at`, `updated_at` | timestamptz NOT NULL | Audit timestamps |

Indexes/constraints: unique `customer_id`; check non-negative `balance_mga`; index `(status)` if needed.

#### `wallet_transactions` (immutable append-only ledger)

| Column | Type / constraint | Notes |
|---|---|---|
| `id` | uuid PK | Ledger entry ID |
| `wallet_id` | uuid NOT NULL REFERENCES `wallets(id)` | Owner wallet |
| `customer_id` | uuid NOT NULL REFERENCES `customers(id)` | Denormalized for scoped queries; must match wallet customer |
| `direction` | enum `CREDIT`, `DEBIT` NOT NULL | Credit increases balance, debit decreases |
| `amount_mga` | integer NOT NULL CHECK (amount_mga > 0) | Always positive; direction determines sign |
| `balance_after_mga` | integer NOT NULL CHECK (balance_after_mga >= 0) | Snapshot; plus runtime check equals previous +/− amount |
| `type` | enum `REFUND_CREDIT`, `MANUAL_CREDIT`, `PROMOTIONAL_CREDIT` (if approved), `ORDER_DEBIT`, `ADJUSTMENT_REVERSAL`, `GOODWILL_CREDIT` | Distinct reason codes for accounting/reporting |
| `status` | enum `POSTED`, `REVERSED`? | Prefer immutable entries: every entry stays `POSTED`; reversal is a new compensating entry with `reverses_transaction_id`. Avoid update path. |
| `idempotency_key` | text NOT NULL | Unique per operation; e.g. `refund:{refundId}:wallet` or `order:{orderId}:debit`; unique index |
| `refund_id` | uuid NULL REFERENCES `refunds(id)` | Required for refund credits; unique per refund credit (partial unique index where type=REFUND_CREDIT and refund_id is not null) |
| `order_id` | uuid NULL REFERENCES `orders(id)` | Order debit or refund-related order |
| `reverses_transaction_id` | uuid NULL REFERENCES `wallet_transactions(id)` | Compensating entry link; unique if only one reversal allowed |
| `reason` | text NOT NULL | Customer/admin-visible reason; no secrets/provider payloads |
| `metadata` | jsonb NULL | Non-sensitive references only (provider refund ID/hash, admin ID, notification ID); no raw PII beyond needed |
| `created_by` | uuid NULL REFERENCES `admin_users(id)` | For manual entries; null for system/webhook |
| `created_at` | timestamptz NOT NULL DEFAULT now() | Immutable timestamp |

Indexes/constraints:
- unique `(idempotency_key)` (global or per wallet; global simplifies idempotency, key includes scope).
- unique partial `(refund_id)` where `refund_id IS NOT NULL AND direction = 'CREDIT' AND type = 'REFUND_CREDIT'` — one automatic refund credit per refund obligation; partial refund adjustments should be separate approved refund obligations, not same ID.
- unique partial `(order_id)` where `order_id IS NOT NULL AND direction = 'DEBIT' AND type = 'ORDER_DEBIT'` — one successful debit per order checkout (if one order maps to one payment; extend with payment/checkout intent if split payments allowed).
- `index (wallet_id, created_at DESC)`, `index (customer_id, created_at DESC)`, `index (order_id)`, `index (refund_id)`.
- Check `amount_mga > 0`, `balance_after_mga >= 0`.
- **Immutability enforcement:** revoke UPDATE/DELETE on ledger from app DB role, provide DB trigger rejecting UPDATE/DELETE (insert-only); no application path updates/deletes rows. Corrections via reversal entry. Keep migration role separate from runtime role if feasible.
- Balance invariant check (scheduled reconciliation + test): `wallets.balance_mga = COALESCE(sum(CASE direction WHEN 'CREDIT' THEN amount_mga ELSE -amount_mga END),0)`, and every row's `balance_after_mga` matches ordered running total; discrepancy → block wallet debits + alert.

#### `refunds` (customer refund obligation; evolve existing table)

Current `refunds` is one-row-per-order manual PENDING record. Proposed evolution (requires migration later; not now) to a per-obligation table:

| Column | Type / constraint | Notes |
|---|---|---|
| `id` | uuid PK | Obligation ID/idempotency root |
| `order_id` | uuid NOT NULL REFERENCES `orders(id)` | Order being refunded |
| `customer_id` | uuid NOT NULL REFERENCES `customers(id)` | Denormalized for scoping/reporting |
| `kind` | enum `SUPPLIER_FAILURE`, `SUPPLIER_PARTIAL`, `GOODWILL_MANUAL`, `PAYMENT_ADJUSTMENT` | Distinct business reason; auto wallet credit only for verified supplier failure/partial policy |
| `amount_mga` | integer NOT NULL CHECK (amount_mga > 0) | Customer refund amount; ≤ paid eligible amount (application check + stored paid amount) |
| `status` | enum `PENDING_VERIFICATION`, `SUPPLIER_VERIFIED`, `CREDIT_PENDING`, `CREDITED`, `REVIEW_REQUIRED`, `REJECTED` | Explicit lifecycle; replaces/extends current `PENDING/DONE/REJECTED` |
| `reason_code` | text NOT NULL | e.g. `SUPPLIER_FAILED`, `SUPPLIER_REFUND_TIMEOUT`, `AMOUNT_MISMATCH`, `PARTIAL_DELIVERY`, `DUPLICATE_REFUND` |
| `reason` | text | Human note/admin reason |
| `supplier_refund_id` | uuid NULL REFERENCES `supplier_refunds(id)` | Required before automatic verification/credit |
| `wallet_transaction_id` | uuid NULL UNIQUE REFERENCES `wallet_transactions(id)` | Set once credited; DB relation enforces one credit |
| `idempotency_key` | text NOT NULL UNIQUE | e.g. `refund:{orderId}:{kind}:{unitSeq}`; stable across retries |
| `processed_at` | timestamptz NULL | Credited/rejected/finalized timestamp |
| `created_by` | uuid NULL REFERENCES `admin_users(id)` | Manual creator/approver |
| `created_at`, `updated_at` | timestamptz NOT NULL | Audit |

Constraints/indexes: unique idempotency key; unique `wallet_transaction_id`; unique `(order_id, kind, unit_key)` where unit_key handles partial deliveries (add nullable `unit_key`/`sub_transaction_id`); index `(status, created_at)`, `(order_id)`, `(customer_id, created_at)`; check amount positive; application/ledger query ensures cumulative refunds for order/units ≤ paid amount. For current single-unit orders, one supplier-failure refund obligation per order.

**Migration note (future):** existing `refunds` rows are manual PENDING records with one-per-order unique; migration must preserve them as manual obligations without auto-crediting or double-crediting; do not silently convert them to DONE.

#### `supplier_refunds` (new; supplier-side refund/credit evidence)

| Column | Type / constraint | Notes |
|---|---|---|
| `id` | uuid PK | Supplier refund/credit record |
| `supplier` | enum/text NOT NULL (`SHOP2TOPUP`, `G2BULK`) | Provider |
| `order_id` | uuid NOT NULL REFERENCES `orders(id)` | Internal order |
| `supplier_transaction_id` | uuid NULL REFERENCES `supplier_transactions(id)` | Provider transaction row |
| `supplier_order_id` | text | Provider `order_uid`/`order_id` or S2U order ID |
| `provider_transaction_id` | text NULL | If provider exposes a refund transaction ID; NULL when only status/balance delta evidence available; never invented |
| `event_key` | text NOT NULL | Dedupe key for verified evidence (provider + event/transaction ID or deterministic hash of provider order+refund timestamp+amount when no ID; document limitation) |
| `amount` | numeric/string/decimal | Provider refund amount in provider currency (G2Bulk USD/Gold USD; S2U Gold USD) |
| `currency` | text NOT NULL | `USD`/Gold-as-USD |
| `fx_rate_mga_per_usd` | numeric(14,2) NULL | Snapshot if conversion used; not applied blindly |
| `status` | enum `EXPECTED`, `VERIFIED`, `MISMATCH`, `DUPLICATE`, `REJECTED` | Manual review for mismatch/duplicate |
| `verification_source` | text NOT NULL | e.g. `WEBHOOK+POLL+TRANSACTIONS` / `ORDER_STATUS+ACCOUNT` |
| `evidence_hash` | text NOT NULL | SHA-256 of normalized raw evidence payload |
| `raw_payload` | jsonb | Redacted/sensitive-safe provider evidence; retention policy; no secrets |
| `verified_at` | timestamptz NULL | When evidence verified |
| `created_at`, `updated_at` | timestamptz NOT NULL | Audit |

Constraints/indexes: unique `(supplier, event_key)`; unique `(supplier, provider_transaction_id)` where not null; index `(order_id, status)`, `(supplier, created_at)`, `(status, created_at)`; check amount > 0; link to order/supplier transaction.

**Why separate from `refunds`:** `supplier_refunds` records supplier asset/credit; `refunds` records Staoky's obligation to the customer. An order may have supplier refund verification but no customer credit (mismatch/review) or a manual customer goodwill credit without supplier refund; conflating them creates accounting errors.

#### `supplier_transactions` extensions (future migration, not now)

Keep existing fields/statuses; add:

- `provider` discriminator if not using existing `supplier` text (constrain enum; default existing rows `SHOP2TOPUP`).
- provider order identifiers (`provider_order_uid`, `provider_order_id`), idempotency key, request-sent/received timestamps, provider `completed_at`/accepted timestamp, `is_refunded` snapshot, provider status.
- append-only attempt record (new `supplier_attempts` table or JSON events) rather than only incrementing/overwriting `attempts`; record request hash, response HTTP/status, error code, ambiguity, duration, provider order IDs.
- Link/constraint: one order can conceptually have one provider transaction per provider/attempt policy; preserve current `order_id` unique if single provider per order, or scope unique `(order_id, provider)` if dual-provider fallback is later allowed (requires explicit routing model).
- Do not delete existing raw request/response payloads on status changes; redact only per retention policy.

#### `order_events` extensions

Add event types (when implemented) for wallet/refund audit trail: `SUPPLIER_REFUND_EXPECTED`, `SUPPLIER_REFUND_VERIFIED`, `SUPPLIER_REFUND_MISMATCH`, `REFUND_OBLIGATION_CREATED`, `WALLET_CREDITED`, `WALLET_DEBIT`, `REFUND_REJECTED`, `NOTIFICATION_QUEUED`, `NOTIFICATION_SENT`. Keep existing `REFUND_RECORDED`; metadata contains IDs/amounts, not secrets.

#### `audit_logs` extensions/controls

Existing table is sufficient structurally; require:
- append-only runtime permissions/trigger (reject UPDATE/DELETE), like ledger.
- actions for manual credit, reversal, refund approval/rejection, supplier verification mismatch resolution, wallet suspension, policy change, secret/config changes.
- redact sensitive metadata; never log API keys, OTP codes, full raw provider payloads with secrets, session tokens.
- include `actorType`, `actorId`, `requestId`, IP where available; system/webhook actors explicit.

#### `notification_outbox` (proposed for reliable customer notification)

`id`, `customer_id`, `event_type`, `refund_id/order_id/wallet_transaction_id`, `channel` (`EMAIL`), `template_key`, `status` (`PENDING/SENT/FAILED`), `attempts`, `last_error`, `created_at/sent_at`, unique `(event_type, aggregate_id, channel)` idempotency. Worker cron retries bounded; email provider call not inside DB credit transaction.

#### `refund_policy_versions` / `terms_acceptances` (proposed, legal)

Store versioned policy text/hash and customer acceptance timestamp when needed by legal review; wallet/refund terms shown before use; top-up checkout already has terms/legal page; align with existing legal content and counsel.

### 6.2 Atomic transactions and concurrency rules

Postgres via Neon HTTP driver supports transactions/batch as used in current code (`ctx.db.batch([...])`); database-level row locking/conditional updates are required for financial mutations. Implement (future) a single repository/service function with a DB transaction (SQL `BEGIN/COMMIT` via driver or transaction API) that:

**Credit wallet (refund):**
1. Load/lock refund obligation (`SELECT ... FOR UPDATE` or CAS update) and verify status `SUPPLIER_VERIFIED`/`CREDIT_PENDING`, amount matches approved policy, `supplier_refund.status='VERIFIED'`.
2. Insert `wallet_transactions` credit with stable idempotency key; unique constraint catches concurrent duplicate → rollback or return existing result idempotently.
3. Update `wallets` balance: `UPDATE wallets SET balance_mga = balance_mga + $amount, version = version + 1, updated_at = now() WHERE id = $wallet AND balance_mga + $amount <= $max_int` plus check; compute/verify `balance_after_mga` from row locked; reject if wallet suspended/not active per policy.
4. Update refund status to `CREDITED`, set `wallet_transaction_id`, `processed_at`; insert order event and audit; insert notification outbox row.
5. Commit. Only after commit send/queue notification.

**Debit wallet (purchase):**
1. Validate order eligibility/price/server-side; lock wallet row; ensure `balance_mga >= amount` (conditional update `WHERE balance_mga >= amount`), compute new balance, insert DEBIT entry with unique checkout idempotency key, update balance/version, create/link payment/order state atomically as per checkout design; never allow negative balance.
2. Concurrent debits serialized by row lock/CAS; retries with same idempotency key return existing debit/outcome, never double-spend.
3. If order creation fails after debit (should avoid by ordering/preconditions and compensation), insert compensating reversal entry + audit; never edit/delete debit row.

**Isolation:** use READ COMMITTED plus row locks/conditional updates or SERIALIZABLE with retry on serialization failure; all balance changes go through one service function; no direct SQL updates from routes/admin. Database CHECK constraints are last line of defense; tests must stress concurrency.

**Partial refunds:** require `refund_unit`/`sub_transaction_id` or proportional allocation stored; obligation amount derived per delivered/refunded unit and capped by paid amount; partial credits reference same order but distinct refund obligations/idempotency keys; cumulative constraint checked in transaction. Current code's `partial` full-amount pending row must not be used as-is.

### 6.3 Idempotency and reconciliation summary

- Refund/credit idempotency keys: `refund:{refundId}:wallet` unique; webhook/event dedupe keyed by provider event ID where available + body hash; supplier refund evidence unique `(supplier,event_key)`.
- Debit idempotency key: checkout/order/payment identity unique; client duplicate requests return same result.
- Reconciliation: scheduled jobs compare wallets vs ledger sums, refunds vs supplier evidence, supplier wallet balance movements vs recorded supplier orders/refunds, and pending obligations vs policy thresholds; mismatches alert and set review; never auto-correct money silently.
- Audit trail: every status transition and financial posting produces linked `order_events`/`audit_logs`; immutable ledger is source of truth; balances derivable; reports show customer liabilities.

---

## 7. Security requirements

### 7.1 Authentication: email OTP and sessions

**Existing foundation (OBSERVED):**

- Email OTP is **six digits**, generated uniformly via `crypto.getRandomValues` rejection sampling.
- **Hashing:** `HMAC-SHA256(AUTH_PEPPER, "{challengeId}:{code}")`; only hash stored in `auth_challenges.codeHash`; `AUTH_PEPPER` is a Worker secret (≥32 chars). Magic links store SHA-256 token hash.
- **Expiration:** OTP default 10 minutes (`OTP_TTL_SECONDS`, min 60); magic link default 15 minutes; challenge lookup requires `expiresAt > now`.
- **Single-use:** consuming challenge is a CAS `UPDATE auth_challenges SET consumed_at = now WHERE id = ? AND consumed_at IS NULL`; only first succeeds; re-request closes previous unconsumed challenge of same kind; failure attempts increment up to `maxAttempts` (default 5) then challenge closes.
- **Rate limits:** per-email challenge cap in DB (5/15 min default) plus per-IP in-memory auth request 10/10 min, verify 20/10 min, admin request 5/15 min; OTP attempt cap 5. Production WAF rate limiting is documented as the distributed control.
- **Session cookies:** opaque 32-byte token in `HttpOnly`, `Secure` (forced in production), `SameSite=Lax` cookie; server stores SHA-256 only; session revocation/expiry checked every request; customer and admin cookies separate; admin restricted to configured `ADMIN_EMAIL`.

**Requirements for wallet/refund features (future):**

- Reuse the existing OTP/passwordless infrastructure; **do not create a weaker parallel auth path**.
- Require a valid customer session for any wallet/refund read/write; sensitive actions (manual adjustment/refund review approval, wallet suspension, data export, change of refund destination) require **step-up re-authentication via a fresh 6-digit OTP** or equivalent strong re-auth, with dedicated purpose/audience, short expiry, single-use, attempt cap, and audit. Never accept a previously consumed challenge or an OTP from another purpose.
- Enforce rate limits on wallet/refund lookups/exports and OTP requests; add distributed enforcement (Cloudflare WAF/Worker KV/DO per deployment) because in-memory limits reset per isolate/deploy.
- Session fixation/rotation: re-issue/rotate session after sensitive auth; keep `HttpOnly`/`Secure`/`SameSite`; consider `SameSite=Strict` or explicit CSRF token for sensitive cookie writes beyond current Origin/Referer check; preserve bearer-token API compatibility securely.
- Do not reveal wallet existence/balance/refund details without owning session; error responses must not leak cross-customer info.

### 7.2 Transport and data-at-rest encryption

**Existing:** HTTPS in production; Neon Postgres provider-managed encryption at rest; secrets in Worker secrets; PII stored in plain columns (`customers.email`, `phone`, `fullName`, order player details, payment phone numbers, raw SMS temporarily); `AUTH_PEPPER` separate from data. Session tokens/OTP/magic links stored hashed. No field-level encryption currently.

**Proposed:**

- Keep TLS/HSTS for all traffic; ensure database connection uses TLS (`sslmode=require`/driver default secure) and restrict DB access to the Worker secret/Neon project.
- **Application-level envelope encryption** for designated sensitive fields (e.g., phone numbers, provider evidence payloads if they contain account/PII, notification addresses where duplicated, any new sensitive audit metadata). Use WebCrypto AES-GCM with per-record random IV and key version; store ciphertext + IV + key version; do not encrypt integer ledger amounts/foreign keys in ways that break reconciliation unless using searchable/derived design. Encrypt only where it adds meaningful protection and document which fields are encrypted.
- **Separate key management:** use a dedicated encryption key (or key hierarchy: KEK in Cloudflare Secrets Store/Worker secret, per-purpose DEKs wrapped/rotated) completely separate from `AUTH_PEPPER`, session hashing, supplier API keys and webhook secrets. Keys never stored in DB/repo/logs; key rotation procedure with versioned key IDs and re-encryption/migration plan; access limited to production Worker; break-glass access documented and audited.
- Redact PII/secrets in logs and error metadata; no provider keys or raw OTP/sessions in logs; define retention for provider evidence/raw payloads (minimum needed for disputes/accounting, redact/delete later).
- Backups inherit encryption; verify restored DB still cannot decrypt fields without KMS/Worker keys, and that ledger/refund evidence is intact.

### 7.3 Authorization, CSRF, replay and audit

- **Server-side authorization:** every wallet/refund/admin route checks session-derived subject; customer queries include `customer_id = currentCustomer.id`; admin routes behind `requireAdmin`; never trust customer/order/amount from client for balances. Refund amount derived server-side from stored payment/order data and policy, not from admin input alone (manual goodwill capped/validated and audited).
- **CSRF:** current cookie write protection requires Origin/Referer from allowed origins and SameSite=Lax; keep this and add explicit CSRF token or stricter SameSite for sensitive wallet writes if needed. Ensure no state-changing GET endpoints. CORS allowlist exact origins with credentials; never wildcard in production.
- **Replay protection:** single-use OTP/magic links, session rotation/revocation, idempotency keys for wallet operations and order creation, webhook event ID/body-hash dedupe with timestamp-window validation for G2Bulk Standard Webhooks and constant-time signature verification, unique constraints on refund credit and supplier evidence. Do not accept unsigned mutating provider webhooks in production.
- **Admin audit logs:** append-only `audit_logs` for every admin action (login, manual credit, reversal, refund approve/reject, wallet suspend, supplier evidence override, policy/settings change), with actor, IP, request ID, before/after or metadata IDs, reason; reject UPDATE/DELETE at DB role/trigger; reviewable and exportable for disputes. Consider requiring step-up OTP for sensitive admin money actions and Cloudflare Access/network restriction for `/v1/admin`.
- **Segregation of duties / limits:** manual credits require reason/evidence and optionally second approval/limit; alerts on unusual amounts/frequency; wallet credits only via ledger service, no ad-hoc SQL in production runbooks for balances.
- **Webhook security:** verify signatures before parsing; reject bad signatures; ignore/log probes safely without writes; enforce timestamp freshness for G2Bulk; constant-time comparisons; never execute payload content; rate-limit.

### 7.4 Protection against double credits, double spending and concurrency

- Unique idempotency keys and unique constraints for refund credit (`refund_id`), order/payment debit, supplier refund evidence, webhook events. Even if two Workers/cron/webhooks race, one insert/update wins; other callers read/reuse existing result (idempotent response) rather than error that causes retries to duplicate.
- Row-level locking / conditional atomic updates for wallet balance and refund state; check `balance_mga >= amount` on debit; check non-negative balance constraint; transaction wraps ledger insert + balance update + status + event/audit/outbox.
- State machine guards: credit only from verified/pending states; never credit twice for same refund obligation; reject credit if obligation already `CREDITED`/`REJECTED`/manual review not resolved; reject debit if idempotency key already posted with different parameters (detect payload mismatch).
- Reconcile balances vs ledger totals on schedule and after incidents; invariant violation triggers incident/block new wallet debits/credits until resolved, with audit.
- No double-spend via concurrent orders: order/payment creation already uses idempotency keys and unique pending payment indexes; wallet debit must be part of a single transaction/CAS and order state reconciled. Prevent negative balances and ensure pending order cancellation releases only uncommitted holds if holds are ever added (initial design debits at confirmed purchase, not floating holds).
- Test concurrency explicitly (parallel credits/debits, duplicate webhook replays, retries/crashes between ledger insert/balance update/commit rollback, notification failures).

### 7.5 Backups, restoration and incident readiness

**Existing:** Neon manages backups/PITR (window depends on plan; `docs/OPERATIONS.md` notes confirm window, typically 7 days on paid plans); no documented restore drill yet.

**Proposed requirements:**

- Define RPO/RTO for financial data; verify Neon PITR/backup retention and enable/confirm point-in-time restore capability before wallet activation; document exact restore runbook and owner.
- **Restore drill** before go-live on a non-production restored branch/database: verify wallets/ledger/refunds/audit/supplier evidence integrity, run ledger-sum and idempotency checks, verify application can boot against restored DB, and ensure no duplicate credits when replaying events after restore (idempotency keys survive restore).
- Backups encrypted and access-controlled; restore procedure never exposes PII/secrets; restore test includes verifying encryption-key separation/key availability (without keys, encrypted fields remain unreadable as intended; key backup/recovery procedure defined).
- Incident playbook for ledger mismatch/duplicate credit/provider outage: freeze wallet writes/debits or provider routing, preserve evidence, customer communication plan, manual adjustments only through audited compensating entries, legal/regulatory notification assessment if required.
- Test restoration at least before launch and periodically; record results in ops runbook.

---

## 8. Legal and customer transparency

### 8.1 Proposed customer-facing policy (summary to be reviewed by counsel)

- **What the wallet is:** a closed-loop Staoky store-credit balance in MGA, usable only for eligible Staoky purchases. It is **not a bank account, payment account, deposit service or e-money wallet**; no interest, no cash deposits, no cash withdrawals, no peer-to-peer transfers.
- **How credit arrives:** refunds for failed top-up orders after supplier failure and supplier refund/credit are verified, plus any manual goodwill/promotional credit clearly identified in ledger and policy. Customers see refund reason/status and timeline.
- **How credit is used:** available at checkout for eligible orders (scope confirmed by business/legal: top-ups and/or memberships); debited at purchase confirmation; balance/history visible only in authenticated profile; no homepage promotion/balance display.
- **Refund to original payment method / cash:** initial product scope credits the wallet; policy must explain that option and any statutory rights. **Do not claim Staoky can categorically refuse cash refunds.** The policy must state that nothing in the wallet terms limits mandatory consumer rights, and describe how a customer can contact support/request review under applicable law.
- **Refund timing:** do not promise exact supplier refund timing. Show status ("verification in progress", "credited", "manual review") and explain delays; supplier refunds may take hours/days depending on provider and 2FA; manually reviewed cases may take longer. Provide support contact and dispute evidence instructions.
- **Partial/uncertain cases:** explain that partial deliveries are credited proportionally after verification; mismatched/uncertain supplier refunds are reviewed before credit; no automatic credit while pending.
- **Expiry/closure:** default no expiry; account suspension/deletion handling must preserve legally required balances/records and provide a process for remaining credit (legal review needed; not silently forfeited).
- **Transparency:** versioned policy/terms, change notice, transaction history, support channel, complaint/escalation path, data protection notice. French-first customer copy consistent with existing site i18n.
- **Accounting/legal documentation:** wallet credits are liabilities until spent/refunded; records retained per accounting/tax law; provider credits in USD/Gold are separate assets; FX differences borne by Staoky unless policy/counsel says otherwise; no misleading "cash equivalent" or "withdrawable" claims.

### 8.2 Legal questions requiring review under Malagasy law

This document is not legal advice. Before launch, qualified Malagasy counsel must review at least:

1. **Consumer rights on refunds:** under applicable Malagasy consumer protection rules, when a paid digital service is not delivered/fails, whether a customer has a right to a refund to original payment method or whether closed-loop store credit is permissible with consent/disclosure. Avoid categorical refusal of cash refunds; define mandatory remedies and how the wallet policy preserves them.
2. **Payment/e-money regulation:** whether issuing non-withdrawable MGA store credit constitutes regulated payment services/e-money; whether limits, licensing, safeguarding, or agent rules apply; whether limiting wallet to goods/services sold by Staoky keeps it outside/inside regulation.
3. **Contract terms validity:** enforceability of no-cash-withdrawal, no-expiry/expiry choices, liability limits, dispute timelines, account suspension/closure and forfeiture clauses; consumer consent and French/Malagasy language requirements; terms versioning/acceptance evidence.
4. **Tax/accounting:** treatment of customer wallet liabilities, supplier USD/Gold credits, FX differences, VAT/tax on original sale vs credit, unclaimed balances/abandoned property rules, record retention.
5. **Data protection/privacy:** lawful basis for retaining identity/payment/refund data, retention periods, customer access/deletion rights vs accounting retention, cross-border processing (Cloudflare/Neon/Mailrelay) and consent/notice requirements.
6. **Provider terms/risk:** supplier terms (G2Bulk/S2U) disclaim SLAs/liability and keep refunds in supplier wallet; assess counterparty/consumer disclosure implications and whether customer terms can rely on supplier timing; preserve customer rights regardless of supplier outcome.
7. **Dispute/chargeback/ombudsman:** required complaint handling, response timelines, consumer association/regulator escalation, mediation; align support runbooks.

Until counsel signs off, wallet credits should not be activated in production and customer-facing policy should be marked draft; any cash-refund requests must be escalated to manual review, not categorically refused.

---

## 9. Testing, acceptance criteria and controlled rollout

No test or implementation exists for this proposal yet; the criteria below define the quality bar before any future implementation can be considered complete.

### 9.1 Automated test requirements

**A. Unit tests (prior to production code):**

1. Money/integer validation: rejects zero/negative/non-integer/decimal/overflow amounts; formats MGA; FX snapshots are stored, never recomputed destructively.
2. Refund state machine: legal/illegal transitions; only `SUPPLIER_VERIFIED` → `CREDIT_PENDING` → `CREDITED` can auto-credit; `REJECTED`/`REVIEW_REQUIRED` cannot be credited without explicit resolution; terminal states are final/immutable.
3. Idempotency helpers: stable keys for refund credit, order debit, supplier evidence, webhook events; same key + same payload returns same outcome; same key + different payload is rejected/flagged, not silently reused.
4. Amount entitlement: full/partial calculation capped at paid MGA amount; unit/sub-transaction accounting; no full-order credit for partial delivery; cumulative refund cap per order.
5. Supplier verification mapping: parse G2Bulk order status/`is_refunded`/`/v1/transactions` and S2U status/webhooks into expected/verified/mismatch/manual-review outcomes; `FAILED` alone never yields verified credit; missing transaction link yields mismatch/manual review; pending/processing never terminal failure.
6. Provider error mapping: ambiguous timeout/5xx never triggers fallback or a new idempotency key; retry-after/rate-limit respected; no automatic retry for potentially accepted order.
7. Notification/outbox: idempotent event creation; retry/backoff; no email sent inside DB transaction; failed email doesn't roll back credit.
8. Policy/legal text versioning: customer sees current version; acceptance recorded where required.

**B. Integration tests (real Postgres, Neon-compatible driver/transaction semantics):**

1. **Atomic wallet credit:** starting from `SUPPLIER_VERIFIED`, one transaction inserts ledger credit + updates balance + marks refund `CREDITED` + order event + audit + outbox; simulated failure at each step rolls back everything; no partial state.
2. **Duplicate webhook/retry:** same supplier event/body replayed N times (sequentially and concurrently) results in exactly one supplier evidence row, one refund credit, one balance update, one notification; HTTP response remains successful/idempotent for provider retries.
3. **Concurrent credit:** two Workers/requests both attempt to credit the same refund simultaneously; exactly one ledger entry and one balance increment survive; loser returns existing/idempotent success or conflict per API contract, never error causing provider retry loop that duplicates.
4. **Concurrent debit / double-spend:** two orders/checkouts debit the same wallet with balance sufficient for only one; exactly one succeeds, one fails with insufficient balance; no negative balance; repeated same checkout idempotency key returns same order/debit.
5. **Crash/retry between commit and notification:** ledger/refund committed; notification retried exactly once logically; no duplicate credit.
6. **Ledger immutability:** UPDATE/DELETE attempts on ledger/audit rows rejected by DB trigger/role; corrections require reversal entries; balance invariant check detects/audits mismatch and blocks debits/alerts.
7. **Supplier reconciliation job:** matches G2Bulk `/v1/transactions` (`add_balance`) to failed orders by order/time/amount/currency; mismatch/missing/duplicate → manual review; delayed refund leaves expected/pending status and re-polls; S2U partial/refunded handled per unit; never uses supplier wallet balance alone to credit customer.
8. **Mismatch and delayed refund:** supplier status `FAILED` without refund evidence remains uncredited/manual review; refund arrives later and is verified/credited once; amount/currency mismatch flags review; wrong-order credit never auto-matches by amount only.
9. **Partial refunds:** multi-unit or sub-transaction refund obligation per unit, cumulative cap enforced, no double counting between orders/refunds; current single-unit full-amount partial bug is covered by a regression test in the future migration.
10. **Provider isolation:** S2U and G2Bulk webhooks verify respective signatures; G2Bulk timestamp >5 min rejected/replayed rejected; unsigned mutating webhook rejected; probe/test events logged without mutation; unknown provider never writes ledger.
11. **Database constraints:** unique refund credit per obligation, unique idempotency keys, positive amounts, non-negative balance, foreign-key/ownership checks, unique supplier evidence key.
12. **Auth/authorization matrix:** unauthenticated/customer A cannot read customer B's wallet/refunds/transactions via any route/parameter tampering; admin routes require `requireAdmin`; manual admin credit/refund requires step-up OTP + reason and writes audit; origin/CSRF checks reject cross-origin cookie writes; session expiry/revocation enforced.

**C. Security tests:**

1. OTP properties: six digits, no modulo bias on sampling, hash-only storage, TTL expiry, max attempts exhaustion, single-use CAS under concurrent verify, new-challenge invalidation, per-email/per-IP limits, no account enumeration in responses/timing where practical.
2. Step-up OTP: purpose-bound, short TTL, single-use, rate-limited, cannot be replayed across sessions/actions; consumed challenge rejected.
3. Session/cookie tests: `HttpOnly`, `Secure` in production, `SameSite`, rotation on re-auth/sensitive action, revocation, CSRF/Origin rejection, CORS allowlist.
4. Injection/input validation: Zod schemas, parameterized queries, no provider payload execution, redaction of keys/tokens/OTP/PII in logs/audit metadata.
5. Secret management checks: no `.env*`/secrets committed; test fixtures use fake values; key rotation/rollback test; separate encryption key cannot decrypt data with `AUTH_PEPPER` alone.
6. Webhook crypto: constant-time HMAC verification on raw body, G2Bulk Standard Webhooks base64 secret handling, timestamp window, event-ID replay, S2U body-hash dedupe preserved.
7. Rate-limit behavior under burst (tested at edge/WAF config where possible); 429/retry semantics.

**D. Backup/restore and operational tests:**

1. Restore from backup/PITR into non-production; verify ledger sums, refund states, unique constraints, audit, idempotency keys survive; replay queued events/webhooks after restore does not double-credit.
2. Reconciliation cron dry-run report against production read-only snapshot/fixtures; alerts on invariant mismatch/manual review backlog; runbook steps tested.

### 9.2 Acceptance criteria (definition of done for future implementation)

- [ ] All above unit/integration/security tests pass in CI (Vitest, single worker on this machine) with deterministic fixtures and no live provider calls.
- [ ] Schema migration reviewed for reversibility/safety with existing data; existing manual `refunds` preserved without auto-credit or loss; no production migration without backup/restore verification and explicit approval.
- [ ] Every balance change goes through the ledger service inside an atomic transaction; DB enforces immutability/positivity/non-negative balance/idempotency uniqueness; invariant check job passes.
- [ ] Refund flow implements exactly-once customer credit only after confirmed supplier failure + independently verified supplier refund/credit evidence; mismatch/duplicate/partial/delayed cases route to manual review with full audit and customer visibility.
- [ ] No automatic provider fallback on ambiguous orders; G2Bulk failure `FAILED` alone never credits; G2Bulk refund timing limitation is encoded/tested.
- [ ] Customer wallet accessible only from authenticated profile; no homepage balance/promotion; transaction and refund histories accurate/paginated; email notification sent after commit with retry/outbox and no secrets.
- [ ] Security controls: email OTP/step-up as specified, HttpOnly/Secure/SameSite cookies, server-side authorization, CSRF/replay protection, admin audit trail/immutable audit, encryption/key separation documented and tested, backup/restore drill passed.
- [ ] Customer-facing wallet/refund policy and legal review completed (Malagasy consumer/payment law); policy does not categorically refuse cash refunds; terms versioning/acceptance in place; French copy reviewed.
- [ ] Operations runbook updated: reconciliation/monitoring, manual review queue, incident response (ledger mismatch, duplicate credit, provider outage, delayed refunds), support scripts, restore drill, alerting on failed/aged refunds and liability report.
- [ ] Reporting adds wallet liability (sum balances + pending verified/credit-pending obligations), supplier refund reconciliation status, refund aging, manual-review queue; existing revenue/profit reports distinguish customer store credit from cash revenue.

### 9.3 Feature-flagged pilot and rollout gates

**No production rollout, provider activation, or wallet credit in production without explicit approval from Selneker.** Recommended staged rollout after all gates:

- **Gate 0 — Documentation and legal:** this specification reviewed; open decisions resolved; Malagasy counsel opinion on consumer refund rights, store-credit characterization, terms, tax/accounting, privacy; policy text approved; no implementation starts before decisions that change data model/policy are recorded (new ADR superseding ADR-004).
- **Gate 1 — Offline implementation + tests:** schema migration and services built behind a disabled feature flag (e.g., `WALLET_ENABLED=false`, provider/config flags default off); all automated tests green; no production env changes without explicit approval; staging database restore drill.
- **Gate 2 — Internal/limited pilot in non-production/staging:** seed/test customers and mocked provider responses (G2Bulk/S2U sandbox or recorded fixtures; no live customer money); run concurrency/duplicate/reconciliation chaos tests; manual review UI/audit verified; incident runbook exercised.
- **Gate 3 — Controlled production pilot (only with explicit written approval):** feature flag on for selected test/consented customers or a capped allowlist; existing S2U-only orders unaffected; manual-credit fallback available; daily reconciliation and invariant checks; monitoring/alerts on duplicate credit, ledger mismatch, aged refunds, provider mismatches; kill switch disables auto-credit/provider routing while keeping ledger readable.
- **Gate 4 — General availability (only with explicit approval):** criteria met for a defined observation period (e.g., > N verified refunds with zero double credits, reconciliation clean, no critical incidents, support/legal sign-off); G2Bulk remains off unless its reliability gates in `docs/benchmark-g2bulk-reliability.md` and repair of prior failures are separately approved; S2U remains current provider. S2U partial handling must be fixed/migrated before partial auto-credits activate.
- **Rollout safety:** maintain ability to disable automatic credits and provider routing via config/feature flag without data loss; preserve manual refund process for exceptional cases; never bulk-fix balances by SQL — use audited compensating ledger entries; keep backups/PITR verified throughout.

---

## 10. Open decisions, unknowns and unresolved questions

### 10.1 Decisions required before implementation

1. **Legal/regulatory:** Malagasy consumer refund rights and whether closed-loop store credit can replace/limit cash refunds; e-money/payment-service characterization; terms, tax/accounting, privacy. (Blocking for production.)
2. **Wallet currency/scope:** MGA confirmed proposal; whether usable for top-ups only or memberships too; no expiry default.
3. **Partial refunds:** per-unit entitlement policy and data model; how to handle current S2U `partial` full-order pending record; customer communication.
4. **Manual/goodwill refunds:** policy, approval limits/segregation, whether manual credits require supplier evidence or are separate `GOODWILL` category, second-approver requirement.
5. **Provider strategy:** S2U-only initial activation vs G2Bulk secondary later; explicit G2Bulk reliability/sandbox gates; no automatic fallback.
6. **Notification channel:** email only initially (using existing mail provider) vs future in-app; template/i18n ownership; support/escalation path.
7. **Pilot cohort/exit criteria:** named approver, caps, observation period, rollback triggers.
8. **ADR:** acceptance requires new ADR superseding ADR-004 ("No internal wallet/balance") and documenting provider/refund invariants.

### 10.2 Unknowns requiring evidence (do not assume)

| Unknown | Why it matters | How to resolve later (with authorization) |
|---|---|---|
| G2Bulk actual refund timing from `FAILED`/`is_refunded` to wallet credit | Customer credit must wait for verified refund; cannot promise timeline or auto-credit prematurely | Controlled low-value live pilot/sandbox tests with vendor confirmation; measure elapsed time, status correlation, transaction linkage; no production scope before evidence |
| Whether G2Bulk refund always appears as `/v1/transactions` `add_balance` and whether it links to order/uid | Matching evidence; without reliable link, manual review volume may be high | Test with real failed order(s) under authorization; inspect transactions response and support confirmation; document fallback matching rules |
| G2Bulk webhook signature guarantee/optional behavior and delivery reliability for `topup.failed` | Webhook alone insufficient; handler policy needed | Controlled webhook test deliveries/delivery logs; inspect headers; always combine with polling |
| G2Bulk partial delivery semantics for game top-ups | Current docs describe `FAILED/COMPLETED`; partial handling unclear | Vendor clarification and controlled tests; default manual review |
| G2Bulk support response time/SLA | Aged manual review operations | Track in pilot; provide operational expectations without promising SLA |
| S2U Gold refund timing/2FA gating and partial sub-transaction accounting | Current `partial` mapping credits full total as pending; Gold credit verification may be delayed/unavailable | Inspect `GET /orders/:id` sub_transactions/refund docs; controlled test; fix mapping before partial activation |
| Whether S2U exposes a transaction-level refund ID/wallet ledger | Evidence linking and audit completeness | Test/inspect account/refund responses; if absent rely on sub_transaction/status + balance evidence and document limitation |
| Real production refund/order volumes, failure rates, current manual refund latency/backlog | Sizing manual review, thresholds, staffing, legal exposure | Read-only reporting/metrics with authorization; no production writes |
| Malagasy legal position on cash refunds/store credit and e-money | Determines policy/regulatory obligations; cannot be inferred from code/docs | Qualified local counsel; document opinion |
| Current Neon backup/PITR window/restore procedure for this project | Restore drill/RPO/RTO exact values | Check Neon project plan/config with authorization and run restore drill on non-prod branch |
| Cloudflare WAF/rate-limit configuration effectiveness for auth/wallet endpoints | In-memory limits are per-isolate only | Verify deployed rules in Cloudflare dashboard with authorization; add distributed rules if needed |
| Email deliverability for refund notifications (Mailrelay/current provider limits) | Customer must be notified of credits/manual review | Test sender/domain/templates with authorization; outbox retry metrics |

### 10.3 Explicit non-goals / safeguards restated

- No customer deposits, cash withdrawals, peer transfers, or general-purpose payment account.
- No homepage balance display/promotion.
- No customer credit from supplier `FAILED` status alone, no credit before independently verified supplier refund/credit.
- No automatic fallback for ambiguous orders; no new idempotency key within/after G2Bulk 30-minute window without reconciliation.
- No silent balance edits/deletes; only append-only ledger entries and compensated corrections with audit.
- No production rollout/activation without explicit approval and passing gates in §9.3.

---

## 11. References

- Repository code/schema inspected 2026-12-17: `src/db/schema.ts`, `src/services/auth.service.ts`, `src/middleware/app.ts`, `src/services/payments.service.ts`, `src/services/orders.service.ts`, `src/services/delivery.service.ts`, `src/services/shop2topup-webhook.service.ts`, `src/services/reconcile.service.ts`, `src/services/reporting.service.ts`, `src/services/audit.service.ts`, `src/routes/admin.routes.ts`, `src/routes/customer.routes.ts`, `src/routes/orders.routes.ts`, `src/routes/checkout.routes.ts`, `src/routes/webhooks.routes.ts`, `src/integrations/s2u/client.ts`, `src/integrations/s2u/errors.ts`, `src/env.ts`, `wrangler.jsonc`, `src/worker.ts`.
- Repository docs: `docs/ARCHITECTURE.md` (ADR-003/004/006), `docs/SECURITY.md`, `docs/OPERATIONS.md`, `docs/benchmark-g2bulk-vs-s2u.md`, `docs/benchmark-g2bulk-reliability.md`.
- G2Bulk public docs/OpenAPI (DOCUMENTED; live behaviour UNKNOWN): `https://api.g2bulk.com`, OpenAPI schema observed 2026-12-17, public docs pages on game top-up placement/status/orders/transactions/webhooks.
- Shop2Topup reseller API v1 docs and refund policy as read in prior benchmark/integration work (DOCUMENTED; updated 2026-05-17 policy claim).
- No authenticated live supplier API calls, production database reads/writes or customer data were used to write this document.
