import { describe, expect, it } from 'vitest';
import { groupSections, type CatalogueGame } from '../../src/services/catalog.service';

const game = (name: string, bigCategoryId: number | null, bigCategoryName: string | null): CatalogueGame => ({
  id: name,
  code: name,
  name,
  description: null,
  imageUrl: null,
  regionNote: null,
  productCount: 1,
  minPriceMga: 1000,
  bigCategoryId,
  bigCategoryName,
});

describe('catalogue sections', () => {
  it('groups the games by parent category and caps what it shows', () => {
    const rows = [
      game('Free Fire Global', 12, 'Free Fire'),
      game('Free Fire Indonesia', 12, 'Free Fire'),
      game('Free Fire SG', 12, 'Free Fire'),
      game('PUBG Mobile', 30, 'PUBG Mobile'),
      game('Orphan', null, null),
    ];

    const sections = groupSections(rows, 2);

    expect(sections).toHaveLength(3);
    expect(sections[0]).toMatchObject({ bigCategoryId: 12, bigCategoryName: 'Free Fire', gameCount: 3 });
    // Two of the three variants, and the count still says three: that is the "Voir plus".
    expect(sections[0]?.games.map((entry) => entry.name)).toEqual(['Free Fire Global', 'Free Fire Indonesia']);
    expect(sections[1]).toMatchObject({ bigCategoryId: 30, gameCount: 1 });
    expect(sections[2]).toMatchObject({ bigCategoryId: null, gameCount: 1 });
  });

  it('keeps every game when the cap is larger than the section', () => {
    const sections = groupSections([game('A', 1, 'One'), game('B', 1, 'One')], 8);
    expect(sections[0]?.games).toHaveLength(2);
  });
});
