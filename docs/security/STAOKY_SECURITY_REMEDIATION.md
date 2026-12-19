# Staoky — Security Remediation Phase 1

| | |
|---|---|
| **Source of truth** | `docs/security/STAOKY_SECURITY_AUDIT.md` (2026-12-17) |
| **Branch** | `security/remediation-phase1` (no push, no deploy, no production change) |
| **Date** | 2026-12-17 |
| **Scope** | VULN-001 (priority), VULN-002, VULN-003, VULN-005, VULN-004 |
| **Constraints honoured** | No production deploy, no secret rotation, no Cloudflare/dashboard change, no production data or schema change |

This document separates three things that are easy to blur:

- **Implemented in the repository** — code present on the branch, covered by tests.
- **Enabled in production** — a runtime setting flipped on the deployed Worker.
- **Applied on the edge / in CI** — Cloudflare rules, GitHub secrets, branch protection.

Only the first is done by this work. The rest is written down as exact steps and needs approval.

---

## 0. Status at a glance

| ID | Finding | Repository code | Production | Tests |
|---|---|---|---|---|
| VULN-001 | MacroDroid webhook: static secret, no allowlist, no replay window | **Implemented** (freshness guard, fail-closed, weak-config warning) — **bounds the replay window, not replay protection** | **Not enabled** (needs macro change + `MACRODROID_REQUIRE_FRESHNESS=true`) | 9 replay scenarios + unit tests, passing |
| VULN-002 | In-memory, per-isolate rate limiting | **Implemented** optional KV-backed layer (inert without a binding) | **Not applied** (KV namespace + WAF rules need approval) | Unit tests with a fake KV, passing |
| VULN-003 | Storefront sends no security headers | **Implemented** in `web-v3` | **Not deployed** | Unit tests + live dev-server verification (headers, render, console) |
| VULN-005 | CI deploys with unit tests only | **Implemented** PR gate workflow | **Not active** (needs Neon secrets + branch protection) | Workflow written; not executed here |
| VULN-004 | Supplier webhook trusts a static secret for order state | **Reviewed, no behaviour change** (already safe against unauthorised events) | unchanged | Integration tests written and passing |

---

## 1. VULN-001 — MacroDroid payment webhook

### 1.1 What the code did before

- `POST /v1/webhooks/macrodroid` (`src/routes/webhooks.routes.ts`) required
  `x-sms-gateway-secret`, compared with SHA-256 + constant-time compare.
- `MACRODROID_IP_ALLOWLIST` was enforced **only when non-empty**; production
  (`wrangler.jsonc`) sets no allowlist, so every source IP was accepted.
- No timestamp, no nonce, no replay window. The body is attacker-controlled:
  `sender` selects the operator, `message` carries the amount, payer number and
  the `ST-XXXXXX` reference.
- Idempotency already existed: unique `(provider, external_id)`, CAS on
  `payments.status`, `effect_applied_at`, `subscriptions.last_payment_id`, order
  status CAS.

So a leaked secret allowed forging fresh confirmations, one per reference. The
audit rated this **High**.

### 1.2 MacroDroid capability assessment (evidence-based)

Checked against the MacroDroid wiki (HTTP Request action, Magic Text, Scripting,
JavaScript/Java Code actions), not assumption.

| Capability | Available? | Evidence | Consequence |
|---|---|---|---|
| Custom request headers | **Yes** | HTTP Request → *Header Params*, key/value, magic text supported | Any header can be sent without changing the app |
| Unix timestamp | **Yes (native)** | Magic text `{system_time}` = current Unix seconds (UTC) | Freshness validation is directly implementable |
| Unique request id | **Yes (native)** | Magic text `{guid}` = fresh GUID per evaluation | A nonce exists; persisting it needs a schema change (not authorised) |
| Stable egress IP | **No on mobile data** | Android behind carrier NAT/CGNAT; the public address rotates | IP allowlisting is only reliable on fixed Wi-Fi / static NAT |
| HMAC signature | **Not native** | No signing in the HTTP action. Only via the **Java Code** action (BeanShell + `javax.crypto.Mac`) — hand-written Java on the phone | Timestamped HMAC is *theoretically* possible, not realistically maintainable for this operator |
| Basic auth / mTLS | Yes | HTTP Request → Basic Authorization / Client Certificate | mTLS needs a client certificate on the phone; not chosen (operational burden) |

