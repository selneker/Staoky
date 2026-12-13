import { formatMga } from '../lib/format';

/** Integer Ariary from the API, never recomputed here. */
export function Money({ amount, className }: { amount: number; className?: string }) {
  return <span className={['ts-body', 'tabular', className].filter(Boolean).join(' ')}>{formatMga(amount)}</span>;
}
