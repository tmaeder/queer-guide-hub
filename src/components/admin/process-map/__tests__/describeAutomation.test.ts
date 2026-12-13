import { describe, expect, it } from 'vitest';
import { humanizeSlug, plainSchedule, plainWhat, usefulDescription } from '../describeAutomation';
import type { ProcessAutomation } from '../processMapModel';

const a = (
  slug: string,
  target: string | null = null,
  description: string | null = null,
): ProcessAutomation => ({
  slug,
  name: slug,
  description,
  enabled: true,
  schedule: null,
  last_run_at: null,
  last_run_status: null,
  consecutive_failures: 0,
  lifecycle_state: null,
  action_type: 'cron',
  trigger_type: 'schedule',
  uses_job: true,
  target,
});

describe('plainWhat', () => {
  it.each([
    [a('ev_fill_eventbrite', 'source-eventbrite'), 'Fetches new events from Eventbrite'],
    [a('news_fill_rss', 'source-rss-news'), 'Fetches new news articles from Rss News'],
    [a('vn_drain_validate', 'pipeline-validate'), 'Checks new venues against the basic rules'],
    [a('mp_drain_commit'), 'Publishes approved shop listings'],
    [
      a('event_trust_recompute', 'run_event_trust_recompute'),
      'Recalculates trust scores of events',
    ],
    [a('workflow_runs_purge', 'workflow_runs'), 'Deletes old workflow runs data'],
    [a('push_dm', 'push-dispatcher'), 'Sends push notifications'],
    [
      a('workflow_dispatcher_1min', 'workflow-dispatcher'),
      'Moves every running pipeline one step forward',
    ],
    [a('staging_geocode', 'pipeline-geocode'), 'Adds map coordinates and addresses to venues'],
  ])('%o', (auto, expected) => {
    expect(plainWhat(auto)).toBe(expected);
  });

  it('falls back to a short registry description, then the slug', () => {
    expect(plainWhat(a('zz_unknown', null, 'Rebuilds the thing. More detail here.'))).toBe(
      'Rebuilds the thing',
    );
    expect(plainWhat(a('zz_unknown', null, 'Auto-registered from pg_cron (P1).'))).toBe(
      'Zz unknown',
    );
  });
});

describe('plainSchedule', () => {
  it.each([
    ['*/5 * * * *', 'every 5 min'],
    ['* * * * *', 'every minute'],
    ['20 * * * *', 'hourly at :20'],
    ['0 */3 * * *', 'every 3 h'],
    ['15 3 * * *', 'daily at 03:15 UTC'],
    ['30 5 * * 1', 'Mondays at 05:30 UTC'],
    ['0 4 1 * *', 'monthly on day 1, 04:00 UTC'],
    ['30 seconds', 'every 30 s'],
    ['2-59/5 * * * *', 'every 5 min'],
  ])('%s -> %s', (cron, text) => {
    expect(plainSchedule(cron)).toBe(text);
  });
  it('returns null for no schedule', () => expect(plainSchedule(null)).toBeNull());
});

describe('helpers', () => {
  it('humanizes slugs and hides placeholder descriptions', () => {
    expect(humanizeSlug('event_city_link')).toBe('Event city link');
    expect(usefulDescription(a('x', null, 'Auto-registered from pg_cron'))).toBeNull();
  });
});
