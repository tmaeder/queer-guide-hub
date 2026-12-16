import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentTypeRegistry } from '../index';

const migration = readdirSync('supabase/migrations').find((name) =>
  name.endsWith('_all_content_delete_controls.sql'),
)!;
const sql =
  readFileSync(join('supabase/migrations', migration), 'utf8') +
  readdirSync('supabase/migrations')
    .filter((name) => name.endsWith('_festival_backend_content.sql'))
    .map((name) => readFileSync(join('supabase/migrations', name), 'utf8'))
    .join('\n');

describe('all content deletion', () => {
  it('exposes deletion for every managed content type with a supported dispatcher', () => {
    const legacy = readFileSync(
      'supabase/migrations/20261029100200_lifecycle_leaf_types_and_retention.sql',
      'utf8',
    );
    for (const config of Object.values(contentTypeRegistry)) {
      expect(config.lifecycle, config.id).toBeDefined();
      expect(config.lifecycle?.deletable, config.id).not.toBe(false);
      const type = config.lifecycle!.type;
      expect(sql + legacy, config.id).toContain(
        type === 'tag' ? "p_type = 'tag'" : `when '${type}' then`,
      );
    }
  });

  it('keeps authorization, dependency checks and recoverable snapshots', () => {
    expect(sql).toContain('perform public.assert_admin_or_internal()');
    expect(sql).toContain('return public.admin_delete_tag(p_id, p_reason)');
    expect(sql).toContain("c.contype = 'f'");
    expect(sql).toContain("c.column_name='country_id'");
    expect(sql).toContain("'landmark_profile', v_profile");
    expect(sql).toContain('insert into public.geo_landmark_profiles');
    expect(sql).toContain('insert into public.tag_aliases');
    expect(sql.indexOf('insert into public.admin_lifecycle_audit')).toBeLessThan(
      sql.indexOf("execute format('delete from public.%I"),
    );
  });
});

it('keeps landmark recovery payload inside expiring snapshot', () => {
  const recovery = readFileSync(
    join(
      'supabase/migrations',
      readdirSync('supabase/migrations').find((n) =>
        n.endsWith('_content_delete_recovery_guards.sql'),
      )!,
    ),
    'utf8',
  );
  expect(recovery).toContain(
    "jsonb_build_object('geo_places',v_row,'geo_landmark_profiles',v_profile)",
  );
  expect(recovery).not.toContain("'landmark_profile', v_profile");
});
