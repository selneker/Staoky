'use client';

import { useCallback, useEffect, useState } from 'react';
import { StarRating } from '@/components/StarRating';
import { api } from '@/lib/api';

interface Invite {
  eligible: boolean;
  deliveredOrders: number;
  minOrders: number;
  dismissedAt: string | null;
  games: Array<{ id: string; code: string; name: string }>;
}

/**
 * The invitation only appears when the API says it is due: a signed-in customer,
 * enough delivered orders, and at least one game left to review. Nothing is faked
 * locally — an anonymous visitor or a customer below the threshold sees nothing.
 */
type Status = 'idle' | 'ready' | 'submitting' | 'thanks' | 'error';

export function ReviewPrompt() {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [gameId, setGameId] = useState('');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<Invite>('/v1/me/review-invite').then((result) => {
      if (!alive || !result.ok || !result.data.eligible) return;
      setInvite(result.data);
      setGameId(result.data.games[0]?.id ?? '');
      setStatus('ready');
    });
    return () => {
      alive = false;
    };
  }, []);

  // Escape means « plus tard »: the invitation comes back on the next visit.
  useEffect(() => {
    if (status !== 'ready') return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setStatus('idle');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status]);

  const submit = useCallback(async () => {
    if (rating === 0) {
      setError('Choisis une note entre 1 et 5 étoiles.');
      return;
    }
    setStatus('submitting');
    setError(null);
    const result = await api<{ review: { id: string } }>('/v1/me/reviews', {
      method: 'POST',
      body: JSON.stringify({ gameId, rating, comment: comment.trim() === '' ? undefined : comment.trim() }),
    });
    if (result.ok) {
      setStatus('thanks');
      return;
    }
    setStatus('error');
    setError(
      result.error.code === 'CONFLICT'
        ? 'Tu as déjà donné ton avis sur ce jeu.'
        : result.error.code === 'NETWORK'
          ? 'Pas de réseau, réessaie dans un instant.'
          : 'Ton avis n’a pas pu être enregistré, réessaie.',
    );
  }, [comment, gameId, rating]);

  const dismiss = useCallback(async () => {
    setStatus('idle');
    await api('/v1/me/review-invite/dismiss', { method: 'POST' });
  }, []);

  if (status === 'idle' || invite === null) return null;
  const game = invite.games.find((entry) => entry.id === gameId);

  return (
    <div
      className="review-scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget && status !== 'thanks') setStatus('idle');
      }}
    >
      <div className="review-card" role="dialog" aria-modal="true" aria-labelledby="review-title">
        {status === 'thanks' ? (
          <>
            <h2 className="review-title" id="review-title">
              Merci&nbsp;!
            </h2>
            <p className="review-text">
              Ton avis sur {game?.name ?? 'ce jeu'} est enregistré et publié. Il aide les autres joueurs à choisir.
            </p>
            <div className="review-actions">
              <button type="button" className="primary-pill" onClick={() => setStatus('idle')}>
                <span>Fermer</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 className="review-title" id="review-title">
              Comment s’est passée ta recharge&nbsp;?
            </h2>
            <p className="review-text">
              {invite.games.length > 1
                ? 'Choisis le jeu, puis donne-lui une note. Un avis par jeu, et il n’est pas modifiable.'
                : 'Une note suffit, un mot de plus aide encore. Un seul avis par jeu, et il n’est pas modifiable.'}
            </p>

            {invite.games.length > 1 ? (
              <label className="review-field">
                <span>Jeu</span>
                <select value={gameId} onChange={(event) => setGameId(event.target.value)}>
                  {invite.games.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <StarRating value={rating} onChange={setRating} label={`Votre note pour ${game?.name ?? 'ce jeu'}`} />

            <label className="review-field">
              <span>Un mot en plus (facultatif)</span>
              <textarea
                rows={3}
                maxLength={1000}
                value={comment}
                placeholder="Livraison en quelques secondes, identifiant reconnu du premier coup…"
                onChange={(event) => setComment(event.target.value)}
              />
            </label>

            {error !== null ? (
              <p className="review-error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="review-actions">
              <button type="button" className="primary-pill" onClick={submit} disabled={status === 'submitting'}>
                <span>{status === 'submitting' ? 'Envoi…' : 'Envoyer mon avis'}</span>
              </button>
              <button type="button" className="review-later" onClick={() => setStatus('idle')}>
                Plus tard
              </button>
              <button type="button" className="review-later" onClick={dismiss}>
                Ne plus me demander
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
