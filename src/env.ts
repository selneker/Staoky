import { z } from 'zod';

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const intWithDefault = (fallback: number, min = 0) => z.coerce.number().int().min(min).default(fallback);

const booleanish = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => {
    if (value === undefined) return undefined;
    if (typeof value === 'boolean') return value;
    return value === 'true' || value === '1';
  });

const envSchema = z
  .object({
    ENVIRONMENT: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    /** Public base URL of this API (OpenAPI servers, health links). */
    PUBLIC_BASE_URL: z.string().url().default('http://localhost:8787'),
    /** Base URL of the frontend: every magic link points here. */
    APP_BASE_URL: z.string().url().default('http://localhost:3000'),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),

    /* ── passwordless authentication ── */
    /** The only administrator account. Admin challenges are refused for anyone else. */
    ADMIN_EMAIL: z.email(),
    /** Keyed hash of OTP codes; a leaked database alone cannot verify a code. */
    AUTH_PEPPER: z.string().min(32, 'AUTH_PEPPER must be at least 32 characters'),
    OTP_TTL_SECONDS: intWithDefault(600, 60),
    OTP_MAX_ATTEMPTS: intWithDefault(5, 1),
    MAGIC_LINK_TTL_SECONDS: intWithDefault(900, 60),
    /** Per-email cap on challenge creation, defends against mail bombing. */
    AUTH_CHALLENGE_WINDOW_MINUTES: intWithDefault(15, 1),
    AUTH_CHALLENGE_LIMIT: intWithDefault(5, 1),
    CUSTOMER_SESSION_TTL_DAYS: intWithDefault(30, 1),
    ADMIN_SESSION_TTL_DAYS: intWithDefault(7, 1),
    SESSION_COOKIE_NAME: z.string().min(1).default('staoky_session'),
    ADMIN_SESSION_COOKIE_NAME: z.string().min(1).default('staoky_admin_session'),
    SESSION_COOKIE_DOMAIN: optionalString,
    /** Defaults to true in production; explicit false is refused in production. */
    SESSION_COOKIE_SECURE: booleanish,

    INTEGRATIONS_MODE: z.enum(['live', 'fake']).default('fake'),
    S2U_BASE_URL: z.string().url().default('https://shop2topup.com/api/endpoints/v1'),
    S2U_API_KEY: optionalString,
    S2U_WEBHOOK_SECRET: optionalString,
    S2U_TIMEOUT_MS: intWithDefault(10_000, 1_000),
    PLAYER_CHECK_CACHE_TTL_SECONDS: intWithDefault(86_400, 0),

    /** IGDB (Twitch) artwork lookup. Server-side only: never a browser variable. */
    IGDB_CLIENT_ID: optionalString,
    IGDB_CLIENT_SECRET: optionalString,

    /** Google OAuth 2.0: server-side authorization-code flow with PKCE-free state cookie. */
    GOOGLE_CLIENT_ID: optionalString,
    GOOGLE_CLIENT_SECRET: optionalString,
    /** Defaults to `${PUBLIC_BASE_URL}/v1/auth/google/callback`. */
    GOOGLE_REDIRECT_URI: optionalString,
    /** Provider endpoints; defaults are Google's. Override only for the local E2E mock. */
    GOOGLE_AUTHORIZE_URL: optionalString,
    GOOGLE_TOKEN_URL: optionalString,
    GOOGLE_JWKS_URL: optionalString,

    MACRODROID_WEBHOOK_SECRET: optionalString,
    MACRODROID_IP_ALLOWLIST: z.string().default(''),
    /**
     * Reject a forwarded SMS whose `X-Sms-Timestamp` is missing or outside the
     * tolerance window. Off by default so an existing macro keeps working; turn
     * it on once the macro sends the timestamp header (see docs/SECURITY.md).
     */
    MACRODROID_REQUIRE_FRESHNESS: booleanish,
    MACRODROID_FRESHNESS_TOLERANCE_SECONDS: z.coerce.number().int().min(1).max(3600).default(300),
    PAYMENT_EVENT_RETENTION_DAYS: intWithDefault(30, 1),

    ORANGE_MONEY_NUMBER: z.string().default(''),
    ORANGE_MONEY_NAME: z.string().default('Staoky'),
    PAYMENT_TTL_MINUTES: intWithDefault(30, 5),
    PAYMENT_OVERPAY_TOLERANCE_MGA: intWithDefault(0, 0),

    TOPUP_MARGIN_MGA: intWithDefault(500, 0),
    FX_USD_MGA: z.coerce.number().positive().default(4500),
    /** Exchange rate: the P2P.army quote plus this uplift, stored as `fx_usd_mga`. */
    FX_SAFETY_PERCENT: z.coerce.number().min(0).max(25).default(2),
    /** P2P payment method to quote (e.g. the Orange Money code); empty quotes the whole market. */
    FX_PAYMENT_METHOD: z.string().default(''),
    FX_API_KEY: optionalString,
    MEMBERSHIP_CLASSIC_MGA: intWithDefault(25_000, 1),
    MEMBERSHIP_PREMIUM_MGA: intWithDefault(45_000, 1),
    PREMIUM_TRIAL_DAYS: intWithDefault(5, 0),
    SUBSCRIPTION_PERIOD_DAYS: intWithDefault(30, 1),

    MAIL_PROVIDER: z.enum(['console', 'mailrelay', 'sendpulse', 'memory']).default('console'),
    MAIL_FROM: z.string().default('Staoky <no-reply@staoky.fondeo.store>'),
    MAILRELAY_API_URL: z.string().url().default('https://gasy.ipzmarketing.com/api/v1/send_emails'),
    MAILRELAY_TOKEN: optionalString,
    /** Bounded wait for the provider: a hung request must not hold the sign-in endpoint. */
    MAIL_TIMEOUT_MS: intWithDefault(5_000, 100),
    /** Development only: print the email body (with the OTP) to the console. */
    MAIL_DEBUG_BODY: booleanish,
    SENDPULSE_CLIENT_ID: optionalString,
    SENDPULSE_CLIENT_SECRET: optionalString,

    ENABLE_API_DOCS: z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((value) => (value === true || value === 'true' || value === '1' ? true : undefined)),
  })
  .superRefine((env, ctx) => {
    if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GOOGLE_CLIENT_ID'],
        message: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together',
      });
    }
    if (env.ENVIRONMENT !== 'production') return;
    const require = (key: keyof typeof env, min = 1) => {
      const value = env[key];
      if (typeof value !== 'string' || value.length < min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `is required with at least ${min} characters in production`,
        });
      }
    };
    require('MACRODROID_WEBHOOK_SECRET', 16);
    require('ORANGE_MONEY_NUMBER');
    if (env.MAIL_PROVIDER !== 'mailrelay') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MAIL_PROVIDER'],
        message: 'must be "mailrelay" in production: customers cannot receive OTP codes otherwise',
      });
    }
    // Without a token the provider call is skipped and every sign-in silently fails.
    if (env.MAIL_PROVIDER === 'mailrelay') require('MAILRELAY_TOKEN');
    if (env.MAIL_DEBUG_BODY === true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MAIL_DEBUG_BODY'],
        message: 'must not be enabled in production: it prints OTP codes to the logs',
      });
    }
    if (env.SESSION_COOKIE_SECURE === false) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_COOKIE_SECURE'],
        message: 'must not be false in production: the session cookie has to be Secure',
      });
    }
    if (env.INTEGRATIONS_MODE === 'live') {
      require('S2U_API_KEY');
      require('S2U_WEBHOOK_SECRET', 16);
    }
  });

