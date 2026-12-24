import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991798063822_event_shared_url_dedup';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
// Comment-stripped: the header quotes the cases the rule must refuse.
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const keyFn = sql.slice(
  sql.indexOf('create or replace function api_private.event_url_key'),
  sql.indexOf('create or replace function api_private.event_shared_url_pairs'),
);
const pairsFn = sql.slice(
  sql.indexOf('create or replace function api_private.event_shared_url_pairs'),
  sql.indexOf('create or replace function api_private.run_event_shared_url_dedup'),
);
const runFn = sql.slice(
  sql.indexOf('create or replace function api_private.run_event_shared_url_dedup'),
  sql.indexOf('create or replace function public.run_event_shared_url_dedup'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('event shared-URL dedup', () => {
  it('URL key: trailing numeric id collapses slugs; date ids and short paths are refused', () => {
    expect(keyFn).toMatch(/'\[-\/_\]\(\\d\{5,\}\)\(\?:\\\.html\?\)\?\$'/);
    expect(keyFn).toMatch(/when id ~ '\^20\\d\{6\}\$' then null/);
    expect(keyFn).toMatch(/when length\(path\) <= 3 then null/);
    expect(keyFn).toMatch(/where position\('\/' in nu\) > 0/);
  });

  it('a key counts only when held by 2-4 events all within 12 hours', () => {
    expect(pairsFn).toMatch(
      /having count\(distinct k\.id\) between 2 and 4\s+and max\(ev\.start_date\) - min\(ev\.start_date\) <= interval '12 hours'/,
    );
  });

  it('every candidate needs same city, no venue conflict and a shared rare title word', () => {
    expect(pairsFn).toMatch(/abs\(extract\(epoch from a\.start_date - b\.start_date\)\) <= 43200/);
    expect(pairsFn).toMatch(/coalesce\(a\.city_id = b\.city_id, false\) or a\.city = b\.city/);
    expect(pairsFn).toMatch(/and not coalesce\(a\.venue_id <> b\.venue_id, false\)/);
    expect(pairsFn).toMatch(
      /and not \(not coalesce\(a\.venue_id = b\.venue_id, false\)\s+and a\.vn <> '' and b\.vn <> '' and position\(a\.vn in b\.vn\) = 0 and position\(b\.vn in a\.vn\) = 0\)/,
    );
    expect(pairsFn).toMatch(/having count\(\*\) <= 40(?!\d)/);
    expect(pairsFn).toMatch(
      /and exists \(select 1 from rtok x join rtok y on y\.t = x\.t where x\.id = p\.a_id and y\.id = p\.b_id\)/,
    );
  });

  it('auto needs a URL key; differing starts need different, non-nested titles', () => {
    expect(pairsFn).toMatch(
      /when k is not null\s+and \(same_start\s+or \(fp <> '' and bfp <> '' and fp <> bfp\s+and position\(fp in bfp\) = 0 and position\(bfp in fp\) = 0\)\)\s+then 'auto'/,
    );
    expect(pairsFn).toMatch(
      /when k is null and same_start and coalesce\(venue_same, false\) and fp <> bfp\s+then 'review'/,
    );
  });

  it('merges reversibly, skips decided pairs, queues review only for upcoming events', () => {
    expect(runFn).toMatch(
      /q\.status in \('rejected', 'open'\)[\s\S]*v_blocked := v_blocked \+ 1; continue;/,
    );
    expect(runFn).toMatch(/merge_entities\(p_type => 'event'/);
    expect(runFn).toMatch(
      /if r\.class = 'review' then\s+if r\.a_start < now\(\) then continue; end if;\s+insert into public\.dedup_review_queue/,
    );
    expect(runFn).toMatch(/perform public\.assert_admin_or_internal\(\);/);
  });

  it('no anon access; scheduled with a registry row', () => {
    expect(sql).toMatch(
      /revoke all on function public\.run_event_shared_url_dedup\(boolean, integer\) from public, anon, authenticated;/,
    );
    expect(sql).toMatch(
      /revoke all on function api_private\.run_event_shared_url_dedup\(boolean, integer\) from public, anon, authenticated;/,
    );
    expect(sql.indexOf('insert into public.admin_automations')).toBeLessThan(
      sql.indexOf("select cron.schedule('event_shared_url_dedup'"),
    );
  });

  it('postconditions raise', () => {
    for (const p of ['P1', 'P2', 'P4'])
      expect(verify).toMatch(new RegExp(`raise exception '${p} failed`));
  });
});

describe('db push budget', () => {
  it('the verify block does not run the pair scan', () => {
    expect(verify).not.toMatch(/event_shared_url_pairs\(/);
  });
});

describe('history window (99991798075193)', () => {
  const win = readFileSync(
    join(process.cwd(), 'supabase/migrations', '99991798075193_event_shared_url_dedup_window.sql'),
    'utf8',
  )
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');

  it('bounds the scan by p_from and p_to and passes both through', () => {
    expect(win).toMatch(/and \(p_to is null or e\.start_date < p_to\)/);
    expect(win).toMatch(/from api_private\.event_shared_url_pairs\(p_from, p_to\) p/);
  });

  it('drops the old signatures so named calls stay unambiguous', () => {
    expect(win).toMatch(
      /drop function if exists public\.run_event_shared_url_dedup\(boolean, integer\);/,
    );
    expect(win).toMatch(
      /drop function if exists api_private\.event_shared_url_pairs\(timestamptz\);/,
    );
  });

  it('review rows still only for upcoming events', () => {
    expect(win).toMatch(
      /if r\.class = 'review' then\s+if r\.a_start < now\(\) then continue; end if;/,
    );
  });
});

describe('different starts need span containment (99991798075193)', () => {
  const win = readFileSync(
    join(process.cwd(), 'supabase/migrations', '99991798075193_event_shared_url_dedup_window.sql'),
    'utf8',
  )
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
  it('auto with different starts requires later_inside', () => {
    expect(win).toMatch(
      /case when a\.start_date < b\.start_date then b\.start_date < a\.end_date\s+else a\.start_date < b\.end_date end later_inside/,
    );
    expect(win).toMatch(/or \(coalesce\(later_inside, false\)\s+and fp <> ''/);
  });
});

describe('event_url_key plpgsql (99991798079121)', () => {
  const m = readFileSync(
    join(process.cwd(), 'supabase/migrations', '99991798079121_event_url_key_plpgsql.sql'),
    'utf8',
  )
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
  it('keeps the same refusals and calls the key once per URL', () => {
    expect(m).toMatch(/returns text language plpgsql immutable/);
    expect(m).toMatch(/if id ~ '\^20\\d\{6\}\$' then return null; end if;/);
    expect(m).toMatch(
      /if length\(substr\(nu, position\('\/' in nu\) \+ 1\)\) <= 3 then return null; end if;/,
    );
    expect(m).toMatch(
      /select distinct id, k from \(select id, api_private\.event_url_key\(u\) k from urls\) x where k is not null/,
    );
    expect(m).toMatch(/and \(p_to is null or e\.start_date < p_to\)/);
  });
});

describe('midnight placeholders (99991798079121)', () => {
  it('two 00:00 stamps are not the same instant', () => {
    const m = readFileSync(
      join(process.cwd(), 'supabase/migrations', '99991798079121_event_url_key_plpgsql.sql'),
      'utf8',
    );
    expect(m).toMatch(
      /a\.start_date = b\.start_date\s+and \(a\.start_date at time zone 'UTC'\)::time <> time '00:00' same_start/,
    );
  });
});

describe('span guards (99991798083465)', () => {
  const m = readFileSync(
    join(process.cwd(), 'supabase/migrations', '99991798083465_event_shared_url_span_guards.sql'),
    'utf8',
  )
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
  it('equal starts never pass later_inside; the span is at most a day', () => {
    expect(m).toMatch(/else false end later_inside/);
    expect(m.match(/<= interval '24 hours'/g)?.length).toBe(2);
  });
  it('review candidates: same city, upcoming only', () => {
    expect(m).toMatch(
      /on b\.start_date = a\.start_date and b\.id > a\.id\s+and \(coalesce\(a\.city_id = b\.city_id, false\) or a\.city = b\.city\)\s+where a\.start_date >= now\(\)/,
    );
  });
});
