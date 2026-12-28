import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { QualityQueue, ReviewQualityStatus } from '../QualityQueue';
import type { ReviewItem } from '@/hooks/useAdminReview';

const openEditor = vi.fn();
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor }),
}));
const record = {
  record_label: 'Alabama',
  source_table: 'cities',
  source_id: '00000000-0000-4000-8000-000000000001',
  version: 'v1',
  state: 'passed',
  output: { quality_score: 100, issues: [] },
  cases: [{ id: 'example', label: 'Geography conflicts', reason: 'Check place type' }],
};
const query = {
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  or: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  range: vi.fn().mockResolvedValue({ data: [record], count: 1 }),
  maybeSingle: vi.fn().mockResolvedValue({ data: record }),
};
vi.mock('@/integrations/supabase/untyped', () => ({ untypedFrom: () => query }));

it('lists passed records with open tasks once and filters by linked tasks', async () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <QualityQueue />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('Alabama');
  expect(query.or).toHaveBeenCalledWith(expect.stringContaining('has_cases.eq.true'));
  expect(screen.getByText('Geography conflicts · Check place type')).toHaveAttribute(
    'href',
    '/admin?selected=review-case:example',
  );
  fireEvent.change(screen.getByLabelText('Quality status'), { target: { value: 'linked' } });
  await screen.findByText('Alabama');
  expect(query.eq).toHaveBeenCalledWith('has_cases', true);
  fireEvent.click(screen.getByText('Alabama'));
  expect(openEditor).toHaveBeenCalledWith('cities', record.source_id);
});
it('opens the saved record from a task with only a singular content type', async () => {
  const item = {
    entity_table: null,
    content_type: 'city',
    entity_id: record.source_id,
    queue_type: 'geography',
  } as ReviewItem;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewQualityStatus item={item} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Open saved record'));
  expect(query.eq).toHaveBeenCalledWith('source_table', 'cities');
  expect(openEditor).toHaveBeenCalledWith('cities', record.source_id);
});

it('shows the shared record score for a group of proposals', async () => {
  const item = {
    entity_table: 'venues',
    entity_id: record.source_id,
    queue_type: 'review-group',
  } as ReviewItem;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewQualityStatus item={item} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Open saved record'));
  expect(openEditor).toHaveBeenLastCalledWith('venues', record.source_id);
});