**Verdict.** A timestamped HMAC would require embedding Java/BeanShell code in
the macro and keeping it in sync with the server. That is exactly the kind of
fragile mechanism the brief forbids inventing. The safest control the **existing**
setup can actually implement is a **freshness window** driven by `{system_time}`,
which is a native magic-text token. It is not a signature: it does not help
against an attacker who already knows the secret, and it **narrows** the window
in which a captured request is usable without eliminating replay. It does make
stale retries fail closed. The IP allowlist stays available for the day the phone
is on a fixed network.

### 1.3 What the freshness guard does — and does not do

**Timestamp freshness is not replay protection.** It proves only that the client
claimed a recent time. It does not authenticate the caller and cannot prove a
request was never processed before. This distinction is now explicit in the code
comments (`src/lib/request-freshness.ts`, `src/routes/webhooks.routes.ts`) and in
`docs/SECURITY.md`.

What the guard does: with `MACRODROID_REQUIRE_FRESHNESS=true`, a request is
refused before the body is read unless
`|now − timestamp| ≤ MACRODROID_FRESHNESS_TOLERANCE_SECONDS` (default 300, both
directions so a far-future timestamp cannot extend a captured request). This
bounds how long a captured request stays usable.

What it does not do: it does not stop a captured request from being re-sent
*inside* the window, does not stop the body from being modified, does not stop a
timestamp from being reused for another payment, and does not stop a forgery by
someone who holds the secret.

### 1.4 Security design decisions

1. **Freshness guard, opt-in via environment.**
   `MACRODROID_REQUIRE_FRESHNESS=true` requires `X-Sms-Timestamp` (Unix seconds)
   and rejects missing/stale values before any DB write.
2. **Fail closed.** Missing/stale/non-numeric timestamp → `401`, no
   `payment_events` row, no payment or order change. A missing secret still
   returns `500` with no state change. A configured IP allowlist rejects a
   missing or mismatched `cf-connecting-ip`.
3. **No new signing scheme.** No HMAC was added, because MacroDroid cannot
   produce it natively.
4. **Misconfiguration is visible.** If neither the allowlist nor freshness is
   enabled, the route logs `sms.webhook_weak_auth` once per isolate.
5. **Existing idempotency untouched.** The unique `(provider, external_id)`, the
   payment CAS and the supplier reuse are preserved.
6. **No persistent nonce.** `{guid}` is available in MacroDroid, but storing it
   needs a schema change (not authorised). Replay protection beyond the window
   is therefore **not implemented** — see §1.11.

### 1.5 Exact MacroDroid macro change (do this before flipping the flag)

In the macro that forwards Orange Money / MVola SMS, open the **HTTP Request**
action and add one **Header Param**:

| Key | Value |
|---|---|
| `X-Sms-Timestamp` | `{system_time}` |

- The phone clock must be synced (`Settings → System → Date & time → Set
  automatically`). The default tolerance is 5 minutes.
- Keep `X-Sms-Gateway-Secret` exactly as it is.
- Send one real confirmation SMS and confirm `payment_events` grows; do **not**
  enable the flag until a real message has been accepted.

### 1.6 Files changed for VULN-001

- `src/env.ts` — `MACRODROID_REQUIRE_FRESHNESS`, `MACRODROID_FRESHNESS_TOLERANCE_SECONDS` (1–3600, default 300).
- `src/lib/request-freshness.ts` — `isTimestampFresh()` (pure, both-direction window), with the non-authentication caveat.
- `src/routes/webhooks.routes.ts` — guard before body read; one-time weak-config warning.
- `.env.example`, `.dev.vars.example`, `docs/SECURITY.md` — documented.
- Tests: `test/unit/webhook-auth.test.ts`, `test/integration/webhooks.test.ts`, `test/integration/macrodroid-replay.test.ts`, `test/unit/env.test.ts`.

