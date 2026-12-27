/**
 * One reading of a stored description, whichever way it was written.
 *
 * Imported descriptions are plain text; the CMS editor stores HTML. Pages that
 * print the column as text showed `<p>` to the reader, and search engines got
 * the tags in the meta description and JSON-LD. DOM-free, so the edge
 * (functions/_lib/detail.ts) and the app read a row the same way.
 */
import { decodeHtmlEntities, stripHtmlTags } from '../utils/htmlDecode';

/** Real HTML elements only: "size < 5" and "<3" are text. */
const MARKUP =
  /<\/?(?:p|br|div|span|strong|b|em|i|u|s|a|ul|ol|li|h[1-6]|blockquote|hr|table|thead|tbody|tr|td|th|img|figure|script|style|iframe|svg|object|embed|form|input|button|video|audio|link|meta|base)(?=[\s/>])[^>]*>/i;

/** Formatting that plain paragraphs cannot express. */
const FORMATTING = /<(?:strong|b|em|i|u|s|a|ul|ol|li|h[1-6]|blockquote|table)(?=[\s/>])/i;

const BLOCK = /<\/?(?:p|div|h[1-6]|ul|ol|blockquote|table|tr|figure|hr)(?=[\s/>])[^>]*>/gi;

/** Undo entity-encoding first: a feed may store `&lt;p&gt;`. */
const decode = (raw: string) => decodeHtmlEntities(raw).replace(/\r\n?/g, '\n');

/** The text without markup; paragraphs separated by a blank line. */
export function descriptionToText(raw: string | null | undefined): string {
  if (!raw) return '';
  let text = decode(raw);
  if (MARKUP.test(text)) {
    text = stripHtmlTags(
      text
        .replace(/[ \t]*\n[ \t]*/g, '\n')
        .replace(BLOCK, '\n\n')
        .replace(/<br(?=[\s/>])[^>]*>/gi, '\n')
        .replace(/<li(?=[\s>])[^>]*>/gi, '\n'),
    );
    text = decodeHtmlEntities(text);
  }
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** One line, for cards, meta descriptions and JSON-LD. */
export const descriptionSummary = (raw: string | null | undefined): string =>
  descriptionToText(raw).replace(/\s+/g, ' ').trim();

export type DescriptionContent = { kind: 'text'; text: string } | { kind: 'html'; html: string };

/**
 * How to render it. HTML is returned only where it carries formatting (lists,
 * emphasis, links); bare `<p>` wrappers become text, so the text-only features
 * of a page (glossary links, masthead lead) keep working. The html is NOT
 * sanitized: render it through <DescriptionText>.
 */
export function descriptionContent(raw: string | null | undefined): DescriptionContent {
  const html = raw ? decode(raw) : '';
  return FORMATTING.test(html)
    ? { kind: 'html', html }
    : { kind: 'text', text: descriptionToText(raw) };
}
