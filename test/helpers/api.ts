import { createApp } from '../../src/app';
import type { Env } from '../../src/env';

export const app = createApp();

export interface ApiResponse<T = Record<string, unknown>> {
  status: number;
  body: T;
  headers: Headers;
}

export async function api<T = Record<string, unknown>>(
  path: string,
  options: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {},
): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;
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

export interface Session {
  token: string;
  customerId: string;
  phone: string;
}

let sequence = 0;

export async function registerCustomer(phone = '0341234567'): Promise<Session> {
  sequence += 1;
  const email = `customer${sequence}@example.test`;
  const response = await api<{
    customer: { id: string };
    accessToken: string;
  }>('/v1/auth/register', {
    body: { email, password: 'TestPassword123', fullName: 'Test Customer', phone },
  });
  if (response.status !== 201) {
    throw new Error(`register failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return { token: response.body.accessToken, customerId: response.body.customer.id, phone };
}

export async function startPremiumTrial(token: string): Promise<void> {
  const response = await api('/v1/me/membership/trial', { method: 'POST', token, body: {} });
  if (response.status !== 201) {
    throw new Error(`trial failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
}
