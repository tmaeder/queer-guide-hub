/**
 * Guards 99991797627818_staging_venue_address_parts.sql, which copies
 * location.street / house_number / address_extra from a committed staging row
 * onto its venue. Assertions run over comment-stripped SQL because the header
 * quotes the statements it discusses.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991797627818_staging_venue_address_parts.sql';
const raw = readFileSync(resolve(__dirname, '../../../supabase/migrations', MIGRATION), 'utf8');
const sql = raw
  .split('\n')
  .filter((line) => !/^\s*--/.test(line))
  .join('\n');
const fn = sql.slice(sql.indexOf('create or replace function'), sql.indexOf('comment on function'));
const update = fn.slice(
  fn.indexOf('update public.venues'),
  fn.indexOf('return null;', fn.indexOf('update public.venues')),
);

describe('staging → venue address parts', () => {
  it('never touches commit_venue_staging_item', () => {
    expect(sql).not.toMatch(/commit_venue_staging_item/);
  });

  it('fires after the commit writes target_record_id, for venues only', () => {
    expect(sql).toMatch(
      /create trigger trg_staging_venue_address_parts\s+after update of target_record_id on public\.ingestion_staging/,
    );
    expect(sql).toMatch(/new\.target_table = 'venues'/);
    expect(sql).toMatch(/new\.target_record_id is distinct from old\.target_record_id/);
  });

  it('fills only an empty street, and only when the stored address is the staged text', () => {
    expect(update).toMatch(/where v\.id = new\.target_record_id/);
    expect(update).toMatch(/and v\.street is null/);
    expect(update).toMatch(
      /public\.dedup_despace\(v\.address\) = public\.dedup_despace\(v_address\)/,
    );
  });

  it('writes nothing without a street or an address line', () => {
    expect(fn).toMatch(
      /if v_street is null or v_address is null or public\.dedup_despace\(v_address\) = '' then\s+return null;/,
    );
  });

  it('cannot fail the commit', () => {
    expect(fn).toMatch(/exception when others then\s+raise warning/);
  });

  it('postconditions raise', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(/raise exception 'P1 failed/);
    expect(verify).toMatch(/raise exception 'P2 failed/);
  });
});
