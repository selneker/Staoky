# Staoky API

Backend for **Staoky**, a gaming top-up shop in Madagascar. Customers sign in
without a password (email code or magic link), subscribe, choose games, verify
their player ID, pay with Orange Money, and the top-up is delivered
automatically through Shop2Topup. A private admin API exposes the back-office:
customers, orders, payments, supplier transactions, prices and profit.

- **Runtime:** Cloudflare Workers (Hono 4, TypeScript strict)
- **Database:** PostgreSQL on Neon (Drizzle ORM, HTTP driver)
- **Supplier:** Shop2Topup reseller API v1 (official contract, Bearer key)
- **Auth:** passwordless — email OTP and single-use magic links, opaque
  HttpOnly session cookies (no passwords, no tokens in storage)
- **Payments:** manual Orange Money / MVola transfers, captured from the phone
  by a MacroDroid macro that posts the raw SMS to a signed webhook
- **Docs:** OpenAPI 3.1 at `/openapi.json`, Swagger UI at `/docs`

Temporary domain: `staoky.fondeo.store` (API on `api.staoky.fondeo.store`).
Staoky is a separate application from Fondeo: its own backend, database,
schema and secrets. Every URL comes from configuration, so moving to an
independent domain is a DNS/var change, not a code change.

This repository contains **the backend only**. The customer frontend is a
separate project (Cloudflare Pages) that consumes this API.

## Business rules encoded in the API

| Rule | Where it is enforced |
| --- | --- |
| Free plan: 1 game, 4 top-ups per rolling week, activated without payment | `subscriptions.service.ts`, `orders.service.ts` |
| Classic plan: 5 games (changeable once per period), unlimited top-ups per month | `subscriptions.service.ts` |
| Premium plan: all games, unchanged | `subscriptions.service.ts` |
| 5-day free trial on every plan, once per customer | `subscriptions.service.ts` (CAS on `customers.trial_used_at`) |
| Fixed 500 Ar margin per top-up, price = max(current price, cost + margin) | `orders.service.ts`, `catalog.service.ts` |
| Subscription and top-up payments are separate; no internal wallet | `payments.kind` = `TOPUP` / `SUBSCRIPTION` |
| Nothing is delivered before a confirmed payment | `delivery.service.ts` refuses to run otherwise |
| One payment is applied once, one supplier order per purchase | CAS updates + persisted supplier UUID + `payments.effect_applied_at` |
| Pending / success / failed / uncertain states are explicit | `orders.status`, `supplier_transactions.status` |

## Authentication (passwordless)

1. `POST /v1/auth/request` with `{ email, method }` (`OTP` or `MAGIC_LINK`).
2. The customer receives a 6-digit code (10 min) or a link (15 min).
3. `POST /v1/auth/verify` with `{ email, code }`, or `POST /v1/auth/magic-link/verify`
   with `{ token }`.
4. The API answers with `Set-Cookie: staoky_session=…; HttpOnly; Secure; SameSite=Lax`
   and the customer profile. A first successful verification creates the account.

The administrator is a single address (`ADMIN_EMAIL`): `/v1/auth/admin/request`
and `/v1/auth/admin/verify` use the same flow with the `staoky_admin_session`
cookie. Any other address gets the same 202 answer and no email. There is no
public admin registration, no password column and no password reset.

API clients that cannot store cookies may send the same session token as
`Authorization: Bearer <token>`. Writes authenticated by the cookie must come
from an allowed `Origin` (CSRF defence); see `docs/SECURITY.md`.

Checkout is auth-first: browsing, choosing a game and package, and
`POST /v1/player/verify` need no account, but every membership (including
`FREE`) and every order require a signed-in customer session. Sign in with
`POST /v1/auth/request` + `POST /v1/auth/verify` first, then order through
`POST /v1/orders`. The legacy guest flow is closed: `POST /v1/checkout/start`
is only an OTP-emailing alias of `/v1/auth/request` (it creates no account,
session or order), and `POST /v1/checkout/complete` requires a customer session
and creates no account or session (it is an authenticated alias of
`/v1/orders`). A first successful `/v1/auth/verify` creates the customer
account.