export type AppConfig = Readonly<{
  environment: 'development' | 'test' | 'production';
  isProduction: boolean;
  databaseUrl: string;
  publicBaseUrl: string;
  appBaseUrl: string;
  corsOrigins: string[];
  auth: {
    /** The single administrator account. */
    adminEmail: string;
    pepper: string;
    otpTtlSeconds: number;
    otpMaxAttempts: number;
    magicLinkTtlSeconds: number;
    challengeWindowMinutes: number;
    challengeLimit: number;
    customerSessionTtlDays: number;
    adminSessionTtlDays: number;
    customerCookieName: string;
    adminCookieName: string;
    cookieDomain: string | undefined;
    cookieSecure: boolean;
  };
  integrationsMode: 'live' | 'fake';
  s2u: { baseUrl: string; apiKey: string | undefined; webhookSecret: string | undefined; timeoutMs: number };
  playerCheckCacheTtlSeconds: number;
  /** IGDB artwork lookup: both halves, or the step stays idle. Read from Worker secrets. */
  igdb: { clientId: string | undefined; clientSecret: string | undefined };
  /** Google OAuth 2.0: both halves, or the Google button reports itself unavailable. */
  google: {
    clientId: string | undefined;
    clientSecret: string | undefined;
    redirectUri: string;
    authorizeUrl: string;
    tokenUrl: string;
    jwksUrl: string;
  };
  macrodroid: {
    secret: string | undefined;
    ipAllowlist: string[];
    requireFreshness: boolean;
    freshnessToleranceSeconds: number;
  };
  paymentEventRetentionDays: number;
  orangeMoney: { number: string | undefined; name: string };
  paymentTtlMinutes: number;
  paymentOverpayToleranceMga: number;
  topupMarginMga: number;
  fxUsdMga: number;
  fx: { safetyPercent: number; paymentMethod: string | undefined; apiKey: string | undefined };
  membership: { classicMga: number; premiumMga: number; premiumTrialDays: number; periodDays: number };
  mail: {
    provider: 'console' | 'mailrelay' | 'sendpulse' | 'memory';
    from: string;
    mailrelay: { url: string; token: string | undefined };
    timeoutMs: number;
    debugBody: boolean;
    sendpulse: { clientId: string | undefined; clientSecret: string | undefined };
  };
  docsEnabled: boolean;
}>;

