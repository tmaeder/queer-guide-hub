import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards 99991797678498: events can no longer point at a merged-away venue,
// and venue un-merges still move events back. Three outxout events were
// attached to "Anthem Orlando" three days after it was merged away.
const sql = readFileSync(
  'supabase/migrations/99991797678498_events_follow_merged_venue.sql',
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const fn = sql.slice(
  sql.indexOf('create or replace function api_private.event_venue_follow_merge'),
  sql.indexOf('drop trigger if exists a00_event_merged_venue'),
);
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf("select set_config('app.actor'"));

describe('events follow merged venues', () => {
  it('follows duplicate_of_id and only rewrites when it reached a live venue', () => {
    expect(fn).toContain('select duplicate_of_id into v_next from public.venues where id = v_id');
    expect(fn).toMatch(/if v_next is null then\s+new\.venue_id := v_id;/);
    expect(fn).toContain('v_hops >= 5');
  });

  it('stands aside during a venue un-merge', () => {
    expect(fn).toContain("coalesce(current_setting('app.venue_unmerge', true), '') = 'on'");
    expect(patch).toContain("perform set_config(''app.venue_unmerge'', ''on'', true);");
    expect(patch).toContain('execute replace(v_src, v_anchor, v_anchor || v_flag)');
  });

  it('fires on every venue_id write, before the geography and location triggers', () => {
    expect(sql).toMatch(
      /create trigger a00_event_merged_venue\s+before insert or update of venue_id on public\.events/,
    );
    expect('a00_event_merged_venue' < 'a00_event_nonvenue_link').toBe(true);
    expect('a00_event_merged_venue' < 'zzz_event_venue_geography').toBe(true);
  });

  it('repairs existing rows and fails if any remain', () => {
    expect(sql).toMatch(/update public\.events e set venue_id = e\.venue_id/);
    expect(sql).toMatch(/if n <> 0 then\s+raise exception 'P1 failed/);
  });
});
