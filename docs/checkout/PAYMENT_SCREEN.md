# Staoky — Checkout: flow, implementation and limitations

| | |
|---|---|
| **Status** | Phase 1 implemented, then **Phase 0 auth-first backend hardening applied** on `security/remediation-phase1`. Not deployed. The `web-v3` checkout UI and legacy Astro `web/` still call the now-closed guest flow and need a separate frontend migration. |
| **Scope** | Real checkout journey: pack → player → email/OTP → order → Orange Money payment screen → polling → delivered. |
| **Out of scope** | Phase 2 (API-backed account order history, PDF receipt), Admin Dashboard, production deploy. |
| **Source of truth** | `docs/API.md`, `docs/ARCHITECTURE.md`, `src/routes/checkout.routes.ts`, `src/routes/orders.routes.ts`, `src/services/catalog.service.ts`, `web-v3/`. |

---

## 1. Current backend flow (authoritative)

The money flow is implemented in the API. The storefront consumers listed in
§2.2 have **not** been migrated to the auth-first contract yet (Phase 0 was
backend only). Exact shapes are in `docs/API.md` and the state machine in
`docs/ARCHITECTURE.md`.

```http
GET  /v1/games/{code}                    # editions[].id + products[].requirements
POST /v1/player/verify                   # public, 30 / 5 min
     { productId, playerId, requirements } → 200 { player: { playerName, region, cached } }

# Auth first: customer session is required for every membership and order.
POST /v1/auth/request  { email, method: "OTP" }            # 10 / 10 min → 202 accepted
POST /v1/auth/verify   { email, code }                     # → 200 { customer, session }
     Set-Cookie: staoky_session=… (HttpOnly, Secure, SameSite=Lax)

GET  /v1/me/membership
POST /v1/me/membership/checkout { planCode: "FREE" | "CLASSIC" | "PREMIUM" }   # session
     → 201/200 { plan, payment | null, instructions | null }
     # Paid plans stage a PENDING payment; existing entitlement stays untouched
     # until the payment is confirmed.
GET  /v1/me/membership/pending-payment                    # session; private, no-store
     → 200 { pendingPayment: { id, reference, status, amountMga, expiresAt,
                               targetPlan, instructions } | null }
PUT  /v1/me/membership/selection { games: ["<edition code>"] }   # when plan limits games
POST /v1/orders { productId, playerId, requirements?, idempotencyKey?, gameId? }   # session
     → 201/200 { order, payment, instructions, reused }
GET  /v1/orders/{id}                      # session; order + payment + timeline

# Legacy compatibility (guest checkout is closed):
POST /v1/checkout/start    { email }      # OTP-only alias of /v1/auth/request; no account/session/order
POST /v1/checkout/complete                # requires session; alias of /v1/orders
     { productId, playerId, requirements?, idempotencyKey?, gameId? }
     → 200 { status:"membership_required", customer, membership }   # no order
     → 201 { status:"order_created", customer, order, payment, instructions }
```

Facts that constrain the UI (unchanged):

- **The payable amount is `payment.amountMga`**, computed server-side. The
  catalogue is prerendered with `force-cache`, so the card price can be stale.
- `playerId` matches `^[A-Za-z0-9._:@#-]{1,64}$`; spaces are stripped.
- A regional game requires `gameId` (`editions[].id`).
- The membership gate: no subscription → `membership_required`; FREE activates
  with no payment but covers **one game**, so the selection must be set before
  ordering.
- Active paid period → another paid plan is `409 CONFLICT` (no proration or
  early upgrade); active trial/paid → FREE is `409 CONFLICT`. Existing
  entitlement is preserved through pending-payment rejection, expiry and plan
  switching until a new payment is confirmed.
- Payment amount, reference and Orange Money recipient instructions are frozen
  on the payment when issued. UI recovery through `GET
  /v1/me/membership/pending-payment` or `GET /v1/orders/{id}` returns the same
  original instructions after settings changes.
- An order idempotency key is bound to one purchase intent (product, player,
  edition, normalized requirements); a mismatch returns `409
  IDEMPOTENCY_MISMATCH`. Exact arbitrary-request binding would require storing a
  request hash (migration not in Phase 0).
- The session cookie is host-only for the API, so authenticated reads are
  browser-side `fetch(..., { credentials:'include' })`.

---

## 2. What was implemented (Phase 1)

### 2.1 Additive API fields (approved)

`src/services/catalog.service.ts` now returns, on `GET /v1/games/{code}`:

