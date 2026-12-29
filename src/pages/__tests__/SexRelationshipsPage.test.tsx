vi.mock('@/components/knowledge/KnowledgeTopics', () => ({
  KnowledgeTopics: () => <p>Full topic directory</p>,
}));
vi.mock('@/components/kink/KinkTermsDirectory', () => ({
  KinkTermsDirectory: () => <p>Kinks and features directory</p>,
}));
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import en from '@/i18n/locales/en.json';
import { knowledgeTopicMediaForSlug } from '@/config/knowledgeTopicMedia';
import SexRelationshipsPage from '../SexRelationshipsPage';
import { STATIC_ROUTE_BODY } from '../../../functions/_lib/routeBody';

vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));

const i18n = createInstance();
void i18n.init({ lng: 'en', resources: { en: { translation: en } }, initAsync: false });

function Location() {
  const location = useLocation();
  return <output aria-label="Current URL">{location.pathname + location.search}</output>;
}

function renderPage(path = '/tags/sex-relationships') {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/:locale?/tags/sex-relationships" element={<SexRelationshipsPage />} />
          <Route path="/:locale?/tags" element={<p>Glossary results</p>} />
        </Routes>
        <Location />
      </MemoryRouter>
    </I18nextProvider>,
  );
}

describe('Sex & relationships knowledge section', () => {
  it('keeps the complete directory available and makes its hero shortcut preserve search state', () => {
    const { container } = renderPage('/de/tags/sex-relationships?q=consent&topic=safety');
    expect(screen.getByText('Full topic directory')).toBeInTheDocument();
    expect(container.querySelector('#all-topics')).toHaveTextContent('Full topic directory');
    expect(screen.getByRole('link', { name: 'Browse all topics' })).toHaveAttribute(
      'href',
      '/de/tags/sex-relationships?q=consent&topic=safety#all-topics',
    );
  });

  it('assigns contextual photography to every linked article except the ones with no matching photo', () => {
    renderPage();
    const articles = screen
      .getAllByRole('region')
      .slice(0, 7)
      .flatMap((region) =>
        within(region)
          .getAllByRole('listitem')
          .map((item) => within(item).getByRole('link').getAttribute('href')!.split('/').at(-1)!),
      );
    expect(articles).toHaveLength(23);
    // Published database photos are independent of the static topic collection.
    const withoutPhoto = new Set([
      'sti-guide',
      'sexual-response-cycle',
      'masturbation',
      'strap-on',
      'bdsm',
      'kink',
      'bondage',
    ]);
    for (const slug of articles) {
      if (withoutPhoto.has(slug)) expect(knowledgeTopicMediaForSlug(slug)).toBeUndefined();
      else expect(knowledgeTopicMediaForSlug(slug)).toBeTruthy();
    }
    expect(articles.filter((slug) => withoutPhoto.has(slug)).length).toBeGreaterThan(0);
    for (const slug of ['bear', 'constructor', 'toString']) {
      expect(knowledgeTopicMediaForSlug(slug)).toBeUndefined();
    }
  });

  it('makes all seven requested topics directly reachable with meaningful reading links', () => {
    renderPage();
    const topics = screen.getByRole('navigation', { name: 'Topics' });
    const categories = [
      ['Sexual well-being', 'sexual-health'],
      ['Sex positions', 'sex-positions'],
      ['Sex advice', 'practices-play'],
      ['Sex & relationships', 'relationship-structures'],
      ['Sex toys', 'gear-aesthetics'],
      ['Kink & BDSM', 'bdsm-power-exchange'],
      ['Consent & safer sex', 'safer-sex'],
    ];
    expect(within(topics).getAllByRole('link')).toHaveLength(8);
    // The eighth stop is the kinks & features directory (formerly /kinks).
    expect(within(topics).getByRole('link', { name: 'Kinks & features' })).toHaveAttribute(
      'href',
      '#kinks-features',
    );
    for (const [title, slug] of categories) {
      const region = screen.getByRole('region', { name: title });
      const anchor = within(topics).getByRole('link', { name: title });
      expect(anchor).toHaveAttribute('href', `#${region.id}`);
      const links = within(region)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('href')?.startsWith('/tags'));
      expect(links.at(-1)).toHaveAttribute('href', `/tags/c/${slug}`);
      const photo = within(region).getByRole('img');
      expect(
        links[0].compareDocumentPosition(photo) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(links.length).toBeGreaterThanOrEqual(4);
      expect(region).toHaveTextContent(/\S{4}/);
    }
    expect(screen.getByRole('link', { name: 'Consent' })).toHaveAttribute('href', '/tags/consent');
    expect(screen.getByRole('link', { name: 'Browse Health' })).toHaveAttribute(
      'href',
      '/tags/health',
    );
  });

  it('preserves the locale for every reading link and marks the Knowledge section active', () => {
    renderPage('/de/tags/sex-relationships');
    for (const link of screen.getAllByRole('link')) {
      const href = link.getAttribute('href')!;
      expect(
        href.startsWith('#') ||
          href.startsWith('/de/') ||
          href.startsWith('https://www.pexels.com/photo/') ||
          href.startsWith('https://unsplash.com/photos/'),
      ).toBe(true);
    }
    const navigation = screen.getByRole('navigation', { name: 'Knowledge sections' });
    expect(within(navigation).getByRole('link', { name: 'Sex & relationships' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(navigation).getByRole('link', { name: 'Health' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('searches the existing glossary with a trimmed, encoded query in the current locale', () => {
    renderPage('/de/tags/sex-relationships');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '  consent & care  ' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/tags?q=consent+%26+care');
  });

  it('opens the full glossary for a blank search', () => {
    renderPage();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/tags');
    expect(screen.getByLabelText('Current URL')).not.toHaveTextContent('?');
  });

  it('gives crawlers every topic and reading destination available to readers', () => {
    renderPage();
    const crawlerLinks = STATIC_ROUTE_BODY['/tags/sex-relationships'].links!.map(
      (link) => link.href,
    );
    for (const region of screen.getAllByRole('region')) {
      for (const link of within(region).getAllByRole('link')) {
        if (link.getAttribute('href')?.startsWith('/tags')) {
          expect(crawlerLinks).toContain(link.getAttribute('href'));
        }
      }
    }
  });

  it('provides accessible local photography with visible source credits', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Pars Sahin · Unsplash' })).toHaveAttribute(
      'href',
      'https://unsplash.com/photos/p4t2qWPQ6VM',
    );
    const images = screen.getAllByRole('img');
    expect(images).toHaveLength(8);
    for (const image of images.slice(1)) {
      expect(image).toHaveAttribute('alt');
      expect(image.getAttribute('alt')?.length).toBeGreaterThan(15);
      expect(image.getAttribute('src')).toMatch(
        /^\/images\/knowledge\/sex-relationships\/.+\.webp$/,
      );
      expect(image).toHaveAttribute('width', '1120');
      expect(image).toHaveAttribute('height');
    }
    for (const photographer of [
      'cottonbro studio',
      'Kampus Production',
      'Los Muertos Crew',
      'Pavel Danilyuk',
      'Diana',
      'Ketut Subiyanto',
    ]) {
      for (const credit of screen.getAllByRole('link', { name: new RegExp(photographer) })) {
        expect(credit).toHaveAttribute(
          'href',
          expect.stringContaining('https://www.pexels.com/photo/'),
        );
      }
    }
    for (const region of screen.getAllByRole('region').slice(0, 7)) {
      expect(within(region).getByRole('img')).toBeInTheDocument();
    }
    expect(images[0]).toHaveAttribute('loading', 'eager');
    for (const image of images.slice(1)) expect(image).toHaveAttribute('loading', 'lazy');
  });
});
