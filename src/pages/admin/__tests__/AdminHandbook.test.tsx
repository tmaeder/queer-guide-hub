import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import AdminHandbook from '../AdminHandbook';
import { blockText, HANDBOOK_PAGES, parseHandbook, type Block } from '@/lib/handbook/handbook';

const show = (search: string) =>
  render(
    <MemoryRouter initialEntries={[`/admin/handbook${search}`]}>
      <AdminHandbook />
    </MemoryRouter>,
  );

describe('/admin/handbook', () => {
  it('shows a page in the language of the address and switches it', () => {
    show('?page=sos&lang=de');
    expect(screen.getByRole('heading', { level: 1, name: 'Handbuch' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Das Wichtigste' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'English' }));
    expect(screen.getByRole('heading', { level: 2, name: 'The essentials' })).toBeInTheDocument();
  });

  it('finds a section by its text and opens it', () => {
    show('?page=sos&lang=en');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'location retention' } });
    expect(screen.getByRole('status')).toHaveTextContent('No results.');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nightly system check' } });
    fireEvent.click(screen.getByRole('link', { name: /Known gaps/ }));
    expect(screen.getByRole('heading', { level: 2, name: 'Known gaps' })).toHaveFocus();
  });

  it('links our own addresses and renders tables', () => {
    show('?page=sos&lang=en');
    const article = screen.getByRole('article');
    expect(within(article).getByRole('link', { name: '/admin/trust' })).toHaveAttribute(
      'href',
      '/admin/trust',
    );
    expect(within(article).getAllByRole('table')).toHaveLength(2);
  });

  it('says so when a page does not exist', () => {
    show('?page=nope&lang=en');
    expect(screen.getByText('This page does not exist.')).toBeInTheDocument();
  });
});

describe('handbook files', () => {
  it('are all bundled in both languages', () => {
    expect(HANDBOOK_PAGES.de.map((p) => p.slug).sort()).toEqual(
      HANDBOOK_PAGES.en.map((p) => p.slug).sort(),
    );
    expect(HANDBOOK_PAGES.de.length).toBeGreaterThan(0);
  });

  it('use only Markdown the page can show', () => {
    for (const page of [...HANDBOOK_PAGES.de, ...HANDBOOK_PAGES.en]) {
      for (const section of page.sections) {
        for (const block of section.blocks) {
          // Items one by one: marks only count at the start of a line.
          const parts: Block[] =
            block.type === 'list' ? block.items.map((text) => ({ type: 'note', text })) : [block];
          for (const part of parts)
            expect(blockText(part), `${page.slug}: ${section.title}`).not.toMatch(
              /^(#{1,6}|>|```|-|\*|\d+\.)\s|\|/,
            );
        }
      }
    }
  });

  it('keeps text it does not understand', () => {
    const [section] = parseHandbook('x', '# X\n\n<b>odd</b>').sections;
    expect(blockText(section.blocks[0])).toBe('<b>odd</b>');
  });
});
