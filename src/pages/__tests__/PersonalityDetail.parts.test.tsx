vi.mock('@/components/knowledge/KnowledgeReferences', () => ({ KnowledgeReferences: () => null }));
/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

// Light mocks so the parts render in isolation without async data / i18n / admin plumbing.
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@/components/admin/inline/Editable', () => ({
  Editable: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/hooks/usePersonalityRelated', () => ({
  usePersonalityRelated: () => ({ news: [], events: [], memorials: [], loading: false }),
}));
// `i18n` is half of what useTranslation returns, and PersonalityOverview reads
// `i18n.language` to localize `description` from `description_i18n`. A double
// that returns only `t` made the component THROW on render rather than fail an
// assertion — which reads as a component bug instead of an incomplete mock.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, d?: string | { defaultValue?: string }) =>
      typeof d === 'object' ? (d.defaultValue ?? _k) : (d ?? _k),
    i18n: { language: 'en' },
  }),
}));

import {
  transformPersonality,
  calculateAge,
  getInitials,
  PersonalityHero,
  PersonalityOverview,
  PersonalitySidebar,
} from '../PersonalityDetail.parts';
vi.mock('@/components/admin/AdminEditButton', () => ({ AdminEditButton: () => null }));
vi.mock('@/components/moderation/ReportButton', () => ({ ReportButton: () => null }));
vi.mock('@/components/share/ShareMenu', () => ({ ShareMenu: () => null }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const makePersonality = (overrides: Record<string, unknown> = {}): any =>
  transformPersonality({
    id: 'p1',
    name: 'Elliot Page',
    profession: 'film actor',
    nationality: 'Canada',
    birth_place: 'Halifax',
    birth_city: { id: 'c1', name: 'Halifax', country: { name: 'Canada', code: 'CA' } },
    birth_date: '1987-02-21',
    description: 'Canadian actor (born 1987)',
    bio: 'Elliot Page is a Canadian actor, producer, and activist.',
    is_living: true,
    verification_status: 'verified',
    ...overrides,
  });

describe('PersonalityDetail.parts', () => {
  it('links nationality to its canonical slug and profession to the working directory filter', () => {
    render(
      <MemoryRouter>
        <PersonalityHero
          personality={makePersonality()}
          countrySlug="canada"
          onProfessionClick={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Canada' })).toHaveAttribute('href', '/country/canada');
    expect(screen.getByRole('link', { name: /film actor/i })).toHaveAttribute(
      'href',
      '/personalities?profession=film%20actor',
    );
  });

  it('transformPersonality returns object', () => {
    expect(typeof transformPersonality({ id: 'p1', name: 'Test' })).toBe('object');
  });
  it('calculateAge handles birth+death', () => {
    expect(typeof calculateAge('1900-01-01', '2000-01-01')).toBe('number');
  });
  it('getInitials returns initials', () => {
    expect(getInitials('John Doe')).toMatch(/J|JD/);
  });

  it('hides the boilerplate description "About" card when a bio is present', () => {
    render(
      <MemoryRouter>
        <PersonalityOverview personality={makePersonality()} />
      </MemoryRouter>,
    );
    expect(screen.queryByText('About')).toBeNull();
    expect(screen.queryByText('Canadian actor (born 1987)')).toBeNull();
    // The richer bio still renders.
    expect(screen.getByText('Biography')).toBeTruthy();
  });

  it('does not repeat the description in the overview when there is no bio', () => {
    // The hero summary carries the short description; a second "About" card
    // printed it again right below.
    render(
      <MemoryRouter>
        <PersonalityOverview personality={makePersonality({ bio: null })} />
      </MemoryRouter>,
    );
    expect(screen.queryByText('About')).toBeNull();
    expect(screen.queryByText('Canadian actor (born 1987)')).toBeNull();
  });

  it('labels the sidebar as life facts', () => {
    render(
      <MemoryRouter>
        <PersonalitySidebar personality={makePersonality()} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Life facts')).toBeTruthy();
    expect(screen.queryByText('Personal Information')).toBeNull();
  });

  it('sidebar omits the Nationality and Profession rows (shown in the hero instead)', () => {
    render(
      <MemoryRouter>
        <PersonalitySidebar personality={makePersonality()} onTagClick={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Nationality')).toBeNull();
    expect(screen.queryByText('Profession')).toBeNull();
    // Date/place facts the hero doesn't carry are kept.
    expect(screen.getByText('Born')).toBeTruthy();
    expect(screen.getByText('Birth Place')).toBeTruthy();
  });

  it('does not repeat the country on the birth place when it matches nationality', () => {
    render(
      <MemoryRouter>
        <PersonalitySidebar personality={makePersonality()} onTagClick={() => {}} />
      </MemoryRouter>,
    );
    // "Halifax" shown, but not re-suffixed with ", Canada" (Canada is the nationality).
    expect(screen.getByText('Halifax')).toBeTruthy();
    expect(screen.queryByText(/Halifax,\s*Canada/)).toBeNull();
  });

  it('keeps the birth-place country when it differs from nationality', () => {
    render(
      <MemoryRouter>
        <PersonalitySidebar
          personality={makePersonality({ nationality: 'American' })}
          onTagClick={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Halifax,\s*Canada/)).toBeTruthy();
  });

  it('hero summary never borrows the biography opening the Biography card repeats', () => {
    render(
      <MemoryRouter>
        <PersonalityHero
          personality={makePersonality({ description: null, is_living: null })}
          countrySlug={null}
          onProfessionClick={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/Elliot Page is a Canadian actor/)).toBeNull();
  });

  it('states the birth year once in the hero', () => {
    render(
      <MemoryRouter>
        <PersonalityHero
          personality={makePersonality({ is_living: null })}
          countrySlug={null}
          onProfessionClick={() => {}}
        />
      </MemoryRouter>,
    );
    // Once on the lifespan line; no second "Born 1987" status chip.
    expect(screen.getAllByText('Born 1987')).toHaveLength(1);
  });
});

it('loads only selected media, ignores untrusted hosts and leaves social profiles alone', () => {
  const social_links = {
    youtube: 'https://youtube.com/@example',
    media_1: 'https://youtu.be/abcdefghijk?si=test',
    media_title_1: 'Example interview',
    media_2: 'https://open.spotify.com/playlist/1234567890123456789012?si=test',
    media_3: 'https://music.apple.com/us/playlist/example/pl.example',
    media_4: 'https://soundcloud.com/artist/sets/collection',
    media_5: 'https://music.youtube.com/playlist?list=PLexample1234',
    media_6: 'https://youtube.com.example.org/watch?v=abcdefghijk',
    media_7: 'javascript:alert(1)',
    media_8: 'https://www.youtube.com/watch?v=12345678901',
    media_title_8: 'Example film',
    media_kind_8: 'trailer',
  };
  const { container } = render(
    <MemoryRouter>
      <PersonalityOverview personality={makePersonality({ social_links })} />
    </MemoryRouter>,
  );
  expect(container.querySelector('iframe')).toBeNull();
  const buttons = screen.getAllByRole('button', { name: /Video · YouTube|Playlist/ });
  expect(buttons).toHaveLength(5);
  expect(screen.getByRole('button', { name: /Movie trailer · YouTube/ })).toHaveTextContent(
    'Example film',
  );
  expect(buttons[4]).toHaveTextContent('Example interview');
  const sources = [
    'https://open.spotify.com/embed/playlist/1234567890123456789012',
    'https://embed.music.apple.com/us/playlist/example/pl.example',
    'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Fsets%2Fcollection',
    'https://www.youtube-nocookie.com/embed/videoseries?list=PLexample1234',
    'https://www.youtube-nocookie.com/embed/abcdefghijk',
  ];
  buttons.forEach((button, index) => {
    fireEvent.click(button);
    expect(container.querySelectorAll('iframe')).toHaveLength(1);
    expect(container.querySelector('iframe')?.src).toBe(sources[index]);
  });
  fireEvent.click(buttons[4]);
  expect(container.querySelector('iframe')).toBeNull();
});
