# Staoky — Pre-Beta Security Audit

| | |
|---|---|
| **Target** | Staoky platform (API Worker + `web-v3` storefront) |
| **Repository** | `/home/selnker/Projects/Staoky` @ `1d7eef8` (`feat/auth-google-otp`) |
| **Date** | 2026-12-17 |
| **Audit type** | Read-only static assessment (Phase 1). No application code changed. |
| **Scope** | Architecture, authentication, sessions, API, database, payments, supplier, frontend, infrastructure, dependencies, threat model |
| **Frameworks** | OWASP Top 10 (2021), OWASP API Security Top 10 (2023), OWASP ASVS 4.0 (L1/L2 lens) |
| **Reviewer** | Application security assessment performed with the OpenCode agent (open-code-review, secure-code-guardian, security-and-hardening skills) |

> This report is an evidence-based review of the code and configuration present in the
> repository. Controls that live outside the repository (Cloudflare WAF rules, zone
> settings, secret strength, DNS, Neon access controls) **could not be verified** and are
> marked as such. Nothing in this report is a claim that a control works because it exists
> in the code; each finding states what was checked and how.

---

## A. Executive summary

### Overall security posture

Staoky is a small, intentionally-scoped codebase (≈40 backend modules, ~5 runtime
dependencies) with a **genuinely strong security design for an early-stage product**.
The areas that usually sink mobile-money shops — password storage, session handling,
payment idempotency, and SQL injection — are handled correctly and, in several cases,
more rigorously than the market average:

- **Passwordless by construction.** No password column, no reset flow; OTPs and magic
  links are stored as keyed/SHA-256 hashes only, single-use is enforced by a compare-and-set.
- **Payment double-spend is defended in depth** (CAS on `payments.status`, `effect_applied_at`,
  `subscriptions.last_payment_id`, order-status CAS, a persisted supplier UUID reused as the
  supplier idempotency key, and unique constraints on SMS/ webhook dedup).
- **IDOR is structurally absent** on customer routes: every order/payment read is scoped by
  `customer_id` taken from the session, never from the request.
- **No secrets in the repository or its history**; `.env*`/`.dev.vars` are git-ignored, only
  placeholder `*.example` files are committed.
- **No SQL injection surface**: all queries go through Drizzle parameter binding; raw SQL uses
  bound parameters.

### Beta-launch readiness

**No confirmed Critical or High code vulnerability was found in the tested scope.** The
remaining risk is concentrated in **operational controls that cannot be proven from the
repository** and in **one structural trust assumption**: the two webhooks (payment SMS and
supplier delivery) are protected by *static shared secrets*, and the compensating control
(an IP allowlist) is **disabled by default** in the production configuration.

The storefront (`web-v3`) sends **no security headers of its own**; clickjacking protection
and CSP depend entirely on Cloudflare zone configuration that is not in the repository.

### Most important risks

1. The MacroDroid payment webhook is a static shared secret with **no IP allowlist configured
   in `wrangler.jsonc`**; disclosure of that one secret (or the phone) yields **free top-ups**.
2. Rate limiting is **in-memory per Worker isolate**; the auth and payment endpoints depend on
   Cloudflare WAF rules that are described as "the plan" and were not verifiable.
3. The `web-v3` storefront ships **no CSP, no `X-Frame-Options`, no HSTS, no
   `X-Content-Type-Options`** from the application; the sign-in page is framable if the zone
   does not add them.
4. CI runs **unit tests only**; the integration suite that actually exercises auth, CSRF,
   payment matching and admin authorization never runs before a production deploy.
5. **No automated PII deletion / data-subject workflow** (documented as manual).

---

## B. Architecture and attack surface

### Components reviewed

| Component | Location | Role |
|---|---|---|
| HTTP API | `src/app.ts`, `src/routes/*` (Hono 4, TypeScript strict) | Public, auth, customer, orders, checkout, reviews, webhooks, admin, docs |
| Edge runtime | `src/worker.ts`, `wrangler.jsonc` | `fetch` handler + 3 cron jobs (`*/5`, `0 3`, `0 */6`) |
| Data layer | `src/db/schema.ts`, `src/db/client.ts`, `drizzle/*.sql` | PostgreSQL on Neon, Drizzle ORM over the Neon HTTP driver |
| Auth | `src/services/auth.service.ts`, `src/services/google-auth.service.ts`, `src/middleware/app.ts` | Email OTP, magic link, Google OAuth, opaque cookie sessions |
| Payments | `src/services/payments.service.ts`, `sms-ingest.service.ts`, `src/integrations/sms/parser.ts` | Orange Money / MVola confirmation from forwarded SMS |
| Supplier | `src/integrations/s2u/*`, `src/services/delivery.service.ts`, `shop2topup-webhook.service.ts` | Shop2Topup v1 client, delivery, reconciliation, signed webhook |
| Storefront | `web-v3/` (Next 16 + React 19, OpenNext on Cloudflare) | Public site + client-side auth/account components |
| CI/CD | `.github/workflows/*` | `deploy-api`, `deploy-web-v3` (on push to `main`), manual `migrate` |

