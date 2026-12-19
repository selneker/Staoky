/**
 * Web V3 talks to the same API as the Astro shop. Sessions live in an HttpOnly
 * cookie, so browser calls always send credentials and never read the body of an
 * HTTP error blindly: the envelope carries `code` and `requestId`.
 */
/**
 * `NEXT_PUBLIC_API_URL` names the API everywhere. Production builds must set
 * it; in development fall back to the deployed API, since `npm run dev` has no
 * local Worker to talk to.
 */
export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ??
  (process.env.NODE_ENV === 'development' ? 'https://api.staoky.fondeo.store' : 'http://localhost:8787')
).replace(/\/+$/, '');

export interface ApiError {
  code: string;
  message: string;
  requestId: string | null;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

async function read<T>(response: Response): Promise<ApiResult<T>> {
  const text = await response.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (response.ok) return { ok: true, data: body as T };

  const envelope = body as { error?: { code?: string; message?: string; requestId?: string } } | null;
  return {
    ok: false,
    error: {
      code: envelope?.error?.code ?? (response.status === 404 ? 'NOT_FOUND' : 'UNKNOWN'),
      message: envelope?.error?.message ?? `HTTP ${response.status}`,
      requestId: response.headers.get('x-request-id') ?? envelope?.error?.requestId ?? null,
    },
  };
}

/** Browser call: the cookie travels, so a write must come from an allowed origin. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers:
        init.body === undefined ? init.headers : { 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    return await read<T>(response);
  } catch {
    return { ok: false, error: { code: 'NETWORK', message: 'Pas de réponse du serveur', requestId: null } };
  }
}

/**
 * Server call for public data, and never throws on an HTTP status.
 *
 * `force-cache` keeps the answer in the prerender: the page is built once with
 * the catalogue and served as a static asset. No revalidation on the Worker —
 * the ISR path has no incremental cache here and its runtime work is what got
 * killed (`exceededCpu`) or turned into a 500. A redeploy refreshes the data.
 *
 * In development the cache is off: a `force-cache` answer survives across
 * `next dev` sessions and serves an old catalogue (no artwork, other genres)
 * after the API changes.
 */
export async function apiPublic<T>(path: string): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      cache: process.env.NODE_ENV === 'production' ? 'force-cache' : 'no-store',
    });
    return await read<T>(response);
  } catch {
    return { ok: false, error: { code: 'NETWORK', message: 'Pas de réponse du serveur', requestId: null } };
  }
}
