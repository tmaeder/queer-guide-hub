import { describe, expect, it } from 'vitest';
import { eventContentType, eventFields } from '../event';
import { getFieldGroups, getFieldGroupLabel } from '../index';

const field = (name: string) => eventFields.find((f) => f.name === name)!;

describe('event editor tasks', () => {
  it('names its tabs by task, in task order', () => {
    expect(getFieldGroups('events').map((g) => getFieldGroupLabel('events', g))).toEqual([
      'When & programme',
      'Where',
      'Entry',
      'About & audience',
      'Images',
      'Visibility & review',
      'Data checks',
    ]);
  });

  it('keeps when, where and entry facts in their own tabs', () => {
    expect(['start_date', 'end_date', 'timezone', 'status'].map((n) => field(n).group)).toEqual(
      Array(4).fill('basic'),
    );
    expect(field('venue_name').group).toBe('location');
    expect(['ticket_url', 'price_min', 'is_free'].map((n) => field(n).group)).toEqual(
      Array(3).fill('details'),
    );
    expect(field('description').group).toBe('relationships');
  });

  it('calls status "Event status" and says it is not publication', () => {
    expect(field('status').label).toBe('Event status');
    expect(field('status').helpText).toMatch(/not publication/i);
  });

  it('puts the programme panel in the schedule tab, explained', () => {
    const panel = eventContentType.extraPanels?.find((p) => p.id === 'programme');
    expect(panel?.group).toBe('basic');
    expect(panel?.description).toBeTruthy();
  });

  it('shows the cruise panel only for cruise events', () => {
    const panel = eventContentType.extraPanels?.find((p) => p.id === 'cruise');
    expect(panel?.group).toBe('location');
    expect(panel?.visibleWhen?.({ event_type: 'cruise' })).toBe(true);
    expect(panel?.visibleWhen?.({ event_type: 'party' })).toBe(false);
  });

  it('shows the recurrence pattern only when it applies or holds data', () => {
    const visible = field('recurrence_pattern').visibleWhen!;
    expect(visible({ is_recurring: false })).toBe(false);
    expect(visible({ is_recurring: true })).toBe(true);
    expect(visible({ is_recurring: false, recurrence_pattern: 'Monthly' })).toBe(true);
  });
});
