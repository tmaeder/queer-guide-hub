import { describe, expect, it } from 'vitest';
import {
  EMPTY_SAILING,
  cruiseSavePayload,
  validateCruiseDraft,
  type CruisePortDraft,
} from '@/hooks/useCruiseAdmin';

const port = (over: Partial<CruisePortDraft>): CruisePortDraft => ({
  key: 'k',
  day_number: '1',
  port_date: '',
  is_sea_day: false,
  city_id: 'c1',
  city_name: 'Miami',
  country_name: 'United States',
  arrive_time: '',
  depart_time: '16:00',
  is_overnight: false,
  status: 'scheduled',
  note: '',
  ...over,
});
const ok = {
  ...EMPTY_SAILING,
  sailing_type: 'full_charter',
  crowd: 'mixed',
  region: 'caribbean',
} as const;

describe('validateCruiseDraft', () => {
  it('requires type, crowd and region', () => {
    expect(validateCruiseDraft(EMPTY_SAILING, [])).toEqual([
      'Choose a sailing type.',
      'Choose a crowd.',
      'Choose a region.',
    ]);
    expect(validateCruiseDraft({ ...ok }, [])).toEqual([]);
  });

  it('requires a city unless the row is a sea day', () => {
    expect(validateCruiseDraft({ ...ok }, [port({ city_id: null })])).toEqual([
      'Port 1: choose a city or mark it as a sea day.',
    ]);
    expect(validateCruiseDraft({ ...ok }, [port({ city_id: null, is_sea_day: true })])).toEqual([]);
  });

  it('rejects non-numeric nights and days', () => {
    expect(validateCruiseDraft({ ...ok, nights: 'seven' }, [port({ day_number: 'x' })])).toEqual([
      'Nights must be a whole number.',
      'Port 1: day must be a whole number.',
    ]);
  });
});

describe('cruiseSavePayload', () => {
  it('keeps port order, drops the city on sea days and empties to null', () => {
    const { p_sailing, p_ports } = cruiseSavePayload({ ...ok, status_checked_at: '' }, [
      port({}),
      port({ is_sea_day: true, city_id: 'stale', depart_time: '' }),
    ]);
    expect(p_sailing.status_checked_at).toBeNull();
    expect(p_ports.map((p) => [p.city_id, p.depart_time])).toEqual([
      ['c1', '16:00'],
      [null, null],
    ]);
  });
});
