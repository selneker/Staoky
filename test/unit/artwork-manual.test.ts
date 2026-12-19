import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MANUAL_ARTWORK } from '../../src/catalog/artwork-manual';

describe('vendored artwork', () => {
  const entries = Object.entries(MANUAL_ARTWORK);

  it('has at least one entry', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it.each(entries)('%s points at two local files that exist', (slug, art) => {
    expect(art.coverImage.startsWith(`/games/`)).toBe(true);
    expect(art.iconImage.startsWith(`/games/`)).toBe(true);
    // Two different assets: the card shows a landscape and a square, never one twice.
    expect(art.coverImage).not.toBe(art.iconImage);
    expect(existsSync(`web-v3/public${art.coverImage}`)).toBe(true);
    expect(existsSync(`web-v3/public${art.iconImage}`)).toBe(true);
    expect(art.provider.length).toBeGreaterThan(3);
    expect(art.sourcePage).toMatch(/^https:\/\//);
    expect(slug).toMatch(/^[a-z0-9-]+$/);
  });
});