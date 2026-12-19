# Deployment

This document describes how to put Staoky in production. Nothing here has
been executed: the repository is ready to deploy, but deployment is a
deliberate manual step.

## 0. Prerequisites

- Cloudflare account with the `fondeo.store` zone (DNS managed by Cloudflare);
  the temporary names are `staoky.fondeo.store` (frontend) and
  `api.staoky.fondeo.store` (this API)
- Neon account and project (or another Postgres reachable with the Neon HTTP
  driver — Neon is the supported target)
- Shop2Topup reseller account with API key + webhook secret
- An Android phone with the Orange Money SIM and MacroDroid installed
- Mailrelay account with a verified sender domain — **required**: sign-in is
  passwordless and depends on email
- `wrangler` authenticated: `npx wrangler login`

## 1. Database (Neon)

Use **three branches** of the same Neon project:

| Branch | Purpose | Used by |
| --- | --- | --- |
| `main` | production | `wrangler` production secrets |
| `development` | local dev / demo | `.dev.vars`, `npm run dev` |
| `test` | automated tests (truncated) | `.env.test` |

Create the project, then a branch per environment:

```bash
neon projects create --name staoky
neon branches create --project-id <project> --name development
neon branches create --project-id <project> --name test
```

Copy the **pooled** connection string for each branch (the `-pooler` host).
The Worker opens one HTTP connection per request through the Neon driver, so
pooling happens on the Neon side; both the pooled and direct strings work, but
pooled is recommended.

Apply the schema and seed reference data:

```bash
# against production (use a shell variable; never commit the URL)
DATABASE_URL='postgresql://…' npm run db:migrate
DATABASE_URL='postgresql://…' ENVIRONMENT=production npm run db:seed   # refuses production by design
```

`src/db/seed.ts` refuses to run when `ENVIRONMENT=production`. In production,
create plans, games and settings through the admin API instead (or run the
seed against the branch from a workstation with `ENVIRONMENT=development` only
after a deliberate review).

## 2. Secrets

Production values are Workers secrets, set once. **With `-e production` the
target is the Worker `${name}-production`**, i.e. `staoky-api-production`: the
first `wrangler secret put` asks to create it, and the later deploy fills it in.
Set them one by one, or all at once from a JSON file kept **outside** the repo
(`wrangler secret bulk`, never from `.dev.vars`, which holds development values):

```bash
npx wrangler secret bulk ~/staoky-prod.json -e production   # {"DATABASE_URL": "…", …}
npx wrangler secret list -e production                      # names only: a secret is never readable back

npx wrangler secret put DATABASE_URL            -e production   # Neon production branch, pooled
npx wrangler secret put ADMIN_EMAIL             -e production   # the owner's address
npx wrangler secret put AUTH_PEPPER             -e production   # >= 32 chars, random
npx wrangler secret put MACRODROID_WEBHOOK_SECRET -e production # >= 16 chars, you choose it
npx wrangler secret put S2U_API_KEY             -e production
npx wrangler secret put S2U_WEBHOOK_SECRET      -e production   # >= 16 chars, given by Shop2Topup
npx wrangler secret put MAILRELAY_TOKEN         -e production   # if MAIL_PROVIDER=mailrelay
npx wrangler secret put FX_API_KEY              -e production   # P2P.army API key (§4)
npx wrangler secret put ORANGE_MONEY_NUMBER     -e production   # required: see below

# Optional: Google OAuth 2.0. Set both secrets together, or leave both unset
# (the Google button then reports itself unavailable and email OTP still works).
npx wrangler secret put GOOGLE_CLIENT_ID         -e production
npx wrangler secret put GOOGLE_CLIENT_SECRET     -e production
```

For Google sign-in, add the authorized redirect URI in Google Cloud Console:
`${PUBLIC_BASE_URL}/v1/auth/google/callback` (production defaults to
`https://api.staoky.fondeo.store/v1/auth/google/callback`). Override it with
`GOOGLE_REDIRECT_URI` only when the callback host differs. Local development
with `web-v3` on port 3001 also needs `APP_BASE_URL=http://localhost:3001` (the
local default in `wrangler.jsonc` is `http://localhost:3000`) so the OAuth
callback returns to the right front end.