### Trust boundaries

```
   [ Browser / attacker ]                         UNTRUSTED
            │  HTTPS  (Origin, cookies, JSON)
            ▼
   ┌───────────────────────────────┐
   │  Cloudflare edge (WAF, TLS)    │  ← unverified, out of repo
   └───────────────┬───────────────┘
                   │
      ┌────────────┴─────────────┐
      ▼                          ▼
 [ API Worker ]            [ web-v3 Worker ]
      │                          │  NEXT_PUBLIC_API_URL (browser → API)
      │  DATABASE_URL (secret)   │
      ▼                          ▼
 [ Neon Postgres ]      [ static assets / RSC ]
      ▲
      │  signed webhooks (shared secrets)
 ┌────┴──────────────────────────────┐
 │ MacroDroid phone  |  Shop2Topup    │   ← supplier / device = trusted-but-fragile
 └───────────────────────────────────┘
```

| Boundary | Direction | Authentication |
|---|---|---|
| Internet → API | Inbound | Cookie session / Bearer token; Origin check for cookie writes |
| Internet → API webhooks | Inbound | `x-sms-gateway-secret` (MacroDroid) / `X-Shop2Topup-Signature` HMAC (Shop2Topup) |
| API → Neon | Outbound | Connection string secret |
| API → Shop2Topup | Outbound | `S2U_API_KEY` Bearer |
| API → Mailrelay / SendPulse / P2P.army / IGDB / Google | Outbound | API tokens / client secret |
| web-v3 (browser) → API | Cross-origin | `credentials: include`; CORS allowlist |

### External dependencies

Shop2Topup (supplier), Orange Money / MVola via MacroDroid SMS forwarding, Mailrelay &
SendPulse (email), P2P.army (FX), IGDB/Twitch (artwork), Google OAuth, Neon.

### Sensitive data flows

- **PII at rest:** customer email, optional phone/name, order history, temporary raw SMS
  bodies (`payment_events.raw_payload`, redacted after `PAYMENT_EVENT_RETENTION_DAYS`).
- **Secrets:** `AUTH_PEPPER`, `S2U_API_KEY`, `S2U_WEBHOOK_SECRET`,
  `MACRODROID_WEBHOOK_SECRET`, `MAILRELAY_TOKEN`, `GOOGLE_CLIENT_SECRET`,
  `DATABASE_URL`, `FX_API_KEY`, `IGDB_CLIENT_SECRET` — all read server-side only.
- **Never sent to the browser:** supplier keys, webhook secrets, OTP codes, magic-link
  tokens, session tokens (the cookie is `HttpOnly`).

---

## C. Vulnerability register

Severity legend: **Critical** > **High** > **Medium** > **Low** > **Informational**.
"Confidence" is about the *finding*, not the exploitability.

### VULN-001 — MacroDroid payment webhook is a static shared secret, IP allowlist disabled

| Field | Description |
|---|---|
| **ID** | VULN-001 |
| **Severity** | High |
| **Component** | SMS ingest / payments — `src/routes/webhooks.routes.ts`, `src/services/sms-ingest.service.ts` |
| **Evidence** | `src/routes/webhooks.routes.ts:30-47` (secret compare), `:39-41` (allowlist, empty ⇒ skipped); `wrangler.jsonc:24-42` production `vars` set no `MACRODROID_IP_ALLOWLIST`; matching logic `src/services/sms-ingest.service.ts:78-121`, `:211-255` |
| **Description** | Payment confirmation is driven by SMS text forwarded by a phone. The only authentication is a static shared secret in `x-sms-gateway-secret`. The optional `MACRODROID_IP_ALLOWLIST` is empty in production, so any source IP is accepted once the secret is known. The body is attacker-controlled: `sender` selects the operator, `message` carries the amount, payer phone and the payment reference. |
| **Attack scenario** | An attacker who obtains the secret (log leakage, stolen/rooted phone, insider) sends `POST /v1/webhooks/macrodroid` with `sender:"OrangeMoney"`, a `message` containing a target customer's `ST-XXXXXX` reference (printed on the payment screen) and an amount ≥ the expected one. `findPaymentMatch` resolves the reference, the amount check passes, `confirmPayment` CASes status to CONFIRMED, and delivery runs. Repeat per reference. |
| **Impact** | Direct financial loss: top-ups delivered without any real transfer. Automated and cheap once the secret is known. |
| **Reproduction** | Safe, non-destructive check: confirm `MACRODROID_IP_ALLOWLIST` is unset in the deployed Worker (`wrangler secret list` / dashboard) and that the secret is a long random value; review the phone's SMS-forwarding exposure. **Do not send live confirmation SMS.** |
| **Recommendation** | Configure `MACRODROID_IP_ALLOWLIST` to the phone's stable egress address(es); add a per-request HMAC with a timestamp+nonce over the body (not just a bearer secret) so a captured request cannot be replayed; rotate the secret; reconcile `payment_events` against the Orange Money statement daily; alert on any `payment.ingested` where no matching statement line exists. |
| **Confidence** | Confirmed (control is a static secret; allowlist empty in `wrangler.jsonc`). Impact depends on secret hygiene, which is not in the repo. |