### 1.7 Confirmed replay scenarios (verified against `.env.test`)

The only replay key is `external_id`, built in `src/services/sms-ingest.service.ts`:

```
externalId = transactionRef
  ? `tx:${operator}:${transactionRef}`
  : `hash:${sha256(rawBody)}`
```

and enforced by `payment_events_external_key` on `(provider, external_id)`.
Everything else is the payment CAS in `confirmPayment` (`status = 'PENDING'`), the
`payments_provider_tx_key` unique index, and `payment_events_one_match_per_payment`.

| # | Scenario | `external_id` | Observed result | What actually blocks it |
|---|---|---|---|---|
| 1 | Exact duplicate: same timestamp, same body | identical | `DUPLICATE`, 1 event, 1 confirmation | unique `(provider, external_id)` |
| 2 | Same timestamp, modified body (different Trans Id), same payment | new `tx:…` | accepted by freshness; 2 events, 1 `MATCHED`, payment confirmed once | payment CAS |
| 3 | Same timestamp reused for a different payment reference | new `tx:…` | **both `MATCHED`, both payments confirmed** | **nothing — confirmed gap** |
| 4 | Same payment, different Trans Id (different external ids) | two new ids | 2 events, 1 `MATCHED`, 1 confirmation | payment CAS + one-match-per-payment |
| 5 | Missing timestamp (freshness on) | — | `401`, 0 events, payment `PENDING` | freshness guard |
| 6 | Expired timestamp (freshness on) | — | `401`, 0 events, payment `PENDING` | freshness guard |
| 7 | Fresh timestamp, invalid secret | — | `401`, 0 events, payment `PENDING` | shared secret |
| 8 | Fresh timestamp, valid secret | new id | `MATCHED`, payment confirmed | (intended path) |
| 9 | Forged SMS with the secret (fresh timestamp) | new id | `MATCHED`, payment confirmed | (nothing — this is VULN-001) |

**Confirmed:** the freshness window does **not** prevent scenarios 3, 8 or 9. A
captured request that includes `x-sms-gateway-secret` is a full credential, so
scenario 2/3 are reachable by anyone who intercepted one request, not only by
someone who already knew the secret.

### 1.8 Test evidence

`npx vitest run test/integration/macrodroid-replay.test.ts` — **9/9 passed**
(125.8 s, isolated `.env.test` branch, never production):

```
✓ scenario 1 — exact duplicate request                    16.9 s
✓ scenario 2 — same timestamp, modified body              14.5 s
✓ scenario 3 — reused timestamp, different reference      19.4 s
✓ scenario 4 — different external_id, same payment        16.4 s
✓ missing timestamp rejected before any write              9.7 s
✓ expired timestamp rejected before any write             10.2 s
✓ fresh request with an invalid secret                     9.1 s
✓ fresh request with a valid secret                       14.8 s
✓ forged SMS with the shared secret confirms a payment    14.9 s
```

The tests assert both the HTTP answer **and** the database state
(`payment_events`, `payments.status`), so "rejected" means "no write", not just
"non-2xx".

### 1.9 Exact security guarantees

Guaranteed by the code and the tests:

- Without the shared secret, no request changes payment or order state.
- An **exact** replay of a request cannot create a second confirmation (unique
  `external_id`).
- A payment can be confirmed at most once (CAS on `status = 'PENDING'`).
- The same provider transaction reference cannot be attached to two payments.
- With freshness enabled, a missing or stale timestamp is refused before the
  body is read.

**Not guaranteed:**

