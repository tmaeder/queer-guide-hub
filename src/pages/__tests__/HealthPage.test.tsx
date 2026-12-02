vi.mock('@/components/knowledge/KnowledgeTopics', () => ({ KnowledgeTopics: () => null }));
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import HealthPage from '../HealthPage';

vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));

function renderHealth(path = '/tags/health') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <HealthPage />
    </MemoryRouter>,
  );
}

describe('Health resources', () => {
  it('credits all Pexels photos and prioritizes only the lead image', () => {
    renderHealth('/de/tags/health');
    const credits = screen.getAllByRole('link', { name: /Pexels$/ });
    expect(credits).toHaveLength(4);
    expect(new Set(credits.map((link) => link.getAttribute('href'))).size).toBe(4);
    for (const credit of credits) {
      expect(credit.getAttribute('href')).toMatch(/^https:\/\/www\.pexels\.com\/photo\//);
    }
    expect(
      screen.getByAltText('Two people with backpacks sitting together in a green park'),
    ).toHaveAttribute('loading', 'eager');
    expect(
      screen.getByAltText('Two people in rainbow shirts posing playfully outdoors'),
    ).toHaveAttribute('loading', 'lazy');
    expect(
      screen.getByAltText('Community gathering in Pride shirts on steps in Barcelona'),
    ).toHaveAttribute('loading', 'lazy');
  });
  it('connects every chemsex chart to its existing section, retaining the locale', () => {
    renderHealth('/de/tags/health');
    const chemsex = screen.getByRole('region', { name: 'Chemsex & harm reduction' });
    for (const [label, destination] of [
      ['Chemsex Wheel', '/tags/chemsex#chemsex-wheel'],
      ['Why people mix: the pharmacosex model', '/tags/chemsex#pharmacosex'],
      ['Drug interaction chart', '/tags/interactions'],
      ['Consent diagram', '/tags/chemsex#figure'],
      ['Chemsex myths & facts', '/tags/chemsex#myths'],
    ]) {
      expect(within(chemsex).getByRole('link', { name: new RegExp(label) })).toHaveAttribute(
        'href',
        `/de${destination}`,
      );
    }
  });

  it('makes testing, five health topics and support directly reachable', () => {
    renderHealth();
    expect(screen.getByRole('link', { name: /Find a testing site/ })).toHaveAttribute(
      'href',
      '/tags/sti-guide#testing-sites',
    );
    const topics = screen.getByRole('region', { name: 'Health topics' });
    expect(
      within(topics)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([
      '/tags/c/sexual-health',
      '/tags/c/mental-health',
      '/tags/c/trans-health',
      '/tags/c/physical-reproductive',
      '/tags/c/substances-harm-reduction',
    ]);
    expect(screen.getByRole('link', { name: 'Support organizations' })).toHaveAttribute(
      'href',
      '/organizations?role=support',
    );
    const navigation = screen.getByRole('navigation', { name: 'Knowledge sections' });
    expect(within(navigation).getByRole('link', { name: 'Health' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
