import { describe, expect, it } from 'vitest';
import { dateInputProps } from '@/lib/scanDateInput';

describe('dateInputProps', () => {
  it('shows a scanned date-time in the date-time picker', () => {
    expect(dateInputProps('2025-03-07T13:00:00')).toEqual({
      type: 'datetime-local',
      value: '2025-03-07T13:00',
    });
  });
  it('shows a date-only value in the date picker', () => {
    expect(dateInputProps('2027-07-15')).toEqual({ type: 'date', value: '2027-07-15' });
  });
  it('offers the date-time picker when nothing was scanned', () => {
    expect(dateInputProps('')).toEqual({ type: 'datetime-local', value: '' });
  });
  it('leaves text it cannot read as a date untouched', () => {
    expect(dateInputProps('next Saturday')).toEqual({ type: 'text', value: 'next Saturday' });
  });
});
