import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  companiesOf,
  igdbImage,
  igdbReady,
  igdbSearch,
  resetIgdbToken,
  type IgdbGame,
} from '../../src/integrations/igdb/client';

const config = { clientId: 'client-id', clientSecret: 'client-secret' };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

beforeEach(() => {
  resetIgdbToken();
});

describe('igdbSearch', () => {
  it('fetches a token once and reuses it across searches', async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('id.twitch.tv')) return json({ access_token: 'tok', expires_in: 3600 });
      return json([{ id: 1, name: 'Free Fire' }]);
    }) as unknown as typeof fetch;

    await igdbSearch(config, 'Free Fire', fetchImpl);
    await igdbSearch(config, 'Free Fire', fetchImpl);

    const tokenCalls = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((call) =>
      String(call[0]).includes('id.twitch.tv'),
    );
    expect(tokenCalls).toHaveLength(1);
  });

  it('sends the credentials only to Twitch, never in the search call', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return String(input).includes('id.twitch.tv') ? json({ access_token: 'tok', expires_in: 3600 }) : json([]);
    }) as unknown as typeof fetch;

    await igdbSearch(config, 'Free Fire', fetchImpl);

    const search = calls.find((call) => call.url.includes('api.igdb.com'));
    expect(search?.init?.headers).toMatchObject({ Authorization: 'Bearer tok', 'Client-ID': 'client-id' });
    expect(JSON.stringify(search?.init?.body)).not.toContain('client-secret');
    expect(search?.url).not.toContain('client-secret');
  });

  it('escapes quotes in the searched name', async () => {
    let body = '';
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('id.twitch.tv')) return json({ access_token: 'tok', expires_in: 3600 });
      body = String(init?.body ?? '');
      return json([]);
    }) as unknown as typeof fetch;

    await igdbSearch(config, 'Say "Hello"', fetchImpl);
    expect(body.startsWith('search "Say  Hello ";')).toBe(true);
  });

  it('drops a rejected token and retries exactly once', async () => {
    let searches = 0;
    let tokens = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).includes('id.twitch.tv')) {
        tokens += 1;
        return json({ access_token: `tok-${tokens}`, expires_in: 3600 });
      }
      searches += 1;
      return searches === 1 ? json({ error: 'expired' }, 401) : json([{ id: 9, name: 'Free Fire' }]);
    }) as unknown as typeof fetch;

    const games = await igdbSearch(config, 'Free Fire', fetchImpl);
    expect(games).toHaveLength(1);
    expect(tokens).toBe(2);
    expect(searches).toBe(2);
  });

  it('fails as a provider error, not as a missing game', async () => {
    const fetchImpl = (async (input: RequestInfo | URL) =>
      String(input).includes('id.twitch.tv') ? json({ access_token: 'tok', expires_in: 3600 }) : json({}, 429)) as unknown as typeof fetch;

    await expect(igdbSearch(config, 'Free Fire', fetchImpl)).rejects.toThrow('HTTP 429');
  });

  it('refuses to call Twitch when the credentials are absent', () => {
    expect(igdbReady({ clientId: 'a', clientSecret: undefined })).toBe(false);
    expect(igdbReady(config)).toBe(true);
  });
});

describe('image urls and companies', () => {
  it('builds stable CDN urls and keeps nulls null', () => {
    expect(igdbImage('abc', 't_cover_big')).toBe(
      'https://images.igdb.com/igdb/image/upload/t_cover_big/abc.jpg',
    );
    expect(igdbImage(undefined, 't_1080p')).toBeNull();
  });

  it('reads the company names IGDB returns', () => {
    const games: IgdbGame[] = [
      {
        id: 1,
        name: 'Free Fire',
        involved_companies: [
          { developer: true, company: { name: '111 Dots' } },
          { publisher: true, company: { name: 'Garena' } },
          { company: {} },
        ],
      },
    ];
    expect(companiesOf(games[0]!)).toEqual(['111 Dots', 'Garena']);
  });
});
