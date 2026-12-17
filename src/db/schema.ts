import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/* ───────────────────────── enums ───────────────────────── */

export const customerStatusEnum = pgEnum('customer_status', ['ACTIVE', 'SUSPENDED', 'DELETED']);
export const adminStatusEnum = pgEnum('admin_status', ['ACTIVE', 'DISABLED']);
export const sessionSubjectEnum = pgEnum('session_subject', ['CUSTOMER', 'ADMIN']);
/** Who a passwordless challenge is for. Admin challenges are restricted to ADMIN_EMAIL. */
export const authPurposeEnum = pgEnum('auth_purpose', ['CUSTOMER', 'ADMIN']);
export const authMethodEnum = pgEnum('auth_method', ['OTP', 'MAGIC_LINK']);

export const subscriptionStatusEnum = pgEnum('subscription_status', [
  'PENDING_PAYMENT',
  'TRIALING',
  'ACTIVE',
  'PAST_DUE',
  'CANCELED',
  'EXPIRED',
]);

export const orderStatusEnum = pgEnum('order_status', [
  'AWAITING_PAYMENT',
  'PAYMENT_REVIEW',
  'PAID',
  'SUBMITTING',
  'SUBMITTED',
  'DELIVERED',
  'DELIVERY_FAILED',
  'REVIEW_REQUIRED',
  'REFUNDED',
  'CANCELED',
  'EXPIRED',
]);

export const paymentKindEnum = pgEnum('payment_kind', ['TOPUP', 'SUBSCRIPTION']);
export const paymentMethodEnum = pgEnum('payment_method', ['ORANGE_MONEY']);
export const paymentStatusEnum = pgEnum('payment_status', [
  'PENDING',
  'CONFIRMED',
  'REJECTED',
  'EXPIRED',
  'REFUNDED',
]);

export const paymentEventStatusEnum = pgEnum('payment_event_status', [
  'MATCHED',
  'UNMATCHED',
  'AMBIGUOUS',
  'AMOUNT_MISMATCH',
  'IGNORED',
]);

export const supplierTxStatusEnum = pgEnum('supplier_tx_status', [
  'CREATING',
  'PENDING',
  'COMPLETED',
  'REFUNDED',
  'PARTIAL',
  'FAILED',
  'UNCERTAIN',
  'REVIEW_REQUIRED',
]);

export const playerCheckStatusEnum = pgEnum('player_check_status', ['SUCCESS', 'NOT_FOUND', 'ERROR']);

export const orderEventTypeEnum = pgEnum('order_event_type', [
  'ORDER_CREATED',
  'PAYMENT_PENDING',
  'PAYMENT_CONFIRMED',
  'PAYMENT_REVIEW',
  'DELIVERY_SUBMITTED',
  'DELIVERY_STATUS',
  'DELIVERY_FAILED',
  'REVIEW_REQUIRED',
  'REFUND_RECORDED',
  'ORDER_EXPIRED',
  'ORDER_CANCELED',
  'ADMIN_ACTION',
]);

export const refundStatusEnum = pgEnum('refund_status', ['PENDING', 'DONE', 'REJECTED']);
export const auditActorTypeEnum = pgEnum('audit_actor_type', ['ADMIN', 'CUSTOMER', 'SYSTEM', 'WEBHOOK']);
export const webhookSourceEnum = pgEnum('webhook_source', ['SHOP2TOPUP']);

/* ───────────────────────── identity ───────────────────────── */

/** The platform has exactly one administrator; the email must equal ADMIN_EMAIL. */
export const adminUsers = pgTable(
  'admin_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    status: adminStatusEnum('status').notNull().default('ACTIVE'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('admin_users_email_key').on(sql`lower(${t.email})`)],
);

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    /** Collected later in the profile: passwordless signup only knows the email. */
    phone: text('phone'),
    fullName: text('full_name'),
    /** Set the first time an email OTP or magic link is verified. */
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    /** Google's stable account id (`sub`), set the first time that Google account signs in. */
    googleSub: text('google_sub'),
    status: customerStatusEnum('status').notNull().default('ACTIVE'),
    /** A customer can start the premium trial at most once. */
    trialUsedAt: timestamp('trial_used_at', { withTimezone: true }),
    /** Set when the customer asks not to be invited to review for another 30 days. */
    reviewInviteDismissedAt: timestamp('review_invite_dismissed_at', { withTimezone: true }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('customers_email_key').on(sql`lower(${t.email})`),
    uniqueIndex('customers_phone_key').on(t.phone),
    // One Google account maps to one customer; NULLs stay distinct in Postgres.
    uniqueIndex('customers_google_sub_key').on(t.googleSub),
  ],
);

