import type { SupplierGame, SupplierProduct } from '../integrations/s2u/types';

/**
 * Staoky's own catalogue policy. The supplier is an inventory and fulfilment
 * source: its categories never become our navigation, and nothing outside this
 * list is activated. Shop2Topup carries the whole reseller catalogue (retail
 * cards, streaming, console stores) under one API, so the filter is ours.
 *
 * One canonical game = one supplier parent (`big_category_id`). Its regional
 * editions stay separate rows of `games`, each with its own supplier category id.
 *
 * Maintenance: add the parent here, pick its primary genre, redeploy. Anything
 * not confidently a mobile game goes to REVIEW_GAMES instead of a guess; every
 * one of them stays visible to ops and stays out of the synced catalogue.
 */

/** Primary genres, ours. `id` is stored, `label` is what the site shows. */
export const GENRES = [
  { id: 'battle-royale', label: 'Battle royale' },
  { id: 'moba', label: 'MOBA' },
  { id: 'tactical-shooter', label: 'Tir tactique' },
  { id: 'sports', label: 'Sport' },
  { id: 'strategy', label: 'Stratégie' },
  { id: 'gacha-rpg', label: 'Gacha / RPG' },
  { id: 'casual-social', label: 'Occasionnel / social' },
] as const;

export type GenreId = (typeof GENRES)[number]['id'];

export interface AllowedGame {
  /** Shop2Topup `big_category_id`: the game, with its regional editions under it. */
  parentId: number;
  /** Stable canonical slug: artwork, grouping and public links key off it. */
  slug: string;
  name: string;
  genre: GenreId;
}

