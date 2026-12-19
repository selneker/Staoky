/**
 * The games with a horizontal Brandfetch logo, and the domain Brandfetch knows
 * them by. The Logo API's `/logo` asset is a wordmark; several catalogue games
 * only have an app icon on Brandfetch, so they stay out of this row rather than
 * render a square in the middle of it. `/api/brand-logo/[slug]` is the only
 * place the Brandfetch credentials are used.
 */
export interface BrandGame {
  slug: string;
  name: string;
  domain: string;
}

export const BRAND_GAMES: BrandGame[] = [
  { slug: 'pubg-mobile', name: 'PUBG', domain: 'pubg.com' },
  { slug: 'mobile-legends-bang-bang', name: 'Mobile Legends', domain: 'mobillegends.com' },
  { slug: 'call-of-duty-mobile', name: 'Call of Duty', domain: 'callofduty.com' },
  { slug: 'roblox', name: 'Roblox', domain: 'roblox.com' },
  { slug: 'wild-rift', name: 'League of Legends', domain: 'leagueoflegends.com' },
  { slug: 'garena-undawn', name: 'Undawn', domain: 'undawn.com' },
];

/** Groups reuse the six wordmarks so every set fills the Mobbin row. */
const at = (...indexes: number[]) => indexes.map((index) => BRAND_GAMES[index]);

export const BRAND_GROUPS = {
  large: [at(0, 1, 2, 3, 4), at(5, 0, 1, 2, 3), at(4, 5, 0, 1)],
  medium: [at(0, 1, 2, 3), at(4, 5, 0), at(1, 2, 3), at(4, 5, 0, 1)],
  small: [at(0, 1, 2), at(3, 4, 5), at(0, 2, 4), at(1, 3, 5), at(4, 5)],
} as const;