`ORANGE_MONEY_NUMBER` is required in production (`src/env.ts` refuses to boot
otherwise, and every request answers 500 "Invalid environment configuration").
It is the shop's public transfer number, so it may also live in
`wrangler.jsonc` under `env.production.vars` — but it must be set one way or the
other before the first deploy.

Generate them locally:

```bash
openssl rand -base64 36   # AUTH_PEPPER
openssl rand -base64 24   # MACRODROID_WEBHOOK_SECRET — you choose it, the phone macro repeats it
```

`S2U_WEBHOOK_SECRET` is **not** generated: Shop2Topup issues it when the webhook
is registered (§7) and signs its requests with it.

Non-secret values live in `wrangler.jsonc` under `env.production.vars`
(`ENVIRONMENT`, `INTEGRATIONS_MODE=live`, `PUBLIC_BASE_URL`, `APP_BASE_URL`,
`CORS_ORIGINS`, `FX_USD_MGA`, `TOPUP_MARGIN_MGA`, `FX_SAFETY_PERCENT`,
`FX_PAYMENT_METHOD`, `MAIL_PROVIDER=mailrelay`, `MAIL_FROM`). Adjust them if the
domain differs; moving to an independent domain is only a change of these
values (plus DNS), never a code change. `FX_USD_MGA` and `TOPUP_MARGIN_MGA` are
the rate and the fixed per-top-up margin the shop prices with; the exchange-rate
sync overwrites the rate in the database (§4).

`src/env.ts` refuses to boot a production Worker when `AUTH_PEPPER` is short,
`ADMIN_EMAIL` is missing or invalid, `MAIL_PROVIDER` is not `mailrelay` (nobody
could sign in), the gateway secret is weak, the Orange Money number is empty,
`SESSION_COOKIE_SECURE=false`, or (in live mode) the supplier key/webhook
secret is missing. A misconfigured deploy fails fast with a clear error instead
of running insecurely.

## 3. Deploy the Worker

```bash
npm run typecheck
npm test                       # unit + integration (against the test branch)
npm run build                  # wrangler deploy --dry-run
npm run build -- -e production # the same dry run against the production vars
npx wrangler deploy -e production   # deploys the Worker staoky-api-production
```

The dry run has been verified in this repository: ~1.5 MiB upload, ~280 KiB
gzip, well under the Workers bundle limit.

### Custom domain

Bind the Worker to `api.staoky.fondeo.store` with a Workers Custom Domain
(Workers → **`staoky-api-production`** → Settings → Domains & Routes).
Cloudflare creates the DNS record and the certificate automatically. Do not
touch Fondeo's own records. Verify the cron triggers landed on the same Worker:
Workers → `staoky-api-production` → Settings → Trigger Events must list
`*/5 * * * *` and `0 3 * * *`; if they are missing, repeat the `triggers` block
inside `env.production` in `wrangler.jsonc` and deploy again.

The front end is a **Worker too, not Pages**: the `@astrojs/cloudflare` adapter
builds a Worker (`dist/server/entry.mjs`, static assets in `dist/client`) and
`web/wrangler.jsonc` binds it to `staoky.fondeo.store` as a Custom Domain, which
the first deploy creates along with the DNS record and the certificate. It is
already in `CORS_ORIGINS`. Cookies are host-only on the API subdomain (the
frontend calls it with `credentials: "include"`); set
`SESSION_COOKIE_DOMAIN=.staoky.fondeo.store` only if a future layout requires
sharing the cookie across that subtree.

### Deploy the front end (`web/`)

```bash
cd web
npm install
npm run check            # tokens.css matches DESIGN.md, then tsc
npm test
PUBLIC_API_BASE_URL=https://api.staoky.fondeo.store npm run build
npx wrangler deploy      # picks up .wrangler/deploy/config.json -> dist/server/wrangler.json
```

- `PUBLIC_API_BASE_URL` is **inlined at build time** (CSP and every fetch), so it
  belongs on the build command; a Worker variable set afterwards is never read.
  The build warns when it is missing.
- Astro sessions are disabled (`session: false` in `web/astro.config.mjs`), so no
  KV namespace is provisioned. The adapter still creates an `IMAGES` binding that
  the app does not use yet.
- Verified on 2026-12-13: build ~14 s, `wrangler deploy --dry-run` 1.97 MiB upload
  / 494 KiB gzip, bindings `ASSETS` + `IMAGES`, route `staoky.fondeo.store`.
