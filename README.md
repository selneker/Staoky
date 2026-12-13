# GasyTopup API

Backend for a gaming top-up shop in Madagascar. Customers subscribe, choose
games, verify their player ID, pay with Orange Money, and the top-up is
delivered automatically through Shop2Topup. A private admin API exposes the
back-office: customers, orders, payments, supplier transactions, prices and
profit.

- **Runtime:** Cloudflare Workers (Hono 4, TypeScript strict)
- **Database:** PostgreSQL on Neon (Drizzle ORM, HTTP driver)
- **Supplier:** Shop2Topup reseller API v1 (official contract, Bearer key)
- **Payments:** manual Orange Money / MVola transfers, captured from the phone
  by a MacroDroid macro that posts the raw SMS to a signed webhook
- **Docs:** OpenAPI 3.1 at `/openapi.json`, Swagger UI at `/docs`

This repository contains **the backend only**. The customer frontend is a
separate project (Cloudflare Pages) that consumes this API.

## Business rules encoded in the API

| Rule | Where it is enforced |
| --- | --- |
| Classic plan: 5 games, selection changeable once per period | `subscriptions.service.ts` |
| Premium plan: all games, 3-day trial once per customer | `subscriptions.service.ts` (CAS on `customers.trial_used_at`) |
| Fixed 500 Ar margin per top-up, price = max(current price, cost + margin) | `orders.service.ts`, `catalog.service.ts` |
| Subscription and top-up payments are separate; no internal wallet | `payments.kind` = `TOPUP` / `SUBSCRIPTION` |
| Nothing is delivered before a confirmed payment | `delivery.service.ts` refuses to run otherwise |
| One payment is applied once, one supplier order per purchase | CAS updates + persisted supplier UUID + `payment_effects` guard |
| Pending / success / failed / uncertain states are explicit | `orders.status`, `supplier_transactions.status` |

## Quick start

Requirements: Node.js >= 22, npm, a Neon account (or any PostgreSQL reachable
over HTTP with the Neon driver), and — for real supplier calls — a Shop2Topup
reseller API key.

```bash
npm install

cp .env.example .dev.vars     # fill DATABASE_URL, JWT_SECRET, AUTH_ENCRYPTION_KEY
cp .env.example .env          # same values; used by the CLI scripts

npm run db:migrate            # apply drizzle/*.sql to DATABASE_URL
npm run db:seed               # plans, two demo games, settings
npm run admin:create          # create the first administrator

npm run dev                   # wrangler dev on http://localhost:8787
npx tsx scripts/smoke-s2u.ts  # optional: check the supplier credentials
```

Swagger UI: <http://localhost:8787/docs> — the raw contract is
<http://localhost:8787/openapi.json>.

`INTEGRATIONS_MODE=fake` (the default in `wrangler.jsonc`) uses a deterministic
in-memory supplier so the whole flow can be exercised without credentials or
money. Set `INTEGRATIONS_MODE=live` and `S2U_API_KEY` to call Shop2Topup.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Wrangler dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit + integration tests (integration needs `.env.test`) |
| `npm run test:unit` | Parser, money, crypto, TOTP, JWT, supplier client (mocked fetch) |
| `npm run test:integration` | Full flow against a dedicated Neon **test** branch |
| `npm run build` | `wrangler deploy --dry-run` bundle check |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Idempotent seed of plans, demo catalogue and settings |
| `npm run admin:create` | Bootstrap an administrator (password from `ADMIN_PASSWORD` or generated) |
| `npm run openapi:export` | Write `docs/openapi.json` |
| `npm run smoke:s2u` | Read-only live check of the supplier key (never creates an order) |
| `npm run deploy` | Deploy the Worker (see `docs/DEPLOYMENT.md`; not run automatically) |

## Project layout

```
src/
  app.ts                  Hono app: middleware, routes, error handling
  worker.ts               fetch handler + scheduled handler (crons)
  env.ts                  Zod-validated environment, production requirements
  types.ts                Hono bindings and request identities
  openapi.ts              Hand-written OpenAPI 3.1 document
  db/
    schema.ts             Drizzle schema, enums, partial unique indexes
    client.ts             Neon HTTP Drizzle client
    seed.ts               Demo catalogue + plans + settings
  lib/                    crypto, JWT, TOTP, money, phone, ids, validation,
                          rate limit, logger, pagination, payment instructions
  middleware/app.ts       Context injection, auth guards, error responses
  integrations/
    s2u/                  Shop2Topup v1 client + fake client + error mapping
    sms/parser.ts         Orange Money / MVola SMS parser
  services/               All business logic (auth, subscriptions, orders,
                          payments, delivery, SMS ingest, webhooks, reporting,
                          reconciliation, audit, settings, mail, catalogue)
  routes/                 public, auth, customer, orders, webhooks, admin, docs
drizzle/                  SQL migrations (committed)
scripts/                  create-admin, export-openapi, smoke-s2u
test/
  unit/                   No network, no database
  integration/            Real Postgres (Neon test branch), fake supplier
docs/                     Architecture, deployment, operations, security, …
```

## Tests

```bash
npm run test:unit          # ~4 s
npm run test:integration   # ~2 min on a free Neon branch (network latency)
```

Integration tests use `.env.test`, which points at a **separate Neon branch**
(`test`). The suite truncates that database; never point it at production or
at the development branch. See `docs/DEPLOYMENT.md` § Test database.

Covered end to end: register → premium trial → player verification → order →
SMS webhook → payment confirmation → automatic delivery → supplier reconcile,
plus idempotent replays, amount mismatch, phone matching, membership rules,
admin authentication and manual payment confirmation.

## What is not verified yet

The code follows the documented contracts, but no live call has been made
because the credentials are not available in this environment:

- **Shop2Topup**: real API key and webhook secret missing. Use
  `npm run smoke:s2u` first; automated tests mock `fetch`.
- **Orange Money**: no aggregator API is used — payment confirmation comes
  from SMS forwarded by MacroDroid. The parser is tested against real message
  formats, but the phone macro itself must be installed and tested manually.
- **Mailrelay / SendPulse**: constructed but never called with real
  credentials (`MAIL_PROVIDER=console` by default).

No deployment has been performed. See the final report and
`docs/DEPLOYMENT.md` for the exact steps and required secrets.
