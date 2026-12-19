/**
 * Artwork the IGDB lookup cannot provide, sourced from the publisher's own store
 * listing and vendored under `web-v3/public/games/` so the URL is ours and stable.
 *
 * Rules for a line here: the asset is the official icon or an official screenshot
 * of that exact game, taken from the publisher's listing (no fan art, no generated
 * image), stored locally, and the source page is written down. These entries win
 * over the IGDB registry and are never re-queried.
 */
export interface ManualArtwork {
  coverImage: string;
  iconImage: string;
  /** Who publishes the asset, as the store names it. */
  provider: string;
  /** The page the asset came from. */
  sourcePage: string;
}

export const MANUAL_ARTWORK: Record<string, ManualArtwork> = {
  // IGDB holds the game (id 429024) with no cover, artwork or screenshot at all.
  'age-of-magic': {
    coverImage: '/games/age-of-magic-cover.jpg',
    iconImage: '/games/age-of-magic-icon.jpg',
    provider: 'App Store — Playkot Ltd',
    sourcePage: 'https://apps.apple.com/us/app/age-of-magic-turn-based-rpg/id1175370741',
  },
};

export function manualArtwork(slug: string): ManualArtwork | undefined {
  return MANUAL_ARTWORK[slug];
}