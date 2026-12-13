export const OWNER_LISTING_TYPES = [
  'organizations',
  'venues',
  'events',
  'marketplace_listings',
  'hotels',
] as const;
export type OwnerListingType = (typeof OWNER_LISTING_TYPES)[number];
export type ListingClaimStatus = 'pending' | 'verified' | 'rejected' | 'revoked' | 'withdrawn';

export interface ListingOwnerClaim {
  id: string;
  entity_type: OwnerListingType;
  entity_id: string;
  user_id: string;
  contact_email: string;
  listing_name: string;
  evidence_url: string;
  evidence_notes: string;
  status: ListingClaimStatus;
  review_notes: string | null;
  created_at: string;
  /** Resolved client-side for the admin review list; null when the listing is gone. */
  listing_slug?: string | null;
}

/** Types where a matching account email domain verifies ownership without review. */
export const DOMAIN_CLAIM_TYPES: readonly OwnerListingType[] = [
  'organizations',
  'venues',
  'hotels',
];

export interface OwnedListing {
  name: string;
  slug: string;
  values: Record<string, string | number | null>;
  updated_at: string;
}

export function isOwnerListingType(value: string | null): value is OwnerListingType {
  return OWNER_LISTING_TYPES.some((type) => type === value);
}

export function listingOwnershipPath(type: OwnerListingType, id: string, name?: string) {
  return `/hub/listings?${new URLSearchParams({ type, id, ...(name ? { name } : {}) })}`;
}

export function listingPublicPath(type: OwnerListingType, slug: string) {
  const paths: Record<OwnerListingType, string> = {
    organizations: '/organizations',
    venues: '/venues',
    events: '/events',
    marketplace_listings: '/marketplace',
    hotels: '/hotels',
  };
  return `${paths[type]}/${encodeURIComponent(slug)}`;
}
