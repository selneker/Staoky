import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { customers, orders, paymentEvents, payments, subscriptions } from '../db/schema';
import type { ServiceContext } from './context';

export interface Dashboard {
  generatedAt: string;
  orders: Record<string, number>;
  payments: { pendingCount: number; confirmedToday: number; revenueTodayMga: number; revenueMonthMga: number };
  memberships: { active: number; trialing: number; revenueMonthMga: number };
  profit: { deliveredTodayMga: number; deliveredMonthMga: number };
  alerts: { failedDeliveries: number; reviewRequired: number; unmatchedPayments: number; staleUploads: number };
  customers: { total: number; active: number; newThisMonth: number };
}

export async function getDashboard(ctx: ServiceContext): Promise<Dashboard> {
  const now = new Date();
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const orderCounts = await ctx.db
    .select({ status: orders.status, count: sql<number>`count(*)::int` })
    .from(orders)
    .groupBy(orders.status);

  const [paymentToday] = await ctx.db
    .select({
      count: sql<number>`count(*)::int`,
      revenue: sql<number>`coalesce(sum(${payments.amountMga}), 0)::int`,
    })
    .from(payments)
    .where(and(eq(payments.status, 'CONFIRMED'), gte(payments.confirmedAt, startOfDay)));

  const [paymentMonth] = await ctx.db
    .select({ revenue: sql<number>`coalesce(sum(${payments.amountMga}), 0)::int` })
    .from(payments)
    .where(and(eq(payments.status, 'CONFIRMED'), gte(payments.confirmedAt, startOfMonth)));

  const [pendingPayments] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(payments)
    .where(eq(payments.status, 'PENDING'));

  const [subscriptionRevenue] = await ctx.db
    .select({ revenue: sql<number>`coalesce(sum(${payments.amountMga}), 0)::int` })
    .from(payments)
    .where(
      and(
        eq(payments.status, 'CONFIRMED'),
        eq(payments.kind, 'SUBSCRIPTION'),
        gte(payments.confirmedAt, startOfMonth),
      ),
    );

  const [membershipCounts] = await ctx.db
    .select({
      active: sql<number>`count(*) filter (where ${subscriptions.status} = 'ACTIVE')::int`,
      trialing: sql<number>`count(*) filter (where ${subscriptions.status} = 'TRIALING')::int`,
    })
    .from(subscriptions);

  const [profitToday] = await ctx.db
    .select({ profit: sql<number>`coalesce(sum(${orders.marginMga}), 0)::int` })
    .from(orders)
    .where(and(inArray(orders.status, ['DELIVERED', 'SUBMITTED', 'PAID']), gte(orders.paidAt, startOfDay)));

  const [profitMonth] = await ctx.db
    .select({ profit: sql<number>`coalesce(sum(${orders.marginMga}), 0)::int` })
    .from(orders)
    .where(and(inArray(orders.status, ['DELIVERED', 'SUBMITTED', 'PAID']), gte(orders.paidAt, startOfMonth)));

  const [failedDeliveries] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(orders)
    .where(eq(orders.status, 'DELIVERY_FAILED'));

  const [reviewRequired] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(orders)
    .where(eq(orders.status, 'REVIEW_REQUIRED'));

  const [unmatched] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(paymentEvents)
    .where(inArray(paymentEvents.status, ['UNMATCHED', 'AMBIGUOUS', 'AMOUNT_MISMATCH']));

  const [customerCounts] = await ctx.db
    .select({
      total: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${customers.status} = 'ACTIVE')::int`,
      newThisMonth: sql<number>`count(*) filter (where ${customers.createdAt} >= ${startOfMonth})::int`,
    })
    .from(customers);

  return {
    generatedAt: now.toISOString(),
    orders: Object.fromEntries(orderCounts.map((row) => [row.status, row.count])),
    payments: {
      pendingCount: pendingPayments?.count ?? 0,
      confirmedToday: paymentToday?.count ?? 0,
      revenueTodayMga: paymentToday?.revenue ?? 0,
      revenueMonthMga: paymentMonth?.revenue ?? 0,
    },
    memberships: {
      active: membershipCounts?.active ?? 0,
      trialing: membershipCounts?.trialing ?? 0,
      revenueMonthMga: subscriptionRevenue?.revenue ?? 0,
    },
    profit: {
      deliveredTodayMga: profitToday?.profit ?? 0,
      deliveredMonthMga: profitMonth?.profit ?? 0,
    },
    alerts: {
      failedDeliveries: failedDeliveries?.count ?? 0,
      reviewRequired: reviewRequired?.count ?? 0,
      unmatchedPayments: unmatched?.count ?? 0,
      staleUploads: 0,
    },
    customers: {
      total: customerCounts?.total ?? 0,
      active: customerCounts?.active ?? 0,
      newThisMonth: customerCounts?.newThisMonth ?? 0,
    },
  };
}

/** Daily revenue and margin series for the admin charts. */
export async function revenueSeries(ctx: ServiceContext, days = 30) {
  const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86_400_000);
  return ctx.db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${payments.confirmedAt}), 'YYYY-MM-DD')`,
      kind: payments.kind,
      revenueMga: sql<number>`coalesce(sum(${payments.amountMga}), 0)::int`,
      count: sql<number>`count(*)::int`,
    })
    .from(payments)
    .where(and(eq(payments.status, 'CONFIRMED'), gte(payments.confirmedAt, since)))
    .groupBy(sql`date_trunc('day', ${payments.confirmedAt})`, payments.kind)
    .orderBy(sql`date_trunc('day', ${payments.confirmedAt})`);
}

export async function profitSeries(ctx: ServiceContext, days = 30) {
  const since = new Date(Date.now() - Math.min(Math.max(days, 1), 365) * 86_400_000);
  return ctx.db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${orders.paidAt}), 'YYYY-MM-DD')`,
      revenueMga: sql<number>`coalesce(sum(${orders.totalMga}), 0)::int`,
      costMga: sql<number>`coalesce(sum(${orders.costMga}), 0)::int`,
      marginMga: sql<number>`coalesce(sum(${orders.marginMga}), 0)::int`,
      orders: sql<number>`count(*)::int`,
    })
    .from(orders)
    .where(and(gte(orders.paidAt, since), inArray(orders.status, ['DELIVERED', 'SUBMITTED', 'PAID'])))
    .groupBy(sql`date_trunc('day', ${orders.paidAt})`)
    .orderBy(sql`date_trunc('day', ${orders.paidAt})`);
}
