import type { Metadata } from 'next';
import Link from 'next/link';
import { GameFilters, type GenreChip } from '@/components/GameFilters';
import { SectionHeading } from '@/components/SectionHeading';
import { apiPublic } from '@/lib/api';
import { groupByCanonical, type ApiGame, type ApiGenre } from '@/lib/catalogue';
import { number } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Jeux',
  description: 'Tout le catalogue mobile : jeux, éditions régionales et packs, prix en ariary.',
};

export default async function GamesPage({ searchParams }: { searchParams: Promise<{ genre?: string }> }) {
  const { genre: requestedGenre } = await searchParams;
  // The whole catalogue, not a page of it: the filter and the search run in the browser.
  const [gamesResult, genresResult] = await Promise.all([
    apiPublic<{ games: ApiGame[] }>('/v1/games', 300),
    apiPublic<{ genres: ApiGenre[] }>('/v1/genres', 300),
  ]);

  const games = groupByCanonical(gamesResult.ok ? gamesResult.data.games : []);
  const genres: GenreChip[] = genresResult.ok
    ? genresResult.data.genres.map((genre) => ({ id: genre.id, name: genre.name }))
    : [];
  const packCount = games.reduce((total, game) => total + game.productCount, 0);
  const initialGenre = genres.some((genre) => genre.id === requestedGenre) ? (requestedGenre ?? null) : null;

  return (
    <>
      <section className="page-head">
        <h1>Choisissez votre jeu.</h1>
        <p>
          Chaque fiche donne les packs disponibles, le serveur concerné et le prix exact en ariary,
          avant le paiement.
        </p>
        <div className="collection-hero-actions">
          <Link className="primary-pill" href="/plans">
            <span>Voir les abonnements</span>
          </Link>
          <Link className="primary-pill collection-mcp-guide" href="/#comment">
            Comment ça marche
          </Link>
        </div>
      </section>

      <section className="mcp-section">
        <SectionHeading
          tag={games.length > 0 ? `${games.length} jeux` : 'Catalogue'}
          title="Tout le catalogue."
          description={
            games.length > 0
              ? `${number(packCount)} packs sur ${games.length} jeux. Filtrez par famille ou cherchez un jeu par son nom.`
              : 'Le catalogue est momentanément indisponible.'
          }
        />
        <GameFilters games={games} genres={genres} initialGenre={initialGenre} />
      </section>
    </>
  );
}