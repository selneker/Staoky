'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE, api } from '@/lib/api';
import {
  AUTH_CODE_LENGTH,
  AUTH_RESEND_SECONDS,
  digitsOnly,
  emailAuthErrorMessage,
  isValidEmail,
  normalizeEmailInput,
  resendLabel,
} from '@/lib/auth';
import { Mark } from './Mark';
import { Moon, Sun } from './icons';

type Step = 'email' | 'code';

const EMPTY_CODE = () => Array<string>(AUTH_CODE_LENGTH).fill('');
const REDIRECT_DELAY_MS = 350;

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.08-1.92 3.27-4.74 3.27-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.18a11 11 0 0 0 0 9.9l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.05l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38Z"
      />
    </svg>
  );
}

export function SignInForm({ initialError = null }: { initialError?: string | null }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState<string[]>(EMPTY_CODE);
  const [requesting, setRequesting] = useState(false);
  const [resending, setResending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendRemaining, setResendRemaining] = useState(0);

  const emailRef = useRef<HTMLInputElement>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const busyRef = useRef(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (resendRemaining <= 0) return;
    const timer = setTimeout(() => setResendRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendRemaining]);

  useEffect(() => {
    if (step !== 'code') return;
    const frame = requestAnimationFrame(() => {
      const firstEmpty = code.findIndex((digit) => digit === '');
      otpRefs.current[firstEmpty === -1 ? 0 : firstEmpty]?.focus();
    });
    return () => cancelAnimationFrame(frame);
    // Only when entering the code step; typing drives focus itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  useEffect(
    () => () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    },
    [],
  );

  function toggleTheme() {
    const root = document.documentElement;
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try {
      window.localStorage.setItem('staoky-theme', next);
    } catch {
      /* storage can be blocked; the toggle still works for this page */
    }
  }

  function clearFeedback() {
    if (error) setError(null);
    if (notice) setNotice(null);
  }

  function finishSignIn() {
    setSuccess(true);
    redirectTimerRef.current = setTimeout(() => router.replace('/account'), REDIRECT_DELAY_MS);
  }

  const verifyCode = useCallback(
    async (candidateEmail: string, fullCode: string) => {
      if (busyRef.current) return;
      if (!/^\d{6}$/.test(fullCode)) {
        setError('Saisissez les six chiffres du code.');
        return;
      }
      busyRef.current = true;
      setVerifying(true);
      setError(null);
      setNotice(null);
      const result = await api<{ customer: { email: string }; session: { expiresAt: string } }>(
        '/v1/auth/verify',
        {
          method: 'POST',
          body: JSON.stringify({ email: candidateEmail, code: fullCode }),
        },
      );
      if (result.ok) {
        setVerifying(false);
        finishSignIn();
        return;
      }
      busyRef.current = false;
      setVerifying(false);
      setCode(EMPTY_CODE());
      setError(emailAuthErrorMessage(result.error, 'verify'));
      requestAnimationFrame(() => otpRefs.current[0]?.focus());
    },
    // finishSignIn only touches state setters, refs and router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [router],
  );

  async function requestCode(mode: 'initial' | 'resend') {
    if (busyRef.current) return;
    const candidate = normalizeEmailInput(email);
    if (!isValidEmail(candidate)) {
      setError('Saisissez une adresse e-mail valide.');
      emailRef.current?.focus();
      return;
    }
    busyRef.current = true;
    if (mode === 'initial') setRequesting(true);
    else setResending(true);
    setError(null);
    setNotice(null);

    const result = await api<{ status: string; method: string; expiresAt: string }>('/v1/auth/request', {
      method: 'POST',
      body: JSON.stringify({ email: candidate, method: 'OTP' }),
    });
    busyRef.current = false;
    if (mode === 'initial') setRequesting(false);
    else setResending(false);

    if (!result.ok) {
      setError(emailAuthErrorMessage(result.error, 'request'));
      return;
    }

    setEmail(candidate);
    setCode(EMPTY_CODE());
    setResendRemaining(AUTH_RESEND_SECONDS);
    if (mode === 'initial') {
      setStep('code');
    } else {
      setNotice('Un nouveau code vient d’être envoyé.');
      requestAnimationFrame(() => otpRefs.current[0]?.focus());
    }
  }

  function handleEmailSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void requestCode('initial');
  }

  function handleVerifySubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void verifyCode(email, code.join(''));
  }

  function handleOtpChange(index: number, raw: string) {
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
    if (joined.length === AUTH_CODE_LENGTH && /^\d{6}$/.test(joined)) {
      void verifyCode(email, joined);
    }
  }

  function handleOtpKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !code[index] && index > 0) {
      event.preventDefault();
      const next = [...code];
      next[index - 1] = '';
      setCode(next);
      otpRefs.current[index - 1]?.focus();
      return;
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      otpRefs.current[index - 1]?.focus();
      return;
    }
    if (event.key === 'ArrowRight' && index < AUTH_CODE_LENGTH - 1) {
      event.preventDefault();
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpPaste(event: React.ClipboardEvent<HTMLDivElement>) {
    const digits = digitsOnly(event.clipboardData.getData('text'));
    if (!digits) return;
    event.preventDefault();
    const next = EMPTY_CODE();
    for (let index = 0; index < digits.length; index += 1) next[index] = digits[index]!;
    setCode(next);
    clearFeedback();
    if (digits.length === AUTH_CODE_LENGTH) {
      void verifyCode(email, digits);
    } else {
      otpRefs.current[Math.min(digits.length, AUTH_CODE_LENGTH - 1)]?.focus();
    }
  }

  function changeEmail() {
    if (verifying || success) return;
    setStep('email');
    setCode(EMPTY_CODE());
    setError(null);
    setNotice(null);
    setResendRemaining(0);
    requestAnimationFrame(() => {
      emailRef.current?.focus();
      emailRef.current?.select();
    });
  }

  function continueWithGoogle() {
    if (googleLoading || requesting || resending || verifying || success) return;
    setError(null);
    setGoogleLoading(true);
    window.location.assign(`${API_BASE}/v1/auth/google/start?returnTo=${encodeURIComponent('/account')}`);
  }

  const locked = requesting || resending || verifying || googleLoading || success;

  return (
    <div className="auth-panel-inner">
      <div className="auth-brand-row">
        <Link className="auth-brand" href="/" aria-label="Staoky, accueil">
          <Mark size={32} />
          <span>Staoky</span>
        </Link>
        <button className="auth-theme" type="button" onClick={toggleTheme} aria-label="Changer de thème">
          <Moon size={15} className="auth-theme-moon" />
          <Sun size={15} className="auth-theme-sun" />
        </button>
      </div>

      <div className="auth-content">
        <div className="auth-heading">
          <h1>Bon retour.</h1>
          {step === 'email' ? (
            <p>Connectez-vous ou créez votre compte en quelques secondes, sans mot de passe.</p>
          ) : (
            <p>
              Nous avons envoyé un code de connexion à six chiffres à <strong>{email}</strong>.
              Saisissez-le ci-dessous pour continuer.
            </p>
          )}
        </div>

        {error ? (
          <p className="auth-alert" id="auth-error" role="alert">
            {error}
          </p>
        ) : null}

        {step === 'email' ? (
          <>
            <button
              className="auth-google"
              type="button"
              onClick={continueWithGoogle}
              disabled={googleLoading || requesting || success}
              aria-busy={googleLoading}
            >
              {googleLoading ? <span className="auth-spinner" aria-hidden="true" /> : <GoogleGlyph />}
              <span>{googleLoading ? 'Redirection vers Google…' : 'Continuer avec Google'}</span>
            </button>

            <div className="auth-divider" role="separator" aria-label="ou">
              <span>ou</span>
            </div>

            <form className="auth-form" onSubmit={handleEmailSubmit} noValidate>
              <div className="field auth-field">
                <label htmlFor="auth-email">Adresse e-mail</label>
                <input
                  ref={emailRef}
                  id="auth-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="vous@exemple.mg"
                  value={email}
                  disabled={requesting || googleLoading || success}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'auth-error' : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearFeedback();
                  }}
                  autoFocus
                />
              </div>
              <button
                className="primary-pill auth-submit"
                type="submit"
                disabled={requesting || googleLoading || success}
                aria-busy={requesting}
              >
                {requesting ? <span className="auth-spinner" aria-hidden="true" /> : null}
                <span>{requesting ? 'Envoi du code…' : 'Continuer'}</span>
              </button>
            </form>

            <p className="auth-legal">
              En continuant, vous acceptez les <Link href="/legal">conditions de vente</Link> et la{' '}
              <Link href="/legal#donnees">politique de confidentialité</Link>.
            </p>
          </>
        ) : (
          <>
            {notice ? (
              <p className="auth-notice" role="status" aria-live="polite">
                {notice}
              </p>
            ) : null}

            <form className="auth-form" onSubmit={handleVerifySubmit} noValidate>
              <fieldset className="auth-otp-fieldset">
                <legend className="sr-only">Code de connexion à six chiffres</legend>
                <p className="sr-only" id="otp-hint">
                  Saisissez les six chiffres du code reçu par e-mail. Le code est valable dix minutes.
                </p>
                <div className="auth-otp" onPaste={handleOtpPaste}>
                  {code.map((digit, index) => (
                    <input
                      key={index}
                      ref={(node) => {
                        otpRefs.current[index] = node;
                      }}
                      id={`auth-code-${index + 1}`}
                      name={`code-${index + 1}`}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      maxLength={1}
                      value={digit}
                      disabled={verifying || success}
                      aria-label={`Chiffre ${index + 1} sur ${AUTH_CODE_LENGTH}`}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={error ? 'otp-hint auth-error' : 'otp-hint'}
                      onChange={(event) => handleOtpChange(index, event.target.value)}
                      onKeyDown={(event) => handleOtpKeyDown(index, event)}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  ))}
                </div>
              </fieldset>

              <button
                className="primary-pill auth-submit"
                type="submit"
                disabled={verifying || success || code.join('').length !== AUTH_CODE_LENGTH}
                aria-busy={verifying}
              >
                {verifying ? <span className="auth-spinner" aria-hidden="true" /> : null}
                <span>
                  {success ? 'Connexion réussie…' : verifying ? 'Vérification…' : 'Se connecter'}
                </span>
              </button>
            </form>

            <div className="auth-resend-row">
              <span>Vous n’avez rien reçu ?</span>
              <button
                className="auth-link"
                type="button"
                onClick={() => void requestCode('resend')}
                disabled={resending || resendRemaining > 0 || verifying || success}
              >
                {resendLabel(resendRemaining, resending)}
              </button>
            </div>

            <div className="auth-change-row">
              <span>Ce n’est pas votre adresse ?</span>
              <button className="auth-link" type="button" onClick={changeEmail} disabled={verifying || success}>
                Changer d’adresse e-mail
              </button>
            </div>

            <p className="auth-legal">
              Le code est valable 10 minutes et ne peut servir qu’une fois.
            </p>
          </>
        )}

        {success ? (
          <p className="auth-success" role="status" aria-live="polite">
            Connexion réussie. Ouverture de votre compte…
          </p>
        ) : null}
      </div>
    </div>
  );
}
