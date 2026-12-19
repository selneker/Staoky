import { describe, expect, it } from 'vitest';
import { cardCover, markImage, posterImage } from '../lib/catalogue';

describe('hero artwork renditions', () => {
  it('swaps the size segment of an IGDB picture and keeps its id', () => {
    expect(cardCover('https://images.igdb.com/igdb/image/upload/t_1080p/ar2ht4.jpg')).toBe(
      'https://images.igdb.com/igdb/image/upload/t_screenshot_big/ar2ht4.jpg',
    );
    expect(markImage('https://images.igdb.com/igdb/image/upload/t_cover_big/coa9dy.jpg')).toBe(
      'https://images.igdb.com/igdb/image/upload/t_thumb_2x/coa9dy.jpg',
    );
  });

  it('leaves a local file and a non-scaled URL untouched', () => {
    expect(cardCover('/games/free-fire.webp')).toBe('/games/free-fire.webp');
    expect(markImage('/games/free-fire.webp')).toBe('/games/free-fire.webp');
    expect(cardCover('https://example.com/cover.jpg')).toBe('https://example.com/cover.jpg');
  });

  it('asks IGDB for the portrait rendition the gallery phone needs', () => {
    expect(posterImage('https://images.igdb.com/igdb/image/upload/t_cover_big/co4w21.jpg')).toBe(
      'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co4w21.jpg',
    );
    expect(posterImage('https://images.igdb.com/igdb/image/upload/t_thumb/ar15ym.jpg')).toBe(
      'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/ar15ym.jpg',
    );
    expect(posterImage('/games/age-of-magic-icon.jpg')).toBe('/games/age-of-magic-icon.jpg');
  });
});