/**
 * One row per OTP / magic-link request. Only hashes are stored: an OTP cannot be
 * recovered from the database, and a leaked database does not leak sessions.
 */
export const authChallenges = pgTable(
  'auth_challenges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /* Lowercased at insertion: matches the case-insensitive customer index. */
    email: text('email').notNull(),
    purpose: authPurposeEnum('purpose').notNull(),
    method: authMethodEnum('method').notNull(),
    /** HMAC(pepper, challengeId:code) for OTP challenges, null for magic links. */
    codeHash: text('code_hash'),
    /** SHA-256 of the magic-link token, null for OTP challenges. */
    tokenHash: text('token_hash'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    requestedIp: text('requested_ip'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('auth_challenges_token_key').on(t.tokenHash),
    index('auth_challenges_lookup_idx').on(t.email, t.purpose, t.method, t.createdAt),
    index('auth_challenges_expiry_idx').on(t.expiresAt),
  ],
);

/** Opaque cookie session. Only the SHA-256 of the cookie value is stored. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subjectType: sessionSubjectEnum('subject_type').notNull(),
    subjectId: uuid('subject_id').notNull(),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('sessions_token_key').on(t.tokenHash),
    index('sessions_subject_idx').on(t.subjectType, t.subjectId),
  ],
);

/* ───────────────────────── catalog & membership ───────────────────────── */

export const games = pgTable(
  'games',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    imageUrl: text('image_url'),
    regionNote: text('region_note'),
    supplierCategoryId: integer('supplier_category_id'),
    /** The supplier's parent category: the game itself, with its variants as categories. */
    bigCategoryId: integer('big_category_id'),
    bigCategoryName: text('big_category_name'),
    /** Staoky's primary genre (`src/catalog/allowed.ts`), never the supplier's label. */
    genre: text('genre'),
    isActive: boolean('is_active').notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('games_code_key').on(t.code),
    index('games_active_idx').on(t.isActive, t.sortOrder),
    index('games_big_category_idx').on(t.bigCategoryId),
    index('games_genre_idx').on(t.genre, t.isActive),
  ],
);

export const gameProducts = pgTable(
  'game_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    /** Shop2Topup sub_category_id (the item actually purchased). */
    supplierProductId: text('supplier_product_id').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    /** What the customer is buying: currency, subscription, pass, bundle, other. */
    kind: text('kind').notNull().default('other'),
    /** What the customer pays, in Ariary, margin included. */
    priceMga: integer('price_mga').notNull(),
    /** Latest supplier price snapshot, in the supplier's currency (USD). */
    costUsd: numeric('cost_usd', { precision: 14, scale: 6 }).notNull(),
    costCurrency: text('cost_currency').notNull().default('USD'),
    /** Business rule: 500 Ar per top-up. */
    marginMga: integer('margin_mga').notNull().default(500),
    isActive: boolean('is_active').notNull().default(true),
    inStock: boolean('in_stock').notNull().default(true),
    /** `GET /catalog/category/:id/requirements`, cached for dynamic forms. */
    requirements: jsonb('requirements').$type<unknown>(),
    sortOrder: integer('sort_order').notNull().default(0),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('game_products_supplier_key').on(t.gameId, t.supplierProductId),
    index('game_products_game_idx').on(t.gameId, t.isActive, t.sortOrder),
    check('game_products_kind_values', sql`${t.kind} in ('currency', 'subscription', 'pass', 'bundle', 'other')`),
  ],
);

export const membershipPlans = pgTable(
  'membership_plans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    priceMga: integer('price_mga').notNull(),
    priceUsd: numeric('price_usd', { precision: 10, scale: 2 }).notNull(),
    /** null = every active game (premium). */
    gameLimit: integer('game_limit'),
    /** null = unlimited top-ups per period. */
    topupLimit: integer('topup_limit'),
    topupPeriodDays: integer('topup_period_days').notNull().default(30),
    trialDays: integer('trial_days').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('membership_plans_code_key').on(t.code)],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => membershipPlans.id),
    status: subscriptionStatusEnum('status').notNull().default('PENDING_PAYMENT'),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
    /** Start of the period the game selection change allowance belongs to. */
    selectionPeriodStart: timestamp('selection_period_start', { withTimezone: true }),
    selectionChangedAt: timestamp('selection_changed_at', { withTimezone: true }),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    canceledAt: timestamp('canceled_at', { withTimezone: true }),
    /** Idempotency guard: one confirmed payment extends a subscription once. */
    lastPaymentId: uuid('last_payment_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('subscriptions_customer_idx').on(t.customerId, t.status),
    uniqueIndex('subscriptions_last_payment_key').on(t.lastPaymentId),
    uniqueIndex('subscriptions_one_current_per_customer')
      .on(t.customerId)
      .where(sql`status in ('PENDING_PAYMENT','TRIALING','ACTIVE','PAST_DUE')`),
  ],
);

