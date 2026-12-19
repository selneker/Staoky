# Security

This document describes what is implemented, what is delegated to Cloudflare,
and the gaps to close before scaling.

## 1. Assets

| Asset | Impact if compromised |
| --- | --- |
| Shop2Topup API key | An attacker can spend the supplier wallet |
| Orange Money number + phone | Payments can be diverted / confirmed fraudulently |
| `MACRODROID_WEBHOOK_SECRET` | Forged payment confirmations → free top-ups |
| `S2U_WEBHOOK_SECRET` | Forged delivery status updates |
| `AUTH_PEPPER` | Offline verification of a stolen `auth_challenges` table |
| Owner mailbox (`ADMIN_EMAIL`) | Administrator impersonation through a magic link |
| Customer PII (email, phone) | Spam, phishing, account takeover |
| Admin access | Full business control (prices, refunds, confirmations) |

## 2. Authentication (passwordless)

There is no password anywhere: no password column, no hashing on the hot path,
no reset flow to attack.

### Customer and administrator challenges

- **Email OTP**: 6 digits from `crypto.getRandomValues` with rejection sampling
  (no modulo bias), 10-minute TTL, 5 attempts per challenge. On a wrong code the
  attempt counter is incremented and the row is closed when exhausted.
- **Magic link**: 32 random bytes, 15-minute TTL, single use, scoped to
  `CUSTOMER` or `ADMIN` so a customer link can never open the back-office.
- Only hashes are stored: `code_hash = HMAC-SHA256(AUTH_PEPPER,
  challengeId + ":" + code)` and `token_hash = SHA-256(token)`. A database leak
  alone cannot verify a code or replay a link.
- Single use is a CAS (`UPDATE … SET consumed_at = now WHERE consumed_at IS
  NULL`): two parallel verifications cannot both win.
- Requesting a new OTP closes the previous unconsumed one, so only the latest
  code works.
- The request endpoints answer `202 {status:"accepted"}` identically for known
  and unknown addresses, and a first verification creates the account: they
  cannot be used to enumerate customers. The admin request endpoint also
  answers 202 for any address, but only `ADMIN_EMAIL` receives a message.
- Per-address caps (5 challenges / 15 min, in Postgres) plus per-IP rate limits
  stop mail bombing.
- Codes and links are never logged and never returned in an API response;
  production refuses `MAIL_PROVIDER=console` (development-only transport).
- **Google OAuth 2.0** (optional, enabled only when `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET` are both set): authorization-code flow with a random
  state carried by a signed, HttpOnly, `SameSite=Lax` state cookie scoped to
  `/v1/auth/google` (10-minute TTL). The callback exchanges the code
  server-side with the client secret, never in the browser, then verifies the
  ID token locally against Google's JWKS: RS256 signature, issuer, audience =
  our client id, expiry and `email_verified === true`. Accounts link by Google
  `sub` first, then by verified e-mail; an account already bound to a different
  Google id is never re-linked, and suspended customers are refused. `returnTo`
  only accepts same-site relative paths, so the callback cannot become an open
  redirect. Client secret values never reach the redirect URL or logs.

### Sessions

- 32 random bytes in an `HttpOnly` cookie; the server stores only the SHA-256.
  `Secure` is forced in production and `SameSite=Lax` blocks cross-site use.
- Customer cookie `staoky_session` (30 days), admin cookie
  `staoky_admin_session` (7 days). Separate names and subject types: a customer
  session can never satisfy `requireAdmin`.
- Rotation (`POST /v1/auth/session/rotate`) issues a new value and invalidates
  the old one; logout and lost-device handling are immediate because the row is
  in the database.
- An administrator session is accepted only while its address equals the
  configured `ADMIN_EMAIL`: rotating `ADMIN_EMAIL` cuts the previous identity off
  on its next request, even if its `sessions` row still exists.
- Expired, revoked, or subject-mismatched rows are rejected on every request.

