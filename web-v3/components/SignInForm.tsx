'use client';

import Link from 'next/link';

import { useState } from 'react';
import { Check } from './icons';

export function SignInForm() {
  const [step, setStep] = useState<'phone' | 'code' | 'done'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const digits = phone.replace(/\D/g, '');

  function requestCode(event: React.FormEvent) {
    event.preventDefault();
    if (digits.length < 9) {
      setError('Indiquez un numéro malgache à 10 chiffres, par exemple 034 12 345 67.');
      return;
    }
    setError(null);
    setStep('code');
  }

  function confirmCode(event: React.FormEvent) {
    event.preventDefault();
    if (code.replace(/\D/g, '').length !== 6) {
      setError('Le code comporte six chiffres.');
      return;
    }
    setError(null);
    setStep('done');
  }

  if (step === 'done') {
    return (
      <div className="form-done" role="status">
        <span className="form-done-mark">
          <Check size={20} />
        </span>
        <h2>Numéro vérifié.</h2>
        <p>
          Dans cette démonstration, la connexion s’arrête ici : aucun SMS n’est envoyé et le numéro
          n’est pas conservé.
        </p>
        <Link className="primary-pill form-done-link" href="/account">
          <span>Ouvrir mon compte</span>
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={step === 'phone' ? requestCode : confirmCode} noValidate>
      {step === 'phone' ? (
        <div className="field">
          <label htmlFor="phone">Numéro de téléphone</label>
          <input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="034 12 345 67"
            value={phone}
            aria-describedby={error ? 'phone-error' : 'phone-help'}
            onChange={(event) => setPhone(event.target.value)}
          />
          <small id="phone-help">Orange, Telma ou Airtel — le code arrive par SMS.</small>
        </div>
      ) : (
        <div className="field">
          <label htmlFor="code">Code reçu par SMS</label>
          <input
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            value={code}
            aria-describedby={error ? 'code-error' : 'code-help'}
            onChange={(event) => setCode(event.target.value)}
          />
          <small id="code-help">Simulation : n’importe quels six chiffres fonctionnent.</small>
        </div>
      )}

      {error ? (
        <p className="field-error" id={step === 'phone' ? 'phone-error' : 'code-error'} role="alert">
          {error}
        </p>
      ) : null}

      <button className="primary-pill" type="submit">
        <span>{step === 'phone' ? 'Recevoir le code' : 'Vérifier le code'}</span>
      </button>

      {step === 'code' ? (
        <button className="form-back" type="button" onClick={() => setStep('phone')}>
          Changer de numéro
        </button>
      ) : null}
    </form>
  );
}
