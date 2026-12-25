import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Guards 99991798217744: three queer 360.ch places added as venues. */

const MIGRATION = '99991798217744_agenda_360_queer_venues_add';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const insert = sql.slice(sql.indexOf('insert into public.venues'), sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe(MIGRATION, () => {
  it('inserts exactly the three places', () => {
    for (const slug of ['checkpoint-geneve', 'qlub-queer', 'lentourloop']) expect(insert).toContain(`'${slug}'`);
    expect(insert.match(/^\s+\('[^']/gm)?.length).toBe(3);
  });

  it('skips a place that already has a live venue', () => {
    expect(insert).toMatch(/where not exists \(select 1 from public\.venues v\s+where v\.duplicate_of_id is null/);
    expect(insert).toMatch(/v\.slug = x\.slug/);
    expect(insert).toMatch(/lower\(v\.name\) = lower\(x\.name\)/);
  });

  it('links Checkpoint Genève to its existing organization', () => {
    expect(insert).toContain("'01845985-6542-49e5-93ab-0335a3ee93af'::uuid");
  });

  it('invents no coordinates', () => {
    expect(insert).not.toMatch(/latitude|longitude/);
  });

  it('postcondition raises when a place is missing', () => {
    expect(verify).toMatch(/if v_missing <> 0 then\s+raise exception/);
  });
});
