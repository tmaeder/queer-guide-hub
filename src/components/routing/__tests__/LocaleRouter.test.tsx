/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router';
import { setLocaleChoice } from '@/i18n/localeChoice';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string) => k,
    i18n: { language: 'en', changeLanguage: vi.fn() },
  }),
}));

import { LocaleRouter } from '../LocaleRouter';

describe('LocaleRouter', () => {
  it('renders outlet', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/en']}>
        <Routes>
          <Route path="/:locale" element={<LocaleRouter />}>
            <Route index element={<div>home</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(container).toBeTruthy();
  });
});

describe('LocaleRouter follows the chosen language', () => {
  function Where() {
    const { pathname, search } = useLocation();
    return <output aria-label="where">{pathname + search}</output>;
  }
  function renderAt(path: string) {
    render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/:locale?" element={<LocaleRouter />}>
            <Route index element={<Where />} />
            <Route path="venues" element={<Where />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    return screen.getByLabelText('where').textContent;
  }

  beforeEach(() => localStorage.clear());

  it('redirects an unprefixed path to the chosen language', () => {
    setLocaleChoice('de');
    expect(renderAt('/venues?sort=name')).toBe('/de/venues?sort=name');
  });

  it('redirects the homepage to /<lang>', () => {
    setLocaleChoice('fr');
    expect(renderAt('/')).toBe('/fr');
  });

  it('keeps an explicit prefix even when another language is chosen', () => {
    setLocaleChoice('de');
    expect(renderAt('/fr/venues')).toBe('/fr/venues');
  });

  it('stays put without a choice or when English is chosen', () => {
    expect(renderAt('/venues')).toBe('/venues');
    cleanup();
    setLocaleChoice('en');
    expect(renderAt('/venues')).toBe('/venues');
  });
});
