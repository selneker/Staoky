import { arrayOf, fetchJson, numberOf, recordOf, stringOf } from '../../lib/http';
import { decimalString } from '../../lib/money';
import { SupplierError } from './errors';
import type {
  CreateSupplierOrderInput,
  PlayerValidation,
  SupplierAccount,
  SupplierClient,
  SupplierGame,
  SupplierOrder,
  SupplierOrderStatus,
  SupplierProduct,
  SupplierRequirement,
} from './types';

const PROVIDER = 'SHOP2TOPUP';
const MAX_PAGES = 50;

/**
 * Shop2Topup reseller API v1 adapter.
 * Contract read from https://shop2topup.com/fr/reseller-api/docs (catalog, player,
 * orders, account, errors, webhooks) on 2026-12-13.
 */
export class Shop2TopupClient implements SupplierClient {
  readonly code = 'SHOP2TOPUP' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly timeoutMs = 10_000,
  ) {}

  async listCatalog(): Promise<{ games: SupplierGame[]; products: SupplierProduct[] }> {
    // Two paginated passes. Asking for the subcategories of every category would cost
    // one request each, and a Worker invocation may open only 50 subrequests.
    const categories = await this.listAll('/catalog/categories', 'categories');
    const items = await this.listAll('/catalog/subcategories', 'subcategories');

    const games = categories.flatMap((raw): SupplierGame[] => {
      const category = recordOf(raw);
      const categoryId = numberOf(category, 'id');
      const name = stringOf(category, 'name');
      if (categoryId === undefined || !name) return [];
      return [
        {
          categoryId,
          name,
          description: stringOf(category, 'description'),
          regionNote: stringOf(category, 'region_note'),
          bigCategoryId: numberOf(category, 'big_category_id'),
          bigCategoryName: stringOf(category, 'big_category_name'),
        },
      ];
    });

    const products = items.flatMap((raw): SupplierProduct[] => {
      const item = recordOf(raw);
      const itemId = numberOf(item, 'item_id', 'id');
      const categoryId = numberOf(item, 'category_id');
      const name = stringOf(item, 'name');
      const price = decimalString(item?.price);
      const productType = stringOf(item, 'product_type') ?? 'topup';
      // Voucher products deliver a code we cannot hand to the player.
      if (!item || itemId === undefined || categoryId === undefined || !name || !price) return [];
      if (productType !== 'topup') return [];
      return [
        {
          itemId,
          categoryId,
          categoryName: stringOf(item, 'category_name') ?? '',
          name,
          description: stringOf(item, 'description'),
          price,
          // The list endpoint carries no currency; USD is the account settlement currency.
          currency: stringOf(item, 'currency') ?? 'USD',
          inStock: item.in_stock !== false,
          productType,
        },
      ];
    });

    return { games, products };
  }

  async getRequirements(categoryId: number): Promise<SupplierRequirement[]> {
    let body: Record<string, unknown>;
    try {
      body = await this.request(`/catalog/category/${categoryId}/requirements`);
    } catch (error) {
      // Documented as "no requirements yet", not as a failure.
      if (error instanceof SupplierError && error.code === 'NO_REQUIREMENTS_FOUND') return [];
      throw error;
    }
    return (arrayOf(body, 'data') ?? []).flatMap((raw) => {
      const field = recordOf(raw);
      const fieldName = stringOf(field, 'field_name');
      if (!field || !fieldName || fieldName === 'player_id') return [];
      return [
        {
          fieldName,
          dataType: stringOf(field, 'data_type') ?? 'text',
          placeholder: stringOf(field, 'placeholder'),
          selectOptions: Array.isArray(field.select_options)
            ? field.select_options.filter((option): option is string => typeof option === 'string')
            : undefined,
          required: field.required !== false,
          minLength: numberOf(field, 'min_length'),
          maxLength: numberOf(field, 'max_length'),
        },
      ];
    });
  }

  async validatePlayer(input: {
    productId: number;
    playerId: string;
    requirements: Record<string, string>;
  }): Promise<PlayerValidation> {
    const body = await this.request('/player/validate', 'POST', {
      sub_category_id: input.productId,
      player_id: input.playerId,
      ...input.requirements,
    });
    const data = recordOf(body.data);
    const playerName = stringOf(data, 'player_name');
    if (!data || !playerName) {
      throw new SupplierError({
        code: 'INVALID_RESPONSE',
        message: 'Shop2Topup did not return the in-game name',
        httpStatus: 502,
        retryable: true,
      });
    }
    return {
      playerId: stringOf(data, 'player_id') ?? input.playerId,
      playerName,
      region: stringOf(data, 'region'),
      zoneId: stringOf(data, 'zone_id'),
    };
  }

  async createOrder(input: CreateSupplierOrderInput): Promise<SupplierOrder> {
    const body = await this.request('/orders/create', 'POST', {
      order_id: input.reference,
      sub_category_id: input.productId,
      quantity: input.quantity,
      requirements: { player_id: input.playerId, ...input.requirements },
      expected_unit_price: input.expectedUnitPrice,
    });
    // Documented shape quirk: `data` wraps another `{ success, data: { order } }`.
    const order = findOrder(body.data) ?? findOrder(body);
    if (!order) {
      throw new SupplierError({
        code: 'INVALID_RESPONSE',
        message: 'Shop2Topup did not return the created order',
        httpStatus: 502,
        retryable: true,
        ambiguous: true,
      });
    }
    return mapOrder(order, body);
  }

  async getOrder(reference: string): Promise<SupplierOrder> {
    const body = await this.request(`/orders/${encodeURIComponent(reference)}`);
    const order = findOrder(body.data) ?? findOrder(body);
    if (!order) {
      throw new SupplierError({
        code: 'INVALID_RESPONSE',
        message: 'Shop2Topup did not return the order',
        httpStatus: 502,
        retryable: true,
      });
    }
    return mapOrder(order, body);
  }

  async getAccount(): Promise<SupplierAccount> {
    const body = await this.request('/account');
    const account = recordOf(body.account);
    return {
      email: stringOf(account, 'email'),
      wallet: decimalString(account?.wallet) ?? undefined,
    };
  }

  private async request(path: string, method: 'GET' | 'POST' = 'GET', payload?: unknown): Promise<Record<string, unknown>> {
    let response: Awaited<ReturnType<typeof fetchJson>>;
    try {
      response = await fetchJson(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: 'application/json',
          ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        timeoutMs: this.timeoutMs,
      });
    } catch (error) {
      throw new SupplierError({
        code: 'NETWORK_ERROR',
        message: error instanceof Error ? error.message : String(error),
        httpStatus: 0,
        retryable: true,
        // A timeout may happen after the supplier accepted the order.
        ambiguous: true,
        cause: error,
      });
    }

    const body = recordOf(response.body);
    if (!body) {
      throw new SupplierError({
        code: 'INVALID_RESPONSE',
        message: 'Shop2Topup returned a non-JSON payload',
        httpStatus: response.status,
        retryable: true,
        ambiguous: response.status >= 500,
      });
    }
    if (body.success === true) return body;

    const error = recordOf(body.error) ?? {};
    const code = stringOf(error, 'code') ?? `HTTP_${response.status}`;
    throw new SupplierError({
      code,
      message: stringOf(error, 'message') ?? `Shop2Topup error ${code}`,
      httpStatus: response.status,
      retryable: error.retryable === true,
      ambiguous: response.status === 500 || code === 'INTERNAL_ERROR',
      action: stringOf(error, 'action'),
      retryAfterSeconds:
        numberOf(error, 'retry_after') ?? numberOf({ value: response.headers.get('retry-after') }, 'value'),
      details: error.details,
    });
  }

  private async listAll(
    path: string,
    key: string,
    query: Record<string, string> = {},
  ): Promise<unknown[]> {
    const rows: unknown[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const params = new URLSearchParams(query);
      if (page > 1) params.set('page', String(page));
      const suffix = params.toString();
      const body = await this.request(suffix ? `${path}?${suffix}` : path);
      const pageRows = arrayOf(body, key) ?? arrayOf(body, 'data') ?? [];
      rows.push(...pageRows);
      const totalPages = numberOf(recordOf(body.pagination), 'total_pages') ?? 1;
      if (page >= totalPages || pageRows.length === 0) break;
    }
    return rows;
  }
}

