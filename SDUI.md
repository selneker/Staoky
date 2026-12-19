# SDUI — Staoky front end: screens and pages

The screen inventory for the customer shop and the back-office. It is derived from
what this API actually exposes (`src/routes/`, `docs/API.md`) and from the tokens
in `DESIGN.md`; it describes surfaces, states and data, not layouts.

Scope: two surfaces on one Cloudflare Pages project (`staoky.fondeo.store`),
served against this API (`api.staoky.fondeo.store`). **Fondeo is out of scope**:
no reseller POS, no wallet, no shared session or database.

## 1. Rules every screen inherits

| Topic | Rule |
| --- | --- |
| API calls | Base URL from configuration. `credentials: "include"` on every call: sessions are HttpOnly cookies. Writes must send an allowed `Origin` (CSRF guard). |
| Bootstrap | `GET /v1/auth/session` once per page load. `authenticated: false` → anonymous; `subjectType: CUSTOMER` → shop; `ADMIN` → `/admin` only. |
| Money | Integer Ariary from the API; display `12 500 Ar`. Never recompute a price in the browser: `priceMga`, `totalMga`, `amountMga` are authoritative. A price guard runs server-side, so a stale price is refused, not silently charged. |
| Payment reference | Always `ST-XXXXXX`, shown in `code-chip` (mono), copyable, with a countdown to `expiresAt` (default 30 min). |
| Polling | `/orders/[id]` and the membership payment panel poll every 5 s until a terminal status (*DELIVERED, CANCELED, EXPIRED, REFUNDED, REVIEW_REQUIRED*) and stop on unmount. |
| Errors | Read `error.code`, not the HTTP status or the message: `MEMBERSHIP_REQUIRED`, `GAME_NOT_ALLOWED`, `PLAYER_NOT_FOUND`, `RATE_LIMITED` (honour `Retry-After`), `CONFLICT`, `VALIDATION_ERROR`, `UPSTREAM_ERROR`. Show `error.requestId` in small mono on failure ("référence à citer au support"). |
| Auth | Passwordless only: 6-digit code (10 min, 5 attempts) or magic link (15 min). No password, no sign-up, no reset screen. First successful verification creates the account. |
| Copy | French, addressed to the player. `DESIGN.md` analyses another site: keep its tokens and components, never its page names, model pages or wordmark. |
| Design | Tokens, type scale and components from `DESIGN.md` (Inter / Source Serif 4 / JetBrains Mono as substitutes). Ivory canvas, oat surfaces, hairlines, one near-black band per page, colour only in game artwork. Every page ends in the dark footer band. |
| Touch | Visual sizes stay as `DESIGN.md` defines them; hit areas are ≥ 44×44 px on touch with 8 px between neighbours. |

## 2. Route map

```
/                          home
/plans                     membership plans
/games                     catalogue
/games/[code]              game + buy panel (verify player → email code → order)
/orders/[id]               order, payment instructions, status timeline
/sign-in                   email → code or magic link
/auth/magic                magic-link landing (POST token, then redirect)
/account                   profile, membership summary, recent player checks
/account/membership        plan, selection, trial, renewal, cancel
/account/orders            order history
/legal                     terms, privacy, refunds
404                        not found

/admin/sign-in             administrator sign-in (owner address only)
/admin                     dashboard: KPIs, alerts, revenue/profit series
/admin/orders              orders, filters, search
/admin/orders/[id]         order detail + reconcile / retry / approve / refund
/admin/payments            payments, confirm / reject
/admin/payment-events      SMS inbox, manual match
/admin/customers           customers
/admin/customers/[id]      customer detail, suspend / reactivate
/admin/subscriptions       memberships + selection
/admin/catalog             games, products, plans, supplier sync
/admin/supplier            wallet + supplier transactions
/admin/settings            FX, margin, Orange Money number
/admin/audit               audit trail
```

