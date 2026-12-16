'use client';

import { useEffect, useMemo, useState } from 'react';
import CommandButton from './CommandButton';
import { GameCard } from './GameCard';
import { markLabels, type CanonicalGame } from '@/lib/catalogue';

export interface GenreChip {
  id: string;
  name: string;
}

/** Accents and case are how a player types a name, not how the catalogue stores it. */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * The complete catalogue: every active mobile game, including the genres too
 * small for the homepage. The filter and the search never hit the network — the
 * page already carries the whole list, and the API filters stay for other clients.
 */
export function GameFilters({ games, genres }: { games: CanonicalGame[]; genres: GenreChip[] }) {
  const [active, setActive] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  // A homepage genre card lands here with `?genre=…`; reading it after mount keeps
  // this page a static asset instead of a server render per request.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('genre');
    if (requested && genres.some((genre) => genre.id === requested)) setActive(requested);
  }, [genres]);

  // Monograms depend on the whole catalogue, so a game keeps the same stamp
  // whatever the current filter shows.
  const labels = useMemo(() => {
    const marks = markLabels(games.map((game) => game.name));
    return new Map(games.map((game, index) => [game.slug, marks[index] ?? '']));
  }, [games]);

  const visible = useMemo(() => {
    const needle = fold(query);
    return games.filter(
      (game) =>
        (active === null || game.genre === active) && (needle === '' || fold(game.name).includes(needle)),
    );
  }, [games, active, query]);

  return (
    <>
      {/* The search sits above the chips, and folds back to a pill when empty. */}
      <div className="game-search">
        <CommandButton
          placeholder="Rechercher un jeu"
          onQueryChange={setQuery}
          shortcut="mod+k"
        >
          Rechercher un jeu
        </CommandButton>
      </div>

      <div className="filter-row" role="group" aria-label="Filtrer par famille">
        <button type="button" className="filter-chip" aria-pressed={active === null} onClick={() => setActive(null)}>
          Tous
        </button>
        {genres.map((genre) => (
          <button
            key={genre.id}
            type="button"
            className="filter-chip"
            aria-pressed={active === genre.id}
            onClick={() => setActive(genre.id)}
          >
            {genre.name}
          </button>
        ))}
      </div>

      {visible.length > 0 ? (
        <div className="game-grid">
          {visible.map((game) => (
            <GameCard key={game.slug} game={game} label={labels.get(game.slug) ?? ''} />
          ))}
        </div>
      ) : (
        <p className="game-card-meta">Aucun jeu ne correspond à cette recherche.</p>
      )}
    </>
  );
}