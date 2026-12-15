import { describe, expect, it } from 'vitest';
import { REVIEW_DISMISS_DAYS, averageRating, isInviteDue } from '../../src/services/reviews.service';

describe('review invitation', () => {
  const due = { deliveredOrders: 3, minOrders: 3, games: 1, dismissedAt: null };

  it('waits for the threshold and for something left to review', () => {
    expect(isInviteDue(due)).toBe(true);
    expect(isInviteDue({ ...due, deliveredOrders: 2 })).toBe(false);
    expect(isInviteDue({ ...due, games: 0 })).toBe(false);
  });

  it('stays quiet for 30 days after a dismissal, then asks again', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    const twentyDaysAgo = new Date(now.getTime() - 20 * 86_400_000);
    const fortyDaysAgo = new Date(now.getTime() - 40 * 86_400_000);

    expect(isInviteDue({ ...due, dismissedAt: twentyDaysAgo, now })).toBe(false);
    expect(isInviteDue({ ...due, dismissedAt: fortyDaysAgo, now })).toBe(true);
    expect(REVIEW_DISMISS_DAYS).toBe(30);
  });
});

describe('average rating', () => {
  it('rounds to one decimal and stays null with no review', () => {
    expect(averageRating([])).toBeNull();
    expect(averageRating([5])).toBe(5);
    expect(averageRating([4, 5])).toBe(4.5);
    expect(averageRating([5, 4, 4])).toBe(4.3);
  });
});
