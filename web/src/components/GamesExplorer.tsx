import { useId, useState } from 'react';
import type { GameSummary } from '../lib/api/types';
import { fill, fr } from '../lib/i18n/fr';
import { EmptyState } from './EmptyState';
import { Field } from './Field';
import { GameCard } from './GameCard';
import { Icon } from './Icon';
import s from './GamesExplorer.module.css';

/** Search on the name only; `normalize` folds accents so "league" and "léague" match alike. */
export function matches(game: GameSummary, query: string): boolean {
  const needle = query.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();
  if (needle.length === 0) return true;
  return game.name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().includes(needle);
}

interface Props {
  games: GameSummary[];
}

/** The catalogue grid and its search: filtering runs in the browser, no request per keystroke. */
export function GamesExplorer({ games }: Props) {
  const [query, setQuery] = useState('');
  const listId = useId();
  const shown = games.filter((game) => matches(game, query));

  return (
    <div className={s.explorer}>
      <div className={s.search}>
        <Field
          type="search"
          label={fr.games.search}
          placeholder={fr.games.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
          icon={<Icon name="search" trigger="manual" />}
        />
      </div>
      {shown.length > 0 ? (
        <>
          <p id={`${listId}-count`} className={[s.count, 'ts-caption'].join(' ')}>
            {fill(fr.games.count, { count: shown.length })}
          </p>
          <ul id={listId} className={s.grid} aria-labelledby={`${listId}-count`}>
            {shown.map((game) => (
              <li key={game.id}>
                <GameCard game={game} />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          title={fill(fr.games.empty, { query: query.trim() })}
          actionLabel={fr.games.emptyAction}
          onAction={() => setQuery('')}
        />
      )}
    </div>
  );
}
