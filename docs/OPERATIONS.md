# Operations runbook

Everything here is done through the admin API (`/v1/admin/*`, authenticated by
the `staoky_admin_session` cookie or a bearer session token) or the database,
never by editing the Worker. The admin frontend is a separate project; the
endpoints below are the contract it uses.

## 1. Daily checks (5 minutes)

1. `GET /v1/admin/overview`
   - `payments.revenueTodayMga`, `orders` counts by status
   - `alerts`: pending payments, orders in `REVIEW_REQUIRED`, unmatched SMS
   - `supplier.account.wallet` — keep enough balance; a zero wallet stops
     deliveries (`INSUFFICIENT_BALANCE`)
2. `GET /v1/admin/payment-events?status=UNMATCHED`
   - Each row is a real transfer that could not be attached to a payment.
3. `GET /v1/admin/orders?status=REVIEW_REQUIRED`
4. `GET /v1/admin/supplier-transactions?status=UNCERTAIN`
5. Cloudflare Workers logs: any `cron.step_failed`, `sms.unparsed`,
   `s2u.webhook_bad_signature`.

## 2. Payment states

| Status | Meaning | Action |
| --- | --- | --- |
| `PENDING` | Waiting for an Orange Money transfer | Nothing; expires automatically |
| `CONFIRMED` | Money received and applied | — |
| `REJECTED` | Admin refused it (fraud, wrong payer) | Contact the customer |
| `EXPIRED` | Paid too late / never paid | If money arrives later, confirm manually and refund or fulfil |
| `REFUNDED` | Money returned outside the system | Recorded for accounting |

### 2.1 Unmatched SMS (`payment_events.status = UNMATCHED`)

Usually the customer wrote no reference and the phone/amount did not match. A
late transfer **with** our reference is matched automatically, but the order is
moved to `REVIEW_REQUIRED` (`PAYMENT_AFTER_EXPIRY`) instead of being delivered;
refund it or re-order after telling the customer.

1. Open the event: it contains payer number, amount, transaction ref and the
   raw message (retained for `PAYMENT_EVENT_RETENTION_DAYS`).
2. Find the intended payment: `GET /v1/admin/payments?status=PENDING&search=<reference>`
   or search by customer.
3. Attach it:
   `POST /v1/admin/payment-events/{eventId}/match` with `{ "paymentId": "…" }`.
   The service re-checks the amount; a mismatch is refused unless the payment
   is confirmed manually.
4. If no payment matches at all (a transfer that is not ours, a test, a
   duplicate), leave it `UNMATCHED` and note it; it will be redacted after the
   retention window.

### 2.2 Ambiguous SMS (`payment_events.status = AMBIGUOUS`)

Several pending payments could match (same payer, same amount). Never guess:
inspect `payment_events.raw_payload` / the customer's message, then match
manually as above. If two customers paid the same amount, the transaction ref
or the transfer time usually disambiguates.

### 2.3 Amount mismatch (`AMOUNT_MISMATCH`)

The reference matched but the amount is wrong (partial payment, fees). The
payment stays `PENDING`; nothing is delivered. Ask the customer to send the
difference or perform a full refund. Do **not** confirm a lower amount: the
price includes the cost and the margin.

### 2.4 Manual confirmation (SMS lost, phone offline)

`POST /v1/admin/payments/{paymentId}/confirm`

```json
{
  "reason": "Orange Money statement line 2026-12-13 10:22, 42000 Ar",
  "amountMga": 42000,
  "payerNumber": "0341234567",
  "providerTxRef": "PP261213.1022.1234"
}
```

Only do this after seeing the money in the Orange Money statement. The service
applies the effect and triggers delivery; the reason is written to the audit
log and the match reason is stored on the payment.

### 2.5 Overpayment

The tolerance is `PAYMENT_OVERPAY_TOLERANCE_MGA` (default `0`: exact amount
only). If a customer overpays by a small amount and you want to accept it,
raise the tolerance temporarily in the Worker config, or confirm manually with
the real amount. Refund the difference outside the system.

### 2.6 Confirmed payment whose subscription effect was refused (`metadata.effectRefused`)