No `/checkout` route: the buy flow lives in the game page as a three-step panel.
Checkout state (product, player ID, requirement fields) does not survive a
reload anyway, so a reload restarts the panel with the values kept in memory.
Ordering requires a signed-in customer session: signed-out visitors sign in with
`POST /v1/auth/request` + `POST /v1/auth/verify` before ordering (guest checkout
is closed; `/v1/checkout/start` only emails an OTP and `/v1/checkout/complete`
requires a session and never creates an account/session). Creating an order is
idempotent through `idempotencyKey`, generated once per panel attempt and
reused on retry; reusing a key with a different payload is
`409 IDEMPOTENCY_MISMATCH`.

## 3. Shop

| Route | Screen | Auth | API | Must handle |
| --- | --- | --- | --- | --- |
| `/` | Home | none | `GET /v1/games`, `/v1/plans` | Signed-out vs signed-in CTA; no games yet (catalogue not synced) |
| `/plans` | Plans | none | `GET /v1/plans`, `GET /v1/auth/session` | No plan on sale; already active; trial available vs used |
| `/games` | Catalogue | none | `GET /v1/games` | Empty catalogue; out-of-stock games still listed; search by name (client side) |
| `/games/[code]` | Game + buy panel | none → customer on order | `GET /v1/games/{code}`, `POST /v1/player/verify`, `POST /v1/auth/request`, `POST /v1/auth/verify`, `GET /v1/auth/session`, `POST /v1/orders` | Unknown code (404); product out of stock; dynamic requirement fields; player not found; membership gate; rate limit; network retry |
| `/orders/[id]` | Order + payment | customer | `GET /v1/orders/{id}`, `POST /v1/orders/{id}/cancel` | Every order status, payment rejected, expiry, cancel window, session lost |
| `/sign-in` | Sign-in | none | `POST /v1/auth/request`, `POST /v1/auth/verify` | Wrong/expired code, attempts left, resend cooldown, rate limit |
| `/auth/magic` | Magic link | none | `POST /v1/auth/magic-link/verify` | Expired or already-used token; missing token |
| `/account` | Account | customer | `GET/PATCH /v1/me`, `GET /v1/me/membership`, `GET /v1/me/player-checks` | No membership; name/phone validation; phone in `+261` / `0` form |
| `/account/membership` | Membership | customer | `GET /v1/me/membership`, `POST /v1/me/membership/trial`, `PUT /v1/me/membership/selection`, `POST /v1/me/membership/cancel`, `POST /v1/me/membership/checkout`, `GET /v1/me/membership/pending-payment` | Trial used; pending payment and frozen instructions; period end; selection locked; plan change conflict; 409 |
| `/account/orders` | Orders | customer | `GET /v1/orders` | Empty history; pagination |
| `/legal` | Legal | none | — | — |
| `404` | Not found | none | — | — |

Shared page anatomy (shop): `nav-bar` with `nav-pill` items and the current
section marked `nav-pill-active`; a `hero-statement` opening each page (bold sans
phrase running into a serif sentence); content on hairlines, not cards; the dark
`footer` band closing the page.

### `/` — Home

- Hero statement, then the three steps that define this business: *choose a game →
  command with your player ID → pay by Orange Money, delivered in seconds*.
- `announcement-card` row: the two memberships, price from `/v1/plans`, one
  `button-primary` ("Commencer"), the trial mentioned only when available.
- `feature-tile` row: the best games (art slot, `button-related` dots, region,
  "à partir de X Ar"); "Tout le catalogue →".
- Sign-in state from `/v1/auth/session`: anonymous shows "Se connecter"; a
  customer shows "Mon compte".

### `/plans` — Plans

Comparison of Classic (5 games, your choice, changeable once per period) and
Premium (all games, 3-day trial once). Rows as `spec-row` with a hairline top
rule; prices and limits come from the API, never hard-coded.

- Anonymous → `button-primary` "Créer mon compte" → `/sign-in`.
- Signed in, no membership → trial CTA when `canStartTrial`, else plan checkout.
- Trial running → "Essai gratuit, N jours restants" + subscribe CTA.
- Active → "Gérer mon abonnement →" (`/account/membership`), no second purchase.

