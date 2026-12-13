import type {
  CreateSupplierOrderInput,
  PlayerValidation,
  SupplierAccount,
  SupplierClient,
  SupplierGame,
  SupplierOrder,
  SupplierProduct,
  SupplierRequirement,
} from './types';

const GAMES: SupplierGame[] = [
  { categoryId: 12, name: 'Free Fire', description: 'Garena Free Fire diamonds' },
  { categoryId: 14, name: 'Mobile Legends', description: 'Mobile Legends diamonds', regionNote: 'Server id required' },
];

const PRODUCTS: SupplierProduct[] = [
  { itemId: 1001, categoryId: 12, categoryName: 'Free Fire', name: '100 Diamonds', price: '0.950000', currency: 'USD', inStock: true, productType: 'topup' },
  { itemId: 1002, categoryId: 12, categoryName: 'Free Fire', name: '310 Diamonds', price: '2.800000', currency: 'USD', inStock: true, productType: 'topup' },
  { itemId: 1401, categoryId: 14, categoryName: 'Mobile Legends', name: '86 Diamonds', price: '1.900000', currency: 'USD', inStock: true, productType: 'topup' },
];

const REQUIREMENTS: Record<number, SupplierRequirement[]> = {
  14: [{ fieldName: 'server', dataType: 'text', placeholder: 'Server id', required: true }],
};

/** Deterministic stand-in used by `INTEGRATIONS_MODE=fake` (local development, demos). */
export class FakeSupplierClient implements SupplierClient {
  readonly code = 'SHOP2TOPUP' as const;

  async listCatalog() {
    return { games: GAMES, products: PRODUCTS };
  }

  async getRequirements(categoryId: number) {
    return REQUIREMENTS[categoryId] ?? [];
  }

  async validatePlayer(input: { playerId: string }): Promise<PlayerValidation> {
    return { playerId: input.playerId, playerName: 'ProGamer99', region: 'Global' };
  }

  async createOrder(input: CreateSupplierOrderInput): Promise<SupplierOrder> {
    return {
      orderId: input.reference,
      status: 'pending',
      playerId: input.playerId,
      playerName: 'ProGamer99',
      quantity: input.quantity,
      chargedAmount: input.expectedUnitPrice,
      currency: 'USD',
      raw: { fake: true },
    };
  }

  async getOrder(reference: string): Promise<SupplierOrder> {
    return {
      orderId: reference,
      status: 'completed',
      playerName: 'ProGamer99',
      completedAt: new Date().toISOString(),
      raw: { fake: true },
    };
  }

  async getAccount(): Promise<SupplierAccount> {
    return { email: 'fake@example.test', wallet: '1000.000000' };
  }
}