function findOrder(value: unknown): Record<string, unknown> | null {
  const record = recordOf(value);
  if (!record) return null;
  if (stringOf(record, 'order_id')) return record;
  const nested = recordOf(record.data);
  if (nested && stringOf(nested, 'order_id')) return nested;
  const order = recordOf(record.order);
  return order && stringOf(order, 'order_id') ? order : null;
}

function mapOrder(order: Record<string, unknown>, body: Record<string, unknown>): SupplierOrder {
  const status = mapStatus(stringOf(order, 'status'));
  const summary = recordOf(order.sub_transaction_summary);
  return {
    orderId: stringOf(order, 'order_id')!,
    status,
    playerId: stringOf(order, 'player_id'),
    playerName: stringOf(order, 'player_name') ?? null,
    productName: stringOf(order, 'subcategory_name'),
    quantity: numberOf(order, 'quantity'),
    chargedAmount: decimalString(order.charged_amount) ?? undefined,
    currency: stringOf(order, 'currency'),
    completedAt: stringOf(order, 'completed_at') ?? null,
    subTransactions: Array.isArray(order.sub_transactions) ? order.sub_transactions : undefined,
    summary: summary
      ? Object.fromEntries(
          Object.entries(summary).flatMap(([key, value]) => (typeof value === 'number' ? [[key, value]] : [])),
        )
      : undefined,
    raw: body,
  };
}

/** Documented statuses: pending, completed, refunded, partial. */
export function mapStatus(raw: string | undefined): SupplierOrderStatus {
  switch ((raw ?? '').toLowerCase()) {
    case 'completed':
      return 'completed';
    case 'refunded':
      return 'refunded';
    case 'partial':
      return 'partial';
    default:
      return 'pending';
  }
}