- Rollback: `npx wrangler rollback --name staoky-web`, or redeploy the previous
  commit's build. Both leave the database and the API untouched.

## 4. Cron triggers

`wrangler.jsonc` declares:

```jsonc
"triggers": { "crons": ["*/5 * * * *", "0 3 * * *"] }
```

- `*/5 * * * *` → `runMaintenance`: expire payments, retry missing effects,
  submit/poll deliveries, expire subscriptions, redact old SMS payloads, prune
  long-expired auth challenges and sessions.
- `0 3 * * *` → `runCatalogSync`: pull the Shop2Topup catalogue and recompute
  prices (`costUsd × FX + margin`).

After deploy, check Workers → Triggers → Cron Events, and inspect
`cron.maintenance` / `cron.catalog_sync` / `cron.fx_sync` entries in the logs
(Observability is enabled in `wrangler.jsonc`).

### Exchange rate (P2P.army)

The shop sells in Ariary and buys in USD, so every price goes through one number:
`app_settings.fx_usd_mga`, MGA per USD. `src/services/fx.service.ts` refreshes it
from P2P.army (`POST /v1/api/get_p2p_prices`, `USDT`/`MGA` on `binance`), which is
the market where Orange Money MGA actually trades.

- **Cadence** (`0 */6 * * *` in `wrangler.jsonc`): 4 calls a day, ~120 a month,
  against an allowance of 1000 requests a month. Change the expression there,
  not in the code; keep at least an order of magnitude of headroom for manual calls.
- **Safety margin** (`FX_SAFETY_PERCENT`, default 2): the quote's BUY side — what
  we pay in MGA to acquire the dollars — raised by that percentage, rounded up. It
  covers the P2P spread, the transfer fee and the rate moving between the sync and
  the order. `TOPUP_MARGIN_MGA` (500 Ar) is the separate fixed margin per top-up.
- **Which market price**: `FX_PAYMENT_METHOD` pins one payment method (set it to
  the Orange Money code so the shop follows the price it can actually trade at);
  empty uses the most liquid method on the market. Find the code once:
  `curl -X POST https://p2p.army/v1/api/get_popular_p2p_payment_methods -H "X-APIKEY: $FX_API_KEY" -H 'content-type: application/json' -d '{"market":"binance","fiat":"MGA","limit":20}'`
- **Failure and safety**: an unreachable feed, a missing key or a quote outside half
  to twice the rate in use is refused (`fx.sync_failed`, `fx.rate_rejected`) and the
  previous rate stays: the shop never prices on a guessed number. A successful run
  logs `fx.rate_updated` with the raw quote, the margin and the previous rate.
- **By hand**: `PUT /v1/admin/settings` with `{"fxUsdMga": …}` overrides the stored
  rate immediately (the next sync replaces it), and `GET /v1/admin/settings` shows
  the rate currently in effect.

### Catalogue sweep

`POST /v1/admin/catalog/sync` fetches the whole catalogue from Shop2Topup and writes
it in **batches of 15 categories**, remembering the last one written in
`app_settings.catalog_sync`. The maintenance cron continues the sweep every five
minutes, so a catalogue of a few hundred games lands in about an hour without anyone
watching; products and games are deactivated only on the closing run, so a partial
sweep never hides what it has not reached yet. The maintenance cron also starts a
sweep by itself when no product has been synced for 12 hours.

Why batches: a Worker invocation may open **50 subrequests**, and over the Neon HTTP
driver every database call is one of them — a per-row insert for a 300-game catalogue
would spend the whole budget on the games alone. The traversal is therefore two
paginated passes over `/catalog/categories` and `/catalog/subcategories` (their
`categoryId` filter is optional), the games go in one statement and the products of a
batch in another. Watch it with `GET /v1/admin/settings`, the `catalog_sync` row, or
the `cron.maintenance` log line, whose `catalogSynced` counts the products written.



## 5. Cloudflare WAF and rate limiting

The in-memory limiter in `src/lib/rate-limit.ts` only protects one Worker
isolate and resets on deploy; it is a convenience layer, never the production
control. The real limits are Cloudflare rules on the zone
(**Security → WAF**): a custom rule for admin access, then rate-limiting rules
for the paths below.

