/** Shapes of the API answers, written from the handlers in `src/routes` and `src/services`. */

export type OrderStatus =
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_REVIEW'
  | 'PAID'
  | 'SUBMITTING'
  | 'SUBMITTED'
  | 'DELIVERED'
  | 'DELIVERY_FAILED'
  | 'REVIEW_REQUIRED'
  | 'REFUNDED'
  | 'CANCELED'
  | 'EXPIRED';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL_ERROR'
  | 'MEMBERSHIP_REQUIRED'
  | 'GAME_NOT_ALLOWED'
  | 'PLAYER_NOT_FOUND'
  | 'PAYMENT_REQUIRED'
  | 'IDEMPOTENCY_MISMATCH';

export interface ApiErrorBody {
  error: { code: ErrorCode | 'HTTP_ERROR'; message: string; details?: unknown; requestId: string };
}

export interface GameSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  regionNote: string | null;
  productCount: number;
  minPriceMga: number | null;
}

/** One dynamic field the supplier declares for a product; `requirements` arrives as untyped JSON. */
export interface RequirementField {
  fieldName: string;
  dataType: string;
  placeholder?: string;
  selectOptions?: string[];
  required: boolean;
  minLength?: number;
  maxLength?: number;
}

export interface Product {
  id: string;
  name: string;
  description: string | null;
  priceMga: number;
  inStock: boolean;
  requirements: unknown;
  sortOrder: number;
}

export interface GameDetail extends Omit<GameSummary, 'productCount' | 'minPriceMga'> {
  products: Product[];
}

export interface Plan {
  code: string;
  name: string;
  priceMga: number;
  /** null: every active game. */
  gameLimit: number | null;
  trialDays: number;
}

export interface Customer {
  id: string;
  email: string;
  phone: string | null;
  fullName: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
}

export type Session = { authenticated: false } | { authenticated: true; subjectType: 'CUSTOMER'; customer: Customer };
