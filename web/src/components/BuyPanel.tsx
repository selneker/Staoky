import { useCallback, useEffect, useRef, useState } from 'react';
import { createOrder, completeCheckout, startCheckout, verifyPlayer } from '../lib/api/orders';
import { getSession } from '../lib/api/catalogue';
import type { ApiFailure } from '../lib/api/client';
import type { Product, RequirementField } from '../lib/api/types';
import { formatMga } from '../lib/format';
import { fill, fr } from '../lib/i18n/fr';
import { fieldErrors, fieldLabel, isEmail, isPlayerId } from '../lib/order';
import { Button } from './Button';
import { Icon } from './Icon';
import { InlineError } from './InlineError';
import { Field } from './Field';
import { extraFields } from './PaymentInstructions';
import s from './BuyPanel.module.css';

interface Props {
  gameName: string;
  /** The edition the packs belong to: the order is refused without it. */
  gameId: string;
  products: Product[];
  /** The pack to open on, from `?buy=<productId>`; null keeps the sheet closed. */
  initialProductId: string | null;
}

type Stage = 'player' | 'payment' | 'code' | 'gate';

const STEPS = [fr.buy.stepPlayer, fr.buy.stepPayment, fr.buy.stepPay];
const REQUIRED = 'À choisir.';

/** One idempotency key per submission attempt: a retried request reuses it, a new attempt gets a new one. */
function newAttemptKey(): string {
  return crypto.randomUUID();
}

/**
 * The three steps of a purchase in a sheet: the player's account, the payment method, then the
 * instructions on the order page. The sheet reads the session itself: the cookie is host-only on the API.
 */
