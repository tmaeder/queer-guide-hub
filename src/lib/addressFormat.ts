/**
 * Postal addresses, printed the way the place's own country writes them.
 *
 * Venues store an address in two shapes (migration 99991797623664):
 *   - `street` / `house_number` / `address_extra` beside `postal_code`, the
 *     linked city and the country: structured, filled where a source delivered
 *     the parts;
 *   - `address`: the free text as the source gave it. Always present on older
 *     rows, and the only thing shown when `street` is empty.
 *
 * The ordering rules per country ("Konradstrasse 1 / 8005 Zürich" against
 * "1410 14th St NW / Washington, DC 20005") come from OpenCage's
 * address-formatting templates through @fragaria/address-formatter, which
 * covers every country. Hand-written rules covered a handful and drifted
 * (mapbox-geocoding/photon.ts keeps its own NUMBER_FIRST list).
 *
 * Used by the venue page, its JSON-LD and the crawler HTML in
 * functions/_lib/detail.ts, so all three print the same address. The SPA
 * loads this module on demand (src/hooks/useAddressFormatter.ts); the types
 * and the free-text fallback are in ./addressParts so pages need not wait.
 */
import * as addressFormatterModule from '@fragaria/address-formatter';
import {
  cleanPart as clean,
  freeTextAddressLines,
  hasStructuredAddress,
  type AddressParts,
} from './addressParts';

export { hasStructuredAddress, type AddressParts };

type FormatFn = typeof addressFormatterModule.format;

// The package's type file declares a named `format`, but its ES build only
// exports a default object. Take whichever exists so Vite, Vitest and the
// Pages Functions bundle all resolve the same function.
const moduleShape = addressFormatterModule as unknown as {
  default?: { format: FormatFn };
  format?: FormatFn;
};
const formatImpl = (moduleShape.default?.format ?? moduleShape.format) as FormatFn;

// Countries whose written addresses do not carry the region line our
// `state` column holds. `venues.state` comes from `cities.region_name`, which
// for the UK is the nation ("England"), and the UK template prints it as an
// extra line that no British address has.
const OMIT_STATE = new Set(['GB']);

function normalizeCountryCode(code: string | null | undefined): string | undefined {
  const upper = clean(code)?.toUpperCase();
  return upper && /^[A-Z]{2}$/.test(upper) ? upper : undefined;
}

/**
 * The full address as lines, in the country's own order. Falls back to the
 * free text (plus the postcode when the text lacks it) when there is no
 * structured street. Returns [] when there is nothing to show.
 */
export function formatAddressLines(parts: AddressParts): string[] {
  const street = clean(parts.street);
  if (!street) return freeTextAddressLines(parts);

  const countryCode = normalizeCountryCode(parts.countryCode);
  const lines = runFormatter({
    road: street,
    houseNumber: clean(parts.houseNumber),
    postcode: clean(parts.postalCode),
    city: clean(parts.city),
    state: countryCode && OMIT_STATE.has(countryCode) ? undefined : clean(parts.state),
    countryCode,
  });
  if (lines.length === 0) return freeTextAddressLines(parts);

  const extra = clean(parts.addressExtra);
  if (extra) {
    const streetIndex = lines.findIndex((line) => line.includes(street));
    lines.splice(streetIndex >= 0 ? streetIndex + 1 : 1, 0, extra);
  }
  return lines;
}

/** The address on one line, for compact places (lists, map popups). */
export function formatAddressInline(parts: AddressParts): string {
  return formatAddressLines(parts).join(', ');
}

/**
 * The street line only ("Konradstrasse 1", "1410 14th St NW", "Calle de
 * Pelayo, 18") plus the supplement, for schema.org `streetAddress`. Falls back
 * to the free text.
 */
export function formatStreetLine(parts: AddressParts): string | undefined {
  const street = clean(parts.street);
  if (!street) return clean(parts.address);
  const lines = runFormatter({
    road: street,
    houseNumber: clean(parts.houseNumber),
    countryCode: normalizeCountryCode(parts.countryCode),
  });
  const line = lines[0] ?? [street, clean(parts.houseNumber)].filter(Boolean).join(' ');
  const extra = clean(parts.addressExtra);
  return extra ? `${line}, ${extra}` : line;
}

function runFormatter(input: Record<string, string | undefined>): string[] {
  const defined = Object.fromEntries(
    Object.entries(input).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  try {
    return formatImpl(defined, { output: 'array' })
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    // A template error must never blank the address block; the caller falls
    // back to the free text.
    return [];
  }
}
