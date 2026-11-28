import { describe, it, expect } from 'vitest';
import { groupVariantFamilies, variantFamilyKey } from '../marketplaceVariantFamily';

const shop = (id: string, handle: string, variant: string) => ({
  id,
  source_entity_id: `https://store.nastypig.com/en-ch/products/${handle}?variant=${variant}`,
});

describe('variantFamilyKey', () => {
  it('keys Shopify variants by shop + product path', () => {
    expect(variantFamilyKey(shop('1', 'union-suit-2', '111'))).toBe(
      'store.nastypig.com/en-ch/products/union-suit-2',
    );
  });

  it('does not group without a variant URL', () => {
    expect(
      variantFamilyKey({ id: '1', source_entity_id: 'nastypig:3-pack-core-sport-brief' }),
    ).toBeNull();
    expect(
      variantFamilyKey({ id: '2', source_entity_id: 'https://shop.example/products/x' }),
    ).toBeNull();
    expect(
      variantFamilyKey({ id: '3', source_entity_id: 'https://shop.example/p?variant=1' }),
    ).toBeNull();
    expect(variantFamilyKey({ id: '4' })).toBeNull();
  });

  it('falls back to external_url', () => {
    expect(
      variantFamilyKey({
        id: '1',
        source_entity_id: 'awin:123',
        external_url: 'https://Shop.example/products/tee/?variant=9',
      }),
    ).toBe('shop.example/products/tee');
  });
});

describe('groupVariantFamilies', () => {
  it('collapses variants in first-occurrence order and leaves the rest alone', () => {
    const rows = [
      shop('a', 'union-suit-2', '1'),
      { id: 'b', source_entity_id: 'nastypig:3-pack' },
      shop('c', 'duke-shorts', '2'),
      shop('d', 'union-suit-2', '3'),
      shop('e', 'union-suit-2', '4'),
      { id: 'f', source_entity_id: 'nastypig:other' },
    ];
    expect(groupVariantFamilies(rows).map((f) => [f.listing.id, f.count])).toEqual([
      ['a', 3],
      ['b', 1],
      ['c', 1],
      ['f', 1],
    ]);
  });

  it('does not merge the same handle across different shops', () => {
    const rows = [
      { id: 'a', source_entity_id: 'https://one.example/products/tee?variant=1' },
      { id: 'b', source_entity_id: 'https://two.example/products/tee?variant=2' },
    ];
    expect(groupVariantFamilies(rows)).toHaveLength(2);
  });
});
