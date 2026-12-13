export type PaymentOperator = 'ORANGE_MONEY' | 'MVOLA';
export type SmsParseStatus = 'PARSED' | 'UNKNOWN' | 'IGNORED';

export interface SmsParseResult {
  status: SmsParseStatus;
  operator?: PaymentOperator;
  payerNumber?: string;
  /** Digits only, in Ariary. */
  amount?: string;
  transactionRef?: string;
  /** Our `ST-XXXXXX` payment reference, when the payer put it in the message. */
  referenceCode?: string;
  reason?: string;
}

/**
 * Formats confirmed on real messages (same approach as Fondeo):
 * - Orange: "Vous avez recu un transfert de 42000Ar venant du 034… Nouveau Solde: …Ar.
 *   Trans Id: PP261207.0744.1234."
 * - MVola: "65 900 Ar recu de <nom> 034… le 06/12/26 a 18:46. Raison: H. Solde: 68 299 Ar. Ref 1217721001"
 * Anything without the documented markers is UNKNOWN, never guessed.
 */
const SENDER_WHITELIST: Record<string, PaymentOperator> = {
  mvola: 'MVOLA',
  orangemoney: 'ORANGE_MONEY',
};

export function normalizeSender(sender: string): PaymentOperator | null {
  return SENDER_WHITELIST[sender.replace(/\s+/g, '').toLowerCase()] ?? null;
}

export function normalizeMsisdn(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length < 7) return null;
  if (digits.startsWith('261') && digits.length === 12) return `0${digits.slice(3)}`;
  return digits;
}

function extractAmount(message: string): string | null {
  const match = /(\d[\d\s.,]*)\s*(?:ar\b|mga\b|ariary\b)/i.exec(message);
  if (!match) return null;
  const digits = match[1]!.replace(/\D/g, '');
  return digits.length > 0 ? digits : null;
}

function extractPhone(message: string): string | null {
  const match = /(?:\+?261|0)\d(?:[\s.-]?\d){7,9}/.exec(message);
  return match ? normalizeMsisdn(match[0]) : null;
}

function extractTransId(message: string): string | null {
  const match = /trans\s*id\s*[:#]?\s*([A-Za-z0-9._-]{4,40})/i.exec(message);
  return match ? cleanRef(match[1]!) : null;
}

function extractRef(message: string): string | null {
  const match = /\bref\b\s*[:#]?\s*([A-Za-z0-9._-]{4,40})/i.exec(message);
  return match ? cleanRef(match[1]!) : null;
}

function cleanRef(value: string): string {
  return value.replace(/[._-]+$/, '');
}

function extractReferenceCode(message: string): string | null {
  // `ST-` is the current prefix; `GT-` stays accepted so a reference already
  // written down by a customer keeps working.
  const match = /\b(?:ST|GT)[\s-]?([0-9A-HJKMNP-TV-Z]{6})\b/i.exec(message);
  return match ? `ST-${match[1]!.toUpperCase()}` : null;
}

function extractReason(message: string): string | null {
  const match = /raison\s*:\s*([^\n.]{1,120})/i.exec(message);
  return match ? match[1]!.trim() : null;
}

function fold(message: string): string {
  return message.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function parseSms(input: { sender: string; message: string }): SmsParseResult {
  const operator = normalizeSender(input.sender);
  if (!operator) return { status: 'IGNORED', reason: 'SENDER_NOT_ALLOWED' };

  const payerNumber = extractPhone(input.message) ?? undefined;
  const amount = extractAmount(input.message) ?? undefined;
  const referenceCode = extractReferenceCode(input.message) ?? undefined;
  const reason = extractReason(input.message) ?? undefined;
  const unparsed: SmsParseResult = { status: 'UNKNOWN', operator, payerNumber, amount, reason, referenceCode };
  if (!payerNumber || !amount) return unparsed;

  if (operator === 'ORANGE_MONEY') {
    const transactionRef = extractTransId(input.message);
    if (!transactionRef) return unparsed;
    return { status: 'PARSED', operator, payerNumber, amount, transactionRef, referenceCode, reason };
  }

  if (!/recu|depot/.test(fold(input.message))) return unparsed;
  const transactionRef = extractRef(input.message) ?? undefined;
  return { status: 'PARSED', operator, payerNumber, amount, transactionRef, referenceCode, reason };
}
