# G2Bulk Operational Reliability Benchmark — Staoky

Date: 2026-12-17 (UTC)
Scope: G2Bulk operational reliability for mobile game top-ups — delivery success, delivery time, failures, cancellations, refunds, webhooks, financial exposure and support — compared with Shop2Topup (S2U), plus Staoky readiness gaps and an A/B/C routing recommendation.
Status: **read-only investigation only.** No production code, database schema/data, order, refund, webhook configuration, environment secret or deployment was changed. No real top-up, purchase, wallet funding or refund was performed. No secret value was read, printed or committed.

Companion report (catalogue, pricing and commercial benchmark): [benchmark-g2bulk-vs-s2u.md](benchmark-g2bulk-vs-s2u.md).

Evidence labels used throughout:

- **DOCUMENTED** — stated in G2Bulk or S2U public documentation, terms or API specification; not independently verified in production.
- **OBSERVED** — checked directly against public endpoints, public policy pages, or the Staoky codebase/schema during this investigation.
- **UNKNOWN** — no public evidence and no historical or live data available; must not be assumed.

No success rate, failure rate, refund percentage, delivery time, support response time or SLA is reported as measured, because no authenticated historical transaction data exists for either provider in this workspace and `G2BULK_API_KEY` / `S2U_API_KEY` are absent from the environment. The only tested public endpoints were read-only catalogue/API probes; they did not create orders or consume funds.

---

## 1. Executive summary and decision

### Verdict

- **Target architecture: B — keep S2U as the primary provider and add G2Bulk only as a targeted secondary/fallback provider, after validation.** B is **not yet operationally validated** and must not receive live customer orders yet.
- **Immediate production decision: C — no routing change; keep S2U as the only live delivery path** while the validation gates in §10 are closed. This is the safe default given missing credentials, no historical transaction data and no controlled G2Bulk order tests.
- **Option A — replace S2U with G2Bulk — is rejected at this stage.** Unmeasured operational reliability, documented contract gaps and unresolved financial mechanics make a full migration unjustified.

| Option | Meaning | Current verdict |
|---|---|---|
| **A** | Replace S2U with G2Bulk | **Rejected now.** No measured success/delivery/refund data; no documented order-cancellation endpoint for top-ups; 30-minute idempotency window; refunds return only to the G2Bulk wallet; no SLA; support responsiveness unknown. |
| **B** | S2U primary + G2Bulk targeted secondary/fallback | **Conditional target architecture.** Justified by Phase 1 coverage (71/76 games, 3,510 mapped packs) and pricing (cheaper on 237/244 matched pairs, median −7.6%), but gated on closing the UNKNOWNs below and implementing provider abstraction, ledger, observability and safe routing. |
| **C** | Keep S2U only | **Safe current state.** No integration risk, but leaves 5 missing games and no second supply path. |

### What is known, and what blocks the decision

| Area | Finding | Evidence |
|---|---|---|
| Coverage and price | G2Bulk covers 71/76 allowed games with 122 mapped codes and 3,510 packs; 5 games missing (Asphalt 9, eFootball, Tiles Survive, Deadly Dudes, Roblox). Cheaper on 237/244 priority pairs, median −7.6%. | OBSERVED (Phase 1 public catalogue) |
| Success / failure rates | No historical transaction data, no authenticated API calls. | UNKNOWN |
| Delivery time | G2Bulk says top-ups are delivered automatically and "typically instant/near-instant", but may be delayed by third parties. ETA fields in the API are estimates, not actuals. No measured median/P90/P95. | DOCUMENTED / UNKNOWN |
| Failure and refund behaviour | G2Bulk documents that failed/unfulfillable orders return the full amount to the G2Bulk wallet automatically; delivered top-ups cannot be reversed. No top-up cancellation/refund-request endpoint is documented. Actual timing of wallet credit is unobserved. | DOCUMENTED / UNKNOWN (timing) |
| Webhooks | `topup.completed` / `topup.failed`, Standard Webhooks HMAC signature, retries up to ~3 days, delivery log and resend endpoints. No refund/reversal event documented for top-ups. | DOCUMENTED |
| S2U refunds | Auto Gold store credit (1 Gold = 1 USD) to S2U wallet, not withdrawable; can be held until 2FA is enabled. | DOCUMENTED |
| Support / SLA | G2Bulk: email `support@g2bulk.com`, Telegram `t.me/g2b_com`, dashboard ticket. S2U claims within 24h by email/Telegram. Neither publishes a contractual SLA. Response times are unmeasured. | DOCUMENTED / UNKNOWN |
| Staoky readiness | No provider abstraction, no G2Bulk client/env/webhook handler, no supplier wallet/transaction ledger, no delivery-latency or success-rate metrics, no automatic refund execution (refunds are recorded PENDING only), `webhookEvents.source` only permits `SHOP2TOPUP`. | OBSERVED |

### Decision gates before G2Bulk can go live as secondary

1. Valid G2Bulk API credentials provisioned through the existing secret workflow (never pasted into chat) and a restricted, IP-pinned key.
2. Controlled, authorized test run with the smallest G2Bulk denominations, limited budget, capturing real order statuses, webhook timestamps, wallet transactions and refund timings.
3. Confirmed answers to the vendor questions in §10 (refund timing, support SLA, webhook retry/auth behaviour under failure, duplicate safeguards beyond 30 minutes).
4. Provider abstraction and idempotency mapping implemented in Staoky: separate provider order ID vs Staoky reference, per-provider idempotency strategy, `provider` discriminator on orders/supplier transactions/webhooks, wallet and transaction reconciliation.
5. Observability in place: delivery latency, success/failure/unknown rates, pending age, refund aging, webhook delivery status and duplicates.
6. Fallback safety rule enforced: **never automatically fall back to a second provider when the first provider may have accepted the order** (ambiguous timeout, 5xx, `UNCERTAIN`), because that risks duplicate top-ups.

Until all gates pass, **do not route production traffic to G2Bulk** (decision C is the live state), and continue to treat `UNKNOWN` as not acceptable for critical-weight criteria.

---

## 2. Scope, sources and method

### 2.1 What was inspected

- **G2Bulk public docs and API specification** (`https://api.g2bulk.com/openapi.json` and documentation pages): game top-up order placement/status/list/export, transactions, webhooks (events, signing, delivery log, resend, secret rotation), rate limits, wallet funding, delivery/refund policy, terms, contact page. No authenticated endpoint was called; no order, deposit or webhook was sent.
- **S2U public docs and policies** (`https://shop2topup.com` API docs and policy pages): order creation/status/batch/list, UUID idempotency, statuses, webhooks, refund policy, terms, account endpoint, reseller page.
- **Phase 1 output** `docs/benchmark-g2bulk-vs-s2u.md`: catalogue coverage, pricing comparison, public read-only API probes.
- **Staoky codebase and schema** (read-only): `src/db/schema.ts`, `src/services/delivery.service.ts`, `src/services/shop2topup-webhook.service.ts`, `src/services/payments.service.ts`, `src/services/reporting.service.ts`, `src/routes/webhooks.routes.ts`, `src/routes/admin.routes.ts`, `src/integrations/s2u/*`, `src/env.ts`, `wrangler.jsonc`, `.env.example`, `docs/OPERATIONS.md`. Secret values were not read or printed; only key presence by name was checked.
- **Environment check** (by name only): `G2BULK_API_KEY` missing, `S2U_API_KEY` missing, `FIRECRAWL_API_KEY` present. No authenticated provider data could be pulled.

### 2.2 What was not done (and why)

- No authenticated G2Bulk or S2U API calls (keys absent; and live modes require keys).
- No real top-up, purchase, refund, cancellation, wallet deposit, or webhook trigger.
- No production database query for historical orders (workspace DB is local/dev demo data only: 2 games, 3 products, last sync 2026-12-13; no production access).
- No changes to production code, schema, migrations, env, wrangler config, webhooks or deployment.
- No secret value read, printed or committed; no secret pasted in chat.

### 2.3 Source inventory

| Source | What it supports | Evidence |
|---|---|---|
| G2Bulk OpenAPI (`/tmp/opencode/g2bulk-openapi.json`) | Endpoints, request/response schemas, status enums, idempotency header, rate limits, webhook schemas, transaction schemas, ETA schema. | OBSERVED (public spec) |
| G2Bulk docs: top-up order finished event, webhooks, place game order, get game order status | Webhook payload/headers/retries, signing, idempotency, status polling, webhook delivery APIs. | OBSERVED (public docs) |
| G2Bulk pages: delivery & refunds, payment methods, how it works, contact, terms | Refund-to-wallet policy, funding via USDT, support channels, terms disclaimers, no SLA. | OBSERVED (public pages) |
| S2U API docs (`/tmp/opencode/s2u-api.txt`, `s2u-orders.txt`, `s2u-errors.txt`, `s2u-account.txt`) | Orders lifecycle, idempotency, statuses, webhook events/signature/retries, rate limits, error codes. | OBSERVED (public docs) |
| S2U refund policy, terms, reseller page, FAQ | Refund mechanics (Gold credit), 2FA gating, support claims, terms. | DOCUMENTED |
| Staoky repo files | Current provider integration, schema, admin flows, observability gaps. | OBSERVED (code inspection) |
| Phase 1 benchmark report | Coverage and pricing context, public endpoint probes. | OBSERVED (prior report) |

