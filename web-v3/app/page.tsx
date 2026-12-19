import Link from 'next/link';
import { ArrowUpRight } from '@/components/icons';
import { Hero } from '@/components/Hero';
import { SectionHeading } from '@/components/SectionHeading';
import { ComparisonTable } from '@/components/ComparisonTable';
import { CraftGrid } from '@/components/CraftGrid';
import { Estimator } from '@/components/Estimator';
import { CategoryTiles } from '@/components/CategoryTiles';
import { OrderScene } from '@/components/OrderScene';
import { FinalCta } from '@/components/FinalCta';
import { Faq } from '@/components/Faq';
import { Reviews, type PublicReview, type ReviewSummary } from '@/components/Reviews';
import { apiPublic } from '@/lib/api';
import {
  cardCover,
  coverFor,
  iconFor,
  markImage,
  type ApiGenre,
  type ArtworkMap,
} from '@/lib/catalogue';
import { number } from '@/lib/format';
import { faqs } from '@/data/catalog';

export default async function HomePage() {
  // The rating and the reviews come from stored rows; with none, the section says so.
  const result = await apiPublic<{ summary: ReviewSummary; reviews: PublicReview[] }>('/v1/reviews?limit=6');
  const summary: ReviewSummary = result.ok ? result.data.summary : { average: null, count: 0 };
  const reviews: PublicReview[] = result.ok ? result.data.reviews : [];

  // The catalogue is the API's: genres, canonical games and pack counts, never invented.
  const catalogue = await apiPublic<{ genres: ApiGenre[]; artwork: ArtworkMap }>('/v1/genres');
  const genres = catalogue.ok ? catalogue.data.genres : [];
  const artwork: ArtworkMap = catalogue.ok ? (catalogue.data.artwork ?? {}) : {};
  const gameCount = genres.reduce((total, genre) => total + genre.gameCount, 0);
  const packCount = genres.reduce((total, genre) => total + genre.productCount, 0);
  // Only genres full enough to fill the marquee without repeating a game.
  const homepageGenres = genres.filter((genre) => genre.meetsThreshold);
  // The first ten games fill the hero: its marks and its showcase. Both take the
  // IGDB rendition sized for their slot, not the full 1080p picture.
  const heroGames = genres
    .flatMap((genre) =>
      genre.games.flatMap((game) => {
        const cover = coverFor(game.slug, artwork[game.slug]);
        return cover
          ? [
              {
                code: game.code,
                name: game.name,
                slug: game.slug,
                genre: genre.name,
                art: cardCover(cover),
                icon: markImage(iconFor(game.slug, artwork[game.slug]) ?? cover),
              },
            ]
          : [];
      }),
    )
    .slice(0, 10);

  return (
    <>
      <Hero summary={summary} games={heroGames} gameCount={gameCount} packCount={packCount} />

      <section className="mcp-section" id="comment">
        <ComparisonTable />
      </section>

      <section className="mcp-section" id="paiement">
        <SectionHeading
          tag="La boutique"
          title="Six détails qui font la différence."
          description="Pas de frais cachés, pas de capture d’écran perdue, pas d’identifiant recopié de travers."
        />
        <CraftGrid />
      </section>

      <section className="mcp-section" id="tarifs">
        <SectionHeading
          tag="Estimation"
          title="Le total avant de payer."
          description="Déplacez les curseurs : le montant débité par l’opérateur s’affiche à droite, remise comprise."
        />
        <Estimator />
      </section>

      <section className="mcp-section" id="catalogue">
        <SectionHeading
          tag="Catalogue"
          title="Parcourir par famille de jeu."
          description={
            genres.length > 0
              ? `${gameCount} jeux, ${number(packCount)} packs : chaque fiche indique le serveur, le délai et le prix en ariary.`
              : 'Le catalogue est momentanément indisponible.'
          }
        />
        <CategoryTiles genres={homepageGenres} artwork={artwork} />
      </section>

      <section className="mcp-section" id="suivi">
        <SectionHeading
          tag="Suivi"
          title="Une commande, une page."
          description="De la confirmation du paiement à l’arrivée du pack, chaque étape reste lisible."
        />
        <OrderScene />
        <p className="home-section-link">
          <Link href="/orders/ST-4821">
            Ouvrir une commande complète <ArrowUpRight size={12} />
          </Link>
        </p>
      </section>

      <Reviews reviews={reviews} summary={summary} />

      <FinalCta />

      <Faq items={faqs} />
    </>
  );
}
