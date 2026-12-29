/**
 * @vitest-environment jsdom
 *
 * A flyer without a year was suggested as 2024. The submitter is asked now, and
 * nothing can be sent until they answer.
 */
import '@/i18n';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FlyerScanItem, FlyerScanResult } from '@/hooks/useFlyerScan';
import {
  resolveScannedDate,
  type DateQuestion,
} from '../../../../supabase/functions/_shared/scan-event-date';
import { FlyerScanResults } from '../FlyerScanResults';

const now = new Date('2026-12-28T10:00:00Z');
const f = (value: unknown) => ({ value, confidence: 0.9, source: 'test' });

function scanned(title: string, start: string | null, dateText: string, end?: string) {
  const r = resolveScannedDate({ start, end, dateText, source: dateText, now });
  const item: FlyerScanItem = {
    detected_type: 'event',
    fields: {
      title: f(title),
      date_text: f(dateText),
      city: f('Berlin'),
      ...(r.start ? { start_date: f(r.start) } : {}),
      ...(r.end ? { end_date: f(r.end) } : {}),
    },
    date_question: r.question as DateQuestion | null,
    matches: {
      venue_candidates: [],
      city: null,
      country: null,
      duplicates: [],
      duplicate_events: [],
      duplicate_venues: [],
    },
  };
  return item;
}

function show(items: FlyerScanItem[]) {
  const onSubmitBatch = vi.fn();
  render(
    <FlyerScanResults
      results={[{ source_file: 'f.jpg', image_url: null, items } as unknown as FlyerScanResult]}
      onSubmitBatch={onSubmitBatch}
      onDismiss={vi.fn()}
    />,
  );
  const submit = () => screen.getByRole('button', { name: /^Submit \d/ });
  const sent = () => {
    fireEvent.click(submit());
    return onSubmitBatch.mock.calls[0][0].map((r: { data: Record<string, unknown> }) => r.data);
  };
  return { submit, sent };
}

describe('missing year', () => {
  it('blocks submitting until answered, then sends the answered year', () => {
    const { submit, sent } = show([scanned('Gummi', '2024-01-15T22:00', 'Fr 15. Januar, 22 Uhr')]);
    expect(submit()).toBeDisabled();
    expect(screen.getByText(/No year is printed/)).toBeInTheDocument();
    expect(screen.getByText(/2027.* fits the printed weekday/)).toBeInTheDocument();
    const fits = screen.getByRole('button', { name: /2027/ });
    expect(fits).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(fits);
    expect(submit()).toBeEnabled();
    expect(sent()[0].start_date).toBe('2027-01-15T22:00');
  });

  it('one answer covers a programme that runs over New Year', () => {
    const { sent } = show([
      scanned('A', 'XXXX-12-31T22:00', '31.12. 22:00 - 06:00', 'XXXX-01-01T06:00'),
      scanned('B', 'XXXX-01-15T22:00', '15.01. 22:00'),
    ]);
    fireEvent.click(screen.getByRole('button', { name: '2026 / 2027' }));
    const rows = sent();
    expect(rows[0]).toMatchObject({
      start_date: '2026-12-31T22:00',
      end_date: '2027-01-01T06:00',
    });
    expect(rows[1].start_date).toBe('2027-01-15T22:00');
  });

  it('takes another year typed in', () => {
    const { submit, sent } = show([scanned('A', 'XXXX-01-15T22:00', '15.01. 22:00')]);
    fireEvent.change(screen.getByLabelText('Other year'), { target: { value: '203' } });
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Other year'), { target: { value: '2030' } });
    expect(sent()[0].start_date).toBe('2030-01-15T22:00');
  });

  it('offers an existing listing only for the answered year', () => {
    const item = scanned('Gummi', 'XXXX-01-15T22:00', '15.01. 22:00');
    item.matches.duplicates = [{ id: 'd', title: 'Gummi 2027', score: 0.7, type: 'event' }];
    item.matches.duplicate_events = [
      { id: 'd', title: 'Gummi 2027', score: 0.7, start_date: '2027-01-15T21:00:00Z' },
    ];
    show([item]);
    expect(screen.queryByText('Gummi 2027')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /2028/ }));
    expect(screen.queryByText('Gummi 2027')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /January.*2027|2027.*January/ }));
    expect(screen.getByText('Gummi 2027')).toBeInTheDocument();
  });

  it('does not ask about an event the submitter left out', () => {
    show([scanned('A', 'XXXX-01-15T22:00', '15.01. 22:00')]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include this item' }));
    expect(screen.queryByTestId('scan-date-questions')).toBeNull();
  });
});

describe('missing time and date', () => {
  it('accepts "Time unknown" and sends the date alone', () => {
    const { submit, sent } = show([scanned('A', '2027-01-15T00:00', '15.01.2027')]);
    expect(submit()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Time unknown' }));
    expect(sent()[0].start_date).toBe('2027-01-15');
  });

  it('asks for the whole date when none is printed', () => {
    const { submit, sent } = show([scanned('A', null, '')]);
    fireEvent.change(screen.getByLabelText(/No clear date was found/), {
      target: { value: '2027-02-06' },
    });
    expect(submit()).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '21:30' } });
    expect(sent()[0].start_date).toBe('2027-02-06T21:30');
  });

  it('asks nothing when the flyer prints everything', () => {
    const { submit } = show([scanned('A', '2027-01-15T22:00', '15.01.2027, 22 Uhr')]);
    expect(screen.queryByTestId('scan-date-questions')).toBeNull();
    expect(submit()).toBeEnabled();
  });

  it('a cleared start blocks submitting', () => {
    const { submit } = show([scanned('A', '2027-01-15T22:00', '15.01.2027, 22 Uhr')]);
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '' } });
    expect(submit()).toBeDisabled();
    expect(screen.getByText('Enter a start date')).toBeInTheDocument();
  });
});
