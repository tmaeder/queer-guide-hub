import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Guards 99991798213194: eight queer 360.ch associations added as organizations. */

const MIGRATION = '99991798213194_agenda_360_queer_associations_orgs';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const list = sql.slice(sql.indexOf('insert into _queer_orgs'), sql.indexOf('do $mig$'));
const mig = sql.slice(sql.indexOf('do $mig$'), sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

const ORGS = [
  'QueerVS', 'Togayther', 'Sarigai', 'QueerBienne', 'Antenne LGBTI Genève',
  'Asile LGBTIQ+', 'Queersicht', 'Frontrunners Lausanne',
];

describe(MIGRATION, () => {
  it('lists exactly the eight associations', () => {
    expect(list.match(/^\s\('/gm)?.length).toBe(8);
    for (const n of ORGS) expect(list).toContain(`('${n}'`);
  });

  it('does not re-add Swiss Gay Fetish, which already exists', () => {
    expect(list).not.toMatch(/gay fetish/i);
  });

  it('skips an organization that already exists by name or own website', () => {
    expect(mig).toMatch(/lower\(o\.name\) = lower\(r\.name\)/);
    expect(mig).toMatch(/o\.website_domain = public\.org_normalize_domain\(r\.website\)/);
    expect(mig).toMatch(/r\.website !~ '\(facebook\|instagram\)\\\.com'/);
  });

  it('mints through org_mint, never a raw insert into organizations', () => {
    expect(mig).toMatch(/public\.org_mint\(/);
    expect(sql).not.toMatch(/insert into public\.organizations/);
  });

  it('postcondition raises when one is missing', () => {
    expect(verify).toMatch(/if v_missing <> 0 then\s+raise exception/);
  });
});
