import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../app/api/brand-logo/[slug]/route';

const call = (slug: string) =>
  GET(new Request(`http://localhost/api/brand-logo/${slug}`), {
    params: Promise.resolve({ slug }),
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Brandfetch logo proxy', () => {
  it('returns the light logo file from the Brand API', async () => {
    vi.stubEnv('BRANDFETCH_API_KEY', 'test-key');
    const mock = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).startsWith('https://api.brandfetch.io/')) {
        return Response.json({
          logos: [
            {
              type: 'logo',
              theme: 'light',
              formats: [{ format: 'svg', src: 'https://cdn.brandfetch.io/roblox/logo.svg' }],
            },
          ],
        });
      }
      return new Response('<svg />', { headers: { 'content-type': 'image/svg+xml' } });
    });
    vi.stubGlobal('fetch', mock);

    const response = await call('roblox');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml');
    expect(await response.text()).toBe('<svg />');
    expect(mock).toHaveBeenCalledTimes(2);
  });

  it('answers 404 for a game that is not in the strip', async () => {
    expect((await call('not-a-game')).status).toBe(404);
  });

  it('redirects to the Logo API when a client ID is configured', async () => {
    vi.stubEnv('BRANDFETCH_CLIENT_ID', 'public-client');
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);

    const response = await call('roblox');
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://cdn.brandfetch.io/domain/roblox.com/h/56/theme/light/fallback/404/logo?c=public-client',
    );
    expect(mock).not.toHaveBeenCalled();
  });

  it('does not call Brandfetch without the Cloudflare key', async () => {
    vi.stubEnv('BRANDFETCH_API_KEY', '');
    const mock = vi.fn();
    vi.stubGlobal('fetch', mock);

    expect((await call('pubg-mobile')).status).toBe(503);
    expect(mock).not.toHaveBeenCalled();
  });
});