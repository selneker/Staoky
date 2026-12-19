import { and, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games } from '../db/schema';
import { allowedGame } from '../catalog/allowed';
import { isComplete, pickArtwork, type ArtworkEntry, type ArtworkStatus } from '../catalog/artwork';
import { igdbAlias } from '../catalog/artwork-aliases';
import { MANUAL_ARTWORK, manualArtwork } from '../catalog/artwork-manual';
import { igdbById, igdbByName, igdbReady, igdbSearch } from '../integrations/igdb/client';
import { logger } from '../lib/logger';
import type { ServiceContext } from './context';
import { getSetting, saveSetting } from './settings.service';

/**
 * Three games per five-minute run: 76 titles fill in half an hour, and one
 * invocation stays inside the Worker's CPU and subrequest budget.
 */
export const ARTWORK_BATCH = 3;

/** A title IGDB does not know this week may be added later: retry a miss, slowly. */
const RETRY_MISSING_MS = 7 * 86_400_000;

/**
 * Bumped when the matching rules change. Entries that are not `verified` are then
 * looked at once more; a confirmed match is never re-queried.
 */
export const ARTWORK_RULES = 7;

export interface ArtworkRegistry {
  updatedAt: string;
  /** The rules the undecided entries were judged with. */
  rules: number;
  entries: Record<string, ArtworkEntry>;
}

/** What the storefront reads: confirmed artwork only, never a pending guess. */
export interface PublicArtwork {
  coverImage: string | null;
  iconImage: string | null;
  imageStatus: ArtworkStatus;
}

export interface ArtworkGame {
  slug: string;
  name: string;
}

export async function loadArtworkRegistry(db: Db): Promise<ArtworkRegistry> {
  const value = await getSetting(db, 'game_artwork');
  if (value !== null && typeof value === 'object' && 'entries' in value) {
    const registry = value as ArtworkRegistry;
    return { ...registry, rules: registry.rules ?? 0 };
  }
  return { updatedAt: '', rules: 0, entries: {} };
}

/**
 * Keyed by canonical slug, so every regional edition of a game shares its artwork.
 * A vendored entry (official store asset) wins over the IGDB registry.
 */
export async function artworkMap(db: Db): Promise<Record<string, PublicArtwork>> {
  const { entries } = await loadArtworkRegistry(db);
  const out: Record<string, PublicArtwork> = {};
  for (const [slug, manual] of Object.entries(MANUAL_ARTWORK)) {
    out[slug] = { coverImage: manual.coverImage, iconImage: manual.iconImage, imageStatus: 'verified' };
  }
  for (const [slug, entry] of Object.entries(entries)) {
    if (entry.status !== 'verified' || MANUAL_ARTWORK[slug]) continue;
    out[slug] = { coverImage: entry.coverImage, iconImage: entry.iconImage, imageStatus: entry.status };
  }
  return out;
}

/** Only the games actually on sale: an allowlist entry with no active row has no page. */
async function sellableGames(db: Db): Promise<ArtworkGame[]> {
  const rows = await db
    .selectDistinct({ bigCategoryId: games.bigCategoryId })
    .from(games)
    .where(and(eq(games.isActive, true), isNotNull(games.bigCategoryId)));

  const out: ArtworkGame[] = [];
  for (const row of rows) {
    const game = allowedGame(row.bigCategoryId);
    if (game) out.push({ slug: game.slug, name: game.name });
  }
  return out.sort((a, b) => a.slug.localeCompare(b.slug));
}

export interface ArtworkBatchReport {
  processed: number;
  verified: number;
  missing: number;
  needsReview: number;
  /** Provider failures: left pending, not counted as a missing game. */
  failed: number;
  pending: number;
}

/**
 * Resolves a bounded batch. A verified entry is never queried again, a `needs_review`
 * waits for a human, and a `missing` is retried at most weekly.
 */