### Webhooks

- MacroDroid: shared secret in `x-sms-gateway-secret`, compared in constant
  time (SHA-256 then constant-time compare, so length leaks nothing).
  Optional IP allowlist (`MACRODROID_IP_ALLOWLIST`), enforced as soon as it is
  set. Optional freshness guard (`MACRODROID_REQUIRE_FRESHNESS=true`):
  the macro must then send `X-Sms-Timestamp: {system_time}` (Unix seconds) and
  the request is refused before the body is read unless
  `|now − timestamp| ≤ MACRODROID_FRESHNESS_TOLERANCE_SECONDS` (default 300).
  **This bounds the replay window; it is neither authentication nor proof that
  a request was never processed.** An exact replay is deduped by `external_id`,
  and the payment CAS stops a double confirmation, but a modified body with a
  fresh (or reused) timestamp is accepted. See
  `docs/security/STAOKY_SECURITY_REMEDIATION.md` §1.7.
  Both checks fail closed; a deployment with neither enabled logs
  `sms.webhook_weak_auth`. The secret is mandatory in production
  (`src/env.ts` refinement).
  *MacroDroid limits:* the HTTP Request action sets header params from magic
  text, so `{system_time}` is native; a stable egress IP is **not** available on
  mobile data (carrier NAT); HMAC needs the Java Code action (BeanShell +
  `javax.crypto.Mac`) and is not native. Freshness + the shared secret is the
  practical control; see `docs/security/STAOKY_SECURITY_REMEDIATION.md` §1.
- Shop2Topup: `X-Shop2Topup-Signature: sha256=<hex>` = HMAC-SHA256 of the **raw
  body** with `S2U_WEBHOOK_SECRET`, verified before parsing. A malformed or
  missing header is rejected. An unsigned request is answered as the URL probe
  and writes nothing. Order-state transitions only move an order out of
  `SUBMITTING`/`SUBMITTED`; an unpaid order can never be marked delivered.

## 3. Authorisation

- Customer routes are guarded at the mount point (`/me`, `/orders`), not by a
  wildcard middleware inside a sub-app — mounting a `use('*')` sub-app on `/`
  made Hono apply it to later routes; this was found by the integration tests
  and fixed.
- `POST /v1/player/verify` is public by design: browsing and the checkout
  journey check the player ID before sign-in. It is rate-limited per IP and,
  for an anonymous call, writes no `player_checks` row, so it stores no visitor
  data.
- Guest checkout is closed. `POST /v1/checkout/start` is only an alias of
  `POST /v1/auth/request`: it emails an OTP and creates no account, session or
  order. `POST /v1/checkout/complete` requires a customer session (cookie or
  bearer, with the same CSRF origin check as other cookie writes), ignores
  legacy `email`/`code` fields, accepts only the authenticated order payload,
  and bootstraps no account or session. Without an active membership it answers
  `200 {status:"membership_required"}` and writes no order.
- Every membership operation (`/v1/me*`, including checkout, trial, selection,
  cancel and `GET /v1/me/membership/pending-payment`) requires a customer
  session. The pending-payment endpoint derives the customer from the session
  only, ignores any customer identifier supplied in the query, and returns
  `Cache-Control: private, no-store`. Free activation also requires a session.
- Every order/payment read is scoped by `customer_id` from the session, never by
  an id in the body.
- Payment target metadata (`targetPlanId`, `targetPlanCode`, `mode`) and the
  recipient instruction snapshot are written server-side on the payment and
  never accepted from client input. Admin/SMS confirmations refuse an amount
  below the expected amount; subscription activation fails closed on malformed
  target metadata.
- Cookie-authenticated writes require an allowed `Origin`/`Referer`; a request
  with no origin is refused, so a third-party page cannot drive the API with a
  victim's cookie. Bearer clients (no cookie) are exempt by construction.
- The admin router is entirely behind `requireAdmin`; there is no public
  registration of administrators, and only `ADMIN_EMAIL` can obtain an admin
  session.
