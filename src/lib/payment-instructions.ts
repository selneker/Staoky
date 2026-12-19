import type { AppConfig } from '../env';

export interface PaymentInstructions {
  method: 'ORANGE_MONEY';
  operator: 'ORANGE_MONEY';
  number: string | null;
  accountName: string;
  amountMga: number;
  reference: string;
  expiresAt: string;
  steps: string[];
}

/** Recipient details frozen on the payment when it is created. */
export interface PaymentInstructionsSnapshot {
  number: string | null;
  accountName: string;
}

export function paymentInstructionsSnapshot(input: {
  number: string | undefined;
  name: string;
}): PaymentInstructionsSnapshot {
  return { number: input.number ?? null, accountName: input.name };
}

export function paymentInstructionsFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
): PaymentInstructionsSnapshot | null {
  const raw = metadata?.instructions;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const number = typeof record.number === 'string' ? record.number : null;
  const accountName = typeof record.accountName === 'string' ? record.accountName : null;
  return accountName ? { number, accountName } : null;
}

/**
 * Rebuilds instructions for an existing payment. The original recipient snapshot
 * wins; legacy payments without one fall back to the current effective config.
 */
export function paymentInstructionsFor(
  config: AppConfig,
  payment: {
    reference: string;
    expectedAmountMga: number;
    expiresAt: Date;
    metadata?: Record<string, unknown> | null;
  },
  fallback: { number: string | undefined; name: string },
): PaymentInstructions {
  const snapshot = paymentInstructionsFromMetadata(payment.metadata);
  return paymentInstructions(config, {
    number: snapshot !== null ? (snapshot.number ?? null) : fallback.number,
    name: snapshot !== null ? snapshot.accountName : fallback.name,
    amountMga: payment.expectedAmountMga,
    reference: payment.reference,
    expiresAt: payment.expiresAt,
  });
}

/**
 * The customer pays from their own Orange Money account to the shop number,
 * writing the payment reference in the transfer message so the SMS can be
 * matched automatically.
 */
export function paymentInstructions(
  config: AppConfig,
  input: { number: string | null | undefined; name: string; amountMga: number; reference: string; expiresAt: Date },
): PaymentInstructions {
  // An explicit null is a frozen "no number at issue time"; undefined keeps the
  // historical fallback to the configured shop line for callers without a snapshot.
  const number = input.number === undefined ? (config.orangeMoney.number ?? null) : input.number;
  return {
    method: 'ORANGE_MONEY',
    operator: 'ORANGE_MONEY',
    number,
    accountName: input.name,
    amountMga: input.amountMga,
    reference: input.reference,
    expiresAt: input.expiresAt.toISOString(),
    steps: [
      `Open Orange Money and choose "Transfert d'argent".`,
      `Send ${input.amountMga} Ar to ${number ?? 'the shop number'}.`,
      `Put ${input.reference} in the message/reason field so the payment is matched automatically.`,
      'The top-up is delivered automatically a few seconds after the SMS is received.',
    ],
  };
}