### VULN-002 — In-memory, per-isolate rate limiting

| Field | Description |
|---|---|
| **ID** | VULN-002 |
| **Severity** | Medium |
| **Component** | Cross-cutting — `src/lib/rate-limit.ts`, `src/middleware/app.ts` |
| **Evidence** | `src/lib/rate-limit.ts:1-37` (`Map` inside a single isolate, cleared at `MAX_KEYS`); applied in `src/middleware/app.ts:179-197`; documented in `docs/SECURITY.md:138-149` |
| **Description** | Counters live in Worker isolate memory. Cloudflare may run many isolates and recycles them on deploy, so the effective limit is `configured × live isolates`, and a restart resets all counters. The doc states Cloudflare WAF rules are "the real control"; those rules are not in the repository and could not be verified. |
| **Attack scenario** | A distributed credential/OTP-guessing or mail-bombing attempt spreads requests across isolates/colos and exceeds the intended per-IP and per-email caps, throttling nothing at the edge. |
| **Impact** | Weakened brute-force and abuse resistance on `/v1/auth/*`, `/v1/checkout/*`, `/v1/player/verify`, `/v1/webhooks/*`. |
| **Reproduction** | Read-only: confirm whether Cloudflare Rate Limiting rules and Bot Fight Mode are actually configured for the zone (dashboard/WAF API). No traffic sent. |
| **Recommendation** | Confirm and document the Cloudflare WAF rate-limiting rules for `/v1/auth/*` and `/v1/webhooks/macrodroid`; or back the limiter with a KV/Durable Object counter for auth. Keep the in-memory layer as a per-isolate safety net. |
| **Confidence** | Confirmed (code). Impact "Likely" — depends on unverified edge config. |

### VULN-003 — Storefront sends no security headers (CSP, X-Frame-Options, HSTS, XCTO)

| Field | Description |
|---|---|
| **ID** | VULN-003 |
| **Severity** | Medium |
| **Component** | `web-v3` (public storefront) |
| **Evidence** | `web-v3/next.config.ts:1-9` declares only `reactStrictMode` and `outputFileTracingRoot` — no `headers()`; no `web-v3/middleware.ts` exists; contrast the API, which sets them in `src/middleware/app.ts:30-37` |
| **Description** | The Next.js app that serves `staoky.fondeo.store` — including the sign-in page and account UI — emits no `Content-Security-Policy`, `X-Frame-Options`, `Strict-Transport-Security`, `X-Content-Type-Options` or `Referrer-Policy` from the application. |
| **Attack scenario** | The sign-in page can be embedded in an attacker iframe (UI redressing) and there is no CSP to blunt injected-script/inline-script abuse. |
| **Impact** | Clickjacking of authentication, weakened XSS defence-in-depth, protocol-downgrade risk if the zone does not set HSTS. |
| **Reproduction** | `curl -sI https://staoky.fondeo.store/sign-in` (read-only) and check for the headers. Not executed here (no network to production from the audit environment). |
| **Recommendation** | Add a `headers()` block (or a Cloudflare rule) with at minimum `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`, and a staged CSP (`default-src 'self'`). Note the theme bootstrap in `web-v3/app/layout.tsx:44-54` is an inline script and will need a nonce or hash under a strict CSP. |
| **Confidence** | Confirmed that the repo sets none; **Needs verification** that the Cloudflare zone adds them. |

### VULN-004 — Supplier webhook secret is static; a leak corrupts order state

| Field | Description |
|---|---|
| **ID** | VULN-004 |
| **Severity** | Medium |
| **Component** | Delivery / supplier — `src/routes/webhooks.routes.ts`, `src/services/shop2topup-webhook.service.ts` |
| **Evidence** | `src/routes/webhooks.routes.ts:74-121`; `src/services/shop2topup-webhook.service.ts:12-18` (HMAC-SHA256 over raw body, constant-time compare), `:92-104` (`applySupplierOrder`) |
| **Description** | Delivery status is accepted from a signed webhook. The signature is sound (HMAC over the raw bytes, constant-time compare, `sha256=` prefix, dedup on `(source, bodyHash)`). However, a leaked `S2U_WEBHOOK_SECRET` lets an attacker set an order to `completed`, `refunded` or `partial` at will, and the payload has no timestamp/anti-replay beyond body hashing of identical bodies. |
| **Attack scenario** | With the secret, POST a signed `order.completed` for an arbitrary known `order_id`/`supplierReference`, marking an undelivered order DELIVERED (or REFUNDED, creating a refund row). |
| **Impact** | Order-state integrity and refund liability; customer may not receive the pack while the system records success. |
| **Reproduction** | Read-only: verify the secret is a long random value and that it is only stored as a Worker secret. No signed webhook sent. |
| **Recommendation** | Prefer verifying delivery by polling `GET /orders/:id` with the supplier API key as the source of truth, and treat the webhook as a hint; add a timestamped/replay-resistant signature if the supplier protocol allows; alert on supplier status changes that do not match a polled status. |
| **Confidence** | Confirmed (control is a static secret with order-state authority). Impact "Likely". |

