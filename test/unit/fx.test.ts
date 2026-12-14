import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../src/env';
import { applySafetyMargin, fetchUsdMgaRate, withinBand } from '../../src/services/fx.service';

const fx: AppConfig['fx'] = { safetyPercent: 2, paymentMethod: undefined, apiKey: 'p2p-test-key' };

const PRICES = {
  status: 1,
  prices: [
    { payment_method: 'Bank', avg_price_BUY: 4100, avg_price_SELL: 4000, ads_count_total: 12 },
    { payment_method: 'OrangeMoney', avg_price_BUY: 4560, avg_price_SELL: 4400, ads_count_total: 87 },
  ],
};

function mockJson(status: number, body: unknown) {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('P2P.army rate', () => {
  it('quotes the most liquid payment method of the USDT/MGA market', async () => {
    const fetchMock = mockJson(200, PRICES);

    const quote = await fetchUsdMgaRate(fx);

    expect(quote.rate).toBe(4560);
    expect(quote.paymentMethod).toBe('OrangeMoney');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://p2p.army/v1/api/get_p2p_prices');
    expect(init?.headers).toMatchObject({ 'X-APIKEY': 'p2p-test-key' });
    expect(JSON.parse(String(init?.body))).toMatchObject({ market: 'binance', fiat: 'MGA', asset: 'USDT' });
  });

  it('quotes the configured payment method only', async () => {
    mockJson(200, PRICES);
    const quote = await fetchUsdMgaRate({ ...fx, paymentMethod: 'Bank' });
    expect(quote.rate).toBe(4100);
  });

  it('fails when the market has no quote for the configured method', async () => {
    mockJson(200, PRICES);
    await expect(fetchUsdMgaRate({ ...fx, paymentMethod: 'Orange' })).rejects.toThrow(/no Orange quote/);
  });

  it('fails on an answer that is not a success', async () => {
    mockJson(200, { status: 0, prices: [] });
    await expect(fetchUsdMgaRate(fx)).rejects.toThrow(/status 0/);
  });
});

describe('safety margin and band', () => {
  it('rounds the margin up, so a price is never below cost', () => {
    expect(applySafetyMargin(4560, 0)).toBe(4560);
    expect(applySafetyMargin(4560, 2)).toBe(4652);
    expect(applySafetyMargin(4500.4, 2)).toBe(4591);
  });

  it('refuses a rate outside half to twice the rate in use', () => {
    expect(withinBand(4500, 4500)).toBe(true);
    expect(withinBand(9000, 4500)).toBe(true);
    expect(withinBand(2249, 4500)).toBe(false);
    expect(withinBand(9001, 4500)).toBe(false);
  });
});