- That a request is authentic (the secret is the only authentication).
- That a request was never processed before (no persistent nonce).
- That a modified body is rejected while its timestamp is fresh.
- That a reused timestamp is rejected for a different payment.
- That a forged SMS without the secret is impossible (it is rejected, but the
  secret is a single bearer value).

### 1.10 Remaining attack possibilities

1. **Secret disclosure → forgery.** Anyone with `MACRODROID_WEBHOOK_SECRET` can
   confirm any pending payment whose reference/amount they know. Freshness does
   not change this. This is the core of VULN-001.
2. **Captured request.** A captured request carries the secret in a header, so it
   is equivalent to disclosure. The 5-minute window only shortens the window.
3. **Reused timestamp.** A fresh timestamp can be attached to any number of
   different payment references (scenario 3).
4. **No per-device proof.** There is no attestation that the request came from
   the phone; IP allowlisting is unreliable on mobile data.

### 1.11 Recommended next action

- **Now (no schema change):** rotate the secret; enable freshness; reconcile
  `payment_events` against the Orange Money statement daily; alert on
  `payment.ingested` with no matching statement line; enable the IP allowlist if
  the phone gets a stable egress IP.
- **True replay protection (needs approval + migration):** add
  `payment_events.request_nonce` with a unique index and require
  `X-Sms-Request-Id: {guid}`. That makes a captured request unusable a second
  time, but it still does **not** stop forgery by someone who holds the secret
  (they generate new GUIDs). It is a defence-in-depth step, not a fix for the
  root trust problem.
- **Stronger authenticity (needs approval):** timestamped HMAC generated by the
  MacroDroid Java Code action (BeanShell + `javax.crypto.Mac`), verified over
  `timestamp.body`. This binds a request to the secret and the clock, but a
  leaked secret still allows forgery, and the macro becomes fragile.

### 1.12 Verdict

**Safe enough for controlled real-money beta use only under explicit conditions;
not safe for unattended public launch.**

The code prevents **double-spend** (the highest-frequency failure) but it does
**not** prevent **forgery** if the shared secret leaks, and the freshness window
is not replay protection. For a low-volume beta where the phone and secret are
physically controlled and every confirmation is reconciled daily against the
Orange Money statement, the residual risk is acceptable. Before public launch,
the secret must be rotated, freshness enabled, reconciliation + alerting in
place, and ideally a persistent nonce and/or timestamped HMAC added with
approval.

---

## 2. VULN-002 — Rate limiting

### 2.1 What exists

`src/lib/rate-limit.ts` is a fixed-window `Map` inside one isolate; it resets on
deploy and is multiplied by the number of live isolates. It is wired in
`src/middleware/app.ts` and used on: auth request/verify/rotate, admin
request/verify/rotate, Google start/callback, checkout start/complete, player
verify, order create/cancel, review submit/dismiss, membership actions, the
MacroDroid webhook and the S2U webhook, and `/v1/admin/*` (600/min).

### 2.2 What was added

An **optional** distributed layer:

- `src/lib/rate-limit.ts` → `checkRateLimitKv(kv, key, limit, windowSeconds)`.
  Fixed window keyed by `rl:<name>:<windowStart>`, TTL from the window.
- `src/middleware/app.ts` uses it **when** `c.env.RATE_LIMIT_KV` is bound; the
  in-memory layer still runs, either layer can refuse, and a KV error logs
  `rate_limit.kv_failed` and falls back to the in-memory result (an outage must
  not take the API down).
- `src/env.ts` adds `RATE_LIMIT_KV?: KVNamespace`.

**Honest limits.** Cloudflare KV is eventually consistent and the counter is a
non-atomic read-modify-write, so this is a best-effort second layer, not a
precise quota. The edge rules below are the primary control. The code is inert
until a namespace is bound.

Enable (needs approval):

```bash
wrangler kv namespace create RATE_LIMIT_KV
```

then add to `wrangler.jsonc` (production env):

```jsonc
"kv_namespaces": [{ "binding": "RATE_LIMIT_KV", "id": "<id from the command>" }]
```

