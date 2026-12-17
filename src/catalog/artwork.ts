import { companiesOf, igdbImage, type IgdbGame } from '../integrations/igdb/client';

/**
 * Turns IGDB candidates into one registry entry, by rule and never by guess.
 *
 * - one exact normalized name → `verified`, with the artwork IGDB holds;
 * - several exact names, or a name that is ours plus or minus a qualifier
 *   ("Free Fire" vs "Free Fire MAX") → `needs_review`, with no artwork assigned;
 * - nothing close → `missing`.
 *
 * A wrong picture is worse than a monogram, so only `verified` entries ever reach
 * the site.
 */
export type ArtworkStatus = 'verified' | 'needs_review' | 'missing';

export interface ArtworkEntry {
  status: ArtworkStatus;
  igdbGameId: number | null;
  /** The IGDB title the entry is about, when one was chosen. */
  matchedName: string | null;
  /** Landscape promotional image (16:9-ish), for cards and the detail hero. */
  coverImage: string | null;
  /** Square box art, for the compact icon next to the name. */
  iconImage: string | null;
  imageSource: 'igdb' | null;
  /** Developers and publishers IGDB reports, kept for the audit trail. */
  companies: string[];
  /** What IGDB answered when the match was not certain. */
  candidates: string[];
  checkedAt: string;
}

/** Case, accents and punctuation are how a name is typed, not part of the title. */
export function normalizeGameName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Our name with a qualifier added or removed: close enough to look at, not to accept. */
function isNearMatch(ours: string, theirs: string): boolean {
  if (ours.length < 4 || theirs.length < 4) return false;
  return ` ${theirs} `.includes(` ${ours} `) || ` ${ours} `.includes(` ${theirs} `);
}

function entryOf(status: ArtworkStatus, checkedAt: string, extra: Partial<ArtworkEntry> = {}): ArtworkEntry {
  return {
    status,
    igdbGameId: null,
    matchedName: null,
    coverImage: null,
    iconImage: null,
    imageSource: null,
    companies: [],
    candidates: [],
    checkedAt,
    ...extra,
  };
}

export function pickArtwork(name: string, candidates: IgdbGame[], now: Date = new Date()): ArtworkEntry {
  const checkedAt = now.toISOString();
  const ours = normalizeGameName(name);
  if (ours === '') return entryOf('missing', checkedAt);

  const exact = candidates.filter((candidate) => normalizeGameName(candidate.name) === ours);

  if (exact.length === 1) {
    const game = exact[0]!;
    // Landscape first (official art, then a screenshot); a title IGDB only has box
    // art for still gets a picture, cropped by the card, rather than a monogram.
    const landscape = game.artworks?.[0]?.image_id ?? game.screenshots?.[0]?.image_id ?? game.cover?.image_id;
    return entryOf('verified', checkedAt, {
      igdbGameId: game.id,
      matchedName: game.name,
      coverImage: igdbImage(landscape, 't_1080p'),
      iconImage: igdbImage(game.cover?.image_id, 't_cover_big'),
      imageSource: 'igdb',
      companies: companiesOf(game),
    });
  }

  if (exact.length > 1) {
    return entryOf('needs_review', checkedAt, { candidates: exact.map((game) => game.name).slice(0, 5) });
  }

  const near = candidates
    .filter((candidate) => isNearMatch(ours, normalizeGameName(candidate.name)))
    .map((game) => game.name)
    .slice(0, 5);
  if (near.length > 0) return entryOf('needs_review', checkedAt, { candidates: near });

  return entryOf('missing', checkedAt);
}

/** Entry with both images: what "visually complete" means in the audit. */
export function isComplete(entry: ArtworkEntry): boolean {
  return entry.status === 'verified' && entry.coverImage !== null && entry.iconImage !== null;
}