export const MOBILE_GAMES: AllowedGame[] = [
  { parentId: 1, slug: 'pubg-mobile', name: "PUBG Mobile", genre: 'battle-royale' },
  { parentId: 2, slug: 'free-fire', name: "Free Fire", genre: 'battle-royale' },
  { parentId: 241, slug: 'blood-strike', name: "Blood Strike", genre: 'battle-royale' },
  { parentId: 243, slug: 'arena-breakout', name: "Arena Breakout", genre: 'battle-royale' },
  { parentId: 261, slug: 'delta-force-mobile', name: "Delta Force Mobile", genre: 'battle-royale' },
  { parentId: 263, slug: 'garena-undawn', name: "Garena Undawn", genre: 'battle-royale' },
  { parentId: 271, slug: 'knives-out', name: "Knives Out", genre: 'battle-royale' },
  { parentId: 278, slug: 'farlight-84', name: "Farlight 84", genre: 'battle-royale' },
  { parentId: 289, slug: 'pixel-gun-3d', name: "Pixel Gun 3D", genre: 'battle-royale' },
  { parentId: 322, slug: 'oxide-survival-island', name: "Oxide: Survival Island", genre: 'battle-royale' },
  { parentId: 240, slug: 'onmyoji-arena', name: "Onmyoji Arena", genre: 'moba' },
  { parentId: 242, slug: 'honor-of-kings', name: "Honor of Kings", genre: 'moba' },
  { parentId: 264, slug: 'mobile-legends-bang-bang', name: "Mobile Legends: Bang Bang", genre: 'moba' },
  { parentId: 269, slug: 'wild-rift', name: "Wild Rift", genre: 'moba' },
  { parentId: 286, slug: 'marvel-duel', name: "Marvel Duel", genre: 'moba' },
  { parentId: 296, slug: 'magic-chess-go-go', name: "Magic Chess: Go Go", genre: 'moba' },
  { parentId: 300, slug: 'arena-of-valor', name: "Arena of Valor", genre: 'moba' },
  { parentId: 305, slug: 'mobile-legends-adventure', name: "Mobile Legends: Adventure", genre: 'moba' },
  { parentId: 260, slug: 'call-of-duty-mobile', name: "Call of Duty Mobile", genre: 'tactical-shooter' },
  { parentId: 267, slug: 'rainbow-six-mobile', name: "Rainbow Six Mobile", genre: 'tactical-shooter' },
  { parentId: 290, slug: 'modern-strike-online', name: "Modern Strike Online", genre: 'tactical-shooter' },
  { parentId: 315, slug: 'frag-pro-shooter', name: "FRAG Pro Shooter", genre: 'tactical-shooter' },
  { parentId: 320, slug: 'crossfire-mobile', name: "CrossFire Mobile", genre: 'tactical-shooter' },
  { parentId: 323, slug: 'crossout-mobile', name: "Crossout Mobile", genre: 'tactical-shooter' },
  { parentId: 266, slug: 'ea-fc-mobile', name: "EA FC Mobile", genre: 'sports' },
  { parentId: 328, slug: '8-ball-pool', name: "8 Ball Pool", genre: 'sports' },
  { parentId: 329, slug: 'asphalt-9-legends', name: "Asphalt 9: Legends", genre: 'sports' },
  { parentId: 2041, slug: 'efootball', name: "eFootball", genre: 'sports' },
  { parentId: 197, slug: 'watcher-of-realms', name: "Watcher of Realms", genre: 'strategy' },
  { parentId: 238, slug: 'sword-of-justice', name: "Sword of Justice", genre: 'strategy' },
  { parentId: 239, slug: 'whiteout-survival', name: "Whiteout Survival", genre: 'strategy' },
  { parentId: 268, slug: 'age-of-empires-mobile', name: "Age of Empires Mobile", genre: 'strategy' },
  { parentId: 309, slug: 'puzzles-survival', name: "Puzzles & Survival", genre: 'strategy' },
  { parentId: 321, slug: 'age-of-magic', name: "Age of Magic", genre: 'strategy' },
  { parentId: 326, slug: 'tiles-survive', name: "Tiles Survive!", genre: 'strategy' },
  { parentId: 330, slug: 'stormshot-isle-of-adventure', name: "Stormshot: Isle of Adventure", genre: 'strategy' },
  { parentId: 3, slug: 'genshin-impact', name: "Genshin Impact", genre: 'gacha-rpg' },
  { parentId: 193, slug: 'wuthering-waves', name: "Wuthering Waves", genre: 'gacha-rpg' },
  { parentId: 194, slug: 'honkai-star-rail', name: "Honkai: Star Rail", genre: 'gacha-rpg' },
  { parentId: 195, slug: 'zenless-zone-zero', name: "Zenless Zone Zero", genre: 'gacha-rpg' },
  { parentId: 272, slug: 'black-clover-m', name: "Black Clover M", genre: 'gacha-rpg' },
  { parentId: 273, slug: 'ragnarok-origin', name: "Ragnarok Origin", genre: 'gacha-rpg' },
  { parentId: 274, slug: 'maplestory-m', name: "MapleStory M", genre: 'gacha-rpg' },
  { parentId: 275, slug: 'harry-potter-magic-awakened', name: "Harry Potter: Magic Awakened", genre: 'gacha-rpg' },
  { parentId: 281, slug: 'devil-may-cry-peak-of-combat', name: "Devil May Cry: Peak of Combat", genre: 'gacha-rpg' },
  { parentId: 282, slug: 'eve-echoes', name: "EVE Echoes", genre: 'gacha-rpg' },
  { parentId: 284, slug: 'ragnarok-x-next-generation', name: "Ragnarok X: Next Generation", genre: 'gacha-rpg' },
  { parentId: 285, slug: 'solo-leveling-arise', name: "Solo Leveling: ARISE", genre: 'gacha-rpg' },
  { parentId: 291, slug: 'snowbreak-containment-zone', name: "Snowbreak: Containment Zone", genre: 'gacha-rpg' },
  { parentId: 292, slug: 'heaven-burns-red', name: "Heaven Burns Red", genre: 'gacha-rpg' },
  { parentId: 294, slug: 'moonlight-blade-m', name: "Moonlight Blade M", genre: 'gacha-rpg' },
  { parentId: 295, slug: 'afk-journey', name: "AFK Journey", genre: 'gacha-rpg' },
  { parentId: 297, slug: 'overmortal-idle', name: "Overmortal Idle", genre: 'gacha-rpg' },
  { parentId: 298, slug: 'silver-and-blood', name: "Silver and Blood", genre: 'gacha-rpg' },
  { parentId: 301, slug: 'honkai-impact-3rd', name: "Honkai Impact 3rd", genre: 'gacha-rpg' },
  { parentId: 302, slug: 'echocalypse-scarlet-covenant', name: "Echocalypse: Scarlet Covenant", genre: 'gacha-rpg' },
  { parentId: 303, slug: 'crystal-of-atlan', name: "Crystal of Atlan", genre: 'gacha-rpg' },
  { parentId: 304, slug: 'etheria-restart', name: "Etheria: Restart", genre: 'gacha-rpg' },
  { parentId: 306, slug: 'deadly-dudes', name: "Deadly Dudes", genre: 'gacha-rpg' },
  { parentId: 310, slug: 'dragon-nest-m-classic', name: "Dragon Nest M Classic", genre: 'gacha-rpg' },
  { parentId: 311, slug: 'destiny-rising', name: "Destiny Rising", genre: 'gacha-rpg' },
  { parentId: 312, slug: 'acecraft', name: "AceCraft", genre: 'gacha-rpg' },
  { parentId: 313, slug: 'star-resonance', name: "Star Resonance", genre: 'gacha-rpg' },
  { parentId: 316, slug: 'duet-night-abyss', name: "Duet Night Abyss", genre: 'gacha-rpg' },
  { parentId: 317, slug: 'legend-of-the-phoenix', name: "Legend of the Phoenix", genre: 'gacha-rpg' },
  { parentId: 318, slug: 'bleach-soul-resonance', name: "Bleach: Soul Resonance", genre: 'gacha-rpg' },
  { parentId: 319, slug: 'legend-of-neverland', name: "Legend of Neverland", genre: 'gacha-rpg' },
  { parentId: 325, slug: 'arknights-endfield', name: "Arknights: Endfield", genre: 'gacha-rpg' },
  { parentId: 237, slug: 'identity-v', name: "Identity V", genre: 'casual-social' },
  { parentId: 262, slug: 'haikyu-fly-high', name: "HAIKYU!! FLY HIGH", genre: 'casual-social' },
  { parentId: 270, slug: 'eggy-party', name: "Eggy Party", genre: 'casual-social' },
  { parentId: 283, slug: 'blockman-go', name: "Blockman Go", genre: 'casual-social' },
  { parentId: 308, slug: 'cats-crash-arena-turbo-stars', name: "Cats: Crash Arena Turbo Stars", genre: 'casual-social' },
  { parentId: 314, slug: 'yalla-ludo', name: "Yalla Ludo", genre: 'casual-social' },
  { parentId: 324, slug: 'heartopia', name: "Heartopia", genre: 'casual-social' },
  { parentId: 1042, slug: 'roblox', name: "Roblox", genre: 'casual-social' },
];

