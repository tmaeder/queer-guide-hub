import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Guards 99991798227020: festival brand dates from date-only editions, and the Market Days brand. */

const MIGRATION = '99991798227020_northalsted_market_days_festival';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const helper = sql.slice(sql.indexOf('create or replace function public.festival_edition_local_date'), sql.indexOf('do $patch$'));
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe(MIGRATION, () => {
  it('reads an edition at 00:00 UTC as its UTC date, anything else in its own timezone', () => {
    expect(helper).toMatch(/\(p_at at time zone 'UTC'\)::time = time '00:00' then \(p_at at time zone 'UTC'\)::date/);
    expect(helper).toMatch(/else \(p_at at time zone coalesce\(p_tz, 'UTC'\)\)::date/);
  });

  it('is created before the patch that calls it, and is not callable by clients', () => {
    expect(sql.indexOf('create or replace function public.festival_edition_local_date')).toBeLessThan(sql.indexOf('do $patch$'));
    expect(sql).toMatch(/revoke all on function public\.festival_edition_local_date\(timestamptz, text\) from public, anon, authenticated/);
  });

  it('patches both mirror expressions exactly once and refuses otherwise', () => {
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(patch).toContain('execute replace(replace(replace(v_src, v_from, v_to), v_from2, v_to2), v_from3, v_to3)');
    expect(patch).toContain("'order by festival_id, start_date desc, coalesce(end_date, start_date) desc, id) x'");
  });

  it('gives Market Days its festival page, VIP pass link and Halsted Street location', () => {
    expect(sql).toContain("website = 'https://northalsted.com/main-events/northalsted-market-days/'");
    expect(sql).toContain("coalesce(ticket_url, 'https://northalsted.com/main-events/market-days-vip-pass/')");
    expect(sql).toContain('latitude = 41.9437, longitude = -87.6494');
  });

  it('links the weekend parties but not the Furball rows with scrape-timestamp dates', () => {
    expect(sql).toContain("'5074b039-9b18-4f26-af95-47a3fa1ef86d'");
    expect(sql).toContain("'60af7f21-da2f-47e2-af90-34ac082ca562'");
    expect(sql).not.toContain('e611f249-efde-402f-985b-e6d311f3ccbc');
    expect(sql).not.toContain('eba23db7-c632-4103-be85-f070a4f3ce38');
  });

  it('postconditions raise', () => {
    expect(verify).toMatch(/mirror not patched/);
    expect(verify).toMatch(/date '2027-08-06' and end_date::date = date '2027-08-08';\s+if v_n <> 1 and exists[\s\S]*?then\s+raise exception 'northalsted-market-days: brand dates/);
  });
});
