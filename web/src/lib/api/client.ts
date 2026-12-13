import type { ApiErrorBody, ErrorCode } from './types';

export const API_BASE = (import.meta.env.PUBLIC_API_BASE_URL ?? 'http://localhost:8787').replace(/\/+$/, '');

/** `NETWORK` is ours: the request never got an answer. The others come from the API envelope. */
export type FailureCode = ErrorCode | 'HTTP_ERROR' | 'NETWORK' | 'UNKNOWN';

export class ApiFailure extends Error {
  readonly code: FailureCode;
  readonly status: number;
  readonly requestId: string | null;
  readonly retryAfter: number | null;
  readonly details: unknown;

  constructor(input: { code: FailureCode; status: number; message: string; requestId?: string | null; retryAfter?: number | null; details?: unknown }) {
    super(input.message);
    this.name = 'ApiFailure';
    this.code = input.code;
    this.status = input.status;
    this.requestId = input.requestId ?? null;
    this.retryAfter = input.retryAfter ?? null;
    this.details = input.details;
  }
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiFailure };

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH';
  body?: unknown;
  signal?: AbortSignal;
}

/**
 * Every call carries the session cookie (`credentials: "include"`) and never throws on an
 * HTTP status: the caller reads `error.code`, `error.requestId` and `error.retryAfter`.
 */
export async function api<T>(path: string, { method = 'GET', body, signal }: Options = {}): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    return { ok: false, error: new ApiFailure({ code: 'NETWORK', status: 0, message: 'No answer from the server' }) };
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
  } catch {
    parsed = null;
    }
  }

  if (response.ok) return { ok: true, data: parsed as T };

  // A proxy or an HTML error page can answer JSON without our envelope: never throw here.
  const envelope = parsed as ApiErrorBody | null;
  const requestId = response.headers.get('x-request-id') ?? envelope?.error?.requestId ?? null;
  const retryHeader = response.headers.get('retry-after');
  const retryAfter = retryHeader !== null && /^\d+$/.test(retryHeader) ? Number(retryHeader) : null;
  return {
    ok: false,
    error: new ApiFailure({
      code: envelope?.error?.code ?? (response.status === 404 ? 'NOT_FOUND' : 'UNKNOWN'),
      status: response.status,
      message: envelope?.error?.message ?? `HTTP ${response.status}`,
      requestId,
      retryAfter,
      details: envelope?.error?.details,
    }),
  };
}
