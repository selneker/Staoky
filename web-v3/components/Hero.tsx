import Link from 'next/link';
import { games } from '@/data/catalog';
import { ArrowRight, ArrowUpRight } from './icons';

function CardTrack({ hidden }: { hidden?: boolean }) {
  return (
    <div className="sm-hero-cards-group" aria-hidden={hidden || undefined}>
      {games.map((game, index) => (
        <article className="reference-card sm-hero-card-item" key={`${game.code}-${hidden ? 'b' : 'a'}`}>
          <Link className="sm-hero-card-shot" href={`/games/${game.code}`} tabIndex={hidden ? -1 : undefined}>
            <span className="reference-image" style={{ background: game.tint }}>
              <span className="game-art">
                <img
                  className="game-art-img"
                  src={game.art}
                  alt=""
                  width={400}
                  height={250}
                  loading={hidden || index > 3 ? 'lazy' : 'eager'}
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
            <h2>{game.name}</h2>
            <span className="reference-card-pro">{game.players}</span>
          </div>
        </article>
      ))}
    </div>
  );
}

const totalPacks = games.reduce((sum, game) => sum + Number.parseInt(game.players, 10), 0);

export function Hero() {
  return (
    <div className="hero-region">
      <section className="collection-hero collection-hero--sites collection-hero--home">
        <Link className="collection-home-agent-badge" href="/legal#paiement">
          <span>Paiement mobile money</span>
          <span className="sr-only">Orange Money, MVola et Airtel Money</span>
          <span className="collection-home-agent-marks" aria-hidden="true">
            <span className="pay-mark pay-mark--om">OM</span>
            <span className="pay-mark pay-mark--mv">MV</span>
            <span className="pay-mark pay-mark--am">AM</span>
          </span>
        </Link>

        <h1>
          Rechargez vos jeux
          <br />
          <span className="typing-title-line">
            <span className="typing-title-visible">en quelques secondes.</span>
          </span>
        </h1>

        <p>
          Diamants, UC, CP et gemmes livrés sur votre identifiant de jeu.
          <br />
          Prix en ariary, paiement Orange Money, sans carte bancaire.
        </p>

        <div className="collection-hero-actions">
          <Link className="primary-pill" href="/games">
            Voir les jeux
            <ArrowRight size={16} />
          </Link>
          <Link className="collection-mcp-guide" href="#comment">
            Comment ça marche
          </Link>
        </div>

        <div className="collection-home-system-count">
          {games.length} jeux · {totalPacks} packs au catalogue
        </div>

        <section className="sm-hero-cards sm-hero-cards--hero" aria-label="Jeux disponibles">
          <div className="sm-hero-cards-viewport">
            <div className="sm-hero-cards-track">
              <CardTrack />
              <CardTrack hidden />
            </div>
          </div>
        </section>

        <div className="collection-ask-ai collection-ask-ai--center">
          <span>Un pack introuvable dans le catalogue ?</span>
          <a href="https://wa.me/261340000000" rel="noreferrer">
            WhatsApp <ArrowUpRight size={12} />
          </a>
          <a href="tel:+261340000000">
            Appeler <ArrowUpRight size={12} />
          </a>
        </div>
      </section>
    </div>
  );
}
