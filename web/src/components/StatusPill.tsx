import { fr } from '../lib/i18n/fr';
import type { OrderStatus } from '../lib/api/types';
import s from './StatusPill.module.css';

type Tone = 'pending' | 'good' | 'bad' | 'neutral';

const TONES: Record<OrderStatus, Tone> = {
  AWAITING_PAYMENT: 'pending',
  PAYMENT_REVIEW: 'pending',
  PAID: 'good',
  SUBMITTING: 'good',
  SUBMITTED: 'good',
  DELIVERED: 'good',
  DELIVERY_FAILED: 'bad',
  REVIEW_REQUIRED: 'pending',
  REFUNDED: 'neutral',
  CANCELED: 'neutral',
  EXPIRED: 'neutral',
};

export function statusCopy(status: OrderStatus): readonly [string, string] {
  return fr.order.statuses[status] ?? [status, ''];
}

/** The French name of an order status, coloured only on the dot: the page stays ivory and ink. */
export function StatusPill({ status }: { status: OrderStatus }) {
  const [label] = statusCopy(status);
  return (
    <span className={[s.pill, s[TONES[status] ?? 'neutral'], 'ts-caption-strong'].join(' ')}>
      <span className={s.dot} aria-hidden="true" />
      {label}
    </span>
  );
}