**This repository does not create these rules. They are not active until they
are created in the dashboard (or with the Cloudflare API/Terraform) and tested.**
Treat every rule as absent until the verification step at the end of this
section passes.

Thresholds are per client IP and sit slightly above the application's own caps
(which stay in place): the edge absorbs distributed abuse and isolate resets,
while the Worker still enforces the business limit and answers
`429 RATE_LIMITED`.

### 5.1 Custom rules (WAF)

| Rule | Expression | Action |
| --- | --- | --- |
| Admin network | `http.request.uri.path starts_with "/v1/admin"` and `ip.src ne <office IP>` | Block |
| API docs | `http.request.uri.path in {"/docs" "/openapi.json"}` | Block |

### 5.2 Rate-limiting rules

| Rule | Expression | Threshold | Action | Mitigation |
| --- | --- | --- | --- | --- |
| Auth request (mail bombing) | `http.request.uri.path eq "/v1/auth/request"` | 20 requests / 600 s | Block | 10 min |
| Auth verify (brute force) | `http.request.uri.path in {"/v1/auth/verify" "/v1/auth/magic-link/verify"}` | 30 / 600 s | Block | 10 min |
| Admin auth | `http.request.uri.path in {"/v1/auth/admin/request" "/v1/auth/admin/verify" "/v1/auth/admin/magic-link/verify"}` | 10 / 600 s | Block | 30 min |
| Checkout | `http.request.uri.path starts_with "/v1/checkout"` | 30 / 600 s | Block | 10 min |
| Player verification | `http.request.uri.path eq "/v1/player/verify"` | 60 / 300 s | Managed Challenge | 5 min |
| Admin API | `http.request.uri.path starts_with "/v1/admin"` | 60 / 60 s | Managed Challenge | 10 min |
| SMS webhook | `http.request.uri.path eq "/v1/webhooks/macrodroid"` | 120 / 60 s | Block | 1 min |
| Supplier webhook | `http.request.uri.path eq "/v1/webhooks/shop2topup"` | 300 / 60 s | Block | 1 min |
| API burst | `http.request.uri.path starts_with "/v1/"` | 300 / 60 s | Managed Challenge | 1 min |

Notes:

- Cloudflare offers only some counting periods depending on the plan. If
  `600 s` is unavailable, scale proportionally to a `60 s` window (20/600 ≈
  2/60, 30/600 ≈ 3/60).
- Use **Block** where a machine client must never retry (auth, checkout,
  webhooks); use **Managed Challenge** for browser bursts (`/v1/admin`,
  `/v1/player/verify`, the whole API) so a real customer is not locked out.
- Bot Fight Mode on the zone is a useful complement, not a replacement.
- Optional hardening: put `/v1/admin` behind Cloudflare Access (service token
  for the admin UI) in addition to the admin session cookie.

### 5.3 Verify a rule before calling it done

The application's own `X-RateLimit-*` headers and its `429 RATE_LIMITED` JSON
come from the in-memory limiter and are **not** proof that an edge rule
exists. Verify against Cloudflare:

1. Temporarily lower the target rule to 3 requests/minute.
2. Send 4 requests and inspect where the block comes from — the 4th must be a
   Cloudflare response (challenge or block page), not the API's JSON envelope
   (the Worker's own limit for `/v1/auth/request` is 10 per 10 min, so it
   would not block at 4):

   ```bash
   for i in $(seq 1 4); do
     curl -s -o /dev/null -D - -X POST https://api.staoky.fondeo.store/v1/auth/request \
       -H 'content-type: application/json' -d '{"email":"probe@example.test"}' \
       | grep -iE '^HTTP|cf-mitigated|retry-after';
   done
   ```

3. Confirm the matching event in **Security → Events**, then restore the real
   threshold.

Until this passes, the rule is documented but unverified.

## 6. MacroDroid (Orange Money → backend)

On the phone: Triggers → SMS received → from the Orange Money shortcode.
Action: HTTP POST.

- URL: `https://api.staoky.fondeo.store/v1/webhooks/macrodroid`
- Method: POST
- Header: `Content-Type: application/json`
- Header: `x-sms-gateway-secret: <MACRODROID_WEBHOOK_SECRET>`
- Body:

```json
{
  "sender": "[sms_sender]",
  "message": "[sms_message]",
  "receivedAt": "[sms_received_date]",
  "provider": "MacroDroid"
}
```

