/**
 * @vitest-environment jsdom
 */
import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { FieldConfig } from '@/types/cms';
import { DateTimeField } from '../DateTimeField';

const field = (name: 'start_date' | 'end_date'): FieldConfig => ({
  name,
  label: name === 'start_date' ? 'Start Date' : 'End Date',
  type: 'datetime',
  group: 'basic',
  eventDateTime: true,
});

function renderEditor(
  initial: Record<string, unknown>,
  name: 'start_date' | 'end_date' = 'start_date',
) {
  const writes = vi.fn();
  function Editor() {
    const [values, setValues] = useState(initial);
    const setFields = (next: Record<string, unknown>) => {
      writes(next);
      setValues((prev) => ({ ...prev, ...next }));
    };
    return (
      <>
        <DateTimeField
          field={field(name)}
          value={values[name]}
          allValues={values}
          setFields={setFields}
          onChange={(value) => setFields({ [name]: value })}
        />
        <label>
          Timezone
          <input
            value={String(values.timezone ?? '')}
            onChange={(e) => setFields({ timezone: e.target.value })}
          />
        </label>
      </>
    );
  }
  render(<Editor />);
  return writes;
}
describe('event editor dates', () => {
  it('shows Chicago local day, saves an edited clock as correct UTC, and does not rewrite on display', () => {
    const writes = renderEditor(
      {
        start_date: '2027-02-14T02:00:00Z',
        end_date: '2027-02-14T05:00:00Z',
        timezone: 'America/Chicago',
      },
      'end_date',
    );
    const input = screen.getByLabelText('End Date', { exact: true });
    expect(input).toHaveValue('2027-02-13T23:00');
    expect(writes).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '2027-02-13T22:30' } });
    expect(writes).toHaveBeenLastCalledWith(
      expect.objectContaining({ end_date: '2027-02-14T04:30:00.000Z' }),
    );
    expect(screen.getByLabelText('End Date', { exact: true })).toHaveValue('2027-02-13T22:30');
    fireEvent.change(screen.getByLabelText('Timezone'), { target: { value: 'America/Denver' } });
    expect(writes).toHaveBeenLastCalledWith({ timezone: 'America/Denver' });
    expect(screen.getByLabelText('End Date', { exact: true })).toHaveValue('2027-02-13T21:30');
  });

  it('shows date-only without timezone drift; exact clock addition requires input and preserves source receipt', () => {
    const receipt = {
      source: 'https://organiser.example',
      precision: 'day',
      time_status: 'pending',
    };
    const writes = renderEditor({
      start_date: '2027-06-26T00:00:00Z',
      timezone: 'America/Chicago',
      field_provenance: { start_date: receipt },
    });
    const input = screen.getByLabelText('Start Date', { exact: true });
    expect(input).toHaveAttribute('type', 'date');
    expect(input).toHaveValue('2027-06-26');
    expect(writes).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Start Date precision'), {
      target: { value: 'minute' },
    });
    const timed = screen.getByLabelText('Start Date', { exact: true });
    expect(timed).toHaveAttribute('type', 'datetime-local');
    expect(timed).toHaveValue('');
    expect(writes).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Start Date precision'), { target: { value: 'day' } });
    expect(screen.getByLabelText('Start Date', { exact: true })).toHaveValue('2027-06-26');
    expect(writes).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Start Date precision'), {
      target: { value: 'minute' },
    });
    fireEvent.change(timed, { target: { value: '2027-06-26T20:00' } });
    expect(writes).toHaveBeenLastCalledWith(
      expect.objectContaining({
        start_date: '2027-06-27T01:00:00.000Z',
        field_provenance: {
          start_date: expect.objectContaining({
            precision: 'minute',
            time_status: 'confirmed',
            previous_source_evidence: receipt,
          }),
        },
      }),
    );
  });

  it('does not infer the operator timezone when the event timezone is missing', () => {
    const writes = renderEditor({ start_date: '2027-02-14T02:00:00Z', timezone: null });
    const input = screen.getByLabelText('Start Date', { exact: true });
    expect(input).toHaveValue('2027-02-14T02:00');
    expect(screen.getByText(/No valid event timezone set/)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: '2027-02-13T20:00' } });
    expect(writes).toHaveBeenLastCalledWith({ start_date: '2027-02-13T20:00' });
    expect(screen.getByRole('alert')).toHaveTextContent('valid event timezone');
    fireEvent.change(screen.getByLabelText('Timezone'), { target: { value: 'America/Chicago' } });
    fireEvent.click(screen.getByRole('button', { name: '2027-02-14 02:00 UTC' }));
    expect(writes).toHaveBeenLastCalledWith(
      expect.objectContaining({ start_date: '2027-02-14T02:00:00.000Z' }),
    );
  });

  it('never silently resolves a DST gap or duplicate local time', () => {
    const writes = renderEditor({
      start_date: '2027-02-14T02:00:00Z',
      timezone: 'America/New_York',
    });
    const input = screen.getByLabelText('Start Date', { exact: true });
    fireEvent.change(input, { target: { value: '2027-03-14T02:30' } });
    expect(writes).toHaveBeenLastCalledWith({ start_date: '2027-03-14T02:30' });
    expect(screen.getByRole('alert')).toHaveTextContent('does not exist');
    fireEvent.change(input, { target: { value: '2027-11-07T01:30' } });
    expect(screen.getByRole('alert')).toHaveTextContent('occurs twice');
    expect(writes).toHaveBeenLastCalledWith({ start_date: '2027-11-07T01:30' });
    fireEvent.click(screen.getByRole('button', { name: '2027-11-07 06:30 UTC' }));
    expect(writes).toHaveBeenLastCalledWith(
      expect.objectContaining({ start_date: '2027-11-07T06:30:00.000Z' }),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
