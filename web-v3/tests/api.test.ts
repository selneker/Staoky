import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_BASE, api, apiPublic } from '../lib/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stub(response: Response) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('API client', () => {
  it('sends the session cookie and a JSON body', async () => {
    const fetchMock = stub(new Response(JSON.stringify({ review: { id: 'r1' } }), { status: 201 }));

    const result = await api<{ review: { id: string } }>('/v1/me/reviews', {
      method: 'POST',
      body: JSON.stringify({ gameId: 'g1', rating: 5 }),
    });

    expect(result).toEqual({ ok: true, data: { review: { id: 'r1' } } });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${API_BASE}/v1/me/reviews`);
    expect(init?.credentials).toBe('include');
    expect(init?.headers).toMatchObject({ 'content-type': 'application/json' });
  });

  it('reads the error envelope instead of throwing on a 409', async () => {
    stub(new Response(JSON.stringify({ error: { code: 'CONFLICT', message: 'You have already reviewed this game' } }), {
      status: 409,
      headers: { 'x-request-id': 'req_9' },
    }));

    const result = await api('/v1/me/reviews', { method: 'POST', body: '{}' });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('CONFLICT');
    expect(result.error.requestId).toBe('req_9');
  });

  it('turns a network failure into a value, never a throw', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );

    const result = await api('/v1/reviews');

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('NETWORK');
  });

  it('never serves a public read from the dev fetch cache', async () => {
    const fetchMock = stub(new Response(JSON.stringify({ genres: [] }), { status: 200 }));

    await apiPublic('/v1/genres');

    expect(fetchMock.mock.calls[0]?.[1]?.cache).toBe('no-store');
  });
});