### VULN-005 — CI deploys with unit tests only; integration suite never gates production

| Field | Description |
|---|---|
| **ID** | VULN-005 |
| **Severity** | Medium |
| **Component** | CI/CD — `.github/workflows/deploy-api.yml`, `deploy-web-v3.yml` |
| **Evidence** | `deploy-api.yml:34-38` runs `npm ci`, `typecheck`, `test:unit`, `build`; `deploy-web-v3.yml:33-35` runs `typecheck`, `test` (web-v3 unit). The integration suite (`test/integration/*`) that exercises auth, CSRF, OTP replay/limits, payment matching, late payments and admin authorization is **not** invoked. |
| **Description** | The tests that actually protect the money paths do not run before a merge to `main` triggers a production deploy. A regression in `verifyOtp`, `assertSafeOrigin`, `findPaymentMatch` or `requireAdmin` would pass CI. |
| **Attack scenario** | Not an attacker-driven exploit; it is a change-management risk that lets a security regression reach production undetected. |
| **Impact** | Erosion of the strongest existing controls; delayed detection. |
| **Reproduction** | Read the workflow files. Confirmed by inspection. |
| **Recommendation** | Run `test:integration` against an ephemeral Neon branch in a `pull_request` workflow (gate the merge, not the push); add `npm audit --omit=dev` and a secret-scanning step. |
| **Confidence** | Confirmed. |

### VULN-006 — No CSP on the Swagger UI / docs surface

| Field | Description |
|---|---|
| **ID** | VULN-006 |
| **Severity** | Low |
| **Component** | API docs — `src/routes/docs.routes.ts`, `src/openapi.ts` |
| **Evidence** | `src/routes/docs.routes.ts:9-15`; gated by `docsEnabled` (`src/env.ts:363`), which is `false` in production via `ENABLE_API_DOCS=false` (`wrangler.jsonc:40`) |
| **Description** | When docs are enabled (development, or if someone flips the flag), the HTML Swagger UI is served without a CSP. |
| **Attack scenario** | Low: docs are off in production. If re-enabled, a lax CSP weakens defence-in-depth on a page that renders the full API surface. |
| **Impact** | Minimal while docs stay disabled. |
| **Reproduction** | `GET /docs` in a non-production env. |
| **Recommendation** | Keep docs disabled in production (already the case) and add a strict CSP for any HTML surface the Worker serves. |
| **Confidence** | Confirmed. |

### VULN-007 — `CORS_ORIGINS=*` would be honoured with credentials

| Field | Description |
|---|---|
| **ID** | VULN-007 |
| **Severity** | Low |
| **Component** | CORS — `src/app.ts` |
| **Evidence** | `src/app.ts:26-41` — when `corsOrigins.includes('*')`, the handler returns the request `origin`; with `credentials: true` this reflects any origin. Production `CORS_ORIGINS` is a single explicit origin (`wrangler.jsonc:33`), so the branch is not taken today. |
| **Description** | A wildcard configuration silently degrades to "reflect any origin with credentials", which is the classic credentialed-CORS misconfiguration. It is a footgun rather than a live bug. |
| **Attack scenario** | If an operator sets `CORS_ORIGINS=*`, any website can make credentialed calls against the API with a victim's cookie (further gated by the `Origin` check on cookie writes, but public reads would leak). |
| **Impact** | Depends on future configuration. |
| **Reproduction** | Inspect config. Confirmed by code path. |
| **Recommendation** | Remove the `'*'` branch, or make the env validator reject `CORS_ORIGINS` containing `*` when credentials are enabled. |
| **Confidence** | Confirmed (code), Needs verification (not configured). |

### VULN-008 — Logout and session rotation read the cookie without the Origin CSRF check

