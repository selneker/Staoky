/** Digits-only MSISDN; a `+261` prefix becomes the local `0` form (same rule as Fondeo). */
export function normalizeMsisdn(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length < 9) return null;
  if (digits.startsWith('261') && digits.length === 12) return `0${digits.slice(3)}`;
  return digits;
}

/** Malagasy mobile prefixes: 032, 033, 034, 037, 038 + 7 digits. */
export function isMalagasyMobile(value: string | null | undefined): boolean {
  const normalized = normalizeMsisdn(value);
  return normalized !== null && /^0(32|33|34|37|38)\d{7}$/.test(normalized);
}

export function maskMsisdn(value: string | null | undefined): string {
  const normalized = normalizeMsisdn(value);
  if (!normalized || normalized.length < 6) return '***';
  return `${normalized.slice(0, 4)}***${normalized.slice(-2)}`;
}