- `editions[].id` — the edition `games.id`, sent as `gameId`.
- `editions[].products[].requirements` — the normalized supplier fields
  (`fieldName`, `dataType`, `placeholder`, `selectOptions`, `required`,
  `minLength`, `maxLength`), derived from `game_products.requirements`.

Both are additive; existing fields are unchanged. `src/openapi.ts` documents
`editions[].id`, and `docs/API.md` explains both.

### 2.2 The `/checkout` route (Phase 1 UI — stale against Phase 0 backend)

> **Migration required before deploy:** the flow below still signs in *during*
> checkout and calls the closed guest contract. Under the current API:
> - `POST /v1/checkout/start` only sends an OTP (`202`); it creates nothing.
> - `POST /v1/checkout/complete` now requires `GET /v1/auth/session` to show an
>   authenticated customer (`subjectType === 'CUSTOMER'`), rejects the legacy
>   `email`/`code` payload (401), and never creates an account/session/order.
> - The UI must sign in first via `/v1/auth/request` + `/v1/auth/verify` (or
>   existing session), then order via `/v1/orders` (or authenticated
>   `/v1/checkout/complete`). `GET /v1/auth/session` is the client-side guard;
>   API authorization remains authoritative.
> - The guest path no longer exists: unauthenticated order creation returns
>   `401 UNAUTHENTICATED`. Membership checkout (including FREE) also requires a
>   session.

- `web-v3/app/checkout/page.tsx` — server shell, `robots: noindex`, a Suspense
  boundary around the client flow.
- `web-v3/components/CheckoutFlow.tsx` — the Phase 1 journey:
  1. load the pack and its edition from the URL (`?pack=<productId>&game=<editionCode>`);
  2. player ID + requirement fields → `POST /v1/player/verify`;
  3. email → `POST /v1/checkout/start`; six-digit code →
     `POST /v1/checkout/complete` with a per-attempt `idempotencyKey`;
  4. on `membership_required`: `POST /v1/me/membership/checkout {FREE}`,
     `PUT /v1/me/membership/selection {games:[edition.code]}`, then
     `POST /v1/orders` with the same key;
  5. payment screen: amount, reference, Orange Money number/name, countdown,
     copy buttons, French steps, and a status line;
  6. poll `GET /v1/orders/{id}` every 5 s, stop at a terminal state.
- `web-v3/components/PackPicker.tsx` — "Commander" now links to `/checkout`
  instead of the hardcoded `/orders/ST-4821`.
- `web-v3/lib/checkout.ts` — pure helpers (player ID, requirement validation,
  error copy, terminal states), all unit-tested.
- `web-v3/app/globals.css` — three small reuse rules (`.field select`,
  `.checkout-form-shell`, `.checkout-steps`) built from the existing tokens.

**Legacy Astro `web/` impact (verified consumers):**
- `web/src/lib/api/orders.ts` exports `startCheckout`/`completeCheckout`/
  `createOrder`; `web/src/components/BuyPanel.tsx` calls them for the legacy
  storefront checkout.
- `BuyPanel` already has two branches: a signed-in branch that calls
  `POST /v1/orders` (still works), and a signed-out guest branch that calls
  `startCheckout` then `completeCheckout`. The guest branch is now broken:
  `startCheckout` only sends an OTP (creates no account/session/order) and
  `completeCheckout` answers `401 UNAUTHENTICATED` (legacy email/code fields
  ignored, no account/session/order created). Signed-out customers must sign in
  first; until the guest branch is migrated or removed it cannot complete a
  purchase.
- `/v1/auth/*` OTP flow, catalogue reads and public player verification remain
  working for legacy consumers that only browse or sign in.

### 2.3 What the payment screen never does

- It never uses the catalogue price as the payable amount: it displays
  `payment.amountMga` (falling back to the server `order.totalMga` only when no
  payment payload exists).
- It never exposes a secret; the Orange Money number comes from the API.
- It always sends a `gameId` from `editions[].id` for regional games.
- It reuses `lib/api.ts`, `lib/format.ts`, `lib/auth.ts`, and the existing form
  classes; no new dependency and no design-system change.

---

## 3. States and error handling (French)

