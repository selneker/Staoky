import { describe, expect, it } from 'vitest';
import { isComplete, normalizeGameName, pickArtwork } from '../../src/catalog/artwork';
import type { IgdbGame } from '../../src/integrations/igdb/client';

function game(over: Partial<IgdbGame>): IgdbGame {
  return { id: 1, name: 'Free Fire', ...over };
}

describe('normalizeGameName', () => {
  it('folds case, accents and punctuation', () => {
    expect(normalizeGameName('Pokémon: GO')).toBe('pokemon go');
    expect(normalizeGameName('PUBG  Mobile')).toBe('pubg mobile');
  });
});

describe('pickArtwork', () => {
  it('accepts one exact name and keeps the landscape and the cover', () => {
    const entry = pickArtwork('Free Fire', [
      game({
        id: 42,
        name: 'free  FIRE',
        cover: { image_id: 'cov1' },
        artworks: [{ image_id: 'art1' }],
        screenshots: [{ image_id: 'shot1' }],
        involved_companies: [{ developer: true, company: { name: 'Garena' } }],
      }),
    ]);

    expect(entry).toMatchObject({
      status: 'verified',
      igdbGameId: 42,
      matchedName: 'free  FIRE',
      coverImage: 'https://images.igdb.com/igdb/image/upload/t_1080p/art1.jpg',
      iconImage: 'https://images.igdb.com/igdb/image/upload/t_cover_big/cov1.jpg',
      imageSource: 'igdb',
    });
    expect(entry.companies).toEqual(['Garena']);
    expect(isComplete(entry)).toBe(true);
  });

  it('falls back to a screenshot when IGDB holds no artwork', () => {
    const entry = pickArtwork('Free Fire', [
      game({ cover: { image_id: 'cov1' }, screenshots: [{ image_id: 'shot1' }] }),
    ]);
    expect(entry.coverImage).toBe('https://images.igdb.com/igdb/image/upload/t_1080p/shot1.jpg');
  });

  it('keeps a matched game whose images are missing, and calls it incomplete', () => {
    const entry = pickArtwork('Free Fire', [game({ id: 7 })]);
    expect(entry.status).toBe('verified');
    expect(entry.coverImage).toBeNull();
    expect(entry.iconImage).toBeNull();
    expect(isComplete(entry)).toBe(false);
  });

  it('uses the box art as a landscape when IGDB holds no artwork or screenshot', () => {
    const entry = pickArtwork('Free Fire', [game({ cover: { image_id: 'cov1' } })]);
    expect(entry.coverImage).toBe('https://images.igdb.com/igdb/image/upload/t_1080p/cov1.jpg');
    expect(entry.iconImage).toBe('https://images.igdb.com/igdb/image/upload/t_cover_big/cov1.jpg');
  });

  it('treats two records with the same name as one title, and takes the fuller one', () => {
    const entry = pickArtwork('Free Fire', [
      game({ id: 1, name: 'Free Fire' }),
      game({ id: 2, name: 'free fire', cover: { image_id: 'cov' }, artworks: [{ image_id: 'art' }] }),
    ]);
    expect(entry.status).toBe('verified');
    expect(entry.igdbGameId).toBe(2);
    expect(entry.coverImage).toBe('https://images.igdb.com/igdb/image/upload/t_1080p/art.jpg');
    expect(entry.iconImage).toBe('https://images.igdb.com/igdb/image/upload/t_cover_big/cov.jpg');
  });

  it('records how the record was found', () => {
    const entry = pickArtwork('Free Fire', [game({})], undefined, 'alias');
    expect(entry.lookup).toBe('alias');
  });

  it('flags a near miss for a human instead of using its picture', () => {
    const entry = pickArtwork('Free Fire', [
      game({ id: 3, name: 'Free Fire MAX', cover: { image_id: 'x' }, artworks: [{ image_id: 'y' }] }),
    ]);
    expect(entry.status).toBe('needs_review');
    expect(entry.igdbGameId).toBeNull();
    expect(entry.coverImage).toBeNull();
    expect(entry.candidates).toEqual(['Free Fire MAX']);
  });

  it('says missing when nothing is close', () => {
    const entry = pickArtwork('Whiteout Survival', [game({ id: 4, name: 'Some Other Game' })]);
    expect(entry.status).toBe('missing');
    expect(entry.candidates).toEqual([]);
  });

  it('never matches on an empty name', () => {
    expect(pickArtwork('   ', [game({ name: '' })]).status).toBe('missing');
  });

  it('ignores a candidate too short to mean anything', () => {
    expect(pickArtwork('AFK Journey', [game({ name: 'AFK' })]).status).toBe('missing');
  });
});