export const subscriptionGameSelections = pgTable(
  'subscription_game_selections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => subscriptions.id, { onDelete: 'cascade' }),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id, { onDelete: 'cascade' }),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('subscription_game_selections_key').on(t.subscriptionId, t.gameId)],
);

/* ───────────────────────── orders & payments ───────────────────────── */

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderNumber: text('order_number').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => gameProducts.id),
    playerId: text('player_id').notNull(),
    playerServer: text('player_server'),
    playerName: text('player_name'),
    /** Extra supplier requirement fields (server, zone, …) as sent to Shop2Topup. */
    requirements: jsonb('requirements').$type<Record<string, string>>(),
    quantity: integer('quantity').notNull().default(1),
    unitPriceMga: integer('unit_price_mga').notNull(),
    totalMga: integer('total_mga').notNull(),
    /** Cost snapshot so profit is stable even if the supplier price moves. */
    costUsd: numeric('cost_usd', { precision: 14, scale: 6 }).notNull(),
    costMga: integer('cost_mga').notNull(),
    marginMga: integer('margin_mga').notNull(),
    fxUsdMga: numeric('fx_usd_mga', { precision: 14, scale: 2 }).notNull(),
    status: orderStatusEnum('status').notNull().default('AWAITING_PAYMENT'),
    idempotencyKey: text('idempotency_key'),
    /** UUID sent to Shop2Topup as order_id; persisted before the first call. */
    supplierReference: uuid('supplier_reference').notNull().defaultRandom(),
    supplierOrderId: text('supplier_order_id'),
    supplierStatus: text('supplier_status'),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('orders_number_key').on(t.orderNumber),
    uniqueIndex('orders_supplier_ref_key').on(t.supplierReference),
    uniqueIndex('orders_idempotency_key').on(t.customerId, t.idempotencyKey),
    index('orders_customer_idx').on(t.customerId, t.createdAt),
    index('orders_status_idx').on(t.status, t.createdAt),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: text('reference').notNull(),
    kind: paymentKindEnum('kind').notNull(),
    method: paymentMethodEnum('method').notNull().default('ORANGE_MONEY'),
    /** Mobile-money operator, kept separate so a second method can be added later. */
    operator: text('operator').notNull(),
    status: paymentStatusEnum('status').notNull().default('PENDING'),
    amountMga: integer('amount_mga').notNull(),
    expectedAmountMga: integer('expected_amount_mga').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    orderId: uuid('order_id').references(() => orders.id),
    subscriptionId: uuid('subscription_id').references(() => subscriptions.id),
    /** Payer number the customer will pay from (Orange Money MSISDN). */
    payerNumber: text('payer_number'),
    providerTxRef: text('provider_tx_ref'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    /** Set once the order/subscription effect has been applied; retried by cron. */
    effectAppliedAt: timestamp('effect_applied_at', { withTimezone: true }),
    rejectedReason: text('rejected_reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payments_reference_key').on(t.reference),
    // One live payment request per target; expired or rejected ones can be replaced.
    uniqueIndex('payments_pending_order_key')
      .on(t.orderId)
      .where(sql`status = 'PENDING'`),
    uniqueIndex('payments_pending_subscription_key')
      .on(t.subscriptionId)
      .where(sql`status = 'PENDING'`),
    uniqueIndex('payments_provider_tx_key').on(t.method, t.providerTxRef),
    index('payments_status_idx').on(t.status, t.expiresAt),
    index('payments_customer_idx').on(t.customerId, t.createdAt),
    check('payments_one_target', sql`(${t.orderId} is not null) <> (${t.subscriptionId} is not null)`),
  ],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    bodyHash: text('body_hash').notNull(),
    sender: text('sender').notNull(),
    operator: text('operator'),
    payerNumber: text('payer_number'),
    amountMga: bigint('amount_mga', { mode: 'number' }),
    transactionRef: text('transaction_ref'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
    status: paymentEventStatusEnum('status').notNull(),
    paymentId: uuid('payment_id').references(() => payments.id),
    matchReason: text('match_reason'),
    rawPayload: jsonb('raw_payload').$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('payment_events_external_key').on(t.provider, t.externalId),
    uniqueIndex('payment_events_one_match_per_payment').on(t.paymentId),
    index('payment_events_match_idx').on(t.payerNumber, t.receivedAt),
    index('payment_events_status_idx').on(t.status, t.createdAt),
  ],
);