### 2.4 Assessment criteria and weighting

Critical (must pass before any live traffic): order success rate, refund reliability, game coverage, actual reseller pricing as billed.
High (important, can be validated during controlled pilot): delivery speed, regional coverage, catalog availability, API stability, webhook reliability, support responsiveness.
Medium (cost/efficiency optimization): funding and wallet costs, USDT network fees, working-capital efficiency.

Because none of the Critical success/refund metrics are measured, the recommendation remains conditional: no provider can be scored as "verified" on the Critical dimensions yet. Phase 1 evidence supports coverage and pricing only.

---

## 3. Order lifecycle, states and timestamps

### 3.1 G2Bulk game top-up lifecycle (DOCUMENTED)

1. **Validate player / read catalogue** before ordering: `POST /v1/games/{code}/order` validates player and balance before order creation. Optional player-check endpoint exists; Staoky's Phase 1 probes found `checkPlayerId` responses less documented than S2U (4 games with `catalogues: null`; some `fields`/`servers` inconsistencies).
2. **Create order** `POST /v1/games/{code}/order` with required `catalogue_name`, `player_id`; optional `callback_url`, `remark`, `server_id`, `charname`; optional header `X-Idempotency-Key` (36-char UUID, scoped to account; same key within 30 minutes returns the original response). Success response includes `message`, `success`, `order` (`GameOrderSummary`).
3. **Initial status**: `PENDING` (then `PROCESSING`).
4. **Terminal states** in top-up order API: `COMPLETED` or `FAILED`. List filter also accepts `cancelled (never charged)`, but the game top-up order object status enum is documented as `PENDING/PROCESSING/COMPLETED/FAILED`; cancellation is not a documented top-up status and no cancel endpoint is documented for top-ups.
5. **Refund / failure**: `GameOrder` exposes `is_refunded` and `message`; list summary includes `failed`, `refunded` (USD for failed orders). G2Bulk documents that failed/unfulfillable orders return the full amount to the G2Bulk wallet automatically; delivered top-ups cannot be reversed. Orders may be declined/cancelled at G2Bulk's discretion (e.g. fraud) under the terms.
6. **Independent status read**: `GET /v1/games/orders/{id}` (numeric id or `order_uid` `ORD…`/`TOP…`) returns the full `GameOrder`; `POST /v1/games/order/status` with `game` + `order_id`/`order_uid`; list `GET /v1/games/orders` with filters `status`, dates, game, search, source, summary; CSV export `GET /v1/games/orders/export.csv` (max 92 days, up to 100,000 rows).
7. **Wallet/transactions**: `GET /v1/transactions` records every balance change (`add_balance` for deposit or refund; `charge_balance` for purchase or top-up) with `balance_before`, `balance_after`, `status`, `description`, timestamps. No explicit per-order refund foreign key is documented; reconciliation must match amount/time/description or provider order records.
8. **ETA**: `EstimatedTime` (`median_seconds`, `up_to_seconds` (9 in 10), `average_seconds`, `sample_size`, `scope`, `window`) appears only while order is `PENDING`/`PROCESSING`. This is a provider estimate, **not** actual delivery time; do not use it as measured performance.

Documented `GameOrder` timestamps/fields: `created_at`, `updated_at`, `completed_at`, `status`, `state` (`completed/in_progress/failed`), `is_refunded`, `price`, `message`, `order_id`, `order_uid`, `game_code`, `game_name`, `denom_id`, `player_id`, `player_name`, `server_id`, `source`, `callback_url`, `remark`.

### 3.2 S2U lifecycle (DOCUMENTED)

1. **Create** `POST /orders/create` with Staoky UUID `order_id` as idempotency key; wallet charged immediately; response is `pending`.
2. **Replay safety**: reusing the same UUID returns `409 DUPLICATE_ORDER` (`CHECK_ORDER`) or the earlier check error; UUID is the only safe retry key.
3. **Statuses**: `pending`, `completed`, `refunded`, `partial` (`partial` = some units delivered, rest refunded). `sub_transactions[].status` = `pending/completed/refunded`; `sub_transaction_summary` gives counts; `retry_count/max_retries` are deprecated and always 0. Documentation explicitly marks `pending` non-terminal and `completed/partial/refunded` terminal.
4. **Read order**: `GET /orders/:id`; status polling limit 3 req/60s per account+order; batch 50 IDs, 2 req/60s; list 2 req/60s.
5. **Webhooks**: `order.completed`, `order.refunded`, `webhook.test`; each retry carries current state; status endpoint remains authoritative.
6. **Refund**: eligible failures are automatically credited to the S2U Gold wallet (1 Gold = 1 USD) after retries exhaust; if 2FA is not enabled, refunds may be held until 2FA is enabled and the Gold wallet unlocked. Gold credit is platform credit only, not withdrawable as cash/crypto. This is distinct from returning money to Staoky's original payment method.
7. **Account**: `GET /account` returns email and USD wallet balance; `ACCOUNT_FROZEN` (HTTP 403) short-circuits all endpoints; keys can be IP-allowlisted and rotated.

### 3.3 Comparison of lifecycle guarantees

| Aspect | G2Bulk | S2U | Implication for Staoky |
|---|---|---|---|
| Idempotency | Optional `X-Idempotency-Key`, same header within 30 min returns original response; outside 30 min not guaranteed | Mandatory/recommended UUID per order; replay returns duplicate/known result | G2Bulk's 30-min window is shorter than Staoky's delayed retries; a retry after >30 min could duplicate a top-up. Must check order state before retrying; never blindly retry. |
| Initial response | Order created `PENDING` (validates player/balance first) | Order created `pending`, wallet charged immediately | Both need async confirmation; neither `PENDING` nor `pending` counts as delivered. |
| Terminal statuses | `COMPLETED` / `FAILED`; cancellation listed for general orders, not top-up object | `completed` / `refunded` / `partial` | G2Bulk `PARTIAL` concept is not documented for top-ups; partial delivery must be verified via provider order and treated as `REVIEW_REQUIRED` if ambiguous. |
| Refund destination | G2Bulk USD wallet | S2U Gold wallet (1 Gold = 1 USD), non-withdrawable; may require 2FA | Neither returns funds directly to original payment; both lock money inside provider ecosystem. |
| Refund event | No refund/reversal webhook documented for top-ups; `is_refunded` and transactions are sources | `order.refunded` webhook + `refunded` state | G2Bulk refund detection needs status polling + transactions, not webhook alone. |
| Independent check | Order status single/batch/list, CSV export, transactions, `/v1/getMe` balance | Single/batch/list order status, account balance, webhooks | Both allow reconciliation, but G2Bulk has richer export/history APIs; nonetheless webhook is not authoritative alone. |
| Cancellation | No top-up cancel endpoint documented; terms say provider may decline/cancel | No documented merchant cancel endpoint; provider retries then refunds | Do not promise customer-initiated cancellation once submitted; treat unknown/ambiguous as potentially delivered. |

### 3.4 Timestamp semantics and observability gaps in Staoky

Current Staoky schema (`orders`, `supplierTransactions`, `orderEvents`) already stores `supplierReference` (UUID created at order creation), `supplierOrderId`, `supplierStatus`, `failureCode`, `failureMessage`, `attempts`, `paidAt`, `submittedAt`, `deliveredAt`, `createdAt`, `updatedAt`, and supplier request/response payloads. However:

- `submittedAt` is set when Staoky first receives a supplier result, **not** when the request was sent; there is no separate provider-accepted timestamp.
- `deliveredAt` is set on Staoky receiving `completed` (webhook/poll), **not** based on supplier `completed_at`; G2Bulk exposes `completed_at`, S2U exposes supplier timestamps in responses. Store provider `completed_at` separately to measure acceptance→delivery.
- No field separates request-sent time from response-received time, so network latency vs provider processing time cannot be separated from current data.
- `supplierTransactions.attempts` exists but retry/attempt history is overwritten rather than appended; failed request details are not fully auditable per attempt.
- `refunds` rows are created `PENDING` only and `recordRefund` does not execute a transfer or mark `DONE`; there is no wallet ledger table or provider refund/credit transaction link.
- `webhookEvents.source` enum permits only `SHOP2TOPUP`; no `G2BULK` source, no provider event ID column, and dedupe is by SHA-256 body hash (not `event_id`).

---

## 4. Delivery-speed metrics framework and test plan

### 4.1 Definitions (must be used consistently)

