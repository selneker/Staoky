import type { PaymentSummary, Product, RequirementField } from '../lib/api/types';
import { formatMga } from '../lib/format';
import { fill, fr } from '../lib/i18n/fr';
import { countdown, payTarget, ORANGE_MONEY_USSD } from '../lib/order';
import { requirementFields } from '../lib/api/catalogue';
import { Button } from './Button';
import { CopyButton, RefCode } from './RefCode';
import s from './Order.module.css';

interface Props {
  /** The payment the player has to send: amount, reference and deadline come from it. */
  payment: PaymentSummary | null;
  /** The shop's Orange Money line, from `/v1/payment-details` (the order answer carries no number). */
  shop: { number: string | null; name: string } | null;
  remainingMs: number;
}

/** What to send, to whom, with which reference: four sentences, the dial and copy buttons, the countdown. */
export function PaymentInstructionsBlock({ payment, shop, remainingMs }: Props) {
  if (payment === null) return null;
  const number = shop?.number ?? null;
  const name = shop?.name ?? '';
  const amount = payment.amountMga;
  const reference = payment.reference;
  const [step1, step2, step3, step4] = fr.order.steps;
  const target = payTarget(ORANGE_MONEY_USSD, { number, amount, reference });
  const late = remainingMs <= 0;

  return (
    <section className={s.pay} aria-labelledby="pay-title">
      <div>
        <h2 id="pay-title" className="ts-label-mono">
          {fr.order.payTitle}
        </h2>
        <p className={s.amount}>{formatMga(amount)}</p>
        <p className={[s.to, 'ts-body'].join(' ')}>
          {fr.order.to} <strong>{number ?? '—'}</strong>
          <br />
          {name}
        </p>
      </div>

      <p className={[s.expiry, 'ts-body-sm'].join(' ')} data-late={late ? 'true' : 'false'} role="timer" aria-live="off">
        {late ? fr.order.expired : fill(fr.order.expires, { time: countdown(remainingMs) })}
      </p>

      <ol className={[s.steps, 'ts-body-sm'].join(' ')}>
        <li>{step1}</li>
        <li>
          {fill(step2, { amount: formatMga(amount), number: number ?? '—', name })}
        </li>
        <li>
          {step3}
          <RefCode code={reference} label={fr.order.reference} />
        </li>
        <li>{step4}</li>
      </ol>

      <div className={s.actions}>
        {target ? (
          <Button href={target} variant="primary">
            {ORANGE_MONEY_USSD === null ? fr.order.callNumber : fr.order.dial} →
          </Button>
        ) : null}
        {number ? <CopyButton value={number}>{fr.order.copyNumber}</CopyButton> : null}
      </div>
      <p className={[s.hint, 'ts-caption'].join(' ')}>{ORANGE_MONEY_USSD === null ? fr.order.callNumberHint : fr.order.dialHint}</p>
    </section>
  );
}

/** The fields a pack asks for besides the player ID (server, zone…). */
export function extraFields(product: Product): RequirementField[] {
  return requirementFields(product).filter((field) => field.fieldName !== 'player_id');
}