| State / code | UI |
|---|---|
| `AWAITING_PAYMENT` / `PENDING` | "En attente du paiement" + instructions + countdown |
| `PAID` | "Paiement reçu — le pack est en cours d'envoi" |
| `SUBMITTING` / `SUBMITTED` | "Envoi en cours" |
| `DELIVERED` | "Commande livrée" + order number |
| `REFUNDED` | "Commande remboursée" |
| `REVIEW_REQUIRED` | "Commande en vérification" |
| `DELIVERY_FAILED` | "Livraison interrompue — nouvelle tentative programmée" |
| `EXPIRED` / `CANCELED` | message + "Recommander" (new key, back to the form) |
| `PLAYER_NOT_FOUND` (422) | "Cet identifiant de jeu est introuvable" |
| `UNAUTHENTICATED` (401) | "Code invalide ou expiré" + resend |
| `MEMBERSHIP_REQUIRED` (402) | free-plan activation then order (automatic) |
| `GAME_NOT_ALLOWED` (403) | plan message (see limitation 4.2) |
| `CONFLICT` (409) | offer changed; back to the game |
| `RATE_LIMITED` (429) | wait and retry |
| `UPSTREAM_ERROR` (502) | player check unavailable; retry |
| `NETWORK` | server unreachable; retry |

Polling stops at `DELIVERED`, `REFUNDED`, `REVIEW_REQUIRED`, `DELIVERY_FAILED`,
`EXPIRED`, `CANCELED` (5 s cadence).

---

## 4. Remaining limitations

1. **The order page and account history are still demos.** `/orders/[id]` and
   `/account` keep hardcoded data. Phase 2 replaces them with `GET /v1/orders`.
2. **FREE is bound to one game.** If a customer already has FREE on another game,
   `createOrder` answers `GAME_NOT_ALLOWED`; the UI shows the French message but
   cannot switch the selection (plan rules allow one change per period). A
   "change my game" action is Phase 2.
3. **`checkout/complete` recovery.** The OTP is single-use, so a lost 201 from
   the old guest contract could not be replayed with the same code. After the
   Phase 0 auth-first change, `/v1/checkout/complete` is an authenticated alias
   of `/v1/orders` and can be retried with the same session and
   `idempotencyKey` (mismatched payloads return `409 IDEMPOTENCY_MISMATCH`).
   Recovering the order in the current UI through `GET /v1/orders` remains
   Phase 2/frontend work.
4. **Catalogue prices can be stale before order creation.** The summary shows the
   card price with an explicit `*`, and the payable amount is always the server
   `payment.amountMga`.
5. **`instructions.steps` (English) are ignored.** The screen renders its own
   French steps from the amount/number/reference.
6. **No PDF receipt.** The order page's "Télécharger le PDF" is still the demo
   button (Phase 2).
7. **Verified with a mocked API, not a live Worker.** Playwright intercepted
   `/v1/**`; the API paths themselves are covered by integration tests.

---

## 5. Test evidence

Run on the project machine, one heavy command at a time.

| Command | Result |
|---|---|
| `npm run typecheck` (API, Phase 0 final) | **PASS** |
| `npm test` (API, full suite, Phase 0 closure, `.env.test` isolated branch) | **PASS** — 32 files, 226 tests |
| `npx vitest run test/unit` | **PASS** — 19 files, 115 tests |
| `npx vitest run test/integration/checkout.test.ts` (Phase 0 rewrite) | **PASS** — 8 tests (OTP alias, anonymous `/complete` refused, auth `/complete`, idempotency payload binding) |
| `npx vitest run test/integration/subscription-checkout.test.ts` (Phase 0 closure) | **PASS** — 15 tests (staging/activation, conflicts, pending-payment endpoint, immutability, preservation, cancellation, legacy fallback, malformed metadata, immutable price after a plan price change) |
| `npx vitest run test/integration/flow.test.ts` (Phase 0 final) | **PASS** — 18 tests (incl. SMS and manual-match underpayment refusal) |
| `npx vitest run test/integration/checkout-catalogue.test.ts` | **PASS** — 2 tests (edition id + requirements; FREE + selection + `gameId` order) |
| `npx vitest run test/integration/webhooks.test.ts` `webhooks-s2u.test.ts` `macrodroid-replay.test.ts` | **PASS** — 22 tests (webhook auth/freshness/replay, supplier HMAC) |
| `npm run typecheck` (web-v3, Phase 1 historical) | **PASS** (not re-run in Phase 0; frontend not changed) |
| `npm test` (web-v3, Phase 1 historical) | **PASS** — 5 files, 23 tests (not re-run in Phase 0) |
| `npm run build` (web-v3, Phase 1 historical) | **PASS** — `next build` compiles; `/checkout` is prerendered **static** (`○ /checkout`), no dynamic-rendering regression (not re-run in Phase 0) |
| Playwright, mocked `/v1/**`, 1440 px and 390 px (Phase 1 historical) | Checkout walked to the payment screen and to "Commande livrée"; reference and amount visible; FREE path called `checkout → membership/checkout → selection → orders`; no CSP violation (only the expected mocked 401 on `/v1/me/review-invite`) — **stale against the Phase 0 auth-first backend, frontend migration pending** |

