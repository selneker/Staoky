import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shop2TopupClient } from '../../src/integrations/s2u/client';
import { SupplierError } from '../../src/integrations/s2u/errors';
import { verifyShop2TopupSignature } from '../../src/services/shop2topup-webhook.service';
import { hmacSha256Hex } from '../../src/lib/crypto';

const client = new Shop2TopupClient('https://supplier.test/v1', 'key-id.secret', 5_000);

function mockJson(status: number, body: unknown, headers: Record<string, string> = {}) {
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Shop2Topup client', () => {
  it('sends the bearer key and the idempotency reference when creating an order', async () => {
    const fetchMock = mockJson(200, {
      success: true,
      data: {
        success: true,
        data: {
          order_id: '8a4a1b6a-9d3f-4b5c-9c11-5c0e2d7f1234',
          status: 'pending',
          player_id: '123456789',
          player_name: 'ProGamer99',
          charged_amount: '0.950000',
          currency: 'USD',
        },
      },
    });

    const order = await client.createOrder({
      reference: '8a4a1b6a-9d3f-4b5c-9c11-5c0e2d7f1234',
      productId: 1001,
      playerId: '123456789',
      quantity: 1,
      requirements: {},
      expectedUnitPrice: '0.950000',
    });

    expect(order.orderId).toBe('8a4a1b6a-9d3f-4b5c-9c11-5c0e2d7f1234');
    expect(order.status).toBe('pending');
    expect(order.playerName).toBe('ProGamer99');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://supplier.test/v1/orders/create');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer key-id.secret');
    const payload = JSON.parse(String(init.body));
    expect(payload.order_id).toBe('8a4a1b6a-9d3f-4b5c-9c11-5c0e2d7f1234');
    expect(payload.expected_unit_price).toBe('0.950000');
    expect(payload.requirements.player_id).toBe('123456789');
  });

  it('exposes the documented error code, action and retry hints', async () => {
    mockJson(
      409,
      {
        success: false,
        error: {
          code: 'DUPLICATE_ORDER',
          message: 'This order was already submitted',
          action: 'Fetch the existing order with GET /orders/:orderId',
          retryable: false,
        },
      },
      {},
    );

    await expect(
      client.createOrder({
        reference: 'ref',
        productId: 1001,
        playerId: '123',
        quantity: 1,
        requirements: {},
        expectedUnitPrice: '0.950000',
      }),
    ).rejects.toMatchObject({
      code: 'DUPLICATE_ORDER',
      httpStatus: 409,
      retryable: false,
      action: 'Fetch the existing order with GET /orders/:orderId',
    });
  });

  it('reads the created order from the second envelope too', async () => {
    mockJson(200, {
      success: true,
      data: {
        order_id: 'abc',
        status: 'completed',
        player_name: 'ProGamer99',
        sub_transaction_summary: { total: 100 },
      },
    });
    const order = await client.getOrder('abc');
    expect(order.status).toBe('completed');
    expect(order.summary).toEqual({ total: 100 });
  });

  it('returns no requirements when the supplier says so', async () => {
    mockJson(404, { success: false, error: { code: 'NO_REQUIREMENTS_FOUND', message: 'none' } });
    await expect(client.getRequirements(999)).resolves.toEqual([]);
  });

  it('maps player not found to a non-retryable supplier error', async () => {
    mockJson(422, { success: false, error: { code: 'PLAYER_NOT_FOUND', message: 'Unknown player', retryable: false } });
    const error = await client.validatePlayer({ productId: 1001, playerId: '0', requirements: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SupplierError);
    expect((error as SupplierError).code).toBe('PLAYER_NOT_FOUND');
    expect((error as SupplierError).retryable).toBe(false);
  });

  it('flags a network failure as ambiguous (the order may exist)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('network down');
      }),
    );
    const error = await client
      .createOrder({
        reference: 'ref',
        productId: 1001,
        playerId: '123',
        quantity: 1,
        requirements: {},
        expectedUnitPrice: '0.950000',
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SupplierError);
    expect((error as SupplierError).code).toBe('NETWORK_ERROR');
    expect((error as SupplierError).ambiguous).toBe(true);
    expect((error as SupplierError).retryable).toBe(true);
  });

  it('treats a 500 as ambiguous', async () => {
    mockJson(500, { success: false, error: { code: 'INTERNAL_ERROR', message: 'boom' } });
    const error = await client.getOrder('abc').catch((e: unknown) => e);
    expect((error as SupplierError).ambiguous).toBe(true);
  });

  it('falls back to HTTP_<status> when the supplier omits a code', async () => {
    mockJson(429, { success: false, error: { message: 'slow down', retry_after: 12 } });
    const error = await client.getOrder('abc').catch((e: unknown) => e);
    expect((error as SupplierError).code).toBe('HTTP_429');
    expect((error as SupplierError).retryAfterSeconds).toBe(12);
  });
});

describe('Shop2Topup webhook signature', () => {
  const secret = 'whsec-test-secret';
  const body = JSON.stringify({ event: 'order.completed', data: { order_id: 'abc' } });

  it('accepts the sha256= prefixed HMAC of the raw body', async () => {
    const signature = await hmacSha256Hex(secret, body);
    expect(await verifyShop2TopupSignature(body, `sha256=${signature}`, secret)).toBe(true);
    expect(await verifyShop2TopupSignature(body, signature, secret)).toBe(true);
  });

  it('rejects a modified body, a wrong secret and a malformed header', async () => {
    const signature = await hmacSha256Hex(secret, body);
    expect(await verifyShop2TopupSignature(`${body} `, `sha256=${signature}`, secret)).toBe(false);
    expect(await verifyShop2TopupSignature(body, `sha256=${signature}`, 'other')).toBe(false);
    expect(await verifyShop2TopupSignature(body, null, secret)).toBe(false);
    expect(await verifyShop2TopupSignature(body, 'sha256=not-a-hash', secret)).toBe(false);
  });
});
