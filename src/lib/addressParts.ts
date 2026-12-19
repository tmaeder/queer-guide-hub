/**
 * The light half of the address formatter: the parts type and the free-text
 * fallback, with no formatting templates.
 *
 * The country templates (@fragaria/address-formatter, ~50 KB gzip) live in
 * src/lib/addressFormat.ts. In the SPA that module is loaded on demand
 * (src/hooks/useAddressFormatter.ts) and only for a venue that has a
 * structured street, because a static import put it into the shared
 * EntityDetail chunk and tripled it for every detail page. Everything a page
 * needs before the templates arrive is here.
 */
export interface AddressParts {
  /** Street name without the number. Its presence switches on structured output. */
  street?: string | null;
  houseNumber?: string | null;
  /** Floor, unit, courtyard. Printed on its own line under the street. */
  addressExtra?: string | null;
  postalCode?: string | null;
  city?: string | null;
  /** State or region name (`venues.state`). */
  state?: string | null;
  /** ISO 3166-1 alpha-2, e.g. "CH". Without it the generic layout is used. */
  countryCode?: string | null;
  /** Free-text address, shown when there is no structured street. */
  address?: string | null;
}

export function cleanPart(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** True when the row carries a structured street, i.e. the country layout applies. */
export function hasStructuredAddress(parts: AddressParts): boolean {
  return cleanPart(parts.street) !== undefined;
}

/**
 * The stored free text as one line, with the postcode appended only when the
 * text lacks it — 12% of venues carry it already, and appending unconditionally
 * printed "…New York, NY 10009, 10009". [] when there is no address.
 */
export function freeTextAddressLines(parts: AddressParts): string[] {
  const address = cleanPart(parts.address);
  if (!address) return [];
  const postalCode = cleanPart(parts.postalCode);
  return [postalCode && !address.includes(postalCode) ? `${address}, ${postalCode}` : address];
}
