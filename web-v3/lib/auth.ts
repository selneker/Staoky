import type { ApiError } from './api';

export const AUTH_CODE_LENGTH = 6;
export const AUTH_RESEND_SECONDS = 30;

const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  google_unavailable:
    'La connexion avec Google n’est pas disponible pour le moment. Utilisez votre adresse e-mail.',
  google_cancelled: 'Connexion avec Google annulée. Vous pouvez réessayer ou utiliser votre adresse e-mail.',
  google_failed: 'La connexion avec Google a échoué. Réessayez ou utilisez votre adresse e-mail.',
  oauth_state: 'La vérification Google a expiré. Réessayez la connexion avec Google.',
  account_disabled: 'Ce compte est suspendu. Écrivez au support pour le réactiver.',
};

/** Maps the `error` query parameter set by the Google callback to a readable message. */
export function initialAuthErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  return OAUTH_ERROR_MESSAGES[code] ?? 'La connexion a échoué. Réessayez.';
}

export function normalizeEmailInput(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const email = normalizeEmailInput(value);
  return email.length > 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function digitsOnly(value: string, max = AUTH_CODE_LENGTH): string {
  return value.replace(/\D/g, '').slice(0, max);
}

export function resendLabel(seconds: number, busy = false): string {
  if (busy) return 'Envoi…';
  return seconds > 0 ? `Renvoyer le code (${seconds} s)` : 'Renvoyer le code';
}

/** Error message for an OTP request or verification call, keyed off the API envelope. */
export function emailAuthErrorMessage(error: ApiError, context: 'request' | 'verify'): string {
  if (error.code === 'VALIDATION_ERROR') {
    return context === 'request'
      ? 'Saisissez une adresse e-mail valide.'
      : 'Le code doit comporter six chiffres.';
  }
  if (error.code === 'UNAUTHENTICATED') {
    return 'Code invalide ou expiré. Vérifiez les six chiffres ou demandez un nouveau code.';
  }
  if (error.code === 'RATE_LIMITED') {
    return context === 'request'
      ? 'Trop de demandes. Patientez quelques minutes avant de redemander un code.'
      : 'Trop de tentatives. Patientez quelques minutes avant de réessayer.';
  }
  if (error.code === 'NETWORK') {
    return 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.';
  }
  return 'Une erreur est survenue. Réessayez dans un instant.';
}
