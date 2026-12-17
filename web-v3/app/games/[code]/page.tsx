import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Check, Clock, Shield } from '@/components/icons';
import { PackPicker } from '@/components/PackPicker';
import { Faq } from '@/components/Faq';
import { apiPublic } from '@/lib/api';
import {
  coverFor,
  iconFor,
  markLabels,
  type ApiGame,
  type ApiGameDetail,
  type ArtworkMap,
} from '@/lib/catalogue';
import { ariary, number } from '@/lib/format';

type Params = { code: string };

async function loadGame(code: string) {
  const result = await apiPublic<{ game: ApiGameDetail; artwork: ArtworkMap }>(
    `/v1/games/${encodeURIComponent(code)}`,
  );
  if (!result.ok) return { game: null, artwork: {} as ArtworkMap };
  return { game: result.data.game, artwork: result.data.artwork ?? ({} as ArtworkMap) };
}

/**
 * Every edition on sale, prerendered. A page rendered on demand would pay the
 * Worker's CPU budget for each visitor — that is what the 503s were.
 */
export async function generateStaticParams(): Promise<Params[]> {
  const result = await apiPublic<{ games: ApiGame[] }>('/v1/games');
  if (!result.ok) return [];
  // Only Staoky's own catalogue: a row without a canonical slug is a supplier
  // category the allowlist did not keep, and it gets no page.
  return [
    ...new Set(result.data.games.filter((game) => game.canonicalSlug).map((game) => game.code)),
  ].map((code) => ({ code }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { code } = await params;
  const { game } = await loadGame(code);
  if (!game) return { title: 'Jeu introuvable' };
  const name = game.canonical?.name ?? game.bigCategoryName ?? game.name;
  const genre = game.genreName?.toLowerCase() ?? 'recharge mobile';
  return {
    title: `${name} — packs`,
    description: `${name} : packs de ${genre} livrés sur votre identifiant. Prix en ariary, paiement mobile money.`,
  };
}

export default async function GamePage({ params }: { params: Promise<Params> }) {
  const { code } = await params;
  const { game, artwork } = await loadGame(code);
  if (!game) notFound();

  const name = game.canonical?.name ?? game.bigCategoryName ?? game.name;
  const slug = game.canonical?.slug ?? null;
  // Landscape for the hero, square box art for the compact badge.
  const art = coverFor(slug, slug ? artwork[slug] : null);
  const icon = iconFor(slug, slug ? artwork[slug] : null);
  const [mark] = markLabels([name]);
  // Every edition and its packs are already in the payload: the bar switches in place.
  // An edition with nothing on sale is not a choice, it is a dead end.
  const editions = (game.editions ?? []).filter((edition) => edition.products.length > 0);
  const packs = editions.reduce((total, edition) => total + edition.products.length, 0);
  const prices = editions.flatMap((edition) => edition.products.map((product) => product.priceMga));
  const lowest = prices.length > 0 ? Math.min(...prices) : null;

  const faq = [
    {
      q: `Où trouver mon identifiant ${name} ?`,
      a: 'Il s’affiche dans le menu du profil du jeu, sous le pseudo. Recopiez-le chiffre par chiffre : le champ est vérifié avant l’envoi, un caractère de trop fait échouer la recharge.',
    },
    {
      q: 'Le pack est-il crédité directement ?',
      a: `Oui. Le pack part sur l’identifiant indiqué, sans code à saisir dans ${name}. La page de commande se met à jour dès la confirmation.`,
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
          {art ? (
            <img src={art} alt={`${name}, visuel officiel`} width={1600} height={1000} />
          ) : (
            <span className="game-art-plate" aria-hidden="true">
              {mark}
            </span>
          )}
          {/* The scrim exists to make a photo readable; a monogram plate needs none. */}
          {art ? <span className="game-detail-art-scrim" aria-hidden="true" /> : null}
          {icon ? (
            <span className="game-detail-badge">
              <img src={icon} alt="" width={40} height={40} />
            </span>
          ) : null}
        </div>
        <div className="game-detail-head">
          <div>
            <h1>{name}</h1>
            <p>
              {game.genreName ?? 'Jeu mobile'}
              {editions.length > 1 ? ` · ${editions.length} éditions régionales` : ''}
            </p>
          </div>
        </div>

        {editions.length === 1 && game.regionNote ? (
          <p className="game-detail-note">{game.regionNote}</p>
        ) : null}

        <p className="game-detail-note">
          {lowest !== null ? `Dès ${ariary(lowest)} · ` : ''}
          {number(packs)} packs
          {editions.length > 1 ? ` sur ${editions.length} éditions régionales` : ''}. Livraison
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

        {packs > 0 ? (
          <PackPicker editions={editions} />
        ) : (
          <p className="game-card-meta">
            Aucune offre disponible pour ce jeu pour le moment. Revenez bientôt.
          </p>
        )}
      </section>

      <section className="mcp-section">
        <div className="game-how">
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
      </section>

      <Faq items={faq} contact={false} />
    </>
  );
}