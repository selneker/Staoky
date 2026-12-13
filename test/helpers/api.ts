import { createApp } from '../../src/app';
import type { Env } from '../../src/env';
import { mailbox } from '../../src/services/mail.service';
import { testConfig } from './db';

export const app = createApp();

export interface ApiResponse<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

export async function api<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    cookie?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.cookie = options.cookie;
  const response = await app.request(
    path,
    {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    },
    process.env as unknown as Env,
  );
  const text = await response.text();
  const body = text ? (JSON.parse(text) as T) : ({} as T);
  return { status: response.status, body, headers: response.headers };
}

/** Reads one cookie value out of a `Set-Cookie` response (Hono sets one per call). */
export function responseCookie(headers: Headers, name: string): string {
  const raw =
    typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie') ?? ''];
  for (const cookie of raw) {
    const match = new RegExp(`(?:^|[;,\\s])${name}=([^;,]*)`).exec(cookie);
    if (match) return decodeURIComponent(match[1]!);
  }
  throw new Error(`No ${name} cookie in the response`);
}

function lastMessageTo(email: string) {
  const messages = mailbox().filter((message) => message.to === email);
  return messages[messages.length - 1];
}

/** The OTP is never logged or returned: the test reads it from the memory mailbox. */
export function lastOtpCode(email: string): string {
  const message = lastMessageTo(email);
  const match = message && /\b(\d{6})\b/.exec(message.text);
  if (!match) throw new Error(`No OTP for ${email}`);
  return match[1]!;
}

export function lastMagicLinkToken(email: string): string {
  const message = lastMessageTo(email);
  const match = message && /token=([A-Za-z0-9_-]+)/.exec(message.text);
  if (!match) throw new Error(`No magic link for ${email}`);
  return match[1]!;
}

export interface Session {
  token: string;
  customerId: string;
  email: string;
  phone: string | null;
}

let sequence = 0;

/** Signs a customer in with an email OTP; the account is created on first verify. */
export async function registerCustomer(phone = '0341234567'): Promise<Session> {
  sequence += 1;
  const email = `customer${sequence}@example.test`;
  await api('/v1/auth/request', { body: { email, method: 'OTP' } });
  const verified = await api<{ customer: { id: string } }>('/v1/auth/verify', {
    body: { email, code: lastOtpCode(email) },
  });
  if (verified.status !== 200) {
    throw new Error(`sign-in failed: ${verified.status} ${JSON.stringify(verified.body)}`);
  }
  const token = responseCookie(verified.headers, testConfig().auth.customerCookieName);
  await api('/v1/me', { method: 'PATCH', token, body: { phone, fullName: 'Test Customer' } });
  return { token, customerId: verified.body.customer.id, email, phone };
}

/** Signs the single administrator in with an email OTP. */
export async function adminSession(): Promise<string> {
  const email = testConfig().auth.adminEmail;
  await api('/v1/auth/admin/request', { body: { email, method: 'OTP' } });
  const verified = await api('/v1/auth/admin/verify', { body: { email, code: lastOtpCode(email) } });
  if (verified.status !== 200) {
    throw new Error(`admin sign-in failed: ${verified.status} ${JSON.stringify(verified.body)}`);
  }
  return responseCookie(verified.headers, testConfig().auth.adminCookieName);
}

export async function startPremiumTrial(token: string): Promise<void> {
  const response = await api('/v1/me/membership/trial', { method: 'POST', token, body: {} });
  if (response.status !== 201) {
    throw new Error(`trial failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
}
