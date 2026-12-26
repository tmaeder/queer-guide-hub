import { decodeHtmlEntities } from '@/lib/decodeHtmlEntities';
import { stripHtmlTags } from '@/utils/htmlDecode';

/**
 * City descriptions are shown as text. Some rows were saved by a rich-text editor and carry HTML;
 * their tags become paragraph breaks or disappear. Text without markup is returned unchanged.
 */
export function plainDescription(text: string | null | undefined): string | null {
  if (!text) return null;
  if (!/<\/?[a-z][^<>]*>/i.test(text)) return text;
  const broken = text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|li|ul|ol)>/gi, '\n\n');
  return (
    decodeHtmlEntities(stripHtmlTags(broken))
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim() || null
  );
}

/** A name or number always follows these, so their full stop never ends a sentence. */
const TITLE =
  /(?:^|[\s(“"«„'’-])(?:St|Ste|Sta|Sto|SS|Mt|Mte|Ft|Pt|Dr|Prof|Mr|Mrs|Ms|Hr|Fr|Nr|No|vs|ca|c|approx|est|bzw|inkl|incl|e\.\s?g|i\.\s?e|z\.\s?B|d\.\s?h|u\.\s?a|v\.\s?a)\.\s*$/;
/** These can end a sentence: single initials, "U.S.", "D.C.", "Jr.", and German ordinals ("3."). */
const AMBIGUOUS = /(?:(?:^|[\s(.])\p{Lu}|\b(?:Jr|Sr|Inc|Co|etc)|(?:^|\s)\d{1,2})\.\s*$/u;
const SENTENCE_START =
  /^(?:The|It|Its|In|This|These|There|A|An|As|At|On|With|Since|Founded|Known|Today|Der|Die|Das|Es|Im|In|Sie|Seit|Heute|Le|La|Les|El|Los|Las|Il)\b/;

/** `Intl.Segmenter` splits after abbreviations: "St. Augustine is …" became the lead "St.". */
function firstSentence(segments: string[]): string {
  let sentence = segments[0] ?? '';
  for (const next of segments.slice(1)) {
    const open = TITLE.test(sentence) || (AMBIGUOUS.test(sentence) && !SENTENCE_START.test(next));
    if (!open) break;
    sentence += next;
  }
  return sentence.trim();
}

/** A short opening excerpt; the complete description stays in About. */
export function cityIntroduction(
  description: string | null | undefined,
  editorialHook: string | null | undefined,
  locale = 'en',
): { lead: string; showDescription: boolean } {
  const source = (editorialHook || description || '').trim();
  const paragraph = source.split(/\n\s*\n/)[0];
  let lead = paragraph;

  if (paragraph.length > 280) {
    let segmenter: Intl.Segmenter;
    try {
      segmenter = new Intl.Segmenter(locale, { granularity: 'sentence' });
    } catch {
      segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
    }
    lead = firstSentence(Array.from(segmenter.segment(paragraph), ({ segment }) => segment));
    if (lead.length > 280) {
      const excerpt = lead.slice(0, 260);
      const lastSpace = excerpt.lastIndexOf(' ');
      lead = `${excerpt.slice(0, lastSpace > 180 ? lastSpace : excerpt.length).trimEnd()}…`;
    }
  }

  return {
    lead,
    showDescription: !!description && lead !== description.trim(),
  };
}
