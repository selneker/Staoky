import { describe, expect, it } from 'vitest';
import {
  checkoutErrorMessage,
  collectRequirements,
  isTerminalOrderStatus,
  normalizePlayerId,
  orderStatusCopy,
  playerIdError,
  requirementError,
} from '../lib/checkout';
import type { RequirementField } from '../lib/catalogue';

const textField = (overrides: Partial<RequirementField> = {}): RequirementField => ({
  fieldName: 'server',
  dataType: 'text',
  required: true,
  ...overrides,
});

describe('player id', () => {
  it('strips spaces before checking', () => {
    expect(normalizePlayerId(' 884 221 007 ')).toBe('884221007');
    expect(playerIdError('884 221 007')).toBeNull();
  });

  it('rejects empty and unsafe values', () => {
    expect(playerIdError('   ')).not.toBeNull();
    expect(playerIdError('abc<script>')).not.toBeNull();
    expect(playerIdError('a'.repeat(65))).not.toBeNull();
  });
});

describe('requirement fields', () => {
  it('requires a value only when the field is required', () => {
    expect(requirementError(textField(), '')).not.toBeNull();
    expect(requirementError(textField({ required: false }), '')).toBeNull();
    expect(requirementError(textField(), 'Europe')).toBeNull();
  });

  it('enforces min and max length', () => {
    expect(requirementError(textField({ minLength: 3 }), 'ab')).not.toBeNull();
    expect(requirementError(textField({ maxLength: 3 }), 'abcd')).not.toBeNull();
  });

  it('validates a select against its options and ignores single-option fields', () => {
    const select = textField({ selectOptions: ['Europe', 'Asia'] });
    expect(requirementError(select, '')).not.toBeNull();
    expect(requirementError(select, 'Mars')).not.toBeNull();
    expect(requirementError(select, 'Asia')).toBeNull();
    expect(requirementError(textField({ selectOptions: ['Europe'] }), '')).toBeNull();
  });

  it('collects only filled fields, trimmed', () => {
    const fields = [textField({ fieldName: 'server' }), textField({ fieldName: 'zone', required: false })];
    expect(collectRequirements(fields, { server: ' Europe ', zone: '' })).toEqual({ server: 'Europe' });
  });
});

describe('order states', () => {
  it('treats delivered, refunded, review, failed, expired and canceled as terminal', () => {
    for (const status of ['DELIVERED', 'REFUNDED', 'REVIEW_REQUIRED', 'DELIVERY_FAILED', 'EXPIRED', 'CANCELED']) {
      expect(isTerminalOrderStatus(status)).toBe(true);
    }
    for (const status of ['AWAITING_PAYMENT', 'PAID', 'SUBMITTING', 'SUBMITTED']) {
      expect(isTerminalOrderStatus(status)).toBe(false);
    }
  });

  it('maps each state to French copy', () => {
    expect(orderStatusCopy('DELIVERED').title).toBe('Commande livrée');
    expect(orderStatusCopy('DELIVERED').done).toBe(true);
    expect(orderStatusCopy('EXPIRED').done).toBe(true);
    expect(orderStatusCopy('AWAITING_PAYMENT').done).toBe(false);
    expect(orderStatusCopy('unknown').done).toBe(false);
  });
});

describe('error copy', () => {
  const error = (code: string) => ({ code, message: 'x', requestId: null });

  it('keeps the key checkout errors actionable', () => {
    expect(checkoutErrorMessage(error('PLAYER_NOT_FOUND'), 'player')).toContain('introuvable');
    expect(checkoutErrorMessage(error('UNAUTHENTICATED'), 'verify')).toContain('Code invalide');
    expect(checkoutErrorMessage(error('RATE_LIMITED'), 'request')).toContain('Trop de tentatives');
    expect(checkoutErrorMessage(error('MEMBERSHIP_REQUIRED'), 'order')).toContain('offre gratuite');
    expect(checkoutErrorMessage(error('CONFLICT'), 'order')).toContain('offre a changé');
  });
});