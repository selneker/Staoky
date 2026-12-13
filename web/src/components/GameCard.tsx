import { formatMga } from '../lib/format';
import { fill, fr } from '../lib/i18n/fr';
import type { GameSummary } from '../lib/api/types';
import s from './GameCard.module.css';

interface Props {
  game: GameSummary;
  /** Overrides `game.imageUrl`: the dev gallery shows the image treatment on sample art. */
  imageUrl?: string | null;
}

/** A `feature-tile`: art slot, the `···` dots row, the name, one caption. */
export function GameCard({ game, imageUrl = game.imageUrl }: Props) {
  const source = imageUrl ?? game.imageUrl;
  return (
    <a className={s.card} href={`/games/${encodeURIComponent(game.code)}`}>
      <div className={s.art}>
        {source ? (
          <img src={source} alt="" width={600} height={800} loading="lazy" decoding="async" />
        ) : (
          <span className={s.tonal} aria-hidden="true">
            {game.name.slice(0, 1)}
          </span>
        )}
      </div>
      <div className={[s.meta, 'ts-caption'].join(' ')}>
        <span className={s.dots} aria-hidden="true">
          ···
        </span>
        <span>{game.regionNote ?? fr.brand}</span>
      </div>
      <h3 className={[s.name, 'ts-heading-sm'].join(' ')}>{game.name}</h3>
      <p className={[s.desc, 'ts-body-sm'].join(' ')}>
        {game.productCount === 0
          ? fr.games.none
          : `${fill(fr.games.pack, { count: game.productCount }).replace(/^1 pack$/, '1 pack')} · ${fr.games.from} ${game.minPriceMga === null ? '—' : formatMga(game.minPriceMga)}`}
      </p>
    </a>
  );
}