export interface Env {
  ENVIRONMENT?: string;
  DATABASE_URL: string;
  /** Optional KV namespace for distributed rate limiting; absent means in-memory only. */
  RATE_LIMIT_KV?: KVNamespace;
  PUBLIC_BASE_URL?: string;
  APP_BASE_URL?: string;
  CORS_ORIGINS?: string;
  ADMIN_EMAIL: string;
  AUTH_PEPPER: string;
  OTP_TTL_SECONDS?: string;
  OTP_MAX_ATTEMPTS?: string;
  MAGIC_LINK_TTL_SECONDS?: string;
  AUTH_CHALLENGE_WINDOW_MINUTES?: string;
  AUTH_CHALLENGE_LIMIT?: string;
  CUSTOMER_SESSION_TTL_DAYS?: string;
  ADMIN_SESSION_TTL_DAYS?: string;
  SESSION_COOKIE_NAME?: string;
  ADMIN_SESSION_COOKIE_NAME?: string;
  SESSION_COOKIE_DOMAIN?: string;
  SESSION_COOKIE_SECURE?: string;
  INTEGRATIONS_MODE?: string;
  S2U_BASE_URL?: string;
  S2U_API_KEY?: string;
  S2U_WEBHOOK_SECRET?: string;
  S2U_TIMEOUT_MS?: string;
  PLAYER_CHECK_CACHE_TTL_SECONDS?: string;
  IGDB_CLIENT_ID?: string;
  IGDB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  GOOGLE_AUTHORIZE_URL?: string;
  GOOGLE_TOKEN_URL?: string;
  GOOGLE_JWKS_URL?: string;
  MACRODROID_WEBHOOK_SECRET?: string;
  MACRODROID_IP_ALLOWLIST?: string;
  MACRODROID_REQUIRE_FRESHNESS?: string;
  MACRODROID_FRESHNESS_TOLERANCE_SECONDS?: string;
  PAYMENT_EVENT_RETENTION_DAYS?: string;
  ORANGE_MONEY_NUMBER?: string;
  ORANGE_MONEY_NAME?: string;
  PAYMENT_TTL_MINUTES?: string;
  PAYMENT_OVERPAY_TOLERANCE_MGA?: string;
  TOPUP_MARGIN_MGA?: string;
  FX_USD_MGA?: string;
  FX_SAFETY_PERCENT?: string;
  FX_PAYMENT_METHOD?: string;
  FX_API_KEY?: string;
  MEMBERSHIP_CLASSIC_MGA?: string;
  MEMBERSHIP_PREMIUM_MGA?: string;
  PREMIUM_TRIAL_DAYS?: string;
  SUBSCRIPTION_PERIOD_DAYS?: string;
  MAIL_PROVIDER?: string;
  MAIL_FROM?: string;
  MAILRELAY_API_URL?: string;
  MAILRELAY_TOKEN?: string;
  MAIL_TIMEOUT_MS?: string;
  MAIL_DEBUG_BODY?: string;
  SENDPULSE_CLIENT_ID?: string;
  SENDPULSE_CLIENT_SECRET?: string;
  ENABLE_API_DOCS?: string;
}

