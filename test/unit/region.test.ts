import { describe, expect, it } from 'vitest';
import { regionLabel } from '../../src/catalog/region';

describe('regionLabel', () => {
  it('reads the region out of the supplier’s label', () => {
    expect(regionLabel('Direct Topup Indonesia')).toBe('Indonesia');
    expect(regionLabel('EU Direct Topup')).toBe('Europe');
    expect(regionLabel('Direct Topup Brazil')).toBe('Brazil');
    expect(regionLabel('Cis Direct Topup')).toBe('CIS');
    expect(regionLabel('Direct Topup Bangladesh')).toBe('Bangladesh');
    expect(regionLabel('SG Direct Topup')).toBe('Singapore');
    expect(regionLabel('Mena Direct Topup')).toBe('MENA');
  });

  it('leaves a label that is not a region exactly as the supplier wrote it', () => {
    // A gift card, a UID flow or a promo is not a region: no invented name.
    expect(regionLabel('UC Cards')).toBe('UC Cards');
    expect(regionLabel('Gift Card Global')).toBe('Gift Card Global');
    expect(regionLabel('Direct Topup (UID)')).toBe('Direct Topup (UID)');
    expect(regionLabel('Direct Topup')).toBe('Direct Topup');
    expect(regionLabel('MENA (Riot Cash)')).toBe('MENA (Riot Cash)');
  });

  it('ignores case and the provider’s extra spaces', () => {
    expect(regionLabel('  direct   topup indonesia ')).toBe('Indonesia');
  });
});
