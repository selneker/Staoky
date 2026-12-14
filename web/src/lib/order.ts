import { fr } from './i18n/fr';

/**
 * USSD transfer code of the shop's Orange Money account, with `{number}`, `{amount}` and `{reference}`.
 * Unset on purpose: the exact code for 037 75 198 33 has to be confirmed with Orange Money Madagascar
 * before it is dialled by players. While it is null, the pay button opens the dialler on the number.
 */
export const ORANGE_MONEY_USSD: string | null = import.meta.env.PUBLIC_ORANGE_MONEY_USSD?.trim() || null;

/** The French label of a supplier requirement field; an unknown field keeps its raw name. */
export function fieldLabel(name: string): string {
  return (fr.buy.fields as Record<string, string>)[name] ?? name;
}

/** What a pack asks for, in words: the player ID first, then every other supplier field. */
export function askedFieldLabels(requirements: unknown): string {
  const names: string[] = [fr.order.player];
  if (Array.isArray(requirements)) {
    for (const raw of requirements) {
      if (typeof raw === 'object' && raw !== null && typeof (raw as { fieldName?: unknown }).fieldName === 'string') {
        const name = (raw as { fieldName: string }).fieldName;
        if (name !== 'player_id') names.push(fieldLabel(name));
      }
    }
  }
  return names.join(', ');
}

export const FINAL_STATUSES = ['DELIVERED', 'REFUNDED', 'CANCELED', 'EXPIRED'] as const;

/** The player ID the API accepts (see SDUI §Game and buy panel): letters, digits and `._:@#-`. */
export function isPlayerId(raw: string): boolean {
  return /^[A-Za-z0-9._:@#-]{1,64}$/.test(raw.trim());
}

/** The `tel:` target of the pay button, or null when the shop number is unknown. */
export function payTarget(ussd: string | null, input: { number: string | null; amount: number; reference: string }): string | null {
  const number = input.number?.replace(/[\s.()-]/g, '') ?? null;
  if (number === null) return null;
  const code = ussd === null ? number : ussd.replaceAll('{number}', number).replaceAll('{amount}', String(input.amount)).replaceAll('{reference}', input.reference);
  return `tel:${encodeURIComponent(code)}`;
}

/** `12:34`, `--:--` while the deadline is unknown, or `00:00` once past it. */
export function countdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs)) return '--:--';
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function isEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}

/** The API's validation details (`[{path, message}]` as field errors, or strings) keyed by field name. */
export function fieldErrors(details: unknown): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Array.isArray(details)) return errors;
  for (const entry of details) {
    if (typeof entry === 'string') {
      const match = /^(?:body\.)?(\w+):\s*(.+)$/.exec(entry);
      if (match) errors[match[1]!] = match[2]!;
    } else if (entry && typeof entry === 'object' && typeof (entry as { path?: unknown }).path === 'string') {
      const { path, message } = entry as { path: string; message?: unknown };
      const key = path.split('.').pop() ?? path;
      if (typeof message === 'string' && !(key in errors)) errors[key] = message;
    }
  }
  return errors;
}
