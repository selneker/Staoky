/**
 * Shapes the catalogue API returns, plus the two things the site adds to them:
 * the local artwork a canonical game may have, and the French label of a
 * product kind. Prices, counts and availability always come from the API.
 */

export interface ApiGenreGame {
  slug: string;
  name: string;
  /** The regional edition a card links to (the one with the most packs). */
  code: string;
  productCount: number;
  editionCount: number;
}

export interface ApiGenre {
  id: string;
  name: string;
  gameCount: number;
  productCount: number;
  /** Enough distinct games for the homepage marquee; below it, the genre stays on /games. */
  meetsThreshold: boolean;
  games: ApiGenreGame[];
}

export interface ApiGame {
  id: string;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  regionNote: string | null;
  bigCategoryId: number | null;
  bigCategoryName: string | null;
  genre: string | null;
  genreName: string | null;
  canonicalSlug: string | null;
  productCount: number;
  minPriceMga: number | null;
}

/** A supplier field the pack needs before an order can be sent (server, zone, …). */
export interface RequirementField {
  fieldName: string;
  dataType: string;
  placeholder?: string;
  selectOptions?: string[];
  required: boolean;
  minLength?: number;
  maxLength?: number;
}

export interface ApiProduct {
  id: string;
  name: string;
  description: string | null;
  kind: ProductKind;
  priceMga: number;
  inStock: boolean;
  requirements?: RequirementField[] | null;
}

export interface ApiGameDetail extends ApiGame {
  canonical: { parentId: number; slug: string; name: string; genre: string } | null;
  kinds: Array<{ kind: ProductKind; count: number }>;
  products: ApiProduct[];
  variants: Array<{ code: string; name: string; regionNote: string | null; regionLabel: string }>;
  /** Every edition of the game with its own packs: the detail page switches region in place. */
  editions: ApiEdition[];
}

/** One regional edition: what the region selector lists, and the packs behind it. */
export interface ApiEdition {
  /** The edition `games.id`, required by the order API as `gameId`. */
  id: string;
  code: string;
  name: string;
  /** Display name: the region alone when the mapping is reliable, else the supplier label. */
  regionLabel: string;
  regionNote: string | null;
  kinds: Array<{ kind: ProductKind; count: number }>;
  products: ApiProduct[];
}

export type ProductKind = 'currency' | 'subscription' | 'pass' | 'bundle' | 'other';

/**
 * Confirmed artwork the API resolved for one canonical game. Keyed by canonical
 * slug, so every regional edition shares the same images.
 */
export interface ApiArtwork {
  coverImage: string | null;
  iconImage: string | null;
  imageStatus: 'verified';
}

export type ArtworkMap = Record<string, ApiArtwork>;

/** The only kinds the database accepts, in the order the site shows them. */
export const PRODUCT_KIND_ORDER: ProductKind[] = ['currency', 'subscription', 'pass', 'bundle', 'other'];

export const KIND_LABELS: Record<ProductKind, string> = {
  currency: 'Monnaie',
  subscription: 'Abonnements',
  pass: 'Pass',
  bundle: 'Bundles',
  other: 'Autres',
};

/**
 * Artwork the repository actually holds, keyed by canonical slug. The supplier
 * gives us no image, so a game missing here renders its monogram rather than a
 * borrowed or broken picture.
 */
export const GAME_ART: Record<string, string> = {
  'free-fire': '/games/free-fire.webp',
  'pubg-mobile': '/games/pubg-mobile.webp',
  'mobile-legends-bang-bang': '/games/mobile-legends.webp',
  'call-of-duty-mobile': '/games/call-of-duty.webp',
  efootball: '/games/efootball.webp',
  'genshin-impact': '/games/genshin-impact.webp',
  roblox: '/games/roblox.webp',
};

export function artFor(slug: string | null | undefined): string | null {
  return slug ? (GAME_ART[slug] ?? null) : null;
}

/**
 * Landscape artwork for a card or a hero: the confirmed API artwork first, the
 * copy the repository holds as a fallback, the monogram when neither exists.
 */
export function coverFor(slug: string | null | undefined, artwork?: ApiArtwork | null): string | null {
  return artwork?.coverImage ?? artFor(slug);
}