export function BuyPanel({ gameName, gameId, products, initialProductId }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const attemptKey = useRef<string | null>(null);
  const [productId, setProductId] = useState<string | null>(initialProductId);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [stage, setStage] = useState<Stage>('player');
  const [playerId, setPlayerId] = useState('');
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [playerName, setPlayerName] = useState<string | null>(null);
  const [playerRegion, setPlayerRegion] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState<Record<string, boolean>>({});
  const [failure, setFailure] = useState<{ message?: string; code?: string; requestId?: string | null } | null>(null);
  const [fieldMessages, setFieldMessages] = useState<Record<string, string>>({});
  const [resent, setResent] = useState(false);

  const product = products.find((item) => item.id === productId) ?? null;
  const fields = product ? extraFields(product) : [];
  const open = product !== null;

  useEffect(() => {
    getSession().then((result) => setSignedIn(result.ok && result.data.authenticated));
  }, []);

  const close = useCallback(() => {
    if (busy) return;
    dialogRef.current?.close();
    setProductId(null);
    if (location.search.includes('buy=')) history.replaceState(null, '', location.pathname);
  }, [busy]);

  useEffect(() => {
    if (open && !dialogRef.current?.open) {
      dialogRef.current?.showModal();
      // Focus the player field once the sheet is open: `autoFocus` on the input makes React hydrate a caret workaround and log a mismatch.
      dialogRef.current?.querySelector('input')?.focus();
    }
    if (!open && dialogRef.current?.open) dialogRef.current.close();
  }, [open]);

  /** A select shows its first option until the player picks another: the value sent and checked is the one shown. */
  const valueOf = (field: RequirementField) => extra[field.fieldName] ?? (field.selectOptions?.length === 1 ? field.selectOptions[0]! : '');

  const requirements = () => Object.fromEntries(fields.map((field) => [field.fieldName, valueOf(field).trim()]));

  const playerInput = () => ({ productId: productId ?? '', playerId: playerId.trim(), requirements: requirements(), gameId });

  /** One place turns an API failure into copy: a sentence under the field it concerns, or the inline error with its code. */
  const fail = (error: ApiFailure, step: 'player' | 'payment' | 'code' | 'submit') => {
    const errors = fieldErrors(error.details);
    if (step === 'player' && error.code === 'PLAYER_NOT_FOUND') errors.playerId ??= fr.buy.playerNotFound;
    if (step === 'player' && error.code === 'UPSTREAM_ERROR') errors.playerId ??= fr.buy.playerUnavailable;
    setFieldMessages(errors);
    const message =
      error.code === 'RATE_LIMITED'
        ? fill(fr.buy.rateLimited, { seconds: error.retryAfter ?? 60 })
        : error.code === 'MEMBERSHIP_REQUIRED'
          ? fr.buy.memberText
          : error.code === 'GAME_NOT_ALLOWED'
            ? fr.buy.notAllowed
            : error.code === 'CONFLICT' && step === 'submit'
              ? fr.buy.outOfStock
              : step === 'code' && error.code === 'UNAUTHENTICATED'
                ? fr.buy.wrongCode
                : undefined;
    const onField = errors.playerId !== undefined || errors.email !== undefined || errors.code !== undefined;
    setFailure(message !== undefined || !onField ? { message, code: error.code, requestId: error.requestId } : null);
  };

  const checkPlayer = async () => {
    setAttempted((previous) => ({ ...previous, player: true }));
    const missing = fields.some((field) => field.required && !valueOf(field).trim());
    if (!isPlayerId(playerId) || missing) return;
    setBusy(true);
    setFailure(null);
    const result = await verifyPlayer(playerInput());
    setBusy(false);
    if (result.ok) {
      setPlayerName(result.data.player.playerName);
      setPlayerRegion(result.data.player.region ?? null);
      attemptKey.current = null;
      setStage('payment');
    } else {
      fail(result.error, 'player');
    }
  };

  const submit = async () => {
    setBusy(true);
    setFailure(null);
    // A retry after a network failure reuses the key: the API answers with the same order.
    attemptKey.current ??= newAttemptKey();
    const key = attemptKey.current;
    if (signedIn) {
      const result = await createOrder({ ...playerInput(), idempotencyKey: key });
      setBusy(false);
      if (result.ok) {
        attemptKey.current = null;
        location.assign(`/orders/${encodeURIComponent(result.data.order.id)}`);
      } else {
        fail(result.error, 'submit');
        if (result.error.code === 'MEMBERSHIP_REQUIRED') setStage('gate');
      }
      return;
    }
    if (stage === 'payment') {
      const result = await startCheckout(email.trim());
      setBusy(false);
      if (result.ok) {
        setStage('code');
      } else {
        fail(result.error, 'payment');
      }
      return;
    }
    const result = await completeCheckout({ ...playerInput(), email: email.trim(), code: code.trim(), idempotencyKey: key });
    setBusy(false);
    if (result.ok) {
      attemptKey.current = null;
      if (result.data.status === 'membership_required') {
        setStage('gate');
        return;
      }
      attemptKey.current = null;
      location.assign(`/orders/${encodeURIComponent(result.data.order.id)}`);
    } else {
      fail(result.error, 'code');
    }
  };

  const emailValid = signedIn || isEmail(email);
  const codeValid = /^\d{6}$/.test(code.trim());

  return (
    <dialog id="buy-sheet" ref={dialogRef} className={s.sheet} aria-labelledby="buy-title" onCancel={(event) => { event.preventDefault(); close(); }}>
      {product ? (
        <div className={s.inner}>
          <div className={s.top}>
            <div>
              <h2 id="buy-title" className={[s.product, 'ts-heading-lg'].join(' ')}>
                {product.name}
              </h2>
              <p className={[s.price, 'ts-body-sm'].join(' ')}>{gameName} · {formatMga(product.priceMga)}</p>
            </div>
            <button type="button" className={s.close} aria-label={fr.buy.close} onClick={close}>
              <Icon name="close" trigger="manual" />
            </button>
          </div>

          {stage === 'gate' ? null : (
            <ol className={[s.rail, 'ts-caption'].join(' ')}>
              {STEPS.map((label, index) => {
                const current = stage === 'player' ? 0 : stage === 'payment' || stage === 'code' ? 1 : 2;
                return (
                  <li key={label} aria-current={index <= current ? 'step' : undefined}>
                    {label}
                  </li>
                );
              })}
            </ol>
          )}

          {stage === 'player' ? (
            <div className={s.body}>
              <Field
                label={fr.buy.playerId}
                placeholder={fields.find((field) => field.fieldName === 'player_id')?.placeholder}
                value={playerId}
                maxLength={64}
                onChange={(event) => setPlayerId(event.target.value)}
                hint={fr.buy.playerHint}
                error={attempted.player && !isPlayerId(playerId) ? fr.buy.playerInvalid : fieldMessages.playerId}
                forceError={attempted.player === true}
                autoComplete="off"
              />
              {fields.map((field) =>
                field.selectOptions?.length ? (
                  <Field
                    key={field.fieldName}
                    select
                    label={fieldLabel(field.fieldName)}
                    value={valueOf(field)}
                    onChange={(event) => setExtra((previous) => ({ ...previous, [field.fieldName]: event.target.value }))}
                    error={attempted.player && field.required && !valueOf(field).trim() ? REQUIRED : undefined}
                    forceError={attempted.player === true}
                  >
                    {valueOf(field) === '' ? <option value="">{fr.buy.choose}</option> : null}
                    {field.selectOptions.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </Field>
                ) : (
                  <Field
                    key={field.fieldName}
                    select={false}
                    label={fieldLabel(field.fieldName)}
                    placeholder={field.placeholder}
                    value={valueOf(field)}
                    onChange={(event) => setExtra((previous) => ({ ...previous, [field.fieldName]: event.target.value }))}
                    error={attempted.player && field.required && !valueOf(field).trim() ? REQUIRED : undefined}
                    forceError={attempted.player === true}
                  />
                ),
              )}
              {failure ? <InlineError message={failure.message} code={failure.code} requestId={failure.requestId} /> : null}
              <Button variant="primary" block disabled={busy} onClick={checkPlayer}>
                {busy ? fr.buy.checking : fr.buy.check} →
              </Button>
            </div>
          ) : null}

          {stage === 'payment' ? (
            <div className={s.body}>
              <p className={[s.verified, 'ts-body-sm'].join(' ')}>
                <span>
                  <Icon name="circleCheck" trigger="manual" />{' '}
                  {playerRegion
                    ? fill(fr.buy.foundRegion, { name: playerName ?? playerId.trim(), region: playerRegion })
                    : fill(fr.buy.found, { name: playerName ?? playerId.trim() })}
                </span>
                <button type="button" onClick={() => { setStage('player'); }}>
                  {fr.buy.change}
                </button>
              </p>

              <p className="ts-title-sm">{fr.buy.methodTitle}</p>
              <label className={s.method}>
                <input type="radio" name="method" checked readOnly aria-label={fr.buy.orangeMoney} />
                <span className="ts-body">{fr.buy.orangeMoney}</span>
              </label>
              <p className={[s.note, 'ts-caption'].join(' ')}>{fr.buy.onlyMethod}</p>

              {signedIn ? null : (
                <Field
                  label={fr.buy.email}
                  type="email"
                  inputMode="email"
                  placeholder="toi@exemple.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  error={attempted.payment && !emailValid ? fr.buy.emailInvalid : fieldMessages.email}
                  forceError={attempted.payment === true}
                  autoComplete="email"
                />
              )}
              {failure ? <InlineError message={failure.message} code={failure.code} requestId={failure.requestId} /> : null}
              <div className={s.total}>
                <span className="ts-body">{fr.buy.total}</span>
                <span className="ts-body tabular">{formatMga(product.priceMga)}</span>
              </div>
              <Button variant="primary" block disabled={busy} onClick={() => { setAttempted((previous) => ({ ...previous, payment: true })); if (emailValid) submit(); }}>
                {busy ? fr.buy.creating : fr.buy.continue}
              </Button>
              <Button size="small" onClick={() => { setStage('player'); }}>
                ← {fr.buy.back}
              </Button>
            </div>
          ) : null}

          {stage === 'code' ? (
            <div className={s.body}>
              <p className={[s.note, 'ts-body'].join(' ')}>{fill(fr.buy.codeText, { email: email.trim() })}</p>
              <Field
                label={fr.buy.code}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="000000"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                error={attempted.code && !codeValid ? fr.buy.codeInvalid : fieldMessages.code}
                forceError={attempted.code === true}
              />
              {resent ? <p className={[s.note, 'ts-body-sm'].join(' ')}>{fr.buy.resent}</p> : null}
              {failure ? <InlineError message={failure.message} code={failure.code} requestId={failure.requestId} /> : null}
              <div className={s.actions}>
                <Button variant="primary" block disabled={busy} onClick={() => { setAttempted((previous) => ({ ...previous, code: true })); if (codeValid) submit(); }}>
                  {busy ? fr.buy.creating : fr.buy.confirm}
                </Button>
                <Button
                  size="small"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setResent(false);
                    const result = await startCheckout(email.trim());
                    setBusy(false);
                    if (result.ok) setResent(true);
                    else fail(result.error, 'payment');
                  }}
                >
                  {fr.buy.resend}
                </Button>
              </div>
            </div>
          ) : null}

          {stage === 'gate' ? (
            <div className={[s.gate, s.body].join(' ')}>
              <h3 className="ts-heading-md">{fr.buy.memberTitle}</h3>
              <p className="ts-lead-serif">{fr.buy.memberText}</p>
              <Button href="/#plans" variant="primary">
                {fr.buy.memberAction} →
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </dialog>
  );
}
