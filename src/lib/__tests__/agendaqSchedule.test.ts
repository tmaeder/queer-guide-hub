import { describe, expect, it } from 'vitest';
import { isAgendaqIndexedSchedule } from '../agendaqSchedule';

describe('AgendaQ indexed schedule identity', () => {
  it('matches only the existing exact recurrence source, both detail and rail projections', () => {
    expect(
      isAgendaqIndexedSchedule({ schedule: { source: 'agendaq-raw', kind: 'recurrence' } }),
    ).toBe(true);
    expect(
      isAgendaqIndexedSchedule({ schedule_source: 'agendaq-raw', schedule_kind: 'recurrence' }),
    ).toBe(true);
    for (const row of [
      null,
      undefined,
      {},
      { schedule: null },
      { schedule: { source: 'agendaq-raw', kind: 'single' } },
      { schedule: { source: 'organizer', kind: 'recurrence' } },
    ])
      expect(isAgendaqIndexedSchedule(row)).toBe(false);
  });
});
