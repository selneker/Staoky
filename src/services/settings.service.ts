import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { appSettings } from '../db/schema';

export type SettingKey =
  | 'fx_usd_mga'
  | 'topup_margin_mga'
  | 'orange_money_number'
  | 'orange_money_name'
  | 'catalog_sync'
  | 'reviews_min_orders'
  | 'game_artwork';

interface EffectiveConfig {
  fxUsdMga: number;
  topupMarginMga: number;
  orangeMoneyNumber: string | undefined;
  orangeMoneyName: string;
}

/**
 * Business knobs the owner can change without a redeploy (prices move with the
 * exchange rate). Environment values are the fallback, DB values win.
 */
export async function loadEffectiveConfig(db: Db, fallback: EffectiveConfig): Promise<EffectiveConfig> {
  const rows = await db.select().from(appSettings);
  const map = new Map(rows.map((row) => [row.key, row.value]));
  const number = (key: SettingKey, value: number): number => {
    const raw = map.get(key);
    const parsed = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : value;
  };
  const text = (key: SettingKey, value: string | undefined): string | undefined => {
    const raw = map.get(key);
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : value;
  };
  return {
    fxUsdMga: number('fx_usd_mga', fallback.fxUsdMga),
    topupMarginMga: number('topup_margin_mga', fallback.topupMarginMga),
    orangeMoneyNumber: text('orange_money_number', fallback.orangeMoneyNumber),
    orangeMoneyName: text('orange_money_name', fallback.orangeMoneyName) ?? fallback.orangeMoneyName,
  };
}

export async function saveSetting(db: Db, key: SettingKey, value: unknown): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: sql`now()` } });
}

export async function listSettings(db: Db) {
  return db.select().from(appSettings);
}

export async function getSetting(db: Db, key: SettingKey) {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return row?.value;
}

export async function deleteSetting(db: Db, key: SettingKey): Promise<void> {
  await db.delete(appSettings).where(and(eq(appSettings.key, key)));
}