- **Eligible submitted**: orders actually submitted to a provider (request sent), excluding abandoned/customer-cancelled orders that were never submitted.
- **Success rate** = Delivered / Eligible submitted × 100. `PENDING`/`PROCESSING`/`in_progress` are **not** success.
- **Failure rate** = Failed / Eligible submitted × 100. Report separately: **confirmed failure** (provider terminal failed/refunded), **pending/unknown final status** (no terminal response after defined horizon), and **cancelled** (never charged / explicit cancel) — never collapse unknown/pending into success.
- **Delivery time**: from provider acceptance timestamp (first confirmed acceptance response, or request send time if acceptance is unknown — label clearly) to first confirmed delivery timestamp (`completed_at` if provider supplies it; else first webhook/status receipt). Report **median, P90, P95, max** and share delivered within **1 / 5 / 10 / 30 / 60 minutes**.
- **Acceptance→delivery** vs **webhook receipt→confirmed status**: measure both, plus webhook latency (provider event timestamp vs Staoky receipt), poll detection latency, and reconciliation lag.
- **ETA estimates** (G2Bulk `EstimatedTime` median/up-to/average, S2U delivery claims) are vendor projections, not measured delivery times; report separately as "provider ETA" and compare to actuals only when real data exists.

### 4.2 Current measured results

No historical production or provider transaction data is available in this workspace (`G2BULK_API_KEY`, `S2U_API_KEY` missing; local dev DB is demo fixtures). Therefore:

| Metric | G2Bulk | S2U |
|---|---|---|
| Eligible submitted orders | UNKNOWN | UNKNOWN |
| Confirmed delivered / failure / refunded / unknown | UNKNOWN | UNKNOWN |
| Median / P90 / P95 / max delivery time | UNKNOWN | UNKNOWN |
| % within 1/5/10/30/60 min | UNKNOWN | UNKNOWN |
| Webhook delivery latency / failure rate | UNKNOWN | UNKNOWN |
| Duplicate delivery incidents | UNKNOWN | UNKNOWN |

Any future numbers must be computed from actual stored data with the formulas above and the sample size and observation window stated; otherwise mark UNKNOWN.

### 4.3 Controlled validation plan (requires explicit authorization and credentials)

Not to be executed during this investigation. When approved:

1. **Credentials**: provision `G2BULK_API_KEY` via the existing secret workflow (IP-pinned key, least privilege); never paste values in chat. Verify `GET /v1/getMe` works and wallet balance reads (no funds spent).
2. **Scope/budget**: use the smallest G2Bulk packs for 2–3 representative games (one fast/instant, one with server ID requirements, one high-demand); cap total spend (e.g. a small fixed USD budget) and record starting wallet balance and transactions.
3. **Test orders**: run in non-production / isolated environment with test callback URL (public HTTPS; remember G2Bulk rejects localhost/private/internal and redirects); no real customer orders. Use unique `X-Idempotency-Key` and save it with the order.
4. **Capture per order**: request timestamp, response HTTP status/body, `order_id` and `order_uid`, provider `created_at`/`updated_at`/`completed_at`, `is_refunded`, final status, failure `message`, every webhook receipt time/headers/body, poll results until terminal or timeout horizon (e.g. 24h/72h), transactions and wallet balance deltas.
5. **Compute immediately**: success/failure/unknown/refunded counts, median/P90/P95/max, 1/5/10/30/60-min shares, acceptance→delivery, webhook→confirmed status, webhook duplicates/retries, refund timing (from failed status to wallet credit observed in transactions).
6. **Idempotency tests**: (a) repeat same `X-Idempotency-Key` within 30 min and verify no double charge; (b) same key after >30 min only in a controlled non-critical test if safe, to confirm documented boundary; never retry ambiguous orders without independent status check.
7. **Failure/refund tests**: only if a test order fails naturally; do not force invalid player IDs to trigger failures unless provider explicitly supports safe rejection tests. If failed, track refund arrival in transactions; open a support ticket to measure response time and evidence requirements.
8. **Webhook failure simulation**: use G2Bulk `POST /v1/webhooks/test` signed `ping` (safe, documented) and delivery log; do not send fake production events. Verify signature verification, timestamp window, dedupe, resend behavior.
9. **Stop criteria**: pause if duplicate charges appear, refund not visible after documented window, rate limits hit, auth failures, or any ambiguity about order acceptance.

### 4.4 Later production metrics to instrument

Staoky should emit per-order structured events and dashboards: `provider`, `provider_order_id`, `idempotency_key`, request send time, accept time, terminal time, status transitions, failure code/message, refund state, webhook event IDs/timestamps, polling outcome, and unknown-age. Reporting currently counts profit on `DELIVERED/SUBMITTED/PAID` (`reporting.service.ts`), which includes undelivered orders as margin; this must not be confused with realized profit and should be split by provider and final state.

---

## 5. Error, retry, refund and fallback matrix

### 5.1 Core safety rules

1. **Never automatically fall back to another provider while an order may already be accepted** (ambiguous timeout, network drop, HTTP 5xx, provider `PENDING`/`PROCESSING`/`in_progress`, or status unknown). This can cause a duplicate top-up; the customer receives one pack twice and Staoky pays twice.
2. **Only fall back before acceptance is possible** (for example, provider pre-validation rejects player ID or product before creating an order, or provider explicitly confirms order creation failed with no order/charge), or after the first provider terminal-reports a confirmed failure **and** no charge/refund issue remains (or the refund is documented/credited), depending on agreed product policy.
3. **Idempotency key differs by provider contract**: S2U reuses the same UUID safely and rejects duplicates (`409 DUPLICATE_ORDER`). G2Bulk `X-Idempotency-Key` only deduplicates within 30 minutes; retries after that window require status lookup by `order_id`/`order_uid` before any new attempt, otherwise a new key could create a second order. Prefer: on timeout, mark order `UNCERTAIN`/`REVIEW_REQUIRED` and reconcile (status + transactions) before retrying.
4. **Pending is not success and not failure.** Do not refund/re-deliver while provider status is pending/in_progress except under explicit timeout policy with human review.
5. **Fallback eligibility is per-order and persisted**, including provider used, attempt history and whether the first provider confirmed non-acceptance. Never silently re-route a retry; require an audited admin or deterministic rule.
6. **Provider refunds return to provider wallet (G2Bulk USD wallet; S2U Gold credit), not to Staoky's bank or customer's original payment method.** Customer refund is a separate Staoky decision and manual flow today.

### 5.2 G2Bulk errors and edge cases

| Condition / Error | Retry safe? | Refund expected? | Fallback safe? | Required action |
|---|---|---|---|---|
| `400` invalid params / insufficient balance (generic documented 400) | No, fix input/funding first | No order created / no charge | No (nothing to fall back as customer order not accepted; fix Staoky data) | Validate player/fields and wallet balance; surface actionable error; do not retry unchanged. |
| `401` unauthorized | No until key fixed | No charge | No | Alert ops; check key/IP restrictions; never log key; do not retry in loop. |
| `429` rate limited (`Retry-After`, `X-RateLimit-*` documented) | Yes after `Retry-After` with same idempotency key within window; otherwise check status first | No charge expected if rejected before creation | No if acceptance unknown | Back off per header; respect 1,000 req/10s key/IP limits and player validation 120/min; do not fan out to fallback. |
| Request timeout / network error after send (no response) | **Not automatically** — send status request with same idempotency/order reference if known; if order may exist, reconcile | Unknown until confirmed | **Never** | Mark `UNCERTAIN`; poll `GET /v1/games/orders/...` / list / transactions; keep idempotency key/order reference; manual review if still unknown beyond horizon. |
| `5xx` / internal error from G2Bulk | **Not automatically** — may have created order | Unknown until confirmed | **Never** | Treat as ambiguous; reconcile via independent status read and transactions before retry; use same idempotency key if within documented window and safe. |
| Order accepted, status `PENDING`/`PROCESSING` / `in_progress` | No new order; poll/webhook only | N/A (not failed yet) | No | Wait for terminal status; monitor ETA only as estimate; set timeout-based escalation, not auto-retry. |
| Order `COMPLETED` | No | No (delivered top-ups cannot be reversed per docs) | No | Mark delivered; if customer claims not received, support flow with order ID; G2Bulk says supported for undelivered/non-working gift cards and undelivered top-ups via support. |
| Order `FAILED` with `is_refunded` true / wallet credit visible | No re-order automatically unless policy says retry as new order with audit | DOCUMENTED: full amount auto-returned to G2Bulk wallet; actual timing UNKNOWN | Only if first order confirmed failed/refunded **and** provider accepted no delivery; avoid duplicate if refund pending | Verify status and transactions; reconcile wallet ledger; if refund not visible beyond expected window, open support ticket with order ID. |
| Order `FAILED`, `is_refunded` false/unknown, refund not yet visible | No | Expected per docs, but timing/visibility UNKNOWN | **Never** until confirmed not delivered/no active order | Poll status/list/transactions; mark refund pending; do not re-deliver; escalate to support after documented window. |
| Refund / reversal event | N/A | No top-up refund webhook documented | N/A | Detect via `GameOrder.is_refunded`, list summary `refunded`, transactions `add_balance` and wallet balance; reconcile matching. |
| Webhook not received / delayed | N/A (do not resend order) | N/A | N/A | Poll status (authoritative) and delivery logs; use `GET /v1/webhooks/deliveries` and resend endpoint if event exists; do not create duplicate order. |
| Webhook duplicate/retry | N/A | N/A | N/A | Deduplicate by `event_id`/`webhook-id` and payload/order state; handler makes replay no-op. |
| Invalid/unknown `game_code`/`catalogue_name`/`player_id`/server requirement (field quirks observed Phase 1) | No (fix mapping/fields) | No charge expected if validation rejects pre-order | No | Fix catalogue mapping and required fields (`server_id` etc.); don't auto-retry. |
| Account frozen / key disabled / balance held | No | Existing failed-order refunds may still be processed (unknown) | No | Ops alert; check account status/support; do not assume orders will process; no auto fallback for in-flight orders. |