### 2.3 Exact Cloudflare rate-limiting rules (dashboard unavailable here)

These are requirements, not claims that they exist. Confirm the zone's plan
supports the number of rules (the free plan has a small cap; the auth and webhook
rules are the minimum).

Dashboard: **Security → WAF → Rate limiting rules**. API: the
`http_ratelimit` ruleset (`PUT /zones/{zone_id}/rulesets/phases/http_ratelimit/entrypoint`).

| Rule | Expression (Cloudflare Rules language) | Period | Requests | Action |
|---|---|---|---|---|
| OTP / magic-link / admin auth | `http.request.uri.path in {"/v1/auth/request" "/v1/auth/verify" "/v1/auth/magic-link/verify" "/v1/auth/admin/request" "/v1/auth/admin/verify" "/v1/auth/admin/magic-link/verify"}` | 60 s | 20 per IP | Block 60 s |
| Google OAuth | `http.request.uri.path in {"/v1/auth/google/start" "/v1/auth/google/callback"}` | 60 s | 30 per IP | Block 60 s |
| MacroDroid webhook | `http.request.uri.path eq "/v1/webhooks/macrodroid"` | 60 s | 60 per IP | Block 60 s |
| Supplier webhook | `http.request.uri.path eq "/v1/webhooks/shop2topup"` | 60 s | 300 per IP | Block 60 s |
| Checkout / order creation | `http.request.uri.path in {"/v1/checkout/start" "/v1/checkout/complete" "/v1/orders" "/v1/player/verify"}` | 60 s | 30 per IP | Managed Challenge |
| Admin API | `http.request.uri.path matches "^/v1/admin(/.*)?$"` | 60 s | 120 per IP | Managed Challenge |

Also enable **Bot Fight Mode** and, for `/v1/admin`, **Cloudflare Access** (see
VULN-010). Do not describe the edge as protected until these are confirmed in
the dashboard.

### 2.4 Files changed for VULN-002

- `src/lib/rate-limit.ts`, `src/middleware/app.ts`, `src/env.ts`
- `test/unit/rate-limit-kv.test.ts`, `docs/SECURITY.md`

---

## 3. VULN-003 — Storefront security headers

### 3.1 What was added

`web-v3/lib/security-headers.ts` (pure, testable) and `web-v3/next.config.ts`
(`headers()` for all routes):

- `Content-Security-Policy`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=()`
- `Strict-Transport-Security` (production only)
- `upgrade-insecure-requests` (production only; omitted in dev so
  `http://localhost:8787` keeps working)

### 3.2 The CSP trade-off (documented decision)

The policy is:

```
default-src 'self';
script-src 'self' 'unsafe-inline' ['unsafe-eval' in dev];
script-src-attr 'none';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self';
connect-src 'self' <NEXT_PUBLIC_API_URL origin>;
media-src 'self';
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none';
upgrade-insecure-requests (production)
```

`script-src` needs `'unsafe-inline'` because the Next App Router injects
`self.__next_f.push(...)` inline scripts into every page. The
nonce alternative is real but it **forces every page into dynamic rendering**
(Next 16 CSP guide, "Dynamic Rendering Requirement"), which would drop the
prerendered catalogue the storefront is built on (`lib/api.ts` uses
`force-cache`). That is a product decision, not a security one, so it was not
taken unilaterally. `script-src-attr 'none'` still blocks inline event handler
attributes, and the rest of the policy is locked to `'self'`.

This is a deliberate, documented use of `'unsafe-inline'`, not a blind one. The
upgrade path (nonce via Next 16 `proxy.ts` + dynamic rendering, or experimental
SRI) is listed under approvals.

### 3.3 Verification

- Headers observed on a running dev server (`next dev -p 3001`) for `/`,
  `/sign-in`, `/games` (raw `curl -D -`, see §7).
- Rendered in Chromium via `playwright-cli` at 1440 px and 390 px: the
  sign-in page renders, scripts load, **no CSP violation**; the only console
  errors were `ERR_CONNECTION_REFUSED` to `http://localhost:8787` because the API
  was not running during the check.
