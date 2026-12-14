export type SupplierOrderStatus = 'pending' | 'completed' | 'refunded' | 'partial';

export interface SupplierGame {
  categoryId: number;
  name: string;
  description?: string;
  regionNote?: string;
  /** The supplier's parent category: the game the variant belongs to. */
  bigCategoryId?: number;
  bigCategoryName?: string;
}

export interface SupplierProduct {
  itemId: number;
  categoryId: number;
  categoryName: string;
  name: string;
  description?: string;
  /** Decimal string in the supplier currency. */
  price: string;
  currency: string;
  inStock: boolean;
  productType: string;
}

export interface SupplierRequirement {
  fieldName: string;
  dataType: string;
  placeholder?: string;
  selectOptions?: string[];
  required: boolean;
  minLength?: number;
  maxLength?: number;
}

export interface PlayerValidation {
  playerId: string;
  playerName: string;
  region?: string;
  zoneId?: string;
}

export interface CreateSupplierOrderInput {
  /** Our UUID: the supplier idempotency key, reused on every retry. */
  reference: string;
  productId: number;
  playerId: string;
  requirements: Record<string, string>;
  quantity: number;
  expectedUnitPrice: string;
}

export interface SupplierOrder {
  orderId: string;
  status: SupplierOrderStatus;
  playerId?: string;
  playerName?: string | null;
  productName?: string;
  quantity?: number;
  chargedAmount?: string;
  currency?: string;
  completedAt?: string | null;
  subTransactions?: unknown[];
  summary?: Record<string, number>;
  raw: unknown;
}

export interface SupplierAccount {
  email?: string;
  wallet?: string;
}

export interface SupplierClient {
  readonly code: 'SHOP2TOPUP';
  listCatalog(): Promise<{ games: SupplierGame[]; products: SupplierProduct[] }>;
  getRequirements(categoryId: number): Promise<SupplierRequirement[]>;
  validatePlayer(input: { productId: number; playerId: string; requirements: Record<string, string> }): Promise<PlayerValidation>;
  createOrder(input: CreateSupplierOrderInput): Promise<SupplierOrder>;
  getOrder(reference: string): Promise<SupplierOrder>;
  getAccount(): Promise<SupplierAccount>;
}