### 5.3 S2U errors and edge cases (for comparison)

| Condition / Error | Retry safe? | Refund expected? | Fallback safe? | Required action |
|---|---|---|---|---|
| `409 DUPLICATE_ORDER` on create retry | Yes to resolve via `GET /orders/:id` (same UUID); do not generate a new UUID | N/A | No (existing order may proceed) | Read existing order; adopt result; never create another UUID. |
| `INVALID_API_KEY` (401) / `IP_NOT_ALLOWED` (403) | No until fixed | No order created | No | Fix credentials/IP allowlist; rotate key; never retry loop. |
| `MISSING_REQUIRED_FIELD` / `INVALID_UUID_FORMAT` / validation 400 | No, fix input | No charge if rejected before creation; verify response | No | Fix fields/UUID; validate requirements from catalog. |
| `ACCOUNT_FROZEN` (403) | No | Existing refunds may be held / unknown | No | Contact support; stop traffic; review account. |
| Network timeout / 5xx on create | Not with new UUID; retry with **same UUID** is idempotent per docs | Unknown until status read | **Never** if accepted/unknown | Reuse same UUID; poll `GET /orders/:id`; if `PENDING`, wait; mark uncertain if no result. |
| Order `pending` | No new order; poll/webhook | N/A | No | Poll within rate limits (3/60s per order), await webhook; terminal status authoritative. |
| Order `completed` | No | No refund for delivered top-up per policy | No | Deliver to customer; read per-unit status `sub_transactions`. |
| Order `partial` | No new order; review | Partial refund of undelivered units to Gold wallet | **No auto fallback** for ambiguous/delivered portion without review | Inspect `sub_transactions` and summary; record partial refund/review; current Staoky maps `partial` to `REVIEW_REQUIRED` and records full `order.totalMga` pending refund (incorrect for partial; needs fix). |
| Order `refunded` | No auto re-order without policy/audit | DOCUMENTED auto credit to Gold wallet (1 Gold = 1 USD); timing may depend on 2FA (documented usually moments with 2FA; without 2FA held until enabled) | Only after confirmed refund and no delivery, subject to policy | Record refund; verify Gold wallet/account; note credit non-withdrawable; customer refund is separate manual flow. |
| Webhook not received | N/A | N/A | N/A | Poll status; S2U retries only 30s then 1min (two more attempts) per docs — polling is essential; status endpoint authoritative. |
| Webhook signature invalid | N/A | N/A | N/A | Reject 401; never apply; verify raw body HMAC; check secret rotation. |
| S2U rate limits (3/60s per order, batch 50 IDs 2/60s, list 2/60s, account 60/60s) | Retry after backoff | N/A | N/A | Respect limits; backoff; avoid retry storms. |

### 5.4 Error classification requirements for Staoky

Map every provider error to an internal class before deciding action:

| Internal class | Examples | Automated behaviour |
|---|---|---|
| `REJECTED_BEFORE_ACCEPT` | validation 400, insufficient balance, auth failure, pre-order risk rejection | No order created; show error; optional provider fallback only if product policy permits and no charge/order exists. |
| `RATE_LIMITED` | 429 with Retry-After | Backoff and retry same request within provider idempotency window; otherwise reconcile. |
| `AMBIGUOUS` | timeout, network error, 5xx, unknown response after send | Mark `UNCERTAIN`/`REVIEW_REQUIRED`; reconcile status/transactions; **no auto fallback, no blind new-key retry**. |
| `PENDING` | accepted, processing | Poll/webhook only; track pending age; no duplicate submit. |
| `CONFIRMED_DELIVERED` | completed + supplied proof/status | Mark delivered; stop polling; keep audit. |
| `CONFIRMED_FAILED_NO_CHARGE` | failed/declined with explicit no charge/no order | Record; optionally allow policy-based fallback/retry with audit. |
| `CONFIRMED_FAILED_REFUND_PENDING` | failed, wallet refund expected/claimed but not confirmed | Record refund pending; poll transactions/status; no re-delivery. |
| `REFUNDED` | refund visible in wallet/transactions (or Gold credit) | Reconcile financial ledger; no re-delivery; manual customer refund flow. |
| `UNKNOWN_FINAL` | no terminal status after horizon | Escalate to support/manual review; never count as success; preserve all evidence. |

Current Staoky `SupplierError` already exposes `code`, `httpStatus`, `retryable`, `action`, `retryAfterSeconds`, `details`, `ambiguous`, and `delivery.service.ts` treats ambiguous/network/timeout as `UNCERTAIN`/`SUBMITTED` and polls before retry; terminal S2U errors go `REVIEW_REQUIRED`, retryable errors set `DELIVERY_FAILED` and cron retries same UUID. Those are good foundations, but they are S2U-specific and must be generalized with provider-specific idempotency and fallback rules; the existing automatic cron retry every 5 minutes must not be applied blindly to G2Bulk beyond its 30-minute idempotency window without status reconciliation.

### 5.5 Refund taxonomy (required distinctions)

| Refund type | G2Bulk | S2U | Staoky meaning |
|---|---|---|---|
| Automatic wallet reversal | DOCUMENTED for failed/unfulfillable orders: full amount to G2Bulk USD wallet, automatic | DOCUMENTED for eligible failures: Gold wallet credit (1 Gold = 1 USD), automatic after failure confirmation; may be held pending 2FA | Supplier-level credit, not customer refund. |
| Manual provider refund | Support ticket for undelivered/non-working items; outcome/timing UNKNOWN | Support may handle eligible cases; documented support window claims within 24h email / 3–5 business days; not guaranteed | Requires evidence and provider response; do not assume. |
| Order cancellation | No top-up cancel endpoint documented; G2Bulk may decline/cancel at discretion; general order status has `CANCELLED`/`cancelled` (never charged) | No merchant cancel endpoint documented; pending orders wait for provider outcome | Cancellation never confirmed by API for in-flight top-ups; treat as pending/unknown. |
| Refund to original payment method | Not documented; funds stay in G2Bulk wallet; crypto payments final per terms (S2U terms explicitly say crypto final; G2Bulk terms say sales generally final, refunds case-by-case if not delivered/defective) | Not documented; Gold credit only, non-withdrawable | Customer cash/EUR/MGA refund is entirely a Staoky decision and manual process; not provided by either provider. |

Financial reconciliation must record supplier refund as separate from customer refund; current `refunds` table records only customer-side `PENDING` rows, and `applySupplierOrder` on S2U `partial` records full order amount `REVIEW_REQUIRED`/pending refund (`refunds` status PENDING) without linking provider refund amounts. This needs schema/ledger work before automated G2Bulk use.

### 5.6 Duplicate top-up prevention controls

- Persist `provider`, `providerReference`/`order_uid`, idempotency key, request body hash and response status for every attempt.
- On retry, first read provider order status/list/transactions; only submit a new order after proof of non-acceptance/no delivery or terminal failure with no refund/order risk.
- Use G2Bulk `order_uid`/`order_id` stored alongside Staoky reference; G2Bulk order response returns order object; store immediately even before terminal status.
- Treat every timeout/5xx as potentially accepted; require reconciliation job and alert after threshold.
- Keep cron retry disabled/guarded for G2Bulk after the 30-minute idempotency window unless status confirms failure/no order; prefer manual admin approval for re-submission.
- Webhook handler idempotent on event ID/order state; order-state transitions monotonic (never move COMPLETED back to PENDING/FAILED; late failure after completion escalates REVIEW unless provider proves refund).

---

## 6. Webhook reliability and processing strategy

### 6.1 G2Bulk webhook contract (DOCUMENTED)

