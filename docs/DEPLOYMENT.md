# Deployment

This document describes how to put GasyTopup in production. Nothing here has
been executed: the repository is ready to deploy, but deployment is a
deliberate manual step.

## 0. Prerequisites

- Cloudflare account with a zone for `gasytopup.mg` (DNS managed by Cloudflare)
- Neon account and project (or another Postgres reachable with the Neon HTTP
  driver — Neon is the supported target)
- Shop2Topup reseller account with API key + webhook secret
- An Android phone with the Orange Money SIM and MacroDroid installed
- Mailrelay account (transactional email) — optional at first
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
neon projects create --name gasy-topup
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

Production values are Workers secrets, set once:

```bash
npx wrangler secret put DATABASE_URL            -e production
npx wrangler secret put JWT_SECRET              -e production   # >= 32 chars, random
npx wrangler secret put AUTH_ENCRYPTION_KEY     -e production   # base64 of 32 random bytes
npx wrangler secret put MACRODROID_WEBHOOK_SECRET -e production # >= 16 chars
npx wrangler secret put S2U_API_KEY             -e production
npx wrangler secret put S2U_WEBHOOK_SECRET      -e production   # >= 16 chars
npx wrangler secret put MAILRELAY_TOKEN         -e production   # if MAIL_PROVIDER=mailrelay
```

Generate them locally:

```bash
openssl rand -base64 48   # JWT_SECRET
openssl rand -base64 32   # AUTH_ENCRYPTION_KEY (must decode to exactly 32 bytes)
openssl rand -base64 24   # MACRODROID_WEBHOOK_SECRET / S2U_WEBHOOK_SECRET
```

Non-secret values live in `wrangler.jsonc` under `env.production.vars`
(`ENVIRONMENT`, `INTEGRATIONS_MODE=live`, base URLs, CORS origins). Adjust them
if the domain differs.

`src/env.ts` refuses to boot a production Worker when `JWT_SECRET` is short,
`AUTH_ENCRYPTION_KEY` is missing, the gateway secret is weak, the Orange Money
number is empty, or (in live mode) the supplier key/webhook secret is missing.
A misconfigured deploy fails fast with a clear error instead of running
insecurely.

## 3. Deploy the Worker

```bash
npm run typecheck
npm test                       # unit + integration (against the test branch)
npm run build                  # wrangler deploy --dry-run
npx wrangler deploy -e production
```

The dry run has been verified in this repository: ~1.5 MiB upload, ~280 KiB
gzip, well under the Workers bundle limit.

### Custom domain

Bind the Worker to `api.gasytopup.mg` with a Workers Custom Domain (Workers →
your Worker → Settings → Domains & Routes). Cloudflare creates the DNS record
and the certificate automatically.

If the frontend is served from `gasytopup.mg` (Pages), add that origin to
`CORS_ORIGINS` in `wrangler.jsonc`; it is already set to
`https://gasytopup.mg,https://www.gasytopup.mg`.

## 4. Cron triggers

`wrangler.jsonc` declares:

```jsonc
"triggers": { "crons": ["*/5 * * * *", "0 3 * * *"] }
```

- `*/5 * * * *` → `runMaintenance`: expire payments, retry missing effects,
  submit/poll deliveries, expire subscriptions, redact old SMS payloads.
- `0 3 * * *` → `runCatalogSync`: pull the Shop2Topup catalogue and recompute
  prices (`costUsd × FX + margin`).

After deploy, check Workers → Triggers → Cron Events, and inspect
`cron.maintenance` / `cron.catalog_sync` entries in the logs (Observability is
enabled in `wrangler.jsonc`).

## 5. Cloudflare WAF and rate limiting

The in-memory limiter in `src/lib/rate-limit.ts` only protects one isolate; the
real limit is at the edge. Create these rules on the zone:

| Rule | Expression | Action |
| --- | --- | --- |
| Admin protection | `http.request.uri.path starts_with "/v1/admin"` and not from the office IP | Block (or Managed Challenge) |
| Auth brute force | `http.request.uri.path in {"/v1/auth/login" "/v1/auth/admin/login" "/v1/auth/register"}` | Rate limit 10 req/min per IP |
| SMS webhook | `http.request.uri.path eq "/v1/webhooks/macrodroid"` | Rate limit 120 req/min per IP |
| API burst | `http.request.uri.path starts_with "/v1/"` | Rate limit 300 req/min per IP |
| Documented paths | `http.request.uri.path in {"/docs" "/openapi.json"}` | Block in production (docs are disabled by env anyway) |

Optional hardening: put the admin API behind Cloudflare Access (service token
for the admin UI) in addition to the JWT.

## 6. MacroDroid (Orange Money → backend)

On the phone: Triggers → SMS received → from the Orange Money shortcode.
Action: HTTP POST.

- URL: `https://api.gasytopup.mg/v1/webhooks/macrodroid`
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

`https://api.gasytopup.mg/v1/webhooks/shop2topup`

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

Before Mailrelay is configured, `MAIL_PROVIDER=console` logs the message
content (useful in development, never in production).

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
```

Apply migrations to that branch once, then:

```bash
npm run test:unit
npm run test:integration
```

On a low-end machine run one heavy command at a time; the integration suite
takes about two minutes because every request crosses the network to Neon.

## 11. Go-live checklist

- [ ] Neon production branch created, migrations applied
- [ ] Plans, games, products and settings created through the admin API
- [ ] First administrator created (`npm run admin:create` or a SQL insert), TOTP enabled
- [ ] All secrets set for `-e production`
- [ ] `wrangler deploy --dry-run` passes, then deploy
- [ ] Custom domain resolves, TLS valid
- [ ] `GET /v1/health?deep=1` returns 200
- [ ] WAF rules active, `/v1/admin` restricted
- [ ] Cron triggers listed, first maintenance run observed in logs
- [ ] Shop2Topup webhook registered and `webhook.test` returns 200
- [ ] MacroDroid macro installed, a real small transfer is matched end to end
- [ ] A first real order is delivered and appears in the admin dashboard
- [ ] Mailrelay verified (SPF/DKIM on the sending domain)
- [ ] Backups / PITR window confirmed on Neon
