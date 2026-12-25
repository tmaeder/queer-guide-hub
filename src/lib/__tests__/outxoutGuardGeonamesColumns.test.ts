import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991798212271_outxout_guard_geonames_columns';
const sql = readFileSync(resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`), 'utf8');
const code = sql.replace(/^\s*--.*$/gm, '');
const section = (open: string) => code.slice(code.indexOf(`$${open}$`), code.lastIndexOf(`$${open}$`));

describe(MIGRATION, () => {
  it('excludes the trigger-derived geonames columns from both guard arrays', () => {
    const patch = section('patch');
    expect(patch).toMatch(/new_a text := \$a\$array\[[^\]]*'city_raw','city_place_id'[^\]]*\]\$a\$/);
    expect(patch).toContain('execute replace(d, old_a, new_a)');
    expect(patch).toMatch(/\/ length\(old_a\) <> 2 then\s+raise exception/);
  });

  it('re-arms only an auto-paused automation, resetting failures with enabled', () => {
    const rearm = section('rearm');
    expect(rearm).toMatch(
      /set enabled = true, lifecycle_state = 'active', consecutive_failures = 0[\s\S]*?and lifecycle_state = 'auto_paused'/,
    );
    expect(rearm).toContain("public.admin_automation_effective_command(slug, action->>'command')");
    expect(rearm).toMatch(/if not exists[\s\S]*?raise notice[\s\S]*?return;/);
  });

  it('verifies the end state and raises on failure', () => {
    const verify = section('verify');
    expect(verify).toMatch(/<> 2 then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(/and not exists \(select 1 from cron\.job[\s\S]*?raise exception 'P2 failed/);
  });
});
