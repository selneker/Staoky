import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../src/env';
import { sendMail } from '../../src/services/mail.service';

const message = {
  to: 'customer@example.test',
  subject: 'Your Staoky sign-in code',
  text: 'Your Staoky sign-in code is 123456.\n\nIt expires in 10 minutes.',
};

function mailrelayConfig(opts: { token?: string | null; timeoutMs?: number } = {}): AppConfig {
  return {
    environment: 'production',
    mail: {
      provider: 'mailrelay',
      from: 'Staoky <no-reply@staoky.test>',
      mailrelay: {
        url: 'https://mailrelay.test/send_emails',
        token: opts.token === undefined ? 'secret-token' : (opts.token ?? undefined),
      },
      timeoutMs: opts.timeoutMs ?? 100,
      debugBody: false,
      sendpulse: { clientId: undefined, clientSecret: undefined },
    },
  } as unknown as AppConfig;
}

function capture(level: 'error' | 'warn'): string[] {
  const lines: string[] = [];
  vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(' '));
  });
  return lines;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('mailrelay transport', () => {
  it('gives up after the configured timeout without leaking the code or the token', async () => {
    vi.stubGlobal(
      'fetch',
      (_url: unknown, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    );
    const errors = capture('error');

    await expect(sendMail(mailrelayConfig({ timeoutMs: 50 }), message)).resolves.toBeUndefined();

    const logged = errors.join('\n');
    expect(logged).toContain('mail.mailrelay.failed');
    expect(logged).toContain('timeout_or_network');
    expect(logged).not.toContain('123456');
    expect(logged).not.toContain('secret-token');
  });

  it('logs provider HTTP failures without the body or the token', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"success":false}', { status: 500 })));
    const errors = capture('error');

    await sendMail(mailrelayConfig(), message);

    const logged = errors.join('\n');
    expect(logged).toContain('"status":500');
    expect(logged).not.toContain('success');
    expect(logged).not.toContain('123456');
    expect(logged).not.toContain('secret-token');
  });

  it('does not log an error when the provider accepts the message', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"ok":true}', { status: 200 })));
    const errors = capture('error');

    await sendMail(mailrelayConfig(), message);

    expect(errors).toHaveLength(0);
  });

  it('does not call the provider when the token is missing', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const warnings = capture('warn');

    await sendMail(mailrelayConfig({ token: null }), message);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(warnings.join('\n')).toContain('mail.mailrelay.missing_token');
  });
});