export async function resolveArtworkBatch(
  ctx: ServiceContext,
  limit = ARTWORK_BATCH,
): Promise<ArtworkBatchReport> {
  const report: ArtworkBatchReport = { processed: 0, verified: 0, missing: 0, needsReview: 0, failed: 0, pending: 0 };
  // Without credentials the step stays idle instead of hammering Twitch with 401s.
  if (limit <= 0 || !igdbReady(ctx.config.igdb)) {
    logger.info('artwork.idle', { configured: igdbReady(ctx.config.igdb), limit });
    return report;
  }

  const registry = await loadArtworkRegistry(ctx.db);
  // A vendored entry is final: never spend an IGDB call on it.
  const all = (await sellableGames(ctx.db)).filter((game) => !manualArtwork(game.slug));
  const now = Date.now();

  const rulesChanged = registry.rules < ARTWORK_RULES;
  const todo = all
    .filter(({ slug }) => {
      const entry = registry.entries[slug];
      if (!entry) return true;
      // A newer rule re-opens what it decided badly before — an undecided entry or a
      // match with a hole in it — one entry at a time: the version is stamped per
      // entry, so a batch cannot swallow the rest.
      const complete = entry.status === 'verified' && entry.coverImage !== null && entry.iconImage !== null;
      const alias = igdbAlias(slug);
      // A pinned id that disagrees with the stored record is a wrong game, not a detail.
      if (alias && entry.igdbGameId !== alias.id) return true;
      if ((entry.rules ?? 0) < ARTWORK_RULES && !complete) return true;
      if (entry.status === 'verified' || entry.status === 'needs_review') return false;
      return now - new Date(entry.checkedAt).getTime() > RETRY_MISSING_MS;
    })
    .slice(0, limit);
  report.pending = all.filter(({ slug }) => registry.entries[slug] === undefined).length;

  for (const game of todo) {
    try {
      // An official alias first (exact name), then our own name (exact), then the
      // fuzzy search: the base game is never buried under a spin-off.
      const alias = igdbAlias(game.slug);
      let candidates = alias ? await igdbById(ctx.config.igdb, alias.id) : [];
      let lookup: ArtworkEntry['lookup'] = 'alias';
      if (candidates.length === 0) {
        candidates = await igdbByName(ctx.config.igdb, game.name);
        lookup = 'exact';
      }
      if (candidates.length === 0) {
        candidates = await igdbSearch(ctx.config.igdb, game.name);
        lookup = 'search';
      }
      const entry = pickArtwork(alias?.name ?? game.name, candidates, undefined, lookup);
      entry.rules = ARTWORK_RULES;
      registry.entries[game.slug] = entry;
      report.processed += 1;
      if (entry.status === 'verified') report.verified += 1;
      else if (entry.status === 'missing') report.missing += 1;
      else report.needsReview += 1;
    } catch (error) {
      // A provider outage is not a missing game: the next run picks it up again.
      report.failed += 1;
      logger.warn('artwork.lookup_failed', {
        slug: game.slug,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (report.processed > 0) {
    registry.updatedAt = new Date().toISOString();
    registry.rules = ARTWORK_RULES;
    await saveSetting(ctx.db, 'game_artwork', registry);
  }

  logger.info('artwork.batch', { ...report, checked: registry.updatedAt, rules: registry.rules, rulesChanged });
  return report;
}

export interface ArtworkAuditRow {
  slug: string;
  name: string;
  status: ArtworkStatus | 'pending';
  coverImage: string | null;
  iconImage: string | null;
  igdbGameId: number | null;
  companies: string[];
  candidates: string[];
  /** Where the asset came from when it was not IGDB. */
  provider: string | null;
  sourceUrl: string | null;
  checkedAt: string | null;
}

export interface ArtworkAudit {
  total: number;
  /** Matched with both images: nothing left to do. */
  complete: number;
  /** Matched, but IGDB holds no landscape or no cover. */
  incomplete: number;
  missing: number;
  needsReview: number;
  pending: number;
  updatedAt: string;
  rows: ArtworkAuditRow[];
}

export async function artworkAudit(db: Db): Promise<ArtworkAudit> {
  const registry = await loadArtworkRegistry(db);
  const all = await sellableGames(db);
  const audit: ArtworkAudit = {
    total: all.length,
    complete: 0,
    incomplete: 0,
    missing: 0,
    needsReview: 0,
    pending: 0,
    updatedAt: registry.updatedAt,
    rows: [],
  };

  for (const game of all) {
    // A vendored asset is verified by construction: it was checked when it was added.
    const manual = manualArtwork(game.slug);
    if (manual) {
      audit.complete += 1;
      audit.rows.push({
        slug: game.slug,
        name: game.name,
        status: 'verified',
        coverImage: manual.coverImage,
        iconImage: manual.iconImage,
        igdbGameId: null,
        companies: [],
        candidates: [],
        provider: manual.provider,
        sourceUrl: manual.sourcePage,
        checkedAt: null,
      });
      continue;
    }

    const entry = registry.entries[game.slug];
    if (!entry) {
      audit.pending += 1;
      audit.rows.push({
        slug: game.slug,
        name: game.name,
        status: 'pending',
        coverImage: null,
        iconImage: null,
        igdbGameId: null,
        companies: [],
        candidates: [],
        provider: null,
        sourceUrl: null,
        checkedAt: null,
      });
      continue;
    }

    if (entry.status === 'verified') {
      if (isComplete(entry)) audit.complete += 1;
      else audit.incomplete += 1;
    } else if (entry.status === 'missing') {
      audit.missing += 1;
    } else {
      audit.needsReview += 1;
    }

    audit.rows.push({
      slug: game.slug,
      name: game.name,
      status: entry.status,
      coverImage: entry.coverImage,
      iconImage: entry.iconImage,
      igdbGameId: entry.igdbGameId,
      companies: entry.companies,
      candidates: entry.candidates,
      provider: entry.imageSource === 'igdb' ? 'IGDB' : null,
      sourceUrl: null,
      checkedAt: entry.checkedAt,
    });
  }

  return audit;
}