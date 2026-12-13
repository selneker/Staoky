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
| `JWT_SECRET` | Session forgery for any customer or admin |
| `AUTH_ENCRYPTION_KEY` | Decrypt the stored TOTP secrets |
| Customer PII (email, phone) | Spam, phishing, account takeover |
| Admin access | Full business control (prices, refunds, confirmations) |

## 2. Authentication

### Customers and administrators

- Passwords hashed with **PBKDF2-HMAC-SHA256, 310 000 iterations**, 16-byte
  random salt, stored as `pbkdf2-sha256$iterations$salt$hash` (base64url).
  Verification is constant-time. Minimum length is enforced by
  `MIN_PASSWORD_LENGTH` (>= 8, default 10).
- Access tokens: **HS256 JWT**, 30 min (customer) / 2 h (admin), with `aud`
  (`customer` or `admin`), `typ=access`, `iss`, `jti`, `exp`. The audience is
  checked, so a customer token can never open `/v1/admin/*`.
- Refresh tokens: 32 random bytes, stored **only as SHA-256 hashes**, rotated
  on every refresh; reuse of an old token finds nothing. Revoked on logout or
  by deleting the session row.
- Admin 2FA: TOTP (SHA-1, 6 digits, 30 s, ±1 window) with a secret encrypted at
  rest using **AES-GCM** under `AUTH_ENCRYPTION_KEY`. TOTP is required on login
  once enabled.
- Email verification and password reset use single-use tokens (hashed in
  `auth_tokens`) with 24 h / 1 h TTLs. The reset request always answers 200, so
  it cannot be used to enumerate accounts.

### Webhooks

- MacroDroid: shared secret in `x-sms-gateway-secret`, compared in constant
  time (SHA-256 then constant-time compare, so length leaks nothing).
  Optional IP allowlist. The secret is mandatory in production
  (`src/env.ts` refinement).
- Shop2Topup: `X-Shop2Topup-Signature: sha256=<hex>` = HMAC-SHA256 of the **raw
  body** with `S2U_WEBHOOK_SECRET`, verified before parsing. A malformed or
  missing header is rejected.

## 3. Authorisation

- Customer routes are guarded at the mount point (`/me`, `/orders`, `/player`),
  not by a wildcard middleware inside a sub-app — mounting a `use('*')`
  sub-app on `/` made Hono apply it to later routes; this was found by the
  integration tests and fixed.
- Every order/payment read is scoped by `customer_id` from the token, never by
  an id in the body.
- The admin router is entirely behind `requireAdmin`; there is no public
  registration of administrators.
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
- CORS is an explicit allowlist (`CORS_ORIGINS`); no wildcard in production.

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
| Duplicate order from a retrying client | optional `idempotencyKey` stored on the order |
| Multiple pending payments | partial unique index (one `PENDING` per order/subscription) |
| Trial abuse | CAS on `customers.trial_used_at` |

## 6. Rate limiting

- In-memory fixed-window limiter per Worker isolate (`src/lib/rate-limit.ts`):
  auth 10/5 min, registration 5/10 min, SMS webhook 120/min, order creation
  20/5 min, admin 600/min.
- This is a convenience layer only; isolate memory is not shared and resets on
  deploy. **Cloudflare WAF rate-limiting rules are the real control** (see
  `docs/DEPLOYMENT.md` §5), plus Bot Fight Mode.
- Optional hardening: Cloudflare Access (service token) in front of
  `/v1/admin`, so a stolen admin JWT is not enough from an unknown network.

## 7. Secrets management

- No secret in the repository, in `wrangler.jsonc`, or in logs.
- `.dev.vars`, `.env`, `.env.test` are git-ignored; only `*.example` files are
  committed (with placeholder values).
- Production secrets are Workers secrets (`wrangler secret put`), never vars.
- `src/env.ts` validates production settings at boot and refuses weak values.
- Logs mask customer emails (`ma***@domain`) and never print tokens, raw SMS,
  or supplier keys. The full SMS is stored in `payment_events.raw_payload` for
  matching/review, then redacted after the retention window.
- Rotate the MacroDroid and supplier webhook secrets if a phone is lost, and
  delete the device's admin sessions.

## 8. Data protection

- PII stored: email, phone, name, order history, SMS payloads (temporary).
- Passwords are never stored in clear; tokens only as hashes; TOTP secrets
  encrypted.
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
   production; today only JWT + WAF apply.
3. **SMS authenticity.** A shared secret protects the webhook, but an attacker
   who obtains it can forge a payment SMS. The reference code + amount +
   dedupe limit the damage; keep the phone number and secret private, and
   reconcile against the Orange Money statement daily.
4. **No automated PII deletion.** Deletion is a manual procedure (§8).
5. **No CSRF concerns** (Bearer tokens, no cookies) but the frontend must store
   tokens safely (memory + refresh rotation, not localStorage if avoidable).
6. **Observability.** Workers logs are enabled; add alerts (e.g. on
   `REVIEW_REQUIRED` count or cron failures) when the admin dashboard is live.
7. **Penetration test** before handling significant money: focus on the
   payment-matching rules and admin authorisation.