### `/games` — Catalogue

`feature-tile` grid (four columns desktop, two tablet, one mobile): art slot
(4px radius, fixed aspect), `button-related` dots + region, `heading-sm` name,
`caption` "N packs · à partir de X Ar". Out-of-stock games stay visible with a
`caption` note but never a disabled-looking card: the card opens and the products
carry "Épuisé". Client-side filter by name; no server search exists.

### `/games/[code]` — Game and buy panel

One page, three steps, no route change:

1. **Package.** `release-row` list (name, description, price, stock) — one radio
   list, `select-filter` for a long list. Out-of-stock rows are unselectable with
   the reason in `caption`.
2. **Player.** One field per `requirements[]` entry from the product
   (`fieldName`, `placeholder`, `minLength`, `maxLength`, `selectOptions` →
   select, `required`). `player_id` is the main field, validated client-side on
   `^[A-Za-z0-9._:@#-]{1,64}$`. Submit → `POST /v1/player/verify`; success shows
   `playerName` and `region` ("Compte trouvé : Nom — région"). `422
   PLAYER_NOT_FOUND` is an inline field error, not a page error. When signed in,
   prefill the last `playerId` for this product from `/v1/me/player-checks`.
3. **Sign-in (when signed out) then order.** A signed-out visitor completes
   `POST /v1/auth/request` + `POST /v1/auth/verify` first (the OTP is verified
   there; the session cookie is host-only for the API), or `/v1/checkout/start`
   may be used only as an OTP-only alias of `/v1/auth/request`. Then
   `POST /v1/orders` (or authenticated `POST /v1/checkout/complete`, which
   accepts only the order payload and never creates an account/session) with
   `idempotencyKey`. Answers:
   - `201/200` order created/reused → navigate to `/orders/[id]`;
   - `402 MEMBERSHIP_REQUIRED` → gate panel: "Un abonnement est nécessaire"
     with the plans and a link to `/account/membership` (FREE activation and
     paid checkout both require the session; no order is created);
   - `403 GAME_NOT_ALLOWED` → same gate, naming the reason (game outside the
     current selection);
   - `409 IDEMPOTENCY_MISMATCH` → key reused for a different purchase intent.

The panel is a right-hand sheet on desktop and a full-height sheet on mobile; it
does not navigate away, so the entered player ID survives a failed sign-in or
order attempt.

### `/orders/[id]` — Order and payment

- Header: order number, game, pack, player, amount (names are resolved from the
  catalogue: the order payload carries `gameId` / `productId`, see §8).
- **AWAITING_PAYMENT → the payment block built from `instructions`**: Orange
  Money number and account name, exact amount, reference in `code-chip`, copy
  buttons, the four `steps` returned by the API verbatim, countdown to
  `expiresAt`, then `POST /v1/orders/{id}/cancel` ("Annuler la commande", confirm
  dialog — only unpaid orders can be cancelled, `CONFLICT` otherwise).
- **Payment status** from the same payload: `PENDING` → keep the instructions
  live; `CONFIRMED` → "Paiement reçu"; `REJECTED` → reason + support contact;
  `EXPIRED` → "Délai dépassé" and a CTA to reorder the same product.
- **Order timeline** from `timeline[]` (type, status, message, at) as
  `release-row` hairline rows, newest last: *Commande créée → Paiement en attente
  → Paiement reçu → Envoi au fournisseur → Livrée*.
- Terminal states:
  - `DELIVERED` → confirmation + "Recharger à nouveau →";
  - `SUBMITTING` / `SUBMITTED` → "Livraison en cours, quelques secondes";
  - `DELIVERY_FAILED` → "Notre équipe reprend la commande" (no supplier detail);
  - `REVIEW_REQUIRED` → "Paiement reçu après expiration — un opérateur décide du
    remboursement"; `REFUNDED` → refund recorded;
  - `EXPIRED` / `CANCELED` → closed, reorder CTA.
