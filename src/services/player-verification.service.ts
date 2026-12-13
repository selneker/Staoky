import { and, desc, eq, gt } from 'drizzle-orm';
import { playerChecks } from '../db/schema';
import { createSupplierClient, isSupplierError } from '../integrations/s2u';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { ServiceContext } from './context';
import { findActiveProduct, requirementsOf } from './catalog.service';

export interface VerifyPlayerInput {
  productId: string;
  playerId: string;
  requirements?: Record<string, string>;
}

export interface VerifiedPlayer {
  playerId: string;
  playerName: string;
  region?: string;
  cached: boolean;
  provider: string;
}

/**
 * Validates every extra field the supplier declared for this product and
 * returns the exact map sent to Shop2Topup (`player_id` excluded: it is passed
 * separately and can never be overridden by the caller).
 */
export function buildRequirements(rawRequirements: unknown, provided: Record<string, string> = {}): Record<string, string> {
  const requirements = requirementsOf(rawRequirements);
  const output: Record<string, string> = {};

  for (const field of requirements) {
    if (field.fieldName === 'player_id') continue;
    const value = provided[field.fieldName] ?? (field.selectOptions?.length === 1 ? field.selectOptions[0] : undefined);
    if (value === undefined || value.trim() === '') {
      if (field.required) throw new AppError('VALIDATION_ERROR', `Field "${field.fieldName}" is required`);
      continue;
    }
    if (field.minLength !== undefined && value.length < field.minLength) {
      throw new AppError('VALIDATION_ERROR', `Field "${field.fieldName}" is too short`);
    }
    if (field.maxLength !== undefined && value.length > field.maxLength) {
      throw new AppError('VALIDATION_ERROR', `Field "${field.fieldName}" is too long`);
    }
    if (field.selectOptions?.length && !field.selectOptions.includes(value)) {
      throw new AppError('VALIDATION_ERROR', `Field "${field.fieldName}" must be one of the allowed values`);
    }
    output[field.fieldName] = value.trim();
  }

  // Do not silently drop fields the supplier does not know about.
  const known = new Set(requirements.map((field) => field.fieldName));
  for (const [key, value] of Object.entries(provided)) {
    if (key === 'player_id' || value.trim() === '') continue;
    if (!known.has(key)) {
      throw new AppError('VALIDATION_ERROR', `Unknown requirement field "${key}"`);
    }
  }
  return output;
}

export async function verifyPlayer(
  ctx: ServiceContext,
  customerId: string | null,
  input: VerifyPlayerInput,
): Promise<VerifiedPlayer> {
  const playerId = input.playerId.trim();
  if (!/^[A-Za-z0-9._:@#-]{1,64}$/.test(playerId)) {
    throw new AppError('VALIDATION_ERROR', 'Player ID contains unsupported characters');
  }

  const { product, game } = await findActiveProduct(ctx, input.productId);
  if (!product.inStock) throw new AppError('CONFLICT', 'This product is out of stock');
  const requirements = buildRequirements(product.requirements, input.requirements);

  const ttl = ctx.config.playerCheckCacheTtlSeconds;
  if (ttl > 0) {
    const cutoff = new Date(Date.now() - ttl * 1000);
    const [cached] = await ctx.db
      .select()
      .from(playerChecks)
      .where(
        and(
          eq(playerChecks.productId, product.id),
          eq(playerChecks.playerId, playerId),
          eq(playerChecks.status, 'SUCCESS'),
          gt(playerChecks.createdAt, cutoff),
        ),
      )
      .orderBy(desc(playerChecks.createdAt))
      .limit(1);
    if (cached?.nickname) {
      return {
        playerId,
        playerName: cached.nickname,
        region: cached.region ?? undefined,
        cached: true,
        provider: cached.provider,
      };
    }
  }

  const client = createSupplierClient(ctx.config);
  const supplierProductId = Number(product.supplierProductId);
  if (!Number.isInteger(supplierProductId)) {
    throw new AppError('INTERNAL_ERROR', 'This product is not linked to the supplier catalog');
  }

  try {
    const result = await client.validatePlayer({ productId: supplierProductId, playerId, requirements });
    // Pre-signup checks have no customer to attach: they are answered but not
    // stored. shortcut: anonymous checks leave no row; add a nullable
    // customer_id to player_checks if per-visitor pre-signup history is needed.
    if (customerId) {
      await ctx.db.insert(playerChecks).values({
        customerId,
        gameId: game.id,
        productId: product.id,
        playerId,
        playerServer: requirements.server ?? null,
        nickname: result.playerName,
        region: result.region ?? null,
        status: 'SUCCESS',
        provider: client.code,
        cached: false,
      });
    }
    return {
      playerId,
      playerName: result.playerName,
      region: result.region,
      cached: false,
      provider: client.code,
    };
  } catch (error) {
    const code = isSupplierError(error) ? error.code : 'UNKNOWN';
    const notFound = code === 'PLAYER_NOT_FOUND' || code === 'INVALID_PLAYER_ID';
    if (customerId) {
      await ctx.db.insert(playerChecks).values({
        customerId,
        gameId: game.id,
        productId: product.id,
        playerId,
        playerServer: requirements.server ?? null,
        status: notFound ? 'NOT_FOUND' : 'ERROR',
        provider: client.code,
        errorCode: code,
      });
    }
    logger.warn('player_check.failed', { productId: product.id, code });
    if (notFound) {
      throw new AppError('PLAYER_NOT_FOUND', 'This player ID was not found for the selected game');
    }
    throw new AppError('UPSTREAM_ERROR', 'Player verification is temporarily unavailable, please retry');
  }
}

/** Used when the customer confirms without re-verifying: guarantee the ID exists. */
export async function ensureVerifiedPlayer(
  ctx: ServiceContext,
  customerId: string,
  input: VerifyPlayerInput,
): Promise<VerifiedPlayer> {
  const ttl = ctx.config.playerCheckCacheTtlSeconds;
  if (ttl > 0) {
    const cutoff = new Date(Date.now() - ttl * 1000);
    const [cached] = await ctx.db
      .select()
      .from(playerChecks)
      .where(
        and(
          eq(playerChecks.customerId, customerId),
          eq(playerChecks.productId, input.productId),
          eq(playerChecks.playerId, input.playerId.trim()),
          eq(playerChecks.status, 'SUCCESS'),
          gt(playerChecks.createdAt, cutoff),
        ),
      )
      .orderBy(desc(playerChecks.createdAt))
      .limit(1);
    if (cached?.nickname) {
      return {
        playerId: cached.playerId,
        playerName: cached.nickname,
        region: cached.region ?? undefined,
        cached: true,
        provider: cached.provider,
      };
    }
  }
  return verifyPlayer(ctx, customerId, input);
}

export async function listPlayerChecks(ctx: ServiceContext, customerId: string, limit = 20) {
  return ctx.db
    .select()
    .from(playerChecks)
    .where(eq(playerChecks.customerId, customerId))
    .orderBy(desc(playerChecks.createdAt))
    .limit(limit);
}
