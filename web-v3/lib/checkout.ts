import type { ApiError } from './api';
import type { RequirementField } from './catalogue';

/** The API is polled at this cadence until the order reaches a terminal state. */
export const CHECKOUT_POLL_INTERVAL_MS = 5_000;

/** Stop polling at these: nothing the customer can do changes them. */
export const TERMINAL_ORDER_STATUSES = [
  'DELIVERED',
  'REFUNDED',
  'REVIEW_REQUIRED',
  'DELIVERY_FAILED',
  'EXPIRED',
  'CANCELED',
] as const;

export function isTerminalOrderStatus(status: string): boolean {
  return (TERMINAL_ORDER_STATUSES as readonly string[]).includes(status);
}

const PLAYER_ID_PATTERN = /^[A-Za-z0-9._:@#-]{1,64}$/;

/** The API rejects spaces: the display form `884 221 007` is stripped before sending. */
export function normalizePlayerId(value: string): string {
  return value.replace(/\s+/g, '');
}

export function playerIdError(value: string): string | null {
  const playerId = normalizePlayerId(value);
  if (!playerId) return 'Saisissez votre identifiant de jeu.';
  if (!PLAYER_ID_PATTERN.test(playerId)) {
    return 'Identifiant invalide : lettres, chiffres et . _ : @ # - uniquement (64 caractères max).';
  }
  return null;
}

export function requirementError(field: RequirementField, raw: string): string | null {
  const value = raw.trim();
  const options = field.selectOptions ?? [];
  // A single-option field is filled by the API; the form never asks for it.
  if (options.length === 1) return null;
  if (options.length > 1) {
    if (!value) return 'Choisissez une option.';
    return options.includes(value) ? null : 'Option invalide.';
  }
  if (!value) return field.required ? 'Ce champ est requis.' : null;
  if (field.minLength !== undefined && value.length < field.minLength) {
    return `Au moins ${field.minLength} caractères.`;
  }
  if (field.maxLength !== undefined && value.length > field.maxLength) {
    return `Au plus ${field.maxLength} caractères.`;
  }
  return null;
}

export function requirementErrors(
  fields: readonly RequirementField[],
  values: Record<string, string>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const message = requirementError(field, values[field.fieldName] ?? '');
    if (message) errors[field.fieldName] = message;
  }
  return errors;
}

/** Only the fields the customer filled; the API auto-fills single-option fields. */
export function collectRequirements(
  fields: readonly RequirementField[],
  values: Record<string, string>,
): Record<string, string> {
  const output: Record<string, string> = {};
  for (const field of fields) {
    const value = (values[field.fieldName] ?? '').trim();
    if (value) output[field.fieldName] = value;
  }
  return output;
}

export type ErrorContext = 'player' | 'request' | 'verify' | 'order' | 'status';

export function checkoutErrorMessage(error: ApiError, context: ErrorContext): string {
  switch (error.code) {
    case 'VALIDATION_ERROR':
      if (context === 'player') return 'Vérifiez l’identifiant et les champs demandés.';
      if (context === 'verify') return 'Le code doit comporter six chiffres.';
      return 'Une information est invalide. Vérifiez le formulaire et réessayez.';
    case 'UNAUTHENTICATED':
      return context === 'verify'
        ? 'Code invalide ou expiré. Demandez un nouveau code.'
        : 'Votre session a expiré. Rechargez la page pour continuer.';
    case 'PLAYER_NOT_FOUND':
      return 'Cet identifiant de jeu est introuvable. Vérifiez-le et réessayez.';
    case 'GAME_NOT_ALLOWED':
      return 'Ce jeu ne fait pas partie de votre formule actuelle.';
    case 'MEMBERSHIP_REQUIRED':
      return 'Une formule est nécessaire pour commander. Activez l’offre gratuite pour continuer.';
    case 'CONFLICT':
      return 'Cette offre a changé (stock, édition ou paiement). Revenez au jeu et recommencez.';
    case 'RATE_LIMITED':
      return 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';
    case 'UPSTREAM_ERROR':
      return 'La vérification du joueur est momentanément indisponible. Réessayez dans un instant.';
    case 'FORBIDDEN':
      return 'Votre session a expiré. Rechargez la page pour continuer.';
    case 'NOT_FOUND':
      return 'Commande introuvable.';
    case 'NETWORK':
      return 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.';
    default:
      return 'Une erreur est survenue. Réessayez dans un instant.';
  }
}

export interface OrderStatusCopy {
  title: string;
  detail: string;
  done: boolean;
}

export function orderStatusCopy(status: string): OrderStatusCopy {
  switch (status) {
    case 'DELIVERED':
      return { title: 'Commande livrée', detail: 'Le pack a été crédité sur votre identifiant.', done: true };
    case 'REFUNDED':
      return { title: 'Commande remboursée', detail: 'Le remboursement a été enregistré.', done: true };
    case 'REVIEW_REQUIRED':
      return { title: 'Commande en vérification', detail: 'Notre équipe vérifie le paiement et revient vers vous.', done: true };
    case 'DELIVERY_FAILED':
      return { title: 'Livraison interrompue', detail: 'Une nouvelle tentative est programmée automatiquement.', done: true };
    case 'EXPIRED':
      return { title: 'Délai de paiement écoulé', detail: 'Aucun débit n’a été effectué. Vous pouvez recommander.', done: true };
    case 'CANCELED':
      return { title: 'Commande annulée', detail: 'Cette commande a été annulée.', done: true };
    case 'PAID':
      return { title: 'Paiement reçu', detail: 'Le pack est en cours d’envoi.', done: false };
    case 'SUBMITTING':
    case 'SUBMITTED':
      return { title: 'Envoi en cours', detail: 'Le pack est en cours d’envoi au fournisseur.', done: false };
    case 'AWAITING_PAYMENT':
    default:
      return { title: 'En attente du paiement', detail: 'Le paiement n’a pas encore été reçu.', done: false };
  }
}