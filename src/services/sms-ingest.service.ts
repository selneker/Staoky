import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm';
import { customers, orderEvents, paymentEvents, payments } from '../db/schema';
import type { PaymentEvent } from '../db/schema';
import { parseSms, type PaymentOperator } from '../integrations/sms/parser';
import { sha256Hex } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { ServiceContext } from './context';
import { confirmAndApply } from './payments.service';
import { submitOrderDelivery } from './delivery.service';
import { audit } from './audit.service';

const MATCH_WINDOW_HOURS = 24;

export interface IngestInput {
  sender: string;
  message: string;
  receivedAt?: string;
  provider?: string;
  rawBody: string;
  ip?: string | null;
  requestId?: string | null;
}

export interface IngestResult {
  status: 'DUPLICATE' | 'IGNORED' | 'UNMATCHED' | 'AMBIGUOUS' | 'AMOUNT_MISMATCH' | 'MATCHED' | 'ALREADY_MATCHED';
  eventId?: string;
  paymentId?: string;
  orderId?: string;
  delivery?: string;
  reason?: string;
}

export async function ingestSms(ctx: ServiceContext, input: IngestInput): Promise<IngestResult> {
  const parsed = parseSms({ sender: input.sender, message: input.message });
  const bodyHash = await sha256Hex(input.rawBody);
  const receivedAt = parseDate(input.receivedAt);
  const operator: PaymentOperator | undefined = parsed.operator;

  const externalId = parsed.transactionRef
    ? `tx:${parsed.operator ?? 'UNKNOWN'}:${parsed.transactionRef}`
    : `hash:${bodyHash}`;

  const [event] = await ctx.db
    .insert(paymentEvents)
    .values({
      provider: 'MACRODROID',
      externalId,
      bodyHash,
      sender: input.sender,
      operator: operator ?? null,
      payerNumber: parsed.payerNumber ?? null,
      amountMga: parsed.amount ? Number(parsed.amount) : null,
      transactionRef: parsed.transactionRef ?? null,
      receivedAt,
      status: parsed.status === 'IGNORED' ? 'IGNORED' : 'UNMATCHED',
      rawPayload: { sender: input.sender, message: input.message, receivedAt: input.receivedAt ?? null, provider: input.provider },
    })
    .onConflictDoNothing({ target: [paymentEvents.provider, paymentEvents.externalId] })
    .returning();

  if (!event) {
    logger.info('sms.duplicate', { operator, ref: parsed.transactionRef });
    return { status: 'DUPLICATE', reason: 'This transaction was already received' };
  }

  if (parsed.status === 'IGNORED') {
    logger.warn('sms.ignored_sender', { sender: input.sender });
    return { status: 'IGNORED', eventId: event.id, reason: parsed.reason };
  }

  if (parsed.status === 'UNKNOWN' || !parsed.operator || !parsed.amount) {
    logger.warn('sms.unparsed', { eventId: event.id, sender: input.sender });
    return { status: 'UNMATCHED', eventId: event.id, reason: parsed.reason ?? 'MESSAGE_NOT_RECOGNIZED' };
  }

  const amount = Number(parsed.amount);
  const match = await findPaymentMatch(ctx, {
    referenceCode: parsed.referenceCode,
    payerNumber: parsed.payerNumber,
    amountMga: amount,
  });

  if (match.kind === 'NONE') {
    logger.warn('sms.unmatched', { eventId: event.id, amount, payer: parsed.payerNumber ? 'present' : 'missing' });
    return { status: 'UNMATCHED', eventId: event.id, reason: match.reason };
  }
  if (match.kind === 'AMBIGUOUS') {
    logger.warn('sms.ambiguous', { eventId: event.id, candidates: match.paymentIds.length });
    return { status: 'AMBIGUOUS', eventId: event.id, reason: 'Several pending payments match this transfer' };
  }

  const payment = match.payment;
  if (amount + ctx.config.paymentOverpayToleranceMga < payment.expectedAmountMga) {
    await ctx.db
      .update(paymentEvents)
      .set({
        status: 'AMOUNT_MISMATCH',
        paymentId: null,
        matchReason: `Expected ${payment.expectedAmountMga} Ar, received ${amount} Ar`,
      })
      .where(eq(paymentEvents.id, event.id));
    logger.warn('sms.amount_mismatch', { eventId: event.id, paymentId: payment.id, expected: payment.expectedAmountMga, amount });
    return { status: 'AMOUNT_MISMATCH', eventId: event.id, paymentId: payment.id, reason: 'Amount is lower than expected' };
  }

  // A reference code can still match a payment whose window just closed: the
  // money is real, so record it, but the effect puts the order in review
  // instead of delivering (money arrived after expiry).
  const late = payment.status === 'EXPIRED';
  const confirmed = await confirmAndApply(
    ctx,
    {
      paymentId: payment.id,
      amountMga: amount,
      payerNumber: parsed.payerNumber ?? null,
      providerTxRef: parsed.transactionRef ?? null,
      matchReason: late ? `${match.reason}:LATE` : match.reason,
    },
    { allowExpired: late },
  );

  if (!confirmed.payment) {
    await ctx.db
      .update(paymentEvents)
      .set({
        status: 'AMBIGUOUS',
        matchReason: confirmed.duplicatedTransaction
          ? 'This provider transaction is already attached to another payment'
          : 'Payment was already confirmed by another event',
      })
      .where(eq(paymentEvents.id, event.id));
    return {
      status: 'ALREADY_MATCHED',
      eventId: event.id,
      paymentId: payment.id,
      reason: 'Payment was already confirmed',
    };
  }

  await ctx.db
    .update(paymentEvents)
    .set({
      status: 'MATCHED',
      paymentId: payment.id,
      operator: parsed.operator,
      payerNumber: parsed.payerNumber ?? null,
      amountMga: amount,
      transactionRef: parsed.transactionRef ?? null,
      matchReason: match.reason,
      receivedAt,
    })
    .where(eq(paymentEvents.id, event.id));

  if (payment.orderId) {
    await ctx.db.insert(orderEvents).values({
      orderId: payment.orderId,
      type: 'PAYMENT_CONFIRMED',
      status: 'PAID',
      message: `Orange Money transfer matched (${parsed.transactionRef ?? 'no ref'})`,
      metadata: { paymentId: payment.id, eventId: event.id, matchReason: match.reason },
    });
  }

  await audit(ctx.db, {
    actorType: 'WEBHOOK',
    action: 'payment.ingested',
    targetType: 'payment',
    targetId: payment.id,
    metadata: { eventId: event.id, amount, matchReason: match.reason, overpaid: amount > payment.expectedAmountMga },
    ip: input.ip ?? null,
    requestId: input.requestId ?? null,
  });

  let delivery: string | undefined;
  if (payment.orderId && confirmed.effect && !confirmed.effect.reviewRequired) {
    try {
      const result = await submitOrderDelivery(ctx, payment.orderId);
      delivery = result.outcome;
    } catch (error) {
      // The cron reconciles; the payment must never fail because delivery did.
      logger.error('sms.delivery_trigger_failed', {
        orderId: payment.orderId,
        error: error instanceof Error ? error.message : String(error),
      });
      delivery = 'DEFERRED';
    }
  }

  return {
    status: 'MATCHED',
    eventId: event.id,
    paymentId: payment.id,
    orderId: payment.orderId ?? undefined,
    delivery,
  };
}