/**
 * Supplier parents we could not confirm as mobile games. Never synced, never
 * activated: listed so the next maintainer sees the undecided ones instead of
 * silently dropping them. Each keeps its supplier products untouched.
 */
export const REVIEW_GAMES: Array<{ parentId: number; name: string }> = [
  { parentId: 276, name: "League of Legends" },
  { parentId: 280, name: "Teamfight Tactics" },
  { parentId: 287, name: "Tarisland" },
  { parentId: 288, name: "Once Human" },
  { parentId: 293, name: "Marvel Rivals" },
  { parentId: 299, name: "Mecha BREAK" },
  { parentId: 307, name: "Arena Breakout: Infinite" },
  { parentId: 327, name: "Sea of Conquest" },
  { parentId: 1496, name: "Minecraft" },
];

const byParentId = new Map(MOBILE_GAMES.map((game) => [game.parentId, game]));

export function allowedGame(parentId: number | null | undefined): AllowedGame | undefined {
  return parentId === null || parentId === undefined ? undefined : byParentId.get(parentId);
}

export function isEligibleParent(parentId: number | null | undefined): boolean {
  return allowedGame(parentId) !== undefined;
}

export function genreLabel(genre: GenreId): string {
  return GENRES.find((item) => item.id === genre)?.label ?? genre;
}

export interface FilteredCatalog {
  /** Only the categories of eligible parents, with their regional editions. */
  games: SupplierGame[];
  /** Only the products of those categories. */
  products: SupplierProduct[];
  /** Supplier parents seen and left out entirely: eligible ones plus the review list. */
  seenParents: number;
  droppedParents: number;
}

/**
 * Keeps the eligible parents and the products that belong to them, and counts
 * what it left out so the sync report can say it out loud. A product whose
 * category is not in the kept set is dropped with its category, not on its own.
 */
export function filterSupplierCatalog(games: SupplierGame[], products: SupplierProduct[]): FilteredCatalog {
  const kept = games.filter((game) => isEligibleParent(game.bigCategoryId));
  const categoryIds = new Set(kept.map((game) => game.categoryId));
  const parents = new Set(
    games.map((game) => game.bigCategoryId).filter((id): id is number => typeof id === 'number'),
  );
  return {
    games: kept,
    products: products.filter((product) => categoryIds.has(product.categoryId)),
    seenParents: parents.size,
    droppedParents: parents.size - new Set(kept.map((game) => game.bigCategoryId)).size,
  };
}