export function loadConfig(env: Env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const parsedEnv = parsed.data;
  return Object.freeze({
    environment: parsedEnv.ENVIRONMENT,
    isProduction: parsedEnv.ENVIRONMENT === 'production',
    databaseUrl: parsedEnv.DATABASE_URL,
    publicBaseUrl: parsedEnv.PUBLIC_BASE_URL,
    appBaseUrl: parsedEnv.APP_BASE_URL.replace(/\/+$/, ''),
    corsOrigins: parsedEnv.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    auth: {
      adminEmail: parsedEnv.ADMIN_EMAIL.trim().toLowerCase(),
      pepper: parsedEnv.AUTH_PEPPER,
      otpTtlSeconds: parsedEnv.OTP_TTL_SECONDS,
      otpMaxAttempts: parsedEnv.OTP_MAX_ATTEMPTS,
      magicLinkTtlSeconds: parsedEnv.MAGIC_LINK_TTL_SECONDS,
      challengeWindowMinutes: parsedEnv.AUTH_CHALLENGE_WINDOW_MINUTES,
      challengeLimit: parsedEnv.AUTH_CHALLENGE_LIMIT,
      customerSessionTtlDays: parsedEnv.CUSTOMER_SESSION_TTL_DAYS,
      adminSessionTtlDays: parsedEnv.ADMIN_SESSION_TTL_DAYS,
      customerCookieName: parsedEnv.SESSION_COOKIE_NAME,
      adminCookieName: parsedEnv.ADMIN_SESSION_COOKIE_NAME,
      cookieDomain: parsedEnv.SESSION_COOKIE_DOMAIN,
      cookieSecure: parsedEnv.SESSION_COOKIE_SECURE ?? parsedEnv.ENVIRONMENT === 'production',
    },
    integrationsMode: parsedEnv.INTEGRATIONS_MODE,
    s2u: {
      baseUrl: parsedEnv.S2U_BASE_URL.replace(/\/+$/, ''),
      apiKey: parsedEnv.S2U_API_KEY,
      webhookSecret: parsedEnv.S2U_WEBHOOK_SECRET,
      timeoutMs: parsedEnv.S2U_TIMEOUT_MS,
    },
    playerCheckCacheTtlSeconds: parsedEnv.PLAYER_CHECK_CACHE_TTL_SECONDS,
    igdb: { clientId: parsedEnv.IGDB_CLIENT_ID, clientSecret: parsedEnv.IGDB_CLIENT_SECRET },
    google: {
      clientId: parsedEnv.GOOGLE_CLIENT_ID,
      clientSecret: parsedEnv.GOOGLE_CLIENT_SECRET,
      redirectUri:
        parsedEnv.GOOGLE_REDIRECT_URI ??
        `${parsedEnv.PUBLIC_BASE_URL.replace(/\/+$/, '')}/v1/auth/google/callback`,
      authorizeUrl: parsedEnv.GOOGLE_AUTHORIZE_URL ?? 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: parsedEnv.GOOGLE_TOKEN_URL ?? 'https://oauth2.googleapis.com/token',
      jwksUrl: parsedEnv.GOOGLE_JWKS_URL ?? 'https://www.googleapis.com/oauth2/v3/certs',
    },
    macrodroid: {
      secret: parsedEnv.MACRODROID_WEBHOOK_SECRET,
      ipAllowlist: parsedEnv.MACRODROID_IP_ALLOWLIST.split(',')
        .map((ip) => ip.trim())
        .filter(Boolean),
      requireFreshness: parsedEnv.MACRODROID_REQUIRE_FRESHNESS ?? false,
      freshnessToleranceSeconds: parsedEnv.MACRODROID_FRESHNESS_TOLERANCE_SECONDS,
    },
    paymentEventRetentionDays: parsedEnv.PAYMENT_EVENT_RETENTION_DAYS,
    orangeMoney: {
      number: parsedEnv.ORANGE_MONEY_NUMBER || undefined,
      name: parsedEnv.ORANGE_MONEY_NAME,
    },
    paymentTtlMinutes: parsedEnv.PAYMENT_TTL_MINUTES,
    paymentOverpayToleranceMga: parsedEnv.PAYMENT_OVERPAY_TOLERANCE_MGA,
    topupMarginMga: parsedEnv.TOPUP_MARGIN_MGA,
    fxUsdMga: parsedEnv.FX_USD_MGA,
    fx: {
      safetyPercent: parsedEnv.FX_SAFETY_PERCENT,
      paymentMethod: parsedEnv.FX_PAYMENT_METHOD || undefined,
      apiKey: parsedEnv.FX_API_KEY,
    },
    membership: {
      classicMga: parsedEnv.MEMBERSHIP_CLASSIC_MGA,
      premiumMga: parsedEnv.MEMBERSHIP_PREMIUM_MGA,
      premiumTrialDays: parsedEnv.PREMIUM_TRIAL_DAYS,
      periodDays: parsedEnv.SUBSCRIPTION_PERIOD_DAYS,
    },
    mail: {
      provider: parsedEnv.MAIL_PROVIDER,
      from: parsedEnv.MAIL_FROM,
      mailrelay: { url: parsedEnv.MAILRELAY_API_URL, token: parsedEnv.MAILRELAY_TOKEN },
      timeoutMs: parsedEnv.MAIL_TIMEOUT_MS,
      debugBody: parsedEnv.MAIL_DEBUG_BODY ?? false,
      sendpulse: {
        clientId: parsedEnv.SENDPULSE_CLIENT_ID,
        clientSecret: parsedEnv.SENDPULSE_CLIENT_SECRET,
      },
    },
    docsEnabled: parsedEnv.ENABLE_API_DOCS ?? parsedEnv.ENVIRONMENT !== 'production',
  });
}
