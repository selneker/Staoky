import Link from 'next/link';
import { games } from '@/data/catalog';

const totalPacks = games.reduce((sum, game) => sum + Number.parseInt(game.players, 10), 0);
const avatars = games.slice(0, 4);

export function Hero() {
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
            Voir les jeux
          </Link>

          <div className="hero-proof">
            <ul className="hero-avatars" aria-hidden="true">
              {avatars.map((game) => (
                <li key={game.code}>
                  <img src={game.icon} alt="" width={40} height={40} decoding="async" />
                </li>
              ))}
            </ul>
            <p className="hero-proof-copy">
              Moins d’une minute
              <span>Livraison automatique, 7 j/7</span>
            </p>
          </div>
        </div>
      </div>

      <div className="hero-strip">
        <p className="hero-strip-label">
          <span className="hero-rule" aria-hidden="true" />
          {games.length} jeux · {totalPacks} packs au catalogue
          <span className="hero-rule" aria-hidden="true" />
        </p>

        <ul className="hero-games">
          {games.map((game) => (
            <li key={game.code}>
              <Link href={`/games/${game.code}`}>
                <img src={game.icon} alt="" width={26} height={26} loading="lazy" decoding="async" />
                <span>{game.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}