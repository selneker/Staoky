'use client';

import { useMemo, useState } from 'react';
import { GameCard } from './GameCard';
import { categories, games } from '@/data/catalog';

export function GameFilters() {
  const [active, setActive] = useState<string | null>(null);

  const visible = useMemo(
    () => (active ? games.filter((game) => game.category === active) : games),
    [active],
  );

  return (
    <>
      <div className="filter-row" role="group" aria-label="Filtrer par famille">
        <button
          type="button"
          className="filter-chip"
          aria-pressed={active === null}
          onClick={() => setActive(null)}
        >
          Tous
        </button>
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            className="filter-chip"
            aria-pressed={active === category}
            onClick={() => setActive(category)}
          >
            {category}
          </button>
        ))}
      </div>

      <div className="game-grid">
        {visible.map((game) => (
          <GameCard key={game.code} game={game} />
        ))}
      </div>
    </>
  );
}
