import Link from 'next/link';
import { games } from '@/data/catalog';

const tiles = [
  { title: 'Battle royale', copy: 'Free Fire et PUBG Mobile · 84 packs', offset: 0 },
  { title: 'Tir tactique', copy: 'Call of Duty: Mobile · 28 packs', offset: 2 },
  { title: 'MOBA', copy: 'Mobile Legends · 32 packs', offset: 3 },
  { title: 'Sport', copy: 'eFootball · 18 packs', offset: 4 },
  { title: 'Stratégie', copy: 'Clash of Clans · 22 packs', offset: 5 },
  { title: 'Aventure et bac à sable', copy: 'Genshin Impact, Roblox · 46 packs', offset: 6 },
];

function Group({ offset, hidden }: { offset: number; hidden?: boolean }) {
  const lane = Array.from({ length: 8 }, (_, index) => games[(offset + index) % games.length]);
  return (
    <div className="sm-logo-group" aria-hidden={hidden || undefined}>
      {lane.map((game, index) => (
        <div className="sm-category-logo" key={`${game.code}-${index}`}>
          <img
            className="sm-category-mark sm-category-mark--img"
            src={game.icon}
            alt=""
            width={72}
            height={72}
            loading="lazy"
            decoding="async"
          />
        </div>
      ))}
    </div>
  );
}

export function CategoryTiles() {
  return (
    <div className="sm-library-grid sm-system-categories">
      {tiles.map((tile) => (
        <Link className="sm-library-tile" key={tile.title} href={`/games?f=${encodeURIComponent(tile.title)}`}>
          <div className="sm-category-logos">
            <div className="sm-logo-lane">
              <div className="sm-logo-track">
                <Group offset={tile.offset} />
                <Group offset={tile.offset} hidden />
              </div>
            </div>
            <div className="sm-logo-lane">
              <div className="sm-logo-track sm-logo-track--reverse">
                <Group offset={tile.offset + 3} />
                <Group offset={tile.offset + 3} hidden />
              </div>
            </div>
          </div>
          <div className="sm-library-tile-copy">
            <h3>{tile.title}</h3>
            <p>{tile.copy}</p>
          </div>
        </Link>
      ))}
    </div>
  );
}
