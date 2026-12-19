import Link from 'next/link';
import { HeroGlyph } from '@/components/HeroGlyph';
import { ArrowRight } from '@/components/icons';
import { number } from '@/lib/format';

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
  games,
  gameCount,
  packCount,
}: {
  games: HeroGame[];
  gameCount: number;
  packCount: number;
}) {
  // Marks split across the three title lines, so one changes every 2.1 s.
  const marks = [0, 1, 2].map((slot) =>
    games.filter((_, index) => index % 3 === slot).map((game) => game.icon),
  );

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-body">
        <h1 className="hero-title" id="hero-title">
          <TitleLine before="Vos jeux" after="ici" marks={marks[0]} slot={0} />
          <TitleLine before="rechargés" after="vite" marks={marks[1]} slot={1} />
          <TitleLine before="en toute" after="sécurité." marks={marks[2]} slot={2} />
        </h1>

        <p className="hero-lead">
          Diamants, UC, CP et gemmes sur votre compte. <br />
          Orange Money ou MVola, sans carte bancaire.
        </p>

        <div className="hero-actions">
          <Link className="hero-pill hero-pill--primary" href="/sign-in">
            Commencer
          </Link>
          <Link className="hero-pill hero-pill--secondary" href="/plans">
            Nos offres
            <ArrowRight size={20} strokeWidth={2} />
          </Link>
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
