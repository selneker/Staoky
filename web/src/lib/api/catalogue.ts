import { api } from './client';
import type { GameDetail, GameSummary, Plan, Product, RequirementField, Session } from './types';

export function listGames() {
  return api<{ games: GameSummary[] }>('/v1/games');
}

export function getGame(code: string) {
  return api<{ game: GameDetail }>(`/v1/games/${encodeURIComponent(code.toUpperCase())}`);
}

export function listPlans() {
  return api<{ plans: Plan[] }>('/v1/plans');
}

export function getSession() {
  return api<Session>('/v1/auth/session');
}

/** `requirements` is untyped JSON from the supplier: keep only entries shaped like a field. */
export function requirementFields(product: Product): RequirementField[] {
  if (!Array.isArray(product.requirements)) return [];
  return product.requirements.flatMap((raw): RequirementField[] => {
    if (typeof raw !== 'object' || raw === null || typeof (raw as { fieldName?: unknown }).fieldName !== 'string') return [];
    const field = raw as Record<string, unknown>;
    return [
      {
        fieldName: field.fieldName as string,
        dataType: typeof field.dataType === 'string' ? field.dataType : 'text',
        placeholder: typeof field.placeholder === 'string' ? field.placeholder : undefined,
        selectOptions: Array.isArray(field.selectOptions) ? field.selectOptions.filter((o): o is string => typeof o === 'string') : undefined,
        required: field.required !== false,
        minLength: typeof field.minLength === 'number' ? field.minLength : undefined,
        maxLength: typeof field.maxLength === 'number' ? field.maxLength : undefined,
      },
    ];
  });
}
