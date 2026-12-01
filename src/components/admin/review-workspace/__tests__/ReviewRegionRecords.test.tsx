import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';

vi.mock('@/hooks/useAdminReview', () => ({
  useReviewMachineActivity: () => ({ data: { decided24h: 0, recent: [] } }),
  useReviewRegionRecords: () => ({
    isError: false,
    data: [
      {
        case_id: 'c1',
        city_id: 'x1',
        name: 'Long Island',
        country_code: 'US',
        kind: 'region',
        venues: 0,
        events: 67,
        people: 2,
      },
      {
        case_id: 'c2',
        city_id: 'x2',
        name: 'Perlacher Forst',
        country_code: 'DE',
        kind: 'non_city',
        venues: 1,
        events: 0,
        people: 0,
      },
    ],
  }),
}));
vi.mock('../JevReviewStatus', () => ({ JevReviewStatus: () => null }));
vi.mock('../ReviewCleanupStatus', () => ({ ReviewCleanupStatus: () => null }));
vi.mock('../KnowledgeReviewQueue', () => ({ KnowledgeReviewQueueLink: () => null }));
import { ReviewAutomationPanel } from '../ReviewAutomationPanel';

it('lists region records with their reason, counts and a link to the city record', () => {
  render(
    <MemoryRouter>
      <ReviewAutomationPanel summary={{}} onInspect={() => {}} />
    </MemoryRouter>,
  );
  expect(screen.getByText('Region records: need relinking (2)')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Long Island' })).toHaveAttribute(
    'href',
    '/admin/content/cities?edit=x1',
  );
  expect(screen.getByText('US · 67 events · 2 people')).toBeInTheDocument();
  expect(screen.getByText(/Region or county used as a city/)).toBeInTheDocument();
  expect(screen.getByText(/Not a city but still linked/)).toBeInTheDocument();
});
