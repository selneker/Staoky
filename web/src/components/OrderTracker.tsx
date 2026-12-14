import { useCallback, useEffect, useState } from 'react';
import { cancelOrder, getOrder, getPaymentDetails } from '../lib/api/orders';
import type { OrderDetail, OrderStatus } from '../lib/api/types';
import { formatMga } from '../lib/format';
import { fill, fr } from '../lib/i18n/fr';
import { FINAL_STATUSES } from '../lib/order';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { InlineError } from './InlineError';
import { PaymentInstructionsBlock } from './PaymentInstructions';
import { StatusPill, statusCopy } from './StatusPill';
import { OrderTimeline } from './OrderTimeline';
import s from './Order.module.css';

const POLL_MS = 5000;

interface Props {
  orderId: string;
  /** Names by id: orders carry `gameId` and `productId` only. */
  gameNameById: Record<string, string>;
  productNameById: Record<string, string>;
  gameCodeById: Record<string, string>;
}

type View =
  | { state: 'loading' }
  | { state: 'ready'; detail: OrderDetail; shop: { number: string | null; name: string } | null }
  | { state: 'failed'; code: string; requestId: string | null };

/** Reads the order in the browser (the cookie is the access), then every 5 s until it stops moving. */
export function OrderTracker({ orderId, gameNameById, productNameById, gameCodeById }: Props) {
  const [view, setView] = useState<View>({ state: 'loading' });
  const [remainingMs, setRemainingMs] = useState(Number.POSITIVE_INFINITY);
  const [confirming, setConfirming] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    const result = await getOrder(orderId);
    if (!result.ok) {
      setView({ state: 'failed', code: result.error.code, requestId: result.error.requestId });
      return;
    }
    const detail = result.data;
    // The order answer carries `instructions`; `/v1/payment-details` is the fallback when it does not.
    // The order answer can carry an empty number: the shop's line comes from `/v1/payment-details`.
    const details = detail.payment === null ? null : await getPaymentDetails();
    const shop = details?.ok ? details.data.orangeMoney : null;
    setView({ state: 'ready', detail, shop });
  }, [orderId]);

  useEffect(() => {
    let alive = true;
    load();
    const timer = window.setInterval(() => {
      if (!alive) return;
      getOrder(orderId).then((result) => {
        if (!alive) return;
        if (result.ok) {
          setView((previous) => (previous.state === 'ready' ? { ...previous, detail: result.data } : previous));
          // Review and failed orders can still move: only a final status stops the polling.
          if ((FINAL_STATUSES as readonly string[]).includes(result.data.order.status)) window.clearInterval(timer);
        }
      });
    }, POLL_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [orderId, load]);

  const deadline = view.state === 'ready' ? (view.detail.payment?.expiresAt ?? null) : null;

  useEffect(() => {
    if (deadline === null) return;
    const end = new Date(deadline).getTime();
    const tick = () => setRemainingMs(end - Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  const cancel = async () => {
    setCancelling(true);
    const result = await cancelOrder(orderId);
    setCancelling(false);
    if (result.ok) {
      setConfirming(false);
      load();
    } else {
      setCancelError(result.error.code === 'CONFLICT' ? fr.order.cancelConflict : result.error.message);
    }
  };

  if (view.state === 'loading') {
    return <p className={[s.done, 'ts-lead-serif'].join(' ')}>{fr.common.loading}</p>;
  }
  if (view.state === 'failed') {
    const needSignIn = view.code === 'UNAUTHENTICATED';
    return (
      <div className={s.side}>
        <p className="ts-heading-xl">{needSignIn ? fr.order.needSignIn : fr.order.notFound}</p>
        {needSignIn ? <Button href="/sign-in" variant="primary">{fr.nav.signIn} →</Button> : null}
        {!needSignIn && view.code !== 'NOT_FOUND' ? <InlineError code={view.code} requestId={view.requestId} /> : null}
      </div>
    );
  }

  const { detail, shop } = view;
  const { order, payment } = detail;
  const [, text] = statusCopy(order.status);
  const awaiting = order.status === 'AWAITING_PAYMENT' && payment !== null;
  const finished = (FINAL_STATUSES as readonly string[]).includes(order.status);
  const gameName = gameNameById[order.gameId] ?? '';
  const productName = productNameById[order.productId] ?? '';
  const gameCode = gameCodeById[order.gameId] ?? '';
  const reorderHref = gameCode === '' ? null : `/games/${encodeURIComponent(gameCode)}?buy=${encodeURIComponent(order.productId)}`;
  const canReorder = reorderHref !== null && (order.status === 'DELIVERED' || order.status === 'EXPIRED' || order.status === 'CANCELED');

  return (
    <div className={s.page}>
      <header className={s.head}>
        <p className={[s.number, 'ts-label-mono'].join(' ')}>{fill(fr.order.orderLine, { number: order.orderNumber })}</p>
        <h1 className="ts-heading-xl">{gameName || fr.order.title.replace(' {number}', '')}</h1>
        <StatusPill status={order.status} />
        <p className={[s.text, 'ts-lead-serif'].join(' ')}>
          {fill(text, { amount: payment ? formatMga(payment.amountMga) : formatMga(order.totalMga) })}
        </p>
        {payment?.status === 'REJECTED' ? <p className={[s.rejected, 'ts-body-sm'].join(' ')}>{fr.order.rejected}</p> : null}
        {!finished ? <p className={[s.done, 'ts-caption'].join(' ')}>{fr.order.live}</p> : null}
      </header>

      <div className={s.body}>
        <div>
          {awaiting ? (
            <PaymentInstructionsBlock payment={payment} shop={shop} remainingMs={remainingMs} />
          ) : null}
          {canReorder ? (
            <div className={s.actions}>
              <Button href={reorderHref} variant={order.status === 'DELIVERED' ? 'secondary' : 'primary'}>
                {fr.order.reorder} →
              </Button>
            </div>
          ) : null}
        </div>

        <div className={s.side}>
          <dl className={[s.facts, 'ts-body-sm'].join(' ')}>
            {productName ? (
              <div>
                <dt>{fr.buy.product}</dt>
                <dd>{productName}</dd>
              </div>
            ) : null}
            <div>
              <dt>{fr.order.player}</dt>
              <dd>{order.playerName ? `${order.playerName} · ` : ''}{order.playerId}</dd>
            </div>
            <div>
              <dt>{fr.buy.total}</dt>
              <dd className="tabular">{formatMga(order.totalMga)}</dd>
            </div>
          </dl>

          <OrderTimeline timeline={detail.timeline} />

          {awaiting ? (
            <div className={s.cancel}>
              <Button size="small" onClick={() => { setCancelError(null); setConfirming(true); }}>
                {fr.order.cancel}
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        title={fr.order.cancelTitle}
        confirmLabel={fr.order.cancelConfirm}
        busy={cancelling}
        error={cancelError}
        onConfirm={cancel}
        onClose={() => setConfirming(false)}
      >
        {fr.order.cancelText}
      </ConfirmDialog>
    </div>
  );
}