- Events for top-ups: `topup.completed`, `topup.failed`, POSTed to the order's `callback_url`.
- Delivery is usually within seconds; waits for HTTP 2xx (10s timeout); retries for about 3 days with schedule ~1m, 5m, 30m, 2h, 6h, 12h, then daily; same `event_id` and `webhook-id` on retries.
- Payload fields include `denom_id`, `event`, `event_id`, `game_code`, `game_name`, `message`, `order_id`, `order_uid`, `player_id`, `player_name`, `price`, `remark`, `server_id`, `status`, `timestamp`.
- Headers: `webhook-id`, `webhook-timestamp`, optional `webhook-signature: v1,<base64 HMAC-SHA256 over {id}.{timestamp}.{raw body}>`, `X-G2Bulk-Event`, `User-Agent`.
- Signature secret: `whsec_...` generated/rotated via API (`GET/POST /v1/webhooks/secret`), shown once; old secret stops immediately on rotation; base64-decode secret after prefix; Standard Webhooks format. Verify timestamp within 5 minutes to limit replay; signature may be optional in some cases per docs wording ("optional"), so handler must verify when present and decide policy (reject missing signature in production for authenticated callbacks; allow explicit test handling safely).
- Callback URL must be public http(s), no redirects/localhost/private/internal IPs.
- Delivery visibility: `GET /v1/webhooks/deliveries` lists attempts/status/payload, kept 30 days (90 days failed), filters `status=pending|delivered|failed|skipped`, `order_id`; `POST /v1/webhooks/deliveries/{id}/resend` resends same body/`event_id` with a fresh retry schedule; `POST /v1/webhooks/test` sends signed `ping` to a supplied URL.
- **Event coverage**: only `topup.completed` and `topup.failed` documented. **No refund/reversal event documented for top-ups.** Do not rely on webhook alone for refund detection.

### 6.2 S2U webhook contract (DOCUMENTED)

- Events: `order.completed` (a unit delivered; read `data.status`), `order.refunded` (unit refunded to wallet), `webhook.test`.
- Signature: `X-Shop2Topup-Signature: sha256=<hex HMAC-SHA256(raw body)>`.
- 10s timeout for 2xx; retries after 30s then 1min (two more attempts); each retry carries current state; status endpoint authoritative; key handler on `order_id` and make replay no-op; HTTPS required/private refused; secret rotation/test in panel.
- Refund event exists, unlike G2Bulk, but S2U retries are much shorter (~2 retries vs ~3 days), so polling remains essential.

### 6.3 Current Staoky webhook implementation (OBSERVED)

