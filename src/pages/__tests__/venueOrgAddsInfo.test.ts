import { describe, it, expect } from 'vitest';
import { venueOrgAddsInfo, type VenueWithRelations } from '../VenueDetail.parts';
import { orgVenueCardDescription } from '../OrganizationDetail.parts';

type Org = NonNullable<VenueWithRelations['organizations']>;
const venue = (org: Partial<Org> | null, own: Partial<VenueWithRelations> = {}) =>
  ({
    website: 'https://www.bumpclub.com.au/',
    email: null,
    phone: null,
    social_links: null,
    ...own,
    organizations: org
      ? {
          slug: 'club-pandora-location-1',
          name: 'Club Pandora',
          roles: ['venue'],
          website: 'https://www.bumpclub.com.au/',
          email: null,
          phone: null,
          social: {},
          venues: [{ count: 1 }],
          ...org,
        }
      : null,
  }) as unknown as VenueWithRelations;

describe('venueOrgAddsInfo — circular venue ↔ organisation links', () => {
  it('suppresses the link for the identity shell of this one venue (Club Pandora)', () => {
    expect(venueOrgAddsInfo(venue({}))).toBe(false);
  });

  it('has nothing to link without an organisation', () => {
    expect(venueOrgAddsInfo(venue(null))).toBe(false);
  });

  it('links when the organisation has another role', () => {
    expect(venueOrgAddsInfo(venue({ roles: ['venue', 'publisher'] }))).toBe(true);
  });

  it('links when the organisation has other locations', () => {
    expect(venueOrgAddsInfo(venue({ venues: [{ count: 3 }] }))).toBe(true);
  });

  it('links when the organisation has a contact route the venue lacks', () => {
    // An email is backend-only, so it never makes the organisation page worth a link.
    expect(venueOrgAddsInfo(venue({ email: 'hi@example.org' }))).toBe(false);
    expect(venueOrgAddsInfo(venue({ phone: '+61200000000' }))).toBe(true);
    expect(venueOrgAddsInfo(venue({ social: { instagram: 'https://instagram.com/x' } }))).toBe(
      true,
    );
    expect(venueOrgAddsInfo(venue({}, { website: null }))).toBe(true);
  });

  it('does not count a contact route the venue already shows', () => {
    expect(venueOrgAddsInfo(venue({ email: 'hi@example.org' }, { email: 'hi@example.org' }))).toBe(
      false,
    );
  });

  it('fails open when the location count is missing', () => {
    expect(venueOrgAddsInfo(venue({ venues: null }))).toBe(true);
  });
});

describe('orgVenueCardDescription', () => {
  const t = ((_k: string, d: string) => d) as never;
  it('says why to cross to a sole location', () => {
    expect(orgVenueCardDescription('Melbourne', 1, t)).toBe(
      'Melbourne · Address, visiting details and reviews',
    );
    expect(orgVenueCardDescription(null, 1, t)).toBe('Address, visiting details and reviews');
  });
  it('keeps the city alone when several locations need telling apart', () => {
    expect(orgVenueCardDescription('Melbourne', 2, t)).toBe('Melbourne');
  });
});
