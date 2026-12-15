'use client';

import Link from 'next/link';
import { useState } from 'react';
import { games } from '@/data/catalog';

const totalPacks = games.reduce((sum, game) => sum + Number.parseInt(game.players, 10), 0);

const reviewers = [
  { src: '/avatars/rechargeur-1.webp' },
  { src: '/avatars/rechargeur-2.webp' },
  { src: '/avatars/rechargeur-3.webp' },
  { src: '/avatars/rechargeur-4.webp' },
];

function Star() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z" />
    </svg>
  );
}

function ToggleIcon({ paused }: { paused: boolean }) {
  if (paused) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
        <path d="M9 6.2l9.2 5.8-9.2 5.8z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <path d="M9.5 6.5v11M14.5 6.5v11" />
    </svg>
  );
}

function LogoGroup({ hidden }: { hidden?: boolean }) {
  return (
    <ul className="hero-marquee-group" aria-hidden={hidden || undefined}>
      {games.map((game) => (
        <li key={`${game.code}-${hidden ? 'b' : 'a'}`}>
          <Link href={`/games/${game.code}`} tabIndex={hidden ? -1 : undefined}>
            <img src={game.icon} alt="" width={26} height={26} loading="lazy" decoding="async" />
            <span>{game.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Hero() {
  const [paused, setPaused] = useState(false);

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-glow" aria-hidden="true" />

      <div className="hero-body">
        <h1 className="hero-title" id="hero-title">
          Rechargez vos jeux
          <br />
          en <em>quelques secondes</em>
        </h1>

        <p className="hero-lead">
          Diamants, UC, CP et gemmes livrés sur votre identifiant. Prix en ariary, paiement
          Orange Money ou MVola, sans carte bancaire.
        </p>

        <div className="hero-actions">
          <Link className="primary-pill hero-cta" href="/games">
            <span>Voir les jeux</span>
          </Link>

          <div className="hero-proof">
            <ul className="hero-avatars" aria-hidden="true">
              {reviewers.map((person) => (
                <li key={person.src}>
                  <img src={person.src} alt="" width={40} height={40} decoding="async" />
                </li>
              ))}
            </ul>
            <div className="hero-rating">
              <span className="hero-stars" aria-hidden="true">
                <Star />
                <Star />
                <Star />
                <Star />
                <Star />
              </span>
              <p>4,9/5 · 1 200 recharges livrées</p>
            </div>
          </div>
        </div>
      </div>

      <div className="hero-strip">
        <p className="hero-strip-label">
          <span className="hero-rule" aria-hidden="true" />
          {games.length} jeux · {totalPacks} packs au catalogue
          <span className="hero-rule" aria-hidden="true" />
        </p>

        <div className="hero-marquee-row">
          <div className="hero-marquee">
            <div className="hero-marquee-track" data-paused={paused || undefined}>
              <LogoGroup />
              <LogoGroup hidden />
            </div>
          </div>
          <button
            className="hero-marquee-toggle"
            type="button"
            aria-pressed={paused}
            onClick={() => setPaused((value) => !value)}
          >
            <ToggleIcon paused={paused} />
            <span className="sr-only">
              {paused ? 'Reprendre le défilement des jeux' : 'Mettre le défilement des jeux en pause'}
            </span>
          </button>
          <span className="sr-only" aria-live="polite">
            {paused ? 'Défilement des jeux en pause' : 'Défilement des jeux repris'}
          </span>
        </div>
      </div>
    </section>
  );
}