- `web-v3` typecheck and unit tests pass.

The production-only headers (HSTS, `upgrade-insecure-requests`) are covered by
the unit test asserting the production branch of `securityHeaders()`; they were
not observed live because the deploy was not performed.

---

## 4. VULN-005 — CI security gates

`.github/workflows/ci.yml` (new) runs on `pull_request` and on push to `main`:

| Job | Checks |
|---|---|
| `api` | `npm ci`, `typecheck`, `test:unit`, `npm audit --omit=dev --audit-level=high`, gitleaks secret scan (full history) |
| `web` | `web-v3`: `npm ci`, `typecheck`, `npm test`, `npm audit --omit=dev --audit-level=high` |
| `integration` | creates a **disposable Neon branch**, runs migrations on it, runs `test:integration` against it, deletes the branch (`if: always()`), branch expires after 1 day even if cleanup fails |

Isolation guarantees: the integration URL comes only from
`steps.neon.outputs.db_url` (the freshly created branch). The workflow never
reads a shared `DATABASE_URL` secret. The test suite truncates tables; it can
therefore only touch the disposable branch.

Required repository configuration (not created here):

- `vars.NEON_PROJECT_ID` and `secrets.NEON_API_KEY` (Neon GitHub Integration, or manual).
- Optional `secrets.GITLEAKS_LICENSE` for organisation repositories.
- Branch protection on `main` that **requires** the `CI` workflow to pass before merge, otherwise the gate is decorative.

The job intentionally fails if the Neon secrets are absent: an unconfigured
isolated database must not silently downgrade the gate.

VULN-012 (dev-dependency advisories) is handled by auditing **production**
dependencies only in CI (`--omit=dev`); the `vitest`/`esbuild` dev advisories
stay a deliberate, separate upgrade, not a forced fix.

---

## 5. VULN-004 — Shop2Topup webhook

### 5.1 Review result (no code change)

- **Authentication:** `X-Shop2Topup-Signature: sha256=<hex>` = HMAC-SHA256 of the
  raw body with `S2U_WEBHOOK_SECRET`, verified **before** parsing; constant-time
  compare; malformed/missing signature rejected. An unsigned request is the
  documented URL probe: it returns `200` and writes nothing.
- **Replay:** unique `(source, body_hash)` on `webhook_events` makes an identical
  replay a `DUPLICATE`.
- **Idempotency / order state:** `applySupplierOrder` updates the order only
  while it is `SUBMITTING`/`SUBMITTED`. An unpaid order (`AWAITING_PAYMENT`,
  `PAID`) can never be moved to `DELIVERED`/`REFUNDED` by a webhook.
- **Unauthorised events:** a bad/missing signature returns `401` and changes
  nothing.

Conclusion: unauthorised events already cannot mark an order delivered or
refunded. The residual risk is a **leaked** secret, which the audit already
covers with the "poll as the source of truth" recommendation.

### 5.2 Tests added

`test/integration/webhooks-s2u.test.ts`: bad signature → `401`, order still
`SUBMITTED`, no `webhook_events`; unsigned probe → `200`, unchanged; valid
completion → `DELIVERED`; replayed body → `DUPLICATE`; unknown order →
`ORDER_NOT_FOUND`, unchanged; signed refund → `REFUNDED` + one refund row.

### 5.3 Remaining risk (needs approval)

Implementing "webhook is a hint, poll `GET /orders/:id` as the source of truth"
is a behaviour change in the delivery flow. It is **not** implemented here; it is
recommended as the next step for VULN-004, behind a flag, with the supplier's
live API available to validate it.

---

## 6. Files modified

**API**
- `src/env.ts`
- `src/lib/request-freshness.ts` (new)
- `src/lib/rate-limit.ts`
- `src/middleware/app.ts`
- `src/routes/webhooks.routes.ts`

