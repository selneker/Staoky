import { describe, expect, it } from 'vitest';
import { PRODUCT_KINDS, classifyKind } from '../../src/catalog/kind';

describe('product kind classification', () => {
  it('names the four kinds the supplier does sell', () => {
    // The brief's examples, straight from PUBG Mobile and Free Fire catalogues.
    expect(classifyKind('60 UC')).toBe('currency');
    expect(classifyKind('325 UC')).toBe('currency');
    expect(classifyKind('100 Diamonds')).toBe('currency');
    expect(classifyKind('Weekly Subscription')).toBe('subscription');
    expect(classifyKind('Weekly Membership')).toBe('subscription');
    expect(classifyKind('Royale Pass')).toBe('pass');
    expect(classifyKind('Elite Pass Plus')).toBe('pass');
    expect(classifyKind('Starter Bundle')).toBe('bundle');
    expect(classifyKind('Special Pack')).toBe('bundle');
  });

  it('lets the narrow rule win, whatever the name suggests', () => {
    // A membership is not the currency its wording hints at; a diamond pack is not a bundle.
    expect(classifyKind('Weekly Diamond Membership')).toBe('subscription');
    expect(classifyKind('Diamond Pack')).toBe('currency');
    expect(classifyKind('Diamond Pass')).toBe('pass');
  });

  it('reads the description when the name says nothing, then falls back to other', () => {
    expect(classifyKind('Pack A', 'includes 100 diamonds')).toBe('currency');
    expect(classifyKind('Mystery Box')).toBe('bundle');
    expect(classifyKind('Something Else')).toBe('other');
    expect(classifyKind('')).toBe('other');
  });

  it('only ever returns a value the database accepts', () => {
    expect(PRODUCT_KINDS).toEqual(['currency', 'subscription', 'pass', 'bundle', 'other']);
    expect(PRODUCT_KINDS).toContain(classifyKind('100 gems'));
    expect(PRODUCT_KINDS).toContain(classifyKind('unknown wording'));
  });
});
