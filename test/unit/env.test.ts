import { describe, expect, it } from 'vitest';
import { loadConfig, type Env } from '../../src/env';

function productionEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    ENVIRONMENT: 'production',
    DATABASE_URL: 'postgresql://user:pass@localhost/db',
    ADMIN_EMAIL: 'owner@example.test',
    AUTH_PEPPER: 'x'.repeat(40),
    MACRODROID_WEBHOOK_SECRET: 'y'.repeat(20),
    ORANGE_MONEY_NUMBER: '0340000000',
    MAIL_PROVIDER: 'mailrelay',
    MAILRELAY_TOKEN: 'token-value',
    INTEGRATIONS_MODE: 'fake',
    SESSION_COOKIE_SECURE: 'true',
    ...overrides,
  } as unknown as Env;
}

describe('production mail configuration', () => {
  it('accepts mailrelay when the token is present', () => {
    const config = loadConfig(productionEnv());
    expect(config.isProduction).toBe(true);
    expect(config.mail.provider).toBe('mailrelay');
    expect(config.mail.mailrelay.token).toBe('token-value');
    expect(config.mail.timeoutMs).toBe(5000);
  });

  it('refuses to boot when MAILRELAY_TOKEN is missing', () => {
    expect(() => loadConfig(productionEnv({ MAILRELAY_TOKEN: undefined }))).toThrow(/MAILRELAY_TOKEN/);
  });

  it('refuses an empty MAILRELAY_TOKEN', () => {
    expect(() => loadConfig(productionEnv({ MAILRELAY_TOKEN: '' }))).toThrow(/MAILRELAY_TOKEN/);
  });

  it('still refuses a non-mailrelay provider in production', () => {
    expect(() => loadConfig(productionEnv({ MAIL_PROVIDER: 'console' }))).toThrow(/MAIL_PROVIDER/);
  });

  it('does not require a token outside production', () => {
    const config = loadConfig(
      productionEnv({ ENVIRONMENT: 'development', MAIL_PROVIDER: 'console', MAILRELAY_TOKEN: undefined }),
    );
    expect(config.isProduction).toBe(false);
    expect(config.mail.provider).toBe('console');
  });

  it('reads the mail timeout from the environment', () => {
    expect(loadConfig(productionEnv({ MAIL_TIMEOUT_MS: '250' })).mail.timeoutMs).toBe(250);
  });
});

describe('MacroDroid webhook configuration', () => {
  it('defaults to no freshness requirement, no IP allowlist and a 5-minute window', () => {
    const config = loadConfig(productionEnv());
    expect(config.macrodroid.requireFreshness).toBe(false);
    expect(config.macrodroid.ipAllowlist).toEqual([]);
    expect(config.macrodroid.freshnessToleranceSeconds).toBe(300);
  });

  it('reads the freshness flag and the IP allowlist', () => {
    const config = loadConfig(
      productionEnv({ MACRODROID_REQUIRE_FRESHNESS: 'true', MACRODROID_IP_ALLOWLIST: '1.2.3.4, 5.6.7.8' }),
    );
    expect(config.macrodroid.requireFreshness).toBe(true);
    expect(config.macrodroid.ipAllowlist).toEqual(['1.2.3.4', '5.6.7.8']);
  });

  it('refuses an absurd freshness window', () => {
    expect(() => loadConfig(productionEnv({ MACRODROID_FRESHNESS_TOLERANCE_SECONDS: '99999' }))).toThrow(
      /MACRODROID_FRESHNESS_TOLERANCE_SECONDS/,
    );
  });
});

describe('google configuration', () => {
  it('allows Google OAuth to be absent and derives the callback URL from PUBLIC_BASE_URL', () => {
    const config = loadConfig(productionEnv());
    expect(config.google.clientId).toBeUndefined();
    expect(config.google.clientSecret).toBeUndefined();
    expect(config.google.redirectUri).toBe('http://localhost:8787/v1/auth/google/callback');
    expect(config.google.authorizeUrl).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(config.google.tokenUrl).toBe('https://oauth2.googleapis.com/token');
    expect(config.google.jwksUrl).toBe('https://www.googleapis.com/oauth2/v3/certs');
  });

  it('refuses a half-configured Google client', () => {
    expect(() => loadConfig(productionEnv({ GOOGLE_CLIENT_ID: 'client-id' }))).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/,
    );
    expect(() => loadConfig(productionEnv({ GOOGLE_CLIENT_SECRET: 'client-secret' }))).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET/,
    );
  });

  it('accepts both halves and an explicit redirect URI', () => {
    const config = loadConfig(
      productionEnv({
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        GOOGLE_REDIRECT_URI: 'https://api.staoky.fondeo.store/v1/auth/google/callback',
      }),
    );
    expect(config.google).toMatchObject({
      clientId: 'client-id',
      clientSecret: 'client-secret',
      redirectUri: 'https://api.staoky.fondeo.store/v1/auth/google/callback',
    });
  });
});
