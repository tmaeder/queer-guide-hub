/**
 * Guards 99991797623664_venue_structured_address.sql.
 *
 * Assertions run over comment-stripped SQL: the header quotes the shapes it
 * rejects, so a raw `toContain` would pass with the statement deleted.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991797623664_venue_structured_address.sql';
const raw = readFileSync(resolve(__dirname, '../../../supabase/migrations', MIGRATION), 'utf8');
const sql = raw
  .split('\n')
  .filter((line) => !/^\s*--/.test(line))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('venue structured address migration', () => {
  it('adds the three nullable part columns', () => {
    for (const col of ['street', 'house_number', 'address_extra']) {
      expect(statements).toMatch(new RegExp(`add column if not exists ${col} text[,;]\\n`));
    }
    const addColumns = statements.slice(
      statements.indexOf('alter table public.venues\n  add column'),
      statements.indexOf('comment on column'),
    );
    expect(addColumns).toContain('address_extra');
    expect(addColumns).not.toMatch(/not null|default/i);
  });

  it('attaches the parts trigger UNSCOPED, so a column list cannot hide a write', () => {
    expect(statements).toMatch(
      /create trigger trg_venues_address_parts\s+before insert or update on public\.venues\s+for each row/,
    );
    expect(statements).not.toMatch(/trg_venues_address_parts\s+before insert or update of/);
  });

  it('clears the parts only when the free text changed and the parts did not', () => {
    const fn = statements.slice(statements.indexOf('venues_normalize_address_parts()'));
    expect(fn).toMatch(/new\.address is distinct from old\.address/);
    for (const col of ['street', 'house_number', 'address_extra']) {
      expect(fn).toMatch(new RegExp(`new\\.${col} is not distinct from old\\.${col}`));
      expect(fn).toMatch(new RegExp(`new\\.${col} := null;`));
      expect(fn).toMatch(new RegExp(`new\\.${col} := nullif\\(btrim\\(new\\.${col}\\), ''\\);`));
    }
  });

  it('patches the private-address guard by an exactly-once anchor, never restating it', () => {
    expect(statements).toContain(
      "pg_get_functiondef('public.guard_private_address()'::regprocedure)",
    );
    expect(statements).toMatch(/if v_count <> 1 then\s+raise exception/);
    expect(statements).toContain("concat_ws(' ', v_row->>'street', v_row->>'house_number')");
    expect(statements).not.toMatch(/create or replace function public\.guard_private_address/);
  });

  it('postconditions raise rather than notice', () => {
    for (const p of ['P1 failed', 'P2 failed', 'P3 failed', 'P4 failed']) {
      expect(verify).toMatch(new RegExp(`raise exception '${p}`));
    }
    expect(verify).not.toMatch(/where false|if false/);
  });
});