**Storefront**
- `web-v3/next.config.ts`
- `web-v3/lib/security-headers.ts` (new)

**CI**
- `.github/workflows/ci.yml` (new)

**Tests**
- `test/unit/webhook-auth.test.ts` (new)
- `test/unit/rate-limit-kv.test.ts` (new)
- `test/unit/env.test.ts`
- `test/integration/webhooks.test.ts` (new)
- `test/integration/webhooks-s2u.test.ts` (new)
- `test/integration/macrodroid-replay.test.ts` (new)
- `web-v3/tests/security-headers.test.ts` (new)

**Docs / examples**
- `docs/SECURITY.md`
- `.env.example`, `.dev.vars.example`
- `docs/security/STAOKY_SECURITY_REMEDIATION.md` (this file)

No schema, migration, or production data was changed.

---

## 7. Tests executed and results

Run on the project machine (Fedora, Node 22), one heavy command at a time.
The integration tests use the dedicated `.env.test` Neon branch (the suite's
documented target; it truncates *that* branch, never dev or production).

| Command | Result |
|---|---|
| `npm run typecheck` (API) | **PASS** |
| `npx vitest run test/unit` | **PASS** — 19 files, **115 tests** |
| `npx vitest run test/integration/webhooks.test.ts` | **PASS** — 7 tests (missing/wrong secret, valid, replay dedupe, stale/missing timestamp, fresh timestamp, allowlist) |
| `npx vitest run test/integration/macrodroid-replay.test.ts` | **PASS** — 9 tests (exact duplicate, modified body, reused timestamp, different external id, missing/expired timestamp, invalid/valid secret, forged SMS) |
| `npx vitest run test/integration/webhooks-s2u.test.ts` | **PASS** — 6 tests (bad signature, probe, valid completion, replay, unknown order, signed refund) |
| `web-v3: npm run typecheck` | **PASS** |
| `web-v3: npm test` | **PASS** — 4 files, **14 tests** |
| `next dev -p 3001` + `curl -D -` on `/`, `/sign-in`, `/games` | Headers present (CSP, XCTO, XFO, Referrer-Policy, Permissions-Policy); HSTS/upgrade-insecure-requests correctly absent in dev |
| `playwright-cli` (Chromium) at 1440 px and 390 px on `/sign-in` | Renders; **no CSP violations**; only API `ERR_CONNECTION_REFUSED` (API not running) |

Not executed here: the full integration suite (long; CI runs it against the
disposable branch), the production build/deploy, and live Cloudflare checks.

---

## 8. Remaining risks

1. **VULN-001 forgery with a leaked secret** — freshness does not stop it.
   Rotation + daily reconciliation are still required.
2. **VULN-001 replay within/after the window** — the freshness guard is not
   replay protection: a modified body or a reused timestamp for another payment
   is accepted (scenarios 3, 8, 9 in §1.7). A persistent nonce is the fix and
   needs a migration.
3. **Edge rate limiting unverified** — the rules above are documentation until
   applied and tested in the dashboard.
4. **CSP uses `'unsafe-inline'` for scripts** — needed to keep static rendering;
   a nonce+SRI upgrade is a larger change.
5. **VULN-004 secret authority over order state** — polling as source of truth
   not implemented.
6. **VULN-007/008/009/010/011/013–016** — out of scope for this phase; unchanged.
7. **CI gate is only effective once the Neon secrets and branch protection are
   configured.**

---

## 9. Required production configuration changes (all need approval)

