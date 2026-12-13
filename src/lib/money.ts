/** Cost in USD (as returned by Shop2Topup) to Ariary, rounded up: never sell below cost. */
export function usdToMga(costUsd: string | number, fxUsdMga: number): number {
  const cost = typeof costUsd === 'number' ? costUsd : Number(costUsd);
  if (!Number.isFinite(cost) || cost < 0) throw new Error(`Invalid USD amount: ${costUsd}`);
  return Math.ceil(cost * fxUsdMga);
}

export function priceWithMargin(costUsd: string | number, fxUsdMga: number, marginMga: number): number {
  return usdToMga(costUsd, fxUsdMga) + Math.max(0, Math.trunc(marginMga));
}

export function formatMga(amount: number): string {
  return `${amount.toLocaleString('fr-MG')} Ar`;
}

/** Shop2Topup returns amounts as decimal strings; accept a number too, reject anything else. */
export function decimalString(value: unknown): string | null {
  if (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim())) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value.toFixed(6);
  return null;
}
