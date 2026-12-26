import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ContentRule, ContentRuleRun } from '@/hooks/useContentRules';
import { ContentRulePanel } from '../ContentRulePanel';

const m = vi.hoisted(() => ({ mutate: vi.fn(), runs: [] as unknown[] }));
vi.mock('@/hooks/useContentRules', () => ({
  useContentRuleRuns: () => ({ data: m.runs, isError: false }),
  useSetContentRule: () => ({ mutate: m.mutate, isPending: false }),
}));
const rule: ContentRule = {
  slug: 'event_geo_fill',
  mode: 'live',
  halted_at: null,
  max_per_day: null,
  allowed_until: null,
  preview_requested_at: null,
  learning: false,
  day_limit: 900,
  day_total: 120,
};
const run: ContentRuleRun = {
  id: 1,
  kind: 'halted',
  started_at: new Date().toISOString(),
  records: 1200,
  day_total: 1320,
  day_limit: 900,
  fields: { 'events.city': 1200 },
  sample: [
    {
      source_table: 'events',
      source_id: 'e1',
      op: 'U',
      label: 'Bear Night',
      changes: { city: { from: 'Berlin', to: null } },
    },
  ],
  error: null,
};
beforeEach(() => {
  m.mutate.mockClear();
  m.runs = [];
});

it('shows the volume of a normal rule and asks for a test run', () => {
  render(<ContentRulePanel rule={rule} />);
  expect(screen.getByText(/120 records changed in 24 hours.*above 900/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show what it would change' }));
  expect(m.mutate.mock.calls[0][0]).toMatchObject({ slug: 'event_geo_fill', action: 'test' });
});

it('explains a stopped rule with before and after, and lets an admin allow it', () => {
  m.runs = [run];
  render(<ContentRulePanel rule={{ ...rule, mode: 'halted' }} />);
  expect(screen.getByText(/wanted to change 1,200 records/)).toBeInTheDocument();
  expect(screen.getByText('Bear Night')).toBeInTheDocument();
  expect(screen.getByText('Berlin').tagName).toBe('DEL');
  fireEvent.click(screen.getByRole('button', { name: 'Allow these changes' }));
  expect(m.mutate.mock.calls[0][0]).toMatchObject({ action: 'live' });
});

it('refuses a limit that is not a positive whole number', () => {
  render(<ContentRulePanel rule={rule} />);
  const input = screen.getByLabelText(/Own daily limit/);
  fireEvent.change(input, { target: { value: '-5' } });
  expect(screen.getByRole('button', { name: 'Save limit' })).toBeDisabled();
  fireEvent.change(input, { target: { value: '250' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save limit' }));
  expect(m.mutate.mock.calls[0][0]).toMatchObject({ action: 'limit', maxPerDay: 250 });
});
