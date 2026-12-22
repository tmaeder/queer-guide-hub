import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991797584395_review_summary_snapshot_cache.sql'),
  'utf8',
);
// Comment-stripped and cut before the verify block, which greps for the same names.
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const patchTo = statements.slice(statements.indexOf('v_to :='), statements.indexOf('if (length'));
const wrapper = statements.slice(
  statements.indexOf('create or replace function api_private.get_admin_review_grouped_summary()'),
  statements.indexOf('create or replace function api_private.refresh_review_summary_cache()'),
);

describe('review summary snapshot cache', () => {
  it('computes the grouped summary from the snapshot, never the live grouped view', () => {
    expect(patchTo).toContain('from api_private.review_grouped_snapshot_rows w');
    expect(patchTo).toContain('w.needs_human needs_input');
    expect(patchTo).not.toContain('admin_review_grouped_worklist');
    expect(patchTo).not.toContain('admin_review_needs_human(');
  });

  it('serves a fresh per-role cache row and computes on a miss', () => {
    expect(wrapper).toContain("kind='grouped' and role_key=v_key");
    expect(wrapper).toMatch(/computed_at > now\(\) - interval '5 minutes'/);
    expect(wrapper).toContain('return api_private.compute_review_grouped_summary();');
  });

  it('keeps the staff check: a null role key never reads the cache', () => {
    expect(wrapper).toMatch(/if v_key is not null then\s+select result into v_cached/);
  });

  it('refreshes on a schedule and is internal-only', () => {
    expect(statements).toContain("'*/2 * * * *'");
    expect(statements).toMatch(
      /if auth\.uid\(\) is not null then raise exception 'Internal actor required'/,
    );
    expect(statements).toMatch(
      /revoke all on function api_private\.refresh_review_summary_cache\(\) from public, anon, authenticated, service_role/,
    );
  });
});

it('keeps counts through the ten-minute refresh without sharing roles or serving expired counts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create table api_private.review_summary_cache(kind text, role_key text, result jsonb, computed_at timestamptz);
      create function api_private.review_summary_role_key() returns text language sql as
        $$select nullif(current_setting('test.review_role'),'')$$;
      create function api_private.compute_review_grouped_summary() returns jsonb language sql as
        $$select '"computed"'::jsonb$$;
      insert into api_private.review_summary_cache values
        ('grouped','admin','"admin"',now()-interval '10 minutes 30 seconds'),
        ('grouped','moderator','"moderator"',now()-interval '7 minutes'),
        ('grouped','editor','"expired"',now()-interval '12 minutes');
    `);
    await db.exec(
      readFileSync(
        join(process.cwd(), 'supabase/migrations/99991797963143_review_summary_expiry.sql'),
        'utf8',
      ),
    );
    for (const role of ['admin', 'moderator', 'editor', '']) {
      await db.query("select set_config('test.review_role',$1,false)", [role]);
      const { rows } = await db.query(
        'select api_private.get_admin_review_grouped_summary() as result',
      );
      expect(rows).toEqual([
        { result: role === 'admin' || role === 'moderator' ? role : 'computed' },
      ]);
    }
  } finally {
    await db.close();
  }
}, 30000);
