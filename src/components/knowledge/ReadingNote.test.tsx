import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ReadingNote } from './ReadingNote';
import notes from './readingNotes.json';
import subjects from './subjectNotes.json';
const locale = vi.hoisted(() => ({ language: 'de-CH' }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: locale }) }));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children }: { to: string; children: string }) => (
    <a href={to}>{children}</a>
  ),
}));
describe('ReadingNote', () => {
  it('keeps bilingual copy and secure references for each supplement', () => {
    expect(Object.keys(notes)).toHaveLength(66);
    for (const note of [...Object.values(notes), ...Object.values(subjects)]) {
      expect(note.de).toBeTruthy();
      expect(note.en).toBeTruthy();
      expect(note.sources.length).toBeGreaterThan(0);
      expect(new Set(note.sources).size).toBe(note.sources.length);
      for (const url of note.sources) expect(new URL(url).protocol).toBe('https:');
    }
  });
  it('keeps identity links separate from references', () => {
    render(<ReadingNote slug="bisexual" />);
    expect(screen.getByText(notes.bisexual.de)).toBeTruthy();
    expect(screen.getByText('Biromantisch').getAttribute('href')).toBe('/tags/biromantic');
  });
  it('only renders a context with its full reviewed source set', () => {
    locale.language = 'en';
    const references = subjects.partners.sources.map((source_url) => ({
      source_url,
      source_type: 'editorial:knowledge-context-20261231-partners',
    }));
    const view = render(<ReadingNote slug="anchor-partner" references={references.slice(1)} />);
    expect(view.container.textContent).toBe('');
    view.rerender(<ReadingNote slug="anchor-partner" references={references} />);
    expect(screen.getByText(subjects.partners.en)).toBeTruthy();
    view.rerender(
      <ReadingNote
        slug="anchor-partner"
        references={references.map((r) => ({ ...r, source_type: 'other' }))}
      />,
    );
    expect(view.container.textContent).toBe('');
  });
});