/** Square artwork for a compact icon, same order of preference. */
export function iconFor(slug: string | null | undefined, artwork?: ApiArtwork | null): string | null {
  return artwork?.iconImage ?? artFor(slug);
}

/**
 * The IGDB rendition of a cover sized for a card (bounded to 940 × 529 instead
 * of 1920 × 1080, about a third of the bytes) and for a mark inside a title
 * (square, 180 px). A URL without those IGDB size segments comes back as is.
 */
export function cardCover(url: string): string {
  return url.replace('/t_1080p/', '/t_screenshot_big/');
}

export function markImage(url: string): string {
  return url.replace('/t_cover_big/', '/t_thumb_2x/');
}

/**
 * Portrait artwork for the phone-shaped gallery card: IGDB renders the same
 * picture at 528 × 704, three times the 63 px app icon. A local file and any
 * URL without an IGDB size segment come back as is.
 */
export function posterImage(url: string): string {
  return url.replace(/\/upload\/t_[^/]+\//, '/upload/t_cover_big_2x/');
}

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'of', 'the', 'la', 'le', 'les', 'de', 'des', 'du', 'et', 'pour', 'au', 'aux',
]);

function words(name: string): string[] {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

/** The words a name is worth keeping: "Legend of the Phoenix" reads as Legend Phoenix. */
function significant(name: string): string[] {
  const all = words(name);
  const kept = all.filter((word) => !STOP_WORDS.has(word.toLowerCase()));
  return kept.length > 0 ? kept : all;
}

function candidates(name: string): string[] {
  const kept = significant(name);
  const compact = words(name).join('');
  const options = [
    kept.slice(0, 2).map((word) => word[0]).join(''),
    kept.length >= 3 ? kept.slice(0, 3).map((word) => word[0]).join('') : '',
    kept.length >= 4 ? kept.slice(0, 4).map((word) => word[0]).join('') : '',
    compact.slice(0, 4),
    compact.slice(0, 5),
  ];
  return [...new Set(options.map((option) => option.toUpperCase()).filter((option) => option.length >= 2))];
}

/**
 * Monograms for a row of games, kept unique: two titles sharing their initials
 * ("Legend of the Phoenix" and "Legend of Neverland") would otherwise draw the
 * same stamp twice, which reads as a repeated game. The first keeps its two
 * letters, the next one lengthens.
 */
export function markLabels(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const options = candidates(name);
    const label = options.find((option) => !used.has(option)) ?? `${options[0] ?? '?'}2`;
    used.add(label);
    return label;
  });
}

/** Canonical games grouped from edition rows, for the complete games page. */
export interface CanonicalGame {
  slug: string;
  name: string;
  genre: string | null;
  genreName: string | null;
  /** The edition a card links to: the one carrying the most packs. */
  code: string;
  productCount: number;
  minPriceMga: number | null;
  /** Confirmed artwork, shared by every edition of the game. */
  artwork: ApiArtwork | null;
  editions: Array<{ code: string; name: string; regionNote: string | null; productCount: number }>;
}

export function groupByCanonical(rows: ApiGame[], artwork: ArtworkMap = {}): CanonicalGame[] {
  const bySlug = new Map<string, CanonicalGame>();
  for (const row of rows) {
    if (!row.canonicalSlug) continue;
    const edition = {
      code: row.code,
      name: row.name,
      regionNote: row.regionNote,
      productCount: row.productCount,
    };
    const current = bySlug.get(row.canonicalSlug);
    if (!current) {
      bySlug.set(row.canonicalSlug, {
        slug: row.canonicalSlug,
        name: row.bigCategoryName ?? row.name,
        genre: row.genre,
        genreName: row.genreName,
        code: row.code,
        productCount: row.productCount,
        minPriceMga: row.minPriceMga,
        artwork: artwork[row.canonicalSlug] ?? null,
        editions: [edition],
      });
      continue;
    }
    current.productCount += row.productCount;
    if (row.productCount > (current.editions.find((item) => item.code === current.code)?.productCount ?? 0)) {
      current.code = row.code;
    }
    if (row.minPriceMga !== null && (current.minPriceMga === null || row.minPriceMga < current.minPriceMga)) {
      current.minPriceMga = row.minPriceMga;
    }
    current.editions.push(edition);
  }
  return [...bySlug.values()].sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name));
}