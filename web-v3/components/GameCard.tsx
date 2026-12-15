import Link from 'next/link';
import { ariary } from '@/lib/format';
import { priceOf, type Game } from '@/data/catalog';

export function GameCard({ game }: { game: Game }) {
  const from = Math.min(...game.packs.map((pack) => priceOf(pack.id).price));
  return (
    <article className="reference-card game-card">
      <Link className="sm-hero-card-shot" href={`/games/${game.code}`} aria-label={`${game.name}, packs dès ${ariary(from)}`}>
        <span className="reference-image" style={{ background: game.tint }}>
          <span className="game-art">
            <img
              className="game-art-img"
              src={game.art}
              alt=""
              width={400}
              height={250}
              loading="lazy"
              decoding="async"
            />
            <span className="game-art-scrim" aria-hidden="true" />
            <span className="game-art-line">{game.category}</span>
            <span className="game-art-caption">{game.publisher}</span>
          </span>
        </span>
      </Link>
      <div className="sm-hero-card-foot">
        <img
          className="card-favicon"
          src={game.icon}
          alt=""
          width={24}
          height={24}
          loading="lazy"
          decoding="async"
        />
        <h3>{game.name}</h3>
        <span className="reference-card-pro">{`dès ${ariary(from)}`}</span>
      </div>
      <p className="game-card-meta">
        {game.packs.length} packs · {game.category}
      </p>
    </article>
  );
}
