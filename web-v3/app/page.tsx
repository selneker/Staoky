import Link from 'next/link';
import { Hero } from '@/components/Hero';
import { TrustedBrands } from '@/components/TrustedBrands';
import { ProblemGallery } from '@/components/ProblemGallery';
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
  posterImage,
  type ApiGenre,
  type ArtworkMap,
} from '@/lib/catalogue';
import { number } from '@/lib/format';
import { faqs } from '@/data/catalog';

/** The hero sheet lists ten games. */
const HERO_GAMES = 10;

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
  // Only genres full enough to fill three marks get a card.
  const homepageGenres = genres.filter((genre) => genre.meetsThreshold);
  // Every game the API lists with its artwork: the IGDB rendition sized for a
  // card, not the full 1080p picture.
  const games = genres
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
    .filter((game, index, all) => all.findIndex((other) => other.slug === game.slug) === index);

  // The gallery's families: those the API fills with eight games that have art.
  const galleryThemes = homepageGenres
    .map((genre) => ({
      id: genre.id,
      name: genre.name,
      games: genre.games
        .flatMap((game) => {
          const cover = coverFor(game.slug, artwork[game.slug]);
          const icon = iconFor(game.slug, artwork[game.slug]);
          if (!cover || !icon) return [];
          return [
            {
              code: game.code,
              name: game.name,
              cover: cardCover(cover),
              poster: posterImage(icon),
              icon: markImage(icon),
            },
          ];
        })
        .slice(0, 8),
    }))
    .filter((theme) => theme.games.length === 8);

  return (
    <>
      <Hero games={games.slice(0, HERO_GAMES)} gameCount={gameCount} packCount={packCount} />

      <TrustedBrands />

      <div className="mb-rule" aria-hidden="true">
        <div className="mb-rule-inner">
          <hr />
        </div>
      </div>

      <section className="mb-editorial" aria-labelledby="mb-editorial-title">
        <div className="mb-editorial-inner">
          <div className="mb-editorial-copy">
            <h2 className="mb-editorial-title" id="mb-editorial-title">
              Recharger prenait des heures.
              <br className="mb-editorial-break" /> C'est une page.
            </h2>
            <p className="mb-editorial-body">
              Chaque joueur connaît ça.
              <br className="mb-editorial-break" /> Des identifiants notés partout,
              <br className="mb-editorial-break" /> et jamais le bon sous la main.
            </p>
          </div>
        </div>
      </section>

      <ProblemGallery themes={galleryThemes} />

      <section className="mb-band mb-band--tint" id="catalogue">
        <div className="mb-wrap">
          <h2 className="mb-title">Parcourir par famille de jeu.</h2>
          <p className="mb-sub">
            {gameCount} jeux · {number(packCount)} packs
          </p>
          <div className="mb-actions">
            <Link className="ghost-pill" href="/games">
              Tous les jeux
            </Link>
          </div>
          <CategoryTiles genres={homepageGenres} artwork={artwork} />
        </div>
      </section>

      <section className="mb-band" id="suivi">
        <div className="mb-wrap">
          <h2 className="mb-title">Une commande, une page.</h2>
          <div className="mb-showcase">
            <OrderScene />
          </div>
          <div className="mb-actions">
            <Link className="ghost-pill" href="/orders/ST-4821">
              Voir une commande
            </Link>
          </div>
        </div>
      </section>

      <Reviews reviews={reviews} />

      <FinalCta />

      <Faq items={faqs} />
    </>
  );
}
