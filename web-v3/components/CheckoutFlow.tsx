'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import {
  AUTH_CODE_LENGTH,
  AUTH_RESEND_SECONDS,
  digitsOnly,
  isValidEmail,
  normalizeEmailInput,
  resendLabel,
} from '@/lib/auth';
import {
  CHECKOUT_POLL_INTERVAL_MS,
  checkoutErrorMessage,
  collectRequirements,
  isTerminalOrderStatus,
  normalizePlayerId,
  orderStatusCopy,
  playerIdError,
  requirementError,
} from '@/lib/checkout';
import type { ApiEdition, ApiGameDetail, ApiProduct, RequirementField } from '@/lib/catalogue';
import { ariary } from '@/lib/format';
import { Check } from './icons';

type Stage = 'loading' | 'catalogue-error' | 'details' | 'email' | 'code' | 'creating' | 'payment' | 'terminal';

interface CheckoutOrder {
  id: string;
  orderNumber: string;
  status: string;
  totalMga: number;
  expiresAt: string;
  playerId?: string;
  playerName?: string | null;
  createdAt?: string;
}

interface CheckoutPayment {
  id: string;
  reference: string;
  status: string;
  amountMga: number;
  expiresAt: string;
  confirmedAt?: string | null;
}

interface CheckoutInstructions {
  number: string | null;
  accountName: string;
  amountMga: number;
  reference: string;
  expiresAt: string;
}

interface CreatedOrder {
  order: CheckoutOrder;
  payment: CheckoutPayment | null;
  instructions: CheckoutInstructions | null;
}

interface CompleteResponse extends Partial<CreatedOrder> {
  status?: 'order_created' | 'membership_required';
}

interface OrderDetailResponse {
  order: CheckoutOrder;
  payment: CheckoutPayment | null;
}

const EMPTY_CODE = () => Array<string>(AUTH_CODE_LENGTH).fill('');

const TOTAL_STEPS = 3;

function stepLabels(region: string | null): Array<{ label: string; detail: string }> {
  return [
    { label: 'Identifiant de jeu', detail: 'Vérifié auprès du fournisseur' },
    { label: 'E-mail', detail: 'Un code à six chiffres' },
    { label: 'Paiement', detail: `Orange Money${region ? ` · ${region}` : ''}` },
  ];
}

