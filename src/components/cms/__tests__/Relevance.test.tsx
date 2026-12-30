import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RelevanceBadge } from '../Relevance';
import { relevanceTable, useRelevance } from '../useRelevance';
const fetchRows = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: () => ({ select: () => ({ in: fetchRows }) }),
}));
const id = '30000000-0000-4000-8000-000000000001';
const signal = { source_table: 'events', source_id: id, score: 80, reason: 'Reviewed programme.' };
describe('Relevance', () => {
  it('uses canonical tables', () => {
    for (const type of ['events', 'tours', 'cruises', 'retreats', 'festival_events'])
      expect(relevanceTable(type)).toBe('events');
    expect(relevanceTable('landmarks')).toBe('cms_landmarks');
    expect(relevanceTable('venues')).toBeNull();
  });
  it.each([
    [0, 'Weak'],
    [39, 'Weak'],
    [40, 'Review'],
    [79, 'Review'],
    [80, 'Strong'],
    [100, 'Strong'],
    [null, 'Pending'],
  ] as const)('labels %s', (score, label) => {
    render(<RelevanceBadge signal={{ ...signal, score }} />);
    expect(screen.getByRole('button').textContent).toContain(label);
  });
  it('shows the checked page, date and literal evidence', async () => {
    render(
      <RelevanceBadge
        signal={{
          ...signal,
          web_status: 'confirmed',
          web_checked_at: '2026-12-30T12:00:00Z',
          web_url: 'https://example.org/event',
          web_quote: 'Queer programme <strong>today</strong>',
        }}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(await screen.findByText(/Website · Evidence found/)).toBeTruthy();
    expect(screen.getByText(/Checked/)).toBeTruthy();
    expect(screen.getByText('Queer programme <strong>today</strong>')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://example.org/event');
  });
  it('batches IDs, isolates entity types and explains the advisory', async () => {
    fetchRows.mockResolvedValue({ data: [signal] });
    function Example() {
      const badge = useRelevance([
        { contentType: 'events', id },
        { contentType: 'guides', id },
      ]);
      return (
        <>
          {badge('events', id)}
          {badge('guides', id)}
        </>
      );
    }
    render(<Example />);
    fireEvent.click(await screen.findByText(/Strong 80/));
    expect(await screen.findByText('Reviewed programme.')).toBeTruthy();
    expect(screen.getByText(/Pending/)).toBeTruthy();
    expect(fetchRows).toHaveBeenCalledTimes(1);
  });
});
