import { describe, expect, it } from 'vitest';
import { eventContentType, eventFields, eventCollectionContentTypes } from '../event';
import { validateAgainstRegistry } from '@/lib/cms/zodFromFields';
import { toListItem } from '@/components/cms/ContentListPanel/types';
import { getFieldGroups, getFieldGroupLabel } from '../index';

const field = (name: string) => eventFields.find((f) => f.name === name)!;

describe('event editor tasks', () => {
  it.each([
    ['tours', 'tour'],
    ['cruises', 'cruise'],
    ['retreats', 'retreat'],
    ['festival_events', 'festival'],
  ])('creates %s with the correct event type and canonical identity', (id, eventType) => {
    const config = eventCollectionContentTypes[id];
    expect(config.defaults?.event_type).toBe(eventType);
    expect(config.editorContentType).toBe('events');
    expect(config.admin?.includeInAllContent).toBe(false);
    expect(config.lifecycle?.type).toBe('event');
    expect(toListItem({ id: 'record', title: 'Title' }, config).contentType).toBe('events');
  });
  it('includes linked festival editions even when their event type is more specific', () => {
    expect(eventCollectionContentTypes.festival_events.listScope).toContain(
      'festival_id.not.is.null',
    );
    expect(field('festival_id').dynamicOptions?.table).toBe('festivals');
  });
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

  it('allows editing an existing unverified event without changing its verification status', () => {
    const values = {
      title: 'Example Pride 2027',
      event_type: 'pride',
      start_date: '2027-06-07T00:00:00Z',
      city: 'New York',
      country: 'US',
      date_status: 'projected',
      description: 'Programme to be announced.',
      verification_status: 'unverified',
    };
    const result = validateAgainstRegistry(eventContentType, values);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.verification_status).toBe('unverified');
    expect(
      validateAgainstRegistry(eventContentType, { ...values, verification_status: 'unknown' }).ok,
    ).toBe(false);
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
