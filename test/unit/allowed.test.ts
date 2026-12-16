import { describe, expect, it } from 'vitest';
import type { SupplierGame, SupplierProduct } from '../../src/integrations/s2u/types';
import {
  GENRES,
  MOBILE_GAMES,
  REVIEW_GAMES,
  allowedGame,
  filterSupplierCatalog,
  genreLabel,
  isEligibleParent,
} from '../../src/catalog/allowed';

const game = (categoryId: number, name: string, bigCategoryId?: number): SupplierGame => ({
  categoryId,
  name,
  bigCategoryId,
  bigCategoryName: bigCategoryId === undefined ? undefined : `parent-${bigCategoryId}`,
});

const product = (itemId: number, categoryId: number): SupplierProduct => ({
  itemId,
  categoryId,
  categoryName: 'x',
  name: `pack ${itemId}`,
  price: '1.000000',
  currency: 'USD',
  inStock: true,
  productType: 'topup',
});

describe('mobile game allowlist', () => {
  it('keeps one entry per supplier parent, with a unique slug and a known genre', () => {
    const ids = MOBILE_GAMES.map((entry) => entry.parentId);
    const slugs = MOBILE_GAMES.map((entry) => entry.slug);
    const genres = new Set(GENRES.map((item) => item.id));

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const entry of MOBILE_GAMES) {
      expect(genres.has(entry.genre)).toBe(true);
      expect(entry.slug).toMatch(/^[a-z0-9-]+$/);
      expect(entry.name.length).toBeGreaterThan(0);
    }
  });

  it('never lists the same parent twice and never lets a review title through', () => {
    const ids = new Set(MOBILE_GAMES.map((entry) => entry.parentId));
    expect(REVIEW_GAMES.some((entry) => ids.has(entry.parentId))).toBe(false);
    // The brief's examples: PC-only titles must not qualify on their own.
    for (const parentId of [276, 280, 293, 307]) {
      expect(isEligibleParent(parentId)).toBe(false);
    }
  });

  it('resolves a parent to its canonical game and its French genre label', () => {
    expect(allowedGame(2)?.slug).toBe('free-fire');
    expect(allowedGame(2)?.genre).toBe('battle-royale');
    expect(allowedGame(999_999)).toBeUndefined();
    expect(allowedGame(null)).toBeUndefined();
    expect(genreLabel('battle-royale')).toBe('Battle royale');
  });
});

describe('supplier catalogue filter', () => {
  it('keeps every edition of an eligible parent, and nothing else', () => {
    const filtered = filterSupplierCatalog(
      [
        game(12, 'Free Fire', 2),
        game(2, 'Direct Topup', 2),
        game(473, 'Direct Topup Brazil', 2),
        game(1040, 'Apple', 1037),
        game(12_345, 'Orphan', undefined),
      ],
      [product(1, 12), product(2, 473), product(3, 1040), product(4, 12_345)],
    );

    expect(filtered.games.map((item) => item.categoryId)).toEqual([12, 2, 473]);
    expect(filtered.products.map((item) => item.itemId)).toEqual([1, 2]);
    // Two distinct parents in the payload (2 and 1037), one of them kept.
    expect(filtered.seenParents).toBe(2);
    expect(filtered.droppedParents).toBe(1);
  });

  it('drops a product whose category the catalogue did not list, with it', () => {
    const filtered = filterSupplierCatalog([game(12, 'Free Fire', 2)], [product(7, 99)]);
    expect(filtered.games).toHaveLength(1);
    expect(filtered.products).toHaveLength(0);
  });

  it('survives a supplier payload with no parent at all', () => {
    const filtered = filterSupplierCatalog([game(1, 'Mystery')], [product(1, 1)]);
    expect(filtered.games).toHaveLength(0);
    expect(filtered.products).toHaveLength(0);
    expect(filtered.seenParents).toBe(0);
  });
});
