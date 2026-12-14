import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shop2TopupClient } from '../../src/integrations/s2u/client';
import { nextBatch } from '../../src/services/catalog.service';

const client = new Shop2TopupClient('https://supplier.test/v1', 'key-id.secret', 5_000);

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

const pagination = { page: 1, limit: 20, total: 2, total_pages: 1 };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('catalogue traversal', () => {
  it('reads every game and product in two paginated passes', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(String(url));
        if (String(url).includes('/catalog/categories')) {
          return json({
            success: true,
            data: [
              { id: 12, name: 'Free Fire', region_note: 'Global' },
              { id: 14, name: 'Mobile Legends' },
            ],
            pagination,
          });
        }
        return json({
          success: true,
          data: [
            { item_id: 999, name: 'FF 100 Diamonds', category_id: 12, category_name: 'Free Fire', price: 0.95, in_stock: true, product_type: 'topup' },
            { item_id: 1000, name: 'Gift card', category_id: 14, category_name: 'Mobile Legends', price: 5, product_type: 'voucher' },
          ],
          pagination: { ...pagination, total: 2 },
        });
      }),
    );

    const catalog = await client.listCatalog();

    expect(catalog.games).toEqual([
      { categoryId: 12, name: 'Free Fire', description: undefined, regionNote: 'Global' },
      { categoryId: 14, name: 'Mobile Legends', description: undefined, regionNote: undefined },
    ]);
    // A voucher delivers a code we cannot hand to a player, so it is not a product.
    expect(catalog.products).toHaveLength(1);
    expect(catalog.products[0]).toMatchObject({ itemId: 999, categoryId: 12, name: 'FF 100 Diamonds', price: '0.950000' });
    // One pass per level: asking per category would cost a request each.
    expect(calls).toHaveLength(2);
    expect(calls[1]).not.toContain('categoryId=');
  });
});

describe('catalogue sweep', () => {
  it('walks the categories in ascending order, one bounded batch at a time', () => {
    const ids = [4, 1, 3, 2, 3];

    expect(nextBatch(ids, -1, 2)).toEqual([1, 2]);
    expect(nextBatch(ids, 2, 2)).toEqual([3, 4]);
    expect(nextBatch(ids, 4, 2)).toEqual([]);
    expect(nextBatch(ids, 1, 99)).toEqual([2, 3, 4]);
    expect(nextBatch([], -1, 5)).toEqual([]);
  });
});