A subscription payment can be `CONFIRMED` — the Orange Money transfer is real —
while its plan effect was refused. `applyPaymentEffect` then leaves
`payments.effect_applied_at` NULL, writes
`metadata.effectRefused = { outcome, at }` and logs
`payment.subscription_effect_refused` with `{ paymentId, subscriptionId, outcome }`.
It never activates the target plan and never extends the current entitlement, and
the row is excluded from the cron retry query (`findPaymentsMissingEffect`), so it
stays `CONFIRMED` until a human resolves it.

`outcome` values: `CONFLICT` (subscription already advanced, canceled at period
end, or in a state that cannot be activated), `NOT_FOUND` (subscription row
missing), `INVALID_TARGET_PLAN` (malformed staged metadata, plan inactive or
zero-priced, or plan code mismatch), `UNDERPAID` (confirmed amount below the
frozen `expected_amount_mga`).

**Available today — detection only, from the database or Worker logs.**
`GET /v1/admin/payments` does not return `metadata` or `effectAppliedAt`,
`POST /v1/admin/payments/{id}/reject` accepts `PENDING` only, and
`GET /v1/admin/overview` alerts (`failedDeliveries`, `reviewRequired`,
`unmatchedPayments`, `staleUploads`) do not count these rows.

**Manual procedure — requires controlled database access (read-only until step 6):**

1. Find the rows:

   ```sql
   select id, reference, customer_id, subscription_id, amount_mga,
          expected_amount_mga, payer_number, provider_tx_ref, confirmed_at,
          metadata -> 'effectRefused' as refused
     from payments
    where status = 'CONFIRMED'
      and effect_applied_at is null
      and metadata ? 'effectRefused'
    order by confirmed_at;
   ```

2. Inspect the payment and its subscription:

   ```sql
   select id, customer_id, plan_id, status, current_period_start,
          current_period_end, cancel_at_period_end, last_payment_id
     from subscriptions
    where id = '<subscription_id>';
   ```

3. Reconcile against the Orange Money statement: match `provider_tx_ref`,
   `payer_number`, `amount_mga` and `confirmed_at`. The amount to refund is the
   confirmed `amount_mga`, not `expected_amount_mga`.

4. Decide whether the customer already received the entitlement through another
   payment. If `subscriptions.last_payment_id` is another confirmed payment for
   the same period and target plan, the customer is served and this transfer is a
   duplicate to refund. If the plan is still the previous one (or FREE), the
   customer was not served: refund, then let them start a fresh checkout.

5. Refund manually through Orange Money (see §5) and keep the Orange Money
   transaction id, operator, date and statement line.

6. Resolve the row without bypassing the safety checks: append the resolution to
   the metadata (for example `effectRefused.resolvedAt`, `resolvedBy`,
   `refundRef`, `resolution`) and leave `effect_applied_at` NULL. Only after
   finance confirms the actual refund, set `status = 'REFUNDED'` and `updated_at`
   so accounting reports exclude it, and never change `amount_mga` or
   `expected_amount_mga`.

**Never edit to "fix" a refused effect:** `payments.effect_applied_at`,
`payments.metadata.effectRefused`, `payments.status` (to force an apply),
`payments.amount_mga`, `payments.expected_amount_mga`,
`subscriptions.last_payment_id`, `subscriptions.plan_id`,
`subscriptions.status`, `subscriptions.current_period_end`,
`subscriptions.cancel_at_period_end`. Clearing `effectRefused` re-enters the cron
retry loop and can grant a plan the customer already has or is not entitled to.

**Not implemented yet (future admin tooling):** an admin endpoint returning
`metadata`/`effectAppliedAt`, a resolve/refund endpoint for subscription
payments, an `effectRefused` alert/counter in `/v1/admin/overview`, and a refund
record for payments without an order. The `refunds` table requires a non-null
`order_id` (`refunds_order_key`), so a subscription refund cannot be recorded
through `POST /v1/admin/orders/{id}/refund`; keep it in the finance ledger or
notes until that tooling exists.

## 3. Order states

