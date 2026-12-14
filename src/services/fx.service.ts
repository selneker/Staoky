import type { AppConfig } from '../env';
import { arrayOf, fetchJson, numberOf, recordOf, stringOf } from '../lib/http';
import { logger } from '../lib/logger';
import type { ServiceContext } from './context';
import { getSetting, saveSetting } from './settings.service';

/**
 * P2P.army, one request per sync. Four syncs a day is ~120 requests a month,
 * against an allowance of 1000: the margin leaves room for manual calls.
 */
const P2P_API = 'https://p2p.army/v1/api';
const MARKET = 'binance';
const FIAT = 'MGA';
/** P2P trades stablecoins, not bank dollars: USDT is the liquid proxy for the USD cost. */
const ASSET = 'USDT';
/** A feed more than twice, or less than half, the rate in use is refused: money boundary. */
const MIN_RATIO = 0.5;
const MAX_RATIO = 2;

export interface RateQuote {
  /** MGA per USDT from the BUY side: what we pay to acquire the dollars we spend. */
  rate: number;
  paymentMethod: string | null;
  avgSell: number | null;
}

/** Covers the P2P spread, the transfer fee and the rate moving under us. */
export function applySafetyMargin(rate: number, percent: number): number {
  return Math.ceil(rate * (1 + percent / 100));
}

export function withinBand(rate: number, current: number): boolean {
  return rate >= current * MIN_RATIO && rate <= current * MAX_RATIO;
}

/**
 * Aggregated MGA/USDT quote. With `fx.paymentMethod` set (say the Orange Money
 * code), that method's quote only; otherwise the most liquid one on the market.
 */
export async function fetchUsdMgaRate(fx: AppConfig['fx']): Promise<RateQuote> {
  const response = await fetchJson(`${P2P_API}/get_p2p_prices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(fx.apiKey ? { 'X-APIKEY': fx.apiKey } : {}) },
    body: JSON.stringify({ market: MARKET, fiat: FIAT, asset: ASSET, limit: 10 }),
  });

  const body = recordOf(response.body);
  if (response.status !== 200 || !body || body.status !== 1) {
    throw new Error(`P2P.army answered ${response.status} with status ${String(body?.status ?? 'none')}`);
  }

  const entries = (arrayOf(body, 'prices') ?? []).flatMap((raw) => {
    const entry = recordOf(raw);
    const avgBuy = numberOf(entry, 'avg_price_BUY');
    if (!entry || avgBuy === undefined || avgBuy <= 0) return [];
    return [
      {
        paymentMethod: stringOf(entry, 'payment_method') ?? null,
        avgBuy,
        avgSell: numberOf(entry, 'avg_price_SELL') ?? null,
        ads: numberOf(entry, 'ads_count_total') ?? 0,
      },
    ];
  });

  const wanted = fx.paymentMethod
    ? entries.find((entry) => entry.paymentMethod === fx.paymentMethod)
    : entries.reduce<((typeof entries)[number] | null)>((best, entry) => (best === null || entry.ads > best.ads ? entry : best), null);

  if (!wanted) {
    throw new Error(
      fx.paymentMethod
        ? `P2P.army has no ${fx.paymentMethod} quote for ${ASSET}/${FIAT}`
        : `P2P.army returned no ${ASSET}/${FIAT} quote`,
    );
  }
  return { rate: wanted.avgBuy, paymentMethod: wanted.paymentMethod, avgSell: wanted.avgSell };
}

/**
 * Writes `app_settings.fx_usd_mga`, the rate every price is computed from. A failed
 * call keeps the previous rate and says so: the shop never prices on a guessed number.
 */
export async function syncExchangeRate(ctx: ServiceContext) {
  const stored = await getSetting(ctx.db, 'fx_usd_mga');
  const previous = typeof stored === 'number' && stored > 0 ? stored : ctx.config.fxUsdMga;

  try {
    const quote = await fetchUsdMgaRate(ctx.config.fx);
    const rate = applySafetyMargin(quote.rate, ctx.config.fx.safetyPercent);
    if (!withinBand(rate, previous)) {
      logger.error('fx.rate_rejected', { rate, previous, raw: quote.rate, method: quote.paymentMethod });
      return { status: 'rejected' as const, rate, previous };
    }
    await saveSetting(ctx.db, 'fx_usd_mga', rate);
    logger.info('fx.rate_updated', {
      rate,
      previous,
      raw: quote.rate,
      safetyPercent: ctx.config.fx.safetyPercent,
      method: quote.paymentMethod,
      sell: quote.avgSell,
    });
    return { status: 'updated' as const, rate, previous };
  } catch (error) {
    logger.error('fx.sync_failed', {
      error: error instanceof Error ? error.message : String(error),
      previous,
    });
    return { status: 'failed' as const, previous };
  }
}