export const supplierTransactions = pgTable(
  'supplier_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    supplier: text('supplier').notNull().default('SHOP2TOPUP'),
    /** Same UUID on every retry: Shop2Topup idempotency key. */
    supplierReference: uuid('supplier_reference').notNull(),
    supplierOrderId: text('supplier_order_id'),
    status: supplierTxStatusEnum('status').notNull().default('CREATING'),
    attempts: integer('attempts').notNull().default(0),
    requestPayload: jsonb('request_payload').$type<unknown>(),
    responsePayload: jsonb('response_payload').$type<unknown>(),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('supplier_transactions_order_key').on(t.orderId),
    uniqueIndex('supplier_transactions_ref_key').on(t.supplierReference),
    index('supplier_transactions_status_idx').on(t.status, t.lastCheckedAt),
  ],
);

export const orderEvents = pgTable(
  'order_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    type: orderEventTypeEnum('type').notNull(),
    status: text('status'),
    message: text('message'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('order_events_order_idx').on(t.orderId, t.createdAt)],
);

export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    amountMga: integer('amount_mga').notNull(),
    reason: text('reason').notNull(),
    status: refundStatusEnum('status').notNull().default('PENDING'),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    createdBy: uuid('created_by').references(() => adminUsers.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('refunds_order_key').on(t.orderId)],
);

export const playerChecks = pgTable(
  'player_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id),
    productId: uuid('product_id')
      .notNull()
      .references(() => gameProducts.id),
    playerId: text('player_id').notNull(),
    playerServer: text('player_server'),
    nickname: text('nickname'),
    region: text('region'),
    status: playerCheckStatusEnum('status').notNull(),
    provider: text('provider').notNull(),
    cached: boolean('cached').notNull().default(false),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('player_checks_customer_idx').on(t.customerId, t.createdAt),
    index('player_checks_lookup_idx').on(t.productId, t.playerId, t.createdAt),
  ],
);

/* ───────────────────────── audit & config ───────────────────────── */

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorType: auditActorTypeEnum('actor_type').notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    ip: text('ip'),
    requestId: text('request_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_created_idx').on(t.createdAt),
    index('audit_logs_actor_idx').on(t.actorType, t.actorId, t.createdAt),
  ],
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: webhookSourceEnum('source').notNull(),
    event: text('event').notNull(),
    bodyHash: text('body_hash').notNull(),
    orderId: uuid('order_id'),
    status: text('status').notNull(),
    payload: jsonb('payload').$type<unknown>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('webhook_events_unique').on(t.source, t.bodyHash)],
);

/**
 * One customer review per game, final: there is no update path, and the unique
 * index is what makes a duplicate submission a 409 rather than a second row.
 */
export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id),
    rating: integer('rating').notNull(),
    comment: text('comment'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('reviews_customer_game_key').on(t.customerId, t.gameId),
    index('reviews_game_created_idx').on(t.gameId, t.createdAt),
    check('reviews_rating_range', sql`${t.rating} >= 1 and ${t.rating} <= 5`),
  ],
);

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────────────────── inferred row types ───────────────────────── */

export type Customer = typeof customers.$inferSelect;
export type AdminUser = typeof adminUsers.$inferSelect;
export type Game = typeof games.$inferSelect;
export type GameProduct = typeof gameProducts.$inferSelect;
export type MembershipPlan = typeof membershipPlans.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type PaymentEvent = typeof paymentEvents.$inferSelect;
export type SupplierTransaction = typeof supplierTransactions.$inferSelect;
export type OrderEvent = typeof orderEvents.$inferSelect;
export type PlayerCheck = typeof playerChecks.$inferSelect;
export type Refund = typeof refunds.$inferSelect;
export type SubscriptionStatus = (typeof subscriptionStatusEnum.enumValues)[number];
export type OrderStatus = (typeof orderStatusEnum.enumValues)[number];
export type PaymentStatus = (typeof paymentStatusEnum.enumValues)[number];
