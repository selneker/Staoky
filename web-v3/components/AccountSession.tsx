'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface SessionResponse {
  authenticated: boolean;
  subjectType?: 'CUSTOMER' | 'ADMIN';
  customer?: { email: string; fullName: string | null };
  admin?: { email: string };
}

type SessionState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'error' }
  | { status: 'authenticated'; email: string; name: string | null; subjectType: 'CUSTOMER' | 'ADMIN' };

/** Minimal session panel: proves the cookie survived reloads and offers sign-out. */
export function AccountSession() {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<SessionResponse>('/v1/auth/session').then((result) => {
      if (!alive) return;
      if (!result.ok) {
        setState({ status: 'error' });
        return;
      }
      if (!result.data.authenticated) {
        setState({ status: 'anonymous' });
        return;
      }
      const subjectType = result.data.subjectType === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
      const email = result.data.customer?.email ?? result.data.admin?.email ?? '';
      setState({
        status: 'authenticated',
        email,
        name: result.data.customer?.fullName ?? null,
        subjectType,
      });
    });
    return () => {
      alive = false;
    };
  }, []);

  async function logout() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await api<{ status: string }>('/v1/auth/logout', { method: 'POST' });
    if (!result.ok) {
      setBusy(false);
      setError('Impossible de vous déconnecter pour le moment. Réessayez.');
      return;
    }
    window.location.assign('/sign-in');
  }

  if (state.status === 'loading') {
    return (
      <section className="account-session" aria-busy="true" aria-live="polite">
        <div className="account-session-info">
          <span>Vérification de votre session…</span>
        </div>
      </section>
    );
  }

  if (state.status === 'error') {
    return (
      <section className="account-session">
        <div className="account-session-info">
          <strong>Session indisponible</strong>
          <span>Impossible de vérifier votre connexion pour le moment.</span>
        </div>
      </section>
    );
  }

  if (state.status === 'anonymous') {
    return (
      <section className="account-session">
        <div className="account-session-info">
          <strong>Vous n’êtes pas connecté.</strong>
          <span>Connectez-vous pour retrouver vos commandes et votre abonnement.</span>
        </div>
        <div className="account-session-actions">
          <Link className="primary-pill" href="/sign-in">
            <span>Se connecter</span>
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="account-session">
      <div className="account-session-info">
        <strong>
          {state.name ? `${state.name} · ` : ''}
          {state.email}
        </strong>
        <span>
          {state.subjectType === 'ADMIN' ? 'Administrateur connecté' : 'Client connecté'} — session active.
        </span>
      </div>
      <div className="account-session-actions">
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="form-back" type="button" onClick={() => void logout()} disabled={busy}>
          {busy ? 'Déconnexion…' : 'Se déconnecter'}
        </button>
      </div>
    </section>
  );
}