| Change | Why | How |
|---|---|---|
| Update the MacroDroid macro: add `X-Sms-Timestamp: {system_time}` | Enable freshness validation | Macro editor → HTTP Request → Header Params |
| `MACRODROID_REQUIRE_FRESHNESS=true` | Turn the guard on | `wrangler.jsonc` production vars (or `wrangler secret`/var), then deploy |
| `MACRODROID_IP_ALLOWLIST=<ip>` | Only if the phone has a stable egress IP | same; verify from `sms.webhook_stale`/access logs first |
| Rotate `MACRODROID_WEBHOOK_SECRET` | Assume the current one may be exposed | `wrangler secret put`, then update the macro |
| Rotate `S2U_WEBHOOK_SECRET` | Same reasoning | `wrangler secret put` + resave the webhook URL in Shop2Topup |
| `RATE_LIMIT_KV` namespace | Distributed limiter | `wrangler kv namespace create` + binding |
| Cloudflare WAF rate-limit rules (§2.3) + Bot Fight Mode | Primary rate control | Dashboard/API |
| Cloudflare Access on `/v1/admin` | VULN-010 | Dashboard |
| Neon secrets + branch protection | Activate the CI gate | GitHub settings |

---

## 10. Exact deployment steps (after approval)

1. **Merge review.** Merge `security/remediation-phase1` after the PR checks pass.
2. **Macro first.** Add `X-Sms-Timestamp: {system_time}` to the MacroDroid HTTP
   Request and send one real confirmation; confirm `payment_events` grows.
3. **Deploy the API** (the guard defaults to off, so this step is behaviour-neutral):
   `wrangler deploy -e production` (or merge to `main`, which triggers `deploy-api`).
4. **Flip the flag:** set `MACRODROID_REQUIRE_FRESHNESS=true` and redeploy. Watch
   `sms.webhook_stale` and `sms.webhook_bad_secret`; if legitimate SMS is
   refused, check the phone clock before raising the tolerance.
5. **Enable the allowlist** only after the egress IP is confirmed stable.
6. **Rotate both webhook secrets** and update the phone / Shop2Topup webhook URL.
7. **Apply the WAF rules** and enable Bot Fight Mode; test with a controlled
   request volume.
8. **Deploy the storefront** (`deploy-web-v3` on merge) and verify headers with
   `curl -sI https://staoky.fondeo.store/sign-in` — expect CSP, XCTO, XFO,
   Referrer-Policy, Permissions-Policy, HSTS.
9. **Enable the CI gate**: add the Neon secrets, then require the `CI` workflow
   on `main`.

Rollback: steps 2 and 4 are independent and reversible; setting
`MACRODROID_REQUIRE_FRESHNESS=false` restores the previous webhook behaviour
without a code revert. The storefront headers are reverted by redeploying the
previous commit.

---

## 11. Findings requiring your explicit approval

1. **Secret rotation** of `MACRODROID_WEBHOOK_SECRET` and `S2U_WEBHOOK_SECRET`
   (production secrets — not touched).
2. **Enabling `MACRODROID_REQUIRE_FRESHNESS=true`** in production (requires the
   MacroDroid macro change first; breaks payments until the macro sends the
   header).
3. **Creating the `RATE_LIMIT_KV` namespace** and binding it (Cloudflare
   infrastructure change).
4. **Applying the WAF rate-limit rules / Bot Fight Mode / Access** (Cloudflare
   configuration).
5. **Configuring `NEON_API_KEY` / `NEON_PROJECT_ID` and branch protection**
   (GitHub/repository settings) to activate the CI integration gate.
6. **Choosing the CSP trade-off**: keep static rendering with `'unsafe-inline'`
   (current), or adopt a nonce + dynamic rendering / experimental SRI (larger
   performance change).
7. **Implementing VULN-004 "poll as source of truth"** (delivery-flow behaviour
   change; needs the live supplier API to validate).
8. **Persistent nonce for true replay protection** — `payment_events.request_nonce`
   + unique index + required `X-Sms-Request-Id: {guid}`. Needs a **schema
   migration**; does not stop forgery by a secret holder, only reuse of a
   captured request.
9. **Timestamped HMAC** — MacroDroid Java Code action (BeanShell) signing
   `timestamp.body`, verified server-side. Changes the macro and the webhook
   verification; fragile, and still defeated by a leaked secret.

Nothing above was executed. The only writes performed were to the repository, the
dedicated `.env.test` Neon branch (integration tests), and local build/browser
artefacts.