- Route `/webhooks/shop2topup` (`src/routes/webhooks.routes.ts`) accepts unsigned URL-validation probes with 2xx, verifies signed events, returns 400 on parse errors and 401 on bad signature via `AppError`.
- `shop2topup-webhook.service.ts` verifies HMAC-SHA256 raw body using `X-Shop2Topup-Signature`, dedupes by SHA-256 raw body against `webhookEvents` unique `(source, bodyHash)`, stores payload, matches order by `supplierOrderId` or `supplierReference`, creates missing `supplierTransactions`, maps status, applies via same `applySupplierOrder` as polling.
- `webhookEvents.source` enum only `SHOP2TOPUP`; no provider event ID column; no timestamp replay window (S2U docs don't require one but G2Bulk does 5 min); applied events pruned after 30 days; dedupe keyed on body hash, not `event_id`.

### 6.4 Required robust processing strategy for G2Bulk

1. **Verify raw body signature** before parsing: `v1,<base64 HMAC-SHA256(secret={base64-decoded whsec secret}, message="{webhook-id}.{webhook-timestamp}.{rawBody}")>`; compare constant-time; reject invalid signature (401) and timestamp outside ±5 min (or configurable window) to prevent replay. Support secret rotation by accepting current (and during grace, previous) secret; never store secret in logs. Handle unsigned URL validation ping with 2xx only if payload cannot mutate order state; treat all mutating events as requiring valid signature.
2. **Idempotency**: persist `provider`, `provider_event_id` (`event_id`/`webhook-id`), event type, raw body hash, order reference, payload, received timestamp with unique constraint on `(provider, provider_event_id)` (and fallback body hash). Return 2xx quickly after durable store; process synchronously/async idempotently. Duplicate delivery must be a no-op (do not re-apply refunds/events twice).
3. **Order matching**: match via stored `order_uid`/`order_id` (and internal reference if mirrored in payload/remark); cross-check with provider status endpoint before applying conflicting transitions. Unknown order → store event/quarantine and alert, do not drop.
4. **State machine**: validate allowed transitions; never downgrade `COMPLETED` to `PENDING`/`FAILED`; if a later failure/refund arrives after completion, mark `REVIEW_REQUIRED` with audit; treat `topup.failed` with `is_refunded`/message as failed → refund pending, not customer refund.
5. **Authoritative reconciliation**: webhook is a trigger, not sole truth. Poll `GET /v1/games/orders/{id}` / status endpoint, list, and `/v1/transactions` to confirm terminal status, `is_refunded`, and wallet credit. Reconcile regularly (cron/queue) for orders lacking terminal webhook within horizon (e.g. after 2 min, 15 min, 1h, 24h) and pending age alerts.
6. **Missing webhook recovery**: query `GET /v1/webhooks/deliveries?order_id=...` to inspect provider delivery status; use resend endpoint if provider shows failed/pending; if event missing entirely, rely on status polling and preserve evidence; never recreate order.
7. **Retry and acknowledgement**: return 2xx only after durable persistence; on internal failure return 5xx so provider retries per ~3-day schedule; ensure handler idempotent. Cap processing time under 10s provider timeout; use queue/background for slow work.
8. **Refund/reversal detection**: since no refund webhook exists for top-ups, scheduled polling of failed orders and transactions (`add_balance`, `balance_before/after`, `description`), plus export/list summary `refunded`, must detect refunds; store refund transaction IDs/amounts and link to order where possible; flag unmatched wallet credits for review.
9. **Monitoring**: track webhook receipt rate, verification failures, signature/timestamp rejections, duplicates, event-to-apply latency, missing-webhook count, age of non-terminal orders, provider delivery-log failures, resend usage.
10. **Testing**: only use `POST /v1/webhooks/test` signed ping and local unit tests with synthetic signed payloads; do not send fake production events or orders during investigation.

### 6.5 Proposed event/poll SLA logic (internal, not provider SLA)

- At submit: record request time, response, provider order IDs; subscribe webhook plus schedule poll.
- If no terminal after 60s: poll status (backoff respecting limits), log ETA as estimate only.
- If no terminal after 30–60 min: alert/review; check webhook deliveries and transactions; keep polling with backoff.
- If `FAILED`: verify `is_refunded`/transactions; track refund aging; support ticket after horizon.
- If provider status unreadable/auth fails: freeze new G2Bulk submissions, alert ops, preserve existing orders (no fallback for in-flight).
- Never auto-fallback at any point where first order could still deliver.

---

## 7. Financial risk and working capital

### 7.1 Documented mechanics

- **G2Bulk**: prepaid USD wallet funded via USDT on major networks; sender pays network fees; deposit credited after network confirmation; wrong network/old address may not arrive; wallet balance held in USD; orders debit wallet; failed/unfulfillable orders auto-return full amount to wallet. No minimum order documented; wholesale prices any quantity documented. No documented wallet funding fee; network fee on Staoky; FX USD/MGA exposure; refunds locked in G2Bulk wallet; no documented way to withdraw wallet to original payment method (support contact for issues). Prices/fees/promotions may change without notice per terms; orders may be cancelled/limited at discretion; terms updated 2026-12-11; no SLA; liability limited.
- **S2U**: prepaid USD balance; requires 2FA for API key/refunds; Gold refunds credited 1 Gold = 1 USD, non-withdrawable to crypto/cash; account balance reloads non-refundable/no withdrawals; prices USD; buyer pays network fees; crypto payments final/irreversible; delivery varies instant to 24h; support claims 24h email response/3–5 business days refunds (vendor claims).
- **Common risks**: pre-funded working capital locked at provider; failed-order refund delayed → cash locked; duplicate top-up → double cost; partial delivery/refund → partial credit only in provider wallet; FX risk on USD/MGA; USDT network fees; minimum funding/top-up friction (not documented as minimum for G2Bulk; do not invent); provider insolvency/account freeze risk.

### 7.2 Illustrative working-capital calculations (assumptions, not observed data)

Assumption: Staoky's daily G2Bulk spend = `D` USD; average time failed/refundable funds remain locked before wallet credit = `H` hours; fraction of daily spend affected = `f`. Locked working capital ≈ `D × (H/24) × f` (simple estimate; assumes steady state and uniform timing).

| Daily spend D | Locked hours H (100% affected) | Locked capital | 10% affected |
|---:|---:|---:|---:|
| $50 | 24h | $50 | $5 |
| $200 | 24h | $200 | $20 |
| $500 | 24h | $500 | $50 |
| $1,000 | 72h | $3,000 | $300 |
| $5,000 | 72h | $15,000 | $1,500 |

These are hypothetical; actual `H` and `f` are UNKNOWN until controlled tests/real data. Even modest daily volume locks liquidity if refunds take hours or days, and G2Bulk wallet balance is the only place funds return.

### 7.3 Margin sensitivity (illustrative)

Staoky pricing: `customer price MGA = costUsd × 4500 + 500` (`FX_USD_MGA=4500`, `TOPUP_MARGIN_MGA=500`). Staoky's share of customer price = `500 / (costUsd × 4500 + 500)`.

| Pack cost USD | Customer price MGA | Fixed margin | Margin share of price |
|---:|---:|---:|---:|
| $0.05 | 725 | 500 Ar | 69.0% |
| $0.91 | 4,595 | 500 Ar | 10.9% |
| $10 | 45,500 | 500 Ar | 1.10% |
| $50 | 225,500 | 500 Ar | 0.22% |
| $200 | 900,500 | 500 Ar | 0.056% |
| $500 | 2,250,500 | 500 Ar | 0.022% |

- Phase 1 pricing: G2Bulk cheaper on 237/244 matched pairs, median −7.6% (range −15.0% to +8.3%). On a $10 pack, −7.6% = $0.76 ≈ 3,420 Ar saved; this is ~6.8× the fixed 500 Ar margin and larger than the margin on expensive packs. But if Staoky keeps customer prices, savings become additional margin; if passed through, customer price falls.
- **Risk on high-value packs**: a single duplicate/failed/unrefunded $200 pack costs more than hundreds of small-order margins; absolute exposure matters more than percentage savings. Cap per-order value during G2Bulk pilot and require manual review for high-value packs.
- **FX/fees**: `FX_USD_MGA=4500` is a config assumption; USDT network fee and USDT/MGA spread are unquantified in this workspace; no provider funding fee documented for G2Bulk. Do not present 7.6% savings as net profit without funding/FX/refund-lock costs.
- **Secondary role capital sizing**: G2Bulk should hold only a small float sufficient for targeted fallback/catalog gap orders during pilot, not full primary volume; keep S2U primary float unchanged until G2Bulk reliability is measured. Exact target float requires approved pilot budget and observed refund/lock data.

### 7.4 Financial controls required

- Separate provider wallet ledgers (deposits, order debits, refund credits, fees) reconciled against `/v1/transactions` (G2Bulk) and S2U account; alert on mismatch.
- Daily reconciliation of failed orders vs wallet credits; refund aging report.
- Per-order and per-provider cost/margin snapshots already exist in `orders` (`cost`, `margin` snapshots) but need provider fees/FX attribution.
- Prevent duplicate orders via status reconciliation; cap per-order exposure; monitor wallet balance before submit; no auto top-up of provider wallet without approval.
- Customer refunds: never equate provider wallet credit with customer refund; keep manual approval/flow and evidence. Current `recordRefund` only inserts PENDING and admin `/orders/:id/refund` marks order REFUNDED without executing payment; docs `OPERATIONS.md` say refunds processed manually outside system.
- Terms/legal: provider terms allow price/fee changes without notice and discretionary rejection; no SLA/limited liability; keep provider balance minimal enough to limit counterparty risk while meeting volume.

---

## 8. Support, disputes and SLA

### 8.1 G2Bulk support (DOCUMENTED; response times UNKNOWN)

- Channels: email `support@g2bulk.com`, Telegram `t.me/g2b_com`, dashboard ticket for signed-in resellers (contact page also lists Telegram as support contact).
- Published support guidance: contact for undelivered/non-working gift cards or top-ups with order ID; do not share password/API key. Company registered in Hong Kong since 2024 per contact page.
- Dispute/evidence expectations: provide order ID (`order_id`/`order_uid`), player ID/server ID, denom/game, timestamps, status/message, transaction evidence; keep raw payloads and provider responses.
- **No published response time, resolution time, ticket SLA, escalation matrix, or contractual guarantee** found in reviewed docs/terms. Terms: orders may be declined/cancelled at discretion; sales generally final; refunds case-by-case only if not delivered/proven defective; unauthorized chargebacks may suspend account; liability limited; no SLA. Support response time is UNKNOWN and must be measured during controlled pilot (ticket creation to first/human/terminal response, resolution time).
- **Refund practical path**: automatic for failed/unfulfillable orders per docs (wallet credit), but if refund not reflected or delivered item non-working, support ticket is documented path; actual behavior/timing UNKNOWN.

### 8.2 S2U support (DOCUMENTED claims; response times UNOBSERVED)

- Channels: email `support@shop2topup.com`, Telegram `t.me/Shop2topup_support`, reseller page claims 24/7 human support via Telegram/email (vendor claim).
- Refund policy says support responds within 24 hours and eligible refunds processed within 3–5 business days; terms say email response within 48 hours for wrong code. These are vendor claims, not measured by Staoky. 2FA requirement can gate refund credit automatically; without 2FA refund held until 2FA enabled/unlocked (DOCUMENTED).
- Dispute evidence: order ID, sub-transaction IDs, player ID/requirements, vouchers (if any), timestamps, screenshots; delivered digital products generally no refunds except limited technical failure/wrong product cases, credit-only.

### 8.3 Support comparison and Staoky process gaps

| Dimension | G2Bulk | S2U | Staoky implication |
|---|---|---|---|
| Channels | Email, Telegram, dashboard ticket | Email, Telegram (claimed 24/7) | Both lack formal ticketing/API; track tickets manually with IDs and timestamps. |
| Published response time | None | Claims 24h email / 3–5 business days refunds / 48h terms for wrong code | Measure actual response times in pilot; do not promise customer ETA based on vendor claims. |
| SLA / contract | None published; terms heavy disclaimers | None explicit; terms disclaimers | No contractual SLA; design for delay, keep safety buffer, manual dispute playbook. |
| Refund credit timing | DOCUMENTED automatic wallet refund; actual timing UNKNOWN | DOCUMENTED Gold credit; may depend on 2FA; timing UNKNOWN | Both require reconciliation and customer-refund separation. |
| Escalation/chargebacks | Contact support; unauthorized chargebacks may suspend account | Contact support; crypto payments final | Never initiate chargeback without checking terms; preserve evidence. |

Current Staoky (`docs/OPERATIONS.md`, admin routes) has an S2U operational playbook (order retry/reconcile, manual refund recorded via admin outside system, supplier outage warning not to bulk refund without confirming non-delivery) but **no G2Bulk runbook, no ticket log, no dispute evidence checklist per provider, no automatic refund-marking to DONE**.

### 8.4 Precise questions to send G2Bulk (do not invent answers)

1. For game top-up orders (`/v1/games/.../order`), what exact conditions trigger automatic refund to the G2Bulk wallet, and how quickly is the wallet credited after order becomes `FAILED`? Is there any delay, manual review, or minimum amount?
2. Is there any way to cancel a `PENDING`/`PROCESSING` game top-up? If not, what should a reseller do if a player/order is stuck in `PROCESSING` beyond a target time?
3. Does `topup.failed` always imply the order was refunded or will be refunded (`is_refunded=true`)? Is there any failed state that is not refunded or is refunded partially?
4. Can a game top-up order be partially delivered? If yes, how is it represented in status, `is_refunded`, `message`, transactions, and webhook events?
5. Can you confirm that wallet refunds appear in `/v1/transactions` as `add_balance` and whether any field links a refund transaction to the original order (`order_id`/`order_uid`)? How should resellers reconcile refunds?
6. Is there any refund/reversal webhook event for top-ups? If not, what is the recommended reconciliation frequency/limits for `/v1/games/orders` and `/v1/transactions`?
7. For `X-Idempotency-Key`: what happens if the same key is reused after 30 minutes, or with a different request body within 30 minutes? What is the exact response/behavior for duplicate same-key requests? Is it safe to retry after timeout with the same key beyond 30 minutes, or should we always query status first?
8. What is the SLA/support response expectation for email, Telegram and dashboard tickets? What are escalation paths for stuck pending orders, undelivered completed orders, or missing wallet refunds? Can you provide a named escalation contact?
9. What are the exact webhook retry intervals and maximum duration in production, and is `webhook-signature` always present in production or optional? What should happen when signature header is absent? How long are rotated previous secrets valid (docs say old stops immediately — confirm)?
10. What are the current top-up success/failure/refund rates and typical delivery times by game/region (median/P90), if you can share aggregate statistics? (Vendor data, not substitute for our own measurements.)
11. Are there wallet funding fees, withdrawal options to original payment method/crypto, minimum funding/deposit thresholds, or account-inactivity fees? Can wallet balance be refunded/withdrawn, and under what conditions?
12. What are the account suspension/freeze conditions, and how are in-flight orders handled if an account is restricted?
13. Are prices/fees subject to change without notice affecting already-submitted orders? What is the price-lock window between catalogue read and order placement?
14. Is there a test/sandbox environment or test order mode beyond `/v1/webhooks/test`? Can we run a controlled small-value pilot with a restricted API key and agreed support contact?
15. What evidence do you require for an undelivered top-up dispute, and what is the standard resolution timeframe? For a delivered-but-customer-claims-not-received case, what proof (provider receipts/player name) can you supply?
16. For coverage gaps (Asphalt 9, eFootball, Tiles Survive, Deadly Dudes, Roblox) and known API inconsistencies observed in Phase 1 (e.g. `fields` 404 for `freefire_cis`/`wild_rift_my`, `servers` 403 for `mlbb`, `catalogues: null` games, `checkPlayerId` schema), are these known/temporary, and what is the correct mapping/validation flow?
17. Are there rate-limit differences per endpoint, especially player validation (documented 120/min per IP) and order listing/export; what are recommended polling intervals and burst limits for reseller reconciliation?
18. Is there any contractual SLA, service-credit policy, data retention policy for order/webhook history, or status page/incident communication channel?

Do not send API keys or passwords in tickets/chat; use dashboard/documented support channels and existing secret workflow.

---

## 9. Staoky readiness and observability gaps

### 9.1 Current schema and code facts (OBSERVED)

| Item | Current state | Gap / risk for G2Bulk + reliability measurement |
|---|---|---|
| Provider model | Hard-coded S2U client/env (`S2U_BASE_URL`, `S2U_API_KEY`, `S2U_WEBHOOK_SECRET`, `S2U_TIMEOUT_MS`); no G2Bulk env/config names | Need provider abstraction/config and secret names; no provider selector on orders. |
| Orders schema | `supplierReference` UUID at creation; `supplierOrderId`, `supplierStatus`, `failureCode`, `failureMessage`, `attempts`, timestamps, snapshot costs/margins | No `provider` column/discriminator; no separate provider `order_uid` vs `order_id` fields (one `supplierOrderId` string may hold one but schema/contract should be explicit); no provider timestamps (`created_at/completed_at`) stored; no request-sent vs response-received timestamps. |
| `supplierTransactions` | statuses CREATING/PENDING/COMPLETED/REFUNDED/PARTIAL/FAILED/UNCERTAIN/REVIEW_REQUIRED, attempts, request/response payloads, error code/message, lastCheckedAt, timestamps | No provider field; attempts/retry history overwritten; no provider refund transaction link; partial refund amount mapping lacking. |
| `refunds` | One per order, amountMga, reason, status PENDING/DONE/REJECTED, processedAt, createdBy; `recordRefund` inserts PENDING only; admin refund marks order REFUNDED and writes audit/event, does not execute transfer | No supplier refund/reconciliation linkage; partial refunds currently record full `order.totalMga` for S2U `partial`; no automatic DONE; manual outside system per `OPERATIONS.md`. |
| `webhookEvents` | `source` enum only `SHOP2TOPUP`; unique `(source, bodyHash)`; stores event/status/payload/orderId; applied events pruned 30d | No G2BULK source; no provider event ID unique column; dedupe by body hash not event ID; no timestamp replay check (G2Bulk requires ±5 min); signature verification S2U-only. |
| `orderEvents` | Timeline with types incl. delivery status/failed/review/refund recorded, metadata, createdAt | Could support audit but no structured latency/metric fields; need provider transitions and event IDs in metadata. |
| `payments` | `providerTxRef` unique `(method, providerTxRef)`, `effectAppliedAt`, timestamps; late payment after expiry sets `REVIEW_REQUIRED` `PAYMENT_AFTER_EXPIRY` instead of delivering | Customer payment methods are separate from supplier wallets; no provider wallet deposit/funding ledger. |
| `gameProducts` | `supplierProductId` text (S2U sub_category_id); no provider-specific denom/code field | G2Bulk needs game code + `catalogue_name`/`denom_id` mapping per pack; current schema insufficient for dual-provider mapping. |
| Delivery service | S2U submit/reconcile; idempotent `supplierReference`; `SUBMITTING` CAS; `DUPLICATE_ORDER` adopts existing via `getOrder`; ambiguous/timeout → `UNCERTAIN`/`SUBMITTED` and polls before retry; terminal S2U errors → `REVIEW_REQUIRED`; retryable → `DELIVERY_FAILED`, cron retries every 5 min same UUID; stuck `SUBMITTING` >10 min → `SUBMITTED`; polling every 60s per order; `applySupplierOrder` maps completed→DELIVERED, refunded→REFUNDED, partial→REVIEW_REQUIRED; sets `submittedAt` on first result, `deliveredAt` on receipt, stores raw response/supplier order id | S2U-specific idempotency and cron behavior unsafe for G2Bulk beyond 30 min; no provider-accepted timestamp; no partial refund amount; no delivery latency; `submittedAt`/`deliveredAt` semantics not provider-time; retry loop can run 5 min without checking G2Bulk 30-min window over long outages. |
| Webhook service | S2U HMAC verification; unsigned probe 2xx; dedupe body hash; matches `supplierOrderId` or `supplierReference`; creates missing supplier tx; applies same function; prunes applied 30d | No G2Bulk Standard Webhooks HMAC/timestamp, no event ID dedupe, no missing-webhook delivery-log/resend handling, no replay window. |
| Admin API | `/overview` includes S2U supplier account/wallet; `/orders/:id/reconcile`; `/orders/:id/retry` only PAID/DELIVERY_FAILED same UUID; `/orders/:id/refund` records PENDING + marks REFUNDED; `/supplier-transactions`; `/supplier/account`; no provider selector/wallet G2Bulk | No dual-provider admin controls; retry not provider-aware; no G2Bulk wallet/ transactions view; refund flow separate from supplier credit. |
| Reporting | Dashboard counts by status; payment revenue; profit uses margin on `DELIVERED`/`SUBMITTED`/`PAID` (includes not-yet-delivered); failed/review/unmatched counts | Missing success-rate (with eligible/unknown/failed breakdown), delivery-time percentiles, acceptance→delivery, webhook latency, pending age, refund aging, provider comparison, duplicate-topup incidents. Profit metric includes undelivered orders and should not be treated as realized margin. |
| Ops docs | `docs/OPERATIONS.md` has manual refunds outside system, S2U playbook, warning not to bulk refund during supplier outage without confirming non-delivery | No G2Bulk runbook, no controlled pilot procedure, no support ticket log/dispute evidence template. |
| Secrets/env | No G2Bulk env config; keys missing in current env; `FIRECRAWL_API_KEY` present | Provision through existing secure secret workflow; never print; IP-pin key; keep separate webhook signing secret (`whsec_...`) and test/rotate. |

### 9.2 Minimum changes needed before any G2Bulk production traffic (for future work, not implemented now)

1. **Provider abstraction**: provider enum on orders/supplier transactions/webhooks; provider-specific clients, errors, status mapping, idempotency policy; keep S2U behavior intact.
2. **Schema extensions**: provider IDs (`providerOrderId`/`providerOrderUid`), provider timestamps (`providerAcceptedAt`, `providerCompletedAt`), request/response timestamps, attempt history append-only, provider wallet ledger/transaction table, provider refund links/amounts (support partial), webhook `eventId` + dedupe + timestamp window, product mapping for G2Bulk denom/catalogue name/game code.
3. **Routing**: default S2U; G2Bulk disabled/behind feature flag; no auto-fallback for ambiguous/in-flight; explicit per-order provider assignment; fallback only on confirmed pre-accept rejection or after terminal failure with clear policy and audit.
4. **Webhook handler**: G2Bulk Standard Webhooks verification, timestamp window, event ID idempotency, durable store/2xx fast, replay-safe state machine, delivery-log inspection/resend operator flow.
5. **Reconciliation/observability**: provider-agnostic poller/reconciler using authoritative status + transactions + wallet; dashboard metrics with formulas in §4; alerts for pending/uncertain/refund aging/webhook gaps/wallet mismatch; admin view.
6. **Tests**: unit tests for signature/timestamp/dedupe/state transitions and error mapping (synthetic fixtures; no real orders), plus controlled pilot after approvals.

### 9.3 Existing positive foundations

- Staoky already persists supplier reference and provider order ID, raw request/response payloads, error fields, order event timeline, payment idempotency (`providerTxRef` unique, `effectAppliedAt`), ambiguous/uncertain handling and reconcile/retry admin endpoints for S2U.
- Current webhook handler already verifies HMAC raw body and applies idempotent body dedupe for S2U; delivery service shares one `applySupplierOrder` path for webhook and polling, which is a good pattern to generalize.
- Phase 1 gives verified catalogue/pricing data and known API inconsistencies, so work can focus on reliability/contract gaps.

---

## 10. Recommendation, validation gates and next steps

### 10.1 Weighted decision assessment

| Criterion | Weight | G2Bulk evidence | S2U evidence | Impact on decision |
|---|---|---|---|---|
| Order success rate | Critical | UNKNOWN (no authenticated/real order data) | UNKNOWN (no authenticated/real order data) | Neither verified; blocks A and blocks live B until measured. |
| Refund reliability | Critical | DOCUMENTED auto wallet refund on failed/unfulfillable orders; actual timing UNKNOWN; no top-up cancel endpoint; funds stay in G2Bulk wallet | DOCUMENTED auto Gold wallet credit after failure; timing may depend on 2FA; non-withdrawable credit | Both have wallet-credit refund mechanics; G2Bulk timing and support behavior unverified. Keep S2U primary where already integrated and validated by current operation, but note S2U Gold/2FA friction must be monitored. |
| Game coverage | Critical | OBSERVED 71/76 games, 3,510 packs, 5 gaps | OBSERVED 72/76 public offers; 17 default pages with OutOfStock (19 incl. variants) in Phase 1 | G2Bulk adds coverage for some games/packs; justifies secondary role, not full migration. |
| Actual reseller pricing | Critical | OBSERVED cheaper on 237/244 matched pairs, median −7.6% (public prices; actual billed price needs account validation) | OBSERVED comparable base | Economic incentive is real but must be validated with authenticated pricing/order receipts and funding costs; margin fixed 500 Ar makes large-pack savings material. |
| Delivery speed | High | DOCUMENTED automatic/near-instant typically; ETA fields estimates only; actual UNKNOWN | DOCUMENTED delivery instant to 24h; actual UNKNOWN | Controlled test required; no measured median/P90/P95 for either. |
| Regional coverage | High | OBSERVED via public catalogues (Phase 1) incl. regional variants; some fields/servers quirks | OBSERVED public catalogues; default pages stock issues | Verify game/region mapping and player-field accuracy with player validation tests before enabling. |
| Catalog availability | High | OBSERVED 3,510 mapped packs; API inconsistencies (`fields` 404, `servers` 403, null catalogues, ETA unknown denom) | OBSERVED OutOfStock on default pages | Both need runtime stock/availability checks; do not cache blindly. |
| API stability | High | Public spec detailed; rate limits documented; authenticated behavior untested; top-up status limited | Current integrated API; existing client handles errors/idempotency; no G2Bulk-style cancellation; rate limits per order/list | S2U has working integration; G2Bulk needs client + error mapping tests. |
| Webhook reliability | High | DOCUMENTED good retry (~3 days), signing, delivery log/resend; no refund webhook; actual delivery rate UNKNOWN | DOCUMENTED shorter retries (30s + 1min, 2 more attempts), signed events incl. refund; actual rate UNKNOWN | G2Bulk's longer retries/logging are operationally better if verified; but polling/reconciliation still mandatory for both. |
| Support responsiveness | High | Channels documented; no SLA; actual response UNKNOWN | Claims 24/7 and 24h response/3–5 business days refunds; actual unobserved | Measure with pilot tickets; no contractual SLA either side. |
| Funding/wallet costs | Medium | USDT only documented, buyer pays network fees, USD wallet, refunds to wallet; no fee/minimum documented | Wallet USD/Gold, 2FA required, non-withdrawable Gold, buyer pays network fees, crypto final | Both carry liquidity/withdrawal/FX risk; keep secondary float small. |

**Conclusion**: On available evidence, the only recommendation that fits phase-1 coverage/pricing and the requirement not to overstate reliability is **B as a conditional target, with C as the current live state**. A full switch (A) would concentrate Critical criteria on UNKNOWN success/refund/delivery performance and weaker documented contract properties, so it is rejected now. Any G2Bulk production use must be gated by the validation plan and safety rules above.

### 10.2 Validation plan (to execute only after explicit approval and credentials)

1. **Pre-flight (no orders, no spend)**: confirm `G2BULK_API_KEY` configured securely, IP-restricted; verify `GET /v1/getMe` and wallet balance; review G2Bulk questions/answers; prepare isolated test environment and public HTTPS callback endpoint; prepare local synthetic webhook tests and G2Bulk signed `ping` test.
2. **Schema/mapping dry run**: map 2–3 representative games/packs from Staoky catalogue to G2Bulk `game_code`, `catalogue_name`/`denom_id`, required fields (`player_id`, `server_id`, `charname` if required); verify player validation behavior and error handling without creating orders where possible.
3. **Small-budget controlled orders**: authorized operator places small number of smallest-denomination test orders (choose representative games) with unique idempotency keys, recording all request/response/provider IDs/timestamps/webhook receipts/polls/transactions/refund timing. Do not use production customers; no real refunds requested unless a test order naturally fails.
4. **Failure/refund observation**: if natural failure occurs, measure failed→refund credit time in wallet transactions, verify `is_refunded`/summary, capture support ticket response times/evidence requests; do not trigger fraudulent/invalid tests outside provider terms.
5. **Idempotency/webhook resilience tests**: test duplicate same-key within 30 min, signed ping and delivery log; verify handler dedupe/timestamp/signature locally and in test endpoint; confirm polling recovers missing webhook.
6. **Metrics and report**: compute success/failure/unknown/refunded rates, delivery median/P90/P95/max, 1/5/10/30/60-min shares, acceptance→delivery, webhook latency/duplicates/missing, support response time, refund wallet timing, wallet reconciliation deltas. Update this report with actual measured values and sample size only after real data.
7. **Go/no-go criteria for secondary pilot**: no duplicate top-ups in tests; refund visible in wallet within agreed horizon; success rate/delivery time meet agreed threshold on sample (to be defined with user before pilot); webhook verification/dedupe tested; support path answers received; provider abstraction/ledger/observability implemented and reviewed; legal/terms risks accepted by owner.
8. **Rollout**: behind flag, only selected games/pack thresholds, low per-order cap, manual review above cap, S2U continues primary; monitor daily and disable G2Bulk immediately on duplicate/refund anomalies. No auto-fallback for ambiguous orders.

### 10.3 Immediate next steps (no code changes yet)

1. Provide/approve access to G2Bulk credentials through the existing secure secret workflow (do not paste key in chat) if the controlled validation plan is authorized; provide S2U key if historical/S2U comparison metrics are also desired.
2. Send the G2Bulk questions in §8.4 through the dashboard/email/Telegram support channel; record answers and timestamps.
3. Decide whether to implement the provider abstraction/observability prerequisite scope (separate task, after approval); until then keep production on current S2U-only flow (C).
4. Use Phase 1 report for catalogue/pricing context; link this reliability report from Phase 1 if useful.

### 10.4 Bottom line

- **Reliability of G2Bulk is NOT ESTABLISHED by public documentation.** The public contract is largely sensible (automatic wallet refund on failure, signed webhooks with ~3-day retries, delivery logs/resend, rich order/transaction APIs, no minimum documented, USDT funding), but actual success rate, delivery time, refund timing, support responsiveness and duplicate behavior are unmeasured and several critical details remain unknown (no top-up cancel endpoint, 30-minute idempotency window, no refund webhook, wallet-locked refunds, no SLA).
- **Do not migrate (A). Do not enable G2Bulk in production now.** Keep S2U live (C); treat B (S2U primary + G2Bulk targeted secondary) as the conditional target after the validation gates above are closed and the provider abstraction/safety/observability work is approved and implemented.
- **Never auto-fallback when an order may already be accepted**, and never count pending/unknown orders as success or convert provider wallet credits into assumed customer refunds.

---

## Appendix A — Evidence/UNKNOWN register

| Claim | Status | Evidence / note |
|---|---|---|
| G2Bulk covers 71/76 allowed games, 122 codes, 3,510 packs; missing 5 games | OBSERVED | Phase 1 public catalogue benchmark |
| G2Bulk cheaper on 237/244 priority pairs, median −7.6%, range −15.0% to +8.3% | OBSERVED | Phase 1 report (public prices) |
| G2Bulk game top-up statuses `PENDING/PROCESSING/COMPLETED/FAILED`; no top-up cancellation endpoint documented | DOCUMENTED | G2Bulk OpenAPI/order docs |
| G2Bulk failed/unfulfillable orders return full amount to G2Bulk wallet automatically | DOCUMENTED | G2Bulk delivery/refunds page, terms |
| G2Bulk actual wallet refund timing | UNKNOWN | Not observed; vendor question §8.4 Q1 |
| G2Bulk `X-Idempotency-Key` 30-minute dedupe window | DOCUMENTED | OpenAPI header + place order docs |
| G2Bulk webhooks `topup.completed`/`topup.failed`, Standard Webhooks HMAC, ~3-day retries, delivery log/resend | DOCUMENTED | G2Bulk webhook docs/OpenAPI |
| G2Bulk refund/reversal webhook for top-ups | Not documented | No such event in reviewed docs; verify Q6 |
| G2Bulk support channels email/Telegram/ticket; Hong Kong since 2024 | DOCUMENTED | Contact page/support docs |
| G2Bulk support response time/SLA | UNKNOWN | No published SLA/response time found |
| G2Bulk order success rate / delivery median/P90/P95 / failure-reason distribution | UNKNOWN | No authenticated data; requires controlled test |
| G2Bulk wallet funding fee/minimum/withdrawal mechanics | Mostly UNKNOWN | USDT-only, sender pays network fees, wallet USD, deposit after confirmation documented; fees/minimum/withdraw not documented (Q11) |
| S2U auto Gold refund (1 Gold = 1 USD), non-withdrawable, 2FA hold possibility | DOCUMENTED | S2U refund policy/FAQ |
| S2U webhook retries 30s + 1min (two more attempts); `order.refunded` event | DOCUMENTED | S2U API docs |
| S2U support claims 24h/3–5 business days; actual response times | DOCUMENTED claim / UNOBSERVED | S2U refund policy/reseller page/terms |
| Staoky has no G2Bulk client/env/provider abstraction/wallet ledger/event ID dedupe | OBSERVED | Repo code/schema inspection |
| Staoky refunds only recorded PENDING, manual outside system; partial S2U refund mapped to full order amount pending/review | OBSERVED | `delivery.service.ts`, `payments.service.ts`, `admin.routes.ts`, `OPERATIONS.md` |
| No production/authenticated historical metrics available in workspace | OBSERVED | Keys missing by name; dev DB demo fixtures only |
