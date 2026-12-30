import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ARTICLE_PHOTOS } from '@/config/knowledgeArticlePhotos';
import {
  KnowledgeCover,
  KnowledgeSectionIntro,
  KnowledgeSectionLinks,
} from '../KnowledgeSectionIntro';
import { KNOWLEDGE_CATEGORY_PHOTOS } from '@/config/knowledgeCategoryPhotos';
import { KNOWLEDGE_SECTION_PHOTOS } from '@/config/knowledgeEditorial';

describe('Shared Knowledge introductions', () => {
  it('bypasses cached HTML for newly published article photos', () => {
    const photo = ARTICLE_PHOTOS['restorative-justice'];
    if (!photo) throw new Error('Missing restorative-justice article photo');
    render(
      <MemoryRouter>
        <KnowledgeCover cover={photo}>Restorative justice</KnowledgeCover>
      </MemoryRouter>,
    );
    expect(screen.getByRole('img', { name: photo.alt })).toHaveAttribute(
      'src',
      '/images/knowledge/articles/restorative-justice.webp?v=2',
    );
  });

  it.each(Object.entries(KNOWLEDGE_SECTION_PHOTOS))(
    'gives %s a credited, prioritized local photograph',
    (_, photo) => {
      render(
        <MemoryRouter>
          <KnowledgeSectionIntro
            title="Section"
            introduction="Find a starting point."
            photo={photo}
            primary={{ to: '#start', label: 'Start reading' }}
            secondary={{ to: '#topics', label: 'All topics' }}
          />
        </MemoryRouter>,
      );
      const image = screen.getByRole('img', { name: photo.alt });
      expect(image).toHaveAttribute('src', `/images/knowledge/${photo.file}.webp`);
      expect(image).toHaveAttribute('loading', 'eager');
      expect(image.parentElement).toHaveClass('rounded-container');
      expect(image.parentElement).not.toHaveClass('rounded-t-container');
      const cover = image.closest('figure')!;
      expect(within(cover).getByRole('heading', { name: 'Section' })).toBeInTheDocument();
      expect(within(cover).getByRole('link', { name: 'Start reading' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: photo.credit })).toHaveAttribute(
        'href',
        photo.source,
      );
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    },
  );

  it('shows the historical photograph author, source, licence and display-crop notice', () => {
    const photo = KNOWLEDGE_CATEGORY_PHOTOS['history-rights'];
    render(
      <MemoryRouter>
        <KnowledgeSectionIntro
          title="History & Rights"
          introduction="History"
          photo={photo}
          primary={{ to: '#topics', label: 'Topics' }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('img', { name: /Stonewall Inn exterior/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Azdrag.*cropped & resized/ })).toHaveAttribute(
      'href',
      photo.source,
    );
    expect(screen.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/4.0/',
    );
  });

  it('keeps native documentary media and its credit in the shared photo tile', () => {
    render(
      <MemoryRouter initialEntries={['/tags/rights-by-country/sources']}>
        <KnowledgeSectionIntro
          title="Where this data comes from"
          introduction="Read the sources."
          media={
            <figure>
              <img src="/original.webp" alt="Library shelves" />
              <figcaption>Original credit</figcaption>
            </figure>
          }
          primary={{ to: '#source', label: 'The source' }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('img', { name: 'Library shelves' })).toHaveAttribute(
      'src',
      '/original.webp',
    );
    expect(screen.getByText('Original credit')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'The source' })).toHaveAttribute(
      'href',
      '/tags/rights-by-country/sources#source',
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('keeps localized paths and active URL filters when jumping within specialized sections', () => {
    render(
      <MemoryRouter initialEntries={['/de/personalities?profession=artist&page=2']}>
        <KnowledgeSectionIntro
          title="People"
          introduction="Explore their stories."
          photo={KNOWLEDGE_SECTION_PHOTOS.personalities}
          primary={{ to: '#directory', label: 'Directory' }}
          secondary={{ to: '#topics', label: 'Topics' }}
        />
        <KnowledgeSectionLinks
          links={[
            { to: '#eras', label: 'Eras' },
            { to: '/history', label: 'History' },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Directory' })).toHaveAttribute(
      'href',
      '/de/personalities?profession=artist&page=2#directory',
    );
    expect(screen.getByRole('link', { name: 'Topics' })).toHaveAttribute(
      'href',
      '/de/personalities?profession=artist&page=2#topics',
    );
    const nav = screen.getByRole('navigation', { name: 'Explore this section' });
    expect(within(nav).getByRole('link', { name: 'Eras' })).toHaveAttribute(
      'href',
      '/de/personalities?profession=artist&page=2#eras',
    );
    expect(within(nav).getByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/de/history',
    );
  });
});
