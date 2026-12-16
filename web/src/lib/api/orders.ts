import { api } from './client';
import type { CheckoutComplete, CheckoutOrder, CheckoutStart, OrderDetail, PaymentDetails, PaymentInstructions, PaymentSummary, PlayerCheck } from './types';

export interface PlayerInput {
  productId: string;
  playerId: string;
  requirements: Record<string, string>;
  /** The edition of the pack: the API refuses an order that does not name it. */
  gameId: string;
}

export function verifyPlayer(input: PlayerInput) {
  return api<{ player: PlayerCheck }>('/v1/player/verify', { method: 'POST', body: input });
}

/** Guest journey: sends the six-digit code to the e-mail, creates nothing. */
export function startCheckout(email: string) {
  return api<CheckoutStart>('/v1/checkout/start', { method: 'POST', body: { email } });
}

/** Guest journey: checks the code (account and session are created here), then creates the order. */
export function completeCheckout(input: PlayerInput & { email: string; code: string; idempotencyKey: string }) {
  return api<CheckoutComplete>('/v1/checkout/complete', { method: 'POST', body: input });
}

/** Signed-in journey: creates the order from the session cookie. */
export function createOrder(input: PlayerInput & { idempotencyKey: string }) {
  return api<{ order: CheckoutOrder; payment: PaymentSummary | null; instructions: PaymentInstructions | null; reused: boolean }>('/v1/orders', {
    method: 'POST',
    body: input,
  });
}

export function getOrder(id: string) {
  return api<OrderDetail>(`/v1/orders/${encodeURIComponent(id)}`);
}

export function cancelOrder(id: string) {
  return api<{ id: string; status: 'CANCELED' }>(`/v1/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
}

export function getPaymentDetails() {
  return api<PaymentDetails>('/v1/payment-details');
}