| Status | Meaning | Action |
| --- | --- | --- |
| `AWAITING_PAYMENT` | Created, no money yet | Expires on its own |
| `PAYMENT_REVIEW` | Payment needs a human decision | See §2 |
| `PAID` | Money confirmed, not sent yet | Cron submits within 5 min; `POST /orders/{id}/retry` if stuck |
| `SUBMITTING` | Request in flight | Wait; cron reconciles |
| `SUBMITTED` | Supplier accepted, pending delivery | Cron polls; nothing to do |
| `DELIVERED` | Supplier completed | — |
| `DELIVERY_FAILED` | Retryable supplier error | `POST /orders/{id}/retry` (same UUID, no duplicate) |
| `REVIEW_REQUIRED` | Needs a human | See §4 |
| `REFUNDED` | Money returned | — |
| `CANCELED` / `EXPIRED` | Closed before payment | — |

### 3.1 Force a status refresh

`POST /v1/admin/orders/{id}/reconcile` → calls `GET /orders/:supplierReference`
immediately (the cron also does it every 5 minutes, but respects a 60 s
per-order poll interval). Safe to call repeatedly: it never creates an order.

### 3.2 Retry a failed delivery

`POST /v1/admin/orders/{id}/retry` — only for `PAID` or `DELIVERY_FAILED`.
It reuses `orders.supplier_reference`, so Shop2Topup either creates the order
once or answers `DUPLICATE_ORDER`, in which case the existing order is adopted.
Never create a supplier order by hand with a new id.

## 4. `REVIEW_REQUIRED` playbook

The order detail (`GET /v1/admin/orders/{id}`) shows `failureCode`,
`failureMessage`, the supplier transaction payloads and the timeline.

| Code | Meaning | Resolution |
| --- | --- | --- |
| `PLAYER_NOT_FOUND` / `INVALID_PLAYER_ID` | Player ID rejected at delivery time | Contact the customer, refund, ask for a correct ID |
| `INVALID_REQUIREMENTS` | Missing/invalid extra field (server, zone…) | Refund or collect the field and retry manually |
| `REGION_MISMATCH` | Product not available for the player's region | Refund |
| `OUT_OF_STOCK` / `PRODUCT_UNAVAILABLE` | Supplier removed the item | Refund; disable the product in the admin API |
| `PRICE_INCREASED` | Supplier raised the price above our snapshot | Refund, or re-order at the new price after telling the customer |
| `INSUFFICIENT_BALANCE` | Our Shop2Topup wallet is empty | Top up the supplier wallet, then retry |
| `DUPLICATE_ORDER` unresolved | Could not fetch the existing order | Check the supplier dashboard before doing anything |
| `PRODUCT_MISSING` | Local product row disappeared | Restore the product or refund |

Always record the outcome: refund via `POST /v1/admin/orders/{id}/refund`, then
close the case in your notes. The refund endpoint records the amount and reason
and moves the order to `REFUNDED`; the actual Orange Money transfer back to the
customer is done manually.

## 5. Refunds

- **Order refund**: `POST /v1/admin/orders/{id}/refund`
  `{ "reason": "Supplier out of stock", "amountMga": 4200 }` (amount optional,
  defaults to the order total). This only records the refund; send the money
  through Orange Money and keep the transaction id in your notes.
- **Partial refund**: pass `amountMga`. The order still moves to `REFUNDED`;
  use the reason to keep the accounting clear.
- **Supplier-side refund**: when Shop2Topup reports `refunded` or `partial`, a
  `refunds` row is created automatically with status `PENDING`. Process it,
  then treat it as above.
- **Subscription refund**: not recordable through this endpoint. `refunds.order_id`
  is `NOT NULL`, and a refused subscription payment has no order. Follow the
  manual procedure in §2.6 and keep the refund in the finance ledger.

## 6. Membership operations

- Plans and prices: `GET /v1/admin/plans`, `PATCH /v1/admin/plans/{id}`.
  Prices are in MGA; `priceUsd` is informational.
- Subscriptions: `GET /v1/admin/subscriptions`,
  `GET /v1/admin/subscriptions/{id}/selections`.
- The Premium trial is once per customer (`customers.trial_used_at`). Do not
  reset it except for a verified support case, and note why.
- Cancellation at period end is customer-driven; expiry is applied by the
  five-minute cron.

## 7. Catalogue and pricing

