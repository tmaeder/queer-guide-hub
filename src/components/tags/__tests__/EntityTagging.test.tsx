import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { EntityTagGroups } from '../EntityTagGroups';
import { EntityTagFilter } from '../EntityTagFilter';

const state = vi.hoisted(() => ({ affirmed: true }));
vi.mock('@/hooks/useAgeAffirmation', () => ({ useAgeAffirmation: () => state }));
vi.mock('@/hooks/useKinkFilterTerms', () => ({
  useKinkCardTags: (tags: string[]) => (state.affirmed ? tags : []),
}));
vi.mock('@/hooks/useEntityTagging', () => ({
  useEntityTagFacets: () => ({
    data: [
      {
        tag_id: '1',
        slug: 'piss-play',
        name: 'Piss Play',
        facet: 'kink',
        context: 'theme',
        is_adult: true,
      },
      {
        tag_id: '2',
        slug: 'bondage',
        name: 'Bondage',
        facet: 'kink',
        context: 'play',
        is_adult: true,
      },
      {
        tag_id: '3',
        slug: 'fisting',
        name: 'Fisting',
        facet: 'kink',
        context: 'play',
        is_adult: true,
      },
      {
        tag_id: '4',
        slug: 'latex',
        name: 'Latex',
        facet: 'kink',
        context: 'dress-code',
        is_adult: true,
      },
      {
        tag_id: '5',
        slug: 'counseling',
        name: 'Counseling',
        facet: 'service',
        context: 'service',
        is_adult: false,
      },
    ],
  }),
  useEntityTagOptions: () => ({
    data: [
      { slug: 'piss-play', name: 'Piss Play', facet: 'kink', entity_count: 2, is_adult: true },
      {
        slug: 'counseling',
        name: 'Counseling',
        facet: 'service',
        entity_count: 3,
        is_adult: false,
      },
    ],
  }),
}));

describe('directory tagging', () => {
  it('shows requested kinks with canonical links and distinct contexts', () => {
    state.affirmed = true;
    render(
      <MemoryRouter>
        <EntityTagGroups type="event" id="event" />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Kinks & fetish interests' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Piss Play' })).toHaveAttribute(
      'href',
      '/tags/piss-play',
    );
    expect(screen.getByRole('link', { name: 'Fisting' })).toHaveAttribute('href', '/tags/fisting');
    expect(screen.getByRole('link', { name: 'Bondage' })).toBeInTheDocument();
    expect(screen.getByText('Play')).toBeInTheDocument();
    expect(screen.getByText('Theme')).toBeInTheDocument();
    expect(screen.getByText('Dress code')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Services' })).toBeInTheDocument();
  });
  it('keeps adult interests hidden until affirmation while retaining services', () => {
    state.affirmed = false;
    render(
      <MemoryRouter>
        <EntityTagGroups type="organization" id="org" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link', { name: 'Fisting' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Counseling' })).toBeInTheDocument();
  });
  it('filters by canonical slug rather than display name', () => {
    state.affirmed = true;
    const onChange = vi.fn();
    render(<EntityTagFilter type="organization" selected={[]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('combobox'));
    fireEvent.click(screen.getByRole('option', { name: 'Piss Play (2)' }));
    expect(onChange).toHaveBeenCalledWith(['piss-play']);
  });
});
