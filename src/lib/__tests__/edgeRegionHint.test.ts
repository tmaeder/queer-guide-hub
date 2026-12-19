import { describe, expect, it } from 'vitest';
import { parseEdgeRegionHint, serializeEdgeRegionHint } from '../edgeRegionHint';

const HINT = {
  cityId: 'c1',
  citySlug: 'berlin',
  cityName: 'Berlin',
  countryCode: 'DE',
  countryId: 'de',
  inferred: true,
};

describe('edge region hint', () => {
  it('round-trips and drops unknown keys', () => {
    const parsed = parseEdgeRegionHint(serializeEdgeRegionHint({ ...HINT, extra: 1 } as never));
    expect(parsed).toEqual(HINT);
  });

  it('rejects anything that is not a whole answer', () => {
    expect(parseEdgeRegionHint(null)).toBeNull();
    expect(parseEdgeRegionHint('not json')).toBeNull();
    expect(parseEdgeRegionHint('{}')).toBeNull();
    expect(parseEdgeRegionHint(JSON.stringify({ ...HINT, inferred: 'yes' }))).toBeNull();
    expect(parseEdgeRegionHint(JSON.stringify({ ...HINT, cityId: 7 }))).toBeNull();
    // A city id without its slug and name would hand the page half an identity.
    expect(parseEdgeRegionHint(JSON.stringify({ ...HINT, citySlug: null }))).toBeNull();
  });

  it('accepts a country-only answer', () => {
    const countryOnly = { ...HINT, cityId: null, citySlug: null, cityName: null };
    expect(parseEdgeRegionHint(JSON.stringify(countryOnly))).toEqual(countryOnly);
  });
});
