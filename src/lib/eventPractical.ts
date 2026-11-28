import { normalizeArticleUrl } from '@/lib/newsCoverage';

/**
 * Two links go to the same page (ignoring protocol, `www.`, trailing slash,
 * query and fragment). Used to show one action instead of "Tickets" and
 * "Website" that open the same homepage.
 */
export function sameLink(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeArticleUrl(a);
  return na !== null && na === normalizeArticleUrl(b);
}

const CURRENCY = '(?:[$€£¥₹]|\\b(?:AUD|USD|EUR|GBP|CHF|CAD|NZD|SEK|NOK|DKK|JPY)\\b)';
const PRICE = new RegExp(
  `${CURRENCY}\\s?\\d|\\d(?:[.,]\\d{1,2})?\\s?${CURRENCY}|\\b(?:entry|admission|tickets?)\\b[^.\\n]{0,40}\\bfree\\b`,
  'i',
);

/**
 * The imported description states a price even though no structured price is
 * stored. The Entry fact then points to the description instead of telling
 * the reader to ask the organiser about something the page already says.
 */
export function descriptionMentionsPrice(description: string | null | undefined): boolean {
  return !!description && PRICE.test(description);
}