- Daily sync at 03:00 (`0 3 * * *`), or manually:
  `POST /v1/admin/catalog/sync`.
- The formula is `priceMga = ceil(costUsd × FX_USD_MGA) + TOPUP_MARGIN_MGA`.
  A manual price is never lowered below `cost + margin` by order creation; the
  price guard takes the maximum.
- FX rate, margin and the Orange Money number can be changed without a deploy:
  `PUT /v1/admin/settings` (`fx_usd_mga`, `topup_margin_mga`,
  `orange_money_number`, `orange_money_name`). Database values win over the
  Worker environment.
- Disable a product with `PATCH /v1/admin/products/{id}` `{ "isActive": false }`.
  Disable a game with `PATCH /v1/admin/games/{id}`.

## 8. Retention and data

- `payment_events.raw_payload` is redacted after
  `PAYMENT_EVENT_RETENTION_DAYS` (default 30) by the cron; the structured
  fields (amount, ref, status) stay for accounting.
- `webhook_events` applied rows older than 30 days are deleted.
- `player_checks` rows are reused as a cache for
  `PLAYER_CHECK_CACHE_TTL_SECONDS` (default 24 h).
- Neon point-in-time restore is the backup mechanism; confirm the window on
  your plan before launch (7 days on typical paid plans).

## 9. Incident scenarios

### Supplier outage

Orders stay `SUBMITTED` (or `DELIVERY_FAILED` on retryable errors). Money has
already been taken: communicate a delay, keep the cron running. Do not refund
in bulk until the supplier dashboard confirms nothing was delivered, otherwise
you may deliver *and* refund.

### Phone offline / MacroDroid broken

Payments stay `PENDING` and expire. Customers will complain. Confirm manually
from the Orange Money statement (§2.4), then fix the phone. Consider a second
phone with the same SIM-forwarding macro as backup.

### Wrong number in payment instructions

Fix it immediately with `PUT /v1/admin/settings` (`orange_money_number`).
Payments sent to the old number must be confirmed manually.

### Duplicate payment for one order

Only one `PENDING` payment can exist per order, but a customer can send twice.
The second SMS arrives after the first is confirmed: it will not match
(no pending payment) and appears `UNMATCHED`. Identify it, refund the duplicate.

### Price changed while an order awaits payment

The order keeps its price snapshot and `expected_unit_price`. The supplier may
answer `PRICE_INCREASED`; resolve as in §4.

## 10. Admin access and sessions

There is exactly one administrator: the address in `ADMIN_EMAIL`. There is no
password and no admin registration.

1. `POST /v1/auth/admin/request` with that email and `method` (OTP or
   `MAGIC_LINK`). Any other address gets the same 202 answer and no email.
2. Read the code (`POST /v1/auth/admin/verify`) or open the link
   (`POST /v1/auth/admin/magic-link/verify`).
3. The response sets `staoky_admin_session` (7 days, HttpOnly, Secure).

End the session with `POST /v1/auth/logout`. To cut a lost device immediately,
either log out from another browser or delete the row:

```sql
delete from sessions where subject_type = 'ADMIN' and revoked_at is null;
```

`AUTH_PEPPER` is only used for OTP hashes; rotating it cancels pending codes
and leaves active sessions intact. If the owner's mailbox is compromised,
change `ADMIN_EMAIL`, revoke all admin sessions, and review `audit_logs` for
`auth.session_created` and `auth.admin_request_refused`.

## 11. Runbook for a stuck order (decision tree)

```
Order stuck?
├── status AWAITING_PAYMENT
│   ├── Payment PENDING & money visible in statement → confirm manually (§2.4)
│   └── No money → let it expire; customer restarts
├── status PAID for > 10 min
│   └── POST /orders/{id}/retry → read outcome
├── status SUBMITTING / SUBMITTED
│   └── POST /orders/{id}/reconcile → supplier status decides
├── status DELIVERY_FAILED
│   └── POST /orders/{id}/retry (same UUID)
└── status REVIEW_REQUIRED
    └── Read failureCode → §4 table → refund or fix and retry
```

When in doubt, reconcile before retrying, and never give the supplier a new
order id for an order that may already exist.