## Quick start

Requirements: Node.js >= 22, npm, a Neon account (or any PostgreSQL reachable
over HTTP with the Neon driver), and — for real supplier calls — a Shop2Topup
reseller API key.

```bash
npm install

cp .env.example .dev.vars     # fill DATABASE_URL, AUTH_PEPPER, ADMIN_EMAIL
cp .dev.vars .env             # same values for the CLI scripts

npm run db:migrate            # apply drizzle/*.sql to DATABASE_URL
npm run db:seed               # plans, demo games, settings

npm run dev                   # wrangler dev on http://localhost:8787
npx tsx scripts/smoke-s2u.ts  # optional: check the supplier credentials
```

Swagger UI: <http://localhost:8787/docs> — the raw contract is
<http://localhost:8787/openapi.json>.

`INTEGRATIONS_MODE=fake` (the default in `wrangler.jsonc`) uses a deterministic
in-memory supplier so the whole flow can be exercised without credentials or
money. `MAIL_PROVIDER=console` prints the sign-in email to the local terminal;
production refuses it and requires Mailrelay.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Wrangler dev server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit + integration tests (integration needs `.env.test`) |
| `npm run test:unit` | Parser, money, crypto, OTP primitives, supplier client (mocked fetch) |
| `npm run test:integration` | Full flow + passwordless auth against a Neon **test** branch |
| `npm run build` | `wrangler deploy --dry-run` bundle check |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Idempotent seed of plans, demo catalogue and settings |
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
  lib/                    crypto, money, phone, ids, validation, rate limit,
                          logger, pagination, payment instructions
  middleware/app.ts       Context injection, session cookies, CSRF, guards
  integrations/
    s2u/                  Shop2Topup v1 client + fake client + error mapping
    sms/parser.ts         Orange Money / MVola SMS parser
  services/               Business logic (auth, subscriptions, orders, payments,
                          delivery, SMS ingest, webhooks, reporting,
                          reconciliation, audit, settings, mail, catalogue)
  routes/                 public, auth, customer, orders, webhooks, admin, docs
drizzle/                  SQL migrations (committed)
scripts/                  export-openapi, smoke-s2u, env loader
test/
  unit/                   No network, no database
  integration/            Real Postgres (Neon test branch), fake supplier
docs/                     Architecture, deployment, operations, security, …
```

## Tests

```bash
npm run test:unit          # ~5 s
npm run test:integration   # ~6 min on a free Neon branch (network latency)
```

Integration tests use `.env.test`, which points at a **separate Neon branch**
(`test`) and sends mail through the in-memory transport (`MAIL_PROVIDER=memory`)
so the OTP can be read without ever being logged. The suite truncates that
database; never point it at production or at the development branch. See
`docs/DEPLOYMENT.md` § Test database.

Covered end to end: OTP and magic-link sign-in (expiry, replay, attempt limits,
scope isolation, rotation, revocation, CSRF), anonymous player verification and
email-at-checkout (automatic account/session creation, membership gate,
idempotent retry), register → premium trial → player verification → order → SMS
webhook → payment confirmation → automatic delivery → supplier reconcile, plus
idempotent replays, late payments, membership rules, admin authorization and
manual payment confirmation.

## What is not verified yet

The code follows the documented contracts, but no live call has been made
because the credentials are not available in this environment:

- **Shop2Topup**: real API key and webhook secret missing. Use
  `npm run smoke:s2u` first; automated tests mock `fetch`.
- **Orange Money**: no aggregator API is used — payment confirmation comes
  from SMS forwarded by MacroDroid. The parser is tested against real message
  formats, but the phone macro itself must be installed and tested manually.
- **Email delivery**: Mailrelay is implemented but has never sent a real message
  with a verified sender domain; tests use the memory transport.
- **Deployment**: nothing has been deployed. See `docs/DEPLOYMENT.md` for the
  secrets and the go-live checklist.