The endpoint always answers `200` for duplicates so the phone stops retrying.
Confirmed payments are matched and delivered automatically; unmatched messages
are stored for the admin to resolve. Optional: set `MACRODROID_IP_ALLOWLIST`
to the phone's fixed egress IPs (mobile carriers rotate addresses, so this is
often impractical).

Test it manually before going live: send a real 1 Ar transfer with a test
reference and check `GET /v1/admin/payment-events`.

## 7. Shop2Topup webhook

In the Shop2Topup dashboard, register:

`https://api.staoky.fondeo.store/v1/webhooks/shop2topup`

Events: `order.completed`, `order.refunded` (and `webhook.test` for the
handshake). Copy the signing secret into `S2U_WEBHOOK_SECRET`. The Worker
verifies `X-Shop2Topup-Signature: sha256=<hex>` over the raw body with
HMAC-SHA256 and answers within the supplier's 10-second window.

Webhooks are an optimisation: the five-minute cron polls `GET /orders/:id` for
anything left `SUBMITTED`, so a missed webhook delays updates but never loses
delivery state.

## 8. Email

- Transactional (verification, password reset): Mailrelay.
  `MAIL_PROVIDER=mailrelay`, `MAILRELAY_TOKEN` secret, `MAIL_FROM` verified in
  the Mailrelay dashboard.
- Marketing (newsletters, campaigns): SendPulse, used outside this API. The
  customer list stays the source of truth; export/sync from the admin API, do
  not let the marketing tool write back.

`MAIL_PROVIDER=console` is allowed **only** in development; production refuses
it. The console transport prints only the recipient and subject unless
`MAIL_DEBUG_BODY=true` is set locally, which is the explicit opt-in that lets a
developer read an OTP in the terminal. Never enable it in production (`src/env.ts`
refuses that). The magic link points
at `APP_BASE_URL/auth/magic?token=…`, so the Pages app must expose that route
and POST the token to `/v1/auth/magic-link/verify`.

## 9. Storage

No object storage is used today: game images are URLs from the catalogue, and
no customer files are uploaded. If avatars or receipts are added later, use R2
and store only the object key in Postgres; do not serve private files from a
public bucket. R2 is intentionally absent from this deployment.

## 10. Test database

`.env.test` must point at the `test` Neon branch. The integration suite runs
`truncate … cascade` on every test, so this is non-negotiable:

```bash
# .env.test (never committed; see .env.example for the keys)
DATABASE_URL=postgresql://…-pooler…/neondb?sslmode=require
ENVIRONMENT=test
INTEGRATIONS_MODE=fake
ADMIN_EMAIL=owner@staoky.test
AUTH_PEPPER=<32+ random characters>
APP_BASE_URL=http://localhost:3000
MAIL_PROVIDER=memory        # tests read the OTP from memory, never from logs
```

Apply migrations to that branch once, then:

```bash
npm run test:unit
npm run test:integration
```

On a low-end machine run one heavy command at a time; the two integration
files take several minutes because every request crosses the network to Neon.

## 11. Go-live checklist

- [ ] Neon production branch created, migrations applied
- [ ] Plans, games, products and settings created through the admin API
- [ ] `ADMIN_EMAIL` is the owner's real mailbox and can receive the sign-in email
- [ ] All secrets set for `-e production`
- [ ] `wrangler deploy --dry-run` passes, then deploy
- [ ] Custom domain resolves, TLS valid
- [ ] Front end deployed (`web/`, Worker `staoky-web`), `staoky.fondeo.store` resolves
- [ ] `staoky.fondeo.store` serves the CSP with `connect-src … api.staoky.fondeo.store`, `/games` lists the catalogue
- [ ] `GET /v1/health?deep=1` returns 200
- [ ] WAF rules active, `/v1/admin` restricted
- [ ] Cron triggers listed, first maintenance run observed in logs
- [ ] `FX_API_KEY` set, first `fx.rate_updated` observed, live rate recorded in `app_settings`
- [ ] Shop2Topup webhook registered and `webhook.test` returns 200
- [ ] MacroDroid macro installed, a real small transfer is matched end to end
- [ ] A first real order is delivered and appears in the admin dashboard
- [ ] Mailrelay verified (SPF/DKIM on the sending domain) and a real OTP and magic link received
- [ ] Backups / PITR window confirmed on Neon
