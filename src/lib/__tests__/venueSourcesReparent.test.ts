import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guards 99991797630757. Moving 9,126 sources off merged venues must not
// reclassify the survivors (a dry run turned "Lion World" cruising -> bar), and
// the category trigger must never take a venue out of 'cruising', because
// venues.safety_gated keys on category = 'cruising' in every country.
const sql = readFileSync(
  'supabase/migrations/99991797630757_venue_sources_reparent_stranded.sql',
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

const trigger = sql.slice(
  sql.indexOf('create or replace function public.refresh_venue_primary_category_source'),
  sql.indexOf('create table if not exists api_private.venue_source_reparent_log'),
);
const reparent = sql.slice(
  sql.indexOf('create or replace function api_private.reparent_stranded_venue_sources'),
  sql.indexOf('do $verify$'),
);

describe('stranded venue source reparent', () => {
  it('skips the category trigger while the reparent flag is on, before any work', () => {
    const flag = trigger.indexOf(
      "IF coalesce(current_setting('app.venue_source_reparent',true),'')='on' THEN RETURN NEW; END IF;",
    );
    expect(flag).toBeGreaterThan(-1);
    expect(flag).toBeLessThan(trigger.indexOf('SELECT * INTO v FROM public.venues'));
  });

  it('never moves a venue out of cruising', () => {
    const skip = trigger.slice(
      trigger.indexOf('IF NOT FOUND'),
      trigger.indexOf('THEN RETURN NEW; END IF;\n  SELECT array_agg'),
    );
    expect(skip).toContain("OR v.category='cruising'");
  });

  it('sets the flag before moving and clears it after', () => {
    const on = reparent.indexOf("set_config('app.venue_source_reparent', 'on', true)");
    const upd = reparent.indexOf('update public.venue_sources s set venue_id = l.to_venue_id');
    const off = reparent.indexOf("set_config('app.venue_source_reparent', '', true)");
    expect(on).toBeGreaterThan(-1);
    expect(on).toBeLessThan(upd);
    expect(upd).toBeLessThan(off);
  });

  it('logs every moved row and only moves rows it logged', () => {
    expect(reparent).toContain('insert into api_private.venue_source_reparent_log');
    expect(reparent).toContain('from logged l where s.id = l.source_id');
  });

  it('moves only onto a survivor, never onto another merged row', () => {
    expect(reparent).toMatch(
      /join public\.venues p on p\.id = c\.nxt\s+where p\.duplicate_of_id is null/,
    );
  });
});