function remainingLabel(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function CheckoutFlow() {
  const params = useSearchParams();
  const packId = params.get('pack');
  const gameCode = params.get('game');

  const [stage, setStage] = useState<Stage>('loading');
  const [game, setGame] = useState<ApiGameDetail | null>(null);
  const [edition, setEdition] = useState<ApiEdition | null>(null);
  const [product, setProduct] = useState<ApiProduct | null>(null);

  const [playerId, setPlayerId] = useState('');
  const [verifiedName, setVerifiedName] = useState<string | null>(null);
  const [requirementValues, setRequirementValues] = useState<Record<string, string>>({});

  const [email, setEmail] = useState('');
  const [code, setCode] = useState<string[]>(EMPTY_CODE);
  const [resendRemaining, setResendRemaining] = useState(0);

  const [result, setResult] = useState<CreatedOrder | null>(null);
  const [orderStatus, setOrderStatus] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const keyRef = useRef<string | null>(null);
  const busyRef = useRef(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const requirementFields = useMemo<RequirementField[]>(() => product?.requirements ?? [], [product]);
  const visibleRequirements = useMemo(
    () => requirementFields.filter((field) => (field.selectOptions?.length ?? 0) !== 1),
    [requirementFields],
  );

  /* ── load the pack and its edition ─────────────────────────────── */
  useEffect(() => {
    let alive = true;
    if (!packId || !gameCode) {
      setStage('catalogue-error');
      setFormError('Ce lien de commande est incomplet. Revenez au jeu et choisissez un pack.');
      return;
    }
    void api<{ game: ApiGameDetail }>(`/v1/games/${encodeURIComponent(gameCode)}`).then((response) => {
      if (!alive) return;
      if (!response.ok) {
        setStage('catalogue-error');
        setFormError('Impossible de charger cette offre pour le moment. Revenez au jeu et réessayez.');
        return;
      }
      const detail = response.data.game;
      const foundEdition =
        detail.editions.find((item) => item.code === gameCode && item.products.some((item) => item.id === packId)) ??
        detail.editions.find((item) => item.products.some((item) => item.id === packId));
      const foundProduct = foundEdition?.products.find((item) => item.id === packId);
      if (!foundEdition || !foundProduct) {
        setStage('catalogue-error');
        setFormError('Cette offre n’est plus disponible. Revenez au jeu pour choisir un autre pack.');
        return;
      }
      if (!foundProduct.inStock) {
        setStage('catalogue-error');
        setFormError('Ce pack est indisponible pour le moment.');
        return;
      }
      const initial: Record<string, string> = {};
      for (const field of foundProduct.requirements ?? []) {
        if (field.selectOptions?.length === 1) initial[field.fieldName] = field.selectOptions[0]!;
      }
      setGame(detail);
      setEdition(foundEdition);
      setProduct(foundProduct);
      setRequirementValues(initial);
      setStage('details');
    });
    return () => {
      alive = false;
    };
  }, [packId, gameCode]);

  /* ── resend timer ──────────────────────────────────────────────── */
  useEffect(() => {
    if (resendRemaining <= 0) return;
    const timer = setTimeout(() => setResendRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendRemaining]);

  /* ── focus the first code box when the code step opens ─────────── */
  useEffect(() => {
    if (stage !== 'code') return;
    const frame = requestAnimationFrame(() => otpRefs.current[0]?.focus());
    return () => cancelAnimationFrame(frame);
  }, [stage]);

  /* ── countdown ─────────────────────────────────────────────────── */
  useEffect(() => {
    if (!result || stage === 'terminal') return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [result, stage]);

  /* ── poll the order every 5 s until a terminal state ──────────── */
  useEffect(() => {
    if (!result) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      const response = await api<OrderDetailResponse>(`/v1/orders/${encodeURIComponent(result.order.id)}`);
      if (cancelled) return;
      if (response.ok) {
        setOrderStatus(response.data.order.status);
        if (isTerminalOrderStatus(response.data.order.status)) {
          setStage('terminal');
          return;
        }
      }
      timer = setTimeout(() => void poll(), CHECKOUT_POLL_INTERVAL_MS);
    };
    timer = setTimeout(() => void poll(), CHECKOUT_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [result]);

  function clearFeedback() {
    if (formError) setFormError(null);
    if (notice) setNotice(null);
  }

  const idempotencyKey = useCallback((): string => {
    keyRef.current ??= crypto.randomUUID();
    return keyRef.current;
  }, []);

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${label} copiée.`);
      setFormError(null);
    } catch {
      setNotice(null);
      setFormError('Copie impossible. Sélectionnez le texte et copiez-le manuellement.');
    }
  }

  /* ── step 1: player ────────────────────────────────────────────── */
  async function handlePlayerSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!product || busyRef.current) return;
    const idError = playerIdError(playerId);
    if (idError) {
      setFormError(idError);
      return;
    }
    const requirementIssues = requirementIssuesFor(requirementFields, requirementValues);
    if (requirementIssues) {
      setFormError(requirementIssues);
      return;
    }

    busyRef.current = true;
    setBusy(true);
    setFormError(null);
    setNotice(null);
    const response = await api<{ player: { playerName: string } }>('/v1/player/verify', {
      method: 'POST',
      body: JSON.stringify({
        productId: product.id,
        playerId: normalizePlayerId(playerId),
        requirements: collectRequirements(requirementFields, requirementValues),
      }),
    });
    busyRef.current = false;
    setBusy(false);
    if (!response.ok) {
      setFormError(checkoutErrorMessage(response.error, 'player'));
      return;
    }
    setVerifiedName(response.data.player.playerName);
    setStage('email');
    requestAnimationFrame(() => emailRef.current?.focus());
  }

  /* ── step 2: email and code ────────────────────────────────────── */
  async function requestCode(mode: 'initial' | 'resend') {
    if (busyRef.current) return;
    const candidate = normalizeEmailInput(email);
    if (!isValidEmail(candidate)) {
      setFormError('Saisissez une adresse e-mail valide.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFormError(null);
    setNotice(null);
    const response = await api<{ status: string }>('/v1/checkout/start', {
      method: 'POST',
      body: JSON.stringify({ email: candidate }),
    });
    busyRef.current = false;
    setBusy(false);
    if (!response.ok) {
      setFormError(checkoutErrorMessage(response.error, 'request'));
      return;
    }
    setEmail(candidate);
    setResendRemaining(AUTH_RESEND_SECONDS);
    if (mode === 'initial') {
      setCode(EMPTY_CODE());
      setStage('code');
    } else {
      setNotice('Un nouveau code vient d’être envoyé.');
      requestAnimationFrame(() => otpRefs.current[0]?.focus());
    }
  }

  async function submitCode(fullCode: string) {
    if (!product || !edition || busyRef.current) return;
    if (!/^\d{6}$/.test(fullCode)) {
      setFormError('Saisissez les six chiffres du code.');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFormError(null);
    setNotice(null);
    setStage('creating');

    const key = idempotencyKey();
    const orderInput = {
      productId: product.id,
      playerId: normalizePlayerId(playerId),
      requirements: collectRequirements(requirementFields, requirementValues),
      gameId: edition.id,
      idempotencyKey: key,
    };
    const response = await api<CompleteResponse>('/v1/checkout/complete', {
      method: 'POST',
      body: JSON.stringify({ email, code: fullCode, ...orderInput }),
    });

    if (!response.ok) {
      busyRef.current = false;
      setBusy(false);
      setStage('code');
      setCode(EMPTY_CODE());
      setFormError(checkoutErrorMessage(response.error, 'verify'));
      requestAnimationFrame(() => otpRefs.current[0]?.focus());
      return;
    }

    if (response.data.status === 'membership_required') {
      // The account exists and the session is set; activate the free plan then order.
      const plan = await api<{ plan: { code: string } }>('/v1/me/membership/checkout', {
        method: 'POST',
        body: JSON.stringify({ planCode: 'FREE' }),
      });
      if (!plan.ok) {
        busyRef.current = false;
        setBusy(false);
        setStage('code');
        setFormError(checkoutErrorMessage(plan.error, 'order'));
        return;
      }
      // The free plan covers one game: bind it to the edition being bought.
      const selection = await api<{ gameIds: string[] }>('/v1/me/membership/selection', {
        method: 'PUT',
        body: JSON.stringify({ games: [edition.code] }),
      });
      if (!selection.ok) {
        busyRef.current = false;
        setBusy(false);
        setStage('code');
        setFormError(checkoutErrorMessage(selection.error, 'order'));
        return;
      }
      const order = await api<CreatedOrder>('/v1/orders', { method: 'POST', body: JSON.stringify(orderInput) });
      busyRef.current = false;
      setBusy(false);
      if (!order.ok) {
        setStage('code');
        setFormError(checkoutErrorMessage(order.error, 'order'));
        return;
      }
      startPayment(order.data);
      return;
    }

    busyRef.current = false;
    setBusy(false);
    if (!response.data.order) {
      setStage('code');
      setFormError('La commande n’a pas pu être créée. Réessayez.');
      return;
    }
    startPayment({ order: response.data.order, payment: response.data.payment ?? null, instructions: response.data.instructions ?? null });
  }

  function startPayment(created: CreatedOrder) {
    setResult(created);
    setOrderStatus(created.order.status);
    setStage('payment');
    setCode(EMPTY_CODE());
    setFormError(null);
  }

  function restart() {
    keyRef.current = null;
    setResult(null);
    setOrderStatus(null);
    setFormError(null);
    setNotice(null);
    setCode(EMPTY_CODE());
    setStage('details');
  }

  function handleCodeChange(index: number, raw: string) {
    const digits = digitsOnly(raw);
    const next = [...code];
    if (!digits) {
      next[index] = '';
      setCode(next);
      clearFeedback();
      return;
    }
    let cursor = index;
    for (const digit of digits) {
      if (cursor >= AUTH_CODE_LENGTH) break;
      next[cursor] = digit;
      cursor += 1;
    }
    setCode(next);
    clearFeedback();
    if (cursor < AUTH_CODE_LENGTH) otpRefs.current[cursor]?.focus();
    const joined = next.join('');
    if (joined.length === AUTH_CODE_LENGTH) void submitCode(joined);
  }

  function handleCodeKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !code[index] && index > 0) {
      event.preventDefault();
      const next = [...code];
      next[index - 1] = '';
      setCode(next);
      otpRefs.current[index - 1]?.focus();
    }
  }

  function handlePaste(event: React.ClipboardEvent<HTMLDivElement>) {
    const digits = digitsOnly(event.clipboardData.getData('text'));
    if (!digits) return;
    event.preventDefault();
    const next = EMPTY_CODE();
    for (let index = 0; index < digits.length; index += 1) next[index] = digits[index]!;
    setCode(next);
    clearFeedback();
    if (digits.length === AUTH_CODE_LENGTH) void submitCode(digits);
  }

  /* ── render ────────────────────────────────────────────────────── */
  const gameName = game?.canonical?.name ?? game?.name ?? '';
  const stepIndex = stepIndexFor(stage);
  const steps = stepLabels(edition?.regionLabel ?? null);
  const amountMga = result ? (result.payment?.amountMga ?? result.order.totalMga) : null;
  const expiresAt = result ? (result.payment?.expiresAt ?? result.order.expiresAt) : null;
  const remainingMs = expiresAt ? Math.max(0, new Date(expiresAt).getTime() - now) : null;
  const status = orderStatus ? orderStatusCopy(orderStatus) : null;

  if (stage === 'loading') {
    return (
      <section className="mcp-section">
        <p className="game-card-meta" role="status" aria-live="polite">
          Chargement du paiement…
        </p>
      </section>
    );
  }

  if (stage === 'catalogue-error') {
    return (
      <>
        <section className="page-head">
          <h1>Commander</h1>
          <p>Choisissez un pack, vérifiez votre identifiant, payez par mobile money.</p>
        </section>
        <section className="mcp-section">
          <p className="auth-alert" role="alert">
            {formError}
          </p>
          <p>
            <Link className="primary-pill collection-mcp-guide" href="/games">
              <span>Retour aux jeux</span>
            </Link>
          </p>
        </section>
      </>
    );
  }

  return (
    <>
      <section className="page-head">
        <Link className="game-breadcrumb" href={edition ? `/games/${encodeURIComponent(edition.code)}` : '/games'}>
          ← {gameName || 'Retour au jeu'}
        </Link>
        <h1>Commander</h1>
        <p>
          {product?.name}
          {edition ? ` · ${edition.regionLabel}` : ''} — paiement Orange Money, livraison automatique.
        </p>
      </section>

      <section className="mcp-section">
        <div className="order-detail">
          <div className="order-timeline">
            <ol aria-label="Étapes de la commande">
              {steps.map((step, index) => {
                const state = stepStateFor(index, stepIndex);
                return (
                  <li key={step.label} data-state={state}>
                    <span className="order-step-mark">
                      {state === 'done' ? <Check size={12} /> : `0${index + 1}`}
                    </span>
                    <span className="order-step-copy">
                      <strong>{step.label}</strong>
                      <small>{step.detail}</small>
                    </span>
                    <span className="order-step-state">{stepStateLabel(state)}</span>
                  </li>
                );
              })}
            </ol>

            <div className="checkout-form-shell">
              {formError ? (
                <p className="auth-alert" role="alert">
                  {formError}
                </p>
              ) : null}
              {notice ? (
                <p className="auth-notice" role="status" aria-live="polite">
                  {notice}
                </p>
              ) : null}
              {stage === 'details' ? (
                <form className="auth-form" onSubmit={handlePlayerSubmit} noValidate>
                  <div className="field auth-field">
                    <label htmlFor="checkout-player">Identifiant de jeu</label>
                    <input
                      id="checkout-player"
                      name="playerId"
                      type="text"
                      inputMode="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Ex. 884221007"
                      value={playerId}
                      disabled={busy}
                      aria-invalid={formError ? true : undefined}
                      onChange={(event) => {
                        setPlayerId(event.target.value);
                        setVerifiedName(null);
                        clearFeedback();
                      }}
                    />
                    <small>Recopiez-le depuis le profil du jeu : un caractère de trop fait échouer la recharge.</small>
                  </div>

                  {visibleRequirements.map((field) => (
                    <div className="field" key={field.fieldName}>
                      <label htmlFor={`checkout-req-${field.fieldName}`}>{field.fieldName}</label>
                      {field.selectOptions && field.selectOptions.length > 1 ? (
                        <select
                          id={`checkout-req-${field.fieldName}`}
                          name={field.fieldName}
                          value={requirementValues[field.fieldName] ?? ''}
                          disabled={busy}
                          onChange={(event) => {
                            setRequirementValues((values) => ({ ...values, [field.fieldName]: event.target.value }));
                            clearFeedback();
                          }}
                        >
                          <option value="" disabled>
                            Choisir…
                          </option>
                          {field.selectOptions.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id={`checkout-req-${field.fieldName}`}
                          name={field.fieldName}
                          type="text"
                          inputMode={field.dataType === 'number' ? 'numeric' : 'text'}
                          placeholder={field.placeholder ?? ''}
                          minLength={field.minLength}
                          maxLength={field.maxLength}
                          value={requirementValues[field.fieldName] ?? ''}
                          disabled={busy}
                          onChange={(event) => {
                            setRequirementValues((values) => ({ ...values, [field.fieldName]: event.target.value }));
                            clearFeedback();
                          }}
                        />
                      )}
                    </div>
                  ))}

                  <button className="primary-pill auth-submit" type="submit" disabled={busy} aria-busy={busy}>
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>{busy ? 'Vérification…' : 'Vérifier l’identifiant'}</span>
                  </button>
                </form>
              ) : null}

              {stage === 'email' ? (
                <form
                  className="auth-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void requestCode('initial');
                  }}
                  noValidate
                >
                  <p className="game-card-meta">
                    Identifiant vérifié : <strong>{verifiedName}</strong>. Nous vous envoyons un code pour créer
                    la commande et sécuriser le suivi.
                  </p>
                  <div className="field auth-field">
                    <label htmlFor="checkout-email">Adresse e-mail</label>
                    <input
                      ref={emailRef}
                      id="checkout-email"
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="vous@exemple.mg"
                      value={email}
                      disabled={busy}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        clearFeedback();
                      }}
                    />
                  </div>
                  <button className="primary-pill auth-submit" type="submit" disabled={busy} aria-busy={busy}>
                    {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                    <span>{busy ? 'Envoi du code…' : 'Recevoir le code'}</span>
                  </button>
                  <button
                    className="form-back"
                    type="button"
                    onClick={() => {
                      setVerifiedName(null);
                      setStage('details');
                    }}
                    disabled={busy}
                  >
                    Modifier l’identifiant
                  </button>
                </form>
              ) : null}

              {stage === 'code' ? (
                <>
                  <form
                    className="auth-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submitCode(code.join(''));
                    }}
                    noValidate
                  >
                    <p className="game-card-meta">
                      Code envoyé à <strong>{email}</strong>. Il est valable 10 minutes et ne sert qu’une fois.
                    </p>
                    <fieldset className="auth-otp-fieldset">
                      <legend className="sr-only">Code de commande à six chiffres</legend>
                      <div className="auth-otp" onPaste={handlePaste}>
                        {code.map((digit, index) => (
                          <input
                            key={index}
                            ref={(node) => {
                              otpRefs.current[index] = node;
                            }}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            autoComplete={index === 0 ? 'one-time-code' : 'off'}
                            maxLength={1}
                            value={digit}
                            disabled={busy}
                            aria-label={`Chiffre ${index + 1} sur ${AUTH_CODE_LENGTH}`}
                            onChange={(event) => handleCodeChange(index, event.target.value)}
                            onKeyDown={(event) => handleCodeKeyDown(index, event)}
                            onFocus={(event) => event.currentTarget.select()}
                          />
                        ))}
                      </div>
                    </fieldset>
                    <button
                      className="primary-pill auth-submit"
                      type="submit"
                      disabled={busy || code.join('').length !== AUTH_CODE_LENGTH}
                      aria-busy={busy}
                    >
                      {busy ? <span className="auth-spinner" aria-hidden="true" /> : null}
                      <span>{busy ? 'Création…' : 'Créer la commande'}</span>
                    </button>
                  </form>
                  <div className="auth-resend-row">
                    <span>Vous n’avez rien reçu ?</span>
                    <button
                      className="auth-link"
                      type="button"
                      onClick={() => void requestCode('resend')}
                      disabled={busy || resendRemaining > 0}
                    >
                      {resendLabel(resendRemaining, busy)}
                    </button>
                  </div>
                  <div className="auth-change-row">
                    <span>Ce n’est pas votre adresse ?</span>
                    <button
                      className="auth-link"
                      type="button"
                      onClick={() => {
                        setStage('email');
                        setCode(EMPTY_CODE());
                        setResendRemaining(0);
                      }}
                      disabled={busy}
                    >
                      Changer d’adresse e-mail
                    </button>
                  </div>
                </>
              ) : null}

              {stage === 'creating' ? (
                <p className="game-card-meta" role="status" aria-live="polite">
                  <span className="auth-spinner" aria-hidden="true" /> Création de la commande…
                </p>
              ) : null}

              {stage === 'payment' && result ? (
                <div aria-live="polite">
                  <h2>{status?.title ?? 'En attente du paiement'}</h2>
                  <p className="game-card-meta">{status?.detail}</p>
                  <p className="game-card-meta">
                    Commande <strong>{result.order.orderNumber}</strong>
                    {remainingMs !== null && remainingMs > 0 && !status?.done ? (
                      <> · paiement à effectuer sous {remainingLabel(remainingMs)}</>
                    ) : null}
                  </p>
                  <ol className="checkout-steps">
                    <li>Ouvrez Orange Money et choisissez « Transfert d’argent ».</li>
                    <li>
                      Envoyez <strong>{ariary(amountMga ?? 0)}</strong>
                      {result.instructions?.number ? (
                        <>
                          {' '}au numéro suivant :
                          <strong className="checkout-value">
                            {result.instructions.number}
                            {result.instructions.accountName ? ` (${result.instructions.accountName})` : ''}
                          </strong>
                        </>
                      ) : (
                        '.'
                      )}
                    </li>
                    <li>
                      Indiquez la référence <strong>{result.payment?.reference ?? '—'}</strong> dans le motif du
                      transfert.
                    </li>
                    <li>Le pack est livré automatiquement après réception du SMS de confirmation.</li>
                  </ol>
                  <p className="order-receipt-note">
                    Le montant à payer est celui affiché à droite, confirmé par le serveur. Ne modifiez pas la
                    référence.
                  </p>
                </div>
              ) : null}

              {stage === 'terminal' && result ? (
                <div aria-live="polite">
                  <h2>{status?.title ?? 'Commande terminée'}</h2>
                  <p className="game-card-meta">{status?.detail}</p>
                  <p className="game-card-meta">
                    Commande <strong>{result.order.orderNumber}</strong>
                  </p>
                  {orderStatus === 'EXPIRED' || orderStatus === 'CANCELED' ? (
                    <button className="primary-pill auth-submit" type="button" onClick={restart}>
                      <span>Recommander</span>
                    </button>
                  ) : (
                    <Link className="primary-pill collection-mcp-guide" href="/games">
                      <span>Recharger un autre jeu</span>
                    </Link>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          <aside className="order-receipt" aria-label="Récapitulatif de la commande">
            <h2>Votre commande</h2>
            <dl>
              <div>
                <dt>Jeu</dt>
                <dd>{gameName || '—'}</dd>
              </div>
              {edition ? (
                <div>
                  <dt>Édition</dt>
                  <dd>{edition.regionLabel}</dd>
                </div>
              ) : null}
              <div>
                <dt>Pack</dt>
                <dd>{product?.name ?? '—'}</dd>
              </div>
              <div>
                <dt>Identifiant</dt>
                <dd className="mono">{normalizePlayerId(playerId) || '—'}</dd>
              </div>
              {verifiedName ? (
                <div>
                  <dt>Joueur</dt>
                  <dd>{verifiedName}</dd>
                </div>
              ) : null}
              <div>
                <dt>{result ? 'À payer' : 'Prix'}</dt>
                <dd>{result ? ariary(amountMga ?? 0) : product ? `${ariary(product.priceMga)}*` : '—'}</dd>
              </div>
              {result?.payment ? (
                <div>
                  <dt>Référence</dt>
                  <dd className="mono">{result.payment.reference}</dd>
                </div>
              ) : null}
              {result?.instructions?.number ? (
                <div>
                  <dt>Numéro</dt>
                  <dd className="mono">{result.instructions.number}</dd>
                </div>
              ) : null}
            </dl>

            {!result ? (
              <p className="order-receipt-note">* Montant confirmé par le serveur à la création de la commande.</p>
            ) : null}

            {result?.payment?.reference ? (
              <button
                className="order-receipt-download"
                type="button"
                onClick={() => void copy(result.payment!.reference, 'Référence')}
              >
                Copier la référence
              </button>
            ) : null}
            {result?.instructions?.number ? (
              <button
                className="order-receipt-download"
                type="button"
                onClick={() => void copy(result.instructions!.number!, 'Numéro')}
              >
                Copier le numéro
              </button>
            ) : null}
          </aside>
        </div>
      </section>
    </>
  );
}

function stepIndexFor(stage: Stage): number {
  if (stage === 'details') return 0;
  if (stage === 'email' || stage === 'code') return 1;
  if (stage === 'terminal') return TOTAL_STEPS;
  return 2;
}

function stepStateFor(index: number, activeIndex: number): 'done' | 'active' | 'todo' {
  if (index < activeIndex) return 'done';
  if (index === activeIndex) return 'active';
  return 'todo';
}

function stepStateLabel(state: 'done' | 'active' | 'todo'): string {
  if (state === 'done') return 'terminé';
  if (state === 'active') return 'en cours';
  return 'à venir';
}

/** First requirement error in display order, or null. */
function requirementIssuesFor(fields: readonly RequirementField[], values: Record<string, string>): string | null {
  for (const field of fields) {
    const message = requirementError(field, values[field.fieldName] ?? '');
    if (message) return `${field.fieldName} : ${message}`;
  }
  return null;
}