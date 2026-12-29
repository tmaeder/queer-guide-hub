/**
 * The admin handbook, read from docs/handbook at build time. The Markdown
 * files stay the only copy: the weekly check (scripts/handbook.mjs) edits
 * them, and this page shows them.
 */
export type HandbookLang = 'de' | 'en';

export type Block =
  | { type: 'heading'; level: 3 | 4; text: string }
  | { type: 'paragraph'; lines: string[] }
  | { type: 'note'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] };

export interface HandbookSection {
  /** Position-based, so it is the same in both languages. Empty for the intro. */
  id: string;
  title: string;
  blocks: Block[];
}

export interface HandbookPage {
  slug: string;
  title: string;
  sections: HandbookSection[];
}

const cells = (line: string) =>
  line
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

const LIST = /^(?:-|(\d+)\.) (.*)$/;

/** The Markdown subset the handbook uses. Anything else shows as plain text. */
export function parseHandbook(slug: string, source: string): HandbookPage {
  let title = slug;
  const sections: HandbookSection[] = [{ id: '', title: '', blocks: [] }];
  for (const chunk of source.replace(/\r\n/g, '\n').split(/\n{2,}/)) {
    const lines = chunk.trim().split('\n');
    const current = sections[sections.length - 1];
    const heading = /^(#{1,4}) (.*)$/.exec(lines[0]);
    if (heading && lines.length === 1) {
      const level = heading[1].length;
      if (level === 1) title = heading[2];
      else if (level === 2)
        sections.push({ id: `section-${sections.length}`, title: heading[2], blocks: [] });
      else current.blocks.push({ type: 'heading', level: level as 3 | 4, text: heading[2] });
    } else if (lines[0].startsWith('> ')) {
      current.blocks.push({
        type: 'note',
        text: lines.map((l) => l.replace(/^> ?/, '')).join(' '),
      });
    } else if (lines[0].startsWith('|') && /^\|[\s:|-]+\|$/.test(lines[1] ?? '')) {
      current.blocks.push({
        type: 'table',
        head: cells(lines[0]),
        rows: lines.slice(2).map(cells),
      });
    } else if (lines.every((l) => LIST.test(l))) {
      const items = lines.map((l) => LIST.exec(l)!);
      current.blocks.push({
        type: 'list',
        ordered: items[0][1] !== undefined,
        items: items.map((m) => m[2]),
      });
    } else if (lines[0]) {
      current.blocks.push({ type: 'paragraph', lines });
    }
  }
  return { slug, title, sections: sections.filter((s) => s.id || s.blocks.length) };
}

/** Text without Markdown marks, for searching. */
export function blockText(block: Block): string {
  const raw =
    block.type === 'paragraph'
      ? block.lines.join(' ')
      : block.type === 'list'
        ? block.items.join(' ')
        : block.type === 'table'
          ? [block.head, ...block.rows].flat().join(' ')
          : block.text;
  return raw.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

export interface HandbookHit {
  page: HandbookPage;
  section: HandbookSection;
  excerpt: string;
}

/** Sections that contain every word of the query. */
export function searchHandbook(pages: HandbookPage[], query: string): HandbookHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: HandbookHit[] = [];
  for (const page of pages) {
    for (const section of page.sections) {
      const texts = section.blocks.map(blockText);
      const all = [page.title, section.title, ...texts].join(' ').toLowerCase();
      if (!words.every((w) => all.includes(w))) continue;
      const best = texts.find((t) => words.some((w) => t.toLowerCase().includes(w))) ?? texts[0];
      hits.push({ page, section, excerpt: best ?? '' });
    }
  }
  return hits;
}

const files = import.meta.glob<string>('../../../docs/handbook/{de,en}/*.md', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function load(lang: HandbookLang): HandbookPage[] {
  return Object.entries(files)
    .filter(([path]) => path.includes(`/${lang}/`))
    .map(([path, source]) => parseHandbook(path.split('/').pop()!.replace(/\.md$/, ''), source))
    .sort((a, b) => a.title.localeCompare(b.title, lang));
}

export const HANDBOOK_PAGES: Record<HandbookLang, HandbookPage[]> = {
  de: load('de'),
  en: load('en'),
};
