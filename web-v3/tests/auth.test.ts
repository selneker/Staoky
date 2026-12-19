import { describe, expect, it } from 'vitest';
import {
  digitsOnly,
  emailAuthErrorMessage,
  initialAuthErrorMessage,
  isValidEmail,
  normalizeEmailInput,
  resendLabel,
} from '../lib/auth';

describe('auth helpers', () => {
  it('maps Google callback error codes to readable messages', () => {
    expect(initialAuthErrorMessage(undefined)).toBeNull();
    expect(initialAuthErrorMessage('google_unavailable')).toContain('Google');
    expect(initialAuthErrorMessage('google_cancelled')).toContain('annulée');
    expect(initialAuthErrorMessage('google_failed')).toContain('échoué');
    expect(initialAuthErrorMessage('oauth_state')).toContain('expiré');
    expect(initialAuthErrorMessage('account_disabled')).toContain('suspendu');
    expect(initialAuthErrorMessage('something_unknown')).toContain('échoué');
  });

  it('normalizes and validates email addresses', () => {
    expect(normalizeEmailInput('  Player@Example.MG ')).toBe('player@example.mg');
    expect(isValidEmail('player@example.mg')).toBe(true);
    expect(isValidEmail('  a@b.co ')).toBe(true);
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail('not-an-email')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail(`${'a'.repeat(255)}@example.test`)).toBe(false);
  });

  it('keeps only six digits from mixed OTP input', () => {
    expect(digitsOnly(' 12-34 56')).toBe('123456');
    expect(digitsOnly('1234567890')).toBe('123456');
    expect(digitsOnly('abc')).toBe('');
  });

  it('formats the resend countdown', () => {
    expect(resendLabel(30)).toBe('Renvoyer le code (30 s)');
    expect(resendLabel(1)).toBe('Renvoyer le code (1 s)');
    expect(resendLabel(0)).toBe('Renvoyer le code');
    expect(resendLabel(10, true)).toBe('Envoi…');
  });

  it('maps API errors per auth step', () => {
    expect(emailAuthErrorMessage({ code: 'UNAUTHENTICATED', message: '', requestId: null }, 'verify')).toContain(
      'invalide ou expiré',
    );
    expect(emailAuthErrorMessage({ code: 'RATE_LIMITED', message: '', requestId: null }, 'request')).toContain(
      'Trop de demandes',
    );
    expect(emailAuthErrorMessage({ code: 'RATE_LIMITED', message: '', requestId: null }, 'verify')).toContain(
      'Trop de tentatives',
    );
    expect(emailAuthErrorMessage({ code: 'NETWORK', message: '', requestId: null }, 'request')).toContain(
      'serveur',
    );
    expect(emailAuthErrorMessage({ code: 'VALIDATION_ERROR', message: '', requestId: null }, 'request')).toContain(
      'adresse e-mail valide',
    );
  });
});