- If the session is gone: "Se connecter pour revoir cette commande" → `/sign-in`.

### `/sign-in` and `/auth/magic`

Two steps on one page: email → (code | magic link). The API answers 202
identically for known and unknown addresses; the UI must say "Si un compte
existe, un code a été envoyé", never "email inconnu". After `POST /v1/auth/verify`
the cookie is set — redirect to `next` when it is a same-origin path, else `/`.

`/auth/magic?token=…` reads the token, `history.replaceState`s it away, POSTs
`/v1/auth/magic-link/verify`, then redirects. Expired/used tokens get one clear
sentence and a "Recevoir un nouveau lien" link back to `/sign-in`. **This page must
exist on the shop origin before magic links are enabled: the email builds it from
`APP_BASE_URL`.**

### `/account` — Account

Profile (email read-only, name, Malagasy phone via `+261…`/`0…`, `PATCH /v1/me`),
membership summary card (plan, status, ends on, CTA to `/account/membership`),
recent player checks (`/v1/me/player-checks`: player ID, game/product ID, status,
region — the API returns ids only, so label with the ids it has or omit names),
"Mes commandes →", "Se déconnecter" (`POST /v1/auth/logout`, clears both cookies).
`401` mid-session → redirect to `/sign-in?next=/account`.

### `/account/membership` — Membership

One screen that changes shape with `GET /v1/me/membership`:

| State | Screen |
| --- | --- |
| No membership | Two plan cards; trial CTA if `canStartTrial`, else plan checkout |
| `PENDING_PAYMENT` | Payment block (same component as the order page), plan locked, payment reference and countdown |
| `TRIALING` | "Essai Premium — N jours restants" and a subscribe CTA; the trial is always Premium, so there is no selection editor |
| `ACTIVE` | Plan, period end, `cancelAtPeriodEnd` state, selection editor, "Changer de plan" only when the current period ends |
| `PAST_DUE` | Expired notice + renew CTA |

