import Link from 'next/link';
import { iconFor, markLabels, type ApiGenre, type ArtworkMap } from '@/lib/catalogue';

/** Three marks are what a card shows; the rest of the family stays on /games. */
const MARKS = 3;

/**
 * The homepage genre section: one white card per family the API flags as full
 * enough, linking to the catalogue filtered on that family.
 */
export function CategoryTiles({ genres, artwork }: { genres: ApiGenre[]; artwork: ArtworkMap }) {
  if (genres.length === 0) return null;

  return (
    <ul className="mb-story-grid">
      {genres.map((genre) => {
        const games = genre.games.slice(0, MARKS);
        const labels = markLabels(games.map((game) => game.name));
        return (
          <li key={genre.id}>
            <Link className="mb-story" href={`/games?genre=${encodeURIComponent(genre.id)}`}>
              <span className="mb-story-marks">
                {games.map((game, index) => {
                  const art = iconFor(game.slug, artwork[game.slug]);
                  return art ? (
                    <img key={game.slug} src={art} alt="" width={64} height={64} loading="lazy" decoding="async" />
                  ) : (
                    <span key={game.slug} className="mb-mark" aria-hidden="true">
                      {labels[index] ?? ''}
                    </span>
                  );
                })}
              </span>
              <span className="mb-story-copy">
                <h3>{genre.name}</h3>
                <p>
                  {genre.gameCount} jeux · {genre.productCount} packs
                </p>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
