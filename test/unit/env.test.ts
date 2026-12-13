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