type MatchResult =
  | { kind: 'NONE'; reason: string }
  | { kind: 'AMBIGUOUS'; paymentIds: string[] }
  | { kind: 'MATCH'; payment: typeof payments.$inferSelect; reason: string };

async function findPaymentMatch(
  ctx: ServiceContext,
  input: { referenceCode?: string; payerNumber?: string; amountMga: number },
): Promise<MatchResult> {
  const now = new Date();
  const windowStart = new Date(now.getTime() - MATCH_WINDOW_HOURS * 3_600_000);

  if (input.referenceCode) {
    const [payment] = await ctx.db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.reference, input.referenceCode),
          inArray(payments.status, ['PENDING', 'EXPIRED']),
          gt(payments.createdAt, windowStart),
        ),
      )
      .limit(1);
    if (payment) {
      return { kind: 'MATCH', payment, reason: 'REFERENCE_CODE' };
    }
    // A reference was written but is unknown: never fall back to heuristics.
    return { kind: 'NONE', reason: `Unknown payment reference ${input.referenceCode}` };
  }

  if (!input.payerNumber) {
    return { kind: 'NONE', reason: 'NO_REFERENCE_AND_NO_PAYER_NUMBER' };
  }

  const candidates = await ctx.db
    .select({ payment: payments })
    .from(payments)
    .innerJoin(customers, eq(payments.customerId, customers.id))
    .where(
      and(
        eq(payments.status, 'PENDING'),
        eq(payments.expectedAmountMga, input.amountMga),
        eq(customers.phone, input.payerNumber),
        gt(payments.createdAt, windowStart),
      ),
    )
    .limit(3);

  if (candidates.length === 0) {
    return { kind: 'NONE', reason: 'NO_PENDING_PAYMENT_FOR_AMOUNT_AND_PHONE' };
  }
  if (candidates.length > 1) {
    return { kind: 'AMBIGUOUS', paymentIds: candidates.map((row) => row.payment.id) };
  }
  return { kind: 'MATCH', payment: candidates[0]!.payment, reason: 'PHONE_AND_AMOUNT' };
}

