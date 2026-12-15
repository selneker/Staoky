import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowRight, ArrowUpRight, Check, Clock, Shield } from '@/components/icons';
import { Faq } from '@/components/Faq';
import { games, getGame, priceOf } from '@/data/catalog';
import { ariary } from '@/lib/format';

type Params = { code: string };

export function generateStaticParams(): Params[] {
  return games.map((game) => ({ code: game.code }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { code } = await params;
  const game = getGame(code);
  if (!game) return { title: 'Jeu introuvable' };
  return {
    title: `${game.name} — packs`,
    description: `${game.name} : packs de ${game.category.toLowerCase()} livrés sur votre identifiant. Prix en ariary, paiement mobile money.`,
  };
}

export default async function GamePage({ params }: { params: Promise<Params> }) {
  const { code } = await params;
  const game = getGame(code);
  if (!game) notFound();

  const lowest = Math.min(...game.packs.map((pack) => priceOf(pack.id).price));

  const faq = [
    {
      q: `Où trouver mon identifiant ${game.name} ?`,
      a: 'Il s’affiche dans le menu du profil du jeu, sous le pseudo. Recopiez-le chiffre par chiffre : le champ est vérifié avant l’envoi, un caractère de trop fait échouer la recharge.',
    },
    {
      q: 'Le pack est-il crédité directement ?',
      a: `Oui. Le pack part sur l’identifiant indiqué, sans code à saisir dans ${game.name}. La page de commande se met à jour dès la confirmation.`,
    },
    {
      q: 'Combien de temps faut-il compter ?',
      a: 'En général moins d’une minute. En cas de forte affluence, jusqu’à cinq minutes ; le suivi indique chaque étape.',
    },
  ];

  return (
    <>
      <section className="page-head">
        <Link className="game-breadcrumb" href="/games">
          ← Tous les jeux
        </Link>
        <div className="game-detail-art">
          <img src={game.art} alt={`${game.name}, visuel officiel`} width={1600} height={1000} />
          <span className="game-detail-art-scrim" aria-hidden="true" />
          <span className="game-detail-badge">
            <img src={game.icon} alt="" width={40} height={40} />
          </span>
        </div>
        <div className="game-detail-head">
          <div>
            <h1>{game.name}</h1>
            <p>
              {game.publisher} · {game.category}
            </p>
          </div>
        </div>
        <p className="game-detail-note">
          Dès {ariary(lowest)} · {game.packs.length} packs affichés sur {game.players}. Livraison
          automatique sur l’identifiant, suivi minute par minute.
        </p>
      </section>

      <section className="mcp-section">
        <div className="game-assurance">
          <span>
            <Shield size={16} /> Identifiant vérifié
          </span>
          <span>
            <Clock size={16} /> 30 s à 5 min
          </span>
          <span>
            <Check size={16} /> Reçu horodaté
          </span>
        </div>

        <div className="pack-grid">
          {game.packs.map((pack) => {
            const { price, oldPrice } = priceOf(pack.id);
            return (
              <Link className="pack-card" href={`/orders/ST-4821?pack=${pack.id}`} key={pack.id}>
                <span className="pack-card-label">{pack.label}</span>
                {pack.bonus ? <span className="pack-card-bonus">{pack.bonus}</span> : null}
                <span className="pack-card-price">
                  <strong>{ariary(price)}</strong>
                  {oldPrice ? <s>{ariary(oldPrice)}</s> : null}
                </span>
                <span className="pack-card-cta">
                  Commander <ArrowRight size={14} />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mcp-section">
        <div className="game-how">
          <div>
            <h2>Trois étapes, aucune inscription.</h2>
            <ol className="game-how-steps">
              <li>
                <span>01</span>
                <strong>Choisissez le pack</strong>
                <p>Le montant en ariary est affiché, remise comprise.</p>
              </li>
              <li>
                <span>02</span>
                <strong>Payez par mobile money</strong>
                <p>Orange Money, MVola ou Airtel Money : validation sur votre téléphone.</p>
              </li>
              <li>
                <span>03</span>
                <strong>Recevez le pack</strong>
                <p>Crédit sur l’identifiant, suivi en direct et reçu dans le compte.</p>
              </li>
            </ol>
          </div>
          <aside className="game-side">
            <h3>Autres jeux</h3>
            <ul>
              {games
                .filter((item) => item.code !== game.code)
                .slice(0, 4)
                .map((item) => (
                  <li key={item.code}>
                    <Link href={`/games/${item.code}`}>
                      <img
                        className="card-favicon"
                        src={item.icon}
                        alt=""
                        width={24}
                        height={24}
                        loading="lazy"
                        decoding="async"
                      />
                      <span>{item.name}</span>
                      <ArrowUpRight size={12} />
                    </Link>
                  </li>
                ))}
            </ul>
          </aside>
        </div>
      </section>

      <Faq items={faq} contact={false} />
    </>
  );
}