One combined run of `checkout.test.ts` + `flow.test.ts` during Phase 1 produced
a single 500 in the idempotency test; it passed when re-run alone, so it was
recorded as a transient Neon HTTP failure. The Phase 0 closure full suite above
passed cleanly (226 tests).

Screenshots: `/tmp/opencode/checkout-1440.png`, `checkout-390.png`,
`checkout-delivered-390.png`, `checkout-form-390.png`.

---

## 6. Acceptance criteria — verified

- Selecting a pack opens a real checkout, not `/orders/ST-4821`. ✅
- A wrong player ID shows `PLAYER_NOT_FOUND` copy; a valid one shows the name. ✅
- The payment screen shows the **server** amount and reference, with copy buttons
  and a live countdown. ✅
- The screen reflects `CONFIRMED`/`DELIVERED` without a manual refresh, and
  `EXPIRED`/`membership_required` each have a next action. ✅
- French copy for every documented error/state. ✅
- No hardcoded fake reference. ✅
- Responsive at 390/1440, keyboard-reachable (`labels`, `aria-live`, `role=alert`).
  ✅ (Playwright; automated axe/WCAG audit still pending.)

---

## 7. Decisions (approved before implementation)

1. Complete checkout flow — **approved**. 2. Dedicated `/checkout` route —
**approved**. 3. Additive `gameId` + requirements fields — **approved and
implemented**. 4. FREE activation then continue — **approved; the one-game
selection was added because the API requires it**. 5. Poll every 5 s and stop at
terminal states — **approved and implemented**.

### 7.1 Membership gate — approved product behaviour

Supersedes decision 4 for the membership step. When a signed-in customer starts a
top-up with no eligible membership (`402 MEMBERSHIP_REQUIRED` or
`403 GAME_NOT_ALLOWED` from `POST /v1/orders`):

1. **No silent FREE activation.** The checkout never selects or activates a plan
   on the customer's behalf.
2. Show a compact **membership-required** state in the checkout, with the reason
   (`no plan` or `game outside the current selection`) and the plans link.
3. Link to the plans page; the customer leaves the order journey there.
4. Require an **explicit plan selection** — FREE, CLASSIC or PREMIUM — on the
   membership page (`POST /v1/me/membership/checkout`, plus the game selection
   when the plan has a game limit).
5. Require **authentication** before any membership activation or purchase:
   `GET /v1/auth/session` guards the pages, and the API remains authoritative.
6. After activation, return to the **same game/product context** (product,
   edition, player ID and requirement values preserved).
7. **Revalidate before ordering**: refresh the pack and re-verify the player ID
   (`POST /v1/player/verify` / the order call's own check) before
   `POST /v1/orders`, so a stale price, removed pack or changed edition cannot be
   ordered from the gate.

Subscription selection and top-up ordering remain **separate purchase journeys**:
the plan is bought and confirmed on the membership page, the top-up is ordered
afterwards and paid on its own Orange Money payment.

**Status: product decision recorded, not implemented.** The current Phase 1
`CheckoutFlow` still activates FREE automatically (`POST /v1/me/membership/checkout
{FREE}` followed by the selection and the order) and has no membership-required
screen or plans-page round trip. No frontend file was changed by this decision.

---

## 8. Next step

Phase 0 backend hardening is implemented on `security/remediation-phase1`
(awaiting review/approval; no commit/push/deploy). Before any deploy, migrate
`web-v3` checkout to the auth-first contract (`/v1/auth/session` guard,
`/v1/auth/request` + `/v1/auth/verify` sign-in before ordering, `/v1/orders`,
and `GET /v1/me/membership/pending-payment` recovery); the legacy Astro `web/`
guest branch (signed-out checkout in `BuyPanel`) remains broken by the closed
guest path until migrated or removed (its signed-in `POST /v1/orders` branch
still works).
Phase 2 only after a separate report and approval: API-backed `/orders/[id]`
and `/account` history, order recovery after a lost checkout response, FREE
game change, and the PDF receipt. Admin Dashboard is tomorrow's scope and is not
started.