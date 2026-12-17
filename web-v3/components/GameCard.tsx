import Link from 'next/link';
import { coverFor, iconFor, type CanonicalGame } from '@/lib/catalogue';
import { ariary, number } from '@/lib/format';

/**
 * One card per canonical game, never per edition: the editions are listed on the
 * detail page, and the card says how many there are.
 */
export function GameCard({ game, label }: { game: CanonicalGame; label: string }) {
  // Landscape for the plate, square box art for the favicon: two different images.
  const art = coverFor(game.slug, game.artwork);
  const icon = iconFor(game.slug, game.artwork);
  const editions = game.editions.length;

  return (
    <article className="reference-card game-card">
      <Link
        className="sm-hero-card-shot"
        href={`/games/${game.code}`}
        aria-label={`${game.name}, ${number(game.productCount)} packs`}
      >
        <span className="reference-image">
          <span className="game-art">
            {art ? (
              <img
                className="game-art-img"
                src={art}
                alt=""
                width={400}
                height={250}
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span className="game-art-plate" aria-hidden="true">
                {label}
              </span>
            )}
            <span className="game-art-scrim" aria-hidden="true" />
            <span className="game-art-line">{game.genreName ?? 'Jeu mobile'}</span>
            <span className="game-art-caption">
              {editions > 1 ? `${editions} éditions régionales` : 'Édition unique'}
            </span>
          </span>
        </span>
      </Link>
      <div className="sm-hero-card-foot">
        {icon ? (
          <img className="card-favicon" src={icon} alt="" width={24} height={24} loading="lazy" decoding="async" />
        ) : (
          <span className="card-favicon card-favicon--text" aria-hidden="true">
            {label}
          </span>
        )}
        <h3>{game.name}</h3>
        {game.minPriceMga !== null ? (
          <span className="reference-card-pro">{`dès ${ariary(game.minPriceMga)}`}</span>
        ) : null}
      </div>
      <p className="game-card-meta">
        {number(game.productCount)} packs · {game.genreName ?? 'genre à classer'}
      </p>
    </article>
  );
}