- Supplier credentials and webhook secrets are only read server-side; the
  public `GET /v1/payment-details` exposes the Orange Money number (needed by
  the payment screen) and nothing else.

## 4. Input validation and output

- Every request body/query is parsed with **Zod** (`parseJson`/`parseQuery`);
  unknown keys are ignored, sizes are bounded, UUIDs are checked.
- SQL is always parameterised through Drizzle; no string interpolation of user
  input into SQL.
- Error responses are a fixed envelope `{error:{code,message,requestId}}`; no
  stack traces or internal messages in production.
- Security headers on every response: `X-Content-Type-Options: nosniff`,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`,
  HSTS in production.
- CORS is an explicit allowlist (`CORS_ORIGINS`) with `credentials: true`; the
  response echoes the exact origin, never `*`. No wildcard in production.

## 5. Idempotency and double-spend protection

This is the highest-risk area, so it is enforced in depth:

| Risk | Control |
| --- | --- |
| Same payment confirmed twice | CAS `UPDATE payments SET status='CONFIRMED' WHERE status='PENDING'` |
| Effect applied twice (order paid twice) | `payments.effect_applied_at` + idempotent `applyPaymentEffect` |
| Subscription extended twice | `subscriptions.last_payment_id` unique index |
| Two delivery submissions | `orders.status` CAS + persisted `supplier_reference` reused as `order_id` |
| Unknown supplier outcome resubmitted | `UNCERTAIN`/`SUBMITTED` + reconcile before retry; `DUPLICATE_ORDER` adopted |
| Same SMS processed twice | unique `(provider, external_id)` |
| Duplicate order from a retrying client | optional `idempotencyKey` stored on the order; a different product, player ID, edition or normalized requirements is refused (`IDEMPOTENCY_MISMATCH`) |
| Pending subscription plan change activated prematurely or twice | target plan/mode frozen in `payments.metadata`; activation reads it and uses CAS on `subscriptions.last_payment_id` |
| Pending plan-change payment confirmed after rejection/cancellation | rejection/cancellation transitions the payment out of `PENDING`; confirmation CAS on `PENDING` rejects it |
| Manual/admin confirmation underpayment | expected amount checked before confirmation (`CONFLICT`) |
| Recovery shows changed recipient details | recipient snapshot frozen in `payments.metadata` at issue time; legacy fallback only when no snapshot |
| Multiple pending payments | partial unique index (one `PENDING` per order/subscription) |
| Malformed staged plan metadata | fails closed (`INVALID_TARGET_PLAN`); effect stays unapplied with `metadata.effectRefused` for manual review, excluded from cron retry |
| Trial abuse | CAS on `customers.trial_used_at` |
| OTP or magic link replayed | `consumed_at` CAS; a new challenge closes the previous one |
| Session replay after logout | `sessions.revoked_at` checked on every request |

## 6. Rate limiting

- In-memory fixed-window limiter per Worker isolate (`src/lib/rate-limit.ts`):
  auth request 10/10 min, verify 20/10 min, rotation 30/10 min, admin request
  5/15 min, checkout start 10/10 min, checkout complete 20/10 min, membership
  checkout 10/10 min, membership pending payment 60/5 min, player verification
  30/5 min, SMS webhook 120/min, order creation 20/10 min, admin 600/min. OTP
  attempts per challenge are capped in the database (5).
- This is a convenience layer only; isolate memory is not shared and resets on
  deploy. **Cloudflare WAF rate-limiting rules are the real control** (see
  `docs/DEPLOYMENT.md` §5), plus Bot Fight Mode. The exact rules are spelled out
  in `docs/security/STAOKY_SECURITY_REMEDIATION.md` §2.
- Optional distributed layer: when a `RATE_LIMIT_KV` KV namespace is bound (in
  `wrangler.jsonc`), `src/lib/rate-limit.ts` also enforces a fixed-window counter
  in KV. It is best-effort (KV is eventually consistent and the counter is not
  atomic) and the in-memory layer still applies; a KV error falls back to it.
- Optional hardening: Cloudflare Access (service token) in front of
  `/v1/admin`, so a stolen admin session is not enough from an unknown network.

## 7. Secrets management

- No secret in the repository, in `wrangler.jsonc`, or in logs.
- `.dev.vars`, `.env`, `.env.test` are git-ignored; only `*.example` files are
  committed (with placeholder values).
- Production secrets are Workers secrets (`wrangler secret put`), never vars.
- `src/env.ts` validates production settings at boot and refuses weak values.
  A production Worker refuses to start when `MAIL_PROVIDER=mailrelay` and
  `MAILRELAY_TOKEN` is missing or empty, so a misconfigured deploy fails loudly
  instead of silently dropping every sign-in email.
- Mailrelay calls are bounded by `MAIL_TIMEOUT_MS` (default 5 s): a hung
  provider is logged as a failure without the message body, OTP, magic link or
  token, and never blocks the request past that timeout.
- Logs mask customer emails (`ma***@domain`) and never print tokens, raw SMS,
  or supplier keys. The full SMS is stored in `payment_events.raw_payload` for
  matching/review, then redacted after the retention window.
- Rotate the MacroDroid and supplier webhook secrets if a phone is lost, and
  revoke the device's admin sessions (delete its `sessions` rows).
- `AUTH_PEPPER` rotates by invalidating every pending challenge: close them,
  change the value, deploy. Existing sessions are unaffected (they are hashed
  with SHA-256, not the pepper).

## 8. Data protection

- PII stored: email, optional phone/name, order history, SMS payloads
  (temporary).
- No passwords exist. Session and challenge secrets are stored only as hashes;
  challenges are deleted 7 days after expiry by the cron.
- `payment_events.raw_payload` is redacted by the cron after
  `PAYMENT_EVENT_RETENTION_DAYS` (30 default).
- Deletion requests: `customers.status = 'DELETED'` disables access; anonymise
  email/phone and keep only the accounting rows needed (amounts, dates,
  references) — implement this as a documented admin procedure, it is not
  automated.
- Database access is limited to the Neon project and the Worker secret; no
  shared credentials in the frontend.

## 9. Dependency and supply-chain posture

- Small runtime surface: `hono`, `zod`, `drizzle-orm`,
  `@neondatabase/serverless`, `@hono/swagger-ui`.
- Exact pins in `package.json`; `npm audit` and Dependabot/Renovate should run
  in CI. `overrides.rollup` is pinned to work around a broken tarball in the
  registry, not security-related.
- The bundle is ~280 KiB gzip; review any dependency that would multiply that.

## 10. Known gaps / next steps

1. **Distributed rate limiting.** The in-memory limiter is per isolate. If the
   free WAF tier is not enough, add Cloudflare's Rate Limiting rules (already
   the plan) or a Durable Object/KV counter for `/v1/auth/*`.
2. **Admin network restriction.** Put `/v1/admin` behind Cloudflare Access in
   production; today only the admin session + WAF apply.
3. **SMS authenticity.** A shared secret protects the webhook, but an attacker
   who obtains it can forge a payment SMS. The reference code + amount +
   dedupe limit the damage; keep the phone number and secret private, and
   reconcile against the Orange Money statement daily.
4. **No automated PII deletion.** Deletion is a manual procedure (§8).
5. **Email is a hard dependency.** A Mailrelay outage prevents new sign-ins.
   Monitor bounces and delivery, and keep an alternative transactional provider
   behind `MAIL_PROVIDER`.
6. **Observability.** Workers logs are enabled; add alerts (e.g. on
   `REVIEW_REQUIRED` count or cron failures) when the admin dashboard is live.
7. **Penetration test** before handling significant money: focus on the
   payment-matching rules and admin authorisation.
