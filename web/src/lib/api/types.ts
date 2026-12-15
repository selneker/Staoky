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
export interface RequirementField {  fieldName: string;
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
  bigCategoryId: number | null;
  bigCategoryName: string | null;
  /** The same game in another country or on another server. */
  variants: GameVariant[];
}

export interface GameVariant {
  code: string;
  name: string;
  regionNote: string | null;
}

export interface CatalogueGame extends GameSummary {
  bigCategoryId: number | null;
  bigCategoryName: string | null;
}

/** One parent category of the supplier's catalogue: a game and its variants. */
export interface CatalogueSection {
  bigCategoryId: number | null;
  bigCategoryName: string | null;
  gameCount: number;
  games: CatalogueGame[];
}

export interface Plan {
  code: string;
  name: string;
  priceMga: number;
  /** null: every active game. */
  gameLimit: number | null;
  /** null: unlimited top-ups. */
  topupLimit: number | null;
  topupPeriodDays: number;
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

export interface PlayerCheck {
  playerId: string;
  playerName: string | null;
  region?: string | null;
  cached: boolean;
  provider: string;
}

export interface PaymentSummary {
  id: string;
  reference: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'EXPIRED' | 'REFUNDED';
  amountMga: number;
  expiresAt: string;
  confirmedAt?: string | null;
}

/** `instructions.steps` is English server copy: the front end writes its own from the structured fields. */
export interface PaymentInstructions {
  method: 'ORANGE_MONEY';
  operator: 'ORANGE_MONEY';
  number: string | null;
  accountName: string;
  amountMga: number;
  reference: string;
  expiresAt: string;
  steps: string[];
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  playerId: string;
  playerName: string | null;
  totalMga: number;
  expiresAt: string;
  createdAt: string;
}

export interface CheckoutOrder extends OrderSummary {
  gameId: string;
  productId: string;
  playerServer?: string | null;
  requirements?: Record<string, string> | null;
}

export interface OrderDetail {
  order: CheckoutOrder;
  payment: (PaymentSummary & { reference: string }) | null;
  instructions?: PaymentInstructions | null;
  timeline: { type: string; status: string | null; message: string | null; at: string }[];
}

export interface CheckoutStart {
  status: 'accepted';
  // The remaining fields depend on the mail provider's debug mode; none is shown to the player.
  [key: string]: unknown;
}

export type CheckoutComplete =
  | { status: 'order_created'; order: OrderSummary; payment: PaymentSummary | null; instructions: PaymentInstructions | null; reused: boolean }
  | { status: 'membership_required'; membership: { active: false; status: string | null } };

export interface PaymentDetails {
  orangeMoney: { number: string | null; name: string };
  currency: 'MGA';
}