/** Admin action: attach an unmatched event to a payment after a manual check. */
export async function matchEventManually(
  ctx: ServiceContext,
  eventId: string,
  paymentId: string,
  adminId: string,
  requestId?: string | null,
) {
  const [event] = await ctx.db.select().from(paymentEvents).where(eq(paymentEvents.id, eventId)).limit(1);
  if (!event) throw AppError.notFound('Payment event', eventId);
  if (!['UNMATCHED', 'AMBIGUOUS', 'AMOUNT_MISMATCH'].includes(event.status)) {
    throw new AppError('CONFLICT', 'This SMS event is already resolved');
  }
  const [payment] = await ctx.db.select().from(payments).where(eq(payments.id, paymentId)).limit(1);
  if (!payment) throw AppError.notFound('Payment', paymentId);
  const late = payment.status === 'EXPIRED';
  if (payment.status !== 'PENDING' && !late) {
    throw new AppError('CONFLICT', 'This payment is no longer pending');
  }

  const amount = event.amountMga ?? payment.expectedAmountMga;
  // A manual match must not silently accept less than the price. Use the
  // dedicated "confirm payment" endpoint (with a written reason) for that.
  if (amount < payment.expectedAmountMga) {
    throw new AppError('CONFLICT', 'The transfer is lower than the expected amount');
  }
  const confirmed = await confirmAndApply(
    ctx,
    {
      paymentId,
      amountMga: amount,
      payerNumber: event.payerNumber,
      providerTxRef: event.transactionRef,
      matchReason: late ? 'MANUAL_ADMIN:LATE' : 'MANUAL_ADMIN',
    },
    { allowExpired: late },
  );
  if (!confirmed.payment) throw new AppError('CONFLICT', 'This payment could not be confirmed');

  await ctx.db
    .update(paymentEvents)
    .set({ status: 'MATCHED', paymentId, matchReason: late ? 'MANUAL_ADMIN:LATE' : 'MANUAL_ADMIN' })
    .where(eq(paymentEvents.id, eventId));

  await audit(ctx.db, {
    actorType: 'ADMIN',
    actorId: adminId,
    action: 'payment.manual_match',
    targetType: 'payment',
    targetId: paymentId,
    metadata: { eventId, amount },
    requestId: requestId ?? null,
  });

  let delivery: string | undefined;
  if (payment.orderId) {
    delivery = (await submitOrderDelivery(ctx, payment.orderId)).outcome;
  }
  return { paymentId, eventId, delivery };
}

export async function listPaymentEvents(ctx: ServiceContext, status: PaymentEvent['status'] | undefined, limit = 50) {
  const base = ctx.db.select().from(paymentEvents).$dynamic();
  const query = status ? base.where(eq(paymentEvents.status, status)) : base;
  return query.orderBy(desc(paymentEvents.createdAt)).limit(limit);
}

/** Cron: removes the raw SMS bodies after the retention period, keeps the audit trail. */
export async function redactOldPaymentEvents(ctx: ServiceContext): Promise<number> {
  const cutoff = new Date(Date.now() - ctx.config.paymentEventRetentionDays * 86_400_000);
  const rows = await ctx.db
    .update(paymentEvents)
    .set({ rawPayload: { redacted: true } })
    .where(
      and(
        sql`${paymentEvents.createdAt} < ${cutoff}`,
        sql`${paymentEvents.rawPayload} is not null`,
        sql`${paymentEvents.rawPayload} <> '{"redacted": true}'::jsonb`,
      ),
    )
    .returning({ id: paymentEvents.id });
  return rows.length;
}

function parseDate(value: string | undefined): Date {
  if (value) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  return new Date();
}