| Field | Description |
|---|---|
| **ID** | VULN-008 |
| **Severity** | Low |
| **Component** | Auth — `src/routes/auth.routes.ts` vs `src/middleware/app.ts` |
| **Evidence** | `src/routes/auth.routes.ts:219-225` (`/session/rotate`) and `:228-240` (`/logout`) call `readSession` directly; the `assertSafeOrigin` check (`src/middleware/app.ts:122-131`) only runs inside `requireCustomer`/`requireAdmin` (`:133-151`). |
| **Description** | Cookie-authenticated writes to `/me` and `/admin` require an allowed `Origin`/`Referer`. Logout and rotation do not. Cross-site requests are already blocked by `SameSite=Lax`, and the API is same-site with the storefront, so a truly foreign origin cannot send the cookie — the residual exposure is a same-site (sibling subdomain) attacker. |
| **Attack scenario** | A page on another `fondeo.store` subdomain could force logout (denial of convenience) or rotate the victim's session. No credential theft. |
| **Impact** | Low: logout/rotate only; recoverable by signing in again. |
| **Reproduction** | Source review (`assertSafeOrigin` call sites). |
| **Recommendation** | Apply the same Origin check to every cookie-reading endpoint, or centralise it in `readSession` for cookie-derived tokens. |
| **Confidence** | Confirmed. |

### VULN-009 — `GET /v1/auth/session` lacks `Cache-Control: private, no-store`

| Field | Description |
|---|---|
| **ID** | VULN-009 |
| **Severity** | Low |
| **Component** | Auth — `src/routes/auth.routes.ts` |
| **Evidence** | `src/routes/auth.routes.ts:199-216` returns identity; it sets no cache header, unlike `requireCustomer`/`requireAdmin` (`src/middleware/app.ts:139,149`) and `/v1/me/review-invite` (`src/routes/reviews.routes.ts:33`). |
| **Description** | An authenticated identity response is returned without an explicit private/no-store directive. Cloudflare does not cache Worker responses unless told to, so practical exposure is low, but the header hygiene is inconsistent. |
| **Attack scenario** | A misconfigured intermediary cache stores and serves the identity response. |
| **Impact** | Low. |
| **Reproduction** | Inspect the handler. |
| **Recommendation** | Add `c.header('Cache-Control', 'private, no-store')` to `/v1/auth/session`. |
| **Confidence** | Confirmed. |

### VULN-010 — Admin API exposed to the internet with only session + WAF

| Field | Description |
|---|---|
| **ID** | VULN-010 |
| **Severity** | Low |
| **Component** | Admin surface — `src/app.ts`, `src/routes/admin.routes.ts` |
| **Evidence** | `src/app.ts:77`, `src/routes/admin.routes.ts:36-37` (`requireAdmin` + in-memory limiter); acknowledged in `docs/SECURITY.md:199-203` |
| **Description** | The back-office is reachable from any network with a valid admin cookie. Authorisation itself is solid (single `ADMIN_EMAIL`, subject-scoped sessions, re-check on every request at `src/services/auth.service.ts:435-449`), but there is no network restriction. |
| **Attack scenario** | A stolen admin session token is usable from anywhere. |
| **Impact** | Full business control if an admin session leaks. |
| **Reproduction** | Read-only: confirm whether Cloudflare Access / mTLS is configured for `/v1/admin`. |
| **Recommendation** | Put `/v1/admin` behind Cloudflare Access (service token or identity) in production. |
| **Confidence** | Confirmed (design), Needs verification (edge config). |

### VULN-011 — Manual-only PII deletion; no automated data-subject workflow

| Field | Description |
|---|---|
| **ID** | VULN-011 |
| **Severity** | Low |
| **Component** | Data protection — `docs/SECURITY.md`, `src/db/schema.ts` |
| **Evidence** | `docs/SECURITY.md:173-186` and `:208` (deletion is a documented manual procedure); no code path sets `customers.status='DELETED'` or anonymises PII |
| **Description** | There is no automated export/delete path. `payment_events.raw_payload` is redacted by cron, and auth artefacts are pruned, but customer email/phone/name have no erasure routine. |
| **Attack scenario** | Not an attacker path; a compliance/privacy gap. |
| **Impact** | Inability to honour a GDPR-style erasure request reliably across backups and derived rows. |
| **Reproduction** | Source review + schema inspection. |
| **Recommendation** | Design retention and a deletion routine that anonymises `customers` while preserving minimal accounting rows, and document a per-request procedure with a verifiable end state. |
| **Confidence** | Confirmed. |

### VULN-012 — Development dependency advisories present (production deps clean)

