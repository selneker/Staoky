import { and, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games } from '../db/schema';
import { allowedGame } from '../catalog/allowed';
import { isComplete, pickArtwork, type ArtworkEntry, type ArtworkStatus } from '../catalog/artwork';
import { igdbReady, igdbSearch } from '../integrations/igdb/client';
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

export interface ArtworkRegistry {
  updatedAt: string;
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
    return value as ArtworkRegistry;
  }
  return { updatedAt: '', entries: {} };
}

/** Keyed by canonical slug, so every regional edition of a game shares its artwork. */
export async function artworkMap(db: Db): Promise<Record<string, PublicArtwork>> {
  const { entries } = await loadArtworkRegistry(db);
  const out: Record<string, PublicArtwork> = {};
  for (const [slug, entry] of Object.entries(entries)) {
    if (entry.status !== 'verified') continue;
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
  if (limit <= 0 || !igdbReady(ctx.config.igdb)) return report;

  const registry = await loadArtworkRegistry(ctx.db);
  const all = await sellableGames(ctx.db);
  const now = Date.now();

  const todo = all
    .filter(({ slug }) => {
      const entry = registry.entries[slug];
      if (!entry) return true;
      if (entry.status === 'verified' || entry.status === 'needs_review') return false;
      return now - new Date(entry.checkedAt).getTime() > RETRY_MISSING_MS;
    })
    .slice(0, limit);
  report.pending = all.filter(({ slug }) => registry.entries[slug] === undefined).length;

  for (const game of todo) {
    try {
      const candidates = await igdbSearch(ctx.config.igdb, game.name);
      const entry = pickArtwork(game.name, candidates);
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
    await saveSetting(ctx.db, 'game_artwork', registry);
  }

  logger.info('artwork.batch', { ...report, checked: registry.updatedAt });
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
      checkedAt: entry.checkedAt,
    });
  }

  return audit;
}