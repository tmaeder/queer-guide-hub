export interface EntryPassage {
  field: string;
  text: string;
}

const FIELDS = [
  ['short_description', 'Short description'],
  ['description', 'Description'],
  ['long_description', 'Full text'],
] as const;

type Entry = Partial<Record<(typeof FIELDS)[number][0], string | null>>;

const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th';

/** The sentences of an entry, in reading order and without repeats. */
export function entryPassages(entry: Entry): EntryPassage[] {
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
  const seen = new Set<string>();
  const passages: EntryPassage[] = [];
  for (const [key, field] of FIELDS) {
    const doc = new DOMParser().parseFromString(entry[key] ?? '', 'text/html');
    const blocks = [...doc.body.querySelectorAll(BLOCKS)].filter((b) => !b.querySelector(BLOCKS));
    const texts = (blocks.length ? blocks : [doc.body]).flatMap((b) =>
      (b.textContent ?? '').split(/\n{2,}/),
    );
    for (const text of texts)
      for (const { segment } of segmenter.segment(text.replace(/\s+/g, ' ').trim())) {
        const sentence = segment.trim();
        if (!sentence || seen.has(sentence)) continue;
        seen.add(sentence);
        passages.push({ field, text: sentence });
      }
  }
  return passages;
}