| Field | Description |
|---|---|
| **ID** | VULN-012 |
| **Severity** | Low |
| **Component** | Supply chain — `package.json`, `package-lock.json` |
| **Evidence** | `npm audit --omit=dev` → **0 vulnerabilities** (both root and `web-v3`). `npm audit` (all) → 7 advisories: 2 **critical** (`vitest`, `tinypool`), 5 moderate (`@esbuild-kit/*`, `drizzle-kit`, `esbuild`, `@vitest/mocker`), all under `devDependencies` (`package.json:36-43`). |
| **Description** | Advisories affect build/test tooling only; none is in the shipped Worker bundle. Fix for the critical pair is `vitest@3.2.7` (below the pinned `3.2.4`? — it is a minor bump, non-breaking per audit's `isSemVerMajor:false`); `drizzle-kit` fix is a major downgrade-shaped change and should be reviewed, not forced. |
| **Attack scenario** | A malicious/compromised dev dependency could run install scripts or affect build output. |
| **Impact** | Low for the running product; relevant to the build pipeline. |
| **Reproduction** | `npm audit` and `npm audit --omit=dev` (executed, read-only). |
| **Recommendation** | Add `npm audit --omit=dev` to CI; upgrade `vitest` deliberately; triage the `drizzle-kit`/`esbuild` chain by reachability before changing it. Do not auto-apply `npm audit fix --force`. |
| **Confidence** | Confirmed (executed). |

### VULN-013 — OAuth provider endpoints are environment-overridable

| Field | Description |
|---|---|
| **ID** | VULN-013 |
| **Severity** | Informational |
| **Component** | Google OAuth — `src/env.ts`, `src/services/google-auth.service.ts` |
| **Evidence** | `src/env.ts:64-68` (`GOOGLE_AUTHORIZE_URL`, `GOOGLE_TOKEN_URL`, `GOOGLE_JWKS_URL`, optional); defaults in `src/services/google-auth.service.ts:11-13` |
| **Description** | ID-token validation is performed locally against a JWKS fetched from `GOOGLE_JWKS_URL`. The override exists for the E2E mock. If a deployment is misconfigured to point `GOOGLE_JWKS_URL`/`GOOGLE_TOKEN_URL` at a hostile host while a public `GOOGLE_CLIENT_ID` is known, forged ID tokens could be accepted. The override is operator-controlled (env/secret), not attacker-controlled. |
| **Attack scenario** | Requires the ability to set Worker env vars/secrets. |
| **Impact** | Account takeover if misconfigured. |
| **Reproduction** | Source review. |
| **Recommendation** | In production, ignore the provider-URL overrides (only honour them when `ENVIRONMENT !== 'production'`), or add a boot-time check that rejects non-Google hosts in production. |
| **Confidence** | Confirmed (as a footgun). |

### VULN-014 — OTP/magic-link guards are per-challenge and per-IP, not per-account

| Field | Description |
|---|---|
| **ID** | VULN-014 |
| **Severity** | Informational |
| **Component** | Auth — `src/services/auth.service.ts`, `src/routes/auth.routes.ts` |
| **Evidence** | Per-challenge attempts `src/services/auth.service.ts:203-225`; per-email challenge cap `:99-108`; per-IP verify limit `src/routes/auth.routes.ts:57` (20 / 10 min) |
| **Description** | There is no per-account lockout, and requesting a fresh challenge resets the attempt counter. A 6-digit code (10^6) with a 20-attempt/10-min IP budget and a 5-challenge/15-min email budget makes brute force impractical, and single-use/expiry are enforced by CAS — so this is acceptable, but it is worth a deliberate note. |
| **Attack scenario** | Sustained guessing within the caps. |
| **Impact** | Negligible at the configured limits (≈10^-4 success probability per day per IP against one account). |
| **Reproduction** | Source review. |
| **Recommendation** | Optionally track failed verifications per email in the DB and add a soft lockout on repeated failures. |
| **Confidence** | Confirmed. |

### VULN-015 — Storefront API base falls back to localhost

| Field | Description |
|---|---|
| **ID** | VULN-015 |
| **Severity** | Informational |
| **Component** | `web-v3/lib/api.ts` |
| **Evidence** | `web-v3/lib/api.ts:6` — `NEXT_PUBLIC_API_URL ?? 'http://localhost:8787'` |
| **Description** | If the build environment omits `NEXT_PUBLIC_API_URL`, the production bundle points the browser at `http://localhost:8787`. `deploy-web-v3.yml:39` sets it, so the risk is a misconfigured local/manual deploy. |
| **Attack scenario** | None directly; availability/UX breakage. |
| **Impact** | Broken checkout if mis-built. |
| **Reproduction** | Source review. |
| **Recommendation** | Fail the build when `NEXT_PUBLIC_API_URL` is missing outside development. |
| **Confidence** | Confirmed. |

### VULN-016 — Account-state timing oracle in challenge creation

| Field | Description |
|---|---|
| **ID** | VULN-016 |
| **Severity** | Informational |
| **Component** | Auth — `src/services/auth.service.ts` |
| **Evidence** | `src/services/auth.service.ts:86-97` (admin non-owner early return) and `:110-117` (non-ACTIVE customer early return) short-circuit before the DB/mail work |
| **Description** | The *response* is identical for all cases (202), but the early-return paths do less work, so response time can reveal (a) whether an address is the administrator and (b) whether an account is suspended/deleted. |
| **Attack scenario** | Statistical timing analysis to learn the admin address or account status. |
| **Impact** | Low: the admin address is also published as a contact, and account status is not otherwise secret. |
| **Reproduction** | Not measured live (no production traffic sent). |
| **Recommendation** | Perform the throttle/DB lookups unconditionally before returning, so all paths do comparable work. |
| **Confidence** | Likely (code structure), Needs verification (timing). |

---

## D. Security scorecard

**Methodology.** Each area is scored 0–5 where the score reflects *verified*
implementation quality, not intent. A control that exists in code but was not provable
from the repository (edge config, secret strength, live behaviour) caps the area at 4.
A control that is absent or unverified *and* has a plausible business impact caps it at 3.
No compliance certification is implied; this is an internal engineering judgement.

| Area | Score | Rationale |
|---|---|---|
| Authentication | **4.5 / 5** | Passwordless design is excellent: keyed OTP hashing, single-use CAS, attempt caps, magic-link scoping, constant-time compares, correct Google ID-token validation (RS256 via JWKS, iss/aud/exp/`email_verified`, `sub`-then-verified-email linking, no re-link of a bound account). Docked for the timing oracle (VULN-016) and per-account lockout absence. |
| Authorisation | **4.5 / 5** | Customer routes mounted at guard points; every order/payment scoped by session `customer_id`; admin router fully behind `requireAdmin` with `ADMIN_EMAIL` re-binding. Docked for unverified network restriction on `/v1/admin`. |
| API security | **4 / 5** | Zod on every body/query, strict error envelope without stack traces, explicit CORS allowlist, 404/405 handlers. Docked for the CORS `*` footgun and no per-area CSP. |
| Database & data protection | **4 / 5** | Parameterised Drizzle everywhere, strong unique/partial-unique constraints and CAS patterns, no secrets in history. Docked for manual-only PII deletion. |
| Payments & financial integrity | **4 / 5** | Idempotency is genuinely defence-in-depth (CAS, effect flag, `last_payment_id`, order CAS, persisted supplier UUID, webhook/SMS dedup). Docked for the static SMS webhook secret with the IP allowlist off and the resulting forge risk if leaked. |
| Supplier integrations | **4 / 5** | Sound client (timeouts, ambiguity handling, `DUPLICATE_ORDER` adoption, response validation, no blind resend). Docked for static webhook-secret authority over order state. |
| Frontend security | **3 / 5** | No tokens in storage, HttpOnly cookie sessions, no unsafe HTML with user data, minimal `NEXT_PUBLIC_` surface. Docked for zero application security headers. |
| Infrastructure & deployment | **3.5 / 5** | Secrets via GitHub/Worker secrets, git-ignored env, manual confirmed migrations, no source maps in git. Docked for unit-only CI gate and unverified WAF/Access. |
| Dependencies & supply chain | **4 / 5** | Tiny runtime surface, exact pins, production deps clean. Docked for dev advisories and no audit/SAST/gitleaks gate in CI. |

**Weighted overall (unweighted mean): ≈ 4.0 / 5.** This reflects a well-built system
whose residual risk is operational rather than code-level.

---

## E. Remediation roadmap

### 1. Critical — must fix before beta
*None identified in the tested scope.* (This is a deliberate, evidence-based result, not an
omission. No confirmed Critical/High code vulnerability was found.)

### 2. High — fix before public launch
1. **VULN-001** — Enable `MACRODROID_IP_ALLOWLIST`, rotate the secret, add timestamped
   request signing, and reconcile against the Orange Money statement.
   *Complexity: medium (config + small code). Dependencies: phone egress IP known.*
2. **VULN-002** — Confirm and document Cloudflare WAF rate-limiting rules for the auth and
   webhook paths. *Complexity: low (config). Dependencies: Cloudflare zone access.*
3. **VULN-003** — Add storefront security headers at the edge or in `next.config.ts`.
   *Complexity: low. Dependencies: none.*
4. **VULN-005** — Gate merges on the integration suite (ephemeral Neon branch) + add
   `npm audit --omit=dev` and secret scanning. *Complexity: medium (CI + test DB).*

### 3. Medium — schedule soon
5. **VULN-004** — Treat the supplier webhook as a hint; reconcile status by polling.
6. **VULN-007**, **VULN-008**, **VULN-009** — CORS `*` guard, Origin check on all
   cookie reads, `no-store` on session endpoint. *Complexity: low.*
7. **VULN-010** — Put `/v1/admin` behind Cloudflare Access.
8. **VULN-013** — Ignore OAuth provider overrides in production.

### 4. Low — future hardening
9. **VULN-011** — Automated PII deletion/anonymisation routine.
10. **VULN-012** — Deliberate dependency upgrades + audit gate.
11. **VULN-014**, **VULN-015**, **VULN-016** — soft lockout, build-time API base check,
    constant-work challenge creation.
12. **VULN-006** — keep docs disabled; CSP for any HTML surface.

---

## F. Testing evidence

All commands were read-only and run on the audit machine (Fedora, Node 22).
One heavy command at a time; no production services touched.

| Command | Result |
|---|---|
| `git status`, `git log --oneline -20`, `git branch -a` | Working tree has only untracked docs; audited commit `1d7eef8`. |
| `npm run typecheck` (`tsc --noEmit`) | **PASS** — no type errors. |
| `npm run test:unit` (vitest) | **PASS** — 17 files, **105 tests passed** in 5.6 s (crypto primitives, HMAC/SHA vectors, OTP uniformity, rate limiter, env validation, S2U client, Google ID-token validation, SMS parser, money, catalogue). |
| `npm audit --omit=dev` (root and `web-v3`) | **0 vulnerabilities** in production dependencies. |
| `npm audit` (all, root) | 7 dev-dependency advisories (2 critical: `vitest`, `tinypool`; 5 moderate: `drizzle-kit`, `esbuild` chain). See VULN-012. |
| `git ls-files \| grep -Ei '\.env\|secret\|\.pem\|\.key'` | Only `.env.example` and `.dev.vars.example` (placeholders). |
| `git log -p --all \| grep -aiE '<SECRET_NAME>[:=]…'` | No hardcoded secret values in history; the only match is the placeholder `AUTH_PEPPER=generate-with-openssl-rand-base64-36`. |
| `git check-ignore -v .dev.vars .env.test` | Both correctly ignored; neither tracked. |
| `git ls-files dist web-v3/.open-next` | Empty — build outputs and source maps are **not** committed. |
| Static review of `src/**` (all modules) | Complete; trust boundaries and data flows mapped. |
| Static review of `web-v3/**` (app, components, lib) | Complete. |
| `grep` for `eval`, `new Function`, `innerHTML`, `child_process`, token storage | Only one `dangerouslySetInnerHTML` (static theme bootstrap, no user data); no auth token in `localStorage`. |
| Outbound-fetch inventory (`grep fetch`) | All destinations are fixed or config-provided; **no user-controlled URL fetch ⇒ no SSRF surface**. |

### Tests NOT run (and why)

| Test | Reason |
|---|---|
| `npm run test:integration` (`test/integration/*`) | Requires a live Neon **test** branch over the network and **writes** to that database (the suite truncates it). Not executed to honour the read-only/isolated mandate and the low-power constraint. Confidence in its subject matter is therefore "by inspection", not "by execution". |
| `npm run build` (`wrangler deploy --dry-run`) | Not required for the security assessment; CI performs it. |
| Live supplier / Orange Money / Mailrelay / Google calls | No credentials in this environment; forbidden by the read-only mandate (and would risk real money/orders). |
| Production HTTP probes (headers, WAF rules, admin access) | No authorised network path to production from the audit environment. Marked "Needs verification" throughout. |
| Any brute-force / DoS / credential-stuffing test | Explicitly out of scope. |

### Global rules honoured
Read-only: no application code, schema, secret, or infrastructure was modified. The only
file created is this report. No destructive or production-write command was executed.

---

## G. Final verdict

### **CONDITIONALLY READY FOR A CONTROLLED BETA**

**Rationale.** No confirmed Critical or High *code* vulnerability was found. The core
money and identity paths compound multiple independent controls, and the classic
OWASP Top 10 failure modes (broken auth, IDOR, injection, insecure session handling,
double-spend) are addressed with evidence in the source. The blockers to "public launch"
are operational: the payment-webhook trust assumption, unverified edge rate limiting and
access control, absent storefront headers, and a CI gate that skips the tests protecting
money.

A controlled beta with low volume, close human monitoring of `payment_events` and
`REVIEW_REQUIRED` orders, and the High-priority remediation items applied is defensible.

### What was NOT tested / remains unknown

- **Edge configuration** (Cloudflare WAF rate limits, Bot Fight Mode, Access for `/v1/admin`,
  zone-level security headers) — not in the repository, not verifiable here.
- **Secret strength and rotation** of `AUTH_PEPPER`, `MACRODROID_WEBHOOK_SECRET`,
  `S2U_WEBHOOK_SECRET`, `MAILRELAY_TOKEN`, `DATABASE_URL` — never read (prohibited).
- **Live behaviour** of the integration suite (auth/CSRF/payment/admin) — not executed.
- **Supplier and Orange Money reality** — no live calls; the phone macro and Mailrelay
  have, per the README, never been exercised end-to-end.
- **Neon access controls / IP allow-listing** on the database.
- **DNS/TLS/domain posture** and the transitional `*.fondeo.store` domain.
- **Runtime penetration testing** of the payment-matching heuristics.

### Conditions to lift the verdict (minimum bar for public launch)

1. VULN-001 mitigated (allowlist + rotated secret + reconciliation).
2. VULN-002 verified (WAF rules documented and tested).
3. VULN-003 applied (storefront headers).
4. VULN-005 applied (integration tests gate merges + dependency/secret scanning).
5. A scoped penetration test focused on the payment-matching rules and admin
   authorisation (as `docs/SECURITY.md` §10.7 already recommends).
