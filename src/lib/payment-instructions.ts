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

/**
 * The customer pays from their own Orange Money account to the shop number,
 * writing the payment reference in the transfer message so the SMS can be
 * matched automatically.
 */
export function paymentInstructions(
  config: AppConfig,
  input: { number: string | undefined; name: string; amountMga: number; reference: string; expiresAt: Date },
): PaymentInstructions {
  return {
    method: 'ORANGE_MONEY',
    operator: 'ORANGE_MONEY',
    number: input.number ?? null,
    accountName: input.name,
    amountMga: input.amountMga,
    reference: input.reference,
    expiresAt: input.expiresAt.toISOString(),
    steps: [
      `Open Orange Money and choose "Transfert d'argent".`,
      `Send ${input.amountMga} Ar to ${input.number ?? config.orangeMoney.number ?? 'the shop number'}.`,
      `Put ${input.reference} in the message/reason field so the payment is matched automatically.`,
      'The top-up is delivered automatically a few seconds after the SMS is received.',
    ],
  };
}
