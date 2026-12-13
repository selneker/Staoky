import { z } from 'zod';

const optionalString = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value === '' ? undefined : value));

const intWithDefault = (fallback: number, min = 0) => z.coerce.number().int().min(min).default(fallback);

const envSchema = z
  .object({
    ENVIRONMENT: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    PUBLIC_BASE_URL: z.string().url().default('http://localhost:8787'),
    CORS_ORIGINS: z.string().default('http://localhost:3000'),

    JWT_SECRET: z.string().min(1, 'JWT_SECRET is required'),
    /** Base64 of exactly 32 bytes: encrypts TOTP secrets at rest. */
    AUTH_ENCRYPTION_KEY: optionalString,
    CUSTOMER_ACCESS_TTL_MINUTES: intWithDefault(30, 1),
    ADMIN_ACCESS_TTL_MINUTES: intWithDefault(120, 5),
    SESSION_TTL_DAYS: intWithDefault(30, 1),
    /** Refuse passwords shorter than this. */
    MIN_PASSWORD_LENGTH: intWithDefault(10, 8),

    INTEGRATIONS_MODE: z.enum(['live', 'fake']).default('fake'),
    S2U_BASE_URL: z.string().url().default('https://shop2topup.com/api/endpoints/v1'),
    S2U_API_KEY: optionalString,
    S2U_WEBHOOK_SECRET: optionalString,
    S2U_TIMEOUT_MS: intWithDefault(10_000, 1_000),
    /** Daily player-validation budget guard (supplier quota), 0 disables. */
    PLAYER_CHECK_CACHE_TTL_SECONDS: intWithDefault(86_400, 0),

    MACRODROID_WEBHOOK_SECRET: optionalString,
    MACRODROID_IP_ALLOWLIST: z.string().default(''),
    PAYMENT_EVENT_RETENTION_DAYS: intWithDefault(30, 1),

    ORANGE_MONEY_NUMBER: z.string().default(''),
    ORANGE_MONEY_NAME: z.string().default('GasyTopup'),
    PAYMENT_TTL_MINUTES: intWithDefault(30, 5),
    PAYMENT_OVERPAY_TOLERANCE_MGA: intWithDefault(0, 0),

    TOPUP_MARGIN_MGA: intWithDefault(500, 0),
    FX_USD_MGA: z.coerce.number().positive().default(4500),
    MEMBERSHIP_CLASSIC_MGA: intWithDefault(25_000, 1),
    MEMBERSHIP_PREMIUM_MGA: intWithDefault(45_000, 1),
    PREMIUM_TRIAL_DAYS: intWithDefault(3, 0),
    SUBSCRIPTION_PERIOD_DAYS: intWithDefault(30, 1),

    MAIL_PROVIDER: z.enum(['console', 'mailrelay', 'sendpulse']).default('console'),
    MAIL_FROM: z.string().default('GasyTopup <no-reply@gasytopup.mg>'),
    MAILRELAY_API_URL: z.string().url().default('https://gasy.ipzmarketing.com/api/v1/send_emails'),
    MAILRELAY_TOKEN: optionalString,
    SENDPULSE_CLIENT_ID: optionalString,
    SENDPULSE_CLIENT_SECRET: optionalString,

    ENABLE_API_DOCS: z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((value) => (value === true || value === 'true' || value === '1' ? true : undefined)),
  })
  .superRefine((env, ctx) => {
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
    require('JWT_SECRET', 32);
    require('AUTH_ENCRYPTION_KEY', 40);
    require('MACRODROID_WEBHOOK_SECRET', 16);
    require('ORANGE_MONEY_NUMBER');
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
  corsOrigins: string[];
  jwtSecret: string;
  authEncryptionKey: string | undefined;
  customerAccessTtlMinutes: number;
  adminAccessTtlMinutes: number;
  sessionTtlDays: number;
  minPasswordLength: number;
  integrationsMode: 'live' | 'fake';
  s2u: { baseUrl: string; apiKey: string | undefined; webhookSecret: string | undefined; timeoutMs: number };
  playerCheckCacheTtlSeconds: number;
  macrodroid: { secret: string | undefined; ipAllowlist: string[] };
  paymentEventRetentionDays: number;
  orangeMoney: { number: string | undefined; name: string };
  paymentTtlMinutes: number;
  paymentOverpayToleranceMga: number;
  topupMarginMga: number;
  fxUsdMga: number;
  membership: { classicMga: number; premiumMga: number; premiumTrialDays: number; periodDays: number };
  mail: {
    provider: 'console' | 'mailrelay' | 'sendpulse';
    from: string;
    mailrelay: { url: string; token: string | undefined };
    sendpulse: { clientId: string | undefined; clientSecret: string | undefined };
  };
  docsEnabled: boolean;
}>;

export interface Env {
  ENVIRONMENT?: string;
  DATABASE_URL: string;
  PUBLIC_BASE_URL?: string;
  CORS_ORIGINS?: string;
  JWT_SECRET: string;
  AUTH_ENCRYPTION_KEY?: string;
  CUSTOMER_ACCESS_TTL_MINUTES?: string;
  ADMIN_ACCESS_TTL_MINUTES?: string;
  SESSION_TTL_DAYS?: string;
  MIN_PASSWORD_LENGTH?: string;
  INTEGRATIONS_MODE?: string;
  S2U_BASE_URL?: string;
  S2U_API_KEY?: string;
  S2U_WEBHOOK_SECRET?: string;
  S2U_TIMEOUT_MS?: string;
  PLAYER_CHECK_CACHE_TTL_SECONDS?: string;
  MACRODROID_WEBHOOK_SECRET?: string;
  MACRODROID_IP_ALLOWLIST?: string;
  PAYMENT_EVENT_RETENTION_DAYS?: string;
  ORANGE_MONEY_NUMBER?: string;
  ORANGE_MONEY_NAME?: string;
  PAYMENT_TTL_MINUTES?: string;
  PAYMENT_OVERPAY_TOLERANCE_MGA?: string;
  TOPUP_MARGIN_MGA?: string;
  FX_USD_MGA?: string;
  MEMBERSHIP_CLASSIC_MGA?: string;
  MEMBERSHIP_PREMIUM_MGA?: string;
  PREMIUM_TRIAL_DAYS?: string;
  SUBSCRIPTION_PERIOD_DAYS?: string;
  MAIL_PROVIDER?: string;
  MAIL_FROM?: string;
  MAILRELAY_API_URL?: string;
  MAILRELAY_TOKEN?: string;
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
    corsOrigins: parsedEnv.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    jwtSecret: parsedEnv.JWT_SECRET,
    authEncryptionKey: parsedEnv.AUTH_ENCRYPTION_KEY,
    customerAccessTtlMinutes: parsedEnv.CUSTOMER_ACCESS_TTL_MINUTES,
    adminAccessTtlMinutes: parsedEnv.ADMIN_ACCESS_TTL_MINUTES,
    sessionTtlDays: parsedEnv.SESSION_TTL_DAYS,
    minPasswordLength: parsedEnv.MIN_PASSWORD_LENGTH,
    integrationsMode: parsedEnv.INTEGRATIONS_MODE,
    s2u: {
      baseUrl: parsedEnv.S2U_BASE_URL.replace(/\/+$/, ''),
      apiKey: parsedEnv.S2U_API_KEY,
      webhookSecret: parsedEnv.S2U_WEBHOOK_SECRET,
      timeoutMs: parsedEnv.S2U_TIMEOUT_MS,
    },
    playerCheckCacheTtlSeconds: parsedEnv.PLAYER_CHECK_CACHE_TTL_SECONDS,
    macrodroid: {
      secret: parsedEnv.MACRODROID_WEBHOOK_SECRET,
      ipAllowlist: parsedEnv.MACRODROID_IP_ALLOWLIST.split(',')
        .map((ip) => ip.trim())
        .filter(Boolean),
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
      sendpulse: {
        clientId: parsedEnv.SENDPULSE_CLIENT_ID,
        clientSecret: parsedEnv.SENDPULSE_CLIENT_SECRET,
      },
    },
    docsEnabled: parsedEnv.ENABLE_API_DOCS ?? parsedEnv.ENVIRONMENT !== 'production',
  });
}
