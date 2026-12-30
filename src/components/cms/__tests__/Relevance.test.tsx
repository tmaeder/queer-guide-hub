import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { relevanceTable, RelevanceBadge, useRelevance } from '../Relevance';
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
