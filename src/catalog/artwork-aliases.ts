/**
 * Games whose IGDB title differs from the name our supplier uses, pinned to the
 * IGDB id that is the base game — never an expansion, a DLC or a namesake from
 * another era ("Delta Force" is both a 1998 NovaLogic game and the 2024 TiMi
 * one). An id makes the lookup deterministic; the name is what the audit shows.
 *
 * Adding a line is a human decision: open the IGDB page of that id first.
 *
 * Not here on purpose: `deadly-dudes` (no IGDB record at all) and
 * `crossfire-mobile` (IGDB has no "CrossFire Mobile"; the supplier sells CF
 * Points, the Chinese mobile build, which IGDB does not list).
 */
export interface IgdbAlias {
  name: string;
  id: number;
}

export const IGDB_ALIASES: Record<string, IgdbAlias> = {
  'wild-rift': { name: 'League of Legends: Wild Rift', id: 124700 },
  'legend-of-neverland': { name: 'The Legend of Neverland', id: 159100 },
  'ea-fc-mobile': { name: 'FC Mobile', id: 262023 },
  'genshin-impact': { name: 'Genshin Impact', id: 119277 },
  'honkai-impact-3rd': { name: 'Honkai Impact 3rd', id: 96032 },
  'honkai-star-rail': { name: 'Honkai: Star Rail', id: 178282 },
  '8-ball-pool': { name: '8 Ball Pool', id: 39185 },
  'black-clover-m': { name: 'Black Clover Mobile', id: 188401 },
  // Not 666: that is the 1998 NovaLogic Delta Force.
  'delta-force-mobile': { name: 'Delta Force', id: 262186 },
  'garena-undawn': { name: 'Undawn', id: 175001 },
  'moonlight-blade-m': { name: 'Moonlight Blade Mobile', id: 150706 },
  'overmortal-idle': { name: 'Overmortal', id: 262900 },
  'stormshot-isle-of-adventure': { name: 'Stormshot', id: 219965 },
  // "Asphalt 9: Legends" was renamed "Asphalt Legends"; IGDB no longer holds the old title.
  'asphalt-9-legends': { name: 'Asphalt Legends', id: 23314 },
  'star-resonance': { name: 'Blue Protocol: Star Resonance', id: 341687 },
  // The supplier's "Classic" is the mobile game IGDB lists as "Dragon Nest M".
  'dragon-nest-m-classic': { name: 'Dragon Nest M', id: 104643 },
};

export function igdbAlias(slug: string): IgdbAlias | undefined {
  return IGDB_ALIASES[slug];
}