Selection editor: Classic only (`gameLimit: 5`), checkboxes over `/v1/games`,
`PUT /v1/me/membership/selection` with 1–5 game codes. When
`canChangeSelection` is false, render read-only with the reason ("modifiable une
fois par période") and the date of the change. `409` from a second change and
from cancelling a trial must be surfaced as a sentence, not a toast only.
Trial: `POST /v1/me/membership/trial`; `409` means already used or a membership
exists.
Plan checkout: `POST /v1/me/membership/checkout {planCode}` → the same payment
block; reuse (`reused: true`) must not create a second visible payment.

### `/account/orders`

`GET /v1/orders?page=&pageSize=` — hairline rows: date, game/pack, amount
(`totalMga`), `status` pill, link to `/orders/[id]`. Empty state points to
`/games`. `meta.totalPages` drives pagination.

### `/legal`

One page, three anchored sections (terms, privacy incl. data retention, refunds
and late payments), linked from the footer. Content is the owner's, not written
from the API.

## 4. Back-office

Same visual language, denser: `nav-bar` with section pills, mono uppercase column
headers, hairline tables, every destructive action behind a confirm dialog that
names the order number or payment reference and asks for a reason (the API
requires one for confirm, reject, refund and late-payment approval).

| Route | Screen | API | Actions |
| --- | --- | --- | --- |
| `/admin/sign-in` | Owner sign-in | `POST /v1/auth/admin/request` and `/verify` | Code or magic link; no other address can get in |
| `/admin` | Dashboard | `GET /v1/admin/overview`, `/reports/revenue`, `/reports/profit?days=` | 7/30/90-day switch; alert tiles link to the filtered list |
| `/admin/orders` | Orders | `GET /v1/admin/orders?status=&search=&page=` | Row → detail |
| `/admin/orders/[id]` | Order detail | `GET /v1/admin/orders/{id}` | `reconcile`, `retry`, `approve-late-payment` (only when `PAYMENT_AFTER_EXPIRY`), `refund` |
| `/admin/payments` | Payments | `GET /v1/admin/payments?status=&kind=&search=` | `confirm` (amount, payer number, tx ref, reason), `reject` (reason) |
| `/admin/payment-events` | SMS inbox | `GET /v1/admin/payment-events?status=&limit=` | `match` → payment picker |
| `/admin/customers` | Customers | `GET /v1/admin/customers?search=&status=&page=` | Row → detail |
| `/admin/customers/[id]` | Customer detail | `GET /v1/admin/customers/{id}`, `PATCH` | Suspend / reactivate (confirm); their membership and orders |
| `/admin/subscriptions` | Memberships | `GET /v1/admin/subscriptions`, `/{id}/selections` | Read-only list + selections |
| `/admin/catalog` | Catalogue | `GET/POST/PATCH /v1/admin/games`, `/products`, `/plans`, `POST /v1/admin/catalog/sync` | Sync button (long: show progress, disable); price, active, stock, sort, plan price and game limit |
| `/admin/supplier` | Supplier | `GET /v1/admin/supplier/account`, `/supplier-transactions?status=` | Wallet balance; transaction rows with status and attempts |
| `/admin/settings` | Settings | `GET/PUT /v1/admin/settings` | FX rate, top-up margin, Orange Money number and name; read-only env summary |
| `/admin/audit` | Audit trail | `GET /v1/admin/audit-logs?page=&search=` | Filter by action (the only searchable field); read-only |

Dashboard tiles map one-to-one to `overview`: order counts by status, pending
payments, revenue today/month, active/trialing memberships, profit today/month,
and the four alerts (`failedDeliveries`, `reviewRequired`, `unmatchedPayments`,
`staleUploads`) — each alert tile links to the list pre-filtered on it
(`/admin/orders?status=REVIEW_REQUIRED`, `/admin/payment-events?status=UNMATCHED`…).

`/admin/orders/[id]` shows the price snapshot (`unitPriceMga`, `costMga`,
`marginMga`, `fxUsdMga`), the supplier transaction (attempts, last payload
status) and the order timeline. Actions appear only when the status allows them;
a `409` is shown as "l'état a changé, rechargez" and the screen refetches.

Payment matching: the operator reads the SMS (amount, payer number, message) and
searches `/admin/payments?status=PENDING` by reference to pick the target, then
confirms. The match is irreversible in the API, so the dialog repeats amount and
payer before submitting. The event list has no pagination beyond `limit` (max
200) and no search — keep the status filter prominent.

## 5. Components built once

Shop and admin share one kit, built from `DESIGN.md` tokens:

- `NavBar` (`nav-pill`, `nav-pill-active`, mobile menu), `FooterBand`
  (`footer`, `footer-accordion-row`), `HeroStatement`
  (`statement-sans` + `statement-serif`).
- `Button` primary / secondary / small / icon; one `button-primary` per view.
- `GameCard` (`feature-tile` + art slot + `button-related` dots).
- `Money` (integer + `Ar`, non-breaking thousands) and `RefCode` (`code-chip`,
  copy).
- `StatusPill` — monochrome, uppercase mono label, no invented colour (see §8).
- `OrderTimeline` (hairline rows), `PaymentInstructions` (amount, number,
  reference, steps, countdown).
- `Field`, `SelectField`, `TextareaField` (44 px hit area, visible label, error
  text bound to the input), `SearchField`, `SelectFilter`.
- `Table` (mono uppercase headers, hairline rows, no boxes), `Pagination`,
  `EmptyState`, `Skeleton`, `ConfirmDialog` (reason field included), `Toast`,
  `InlineError` (code + `requestId`).
- `AdminShell` (section pills + 1280 column).

## 6. What the front never calls

`/v1/webhooks/*` (signed server-to-server only), `/openapi.json` and `/docs`
(docs are disabled in production), `/v1/health` (uptime monitor, not a screen).

Two endpoints are optional and not screens: `POST /v1/auth/session/rotate` (and
its admin variant) may be called on boot when the session has a few days left;
`GET /v1/admin/me` repeats what `/v1/auth/session` already returns.

## 7. Not building in v1

- Wallet, balance or credit screen — the business has no stored balance (ADR-004).
- Password, reset, or sign-up screens — passwordless by design (ADR-007).
- Reseller/POS flows and anything shared with Fondeo.
- MVola as a selectable payment method: the parser accepts MVola SMS but the only
  operator the API offers is `ORANGE_MONEY`.
- Server-side catalogue search, reviews, favourites, notifications centre, PWA,
  language switch, dark mode.
- Admin screens for creating customers or administrators (one owner address, no
  registration).

## 8. Gaps to close before the screens that depend on them

1. **Status/error colour.** `DESIGN.md` has no success or danger token, and the
   chrome allows no brand hue. Ship `StatusPill` monochrome first; before the
   first form error, add one danger (and one success) text token to `DESIGN.md`
   with a measured ≥ 4.5:1 contrast on `canvas`. Do not pick a hex in a component.
2. **Magic link host.** `APP_BASE_URL/auth/magic` is the frontend. The page must
   ship with (or before) magic-link sign-in, otherwise that method dead-ends on a
   404 on the shop origin.
3. **Orders by customer.** `GET /v1/admin/orders` searches order number, player ID
   and player name — not email or customer ID. `/admin/customers/[id]` needs a
   `customerId` filter added to the API, or its order list is a manual search.
4. **Player check labels.** `GET /v1/me/player-checks` returns `gameId`/`productId`
   without names; either join names in the API or show only the player ID.
5. **Payment number can be null.** `instructions.number` and
   `/v1/payment-details.orangeMoney.number` may be `null` when the shop has not
   configured its Orange Money number: the payment block must refuse to show
   instructions and say the shop is being set up, rather than print "null".
6. **Rate limits are per name and window** (10 requests / 10 min for
   `auth.request` and `checkout.start`, 20 for `auth.verify`). Recovery copy needs
   a cooldown and, on `429`, the `Retry-After` value — not a generic error.
7. **Customer order payloads carry cost and margin.** `GET /v1/orders` and
   `GET /v1/orders/:id` return the full `orders` row, including `costUsd`,
   `costMga`, `marginMga`, `fxUsdMga` and `supplierReference`. The shop must not
   render them, but they are readable in devtools: trim the projection on the
   customer routes before launch.
8. **Order payloads carry ids, not names.** Customer orders expose `gameId` and
   `productId` only, so `/orders/[id]` and `/account/orders` cannot print the game
   and pack without a second lookup. Join `games.name` and `game_products.name` in
   those two responses (the admin list already does).

## 9. Build order

Each step is shippable and verifiable on its own.

1. Shell (nav, footer, tokens, Money, RefCode, Field) + `/games` +
   `/games/[code]` read-only: proves the catalogue, the art slot and the design
   system with no auth.
2. Buy panel: player verify → email code → order created; `/orders/[id]` with
   instructions and polling: proves the money path end to end (fake supplier).
3. `/sign-in`, `/auth/magic`, `/account`, `/account/orders`: proves sessions and
   the cookie/CSRF configuration across origins.
4. `/plans`, `/account/membership` (trial, checkout, selection, cancel): proves
   the membership rules and their `409` copy.
5. Admin floor: `AdminShell`, `/admin/sign-in`, `/admin/orders`,
   `/admin/orders/[id]`, `/admin/payments`, `/admin/payment-events` — the screens
   an operator needs on day one.
6. `/admin` dashboard + series, `/admin/customers`, `/admin/subscriptions`,
   `/admin/catalog`, `/admin/supplier`, `/admin/settings`, `/admin/audit`.
7. `/legal`, `404`, copy and SEO pass, screenshot pass at 390 px and 1440 px.