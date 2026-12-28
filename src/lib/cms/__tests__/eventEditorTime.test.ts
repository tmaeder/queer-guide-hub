import { describe, expect, it } from 'vitest';
import {
  editorDateProvenance,
  editorEventPrecision,
  eventEditorDateOnlyIso,
  eventWallCandidates,
  instantToEventWall,
  validEventEditorZone,
} from '../eventEditorTime';
import { validateEvent } from '@/utils/contentValidation';

describe('event editor clock conversion', () => {
  it('round trips actual Chicago and Denver event times independently of viewer timezone', () => {
    expect(instantToEventWall('2027-02-14T02:00:00Z', 'America/Chicago')).toBe('2027-02-13T20:00');
    expect(instantToEventWall('2027-02-14T05:00:00Z', 'America/Chicago')).toBe('2027-02-13T23:00');
    expect(eventWallCandidates('2027-02-13T23:00', 'America/Chicago')).toEqual([
      '2027-02-14T05:00:00.000Z',
    ]);
    expect(eventWallCandidates('2027-02-13T18:00', 'America/Denver')).toEqual([
      '2027-02-14T01:00:00.000Z',
    ]);
    expect(instantToEventWall('2027-02-14T05:00:00Z', 'America/Denver')).toBe('2027-02-13T22:00');
  });

  it('does not normalise nonexistent spring clock or choose an autumn duplicate', () => {
    expect(eventWallCandidates('2027-03-14T02:30', 'America/New_York')).toEqual([]);
    expect(eventWallCandidates('2027-11-07T01:30', 'America/New_York')).toEqual([
      '2027-11-07T05:30:00.000Z',
      '2027-11-07T06:30:00.000Z',
    ]);
    expect(eventWallCandidates('2027-06-26T19:30', 'Asia/Kathmandu')).toEqual([
      '2027-06-26T13:45:00.000Z',
    ]);
    expect(eventWallCandidates('2027-02-30T18:00', 'America/Chicago')).toEqual([]);
    expect(validEventEditorZone('UTC-6')).toBeNull();
  });

  it('preserves the recorded calendar day and explicit timed UTC midnight', () => {
    const start = '2027-06-26T00:00:00Z';
    expect(editorEventPrecision('start_date', start, { start_date: start, end_date: null })).toBe(
      'day',
    );
    expect(
      editorEventPrecision('start_date', start, {
        start_date: start,
        field_provenance: { start_date: { precision: 'minute' } },
      }),
    ).toBe('minute');
    expect(eventEditorDateOnlyIso('2027-06-27', start, 'start_date')).toBe(
      '2027-06-27T00:00:00.000Z',
    );
    expect(eventEditorDateOnlyIso('2027-06-27', '2027-06-26T23:59:59Z', 'end_date')).toBe(
      '2027-06-27T23:59:59.000Z',
    );
  });

  it('keeps previous publisher receipt and other fields when manual precision changes', () => {
    const receipt = {
      source: 'https://organiser.example/event',
      precision: 'day',
      time_status: 'pending',
      checked_at: '2026-12-01',
    };
    const data = { field_provenance: { start_date: receipt, venue_name: { source: 'venue' } } };
    const first = editorDateProvenance(data, 'start_date', 'minute', '2027-06-26T18:00:00Z');
    expect(first).toEqual({
      start_date: {
        source: 'admin:cms-editor',
        precision: 'minute',
        time_status: 'confirmed',
        value: '2027-06-26T18:00:00Z',
        previous_source_evidence: receipt,
      },
      venue_name: { source: 'venue' },
    });
    const second = editorDateProvenance(
      { field_provenance: first },
      'start_date',
      'minute',
      '2027-06-26T19:00:00Z',
    );
    expect(second).toMatchObject({ start_date: { previous_source_evidence: receipt } });
    expect(data.field_provenance.start_date).toEqual(receipt);
  });

  it('blocks saving an unresolved wall-clock draft, including optional end date', () => {
    for (const key of ['start_date', 'end_date']) {
      const result = validateEvent({
        title: 'Event',
        start_date: '2027-02-14T02:00:00Z',
        [key]: '2027-03-14T02:30',
      });
      expect(result.isValid).toBe(false);
      expect(
        result.errors.some((e) => e.field === key && e.message.includes('event timezone')),
      ).toBe(true);
    }
    expect(
      validateEvent({
        title: 'Event',
        start_date: '2027-02-14T02:00:00Z',
        end_date: '2027-02-14T05:00:00Z',
      }).isValid,
    ).toBe(true);
  });
});
