import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards the KnowDrugs comparison pass (99991798209620). Text checks against
 * the migration, so this runs without credentials.
 *
 * The two properties that matter: new rows land unpublished, and no ordinary
 * English word becomes an approved alias (an approved alias is an
 * auto-tagging rule, so "met" or "shock" would tag unrelated content).
 */

const sql = readFileSync(
  join(process.cwd(), 'supabase', 'migrations', '99991798209620_knowdrugs_glossary_pass.sql'),
  'utf8',
);
const code = sql
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const aliasBlock = code.slice(code.indexOf('insert into _al'), code.indexOf('insert into tag_aliases'));

describe('knowdrugs pass', () => {
  it('creates rows unpublished and unverified', () => {
    expect(code).toMatch(/'active', false, false, 'unverified', 0/);
  });

  it('never approves an ordinary-word alias', () => {
    for (const w of ['met', 'det', 'dpt', 'ept', 'pce', 'lsa', 'pma', 'pmma', 'dob', 'doc', 'doi', 'dom', 'tranq', 'shock']) {
      expect(aliasBlock).not.toContain(`'${w}'`);
    }
  });

  it('routes adulterant and emergency gaps', () => {
    for (const s of ['xylazine', 'levamisole', 'pma-pmma', 'gabapentin', 'circulatory-shock']) {
      expect(code).toContain(`('${s}', `);
    }
    expect(aliasBlock).toContain("('opioid-overdose', 'Opioid Overdose', 'overdose', 'covers')");
  });

  it('only appends to drug-emergency, guarded against a second copy', () => {
    expect(code).toMatch(/set long_description = long_description \|\|/);
    expect(code).toMatch(/not ilike '%Which first aid applies%'/);
  });
});
