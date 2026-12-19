/**
 * The games in the trust strip, and the official domain Brandfetch resolves to
 * their brand. The strip cycles through these; `/api/brand-logo/[slug]` is the
 * only place the API key is used.
 */
export interface BrandGame {
  slug: string;
  name: string;
  domain: string;
}

export const BRAND_GAMES: BrandGame[] = [
  { slug: 'free-fire', name: 'Free Fire', domain: 'garena.com' },
  { slug: 'pubg-mobile', name: 'PUBG Mobile', domain: 'pubgmobile.com' },
  { slug: 'mobile-legends-bang-bang', name: 'Mobile Legends', domain: 'mobilelegends.com' },
  { slug: 'call-of-duty-mobile', name: 'Call of Duty', domain: 'callofduty.com' },
  { slug: 'efootball', name: 'eFootball', domain: 'efootball.com' },
  { slug: 'genshin-impact', name: 'Genshin Impact', domain: 'genshinimpact.com' },
  { slug: 'roblox', name: 'Roblox', domain: 'roblox.com' },
  { slug: 'wild-rift', name: 'Wild Rift', domain: 'leagueoflegends.com' },
  { slug: 'honkai-star-rail', name: 'Honkai: Star Rail', domain: 'honkaistarrail.com' },
  { slug: 'zenless-zone-zero', name: 'Zenless Zone Zero', domain: 'zenlesszonezero.com' },
  { slug: 'solo-leveling-arise', name: 'Solo Leveling: ARISE', domain: 'sololevelingarise.com' },
  { slug: 'legend-of-neverland', name: 'Legend of Neverland', domain: 'legendofneverland.com' },
  { slug: 'ragnarok-origin', name: 'Ragnarok Origin', domain: 'ragnarokorigin.com' },
  { slug: 'etheria-restart', name: 'Etheria: Restart', domain: 'etheriarestart.com' },
];

/** One group of five, five and four at desktop, three or four below. */
export const BRAND_GROUPS = {
  large: [BRAND_GAMES.slice(0, 5), BRAND_GAMES.slice(5, 10), BRAND_GAMES.slice(10)],
  medium: [
    BRAND_GAMES.slice(0, 4),
    BRAND_GAMES.slice(4, 7),
    BRAND_GAMES.slice(7, 10),
    BRAND_GAMES.slice(10),
  ],
  small: [
    BRAND_GAMES.slice(0, 3),
    BRAND_GAMES.slice(3, 6),
    BRAND_GAMES.slice(6, 9),
    BRAND_GAMES.slice(9, 12),
    BRAND_GAMES.slice(12),
  ],
} as const;