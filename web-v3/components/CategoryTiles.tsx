import Link from 'next/link';
import { iconFor, markLabels, type ApiGenre, type ApiGenreGame, type ArtworkMap } from '@/lib/catalogue';

/** One lane holds the eight games the marquee needs to scroll without repeating one. */
const LANE = 8;

function Mark({ game, label, artwork }: { game: ApiGenreGame; label: string; artwork: ArtworkMap }) {
  const art = iconFor(game.slug, artwork[game.slug]);
  if (art) {
    return (
      <img
        className="sm-category-mark sm-category-mark--img"
        src={art}
        alt=""
        width={72}
        height={72}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <span className="sm-category-mark sm-category-mark--text" aria-hidden="true">
      {label}
    </span>
  );
}

/**
 * The second group is the same games again, hidden from assistive tech: it only
 * exists so the track can loop seamlessly. The source sequence never repeats a
 * game, so the loop is the only duplicate on screen.
 */
function Group({
  games,
  marks,
  artwork,
  hidden,
}: {
  games: ApiGenreGame[];
  marks: string[];
  artwork: ArtworkMap;
  hidden?: boolean;
}) {
  return (
    <div className="sm-logo-group" aria-hidden={hidden || undefined}>
      {games.map((game, index) => (
        <div className="sm-category-logo" key={game.slug}>
          <Mark game={game} label={marks[index] ?? ''} artwork={artwork} />
        </div>
      ))}
    </div>
  );
}

function Lane({
  games,
  marks,
  artwork,
  reverse,
}: {
  games: ApiGenreGame[];
  marks: string[];
  artwork: ArtworkMap;
  reverse?: boolean;
}) {
  return (
    <div className="sm-logo-lane">
      <div className={reverse ? 'sm-logo-track sm-logo-track--reverse' : 'sm-logo-track'}>
        <Group games={games} marks={marks} artwork={artwork} />
        <Group games={games} marks={marks} artwork={artwork} hidden />
      </div>
    </div>
  );
}

/**
 * The homepage genre section. Only the genres the API flags as full enough get a
 * card; the rest of the catalogue stays reachable through the link below.
 */
export function CategoryTiles({ genres, artwork }: { genres: ApiGenre[]; artwork: ArtworkMap }) {
  if (genres.length === 0) return null;

  return (
    <>
      <div className="sm-library-grid sm-system-categories">
        {genres.map((genre) => {
          // Each game appears once in the sequence; the second lane mirrors it.
          const lane = genre.games.slice(0, LANE);
          const marks = markLabels(lane.map((game) => game.name));
          return (
            <Link
              className="sm-library-tile"
              key={genre.id}
              href={`/games?genre=${encodeURIComponent(genre.id)}`}
            >
              <div className="sm-category-logos">
                <Lane games={lane} marks={marks} artwork={artwork} />
                <Lane games={lane} marks={marks} artwork={artwork} reverse />
              </div>
              <div className="sm-library-tile-copy">
                <h3>{genre.name}</h3>
                <p>
                  {genre.gameCount} jeux · {genre.productCount} packs
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      <p className="home-section-link">
        <Link href="/games">Explorer tous les jeux →</Link>
      </p>
    </>
  );
}