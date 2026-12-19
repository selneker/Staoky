import Link from 'next/link';
import { HeroGlyph } from '@/components/HeroGlyph';
import { number } from '@/lib/format';
import type { ReviewSummary } from '@/components/Reviews';

/** A canonical game the hero shows: the real one, with its artwork. */
export interface HeroGame {
  code: string;
  name: string;
  slug: string;
  genre: string;
  /** Landscape artwork for the showcase card, at the rendition a card needs. */
  art: string;
  /** Square artwork for the mark that turns inside the title. */
  icon: string;
}

function Star({ off }: { off?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" data-off={off || undefined}>
      <path d="M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.5l-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z" />
    </svg>
  );
}

/** One line of the title, with a turning mark between its two halves. */
function TitleLine({
  before,
  after,
  marks,
  slot,
}: {
  before: string;
  after: string;
  marks: string[];
  slot: number;
}) {
  // The spaces around and after the mark are real text: without them the
  // heading would read "Rechargezvos jeuxen quelques secondes" to a screen
  // reader, which skips the hidden mark.
  return (
    <span className="hero-line">
      {before}{' '}
      {marks.length > 0 ? <HeroGlyph images={marks} slot={slot} /> : null}
      {' '}
      {after}{' '}
    </span>
  );
}

export function Hero({
  summary,
  games,
  gameCount,
  packCount,
}: {
  summary: ReviewSummary;
  games: HeroGame[];
  gameCount: number;
  packCount: number;
}) {
  const filled = Math.round(summary.average ?? 0);
  // The games split between the two title lines, so each mark turns through half.
  const half = Math.ceil(games.length / 2);

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-body">
        <h1 className="hero-title" id="hero-title">
          <TitleLine before="Rechargez" after="vos jeux" marks={games.slice(0, half).map((game) => game.icon)} slot={0} />
          <TitleLine
            before="en"
            after="quelques secondes"
            marks={games.slice(half).map((game) => game.icon)}
            slot={1}
          />
        </h1>

        <p className="hero-lead">
          Diamants, UC, CP et gemmes livrés sur votre identifiant. <br />
          Orange Money ou MVola, sans carte bancaire.
        </p>

        <div className="hero-actions">
          <Link className="primary-pill hero-cta" href="/games">
            <span>Voir les jeux</span>
          </Link>

          {/* A rating is shown only when reviews back it: no constant, no invented volume. */}
          {summary.count > 0 ? (
            <div className="hero-proof">
              <div className="hero-rating">
                <span className="hero-stars" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star key={star} off={star > filled} />
                  ))}
                </span>
                <p>
                  {summary.average?.toString().replace('.', ',')}/5 · {number(summary.count)} avis
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {games.length > 0 ? (
        <div className="hero-well">
          <div className="hero-sheet">
            <p className="hero-sheet-label">
              {gameCount} jeux · {number(packCount)} packs au catalogue
            </p>

            <ul className="hero-games">
              {games.map((game) => (
                <li key={game.slug}>
                  <Link className="hero-game" href={`/games/${game.code}`}>
                    <span className="hero-game-art">
                      <img src={game.art} alt="" width={416} height={234} loading="lazy" decoding="async" />
                    </span>
                    <span className="hero-game-name">{game.name}</span>
                    <span className="hero-game-genre">{game.genre}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </section>
  );
}
